import { describe, expect, it } from "vitest";
import { CentralRequestScheduler, createSyntheticRemoteRequestPermission, type ProviderAdmissionCoordinationOutcome } from "../../../src/scheduler/request-scheduler.js";
import { REQUEST_TIMING_POLICY_VERSION, type RequestTimingPolicy } from "../../../src/scheduler/request-timing.js";

const POLICY: RequestTimingPolicy = Object.freeze({ version: REQUEST_TIMING_POLICY_VERSION, minimumStartSpacingMs: 0, jitterMaxMs: 0,
  phaseTimeouts: Object.freeze({ inventoryMs: 60_000, conversationMs: 60_000, fileMs: 60_000 }), adaptiveSlowdownMaxLevel: 0, slowRequestFraction: 1 });
const NOW = Date.parse("2026-10-14T05:00:00.000Z");

async function outcomeFor(error: unknown): Promise<ProviderAdmissionCoordinationOutcome> {
  const outcomes: ProviderAdmissionCoordinationOutcome[] = [];
  const scheduler = new CentralRequestScheduler({
    timingPolicy: POLICY, random: () => 0,
    timing: { nowMs: () => NOW, nowIso: () => new Date(NOW).toISOString(), setTimeout: (f: () => void, ms: number) => { if (ms <= 0) queueMicrotask(f); return 1; }, clearTimeout: () => undefined },
    providerCoordination: { acquire: async () => ({ timing: { phase: "conversation", timeoutMs: 60_000, minimumSpacingMs: 0, jitterMs: 0, adaptiveSlowdownMs: 0, requiredStartGapMs: 0, delayBeforeStartMs: 0, scheduledStartAtMs: NOW } as never, adaptiveSlowdownLevel: 0, release: async (o) => { outcomes.push(o); } }) },
  });
  const h = scheduler.submit({ requestId: "r8-429", kind: "conversation-detail", permission: createSyntheticRemoteRequestPermission("fx-429"), execute: async () => { throw error; } });
  await h.result.catch(() => undefined);
  for (let i = 0; i < 20 && outcomes.length === 0; i += 1) await new Promise((r) => setTimeout(r, 1));
  scheduler.dispose();
  return outcomes[0]!;
}
const httpError = (status: number, retryAfter?: string) => Object.assign(new Error("fake http " + status), { status, ...(retryAfter === undefined ? {} : { retryAfter }) });

describe("r8 scheduler 429 cooldown propagation", () => {
  it.each([
    ["Retry-After seconds", httpError(429, "7"), NOW + 7000],
    ["Retry-After fractional seconds round up", httpError(429, "1.2"), NOW + 1200],
    ["Retry-After HTTP date", httpError(429, new Date(NOW + 30_000).toUTCString()), NOW + 30_000],
    ["Retry-After date in the past clamps to now", httpError(429, new Date(NOW - 5000).toUTCString()), NOW],
    ["missing Retry-After falls back to 60s", httpError(429), NOW + 60_000],
    ["garbage Retry-After falls back to 60s", httpError(429, "soon"), NOW + 60_000],
    ["non-429 has no cooldown", httpError(500, "7"), null],
    ["plain error has no cooldown", new Error("fake network"), null],
  ])("%s", async (_n, err, expected) => {
    const o = await outcomeFor(err);
    expect([o.outcome, o.cooldownUntilMs]).toEqual(["FAILED", expected]);
  });
});
