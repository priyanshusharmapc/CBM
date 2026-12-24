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
          protocolVersion:
            event.data.protocolVersion,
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
          "Local processing worker failed to post its response",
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
