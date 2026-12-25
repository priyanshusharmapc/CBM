import { describe, expect, it } from "vitest";
import { normalizeProviderConversationRecord } from "../../../src/ingest/official-export.js";
import { assessOfficialExportIngestion } from "../../../src/ingest/source-trust.js";
import { buildRawNormalizedBaseline } from "../../../src/render/raw-normalized-baseline.js";
import { verifyCandidateDerivatives, allRequiredVerificationPassed } from "../../../src/application/downstream-regeneration.js";

// BUG-R8-12: live reattach:83 (2026-10-15 00:17 IST) rejected a new attachment chat as
// structured-partial with source {unknownContentTypes:["thoughts"], codes:[PRIVATE_REASONING_OMITTED,
// UNSUPPORTED_MATERIAL_PRESERVED]}. Every item of a `thoughts` message lacked an exposed summary,
// so the whole message fell back to an `unknown` block. Withheld private reasoning is not an
// extraction target (REQ-INGEST-006); it must be a declared omission, not unsupported material.
// Shapes follow the live keys {content_type, thoughts:[{summary?, content, chunks, finished}],
// source_analysis_msg_id}. Fake content only.
function chat(thoughts: unknown[]): Record<string, unknown> {
  const node = (id: string, parent: string | null, children: string[], message: Record<string, unknown> | null) => ({ id, parent, children, message });
  return {
    id: "fake-thoughts-conv", conversation_id: "fake-thoughts-conv", title: "Fake thoughts chat", create_time: 1, update_time: 2, current_node: "a2",
    mapping: {
      root: node("root", null, ["u1"], null),
      u1: node("u1", "root", ["th"], { id: "m-u1", author: { role: "user" }, create_time: 2, content: { content_type: "text", parts: ["Fake question?"] } }),
      th: node("th", "u1", ["a2"], { id: "m-th", author: { role: "assistant" }, create_time: 3, channel: null, recipient: "all", content: { content_type: "thoughts", thoughts, source_analysis_msg_id: "fake-analysis-id" } }),
      a2: node("a2", "th", [], { id: "m-a2", author: { role: "assistant" }, create_time: 4, content: { content_type: "text", parts: ["Fake answer 0001."] } }),
    },
  };
}
const opts = { sourcePath: "live", sourceRef: "r8", sourceFormat: "fixture", producerType: "fixture", producerId: "r8", catalog: [] } as const;

describe("BUG-R8-12 thoughts without an exposed summary are a declared omission", () => {
  it.each([
    ["blank summary", [{ summary: "", content: "", chunks: [], finished: true }]],
    ["no summary key", [{ content: "", chunks: [], finished: true }]],
    ["empty thoughts list", []],
  ])("%s: no unknown block, structured-complete, every required verification passes", async (_label, thoughts) => {
    const c = normalizeProviderConversationRecord(chat(thoughts as unknown[]), opts as never);
    const kinds = c.normalized.messages.flatMap((m) => m.content.map((b) => b.kind));
    expect(kinds.filter((k) => k === "unknown")).toEqual([]);
    const a = assessOfficialExportIngestion({ sourceKind: "conversations-json", sourceRef: "r8", candidates: [c], assetCatalog: [], diagnostics: [] } as never);
    expect([a.trustClass, a.completenessState]).toEqual(["structured-complete", "COMPLETE"]);
    const b = await buildRawNormalizedBaseline({ raw: { authority: "canonical-object", value: c.rawSource }, normalized: c.normalized });
    const v = await verifyCandidateDerivatives(b, { trustClass: "structured-complete", completenessState: "COMPLETE", paginationProof: null });
    expect(allRequiredVerificationPassed(v)).toBe(true);
    expect(new TextDecoder().decode(b.artifacts.find((x) => x.relativePath === "Conversation.md")!.bytes)).toContain("Fake answer 0001.");
  });
  it("a thoughts item with a real summary is still preserved as a reasoning summary", () => {
    const c = normalizeProviderConversationRecord(chat([{ summary: "Fake summary line", content: "", chunks: [], finished: true }]), opts as never);
    const blocks = c.normalized.messages.flatMap((m) => m.content).filter((b) => b.kind === "reasoning-summary") as unknown as { summary: string }[];
    expect(blocks.map((b) => b.summary)).toEqual(["Fake summary line"]);
  });
  it("a genuinely unknown content type is still unknown (no blanket acceptance)", () => {
    const rec = chat([]);
    (rec.mapping as Record<string, { message: { content: Record<string, unknown> } }>).th!.message.content = { content_type: "fake_future_widget" };
    const c = normalizeProviderConversationRecord(rec, opts as never);
    expect(c.normalized.messages.flatMap((m) => m.content.map((b) => b.kind))).toContain("unknown");
  });
  it("a malformed thoughts field (not an array) is omitted instead of leaking raw text", () => {
    const rec = chat([]);
    (rec.mapping as Record<string, { message: { content: Record<string, unknown> } }>).th!.message.content = { content_type: "thoughts", thoughts: "fake-not-a-list" };
    const c = normalizeProviderConversationRecord(rec, opts as never);
    expect(c.normalized.messages.flatMap((m) => m.content.map((b) => b.kind))).toEqual(["text", "text"]);
    expect(JSON.stringify(c.normalized)).not.toContain("fake-not-a-list");
    expect(c.diagnostics).toContainEqual(expect.objectContaining({ code: "PRIVATE_REASONING_OMITTED", severity: "warning" }));
  });
});
