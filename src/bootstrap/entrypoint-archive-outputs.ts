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
  selectArchiveDirectory,
  FileSystemAccessArchiveAdapter,
  type ArchiveDirectoryHandleLike,
  type DirectoryPickerHostLike,
} from "../filesystem/file-system-access.js";
import {
  INDEXEDDB_HANDLE_CACHE_OVERRIDE_KEY,
  IndexedDbDirectoryHandleCache,
  type ArchiveReconnectState,
  type RememberedArchiveHandle,
  type RememberedArchiveHandleStore,
} from "../filesystem/indexeddb-handle-cache.js";
import {
  createBundledArchiveIndexWorker,
} from "../index/bundled-worker.js";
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
  formatShortDisplayId,
  runLogRetentionLimit,
  runLogRetentionPolicy,
  type RunLogRetention,
  type RunLogRetentionOutcome,
} from "../logging/run-log-retention.js";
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
import {
  workflowButtons,
  connectedArchiveWorkflowStatus,
  workflowStatus,
  setProgressStatus,
  workflowStatusSlot,
  actionButtons,
  setTextSlots,
  providerTimestampIso,
  liveInventorySelectionMetadata,
  preparedSourceSelectionMetadata,
  SAVED_PROBLEMS_SECTIONS,
  saveProblemsBeforeTransientFailure,
  restoreProblemsAfterSuccessfulRefresh,
  syncProblemsMenuCount,
  laneAttemptText,
  technicalDetailsDisclosure,
  focusPanelHeading,
  createReviewActions,
  INDEX_BLOCKED_REASON,
  INDEX_BLOCKED_HERO,
  dashboardOperationKind,
  presentDashboardGuidance,
  PROBLEMS_CLEAN_TITLE,
  PROBLEMS_CLEAN_DETAIL,
  PROBLEMS_EMPTY_DEFAULT,
  presentProblemsRecoveryContext,
  renderRunReview,
  describeInitialWorkflowAvailability,
  syncPauseState,
  renderReviewGroups,
  formatTimeoutTriplet,
  runOperationLabel,
  runBarHeading,
  SCAN_SKIP_GUIDANCE,
  nextUnstartedSkipTarget,
  backupRunSkipGuidance,
  setActiveOperation,
  setWorkflowBusy,
  setLeaseWaitControls,
  setGroupReason,
  derivedCopiesBlockedReason,
  outputsBlockedReason,
  RECOVERY_PREPARATION_CONTROL_REASON,
  setRecoveryPreparationControlsLocked,
  runId,
  RUN_MODE_LABELS,
} from "./entrypoint-presenters.js";
import type {
  DashboardOperationKind,
  ReviewGroup,
  ReviewRow,
  ActiveOperationPresentation,
} from "./entrypoint-presenters.js";
import {
  preservedResumeResult,
  preservedResumeSelection,
  RESUME_SETTINGS_FINGERPRINT_PREFIX,
  LEGACY_SETTINGS_FINGERPRINT_PREFIX,
  fingerprintResumeCompatibilitySettings,
  legacyRuntimeSettingsFingerprint,
  resumeSettingsEvidenceFromScope,
  backupCompletePreconditionFromScope,
  stringArrayFromScope,
  CURRENT_THREAD_ROUTE_REQUIRED,
  CURRENT_THREAD_TARGET_SCOPE_KEY,
  CURRENT_THREAD_TARGET_UNRECOVERABLE_CODE,
  CURRENT_THREAD_TARGET_UNRECOVERABLE,
  CURRENT_THREAD_TARGET_UNRECOVERABLE_REASON,
  CURRENT_THREAD_TARGET_CLOSED_GUIDANCE,
  CURRENT_THREAD_TARGET_CLOSED_STATUS,
  currentThreadTargetFromRequest,
  currentThreadResumeTargetFromScope,
  INTERRUPTED_RUN_NO_LONGER_RESUMABLE,
  resumeContinuationFromLiveProjection,
  scopeResolutionFromScope,
  preservedResumeReport,
  mergePreservedResumeReport,
  finalRunStatus,
  operationalPhase,
  finalStatusFromCompletion,
} from "./entrypoint-resume.js";
import type {
  ResumeContinuationDecision,
} from "./entrypoint-resume.js";

declare const GM_xmlhttpRequest: LocalQaXmlHttpRequest | undefined;

interface ActiveOperationClaim {
  readonly id: number;
}

export type {
  ArchiveReconnectState,
} from "../filesystem/indexeddb-handle-cache.js";

export interface EntryPointArchiveOutputsContext {
  acquireRunLeaseOrExplain: (activeRuntime: ProductionArchiveRuntime, operation: string) => Promise<ArchiveRunLeaseHandle | null>;
  activeOwnedRunId: string | null;
  activityArchiveSink: OperationalActivityArchiveSink | null;
  activitySessionId: string;
  applyIndexBlockedViews: () => void;
  archiveAttachmentPromise: Promise<ProductionArchiveRuntime> | null;
  archiveReconnectCache: RememberedArchiveHandleStore | null;
  archiveReconnectCacheAvailable: boolean;
  archiveReconnectNotice: string | null;
  archiveReconnectRecord: RememberedArchiveHandle | null;
  archiveReconnectState: ArchiveReconnectState;
  archiveStatusForProblems: (problems: readonly ProblemRecord[]) => Promise<ReadonlyMap<string, string>>;
  attachArchiveDestination: (replaceExisting: boolean, allowFilesystemRecovery?: boolean, rootHandleOverride?: ArchiveDirectoryHandleLike) => Promise<ProductionArchiveRuntime>;
  attachedIndexBlockedReason: string | null;
  claimActiveOperation: () => ActiveOperationClaim | null;
  closeIndexRunsWithTerminalForensicHistory: (activeRuntime: ProductionArchiveRuntime) => Promise<TerminalForensicSettlementReport>;
  destroyed: boolean;
  diskIndexValidForRuntime: (activeRuntime: ProductionArchiveRuntime) => Promise<boolean>;
  generateOptionalDerivedOutputs: (derivedMode?: "all" | "reader" | "automatic-reader") => Promise<void>;
  handleArchiveRefreshFailure: (error: unknown) => Promise<void>;
  indexBytesValidForRuntime: (activeRuntime: ProductionArchiveRuntime, bytes: Uint8Array<ArrayBufferLike>) => Promise<boolean>;
  inspectArchiveIdentity?: (handle: ArchiveDirectoryHandleLike) => Promise<string | null>;
  inspectLocalRecoveryState: (activeRuntime: ProductionArchiveRuntime, indexValid: boolean, conversationIds: readonly string[], localProcessingPool?: LocalProcessingPool | null) => Promise<{
    readonly health:
      ManualResumeLocalRecoveryHealth;
    readonly unhealthyConversationIds:
      readonly string[];
    readonly transactionRecoveryRequired:
      boolean;
    readonly indexReplacementRecoveryRequired:
      boolean;
  }>;
  lastOperatorVerification: readonly string[] | null;
  lastLogRetention: RunLogRetentionOutcome | null;
  localOutputLeaseWait: "derived" | "refresh" | null;
  localQaArea: string | null;
  localRecoveryHealth: ManualResumeLocalRecoveryHealth;
  manager: OperationalManagerController;
  markArchiveViewsUnverified: (reason: string) => void;
  now: () => string;
  optionalDerivedResult: OptionalDerivedProductionResult | null;
  performArchiveVerification: (activeRuntime: ProductionArchiveRuntime) => Promise<void>;
  problemReviewActions: () => { readonly retry: (conversationId: string) => void; readonly setProblemState: (problemId: string, state: "DEFERRED" | "USER_REVIEWED") => Promise<void>; readonly jump: (conversationId: string) => void; };
  recoveryActionable: boolean;
  refreshArchiveVisibility: () => Promise<void>;
  refreshWorkflowActionability: (projection?: SelectionUiProjection) => void;
  releaseActiveOperation: (claim: ActiveOperationClaim) => boolean;
  renderArchiveVerification: (lines: readonly string[]) => void;
  renderDashboard: (lines: readonly string[]) => void;
  resumableRun: ResumableRunSnapshot | null;
  reviewedRunId: string | null;
  running: boolean;
  runtime: ProductionArchiveRuntime | null;
  runtimeSettings: RuntimeSettings | null;
  selection: SelectionImportUiController;
  settingsPanel: SettingsPanelController;
  validReplacementCandidateExists: (activeRuntime: ProductionArchiveRuntime) => Promise<boolean>;
  verificationInFlight: boolean;
  windowValue: Window;
  workflowStatusGeneration: number;
}

async function indexBytesValidForRuntime(__ctx: EntryPointArchiveOutputsContext, activeRuntime: ProductionArchiveRuntime, bytes: Uint8Array
  ): Promise<boolean> {
    try {
      const inspected =
        await activeRuntime.worker.client.inspect(bytes);
      return (
        inspected.validation.valid &&
        inspected.state !== null &&
        inspected.state !== undefined &&
        inspected.state.archiveUuid === activeRuntime.archiveUuid
      );
    } catch {
      return false;
    }
  }

async function diskIndexValidForRuntime(__ctx: EntryPointArchiveOutputsContext, activeRuntime: ProductionArchiveRuntime
  ): Promise<boolean> {
    try {
      return await __ctx.indexBytesValidForRuntime(
        activeRuntime,
        await activeRuntime.currentIndexBytes(),
      );
    } catch {
      return false;
    }
  }

async function validReplacementCandidateExists(__ctx: EntryPointArchiveOutputsContext, activeRuntime: ProductionArchiveRuntime
  ): Promise<boolean> {
    for (const path of [
      CANONICAL_ARCHIVE_INDEX_PATH + ".next",
      CANONICAL_ARCHIVE_INDEX_PATH + ".prev",
    ]) {
      try {
        if (!(await activeRuntime.filesystem.fileExists(path))) {
          continue;
        }
        const chunks: Uint8Array[] = [];
        let total = 0;
        for await (const chunk of activeRuntime.filesystem.readChunks(path)) {
          total += chunk.byteLength;
          if (total > 512 * 1024 * 1024) {
            throw new RangeError("replacement candidate exceeds the bounded read limit");
          }
          chunks.push(new Uint8Array(chunk));
        }
        const bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
        if (await __ctx.indexBytesValidForRuntime(activeRuntime, bytes)) {
          return true;
        }
      } catch {
        // An unreadable candidate is not eligible.
      }
    }
    return false;
  }

function markArchiveViewsUnverified(__ctx: EntryPointArchiveOutputsContext, reason: string): void {
    const shadow = __ctx.manager.host.shadowRoot;
    const visibility = shadow?.querySelector<HTMLElement>(
      '[data-cbm-section="archive-visibility"]',
    );
    if (visibility !== null && visibility !== undefined) {
      visibility.dataset.cbmArchiveRecovery = "required";
    }
    for (const row of shadow?.querySelectorAll<HTMLElement>(
      "[data-cbm-dashboard-body] p",
    ) ?? []) {
      const text = row.textContent ?? "";
      if (text.startsWith("Local recovery state:")) {
        row.textContent = "Local recovery state: required \u00b7 " + reason;
      } else if (text.startsWith("Last verification:")) {
        row.textContent =
          "Last verification: unavailable \u00b7 the archive index on disk could not be verified";
      }
    }
  }

function applyIndexBlockedViews(__ctx: EntryPointArchiveOutputsContext): void {
    if (__ctx.destroyed) {
      return;
    }
    __ctx.markArchiveViewsUnverified(
      "the attached archive's index on disk is missing or invalid",
    );
    try {
      renderArchiveRefreshFailure(__ctx.manager, INDEX_BLOCKED_REASON, true, {
        heading: "Archive index needs attention",
        warning:
          "The attached archive's index on disk is missing or invalid. Ordinary workflows stay blocked. Use Attach to rebuild the archive index, or reattach the archive.",
      });
    } catch {
      // The Dashboard rows and the marker above already carry the truthful state.
    }
    __ctx.refreshWorkflowActionability();
  }

function clearPendingRunState(__ctx: EntryPointArchiveOutputsContext): void {
    const section = __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
      '[data-cbm-section="operational-state"]',
    );
    if (section?.dataset.cbmRuntimeStatus === "pending-start") {
      renderNoActiveOperationalState(__ctx.manager);
    }
  }

async function handleArchiveRefreshFailure(__ctx: EntryPointArchiveOutputsContext, error: unknown
  ): Promise<void> {
    if (__ctx.destroyed) {
      return;
    }
    const message =
      error instanceof Error
        ? error.message
        : String(error);
    const errorName =
      error instanceof Error
        ? error.name
        : "UnknownError";
  
    // Classify by evidence: is the on-disk index unusable for this archive, and does a valid
    // same-UUID replacement candidate exist? Recovery stays available only with a candidate.
    const failedRuntime = __ctx.runtime;
    let diskIndexUnusable = false;
    let candidateValid = false;
    if (failedRuntime !== null) {
      diskIndexUnusable = !(await __ctx.diskIndexValidForRuntime(failedRuntime));
      if (diskIndexUnusable) {
        candidateValid = await __ctx.validReplacementCandidateExists(failedRuntime);
      }
      if (__ctx.destroyed || __ctx.runtime !== failedRuntime) {
        return;
      }
    }
    const blockIndex = diskIndexUnusable && !candidateValid;
    if (blockIndex) {
      __ctx.attachedIndexBlockedReason = INDEX_BLOCKED_REASON;
    } else if (diskIndexUnusable && candidateValid) {
      // Recovery may rebuild from the validated candidate; ordinary workflows stay blocked by recoveryActionable.
      __ctx.attachedIndexBlockedReason = null;
    }
  
    __ctx.localRecoveryHealth =
      Object.freeze({
        ready: false,
        reason:
          "Archive refresh failed: " +
          message,
      });
    __ctx.recoveryActionable = !blockIndex;
    __ctx.manager.host.dataset
      .cbmArchiveRefresh =
      "failed";
  
    recordOperationalActivity({
      category: "catalog",
      eventType:
        "archive.health-refresh-failed",
      severity: "error",
      message:
        "Archive health and hierarchy refresh failed. Ordinary workflows remain blocked until local archive state is revalidated.",
      data: Object.freeze({
        errorName,
        errorMessage: message,
        archiveUuid:
          __ctx.runtime?.archiveUuid ?? null,
      }),
    });
  
    try {
      renderArchiveRefreshFailure(
        __ctx.manager,
        errorName + ": " + message,
        __ctx.attachedIndexBlockedReason !== null,
      );
    } catch {
      // Keep the primary refresh failure visible through the workflow
      // status even if the Archive visibility slot itself is unavailable.
    }
  
    // The Dashboard must not keep a stale "ready" or "index valid" claim after the disk read failed.
    __ctx.markArchiveViewsUnverified(__ctx.localRecoveryHealth.reason);
  
    // W1: a complete sentence, exact action labels, and only the actions that are actually available.
    const trimmedMessage = message.trim();
    const messageSentence = /[.!?]$/.test(trimmedMessage)
      ? trimmedMessage
      : trimmedMessage + ".";
    const visibleDetail =
      "Archive refresh failed: " +
      messageSentence +
      (__ctx.attachedIndexBlockedReason !== null
        ? " Ordinary backup actions stay blocked. Use Attach to rebuild the archive index, or reattach the archive."
        : " Ordinary backup actions stay blocked. Use Recovery on the Problems tab, or use Refresh health in Settings to check again.");
    workflowStatus(
      __ctx.manager,
    ).textContent =
      visibleDetail;
  
    const problemsSection =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
        '[data-cbm-section="problems"]',
      );
    if (
      problemsSection !== null &&
      problemsSection !== undefined
    ) {
      const documentValue =
        __ctx.manager.host.ownerDocument;
      const heading =
        documentValue.createElement(
          "h2",
        );
      heading.textContent =
        "Problems";
      const item =
        documentValue.createElement(
          "div",
        );
      item.className = "problem";
      item.textContent =
        errorName + ": " + message;
      saveProblemsBeforeTransientFailure(__ctx.manager, problemsSection);
      const temporaryNote = documentValue.createElement("p");
      temporaryNote.className = "problem-meta";
      temporaryNote.dataset.cbmProblemsTemporarilyUnavailable = "";
      temporaryNote.textContent =
        "Problems from earlier runs are temporarily unavailable while the archive is revalidated. They are not deleted and return when the refresh succeeds.";
      problemsSection.replaceChildren(
        heading,
        item,
        temporaryNote,
      );
      syncProblemsMenuCount(__ctx.manager, 1);
    }
  
    __ctx.refreshWorkflowActionability();
  }

async function closeIndexRunsWithTerminalForensicHistory(__ctx: EntryPointArchiveOutputsContext, activeRuntime: ProductionArchiveRuntime
  ): Promise<TerminalForensicSettlementReport> {
    const report =
      await settleResumableRunsClosedByTerminalForensicHistory(
        activeRuntime.filesystem,
        {
          listResumableRuns: () =>
            activeRuntime.worker.client.productionResumableRuns(),
          persistFinish: (runOrCommitId, finish) =>
            activeRuntime.persistIndexMutation(
              runOrCommitId,
              () =>
                activeRuntime.worker.client.finishProductionRun(
                  finish,
                ),
            ),
        },
        __ctx.now(),
        {
          ownedRunIds:
            __ctx.activeOwnedRunId === null
              ? []
              : [__ctx.activeOwnedRunId],
        },
      );
    for (const closed of report.closed) {
      recordOperationalActivity({
        category: "catalog",
        eventType:
          "catalog.run-closed-terminal-forensic",
        message:
          "Closed an open Archive Index lineage whose forensic history is already terminal. Completed items were left in place.",
        data: Object.freeze({
          runId: closed.runId,
          status: closed.status,
        }),
      });
    }
    for (const runId of report.withheldRunIds) {
      recordOperationalActivity({
        category: "error",
        eventType:
          "catalog.run-terminal-forensic-withheld",
        severity: "error",
        message:
          "A terminal forensic lineage could not be closed in the Archive Index, so Resume stays unavailable.",
        data: Object.freeze({ runId }),
      });
    }
    return report;
  }

export interface RecentRunLogRow {
  readonly runId: string;
  readonly mode: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly status: string;
  readonly summaryRelpath: string | null;
  readonly forensicManifestRelpath: string | null;
}

export async function renderRecentRunLogsSection(input: {
  readonly doc: Document;
  readonly section: HTMLElement;
  readonly runs: readonly RecentRunLogRow[];
  readonly retention: RunLogRetention;
  readonly retentionOutcome: RunLogRetentionOutcome | null;
  readonly summaryFileExists: (
    summaryRelpath: string,
  ) => Promise<boolean>;
}): Promise<void> {
  const {
    doc,
    section,
    runs,
    retention,
    retentionOutcome,
  } = input;
  const heading = doc.createElement("h2");
  heading.textContent = "Recent run logs";
  heading.tabIndex = -1;
  const policy = doc.createElement("p");
  policy.className = "projection-note";
  const retentionLimit = runLogRetentionLimit(retention);
  policy.textContent =
    retentionLimit === null
      ? "All run logs are kept. Nothing is removed automatically. This list shows the 7 most recent indexed runs."
      : `Keeping the newest ${String(retentionLimit)} finished run logs. Active, interrupted, failed and problem runs are always kept. This list shows the 7 most recent indexed runs.`;
  const retentionLine = doc.createElement("p");
  retentionLine.className = "projection-note";
  retentionLine.dataset.cbmLogRetentionLast = "";
  retentionLine.textContent =
    retentionOutcome === null
      ? "No run logs have been removed."
      : retentionOutcome.warning !== null
        ? retentionOutcome.warning
        : `Last cleanup after run ${formatShortDisplayId(retentionOutcome.runId)}: removed ${String(retentionOutcome.removedRunIds.length)} run log(s).`;
  if (
    retentionOutcome?.warning !== null &&
    retentionOutcome?.warning !== undefined
  ) {
    retentionLine.dataset.cbmLogRetentionWarning = "true";
    retentionLine.dataset.tone = "warn";
  }
  if (runs.length === 0) {
    const empty = doc.createElement("p");
    empty.textContent = "No indexed runs are available yet.";
    section.replaceChildren(
      heading,
      policy,
      retentionLine,
      empty,
    );
    return;
  }

  const list = doc.createElement("div");
  list.className = "problem-list";
  for (const run of runs) {
    const status =
      run.status === "COMPLETED"
        ? "complete"
        : run.status === "PARTIAL"
          ? "partial"
          : run.status === "CANCELLED" ||
              run.status === "INTERRUPTED" ||
              run.status === "RUNNING" ||
              run.status === "PAUSED"
            ? "stopped"
            : "failed";
    const item = doc.createElement("article");
    item.className = "problem";
    item.dataset.kind = "run";
    item.dataset.status = status;
    const title = doc.createElement("strong");
    title.className = "problem-title";
    title.textContent =
      (RUN_MODE_LABELS[run.mode] ?? run.mode) +
      " · " +
      (status === "complete"
        ? "Complete"
        : status === "partial"
          ? "Partial"
          : status === "stopped"
            ? "Stopped"
            : "Failed");
    const localTime = (value: string | null): string => {
      if (value === null) {
        return "not finalized";
      }
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime())
        ? value
        : parsed.toLocaleString();
    };

    const removedBySession =
      retentionOutcome?.removedRunIds.includes(run.runId) ??
      false;
    let summaryExists = false;
    if (run.summaryRelpath !== null) {
      try {
        summaryExists = await input.summaryFileExists(
          run.summaryRelpath,
        );
      } catch {
        summaryExists = false;
      }
    }
    const eligibleForBoundedRetention =
      retentionLimit !== null &&
      run.status === "COMPLETED" &&
      run.endedAt !== null &&
      run.summaryRelpath !== null &&
      run.forensicManifestRelpath !== null;
    const logRemoved =
      removedBySession ||
      (eligibleForBoundedRetention && !summaryExists);
    const localLogMissing =
      !summaryExists && !logRemoved;
    const detailParts = [
      "started " + localTime(run.startedAt),
      run.endedAt === null
        ? "still running / not finalized"
        : "ended " + localTime(run.endedAt),
    ];
    if (logRemoved) {
      detailParts.push("log removed by retention setting");
    } else if (localLogMissing) {
      detailParts.push("local log file not found in _logs");
    }
    const detail = doc.createElement("p");
    detail.className = "problem-meta";
    detail.textContent = detailParts.join(" · ");
    const technical = doc.createElement("details");
    technical.className = "disclosure";
    const summary = doc.createElement("summary");
    summary.textContent = "Technical details";
    const technicalBody = doc.createElement("p");
    technicalBody.textContent = [
      "run " + run.runId,
      run.summaryRelpath === null
        ? "summary not bound"
        : "summary " + run.summaryRelpath,
      run.forensicManifestRelpath === null
        ? "manifest not bound"
        : "manifest " + run.forensicManifestRelpath,
      "started " + run.startedAt,
      run.endedAt === null
        ? "not finalized"
        : "ended " + run.endedAt,
    ].join(" · ");
    technical.append(summary, technicalBody);
    item.append(title, detail, technical);
    list.append(item);
  }
  section.replaceChildren(
    heading,
    policy,
    retentionLine,
    list,
  );
}

async function refreshArchiveVisibility(__ctx: EntryPointArchiveOutputsContext):
    Promise<void> {
    if (__ctx.runtime === null) {
      renderNoArchiveSelected(__ctx.manager);
      __ctx.renderDashboard([
        "Build: " + (__ctx.manager.host.dataset.cbmBuildId ?? "dev"),
        "Archive contract: " + ARCHIVE_CONTRACT_VERSION,
        "No archive is attached.",
        "Acquisition: signed-in ChatGPT, manual Run only",
        "Acquisition detail: " +
          LIVE_ACQUISITION_RELEASE_STATUS,
      ]);
      return;
    }
    let withheldTerminalRunIds: readonly string[] = [];
    try {
      withheldTerminalRunIds = (
        await __ctx.closeIndexRunsWithTerminalForensicHistory(
          __ctx.runtime,
        )
      ).withheldRunIds;
    } catch {
      // A refresh still projects the index if terminal-history closure cannot run.
    }
    recordOperationalActivity({
      category: "catalog",
      eventType:
        "archive.health-refresh-started",
      message:
        "Archive health and hierarchy refresh started.",
    });
    const [
      validation,
      hierarchy,
      inspected,
      recentRuns,
      indexedResumableRuns,
    ] = await Promise.all([
      __ctx.runtime.worker.client.validate(),
      __ctx.runtime.worker.client.hierarchy(),
      __ctx.runtime.currentIndexBytes().then(
        (bytes) =>
          __ctx.runtime?.worker.client.inspect(
            bytes,
          ),
      ),
      __ctx.runtime.worker.client
        .productionRecentRuns(
          MIN_RETAINED_FORENSIC_RUNS,
        ),
      __ctx.runtime.worker.client
        .productionResumableRuns(),
    ]);
    const visibleResumableRuns =
      omitWithheldTerminalForensicRuns(
        indexedResumableRuns,
        withheldTerminalRunIds,
      );
    if (
      __ctx.destroyed ||
      __ctx.runtime === null ||
      inspected === undefined
    ) {
      return;
    }
    // Do not trust the in-memory validation when the on-disk index disagrees: an openable
    // index that is invalid, stateless, or belongs to another archive fails the refresh closed.
    if (!inspected.validation.valid) {
      throw new Error(
        "The archive index on disk failed validation for the attached archive.",
      );
    }
    if (
      inspected.state === null ||
      inspected.state === undefined ||
      inspected.state.archiveUuid !== __ctx.runtime.archiveUuid
    ) {
      throw new Error(
        "The archive index on disk does not belong to the attached archive.",
      );
    }
    // Complete disk validation for this archive succeeded: an earlier index block no longer applies.
    __ctx.attachedIndexBlockedReason = null;
  
    const conversationIds =
      Object.freeze(
        hierarchy
          .filter(
            (row) =>
              row.node_type ===
              "conversation",
          )
          .map(
            (row) =>
              row.canonical_id,
          ),
      );
    const conversationCount =
      conversationIds.length;
    try {
      const recoveryState =
        await __ctx.inspectLocalRecoveryState(
          __ctx.runtime,
          validation.valid,
          conversationIds,
        );
      __ctx.localRecoveryHealth =
        recoveryState.health;
      __ctx.recoveryActionable =
        !recoveryState.health.ready;
    } catch (error) {
      __ctx.localRecoveryHealth =
        Object.freeze({
          ready: false,
          reason:
            error instanceof Error
              ? error.message
              : String(error),
        });
      __ctx.recoveryActionable = true;
    }
    // T1: a successful refresh retires any transient failure card and restores the real Problems content.
    restoreProblemsAfterSuccessfulRefresh(__ctx.manager, __ctx.recoveryActionable);
    const activeArchiveRuntime =
      __ctx.runtime;
    const conversationStates =
      (
        await Promise.all(
          conversationIds.map(
            (conversationId) =>
              activeArchiveRuntime.worker.client
                .productionConversationState(
                  conversationId,
                ),
          ),
        )
      ).filter(
        (
          state,
        ): state is NonNullable<
          typeof state
        > => state !== null,
      );
    const semanticStatuses =
      await activeArchiveRuntime.worker.client
        .productionSemanticStatuses(
          conversationIds,
        );
  
    const executionReports = (
      await Promise.all(
        recentRuns
          .filter(
            (run) =>
              run.endedAt !== null,
          )
          .map(async (run) => {
            try {
              return await readExecutionReport(
                activeArchiveRuntime.filesystem,
                run.runId,
              );
            } catch (error) {
              recordOperationalActivity({
                category:
                  "verification",
                eventType:
                  "archive.visibility-report-unavailable",
                severity: "warn",
                message:
                  "A terminal run could not be attached to Archive Visibility because its durable T030 report was unavailable.",
                data: Object.freeze({
                  runId: run.runId,
                  errorName:
                    error instanceof Error
                      ? error.name
                      : "UnknownError",
                  errorMessage:
                    error instanceof Error
                      ? error.message
                      : String(error),
                }),
              });
              return null;
            }
          }),
      )
    ).filter(
      (
        report,
      ): report is NonNullable<
        typeof report
      > => report !== null,
    );
  
    renderArchiveVisibility(
      __ctx.manager,
      projectArchiveVisibilityFromProductionState({
        archiveUuid:
          activeArchiveRuntime.archiveUuid,
        index: Object.freeze({
          state:
            inspected.state,
          validation,
        }),
        conversations:
          Object.freeze(
            conversationStates,
          ),
        semanticStatuses:
          Object.freeze(
            semanticStatuses,
          ),
        reader:
          __ctx.optionalDerivedResult?.reader ??
          null,
        shareCopies:
          __ctx.optionalDerivedResult
            ?.shareCopies ??
          Object.freeze([]),
        executionReports:
          Object.freeze(
            executionReports,
          ),
      }),
    );
    // Round 4: the Archive card must agree with local recovery health (for
    // example a staged Index replacement residue), and the operator is told
    // how to proceed instead of seeing "healthy" next to a disabled action.
    {
      const visibility =
        __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-section="archive-visibility"]',
        );
      if (visibility !== null && visibility !== undefined) {
        visibility.dataset.cbmArchiveRecovery =
          __ctx.localRecoveryHealth.ready ? "stable" : "required";
        if (!__ctx.localRecoveryHealth.ready) {
          const note =
            visibility.querySelector<HTMLElement>(".projection-note");
          const indexKpi =
            visibility.querySelector<HTMLElement>(
              '[data-cbm-kpi="index"]',
            );
          if (indexKpi !== null) {
            // B6: the Index tile must not read Healthy while recovery is required; keep the valid-index fact in the tooltip.
            const tileValue = indexKpi.querySelector("strong");
            if (tileValue !== null) {
              tileValue.textContent = "Recovery required";
            }
            indexKpi.title = validation.valid
              ? "Index file valid; recovery required"
              : "Index file needs attention; recovery required";
          }
          if (note !== null) {
            note.textContent =
              "Archive recovery required · " +
              __ctx.localRecoveryHealth.reason +
              " · choose Recovery (local only, no ChatGPT requests).";
          }
        }
      }
      if (!__ctx.localRecoveryHealth.ready && !__ctx.running) {
        workflowStatus(__ctx.manager).textContent =
          "Recovery required before ordinary runs: " +
          __ctx.localRecoveryHealth.reason +
          ". Choose Recovery; it works only on local archive files and makes no ChatGPT requests.";
        __ctx.manager.host.dataset.cbmRecoveryPrompt = "required";
      } else {
        delete __ctx.manager.host.dataset.cbmRecoveryPrompt;
      }
    }
    const previouslySelectedRunId =
      __ctx.resumableRun?.runId ?? null;
    __ctx.resumableRun =
      (
        previouslySelectedRunId === null
          ? undefined
          : visibleResumableRuns.find(
              (candidate) =>
                candidate.runId ===
                previouslySelectedRunId,
            )
      ) ??
      visibleResumableRuns[0] ??
      null;
    const resumeState =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-resume-state]",
      );
    const resumeRunSelect =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLSelectElement>(
        "[data-cbm-resume-run-select]",
      );
    const renderResumableRunSelection =
      (): void => {
        __ctx.manager.host.dataset
          .cbmResumableRunCount =
          String(visibleResumableRuns.length);
        if (
          resumeState === null ||
          resumeState === undefined
        ) {
          return;
        }
        if (__ctx.resumableRun === null) {
          resumeState.textContent =
            "No resumable interrupted run is currently detected.";
          delete __ctx.manager.host.dataset
            .cbmResumableRunId;
          return;
        }
        __ctx.manager.host.dataset
          .cbmResumableRunId =
          __ctx.resumableRun.runId;
        const multiRunNote =
          visibleResumableRuns.length > 1
            ? " " +
              String(
                visibleResumableRuns.length,
              ) +
              " resumable lineages are available; the selector above controls the exact lineage."
            : "";
        if (
          !__ctx.localRecoveryHealth.ready
        ) {
          resumeState.textContent =
            "Interrupted " +
            __ctx.resumableRun.mode +
            " run " +
            __ctx.resumableRun.runId +
            " detected, but Resume is blocked until local Recovery completes: " +
            __ctx.localRecoveryHealth.reason +
            "." +
            multiRunNote;
          return;
        }
        resumeState.textContent =
          "Interrupted " +
          __ctx.resumableRun.mode +
          " run " +
          __ctx.resumableRun.runId +
          " detected. Completed " +
          String(
            __ctx.resumableRun.counts.completed,
          ) +
          ", failed " +
          String(
            __ctx.resumableRun.counts.failed,
          ) +
          ", pending " +
          String(
            __ctx.resumableRun.counts.pending,
          ) +
          ". Provider requests remain blocked until you explicitly choose Resume interrupted run." +
          multiRunNote;
      };
  
    const countNode = (type: string): number =>
      hierarchy.filter(
        (row) => row.node_type === type,
      ).length;
    const lastRun = recentRuns[0] ?? null;
    const lastSuccess =
      recentRuns.find(
        (run) => run.status === "COMPLETED",
      ) ?? null;
    const attachmentCount =
      conversationStates.reduce(
        (sum, state) => sum + state.assetCount,
        0,
      );
    const problemRunId =
      recentRuns[0]?.runId ?? "dashboard";
    const problemRecords =
      conversationIds.length === 0
        ? []
        : await activeArchiveRuntime.worker.client
            .productionProblems(
              problemRunId,
              conversationIds,
            );
    const unresolvedProblems =
      problemRecords.filter((problem) =>
        problem.state === "OPEN" ||
        problem.state === "RETRY_WAIT" ||
        problem.state === "DEFERRED" ||
        problem.state === "BLOCKED",
      );
    const unresolvedHttp5xx =
      unresolvedProblems.filter(
        (problem) =>
          problem.category ===
            "conversation-http-5xx" ||
          (
            problem.detail.lastHttpStatus !==
              null &&
            problem.detail.lastHttpStatus >= 500
          ),
      ).length;
    __ctx.renderDashboard([
      "Build: " + (__ctx.manager.host.dataset.cbmBuildId ?? "dev"),
      "Archive contract: " + ARCHIVE_CONTRACT_VERSION,
      "Destination: attached local archive",
      "Local recovery state: " +
        (__ctx.localRecoveryHealth.ready
          ? "ready"
          : "required \u00b7 " + __ctx.localRecoveryHealth.reason),
      "Archive identity: " +
        activeArchiveRuntime.archiveUuid,
      "Last successful backup: " +
        (lastSuccess === null
          ? "none recorded"
          : lastSuccess.runId +
            " · " +
            (lastSuccess.endedAt ?? "open")),
      "Last run result: " +
        (lastRun === null
          ? "none recorded"
          : __ctx.resumableRun !== null &&
              lastRun.runId === __ctx.resumableRun.runId &&
              lastRun.status === "RUNNING"
            ? "interrupted, waiting for Resume · " + lastRun.mode
            : lastRun.status + " · " + lastRun.mode),
      "Last verification: " +
        (__ctx.lastOperatorVerification === null
          ? (validation.valid
              ? "the archive index is readable"
              : "the archive index needs attention") +
            " · quick_check " +
            validation.quickCheck
          : __ctx.lastOperatorVerification.join(" · ")),
      "Unresolved problems: " +
        String(unresolvedProblems.length),
      "Unresolved HTTP 500 count: " +
        String(unresolvedHttp5xx),
      "Resumable run: " +
        (visibleResumableRuns.length === 0
          ? "none"
          : String(visibleResumableRuns.length) + " open"),
      "Accepted conversations: " +
        String(countNode("conversation")),
      "Projects: " + String(countNode("project")),
      "Attachments: " + String(attachmentCount),
      "Project Sources: " +
        String(countNode("project-source")),
      "Acquisition: signed-in ChatGPT, manual Run only",
      "Acquisition detail: " +
        LIVE_ACQUISITION_RELEASE_STATUS,
    ]);
    const previousRun =
      recentRuns.find(
        (run) => run.status !== "RUNNING",
      ) ?? null;
    const runFailureIds =
      previousRun === null
        ? []
        : await activeArchiveRuntime.worker.client
            .productionRunFailureIds(
              previousRun.runId,
            );
    const failureIds = [
      ...new Set([
        ...runFailureIds,
        ...conversationStates
          .filter(
            (state) =>
              state.status.toUpperCase() ===
              "REJECTED",
          )
          .map((state) => state.conversationId),
        ...unresolvedProblems.flatMap((problem) =>
          problem.linkedConversationId === null
            ? []
            : [problem.linkedConversationId],
        ),
      ]),
    ];
    __ctx.selection.setFailureConversationIds(failureIds);
  
    if (
      resumeRunSelect !== null &&
      resumeRunSelect !== undefined
    ) {
      const options =
        visibleResumableRuns.map((run) => {
          const option =
            __ctx.manager.host.ownerDocument
              .createElement("option");
          option.value = run.runId;
          option.textContent =
            run.mode +
            " · " +
            run.runId +
            " · " +
            run.startedAt;
          return option;
        });
      resumeRunSelect.replaceChildren(
        ...options,
      );
      resumeRunSelect.hidden =
        visibleResumableRuns.length === 0;
      resumeRunSelect.disabled =
        __ctx.running ||
        visibleResumableRuns.length === 0 ||
        !__ctx.localRecoveryHealth.ready;
      if (__ctx.resumableRun !== null) {
        resumeRunSelect.value =
          __ctx.resumableRun.runId;
      }
      resumeRunSelect.onchange = () => {
        const selected =
          visibleResumableRuns.find(
            (candidate) =>
              candidate.runId ===
              resumeRunSelect.value,
          );
        if (selected === undefined) {
          return;
        }
        __ctx.resumableRun = selected;
        renderResumableRunSelection();
        __ctx.refreshWorkflowActionability();
      };
    }
    renderResumableRunSelection();
    __ctx.refreshWorkflowActionability();
    const recentRunsSection =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
        '[data-cbm-section="recent-runs"]',
      );
    if (
      recentRunsSection !== null &&
      recentRunsSection !== undefined
    ) {
      const doc =
        __ctx.manager.host.ownerDocument;
      const retention =
        __ctx.runtimeSettings?.logging.runLogRetention ??
        "keep-all";
      __ctx.manager.host.dataset.cbmLogRetention =
        retention;
      await renderRecentRunLogsSection({
        doc,
        section: recentRunsSection,
        runs: recentRuns,
        retention,
        retentionOutcome: __ctx.lastLogRetention,
        summaryFileExists: (summaryRelpath) =>
          activeArchiveRuntime.filesystem.fileExists(
            summaryRelpath,
          ),
      });
    }
    const latestTerminalRun =
      recentRuns.find(
        (run) =>
          run.endedAt !== null &&
          run.status !== "RUNNING",
      ) ?? null;
    if (
      latestTerminalRun !== null &&
      __ctx.reviewedRunId !==
        latestTerminalRun.runId
    ) {
      const durableMode =
        (
          ARCHIVE_WORKFLOW_MODES as readonly string[]
        ).includes(latestTerminalRun.mode)
          ? latestTerminalRun.mode as ArchiveWorkflowMode
          : null;
      if (durableMode === null) {
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "archive.review-restore-skipped",
          severity: "warn",
          message:
            "Latest terminal run uses an unsupported workflow mode, so Review was not restored.",
          data: Object.freeze({
            runId:
              latestTerminalRun.runId,
            mode:
              latestTerminalRun.mode,
          }),
        });
      } else {
        const reportPath =
          "_logs/" +
          latestTerminalRun.runId +
          "/execution-report.json";
        try {
          const reportBytes =
            await __ctx.runtime.filesystem.readAllBytes(
              reportPath,
              {
                maxBytes:
                  8 * 1024 * 1024,
              },
            );
          const projection =
            projectDurableRunReview(
              JSON.parse(
                new TextDecoder().decode(
                  reportBytes,
                ),
              ) as unknown,
              {
                runId:
                  latestTerminalRun.runId,
                mode: durableMode,
              },
            );
          const durableProblems =
            await __ctx.runtime.worker.client
              .productionProblems(
                latestTerminalRun.runId,
                projection.conversationIds,
              );
          if (
            !__ctx.destroyed &&
            __ctx.runtime !== null
          ) {
            const blockingDetail =
              projection.blockingReasons.length === 0
                ? ""
                : " Blocking reasons: " +
                  projection.blockingReasons.join(
                    ", ",
                  ) +
                  ".";
            renderRunReview(__ctx.manager, {
              mode: durableMode,
              headline:
                projection.headline,
              summary:
                projection.summary,
              artifactPath:
                projection.artifactPath,
              semanticPending: null,
              failureDetail:
                " Restored from durable local archive after reconnect." +
                blockingDetail,
              ...(projection.reviewNotes === undefined
                ? {}
                : {
                    reviewNotes:
                      projection.reviewNotes,
                  }),
              durableProblems,
              archiveStatusByConversationId:
                await __ctx.archiveStatusForProblems(
                  durableProblems,
                ),
              actions: __ctx.problemReviewActions(),
            });
            presentProblemsRecoveryContext(__ctx.manager, __ctx.recoveryActionable);
            __ctx.reviewedRunId =
              latestTerminalRun.runId;
            recordOperationalActivity({
              category: "catalog",
              eventType:
                "archive.review-restored",
              message:
                "Latest terminal Review and Problems projections were restored from durable archive state.",
              data: Object.freeze({
                runId:
                  latestTerminalRun.runId,
                headline:
                  projection.headline,
                durableProblemCount:
                  durableProblems.length,
              }),
            });
          }
        } catch (error) {
          recordOperationalActivity({
            category: "catalog",
            eventType:
              "archive.review-restore-failed",
            severity: "warn",
            message:
              "Latest terminal Review could not be restored from its durable execution report.",
            data: Object.freeze({
              runId:
                latestTerminalRun.runId,
              reportPath,
              errorName:
                error instanceof Error
                  ? error.name
                  : "UnknownError",
              errorMessage:
                error instanceof Error
                  ? error.message
                  : String(error),
            }),
          });
        }
      }
    }
    recordOperationalActivity({
      category: "catalog",
      eventType:
        "archive.health-refresh-complete",
      severity:
        validation.valid
          ? "info"
          : "warn",
      message:
        "Archive health and hierarchy refresh completed.",
      data: Object.freeze({
        archiveUuid:
          __ctx.runtime.archiveUuid,
        valid:
          validation.valid,
        generation:
          inspected.state
            ?.currentIndexGeneration ?? 0,
        conversationCount,
        recentRunCount:
          recentRuns.length,
        resumableRunCount:
          visibleResumableRuns.length,
      }),
    });
  }

async function generateOptionalDerivedOutputs(__ctx: EntryPointArchiveOutputsContext, derivedMode:
      | "all"
      | "reader"
      | "automatic-reader" = "all"
  ): Promise<void> {
    const automaticReader =
      derivedMode ===
      "automatic-reader";
    if (
      __ctx.destroyed ||
      __ctx.running ||
      __ctx.runtime === null ||
      __ctx.recoveryActionable ||
      __ctx.resumableRun !== null
    ) {
      if (!automaticReader) {
        workflowStatus(
          __ctx.manager,
        ).textContent =
          __ctx.runtime === null
            ? "Attach a canonical local archive before generating derived outputs."
            : "Derived outputs require an idle, recovery-stable archive with no interrupted run pending.";
      } else if (!__ctx.destroyed) {
        __ctx.manager.host.dataset
          .cbmOfflineReader =
          "skipped";
      }
      __ctx.refreshWorkflowActionability();
      return;
    }
    if (__ctx.localOutputLeaseWait !== null) {
      if (!automaticReader) {
        workflowStatus(__ctx.manager).textContent =
          __ctx.localOutputLeaseWait === "refresh"
            ? "Refresh outputs is already waiting for the archive run lease, so derived copies were not started."
            : "Derived copies are already waiting for the archive run lease. No second request was started.";
      } else if (!__ctx.destroyed) {
        __ctx.manager.host.dataset.cbmOfflineReader = "skipped";
      }
      return;
    }
  
    const activeRuntime =
      __ctx.runtime;
    __ctx.localOutputLeaseWait = "derived";
    if (!automaticReader) {
      workflowStatus(__ctx.manager).textContent =
        derivedMode === "reader"
          ? "The Offline Reader is waiting for the archive run lease. Nothing has been regenerated yet, and no ChatGPT request is made."
          : "Derived copies are waiting for the archive run lease. Nothing has been generated yet, and no ChatGPT request is made.";
    }
    __ctx.refreshWorkflowActionability();
    const derivedRunLease =
      await __ctx.acquireRunLeaseOrExplain(
        activeRuntime,
        "derived-outputs",
      );
    if (derivedRunLease === null) {
      __ctx.localOutputLeaseWait = null;
      if (!__ctx.destroyed) {
        __ctx.refreshWorkflowActionability();
      }
      return;
    }
    const operationId =
      "derived-" +
      Date.now().toString(36) +
      "-" +
      (
        typeof __ctx.windowValue.crypto
          ?.randomUUID ===
          "function"
          ? __ctx.windowValue.crypto
              .randomUUID()
              .replaceAll("-", "")
              .slice(0, 12)
          : Math.random()
              .toString(36)
              .slice(2, 14)
      );
  
    try {
      await __ctx.settingsPanel.ready;
    } catch (error) {
      __ctx.localOutputLeaseWait = null;
      await derivedRunLease.release().catch(() => undefined);
      if (!__ctx.destroyed) {
        __ctx.refreshWorkflowActionability();
      }
      throw error;
    }
    const readerSettingOn =
      __ctx.settingsPanel.runtimeSettings()
        .outputs.offlineReader;
    // The lease wait above can interleave with another operation's claim (ADR-0046).
    const derivedClaim = __ctx.claimActiveOperation();
    if (derivedClaim === null) {
      await derivedRunLease.release().catch(() => undefined);
      __ctx.localOutputLeaseWait = null;
      if (!__ctx.destroyed) {
        if (!automaticReader) {
          workflowStatus(__ctx.manager).textContent =
            "Another operation is already running, so derived outputs were not started.";
        } else {
          __ctx.manager.host.dataset.cbmOfflineReader = "skipped";
        }
        __ctx.refreshWorkflowActionability();
      }
      return;
    }
    __ctx.localOutputLeaseWait = null;
    __ctx.refreshWorkflowActionability();
    __ctx.manager.host.dataset
      .cbmOfflineReader =
      "generating";
    if (derivedMode === "all") {
      __ctx.manager.host.dataset
        .cbmDerivedOutputs =
        "generating";
    }
    if (!automaticReader) {
      workflowStatus(
        __ctx.manager,
      ).textContent =
        derivedMode === "reader"
          ? "Regenerating the Offline Reader from accepted canonical archive state, then independently verifying it before publication."
          : "Generating optional Reader and Redacted Share outputs from accepted canonical archive state, then independently verifying them before publication.";
    }
    recordOperationalActivity({
      category: "verification",
      eventType:
        "derived.generation-started",
      message:
        "Governed optional derived-output generation started from accepted canonical archive state.",
      data: Object.freeze({
        archiveUuid:
          activeRuntime.archiveUuid,
        operationId,
      }),
    });
  
    try {
      const result =
        await generateAndPersistOptionalDerivedOutputs({
          runtime:
            activeRuntime,
          operationId,
          scope:
            derivedMode === "all"
              ? "all"
              : "reader",
          // Both manual actions include the reader regardless of the
          // automatic setting.
          offlineReader:
            !automaticReader ||
            readerSettingOn,
          reuseUnchanged:
            automaticReader,
        });
      if (
        __ctx.destroyed ||
        __ctx.runtime !== activeRuntime
      ) {
        return;
      }
      __ctx.optionalDerivedResult =
        derivedMode !== "all" &&
        __ctx.optionalDerivedResult !== null
          ? Object.freeze({
              ...__ctx.optionalDerivedResult,
              reader: result.reader,
              readerSync:
                result.readerSync,
            })
          : result;
      __ctx.manager.host.dataset
        .cbmOfflineReader =
        result.reader === null
          ? "off"
          : "verified";
      if (derivedMode === "all") {
        __ctx.manager.host.dataset
          .cbmDerivedOutputs =
          "verified";
        __ctx.manager.host.dataset
          .cbmDerivedVerification =
          result.verification
            .disposition;
      }
      recordOperationalActivity({
        category: "verification",
        eventType:
          "derived.generation-verified",
        message:
          "Optional derived outputs were independently verified after filesystem publication.",
        data: Object.freeze({
          archiveUuid:
            activeRuntime.archiveUuid,
          operationId,
          conversationCount:
            result
              .canonicalConversationCount,
          artifactCount:
            result.artifacts.length,
          disposition:
            result.verification
              .disposition,
          passCount:
            result.verification
              .passCount,
          warnCount:
            result.verification
              .warnCount,
          failCount:
            result.verification
              .failCount,
          canonicalMutationAllowed:
            result
              .canonicalMutationAllowed,
          indexMutationAllowed:
            result
              .indexMutationAllowed,
          upgradesCanonicalCompleteness:
            result
              .upgradesCanonicalCompleteness,
        }),
      });
      if (!automaticReader) {
        workflowStatus(
          __ctx.manager,
        ).textContent =
          derivedMode === "reader"
            ? "Offline Reader regenerated and independently verified (" +
              String(
                result
                  .canonicalConversationCount,
              ) +
              " conversation(s); " +
              String(
                result.readerSync
                  ?.written.length ?? 0,
              ) +
              " file(s) rewritten, " +
              String(
                result.readerSync
                  ?.unchanged ?? 0,
              ) +
              " unchanged). It remains derived and non-authoritative."
            : "Optional derived outputs generated and independently verified. They remain non-authoritative and do not change canonical completeness.";
      }
      await __ctx.refreshArchiveVisibility();
      if (!automaticReader) {
        __ctx.manager.activateTab(
          "archive",
        );
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      const failingCheckIds =
        error instanceof
        OptionalDerivedVerificationError
          ? [...error.failingCheckIds]
          : [];
      __ctx.manager.host.dataset
        .cbmOfflineReader =
        "failed";
      if (derivedMode === "all") {
        __ctx.manager.host.dataset
          .cbmDerivedOutputs =
          "failed";
      }
      recordOperationalActivity({
        category: "verification",
        eventType:
          "derived.generation-failed",
        severity: "error",
        message:
          "Optional derived-output generation or independent verification failed without changing canonical archive authority.",
        data: Object.freeze({
          archiveUuid:
            activeRuntime.archiveUuid,
          operationId,
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            message,
          ...(failingCheckIds.length === 0
            ? {}
            : {
                failingCheckIds:
                  Object.freeze(
                    failingCheckIds,
                  ),
              }),
        }),
      });
      // A derived-output failure never changes the run's canonical result.
      // The appended text names failing check ids and no check detail.
      const canonicalStatus =
        workflowStatus(__ctx.manager)
          .textContent ?? "";
      workflowStatus(
        __ctx.manager,
      ).textContent =
        derivedFailureWorkflowText(
          automaticReader,
          canonicalStatus,
          error,
        );
    } finally {
      await derivedRunLease.release().catch(() => undefined);
      __ctx.releaseActiveOperation(derivedClaim);
      __ctx.localOutputLeaseWait = null;
      if (!__ctx.destroyed) {
        __ctx.refreshWorkflowActionability();
      }
    }
  }

async function refreshOutputsFromArchive(__ctx: EntryPointArchiveOutputsContext): Promise<void> {
    if (
      __ctx.destroyed ||
      __ctx.running ||
      __ctx.runtime === null ||
      __ctx.recoveryActionable ||
      __ctx.resumableRun !== null
    ) {
      workflowStatus(__ctx.manager).textContent =
        __ctx.runtime === null
          ? "Attach a canonical local archive before refreshing outputs."
          : "Refresh outputs waits until the archive is idle, with no active run and no Resume-pending run.";
      __ctx.refreshWorkflowActionability();
      return;
    }
    if (__ctx.localOutputLeaseWait !== null) {
      workflowStatus(__ctx.manager).textContent =
        __ctx.localOutputLeaseWait === "derived"
          ? "Derived copies are already waiting for the archive run lease, so Refresh outputs was not started."
          : "Refresh outputs is already waiting for the archive run lease. No second request was started.";
      return;
    }
    const activeRuntime = __ctx.runtime;
    __ctx.localOutputLeaseWait = "refresh";
    workflowStatus(__ctx.manager).textContent =
      "Refresh outputs is waiting for the archive run lease. Nothing has been rebuilt yet, and no ChatGPT request is made.";
    __ctx.refreshWorkflowActionability();
    const refreshLease = await __ctx.acquireRunLeaseOrExplain(
      activeRuntime,
      "refresh-outputs",
    );
    if (refreshLease === null) {
      __ctx.localOutputLeaseWait = null;
      if (!__ctx.destroyed) {
        __ctx.refreshWorkflowActionability();
      }
      return;
    }
    const operationId =
      "refresh-outputs-" +
      (typeof __ctx.windowValue.crypto?.randomUUID === "function"
        ? __ctx.windowValue.crypto.randomUUID().replaceAll("-", "").slice(0, 24)
        : Math.random().toString(36).slice(2, 26));
    // The lease wait above can interleave with another operation's claim (ADR-0046).
    const refreshClaim = __ctx.claimActiveOperation();
    if (refreshClaim === null) {
      await refreshLease.release().catch(() => undefined);
      __ctx.localOutputLeaseWait = null;
      if (!__ctx.destroyed) {
        workflowStatus(__ctx.manager).textContent =
          "Another operation is already running, so Refresh outputs was not started.";
        __ctx.refreshWorkflowActionability();
      }
      return;
    }
    __ctx.localOutputLeaseWait = null;
    __ctx.refreshWorkflowActionability();
    __ctx.manager.host.dataset.cbmOutputRefresh = "running";
    workflowStatus(__ctx.manager).textContent =
      "Refreshing outputs locally from each conversation's accepted Raw. No provider request is made and no new revision is created.";
    recordOperationalActivity({
      category: "processing",
      eventType: "outputs.refresh-started",
      message:
        "Refresh outputs started. Derivatives are regenerated locally from accepted Raw.",
      data: Object.freeze({
        archiveUuid: activeRuntime.archiveUuid,
        operationId,
      }),
    });
    const forensicReplayBoundary =
      operationalActivityStats().lastSequence ?? 0;
    let forensicLogger: ForensicLogger | null = null;
    try {
      await reconcileProductionTransactionRecovery(
        activeRuntime,
        __ctx.now(),
      );
      forensicLogger = await openForensicLogger(
        activeRuntime.filesystem,
        {
          runId: operationId,
          attemptId: "attempt-1",
          attemptReason: "refresh-outputs",
          startedAt: __ctx.now(),
        },
      );
      await attachOperationalActivityLogger(forensicLogger, {
        replayAfterActivitySequence: forensicReplayBoundary,
      });
      // Operational events are mirrored to the forensic run only at error
      // severity, so the canonical start and end are recorded explicitly.
      await forensicLogger.record({
        category: "run",
        eventType: "outputs.refresh-started",
        occurredAt: __ctx.now(),
        severity: "info",
        message: "Refresh outputs started.",
        data: Object.freeze({
          operationId,
          archiveUuid: activeRuntime.archiveUuid,
        }),
      });
      const report = await refreshArchiveOutputFormats({
        runtime: activeRuntime,
        operationId,
        now: __ctx.now,
      });
      if (__ctx.destroyed || __ctx.runtime !== activeRuntime) {
        return;
      }
      __ctx.manager.host.dataset.cbmOutputRefresh =
        report.failed === 0 ? "verified" : "partial";
      await forensicLogger.record({
        category: "run",
        eventType: "outputs.refresh-completed",
        occurredAt: __ctx.now(),
        severity: report.failed === 0 ? "info" : "warn",
        message: "Refresh outputs finished.",
        data: Object.freeze({
          operationId,
          outputFormatVersion: report.outputFormatVersion,
          refreshed: report.refreshed,
          skipped: report.skipped,
          failed: report.failed,
          legacyDocxDeleted: report.legacyDocxDeleted,
        }),
      });
      recordOperationalActivity({
        category: "processing",
        eventType: "outputs.refresh-completed",
        severity: report.failed === 0 ? "info" : "warn",
        message:
          "Refresh outputs finished. Current-format conversations were left untouched.",
        data: Object.freeze({
          archiveUuid: activeRuntime.archiveUuid,
          operationId,
          outputFormatVersion: report.outputFormatVersion,
          refreshed: report.refreshed,
          skipped: report.skipped,
          failed: report.failed,
          legacyDocxDeleted: report.legacyDocxDeleted,
        }),
      });
      workflowStatus(__ctx.manager).textContent =
        "Refresh outputs finished: " +
        String(report.refreshed) +
        " regenerated, " +
        String(report.skipped) +
        " already current, " +
        String(report.failed) +
        " failed, " +
        String(report.legacyDocxDeleted) +
        " legacy Full Fidelity DOCX file(s) deleted. No provider request was made.";
      await __ctx.refreshArchiveVisibility();
      __ctx.manager.activateTab("archive");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      __ctx.manager.host.dataset.cbmOutputRefresh = "failed";
      recordOperationalActivity({
        category: "error",
        eventType: "outputs.refresh-failed",
        severity: "error",
        message: "Refresh outputs failed.",
        data: Object.freeze({
          archiveUuid: activeRuntime.archiveUuid,
          operationId,
          errorMessage: message,
        }),
      });
      workflowStatus(__ctx.manager).textContent =
        "Refresh outputs failed without a provider request: " + message;
    } finally {
      if (forensicLogger !== null) {
        try {
          await forensicLogger.finalize({
            finalizedAt: __ctx.now(),
            runStatus: __ctx.manager.host.dataset.cbmOutputRefresh === "failed"
              ? "FAILED"
              : "SUCCEEDED",
            importantPoints: Object.freeze([
              "Local output format refresh. No provider request. No new conversation revision.",
            ]),
          });
        } catch {
          // The output commits already stand. The forensic close is evidence only.
        }
        await detachOperationalActivityLogger(forensicLogger).catch(
          () => undefined,
        );
      }
      await refreshLease.release().catch(() => undefined);
      __ctx.releaseActiveOperation(refreshClaim);
      __ctx.localOutputLeaseWait = null;
      if (!__ctx.destroyed) {
        __ctx.refreshWorkflowActionability();
      }
    }
    if (
      !__ctx.destroyed &&
      __ctx.runtime === activeRuntime &&
      __ctx.manager.host.dataset.cbmOutputRefresh !== "failed"
    ) {
      await __ctx.generateOptionalDerivedOutputs("reader");
    }
  }

async function attachArchiveDestination(__ctx: EntryPointArchiveOutputsContext, replaceExisting: boolean, allowFilesystemRecovery = false, rootHandleOverride?: ArchiveDirectoryHandleLike
  ): Promise<ProductionArchiveRuntime> {
    if (
      !replaceExisting &&
      __ctx.runtime !== null
    ) {
      return __ctx.runtime;
    }
    if (__ctx.archiveAttachmentPromise !== null) {
      return __ctx.archiveAttachmentPromise;
    }
    if (__ctx.destroyed) {
      throw new Error(
        "production entrypoint is destroyed",
      );
    }
    if (
      rootHandleOverride === undefined &&
      __ctx.archiveReconnectState === "verifying"
    ) {
      throw new Error(
        "archive reconnect is already checking the remembered folder",
      );
    }
    if (replaceExisting && __ctx.running) {
      throw new Error(
        "archive destination cannot change while a workflow is running",
      );
    }
  
    const attachment =
      (async (): Promise<ProductionArchiveRuntime> => {
        const previousRuntime = __ctx.runtime;
        const previousActivityArchiveSink =
          __ctx.activityArchiveSink;
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            __ctx.localQaArea === null ? "archive.destination-picker-opened" : "archive.local-qa-connect-started",
          message:
            replaceExisting &&
            previousRuntime !== null
              ? "Replacement canonical archive destination selection started."
              : "Canonical archive destination selection started.",
        });
        const runtimeInput = {
          windowValue: __ctx.windowValue,
          navigatorValue: __ctx.windowValue.navigator,
          now: __ctx.now,
          allowFilesystemRecovery,
        };
        const localQa = __ctx.localQaArea === null ? null : await connectLocalQaArchive(__ctx.localQaArea, createLocalQaFetch(
          __ctx.windowValue.fetch.bind(__ctx.windowValue),
          typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : undefined,
        ));
        let selectedRootHandle: ArchiveDirectoryHandleLike | null =
          rootHandleOverride ?? null;
        let opened: ProductionArchiveRuntime;
        if (localQa !== null) {
          opened = await openProductionArchiveRuntime({
            ...runtimeInput,
            rootHandle: localQa,
            filesystem: localQa.filesystem,
          });
        } else {
          selectedRootHandle =
            selectedRootHandle ??
            await selectArchiveDirectory(
              __ctx.windowValue as unknown as DirectoryPickerHostLike,
            );
          opened = await openProductionArchiveRuntime({
            ...runtimeInput,
            rootHandle: selectedRootHandle,
          });
        }
        if (__ctx.destroyed) {
          opened.close();
          throw new Error(
            "production entrypoint was destroyed while archive selection was active",
          );
        }
  
        const nextActivityArchiveSink:
          OperationalActivityArchiveSink =
          async (events) => {
            if (events.length === 0) {
              return;
            }
            const firstSequence =
              String(
                events[0]!.activitySequence,
              ).padStart(8, "0");
            const lastSequence =
              String(
                events.at(-1)!.activitySequence,
              ).padStart(8, "0");
            const path =
              "_logs/_activity/" +
              __ctx.activitySessionId +
              "/segments/events-" +
              firstSequence +
              "-" +
              lastSequence +
              ".ndjson";
            await opened.filesystem.writeChunks(
              path,
              [
                // BUG-R9-06: compact routine filesystem tracing.
                new TextEncoder().encode(
                  activitySegmentNdjson(events),
                ),
              ],
            );
          };
  
        try {
          await opened.filesystem.writeChunks(
            "_logs/_activity/" +
              __ctx.activitySessionId +
              "/session.json",
            [
              new TextEncoder().encode(
                JSON.stringify(
                  {
                    schemaVersion:
                      ACTIVITY_SEGMENT_SCHEMA_VERSION,
                    sessionId:
                      __ctx.activitySessionId,
                    startedAt: __ctx.now(),
                    archiveUuid:
                      opened.archiveUuid,
                    retentionPolicy:
                      runLogRetentionPolicy(
                        __ctx.runtimeSettings?.logging.runLogRetention ??
                          "keep-all",
                      ),
                    eventStorage:
                      ACTIVITY_SEGMENT_STORAGE_NOTE,
                  },
                  null,
                  2,
                ) + "\n",
              ),
            ],
          );
          if (__ctx.destroyed) {
            throw new Error(
              "production entrypoint was destroyed while archive selection was active",
            );
          }
          if (
            previousActivityArchiveSink !== null
          ) {
            await detachOperationalActivityArchiveSink(
              previousActivityArchiveSink,
            );
          }
          if (__ctx.destroyed) {
            throw new Error(
              "production entrypoint was destroyed during archive handoff",
            );
          }
          await attachOperationalActivityArchiveSink(
            nextActivityArchiveSink,
          );
        } catch (error) {
          opened.close();
          if (
            !__ctx.destroyed &&
            previousActivityArchiveSink !== null
          ) {
            try {
              await attachOperationalActivityArchiveSink(
                previousActivityArchiveSink,
              );
            } catch {
              // Keep the original handoff failure authoritative.
            }
          }
          throw error;
        }
  
        previousRuntime?.close();
        __ctx.runtime = opened;
        __ctx.optionalDerivedResult = null;
        __ctx.activityArchiveSink =
          nextActivityArchiveSink;
        __ctx.reviewedRunId = null;
        __ctx.resumableRun = null;
        __ctx.localRecoveryHealth =
          Object.freeze({
            ready: true,
            reason:
              "local transaction recovery state is stable",
          });
        __ctx.recoveryActionable = false;
        __ctx.manager.host.dataset.cbmActivityLogPath =
          "_logs/_activity/" +
          __ctx.activitySessionId +
          "/";
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.activity-sink-attached",
          message:
            "Privacy-scrubbed operational activity persistence attached to the selected local archive.",
          data: Object.freeze({
            sessionId:
              __ctx.activitySessionId,
          }),
        });
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            previousRuntime === null
              ? "archive.destination-attached"
              : "archive.destination-switched",
          message:
            previousRuntime === null
              ? "Canonical local archive attached and qualified."
              : "Canonical local archive destination switched and qualified.",
          data: Object.freeze({
            archiveUuid:
              opened.archiveUuid,
            previousArchiveUuid:
              previousRuntime?.archiveUuid ??
              null,
            runtimeVersion:
              opened.version,
          }),
        });
        __ctx.attachedIndexBlockedReason = null;
        __ctx.manager.host.dataset.cbmArchiveAttached =
          "true";
        setTextSlots(
          __ctx.manager,
          "[data-cbm-destination-state]",
          __ctx.localQaArea === null ? "Attached" : "Local QA archive connected",
        );
        setTextSlots(
          __ctx.manager,
          "[data-cbm-settings-archive-state]",
          localQa === null
            ? "Canonical local archive attached."
            : localQa.rootPath + "\\" + (__ctx.localQaArea ?? "").replaceAll("/", "\\"),
        );
        __ctx.manager.setWorkflowStage("scan");
        await __ctx.refreshArchiveVisibility();
        if (!__ctx.destroyed) {
          __ctx.workflowStatusGeneration += 1;
          if (__ctx.manager.host.dataset.cbmRecoveryPrompt !== "required") {
            workflowStatus(__ctx.manager).textContent = connectedArchiveWorkflowStatus({
              provider: localQa === null ? "directory" : "local-qa",
              replacedExisting: previousRuntime !== null,
              localQaArea: __ctx.localQaArea,
              localQaRoot: localQa?.rootPath ?? null,
            });
          }
        }
        if (localQa === null && selectedRootHandle !== null) {
          await rememberArchiveHandle(
            __ctx,
            opened,
            selectedRootHandle,
          );
        }
        return opened;
      })();
  
    __ctx.archiveAttachmentPromise = attachment;
    __ctx.refreshWorkflowActionability();
    try {
      return await attachment;
    } finally {
      if (
        __ctx.archiveAttachmentPromise ===
        attachment
      ) {
        __ctx.archiveAttachmentPromise = null;
      }
      if (!__ctx.destroyed) {
        __ctx.refreshWorkflowActionability();
      }
    }
  }

async function revalidateAttachedIndex(__ctx: EntryPointArchiveOutputsContext): Promise<void> {
    if (__ctx.attachedIndexBlockedReason === null || __ctx.destroyed) {
      return;
    }
    const current = __ctx.runtime;
    if (current === null) {
      __ctx.attachedIndexBlockedReason = null;
      __ctx.refreshWorkflowActionability();
      return;
    }
    try {
      const bytes = await current.currentIndexBytes();
      const inspected = await current.worker.client.inspect(bytes);
      if (
        __ctx.runtime === current &&
        inspected.validation.valid &&
        inspected.state !== null &&
        inspected.state !== undefined &&
        inspected.state.archiveUuid === current.archiveUuid
      ) {
        __ctx.attachedIndexBlockedReason = null;
      }
    } catch {
      // An unreadable or invalid disk index keeps the block.
    }
    if (__ctx.destroyed) {
      return;
    }
    if (__ctx.attachedIndexBlockedReason !== null) {
      // T2: the block holds, so the Dashboard and Archive & Verify must say so now.
      __ctx.applyIndexBlockedViews();
      return;
    }
    __ctx.refreshWorkflowActionability();
    // The block was cleared: rebuild the views that the block had marked unverified.
    try {
      await __ctx.refreshArchiveVisibility();
    } catch (refreshError) {
      await __ctx.handleArchiveRefreshFailure(refreshError);
    }
  }

async function ensureRuntime(__ctx: EntryPointArchiveOutputsContext):
    Promise<ProductionArchiveRuntime> {
    if (__ctx.runtime !== null) {
      return __ctx.runtime;
    }
    return __ctx.attachArchiveDestination(false);
  }

function renderArchiveVerification(__ctx: EntryPointArchiveOutputsContext, lines: readonly string[]
  ): void {
    const body =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-archive-verification-body]",
      );
    if (body === null || body === undefined) {
      return;
    }
    body.replaceChildren();
    for (const line of lines) {
      const row =
        __ctx.manager.host.ownerDocument.createElement("p");
      row.className = "projection-note";
      row.textContent = line;
      body.append(row);
    }
  }

function renderDashboard(__ctx: EntryPointArchiveOutputsContext, lines: readonly string[]): void {
    const body =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-dashboard-body]",
      );
    if (body === null || body === undefined) {
      return;
    }
    body.replaceChildren();
    for (const line of lines) {
      const row =
        __ctx.manager.host.ownerDocument.createElement("p");
      row.className = "projection-note";
      row.textContent = line;
      body.append(row);
    }
  }

async function verifyAttachedArchive(__ctx: EntryPointArchiveOutputsContext): Promise<void> {
    if (__ctx.verificationInFlight) {
      workflowStatus(__ctx.manager).textContent =
        "Archive verification is already running.";
      return;
    }
    if (__ctx.running) {
      workflowStatus(__ctx.manager).textContent =
        "Archive verification waits until the active backup run settles.";
      return;
    }
    const activeRuntime = __ctx.runtime;
    if (activeRuntime === null) {
      workflowStatus(__ctx.manager).textContent =
        "Attach an archive before verification. This check does not contact ChatGPT.";
      __ctx.manager.activateTab("archive");
      return;
    }
    __ctx.verificationInFlight = true;
    try {
      await __ctx.performArchiveVerification(activeRuntime);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      workflowStatus(__ctx.manager).textContent =
        "Archive verification failed safely: " + message;
      recordOperationalActivity({
        category: "error",
        eventType: "ui.archive-verification-failed",
        severity: "error",
        message: "Archive verification failed.",
        data: Object.freeze({ message }),
      });
    } finally {
      __ctx.verificationInFlight = false;
      __ctx.refreshWorkflowActionability();
    }
  }

async function performArchiveVerification(__ctx: EntryPointArchiveOutputsContext, activeRuntime: ProductionArchiveRuntime
  ): Promise<void> {
    const validation =
      await activeRuntime.worker.client.validate();
    const hierarchy =
      await activeRuntime.worker.client.hierarchy();
    const conversationIds = hierarchy
      .filter((row) => row.node_type === "conversation")
      .map((row) => row.canonical_id);
    const inspected = await __ctx.inspectLocalRecoveryState(
      activeRuntime,
      validation.valid,
      conversationIds,
    );
    __ctx.localRecoveryHealth = inspected.health;
    const requiredNames = [
      "Raw Conversation.json",
      "Normalized Conversation.json",
      "Conversation.md",
      "Conversation.docx",
      "Conversation - Full Fidelity.md",
      "_verification.json",
      "_record.json",
    ];
    let filesChecked = 0;
    let missingFiles = 0;
    let hashesMatched = 0;
    let hashesMismatched = 0;
    let hashesUnchecked = 0;
    let conversionGaps = 0;
    const conversionNames = new Set([
      "Conversation.md",
      "Conversation.docx",
      "Conversation - Full Fidelity.md",
    ]);
    const digestFile = async (
      relativePath: string,
    ): Promise<string | null> => {
      try {
        const bytes = await activeRuntime.filesystem.readAllBytes(
          relativePath,
          { maxBytes: 64 * 1024 * 1024 },
        );
        return sha256Bytes(bytes).toLowerCase();
      } catch {
        return null;
      }
    };
    const compareHash = async (
      relativePath: string,
      recorded: string | null,
    ): Promise<void> => {
      if (recorded === null) {
        hashesUnchecked += 1;
        return;
      }
      const actual = await digestFile(relativePath);
      if (
        actual !== null &&
        actual === recorded.toLowerCase()
      ) {
        hashesMatched += 1;
        return;
      }
      hashesMismatched += 1;
    };
    const verifyIndependentRenderers = async (
      root: string,
      state: NonNullable<
        Awaited<ReturnType<
          ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
        >>
      >,
    ): Promise<void> => {
      try {
        const read = async (
          name: string,
        ): Promise<Uint8Array> =>
          activeRuntime.filesystem.readAllBytes(
            root + "/" + name,
            { maxBytes: 64 * 1024 * 1024 },
          );
        const conversation =
          JSON.parse(
            new TextDecoder().decode(
              await read("Normalized Conversation.json"),
            ),
          );
        // Accepted index rows decide where each stored attachment lives.
        const storedAssetPaths = storedAssetPathsFromAttachments(
          root,
          await activeRuntime.worker.client.productionConversationAttachments(
            state.conversationId,
          ),
        );
        const markdown =
          await verifyMarkdownFidelity({
            conversation,
            title: state.displayTitle,
            storedAssetPaths,
            documents: [
              {
                profile: "standard",
                bytes: await read("Conversation.md"),
              },
              {
                profile: "full-fidelity",
                bytes: await read(
                  "Conversation - Full Fidelity.md",
                ),
              },
            ],
          });
        const docx =
          await verifyDocxPackage({
            conversation,
            title: state.displayTitle,
            storedAssetPaths,
            documents: [
              {
                profile: "standard",
                bytes: await read("Conversation.docx"),
              },
            ],
          });
        if (
          markdown.disposition === "fail" ||
          docx.disposition === "fail"
        ) {
          hashesMismatched += 1;
          conversionGaps += 1;
        } else if (
          markdown.disposition === "warn" ||
          docx.disposition === "warn"
        ) {
          conversionGaps += 1;
        }
      } catch {
        hashesMismatched += 1;
        conversionGaps += 1;
      }
    };
    for (const conversationId of conversationIds) {
      const state =
        await activeRuntime.worker.client.productionConversationState(
          conversationId,
        );
      if (state === null) {
        missingFiles += requiredNames.length;
        conversionGaps += 1;
        hashesUnchecked += 2;
        continue;
      }
      const root = state.canonicalRelpath.replace(/\/+$/, "");
      await compareHash(
        root + "/Raw Conversation.json",
        state.currentRawSha256,
      );
      await compareHash(
        root + "/Normalized Conversation.json",
        state.currentNormalizedSha256,
      );
      await verifyIndependentRenderers(
        root,
        state,
      );
      // REQ-OUT-008: every indexed human-readable output of the current
      // revision is re-hashed against its recorded SHA-256, so a modified
      // Markdown/DOCX file is a mismatch even when it still parses.
      const evidence =
        await activeRuntime.worker.client.productionCompletionEvidence(
          "archive-verification",
          conversationId,
        );
      for (const output of evidence.outputs) {
        if (output.outputKind === "normalized") {
          continue;
        }
        // Round 5: accept archive-relative relpaths written by earlier
        // filesystem rebuilds as well as conversation-relative ones.
        const outputRelpath =
          output.relpath.replace(/^\/+/, "");
        await compareHash(
          outputRelpath.startsWith(root + "/")
            ? outputRelpath
            : root + "/" + outputRelpath,
          output.sha256,
        );
      }
      for (const name of requiredNames) {
        filesChecked += 1;
        let bytes: Uint8Array | null = null;
        try {
          bytes = await activeRuntime.filesystem.readAllBytes(
            root + "/" + name,
            { maxBytes: 64 * 1024 * 1024 },
          );
        } catch {
          bytes = null;
        }
        if (
          bytes === null ||
          bytes.byteLength === 0
        ) {
          missingFiles += 1;
          if (conversionNames.has(name)) {
            conversionGaps += 1;
          }
          continue;
        }
        const contentBytes = bytes;
        if (
          name.endsWith(".docx") &&
          (contentBytes[0] !== 0x50 ||
            contentBytes[1] !== 0x4b)
        ) {
          hashesMismatched += 1;
          conversionGaps += 1;
        }
        if (
          name === "_verification.json" ||
          name === "_record.json"
        ) {
          try {
            JSON.parse(
              new TextDecoder().decode(contentBytes),
            );
          } catch {
            hashesMismatched += 1;
          }
        }
      }
    }
    const projectSourceRows =
      hierarchy.filter(
        (row) => row.node_type === "project-source",
      );
    for (const row of projectSourceRows) {
      filesChecked += 1;
      const sourceState =
        await activeRuntime.worker.client
          .productionProjectSourceState(
            row.canonical_id,
          );
      if (
        sourceState === null ||
        sourceState.integrityState !== "VERIFIED" ||
        sourceState.sha256 === null ||
        sourceState.byteSize === null ||
        sourceState.relpath.trim().length === 0
      ) {
        missingFiles += 1;
        continue;
      }
      try {
        const bytes =
          await activeRuntime.filesystem.readAllBytes(
            sourceState.relpath,
            {
              maxBytes: Math.max(
                1,
                sourceState.byteSize,
              ),
            },
          );
        if (
          bytes.byteLength !==
            sourceState.byteSize ||
          sha256Bytes(bytes) !==
            sourceState.sha256
        ) {
          hashesMismatched += 1;
        } else {
          hashesMatched += 1;
        }
      } catch {
        missingFiles += 1;
      }
    }
  
    const hashesChecked =
      hashesMatched + hashesMismatched + hashesUnchecked;
    const result =
      validation.valid &&
      missingFiles === 0 &&
      hashesMismatched === 0 &&
      hashesUnchecked === 0 &&
      __ctx.localRecoveryHealth.ready
        ? "pass"
        : missingFiles === 0 &&
            validation.valid &&
            hashesMismatched === 0
          ? "warn"
          : "fail";
    const lines = [
      "Records checked: " + String(hierarchy.length),
      "Files checked: " + String(filesChecked),
      "Hashes checked: " +
        String(hashesChecked) +
        " raw, normalized, and indexed output hash(es); " +
        String(hashesMatched) +
        " matched file bytes, " +
        String(hashesMismatched) +
        " mismatched, " +
        String(hashesUnchecked) +
        " could not be recomputed",
      "Conversion gaps: " + String(conversionGaps),
      "Result: " + result,
      "Orphan or missing files: " + String(missingFiles),
      "Catalog mismatches: foreign-key issues " +
        String(validation.foreignKeyIssueCount) +
        " · quick_check " +
        validation.quickCheck,
      "Unresolved transactions: " +
        (__ctx.localRecoveryHealth.ready
          ? "none"
          : __ctx.localRecoveryHealth.reason),
      "This check did not contact ChatGPT.",
    ];
    __ctx.lastOperatorVerification = Object.freeze([...lines]);
    __ctx.renderDashboard(lines);
    __ctx.renderArchiveVerification(lines);
    workflowStatus(__ctx.manager).textContent = lines.join(" ");
    __ctx.manager.activateTab("archive");
  }

function isRememberedArchiveHandleStore(
  value: unknown,
): value is RememberedArchiveHandleStore {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<RememberedArchiveHandleStore>;
  return (
    typeof candidate.readPrimary === "function" &&
    typeof candidate.savePrimary === "function" &&
    typeof candidate.clearPrimary === "function"
  );
}

function resolveRememberedArchiveStore(
  __ctx: EntryPointArchiveOutputsContext,
): RememberedArchiveHandleStore | null {
  if (__ctx.archiveReconnectCache !== null) {
    return __ctx.archiveReconnectCache;
  }
  const host = __ctx.windowValue as unknown as Record<
    string,
    unknown
  >;
  const injected = host[INDEXEDDB_HANDLE_CACHE_OVERRIDE_KEY];
  if (isRememberedArchiveHandleStore(injected)) {
    return injected;
  }
  if (typeof injected === "function") {
    try {
      const created = (injected as () => unknown)();
      if (isRememberedArchiveHandleStore(created)) {
        return created;
      }
    } catch {
      return null;
    }
  }
  if (typeof __ctx.windowValue.indexedDB === "undefined") {
    return null;
  }
  return new IndexedDbDirectoryHandleCache({
    indexedDB: __ctx.windowValue.indexedDB,
    now: __ctx.now,
  });
}

type PermissionCapableArchiveHandle =
  ArchiveDirectoryHandleLike & {
    queryPermission?: (options: {
      readonly mode: "readwrite";
    }) => Promise<PermissionState>;
    requestPermission?: (options: {
      readonly mode: "readwrite";
    }) => Promise<PermissionState>;
  };

async function queryRememberedHandlePermission(
  handle: ArchiveDirectoryHandleLike,
): Promise<PermissionState | "unavailable"> {
  const permissionHandle =
    handle as PermissionCapableArchiveHandle;
  if (typeof permissionHandle.queryPermission !== "function") {
    return "unavailable";
  }
  try {
    return await permissionHandle.queryPermission({
      mode: "readwrite",
    });
  } catch {
    return "unavailable";
  }
}

function recordReconnectActivity(
  __ctx: EntryPointArchiveOutputsContext,
  eventType: string,
  archiveUuid: string,
  state: ArchiveReconnectState,
): void {
  recordOperationalActivity({
    category: "filesystem",
    eventType: "archive.reconnect-" + eventType,
    message: "Archive reconnect state changed.",
    data: Object.freeze({
      archiveUuid,
      state,
    }),
  });
}

async function rememberArchiveHandle(
  __ctx: EntryPointArchiveOutputsContext,
  runtime: ProductionArchiveRuntime,
  handle: ArchiveDirectoryHandleLike,
): Promise<void> {
  if (__ctx.localQaArea !== null) {
    return;
  }
  const store =
    __ctx.archiveReconnectCache ??
    resolveRememberedArchiveStore(__ctx);
  if (store === null) {
    __ctx.archiveReconnectCacheAvailable = false;
    __ctx.archiveReconnectRecord = null;
    __ctx.archiveReconnectState = "none";
    __ctx.archiveReconnectNotice =
      "This browser can’t remember the folder. Choose it again on each visit.";
    return;
  }
  __ctx.archiveReconnectCache = store;
  const record: RememberedArchiveHandle = Object.freeze({
    schema: 1,
    handle,
    archiveUuid: runtime.archiveUuid,
    folderName: handle.name,
    savedAt: __ctx.now(),
  });
  const saved = await store.savePrimary(record);
  if (saved) {
    __ctx.archiveReconnectCacheAvailable = true;
    __ctx.archiveReconnectRecord = record;
    __ctx.archiveReconnectState = "none";
    __ctx.archiveReconnectNotice = null;
    recordReconnectActivity(
      __ctx,
      "remembered",
      runtime.archiveUuid,
      "none",
    );
    return;
  }
  await store.clearPrimary().catch(() => false);
  __ctx.archiveReconnectCacheAvailable = false;
  __ctx.archiveReconnectRecord = null;
  __ctx.archiveReconnectState = "none";
  __ctx.archiveReconnectNotice =
    "This browser can’t remember the folder. Choose it again on each visit.";
  recordReconnectActivity(
    __ctx,
    "remember-failed",
    runtime.archiveUuid,
    "none",
  );
}

async function inspectRememberedArchiveIdentity(
  __ctx: EntryPointArchiveOutputsContext,
  handle: ArchiveDirectoryHandleLike,
): Promise<string | null> {
  let worker:
    | ReturnType<typeof createBundledArchiveIndexWorker>
    | null = null;
  try {
    const filesystem =
      new FileSystemAccessArchiveAdapter(handle);
    const bytes =
      await filesystem.readAllBytes(
        CANONICAL_ARCHIVE_INDEX_PATH,
        { maxBytes: 64 * 1024 * 1024 },
      );
    worker = createBundledArchiveIndexWorker(
      __ctx.windowValue,
    );
    const inspected =
      await worker.client.inspect(bytes);
    if (
      !inspected.validation.valid ||
      inspected.state === null ||
      inspected.state === undefined
    ) {
      return null;
    }
    return inspected.state.archiveUuid;
  } catch {
    return null;
  } finally {
    worker?.dispose();
  }
}

function presentArchiveReconnectState(
  __ctx: EntryPointArchiveOutputsContext,
): void {
  const state = __ctx.archiveReconnectState;
  const record = __ctx.archiveReconnectRecord;
  const manager = __ctx.manager;
  manager.host.dataset.cbmArchiveReconnect = state;
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    return;
  }
  const operationActive =
    __ctx.running ||
    __ctx.archiveAttachmentPromise !== null;
  const badge = shadow.querySelector<HTMLElement>(
    "[data-cbm-destination-state]",
  );
  if (badge !== null) {
    if (state === "prompt" || state === "ready") {
      badge.textContent = "Reconnect needed";
    } else if (state === "verifying") {
      badge.textContent = "Checking folder…";
    } else if (state === "mismatch") {
      badge.textContent = "Different archive";
    } else if (state === "unavailable") {
      badge.textContent = "Folder unavailable";
    } else if (state === "denied") {
      badge.textContent = "Access blocked";
    } else if (state === "none" && __ctx.runtime === null) {
      badge.textContent =
        __ctx.localQaArea === null
          ? "Not attached"
          : "Local QA archive ready to connect";
    } else if (state === "none" && __ctx.runtime !== null) {
      badge.textContent =
        __ctx.localQaArea === null
          ? "Attached"
          : "Local QA archive connected";
    }
  }
  const settings =
    shadow.querySelector<HTMLElement>(
      "[data-cbm-settings-archive-state]",
    );
  if (settings !== null) {
    if (state === "prompt" && record !== null) {
      settings.textContent =
        `Last used: “${record.folderName}” (archive ${formatShortDisplayId(record.archiveUuid)}). Reconnect to allow access again.`;
    } else if (state === "ready" && record !== null) {
      settings.textContent =
        `Last used: “${record.folderName}” (archive ${formatShortDisplayId(record.archiveUuid)}). Access is still allowed. Reconnect to check and attach it.`;
    } else if (state === "verifying" && record !== null) {
      settings.textContent =
        `Checking “${record.folderName}”…`;
    } else if (state === "denied" && record !== null) {
      settings.textContent =
        `The browser is blocking access to “${record.folderName}”. Allow it in site settings, or choose the folder again.`;
    } else if (state === "mismatch" && record !== null) {
      settings.textContent =
        `“${record.folderName}” now holds a different archive. Nothing was attached or changed. Choose archive to use it on purpose.`;
    } else if (state === "unavailable" && record !== null) {
      settings.textContent =
        `“${record.folderName}” can’t be found or no longer holds a readable archive. Nothing was attached or changed. Choose archive to pick it again.`;
    } else if (state === "none") {
      if (__ctx.archiveReconnectNotice !== null) {
        settings.textContent = __ctx.archiveReconnectNotice;
      } else if (__ctx.runtime !== null && record !== null) {
        settings.textContent =
          `Attached: “${record.folderName}” · archive ${formatShortDisplayId(record.archiveUuid)}`;
      }
    }
  }
  for (const button of shadow.querySelectorAll<HTMLButtonElement>(
    '[data-cbm-action="reconnect-archive"]',
  )) {
    const visible =
      (state === "prompt" || state === "ready") &&
      !operationActive;
    button.hidden = !visible;
    button.disabled = state === "verifying" || operationActive;
    button.setAttribute(
      "aria-disabled",
      String(button.disabled),
    );
    if (state === "verifying") {
      button.setAttribute("aria-busy", "true");
      button.textContent = "Reconnecting…";
    } else {
      button.removeAttribute("aria-busy");
      button.textContent =
        record === null
          ? "Reconnect archive"
          : `Reconnect “${record.folderName}”`;
    }
  }
  for (const button of shadow.querySelectorAll<HTMLButtonElement>(
    '[data-cbm-action="forget-archive-folder"]',
  )) {
    button.hidden =
      record === null || operationActive;
  }
  for (const hint of shadow.querySelectorAll<HTMLElement>(
    "[data-cbm-forget-hint]",
  )) {
    hint.hidden =
      record === null || operationActive;
  }
}

async function initializeArchiveReconnect(
  __ctx: EntryPointArchiveOutputsContext,
): Promise<void> {
  if (__ctx.localQaArea !== null) {
    __ctx.archiveReconnectState = "none";
    __ctx.refreshWorkflowActionability();
    return;
  }
  __ctx.archiveReconnectState = "checking";
  __ctx.refreshWorkflowActionability();
  const store = resolveRememberedArchiveStore(__ctx);
  if (store === null) {
    __ctx.archiveReconnectCacheAvailable = false;
    __ctx.archiveReconnectState = "none";
    __ctx.archiveReconnectNotice =
      "This browser can’t remember the folder. Choose it again on each visit.";
    __ctx.refreshWorkflowActionability();
    return;
  }
  __ctx.archiveReconnectCache = store;
  __ctx.archiveReconnectCacheAvailable = true;
  const record = await store.readPrimary();
  if (record === null) {
    __ctx.archiveReconnectState = "none";
    __ctx.refreshWorkflowActionability();
    return;
  }
  __ctx.archiveReconnectRecord = record;
  const permission =
    await queryRememberedHandlePermission(
      record.handle,
    );
  __ctx.archiveReconnectState =
    permission === "granted"
      ? "ready"
      : permission === "prompt"
        ? "prompt"
        : permission === "denied"
          ? "denied"
          : "none";
  if (__ctx.archiveReconnectState === "none") {
    __ctx.archiveReconnectRecord = null;
  }
  recordReconnectActivity(
    __ctx,
    "startup-checked",
    record.archiveUuid,
    __ctx.archiveReconnectState,
  );
  __ctx.refreshWorkflowActionability();
}

async function reconnectRememberedArchive(
  __ctx: EntryPointArchiveOutputsContext,
): Promise<void> {
  const record = __ctx.archiveReconnectRecord;
  if (
    record === null ||
    (__ctx.archiveReconnectState !== "prompt" &&
      __ctx.archiveReconnectState !== "ready") ||
    __ctx.running ||
    __ctx.archiveAttachmentPromise !== null
  ) {
    return;
  }
  __ctx.archiveReconnectState = "verifying";
  __ctx.archiveReconnectNotice = null;
  __ctx.refreshWorkflowActionability();
  let permission =
    await queryRememberedHandlePermission(record.handle);
  if (permission === "unavailable") {
    __ctx.archiveReconnectState = "unavailable";
    __ctx.refreshWorkflowActionability();
    return;
  }
  if (permission !== "granted") {
    const permissionHandle =
      record.handle as PermissionCapableArchiveHandle;
    if (typeof permissionHandle.requestPermission !== "function") {
      __ctx.archiveReconnectState = "unavailable";
      __ctx.refreshWorkflowActionability();
      return;
    }
    try {
      permission = await permissionHandle.requestPermission({
        mode: "readwrite",
      });
    } catch (error) {
      permission =
        error instanceof DOMException &&
        error.name === "AbortError"
          ? "prompt"
          : "denied";
    }
  }
  if (permission === "prompt") {
    __ctx.archiveReconnectState = "prompt";
    __ctx.archiveReconnectNotice =
      `Access to “${record.folderName}” was not allowed. Nothing was attached.`;
    workflowStatus(__ctx.manager).textContent =
      __ctx.archiveReconnectNotice;
    recordReconnectActivity(
      __ctx,
      "dismissed",
      record.archiveUuid,
      "prompt",
    );
    __ctx.refreshWorkflowActionability();
    return;
  }
  if (permission === "denied") {
    __ctx.archiveReconnectState = "denied";
    recordReconnectActivity(
      __ctx,
      "denied",
      record.archiveUuid,
      "denied",
    );
    __ctx.refreshWorkflowActionability();
    return;
  }
  if (permission !== "granted") {
    __ctx.archiveReconnectState = "unavailable";
    __ctx.refreshWorkflowActionability();
    return;
  }

  const foundUuid =
    __ctx.inspectArchiveIdentity !== undefined
      ? await __ctx.inspectArchiveIdentity(record.handle)
      : await inspectRememberedArchiveIdentity(
          __ctx,
          record.handle,
        );
  if (foundUuid === null) {
    __ctx.archiveReconnectState = "unavailable";
    recordReconnectActivity(
      __ctx,
      "unavailable",
      record.archiveUuid,
      "unavailable",
    );
    __ctx.refreshWorkflowActionability();
    return;
  }
  if (foundUuid !== record.archiveUuid) {
    __ctx.archiveReconnectState = "mismatch";
    recordReconnectActivity(
      __ctx,
      "mismatch",
      record.archiveUuid,
      "mismatch",
    );
    __ctx.refreshWorkflowActionability();
    return;
  }

  try {
    await __ctx.attachArchiveDestination(
      false,
      false,
      record.handle,
    );
    __ctx.archiveReconnectState = "none";
    __ctx.archiveReconnectNotice = null;
    __ctx.refreshWorkflowActionability();
    const success =
      `Reconnected “${record.folderName}” (archive ${formatShortDisplayId(record.archiveUuid)}). Nothing starts until you choose a backup mode or Resume.`;
    workflowStatus(__ctx.manager).textContent = success;
    const announcer =
      __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-status-announcer]",
      );
    if (announcer !== null && announcer !== undefined) {
      announcer.textContent = success;
    }
    recordReconnectActivity(
      __ctx,
      "attached",
      record.archiveUuid,
      "none",
    );
  } catch (error) {
    __ctx.archiveReconnectState =
      __ctx.runtime === null ? "unavailable" : "none";
    __ctx.archiveReconnectNotice =
      error instanceof Error
        ? error.message
        : "The remembered folder could not be attached.";
    __ctx.refreshWorkflowActionability();
  }
}

async function forgetRememberedArchive(
  __ctx: EntryPointArchiveOutputsContext,
): Promise<void> {
  const record = __ctx.archiveReconnectRecord;
  const store = __ctx.archiveReconnectCache;
  if (store !== null) {
    await store.clearPrimary().catch(() => false);
  }
  __ctx.archiveReconnectRecord = null;
  __ctx.archiveReconnectState = "none";
  __ctx.archiveReconnectNotice = null;
  if (record !== null) {
    recordReconnectActivity(
      __ctx,
      "forgotten",
      record.archiveUuid,
      "none",
    );
  }
  __ctx.refreshWorkflowActionability();
}

export function createArchiveOutputs(__ctx: EntryPointArchiveOutputsContext) {
    return {
      indexBytesValidForRuntime: ((...args: any[]): any => (indexBytesValidForRuntime as any)(__ctx, ...args)) as (activeRuntime: ProductionArchiveRuntime, bytes: Uint8Array<ArrayBufferLike>) => Promise<boolean>,
      diskIndexValidForRuntime: ((...args: any[]): any => (diskIndexValidForRuntime as any)(__ctx, ...args)) as (activeRuntime: ProductionArchiveRuntime) => Promise<boolean>,
      validReplacementCandidateExists: ((...args: any[]): any => (validReplacementCandidateExists as any)(__ctx, ...args)) as (activeRuntime: ProductionArchiveRuntime) => Promise<boolean>,
      markArchiveViewsUnverified: ((...args: any[]): any => (markArchiveViewsUnverified as any)(__ctx, ...args)) as (reason: string) => void,
      applyIndexBlockedViews: ((...args: any[]): any => (applyIndexBlockedViews as any)(__ctx, ...args)) as () => void,
      clearPendingRunState: ((...args: any[]): any => (clearPendingRunState as any)(__ctx, ...args)) as () => void,
      handleArchiveRefreshFailure: ((...args: any[]): any => (handleArchiveRefreshFailure as any)(__ctx, ...args)) as (error: unknown) => Promise<void>,
      closeIndexRunsWithTerminalForensicHistory: ((...args: any[]): any => (closeIndexRunsWithTerminalForensicHistory as any)(__ctx, ...args)) as (activeRuntime: ProductionArchiveRuntime) => Promise<TerminalForensicSettlementReport>,
      refreshArchiveVisibility: ((...args: any[]): any => (refreshArchiveVisibility as any)(__ctx, ...args)) as () => Promise<void>,
      generateOptionalDerivedOutputs: ((...args: any[]): any => (generateOptionalDerivedOutputs as any)(__ctx, ...args)) as (derivedMode?: "all" | "reader" | "automatic-reader") => Promise<void>,
      refreshOutputsFromArchive: ((...args: any[]): any => (refreshOutputsFromArchive as any)(__ctx, ...args)) as () => Promise<void>,
      attachArchiveDestination: ((...args: any[]): any => (attachArchiveDestination as any)(__ctx, ...args)) as (replaceExisting: boolean, allowFilesystemRecovery?: boolean, rootHandleOverride?: ArchiveDirectoryHandleLike) => Promise<ProductionArchiveRuntime>,
      revalidateAttachedIndex: ((...args: any[]): any => (revalidateAttachedIndex as any)(__ctx, ...args)) as () => Promise<void>,
      ensureRuntime: ((...args: any[]): any => (ensureRuntime as any)(__ctx, ...args)) as () => Promise<ProductionArchiveRuntime>,
      renderArchiveVerification: ((...args: any[]): any => (renderArchiveVerification as any)(__ctx, ...args)) as (lines: readonly string[]) => void,
      renderDashboard: ((...args: any[]): any => (renderDashboard as any)(__ctx, ...args)) as (lines: readonly string[]) => void,
      verifyAttachedArchive: ((...args: any[]): any => (verifyAttachedArchive as any)(__ctx, ...args)) as () => Promise<void>,
      performArchiveVerification: ((...args: any[]): any => (performArchiveVerification as any)(__ctx, ...args)) as (activeRuntime: ProductionArchiveRuntime) => Promise<void>,
      initializeArchiveReconnect: ((...args: any[]): any => (initializeArchiveReconnect as any)(__ctx, ...args)) as () => Promise<void>,
      reconnectRememberedArchive: ((...args: any[]): any => (reconnectRememberedArchive as any)(__ctx, ...args)) as () => Promise<void>,
      forgetRememberedArchive: ((...args: any[]): any => (forgetRememberedArchive as any)(__ctx, ...args)) as () => Promise<void>,
      presentArchiveReconnectState: ((...args: any[]): any => (presentArchiveReconnectState as any)(__ctx, ...args)) as () => void,
    };
  }
