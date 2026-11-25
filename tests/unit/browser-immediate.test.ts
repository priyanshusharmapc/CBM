import { afterEach, describe, expect, it, vi } from "vitest";
import { clearImmediate, setImmediate } from "../../src/shared/browser-immediate.js";

afterEach(() => vi.unstubAllGlobals());

describe("userscript-safe immediate scheduling", () => {
  it("yields a task, preserves arguments and allows cancellation", async () => {
    const cancelled = vi.fn();
    clearImmediate(setImmediate(cancelled));
    let synchronous = true;
    const result = new Promise<{ args: number[]; synchronous: boolean }>((resolve) => {
      setImmediate((first: number, second: number) => resolve({ args: [first, second], synchronous }), 3, 7);
    });
    synchronous = false;
    expect(await result).toEqual({ args: [3, 7], synchronous: false });
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("preserves microtask ordering and supports callbacks that enqueue another task", async () => {
    const order: string[] = [];
    await new Promise<void>((resolve) => {
      setImmediate(() => {
        order.push("first");
        setImmediate(() => { order.push("second"); resolve(); });
      });
      queueMicrotask(() => order.push("microtask"));
    });
    expect(order).toEqual(["microtask", "first", "second"]);
  });

  it("falls back to native timeouts without a MessageChannel", async () => {
    vi.stubGlobal("MessageChannel", undefined);
    const cancelled = vi.fn();
    clearImmediate(setImmediate(cancelled));
    expect(await new Promise<string>((resolve) => setImmediate(resolve, "finished"))).toBe("finished");
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("does not evaluate string callbacks", () => {
    expect(() => Reflect.apply(setImmediate, undefined, ["throw new Error('must not execute')"])).toThrow(TypeError);
  });
});
