import {
  assertManualResumeAuthorization,
  type ManualResumeAuthorization,
} from "../application/manual-resume.js";

export const CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION = 1 as const;
export const PROVIDER_REQUEST_CONCURRENCY = 1 as const;

export const REMOTE_REQUEST_KINDS = Object.freeze([
  "inventory",
  "conversation-detail",
  "conversation-page",
  "attachment-file",
  "project-source-file",
  "other-provider-read",
] as const);

export type RemoteRequestKind =
  (typeof REMOTE_REQUEST_KINDS)[number];

export type RemoteRequestState =
  | "QUEUED"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

const REMOTE_REQUEST_PERMISSION_BRAND =
  Symbol("remote-request-permission");
const CENTRAL_SCHEDULER_ADMISSION_BRAND =
  Symbol("central-scheduler-admission");

export interface SyntheticRemoteRequestPermission {
  readonly [REMOTE_REQUEST_PERMISSION_BRAND]: true;
  readonly kind: "synthetic-fixture";
  readonly fixtureId: string;
  readonly liveProviderAcquisition: false;
}

export type RemoteRequestPermission =
  SyntheticRemoteRequestPermission;

export interface RemoteRequestExecutionContext {
  readonly [CENTRAL_SCHEDULER_ADMISSION_BRAND]: true;
  readonly schemaVersion:
    typeof CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION;
  readonly requestId: string;
  readonly requestKind: RemoteRequestKind;
  readonly admissionId: string;
  readonly admissionSequence: number;
  readonly concurrencySlot: 1;
  readonly lane: "provider-remote";
  readonly admittedAt: string;
  readonly signal: AbortSignal;
}

export interface RemoteRequestResumeContext {
  readonly runId: string;
  readonly authorization: ManualResumeAuthorization;
}

export interface RemoteRequestTask<T> {
  readonly requestId: string;
  readonly kind: RemoteRequestKind;
  readonly permission: RemoteRequestPermission;
  readonly resume?: RemoteRequestResumeContext;
  readonly execute: (
    context: RemoteRequestExecutionContext,
  ) => Promise<T>;
}

export interface RemoteRequestTaskSnapshot {
  readonly requestId: string;
  readonly kind: RemoteRequestKind;
  readonly state: RemoteRequestState;
  readonly admissionId: string | null;
  readonly admissionSequence: number | null;
  readonly errorName: string | null;
  readonly errorMessage: string | null;
}

export interface RemoteRequestHandle<T> {
  readonly requestId: string;
  readonly result: Promise<T>;
  snapshot(): RemoteRequestTaskSnapshot;
  cancel(reason?: string): void;
}

export type RemoteRequestSchedulerEventType =
  | "ENQUEUED"
  | "ADMITTED"
  | "CANCEL_REQUESTED"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

export interface RemoteRequestSchedulerEvent {
  readonly sequence: number;
  readonly event: RemoteRequestSchedulerEventType;
  readonly requestId: string;
  readonly kind: RemoteRequestKind;
  readonly queueDepth: number;
  readonly running: number;
  readonly admissionId: string | null;
}

export interface CentralRequestSchedulerSnapshot {
  readonly schemaVersion:
    typeof CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION;
  readonly providerConcurrency:
    typeof PROVIDER_REQUEST_CONCURRENCY;
  readonly queued: number;
  readonly running: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly maxObservedRunning: number;
  readonly totalAdmissions: number;
  readonly disposed: boolean;
  readonly events: readonly RemoteRequestSchedulerEvent[];
}

export class RemoteRequestSchedulerError extends Error {
  readonly code:
    | "INVALID_PERMISSION"
    | "LIVE_ACQUISITION_DISABLED"
    | "DUPLICATE_REQUEST_ID"
    | "INVALID_REQUEST_ID"
    | "INVALID_REQUEST_KIND"
    | "INVALID_FIXTURE_ID"
    | "SCHEDULER_DISPOSED"
    | "INVALID_ADMISSION_CONTEXT"
    | "REMOTE_REQUEST_CANCELLED";

  constructor(
    code: RemoteRequestSchedulerError["code"],
    message: string,
  ) {
    super(message);
    this.name = "RemoteRequestSchedulerError";
    this.code = code;
  }
}

interface InternalJob {
  readonly requestId: string;
  readonly kind: RemoteRequestKind;
  readonly permission: RemoteRequestPermission;
  readonly resume: RemoteRequestResumeContext | null;
  readonly execute: (
    context: RemoteRequestExecutionContext,
  ) => Promise<unknown>;
  state: RemoteRequestState;
  admissionId: string | null;
  admissionSequence: number | null;
  errorName: string | null;
  errorMessage: string | null;
  readonly controller: AbortController;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly result: Promise<unknown>;
  externalSignal: AbortSignal | null;
  externalAbortListener: (() => void) | null;
  cancelRequested: boolean;
  cancelError: RemoteRequestSchedulerError | null;
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new RemoteRequestSchedulerError(
      label === "fixtureId"
        ? "INVALID_FIXTURE_ID"
        : "INVALID_REQUEST_ID",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function assertRemoteRequestKind(
  kind: unknown,
): asserts kind is RemoteRequestKind {
  if (
    typeof kind !== "string" ||
    !(REMOTE_REQUEST_KINDS as readonly string[]).includes(kind)
  ) {
    throw new RemoteRequestSchedulerError(
      "INVALID_REQUEST_KIND",
      "remote request kind is unsupported",
    );
  }
}

export function createSyntheticRemoteRequestPermission(
  fixtureId: string,
): SyntheticRemoteRequestPermission {
  return Object.freeze({
    [REMOTE_REQUEST_PERMISSION_BRAND]: true as const,
    kind: "synthetic-fixture" as const,
    fixtureId: nonEmpty(fixtureId, "fixtureId"),
    liveProviderAcquisition: false as const,
  });
}

export function assertRemoteRequestPermission(
  permission: unknown,
): asserts permission is RemoteRequestPermission {
  if (
    typeof permission !== "object" ||
    permission === null ||
    !(
      REMOTE_REQUEST_PERMISSION_BRAND in permission
    ) ||
    (permission as RemoteRequestPermission)[
      REMOTE_REQUEST_PERMISSION_BRAND
    ] !== true ||
    (permission as RemoteRequestPermission).kind !==
      "synthetic-fixture" ||
    (permission as RemoteRequestPermission)
      .liveProviderAcquisition !== false
  ) {
    throw new RemoteRequestSchedulerError(
      "INVALID_PERMISSION",
      "remote request lacks a valid scheduler permission",
    );
  }
}

export function assertCentralSchedulerAdmission(
  context: unknown,
): asserts context is RemoteRequestExecutionContext {
  if (
    typeof context !== "object" ||
    context === null ||
    !(
      CENTRAL_SCHEDULER_ADMISSION_BRAND in context
    ) ||
    (context as RemoteRequestExecutionContext)[
      CENTRAL_SCHEDULER_ADMISSION_BRAND
    ] !== true ||
    (context as RemoteRequestExecutionContext).schemaVersion !==
      CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION ||
    (context as RemoteRequestExecutionContext).lane !==
      "provider-remote" ||
    (context as RemoteRequestExecutionContext)
      .concurrencySlot !== 1 ||
    (context as RemoteRequestExecutionContext)
      .admissionId.trim().length === 0 ||
    (context as RemoteRequestExecutionContext)
      .requestId.trim().length === 0
  ) {
    throw new RemoteRequestSchedulerError(
      "INVALID_ADMISSION_CONTEXT",
      "remote provider work must execute under a central scheduler admission",
    );
  }
}

function snapshotOf(
  job: InternalJob,
): RemoteRequestTaskSnapshot {
  return Object.freeze({
    requestId: job.requestId,
    kind: job.kind,
    state: job.state,
    admissionId: job.admissionId,
    admissionSequence: job.admissionSequence,
    errorName: job.errorName,
    errorMessage: job.errorMessage,
  });
}

export class CentralRequestScheduler {
  readonly #jobs = new Map<string, InternalJob>();
  readonly #queue: string[] = [];
  readonly #events: RemoteRequestSchedulerEvent[] = [];
  #activeRequestId: string | null = null;
  #eventSequence = 0;
  #admissionSequence = 0;
  #maxObservedRunning = 0;
  #disposed = false;

  get concurrency(): typeof PROVIDER_REQUEST_CONCURRENCY {
    return PROVIDER_REQUEST_CONCURRENCY;
  }

  #runningCount(): number {
    return this.#activeRequestId === null ? 0 : 1;
  }

  #record(
    job: InternalJob,
    event: RemoteRequestSchedulerEventType,
  ): void {
    this.#eventSequence += 1;
    this.#events.push(
      Object.freeze({
        sequence: this.#eventSequence,
        event,
        requestId: job.requestId,
        kind: job.kind,
        queueDepth: this.#queue.filter((id) => {
          const candidate = this.#jobs.get(id);
          return candidate?.state === "QUEUED";
        }).length,
        running: this.#runningCount(),
        admissionId: job.admissionId,
      }),
    );
  }

  #clearExternalAbort(job: InternalJob): void {
    if (
      job.externalSignal !== null &&
      job.externalAbortListener !== null
    ) {
      job.externalSignal.removeEventListener(
        "abort",
        job.externalAbortListener,
      );
    }
    job.externalSignal = null;
    job.externalAbortListener = null;
  }

  #cancel(
    job: InternalJob,
    reason: string,
  ): void {
    if (
      job.state === "SUCCEEDED" ||
      job.state === "FAILED" ||
      job.state === "CANCELLED" ||
      job.cancelRequested
    ) {
      return;
    }

    const error = new RemoteRequestSchedulerError(
      "REMOTE_REQUEST_CANCELLED",
      reason.trim().length > 0
        ? reason
        : "remote request cancelled",
    );

    job.errorName = error.name;
    job.errorMessage = error.message;
    job.controller.abort(error);
    this.#clearExternalAbort(job);

    if (job.state === "RUNNING") {
      // A provider executor may ignore AbortSignal. Keep the sole
      // provider-facing slot occupied until that executor actually
      // settles, otherwise cancellation could create hidden overlap.
      job.cancelRequested = true;
      job.cancelError = error;
      this.#record(job, "CANCEL_REQUESTED");
      return;
    }

    job.state = "CANCELLED";
    this.#record(job, "CANCELLED");
    job.reject(error);
    this.#drain();
  }

  #validateBeforeAdmission(job: InternalJob): void {
    assertRemoteRequestPermission(job.permission);
    if (
      job.permission.liveProviderAcquisition !== false
    ) {
      throw new RemoteRequestSchedulerError(
        "LIVE_ACQUISITION_DISABLED",
        "live provider acquisition permission is not available in the current baseline",
      );
    }

    if (job.resume !== null) {
      assertManualResumeAuthorization(
        job.resume.authorization,
        job.resume.runId,
      );
    }
  }

  #drain(): void {
    if (
      this.#disposed ||
      this.#activeRequestId !== null
    ) {
      return;
    }

    let job: InternalJob | undefined;
    while (this.#queue.length > 0 && job === undefined) {
      const id = this.#queue.shift();
      if (id === undefined) {
        break;
      }
      const candidate = this.#jobs.get(id);
      if (
        candidate !== undefined &&
        candidate.state === "QUEUED"
      ) {
        job = candidate;
      }
    }

    if (job === undefined) {
      return;
    }

    try {
      this.#validateBeforeAdmission(job);
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error(String(error));
      job.state = "FAILED";
      job.errorName = failure.name;
      job.errorMessage = failure.message;
      this.#clearExternalAbort(job);
      this.#record(job, "FAILED");
      job.reject(failure);
      queueMicrotask(() => this.#drain());
      return;
    }

    this.#admissionSequence += 1;
    const admissionSequence = this.#admissionSequence;
    const admissionId =
      "remote-admission#" + admissionSequence;

    job.state = "RUNNING";
    job.admissionId = admissionId;
    job.admissionSequence = admissionSequence;
    this.#activeRequestId = job.requestId;
    this.#maxObservedRunning = Math.max(
      this.#maxObservedRunning,
      this.#runningCount(),
    );
    this.#record(job, "ADMITTED");

    const context: RemoteRequestExecutionContext =
      Object.freeze({
        [CENTRAL_SCHEDULER_ADMISSION_BRAND]:
          true as const,
        schemaVersion:
          CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION,
        requestId: job.requestId,
        requestKind: job.kind,
        admissionId,
        admissionSequence,
        concurrencySlot: 1 as const,
        lane: "provider-remote" as const,
        admittedAt: new Date().toISOString(),
        signal: job.controller.signal,
      });

    void job.execute(context).then(
      (value) => {
        if (job.state !== "RUNNING") {
          return;
        }
        this.#activeRequestId = null;
        this.#clearExternalAbort(job);

        if (job.cancelRequested) {
          const cancellation =
            job.cancelError ??
            new RemoteRequestSchedulerError(
              "REMOTE_REQUEST_CANCELLED",
              "remote request cancelled",
            );
          job.state = "CANCELLED";
          this.#record(job, "CANCELLED");
          job.reject(cancellation);
        } else {
          job.state = "SUCCEEDED";
          this.#record(job, "SUCCEEDED");
          job.resolve(value);
        }
        this.#drain();
      },
      (error: unknown) => {
        if (job.state !== "RUNNING") {
          return;
        }
        this.#activeRequestId = null;
        this.#clearExternalAbort(job);

        if (job.cancelRequested) {
          const cancellation =
            job.cancelError ??
            new RemoteRequestSchedulerError(
              "REMOTE_REQUEST_CANCELLED",
              "remote request cancelled",
            );
          job.state = "CANCELLED";
          this.#record(job, "CANCELLED");
          job.reject(cancellation);
        } else {
          const failure =
            error instanceof Error
              ? error
              : new Error(String(error));
          job.state = "FAILED";
          job.errorName = failure.name;
          job.errorMessage = failure.message;
          this.#record(job, "FAILED");
          job.reject(failure);
        }
        this.#drain();
      },
    );
  }

  submit<T>(
    task: RemoteRequestTask<T>,
    options: {
      readonly signal?: AbortSignal;
    } = {},
  ): RemoteRequestHandle<T> {
    if (this.#disposed) {
      throw new RemoteRequestSchedulerError(
        "SCHEDULER_DISPOSED",
        "central request scheduler is disposed",
      );
    }

    const requestId = nonEmpty(
      task.requestId,
      "requestId",
    );
    assertRemoteRequestKind(task.kind);
    if (this.#jobs.has(requestId)) {
      throw new RemoteRequestSchedulerError(
        "DUPLICATE_REQUEST_ID",
        "remote requestId already exists: " + requestId,
      );
    }

    let resolveResult:
      | ((value: unknown) => void)
      | undefined;
    let rejectResult:
      | ((error: Error) => void)
      | undefined;

    const internalResult = new Promise<unknown>(
      (resolve, reject) => {
        resolveResult = resolve;
        rejectResult = reject;
      },
    );

    if (
      resolveResult === undefined ||
      rejectResult === undefined
    ) {
      throw new Error(
        "remote request promise initialization failed",
      );
    }

    const job: InternalJob = {
      requestId,
      kind: task.kind,
      permission: task.permission,
      resume: task.resume ?? null,
      execute:
        task.execute as (
          context: RemoteRequestExecutionContext,
        ) => Promise<unknown>,
      state: "QUEUED",
      admissionId: null,
      admissionSequence: null,
      errorName: null,
      errorMessage: null,
      controller: new AbortController(),
      resolve: resolveResult,
      reject: rejectResult,
      result: internalResult,
      externalSignal: options.signal ?? null,
      externalAbortListener: null,
      cancelRequested: false,
      cancelError: null,
    };

    this.#jobs.set(requestId, job);
    this.#queue.push(requestId);
    this.#record(job, "ENQUEUED");

    if (options.signal !== undefined) {
      const abort = (): void => {
        const reason =
          options.signal?.reason instanceof Error
            ? options.signal.reason.message
            : typeof options.signal?.reason === "string"
              ? options.signal.reason
              : "remote request cancelled";
        this.#cancel(job, reason);
      };
      job.externalAbortListener = abort;

      if (options.signal.aborted) {
        abort();
      } else {
        options.signal.addEventListener(
          "abort",
          abort,
          { once: true },
        );
      }
    }

    this.#drain();

    return Object.freeze({
      requestId,
      result:
        internalResult as Promise<T>,
      snapshot: () => snapshotOf(job),
      cancel: (
        reason = "remote request cancelled",
      ) => {
        this.#cancel(job, reason);
      },
    });
  }

  snapshot(): CentralRequestSchedulerSnapshot {
    let queued = 0;
    let running = 0;
    let succeeded = 0;
    let failed = 0;
    let cancelled = 0;

    for (const job of this.#jobs.values()) {
      switch (job.state) {
        case "QUEUED":
          queued += 1;
          break;
        case "RUNNING":
          running += 1;
          break;
        case "SUCCEEDED":
          succeeded += 1;
          break;
        case "FAILED":
          failed += 1;
          break;
        case "CANCELLED":
          cancelled += 1;
          break;
      }
    }

    return Object.freeze({
      schemaVersion:
        CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION,
      providerConcurrency:
        PROVIDER_REQUEST_CONCURRENCY,
      queued,
      running,
      succeeded,
      failed,
      cancelled,
      maxObservedRunning:
        this.#maxObservedRunning,
      totalAdmissions:
        this.#admissionSequence,
      disposed: this.#disposed,
      events: Object.freeze([...this.#events]),
    });
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;

    for (const job of this.#jobs.values()) {
      if (job.state === "QUEUED") {
        this.#cancel(
          job,
          "central request scheduler disposed",
        );
      } else if (job.state === "RUNNING") {
        const error = new RemoteRequestSchedulerError(
          "REMOTE_REQUEST_CANCELLED",
          "central request scheduler disposed",
        );
        job.cancelRequested = true;
        job.cancelError = error;
        job.errorName = error.name;
        job.errorMessage = error.message;
        job.controller.abort(error);
        this.#clearExternalAbort(job);
        job.state = "CANCELLED";
        this.#record(job, "CANCELLED");
        job.reject(error);
      }
    }
    this.#queue.length = 0;
    this.#activeRequestId = null;
  }
}
