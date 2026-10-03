import type {
  ArchiveIndexWorkerRequest,
  ArchiveIndexWorkerResponse,
  ArchiveIndexWorkerSuccess,
} from "./worker-protocol.js";
import type { ArchiveIndexRebuildSnapshot } from "./rebuild.js";

export interface ArchiveIndexWorkerTransport {
  postMessage(
    message: ArchiveIndexWorkerRequest,
    transfer?: readonly Transferable[],
  ): void;
  addEventListener(
    type: "message",
    listener: (
      event: MessageEvent<ArchiveIndexWorkerResponse>,
    ) => void,
  ): void;
  removeEventListener?(
    type: "message",
    listener: (
      event: MessageEvent<ArchiveIndexWorkerResponse>,
    ) => void,
  ): void;
}

type SuccessOf<T extends ArchiveIndexWorkerSuccess["type"]> =
  Extract<ArchiveIndexWorkerSuccess, { readonly type: T }>;

export class ArchiveIndexWorkerClient {
  readonly #worker: ArchiveIndexWorkerTransport;
  readonly #pending = new Map<
    string,
    {
      readonly resolve: (
        response: ArchiveIndexWorkerSuccess,
      ) => void;
      readonly reject: (error: Error) => void;
    }
  >();
  #nextId = 1;
  readonly #listener: (
    event: MessageEvent<ArchiveIndexWorkerResponse>,
  ) => void;

  constructor(worker: ArchiveIndexWorkerTransport) {
    this.#worker = worker;
    this.#listener = (event): void => {
      const pending = this.#pending.get(event.data.id);
      if (pending === undefined) {
        return;
      }
      this.#pending.delete(event.data.id);

      if (!event.data.ok) {
        const error = new Error(event.data.error.message);
        error.name = event.data.error.name;
        pending.reject(error);
        return;
      }

      pending.resolve(event.data);
    };
    worker.addEventListener("message", this.#listener);
  }

  #id(): string {
    const id = `archive-index#${this.#nextId}`;
    this.#nextId += 1;
    return id;
  }

  #send<T extends ArchiveIndexWorkerSuccess["type"]>(
    request: Extract<
      ArchiveIndexWorkerRequest,
      { readonly type: T }
    >,
    transfer: readonly Transferable[] = [],
  ): Promise<SuccessOf<T>> {
    return new Promise((resolve, reject) => {
      this.#pending.set(request.id, {
        resolve: (response) =>
          resolve(response as SuccessOf<T>),
        reject,
      });
      this.#worker.postMessage(request, transfer);
    });
  }

  async initialize(
    archiveUuid: string,
    now: string,
    databaseBytes?: Uint8Array,
  ): Promise<SuccessOf<"initialize">["result"]> {
    const id = this.#id();
    if (databaseBytes === undefined) {
      return (
        await this.#send({
          id,
          type: "initialize",
          archiveUuid,
          now,
        })
      ).result;
    }

    const copy = databaseBytes.slice();
    const buffer = copy.buffer.slice(
      copy.byteOffset,
      copy.byteOffset + copy.byteLength,
    ) as ArrayBuffer;
    return (
      await this.#send(
        {
          id,
          type: "initialize",
          archiveUuid,
          now,
          databaseBytes: buffer,
        },
        [buffer],
      )
    ).result;
  }

  async validate(): Promise<SuccessOf<"validate">["result"]> {
    return (
      await this.#send({
        id: this.#id(),
        type: "validate",
      })
    ).result;
  }

  async rebuild(
    snapshot: ArchiveIndexRebuildSnapshot,
  ): Promise<SuccessOf<"rebuild">["result"]> {
    return (
      await this.#send({
        id: this.#id(),
        type: "rebuild",
        snapshot,
      })
    ).result;
  }

  async hierarchy(): Promise<SuccessOf<"hierarchy">["result"]> {
    return (
      await this.#send({
        id: this.#id(),
        type: "hierarchy",
      })
    ).result;
  }

  async projections(): Promise<SuccessOf<"projections">["result"]> {
    return (
      await this.#send({
        id: this.#id(),
        type: "projections",
      })
    ).result;
  }

  async exportDatabase(): Promise<Uint8Array> {
    const result = (
      await this.#send({
        id: this.#id(),
        type: "export",
      })
    ).result;
    return new Uint8Array(result.databaseBytes);
  }

  async close(): Promise<void> {
    await this.#send({
      id: this.#id(),
      type: "close",
    });
  }

  dispose(): void {
    this.#worker.removeEventListener?.(
      "message",
      this.#listener,
    );
    for (const pending of this.#pending.values()) {
      pending.reject(
        new Error("Archive Index worker client disposed"),
      );
    }
    this.#pending.clear();
  }
}
