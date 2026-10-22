import { describe, expect, it } from "vitest";
import {
  compareCodeUnitStrings,
  deterministicJsonEquivalent,
  sortDeterministicJsonValue,
  stringifyDeterministicJson,
} from "../../../src/shared/deterministic-json.js";

describe("R8 deterministic-json (verified output)", () => {
  it("orders keys by UTF-16 code unit, recursively, inside arrays", () => {
    const input = { b: 1, a: { z: [ { y: 2, x: 1 } ], "Ä": 0, A: true }, "10": null, "2": "s" };
    expect(stringifyDeterministicJson(input)).toBe(
      // R8 finding F-01: integer-like keys follow JS property order (numeric), not code-unit
      // order ("10" < "2"). Deterministic within JS; kept for archive-hash compatibility.
      '{"2":"s","10":null,"a":{"A":true,"z":[{"x":1,"y":2}],"Ä":0},"b":1}',
    );
    expect(stringifyDeterministicJson({ b: [3, 1], a: "x" }, 2)).toBe('{\n  "a": "x",\n  "b": [\n    3,\n    1\n  ]\n}');
  });
  it("compares code units, not locale", () => {
    expect(["b", "a", "B", "é", "e"].sort(compareCodeUnitStrings)).toEqual(["B", "a", "b", "e", "é"]);
    expect(compareCodeUnitStrings("a", "a")).toBe(0);
    expect(compareCodeUnitStrings("a", "b")).toBe(-1);
    expect(compareCodeUnitStrings("b", "a")).toBe(1);
  });
  it("rejects every non-JSON value with the exact message", () => {
    expect(() => stringifyDeterministicJson({ a: Number.NaN })).toThrow("deterministic JSON cannot contain non-finite numbers");
    expect(() => stringifyDeterministicJson({ a: Infinity })).toThrow("non-finite");
    expect(() => stringifyDeterministicJson({ a: undefined })).toThrow("deterministic JSON cannot contain undefined values");
    expect(() => stringifyDeterministicJson(() => 1)).toThrow("deterministic JSON requires JSON-compatible values");
    expect(() => stringifyDeterministicJson(1n)).toThrow("JSON-compatible");
    const cyc: Record<string, unknown> = {}; cyc.self = cyc;
    expect(() => stringifyDeterministicJson(cyc)).toThrow("deterministic JSON cannot contain cycles");
  });
  it("allows the same object twice when it is not a cycle", () => {
    const shared = { k: 1 };
    expect(stringifyDeterministicJson({ a: shared, b: shared })).toBe('{"a":{"k":1},"b":{"k":1}}');
  });
  it("equivalence ignores key order but not values", () => {
    expect(deterministicJsonEquivalent({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
    expect(deterministicJsonEquivalent({ a: 1 }, { a: 2 })).toBe(false);
    expect(Object.getPrototypeOf(sortDeterministicJsonValue({ a: 1 }))).toBe(null);
  });
});
