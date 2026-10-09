import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import {
  LOCAL_PROCESSING_DEFAULT_CONCURRENCY,
  LOCAL_PROCESSING_MAX_CONCURRENCY,
  LOCAL_PROCESSING_PROTOCOL_VERSION,
  assertLocalProcessingConcurrency,
  type LocalProcessingResult,
  type LocalProcessingTask,
  type LocalProcessingWorkerRequest,
  type LocalProcessingWorkerResponse,
  type LocalProcessingWireTask,
} from "./local-processing-protocol.js";

export type LocalProcessingTaskState =
  | "QUEUED"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

export interface LocalProcessingTaskSnapshot {
  readonly id: string;
  readonly operation: LocalProcessingTask["operation"];
  readonly workClass: LocalProcessingTask["workClass"];
  readonly state: LocalProcessingTaskState;
  readonly errorName: string | null;
  readonly errorMessage: string | null;
}

export interface LocalProcessingTaskHandle {
  readonly id: string;
  readonly result: Promise<LocalProcessingResult>;
  snapshot(): LocalProcessingTaskSnapshot;
  cancel(reason?: string): void;
}

export interface LocalProcessingWorkerTransport {
  postMessage(
    message: LocalProcessingWorkerRequest,
    transfer?: readonly Transferable[],
  ): void;
  addEventListener(
    type: "message",
    listener: (
      event: MessageEvent<LocalProcessingWorkerResponse>,
    ) => void,
  ): void;
  addEventListener(
    type: "error",
    listener: (event: ErrorEvent) => void,
  ): void;
  addEventListener(
    type: "messageerror",
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  removeEventListener?(
    type: "message",
    listener: (
      event: MessageEvent<LocalProcessingWorkerResponse>,
    ) => void,
  ): void;
  removeEventListener?(
    type: "error",
    listener: (event: ErrorEvent) => void,
  ): void;
  removeEventListener?(
    type: "messageerror",
    listener: (event: MessageEvent<unknown>) => void,
  ): void;
  terminate(): void;
}

export type LocalProcessingWorkerFactory =
  () => LocalProcessingWorkerTransport;

export interface LocalProcessingPoolOptions {
  readonly concurrency?: number;
  readonly bufferItems?: number;
  readonly bufferBytes?: number;
  readonly taskTimeoutMs?: number;
}

export interface LocalProcessingPoolSnapshot {
  readonly configuredConcurrency: number;
  readonly maxConcurrency: typeof LOCAL_PROCESSING_MAX_CONCURRENCY;
  readonly configuredBufferItems: number;
  readonly configuredBufferBytes: number;
  readonly configuredTaskTimeoutMs: number;
  readonly bufferedItems: number;
  readonly bufferedBytes: number;
  readonly retainedJobs: number;
  readonly queuedBytes: number;
  readonly runningBytes: number;
  readonly queued: number;
  readonly running: number;
  readonly succeeded: number;
  readonly failed: number;
  readonly cancelled: number;
  readonly disposed: boolean;
}

export class LocalProcessingCancelledError extends Error {
  readonly code = "LOCAL_PROCESSING_CANCELLED" as const;

  constructor(message: string) {
    super(message);
    this.name = "LocalProcessingCancelledError";
  }
}

export class LocalProcessingBufferLimitError extends Error {
  readonly code = "LOCAL_PROCESSING_BUFFER_LIMIT" as const;

  constructor(message: string) {
    super(message);
    this.name = "LocalProcessingBufferLimitError";
  }
}

export class LocalProcessingWorkerFailureError extends Error {
  readonly code = "LOCAL_PROCESSING_WORKER_FAILURE" as const;
  readonly workerErrorCode: string | null;

  constructor(
    message: string,
    workerErrorCode: string | null = null,
  ) {
    super(message);
    this.name = "LocalProcessingWorkerFailureError";
    this.workerErrorCode = workerErrorCode;
  }
}


function workerConstructionFailure(
  error: unknown,
  context: string,
): LocalProcessingWorkerFailureError {
  const failure =
    error instanceof Error
      ? error
      : new Error(String(error));
  return new LocalProcessingWorkerFailureError(
    `${context}: ${failure.message}`,
  );
}

interface JobRecord {
  readonly id: string;
  task: LocalProcessingTask | null;
  readonly operation: LocalProcessingTask["operation"];
  readonly workClass: LocalProcessingTask["workClass"];
  readonly approximateBytes: number;
  state: LocalProcessingTaskState;
  errorName: string | null;
  errorMessage: string | null;
  readonly resolve: (value: LocalProcessingResult) => void;
  readonly reject: (error: Error) => void;
  readonly result: Promise<LocalProcessingResult>;
  abortSignal: AbortSignal | null;
  abortListener: (() => void) | null;
  watchdogTimer: ReturnType<typeof setTimeout> | null;
}

interface WorkerSlot {
  worker: LocalProcessingWorkerTransport;
  jobId: string | null;
  readonly messageListener: (
    event: MessageEvent<LocalProcessingWorkerResponse>,
  ) => void;
  readonly errorListener: (event: ErrorEvent) => void;
  readonly messageErrorListener: (
    event: MessageEvent<unknown>,
  ) => void;
}

function copiedBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = bytes.slice();
  return copy.buffer.slice(
    copy.byteOffset,
    copy.byteOffset + copy.byteLength,
  ) as ArrayBuffer;
}

function wireTask(
  task: LocalProcessingTask,
): {
  readonly task: LocalProcessingWireTask;
  readonly transfer: readonly Transferable[];
} {
  switch (task.operation) {
    case "sha256": {
      const buffer = copiedBuffer(task.bytes);
      return Object.freeze({
        task: Object.freeze({
          operation: task.operation,
          workClass: task.workClass,
          bytes: buffer,
        }),
        transfer: Object.freeze([buffer]),
      });
    }
    case "normalize-conversation":
      return Object.freeze({
        task: Object.freeze({
          operation: task.operation,
          workClass: task.workClass,
          conversation: task.conversation,
        }),
        transfer: Object.freeze([]),
      });
    case "normalize-provider-record":
      return Object.freeze({
        task: Object.freeze({
          operation: task.operation,
          workClass: task.workClass,
          conversation: task.conversation,
          input: task.input,
        }),
        transfer: Object.freeze([]),
      });
  }
}

const DEFAULT_BUFFER_ITEMS = 16;
const DEFAULT_BUFFER_BYTES = 64 * 1024 * 1024;
export const LOCAL_PROCESSING_DEFAULT_TASK_TIMEOUT_MS =
  120_000 as const;

function positiveBufferLimit(
  value: number,
  label: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new RangeError(
      label + " must be a positive safe integer",
    );
  }
  return value;
}

function approximateTaskBytes(
  task: LocalProcessingTask,
): number {
  if (task.operation === "sha256") {
    return task.bytes.byteLength;
  }
  try {
    const payload =
      task.operation === "normalize-provider-record"
        ? {
            conversation: task.conversation,
            input: task.input,
          }
        : task.conversation;
    return new TextEncoder().encode(
      JSON.stringify(payload),
    ).byteLength;
  } catch {
    throw new LocalProcessingBufferLimitError(
      "local processing task could not be sized for bounded admission",
    );
  }
}

function snapshotOf(
  job: JobRecord,
): LocalProcessingTaskSnapshot {
  return Object.freeze({
    id: job.id,
    operation: job.operation,
    workClass: job.workClass,
    state: job.state,
    errorName: job.errorName,
    errorMessage: job.errorMessage,
  });
}

function workerErrorMessage(event: ErrorEvent): string {
  return event.message.trim().length > 0
    ? event.message
    : "local processing worker emitted an error";
}

export class LocalProcessingPool {
  readonly #factory: LocalProcessingWorkerFactory;
  readonly #concurrency: number;
  readonly #bufferItems: number;
  readonly #bufferBytes: number;
  readonly #taskTimeoutMs: number;
  readonly #slots: WorkerSlot[] = [];
  readonly #jobs = new Map<string, JobRecord>();
  readonly #queue: string[] = [];
  readonly #capacityWaiters = new Set<() => void>();
  #nextId = 1;
  #succeeded = 0;
  #failed = 0;
  #cancelled = 0;
  #disposed = false;

  constructor(
    factory: LocalProcessingWorkerFactory,
    options: LocalProcessingPoolOptions = {},
  ) {
    this.#factory = factory;
    this.#concurrency = assertLocalProcessingConcurrency(
      options.concurrency ??
        LOCAL_PROCESSING_DEFAULT_CONCURRENCY,
    );
    this.#bufferItems = positiveBufferLimit(
      options.bufferItems ??
        DEFAULT_BUFFER_ITEMS,
      "local processing bufferItems",
    );
    this.#bufferBytes = positiveBufferLimit(
      options.bufferBytes ??
        DEFAULT_BUFFER_BYTES,
      "local processing bufferBytes",
    );
    this.#taskTimeoutMs = positiveBufferLimit(
      options.taskTimeoutMs ??
        LOCAL_PROCESSING_DEFAULT_TASK_TIMEOUT_MS,
      "local processing taskTimeoutMs",
    );

    try {
      for (
        let index = 0;
        index < this.#concurrency;
        index += 1
      ) {
        this.#slots.push(this.#createSlot());
      }
    } catch (error) {
      for (const slot of this.#slots) {
        this.#detach(slot);
        slot.worker.terminate();
      }
      this.#slots.length = 0;
      this.#disposed = true;
      recordOperationalActivity({
        category: "error",
        eventType:
          "processing.pool-initialization-failed",
        severity: "error",
        message:
          "Local processing worker pool initialization failed.",
        data: Object.freeze({
          configuredConcurrency:
            this.#concurrency,
          configuredBufferItems:
            this.#bufferItems,
          configuredBufferBytes:
            this.#bufferBytes,
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
      });
      throw workerConstructionFailure(
        error,
        "local processing worker pool initialization failed",
      );
    }
    recordOperationalActivity({
      category: "processing",
      eventType:
        "processing.pool-initialized",
      message:
        "Local processing worker pool initialized.",
      data: Object.freeze({
        configuredConcurrency:
          this.#concurrency,
        configuredBufferItems:
          this.#bufferItems,
        configuredBufferBytes:
          this.#bufferBytes,
      }),
    });
  }

  get concurrency(): number {
    return this.#concurrency;
  }

  #activeBufferUsage(): {
    readonly items: number;
    readonly bytes: number;
    readonly queuedBytes: number;
    readonly runningBytes: number;
  } {
    let items = 0;
    let bytes = 0;
    let queuedBytes = 0;
    let runningBytes = 0;
    for (const job of this.#jobs.values()) {
      if (
        job.state !== "QUEUED" &&
        job.state !== "RUNNING"
      ) {
        continue;
      }
      items += 1;
      bytes += job.approximateBytes;
      if (job.state === "QUEUED") {
        queuedBytes += job.approximateBytes;
      } else {
        runningBytes += job.approximateBytes;
      }
    }
    return Object.freeze({
      items,
      bytes,
      queuedBytes,
      runningBytes,
    });
  }

  #canAdmit(bytes: number): boolean {
    const usage = this.#activeBufferUsage();
    return (
      usage.items < this.#bufferItems &&
      usage.bytes + bytes <= this.#bufferBytes
    );
  }

  #notifyCapacity(): void {
    for (const waiter of this.#capacityWaiters) {
      waiter();
    }
    this.#capacityWaiters.clear();
  }

  async submitWhenAvailable(
    task: LocalProcessingTask,
    options: {
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<LocalProcessingTaskHandle> {
    const bytes = approximateTaskBytes(task);
    if (bytes > this.#bufferBytes) {
      throw new LocalProcessingBufferLimitError(
        `local processing task requires ${String(bytes)} bytes but bufferBytes is ${String(this.#bufferBytes)}`,
      );
    }
    while (!this.#canAdmit(bytes)) {
      if (this.#disposed) {
        throw new Error(
          "local processing pool is disposed",
        );
      }
      if (options.signal?.aborted === true) {
        throw new LocalProcessingCancelledError(
          options.signal.reason instanceof Error
            ? options.signal.reason.message
            : typeof options.signal.reason === "string"
              ? options.signal.reason
              : "local processing task cancelled before admission",
        );
      }
      await new Promise<void>((resolve) => {
        const signal = options.signal;
        const wake = (): void => {
          this.#capacityWaiters.delete(wake);
          signal?.removeEventListener(
            "abort",
            wake,
          );
          resolve();
        };
        this.#capacityWaiters.add(wake);
        signal?.addEventListener(
          "abort",
          wake,
          { once: true },
        );
      });
    }
    return this.submit(task, options);
  }

  #createSlot(): WorkerSlot {
    let worker: LocalProcessingWorkerTransport;
    try {
      worker = this.#factory();
    } catch (error) {
      throw workerConstructionFailure(
        error,
        "local processing worker construction failed",
      );
    }

    const slot = {} as WorkerSlot;

    const messageListener = (
      event: MessageEvent<LocalProcessingWorkerResponse>,
    ): void => {
      this.#handleWorkerMessage(slot, event.data);
    };
    const errorListener = (event: ErrorEvent): void => {
      this.#handleWorkerFailure(
        slot,
        new LocalProcessingWorkerFailureError(
          workerErrorMessage(event),
        ),
      );
    };
    const messageErrorListener = (): void => {
      this.#handleWorkerFailure(
        slot,
        new LocalProcessingWorkerFailureError(
          "local processing worker message could not be deserialized",
        ),
      );
    };

    Object.assign(slot, {
      worker,
      jobId: null,
      messageListener,
      errorListener,
      messageErrorListener,
    });

    try {
      worker.addEventListener("message", messageListener);
      worker.addEventListener("error", errorListener);
      worker.addEventListener(
        "messageerror",
        messageErrorListener,
      );
    } catch (error) {
      worker.removeEventListener?.(
        "message",
        messageListener,
      );
      worker.removeEventListener?.(
        "error",
        errorListener,
      );
      worker.removeEventListener?.(
        "messageerror",
        messageErrorListener,
      );
      worker.terminate();
      throw workerConstructionFailure(
        error,
        "local processing worker listener initialization failed",
      );
    }

    return slot;
  }

  #detach(slot: WorkerSlot): void {
    slot.worker.removeEventListener?.(
      "message",
      slot.messageListener,
    );
    slot.worker.removeEventListener?.(
      "error",
      slot.errorListener,
    );
    slot.worker.removeEventListener?.(
      "messageerror",
      slot.messageErrorListener,
    );
  }

  #replaceWorker(slot: WorkerSlot): void {
    this.#detach(slot);
    slot.worker.terminate();
    if (this.#disposed) {
      return;
    }

    const index = this.#slots.indexOf(slot);
    if (index < 0) {
      return;
    }

    try {
      const replacement = this.#createSlot();
      this.#slots[index] = replacement;
    } catch {
      // A pool whose configured capacity cannot be restored must fail
      // closed. dispose() settles every queued/running promise and
      // terminates all remaining workers; the current terminal job is
      // settled by its caller immediately after this returns.
      this.dispose();
    }
  }

  #clearAbort(job: JobRecord): void {
    if (
      job.abortSignal !== null &&
      job.abortListener !== null
    ) {
      job.abortSignal.removeEventListener(
        "abort",
        job.abortListener,
      );
    }
    job.abortSignal = null;
    job.abortListener = null;
  }

  #clearWatchdog(job: JobRecord): void {
    if (job.watchdogTimer !== null) {
      clearTimeout(job.watchdogTimer);
      job.watchdogTimer = null;
    }
  }

  #startWatchdog(
    slot: WorkerSlot,
    job: JobRecord,
  ): void {
    this.#clearWatchdog(job);
    job.watchdogTimer = setTimeout(() => {
      if (
        job.state !== "RUNNING" ||
        slot.jobId !== job.id
      ) {
        return;
      }
      job.watchdogTimer = null;
      this.#handleWorkerFailure(
        slot,
        new LocalProcessingWorkerFailureError(
          "local processing task timed out after " +
            String(this.#taskTimeoutMs) +
            " ms",
          "LOCAL_PROCESSING_TASK_TIMEOUT",
        ),
      );
    }, this.#taskTimeoutMs);
  }

  #retireTerminalJob(
    job: JobRecord,
    state: "SUCCEEDED" | "FAILED" | "CANCELLED",
  ): void {
    job.state = state;
    this.#clearAbort(job);
    this.#clearWatchdog(job);
    job.task = null;
    this.#jobs.delete(job.id);
    if (state === "SUCCEEDED") {
      this.#succeeded += 1;
    } else if (state === "FAILED") {
      this.#failed += 1;
    } else {
      this.#cancelled += 1;
    }
  }

  #finish(
    slot: WorkerSlot,
    job: JobRecord,
    nextState: "SUCCEEDED" | "FAILED",
    value: LocalProcessingResult | Error,
  ): void {
    if (
      job.state !== "RUNNING" ||
      slot.jobId !== job.id
    ) {
      return;
    }

    slot.jobId = null;

    if (nextState === "SUCCEEDED") {
      this.#retireTerminalJob(
        job,
        "SUCCEEDED",
      );
      recordOperationalActivity({
        category: "processing",
        eventType:
          "processing.local-task-succeeded",
        message:
          "Local processing task succeeded.",
        data: Object.freeze({
          taskId: job.id,
          operation:
            job.operation,
          workClass:
            job.workClass,
          approximateBytes:
            job.approximateBytes,
        }),
      });
      job.resolve(value as LocalProcessingResult);
    } else {
      const error = value as Error;
      job.errorName = error.name;
      job.errorMessage = error.message;
      this.#retireTerminalJob(
        job,
        "FAILED",
      );
      recordOperationalActivity({
        category: "error",
        eventType:
          "processing.local-task-failed",
        severity: "error",
        message:
          "Local processing task failed.",
        data: Object.freeze({
          taskId: job.id,
          operation:
            job.operation,
          workClass:
            job.workClass,
          approximateBytes:
            job.approximateBytes,
          errorName:
            error.name,
          errorMessage:
            error.message,
        }),
      });
      job.reject(error);
    }

    this.#notifyCapacity();
    this.#drain();
  }

  #handleWorkerMessage(
    slot: WorkerSlot,
    response: LocalProcessingWorkerResponse,
  ): void {
    if (
      response.protocolVersion !==
      LOCAL_PROCESSING_PROTOCOL_VERSION
    ) {
      this.#handleWorkerFailure(
        slot,
        new LocalProcessingWorkerFailureError(
          "local processing worker protocol version mismatch",
        ),
      );
      return;
    }

    const jobId = slot.jobId;
    if (jobId === null || response.id !== jobId) {
      return;
    }
    const job = this.#jobs.get(jobId);
    if (job === undefined || job.state !== "RUNNING") {
      return;
    }

    if (!response.ok) {
      const error =
        new LocalProcessingWorkerFailureError(
          response.error.message,
          response.error.code ?? null,
        );
      error.name = response.error.name;
      this.#finish(slot, job, "FAILED", error);
      return;
    }

    if (
      response.result.operation !== job.operation
    ) {
      this.#handleWorkerFailure(
        slot,
        new LocalProcessingWorkerFailureError(
          "local processing worker returned a mismatched operation",
        ),
      );
      return;
    }

    this.#finish(
      slot,
      job,
      "SUCCEEDED",
      response.result,
    );
  }

  #handleWorkerFailure(
    slot: WorkerSlot,
    error: Error,
  ): void {
    const jobId = slot.jobId;
    slot.jobId = null;

    if (jobId !== null) {
      const job = this.#jobs.get(jobId);
      if (job !== undefined && job.state === "RUNNING") {
        job.errorName = error.name;
        job.errorMessage = error.message;
        this.#retireTerminalJob(
          job,
          "FAILED",
        );
        recordOperationalActivity({
          category: "error",
          eventType:
            "processing.local-worker-failed",
          severity: "error",
          message:
            "Local processing worker failed.",
          data: Object.freeze({
            taskId: job.id,
            operation:
              job.operation,
            workClass:
              job.workClass,
            errorName:
              error.name,
            errorMessage:
              error.message,
          }),
        });
        job.reject(error);
      }
    }

    this.#replaceWorker(slot);
    this.#notifyCapacity();
    this.#drain();
  }

  #cancel(job: JobRecord, reason: string): void {
    if (
      job.state === "SUCCEEDED" ||
      job.state === "FAILED" ||
      job.state === "CANCELLED"
    ) {
      return;
    }

    const error = new LocalProcessingCancelledError(
      reason.trim().length > 0
        ? reason
        : "local processing task cancelled",
    );
    job.errorName = error.name;
    job.errorMessage = error.message;

    const slot = this.#slots.find(
      (candidate) => candidate.jobId === job.id,
    );
    this.#retireTerminalJob(
      job,
      "CANCELLED",
    );
    recordOperationalActivity({
      category: "processing",
      eventType:
        "processing.local-task-cancelled",
      severity: "warn",
      message:
        "Local processing task cancelled.",
      data: Object.freeze({
        taskId: job.id,
        operation:
          job.operation,
        workClass:
          job.workClass,
        reason:
          error.message,
      }),
    });
    if (slot !== undefined) {
      slot.jobId = null;
      this.#replaceWorker(slot);
    }

    job.reject(error);
    this.#notifyCapacity();
    this.#drain();
  }

  #drain(): void {
    if (this.#disposed) {
      return;
    }

    for (const slot of this.#slots) {
      if (slot.jobId !== null) {
        continue;
      }

      let job: JobRecord | undefined;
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

      if (job.task === null) {
        throw new Error(
          "queued local processing job lost its task payload",
        );
      }
      const wire = wireTask(job.task);
      const request: LocalProcessingWorkerRequest = {
        protocolVersion:
          LOCAL_PROCESSING_PROTOCOL_VERSION,
        id: job.id,
        type: "run",
        task: wire.task,
      };

      job.state = "RUNNING";
      slot.jobId = job.id;
      this.#startWatchdog(slot, job);
      recordOperationalActivity({
        category: "processing",
        eventType:
          "processing.local-task-started",
        message:
          "Local processing task started.",
        data: Object.freeze({
          taskId: job.id,
          operation:
            job.operation,
          workClass:
            job.workClass,
          approximateBytes:
            job.approximateBytes,
          queueDepth:
            this.#queue.length,
        }),
      });

      try {
        slot.worker.postMessage(
          request,
          wire.transfer,
        );
      } catch (error) {
        this.#handleWorkerFailure(
          slot,
          error instanceof Error
            ? error
            : new Error(String(error)),
        );
      }
    }
  }

  submit(
    task: LocalProcessingTask,
    options: {
      readonly signal?: AbortSignal;
    } = {},
  ): LocalProcessingTaskHandle {
    if (this.#disposed) {
      throw new Error(
        "local processing pool is disposed",
      );
    }

    const approximateBytes =
      approximateTaskBytes(task);
    if (approximateBytes > this.#bufferBytes) {
      throw new LocalProcessingBufferLimitError(
        `local processing task requires ${String(approximateBytes)} bytes but bufferBytes is ${String(this.#bufferBytes)}`,
      );
    }
    if (!this.#canAdmit(approximateBytes)) {
      const usage = this.#activeBufferUsage();
      throw new LocalProcessingBufferLimitError(
        `local processing buffer is full: ${String(usage.items)}/${String(this.#bufferItems)} items, ${String(usage.bytes)}/${String(this.#bufferBytes)} bytes`,
      );
    }

    const id = `local-processing#${this.#nextId}`;
    this.#nextId += 1;

    let resolveResult:
      | ((value: LocalProcessingResult) => void)
      | undefined;
    let rejectResult:
      | ((error: Error) => void)
      | undefined;
    const result = new Promise<LocalProcessingResult>(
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
        "local processing promise initialization failed",
      );
    }

    const job: JobRecord = {
      id,
      task,
      operation: task.operation,
      workClass: task.workClass,
      approximateBytes,
      state: "QUEUED",
      errorName: null,
      errorMessage: null,
      resolve: resolveResult,
      reject: rejectResult,
      result,
      abortSignal: options.signal ?? null,
      abortListener: null,
      watchdogTimer: null,
    };

    this.#jobs.set(id, job);
    this.#queue.push(id);
    recordOperationalActivity({
      category: "processing",
      eventType:
        "processing.local-task-enqueued",
      message:
        "Local processing task admitted to the bounded pool.",
      data: Object.freeze({
        taskId: id,
        operation:
          task.operation,
        workClass:
          task.workClass,
        approximateBytes,
        queueDepth:
          this.#queue.length,
        bufferItems:
          this.#activeBufferUsage().items,
        bufferBytes:
          this.#activeBufferUsage().bytes,
      }),
    });

    if (options.signal !== undefined) {
      const abort = (): void => {
        this.#cancel(
          job,
          options.signal?.reason instanceof Error
            ? options.signal.reason.message
            : typeof options.signal?.reason === "string"
              ? options.signal.reason
              : "local processing task cancelled",
        );
      };
      job.abortListener = abort;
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
      id,
      result,
      snapshot: () => snapshotOf(job),
      cancel: (reason = "local processing task cancelled") => {
        this.#cancel(job, reason);
      },
    });
  }

  snapshot(): LocalProcessingPoolSnapshot {
    let queued = 0;
    let running = 0;
    for (const job of this.#jobs.values()) {
      if (job.state === "QUEUED") {
        queued += 1;
      } else if (job.state === "RUNNING") {
        running += 1;
      }
    }

    const usage = this.#activeBufferUsage();
    return Object.freeze({
      configuredConcurrency: this.#concurrency,
      maxConcurrency:
        LOCAL_PROCESSING_MAX_CONCURRENCY,
      configuredBufferItems: this.#bufferItems,
      configuredBufferBytes: this.#bufferBytes,
      configuredTaskTimeoutMs:
        this.#taskTimeoutMs,
      bufferedItems: usage.items,
      bufferedBytes: usage.bytes,
      retainedJobs: this.#jobs.size,
      queuedBytes: usage.queuedBytes,
      runningBytes: usage.runningBytes,
      queued,
      running,
      succeeded: this.#succeeded,
      failed: this.#failed,
      cancelled: this.#cancelled,
      disposed: this.#disposed,
    });
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;

    for (const job of Array.from(this.#jobs.values())) {
      if (
        job.state === "QUEUED" ||
        job.state === "RUNNING"
      ) {
        const error =
          new LocalProcessingCancelledError(
            "local processing pool disposed",
          );
        job.errorName = error.name;
        job.errorMessage = error.message;
        this.#retireTerminalJob(
          job,
          "CANCELLED",
        );
        job.reject(error);
      }
    }

    for (const slot of this.#slots) {
      this.#detach(slot);
      slot.worker.terminate();
      slot.jobId = null;
    }
    this.#queue.length = 0;
    this.#notifyCapacity();
    recordOperationalActivity({
      category: "processing",
      eventType:
        "processing.pool-disposed",
      message:
        "Local processing worker pool disposed.",
      data: Object.freeze({
        succeeded:
          this.#succeeded,
        failed:
          this.#failed,
        cancelled:
          this.#cancelled,
      }),
    });
  }
}

export function createBrowserLocalProcessingWorkerFactory(
  workerUrl: string | URL,
): LocalProcessingWorkerFactory {
  return () =>
    new Worker(workerUrl, {
      type: "module",
      name: "chatgpt-backup-local-processing",
    }) as unknown as LocalProcessingWorkerTransport;
}
