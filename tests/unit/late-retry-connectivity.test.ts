import { describe, expect, it } from "vitest";

import type { ChatGptLiveClient, ChatGptLiveInventory } from "../../src/acquisition/chatgpt-live-client.js";
import {
  createProgressiveProductionLiveSource,
  createWindowConnectivityPort,
  type LateRetryConnectivityPort,
} from "../../src/application/production-live-source.js";
import { RETRY_POLICY_VERSION } from "../../src/scheduler/retry-policy.js";

const emptyInventory = Object.freeze({
  general: Object.freeze([]), archived: Object.freeze([]), starred: Object.freeze([]),
  projects: Object.freeze([]), projectConversations: new Map(), paginationProofs: Object.freeze([]),
}) as unknown as ChatGptLiveInventory;

function source(connectivity: LateRetryConnectivityPort, signal?: AbortSignal) {
  return createProgressiveProductionLiveSource({
    client: {} as ChatGptLiveClient,
    inventory: emptyInventory,
    conversationIds: ["conversation-a"],
    retryPolicy: Object.freeze({
      version: RETRY_POLICY_VERSION, immediateRetryCount: 0, lateRetryRounds: 1,
      default429CooldownMs: 1, lateRetryDelayMs: 1,
    }),
    ...(signal === undefined ? {} : { signal }),
    connectivity,
  });
}

function fakeWindow(onLine: boolean) {
  const target = new EventTarget();
  const win = {
    navigator: { onLine },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown as number,
    clearTimeout: (id: number) => clearTimeout(id),
    goOnline() { win.navigator.onLine = true; target.dispatchEvent(new Event("online")); },
  };
  return win;
}

describe("round 5: late retry round waits for connectivity (AUD-007 + offline)", () => {
  it("does not start the late round while offline; starts it when the browser comes back online", async () => {
    const win = fakeWindow(false);
    const port = createWindowConnectivityPort(win as never, 60_000);
    let resolved = false;
    const round = source(port).deferredRetryController.beforeRound(1).then(() => { resolved = true; });
    await new Promise((r) => setTimeout(r, 30));
    expect(resolved).toBe(false);
    win.goOnline();
    await round;
    expect(resolved).toBe(true);
  });

  it("is bounded: an offline wait expires and the round proceeds", async () => {
    const win = fakeWindow(false);
    const port = createWindowConnectivityPort(win as never, 20);
    await expect(source(port).deferredRetryController.beforeRound(1)).resolves.toBeUndefined();
  });

  it("does not wait when already online, and abort ends the wait", async () => {
    let waited = 0;
    const online: LateRetryConnectivityPort = { maxWaitMs: 1, isOnline: () => true, async waitForOnline() { waited += 1; return true; } };
    await source(online).deferredRetryController.beforeRound(1);
    expect(waited).toBe(0);
    const win = fakeWindow(false);
    const controller = new AbortController();
    const port = createWindowConnectivityPort(win as never, 60_000);
    const pending = port.waitForOnline(controller.signal, 60_000);
    controller.abort();
    await expect(pending).resolves.toBe(false);
  });
});
