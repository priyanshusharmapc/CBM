import { describe, expect, it } from "vitest";

/**
 * REQ-RSCH-001..005 (round 8k): exact-output checks of the governed
 * research-intake validator (scripts/research-intake-core.mjs) and the
 * repository intake directory. Fake records only.
 */
type Core = { normalizeResearchRecord(input: unknown): { recordHash: string; disposition: string } };
const load = async (): Promise<Core> =>
  (await import("../../../scripts/research-intake-core.mjs" as string)) as Core;

function base(): Record<string, any> {
  return {
    schemaVersion: 1, recordId: "r8k-1", capturedAt: "2026-10-15T00:00:00.000Z",
    source: { name: "S", url: null, version: "1", commit: null, license: "MIT", sourceClass: "official-docs" },
    evidence: [{ kind: "documentation", locator: "l", summary: "s" }],
    relevance: "rel", disposition: "candidate", reason: "why",
    specImpact: { kind: "none", stableRequirementIds: [] }, promotion: null,
  };
}
async function outcome(edit: (r: Record<string, any>) => void): Promise<string> {
  const core = await load();
  const r = base(); edit(r);
  try { return "OK " + core.normalizeResearchRecord(r).disposition; } catch (e) { return (e as Error).name + ": " + (e as Error).message; }
}

describe("R8K research intake governance (exact outputs)", () => {
  it("REQ-RSCH-002: every required record field is enforced", async () => {
    const results = await Promise.all([
      outcome(() => {}),
      outcome((r) => { delete r.source.name; }),
      outcome((r) => { delete r.source.license; }),
      outcome((r) => { r.evidence = []; }),
      outcome((r) => { delete r.relevance; }),
      outcome((r) => { delete r.disposition; }),
      outcome((r) => { delete r.reason; }),
      outcome((r) => { delete r.specImpact; }),
      outcome((r) => { r.disposition = "adopted-silently"; }),
    ]);
    expect(results).toEqual([
      "OK candidate",
      "ResearchIntakeError: source.name must be a string",
      "ResearchIntakeError: source.license must be a string",
      "ResearchIntakeError: evidence must be a non-empty array",
      "ResearchIntakeError: relevance must be a string",
      "ResearchIntakeError: disposition must be a string",
      "ResearchIntakeError: reason must be a string",
      "ResearchIntakeError: specImpact must be an object",
      "ResearchIntakeError: unsupported disposition: adopted-silently",
    ]);
  });

  it("REQ-RSCH-001/004: research cannot silently change the stable requirement set", async () => {
    expect(await Promise.all([
      outcome((r) => { r.specImpact = { kind: "approved-change", stableRequirementIds: ["REQ-X-1"] }; }),
      outcome((r) => { r.specImpact = { kind: "none", stableRequirementIds: ["REQ-X-1"] }; }),
      outcome((r) => { r.disposition = "promoted"; }),
      outcome((r) => { r.specImpact = { kind: "proposal", stableRequirementIds: ["REQ-X-1"] }; }),
    ])).toEqual([
      "ResearchIntakeError: approved stable-requirement impact requires explicit promoted disposition, promotion decision, and requirement IDs",
      "ResearchIntakeError: specImpact.none cannot list stable requirement changes",
      "ResearchIntakeError: promoted research requires an explicit promotion decision",
      "OK candidate",
    ]);
  });

  it("REQ-RSCH-003: Navigator material is concept evidence unless explicitly promoted", async () => {
    expect(await Promise.all([
      outcome((r) => { r.source.sourceClass = "navigator"; r.disposition = "concept-evidence"; }),
      outcome((r) => { r.source.sourceClass = "navigator"; r.disposition = "promoted"; }),
    ])).toEqual([
      "OK concept-evidence",
      "ResearchIntakeError: promoted research requires an explicit promotion decision",
    ]);
  });

  it("REQ-RSCH-005: GPL/AGPL code is concept evidence unless reuse is explicitly authorized", async () => {
    const gpl = "ResearchIntakeError: GPL/AGPL code remains concept evidence unless explicit reuse authorization is recorded";
    expect(await Promise.all([
      outcome((r) => { r.source.license = "GPL-3.0-only"; }),
      outcome((r) => { r.source.license = "AGPL-3.0"; }),
      outcome((r) => { r.source.license = "GPLv3"; }),
      outcome((r) => { r.source.license = "MIT OR GPL-2.0"; }),
      outcome((r) => { r.source.license = "GPL-2.0"; r.disposition = "concept-evidence"; }),
      outcome((r) => { r.source.license = "GPL-2.0"; r.disposition = "rejected"; }),
      outcome((r) => { r.source.license = "LGPL-2.1"; }),
    ])).toEqual([gpl, gpl, gpl, gpl, "OK concept-evidence", "OK rejected", "OK candidate"]);
  });
});
