import { describe, expect, it, vi } from "vitest";

import {
  LocalProcessingBufferLimitError,
  LocalProcessingCancelledError,
  LocalProcessingPool,
  LocalProcessingWorkerFailureError,
  type LocalProcessingWorkerTransport,
} from "../../src/workers/local-processing-pool.js";
import {
  LOCAL_PROCESSING_DEFAULT_CONCURRENCY,
  LOCAL_PROCESSING_MAX_CONCURRENCY,
  LOCAL_PROCESSING_PROTOCOL_VERSION,
  type LocalProcessingWorkerRequest,
  type LocalProcessingWorkerResponse,
} from "../../src/workers/local-processing-protocol.js";

class FakeWorker implements LocalProcessingWorkerTransport {
  readonly requests: LocalProcessingWorkerRequest[] = [];
  readonly transfers: Transferable[][] = [];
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
    message: LocalProcessingWorkerRequest,
    transfer: readonly Transferable[] = [],
  ): void {
    if (this.terminated) {
      throw new Error("worker terminated");
    }
    this.requests.push(message);
    this.transfers.push([...transfer]);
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

  emitMessage(response: LocalProcessingWorkerResponse): void {
    for (const listener of this.#message) {
      listener({ data: response } as MessageEvent<LocalProcessingWorkerResponse>);
    }
  }

  emitError(message: string): void {
    for (const listener of this.#error) {
      listener({ message } as ErrorEvent);
    }
  }

  emitMessageError(): void {
    for (const listener of this.#messageError) {
      listener({ data: null } as MessageEvent<unknown>);
    }
  }
}

function success(
  request: LocalProcessingWorkerRequest,
  sha = "a".repeat(64),
): LocalProcessingWorkerResponse {
  return {
    protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION,
    id: request.id,
    ok: true,
    type: "run",
    result: {
      operation: "sha256",
      sha256: sha,
      byteLength:
        request.task.operation === "sha256"
          ? request.task.bytes.byteLength
          : 0,
    },
  };
}

function hashTask(value: number) {
  return {
    operation: "sha256" as const,
    workClass: "hashing" as const,
    bytes: new Uint8Array([value]),
  };
}

describe("T057 bounded local processing pool", () => {
  it("defaults to 2 workers and rejects concurrency above the Plan cap of 4", () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
    );

    expect(pool.concurrency).toBe(
      LOCAL_PROCESSING_DEFAULT_CONCURRENCY,
    );
    expect(workers).toHaveLength(2);
    expect(pool.snapshot()).toMatchObject({
      configuredConcurrency: 2,
      maxConcurrency:
        LOCAL_PROCESSING_MAX_CONCURRENCY,
      disposed: false,
    });

    expect(
      () =>
        new LocalProcessingPool(
          () => new FakeWorker(),
          { concurrency: 5 },
        ),
    ).toThrow(RangeError);

    pool.dispose();
  });

  it("enforces configured item and byte bounds and exposes real occupancy", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      {
        concurrency: 1,
        bufferItems: 2,
        bufferBytes: 2,
      },
    );

    const first = pool.submit(hashTask(1));
    const second = pool.submit(hashTask(2));

    expect(pool.snapshot()).toMatchObject({
      configuredBufferItems: 2,
      configuredBufferBytes: 2,
      bufferedItems: 2,
      bufferedBytes: 2,
      queued: 1,
      running: 1,
      queuedBytes: 1,
      runningBytes: 1,
    });

    expect(() =>
      pool.submit(hashTask(3)),
    ).toThrow(LocalProcessingBufferLimitError);

    expect(() =>
      pool.submit({
        operation: "sha256",
        workClass: "hashing",
        bytes: new Uint8Array([1, 2, 3]),
      }),
    ).toThrow(LocalProcessingBufferLimitError);

    workers[0]!.emitMessage(
      success(workers[0]!.requests[0]!),
    );
    await first.result;
    workers[0]!.emitMessage(
      success(workers[0]!.requests[1]!),
    );
    await second.result;

    expect(pool.snapshot()).toMatchObject({
      bufferedItems: 0,
      bufferedBytes: 0,
      queued: 0,
      running: 0,
      succeeded: 2,
    });
    pool.dispose();
  });

  it("applies asynchronous backpressure and admits waiting work only after capacity is released", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      {
        concurrency: 1,
        bufferItems: 2,
        bufferBytes: 2,
      },
    );

    const first = pool.submit(hashTask(1));
    const second = pool.submit(hashTask(2));
    let admitted = false;
    const thirdPromise =
      pool
        .submitWhenAvailable(
          hashTask(3),
        )
        .then((handle) => {
          admitted = true;
          return handle;
        });

    await Promise.resolve();
    expect(admitted).toBe(false);

    workers[0]!.emitMessage(
      success(workers[0]!.requests[0]!),
    );
    await first.result;
    const third = await thirdPromise;
    expect(admitted).toBe(true);
    expect(pool.snapshot()).toMatchObject({
      bufferedItems: 2,
      queued: 1,
      running: 1,
    });

    workers[0]!.emitMessage(
      success(workers[0]!.requests[1]!),
    );
    await second.result;
    workers[0]!.emitMessage(
      success(workers[0]!.requests[2]!),
    );
    await third.result;

    expect(pool.snapshot().bufferedItems).toBe(0);
    pool.dispose();
  });

  it("never dispatches more jobs than configured concurrency", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 2 },
    );

    const handles = Array.from(
      { length: 5 },
      (_, index) => pool.submit(hashTask(index)),
    );

    expect(
      workers.reduce(
        (count, worker) =>
          count + worker.requests.length,
        0,
      ),
    ).toBe(2);
    expect(pool.snapshot()).toMatchObject({
      queued: 3,
      running: 2,
    });

    const first = workers.find(
      (worker) => worker.requests.length === 1,
    );
    if (first === undefined) {
      throw new Error("first dispatched worker missing");
    }
    first.emitMessage(success(first.requests[0]!));
    await handles[0]!.result.catch(() => undefined);
    await Promise.resolve();

    expect(
      workers.reduce(
        (count, worker) =>
          count + worker.requests.length,
        0,
      ),
    ).toBe(3);
    expect(pool.snapshot().running).toBe(2);

    for (const worker of workers) {
      for (
        let index = 0;
        index < worker.requests.length;
        index += 1
      ) {
        const request = worker.requests[index]!;
        if (
          handles.some(
            (handle) =>
              handle.id === request.id &&
              handle.snapshot().state === "RUNNING",
          )
        ) {
          worker.emitMessage(success(request));
        }
      }
    }
    await Promise.allSettled(
      handles.map((handle) => handle.result),
    );
    pool.dispose();
  });

  it("releases terminal job records while preserving cumulative telemetry and handle snapshots", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      {
        concurrency: 1,
        bufferItems: 1,
        bufferBytes: 1024,
      },
    );

    const first = pool.submit(hashTask(1));
    expect(pool.snapshot()).toMatchObject({
      retainedJobs: 1,
      running: 1,
      succeeded: 0,
    });
    workers[0]!.emitMessage(
      success(workers[0]!.requests[0]!),
    );
    await first.result;

    expect(first.snapshot().state).toBe("SUCCEEDED");
    expect(pool.snapshot()).toMatchObject({
      retainedJobs: 0,
      bufferedItems: 0,
      bufferedBytes: 0,
      queued: 0,
      running: 0,
      succeeded: 1,
      failed: 0,
      cancelled: 0,
    });

    const failed = pool.submit(hashTask(2));
    workers[0]!.emitError("synthetic terminal failure");
    await expect(failed.result).rejects.toBeInstanceOf(
      LocalProcessingWorkerFailureError,
    );
    expect(failed.snapshot().state).toBe("FAILED");
    expect(pool.snapshot()).toMatchObject({
      retainedJobs: 0,
      succeeded: 1,
      failed: 1,
    });

    const cancelled = pool.submit(hashTask(3));
    cancelled.cancel("synthetic terminal cancellation");
    await expect(cancelled.result).rejects.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
    expect(cancelled.snapshot().state).toBe("CANCELLED");
    expect(pool.snapshot()).toMatchObject({
      retainedJobs: 0,
      succeeded: 1,
      failed: 1,
      cancelled: 1,
    });

    pool.dispose();
  });

  it("cancels queued work without dispatching it", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const running = pool.submit(hashTask(1));
    const queued = pool.submit(hashTask(2));
    queued.cancel("user cancelled queued work");

    expect(queued.snapshot()).toMatchObject({
      state: "CANCELLED",
      errorName: "LocalProcessingCancelledError",
      errorMessage: "user cancelled queued work",
    });
    await expect(queued.result).rejects.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
    expect(workers[0]?.requests).toHaveLength(1);

    workers[0]!.emitMessage(
      success(workers[0]!.requests[0]!),
    );
    await running.result;
    pool.dispose();
  });

  it("terminates a running worker on cancellation and replaces it before later work", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const first = pool.submit(hashTask(1));
    expect(workers).toHaveLength(1);
    first.cancel("stop CPU-heavy task");

    await expect(first.result).rejects.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(2);

    const second = pool.submit(hashTask(2));
    expect(workers[1]?.requests).toHaveLength(1);
    workers[1]!.emitMessage(
      success(workers[1]!.requests[0]!),
    );
    await expect(second.result).resolves.toMatchObject({
      operation: "sha256",
      byteLength: 1,
    });

    pool.dispose();
  });

  it("propagates worker failure into task state and continues on a replacement worker", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const failed = pool.submit(hashTask(1));
    workers[0]!.emitError("worker crashed");

    await expect(failed.result).rejects.toBeInstanceOf(
      LocalProcessingWorkerFailureError,
    );
    expect(failed.snapshot()).toMatchObject({
      state: "FAILED",
      errorMessage: "worker crashed",
    });
    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(2);

    const next = pool.submit(hashTask(2));
    workers[1]!.emitMessage(
      success(workers[1]!.requests[0]!),
    );
    await expect(next.result).resolves.toMatchObject({
      operation: "sha256",
    });
    pool.dispose();
  });

  it("times out a silent running worker, replaces it, and releases capacity for queued work", async () => {
    vi.useFakeTimers();
    try {
      const workers: FakeWorker[] = [];
      const pool = new LocalProcessingPool(
        () => {
          const worker = new FakeWorker();
          workers.push(worker);
          return worker;
        },
        {
          concurrency: 1,
          taskTimeoutMs: 50,
        },
      );

      const silent = pool.submit(hashTask(1));
      const queued = pool.submit(hashTask(2));
      const silentOutcome = silent.result.catch(
        (error: unknown) => error,
      );

      expect(workers[0]?.requests).toHaveLength(1);
      expect(pool.snapshot()).toMatchObject({
        running: 1,
        queued: 1,
      });

      await vi.advanceTimersByTimeAsync(50);

      await expect(silentOutcome).resolves.toMatchObject({
        name: "LocalProcessingWorkerFailureError",
        workerErrorCode: "LOCAL_PROCESSING_TASK_TIMEOUT",
      });
      expect(silent.snapshot().state).toBe("FAILED");
      expect(workers[0]?.terminated).toBe(true);
      expect(workers).toHaveLength(2);
      expect(workers[1]?.requests).toHaveLength(1);

      workers[1]!.emitMessage(
        success(workers[1]!.requests[0]!),
      );
      await expect(queued.result).resolves.toMatchObject({
        operation: "sha256",
        byteLength: 1,
      });
      expect(pool.snapshot()).toMatchObject({
        running: 0,
        queued: 0,
        failed: 1,
        succeeded: 1,
      });

      pool.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports AbortSignal cancellation with the same canonical CANCELLED state", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );
    const controller = new AbortController();

    const handle = pool.submit(hashTask(1), {
      signal: controller.signal,
    });
    controller.abort("navigation changed");

    await expect(handle.result).rejects.toMatchObject({
      name: "LocalProcessingCancelledError",
      message: "navigation changed",
    });
    expect(handle.snapshot().state).toBe("CANCELLED");
    expect(workers[0]?.terminated).toBe(true);

    pool.dispose();
  });

  it("uses transferable copies for byte work so caller-owned bytes remain intact", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );
    const source = new Uint8Array([1, 2, 3]);

    const handle = pool.submit({
      operation: "sha256",
      workClass: "asset-processing",
      bytes: source,
    });
    const disposedResult = handle.result.catch(
      (error: unknown) => error,
    );

    expect(Array.from(source)).toEqual([1, 2, 3]);
    expect(workers[0]?.transfers[0]).toHaveLength(1);
    expect(
      (workers[0]?.requests[0]?.task.operation === "sha256"
        ? workers[0].requests[0].task.bytes.byteLength
        : -1),
    ).toBe(3);

    pool.dispose();
    await expect(disposedResult).resolves.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
    expect(handle.snapshot().state).toBe("CANCELLED");
  });
  it("disposes running and queued local work, terminates workers, and ignores late worker output", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(
      () => {
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const running = pool.submit(hashTask(1));
    const queued = pool.submit(hashTask(2));
    const runningRequest =
      workers[0]?.requests[0];
    expect(runningRequest).toBeDefined();

    pool.dispose();

    await expect(running.result).rejects.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
    await expect(queued.result).rejects.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
    expect(pool.snapshot()).toMatchObject({
      disposed: true,
      queued: 0,
      running: 0,
      cancelled: 2,
    });
    expect(
      workers.every(
        (worker) => worker.terminated,
      ),
    ).toBe(true);

    if (runningRequest !== undefined) {
      workers[0]?.emitMessage(
        success(runningRequest),
      );
    }
    await Promise.resolve();

    expect(
      running.snapshot().state,
    ).toBe("CANCELLED");
    expect(
      queued.snapshot().state,
    ).toBe("CANCELLED");

    expect(() =>
      pool.submit(hashTask(3)),
    ).toThrow(/disposed/);
  });


  it("settles cancellation even when replacement worker construction fails", async () => {
    const workers: FakeWorker[] = [];
    let factoryCalls = 0;
    const pool = new LocalProcessingPool(
      () => {
        factoryCalls += 1;
        if (factoryCalls > 1) {
          throw new Error(
            "synthetic replacement worker construction failure",
          );
        }
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const running = pool.submit(hashTask(1));
    expect(workers[0]?.requests).toHaveLength(1);

    expect(() =>
      running.cancel("cancel before replacement failure"),
    ).not.toThrow();

    await expect(running.result).rejects.toMatchObject({
      name: "LocalProcessingCancelledError",
      message: "cancel before replacement failure",
    });
  });

  it("contains replacement-worker factory failure after a worker crash and settles queued work", async () => {
    const workers: FakeWorker[] = [];
    let factoryCalls = 0;
    const pool = new LocalProcessingPool(
      () => {
        factoryCalls += 1;
        if (factoryCalls > 1) {
          throw new Error(
            "synthetic replacement worker construction failure",
          );
        }
        const worker = new FakeWorker();
        workers.push(worker);
        return worker;
      },
      { concurrency: 1 },
    );

    const running = pool.submit(hashTask(1));
    const queued = pool.submit(hashTask(2));

    expect(() =>
      workers[0]!.emitError(
        "worker crashed before replacement",
      ),
    ).not.toThrow();

    await expect(running.result).rejects.toBeInstanceOf(
      LocalProcessingWorkerFailureError,
    );
    await expect(queued.result).rejects.toBeInstanceOf(
      LocalProcessingCancelledError,
    );
  });


  it("cleans up already-created workers when constructor initialization fails partway through", () => {
    const workers: FakeWorker[] = [];
    let factoryCalls = 0;

    expect(() =>
      new LocalProcessingPool(
        () => {
          factoryCalls += 1;
          if (factoryCalls === 2) {
            throw new Error(
              "synthetic second worker construction failure",
            );
          }
          const worker = new FakeWorker();
          workers.push(worker);
          return worker;
        },
        { concurrency: 2 },
      ),
    ).toThrow(LocalProcessingWorkerFailureError);

    expect(workers).toHaveLength(1);
    expect(workers[0]?.terminated).toBe(true);
  });

});

describe("R8 local-processing-pool abort listener hygiene", () => {
  it("removes exactly the abort listener it added once a signalled job succeeds", async () => {
    const workers: FakeWorker[] = [];
    const pool = new LocalProcessingPool(() => { const w = new FakeWorker(); workers.push(w); return w; }, { concurrency: 1 });
    const controller = new AbortController();
    const add = vi.spyOn(controller.signal, "addEventListener");
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const handle = pool.submit(hashTask(1), { signal: controller.signal });
    workers[0]!.emitMessage(success(workers[0]!.requests[0]!));
    await handle.result;
    expect(handle.snapshot().state).toBe("SUCCEEDED");
    const added = add.mock.calls.filter((c) => c[0] === "abort");
    const removed = remove.mock.calls.filter((c) => c[0] === "abort");
    expect(added.length).toBe(1);
    expect(removed.length).toBe(1);
    expect(removed[0]![1]).toBe(added[0]![1]);
    pool.dispose();
  });
});
