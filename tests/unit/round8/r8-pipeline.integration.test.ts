// Round 8: fake-account end-to-end pipeline (ingest -> trust -> baseline -> verifiers -> inventory).
// Exact-output assertions; golden hashes in tests/fixtures/round8/pipeline-golden.json.
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 120_000 });
import { createOfficialExportFileMapSource, ingestOfficialOpenAiExport } from "../../../src/ingest/official-export.js";
import { assessOfficialExportIngestion } from "../../../src/ingest/source-trust.js";
import { buildRawNormalizedBaseline } from "../../../src/render/raw-normalized-baseline.js";
import { verifyCandidateDerivatives, allRequiredVerificationPassed } from "../../../src/application/downstream-regeneration.js";
import { reconcileArchiveInventory } from "../../../src/domain/archive-inventory.js";
import { sha256Bytes } from "../../../src/shared/sha256.js";
import { exportConversations, ATTACHMENT_BYTES, inventoryObservations } from "../../fixtures/round8/fake-account.js";

const GOLDEN = JSON.parse(readFileSync(new URL("../../fixtures/round8/pipeline-golden.json", import.meta.url), "utf8")) as Record<string, Record<string, string>>;

let cached: ReturnType<typeof runFresh> | null = null;
function run() { cached ??= runFresh(); return cached; }
async function runFresh() {
  const src = createOfficialExportFileMapSource({ "conversations.json": JSON.stringify(exportConversations()), ...ATTACHMENT_BYTES }, { kind: "extracted-folder", sourceRef: "r8-fake" });
  const r = await ingestOfficialOpenAiExport(src);
  const a = assessOfficialExportIngestion(r);
  const per = new Map<string, { c: (typeof r.candidates)[number]; b: Awaited<ReturnType<typeof buildRawNormalizedBaseline>>; v: Awaited<ReturnType<typeof verifyCandidateDerivatives>> }>();
  for (const c of r.candidates) {
    const b = await buildRawNormalizedBaseline({ raw: { authority: "canonical-object", value: c.rawSource }, normalized: c.normalized });
    const v = await verifyCandidateDerivatives(b, { trustClass: a.trustClass, completenessState: a.completenessState, paginationProof: null });
    per.set(b.conversationId, { c, b, v });
  }
  await src.close();
  return { r, a, per };
}
const text = (u: Uint8Array) => new TextDecoder().decode(u);
const nonPass = (v: Awaited<ReturnType<typeof verifyCandidateDerivatives>>) =>
  [...v.core.checks, ...v.markdown.checks, ...v.docx.checks].filter((x) => x.disposition !== "pass").map((x) => `${(x as { checkId?: string; id?: string }).checkId ?? (x as { id?: string }).id ?? ""}:${x.detail ?? ""}`);

describe("r8 fake-account pipeline", () => {
  it("ingests 7 candidates (deleted chat absent) with complete structured trust", async () => {
    const { r, a } = await run();
    expect(r.candidates.map((c) => c.identity.id).sort()).toEqual([
      "fake-conv-archived-0006", "fake-conv-attach-0004", "fake-conv-branchy-0002", "fake-conv-general-0001",
      "fake-conv-long-0003", "fake-conv-project-0005", "fake-conv-starred-0007"]);
    expect([a.trustClass, a.completenessState, a.canonicalCandidatesValid]).toEqual(["structured-complete", "COMPLETE", true]);
    expect(r.assetCatalog.map((x) => [x.path, x.uncompressedSize])).toEqual([["files/file-fakeattach-pdf.pdf", 13], ["files/file-fakeattach-png.png", 9]]);
  });

  it("every fixture shape passes core, markdown and docx verification (BUG-R8-03 regression for branchy)", async () => {
    const { per } = await run();
    for (const [id, { v }] of per) {
      expect({ id, np: nonPass(v) }).toEqual({ id, np: [] });
      expect(allRequiredVerificationPassed(v)).toBe(true);
    }
  });

  it("branchy chat keeps only the active path in transcripts and all 7 messages in normalized", async () => {
    const { per } = await run();
    const { b, c } = per.get("fake-conv-branchy-0002")!;
    expect(b.branchNodeIds.length).toBe(8);
    expect(b.activePathNodeIds.length).toBe(5);
    expect(c.normalized.messages.length).toBe(7);
    // Spec 05 s43.9: the Full Fidelity transcript lists only the active path.
    // Off-path messages appear only (a) by id in the header's omitted-messages
    // note and (b) in the "Other versions" appendix, the legitimate home of
    // alternate branches. They never appear in the transcript itself.
    const md = text(b.artifacts.find((x) => x.relativePath === "Conversation - Full Fidelity.md")!.bytes);
    const transcriptStart = md.indexOf("\n## Transcript\n");
    const appendixStart = md.indexOf("\n## Other versions\n");
    expect(transcriptStart).toBeGreaterThan(0);
    expect(appendixStart).toBeGreaterThan(transcriptStart);
    const transcript = md.slice(transcriptStart, appendixStart);
    const appendix = md.slice(appendixStart);
    for (const on of ["m-u1e", "m-a2r", "m-u3", "m-a3"]) expect(transcript).toContain(`ID \`${on}\``);
    for (const off of ["m-u1", "m-a1", "m-a2"]) {
      expect(transcript).not.toContain(`\`${off}\``);
      expect(appendix).toContain(`ID \`${off}\``);
    }
    expect(md.slice(0, transcriptStart)).toContain("Off-path or unlinked messages omitted from this transcript: 3 (m-u1, m-a1, m-a2)");
    expect(md.match(/^### Message \d+$/gmu)?.length).toBe(4);
    const reading = text(b.artifacts.find((x) => x.relativePath === "Conversation.md")!.bytes);
    // Reading copy: turns only (2 turns, 2 replies), no ids, no off-path text, no appendix.
    expect(reading.match(/^## You · \d+$/gmu)?.length).toBe(2);
    expect(reading.match(/^\*\*ChatGPT\*\*$/gmu)?.length).toBe(2);
    expect(reading).not.toContain("Other versions");
    for (const id of ["m-u1e", "m-a2r", "m-u3", "m-a3", "m-u1", "m-a1", "m-a2"]) expect(reading).not.toContain(id);
    for (const offText of ["Fake question v1", "Red, green, blue.", "Apple, pear, plum."]) expect(reading).not.toContain(offText);
  });

  it("long chat keeps all 120 messages; attachment chat resolves both files", async () => {
    const { per } = await run();
    expect(per.get("fake-conv-long-0003")!.c.normalized.messages.length).toBe(120);
    expect(per.get("fake-conv-attach-0004")!.c.assetReferences.map((x) => [x.providerId, x.sourceEntryPath, x.displayName])).toEqual([
      ["file-fakeattach-pdf", "files/file-fakeattach-pdf.pdf", "fake-invoice.pdf"],
      ["file-fakeattach-png", "files/file-fakeattach-png.png", null]]);
  });

  it("artifact bytes are deterministic and match golden hashes", async () => {
    const one = await run();
    const two = await runFresh();
    const got: Record<string, Record<string, string>> = {};
    for (const [id, { b }] of one.per) {
      got[id] = Object.fromEntries(b.artifacts.map((x) => [x.relativePath, sha256Bytes(x.bytes)]));
      expect(Object.fromEntries(two.per.get(id)!.b.artifacts.map((x) => [x.relativePath, sha256Bytes(x.bytes)]))).toEqual(got[id]);
    }
    if (process.env.R8_WRITE_GOLDEN === "1") writeFileSync(new URL("../../fixtures/round8/pipeline-golden.json", import.meta.url), JSON.stringify(got, null, 2) + "\n");
    expect(got).toEqual(process.env.R8_WRITE_GOLDEN === "1" ? got : GOLDEN);
  });

  it("inventory reconciliation: archived, starred, project, sources, attachments, library exclusion", () => {
    const inv = reconcileArchiveInventory(inventoryObservations());
    expect(inv.counts).toEqual({ projects: 1, conversations: 7, projectSources: 2, conversationAttachments: 2, generalConversations: 5, projectConversations: 1, activeConversations: 6, starredConversations: 1, archivedConversations: 1, excludedLibraryItems: 1 });
    expect(inv.exclusions).toEqual([{ kind: "library-item", sourceId: "lib-fake-0001", displayName: "Fake Library Image", reason: "LIBRARY_DISABLED" }]);
    expect(inv.conflicts).toEqual([]);
    const arch = inv.conversations.find((x) => x.identity.id === "fake-conv-archived-0006")!;
    expect(arch.observedState).toEqual({ active: false, starred: false, archived: true });
    expect(inv.conversations.find((x) => x.identity.id === "fake-conv-project-0005")!.projectIds).toEqual(["g-p-fakeproject0001"]);
    expect(inv.conversations.some((x) => x.identity.id === "fake-conv-deleted-0008")).toBe(false);
  });
});
