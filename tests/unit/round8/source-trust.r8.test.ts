import { describe, expect, it } from "vitest";
import { createOfficialExportFileMapSource, ingestOfficialOpenAiExport } from "../../../src/ingest/official-export.js";
import { assessOfficialExportIngestion, constrainStructuredSourceDiscovery } from "../../../src/ingest/source-trust.js";
import { exportConversations, ATTACHMENT_BYTES } from "../../fixtures/round8/fake-account.js";

async function ingest() {
  const src = createOfficialExportFileMapSource({ "conversations.json": JSON.stringify(exportConversations()), ...ATTACHMENT_BYTES }, { kind: "extracted-folder", sourceRef: "r8-trust" });
  const r = await ingestOfficialOpenAiExport(src); await src.close(); return r;
}
const pick = (a: ReturnType<typeof assessOfficialExportIngestion>) => [a.trustClass, a.completenessState, a.authorityClass, a.sourceCompleteClaimAllowed, a.canonicalCandidatesValid];

describe("r8 source trust", () => {
  it.each(["UNRESOLVED_ASSET_REFERENCE", "AMBIGUOUS_ASSET_REFERENCE"])("a %s diagnostic downgrades complete to partial", async (code) => {
    const r = await ingest();
    expect(pick(assessOfficialExportIngestion(r))).toEqual(["structured-complete", "COMPLETE", "structured-source", true, true]);
    const c0 = r.candidates[0]!;
    const tainted = { ...r, candidates: [{ ...c0, diagnostics: [...c0.diagnostics, { code, severity: "warning", detail: "fake" }] }, ...r.candidates.slice(1)] };
    const a = assessOfficialExportIngestion(tainted as never);
    expect([a.completenessState, a.sourceCompleteClaimAllowed]).toEqual(["PARTIAL", false]);
  });
  it("an attachment reference without an archive entry downgrades to partial", async () => {
    const r = await ingestOfficialOpenAiExport(createOfficialExportFileMapSource({ "conversations.json": JSON.stringify(exportConversations()) }, { kind: "extracted-folder", sourceRef: "r8-noassets" }));
    const a = assessOfficialExportIngestion(r);
    expect([a.completenessState, a.sourceCompleteClaimAllowed]).toEqual(["PARTIAL", false]);
  });
  it("live discovery constraint: complete discovery returns the base unchanged", async () => {
    const base = assessOfficialExportIngestion(await ingest());
    expect(constrainStructuredSourceDiscovery(base, { inventoryComplete: true, paginationComplete: true, detailTerminationProven: true })).toBe(base);
  });
  it.each([
    [{ inventoryComplete: false, paginationComplete: true, detailTerminationProven: true }, ["LIVE_INVENTORY_INCOMPLETE"]],
    [{ inventoryComplete: true, paginationComplete: false, detailTerminationProven: true }, ["LIVE_PAGINATION_INCOMPLETE"]],
    [{ inventoryComplete: true, paginationComplete: true, detailTerminationProven: false }, ["LIVE_DETAIL_DISCOVERY_INCOMPLETE"]],
    [{ inventoryComplete: false, paginationComplete: false, detailTerminationProven: false }, ["LIVE_DETAIL_DISCOVERY_INCOMPLETE", "LIVE_INVENTORY_INCOMPLETE", "LIVE_PAGINATION_INCOMPLETE"]],
  ])("incomplete live discovery %# downgrades to structured-partial with exact diagnostics", async (input, codes) => {
    const base = assessOfficialExportIngestion(await ingest());
    const a = constrainStructuredSourceDiscovery(base, input);
    expect(pick(a)).toEqual(["structured-partial", "PARTIAL", "structured-source", false, true]);
    expect(a.diagnostics.map((d) => d.code)).toEqual(codes);
  });
  it("invalid candidates under incomplete discovery become unknown/unknown-input", async () => {
    const base = { ...assessOfficialExportIngestion(await ingest()), canonicalCandidatesValid: false };
    const a = constrainStructuredSourceDiscovery(base as never, { inventoryComplete: false, paginationComplete: true, detailTerminationProven: true });
    expect(pick(a)).toEqual(["unknown", "UNKNOWN", "unknown-input", false, false]);
  });
});
