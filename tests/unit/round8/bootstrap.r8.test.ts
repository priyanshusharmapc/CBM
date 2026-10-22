import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const events: { eventType: string; category: string; severity?: string; data?: Record<string, unknown> }[] = [];
const install = vi.fn();
vi.mock("../../../src/logging/operational-activity.js", () => ({ recordOperationalActivity: (e: (typeof events)[number]) => { events.push(e); } }));
vi.mock("../../../src/bootstrap/production-entrypoint.js", () => ({ installProductionEntrypoint: (...a: unknown[]) => install(...a) }));

const g = globalThis as Record<string, unknown>;
function fakeDoc(readyState: string, body: unknown) {
  const listeners: [string, () => void, unknown][] = [];
  return { readyState, body, addEventListener: (t: string, f: () => void, o: unknown) => listeners.push([t, f, o]), listeners };
}
beforeEach(() => { vi.resetModules(); events.length = 0; install.mockReset(); g.__CHATGPT_BACKUP_MANAGER_VERSION__ = "9.9.9-r8"; });
afterEach(() => { delete g.document; delete g.window; delete g.__CHATGPT_BACKUP_MANAGER_VERSION__; });

describe("r8 bootstrap/index", () => {
  it("without a DOM: exact scaffold state and no activity", async () => {
    const m = await import("../../../src/bootstrap/index.js");
    const s = m.getScaffoldState();
    expect(s.version).toBe("9.9.9-r8");
    expect(Object.isFrozen(s)).toBe(true);
    expect(events).toEqual([]);
    expect(install).not.toHaveBeenCalled();
  });
  it("document complete: mounts immediately with (document, window)", async () => {
    const d = fakeDoc("complete", {}); const w = { location: { pathname: "/c/fake" } };
    g.document = d; g.window = w;
    await import("../../../src/bootstrap/index.js");
    expect(install).toHaveBeenCalledTimes(1);
    expect(install.mock.calls[0]).toEqual([d, w]);
    expect(events.map((e) => e.eventType)).toEqual(["bootstrap.browser-started", "bootstrap.mount-started", "bootstrap.mount-complete"]);
    expect(events[0]!.data).toEqual({ readyState: "complete", pathname: "/c/fake", version: "9.9.9-r8" });
  });
  it("document loading: defers mount to DOMContentLoaded once", async () => {
    const d = fakeDoc("loading", {}); g.document = d; g.window = { location: { pathname: "/" } };
    await import("../../../src/bootstrap/index.js");
    expect(install).not.toHaveBeenCalled();
    expect(events.map((e) => e.eventType)).toEqual(["bootstrap.browser-started", "bootstrap.waiting-for-dom"]);
    expect(d.listeners.map(([t, , o]) => [t, o])).toEqual([["DOMContentLoaded", { once: true }]]);
    d.listeners[0]![1]();
    expect(install).toHaveBeenCalledTimes(1);
  });
  it("body unavailable: warns and does not mount", async () => {
    g.document = fakeDoc("interactive", null); g.window = { location: { pathname: "/" } };
    await import("../../../src/bootstrap/index.js");
    expect(install).not.toHaveBeenCalled();
    expect(events.map((e) => [e.eventType, e.severity])).toEqual([["bootstrap.browser-started", undefined], ["bootstrap.body-unavailable", "warn"]]);
  });
  it("mount failure: logs error details and rethrows", async () => {
    install.mockImplementation(() => { throw new TypeError("fake mount boom"); });
    g.document = fakeDoc("complete", {}); g.window = { location: { pathname: "/" } };
    await expect(import("../../../src/bootstrap/index.js")).rejects.toThrow("fake mount boom");
    const last = events.at(-1)!;
    expect([last.eventType, last.severity, last.data]).toEqual(["bootstrap.mount-failed", "error", { errorName: "TypeError", errorMessage: "fake mount boom" }]);
  });
});
