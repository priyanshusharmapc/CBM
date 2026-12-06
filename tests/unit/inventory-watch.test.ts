import { describe, expect, it } from "vitest";
import { createInventoryWatch, formatInventoryStatus, retryInventoryOnTransportFailure } from "../../src/application/inventory-watch.js";
import { isTransientTransportFailure } from "../../src/scheduler/retry-policy.js";

describe("round 7: inventory watch (Scan + run source resolution)", () => {
  it("reports HTTP 429 with a countdown and keeps the elapsed timer ticking", () => {
    let t = 0;
    let lane = { lastHttpStatus: null as number | null, retryCountdownMs: null as number | null };
    const statuses: string[] = [];
    const watch = createInventoryWatch({
      lane: { transportLane: () => lane }, stallLimitMs: 10_000, initialPhase: "Resolving signed-in source",
      stopHint: "Stop cancels the run.", stallAdvice: "retry later", now: () => t,
      setInterval: () => 1, clearInterval: () => undefined,
      onStatus: (s) => statuses.push(s.text), onStall: () => undefined,
    });
    t = 2_000; watch.tick();
    lane = { lastHttpStatus: 429, retryCountdownMs: 41_200 }; t = 3_000; watch.tick();
    expect(statuses[0]).toContain("2 s elapsed");
    expect(statuses[1]).toContain("3 s elapsed");
    expect(statuses[1]).toContain("rate-limiting requests (HTTP 429); retrying in 42 s");
    watch.stop();
  });

  it("fails with a clear 429 stall error when no progress arrives within the limit; progress resets it", () => {
    let t = 0;
    let stalled: Error | null = null;
    const watch = createInventoryWatch({
      lane: { transportLane: () => ({ lastHttpStatus: 429, retryCountdownMs: null }) }, stallLimitMs: 5_000,
      initialPhase: "Resolving signed-in source", stopHint: "", stallAdvice: "wait and start again.", now: () => t,
      setInterval: () => 1, clearInterval: () => undefined, onStatus: () => undefined, onStall: (e) => { stalled = e; },
    });
    t = 4_000; watch.progress("Listing General", 50); t = 8_000; watch.tick();
    expect(stalled).toBeNull();
    t = 9_500; watch.tick();
    expect(String((stalled as Error | null)?.message)).toMatch(/no progress for 5 s because ChatGPT kept answering HTTP 429/u);
    expect(watch.stallError()).toBe(stalled);
  });

  it("formats a non-rate-limited status", () => {
    expect(formatInventoryStatus({ phase: "Scanning", discovered: 3, lastHttpStatus: 200, retryCountdownMs: null, elapsedMs: 61_000, stopHint: "" }))
      .toEqual({ text: "Scanning · discovered 3 · 61 s elapsed", rateLimited: false });
  });

  it("retries the inventory once after 'Failed to fetch' (after waiting for connectivity) and not for other errors", async () => {
    let calls = 0; const events: string[] = [];
    const result = await retryInventoryOnTransportFailure(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return "inventory";
    }, {
      isTransportFailure: isTransientTransportFailure,
      waitForOnline: async () => { events.push("wait-online"); return true; },
      delay: async () => { events.push("delay"); },
      onRetry: (attempt) => events.push("retry-" + attempt),
    });
    expect(result).toBe("inventory");
    expect(events).toEqual(["retry-1", "wait-online", "delay"]);
    await expect(retryInventoryOnTransportFailure(async () => { throw new Error("HTTP 403"); }, {
      isTransportFailure: isTransientTransportFailure, waitForOnline: async () => true, delay: async () => undefined, onRetry: () => undefined,
    })).rejects.toThrow("HTTP 403");
    let n = 0;
    await expect(retryInventoryOnTransportFailure(async () => { n += 1; throw new TypeError("Failed to fetch"); }, {
      isTransportFailure: isTransientTransportFailure, waitForOnline: async () => true, delay: async () => undefined, onRetry: () => undefined,
    })).rejects.toThrow("Failed to fetch");
    expect(n).toBe(2);
  });
});

describe("U6d: pause-aware inventory status", () => {
  const base = { phase: "listing General", discovered: 0, lastHttpStatus: 429, retryCountdownMs: 34_000, elapsedMs: 14_000, stopHint: "Stop cancels the scan." };

  it("drops the retry countdown while paused and keeps the 429 context", () => {
    const paused = formatInventoryStatus({ ...base, paused: true });
    expect(paused.rateLimited).toBe(true);
    expect(paused.text).toContain("14 s elapsed");
    expect(paused.text).toContain("rate-limiting requests (HTTP 429)");
    expect(paused.text).toContain("Paused. No new requests are sent until you resume.");
    expect(paused.text).not.toMatch(/retrying/u);
    expect(paused.text).toContain("Stop cancels the scan.");
  });

  it("shows the countdown again once resumed", () => {
    expect(formatInventoryStatus({ ...base, paused: false }).text).toContain("retrying in 34 s");
    expect(formatInventoryStatus(base).text).toContain("retrying in 34 s");
  });

  it("notes a pause without a rate limit", () => {
    const paused = formatInventoryStatus({ phase: "Scanning", discovered: 3, lastHttpStatus: 200, retryCountdownMs: null, elapsedMs: 5_000, stopHint: "", paused: true });
    expect(paused.rateLimited).toBe(false);
    expect(paused.text).toContain("Paused. No new requests are sent until you resume.");
  });

  it("the watch reads the live pause state each tick and never changes the stall watchdog", () => {
    let t = 0;
    let paused = false;
    const texts: string[] = [];
    let stalled: Error | null = null;
    const watch = createInventoryWatch({
      lane: { transportLane: () => ({ lastHttpStatus: 429, retryCountdownMs: 9_000 }) }, stallLimitMs: 4_000,
      initialPhase: "Scanning", stopHint: "", stallAdvice: "later", now: () => t, isPaused: () => paused,
      setInterval: () => 1, clearInterval: () => undefined, onStatus: (s) => texts.push(s.text), onStall: (e) => { stalled = e; },
    });
    t = 1_000; watch.tick();
    paused = true; t = 2_000; watch.tick();
    paused = false; t = 3_000; watch.tick();
    expect(texts[0]).toContain("retrying in 9 s");
    expect(texts[1]).toContain("Paused.");
    expect(texts[2]).toContain("retrying in 9 s");
    t = 5_000; watch.tick();
    expect(stalled).not.toBeNull();
  });
});