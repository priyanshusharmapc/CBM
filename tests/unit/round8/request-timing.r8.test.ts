import { describe, expect, it } from "vitest";
import { AdaptiveRequestSlowdown, REQUEST_TIMING_POLICY_VERSION, RequestTimingPolicyError, type RequestTimingPolicy } from "../../../src/scheduler/request-timing.js";

const POLICY: RequestTimingPolicy = Object.freeze({ version: REQUEST_TIMING_POLICY_VERSION, minimumStartSpacingMs: 1000, jitterMaxMs: 0,
  phaseTimeouts: Object.freeze({ inventoryMs: 10_000, conversationMs: 10_000, fileMs: 10_000 }), adaptiveSlowdownMaxLevel: 3, slowRequestFraction: 0.5 });

describe("r8 adaptive slowdown", () => {
  it("slow success at exactly the fraction raises the level; just under does not; fast success lowers it", () => {
    const s = new AdaptiveRequestSlowdown(POLICY);
    expect(s.record({ outcome: "SUCCESS", elapsedMs: 4999, timeoutMs: 10_000 }).level).toBe(0);
    expect(s.record({ outcome: "SUCCESS", elapsedMs: 5000, timeoutMs: 10_000 })).toEqual({ level: 1, maximumLevel: 3, extraSpacingMs: 1000 });
    expect(s.record({ outcome: "FAILED", elapsedMs: 1, timeoutMs: 10_000 }).level).toBe(2);
    expect(s.record({ outcome: "TIMED_OUT", elapsedMs: 10_000, timeoutMs: 10_000 }).level).toBe(3);
    expect(s.record({ outcome: "FAILED", elapsedMs: 1, timeoutMs: 10_000 }).level).toBe(3);
    expect(s.record({ outcome: "SUCCESS", elapsedMs: 1, timeoutMs: 10_000 })).toEqual({ level: 2, maximumLevel: 3, extraSpacingMs: 2000 });
  });
  it("a non-success outcome that is slow is pressure only via its own class", () => {
    const s = new AdaptiveRequestSlowdown(POLICY);
    expect(s.record({ outcome: "CANCELLED" as never, elapsedMs: 9000, timeoutMs: 10_000 }).level).toBe(0);
  });
  it.each([[-1, 10], [Number.NaN, 10], [Infinity, 10], [1, 0], [1, -5]])("rejects elapsed=%s timeout=%s", (e, t) => {
    const s = new AdaptiveRequestSlowdown(POLICY);
    expect(() => s.record({ outcome: "SUCCESS", elapsedMs: e, timeoutMs: t })).toThrow(RequestTimingPolicyError);
  });
  it("elapsed 0 is accepted", () => {
    expect(new AdaptiveRequestSlowdown(POLICY).record({ outcome: "SUCCESS", elapsedMs: 0, timeoutMs: 1 }).level).toBe(0);
  });
});
