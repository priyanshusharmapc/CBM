import { describe, expect, it } from "vitest";
import { createInventoryWatch, formatInventoryStatus, retryInventoryOnTransportFailure } from "../../../src/application/inventory-watch.js";

describe("R8 inventory-watch (verified output)", () => {
  it("formats exact status strings", () => {
    const f = (s: number | null, c: number | null, e = 1999) => formatInventoryStatus({ phase: "Scan", discovered: 4, lastHttpStatus: s, retryCountdownMs: c, elapsedMs: e, stopHint: "Stop ends it." });
    expect(f(null, null)).toEqual({ text: "Scan · discovered 4 · 1 s elapsed", rateLimited: false });
    expect(f(200, null, 2000)).toEqual({ text: "Scan · discovered 4 · 2 s elapsed", rateLimited: false });
    expect(f(429, null)).toEqual({ text: "Scan · discovered 4 · 1 s elapsed · ChatGPT is rate-limiting requests (HTTP 429); retrying. Stop ends it.", rateLimited: true });
    expect(f(null, 1001)).toEqual({ text: "Scan · discovered 4 · 1 s elapsed · ChatGPT is rate-limiting requests (HTTP 429); retrying in 2 s. Stop ends it.", rateLimited: true });
    expect(f(429, 1000).text.endsWith("retrying in 1 s. Stop ends it.")).toBe(true);
  });
  it("ticks, stalls exactly after the limit, stops once", () => {
    let t = 1000; const st: string[] = []; const stalls: string[] = []; let cleared = 0;
    let lane = { lastHttpStatus: 500 as number | null, retryCountdownMs: null as number | null };
    const w = createInventoryWatch({ lane: { transportLane: () => lane }, stallLimitMs: 3000, initialPhase: "Resolve", stopHint: "", stallAdvice: "Try again.",
      onStatus: (s) => st.push(`${s.phase}|${s.discovered}|${s.elapsedMs}`), onStall: (e) => stalls.push(e.message), now: () => t, setInterval: () => "h", clearInterval: (h) => { if (h === "h") cleared += 1; } });
    t = 4000; w.tick();            // exactly at limit: no stall
    expect(stalls).toEqual([]);
    w.progress("Listing", 7); t = 7000; w.tick();
    expect(stalls).toEqual([]);
    t = 7001; w.tick();
    expect(stalls).toEqual(["Listing made no progress for 3 s (last HTTP status 500). Try again."]);
    expect(w.stallError()?.message).toBe(stalls[0]);
    w.tick(); expect(st).toEqual(["Resolve|0|3000", "Listing|7|6000", "Listing|7|6001"]);
    w.stop(); w.stop(); expect(cleared).toBe(1);
    lane = { lastHttpStatus: null, retryCountdownMs: null };
    let t2 = 0; const s2: string[] = [];
    const w2 = createInventoryWatch({ lane: { transportLane: () => lane }, stallLimitMs: 1000, initialPhase: "P", stopHint: "", stallAdvice: "A.", onStatus: () => undefined, onStall: (e) => s2.push(e.message), now: () => t2, setInterval: () => 0, clearInterval: () => undefined });
    t2 = 500; w2.responseProgress(); t2 = 1500; w2.tick(); expect(s2).toEqual([]);
    t2 = 1501; w2.tick(); expect(s2).toEqual(["P made no progress for 1 s. A."]);
    w2.stop(); t2 = 9999; w2.tick(); expect(s2.length).toBe(1);
  });
  it("retries once on transport failure, never on other errors or when aborted", async () => {
    const log: string[] = [];
    const opts = (aborted = false) => ({ isTransportFailure: (e: unknown) => (e as Error).message === "Failed to fetch", waitForOnline: async () => { log.push("wait"); return true; }, delay: async () => { log.push("delay"); }, onRetry: (a: number) => log.push("retry" + String(a)), aborted: () => aborted });
    let n = 0;
    expect(await retryInventoryOnTransportFailure(async () => { n += 1; if (n === 1) throw new Error("Failed to fetch"); return "ok"; }, opts())).toBe("ok");
    expect(log).toEqual(["retry1", "wait", "delay"]); expect(n).toBe(2);
    n = 0; await expect(retryInventoryOnTransportFailure(async () => { n += 1; throw new Error("Failed to fetch"); }, opts())).rejects.toThrow("Failed to fetch"); expect(n).toBe(2);
    n = 0; await expect(retryInventoryOnTransportFailure(async () => { n += 1; throw new Error("HTTP 401"); }, opts())).rejects.toThrow("HTTP 401"); expect(n).toBe(1);
    n = 0; await expect(retryInventoryOnTransportFailure(async () => { n += 1; throw new Error("Failed to fetch"); }, opts(true))).rejects.toThrow("Failed to fetch"); expect(n).toBe(1);
    n = 0; await expect(retryInventoryOnTransportFailure(async () => { n += 1; throw new Error("Failed to fetch"); }, { ...opts(), attempts: 3 })).rejects.toThrow(); expect(n).toBe(3);
  });
});
