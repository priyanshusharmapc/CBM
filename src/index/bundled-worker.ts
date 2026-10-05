import {
  ArchiveIndexWorkerClient,
  type ArchiveIndexWorkerTransport,
} from "./sqlite-worker-client.js";

declare const __CBM_SQLITE_INDEX_WORKER_BASE64__: string;

export const BUNDLED_SQLITE_WORKER_VERSION =
  "bundled-sqlite-worker-1" as const;

export interface BundledArchiveIndexWorker {
  readonly version:
    typeof BUNDLED_SQLITE_WORKER_VERSION;
  readonly client: ArchiveIndexWorkerClient;
  dispose(): void;
}

function decodeWorkerSource(
  value: string,
): string {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (
    let index = 0;
    index < binary.length;
    index += 1
  ) {
    bytes[index] =
      binary.charCodeAt(index);
  }
  return new TextDecoder().decode(bytes);
}

export function createBundledArchiveIndexWorker(
  windowValue: Window,
): BundledArchiveIndexWorker {
  if (
    typeof windowValue.Worker !== "function" ||
    typeof windowValue.Blob !== "function" ||
    typeof windowValue.URL?.createObjectURL !==
      "function"
  ) {
    throw new Error(
      "dedicated Worker and Blob URL support are required for the canonical Archive Index runtime",
    );
  }

  const workerSource = decodeWorkerSource(
    __CBM_SQLITE_INDEX_WORKER_BASE64__,
  );
  const blobUrl =
    windowValue.URL.createObjectURL(
      new windowValue.Blob(
        [workerSource],
        { type: "text/javascript" },
      ),
    );
  const worker = new windowValue.Worker(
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
      windowValue.URL.revokeObjectURL(
        blobUrl,
      );
    },
  });
}
