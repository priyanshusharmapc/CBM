import {
  createLocalProcessingWorkerSession,
} from "./local-processing-session.js";
import type {
  LocalProcessingWorkerRequest,
  LocalProcessingWorkerResponse,
} from "./local-processing-protocol.js";

interface DedicatedWorkerScopeLike {
  onmessage:
    | ((event: MessageEvent<LocalProcessingWorkerRequest>) => void)
    | null;
  postMessage(
    message: LocalProcessingWorkerResponse,
    transfer?: readonly Transferable[],
  ): void;
}

const scope =
  globalThis as unknown as DedicatedWorkerScopeLike;

const session = createLocalProcessingWorkerSession();

scope.onmessage = (event): void => {
  void session.handle(event.data).then((dispatch) => {
    scope.postMessage(
      dispatch.response,
      dispatch.transfer,
    );
  });
};
