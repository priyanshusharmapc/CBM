import { describe, expect, it } from "vitest";

import {
  CentralRequestScheduler,
  createSyntheticRemoteRequestPermission,
  type RemoteRequestExecutionContext,
} from "../../src/scheduler/request-scheduler.js";
import {
  AdaptiveRequestSlowdown,
  DEFAULT_REQUEST_TIMING_POLICY,
  REQUEST_TIMING_POLICY_VERSION,
  RequestTimingPolicyError,
  boundedJitterMs,
  phaseForRemoteRequestKind,
  planRequestStart,
  type RequestTimingPolicy,
  type RequestTimingPort,
} from "../../src/scheduler/request-timing.js";
import {
  buildRuntimeSettings,
  requestTimingPolicyFromSettings,
} from "../../src/settings/settings-runtime.js";
import {
  SETTINGS_SCHEMA_VERSION,
  defaultSettingsValues,
  type SettingsSnapshot,
} from "../../src/settings/settings-schema.js";

function deferred<T>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeTimer {
  readonly id: number;
  readonly atMs: number;
  readonly callback: () => void;
}

class FakeTimingPort implements RequestTimingPort {
  #nowMs = 0;
  #nextId = 1;
  readonly #timers = new Map<number, FakeTimer>();

  nowMs(): number {
    return this.#nowMs;
  }

  nowIso(): string {
    return new Date(
      Date.UTC(2026, 9, 4, 0, 0, 0) +
        this.#nowMs,
    ).toISOString();
  }

  setTimeout(
    callback: () => void,
    delayMs: number,
  ): unknown {
    const id = this.#nextId;
    this.#nextId += 1;
    this.#timers.set(id, {
      id,
      atMs: this.#nowMs + delayMs,
      callback,
    });
    return id;
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") {
      this.#timers.delete(handle);
    }
  }

  advanceBy(deltaMs: number): void {
    if (
      !Number.isFinite(deltaMs) ||
      deltaMs < 0
    ) {
      throw new Error("invalid fake-time delta");
    }

    const target = this.#nowMs + deltaMs;
    while (true) {
      const due = Array.from(
        this.#timers.values(),
      )
        .filter((timer) => timer.atMs <= target)
        .sort(
          (left, right) =>
            left.atMs - right.atMs ||
            left.id - right.id,
        )[0];

      if (due === undefined) {
        break;
      }

      this.#timers.delete(due.id);
      this.#nowMs = due.atMs;
      due.callback();
    }

    this.#nowMs = target;
  }

  get pendingTimerCount(): number {
    return this.#timers.size;
  }
}

function permission(id: string) {
  return createSyntheticRemoteRequestPermission(id);
}

async function flushMicrotasks(
  turns = 8,
): Promise<void> {
  for (let index = 0; index < turns; index += 1) {
    await Promise.resolve();
  }
}

function policy(
  overrides: Partial<RequestTimingPolicy> = {},
): RequestTimingPolicy {
  return Object.freeze({
    version: REQUEST_TIMING_POLICY_VERSION,
    minimumStartSpacingMs: 2_000,
    jitterMaxMs: 1_000,
    phaseTimeouts: Object.freeze({
      inventoryMs: 90_000,
      conversationMs: 180_000,
      fileMs: 300_000,
    }),
    adaptiveSlowdownMaxLevel: 4,
    slowRequestFraction: 0.8,
    ...overrides,
  });
}

describe("T024 request spacing, jitter, adaptive slowdown, and phase timeouts", () => {
  it("reproduces the bounded injected RNG schedule exactly", () => {
    const values = [0, 0.5, 0.9995];
    let index = 0;
    const random = (): number => {
      const value = values[index];
      if (value === undefined) {
        throw new Error("RNG fixture exhausted");
      }
      index += 1;
      return value;
    };

    expect(boundedJitterMs(1_000, random)).toBe(0);
    expect(boundedJitterMs(1_000, random)).toBe(500);
    expect(boundedJitterMs(1_000, random)).toBe(1_000);

    expect(() =>
      boundedJitterMs(1_000, () => 1),
    ).toThrowError(RequestTimingPolicyError);
    expect(() =>
      boundedJitterMs(1_000, () => -0.01),
    ).toThrowError(RequestTimingPolicyError);
  });

  it("plans the first start immediately and every later gap within minimum+jitter+slowdown bounds", () => {
    const base = policy();
    const slowdown = new AdaptiveRequestSlowdown(base);

    const first = planRequestStart({
      kind: "inventory",
      policy: base,
      nowMs: 10_000,
      lastStartMs: null,
      adaptiveSlowdown: slowdown.snapshot(),
      random: () => 0.9995,
    });
    expect(first).toMatchObject({
      phase: "inventory",
      timeoutMs: 90_000,
      requiredStartGapMs: 0,
      delayBeforeStartMs: 0,
      jitterMs: 0,
    });

    const second = planRequestStart({
      kind: "conversation-detail",
      policy: base,
      nowMs: 10_000,
      lastStartMs: 10_000,
      adaptiveSlowdown: slowdown.snapshot(),
      random: () => 0.5,
    });
    expect(second).toMatchObject({
      phase: "conversation",
      timeoutMs: 180_000,
      minimumSpacingMs: 2_000,
      jitterMs: 500,
      adaptiveSlowdownMs: 0,
      requiredStartGapMs: 2_500,
      delayBeforeStartMs: 2_500,
      scheduledStartAtMs: 12_500,
    });

    slowdown.record({
      outcome: "FAILED",
      elapsedMs: 1_000,
      timeoutMs: 90_000,
    });

    const pressured = planRequestStart({
      kind: "attachment-file",
      policy: base,
      nowMs: 12_500,
      lastStartMs: 12_500,
      adaptiveSlowdown: slowdown.snapshot(),
      random: () => 0,
    });
    expect(pressured).toMatchObject({
      phase: "file",
      timeoutMs: 300_000,
      minimumSpacingMs: 2_000,
      jitterMs: 0,
      adaptiveSlowdownMs: 2_000,
      requiredStartGapMs: 4_000,
    });
  });

  it("maps T027 effective settings into the T024 timing policy", () => {
    const values = {
      ...defaultSettingsValues(),
      "acquisition.requestSpacingMs": 2_500,
      "acquisition.jitterMaxMs": 750,
      "acquisition.inventoryTimeoutMs": 91_000,
      "acquisition.conversationTimeoutMs": 181_000,
      "acquisition.fileTimeoutMs": 301_000,
    };
    const snapshot: SettingsSnapshot = Object.freeze({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      values: Object.freeze(values),
    });

    const runtime = buildRuntimeSettings(snapshot);
    expect(
      requestTimingPolicyFromSettings(runtime),
    ).toEqual({
      version: REQUEST_TIMING_POLICY_VERSION,
      minimumStartSpacingMs: 2_500,
      jitterMaxMs: 750,
      phaseTimeouts: {
        inventoryMs: 91_000,
        conversationMs: 181_000,
        fileMs: 301_000,
      },
      adaptiveSlowdownMaxLevel: 4,
      slowRequestFraction: 0.8,
    });
  });

  it("enforces deterministic start-to-start spacing inside the central scheduler", async () => {
    const timing = new FakeTimingPort();
    const rng = [0, 0.9995];
    let rngIndex = 0;
    const scheduler = new CentralRequestScheduler({
      timingPolicy: policy(),
      timing,
      random: () => {
        const value = rng[rngIndex] ?? 0;
        rngIndex += 1;
        return value;
      },
    });
    const starts: number[] = [];

    const submit = (id: string) =>
      scheduler.submit({
        requestId: id,
        kind: "conversation-detail",
        permission: permission(id),
        execute: async () => {
          starts.push(timing.nowMs());
          return id;
        },
      });

    const first = submit("paced-1");
    const second = submit("paced-2");
    const third = submit("paced-3");

    await expect(first.result).resolves.toBe("paced-1");
    expect(starts).toEqual([0]);
    expect(scheduler.snapshot()).toMatchObject({
      pacingRequestId: "paced-2",
      pacingDelayMs: 2_000,
      running: 0,
      queued: 2,
    });

    timing.advanceBy(1_999);
    expect(starts).toEqual([0]);
    timing.advanceBy(1);
    expect(starts).toEqual([0, 2_000]);
    await expect(second.result).resolves.toBe("paced-2");

    expect(scheduler.snapshot()).toMatchObject({
      pacingRequestId: "paced-3",
      pacingDelayMs: 3_000,
    });
    timing.advanceBy(2_999);
    expect(starts).toEqual([0, 2_000]);
    timing.advanceBy(1);
    expect(starts).toEqual([0, 2_000, 5_000]);
    await expect(third.result).resolves.toBe("paced-3");

    const waits = scheduler
      .snapshot()
      .events.filter(
        (event) => event.event === "PACING_WAIT",
      );
    expect(
      waits.map((event) => ({
        requestId: event.requestId,
        jitterMs: event.jitterMs,
        adaptiveSlowdownMs:
          event.adaptiveSlowdownMs,
      })),
    ).toEqual([
      {
        requestId: "paced-2",
        jitterMs: 0,
        adaptiveSlowdownMs: 0,
      },
      {
        requestId: "paced-3",
        jitterMs: 1_000,
        adaptiveSlowdownMs: 0,
      },
    ]);

    scheduler.dispose();
    expect(timing.pendingTimerCount).toBe(0);
  });

  it("selects the correct finite timeout for every remote request phase", async () => {
    const cases = [
      {
        kind: "inventory" as const,
        phase: "inventory",
        timeoutMs: 90_000,
      },
      {
        kind: "conversation-page" as const,
        phase: "conversation",
        timeoutMs: 180_000,
      },
      {
        kind: "project-source-file" as const,
        phase: "file",
        timeoutMs: 300_000,
      },
    ];

    for (const item of cases) {
      const timing = new FakeTimingPort();
      const scheduler = new CentralRequestScheduler({
        timingPolicy: DEFAULT_REQUEST_TIMING_POLICY,
        timing,
        random: () => 0,
      });
      let context:
        | RemoteRequestExecutionContext
        | undefined;

      const handle = scheduler.submit({
        requestId: "timeout-" + item.phase,
        kind: item.kind,
        permission: permission(item.phase),
        execute: async (candidate) => {
          context = candidate;
          await new Promise<void>((resolve, reject) => {
            candidate.signal.addEventListener(
              "abort",
              () => {
                reject(candidate.signal.reason);
              },
              { once: true },
            );
          });
          return "never";
        },
      });

      expect(context).toMatchObject({
        phase: item.phase,
        timeoutMs: item.timeoutMs,
      });

      timing.advanceBy(item.timeoutMs - 1);
      expect(handle.snapshot().state).toBe("RUNNING");
      timing.advanceBy(1);

      await expect(handle.result).rejects.toMatchObject({
        code: "REMOTE_REQUEST_TIMEOUT",
      });
      await Promise.resolve();

      expect(handle.snapshot()).toMatchObject({
        state: "CANCELLED",
        timedOut: true,
        phase: item.phase,
        timeoutMs: item.timeoutMs,
      });
      expect(
        scheduler
          .snapshot()
          .events.some(
            (event) =>
              event.event ===
                "TIMEOUT_REQUESTED" &&
              event.requestId ===
                "timeout-" + item.phase,
          ),
      ).toBe(true);

      scheduler.dispose();
      expect(timing.pendingTimerCount).toBe(0);
    }
  });

  it("terminalizes a timed-out caller while retaining the sole provider slot until an ignoring executor settles", async () => {
    const timing = new FakeTimingPort();
    const firstGate = deferred<string>();
    const secondGate = deferred<string>();
    const starts: string[] = [];
    const scheduler = new CentralRequestScheduler({
      timingPolicy: policy({
        minimumStartSpacingMs: 0,
        jitterMaxMs: 0,
        phaseTimeouts: Object.freeze({
          inventoryMs: 100,
          conversationMs: 100,
          fileMs: 100,
        }),
        adaptiveSlowdownMaxLevel: 0,
      }),
      timing,
      random: () => 0,
    });

    const first = scheduler.submit({
      requestId: "ignore-timeout-1",
      kind: "conversation-detail",
      permission: permission("ignore-timeout-1"),
      execute: async (context) => {
        starts.push(context.requestId);
        return firstGate.promise;
      },
    });
    const second = scheduler.submit({
      requestId: "ignore-timeout-2",
      kind: "conversation-detail",
      permission: permission("ignore-timeout-2"),
      execute: async (context) => {
        starts.push(context.requestId);
        return secondGate.promise;
      },
    });

    timing.advanceBy(100);
    await expect(first.result).rejects.toMatchObject({
      code: "REMOTE_REQUEST_TIMEOUT",
    });

    expect(starts).toEqual(["ignore-timeout-1"]);
    expect(scheduler.snapshot()).toMatchObject({
      running: 1,
      queued: 1,
      cancelled: 1,
      maxObservedRunning: 1,
    });

    firstGate.resolve("late-first");
    await flushMicrotasks();

    expect(starts).toEqual([
      "ignore-timeout-1",
      "ignore-timeout-2",
    ]);
    expect(scheduler.snapshot()).toMatchObject({
      running: 1,
      queued: 0,
      maxObservedRunning: 1,
    });

    secondGate.resolve("second");
    await expect(second.result).resolves.toBe("second");
    expect(scheduler.snapshot().maxObservedRunning).toBe(1);
    scheduler.dispose();
  });

  it("adapts spacing after failures/timeouts and decays after fast success without implementing Retry-After", async () => {
    const timing = new FakeTimingPort();
    const scheduler = new CentralRequestScheduler({
      timingPolicy: policy({
        jitterMaxMs: 0,
      }),
      timing,
      random: () => 0,
    });
    const starts: number[] = [];

    const failed = scheduler.submit({
      requestId: "pressure-1",
      kind: "inventory",
      permission: permission("pressure-1"),
      execute: async () => {
        starts.push(timing.nowMs());
        throw new Error("synthetic failure");
      },
    });
    const next = scheduler.submit({
      requestId: "pressure-2",
      kind: "inventory",
      permission: permission("pressure-2"),
      execute: async () => {
        starts.push(timing.nowMs());
        return "recovered";
      },
    });

    await expect(failed.result).rejects.toThrow(
      "synthetic failure",
    );
    expect(scheduler.snapshot()).toMatchObject({
      adaptiveSlowdownLevel: 1,
      adaptiveSlowdownExtraMs: 2_000,
      pacingRequestId: "pressure-2",
      pacingDelayMs: 4_000,
    });

    timing.advanceBy(3_999);
    expect(starts).toEqual([0]);
    timing.advanceBy(1);
    expect(starts).toEqual([0, 4_000]);
    await expect(next.result).resolves.toBe("recovered");

    expect(scheduler.snapshot()).toMatchObject({
      adaptiveSlowdownLevel: 0,
      adaptiveSlowdownExtraMs: 0,
    });
    expect(
      scheduler
        .snapshot()
        .events.filter(
          (event) =>
            event.requestId === "pressure-2" &&
            event.event === "PACING_WAIT",
        )[0],
    ).toMatchObject({
      adaptiveSlowdownMs: 2_000,
      jitterMs: 0,
    });

    scheduler.dispose();
  });

  it("maps all current request kinds to one finite phase", () => {
    expect(phaseForRemoteRequestKind("inventory")).toBe(
      "inventory",
    );
    expect(
      phaseForRemoteRequestKind(
        "other-provider-read",
      ),
    ).toBe("inventory");
    expect(
      phaseForRemoteRequestKind(
        "conversation-detail",
      ),
    ).toBe("conversation");
    expect(
      phaseForRemoteRequestKind("conversation-page"),
    ).toBe("conversation");
    expect(
      phaseForRemoteRequestKind("attachment-file"),
    ).toBe("file");
    expect(
      phaseForRemoteRequestKind("project-source-file"),
    ).toBe("file");
  });
});
