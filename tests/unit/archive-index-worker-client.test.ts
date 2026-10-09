import { describe, expect, it, vi } from "vitest";

import {
  ArchiveIndexWorkerClient,
  type ArchiveIndexWorkerTransport,
} from "../../src/index/sqlite-worker-client.js";
import type {
  ArchiveIndexWorkerRequest,
  ArchiveIndexWorkerResponse,
} from "../../src/index/worker-protocol.js";

class CrashableArchiveIndexWorker
  implements ArchiveIndexWorkerTransport
{
  readonly requests: ArchiveIndexWorkerRequest[] = [];
  readonly messageListeners = new Set<
    (event: MessageEvent<ArchiveIndexWorkerResponse>) => void
  >();
  readonly errorListeners = new Set<
    (event: ErrorEvent) => void
  >();
  readonly messageErrorListeners = new Set<
    (event: MessageEvent<unknown>) => void
  >();

  postMessage(
    message: ArchiveIndexWorkerRequest,
    _transfer: readonly Transferable[] = [],
  ): void {
    this.requests.push(message);
  }

  addEventListener(
    type: "message" | "error" | "messageerror",
    listener:
      | ((event: MessageEvent<ArchiveIndexWorkerResponse>) => void)
      | ((event: ErrorEvent) => void)
      | ((event: MessageEvent<unknown>) => void),
  ): void {
    if (type === "message") {
      this.messageListeners.add(
        listener as (
          event: MessageEvent<ArchiveIndexWorkerResponse>,
        ) => void,
      );
    } else if (type === "error") {
      this.errorListeners.add(
        listener as (event: ErrorEvent) => void,
      );
    } else {
      this.messageErrorListeners.add(
        listener as (event: MessageEvent<unknown>) => void,
      );
    }
  }

  removeEventListener(
    type: "message" | "error" | "messageerror",
    listener:
      | ((event: MessageEvent<ArchiveIndexWorkerResponse>) => void)
      | ((event: ErrorEvent) => void)
      | ((event: MessageEvent<unknown>) => void),
  ): void {
    if (type === "message") {
      this.messageListeners.delete(
        listener as (
          event: MessageEvent<ArchiveIndexWorkerResponse>,
        ) => void,
      );
    } else if (type === "error") {
      this.errorListeners.delete(
        listener as (event: ErrorEvent) => void,
      );
    } else {
      this.messageErrorListeners.delete(
        listener as (event: MessageEvent<unknown>) => void,
      );
    }
  }

  emitMessage(
    response: ArchiveIndexWorkerResponse,
  ): void {
    for (const listener of this.messageListeners) {
      listener({
        data: response,
      } as MessageEvent<ArchiveIndexWorkerResponse>);
    }
  }

  emitError(message: string): void {
    for (const listener of this.errorListeners) {
      listener({ message } as ErrorEvent);
    }
  }

  emitMessageError(): void {
    for (const listener of this.messageErrorListeners) {
      listener({ data: null } as MessageEvent<unknown>);
    }
  }
}

describe("SQLite worker client failure propagation", () => {
  it("subscribes to worker error channels and rejects every pending request on worker crash", async () => {
    const worker = new CrashableArchiveIndexWorker();
    const client = new ArchiveIndexWorkerClient(worker);

    const initialize = client.initialize(
      "archive-client-hardening",
      "2026-10-05T00:00:00.000Z",
    );
    const validate = client.validate();

    expect(worker.errorListeners.size).toBe(1);
    expect(worker.messageErrorListeners.size).toBe(1);

    worker.emitError("synthetic SQLite worker crash");

    await expect(initialize).rejects.toThrow(
      "synthetic SQLite worker crash",
    );
    await expect(validate).rejects.toThrow(
      "synthetic SQLite worker crash",
    );

    client.dispose();
    expect(worker.messageListeners.size).toBe(0);
    expect(worker.errorListeners.size).toBe(0);
    expect(worker.messageErrorListeners.size).toBe(0);
  });

  it("rejects pending requests on message deserialization failure", async () => {
    const worker = new CrashableArchiveIndexWorker();
    const client = new ArchiveIndexWorkerClient(worker);

    const pending = client.validate();

    expect(worker.messageErrorListeners.size).toBe(1);
    worker.emitMessageError();

    await expect(pending).rejects.toThrow(
      /message.*deserial/i,
    );

    client.dispose();
  });

  it("fails closed on a mismatched response type for the same request id", async () => {
    const worker = new CrashableArchiveIndexWorker();
    const client = new ArchiveIndexWorkerClient(worker);

    const pending = client.validate();
    const request = worker.requests[0];
    if (request === undefined) {
      throw new Error("validate request missing");
    }

    worker.emitMessage({
      id: request.id,
      ok: true,
      type: "close",
      result: { closed: true },
    });

    await expect(pending).rejects.toThrow(
      /response type mismatch/i,
    );

    await expect(client.validate()).rejects.toThrow(
      /response type mismatch/i,
    );
    client.dispose();
  });

  it("times out a silent worker request and quarantines the client", async () => {
    vi.useFakeTimers();
    const worker =
      new CrashableArchiveIndexWorker();
    const client =
      new ArchiveIndexWorkerClient(
        worker,
      );

    try {
      const pending =
        client.validate();
      void pending.catch(
        () => undefined,
      );

      expect(
        vi.getTimerCount(),
      ).toBeGreaterThan(0);

      await vi.advanceTimersByTimeAsync(
        120_000,
      );
      await expect(
        pending,
      ).rejects.toThrow(
        /worker request.*timed out/i,
      );

      const requestCount =
        worker.requests.length;
      await expect(
        client.validate(),
      ).rejects.toThrow(
        /worker request.*timed out/i,
      );
      expect(
        worker.requests,
      ).toHaveLength(
        requestCount,
      );
    } finally {
      client.dispose();
      vi.useRealTimers();
    }
  });

  it("rejects calls after dispose without posting new worker messages", async () => {
    const worker = new CrashableArchiveIndexWorker();
    const client = new ArchiveIndexWorkerClient(worker);

    client.dispose();
    const requestCount = worker.requests.length;

    await expect(client.validate()).rejects.toThrow(
      /client disposed/i,
    );
    expect(worker.requests).toHaveLength(requestCount);
  });

});
