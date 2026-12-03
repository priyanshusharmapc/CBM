import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import type {
  ArchiveIndexWorkerRequest,
  ArchiveIndexWorkerResponse,
  ArchiveIndexWorkerSuccess,
} from "./worker-protocol.js";
import type {
  CandidateDerivativeIndexBinding,
} from "../application/downstream-regeneration.js";
import type {
  AcceptedAttachmentIndexBinding,
} from "../archive/attachment-store.js";
import type {
  RecordAcceptedRevisionLedgerInput,
  RecordInitialAcceptedRevisionInput,
  RecordRejectedCandidateInput,
  RecordUnchangedConversationCheckInput,
} from "./revision-ledger.js";
import type {
  ProductionArchiveRunFinish,
  ProductionArchiveRunScopeUpdate,
  ProductionArchiveRunStart,
  ProductionProjectSourceIndexInput,
  ProductionRunItemAttemptSettlement,
  ProductionRunItemAttemptStart,
  IdenticalRawAttachmentCompletionInput,
} from "./production-operations.js";
import type { ArchiveIndexRebuildSnapshot } from "./rebuild.js";

export interface ArchiveIndexWorkerTransport {
  postMessage(
    message: ArchiveIndexWorkerRequest,
    transfer?: readonly Transferable[],
  ): void;
  addEventListener(
    type: "message" | "error" | "messageerror",
    listener:
      | ((
          event: MessageEvent<ArchiveIndexWorkerResponse>,
        ) => void)
      | ((event: ErrorEvent) => void)
      | ((event: MessageEvent<unknown>) => void),
  ): void;
  removeEventListener?(
    type: "message" | "error" | "messageerror",
    listener:
      | ((
          event: MessageEvent<ArchiveIndexWorkerResponse>,
        ) => void)
      | ((event: ErrorEvent) => void)
      | ((event: MessageEvent<unknown>) => void),
  ): void;
}

type SuccessOf<T extends ArchiveIndexWorkerSuccess["type"]> =
  Extract<ArchiveIndexWorkerSuccess, { readonly type: T }>;

export const DEFAULT_ARCHIVE_INDEX_WORKER_REQUEST_TIMEOUT_MS =
  30_000 as const;
export const LONG_ARCHIVE_INDEX_WORKER_REQUEST_TIMEOUT_MS =
  120_000 as const;

function archiveIndexWorkerRequestTimeoutMs(
  type: ArchiveIndexWorkerRequest["type"],
): number {
  switch (type) {
    case "initialize":
    case "rebuild":
    case "export":
    case "inspect":
      return LONG_ARCHIVE_INDEX_WORKER_REQUEST_TIMEOUT_MS;
    default:
      return DEFAULT_ARCHIVE_INDEX_WORKER_REQUEST_TIMEOUT_MS;
  }
}

export class ArchiveIndexWorkerClient {
  readonly #worker: ArchiveIndexWorkerTransport;
  readonly #pending = new Map<
    string,
    {
      readonly resolve: (
        response: ArchiveIndexWorkerSuccess,
      ) => void;
      readonly reject: (error: Error) => void;
      readonly expectedType:
        ArchiveIndexWorkerRequest["type"];
      readonly timeoutHandle:
        ReturnType<typeof setTimeout>;
    }
  >();
  #nextId = 1;
  #disposed = false;
  #terminalError: Error | null = null;
  readonly #listener: (
    event: MessageEvent<ArchiveIndexWorkerResponse>,
  ) => void;
  readonly #errorListener:
    (event: ErrorEvent) => void;
  readonly #messageErrorListener:
    (event: MessageEvent<unknown>) => void;

  constructor(worker: ArchiveIndexWorkerTransport) {
    this.#worker = worker;
    this.#listener = (event): void => {
      const pending = this.#pending.get(event.data.id);
      if (pending === undefined) {
        return;
      }

      if (event.data.type !== pending.expectedType) {
        this.#fail(
          new Error(
            "Archive Index worker response type mismatch: expected " +
              pending.expectedType +
              ", received " +
              event.data.type,
          ),
        );
        return;
      }

      this.#pending.delete(event.data.id);
      clearTimeout(
        pending.timeoutHandle,
      );

      if (!event.data.ok) {
        const error = new Error(event.data.error.message);
        error.name = event.data.error.name;
        pending.reject(error);
        return;
      }

      pending.resolve(event.data);
    };
    this.#errorListener = (event): void => {
      this.#fail(
        new Error(
          event.message.trim().length > 0
            ? event.message
            : "Archive Index worker emitted an error",
        ),
      );
    };
    this.#messageErrorListener = (): void => {
      this.#fail(
        new Error(
          "Archive Index worker message could not be deserialized",
        ),
      );
    };

    worker.addEventListener("message", this.#listener);
    worker.addEventListener("error", this.#errorListener);
    worker.addEventListener(
      "messageerror",
      this.#messageErrorListener,
    );
  }

  #fail(error: Error): void {
    if (this.#terminalError === null) {
      this.#terminalError = error;
    }
    const failure = this.#terminalError;
    for (const pending of this.#pending.values()) {
      clearTimeout(
        pending.timeoutHandle,
      );
      pending.reject(failure);
    }
    this.#pending.clear();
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
    if (this.#disposed) {
      return Promise.reject(
        new Error("Archive Index worker client disposed"),
      );
    }
    if (this.#terminalError !== null) {
      return Promise.reject(this.#terminalError);
    }

    const startedAt =
      Date.now();
    recordOperationalActivity({
      category: "catalog",
      eventType:
        "index.worker-request-started",
      message:
        "Archive Index worker request started.",
      data: Object.freeze({
        requestId: request.id,
        requestType:
          request.type,
      }),
    });
    return new Promise((resolve, reject) => {
      const timeoutMs =
        archiveIndexWorkerRequestTimeoutMs(
          request.type,
        );
      const timeoutHandle =
        setTimeout(() => {
          if (
            !this.#pending.has(
              request.id,
            )
          ) {
            return;
          }
          const failure =
            new Error(
              "Archive Index worker request " +
                request.type +
                " timed out after " +
                String(timeoutMs) +
                " ms",
            );
          failure.name =
            "ArchiveIndexWorkerTimeoutError";
          this.#fail(failure);
        }, timeoutMs);

      this.#pending.set(request.id, {
        resolve: (response) => {
          recordOperationalActivity({
            category: "catalog",
            eventType:
              "index.worker-request-succeeded",
            message:
              "Archive Index worker request succeeded.",
            data: Object.freeze({
              requestId:
                request.id,
              requestType:
                request.type,
              durationMs:
                Math.max(
                  0,
                  Date.now() -
                    startedAt,
                ),
            }),
          });
          resolve(
            response as SuccessOf<T>,
          );
        },
        reject: (error) => {
          recordOperationalActivity({
            category: "error",
            eventType:
              "index.worker-request-failed",
            severity: "error",
            message:
              "Archive Index worker request failed.",
            data: Object.freeze({
              requestId:
                request.id,
              requestType:
                request.type,
              durationMs:
                Math.max(
                  0,
                  Date.now() -
                    startedAt,
                ),
              errorName:
                error.name,
              errorMessage:
                error.message,
            }),
          });
          reject(error);
        },
        expectedType: request.type,
        timeoutHandle,
      });

      try {
        this.#worker.postMessage(request, transfer);
      } catch (error) {
        this.#pending.delete(request.id);
        clearTimeout(timeoutHandle);
        const failure =
          error instanceof Error
            ? error
            : new Error(String(error));
        recordOperationalActivity({
          category: "error",
          eventType:
            "index.worker-request-post-failed",
          severity: "error",
          message:
            "Archive Index worker request could not be posted.",
          data: Object.freeze({
            requestId:
              request.id,
            requestType:
              request.type,
            errorName:
              failure.name,
            errorMessage:
              failure.message,
          }),
        });
        reject(failure);
      }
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

  async inspect(
    databaseBytes: Uint8Array,
  ): Promise<
    SuccessOf<"inspect">["result"]
  > {
    const copy = databaseBytes.slice();
    const buffer = copy.buffer.slice(
      copy.byteOffset,
      copy.byteOffset + copy.byteLength,
    ) as ArrayBuffer;
    return (
      await this.#send(
        {
          id: this.#id(),
          type: "inspect",
          databaseBytes: buffer,
        },
        [buffer],
      )
    ).result;
  }

  async startProductionRun(
    input: ProductionArchiveRunStart,
  ): Promise<
    SuccessOf<"production-start-run">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-start-run",
        input,
      })
    ).result;
  }

  async updateProductionRunScope(
    input: ProductionArchiveRunScopeUpdate,
  ): Promise<
    SuccessOf<"production-update-run-scope">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type:
          "production-update-run-scope",
        input,
      })
    ).result;
  }

  async finishProductionRun(
    input: ProductionArchiveRunFinish,
  ): Promise<
    SuccessOf<"production-finish-run">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-finish-run",
        input,
      })
    ).result;
  }

  async startProductionRunItemAttempt(
    input: ProductionRunItemAttemptStart,
  ): Promise<
    SuccessOf<"production-start-run-item-attempt">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-start-run-item-attempt",
        input,
      })
    ).result;
  }

  async settleProductionRunItemAttempt(
    input: ProductionRunItemAttemptSettlement,
  ): Promise<
    SuccessOf<"production-settle-run-item-attempt">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-settle-run-item-attempt",
        input,
      })
    ).result;
  }

  async bindProductionRunForensicLog(
    runId: string,
  ): Promise<
    SuccessOf<"production-bind-forensic-log">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-bind-forensic-log",
        runId,
      })
    ).result;
  }

  async productionRecentRuns(
    limit = 7,
  ): Promise<
    SuccessOf<"production-recent-runs">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-recent-runs",
        limit,
      })
    ).result;
  }

  async productionRunFailureIds(
    runId: string,
  ): Promise<
    SuccessOf<"production-run-failure-ids">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-run-failure-ids",
        runId,
      })
    ).result;
  }

  async productionResumableRuns(): Promise<
    SuccessOf<"production-resumable-runs">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-resumable-runs",
      })
    ).result;
  }


  async productionConversationState(
    conversationId: string,
  ): Promise<
    SuccessOf<"production-conversation-state">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-conversation-state",
        conversationId,
      })
    ).result;
  }

  async productionCompletionEvidence(
    runId: string,
    conversationId: string,
  ): Promise<
    SuccessOf<"production-completion-evidence">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-completion-evidence",
        runId,
        conversationId,
      })
    ).result;
  }

  async productionAttachmentState(
    assetId: string,
  ): Promise<
    SuccessOf<"production-attachment-state">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-attachment-state",
        assetId,
      })
    ).result;
  }

  async upsertProductionProjectSource(
    input: ProductionProjectSourceIndexInput,
  ): Promise<
    SuccessOf<"production-upsert-project-source">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-upsert-project-source",
        input,
      })
    ).result;
  }

  async productionProjectSourceState(
    sourceId: string,
  ): Promise<
    SuccessOf<"production-project-source-state">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-project-source-state",
        sourceId,
      })
    ).result;
  }

  async productionConversationAttachments(
    conversationId: string,
  ): Promise<
    SuccessOf<"production-conversation-attachments">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-conversation-attachments",
        conversationId,
      })
    ).result;
  }

  async productionProblems(
    runId: string,
    conversationIds:
      readonly string[],
  ): Promise<
    SuccessOf<"production-problems">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-problems",
        runId,
        conversationIds,
      })
    ).result;
  }

  async setProductionProblemState(
    problemId: string,
    state: "DEFERRED" | "USER_REVIEWED",
  ): Promise<
    SuccessOf<"production-set-problem-state">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-set-problem-state",
        problemId,
        state,
      })
    ).result;
  }

  async recordProductionProblem(
    input: import("./problem-registry.js").ProblemOccurrenceInput,
  ): Promise<
    SuccessOf<"production-record-problem">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-record-problem",
        input,
      })
    ).result;
  }

  async recoverProductionProblem(
    input: import("./problem-registry.js").ProblemRecoveryInput,
  ): Promise<
    SuccessOf<"production-recover-problem">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-recover-problem",
        input,
      })
    ).result;
  }

  async productionSemanticStatuses(
    conversationIds:
      readonly string[],
  ): Promise<
    SuccessOf<"production-semantic-statuses">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-semantic-statuses",
        conversationIds,
      })
    ).result;
  }

  async recordProductionCollision(
    input: import("./production-operations.js").PersistProductionCollisionResolutionInput,
  ): Promise<
    SuccessOf<"production-record-collision">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-record-collision",
        input,
      })
    ).result;
  }

  async productionCollisions(
    runId: string,
  ): Promise<
    SuccessOf<"production-collisions">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-collisions",
        runId,
      })
    ).result;
  }

  async applyInitialProductionAcceptance(
    input: RecordInitialAcceptedRevisionInput,
    derivatives: CandidateDerivativeIndexBinding,
    attachments:
      readonly AcceptedAttachmentIndexBinding[] = [],
  ): Promise<
    SuccessOf<"production-initial-acceptance">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-initial-acceptance",
        input,
        derivatives,
        attachments,
      })
    ).result;
  }

  async applyChangedProductionAcceptance(
    input: RecordAcceptedRevisionLedgerInput,
    derivatives: CandidateDerivativeIndexBinding,
    attachments:
      readonly AcceptedAttachmentIndexBinding[] = [],
  ): Promise<
    SuccessOf<"production-changed-acceptance">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-changed-acceptance",
        input,
        derivatives,
        attachments,
      })
    ).result;
  }

  async applyCurrentOutputBindings(
    derivatives: CandidateDerivativeIndexBinding,
  ): Promise<
    SuccessOf<"production-bind-current-derivatives">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-bind-current-derivatives",
        derivatives,
      })
    ).result;
  }

  async applyUnchangedProductionCheck(
    input: RecordUnchangedConversationCheckInput,
  ): Promise<
    SuccessOf<"production-unchanged">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-unchanged",
        input,
      })
    ).result;
  }

  async applyIdenticalRawAttachmentCompletion(
    input: IdenticalRawAttachmentCompletionInput,
    attachments:
      readonly AcceptedAttachmentIndexBinding[],
  ): Promise<
    SuccessOf<"production-identical-raw-attachment-completion">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-identical-raw-attachment-completion",
        input,
        attachments,
      })
    ).result;
  }

  async applyRejectedProductionCandidate(
    input: RecordRejectedCandidateInput,
  ): Promise<
    SuccessOf<"production-rejected">["result"]
  > {
    return (
      await this.#send({
        id: this.#id(),
        type: "production-rejected",
        input,
      })
    ).result;
  }

  async close(): Promise<void> {
    await this.#send({
      id: this.#id(),
      type: "close",
    });
  }

  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;

    this.#worker.removeEventListener?.(
      "message",
      this.#listener,
    );
    this.#worker.removeEventListener?.(
      "error",
      this.#errorListener,
    );
    this.#worker.removeEventListener?.(
      "messageerror",
      this.#messageErrorListener,
    );

    const error =
      new Error("Archive Index worker client disposed");
    for (const pending of this.#pending.values()) {
      clearTimeout(
        pending.timeoutHandle,
      );
      pending.reject(error);
    }
    this.#pending.clear();
  }
}
