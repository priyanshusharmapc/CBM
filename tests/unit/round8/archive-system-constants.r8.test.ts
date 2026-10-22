import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { stringifyDeterministicJson } from "../../../src/shared/deterministic-json.js";
import { METHODOLOGY_ADAPTATIONS } from "../../../src/interop/archive-system/methodology.js";
import { SOURCE_REGISTER_ENTRIES } from "../../../src/interop/archive-system/source-register.js";
import * as P from "../../../src/interop/archive-system/external-harness-protocol.js";

const h = (v: unknown) => createHash("sha256").update(stringifyDeterministicJson(v)).digest("hex");
// Pinned on round 8 (box commit 2388161). Any edit to these self-describing archive documents
// changes what every new archive writes, so it must be a deliberate, reviewed change.
describe("R8 Archive System constant documents (verified output)", () => {
  it("methodology adaptations: exact paths and content hash", () => {
    expect(Object.keys(METHODOLOGY_ADAPTATIONS)).toEqual([
      "Archive System/methodology/canonical-semantic-document-authoring.md",
      "Archive System/methodology/master-file-table-methodology.md",
      "Archive System/methodology/master-file-table-operating-contract.md"]);
    expect(h(METHODOLOGY_ADAPTATIONS)).toBe("b90dadc1c8c154f2081a0ab8d069793a04f213bae5014ef993692147a071738b");
  });
  it("source register: 12 unique entries, bundled ones point at shipped methodology files", () => {
    expect(SOURCE_REGISTER_ENTRIES.length).toBe(12);
    expect(new Set(SOURCE_REGISTER_ENTRIES.map((e) => e.id)).size).toBe(12);
    for (const e of SOURCE_REGISTER_ENTRIES.filter((x) => x.id.startsWith("kb:") && x.disposition === "bundled-adaptation")) {
      expect(Object.keys(METHODOLOGY_ADAPTATIONS)).toContain(e.bundledLocalPath);
    }
    expect(h(SOURCE_REGISTER_ENTRIES)).toBe("ff7231f0b8fe04850bd2be9eb70d06656689aba72250a61096674a4a3cf112d4");
  });
  it("external harness protocol: operations, paths and hashes", () => {
    expect(P.EXTERNAL_HARNESS_OPERATION_IDS).toEqual(["validate-archive", "render-deterministic", "plan-path", "resolve-collision", "update-index", "update-integrity", "write-semantic", "verify-output"]);
    expect([P.EXTERNAL_HARNESS_PROTOCOL_PATH, P.EXTERNAL_HARNESS_PROTOCOL_SCHEMA_PATH]).toEqual(["Archive System/external-harness-protocol.json", "Archive System/schemas/external-harness-protocol.schema.json"]);
    expect(Object.keys(P.EXTERNAL_HARNESS_PROTOCOL)).toEqual(["protocolVersion", "languageNeutral", "bootstrap", "producerNeutrality", "ownership", "operations", "semanticWrite", "deterministicWrite", "recognition"]);
    const opIds = (P.EXTERNAL_HARNESS_PROTOCOL.operations as ReadonlyArray<{ id: string }>).map((o) => o.id);
    expect(opIds).toEqual([...P.EXTERNAL_HARNESS_OPERATION_IDS]);
    expect(h(P.EXTERNAL_HARNESS_PROTOCOL)).toBe("75a39488a8196eced911398957d0815e278b867ba7d5fc003b59facfded16057");
    expect(h(P.EXTERNAL_HARNESS_PROTOCOL_JSON_SCHEMA)).toBe("338706f54b4307e6911a795c1a40438c2739b3d73a11eace99c091ffd3514e91");
  });
});
