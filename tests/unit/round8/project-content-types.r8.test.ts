import { describe, expect, it } from "vitest";
import { normalizeProviderConversationRecord } from "../../../src/ingest/official-export.js";
import { assessOfficialExportIngestion } from "../../../src/ingest/source-trust.js";

// BUG-R8-08: live fresh:81 rejected both Project conversations as
// structured-partial (unsupported material) with every pagination proof
// COMPLETE. Project chats carry provider context/tool content types
// (project instructions, file-search display and quotes) that were mapped
// to `unknown`, which forbids ordinary acceptance. Fake content only.
function projectChat(): Record<string, unknown> {
  const node = (id: string, parent: string | null, children: string[], message: Record<string, unknown> | null) => ({ id, parent, children, message });
  return {
    id: "fake-proj-conv", conversation_id: "fake-proj-conv", title: "Fake project chat", create_time: 1, update_time: 2,
    gizmo_id: "g-p-fake", gizmo_type: "snorlax", current_node: "a2",
    mapping: {
      root: node("root", null, ["ctx"], null),
      ctx: node("ctx", "root", ["u1"], { id: "m-ctx", author: { role: "user" }, create_time: 1, metadata: { is_visually_hidden_from_conversation: true }, content: { content_type: "user_editable_context", user_profile: "", user_instructions: "Fake project instruction." } }),
      u1: node("u1", "ctx", ["t1"], { id: "m-u1", author: { role: "user" }, create_time: 2, content: { content_type: "text", parts: ["What do the fake notes say?"] } }),
      t1: node("t1", "u1", ["t2"], { id: "m-t1", author: { role: "tool", name: "file_search" }, create_time: 3, content: { content_type: "tether_browsing_display", result: "fake-notes.txt: alpha beta", summary: null, assets: null, tether_id: null } }),
      t2: node("t2", "t1", ["a2"], { id: "m-t2", author: { role: "tool", name: "file_search" }, create_time: 4, content: { content_type: "tether_quote", url: "file-fake-note", domain: "fake-notes.txt", text: "alpha beta", title: "fake-notes.txt", tether_id: null } }),
      a2: node("a2", "t2", [], { id: "m-a2", author: { role: "assistant" }, create_time: 5, content: { content_type: "text", parts: ["The fake notes say alpha beta."] } }),
    },
  };
}

describe("BUG-R8-08 Project conversation content types are supported, not unknown", () => {
  it("normalizes context and file-search content into known blocks and the source stays structured-complete", () => {
    const candidate = normalizeProviderConversationRecord(projectChat(), { sourcePath: "live", sourceRef: "r8", sourceFormat: "fixture", producerType: "fixture", producerId: "r8", catalog: [] });
    const kinds = candidate.normalized.messages.flatMap((m) => m.content.map((b) => b.kind));
    expect(kinds.filter((k) => k === "unknown")).toEqual([]);
    const toolResults = candidate.normalized.messages.flatMap((m) => m.content).filter((b) => b.kind === "tool-result") as unknown as { toolName: string }[];
    expect(toolResults.map((b) => b.toolName).sort()).toEqual(["tether_browsing_display", "tether_quote", "user_editable_context"]);
    const assessment = assessOfficialExportIngestion({ sourceKind: "conversations-json", sourceRef: "r8", candidates: [candidate], assetCatalog: [], diagnostics: [] } as never);
    expect([assessment.trustClass, assessment.completenessState]).toEqual(["structured-complete", "COMPLETE"]);
  });
});

import { buildRawNormalizedBaseline } from "../../../src/render/raw-normalized-baseline.js";
import { verifyCandidateDerivatives, allRequiredVerificationPassed } from "../../../src/application/downstream-regeneration.js";

describe("BUG-R8-08 end to end", () => {
  it("the Project chat renders and passes every required verification with no non-pass checks", async () => {
    const c = normalizeProviderConversationRecord(projectChat(), { sourcePath: "live", sourceRef: "r8", sourceFormat: "fixture", producerType: "fixture", producerId: "r8", catalog: [] });
    const b = await buildRawNormalizedBaseline({ raw: { authority: "canonical-object", value: c.rawSource }, normalized: c.normalized });
    const v = await verifyCandidateDerivatives(b, { trustClass: "structured-complete", completenessState: "COMPLETE", paginationProof: null });
    expect(allRequiredVerificationPassed(v)).toBe(true);
    const fullMd = new TextDecoder().decode(b.artifacts.find((a) => a.relativePath === "Conversation - Full Fidelity.md")!.bytes);
    expect(fullMd).toContain("alpha beta");
  });
});

import { acceptanceBlockedSourceDetail } from "../../../src/application/production-canonical-engine.js";

describe("BUG-R8-08 the blocked-acceptance event names the reason (type names only, no content)", () => {
  it("reports source-trust diagnostic codes and unknown provider content types", () => {
    const record = projectChat();
    const mapping = record.mapping as Record<string, { message: { content: Record<string, unknown> } | null }>;
    mapping.t1!.message!.content = { content_type: "fake_future_widget", secret_text: "must not be logged" };
    const c = normalizeProviderConversationRecord(record, { sourcePath: "live", sourceRef: "r8", sourceFormat: "fixture", producerType: "fixture", producerId: "r8", catalog: [] });
    const a = assessOfficialExportIngestion({ sourceKind: "conversations-json", sourceRef: "r8", candidates: [c], assetCatalog: [], diagnostics: [] } as never);
    const detail = acceptanceBlockedSourceDetail(a, c);
    expect(detail).toEqual({ trustClass: "structured-partial", completenessState: "PARTIAL", sourceDiagnosticCodes: [...new Set(a.diagnostics.map((d) => d.code))].sort(), unknownContentTypes: ["fake_future_widget"] });
    expect(JSON.stringify(detail)).not.toContain("must not be logged");
    expect(detail.sourceDiagnosticCodes.length).toBeGreaterThan(0);
  });
});
