import { describe, expect, it } from "vitest";

import {
  authorizeManualResume,
  type ResumableRunSnapshot,
} from "../../src/application/manual-resume.js";
import {
  CentralRequestScheduler,
  RemoteRequestSchedulerError,
  assertCentralSchedulerAdmission,
  createLiveChatGptRemoteRequestPermission,
  createSyntheticRemoteRequestPermission,
  type RemoteRequestExecutionContext,
} from "../../src/scheduler/request-scheduler.js";
import {
  REQUEST_TIMING_POLICY_VERSION,
  type RequestTimingPolicy,
} from "../../src/scheduler/request-timing.js";
import {
  LocalProcessingPool,
  type LocalProcessingWorkerTransport,
} from "../../src/workers/local-processing-pool.js";
import {
  LOCAL_PROCESSING_PROTOCOL_VERSION,
  type LocalProcessingWorkerRequest,
  type LocalProcessingWorkerResponse,
} from "../../src/workers/local-processing-protocol.js";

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

function syntheticPermission(id: string) {
  return createSyntheticRemoteRequestPermission(id);
}

const IMMEDIATE_TEST_TIMING_POLICY: RequestTimingPolicy =
  Object.freeze({
    version: REQUEST_TIMING_POLICY_VERSION,
    minimumStartSpacingMs: 0,
    jitterMaxMs: 0,
    phaseTimeouts: Object.freeze({
      inventoryMs: 60_000,
      conversationMs: 60_000,
      fileMs: 60_000,
    }),
    adaptiveSlowdownMaxLevel: 0,
    slowRequestFraction: 1,
  });

function testScheduler(): CentralRequestScheduler {
  return new CentralRequestScheduler({
    timingPolicy: IMMEDIATE_TEST_TIMING_POLICY,
    random: () => 0,
  });
}

function testSchedulerAt(
  nowIso: string,
): CentralRequestScheduler {
  const nowMs = Date.parse(nowIso);
  return new CentralRequestScheduler({
    timingPolicy: IMMEDIATE_TEST_TIMING_POLICY,
    random: () => 0,
    timing: {
      nowMs: () => nowMs,
      nowIso: () => nowIso,
      setTimeout: (callback, delayMs) =>
        globalThis.setTimeout(callback, delayMs),
      clearTimeout: (handle) =>
        globalThis.clearTimeout(
          handle as ReturnType<typeof setTimeout>,
        ),
    },
  });
}

class ImmediateLocalWorker
  implements LocalProcessingWorkerTransport
{
  readonly requests: LocalProcessingWorkerRequest[] = [];
  terminated = false;

  readonly #message = new Set<
    (event: MessageEvent<LocalProcessingWorkerResponse>) => void
  >();
  readonly #error = new Set<
    (event: ErrorEvent) => void
  >();
  readonly #messageError = new Set<
    (event: MessageEvent<unknown>) => void
  >();

  postMessage(
    request: LocalProcessingWorkerRequest,
  ): void {
    this.requests.push(request);
    queueMicrotask(() => {
      if (request.task.operation !== "sha256") {
        return;
      }
      const response: LocalProcessingWorkerResponse = {
        protocolVersion:
          LOCAL_PROCESSING_PROTOCOL_VERSION,
        id: request.id,
        ok: true,
        type: "run",
        result: {
          operation: "sha256",
          sha256:
            "00".repeat(32),
          byteLength: request.task.bytes.byteLength,
        },
      };
      const event = {
        data: response,
      } as MessageEvent<LocalProcessingWorkerResponse>;
      for (const listener of this.#message) {
        listener(event);
      }
    });
  }

  addEventListener(
    type: "message" | "error" | "messageerror",
    listener:
      | ((
          event: MessageEvent<LocalProcessingWorkerResponse>,
        ) => void)
      | ((event: ErrorEvent) => void)
      | ((event: MessageEvent<unknown>) => void),
  ): void {
    if (type === "message") {
      this.#message.add(
        listener as (
          event: MessageEvent<LocalProcessingWorkerResponse>,
        ) => void,
      );
    } else if (type === "error") {
      this.#error.add(
        listener as (event: ErrorEvent) => void,
      );
    } else {
      this.#messageError.add(
        listener as (event: MessageEvent<unknown>) => void,
      );
    }
  }

  removeEventListener(
    type: "message" | "error" | "messageerror",
    listener:
      | ((
          event: MessageEvent<LocalProcessingWorkerResponse>,
        ) => void)
      | ((event: ErrorEvent) => void)
      | ((event: MessageEvent<unknown>) => void),
  ): void {
    if (type === "message") {
      this.#message.delete(
        listener as (
          event: MessageEvent<LocalProcessingWorkerResponse>,
        ) => void,
      );
    } else if (type === "error") {
      this.#error.delete(
        listener as (event: ErrorEvent) => void,
      );
    } else {
      this.#messageError.delete(
        listener as (event: MessageEvent<unknown>) => void,
      );
    }
  }

  terminate(): void {
    this.terminated = true;
  }
}

function validResumeRun(): ResumableRunSnapshot {
  return Object.freeze({
    schemaVersion: 1,
    runId: "run-resume-1",
    mode: "incremental-sync",
    runStatus: "RUNNING",
    startedAt: "2026-10-04T00:00:00.000Z",
    lastActivityAt: "2026-10-04T00:10:00.000Z",
    scopeJson: '{"scope":"all"}',
    settingsFingerprint: "settings-1",
    archiveBaseGeneration: 4,
    archiveFinalGeneration: null,
    summaryRelpath: null,
    forensicManifestRelpath: null,
    destination: "Archive Root",
    counts: {
      total: 1,
      completed: 0,
      failed: 0,
      pending: 1,
    },
    items: [],
    archiveHealth: {
      valid: true,
      quickCheck: "ok",
      foreignKeyIssueCount: 0,
      foreignKeysEnabled: true,
      schemaVersion: 1,
      archiveStateCount: 1,
    },
    remoteAdmission:
      "BLOCKED_UNTIL_EXPLICIT_USER_ACTION",
    localSafeStatePreserved: true,
  });
}

describe("T023 central remote request admission", () => {
  it("admits exactly one provider-facing request at a time and records every admission", async () => {
    const scheduler = testScheduler();
    const gates = [
      deferred<string>(),
      deferred<string>(),
      deferred<string>(),
    ];
    const started: string[] = [];

    const handles = gates.map((gate, index) =>
      scheduler.submit({
        requestId: "remote-" + (index + 1),
        kind: "conversation-detail",
        permission: syntheticPermission(
          "fixture-" + (index + 1),
        ),
        execute: async (context) => {
          assertCentralSchedulerAdmission(context);
          started.push(context.requestId);
          return gate.promise;
        },
      }),
    );

    expect(started).toEqual(["remote-1"]);
    expect(scheduler.snapshot()).toMatchObject({
      providerConcurrency: 1,
      queued: 2,
      running: 1,
      maxObservedRunning: 1,
      totalAdmissions: 1,
    });

    gates[0]!.resolve("one");
    await expect(handles[0]!.result).resolves.toBe("one");
    await Promise.resolve();

    expect(started).toEqual(["remote-1", "remote-2"]);
    expect(scheduler.snapshot()).toMatchObject({
      queued: 1,
      running: 1,
      maxObservedRunning: 1,
      totalAdmissions: 2,
    });

    gates[1]!.resolve("two");
    await expect(handles[1]!.result).resolves.toBe("two");
    await Promise.resolve();
    gates[2]!.resolve("three");
    await expect(handles[2]!.result).resolves.toBe("three");

    const snapshot = scheduler.snapshot();
    expect(snapshot).toMatchObject({
      queued: 0,
      running: 0,
      succeeded: 3,
      failed: 0,
      cancelled: 0,
      maxObservedRunning: 1,
      totalAdmissions: 3,
    });
    expect(
      snapshot.events
        .filter((event) => event.event === "ADMITTED")
        .map((event) => ({
          requestId: event.requestId,
          admissionId: event.admissionId,
          running: event.running,
        })),
    ).toEqual([
      {
        requestId: "remote-1",
        admissionId: "remote-admission#1",
        running: 1,
      },
      {
        requestId: "remote-2",
        admissionId: "remote-admission#2",
        running: 1,
      },
      {
        requestId: "remote-3",
        admissionId: "remote-admission#3",
        running: 1,
      },
    ]);

    scheduler.dispose();
  });

  it("bounds retained scheduler history across 10k sequential requests without losing cumulative truth", async () => {
    const scheduler =
      testScheduler();
    let finalHandle:
      ReturnType<
        CentralRequestScheduler["submit"]
      > | null = null;

    for (
      let index = 0;
      index < 10_000;
      index += 1
    ) {
      const handle =
        scheduler.submit({
          requestId:
            "scale-" + index,
          kind:
            "other-provider-read",
          permission:
            syntheticPermission(
              "scale-" + index,
            ),
          execute:
            async () => index,
        });
      finalHandle = handle;
      await expect(
        handle.result,
      ).resolves.toBe(index);
    }

    const snapshot =
      scheduler.snapshot() as
        ReturnType<
          CentralRequestScheduler["snapshot"]
        > & {
          readonly retainedJobs?:
            number;
          readonly eventHistoryDropped?:
            number;
        };

    expect(snapshot).toMatchObject({
      queued: 0,
      running: 0,
      succeeded: 10_000,
      failed: 0,
      cancelled: 0,
      totalAdmissions: 10_000,
    });
    expect(
      snapshot.events.length,
    ).toBeLessThanOrEqual(512);
    expect(
      snapshot.retainedJobs,
    ).toBe(0);
    expect(
      snapshot.eventHistoryDropped,
    ).toBeGreaterThan(0);
    expect(
      finalHandle?.snapshot().state,
    ).toBe("SUCCEEDED");

    expect(() =>
      scheduler.submit({
        requestId:
          "scale-9999",
        kind:
          "other-provider-read",
        permission:
          syntheticPermission(
            "scale-duplicate",
          ),
        execute:
          async () => null,
      }),
    ).toThrow(
      /requestId already exists/i,
    );

    scheduler.dispose();
  });

  it("keeps the sole remote slot occupied after cancellation until the underlying executor settles", async () => {
    const scheduler = testScheduler();
    const firstGate = deferred<string>();
    const secondGate = deferred<string>();
    const started: string[] = [];
    const firstSignals: AbortSignal[] = [];

    const first = scheduler.submit({
      requestId: "remote-cancel-1",
      kind: "attachment-file",
      permission: syntheticPermission("cancel-1"),
      execute: async (context) => {
        firstSignals.push(context.signal);
        started.push(context.requestId);
        return firstGate.promise;
      },
    });
    const second = scheduler.submit({
      requestId: "remote-cancel-2",
      kind: "attachment-file",
      permission: syntheticPermission("cancel-2"),
      execute: async (context) => {
        started.push(context.requestId);
        return secondGate.promise;
      },
    });

    first.cancel("user stopped request");

    expect(firstSignals[0]?.aborted).toBe(true);
    expect(started).toEqual(["remote-cancel-1"]);
    expect(scheduler.snapshot()).toMatchObject({
      queued: 1,
      running: 1,
      totalAdmissions: 1,
      maxObservedRunning: 1,
    });
    expect(
      scheduler
        .snapshot()
        .events.some(
          (event) =>
            event.event === "CANCEL_REQUESTED" &&
            event.requestId === "remote-cancel-1",
        ),
    ).toBe(true);

    // Simulate an executor that ignores AbortSignal and settles later.
    firstGate.resolve("ignored-abort-result");
    await expect(first.result).rejects.toMatchObject({
      code: "REMOTE_REQUEST_CANCELLED",
      message: "user stopped request",
    });
    await Promise.resolve();

    expect(started).toEqual([
      "remote-cancel-1",
      "remote-cancel-2",
    ]);
    expect(scheduler.snapshot()).toMatchObject({
      queued: 0,
      running: 1,
      cancelled: 1,
      totalAdmissions: 2,
      maxObservedRunning: 1,
    });

    secondGate.resolve("second");
    await expect(second.result).resolves.toBe("second");
    scheduler.dispose();
  });

  it("keeps physical occupancy after dispose until an abort-ignoring executor settles", async () => {
    const scheduler = testScheduler();
    const gate = deferred<string>();
    const handle = scheduler.submit({
      requestId: "remote-dispose-physical",
      kind: "attachment-file",
      permission: syntheticPermission(
        "dispose-physical",
      ),
      execute: async () =>
        gate.promise,
    });

    expect(
      scheduler.snapshot().running,
    ).toBe(1);
    scheduler.dispose();

    await expect(
      handle.result,
    ).rejects.toMatchObject({
      code: "REMOTE_REQUEST_CANCELLED",
    });
    expect(
      scheduler.snapshot(),
    ).toMatchObject({
      running: 1,
      cancelled: 1,
    });

    gate.resolve("ignored-abort-result");
    await Promise.resolve();
    await Promise.resolve();

    expect(
      scheduler.snapshot().running,
    ).toBe(0);
  });

  it("rejects forged permission/admission state and unsupported request kinds", async () => {
    const scheduler = testScheduler();

    const forged = scheduler.submit({
      requestId: "forged-permission",
      kind: "conversation-detail",
      permission: {
        kind: "synthetic-fixture",
        fixtureId: "forged",
        liveProviderAcquisition: false,
      } as never,
      execute: async () => "should-not-run",
    });

    await expect(forged.result).rejects.toMatchObject({
      code: "INVALID_PERMISSION",
    });
    expect(forged.snapshot().state).toBe("FAILED");

    expect(() =>
      scheduler.submit({
        requestId: "invalid-kind",
        kind: "future-provider-write" as never,
        permission: syntheticPermission("invalid-kind"),
        execute: async () => "never",
      }),
    ).toThrowError(RemoteRequestSchedulerError);

    expect(() =>
      assertCentralSchedulerAdmission({
        schemaVersion: 1,
        requestId: "forged",
        requestKind: "conversation-detail",
        admissionId: "fake",
        admissionSequence: 1,
        concurrencySlot: 1,
        lane: "provider-remote",
        admittedAt: "2026-10-04T00:00:00.000Z",
        signal: new AbortController().signal,
      } as unknown as RemoteRequestExecutionContext),
    ).toThrowError(RemoteRequestSchedulerError);

    scheduler.dispose();
  });

  it("accepts T022 manual-Resume authorization only when it is genuine and run-bound", async () => {
    const scheduler =
      testSchedulerAt(
        "2026-10-04T00:11:30.000Z",
      );
    const run = validResumeRun();
    const authorization = authorizeManualResume(run, {
      action: "resume",
      origin: "foreground-user",
      runId: run.runId,
      interactionId: "click-resume-1",
      issuedAt: "2026-10-04T00:11:00.000Z",
    });

    const allowed = scheduler.submit({
      requestId: "resume-allowed",
      kind: "conversation-page",
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: run.runId,
          origin: "foreground-user",
        }),
      resume: {
        runId: run.runId,
        authorization,
      },
      execute: async (context) => {
        assertCentralSchedulerAdmission(context);
        return "allowed";
      },
    });
    await expect(allowed.result).resolves.toBe("allowed");

    const forged = scheduler.submit({
      requestId: "resume-forged",
      kind: "conversation-page",
      permission: syntheticPermission("resume-forged"),
      resume: {
        runId: run.runId,
        authorization: {
          ...authorization,
          runId: "different-run",
        } as never,
      },
      execute: async () => "never",
    });
    await expect(forged.result).rejects.toBeInstanceOf(Error);
    expect(forged.snapshot().state).toBe("FAILED");

    scheduler.dispose();
  });

  it("rejects a Resume request when live permission and Resume lineage identify different runs before execution", async () => {
    const scheduler =
      testSchedulerAt(
        "2026-10-04T00:11:30.000Z",
      );
    const run = validResumeRun();
    const authorization = authorizeManualResume(run, {
      action: "resume",
      origin: "foreground-user",
      runId: run.runId,
      interactionId: "click-resume-mismatch",
      issuedAt: "2026-10-04T00:11:00.000Z",
    });
    let executed = false;

    const mismatched = scheduler.submit({
      requestId: "resume-lineage-mismatch",
      kind: "conversation-detail",
      permission:
        createLiveChatGptRemoteRequestPermission({
          runId: "different-live-run",
          origin: "foreground-user",
        }),
      resume: {
        runId: run.runId,
        authorization,
      },
      execute: async () => {
        executed = true;
        return "must-not-run";
      },
    });

    await expect(
      mismatched.result,
    ).rejects.toMatchObject({
      code: "RESUME_RUN_ID_MISMATCH",
    });
    expect(executed).toBe(false);
    expect(
      mismatched.snapshot().state,
    ).toBe("FAILED");

    scheduler.dispose();
  });

  it("keeps T057 local processing independent while remote acquisition waits", async () => {
    const scheduler = testScheduler();
    const remoteGate = deferred<string>();

    const firstRemote = scheduler.submit({
      requestId: "remote-running",
      kind: "conversation-detail",
      permission: syntheticPermission("remote-running"),
      execute: async () => remoteGate.promise,
    });
    const waitingRemote = scheduler.submit({
      requestId: "remote-waiting",
      kind: "project-source-file",
      permission: syntheticPermission("remote-waiting"),
      execute: async () => "later",
    });

    expect(scheduler.snapshot()).toMatchObject({
      running: 1,
      queued: 1,
    });

    const localWorkers: ImmediateLocalWorker[] = [];
    const localPool = new LocalProcessingPool(
      () => {
        const worker = new ImmediateLocalWorker();
        localWorkers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const local = localPool.submit({
      operation: "sha256",
      workClass: "hashing",
      bytes: new Uint8Array([1, 2, 3, 4]),
    });

    await expect(local.result).resolves.toMatchObject({
      operation: "sha256",
      byteLength: 4,
    });
    expect(localPool.snapshot()).toMatchObject({
      running: 0,
      succeeded: 1,
    });
    expect(scheduler.snapshot()).toMatchObject({
      running: 1,
      queued: 1,
      totalAdmissions: 1,
    });
    expect(localWorkers[0]?.requests).toHaveLength(1);

    remoteGate.resolve("done");
    await expect(firstRemote.result).resolves.toBe("done");
    await expect(waitingRemote.result).resolves.toBe("later");

    localPool.dispose();
    scheduler.dispose();
  });
  it("disposes running and queued remote work without admitting or resurrecting later execution", async () => {
    const scheduler = testScheduler();
    const runningGate = deferred<string>();
    const started: string[] = [];

    const running = scheduler.submit({
      requestId: "dispose-running",
      kind: "conversation-detail",
      permission: syntheticPermission(
        "dispose-running",
      ),
      execute: async (context) => {
        started.push(context.requestId);
        return runningGate.promise;
      },
    });
    const queued = scheduler.submit({
      requestId: "dispose-queued",
      kind: "conversation-detail",
      permission: syntheticPermission(
        "dispose-queued",
      ),
      execute: async (context) => {
        started.push(context.requestId);
        return "should-not-run";
      },
    });

    expect(started).toEqual([
      "dispose-running",
    ]);

    scheduler.dispose();

    await expect(running.result).rejects.toMatchObject({
      code: "REMOTE_REQUEST_CANCELLED",
      message:
        "central request scheduler disposed",
    });
    await expect(queued.result).rejects.toMatchObject({
      code: "REMOTE_REQUEST_CANCELLED",
      message:
        "central request scheduler disposed",
    });
    expect(scheduler.snapshot()).toMatchObject({
      disposed: true,
      queued: 0,
      running: 1,
      cancelled: 2,
      totalAdmissions: 1,
    });
    expect(started).toEqual([
      "dispose-running",
    ]);

    runningGate.resolve("late-success");
    await Promise.resolve();
    await Promise.resolve();

    expect(
      scheduler.snapshot().running,
    ).toBe(0);
    expect(
      running.snapshot().state,
    ).toBe("CANCELLED");
    expect(
      queued.snapshot().state,
    ).toBe("CANCELLED");
    expect(started).toEqual([
      "dispose-running",
    ]);

    expect(() =>
      scheduler.submit({
        requestId: "dispose-after",
        kind: "conversation-detail",
        permission: syntheticPermission(
          "dispose-after",
        ),
        execute: async () => "never",
      }),
    ).toThrowError(RemoteRequestSchedulerError);
  });

});
