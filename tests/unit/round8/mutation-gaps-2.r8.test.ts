import { describe, expect, it } from "vitest";
import { LIVE_LOG_FILTER_VOCABULARY, liveLogFilterKeys } from "../../../src/ui/operational-manager.js";
import { sanitizeUrlCredentials } from "../../../src/security/privacy-redaction.js";
import { acceptedRevisionRawPath } from "../../../src/archive/revision-retention.js";
import { LocalProcessingPool } from "../../../src/workers/local-processing-pool.js";

describe("R8 mutation gaps (full-suite survivors)", () => {
  it("ui and logger events match every live filter; api events match only their own keys", () => {
    expect(liveLogFilterKeys({ category: "ui", eventType: "panel.open" })).toEqual([...LIVE_LOG_FILTER_VOCABULARY]);
    expect(liveLogFilterKeys({ category: "logger", eventType: "x" })).toEqual([...LIVE_LOG_FILTER_VOCABULARY]);
    expect(liveLogFilterKeys({ category: "api", eventType: "retry.late-round" })).toEqual(["api", "acquisition", "retry", "late", "round"]);
  });
  it("URLs without credentials are left exactly as they are; credentials are replaced", () => {
    const clean = sanitizeUrlCredentials("https://example.invalid/a?b=1");
    expect(clean.value).toBe("https://example.invalid/a?b=1");
    expect(clean.findings).toEqual([]);
    const dirty = sanitizeUrlCredentials("https://u:p@example.invalid/a");
    expect(dirty.value).toBe("https://redacted:redacted@example.invalid/a");
    expect(dirty.findings).toHaveLength(1);
  });
  it("revision paths need a positive safe integer", () => {
    expect(acceptedRevisionRawPath("C", 7)).toMatch(/^C\/Revisions\/Revision 0007\//);
    expect(() => acceptedRevisionRawPath("C", 1.5)).toThrow("positive safe integer");
    expect(() => acceptedRevisionRawPath("C", 0)).toThrow("positive safe integer");
  });
  it("buffer limits must be whole numbers of at least 1", () => {
    const factory = () => { throw new Error("factory should not be reached"); };
    expect(() => new LocalProcessingPool(factory as never, { bufferItems: 1.5 })).toThrow(RangeError);
    expect(() => new LocalProcessingPool(factory as never, { bufferBytes: 0 })).toThrow(RangeError);
  });
});
