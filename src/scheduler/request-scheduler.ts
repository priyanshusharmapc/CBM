import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import {
  assertManualResumeAuthorization,
  type ManualResumeAuthorization,
} from "../application/manual-resume.js";
import {
  AdaptiveRequestSlowdown,
  DEFAULT_REQUEST_TIMING_POLICY,
  SYSTEM_REQUEST_TIMING_PORT,
  planRequestStart,
  validateRequestTimingPolicy,
  type RemoteRequestPhase,
  type RequestStartTiming,
  type RequestTimingOutcome,
  type RequestTimingPolicy,
  type RequestTimingPort,
} from "./request-timing.js";

export const CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION = 1 as const;
export const PROVIDER_REQUEST_CONCURRENCY = 1 as const;
export const MAX_RETAINED_SCHEDULER_EVENTS = 512 as const;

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

export interface LiveChatGptRemoteRequestPermission {
  readonly [REMOTE_REQUEST_PERMISSION_BRAND]: true;
  readonly kind: "live-chatgpt-web";
  readonly runId: string;
  readonly serviceSurface: "signed-in-chatgpt-web";
  readonly explicitForegroundUserAction: true;
  readonly liveProviderAcquisition: true;
}

export type RemoteRequestPermission =
  | SyntheticRemoteRequestPermission
  | LiveChatGptRemoteRequestPermission;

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
  readonly phase: RemoteRequestPhase;
  readonly timeoutMs: number;
  readonly minimumSpacingMs: number;
  readonly jitterMs: number;
  readonly adaptiveSlowdownMs: number;
  readonly pacingDelayMs: number;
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

export interface ProviderAdmissionCoordinationOutcome {
  readonly outcome: RequestTimingOutcome;
  readonly elapsedMs: number;
  readonly timeoutMs: number;
  readonly cooldownUntilMs?: number | null;
}

export interface ProviderAdmissionCoordinationLease {
  readonly timing: RequestStartTiming;
  readonly adaptiveSlowdownLevel: number;
  release(
    outcome: ProviderAdmissionCoordinationOutcome,
  ): Promise<void>;
}

export interface ProviderAdmissionCoordinationPort {
  acquire(input: {
    readonly kind: RemoteRequestKind;
    readonly timingPolicy: RequestTimingPolicy;
    readonly random: () => number;
    readonly signal: AbortSignal;
  }): Promise<ProviderAdmissionCoordinationLease>;
}

export interface RemoteRequestTaskSnapshot {
  readonly requestId: string;
  readonly kind: RemoteRequestKind;
  readonly state: RemoteRequestState;
  readonly admissionId: string | null;
  readonly admissionSequence: number | null;
  readonly phase: RemoteRequestPhase | null;
  readonly timeoutMs: number | null;
  readonly startedAtMs: number | null;
  readonly pacingDelayMs: number | null;
  readonly jitterMs: number | null;
  readonly adaptiveSlowdownMs: number | null;
  readonly timedOut: boolean;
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
  | "PACING_WAIT"
  | "ADMITTED"
  | "TIMEOUT_REQUESTED"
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
  readonly phase: RemoteRequestPhase | null;
  readonly timeoutMs: number | null;
  readonly pacingDelayMs: number | null;
  readonly jitterMs: number | null;
  readonly adaptiveSlowdownMs: number | null;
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
  readonly pacingRequestId: string | null;
  readonly pacingDelayMs: number | null;
  readonly adaptiveSlowdownLevel: number;
  readonly adaptiveSlowdownExtraMs: number;
  readonly timingPolicy: RequestTimingPolicy;
  readonly disposed: boolean;
  readonly retainedJobs: number;
  readonly eventHistoryDropped: number;
  readonly events: readonly RemoteRequestSchedulerEvent[];
}

export class RemoteRequestSchedulerError extends Error {
  readonly code:
    | "INVALID_PERMISSION"
    | "LIVE_ACQUISITION_DISABLED"
    | "RESUME_RUN_ID_MISMATCH"
    | "DUPLICATE_REQUEST_ID"
    | "INVALID_REQUEST_ID"
    | "INVALID_REQUEST_KIND"
    | "INVALID_FIXTURE_ID"
    | "SCHEDULER_DISPOSED"
    | "INVALID_ADMISSION_CONTEXT"
    | "CROSS_TAB_COORDINATION_FAILED"
    | "REMOTE_REQUEST_CANCELLED"
    | "REMOTE_REQUEST_TIMEOUT";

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
  phase: RemoteRequestPhase | null;
  timeoutMs: number | null;
  startedAtMs: number | null;
  pacingDelayMs: number | null;
  jitterMs: number | null;
  adaptiveSlowdownMs: number | null;
  timeoutHandle: unknown | null;
  timedOut: boolean;
  resultSettled: boolean;
  terminalCounted: boolean;
  coordinationLease:
    ProviderAdmissionCoordinationLease | null;
  coordinationOutcome:
    ProviderAdmissionCoordinationOutcome | null;
}

function retryAfterCooldownUntil(
  error: unknown,
  nowMs: number,
): number | null {
  if (
    typeof error !== "object" ||
    error === null ||
    !("status" in error) ||
    (error as { readonly status?: unknown }).status !== 429
  ) {
    return null;
  }
  const retryAfter =
    "retryAfter" in error &&
    typeof (error as { readonly retryAfter?: unknown }).retryAfter === "string"
      ? (error as { readonly retryAfter: string }).retryAfter.trim()
      : "";
  const fallbackMs = 60_000;
  const delayMs =
    /^\d+(?:\.\d+)?$/.test(retryAfter)
      ? Math.max(0, Math.ceil(Number(retryAfter) * 1000))
      : retryAfter.length > 0 && Number.isFinite(Date.parse(retryAfter))
        ? Math.max(0, Date.parse(retryAfter) - nowMs)
        : fallbackMs;
  return nowMs + delayMs;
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

export function createLiveChatGptRemoteRequestPermission(
  input: {
    readonly runId: string;
    readonly origin: "foreground-user";
  },
): LiveChatGptRemoteRequestPermission {
  if (input.origin !== "foreground-user") {
    throw new RemoteRequestSchedulerError(
      "INVALID_PERMISSION",
      "live ChatGPT permission requires an explicit foreground user action",
    );
  }
  return Object.freeze({
    [REMOTE_REQUEST_PERMISSION_BRAND]: true as const,
    kind: "live-chatgpt-web" as const,
    runId: nonEmpty(input.runId, "requestId"),
    serviceSurface: "signed-in-chatgpt-web" as const,
    explicitForegroundUserAction: true as const,
    liveProviderAcquisition: true as const,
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
    ] !== true
  ) {
    throw new RemoteRequestSchedulerError(
      "INVALID_PERMISSION",
      "remote request lacks a valid scheduler permission",
    );
  }

  const candidate = permission as RemoteRequestPermission;
  if (
    candidate.kind === "synthetic-fixture" &&
    candidate.liveProviderAcquisition === false &&
    candidate.fixtureId.trim().length > 0
  ) {
    return;
  }
  if (
    candidate.kind === "live-chatgpt-web" &&
    candidate.liveProviderAcquisition === true &&
    candidate.runId.trim().length > 0 &&
    candidate.serviceSurface === "signed-in-chatgpt-web" &&
    candidate.explicitForegroundUserAction === true
  ) {
    return;
  }

  throw new RemoteRequestSchedulerError(
    "INVALID_PERMISSION",
    "remote request lacks a valid scheduler permission",
  );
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
      .requestId.trim().length === 0 ||
    !["inventory", "conversation", "file"].includes(
      (context as RemoteRequestExecutionContext).phase,
    ) ||
    !Number.isFinite(
      (context as RemoteRequestExecutionContext).timeoutMs,
    ) ||
    (context as RemoteRequestExecutionContext).timeoutMs <= 0 ||
    !Number.isFinite(
      (context as RemoteRequestExecutionContext).pacingDelayMs,
    ) ||
    (context as RemoteRequestExecutionContext).pacingDelayMs < 0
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
    phase: job.phase,
    timeoutMs: job.timeoutMs,
    startedAtMs: job.startedAtMs,
    pacingDelayMs: job.pacingDelayMs,
    jitterMs: job.jitterMs,
    adaptiveSlowdownMs: job.adaptiveSlowdownMs,
    timedOut: job.timedOut,
    errorName: job.errorName,
    errorMessage: job.errorMessage,
  });
}

export interface CentralRequestSchedulerOptions {
  readonly timingPolicy?: RequestTimingPolicy;
  readonly timing?: RequestTimingPort;
  readonly random?: () => number;
  readonly providerCoordination?:
    ProviderAdmissionCoordinationPort;
}

export class CentralRequestScheduler {
  readonly #jobs = new Map<string, InternalJob>();
  readonly #seenRequestIds = new Set<string>();
  readonly #queue: string[] = [];
  readonly #events: RemoteRequestSchedulerEvent[] = [];
  readonly #timingPolicy: RequestTimingPolicy;
  readonly #timing: RequestTimingPort;
  readonly #random: () => number;
  readonly #adaptiveSlowdown: AdaptiveRequestSlowdown;
  readonly #providerCoordination:
    ProviderAdmissionCoordinationPort | null;
  #coordinationPendingRequestId: string | null = null;
  #coordinationReleasePending = 0;
  #coordinationFailure: Error | null = null;
  #activeRequestId: string | null = null;
  #eventSequence = 0;
  #admissionSequence = 0;
  #maxObservedRunning = 0;
  #queuedCount = 0;
  #succeededCount = 0;
  #failedCount = 0;
  #cancelledCount = 0;
  #eventHistoryDropped = 0;
  #lastAdmissionStartedAtMs: number | null = null;
  #pacingTimer: unknown | null = null;
  #pacingRequestId: string | null = null;
  #acquisitionPaused = false;
  #disposed = false;

  constructor(
    options: CentralRequestSchedulerOptions = {},
  ) {
    this.#timingPolicy =
      options.timingPolicy ??
      DEFAULT_REQUEST_TIMING_POLICY;
    validateRequestTimingPolicy(
      this.#timingPolicy,
    );
    this.#timing =
      options.timing ??
      SYSTEM_REQUEST_TIMING_PORT;
    this.#random =
      options.random ??
      Math.random;
    this.#adaptiveSlowdown =
      new AdaptiveRequestSlowdown(
        this.#timingPolicy,
      );
    this.#providerCoordination =
      options.providerCoordination ?? null;
  }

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
    const queueDepth =
      this.#queue.filter((id) => {
        const candidate = this.#jobs.get(id);
        return candidate?.state === "QUEUED";
      }).length;
    const snapshot =
      Object.freeze({
        sequence: this.#eventSequence,
        event,
        requestId: job.requestId,
        kind: job.kind,
        queueDepth,
        running: this.#runningCount(),
        admissionId: job.admissionId,
        phase: job.phase,
        timeoutMs: job.timeoutMs,
        pacingDelayMs: job.pacingDelayMs,
        jitterMs: job.jitterMs,
        adaptiveSlowdownMs:
          job.adaptiveSlowdownMs,
      });
    this.#events.push(snapshot);
    const eventOverflow =
      this.#events.length -
      MAX_RETAINED_SCHEDULER_EVENTS;
    if (eventOverflow > 0) {
      this.#events.splice(
        0,
        eventOverflow,
      );
      this.#eventHistoryDropped +=
        eventOverflow;
    }
    recordOperationalActivity({
      category: "api",
      eventType:
        "scheduler." +
        event.toLowerCase().replaceAll("_", "-"),
      severity:
        event === "FAILED" ||
        event === "TIMEOUT_REQUESTED"
          ? "error"
          : event === "CANCELLED" ||
              event === "CANCEL_REQUESTED" ||
              event === "PACING_WAIT"
            ? "warn"
            : "info",
      message:
        "Provider request scheduler state changed.",
      data: Object.freeze({
        requestId: job.requestId,
        kind: job.kind,
        queueDepth,
        running: this.#runningCount(),
        admissionId: job.admissionId,
        admissionSequence:
          job.admissionSequence,
        phase: job.phase,
        timeoutMs: job.timeoutMs,
        pacingDelayMs:
          job.pacingDelayMs,
        jitterMs: job.jitterMs,
        adaptiveSlowdownMs:
          job.adaptiveSlowdownMs,
        timedOut: job.timedOut,
        errorName: job.errorName,
        errorMessage:
          job.errorMessage,
      }),
    });
  }

  #markTerminal(job: InternalJob): void {
    if (job.terminalCounted) {
      return;
    }
    switch (job.state) {
      case "SUCCEEDED":
        this.#succeededCount += 1;
        break;
      case "FAILED":
        this.#failedCount += 1;
        break;
      case "CANCELLED":
        this.#cancelledCount += 1;
        break;
      case "QUEUED":
      case "RUNNING":
        return;
    }
    job.terminalCounted = true;
    this.#jobs.delete(job.requestId);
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

  #clearJobTimeout(job: InternalJob): void {
    if (job.timeoutHandle !== null) {
      this.#timing.clearTimeout(job.timeoutHandle);
      job.timeoutHandle = null;
    }
  }

  #resolveOnce(
    job: InternalJob,
    value: unknown,
  ): void {
    if (job.resultSettled) {
      return;
    }
    job.resultSettled = true;
    job.resolve(value);
  }

  #rejectOnce(
    job: InternalJob,
    error: Error,
  ): void {
    if (job.resultSettled) {
      return;
    }
    job.resultSettled = true;
    job.reject(error);
  }

  #removeQueuedRequest(requestId: string): void {
    const index = this.#queue.indexOf(requestId);
    if (index >= 0) {
      const job =
        this.#jobs.get(requestId);
      this.#queue.splice(index, 1);
      if (
        job?.state === "QUEUED" &&
        this.#queuedCount > 0
      ) {
        this.#queuedCount -= 1;
      }
    }
  }

  #clearPacingWait(requestId: string): void {
    if (this.#pacingRequestId !== requestId) {
      return;
    }
    if (this.#pacingTimer !== null) {
      this.#timing.clearTimeout(this.#pacingTimer);
    }
    this.#pacingTimer = null;
    this.#pacingRequestId = null;
  }

  #coordinationFailureError(
    error: unknown,
  ): RemoteRequestSchedulerError {
    const cause =
      error instanceof Error
        ? error.message
        : String(error);
    return new RemoteRequestSchedulerError(
      "CROSS_TAB_COORDINATION_FAILED",
      "cross-tab provider coordination failed: " +
        cause,
    );
  }

  #releaseCoordination(
    job: InternalJob,
    outcome: ProviderAdmissionCoordinationOutcome,
  ): void {
    const lease = job.coordinationLease;
    job.coordinationLease = null;
    job.coordinationOutcome = outcome;
    if (lease === null) {
      queueMicrotask(() => this.#drain());
      return;
    }

    this.#coordinationReleasePending += 1;
    void lease.release(outcome).then(
      () => {
        this.#coordinationReleasePending -= 1;
        queueMicrotask(() => this.#drain());
      },
      (error: unknown) => {
        this.#coordinationReleasePending -= 1;
        this.#coordinationFailure =
          this.#coordinationFailureError(error);
        recordOperationalActivity({
          category: "error",
          eventType:
            "scheduler.cross-tab-release-failed",
          severity: "error",
          message:
            "Cross-tab provider coordination release failed; later provider admissions are blocked.",
          data: Object.freeze({
            requestId: job.requestId,
            errorMessage:
              this.#coordinationFailure.message,
          }),
        });
        queueMicrotask(() => this.#drain());
      },
    );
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
      this.#clearJobTimeout(job);
      // A provider executor may ignore AbortSignal. Keep the sole
      // provider-facing slot occupied until that executor actually
      // settles, otherwise cancellation could create hidden overlap.
      job.cancelRequested = true;
      job.cancelError = error;
      this.#record(job, "CANCEL_REQUESTED");
      return;
    }

    this.#clearPacingWait(job.requestId);
    this.#removeQueuedRequest(job.requestId);
    job.state = "CANCELLED";
    this.#record(job, "CANCELLED");
    this.#markTerminal(job);
    this.#rejectOnce(job, error);
    queueMicrotask(() => this.#drain());
  }

  #handleTimeout(job: InternalJob): void {
    if (
      this.#disposed ||
      this.#activeRequestId !== job.requestId ||
      job.state !== "RUNNING" ||
      job.timeoutMs === null ||
      job.startedAtMs === null
    ) {
      return;
    }

    const error = new RemoteRequestSchedulerError(
      "REMOTE_REQUEST_TIMEOUT",
      "remote " +
        (job.phase ?? "provider") +
        " request timed out after " +
        job.timeoutMs +
        " ms",
    );

    job.timedOut = true;
    job.cancelRequested = true;
    job.cancelError = error;
    job.errorName = error.name;
    job.errorMessage = error.message;
    this.#clearJobTimeout(job);
    job.controller.abort(error);
    this.#clearExternalAbort(job);
    this.#record(job, "TIMEOUT_REQUESTED");

    const elapsedMs = Math.max(
      0,
      this.#timing.nowMs() - job.startedAtMs,
    );
    const coordinationOutcome =
      Object.freeze({
        outcome: "TIMED_OUT" as const,
        elapsedMs,
        timeoutMs: job.timeoutMs,
      });
    job.coordinationOutcome =
      coordinationOutcome;
    this.#adaptiveSlowdown.record(
      coordinationOutcome,
    );

    // Finite caller lifecycle: timeout is terminal to the caller now.
    // Physical provider occupancy remains until the executor settles.
    job.state = "CANCELLED";
    this.#record(job, "CANCELLED");
    this.#markTerminal(job);
    this.#rejectOnce(job, error);
  }

  #validateBeforeAdmission(job: InternalJob): void {
    if (this.#coordinationFailure !== null) {
      throw this.#coordinationFailure;
    }
    assertRemoteRequestPermission(job.permission);
    if (
      job.permission.kind === "live-chatgpt-web" &&
      job.permission.liveProviderAcquisition !== true
    ) {
      throw new RemoteRequestSchedulerError(
        "LIVE_ACQUISITION_DISABLED",
        "live provider acquisition permission is invalid",
      );
    }

    if (job.resume !== null) {
      assertManualResumeAuthorization(
        job.resume.authorization,
        job.resume.runId,
        this.#timing.nowIso(),
      );
      if (
        job.permission.kind ===
          "live-chatgpt-web" &&
        job.permission.runId !==
          job.resume.runId
      ) {
        throw new RemoteRequestSchedulerError(
          "RESUME_RUN_ID_MISMATCH",
          "live provider permission and manual Resume authorization must identify the same run lineage",
        );
      }
    }
  }

  #settleExecutor(
    job: InternalJob,
    outcome:
      | { readonly kind: "fulfilled"; readonly value: unknown }
      | { readonly kind: "rejected"; readonly error: unknown },
  ): void {
    if (this.#activeRequestId !== job.requestId) {
      return;
    }

    this.#activeRequestId = null;
    this.#clearJobTimeout(job);
    this.#clearExternalAbort(job);

    const elapsedMs =
      job.startedAtMs === null
        ? 0
        : Math.max(
            0,
            this.#timing.nowMs() - job.startedAtMs,
          );

    if (job.timedOut) {
      // Timeout already terminalized the caller and updated slowdown.
      // Keep cross-tab occupancy until the underlying executor physically
      // settles, then release the shared provider admission.
      this.#releaseCoordination(
        job,
        job.coordinationOutcome ??
          Object.freeze({
            outcome: "TIMED_OUT" as const,
            elapsedMs,
            timeoutMs: job.timeoutMs ?? 1,
          }),
      );
      return;
    }

    if (job.cancelRequested) {
      const cancellation =
        job.cancelError ??
        new RemoteRequestSchedulerError(
          "REMOTE_REQUEST_CANCELLED",
          "remote request cancelled",
        );
      const coordinationOutcome =
        Object.freeze({
          outcome: "CANCELLED" as const,
          elapsedMs,
          timeoutMs: job.timeoutMs ?? 1,
        });
      job.state = "CANCELLED";
      job.coordinationOutcome =
        coordinationOutcome;
      this.#adaptiveSlowdown.record(
        coordinationOutcome,
      );
      this.#record(job, "CANCELLED");
      this.#markTerminal(job);
      this.#rejectOnce(job, cancellation);
      this.#releaseCoordination(
        job,
        coordinationOutcome,
      );
      return;
    }

    let coordinationOutcome:
      ProviderAdmissionCoordinationOutcome;
    if (outcome.kind === "fulfilled") {
      job.state = "SUCCEEDED";
      coordinationOutcome =
        Object.freeze({
          outcome: "SUCCESS" as const,
          elapsedMs,
          timeoutMs: job.timeoutMs ?? 1,
        });
      this.#adaptiveSlowdown.record(
        coordinationOutcome,
      );
      this.#record(job, "SUCCEEDED");
      this.#markTerminal(job);
      this.#resolveOnce(job, outcome.value);
    } else {
      const failure =
        outcome.error instanceof Error
          ? outcome.error
          : new Error(String(outcome.error));
      job.state = "FAILED";
      job.errorName = failure.name;
      job.errorMessage = failure.message;
      coordinationOutcome =
        Object.freeze({
          outcome: "FAILED" as const,
          elapsedMs,
          timeoutMs: job.timeoutMs ?? 1,
          cooldownUntilMs:
            retryAfterCooldownUntil(
              failure,
              this.#timing.nowMs(),
            ),
        });
      this.#adaptiveSlowdown.record(
        coordinationOutcome,
      );
      this.#record(job, "FAILED");
      this.#markTerminal(job);
      this.#rejectOnce(job, failure);
    }

    job.coordinationOutcome =
      coordinationOutcome;
    this.#releaseCoordination(
      job,
      coordinationOutcome,
    );
  }

  #admit(
    job: InternalJob,
    timing: RequestStartTiming,
  ): void {
    if (
      this.#disposed ||
      this.#activeRequestId !== null ||
      job.state !== "QUEUED"
    ) {
      return;
    }

    this.#admissionSequence += 1;
    const admissionSequence = this.#admissionSequence;
    const admissionId =
      "remote-admission#" + admissionSequence;
    const startedAtMs = this.#timing.nowMs();

    job.state = "RUNNING";
    job.admissionId = admissionId;
    job.admissionSequence = admissionSequence;
    job.phase = timing.phase;
    job.timeoutMs = timing.timeoutMs;
    job.startedAtMs = startedAtMs;
    job.pacingDelayMs = timing.delayBeforeStartMs;
    job.jitterMs = timing.jitterMs;
    job.adaptiveSlowdownMs =
      timing.adaptiveSlowdownMs;
    this.#activeRequestId = job.requestId;
    this.#lastAdmissionStartedAtMs = startedAtMs;
    this.#maxObservedRunning = Math.max(
      this.#maxObservedRunning,
      this.#runningCount(),
    );
    this.#record(job, "ADMITTED");

    job.timeoutHandle = this.#timing.setTimeout(
      () => this.#handleTimeout(job),
      timing.timeoutMs,
    );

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
        admittedAt: this.#timing.nowIso(),
        phase: timing.phase,
        timeoutMs: timing.timeoutMs,
        minimumSpacingMs:
          timing.minimumSpacingMs,
        jitterMs: timing.jitterMs,
        adaptiveSlowdownMs:
          timing.adaptiveSlowdownMs,
        pacingDelayMs:
          timing.delayBeforeStartMs,
        signal: job.controller.signal,
      });

    let execution: Promise<unknown>;
    try {
      execution = job.execute(context);
    } catch (error) {
      execution = Promise.reject(error);
    }

    void execution.then(
      (value) => {
        this.#settleExecutor(job, {
          kind: "fulfilled",
          value,
        });
      },
      (error: unknown) => {
        this.#settleExecutor(job, {
          kind: "rejected",
          error,
        });
      },
    );
  }

  pauseAcquisition(): void {
    this.#acquisitionPaused = true;
  }

  resumeAcquisition(): void {
    if (this.#disposed) {
      return;
    }
    this.#acquisitionPaused = false;
    this.#drain();
  }

  isAcquisitionPaused(): boolean {
    return this.#acquisitionPaused;
  }

  #drain(): void {
    if (
      this.#disposed ||
      this.#acquisitionPaused ||
      this.#activeRequestId !== null ||
      this.#pacingTimer !== null ||
      this.#coordinationPendingRequestId !== null ||
      this.#coordinationReleasePending > 0
    ) {
      return;
    }

    let job: InternalJob | undefined;
    for (const id of this.#queue) {
      const candidate = this.#jobs.get(id);
      if (
        candidate !== undefined &&
        candidate.state === "QUEUED"
      ) {
        job = candidate;
        break;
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
      this.#removeQueuedRequest(job.requestId);
      job.state = "FAILED";
      job.errorName = failure.name;
      job.errorMessage = failure.message;
      this.#clearExternalAbort(job);
      this.#record(job, "FAILED");
      this.#markTerminal(job);
      this.#rejectOnce(job, failure);
      queueMicrotask(() => this.#drain());
      return;
    }

    if (this.#providerCoordination !== null) {
      const coordinatedJob = job;
      this.#coordinationPendingRequestId =
        coordinatedJob.requestId;
      void this.#providerCoordination
        .acquire({
          kind: coordinatedJob.kind,
          timingPolicy: this.#timingPolicy,
          random: this.#random,
          signal: coordinatedJob.controller.signal,
        })
        .then(
          (lease) => {
            if (
              this.#coordinationPendingRequestId ===
              coordinatedJob.requestId
            ) {
              this.#coordinationPendingRequestId =
                null;
            }

            coordinatedJob.coordinationLease =
              lease;
            if (
              this.#disposed ||
              coordinatedJob.state !== "QUEUED"
            ) {
              this.#releaseCoordination(
                coordinatedJob,
                Object.freeze({
                  outcome: "CANCELLED" as const,
                  elapsedMs: 0,
                  timeoutMs:
                    lease.timing.timeoutMs,
                }),
              );
              return;
            }

            this.#adaptiveSlowdown.synchronize(
              lease.adaptiveSlowdownLevel,
            );
            const timing = lease.timing;
            coordinatedJob.phase =
              timing.phase;
            coordinatedJob.timeoutMs =
              timing.timeoutMs;
            coordinatedJob.pacingDelayMs =
              timing.delayBeforeStartMs;
            coordinatedJob.jitterMs =
              timing.jitterMs;
            coordinatedJob.adaptiveSlowdownMs =
              timing.adaptiveSlowdownMs;
            if (this.#acquisitionPaused) {
              this.#releaseCoordination(
                coordinatedJob,
                Object.freeze({
                  outcome: "CANCELLED" as const,
                  elapsedMs: 0,
                  timeoutMs:
                    lease.timing.timeoutMs,
                }),
              );
              return;
            }
            if (
              timing.delayBeforeStartMs > 0
            ) {
              this.#record(
                coordinatedJob,
                "PACING_WAIT",
              );
            }
            this.#removeQueuedRequest(
              coordinatedJob.requestId,
            );
            this.#admit(
              coordinatedJob,
              timing,
            );
          },
          (error: unknown) => {
            if (
              this.#coordinationPendingRequestId ===
              coordinatedJob.requestId
            ) {
              this.#coordinationPendingRequestId =
                null;
            }
            if (
              coordinatedJob.state ===
              "CANCELLED"
            ) {
              queueMicrotask(
                () => this.#drain(),
              );
              return;
            }

            const failure =
              this.#coordinationFailureError(
                error,
              );
            this.#coordinationFailure =
              failure;
            this.#removeQueuedRequest(
              coordinatedJob.requestId,
            );
            coordinatedJob.state =
              "FAILED";
            coordinatedJob.errorName =
              failure.name;
            coordinatedJob.errorMessage =
              failure.message;
            this.#clearExternalAbort(
              coordinatedJob,
            );
            this.#record(
              coordinatedJob,
              "FAILED",
            );
            this.#markTerminal(
              coordinatedJob,
            );
            this.#rejectOnce(
              coordinatedJob,
              failure,
            );
            queueMicrotask(
              () => this.#drain(),
            );
          },
        );
      return;
    }

    const timing = planRequestStart({
      kind: job.kind,
      policy: this.#timingPolicy,
      nowMs: this.#timing.nowMs(),
      lastStartMs:
        this.#lastAdmissionStartedAtMs,
      adaptiveSlowdown:
        this.#adaptiveSlowdown.snapshot(),
      random: this.#random,
    });

    job.phase = timing.phase;
    job.timeoutMs = timing.timeoutMs;
    job.pacingDelayMs =
      timing.delayBeforeStartMs;
    job.jitterMs = timing.jitterMs;
    job.adaptiveSlowdownMs =
      timing.adaptiveSlowdownMs;

    if (timing.delayBeforeStartMs > 0) {
      this.#pacingRequestId = job.requestId;
      this.#record(job, "PACING_WAIT");
      this.#pacingTimer = this.#timing.setTimeout(
        () => {
          this.#pacingTimer = null;
          this.#pacingRequestId = null;

          if (
            this.#disposed ||
            this.#acquisitionPaused ||
            this.#activeRequestId !== null ||
            job?.state !== "QUEUED"
          ) {
            this.#drain();
            return;
          }

          this.#removeQueuedRequest(
            job.requestId,
          );
          this.#admit(job, timing);
        },
        timing.delayBeforeStartMs,
      );
      return;
    }

    this.#removeQueuedRequest(job.requestId);
    this.#admit(job, timing);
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
    if (this.#seenRequestIds.has(requestId)) {
      throw new RemoteRequestSchedulerError(
        "DUPLICATE_REQUEST_ID",
        "remote requestId already exists: " + requestId,
      );
    }
    this.#seenRequestIds.add(requestId);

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
      phase: null,
      timeoutMs: null,
      startedAtMs: null,
      pacingDelayMs: null,
      jitterMs: null,
      adaptiveSlowdownMs: null,
      timeoutHandle: null,
      timedOut: false,
      resultSettled: false,
      terminalCounted: false,
      coordinationLease: null,
      coordinationOutcome: null,
    };

    this.#jobs.set(requestId, job);
    this.#queue.push(requestId);
    this.#queuedCount += 1;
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
    return Object.freeze({
      schemaVersion:
        CENTRAL_REQUEST_SCHEDULER_SCHEMA_VERSION,
      providerConcurrency:
        PROVIDER_REQUEST_CONCURRENCY,
      queued: this.#queuedCount,
      running: this.#runningCount(),
      succeeded:
        this.#succeededCount,
      failed:
        this.#failedCount,
      cancelled:
        this.#cancelledCount,
      maxObservedRunning:
        this.#maxObservedRunning,
      totalAdmissions:
        this.#admissionSequence,
      pacingRequestId:
        this.#pacingRequestId,
      pacingDelayMs:
        this.#pacingRequestId === null
          ? null
          : (this.#jobs.get(
              this.#pacingRequestId,
            )?.pacingDelayMs ?? null),
      adaptiveSlowdownLevel:
        this.#adaptiveSlowdown.snapshot().level,
      adaptiveSlowdownExtraMs:
        this.#adaptiveSlowdown.snapshot()
          .extraSpacingMs,
      timingPolicy: this.#timingPolicy,
      disposed: this.#disposed,
      retainedJobs:
        this.#jobs.size,
      eventHistoryDropped:
        this.#eventHistoryDropped,
      events: Object.freeze([...this.#events]),
    });
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;

    if (this.#pacingTimer !== null) {
      this.#timing.clearTimeout(
        this.#pacingTimer,
      );
      this.#pacingTimer = null;
      this.#pacingRequestId = null;
    }

    for (const job of this.#jobs.values()) {
      if (
        job.state === "SUCCEEDED" ||
        job.state === "FAILED" ||
        (job.state === "CANCELLED" &&
          job.resultSettled)
      ) {
        continue;
      }

      const error = new RemoteRequestSchedulerError(
        "REMOTE_REQUEST_CANCELLED",
        "central request scheduler disposed",
      );
      job.cancelRequested = true;
      job.cancelError = error;
      job.errorName = error.name;
      job.errorMessage = error.message;
      job.controller.abort(error);
      this.#clearJobTimeout(job);
      this.#clearExternalAbort(job);
      this.#removeQueuedRequest(job.requestId);
      job.state = "CANCELLED";
      this.#record(job, "CANCELLED");
      this.#markTerminal(job);
      this.#rejectOnce(job, error);
    }

    this.#queue.length = 0;
    // Keep a physically running executor occupying the provider slot until
    // it actually settles, even after dispose() has terminalized callers.
    // This preserves truthful liveness/occupancy for teardown coordination.
  }
}
