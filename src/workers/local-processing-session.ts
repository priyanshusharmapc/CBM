import {
  normalizeProviderExposedConversation,
} from "../domain/normalized-content.js";
import {
  normalizeProviderConversationRecord,
} from "../ingest/official-export.js";
import type {
  LocalProcessingResult,
  LocalProcessingWorkerFailure,
  LocalProcessingWorkerRequest,
  LocalProcessingWorkerResponse,
  LocalProcessingWorkerSuccess,
} from "./local-processing-protocol.js";
import {
  LOCAL_PROCESSING_PROTOCOL_VERSION,
} from "./local-processing-protocol.js";

export interface LocalProcessingWorkerDispatch {
  readonly response: LocalProcessingWorkerResponse;
  readonly transfer: readonly Transferable[];
}

function errorCode(error: unknown): string | undefined {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { readonly code?: unknown }).code ===
      "string"
  ) {
    return (error as { readonly code: string }).code;
  }
  return undefined;
}

function failure(
  request: LocalProcessingWorkerRequest,
  error: unknown,
): LocalProcessingWorkerFailure {
  const name =
    error instanceof Error ? error.name : "Error";
  const message =
    error instanceof Error
      ? error.message
      : String(error);
  const code = errorCode(error);

  return {
    protocolVersion:
      LOCAL_PROCESSING_PROTOCOL_VERSION,
    id: request.id,
    ok: false,
    type: request.type,
    error: {
      name,
      message,
      ...(code === undefined ? {} : { code }),
    },
  };
}

function success(
  request: LocalProcessingWorkerRequest,
  result: LocalProcessingResult,
): LocalProcessingWorkerDispatch {
  const response: LocalProcessingWorkerSuccess = {
    protocolVersion:
      LOCAL_PROCESSING_PROTOCOL_VERSION,
    id: request.id,
    ok: true,
    type: request.type,
    result,
  };
  return Object.freeze({
    response,
    transfer: [],
  });
}

function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return crypto.subtle
    .digest("SHA-256", bytes)
    .then((digest) =>
      Array.from(
        new Uint8Array(digest),
        (value) => value.toString(16).padStart(2, "0"),
      ).join(""),
    );
}

export function createLocalProcessingWorkerSession(): {
  handle(
    request: LocalProcessingWorkerRequest,
  ): Promise<LocalProcessingWorkerDispatch>;
} {
  async function handle(
    request: LocalProcessingWorkerRequest,
  ): Promise<LocalProcessingWorkerDispatch> {
    try {
      if (
        request.protocolVersion !==
        LOCAL_PROCESSING_PROTOCOL_VERSION
      ) {
        throw new Error(
          "Unsupported local processing worker protocol version",
        );
      }

      switch (request.task.operation) {
        case "sha256": {
          const bytes = request.task.bytes.slice(0);
          return success(request, {
            operation: "sha256",
            sha256: await sha256Hex(bytes),
            byteLength: bytes.byteLength,
          });
        }
        case "normalize-conversation":
          return success(request, {
            operation: "normalize-conversation",
            conversation:
              normalizeProviderExposedConversation(
                request.task.conversation,
              ),
          });
        case "normalize-provider-record":
          return success(request, {
            operation: "normalize-provider-record",
            candidate:
              normalizeProviderConversationRecord(
                request.task.conversation,
                request.task.input,
              ),
          });
      }
    } catch (error) {
      return Object.freeze({
        response: failure(request, error),
        transfer: [],
      });
    }
  }

  return Object.freeze({ handle });
}
