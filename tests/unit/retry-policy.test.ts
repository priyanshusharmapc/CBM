import { describe, expect, it } from "vitest";

import {
  RETRY_POLICY_VERSION,
  RetryCoordinator,
  retryAfterDelayMs,
  type RetryPolicy,
  type RetryableHttpFailure,
} from "../../src/scheduler/retry-policy.js";
import type { RequestTimingPort } from "../../src/scheduler/request-timing.js";

class AdvancingTiming implements RequestTimingPort {
  now = 0;
  waits: number[] = [];

  nowMs(): number {
    return this.now;
  }

  nowIso(): string {
    return new Date(this.now).toISOString();
  }

  setTimeout(callback: () => void, delayMs: number): unknown {
    this.waits.push(delayMs);
    this.now += delayMs;
    queueMicrotask(callback);
    return Symbol("timer");
  }

  clearTimeout(): void {}
}

function policy(overrides: Partial<RetryPolicy> = {}): RetryPolicy {
  return Object.freeze({
    version: RETRY_POLICY_VERSION,
    immediateRetryCount: 1,
    lateRetryRounds: 1,
    default429CooldownMs: 10_000,
    lateRetryDelayMs: 2_000,
    ...overrides,
  });
}

function httpFailure(
  status: number,
  retryAfter: string | null = null,
): RetryableHttpFailure {
  return {
    status,
    retryAfter,
    message: "HTTP " + status,
  };
}

describe("T025 retry, cooldown, and deferred work policy", () => {
  it("honors Retry-After as a global cooldown before unrelated provider work", async () => {
    const timing = new AdvancingTiming();
    const starts: Array<{ id: string; at: number }> = [];
    let firstAttempts = 0;

    const result = await new RetryCoordinator(
      policy({ immediateRetryCount: 0, lateRetryRounds: 0 }),
      timing,
    ).runBatch([
      {
        id: "rate-limited",
        execute: async () => {
          firstAttempts += 1;
          starts.push({ id: "rate-limited", at: timing.nowMs() });
          throw httpFailure(429, "3");
        },
      },
      {
        id: "unrelated",
        execute: async () => {
          starts.push({ id: "unrelated", at: timing.nowMs() });
          return "ok";
        },
      },
    ]);

    expect(firstAttempts).toBe(1);
    expect(starts).toEqual([
      { id: "rate-limited", at: 0 },
      { id: "unrelated", at: 3_000 },
    ]);
    expect(timing.waits).toContain(3_000);
    expect(result.results).toMatchObject([
      { id: "rate-limited", state: "DEFERRED", attempts: 1 },
      { id: "unrelated", state: "SUCCEEDED", attempts: 1 },
    ]);
    expect(result.evidence[0]).toMatchObject({
      outcome: "HTTP_429",
      retryAfterMs: 3_000,
    });
  });

  it("bounds 5xx retries, defers the failing object, and lets unrelated work progress", async () => {
    const timing = new AdvancingTiming();
    const order: string[] = [];

    const result = await new RetryCoordinator(
      policy({ immediateRetryCount: 1, lateRetryRounds: 1 }),
      timing,
    ).runBatch([
      {
        id: "broken-conversation",
        execute: async (attempt) => {
          order.push("broken#" + attempt);
          throw httpFailure(500);
        },
      },
      {
        id: "healthy-conversation",
        execute: async (attempt) => {
          order.push("healthy#" + attempt);
          return "healthy";
        },
      },
    ]);

    expect(order).toEqual([
      "broken#1",
      "broken#2",
      "healthy#1",
      "broken#3",
    ]);
    expect(result.results).toMatchObject([
      {
        id: "broken-conversation",
        state: "DEFERRED",
        attempts: 3,
      },
      {
        id: "healthy-conversation",
        state: "SUCCEEDED",
        attempts: 1,
      },
    ]);
    expect(result.unresolvedIds).toEqual(["broken-conversation"]);
    expect(
      result.evidence.filter((entry) => entry.id === "broken-conversation"),
    ).toHaveLength(3);
    expect(timing.waits).toContain(2_000);
  });

  it("allows a deferred 5xx object to recover in a bounded late round", async () => {
    const timing = new AdvancingTiming();
    let attempts = 0;
    const result = await new RetryCoordinator(
      policy({ immediateRetryCount: 0, lateRetryRounds: 2 }),
      timing,
    ).runBatch([
      {
        id: "recover-late",
        execute: async () => {
          attempts += 1;
          if (attempts < 2) throw httpFailure(503);
          return "recovered";
        },
      },
    ]);

    expect(result.results).toMatchObject([
      {
        id: "recover-late",
        state: "SUCCEEDED",
        value: "recovered",
        attempts: 2,
      },
    ]);
    expect(result.unresolvedIds).toEqual([]);
  });

  it("never retries a non-retryable failure", async () => {
    const timing = new AdvancingTiming();
    let attempts = 0;
    const result = await new RetryCoordinator(policy(), timing).runBatch([
      {
        id: "bad-input",
        execute: async () => {
          attempts += 1;
          throw new Error("invalid input");
        },
      },
    ]);

    expect(attempts).toBe(1);
    expect(result.results[0]).toMatchObject({
      state: "FAILED",
      attempts: 1,
    });
    expect(result.evidence[0]?.outcome).toBe("FAILED");
  });

  it("parses Retry-After seconds and HTTP dates with a safe fallback", () => {
    expect(retryAfterDelayMs("2.5", 1_000, 9_000)).toBe(2_500);
    expect(
      retryAfterDelayMs(
        "Thu, 01 Jan 1970 00:00:05 GMT",
        1_000,
        9_000,
      ),
    ).toBe(4_000);
    expect(retryAfterDelayMs("not-a-date", 1_000, 9_000)).toBe(9_000);
    expect(retryAfterDelayMs(null, 1_000, 9_000)).toBe(9_000);
  });
});
