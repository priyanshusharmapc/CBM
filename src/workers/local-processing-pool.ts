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
}

export interface LocalProcessingPoolSnapshot {
  readonly configuredConcurrency: number;
  readonly maxConcurrency: typeof LOCAL_PROCESSING_MAX_CONCURRENCY;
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
  readonly task: LocalProcessingTask;
  state: LocalProcessingTaskState;
  errorName: string | null;
  errorMessage: string | null;
  readonly resolve: (value: LocalProcessingResult) => void;
  readonly reject: (error: Error) => void;
  readonly result: Promise<LocalProcessingResult>;
  abortSignal: AbortSignal | null;
  abortListener: (() => void) | null;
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
  }
}

function snapshotOf(
  job: JobRecord,
): LocalProcessingTaskSnapshot {
  return Object.freeze({
    id: job.id,
    operation: job.task.operation,
    workClass: job.task.workClass,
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
  readonly #slots: WorkerSlot[] = [];
  readonly #jobs = new Map<string, JobRecord>();
  readonly #queue: string[] = [];
  #nextId = 1;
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
      throw workerConstructionFailure(
        error,
        "local processing worker pool initialization failed",
      );
    }
  }

  get concurrency(): number {
    return this.#concurrency;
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
    job.state = nextState;
    this.#clearAbort(job);

    if (nextState === "SUCCEEDED") {
      job.resolve(value as LocalProcessingResult);
    } else {
      const error = value as Error;
      job.errorName = error.name;
      job.errorMessage = error.message;
      job.reject(error);
    }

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
      response.result.operation !== job.task.operation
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
        job.state = "FAILED";
        job.errorName = error.name;
        job.errorMessage = error.message;
        this.#clearAbort(job);
        job.reject(error);
      }
    }

    this.#replaceWorker(slot);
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
    job.state = "CANCELLED";
    job.errorName = error.name;
    job.errorMessage = error.message;
    this.#clearAbort(job);

    const slot = this.#slots.find(
      (candidate) => candidate.jobId === job.id,
    );
    if (slot !== undefined) {
      slot.jobId = null;
      this.#replaceWorker(slot);
    }

    job.reject(error);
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
      state: "QUEUED",
      errorName: null,
      errorMessage: null,
      resolve: resolveResult,
      reject: rejectResult,
      result,
      abortSignal: options.signal ?? null,
      abortListener: null,
    };

    this.#jobs.set(id, job);
    this.#queue.push(id);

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
    const counts = {
      QUEUED: 0,
      RUNNING: 0,
      SUCCEEDED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };

    for (const job of this.#jobs.values()) {
      counts[job.state] += 1;
    }

    return Object.freeze({
      configuredConcurrency: this.#concurrency,
      maxConcurrency:
        LOCAL_PROCESSING_MAX_CONCURRENCY,
      queued: counts.QUEUED,
      running: counts.RUNNING,
      succeeded: counts.SUCCEEDED,
      failed: counts.FAILED,
      cancelled: counts.CANCELLED,
      disposed: this.#disposed,
    });
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;

    for (const job of this.#jobs.values()) {
      if (
        job.state === "QUEUED" ||
        job.state === "RUNNING"
      ) {
        const error =
          new LocalProcessingCancelledError(
            "local processing pool disposed",
          );
        job.state = "CANCELLED";
        job.errorName = error.name;
        job.errorMessage = error.message;
        this.#clearAbort(job);
        job.reject(error);
      }
    }

    for (const slot of this.#slots) {
      this.#detach(slot);
      slot.worker.terminate();
      slot.jobId = null;
    }
    this.#queue.length = 0;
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
