import {
  LocalProcessingPool,
  type LocalProcessingPoolOptions,
  type LocalProcessingWorkerFactory,
  type LocalProcessingWorkerTransport,
} from "./local-processing-pool.js";

declare const __CBM_LOCAL_PROCESSING_WORKER_BASE64__: string;

export const BUNDLED_LOCAL_PROCESSING_VERSION =
  "bundled-local-processing-1" as const;

export interface BundledLocalProcessingPool {
  readonly version:
    typeof BUNDLED_LOCAL_PROCESSING_VERSION;
  readonly pool: LocalProcessingPool;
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

export function createBundledLocalProcessingPool(
  windowValue: Window,
  options: LocalProcessingPoolOptions = {},
): BundledLocalProcessingPool {
  const host =
    windowValue as unknown as {
      readonly Worker: typeof Worker;
      readonly Blob: typeof Blob;
      readonly URL: typeof URL;
    };
  if (
    typeof host.Worker !== "function" ||
    typeof host.Blob !== "function" ||
    typeof host.URL?.createObjectURL !== "function"
  ) {
    throw new Error(
      "dedicated Worker and Blob URL support are required for local processing",
    );
  }

  const workerSource = decodeWorkerSource(
    __CBM_LOCAL_PROCESSING_WORKER_BASE64__,
  );
  const blobUrl =
    host.URL.createObjectURL(
      new host.Blob(
        [workerSource],
        { type: "text/javascript" },
      ),
    );
  const factory: LocalProcessingWorkerFactory =
    () =>
      new host.Worker(
        blobUrl,
        {
          type: "module",
          name:
            "chatgpt-backup-local-processing",
        },
      ) as unknown as LocalProcessingWorkerTransport;

  let disposed = false;
  let pool: LocalProcessingPool;
  try {
    pool = new LocalProcessingPool(
      factory,
      options,
    );
  } catch (error) {
    host.URL.revokeObjectURL(blobUrl);
    throw error;
  }

  return Object.freeze({
    version:
      BUNDLED_LOCAL_PROCESSING_VERSION,
    pool,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      pool.dispose();
      host.URL.revokeObjectURL(blobUrl);
    },
  });
}
