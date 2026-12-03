import { describe, expect, it } from "vitest";
import { createOfficialExportFileMapSource, ingestOfficialOpenAiExport } from "../../../src/ingest/official-export.js";
import { buildProductionImportInventory, currentChatConversationId, currentChatRoute } from "../../../src/application/production-source.js";
import { exportConversations, ATTACHMENT_BYTES, IDS } from "../../fixtures/round8/fake-account.js";

async function inventory(patch: (c: Record<string, unknown>) => void) {
  const convs = (exportConversations() as Record<string, unknown>[]).map((c) => { const x = { ...c }; patch(x); return x; });
  const src = createOfficialExportFileMapSource({ "conversations.json": JSON.stringify(convs), ...ATTACHMENT_BYTES }, { kind: "extracted-folder", sourceRef: "r8-import-inv" });
  const r = await ingestOfficialOpenAiExport(src); await src.close();
  return buildProductionImportInventory(r);
}

describe("r8 production import inventory", () => {
  it("projects, archived and starred flags from export records are reconciled exactly", async () => {
    const inv = await inventory((c) => {
      if (c.id === IDS.project) { c.project_id = IDS.projectId; c.project_name = "Fake Research Project"; c.is_starred = true; }
      if (c.id === IDS.archived) c.is_archived = true;
      if (c.id === IDS.starred) c.is_starred = true;
      if (c.id === IDS.general) { c.project_id = "   "; c.is_archived = "yes"; }
    });
    expect(inv.counts).toEqual({ projects: 1, conversations: 7, projectSources: 0, conversationAttachments: 2, generalConversations: 5, projectConversations: 1,
      activeConversations: 6, starredConversations: 2, archivedConversations: 1, excludedLibraryItems: 0 });
    const p = inv.conversations.find((x) => x.identity.id === IDS.project)!;
    expect([p.scopes, p.projectIds, p.observedState]).toEqual([["projects", "starred"], [IDS.projectId], { active: true, starred: true, archived: false }]);
    expect(inv.projects.map((x) => [x.identity.id, x.displayNames])).toEqual([[IDS.projectId, ["Fake Research Project"]]]);
    const g = inv.conversations.find((x) => x.identity.id === IDS.general)!;
    expect([g.scopes, g.observedState.archived]).toEqual([["general"], false]);
    expect(inv.conversationAttachments.map((a) => [a.identity.providerId, a.displayNames, a.conversationIds])).toEqual([
      [IDS.attachPdf, ["fake-invoice.pdf"], [IDS.attach]], [IDS.attachImage, [IDS.attachImage], [IDS.attach]]]);
  });
  it("BUG-R8-04: an archived non-project chat is archived-only (not active), matching the live inventory", async () => {
    const inv = await inventory((c) => { if (c.id === IDS.archived) c.is_archived = true; });
    const a = inv.conversations.find((x) => x.identity.id === IDS.archived)!;
    expect([a.scopes, a.observedState]).toEqual([["archived"], { active: false, starred: false, archived: true }]);
  });
  it("project name falls back to the project id; archived project chat keeps its project", async () => {
    const inv = await inventory((c) => { if (c.id === IDS.project) { c.project_id = IDS.projectId; c.is_archived = true; } });
    expect(inv.projects[0]!.displayNames).toEqual([IDS.projectId]);
    const p = inv.conversations.find((x) => x.identity.id === IDS.project)!;
    expect([p.scopes, p.projectIds, p.observedState.archived]).toEqual([["projects", "archived"], [IDS.projectId], true]);
  });
  it.each([["/c/fake-conv-1", "fake-conv-1"], ["/c/a%20b?x=1", "a b"], ["/c/", null], ["/g/x/c/y", "y"], ["/g/g-p-fakeproject0001-fake-research/c/fake-conv-2", "fake-conv-2"], ["/g/x/project", null], ["/x/c/y", null], ["/g//c/y", null], ["/c/%20", " "], ["/c/%", null], ["/c/%E0%A4", null]])("currentChatConversationId(%s)", (path, id) => {
    expect(currentChatConversationId({ pathname: path })).toBe(id);
  });
  it("currentChatRoute reports general, Project, and custom-GPT context for the same provider conversation id", () => {
    expect(currentChatRoute({ pathname: "/c/fake-conv-1" })).toEqual({ conversationId: "fake-conv-1", context: "general", gizmoSegment: null });
    expect(currentChatRoute({ pathname: "/g/g-p-fakeproject0001-fake-research/c/fake-conv-2" })).toEqual({
      conversationId: "fake-conv-2", context: "project", gizmoSegment: "g-p-fakeproject0001-fake-research" });
    expect(currentChatRoute({ pathname: "/g/g-fakegpt01-helper/c/fake-conv-3" })).toEqual({
      conversationId: "fake-conv-3", context: "custom-gpt", gizmoSegment: "g-fakegpt01-helper" });
    expect(currentChatRoute({ pathname: "/g/g-p-fakeproject0001-fake-research/project" })).toBeNull();
  });
});
