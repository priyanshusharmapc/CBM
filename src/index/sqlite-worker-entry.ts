import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

import type { SqliteRuntimePort } from "./sqlite-runtime.js";
import {
  createArchiveIndexWorkerSession,
} from "./sqlite-worker-session.js";
import type {
  ArchiveIndexWorkerRequest,
  ArchiveIndexWorkerResponse,
} from "./worker-protocol.js";

interface DedicatedWorkerScopeLike {
  onmessage:
    | ((event: MessageEvent<ArchiveIndexWorkerRequest>) => void)
    | null;
  postMessage(
    message: ArchiveIndexWorkerResponse,
    transfer?: readonly Transferable[],
  ): void;
}

const scope =
  globalThis as unknown as DedicatedWorkerScopeLike;

const session = createArchiveIndexWorkerSession(
  async () =>
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort,
);

scope.onmessage = (event): void => {
  void session.handle(event.data).then((dispatch) => {
    scope.postMessage(
      dispatch.response,
      dispatch.transfer,
    );
  });
};
