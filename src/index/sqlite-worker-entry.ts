import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

import type { SqliteRuntimePort } from "./sqlite-runtime.js";
import {
  createArchiveIndexWorkerSession,
} from "./sqlite-worker-session.js";
import type {
  ArchiveIndexWorkerRequest,
  ArchiveIndexWorkerResponse,
} from "./worker-protocol.js";

declare const __CBM_SQLITE_WASM_BASE64__: string;

interface DedicatedWorkerScopeLike {
  onmessage:
    | ((event: MessageEvent<ArchiveIndexWorkerRequest>) => void)
    | null;
  postMessage(
    message: ArchiveIndexWorkerResponse,
    transfer?: readonly Transferable[],
  ): void;
}

function decodeBase64Bytes(
  value: string,
): Uint8Array {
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
  return bytes;
}

const scope =
  globalThis as unknown as DedicatedWorkerScopeLike;

const wasmBinary = decodeBase64Bytes(
  __CBM_SQLITE_WASM_BASE64__,
);

const initializeSqlite =
  sqlite3InitModule as unknown as (
    options: {
      readonly wasmBinary: Uint8Array;
    },
  ) => Promise<unknown>;

const session = createArchiveIndexWorkerSession(
  async () =>
    (await initializeSqlite({
      wasmBinary,
    })) as SqliteRuntimePort,
);

scope.onmessage = (event): void => {
  void session.handle(event.data).then((dispatch) => {
    try {
      scope.postMessage(
        dispatch.response,
        dispatch.transfer,
      );
    } catch (error) {
      const name =
        error instanceof Error
          ? error.name
          : "Error";
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof (
          error as {
            readonly code?: unknown;
          }
        ).code === "string"
          ? (
              error as {
                readonly code: string;
              }
            ).code
          : undefined;
      try {
        scope.postMessage({
          id: event.data.id,
          ok: false,
          type: event.data.type,
          error: {
            name,
            message,
            ...(code === undefined
              ? {}
              : { code }),
          },
        });
      } catch (surfaceError) {
        console.error(
          "Archive Index worker failed to post its response",
          surfaceError,
        );
        const surfaced =
          surfaceError instanceof Error
            ? surfaceError
            : new Error(
                String(surfaceError),
              );
        globalThis.reportError?.(
          surfaced,
        );
      }
    }
  });
};
