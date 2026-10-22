import { describe, expect, it } from "vitest";

import {
  createBrowserProviderAdmissionCoordinationPort,
  BROWSER_PROVIDER_COORDINATION_STORAGE_KEY,
} from "../../src/scheduler/browser-provider-coordination.js";
import {
  REQUEST_TIMING_POLICY_VERSION,
  type RequestTimingPolicy,
} from "../../src/scheduler/request-timing.js";

const POLICY: RequestTimingPolicy = Object.freeze({
  version: REQUEST_TIMING_POLICY_VERSION,
  minimumStartSpacingMs: 100,
  jitterMaxMs: 0,
  phaseTimeouts: Object.freeze({
    inventoryMs: 1_000,
    conversationMs: 1_000,
    fileMs: 1_000,
  }),
  adaptiveSlowdownMaxLevel: 3,
  slowRequestFraction: 0.8,
});

class MemoryStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

class SerialLockManager {
  #tail: Promise<unknown> = Promise.resolve();

  request<T>(
    _name: string,
    _options: LockOptions,
    callback: (lock: Lock | null) => Promise<T> | T,
  ): Promise<T> {
    const run = this.#tail.then(() =>
      callback({ name: "provider", mode: "exclusive" } as Lock),
    );
    this.#tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function navigatorWithLocks(
  locks: SerialLockManager,
): Navigator {
  return {
    locks,
  } as unknown as Navigator;
}

describe("browser provider admission coordination", () => {
  it("serializes provider execution across independent tab coordinators", async () => {
    const storage = new MemoryStorage();
    const locks = new SerialLockManager();
    const firstPort =
      createBrowserProviderAdmissionCoordinationPort({
        navigatorValue: navigatorWithLocks(locks),
        storage,
        nowMs: () => 1_000,
        wait: async () => undefined,
      });
    const secondPort =
      createBrowserProviderAdmissionCoordinationPort({
        navigatorValue: navigatorWithLocks(locks),
        storage,
        nowMs: () => 1_000,
        wait: async () => undefined,
      });

    const firstLease = await firstPort.acquire({
      kind: "conversation-detail",
      timingPolicy: POLICY,
      random: () => 0,
      signal: new AbortController().signal,
    });

    let secondGranted = false;
    const secondPromise = secondPort
      .acquire({
        kind: "conversation-detail",
        timingPolicy: POLICY,
        random: () => 0,
        signal: new AbortController().signal,
      })
      .then((lease) => {
        secondGranted = true;
        return lease;
      });

    await Promise.resolve();
    await Promise.resolve();
    expect(secondGranted).toBe(false);

    await firstLease.release({
      outcome: "SUCCESS",
      elapsedMs: 10,
      timeoutMs: 1_000,
    });

    const secondLease = await secondPromise;
    expect(secondGranted).toBe(true);
    await secondLease.release({
      outcome: "SUCCESS",
      elapsedMs: 10,
      timeoutMs: 1_000,
    });
  });

  it("honors a persisted Retry-After cooldown across tab coordinators", async () => {
    const storage = new MemoryStorage();
    const locks = new SerialLockManager();
    let clockMs = 1_000;
    const waits: number[] = [];
    const options = {
      navigatorValue: navigatorWithLocks(locks),
      storage,
      nowMs: () => clockMs,
      wait: async (
        delayMs: number,
        _signal: AbortSignal,
      ): Promise<void> => {
        waits.push(delayMs);
        clockMs += delayMs;
      },
    };
    const firstPort =
      createBrowserProviderAdmissionCoordinationPort(options);
    const secondPort =
      createBrowserProviderAdmissionCoordinationPort(options);

    const firstLease = await firstPort.acquire({
      kind: "conversation-detail",
      timingPolicy: POLICY,
      random: () => 0,
      signal: new AbortController().signal,
    });
    await firstLease.release({
      outcome: "FAILED",
      elapsedMs: 10,
      timeoutMs: 1_000,
      cooldownUntilMs: 4_000,
    });

    clockMs = 1_100;
    const secondLease = await secondPort.acquire({
      kind: "conversation-detail",
      timingPolicy: POLICY,
      random: () => 0,
      signal: new AbortController().signal,
    });

    expect(waits).toContain(2_900);
    expect(secondLease.timing.scheduledStartAtMs).toBe(4_000);
    await secondLease.release({
      outcome: "SUCCESS",
      elapsedMs: 10,
      timeoutMs: 1_000,
    });
  });

  it("shares minimum spacing and adaptive slowdown state across tabs", async () => {
    const storage = new MemoryStorage();
    const locks = new SerialLockManager();
    let clockMs = 1_000;
    const waits: number[] = [];
    const options = {
      navigatorValue: navigatorWithLocks(locks),
      storage,
      nowMs: () => clockMs,
      wait: async (
        delayMs: number,
        _signal: AbortSignal,
      ): Promise<void> => {
        waits.push(delayMs);
        clockMs += delayMs;
      },
    };
    const firstPort =
      createBrowserProviderAdmissionCoordinationPort(
        options,
      );
    const secondPort =
      createBrowserProviderAdmissionCoordinationPort(
        options,
      );

    const firstLease = await firstPort.acquire({
      kind: "conversation-detail",
      timingPolicy: POLICY,
      random: () => 0,
      signal: new AbortController().signal,
    });
    expect(firstLease.adaptiveSlowdownLevel).toBe(0);
    expect(firstLease.timing.delayBeforeStartMs).toBe(0);

    await firstLease.release({
      outcome: "FAILED",
      elapsedMs: 10,
      timeoutMs: 1_000,
    });

    clockMs = 1_010;
    const secondLease = await secondPort.acquire({
      kind: "conversation-detail",
      timingPolicy: POLICY,
      random: () => 0,
      signal: new AbortController().signal,
    });

    expect(secondLease.adaptiveSlowdownLevel).toBe(1);
    expect(secondLease.timing.adaptiveSlowdownMs).toBe(100);
    expect(secondLease.timing.delayBeforeStartMs).toBe(190);
    expect(waits).toEqual([0, 190]);

    await secondLease.release({
      outcome: "SUCCESS",
      elapsedMs: 10,
      timeoutMs: 1_000,
    });

    const persisted = Array.from(
      storage.values.values(),
    ).map((value) => JSON.parse(value) as {
      adaptiveSlowdownLevel: number;
      lastStartMs: number | null;
    });
    expect(persisted.at(-1)).toMatchObject({
      adaptiveSlowdownLevel: 0,
      lastStartMs: 1_200,
    });
  });
});

describe("R8 persisted coordination state validation (mutation gap)", () => {
  const KEY = BROWSER_PROVIDER_COORDINATION_STORAGE_KEY;
  const acquireWith = async (state: unknown) => {
    const storage = new MemoryStorage();
    storage.setItem(KEY, JSON.stringify(state));
    const port = createBrowserProviderAdmissionCoordinationPort({ navigatorValue: navigatorWithLocks(new SerialLockManager()), storage, nowMs: () => 5_000, wait: async () => undefined });
    try {
      const lease = await port.acquire({ kind: "conversation-detail", timingPolicy: POLICY, random: () => 0, signal: new AbortController().signal });
      await lease.release({ outcome: "SUCCESS", elapsedMs: 1, timeoutMs: 1_000 });
      return "ok";
    } catch (e) { return (e as Error).message; }
  };
  it.each([
    [{ schemaVersion: 1, lastStartMs: null, adaptiveSlowdownLevel: 0, cooldownUntilMs: null }, "ok"],
    [{ schemaVersion: 1, lastStartMs: 0, adaptiveSlowdownLevel: 3, cooldownUntilMs: 0 }, "ok"],
    [{ schemaVersion: 1, lastStartMs: -5, adaptiveSlowdownLevel: 0, cooldownUntilMs: null }, "cross-tab provider coordination state is invalid"],
    [{ schemaVersion: 1, lastStartMs: null, adaptiveSlowdownLevel: 4, cooldownUntilMs: null }, "cross-tab provider coordination state is invalid"],
    [{ schemaVersion: 1, lastStartMs: null, adaptiveSlowdownLevel: 0, cooldownUntilMs: -1 }, "cross-tab provider coordination state is invalid"],
    [{ schemaVersion: 2, lastStartMs: null, adaptiveSlowdownLevel: 0, cooldownUntilMs: null }, "cross-tab provider coordination state is invalid"],
  ])("state %# -> %s", async (state, expected) => {
    expect(await acquireWith(state)).toBe(expected);
  });
});
