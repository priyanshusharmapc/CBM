// Round 8: tests written to kill specific surviving mutants (see MODULE_TEST_COVERAGE.md).
import { describe, expect, it } from "vitest";
import { deriveAttachmentFallbackIdentity, AttachmentIdentityError } from "../../../src/domain/attachment-identity.js";
import { renderArchiveIndexProjections } from "../../../src/index/projections.js";

const FB = { conversationId: "fake-conv-attach-0004", sourceMessageId: "m-u", occurrenceOrdinal: 0, originalFilename: "fake-invoice.pdf",
  mimeType: "application/pdf", byteSize: 13, contentSha256: "a".repeat(64) };

describe("r8 attachment fallback identity boundaries", () => {
  it("zero-byte files and ordinal 0 are valid and deterministic", async () => {
    const a = await deriveAttachmentFallbackIdentity({ ...FB, byteSize: 0 });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await deriveAttachmentFallbackIdentity({ ...FB, byteSize: 0 })).toBe(a);
    expect(await deriveAttachmentFallbackIdentity({ ...FB, byteSize: 1 })).not.toBe(a);
  });
  it.each([["byteSize", -1], ["byteSize", 1.5], ["occurrenceOrdinal", -1]])("rejects %s=%s", async (k, v) => {
    await expect(deriveAttachmentFallbackIdentity({ ...FB, [k]: v })).rejects.toThrow(AttachmentIdentityError);
  });
  it("normalizes filename NFC, mime case and sha case into the same identity", async () => {
    const base = await deriveAttachmentFallbackIdentity({ ...FB, originalFilename: "caf\u00e9.pdf" });
    expect(await deriveAttachmentFallbackIdentity({ ...FB, originalFilename: "cafe\u0301.pdf", mimeType: "APPLICATION/PDF", contentSha256: "A".repeat(64) })).toBe(base);
  });
});

describe("r8 archive index projections", () => {
  it("empty hierarchy renders empty jsonl, header-only tsv and header-only markdown", () => {
    const p = renderArchiveIndexProjections([]);
    expect(p.jsonl).toBe("");
    expect(p.tsv).toBe("node_key\tparent_key\tnode_type\tcanonical_id\tdisplay_name\tcanonical_relpath\tsort_key\n");
    expect(p.markdown.split("\n").length).toBe(7);
  });
  it("rows are newline-terminated and escaped per format", () => {
    const row = { node_key: "c:1", parent_key: null, node_type: "conversation", canonical_id: "fake-conv-1", display_name: "a|b\tc\nd\\e", canonical_relpath: "General/x", sort_key: "1" };
    const p = renderArchiveIndexProjections([row as never]);
    expect(p.jsonl).toBe(JSON.stringify(row) + "\n");
    expect(p.tsv.split("\n")[1]).toBe("c:1\t\tconversation\tfake-conv-1\ta|b\\tc\\nd\\\\e\tGeneral/x\t1");
    expect(p.markdown).toContain("| c:1 |  | conversation | fake-conv-1 | a\\|b\tc<br>d\\\\e | General/x | 1 |");
  });
});

import { normalizeProviderExposedConversation } from "../../../src/domain/normalized-content.js";
import { projectHumanReadablePath } from "../../../src/render/human-readable-path.js";

describe("r8 human-readable path numbering", () => {
  const conv = (roles: string[]) => normalizeProviderExposedConversation({
    conversationId: "fake-conv-numbering",
    messages: roles.map((r, i) => ({ messageId: `m${i}`, sourceRole: r, content: [{ type: "text", text: `fake ${i}` }] })),
    nonMessageObjects: [],
  } as never);
  it("assistant-first chat starts at exchange 1; each new user turn after a non-user starts a new exchange", () => {
    const p = projectHumanReadablePath(conv(["assistant", "user", "user", "assistant", "user", "assistant"]));
    expect(p.messages.map((m) => [m.messageNumber, m.exchangeNumber, m.markdownAnchor, m.docxBookmark])).toEqual([
      [1, 1, "message-1", "message1"], [2, 2, "message-2", "message2"], [3, 2, "message-3", "message3"],
      [4, 2, "message-4", "message4"], [5, 3, "message-5", "message5"], [6, 3, "message-6", "message6"]]);
    expect(p.prompts.map((x) => [x.messageId, x.exchangeNumber])).toEqual([["m1", 2], ["m2", 2], ["m4", 3]]);
  });
});

import { PaginationProgressTracker } from "../../../src/ingest/pagination-progress.js";

describe("r8 pagination byte/page bounds are inclusive", () => {
  const page = (req: string | null, next: string | null, bytes: number) => ({ requestCursor: req, nextCursor: next, itemCount: 1, newItemCount: 1, byteCount: bytes });
  it("exactly maxBytes completes; maxBytes+1 is BYTE_BOUND_EXHAUSTED", () => {
    const ok = new PaginationProgressTracker({ maxPages: 5, maxBytes: 100 });
    ok.observePage(page(null, "c1", 60));
    const p = ok.observePage(page("c1", null, 40));
    expect([p.state, p.terminationReason]).toEqual(["COMPLETE", "SOURCE_EXHAUSTED"]);
    const over = new PaginationProgressTracker({ maxPages: 5, maxBytes: 100 });
    over.observePage(page(null, "c1", 60));
    const q = over.observePage(page("c1", null, 41));
    expect([q.state, q.terminationReason]).toEqual(["INCOMPLETE", "BYTE_BOUND_EXHAUSTED"]);
  });
  it("exactly maxPages completes; one more page is PAGE_BOUND_EXHAUSTED", () => {
    const ok = new PaginationProgressTracker({ maxPages: 2, maxBytes: 100 });
    ok.observePage(page(null, "c1", 1));
    expect(ok.observePage(page("c1", null, 1)).state).toBe("COMPLETE");
    const over = new PaginationProgressTracker({ maxPages: 2, maxBytes: 100 });
    over.observePage(page(null, "c1", 1));
    const q = over.observePage(page("c1", "c2", 1));
    expect([q.state, q.terminationReason]).toEqual(["INCOMPLETE", "PAGE_BOUND_EXHAUSTED"]);
  });
});

import { normalizeProviderConversationRecord } from "../../../src/ingest/official-export.js";

describe("r8 official export execution_output content", () => {
  const rec = (content: Record<string, unknown>) => ({
    id: "fake-conv-exec", conversation_id: "fake-conv-exec", title: "fake", create_time: 1, update_time: 2, current_node: "n1",
    mapping: { root: { id: "root", parent: null, children: ["n1"], message: null },
      n1: { id: "n1", parent: "root", children: [], message: { id: "m1", author: { role: "tool", metadata: {} }, create_time: 1, content, metadata: {} } } },
  });
  const blocks = (content: Record<string, unknown>) => normalizeProviderConversationRecord(rec(content), { sourcePath: "conversations.json", sourceRef: "r8", sourceFormat: "official-export", producerType: "test", producerId: "r8" })
    .normalized.messages[0]!.content.map((b) => JSON.parse(JSON.stringify(b)) as Record<string, unknown>);
  it("text output becomes an execution-output block with stream/exit code", () => {
    const b = blocks({ content_type: "execution_output", text: "fake stdout 42", stream: "stdout", exit_code: 0 });
    expect(b.map((x) => [x.kind, x.output, x.stream, x.exitCode])).toEqual([["execution-output", "fake stdout 42", "stdout", 0]]);
  });
  it("unknown stream defaults to result; non-integer exit code is null", () => {
    const b = blocks({ content_type: "execution-output", output: "fake", stream: "weird", exit_code: 1.5 });
    expect(b.map((x) => [x.kind, x.stream, x.exitCode])).toEqual([["execution-output", "result", null]]);
  });
  it("output without any string payload is preserved as an unknown block", () => {
    const b = blocks({ content_type: "execution_output", stream: "stdout" });
    expect(b.map((x) => x.kind)).toEqual(["unknown"]);
  });
});

import { planConversationAttachmentPath, validateArchivePathBudget, ArchivePathPlanningError } from "../../../src/archive/path-planner.js";

describe("r8 path planner budget boundaries", () => {
  const budget = (o: Record<string, number> = {}) => ({ archiveRootAbsoluteLength: 0, maxAbsolutePathLength: 40, maxSegmentLength: 255, collisionSuffixReserve: 0, ...o });
  it("zero root length, zero reserve and minimum 1 lengths are valid budgets", () => {
    expect(() => validateArchivePathBudget(budget())).not.toThrow();
    expect(() => validateArchivePathBudget(budget({ maxAbsolutePathLength: 1, maxSegmentLength: 1 }))).not.toThrow();
    expect(() => validateArchivePathBudget(budget({ maxSegmentLength: 0 }))).toThrow(ArchivePathPlanningError);
    expect(() => validateArchivePathBudget(budget({ collisionSuffixReserve: -1 }))).toThrow(ArchivePathPlanningError);
  });
  it("leaf fills the absolute budget exactly with no root prefix when the root length is 0", () => {
    const p = planConversationAttachmentPath({ conversationRoot: "General/Fake/", originalFilename: "x".repeat(60) + ".pdf", budget: budget() });
    expect(p.relativePath.length).toBe(40);
    expect(p.relativePath.startsWith("General/Fake/Attachments/")).toBe(true);
    const q = planConversationAttachmentPath({ conversationRoot: "General/Fake", originalFilename: "x".repeat(60) + ".pdf", budget: budget({ archiveRootAbsoluteLength: 5, maxAbsolutePathLength: 46 }) });
    expect(q.relativePath.length).toBe(40);
  });
});

import { renderReaderDisplayHtml } from "../../../src/render/offline-reader.js";

describe("r8 offline reader inline math vs currency", () => {
  it.each([
    ["Fake price $0 and $9x$ ok", "<p>Fake price $0 and $9x$ ok</p>"],
    ["Fake math $x^2$ here", "<p>Fake math <span class=\"reader-math\" data-display=\"inline\">x^2</span> here</p>"],
    ["Fake $5 and $10", "<p>Fake $5 and $10</p>"],
  ])("%s", (md, html) => { expect(renderReaderDisplayHtml(md)).toBe(html); });
});
