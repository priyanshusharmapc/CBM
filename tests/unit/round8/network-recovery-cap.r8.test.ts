import { describe, expect, it } from "vitest";

import type { ChatGptLiveClient, ChatGptLiveInventory } from "../../../src/acquisition/chatgpt-live-client.js";
import {
  createProgressiveProductionLiveSource,
  MAX_NETWORK_RECOVERY_ROUNDS,
} from "../../../src/application/production-live-source.js";
import { RETRY_POLICY_VERSION } from "../../../src/scheduler/retry-policy.js";

const inventory = Object.freeze({
  general: Object.freeze([]), archived: Object.freeze([]), starred: Object.freeze([]),
  projects: Object.freeze([]), projectConversations: new Map(), paginationProofs: Object.freeze([]),
}) as unknown as ChatGptLiveInventory;
const policy = Object.freeze({
  version: RETRY_POLICY_VERSION, immediateRetryCount: 1, lateRetryRounds: 1,
  default429CooldownMs: 1, lateRetryDelayMs: 1,
});
const offlineClient = {
  async fetchCandidate() { throw new TypeError("Failed to fetch"); },
  async downloadFile() { return new Uint8Array(); },
} as unknown as ChatGptLiveClient;

async function deferredOffline(signal?: AbortSignal) {
  const source = createProgressiveProductionLiveSource({
    client: offlineClient, inventory, conversationIds: ["conversation-offline-r8j"], retryPolicy: policy,
    ...(signal === undefined ? {} : { signal }),
  });
  try { const lease = await source.acquireConversation("conversation-offline-r8j"); await lease.release(); } catch { /* deferred */ }
  return source;
}

describe("R8J gap: network-recovery rounds are bounded and stop on abort", () => {
  it("grants exactly MAX_NETWORK_RECOVERY_ROUNDS rounds, then refuses; the round window follows the grants", async () => {
    const source = await deferredOffline();
    const c = source.deferredRetryController;
    expect(MAX_NETWORK_RECOVERY_ROUNDS).toBe(3);
    expect([1, 2, 3, 4, 5].map(() => c.grantNetworkRecoveryRound?.())).toEqual([true, true, true, false, false]);
    await expect(c.beforeRound(1 + 3 + 1)).rejects.toThrow(new RangeError("late retry round is outside the configured policy"));
  });

  it("an aborted run is never granted a recovery round even with network deferrals pending", async () => {
    const controller = new AbortController();
    const source = await deferredOffline(controller.signal);
    controller.abort();
    const c = source.deferredRetryController;
    expect([c.canRetry(), c.grantNetworkRecoveryRound?.(), c.grantNetworkRecoveryRound?.()]).toEqual([false, false, false]);
    await expect(c.beforeRound(2)).rejects.toThrow(new RangeError("late retry round is outside the configured policy"));
  });
});
