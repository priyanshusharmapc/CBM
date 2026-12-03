import {
  assertArchiveIndexValid,
  initializeArchiveIndex,
  readArchiveIndexState,
  validateArchiveIndex,
  type SqliteDatabasePort,
} from "./archive-index.js";
import {
  buildArchiveIndexProjections,
  readArchiveHierarchy,
} from "./projections.js";
import {
  rebuildDeterministicArchiveIndex,
} from "./rebuild.js";
import {
  applyCandidateDerivativeIndexBinding,
} from "../application/downstream-regeneration.js";
import { OUTPUT_FORMAT_VERSION } from "../domain/output-format-version.js";
import {
  applyAcceptedAttachmentIndexBinding,
} from "../archive/attachment-store.js";
import {
  applyChangedProductionAcceptance,
  applyInitialProductionAcceptance,
  bindProductionRunForensicArtifacts,
  applyRejectedProductionCandidate,
  applyUnchangedProductionCheck,
  applyIdenticalRawAttachmentCompletion,
  finishProductionArchiveRun,
  readProductionAttachmentIndexState,
  readProductionProjectSourceIndexState,
  readProductionCompletionIndexEvidence,
  readProductionConversationAttachments,
  readProductionConversationIndexState,
  readProductionCollisionResolutions,
  readProductionProblems,
  readProductionSemanticStatuses,
  readProductionRunFailureConversationIds,
  readRecentProductionRuns,
  recordProductionCollisionResolution,
  settleProductionRunItemAttempt,
  startProductionArchiveRun,
  startProductionRunItemAttempt,
  updateProductionArchiveRunScope,
  upsertProductionProjectSource,
} from "./production-operations.js";
import {
  recordProblemOccurrence,
  recordProblemRecovery,
  setProblemOperatorState,
} from "./problem-registry.js";
import {
  detectResumableRuns,
} from "../application/manual-resume.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "./sqlite-runtime.js";
import type {
  ArchiveIndexWorkerFailure,
  ArchiveIndexWorkerRequest,
  ArchiveIndexWorkerResponse,
  ArchiveIndexWorkerSuccess,
} from "./worker-protocol.js";

export interface ArchiveIndexWorkerDispatch {
  readonly response: ArchiveIndexWorkerResponse;
  readonly transfer: readonly Transferable[];
}

type RuntimeInitializer =
  () => Promise<SqliteRuntimePort>;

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
  request: ArchiveIndexWorkerRequest,
  error: unknown,
): ArchiveIndexWorkerFailure {
  const name =
    error instanceof Error ? error.name : "Error";
  const message =
    error instanceof Error
      ? error.message
      : String(error);
  const code = errorCode(error);

  return {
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
  response: ArchiveIndexWorkerSuccess,
  transfer: readonly Transferable[] = [],
): ArchiveIndexWorkerDispatch {
  return Object.freeze({
    response,
    transfer,
  });
}

function copiedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = bytes.slice();
  return copy.buffer.slice(
    copy.byteOffset,
    copy.byteOffset + copy.byteLength,
  ) as ArrayBuffer;
}

export function createArchiveIndexWorkerSession(
  initializeRuntime: RuntimeInitializer,
): {
  handle(
    request: ArchiveIndexWorkerRequest,
  ): Promise<ArchiveIndexWorkerDispatch>;
  close(): void;
} {
  let runtimePromise: Promise<SqliteRuntimePort> | undefined;
  let database: SqliteDatabasePort | undefined;
  let operationTail: Promise<void> = Promise.resolve();

  async function runtime(): Promise<SqliteRuntimePort> {
    if (runtimePromise === undefined) {
      runtimePromise = initializeRuntime();
    }
    try {
      return await runtimePromise;
    } catch (error) {
      // A transient WASM/runtime initialization failure must not poison
      // the session forever. The next initialize/export attempt may retry.
      runtimePromise = undefined;
      throw error;
    }
  }

  function requireDatabase(): SqliteDatabasePort {
    if (database === undefined) {
      throw new Error(
        "Archive Index worker is not initialized",
      );
    }
    return database;
  }

  async function execute(
    request: ArchiveIndexWorkerRequest,
  ): Promise<ArchiveIndexWorkerDispatch> {
    try {
      switch (request.type) {
        case "inspect": {
          const sqlite = await runtime();
          const inspected =
            openTransientSqliteDatabase(
              sqlite,
              new Uint8Array(
                request.databaseBytes,
              ),
            );
          try {
            inspected.exec("PRAGMA foreign_keys = ON;");
            return success({
              id: request.id,
              ok: true,
              type: request.type,
              result: {
                state:
                  readArchiveIndexState(
                    inspected,
                  ) ?? null,
                validation:
                  validateArchiveIndex(
                    inspected,
                  ),
              },
            });
          } finally {
            inspected.close();
          }
        }
        case "initialize": {
          const sqlite = await runtime();
          let replacement:
            SqliteDatabasePort | undefined;

          try {
            replacement = openTransientSqliteDatabase(
              sqlite,
              request.databaseBytes === undefined
                ? undefined
                : new Uint8Array(request.databaseBytes),
            );
            initializeArchiveIndex(replacement, {
              archiveUuid: request.archiveUuid,
              now: request.now,
            });
            const validation =
              assertArchiveIndexValid(replacement);

            const previous = database;
            if (previous !== undefined) {
              try {
                previous.close();
              } catch (error) {
                replacement.close();
                throw error;
              }
            }

            database = replacement;
            replacement = undefined;

            return success({
              id: request.id,
              ok: true,
              type: request.type,
              result: validation,
            });
          } catch (error) {
            replacement?.close();
            throw error;
          }
        }
        case "validate":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: assertArchiveIndexValid(
              requireDatabase(),
            ),
          });
        case "rebuild":
          rebuildDeterministicArchiveIndex(
            requireDatabase(),
            request.snapshot,
          );
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: assertArchiveIndexValid(
              requireDatabase(),
            ),
          });
        case "hierarchy":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: readArchiveHierarchy(
              requireDatabase(),
            ),
          });
        case "projections":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: buildArchiveIndexProjections(
              requireDatabase(),
            ),
          });
        case "export": {
          const bytes = exportSqliteDatabase(
            await runtime(),
            requireDatabase(),
          );
          const databaseBytes = copiedArrayBuffer(bytes);
          return success(
            {
              id: request.id,
              ok: true,
              type: request.type,
              result: { databaseBytes },
            },
            [databaseBytes],
          );
        }
        case "production-start-run":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              startProductionArchiveRun(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-update-run-scope":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              updateProductionArchiveRunScope(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-finish-run":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              finishProductionArchiveRun(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-start-run-item-attempt":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              startProductionRunItemAttempt(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-settle-run-item-attempt":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              settleProductionRunItemAttempt(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-bind-forensic-log":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              bindProductionRunForensicArtifacts(
                requireDatabase(),
                request.runId,
              ),
          });
        case "production-recent-runs":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readRecentProductionRuns(
                requireDatabase(),
                request.limit,
              ),
          });
        case "production-run-failure-ids":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionRunFailureConversationIds(
                requireDatabase(),
                request.runId,
              ),
          });
        case "production-resumable-runs":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              detectResumableRuns(
                requireDatabase(),
              ),
          });
        case "production-conversation-state":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionConversationIndexState(
                requireDatabase(),
                request.conversationId,
              ),
          });
        case "production-completion-evidence":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionCompletionIndexEvidence(
                requireDatabase(),
                request.runId,
                request.conversationId,
              ),
          });
        case "production-attachment-state":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionAttachmentIndexState(
                requireDatabase(),
                request.assetId,
              ),
          });
        case "production-upsert-project-source":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              upsertProductionProjectSource(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-project-source-state":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionProjectSourceIndexState(
                requireDatabase(),
                request.sourceId,
              ),
          });
        case "production-conversation-attachments":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionConversationAttachments(
                requireDatabase(),
                request.conversationId,
              ),
          });
        case "production-problems":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionProblems(
                requireDatabase(),
                {
                  runId:
                    request.runId,
                  conversationIds:
                    request.conversationIds,
                },
              ),
          });
        case "production-record-problem":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              recordProblemOccurrence(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-set-problem-state":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: setProblemOperatorState(
              requireDatabase(),
              request.problemId,
              request.state,
            ),
          });
        case "production-recover-problem":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              recordProblemRecovery(
                requireDatabase(),
                request.input,
              ),
          });
        case "production-semantic-statuses":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionSemanticStatuses(
                requireDatabase(),
                request.conversationIds,
              ),
          });
        case "production-record-collision":
          recordProductionCollisionResolution(
            requireDatabase(),
            request.input,
          );
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: {
              persisted: true as const,
            },
          });
        case "production-collisions":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              readProductionCollisionResolutions(
                requireDatabase(),
                request.runId,
              ),
          });
        case "production-initial-acceptance": {
          const accepted =
            applyInitialProductionAcceptance(
              requireDatabase(),
              request.input,
            );
          applyCandidateDerivativeIndexBinding(
            requireDatabase(),
            request.derivatives,
          );
          for (const attachment of request.attachments) {
            applyAcceptedAttachmentIndexBinding(
              requireDatabase(),
              attachment,
            );
          }
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: {
              revisionNumber:
                accepted.revisionNumber,
              transactionState:
                accepted.transactionState,
            },
          });
        }
        case "production-changed-acceptance": {
          const accepted =
            applyChangedProductionAcceptance(
              requireDatabase(),
              request.input,
            );
          applyCandidateDerivativeIndexBinding(
            requireDatabase(),
            request.derivatives,
          );
          for (const attachment of request.attachments) {
            applyAcceptedAttachmentIndexBinding(
              requireDatabase(),
              attachment,
            );
          }
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: {
              revisionNumber:
                accepted.details.current
                  .revisionNumber,
              transactionState:
                accepted.transactionState,
            },
          });
        }
        case "production-bind-current-derivatives": {
          applyCandidateDerivativeIndexBinding(
            requireDatabase(),
            request.derivatives,
          );
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: {
              revisionNumber:
                request.derivatives.candidateRevision,
              outputFormatVersion: OUTPUT_FORMAT_VERSION,
            },
          });
        }
        case "production-unchanged": {
          const metrics =
            applyUnchangedProductionCheck(
              requireDatabase(),
              request.input,
            );
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: {
              acceptedRevisionNumber:
                metrics.acceptedRevisionNumber,
              syncCheckCount:
                metrics.syncCheckCount,
            },
          });
        }
        case "production-identical-raw-attachment-completion":
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result:
              applyIdenticalRawAttachmentCompletion(
                requireDatabase(),
                request.input,
                request.attachments,
              ),
          });
        case "production-rejected": {
          const rejected =
            applyRejectedProductionCandidate(
              requireDatabase(),
              request.input,
            );
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: {
              acceptedRevisionNumber:
                rejected.details.metrics
                  .acceptedRevisionNumber,
              rejectedCandidateCount:
                rejected.details.metrics
                  .rejectedCandidateCount,
            },
          });
        }
        case "close":
          database?.close();
          database = undefined;
          return success({
            id: request.id,
            ok: true,
            type: request.type,
            result: { closed: true },
          });
      }
    } catch (error) {
      return Object.freeze({
        response: failure(request, error),
        transfer: [],
      });
    }
  }

  function handle(
    request: ArchiveIndexWorkerRequest,
  ): Promise<ArchiveIndexWorkerDispatch> {
    const operation = operationTail.then(
      () => execute(request),
    );
    operationTail = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  return Object.freeze({
    handle,
    close(): void {
      database?.close();
      database = undefined;
    },
  });
}
