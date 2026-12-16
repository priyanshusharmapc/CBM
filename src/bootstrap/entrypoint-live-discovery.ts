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

const SCAN_STALL_GRACE_MS = 150_000;

interface ActiveOperationClaim {
  readonly id: number;
}

export interface EntryPointLiveDiscoveryContext {
  acquisitionClient: ChatGptLiveClient | null;
  activeRunStop: (() => void) | null;
  applyResolvedInventory: (nextInventory: ReconciledArchiveInventory, requestedConversationIds: readonly string[], metadata?: readonly ConversationSelectionMetadata[], origin?: "live-scan" | undefined) => readonly string[];
  beginActiveOperation: () => void;
  dashboardAttention: string | null;
  destroyed: boolean;
  endActiveOperation: () => void;
  inventory: ReconciledArchiveInventory;
  inventoryTransportRetryOptions: (label: "scan" | "run", aborted: () => boolean, onProgress: () => void) => Readonly<{ isTransportFailure: (value: unknown) => boolean; aborted: () => boolean; waitForOnline: () => Promise<boolean>; delay: () => Promise<void>; onRetry: (attempt: number, error: unknown) => void; }>;
  liveInventoryConversationIds: ReadonlySet<string> | null;
  manager: OperationalManagerController;
  now: () => string;
  refreshWorkflowActionability: (projection?: SelectionUiProjection) => void;
  refuseScanWhileOperationActive: () => void;
  replaceIdleRequestScheduler: () => void;
  requestScheduler: CentralRequestScheduler;
  running: boolean;
  runtime: ProductionArchiveRuntime | null;
  runtimeSettings: RuntimeSettings | null;
  selection: SelectionImportUiController;
  settingsPanel: SettingsPanelController;
  windowValue: Window;
}

function applyResolvedInventory(__ctx: EntryPointLiveDiscoveryContext, nextInventory:
      ReconciledArchiveInventory, requestedConversationIds:
      readonly string[], metadata:
      readonly ConversationSelectionMetadata[] =
      Object.freeze([]), origin?: "live-scan"
  ): readonly string[] {
    const preserved =
      reconcileConversationSelectionForInventory(
        nextInventory,
        requestedConversationIds,
      );
    __ctx.inventory = nextInventory;
    __ctx.selection.setInventory(
      nextInventory,
      metadata,
      ...(origin === undefined ? [] : [origin] as const),
    );
    if (preserved.length > 0) {
      __ctx.selection.setState(
        Object.freeze({
          ...__ctx.selection.getState(),
          selectedConversationIds:
            preserved,
        }),
      );
    }
    return preserved;
  }

function inventoryTransportRetryOptions(__ctx: EntryPointLiveDiscoveryContext, label: "scan" | "run", aborted: () => boolean, onProgress: () => void
  ) {
    const connectivity =
      createWindowConnectivityPort(
        __ctx.windowValue,
        60_000,
      );
    return Object.freeze({
      isTransportFailure:
        isTransientTransportFailure,
      aborted,
      waitForOnline: () =>
        connectivity.waitForOnline(
          undefined,
          connectivity.maxWaitMs,
        ),
      delay: () =>
        new Promise<void>((resolve) => {
          __ctx.windowValue.setTimeout(resolve, 5_000);
        }),
      onRetry: (attempt: number, error: unknown) => {
        onProgress();
        recordOperationalActivity({
          category: "api",
          eventType:
            "retry.inventory-network-retry",
          severity: "warn",
          message:
            (label === "scan"
              ? "Signed-in scan"
              : "Run source resolution") +
            " lost the network connection (Failed to fetch); waiting for connectivity, then retrying the inventory listing once.",
          data: Object.freeze({
            attempt,
            errorName:
              error instanceof Error
                ? error.name
                : "UnknownError",
          }),
        });
        workflowStatus(__ctx.manager).textContent =
          "Network connection to ChatGPT lost; waiting for connectivity, then retrying the inventory listing automatically…";
      },
    });
  }

function refuseScanWhileOperationActive(__ctx: EntryPointLiveDiscoveryContext): void {
    if (__ctx.manager.host.dataset.cbmActiveOperation === "scan") {
      return;
    }
    setTextSlots(
      __ctx.manager,
      "[data-cbm-scan-state]",
      "Scan not started: another archive operation is already in progress. No ChatGPT request was made.",
    );
  }

async function scanLiveInventory(__ctx: EntryPointLiveDiscoveryContext): Promise<void> {
    if (__ctx.destroyed) {
      return;
    }
    if (__ctx.running) {
      __ctx.refuseScanWhileOperationActive();
      return;
    }
    await __ctx.settingsPanel.ready;
    if (__ctx.destroyed) {
      return;
    }
    if (__ctx.running) {
      __ctx.refuseScanWhileOperationActive();
      return;
    }
    __ctx.beginActiveOperation();
    const scanAbortController =
      new AbortController();
    __ctx.activeRunStop = () => {
      if (scanAbortController.signal.aborted) {
        return;
      }
      scanAbortController.abort(
        new Error("inventory scan stopped by operator"),
      );
      __ctx.requestScheduler.dispose();
      workflowStatus(__ctx.manager).textContent =
        "Stopping the inventory scan safely.";
      __ctx.manager.host.dataset.cbmScanStop =
        "requested";
    };
    setWorkflowBusy(
      __ctx.manager,
      true,
      __ctx.requestScheduler.isAcquisitionPaused(),
    );
    setActiveOperation(__ctx.manager, { kind: "scan" });
    __ctx.refreshWorkflowActionability();
    recordOperationalActivity({
      category: "ui",
      eventType:
        "scan.user-requested",
      message:
        "Signed-in inventory scan requested by the user.",
    });
    setTextSlots(
      __ctx.manager,
      "[data-cbm-scan-state]",
      "Scanning…",
    );
    workflowStatus(__ctx.manager).textContent =
      "Scanning the signed-in ChatGPT account for conversations and Projects.";
    __ctx.manager.setWorkflowStage("scan");
    let scanTicker: number | null = null;
    let scanStopWatch: (() => void) | null = null;
    let scanStallError = null as Error | null;
    let scanUnsubscribe: (() => void) | null = null;
    try {
      const activeSettings =
        __ctx.runtimeSettings ??
        __ctx.settingsPanel.runtimeSettings();
      const permission =
        createLiveChatGptRemoteRequestPermission({
          runId:
            "scan-" +
            Date.now().toString(36),
          origin: "foreground-user",
        });
      const client = new ChatGptLiveClient({
        scheduler: __ctx.requestScheduler,
        permission,
        fetchImpl:
          __ctx.windowValue.fetch.bind(__ctx.windowValue),
        retryPolicy:
          retryPolicyFromSettings(
            activeSettings,
          ),
        signal:
          scanAbortController.signal,
      });
      // Round 5 (R9): the scan never waits silently. A 1 s ticker surfaces
      // HTTP 429 / Retry-After cooldowns from the client's transport lane,
      // and a stall watchdog aborts the scan with a clear, retryable error
      // when no inventory progress arrives within the inventory timeout plus
      // the bounded 429 cooldown and late-retry delay.
      const scanStallLimitMs =
        activeSettings.acquisition.inventoryTimeoutMs +
        SCAN_STALL_GRACE_MS;
      const scanWatch = createInventoryWatch({
        lane: client,
        stallLimitMs: scanStallLimitMs,
        initialPhase: "Scanning",
        stopHint: "Stop cancels the scan.",
        isPaused: () => __ctx.requestScheduler.isAcquisitionPaused(),
        stallAdvice:
          "The scan was stopped; wait a few minutes and choose Scan again.",
        setInterval: (fn, ms) => __ctx.windowValue.setInterval(fn, ms),
        clearInterval: (h) => __ctx.windowValue.clearInterval(h as number),
        onStatus: (status) => {
          if (status.rateLimited) {
            __ctx.manager.host.dataset.cbmScanRateLimited = "true";
          } else {
            delete __ctx.manager.host.dataset.cbmScanRateLimited;
          }
          setProgressStatus(__ctx.manager, {
            text: status.text,
            phase: status.phase,
            discovered: status.discovered,
            rateLimited: status.rateLimited,
          });
        },
        onStall: (error) => {
          scanStallError = error;
          scanAbortController.abort(error);
          __ctx.requestScheduler.dispose();
        },
      });
      scanTicker = 0;
      scanStopWatch = () => scanWatch.stop();
      // Successful provider responses (e.g. each inventory page) also count
      // as progress; repeated 429s do not.
      scanUnsubscribe = subscribeOperationalActivity((event) => {
        if (event.eventType !== "api.response-received") return;
        const status = (event.data as { readonly status?: unknown } | undefined)?.status;
        if (typeof status === "number" && status >= 200 && status < 300) {
          scanWatch.responseProgress();
        }
      });
      const remoteInventory =
        await retryInventoryOnTransportFailure(
          () =>
            client.inventory(
              activeSettings.acquisition
                .scanScopes,
              (phase, discovered) => {
                scanWatch.progress(phase, discovered);
                delete __ctx.manager.host.dataset.cbmScanRateLimited;
                setTextSlots(
                  __ctx.manager,
                  "[data-cbm-scan-state]",
                  phase,
                );
                setProgressStatus(__ctx.manager, {
                  text:
                    phase +
                    " · discovered " +
                    String(discovered),
                  phase,
                  discovered,
                  rateLimited: false,
                });
              },
            ),
          __ctx.inventoryTransportRetryOptions(
            "scan",
            () => scanAbortController.signal.aborted,
            () => scanWatch.responseProgress(),
          ),
        );
      const liveInventory =
        await buildProductionLiveInventory(
          remoteInventory,
        );
      __ctx.inventory = liveInventory;
      __ctx.liveInventoryConversationIds =
        new Set(
          liveInventory.conversations.map(
            (record) =>
              String(record.identity.id),
          ),
        );
      const liveMetadata =
        liveInventorySelectionMetadata(
          remoteInventory,
        );
      __ctx.selection.setInventory(
        liveInventory,
        liveMetadata,
        "live-scan",
      );
      const count =
        liveInventory.conversations.length;
      const dateMetadataUnavailableCount =
        liveMetadata.filter(
          (item) =>
            item.observedAt ===
            null,
        ).length;
      recordOperationalActivity({
        category: "acquisition",
        eventType:
          "scan.inventory-complete",
        severity:
          dateMetadataUnavailableCount >
          0
            ? "warn"
            : "info",
        message:
          dateMetadataUnavailableCount >
          0
            ? `Signed-in inventory scan completed, but ${String(dateMetadataUnavailableCount)} of ${String(count)} provider row(s) did not include a usable update/create timestamp; those rows show "date unavailable" and cannot be date-filtered.`
            : "Signed-in inventory scan completed with usable date metadata for every visible conversation.",
        data: Object.freeze({
          conversationCount:
            count,
          projectCount:
            remoteInventory.projects.length,
          generalCount:
            remoteInventory.general.length,
          archivedCount:
            remoteInventory.archived.length,
          starredCount:
            remoteInventory.starred.length,
          dateMetadataUnavailableCount,
        }),
      });
      setTextSlots(
        __ctx.manager,
        "[data-cbm-scan-state]",
        `${String(count)} found`,
      );
      __ctx.dashboardAttention = null;
      __ctx.manager.host.dataset.cbmLiveSession =
        "inventory-ready";
      workflowStatus(__ctx.manager).textContent =
        formatScanScopeSummary({
          conversations: count,
          general: remoteInventory.general.length,
          projects: remoteInventory.projects.length,
          projectConversations: Array.from(
            remoteInventory.projectConversations.values(),
          ).reduce((total, items) => total + items.length, 0),
          starred: remoteInventory.starred.length,
          archived: remoteInventory.archived.length,
          dateUnavailable: dateMetadataUnavailableCount,
        });
      __ctx.manager.setWorkflowStage("select");
      __ctx.manager.activateTab("selection");
    } catch (error) {
      if (scanStallError !== null) {
        recordOperationalActivity({
          category: "error",
          eventType: "scan.inventory-stalled",
          severity: "error",
          message: scanStallError.message,
        });
        setTextSlots(__ctx.manager, "[data-cbm-scan-state]", "Scan timed out");
        __ctx.manager.host.dataset.cbmLiveSession = "scan-error";
        workflowStatus(__ctx.manager).textContent =
          "Signed-in scan failed: " + scanStallError.message;
        return;
      }
      if (scanAbortController.signal.aborted) {
        setTextSlots(
          __ctx.manager,
          "[data-cbm-scan-state]",
          "Scan cancelled",
        );
        __ctx.manager.host.dataset.cbmLiveSession =
          "scan-cancelled";
        workflowStatus(__ctx.manager).textContent =
          "Inventory scan cancelled by the operator; selection remains incomplete.";
        return;
      }
      // The signed-in inventory is no longer known to be available.
      __ctx.liveInventoryConversationIds = null;
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      recordOperationalActivity({
        category: "error",
        eventType:
          "scan.inventory-failed",
        severity: "error",
        message:
          "Signed-in inventory scan failed.",
        data: Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            message,
          liveClientCode:
            error instanceof ChatGptLiveClientError
              ? error.code
              : null,
          httpStatus:
            error instanceof ChatGptLiveClientError
              ? error.status
              : null,
        }),
      });
      setTextSlots(
        __ctx.manager,
        "[data-cbm-scan-state]",
        "Scan failed",
      );
      __ctx.manager.host.dataset.cbmLiveSession =
        error instanceof ChatGptLiveClientError &&
        error.code === "AUTH_REQUIRED"
          ? "auth-required"
          : "scan-error";
      const rateLimited =
        error instanceof ChatGptLiveClientError &&
        error.status === 429;
      if (isTransientTransportFailure(error)) {
        __ctx.manager.host.dataset.cbmLiveSession =
          "scan-network-error";
        workflowStatus(__ctx.manager).textContent =
          "Signed-in scan failed: the network connection to ChatGPT was lost (" +
          message +
          ") and the automatic retry after reconnecting also failed. Nothing was changed; check the connection and choose Scan again.";
        return;
      }
      workflowStatus(__ctx.manager).textContent =
        `Signed-in scan failed: ${message}` +
        (rateLimited
          ? " ChatGPT is rate-limiting requests (HTTP 429" +
            (error.retryAfter === null ? "" : ", Retry-After " + error.retryAfter) +
            "); wait a few minutes, then choose Scan again."
          : "");
    } finally {
      if (scanTicker !== null) {
        scanStopWatch?.();
      }
      scanUnsubscribe?.();
      delete __ctx.manager.host.dataset.cbmScanRateLimited;
      __ctx.endActiveOperation();
      __ctx.activeRunStop = null;
      if (
        scanAbortController.signal.aborted ||
        __ctx.requestScheduler.isAcquisitionPaused()
      ) {
        __ctx.replaceIdleRequestScheduler();
      }
      if (!__ctx.destroyed) {
        setWorkflowBusy(
          __ctx.manager,
          false,
          __ctx.requestScheduler.isAcquisitionPaused(),
        );
        __ctx.refreshWorkflowActionability();
      }
    }
  }

async function resolveLiveFirstSource(__ctx: EntryPointLiveDiscoveryContext, mode: ArchiveWorkflowMode, id: string, requestedConversationIds:
      readonly string[], requestedProjectIds:
      readonly string[], requestedAttachmentIds:
      readonly string[], requestedProjectSourceIds:
      readonly string[], activeSettings:
      RuntimeSettings, localProcessingPool:
      LocalProcessingPool, fallbackSource:
      PreparedImportSource | null, resumeAuthorization:
      ManualResumeAuthorization | null = null, runSignal:
      AbortSignal | undefined = undefined, prepareTick:
      | ((status: {
          readonly text: string;
          readonly rateLimited: boolean;
        }) => void)
      | null = null
  ): Promise<{
    readonly source:
      PreparedImportSource | null;
    readonly progressiveLiveSource:
      ProgressiveProductionLiveSource | null;
    readonly sourceRef: string | null;
    readonly inventory:
      ReconciledArchiveInventory;
    readonly sourceMode:
      "live" | "prepared-fallback" | "recovery";
    readonly selectedConversationIds:
      readonly string[];
    readonly selectedAttachmentIds:
      readonly string[];
    readonly selectedProjectSourceIds:
      readonly string[];
    readonly persistedProjectSources:
      readonly PersistedProductionProjectSource[];
    readonly unavailableProjectSources?:
      readonly ProductionProjectSourceUnavailable[];
  }> {
    if (mode === "recovery") {
      if (__ctx.runtime === null) {
        throw new Error(
          "Recovery requires an attached canonical local archive.",
        );
      }
      const hierarchy =
        await __ctx.runtime.worker.client
          .hierarchy();
      const localConversationIds =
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
      const localConversationIdSet =
        new Set(localConversationIds);
      const selectedConversationIds =
        requestedConversationIds.length ===
          0
          ? localConversationIds
          : Object.freeze([
              ...requestedConversationIds,
            ]);
      for (
        const conversationId of
          selectedConversationIds
      ) {
        if (
          !localConversationIdSet.has(
            conversationId,
          )
        ) {
          throw new Error(
            "Recovery conversation is no longer indexed in the attached archive: " +
              conversationId,
          );
        }
      }
      return Object.freeze({
        source: null,
        progressiveLiveSource: null,
        sourceRef: null,
        inventory: __ctx.inventory,
        sourceMode: "recovery" as const,
        selectedConversationIds,
        selectedAttachmentIds:
          Object.freeze([] as string[]),
        selectedProjectSourceIds:
          Object.freeze([] as string[]),
        persistedProjectSources:
          Object.freeze(
            [] as PersistedProductionProjectSource[],
          ),
      });
    }
  
    const permission =
      createLiveChatGptRemoteRequestPermission({
        runId: id,
        origin: "foreground-user",
      });
    // Linked to the run signal; additionally aborted by the round-7
    // source-resolution stall watchdog.
    const resolveAbort =
      new AbortController();
    if (runSignal?.aborted === true) {
      resolveAbort.abort(runSignal.reason);
    } else {
      runSignal?.addEventListener(
        "abort",
        () => resolveAbort.abort(runSignal.reason),
        { once: true },
      );
    }
    const client =
      new ChatGptLiveClient({
        scheduler:
          __ctx.requestScheduler,
        permission,
        ...(resumeAuthorization === null
          ? {}
          : {
              resume: {
                runId: id,
                authorization:
                  resumeAuthorization,
              },
            }),
        fetchImpl:
          __ctx.windowValue.fetch.bind(
            __ctx.windowValue,
          ),
        localProcessingPool,
        retryPolicy:
          retryPolicyFromSettings(
            activeSettings,
          ),
        signal:
          resolveAbort.signal,
      });
    __ctx.acquisitionClient = client;
  
    let liveInventoryReady = false;
    try {
      workflowStatus(
        __ctx.manager,
      ).textContent =
        mode === "current-thread"
          ? "Reading the currently open conversation from the signed-in ChatGPT session."
          : "Scanning the signed-in ChatGPT account for current conversations and Projects.";
  
      if (
        mode ===
        "current-thread"
      ) {
        // The target is the conversation the operator reviewed, persisted in
        // the run scope before any provider request (fresh run) or read back
        // from that durable scope (Resume). It is never re-read from the page
        // route here, and never taken from the Select-tab selection.
        const conversationId =
          currentThreadTargetFromRequest(
            requestedConversationIds,
          );
        const liveSource =
          await prepareProductionLiveSource({
            client,
            inventory: null,
            knownProjectContexts: new Map([
              [
                conversationId,
                currentThreadProjectContext({
                  conversationId,
                  inventoryRecords:
                    __ctx.inventory.conversations,
                  route: currentChatRoute(
                    __ctx.windowValue.location,
                  ),
                }),
              ],
            ]),
            conversationIds: [
              conversationId,
            ],
            ...(activeSettings.processing
              .attachmentsInheritParent
              ? {}
              : {
                  selectedAttachmentIds:
                    requestedAttachmentIds,
                }),
            retryPolicy:
              retryPolicyFromSettings(
                activeSettings,
              ),
            signal:
              runSignal,
          });
        liveInventoryReady = true;
        const liveInventory =
          await buildLiveInventoryFromPreparedSource(
            liveSource,
          );
        // Current Thread is a one-conversation run. Its inventory stays local
        // to the run so the operator's Select-tab inventory and selection
        // carry unchanged into the next Full Export or Incremental Sync.
        const selectedIds =
          reconcileConversationSelectionForInventory(
            liveInventory,
            [conversationId],
          );
        const effectiveSelection =
          resolveProductionSelection({
            inventory:
              liveInventory,
            runtime:
              activeSettings,
            selectedConversationIds: [
              conversationId,
            ],
            selectedProjectIds:
              requestedProjectIds,
            explicitlySelectedAttachmentIds:
              requestedAttachmentIds,
            explicitlySelectedProjectSourceIds:
              requestedProjectSourceIds,
          });
        return Object.freeze({
          source: liveSource,
          progressiveLiveSource: null,
          sourceRef:
            liveSource.result.sourceRef,
          inventory:
            liveInventory,
          sourceMode: "live" as const,
          selectedConversationIds:
            selectedIds,
          selectedAttachmentIds:
            effectiveSelection
              .attachmentIds,
          selectedProjectSourceIds:
            Object.freeze(
              [] as string[],
            ),
          persistedProjectSources:
            Object.freeze(
              [] as PersistedProductionProjectSource[],
            ),
        });
      }
  
      // Round 7: Full Export / Incremental Sync source resolution gets the
      // same HTTP 429 status, ticking elapsed time, stall watchdog and
      // one network retry as Scan.
      let resolveStall: Error | null = null;
      const resolveWatch = createInventoryWatch({
        lane: client,
        stallLimitMs:
          activeSettings.acquisition.inventoryTimeoutMs +
          SCAN_STALL_GRACE_MS,
        initialPhase: "Resolving signed-in source",
        stopHint: "Stop cancels the run.",
        isPaused: () => __ctx.requestScheduler.isAcquisitionPaused(),
        stallAdvice:
          "The run stopped before changing the archive; wait a few minutes and start it again.",
        setInterval: (fn, ms) => __ctx.windowValue.setInterval(fn, ms),
        clearInterval: (h) => __ctx.windowValue.clearInterval(h as number),
        onStatus: (status) => {
          setProgressStatus(__ctx.manager, {
            text: status.text,
            phase: status.phase,
            discovered: status.discovered,
            rateLimited: status.rateLimited,
          });
          prepareTick?.(status);
        },
        onStall: (error) => {
          resolveStall = error;
          resolveAbort.abort(error);
        },
      });
      const resolveUnsubscribe = subscribeOperationalActivity((event) => {
        if (event.eventType !== "api.response-received") return;
        const status = (event.data as { readonly status?: unknown } | undefined)?.status;
        if (typeof status === "number" && status >= 200 && status < 300) {
          resolveWatch.responseProgress();
        }
      });
      let remoteInventory: Awaited<ReturnType<typeof client.inventory>>;
      try {
        remoteInventory =
          await retryInventoryOnTransportFailure(
            () =>
              client.inventory(
                activeSettings.acquisition
                  .scanScopes,
                (phase, discovered) => {
                  resolveWatch.progress(phase, discovered);
                  setTextSlots(
                    __ctx.manager,
                    "[data-cbm-scan-state]",
                    phase,
                  );
                  setProgressStatus(__ctx.manager, {
                    text:
                      phase +
                      " · discovered " +
                      String(discovered),
                    phase,
                    discovered,
                    rateLimited: false,
                  });
                },
              ),
            __ctx.inventoryTransportRetryOptions(
              "run",
              () => resolveAbort.signal.aborted,
              () => resolveWatch.responseProgress(),
            ),
          );
      } catch (error) {
        if (resolveStall !== null) {
          recordOperationalActivity({
            category: "error",
            eventType: "run.source-resolution-stalled",
            severity: "error",
            message: (resolveStall as Error).message,
          });
          throw resolveStall;
        }
        throw error;
      } finally {
        resolveWatch.stop();
        resolveUnsubscribe();
      }
      liveInventoryReady = true;
      const liveInventory =
        await buildProductionLiveInventory(
          remoteInventory,
        );
      __ctx.liveInventoryConversationIds =
        new Set(
          liveInventory.conversations.map(
            (record) =>
              String(record.identity.id),
          ),
        );
      const selectedIds =
        __ctx.applyResolvedInventory(
          liveInventory,
          requestedConversationIds,
          liveInventorySelectionMetadata(
            remoteInventory,
          ),
          "live-scan",
        );
      const allIds =
        liveInventory.conversations.map(
          (record) =>
            String(
              record.identity.id,
            ),
        );
      const requestedIds =
        selectedIds.length === 0
          ? allIds
          : selectedIds;
      const effectiveSelection =
        resolveProductionSelection({
          inventory:
            liveInventory,
          runtime:
            activeSettings,
          selectedConversationIds:
            requestedIds,
          selectedProjectIds:
            requestedProjectIds,
          explicitlySelectedAttachmentIds:
            requestedAttachmentIds,
          explicitlySelectedProjectSourceIds:
            requestedProjectSourceIds,
          fullAccountExport:
            mode === "full-export" &&
            selectedIds.length === 0 &&
            requestedProjectIds.length === 0 &&
            requestedAttachmentIds.length === 0 &&
            requestedProjectSourceIds.length === 0,
        });
      // U6-1: source resolution is finished. Replace the inventory-phase
      // "complete · discovered N" status with the truthful run phase and put the
      // Dashboard scan pill back to "N found". Presentation only.
      setTextSlots(
        __ctx.manager,
        "[data-cbm-scan-state]",
        String(liveInventory.conversations.length) + " found",
      );
      workflowStatus(__ctx.manager).textContent =
        "Backing up " +
        String(requestedIds.length) +
        (requestedIds.length === 1 ? " conversation" : " conversations") +
        " \u00b7 " +
        (RUN_MODE_LABELS[mode] ?? mode) +
        ". Acquisition is under way.";
      const progressiveLiveSource =
        createProgressiveProductionLiveSource({
          client,
          inventory:
            remoteInventory,
          conversationIds:
            requestedIds,
          ...(activeSettings.processing
            .attachmentsInheritParent
            ? {}
            : {
                selectedAttachmentIds:
                  requestedAttachmentIds,
              }),
          retryPolicy:
            retryPolicyFromSettings(
              activeSettings,
            ),
          signal:
            runSignal,
          connectivity:
            createWindowConnectivityPort(
              __ctx.windowValue,
            ),
        });
      let persistedProjectSources:
        readonly PersistedProductionProjectSource[] =
        Object.freeze([]);
      const unavailableProjectSources:
        ProductionProjectSourceUnavailable[] = [];
      if (
        effectiveSelection
          .projectSourceIds.length >
        0
      ) {
        if (__ctx.runtime === null) {
          throw new Error(
            "Project Source acquisition requires an attached canonical local archive.",
          );
        }
        persistedProjectSources =
          await persistSelectedProductionProjectSources({
            client,
            inventory:
              remoteInventory,
            runtime: __ctx.runtime,
            selectedProjectSourceIds:
              effectiveSelection
                .projectSourceIds,
            runId: id,
            observedAt: __ctx.now(),
            maxBytes:
              MAX_PRODUCTION_PROJECT_SOURCE_BYTES,
            onSourceUnavailable: (failure) => {
              unavailableProjectSources.push(failure);
              recordOperationalActivity({
                category: "error",
                eventType:
                  "project-source.unavailable",
                severity: "warn",
                message:
                  "The provider refused one Project Source; it was skipped and the run continues.",
                data: Object.freeze({
                  runId: id,
                  sourceId: failure.sourceId,
                  projectId: failure.projectId,
                  status: failure.status,
                  code: failure.code,
                }),
              });
            },
          });
      }
      if (__ctx.runtime !== null) {
        // BUG-R9-01: archive the custom instructions of every project with
        // a conversation in this run's scope.
        const scopeIds = new Set(requestedIds);
        const instructionProjects =
          remoteInventory.projects.filter(
            (project) =>
              (project.instructions ?? null) !== null &&
              (remoteInventory.projectConversations
                .get(project.id) ?? [])
                .some((summary) =>
                  scopeIds.has(summary.id),
                ),
          );
        if (instructionProjects.length > 0) {
          try {
            const written =
              await persistProductionProjectInstructions({
                runtime: __ctx.runtime,
                projects: instructionProjects,
              });
            recordOperationalActivity({
              category: "run",
              eventType:
                "project-instructions.persisted",
              message:
                "Project custom instructions were archived as Project Instructions.md.",
              data: Object.freeze({
                runId: id,
                projects: Object.freeze(
                  written.map((item) =>
                    Object.freeze({
                      projectId: item.projectId,
                      state: item.state,
                    }),
                  ),
                ),
              }),
            });
          } catch (error) {
            recordOperationalActivity({
              category: "error",
              eventType:
                "project-instructions.failed",
              severity: "warn",
              message:
                "Project custom instructions could not be archived; the run continues.",
              data: Object.freeze({
                runId: id,
                error:
                  error instanceof Error
                    ? error.message
                    : String(error),
              }),
            });
          }
        }
      }
      return Object.freeze({
        source: null,
        progressiveLiveSource,
        sourceRef:
          progressiveLiveSource
            .sourceRef,
        inventory:
          liveInventory,
        sourceMode: "live" as const,
        selectedConversationIds:
          selectedIds,
        selectedAttachmentIds:
          effectiveSelection
            .attachmentIds,
        selectedProjectSourceIds:
          effectiveSelection
            .projectSourceIds,
        persistedProjectSources,
        unavailableProjectSources:
          Object.freeze([
            ...unavailableProjectSources,
          ]),
      });
    } catch (error) {
      if (
        liveInventoryReady ||
        fallbackSource === null ||
        error instanceof SelectionImportUiError
      ) {
        if (
          error instanceof SelectionImportUiError
        ) {
          throw new Error(
            "The signed-in scan succeeded, but the selection is not in that inventory. The prepared import was not substituted: an official export is a fallback source used only when signed-in acquisition is unavailable, so conversations that exist only in the import cannot be archived while you are signed in (deselect them, or run while signed out to use the import). " +
              error.message,
          );
        }
        throw error;
      }
      __ctx.liveInventoryConversationIds = null;
      const fallbackInventory =
        await buildProductionImportInventory(
          fallbackSource.result,
        );
      const fallbackRequestedIds =
        mode === "current-thread"
          ? ([
              currentThreadTargetFromRequest(
                requestedConversationIds,
              ),
            ] as const)
          : requestedConversationIds;
      const selectedIds =
        mode === "current-thread"
          ? reconcileConversationSelectionForInventory(
              fallbackInventory,
              fallbackRequestedIds,
            )
          : __ctx.applyResolvedInventory(
              fallbackInventory,
              fallbackRequestedIds,
              preparedSourceSelectionMetadata(
                fallbackSource,
              ),
            );
      const fallbackAllIds =
        fallbackInventory.conversations.map(
          (record) =>
            String(
              record.identity.id,
            ),
        );
      const fallbackEffectiveConversationIds =
        selectedIds.length === 0
          ? fallbackAllIds
          : selectedIds;
      const fallbackEffectiveSelection =
        resolveProductionSelection({
          inventory:
            fallbackInventory,
          runtime:
            activeSettings,
          selectedConversationIds:
            fallbackEffectiveConversationIds,
          selectedProjectIds:
            requestedProjectIds,
          explicitlySelectedAttachmentIds:
            requestedAttachmentIds,
          explicitlySelectedProjectSourceIds:
            requestedProjectSourceIds,
        });
      if (
        fallbackEffectiveSelection
          .projectSourceIds.length >
        0
      ) {
        throw new Error(
          "The prepared import fallback cannot satisfy the selected Project Source scope. Retry signed-in acquisition or clear the Project Source selection.",
        );
      }
      const filteredFallbackSource =
        filterPreparedImportSourceAttachments(
          fallbackSource,
          fallbackEffectiveSelection
            .attachmentIds,
        );
      workflowStatus(
        __ctx.manager,
      ).textContent =
        "Signed-in acquisition was unavailable, so this run is using the explicitly prepared import fallback.";
      if (
        error instanceof
        ChatGptLiveClientError &&
        error.code ===
          "AUTH_REQUIRED"
      ) {
        __ctx.manager.host.dataset
          .cbmLiveSession =
          "auth-required-fallback";
      } else {
        __ctx.manager.host.dataset
          .cbmLiveSession =
          "live-error-fallback";
      }
      return Object.freeze({
        source:
          filteredFallbackSource,
        progressiveLiveSource: null,
        sourceRef:
          filteredFallbackSource
            .result.sourceRef,
        inventory:
          fallbackInventory,
        sourceMode:
          "prepared-fallback" as const,
        selectedConversationIds:
          selectedIds,
        selectedAttachmentIds:
          fallbackEffectiveSelection
            .attachmentIds,
        selectedProjectSourceIds:
          Object.freeze(
            [] as string[],
          ),
        persistedProjectSources:
          Object.freeze(
            [] as PersistedProductionProjectSource[],
          ),
      });
    }
  }

export function createLiveDiscovery(__ctx: EntryPointLiveDiscoveryContext) {
    return {
      applyResolvedInventory: ((...args: any[]): any => (applyResolvedInventory as any)(__ctx, ...args)) as (nextInventory: ReconciledArchiveInventory, requestedConversationIds: readonly string[], metadata?: readonly ConversationSelectionMetadata[], origin?: "live-scan" | undefined) => readonly string[],
      inventoryTransportRetryOptions: ((...args: any[]): any => (inventoryTransportRetryOptions as any)(__ctx, ...args)) as (label: "scan" | "run", aborted: () => boolean, onProgress: () => void) => Readonly<{ isTransportFailure: (value: unknown) => boolean; aborted: () => boolean; waitForOnline: () => Promise<boolean>; delay: () => Promise<void>; onRetry: (attempt: number, error: unknown) => void; }>,
      refuseScanWhileOperationActive: ((...args: any[]): any => (refuseScanWhileOperationActive as any)(__ctx, ...args)) as () => void,
      scanLiveInventory: ((...args: any[]): any => (scanLiveInventory as any)(__ctx, ...args)) as () => Promise<void>,
      resolveLiveFirstSource: ((...args: any[]): any => (resolveLiveFirstSource as any)(__ctx, ...args)) as (mode: "full-export" | "incremental-sync" | "current-thread" | "recovery", id: string, requestedConversationIds: readonly string[], requestedProjectIds: readonly string[], requestedAttachmentIds: readonly string[], requestedProjectSourceIds: readonly string[], activeSettings: RuntimeSettings, localProcessingPool: LocalProcessingPool, fallbackSource: PreparedImportSource | null, resumeAuthorization?: ManualResumeAuthorization | null, runSignal?: AbortSignal | undefined, prepareTick?: ((status: { readonly text: string; readonly rateLimited: boolean; }) => void) | null) => Promise<{ readonly source: PreparedImportSource | null; readonly progressiveLiveSource: ProgressiveProductionLiveSource | null; readonly sourceRef: string | null; readonly inventory: ReconciledArchiveInventory; readonly sourceMode: "live" | "prepared-fallback" | "recovery"; readonly selectedConversationIds: readonly string[]; readonly selectedAttachmentIds: readonly string[]; readonly selectedProjectSourceIds: readonly string[]; readonly persistedProjectSources: readonly PersistedProductionProjectSource[]; readonly unavailableProjectSources?: readonly ProductionProjectSourceUnavailable[]; }>,
    };
  }
