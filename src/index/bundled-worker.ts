import {
  ArchiveIndexWorkerClient,
  type ArchiveIndexWorkerTransport,
} from "./sqlite-worker-client.js";

declare const __CBM_SQLITE_INDEX_WORKER_SOURCE__: string;

export const BUNDLED_SQLITE_WORKER_VERSION =
  "bundled-sqlite-worker-1" as const;

export interface BundledArchiveIndexWorker {
  readonly version:
    typeof BUNDLED_SQLITE_WORKER_VERSION;
  readonly client: ArchiveIndexWorkerClient;
  dispose(): void;
}

export function createBundledArchiveIndexWorker(
  windowValue: Window,
): BundledArchiveIndexWorker {
  const host =
    windowValue as unknown as {
      readonly Worker: typeof Worker;
      readonly Blob: typeof Blob;
      readonly URL: typeof URL;
    };
  if (
    typeof host.Worker !== "function" ||
    typeof host.Blob !== "function" ||
    typeof host.URL?.createObjectURL !==
      "function"
  ) {
    throw new Error(
      "dedicated Worker and Blob URL support are required for the canonical Archive Index runtime",
    );
  }

  const blobUrl =
    host.URL.createObjectURL(
      new host.Blob(
        [__CBM_SQLITE_INDEX_WORKER_SOURCE__],
        { type: "text/javascript" },
      ),
    );
  const worker = new host.Worker(
    blobUrl,
    { type: "module" },
  );
  const client = new ArchiveIndexWorkerClient(
    worker as unknown as ArchiveIndexWorkerTransport,
  );

  let disposed = false;
  return Object.freeze({
    version: BUNDLED_SQLITE_WORKER_VERSION,
    client,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      client.dispose();
      worker.terminate();
      host.URL.revokeObjectURL(
        blobUrl,
      );
    },
  });
}
