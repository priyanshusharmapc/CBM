// Extracted from production-entrypoint.ts as part of the bootstrap decomposition.
import {
  ACTIVITY_SEGMENT_SCHEMA_VERSION,
  ACTIVITY_SEGMENT_STORAGE_NOTE,
  activitySegmentNdjson,
} from "../logging/activity-segment-compaction.js";
import {
  createInventoryWatch,
  retryInventoryOnTransportFailure,
} from "../application/inventory-watch.js";
import {
  isTransientTransportFailure,
} from "../scheduler/retry-policy.js";
import {
  ARCHIVE_WORKFLOW_MODES,
  ARCHIVE_WORKFLOW_SCHEMA_VERSION,
  CANONICAL_ARCHIVE_AUTHORITY,
  CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
  runCurrentThread,
  runFullExport,
  runIncrementalSync,
  runRecovery,
  type ArchiveWorkflowMode,
  type ArchiveWorkflowProgressEvent,
  type UserSkipControl,
  type ArchiveWorkflowRunReport,
  type CanonicalArchiveObjectEnginePort,
  type CanonicalArchiveObjectResult,
  type WorkflowConversationSelection,
  type WorkflowObjectExecution,
} from "../application/archive-workflows.js";
import {
  ARCHIVE_CONTRACT_VERSION,
} from "../interop/archive-system/model.js";
import {
  createProductionCanonicalEngine,
  inspectProductionConversationRecoveryHealth,
  reconcileProductionTransactionRecovery,
} from "../application/production-canonical-engine.js";
import {
  projectDurableRunReview,
} from "../application/durable-run-review.js";
import {
  finalizeProductionCompletion,
  invalidateBackupCompleteMarker,
  persistBackupCompleteMarker,
  verifyBackupCompletePrecondition,
  type BackupCompletePrecondition,
  type ProductionCompletionResult,
} from "../application/production-completion.js";
import {
  readExecutionReport,
} from "../application/completion-evaluator.js";
import {
  authorizeManualResume,
  omitWithheldTerminalForensicRuns,
  settleResumableRunsClosedByTerminalForensicHistory,
  type ManualResumeAuthorization,
  type ManualResumeLocalRecoveryHealth,
  type ResumableRunItemSnapshot,
  type ResumableRunSnapshot,
  type TerminalForensicSettlementReport,
} from "../application/manual-resume.js";
import {
  storedAssetPathsFromAttachments,
} from "../application/downstream-regeneration.js";
import {
  filterPreparedImportSourceAttachments,
} from "../application/prepared-source-selection.js";
import {
  problemInputForExecution,
} from "../application/problem-projection.js";
import {
  derivedFailureWorkflowText,
  generateAndPersistOptionalDerivedOutputs,
  OptionalDerivedVerificationError,
  type OptionalDerivedProductionResult,
} from "../application/optional-derived-production.js";
import { refreshArchiveOutputFormats } from "../application/output-format-refresh.js";
import {
  openProductionArchiveRuntime,
  selectAndOpenProductionArchiveRuntime,
  ProductionArchiveRuntimeError,
  type ProductionArchiveRuntime,
} from "../application/production-archive-runtime.js";
import {
  connectLocalQaArchive,
  createLocalQaFetch,
  type LocalQaXmlHttpRequest,
} from "../filesystem/local-qa-archive.js";
import {
  MAX_PRODUCTION_PROJECT_SOURCE_BYTES,
  persistSelectedProductionProjectSources,
  type ProductionProjectSourceUnavailable,
  type PersistedProductionProjectSource,
  persistProductionProjectInstructions,
} from "../application/production-project-source.js";
import {
  resolveProductionSelection,
} from "../application/production-selection.js";
import {
  buildProductionImportInventory,
  currentChatRoute,
  currentThreadProjectContext,
} from "../application/production-source.js";
import {
  buildLiveInventoryFromPreparedSource,
  buildProductionLiveInventory,
  createProgressiveProductionLiveSource,
  createWindowConnectivityPort,
  prepareProductionLiveSource,
  type ProgressiveProductionLiveSource,
  type ProgressiveProductionLiveSourceLease,
} from "../application/production-live-source.js";
import {
  ChatGptLiveClient,
  ChatGptLiveClientError,
  type ChatGptLiveInventory,
} from "../acquisition/chatgpt-live-client.js";
import {
  CentralRequestScheduler,
  createLiveChatGptRemoteRequestPermission,
} from "../scheduler/request-scheduler.js";
import {
  createBrowserProviderAdmissionCoordinationPort,
} from "../scheduler/browser-provider-coordination.js";
import {
  localProcessingPoolOptionsFromSettings,
  requestTimingPolicyFromSettings,
  resumeCompatibilitySettings,
  retryPolicyFromSettings,
  type ResumeCompatibilitySettings,
  type RuntimeSettings,
} from "../settings/settings-runtime.js";
import {
  createBundledLocalProcessingPool,
  type BundledLocalProcessingPool,
} from "../workers/bundled-local-processing.js";
import type {
  LocalProcessingPool,
} from "../workers/local-processing-pool.js";
import {
  LIVE_ACQUISITION_RELEASE_STATUS,
} from "../compliance/live-acquisition.js";
import {
  reconcileArchiveInventory,
  type ReconciledArchiveInventory,
} from "../domain/archive-inventory.js";
import {
  inspectConversationTransactionRecoveryHealth,
} from "../archive/conversation-transaction.js";
import {
  acquireArchiveRunLease,
  type ArchiveRunLeaseHandle,
  type ArchiveRunLeaseLocks,
} from "../archive/run-lease.js";
import {
  archiveAttachmentFailureStatus,
  isArchiveDirectoryPickerCancellation,
  type DirectoryPickerHostLike,
} from "../filesystem/file-system-access.js";
import {
  sha256Text,
} from "../shared/sha256.js";
import type {
  ProblemOccurrenceInput,
  ProblemRecord,
} from "../index/problem-registry.js";
import {
  selectRecoverableProblems,
} from "../index/problem-registry.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../index/schema.js";
import {
  TROUBLESHOOTING_EXPORT_DIRECTORY,
  buildRuntimeTroubleshootingExport,
} from "../logging/troubleshooting-export.js";
import {
  attachOperationalActivityArchiveSink,
  attachOperationalActivityLogger,
  detachOperationalActivityArchiveSink,
  detachOperationalActivityLogger,
  flushOperationalActivity,
  operationalActivityStats,
  recordOperationalActivity,
  subscribeOperationalActivity,
  type OperationalActivityArchiveSink,
} from "../logging/operational-activity.js";
import {
  MIN_RETAINED_FORENSIC_RUNS,
  amendFinalizedForensicRunSummary,
  iterateForensicEvents,
  openForensicLogger,
  verifyForensicRun,
  type ForensicEvent,
  type ForensicLogger,
} from "../logging/forensic-logger.js";
import {
  projectArchiveVisibilityFromProductionState,
  renderArchiveRefreshFailure,
  renderArchiveVisibility,
  renderNoArchiveSelected,
} from "../ui/archive-visibility.js";
import {
  formatScanScopeSummary,
  installOperationalManager,
  runSelectedBlockedReason,
  importOnlySelectionBlockedReason,
  type OperationalManagerController,
} from "../ui/operational-manager.js";
import {
  applyAcquisitionPauseDisplay,
  formatDurationMs,
  projectOperationalState,
  projectSourceCompletionCounts,
  renderNoActiveOperationalState,
  renderPendingRunOperationalState,
  renderOperationalProjection,
  renderWorkflowRunState,
  type OperationalCountSet,
  type OperationalRuntimeState,
} from "../ui/operational-state.js";
import {
  createProductionCollisionDecisionUi,
} from "../ui/production-collision-decision.js";
import {
  mountSelectionImportUi,
  reconcileConversationSelectionForInventory,
  SelectionImportUiError,
  type ConversationSelectionMetadata,
  type PreparedImportSource,
  type SelectionImportUiController,
  type SelectionUiProjection,
} from "../ui/selection-import.js";
import {
  formatMillisecondHint,
  mountSettingsPanel,
  type SettingsPanelController,
} from "../ui/settings-panel.js";
import {
  sha256Bytes,
} from "../shared/sha256.js";
import {
  verifyMarkdownFidelity,
} from "../verify/markdown-fidelity-verifier.js";
import {
  verifyDocxPackage,
} from "../verify/docx-package-verifier.js";

function preservedResumeResult(
  item: ResumableRunItemSnapshot,
  conversationId:
    CanonicalArchiveObjectResult["conversationId"],
): CanonicalArchiveObjectResult {
  const base = {
    conversationId,
    archiveAuthority:
      "canonical-filesystem-and-index" as const,
    indexState:
      "PRESERVED" as const,
    evidenceIds:
      Object.freeze([
        "manual-resume-preserved-prior-terminal:" +
          item.status,
      ]),
  };

  switch (item.status) {
    case "ACCEPTED_NEW":
      return Object.freeze({
        ...base,
        terminalDisposition:
          "COMMITTED" as const,
        comparisonDisposition:
          "NEW_OBJECT" as const,
        transactionState:
          "COMMITTED" as const,
        outputState:
          "SATISFIED" as const,
        indexState:
          "UPDATED" as const,
        verificationState:
          "PASS" as const,
        commitId:
          item.commitId,
      });
    case "REPAIRED":
      return Object.freeze({
        ...base,
        terminalDisposition:
          "COMMITTED" as const,
        comparisonDisposition:
          "PROCEED_REPAIR" as const,
        transactionState:
          "COMMITTED" as const,
        outputState:
          "SATISFIED" as const,
        indexState:
          "UPDATED" as const,
        verificationState:
          "PASS" as const,
        commitId:
          item.commitId,
      });
    case "ACCEPTED":
    case "COMMITTED":
      return Object.freeze({
        ...base,
        terminalDisposition:
          "COMMITTED" as const,
        comparisonDisposition:
          item.candidateClass ===
            "PROCEED_REPAIR"
            ? "PROCEED_REPAIR" as const
            : item.candidateClass ===
                "NEW_OBJECT"
              ? "NEW_OBJECT" as const
              : "PROCEED_INCREMENT" as const,
        transactionState:
          "COMMITTED" as const,
        outputState:
          "SATISFIED" as const,
        indexState:
          "UPDATED" as const,
        verificationState:
          "PASS" as const,
        commitId:
          item.commitId,
      });
    case "UNCHANGED":
      return Object.freeze({
        ...base,
        terminalDisposition:
          "UNCHANGED" as const,
        comparisonDisposition:
          "SKIP_IDENTICAL" as const,
        transactionState: null,
        outputState:
          "PRESERVED" as const,
        verificationState:
          "PASS" as const,
        commitId: null,
      });
    case "REJECTED":
      return Object.freeze({
        ...base,
        terminalDisposition:
          "REJECTED" as const,
        comparisonDisposition:
          "REJECT_PRESERVE_ACCEPTED" as const,
        transactionState: null,
        outputState:
          "PRESERVED" as const,
        verificationState:
          "WARN" as const,
        commitId: null,
      });
    case "UNAVAILABLE":
      return Object.freeze({
        ...base,
        terminalDisposition:
          "UNAVAILABLE" as const,
        comparisonDisposition:
          "NOT_APPLICABLE" as const,
        transactionState: null,
        outputState:
          "PRESERVED" as const,
        verificationState:
          "WARN" as const,
        commitId: null,
      });
    default:
      throw new Error(
        "manual Resume cannot preserve non-terminal run item status " +
          item.status,
      );
  }
}

function preservedResumeSelection(
  item: ResumableRunItemSnapshot,
): WorkflowConversationSelection {
  return Object.freeze({
    conversationId:
      item.conversationId as
        CanonicalArchiveObjectResult["conversationId"],
    displayTitles:
      Object.freeze([
        item.conversationId,
      ]),
    scopes:
      Object.freeze([]),
    projectIds:
      Object.freeze([]),
    selectionOrigin:
      "filesystem-recovery" as const,
    archiveRelpath: null,
  });
}

const RESUME_SETTINGS_FINGERPRINT_PREFIX =
  "production-entrypoint-resume-settings-v1:" as const;

const LEGACY_SETTINGS_FINGERPRINT_PREFIX =
  "production-entrypoint-settings-v2:" as const;

function fingerprintResumeCompatibilitySettings(
  settings: ResumeCompatibilitySettings | unknown,
): string {
  const serialized =
    JSON.stringify(settings);
  if (serialized === undefined) {
    throw new Error(
      "Resume compatibility settings are not serializable",
    );
  }
  return sha256Text(
    RESUME_SETTINGS_FINGERPRINT_PREFIX +
      serialized,
  );
}

function legacyRuntimeSettingsFingerprint(
  settings: RuntimeSettings,
): string {
  // Keep additive post-upgrade settings out of the legacy fingerprint so
  // interrupted runs created by an older build retain the same identity.
  const {
    runLogRetention: _ignoredRunLogRetention,
    ...legacyLogging
  } = settings.logging;
  const legacySettings = {
    ...settings,
    logging: legacyLogging,
  };
  return sha256Text(
    LEGACY_SETTINGS_FINGERPRINT_PREFIX +
      JSON.stringify(legacySettings),
  );
}

function resumeSettingsEvidenceFromScope(
  scopeJson: string,
): Readonly<Record<string, unknown>> {
  try {
    const parsed =
      JSON.parse(scopeJson);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return Object.freeze({});
    }
    const record =
      parsed as Readonly<
        Record<string, unknown>
      >;
    const evidence:
      Record<string, unknown> = {};
    for (
      const key of [
        "runtimeSettingsSnapshot",
        "resumeCompatibilitySettings",
      ] as const
    ) {
      if (
        Object.prototype.hasOwnProperty.call(
          record,
          key,
        )
      ) {
        evidence[key] = record[key];
      }
    }
    return Object.freeze(evidence);
  } catch {
    return Object.freeze({});
  }
}

function backupCompletePreconditionFromScope(
  scopeJson: string,
): BackupCompletePrecondition | null {
  try {
    const parsed =
      JSON.parse(scopeJson) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const value =
      (
        parsed as {
          readonly backupCompletePrecondition?:
            unknown;
        }
      ).backupCompletePrecondition;
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value)
    ) {
      return null;
    }
    const record =
      value as Record<string, unknown>;
    if (
      typeof record.valid !==
        "boolean" ||
      !(
        record.priorCompletedRunId ===
          null ||
        (
          typeof record.priorCompletedRunId ===
            "string" &&
          record.priorCompletedRunId
            .trim().length > 0
        )
      ) ||
      !Array.isArray(
        record.issueCodes,
      ) ||
      !record.issueCodes.every(
        (issue) =>
          typeof issue ===
            "string" &&
          issue.trim().length > 0,
      )
    ) {
      return null;
    }
    const issueCodes =
      Object.freeze([
        ...record.issueCodes as string[],
      ]);
    if (
      record.valid
        ? issueCodes.length !== 0
        : issueCodes.length === 0
    ) {
      return null;
    }
    return Object.freeze({
      valid: record.valid,
      priorCompletedRunId:
        record.priorCompletedRunId as
          string | null,
      issueCodes,
    });
  } catch {
    return null;
  }
}

function stringArrayFromScope(
  scopeJson: string,
  key: string,
): readonly string[] {
  try {
    const parsed =
      JSON.parse(scopeJson) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return Object.freeze([]);
    }
    const value =
      (
        parsed as Readonly<
          Record<string, unknown>
        >
      )[key];
    if (!Array.isArray(value)) {
      return Object.freeze([]);
    }
    return Object.freeze(
      Array.from(
        new Set(
          value
            .filter(
              (
                item,
              ): item is string =>
                typeof item ===
                  "string" &&
                item.trim().length >
                  0,
            )
            .map((item) =>
              item.trim(),
            ),
        ),
      ),
    );
  } catch {
    return Object.freeze([]);
  }
}

export const CURRENT_THREAD_ROUTE_REQUIRED =
  "Current Thread requires an open ChatGPT conversation (a /c/<conversation-id> page, including Project and custom-GPT chats).";

/**
 * Durable scope key that records the conversation the operator reviewed for a
 * Current Thread run. It is written in the provisional run scope before any
 * provider request, so Resume never infers the target from other state.
 */
export const CURRENT_THREAD_TARGET_SCOPE_KEY =
  "currentThreadConversationId";

export const CURRENT_THREAD_TARGET_UNRECOVERABLE_CODE =
  "CURRENT_THREAD_TARGET_UNRECOVERABLE";

export const CURRENT_THREAD_TARGET_UNRECOVERABLE =
  "This interrupted Current Thread run did not record which conversation was reviewed, so it cannot be resumed safely. The run was closed as FAILED without contacting ChatGPT; no conversation had been saved by it, and existing backups are unchanged. Open the conversation and start Current Thread again.";

/** Plain-language reason shown in the status line when Resume refuses a legacy Current Thread run. */
export const CURRENT_THREAD_TARGET_UNRECOVERABLE_REASON =
  "This interrupted Current Thread run cannot be resumed safely because it did not record which conversation was reviewed.";

/** Next step once the refused run is durably closed as FAILED. */
export const CURRENT_THREAD_TARGET_CLOSED_GUIDANCE =
  "Resume made no ChatGPT request and closed the run as FAILED. The run had saved no conversation, and existing backups are unchanged. Open the conversation and start Current Thread again.";

/** Shorter form for the three-line status slot; Results carries the full text. */
export const CURRENT_THREAD_TARGET_CLOSED_STATUS =
  "It was closed as FAILED without a ChatGPT request, and existing backups are unchanged. Open the conversation and start Current Thread again.";

/** A Current Thread run always carries exactly one durable target. */
export function currentThreadTargetFromRequest(
  requestedConversationIds:
    readonly string[],
): string {
  const target =
    requestedConversationIds.length === 1
      ? requestedConversationIds[0]
      : undefined;
  if (
    target === undefined ||
    target.length === 0
  ) {
    throw new Error(
      CURRENT_THREAD_ROUTE_REQUIRED,
    );
  }
  return target;
}

/**
 * Resolves the Resume target of a Current Thread run that was interrupted
 * before its provider scope resolved. Only the durable reviewed target is
 * trusted. A legacy run without it (its provisional scope held the unrelated
 * Select-tab selection) throws a non-resumable error so the run is closed
 * instead of backing up the wrong conversation or failing on every Resume.
 */
export function currentThreadResumeTargetFromScope(
  scopeJson: string,
): string {
  let target: unknown;
  try {
    target = (
      JSON.parse(scopeJson) as Record<string, unknown>
    )[CURRENT_THREAD_TARGET_SCOPE_KEY];
  } catch {
    target = undefined;
  }
  if (
    typeof target !== "string" ||
    target.length === 0
  ) {
    const error = new Error(
      CURRENT_THREAD_TARGET_UNRECOVERABLE,
    ) as Error & { code: string };
    error.code =
      CURRENT_THREAD_TARGET_UNRECOVERABLE_CODE;
    throw error;
  }
  return target;
}

export const INTERRUPTED_RUN_NO_LONGER_RESUMABLE =
  "Interrupted run is no longer resumable. Refresh Archive before retrying.";

export interface ResumeContinuationDecision {
  readonly run: ResumableRunSnapshot;
  readonly unfinishedConversationIds: readonly string[];
  readonly pendingProviderScope: boolean;
  readonly needsLocalFinalization: boolean;
  readonly requestedConversationIds: readonly string[];
  readonly requestedProjectIds: readonly string[];
  readonly requestedAttachmentIds: readonly string[];
  readonly requestedProjectSourceIds: readonly string[];
}

export function resumeContinuationFromLiveProjection(
  live: ResumableRunSnapshot | null,
  expected: {
    readonly runId: string;
    readonly mode: ArchiveWorkflowMode;
    readonly settingsFingerprint?: string;
  },
): ResumeContinuationDecision {
  if (
    live === null ||
    live.runId !== expected.runId ||
    live.mode !== expected.mode ||
    (
      expected.settingsFingerprint !== undefined &&
      live.settingsFingerprint !==
        expected.settingsFingerprint
    ) ||
    (
      live.runStatus !== "RUNNING" &&
      live.runStatus !== "INTERRUPTED"
    )
  ) {
    throw new Error(
      INTERRUPTED_RUN_NO_LONGER_RESUMABLE,
    );
  }
  const unfinishedConversationIds =
    Object.freeze(
      live.items
        .filter(
          (item) =>
            item.classification !==
            "completed",
        )
        .map(
          (item) => item.conversationId,
        ),
    );
  const pendingProviderScope =
    live.items.length === 0 &&
    scopeResolutionFromScope(
      live.scopeJson,
    ) === "pending-provider-inventory";
  const requestedConversationIds =
    live.items.length === 0
      ? stringArrayFromScope(
          live.scopeJson,
          "selectedConversationIds",
        )
      : unfinishedConversationIds;
  const needsLocalFinalization =
    live.items.length > 0 &&
    requestedConversationIds.length === 0;
  if (
    !pendingProviderScope &&
    !needsLocalFinalization &&
    requestedConversationIds.length === 0
  ) {
    throw new Error(
      "The interrupted run has no durable object scope to resume. Use Recovery to inspect the local archive state.",
    );
  }
  return Object.freeze({
    run: live,
    unfinishedConversationIds,
    pendingProviderScope,
    needsLocalFinalization,
    requestedConversationIds,
    requestedProjectIds:
      stringArrayFromScope(
        live.scopeJson,
        "selectedProjectIds",
      ),
    requestedAttachmentIds:
      stringArrayFromScope(
        live.scopeJson,
        "selectedAttachmentIds",
      ),
    requestedProjectSourceIds:
      stringArrayFromScope(
        live.scopeJson,
        "selectedProjectSourceIds",
      ),
  });
}

function scopeResolutionFromScope(
  scopeJson: string,
): string | null {
  try {
    const parsed =
      JSON.parse(scopeJson) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const value =
      (
        parsed as {
          readonly scopeResolution?:
            unknown;
        }
      ).scopeResolution;
    return typeof value === "string" &&
      value.trim().length > 0
      ? value
      : null;
  } catch {
    return null;
  }
}

function preservedResumeReport(
  run: ResumableRunSnapshot,
): ArchiveWorkflowRunReport {
  const objectExecutions:
    WorkflowObjectExecution[] =
    run.items.map((item) => {
      if (
        item.classification !==
        "completed"
      ) {
        throw new Error(
          "local Resume finalization requires every durable run item to be terminal",
        );
      }
      const selection =
        preservedResumeSelection(
          item,
        );
      return Object.freeze({
        kind:
          "engine-result" as const,
        selection,
        result:
          preservedResumeResult(
            item,
            selection.conversationId,
          ),
      });
    });

  let committed = 0;
  let unchanged = 0;
  let rejected = 0;
  let unavailable = 0;
  let failed = 0;
  for (const execution of objectExecutions) {
    if (
      execution.kind !==
      "engine-result"
    ) {
      failed += 1;
      continue;
    }
    switch (
      execution.result
        .terminalDisposition
    ) {
      case "COMMITTED":
        committed += 1;
        break;
      case "UNCHANGED":
        unchanged += 1;
        break;
      case "REJECTED":
        rejected += 1;
        break;
      case "UNAVAILABLE":
      case "SKIPPED":
        unavailable += 1;
        break;
      case "FAILED":
        failed += 1;
        break;
    }
  }

  return Object.freeze({
    schemaVersion:
      ARCHIVE_WORKFLOW_SCHEMA_VERSION,
    runId: run.runId,
    mode: run.mode,
    archiveAuthority:
      CANONICAL_ARCHIVE_AUTHORITY,
    pipeline:
      CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
    objectExecutions:
      Object.freeze([
        ...objectExecutions,
      ]),
    summary:
      Object.freeze({
        selected:
          objectExecutions.length,
        engineResults:
          objectExecutions.length,
        engineFailures: 0,
        committed,
        unchanged,
        rejected,
        unavailable,
        skipped: 0,
        failed,
      }),
    finalCompletionAuthority:
      "T030" as const,
    finalCompletionClassified:
      false as const,
  });
}

function mergePreservedResumeReport(
  run: ResumableRunSnapshot,
  freshReport: ArchiveWorkflowRunReport,
): ArchiveWorkflowRunReport {
  const freshByConversationId =
    new Map(
      freshReport.objectExecutions.map(
        (execution) => [
          String(
            execution.selection
              .conversationId,
          ),
          execution,
        ],
      ),
    );
  const objectExecutions:
    WorkflowObjectExecution[] =
    run.items.map((item) => {
      if (
        item.classification ===
        "completed"
      ) {
        const selection =
          preservedResumeSelection(
            item,
          );
        return Object.freeze({
          kind:
            "engine-result" as const,
          selection,
          result:
            preservedResumeResult(
              item,
              selection.conversationId,
            ),
        });
      }

      const fresh =
        freshByConversationId.get(
          item.conversationId,
        );
      if (fresh === undefined) {
        throw new Error(
          "manual Resume did not settle unfinished durable run item " +
            item.conversationId,
        );
      }
      return fresh;
    });

  let engineResults = 0;
  let engineFailures = 0;
  let committed = 0;
  let unchanged = 0;
  let rejected = 0;
  let unavailable = 0;
  let failed = 0;

  for (const execution of objectExecutions) {
    if (
      execution.kind ===
      "engine-failure"
    ) {
      engineFailures += 1;
      failed += 1;
      continue;
    }
    engineResults += 1;
    switch (
      execution.result
        .terminalDisposition
    ) {
      case "COMMITTED":
        committed += 1;
        break;
      case "UNCHANGED":
        unchanged += 1;
        break;
      case "REJECTED":
        rejected += 1;
        break;
      case "UNAVAILABLE":
        unavailable += 1;
        break;
      case "FAILED":
        failed += 1;
        break;
    }
  }

  return Object.freeze({
    ...freshReport,
    objectExecutions:
      Object.freeze([
        ...objectExecutions,
      ]),
    summary:
      Object.freeze({
        selected:
          objectExecutions.length,
        engineResults,
        engineFailures,
        committed,
        unchanged,
        rejected,
        unavailable,
        skipped: 0,
        failed,
      }),
  });
}

function finalRunStatus(
  report: ArchiveWorkflowRunReport,
):
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED" {
  if (
    report.summary.engineResults === 0 &&
    report.summary.failed > 0
  ) {
    return "FAILED";
  }
  if (
    report.summary.failed > 0 ||
    report.summary.unavailable > 0 ||
    report.summary.skipped > 0 ||
    report.summary.rejected > 0
  ) {
    return "PARTIAL";
  }
  return "COMPLETED";
}

function operationalPhase(
  status:
    | "COMPLETED"
    | "PARTIAL"
    | "FAILED"
    | "CANCELLED",
):
  | "complete"
  | "partial"
  | "failed" {
  switch (status) {
    case "COMPLETED":
      return "complete";
    case "PARTIAL":
    case "CANCELLED":
      return "partial";
    case "FAILED":
      return "failed";
  }
}

function finalStatusFromCompletion(
  completion:
    ProductionCompletionResult,
):
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED"
  | "CANCELLED" {
  switch (
    completion.report.headline
  ) {
    case "clean-complete":
      return "COMPLETED";
    case "partial":
      return "PARTIAL";
    case "failed":
      return "FAILED";
    case "cancelled":
      return "CANCELLED";
  }
}

export {
  preservedResumeResult,
  preservedResumeSelection,
  RESUME_SETTINGS_FINGERPRINT_PREFIX,
  LEGACY_SETTINGS_FINGERPRINT_PREFIX,
  fingerprintResumeCompatibilitySettings,
  legacyRuntimeSettingsFingerprint,
  resumeSettingsEvidenceFromScope,
  backupCompletePreconditionFromScope,
  stringArrayFromScope,
  scopeResolutionFromScope,
  preservedResumeReport,
  mergePreservedResumeReport,
  finalRunStatus,
  operationalPhase,
  finalStatusFromCompletion,
};
