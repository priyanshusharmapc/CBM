// BUG-R9-01: project folder named by its id, project instructions missing,
// Project Sources missing from a Full Export; BUG-R9-24 sources go to the
// project's existing folder.
import { describe, expect, it } from "vitest";
import { ChatGptLiveClient, type ChatGptLiveClient as Client, type ChatGptLiveInventory } from "../../../src/acquisition/chatgpt-live-client.js";
import { CentralRequestScheduler, createLiveChatGptRemoteRequestPermission } from "../../../src/scheduler/request-scheduler.js";
import { REQUEST_TIMING_POLICY_VERSION } from "../../../src/scheduler/request-timing.js";
import { PORTABLE_PRODUCTION_PATH_BUDGET, type ProductionArchiveRuntime } from "../../../src/application/production-archive-runtime.js";
import { persistProductionProjectInstructions, persistSelectedProductionProjectSources } from "../../../src/application/production-project-source.js";
import { resolveProductionSelection } from "../../../src/application/production-selection.js";
import { reconcileArchiveInventory } from "../../../src/domain/archive-inventory.js";
import { conversationIdentity, projectIdentity, projectSourceIdentity } from "../../../src/domain/identity.js";
import { defaultSettingsValues } from "../../../src/settings/settings-schema.js";
import { buildRuntimeSettings } from "../../../src/settings/settings-runtime.js";
import { FileSystemAccessArchiveAdapter } from "../../../src/filesystem/file-system-access.js";
import { MemoryFileSystemAccess } from "../../helpers/memory-file-system-access.js";

const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });

function liveClient(): { client: ChatGptLiveClient; dispose: () => void } {
  const scheduler = new CentralRequestScheduler({
    timingPolicy: Object.freeze({
      version: REQUEST_TIMING_POLICY_VERSION, minimumStartSpacingMs: 0, jitterMaxMs: 0,
      phaseTimeouts: Object.freeze({ inventoryMs: 60_000, conversationMs: 60_000, fileMs: 60_000 }),
      adaptiveSlowdownMaxLevel: 0, slowRequestFraction: 1,
    }),
    random: () => 0,
  });
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url === "/api/auth/session") return json({ accessToken: "t" });
    if (url.startsWith("/backend-api/gizmos/snorlax/sidebar?")) {
      return json({ items: [{ gizmo: { gizmo: { id: "g-p-fake", display: { name: "Fake Project" }, instructions: "Answer in **one** line.\n`code` stays." }, files: [] } }], cursor: null });
    }
    if (url === "/backend-api/conversation/conv-p1") {
      return json({ id: "conv-p1", conversation_id: "conv-p1", title: "P", create_time: 1, update_time: 2, current_node: "m1",
        mapping: { root: { id: "root", message: null, parent: null, children: ["m1"] },
          m1: { id: "m1", parent: "root", children: [], message: { id: "m1", author: { role: "user" }, create_time: 1, content: { content_type: "text", parts: ["hi"] } } } } });
    }
    throw new Error(`unexpected URL ${url}`);
  };
  const client = new ChatGptLiveClient({
    scheduler,
    permission: createLiveChatGptRemoteRequestPermission({ runId: "r9", origin: "foreground-user" }),
    fetchImpl,
  });
  return { client, dispose: () => scheduler.dispose() };
}

describe("BUG-R9-01 project name and instructions from the live client", () => {
  it("listProjects exposes instructions and fetchCandidate stamps project_name for the engine", async () => {
    const { client, dispose } = liveClient();
    try {
      const projects = await client.listProjects();
      expect(projects.map((project) => [project.id, project.name, project.instructions])).toEqual([
        ["g-p-fake", "Fake Project", "Answer in **one** line.\n`code` stays."],
      ]);
      const candidate = await client.fetchCandidate("conv-p1", "g-p-fake");
      const raw = candidate.rawSource as Record<string, unknown>;
      expect([raw.project_id, raw.project_name]).toEqual(["g-p-fake", "Fake Project"]);
    } finally {
      dispose();
    }
  });
});

function runtimeWith(memory: MemoryFileSystemAccess, rows: { node_type: string; canonical_id: string; canonical_relpath: string }[]) {
  const indexed = new Map<string, Record<string, unknown>>();
  return {
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    pathBudget: PORTABLE_PRODUCTION_PATH_BUDGET,
    worker: { client: {
      async hierarchy() { return rows; },
      async upsertProductionProjectSource(input: Record<string, unknown>) { indexed.set(String(input.sourceId), input); return { ...input, firstSeenAt: input.observedAt }; },
      async productionProjectSourceState(sourceId: string) { const value = indexed.get(sourceId); return value === undefined ? null : { ...value, firstSeenAt: value.observedAt }; },
    } },
    async persistIndexMutation(_id: string, mutate: () => Promise<unknown>) { return await mutate(); },
  } as unknown as ProductionArchiveRuntime;
}

const PROJECT = Object.freeze({ id: "g-p-fake", name: "Fake Project", instructions: "Answer in **one** line.\n`code` stays.", files: Object.freeze([]), raw: {} });

describe("BUG-R9-01 Project Instructions.md", () => {
  it("writes the exact file under the planned project folder, then is idempotent, then keeps the previous version", async () => {
    const memory = new MemoryFileSystemAccess();
    const runtime = runtimeWith(memory, []);
    const first = await persistProductionProjectInstructions({ runtime, projects: [PROJECT] });
    expect(first.map((item) => [item.relativePath, item.state])).toEqual([["Projects/Fake Project/Project Instructions.md", "written"]]);
    expect(new TextDecoder().decode(memory.getFile("Projects/Fake Project/Project Instructions.md"))).toBe([
      "# Project Instructions",
      "",
      "- Project: Fake Project",
      "- Project ID: `g-p-fake`",
      "",
      "The instructions below are the project's custom instructions exactly as the provider returned them.",
      "",
      "```text",
      "Answer in **one** line.",
      "`code` stays.",
      "```",
      "",
    ].join("\n"));
    expect((await persistProductionProjectInstructions({ runtime, projects: [PROJECT] })).map((item) => item.state)).toEqual(["unchanged"]);
    const changed = await persistProductionProjectInstructions({ runtime, projects: [{ ...PROJECT, instructions: "New." }] });
    expect(changed[0]!.state).toBe("replaced");
    expect(changed[0]!.previousCopyPath).toMatch(/^Projects\/Fake Project\/Project Instructions - previous-[0-9a-f]{12}\.md$/u);
    expect(new TextDecoder().decode(memory.getFile(changed[0]!.previousCopyPath!))).toContain("Answer in **one** line.");
  });

  it("uses the project's existing folder when the archive already has one", async () => {
    const memory = new MemoryFileSystemAccess();
    const runtime = runtimeWith(memory, [{ node_type: "project", canonical_id: "g-p-fake", canonical_relpath: "Projects/g-p-fake/" }]);
    const written = await persistProductionProjectInstructions({ runtime, projects: [PROJECT] });
    expect(written.map((item) => item.relativePath)).toEqual(["Projects/g-p-fake/Project Instructions.md"]);
  });
});

describe("BUG-R9-24 Project Sources follow the project's existing folder", () => {
  it("writes the Source under Projects/<existing folder>/Project Sources/", async () => {
    const memory = new MemoryFileSystemAccess();
    const runtime = runtimeWith(memory, [{ node_type: "project", canonical_id: "g-p-fake", canonical_relpath: "Projects/g-p-fake/" }]);
    const inventory: ChatGptLiveInventory = Object.freeze({
      general: [], archived: [], starred: [], projectConversations: new Map(), paginationProofs: [],
      projects: [{ ...PROJECT, files: [{ id: "file-src-1", name: "notes.txt", mimeType: "text/plain", byteSize: 3 }] }],
    });
    const client = { async downloadFile() { return new Uint8Array([1, 2, 3]); } } as unknown as Client;
    const persisted = await persistSelectedProductionProjectSources({
      client, inventory, runtime, selectedProjectSourceIds: ["file-src-1"], runId: "r9", observedAt: "2026-10-17T00:00:00.000Z", maxBytes: 1024,
    });
    expect(persisted.map((item) => (item as { relpath?: string; relativePath?: string }).relpath ?? (item as { relativePath?: string }).relativePath))
      .toEqual(["Projects/g-p-fake/Project Sources/notes.txt"]);
    expect(memory.getFile("Projects/g-p-fake/Project Sources/notes.txt")).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe("BUG-R9-01 Full Export includes every Project Source", () => {
  const project = projectIdentity("g-p-fake");
  const inventory = reconcileArchiveInventory([
    { kind: "project", identity: project, displayName: "Fake Project", metadata: {} },
    { kind: "conversation", identity: conversationIdentity("conv-p1"), displayTitle: "P", scope: "projects", projectIdentity: project },
    { kind: "project-source", identity: projectSourceIdentity("file-src-1"), projectIdentity: project, displayName: "notes.txt", mimeType: "text/plain" },
  ]);
  const runtime = buildRuntimeSettings({ schemaVersion: 1, values: defaultSettingsValues() });
  const base = { inventory, runtime, selectedConversationIds: ["conv-p1"], selectedProjectIds: [], explicitlySelectedAttachmentIds: [], explicitlySelectedProjectSourceIds: [] };
  it("default opt-in excludes Sources from a partial selection", () => {
    expect(runtime.processing.projectSourcesSelectedOnly).toBe(true);
    expect(resolveProductionSelection(base).projectSourceIds).toEqual([]);
  });
  it("a whole-account Full Export selects them", () => {
    expect(resolveProductionSelection({ ...base, fullAccountExport: true }).projectSourceIds).toEqual(["file-src-1"]);
  });
});
