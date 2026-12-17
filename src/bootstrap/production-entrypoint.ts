import {
  createArchiveOutputs,
  type ArchiveReconnectState,
} from "./entrypoint-archive-outputs.js";
import { createLiveDiscovery } from "./entrypoint-live-discovery.js";
import { createRunController } from "./entrypoint-run-controller.js";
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
  DashboardOperationKind,
  dashboardOperationKind,
  presentDashboardGuidance,
  PROBLEMS_CLEAN_TITLE,
  PROBLEMS_CLEAN_DETAIL,
  PROBLEMS_EMPTY_DEFAULT,
  presentProblemsRecoveryContext,
  renderRunReview,
  describeInitialWorkflowAvailability,
  syncPauseState,
  ReviewGroup,
  ReviewRow,
  renderReviewGroups,
  formatTimeoutTriplet,
  ActiveOperationPresentation,
  runOperationLabel,
  runBarHeading,
  RUN_MODE_LABELS,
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
  ResumeContinuationDecision,
  resumeContinuationFromLiveProjection,
  scopeResolutionFromScope,
  preservedResumeReport,
  mergePreservedResumeReport,
  finalRunStatus,
  operationalPhase,
  finalStatusFromCompletion,
} from "./entrypoint-resume.js";
export {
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
};
export type {
  DashboardOperationKind,
  ReviewGroup,
  ReviewRow,
  ActiveOperationPresentation,
  ResumeContinuationDecision,
};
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
import type {
  RememberedArchiveHandle,
  RememberedArchiveHandleStore,
} from "../filesystem/indexeddb-handle-cache.js";
import type {
  RunLogRetentionOutcome,
} from "../logging/run-log-retention.js";

declare const GM_xmlhttpRequest: LocalQaXmlHttpRequest | undefined;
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
/** Round 5: 429 cooldown (60 s) + late-retry delay (30 s) + margin. */
const SCAN_STALL_GRACE_MS = 150_000;
declare const __CHATGPT_BACKUP_MANAGER_VERSION__: string | undefined;
declare const __CBM_BUILD_ID__: string | undefined;
const PRODUCT_VERSION_FOR_DIAGNOSTICS: string =
  typeof __CHATGPT_BACKUP_MANAGER_VERSION__ === "string"
    ? __CHATGPT_BACKUP_MANAGER_VERSION__
    : "0.0.0-dev";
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

export const PRODUCTION_ENTRYPOINT_VERSION =
  "production-entrypoint-1" as const;

export interface ProductionEntrypointController {
  readonly version:
    typeof PRODUCTION_ENTRYPOINT_VERSION;
  readonly manager: OperationalManagerController;
  readonly selection: SelectionImportUiController;
  destroy(): Promise<void>;
}

const CONTROLLERS = new WeakMap<
  HTMLElement,
  ProductionEntrypointController
>();

const GLOBAL_PRODUCTION_CONTROLLER_KEY =
  Symbol.for(
    "chatgpt-backup-manager.production-entrypoint-controller",
  );

function globalProductionController(
  windowValue: Window,
): ProductionEntrypointController | null {
  const registry =
    windowValue as unknown as Record<
      PropertyKey,
      unknown
    >;
  const candidate =
    registry[
      GLOBAL_PRODUCTION_CONTROLLER_KEY
    ];
  if (
    typeof candidate !== "object" ||
    candidate === null
  ) {
    return null;
  }
  const controller =
    candidate as Partial<
      ProductionEntrypointController
    >;
  if (
    controller.version !==
      PRODUCTION_ENTRYPOINT_VERSION ||
    typeof controller.destroy !==
      "function" ||
    controller.manager === undefined ||
    controller.manager.host ===
      undefined
  ) {
    return null;
  }
  return controller as
    ProductionEntrypointController;
}

function registerGlobalProductionController(
  windowValue: Window,
  controller:
    ProductionEntrypointController | null,
): void {
  const registry =
    windowValue as unknown as Record<
      PropertyKey,
      unknown
    >;
  if (controller === null) {
    Reflect.deleteProperty(
      registry,
      GLOBAL_PRODUCTION_CONTROLLER_KEY,
    );
    return;
  }
  registry[
    GLOBAL_PRODUCTION_CONTROLLER_KEY
  ] = controller;
}

export function installProductionEntrypoint(
  documentValue: Document,
  windowValue: Window,
): ProductionEntrypointController {
  const bootstrapModuleContext = {
    get acquireRunLeaseOrExplain() { return acquireRunLeaseOrExplain; },
    get acquisitionClient() { return acquisitionClient; },
    set acquisitionClient(value) { acquisitionClient = value; },
    get activeOperationClaim() { return activeOperationClaim; },
    set activeOperationClaim(value) { activeOperationClaim = value; },
    get activeOwnedRunId() { return activeOwnedRunId; },
    set activeOwnedRunId(value) { activeOwnedRunId = value; },
    get activeRunStop() { return activeRunStop; },
    set activeRunStop(value) { activeRunStop = value; },
    get activeUserSkip() { return activeUserSkip; },
    set activeUserSkip(value) { activeUserSkip = value; },
    get activityArchiveSink() { return activityArchiveSink; },
    set activityArchiveSink(value) { activityArchiveSink = value; },
    get activitySessionId() { return activitySessionId; },
    get applyIndexBlockedViews() { return applyIndexBlockedViews; },
    set applyIndexBlockedViews(value) { applyIndexBlockedViews = value; },
    get applyResolvedInventory() { return applyResolvedInventory; },
    set applyResolvedInventory(value) { applyResolvedInventory = value; },
    get archiveAttachmentPromise() { return archiveAttachmentPromise; },
    set archiveAttachmentPromise(value) { archiveAttachmentPromise = value; },
    get archiveReconnectCache() { return archiveReconnectCache; },
    set archiveReconnectCache(value) { archiveReconnectCache = value; },
    get archiveReconnectCacheAvailable() { return archiveReconnectCacheAvailable; },
    set archiveReconnectCacheAvailable(value) { archiveReconnectCacheAvailable = value; },
    get archiveReconnectNotice() { return archiveReconnectNotice; },
    set archiveReconnectNotice(value) { archiveReconnectNotice = value; },
    get archiveReconnectRecord() { return archiveReconnectRecord; },
    set archiveReconnectRecord(value) { archiveReconnectRecord = value; },
    get archiveReconnectState() { return archiveReconnectState; },
    set archiveReconnectState(value) { archiveReconnectState = value; },
    get archiveStatusForProblems() { return archiveStatusForProblems; },
    get attachArchiveDestination() { return attachArchiveDestination; },
    set attachArchiveDestination(value) { attachArchiveDestination = value; },
    get attachedIndexBlockedReason() { return attachedIndexBlockedReason; },
    set attachedIndexBlockedReason(value) { attachedIndexBlockedReason = value; },
    get beginActiveOperation() { return beginActiveOperation; },
    get claimActiveOperation() { return claimActiveOperation; },
    get clearPendingRunState() { return clearPendingRunState; },
    set clearPendingRunState(value) { clearPendingRunState = value; },
    get closeIndexRunsWithTerminalForensicHistory() { return closeIndexRunsWithTerminalForensicHistory; },
    set closeIndexRunsWithTerminalForensicHistory(value) { closeIndexRunsWithTerminalForensicHistory = value; },
    get collisionDecision() { return collisionDecision; },
    get dashboardAttention() { return dashboardAttention; },
    set dashboardAttention(value) { dashboardAttention = value; },
    get destroyed() { return destroyed; },
    set destroyed(value) { destroyed = value; },
    get diskIndexValidForRuntime() { return diskIndexValidForRuntime; },
    set diskIndexValidForRuntime(value) { diskIndexValidForRuntime = value; },
    get documentValue() { return documentValue; },
    set documentValue(value) { documentValue = value; },
    get endActiveOperation() { return endActiveOperation; },
    get executeModeBody() { return executeModeBody; },
    set executeModeBody(value) { executeModeBody = value; },
    get generateOptionalDerivedOutputs() { return generateOptionalDerivedOutputs; },
    set generateOptionalDerivedOutputs(value) { generateOptionalDerivedOutputs = value; },
    get handleArchiveRefreshFailure() { return handleArchiveRefreshFailure; },
    set handleArchiveRefreshFailure(value) { handleArchiveRefreshFailure = value; },
    get indexBytesValidForRuntime() { return indexBytesValidForRuntime; },
    set indexBytesValidForRuntime(value) { indexBytesValidForRuntime = value; },
    get inspectLocalRecoveryState() { return inspectLocalRecoveryState; },
    get inventory() { return inventory; },
    set inventory(value) { inventory = value; },
    get inventoryTransportRetryOptions() { return inventoryTransportRetryOptions; },
    set inventoryTransportRetryOptions(value) { inventoryTransportRetryOptions = value; },
    get laneTimer() { return laneTimer; },
    set laneTimer(value) { laneTimer = value; },
    get lastOperatorVerification() { return lastOperatorVerification; },
    set lastOperatorVerification(value) { lastOperatorVerification = value; },
    get lastLogRetention() { return lastLogRetention; },
    set lastLogRetention(value) { lastLogRetention = value; },
    get liveInventoryConversationIds() { return liveInventoryConversationIds; },
    set liveInventoryConversationIds(value) { liveInventoryConversationIds = value; },
    get localOutputLeaseWait() { return localOutputLeaseWait; },
    set localOutputLeaseWait(value) { localOutputLeaseWait = value; },
    get localQaArea() { return localQaArea; },
    get localRecoveryHealth() { return localRecoveryHealth; },
    set localRecoveryHealth(value) { localRecoveryHealth = value; },
    get manager() { return manager; },
    get markArchiveViewsUnverified() { return markArchiveViewsUnverified; },
    set markArchiveViewsUnverified(value) { markArchiveViewsUnverified = value; },
    get now() { return now; },
    get operatorReviewOpen() { return operatorReviewOpen; },
    set operatorReviewOpen(value) { operatorReviewOpen = value; },
    get operatorReviewUnavailable() { return operatorReviewUnavailable; },
    set operatorReviewUnavailable(value) { operatorReviewUnavailable = value; },
    get optionalDerivedResult() { return optionalDerivedResult; },
    set optionalDerivedResult(value) { optionalDerivedResult = value; },
    get pendingStartValue() { return pendingStartValue; },
    set pendingStartValue(value) { pendingStartValue = value; },
    get performArchiveVerification() { return performArchiveVerification; },
    set performArchiveVerification(value) { performArchiveVerification = value; },
    get preLeaseRunClaim() { return preLeaseRunClaim; },
    set preLeaseRunClaim(value) { preLeaseRunClaim = value; },
    get preLeaseRunLease() { return preLeaseRunLease; },
    set preLeaseRunLease(value) { preLeaseRunLease = value; },
    get preparedSource() { return preparedSource; },
    set preparedSource(value) { preparedSource = value; },
    get presentOperatorReview() { return presentOperatorReview; },
    set presentOperatorReview(value) { presentOperatorReview = value; },
    get problemReviewActions() { return problemReviewActions; },
    set problemReviewActions(value) { problemReviewActions = value; },
    get recoveryActionable() { return recoveryActionable; },
    set recoveryActionable(value) { recoveryActionable = value; },
    get refreshActiveRunSkipNote() { return refreshActiveRunSkipNote; },
    get refreshArchiveVisibility() { return refreshArchiveVisibility; },
    set refreshArchiveVisibility(value) { refreshArchiveVisibility = value; },
    get refreshWorkflowActionability() { return refreshWorkflowActionability; },
    get refuseScanWhileOperationActive() { return refuseScanWhileOperationActive; },
    set refuseScanWhileOperationActive(value) { refuseScanWhileOperationActive = value; },
    get releaseActiveOperation() { return releaseActiveOperation; },
    get renderArchiveVerification() { return renderArchiveVerification; },
    set renderArchiveVerification(value) { renderArchiveVerification = value; },
    get renderDashboard() { return renderDashboard; },
    set renderDashboard(value) { renderDashboard = value; },
    get replaceIdleRequestScheduler() { return replaceIdleRequestScheduler; },
    get requestScheduler() { return requestScheduler; },
    set requestScheduler(value) { requestScheduler = value; },
    get resolveLiveFirstSource() { return resolveLiveFirstSource; },
    set resolveLiveFirstSource(value) { resolveLiveFirstSource = value; },
    get resumableRun() { return resumableRun; },
    set resumableRun(value) { resumableRun = value; },
    get reviewedRunId() { return reviewedRunId; },
    set reviewedRunId(value) { reviewedRunId = value; },
    get running() { return running; },
    set running(value) { running = value; },
    get runtime() { return runtime; },
    set runtime(value) { runtime = value; },
    get runtimeSettings() { return runtimeSettings; },
    set runtimeSettings(value) { runtimeSettings = value; },
    get selection() { return selection; },
    set selection(value) { selection = value; },
    get settingsPanel() { return settingsPanel; },
    set settingsPanel(value) { settingsPanel = value; },
    get validReplacementCandidateExists() { return validReplacementCandidateExists; },
    set validReplacementCandidateExists(value) { validReplacementCandidateExists = value; },
    get verificationInFlight() { return verificationInFlight; },
    set verificationInFlight(value) { verificationInFlight = value; },
    get windowValue() { return windowValue; },
    set windowValue(value) { windowValue = value; },
    get workflowStatusGeneration() { return workflowStatusGeneration; },
    set workflowStatusGeneration(value) { workflowStatusGeneration = value; },
  };
  let { indexBytesValidForRuntime, diskIndexValidForRuntime, validReplacementCandidateExists, markArchiveViewsUnverified, applyIndexBlockedViews, clearPendingRunState, handleArchiveRefreshFailure, closeIndexRunsWithTerminalForensicHistory, refreshArchiveVisibility, generateOptionalDerivedOutputs, refreshOutputsFromArchive, attachArchiveDestination, revalidateAttachedIndex, ensureRuntime, renderArchiveVerification, renderDashboard, verifyAttachedArchive, performArchiveVerification, initializeArchiveReconnect, reconnectRememberedArchive, forgetRememberedArchive, presentArchiveReconnectState } = createArchiveOutputs(bootstrapModuleContext);
  let { applyResolvedInventory, inventoryTransportRetryOptions, refuseScanWhileOperationActive, scanLiveInventory, resolveLiveFirstSource } = createLiveDiscovery(bootstrapModuleContext);
  let { problemReviewActions, presentOperatorReview, executeMode, executeModeBody } = createRunController(bootstrapModuleContext);


  const globalController =
    globalProductionController(
      windowValue,
    );
  if (
    globalController !== null &&
    globalController.manager.host
      .isConnected
  ) {
    return globalController;
  }
  if (globalController !== null) {
    registerGlobalProductionController(
      windowValue,
      null,
    );
    void globalController
      .destroy()
      .catch(() => undefined);
  }

  const manager = installOperationalManager(
    documentValue,
    windowValue,
  );
  const existing =
    CONTROLLERS.get(manager.host);
  if (existing !== undefined) {
    return existing;
  }

  manager.host.dataset.cbmProductionComposition =
    PRODUCTION_ENTRYPOINT_VERSION;
  manager.host.dataset.cbmLiveAcquisition =
    LIVE_ACQUISITION_RELEASE_STATUS;
  manager.host.dataset.cbmCanonicalEngine =
    "production-canonical-engine-1";

  renderNoActiveOperationalState(manager);
  renderNoArchiveSelected(manager);
  manager.host.dataset.cbmBuildId = typeof __CBM_BUILD_ID__ === "string"
    ? __CBM_BUILD_ID__ : PRODUCT_VERSION_FOR_DIAGNOSTICS;
  const archiveParameters = new URL(windowValue.location.href).searchParams;
  const localQaArea = archiveParameters.get("cbm-archive") === "qa"
    ? archiveParameters.get("cbm-qa-area") ?? "scratch/current"
    : null;
  if (localQaArea !== null) {
    manager.host.dataset.cbmArchiveProvider = "local-qa";
    for (const button of actionButtons(manager, "attach-archive")) {
      button.textContent = "Connect local QA archive";
    }
    setTextSlots(manager, "[data-cbm-destination-state]", "Local QA archive ready to connect");
    setTextSlots(manager, "[data-cbm-settings-archive-state]", "Local QA archive root is reported when the loopback bridge connects.");
  }
  const collisionDecision =
    createProductionCollisionDecisionUi(
      manager,
      windowValue,
    );

  let preparedSource:
    PreparedImportSource | null = null;
  // Round 7: conversation ids of the last successful signed-in inventory.
  let liveInventoryConversationIds:
    ReadonlySet<string> | null = null;
  /** Idle hero after a failed or partial run. Cleared by a clean completion or a new scan. */
  let dashboardAttention: string | null = null;
  let inventory:
    ReconciledArchiveInventory =
    reconcileArchiveInventory([]);
  // Bug 2: in-memory only. Set while the currently attached archive's on-disk index is being
  // questioned by a failed or pending attach/rebuild attempt; cleared when a read-only inspection
  // of the attached archive's disk index is valid again, or a reattach/rebuild succeeds.
  let attachedIndexBlockedReason: string | null = null;
  // The claimed run has not started its provider work yet (lease wait, or Recovery preparation).
  let pendingStartValue: "lease-wait" | "recovery-preparation" | null = null;
  function pendingStartPhase(): "lease-wait" | "recovery-preparation" | null {
    return pendingStartValue;
  }
  let runtime:
    ProductionArchiveRuntime | null = null;
  let workflowStatusGeneration = 0;
  let optionalDerivedResult:
    OptionalDerivedProductionResult | null =
    null;
  const providerCoordination =
    createBrowserProviderAdmissionCoordinationPort({
      navigatorValue: windowValue.navigator,
      storage: windowValue.localStorage,
    });
  let requestScheduler =
    new CentralRequestScheduler({
      providerCoordination,
    });
  let runtimeSettings:
    RuntimeSettings | null = null;
  let destroyed = false;
  let archiveReconnectState: ArchiveReconnectState = "none";
  let archiveReconnectRecord: RememberedArchiveHandle | null = null;
  let archiveReconnectNotice: string | null = null;
  let archiveReconnectCache: RememberedArchiveHandleStore | null = null;
  let archiveReconnectCacheAvailable = true;
  let lastLogRetention: RunLogRetentionOutcome | null = null;
  function publishWorkflowStatusIfCurrent(seenGeneration: number, text: string): boolean {
    if (seenGeneration !== workflowStatusGeneration || destroyed) {
      return false;
    }
    workflowStatusGeneration += 1;
    workflowStatus(manager).textContent = text;
    return true;
  }
  let running = false;
  let activeOwnedRunId: string | null = null;
  let activeUserSkip: UserSkipControl | null = null;
  /** Set while Refresh outputs or derived copies are awaiting the archive run lease. */
  let localOutputLeaseWait: "derived" | "refresh" | null = null;

  function skipTargetLabel(id: string): string {
    const record = inventory.conversations.find(
      (item) => String(item.identity.id) === id,
    );
    const title = record?.displayTitles
      .find((value) => value.trim().length > 0)
      ?.trim();
    if (title !== undefined && title !== id) {
      return title + " (" + id + ")";
    }
    return id;
  }

  function currentRunSkipGuidance(): string {
    if (
      activeUserSkip === null ||
      activeUserSkip.orderedIds.length === 0
    ) {
      return backupRunSkipGuidance({
        scopeKnown: false,
        targetLabel: null,
      });
    }
    const target = nextUnstartedSkipTarget(activeUserSkip);
    return backupRunSkipGuidance({
      scopeKnown: true,
      targetLabel:
        target === null ? null : skipTargetLabel(target),
    });
  }

  function refreshActiveRunSkipNote(): void {
    if (
      destroyed ||
      manager.host.dataset.cbmActiveOperation !== "run" ||
      pendingStartValue !== null ||
      manager.host.dataset.cbmLeaseWait === "true"
    ) {
      return;
    }
    const note =
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-skip-note]",
      );
    if (note === null || note === undefined) {
      return;
    }
    note.textContent = currentRunSkipGuidance();
    note.hidden = false;
  }
  let acquisitionClient: ChatGptLiveClient | null = null;
  let laneTimer: number | null = null;
  let lastOperatorVerification: readonly string[] | null = null;
  let operatorReviewOpen = false;
  let verificationInFlight = false;
  let activeRunStop:
    (() => void) | null = null;
  let activeOperationSettlement:
    Promise<void> | null = null;
  let resolveActiveOperationSettlement:
    (() => void) | null = null;
  let reviewedRunId: string | null = null;
  let resumableRun:
    ResumableRunSnapshot | null = null;
  let localRecoveryHealth:
    ManualResumeLocalRecoveryHealth =
    Object.freeze({
      ready: true,
      reason:
        "local transaction recovery state is stable",
    });
  let recoveryActionable = false;
  const activitySessionId =
    "session-" +
    Date.now().toString(36) +
    "-" +
    (
      typeof windowValue.crypto?.randomUUID ===
        "function"
        ? windowValue.crypto
            .randomUUID()
            .replaceAll("-", "")
            .slice(0, 12)
        : Math.random()
            .toString(36)
            .slice(2, 14)
    );
  let activityArchiveSink:
    OperationalActivityArchiveSink | null =
    null;
  let archiveAttachmentPromise:
    Promise<ProductionArchiveRuntime> | null =
    null;
  let destroyPromise:
    Promise<void> | null = null;
  let selection:
    SelectionImportUiController;
  let settingsPanel:
    SettingsPanelController;

  /**
   * Single-active-operation ownership (ADR-0046). A claim is taken atomically after the
   * destroyed/running re-check and owns the settlement promise. Only the claim that took
   * the slot can release it, so a refused, stopped or finished attempt never clears
   * another operation's slot.
   */
  interface ActiveOperationClaim {
    readonly id: number;
  }
  let activeOperationClaim: ActiveOperationClaim | null = null;
  let activeOperationClaimSequence = 0;

  function claimActiveOperation(): ActiveOperationClaim | null {
    if (destroyed || running) {
      return null;
    }
    const claim: ActiveOperationClaim = Object.freeze({
      id: ++activeOperationClaimSequence,
    });
    activeOperationClaim = claim;
    running = true;
    activeOperationSettlement =
      new Promise<void>((resolve) => {
        resolveActiveOperationSettlement =
          resolve;
      });
    return claim;
  }

  /** Returns true only when claim still owned the slot and released it. */
  function releaseActiveOperation(claim: ActiveOperationClaim): boolean {
    if (activeOperationClaim !== claim) {
      return false;
    }
    activeOperationClaim = null;
    running = false;
    const resolve =
      resolveActiveOperationSettlement;
    resolveActiveOperationSettlement =
      null;
    activeOperationSettlement = null;
    resolve?.();
    return true;
  }

  // Scan, derived outputs and Refresh outputs check the running flag themselves before calling.
  function beginActiveOperation(): void {
    activeOperationClaim = Object.freeze({
      id: ++activeOperationClaimSequence,
    });
    running = true;
    activeOperationSettlement =
      new Promise<void>((resolve) => {
        resolveActiveOperationSettlement =
          resolve;
      });
  }

  function endActiveOperation(): void {
    if (activeOperationClaim !== null) {
      releaseActiveOperation(activeOperationClaim);
      return;
    }
    running = false;
    const resolve =
      resolveActiveOperationSettlement;
    resolveActiveOperationSettlement =
      null;
    activeOperationSettlement = null;
    resolve?.();
  }

  /**
   * Round 4: single active run per archive across tabs/windows/profiles.
   * Returns null (and explains why) when another holder is active.
   */
  // Round 4: stable per-browser-profile id (localStorage is profile-scoped,
  // like Web Locks). Not a secret and not linked to the account.
  function browserProfileLeaseId(): string | null {
    try {
      const key = "chatgpt-backup-manager:run-lease-profile";
      const existing = windowValue.localStorage.getItem(key);
      if (existing !== null && existing.length > 0) {
        return existing;
      }
      const created = "profile-" + windowValue.crypto.randomUUID();
      windowValue.localStorage.setItem(key, created);
      return created;
    } catch {
      return null;
    }
  }
  async function acquireRunLeaseOrExplain(
    activeRuntime: ProductionArchiveRuntime,
    operation: string,
  ): Promise<ArchiveRunLeaseHandle | null> {
    const reloadBeforeStart =
      operation !== "recovery";
    const locks = (
      windowValue.navigator as Navigator & {
        readonly locks?: ArchiveRunLeaseLocks;
      }
    ).locks;
    let result;
    try {
      result = await acquireArchiveRunLease({
        locks,
        filesystem: activeRuntime.filesystem,
        archiveUuid: activeRuntime.archiveUuid,
        ownerId: activeRuntime.ownerId,
        operation,
        profileId: browserProfileLeaseId(),
      });
    } catch (error) {
      workflowStatus(manager).textContent =
        "The archive run lease could not be acquired, so nothing was started: " +
        (error instanceof Error ? error.message : String(error));
      return null;
    }
    if (result.acquired) {
      // This tab's Archive Index view may predate another tab's run; start
      // every exclusive operation from the canonical index on disk.
      try {
        if (reloadBeforeStart) {
          await activeRuntime.reloadWorkerFromCanonicalIndex();
        }
      } catch (error) {
        await result.handle.release().catch(() => undefined);
        workflowStatus(manager).textContent =
          "The canonical Archive Index could not be reloaded before starting, so nothing was started: " +
          (error instanceof Error ? error.message : String(error));
        return null;
      }
      manager.host.dataset.cbmRunLease = "held";
      return result.handle;
    }
    workflowStatus(manager).textContent = result.message;
    manager.host.dataset.cbmRunLease = "refused";
    recordOperationalActivity({
      category: "run",
      eventType: "run.lease-refused",
      severity: "warn",
      message: result.message,
      data: Object.freeze({
        reason: result.reason,
        operation,
        holderOperation: result.holder?.operation ?? null,
        holderExpiresAt: result.holder?.expiresAt ?? null,
      }),
    });
    return null;
  }

  async function waitForActiveOperationSettlement():
    Promise<void> {
    const pending =
      activeOperationSettlement;
    if (pending !== null) {
      await pending;
    }
  }

  const now = (): string =>
    new Date().toISOString();

  async function archiveStatusForProblems(
    problems: readonly ProblemRecord[],
  ): Promise<ReadonlyMap<string, string>> {
    const ids = [
      ...new Set(
        problems.flatMap((problem) =>
          problem.linkedConversationId === null
            ? []
            : [problem.linkedConversationId],
        ),
      ),
    ];
    const entries: Array<[string, string]> = [];
    if (runtime === null) {
      return new Map(entries);
    }
    for (const conversationId of ids) {
      const state =
        await runtime.worker.client
          .productionConversationState(
            conversationId,
          );
      entries.push([
        conversationId,
        state === null
          ? "no accepted conversation row"
          : "acceptance " +
            state.status +
            ", source " +
            state.completenessState,
      ]);
    }
    return new Map(entries);
  }

  async function inspectLocalRecoveryState(
    activeRuntime: ProductionArchiveRuntime,
    indexValid: boolean,
    conversationIds: readonly string[],
    localProcessingPool:
      LocalProcessingPool | null = null,
  ): Promise<{
    readonly health:
      ManualResumeLocalRecoveryHealth;
    readonly unhealthyConversationIds:
      readonly string[];
    readonly transactionRecoveryRequired:
      boolean;
    readonly indexReplacementRecoveryRequired:
      boolean;
  }> {
    const [
      transactionHealth,
      indexReplacementRecoveryRequired,
    ] = await Promise.all([
      inspectConversationTransactionRecoveryHealth(
        activeRuntime.filesystem,
      ),
      activeRuntime
        .indexReplacementRecoveryRequired(),
    ]);
    const unhealthyConversationIds:
      string[] = [];

    if (indexValid) {
      for (const conversationId of conversationIds) {
        const health =
          await inspectProductionConversationRecoveryHealth(
            activeRuntime,
            conversationId,
            localProcessingPool,
          );
        if (!health.ready) {
          unhealthyConversationIds.push(
            conversationId,
          );
        }
      }
    } else {
      unhealthyConversationIds.push(
        ...conversationIds,
      );
    }

    const transactionIssueCount =
      transactionHealth
        .pendingCommitIds.length +
      transactionHealth
        .cleanupCommitIds.length;
    const ready =
      indexValid &&
      !indexReplacementRecoveryRequired &&
      transactionHealth.ready &&
      unhealthyConversationIds.length === 0;
    const reason =
      !indexValid
        ? "canonical Archive Index validation failed"
        : indexReplacementRecoveryRequired
          ? "canonical Archive Index replacement recovery is required"
          : !transactionHealth.ready
            ? "local transaction recovery is required for " +
              String(transactionIssueCount) +
              " transaction(s)"
          : unhealthyConversationIds.length > 0
            ? "local filesystem recovery is required for " +
              String(
                unhealthyConversationIds.length,
              ) +
              " conversation(s)"
            : "local archive recovery state is stable";

    return Object.freeze({
      health:
        Object.freeze({
          ready,
          reason,
        }),
      unhealthyConversationIds:
        Object.freeze(
          unhealthyConversationIds,
        ),
      transactionRecoveryRequired:
        !transactionHealth.ready,
      indexReplacementRecoveryRequired,
    });
  }

  function applyRuntimeSettings(
    next: RuntimeSettings,
  ): void {
    const previousRetention =
      runtimeSettings?.logging.runLogRetention ??
      "keep-all";
    runtimeSettings = next;
    manager.host.dataset.cbmLogRetention =
      next.logging.runLogRetention;
    if (
      previousRetention !==
      next.logging.runLogRetention
    ) {
      recordOperationalActivity({
        category: "logger",
        eventType:
          "logging.run-log-retention-changed",
        message:
          "Run log retention setting changed.",
        data: Object.freeze({
          previousRetention,
          retention: next.logging.runLogRetention,
        }),
      });
    }
    if (running || destroyed) {
      return;
    }
    requestScheduler.dispose();
    requestScheduler =
      new CentralRequestScheduler({
        timingPolicy:
          requestTimingPolicyFromSettings(
            next,
          ),
        providerCoordination,
      });
  }

  // U5-B: after an operation that was stopped or left paused, the idle
  // scheduler is replaced so Pause never persists invisibly. Disposal cancels
  // queued jobs; the provider cooldown lives in providerCoordination.
  function replaceIdleRequestScheduler(): void {
    requestScheduler.dispose();
    requestScheduler =
      new CentralRequestScheduler({
        timingPolicy:
          requestTimingPolicyFromSettings(
            runtimeSettings ??
              settingsPanel.runtimeSettings(),
          ),
        providerCoordination,
      });
  }

  settingsPanel =
    mountSettingsPanel({
      manager,
      windowValue,
      isBusy: () => running,
      onRuntimeSettingsChange:
        applyRuntimeSettings,
    });

  function refreshWorkflowActionability(
    projection?:
      SelectionUiProjection,
  ): void {
    const archiveReady =
      runtime !== null;
    presentArchiveReconnectState();
    if (!running) {
      const refusalPrefix = "Scan not started:";
      for (const slot of manager.host.shadowRoot?.querySelectorAll<HTMLElement>(
        "[data-cbm-scan-state]",
      ) ?? []) {
        if ((slot.textContent ?? "").startsWith(refusalPrefix)) {
          const count = liveInventoryConversationIds?.size;
          slot.textContent =
            count === undefined
              ? "Not scanned"
              : String(count) + " found";
        }
      }
    }
    const selectedCount =
      projection
        ?.selectedConversationIds
        .length ??
      selection.getProjection()
        .selectedConversationIds
        .length;
    const workflowEnabled =
      !destroyed &&
      !running &&
      archiveAttachmentPromise === null &&
      attachedIndexBlockedReason === null &&
      archiveReady;
    const ordinaryWorkflowEnabled =
      workflowEnabled &&
      resumableRun === null &&
      !recoveryActionable;

    for (const button of workflowButtons(
      manager,
    )) {
      const buttonEnabled =
        button.dataset.cbmMode ===
          "recovery"
          ? workflowEnabled &&
            recoveryActionable
          : ordinaryWorkflowEnabled;
      button.disabled =
        !buttonEnabled;
      button.setAttribute(
        "aria-disabled",
        String(
          !buttonEnabled,
        ),
      );
    }

    presentDashboardGuidance(manager, {
      destroyed,
      archiveReady,
      indexBlocked: attachedIndexBlockedReason !== null,
      attaching: archiveAttachmentPromise !== null,
      operation: dashboardOperationKind(
        running,
        manager.host.dataset.cbmActiveOperation,
        pendingStartPhase(),
      ),
      resumablePending: resumableRun !== null,
      recoveryPending: recoveryActionable,
      scannedCount: liveInventoryConversationIds?.size ?? null,
      selectedCount,
      attentionText: dashboardAttention,
      reconnectState: archiveReconnectState,
      ...(archiveReconnectRecord === null
        ? {}
        : { reconnectFolderName: archiveReconnectRecord.folderName }),
    });
    const launcherReason = manager.host.shadowRoot?.querySelector<HTMLElement>(
      "#cbm-launcher-disabled-reason",
    );
    if (launcherReason !== null && launcherReason !== undefined) {
      const blocked = Array.from(
        manager.host.shadowRoot?.querySelectorAll<HTMLButtonElement>(
          ".launcher-menu button[data-cbm-mode]",
        ) ?? [],
      ).filter((button) => button.disabled && !button.hidden);
      launcherReason.hidden = blocked.length === 0;
      if (blocked.length > 0) {
        const modeReason = manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-mode-reason="full-export"]',
        )?.textContent?.trim();
        launcherReason.textContent =
          modeReason !== undefined && modeReason.length > 0
            ? modeReason
            : "Attach an archive before Full Export, Incremental Sync, or Current Thread.";
      }
    }

    const importOnlyReason =
      importOnlySelectionBlockedReason({
        preparedImportActive:
          preparedSource !== null,
        liveInventoryConversationIds,
        selectedConversationIds:
          projection
            ?.selectedConversationIds ??
          selection.getProjection()
            .selectedConversationIds,
      });
    manager.host.dataset.cbmImportOnlySelection =
      String(importOnlyReason !== null);
    const selectedReady =
      ordinaryWorkflowEnabled &&
      selectedCount > 0 &&
      importOnlyReason === null;
    const runSelectedReason =
      selectedReady
        ? null
        : ordinaryWorkflowEnabled &&
            selectedCount > 0 &&
            importOnlyReason !== null
          ? importOnlyReason
          : runSelectedBlockedReason({
            destroyed,
            running,
            attaching:
              archiveAttachmentPromise !== null,
            archiveReady,
            resumablePending:
              resumableRun !== null,
            recoveryPending:
              recoveryActionable,
            selectedCount,
            operation: dashboardOperationKind(
              running,
              manager.host.dataset.cbmActiveOperation,
              pendingStartPhase(),
            ),
            indexBlocked: attachedIndexBlockedReason !== null,
          });
    for (const button of actionButtons(
      manager,
      "run-selected-sync",
    )) {
      button.disabled =
        !selectedReady;
      button.setAttribute(
        "aria-disabled",
        String(
          !selectedReady,
        ),
      );
      button.title =
        runSelectedReason ?? "";
    }
    for (const slot of manager.host.shadowRoot?.querySelectorAll<HTMLElement>(
      "[data-cbm-run-selected-reason]",
    ) ?? []) {
      slot.textContent =
        runSelectedReason ??
        `Ready: ${String(selectedCount)} conversation(s) selected.`;
      slot.dataset.cbmBlocked =
        String(runSelectedReason !== null);
    }

    const recoveryReady =
      workflowEnabled &&
      recoveryActionable;
    // B6: Problems shows the actual recovery reason next to the Recovery button.
    const recoveryReasonSlot =
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        "#cbm-recovery-reason",
      );
    if (recoveryReasonSlot !== null && recoveryReasonSlot !== undefined) {
      // N1: while another operation runs, Recovery is disabled but still required; keep the real reason.
      recoveryReasonSlot.textContent = recoveryReady
        ? "Recovery required: " +
          localRecoveryHealth.reason +
          ". Recovery uses local archive files only and makes no ChatGPT requests."
        : recoveryActionable
          ? "Recovery required: " +
            localRecoveryHealth.reason +
            ". Recovery becomes available when the current operation finishes."
          : "Recovery is available when the archive reports a recoverable state.";
      // Bug 2: an idle invalid-index block is the reason Recovery is unavailable, not a running operation.
      if (attachedIndexBlockedReason !== null && !running) {
        recoveryReasonSlot.textContent =
          "Recovery is unavailable while the attached archive\u2019s index on disk is missing or invalid. Rebuild it with Attach, or reattach the archive.";
      }
    }
    // N2/P1: say which kind of problems the zero-problem copy counts while recovery is required.
    presentProblemsRecoveryContext(manager, recoveryActionable);
    for (const button of actionButtons(
      manager,
      "run-recovery",
    )) {
      button.disabled =
        !recoveryReady;
      button.setAttribute(
        "aria-disabled",
        String(
          !recoveryReady,
        ),
      );
    }

    const derivedReady =
      ordinaryWorkflowEnabled;
    const outputLeaseLocked = localOutputLeaseWait !== null;
    for (const action of [
      "generate-derived",
      "regenerate-reader",
      "refresh-outputs",
    ]) {
      for (const button of actionButtons(
        manager,
        action,
      )) {
        const disabled = !derivedReady || outputLeaseLocked;
        button.disabled = disabled;
        button.setAttribute(
          "aria-disabled",
          String(disabled),
        );
      }
    }
    const blockedInput = {
      destroyed,
      running,
      attaching: archiveAttachmentPromise !== null,
      archiveReady,
      indexBlocked: attachedIndexBlockedReason !== null,
      resumablePending: resumableRun !== null,
      recoveryPending: recoveryActionable,
    };
    const derivedReason = localOutputLeaseWait === "derived"
      ? "Derived copies are waiting for the archive run lease. No ChatGPT request has been made."
      : localOutputLeaseWait === "refresh"
        ? "Derived copies wait while Refresh outputs is waiting for the archive run lease."
        : derivedReady
          ? null
          : derivedCopiesBlockedReason(blockedInput);
    const outputsReason = localOutputLeaseWait === "refresh"
      ? "Refresh outputs is waiting for the archive run lease. No ChatGPT request has been made."
      : localOutputLeaseWait === "derived"
        ? "Refresh outputs waits while derived copies are waiting for the archive run lease."
        : derivedReady
          ? null
          : outputsBlockedReason(blockedInput);
    setGroupReason(manager, "derived", derivedReason);
    setGroupReason(manager, "outputs", outputsReason);

    // Verify re-hashes local files only. It waits for the active operation, an in-flight check,
    // and an attached archive, and says so visibly instead of writing a refusal on click.
    const verifyReady =
      !running &&
      !verificationInFlight &&
      runtime !== null &&
      attachedIndexBlockedReason === null;
    const verifyReason = verifyReady
      ? null
      : running
        ? "Verification is available when the active operation finishes. It does not contact ChatGPT."
        : verificationInFlight
          ? "Archive verification is already running."
          : attachedIndexBlockedReason !== null
            ? "Verify needs a readable archive index. Rebuild it with Attach, or reattach the archive. It does not contact ChatGPT."
            : "Attach an archive before verification. This check does not contact ChatGPT.";
    for (const button of actionButtons(
      manager,
      "verify-archive",
    )) {
      button.disabled = !verifyReady;
      button.setAttribute(
        "aria-disabled",
        String(!verifyReady),
      );
    }
    setGroupReason(manager, "verify", verifyReason);

    const resumeReady =
      workflowEnabled &&
      resumableRun !== null &&
      localRecoveryHealth.ready;
    for (const button of actionButtons(
      manager,
      "resume-run",
    )) {
      button.disabled =
        !resumeReady;
      button.setAttribute(
        "aria-disabled",
        String(
          !resumeReady,
        ),
      );
    }

    for (const button of manager.host.shadowRoot?.querySelectorAll<HTMLButtonElement>(
      "[data-cbm-show-when]",
    ) ?? []) {
      const when = button.dataset.cbmShowWhen;
      const visible =
        when === "recovery"
          ? recoveryReady
          : when === "resume"
            ? resumeReady
            : true;
      button.hidden = !visible;
    }

    manager.host.dataset
      .cbmWorkflowActionable =
      String(
        ordinaryWorkflowEnabled,
      );
    manager.host.dataset
      .cbmRunSelectedActionable =
      String(
        selectedReady,
      );
    const resumeRunSelect =
      manager.host.shadowRoot
        ?.querySelector<HTMLSelectElement>(
          "[data-cbm-resume-run-select]",
        );
    if (
      resumeRunSelect !== null &&
      resumeRunSelect !== undefined
    ) {
      resumeRunSelect.disabled =
        !workflowEnabled ||
        resumeRunSelect.options.length === 0 ||
        !localRecoveryHealth.ready;
    }
  }

  selection = mountSelectionImportUi({
    manager,
    inventory,
    onProjectionChange:
      refreshWorkflowActionability,
    async onPreparedImport(source) {
      preparedSource = source;
      inventory =
        await buildProductionImportInventory(
          source.result,
        );
      selection.setInventory(
        inventory,
        preparedSourceSelectionMetadata(
          source,
        ),
      );
      manager.host.dataset.cbmPreparedSource =
        "true";
      workflowStatus(manager).textContent =
        `Prepared ${String(source.result.candidates.length)} canonical conversation candidate(s) from ${source.result.sourceRef}. This is an explicit fallback source; signed-in acquisition remains the primary path.`;
      manager.setWorkflowStage("select");
      manager.activateTab("selection");
    },
  });

  for (const button of actionButtons(
    manager,
    "attach-archive",
  )) {
    button.addEventListener("click", () => {
      const seenGeneration = workflowStatusGeneration;
      void attachArchiveDestination(true).catch(
        async (error) => {
          const isRecoverableIndexFailure =
            error instanceof ProductionArchiveRuntimeError &&
            (
              error.code === "INDEX_MISSING" ||
              error.code === "INDEX_INVALID"
            );
          if (isRecoverableIndexFailure) {
            if (runtime !== null) {
              // Bug 2: the attached archive's disk index may be the damaged one; block ordinary
              // workflows until a read-only inspection shows it is valid again.
              attachedIndexBlockedReason = INDEX_BLOCKED_REASON;
              refreshWorkflowActionability();
              // Read-only check of the currently attached archive, not the newly selected
              // folder: a healthy unchanged attachment must not stay blocked by a failed
              // attempt to open a different damaged folder.
              await revalidateAttachedIndex();
            }
            const approved =
              await presentOperatorReview({
                title:
                  "Recover archive from canonical files?",
                confirmLabel:
                  "Rebuild Archive Index",
                allowConfirm: true,
                lines: [
                  "The selected archive contains canonical conversation files but its SQLite Archive Index is missing or invalid.",
                  "Recovery will scan validated _record.json, Raw Conversation.json, Normalized Conversation.json, and available outputs, preserve damaged index evidence, and publish a rebuilt index under the archive writer lock.",
                  localQaArea === null
                    ? "Select the archive directory again to authorize this explicit Recovery operation."
                    : "Reconnect the local QA archive to authorize this explicit Recovery operation. No folder picker is used.",
                ],
              });
            if (approved) {
              const recoverySeen = workflowStatusGeneration;
              void attachArchiveDestination(
                true,
                true,
              ).catch((recoveryError) => {
                if (
                  isArchiveDirectoryPickerCancellation(
                    recoveryError,
                  )
                ) {
                  publishWorkflowStatusIfCurrent(
                    recoverySeen,
                    "Archive directory selection was cancelled. No archive was attached.",
                  );
                  void revalidateAttachedIndex();
                  return;
                }
                const message =
                  recoveryError instanceof Error
                    ? recoveryError.message
                    : String(recoveryError);
                publishWorkflowStatusIfCurrent(
                  recoverySeen,
                  `Archive Recovery failed: ${message}`,
                );
                void revalidateAttachedIndex();
              });
            } else {
              await revalidateAttachedIndex();
            }
            return;
          }
          const attachmentStatus =
            archiveAttachmentFailureStatus(
              error,
            );
          if (attachmentStatus === null) {
            publishWorkflowStatusIfCurrent(
              seenGeneration,
              "Archive directory selection was cancelled. No archive was attached.",
            );
            void revalidateAttachedIndex();
            return;
          }
          publishWorkflowStatusIfCurrent(
            seenGeneration,
            attachmentStatus,
          );
        },
      );
    });
  }

  for (const button of actionButtons(
    manager,
    "scan-live",
  )) {
    button.addEventListener("click", () => {
      void scanLiveInventory();
    });
  }

  for (const button of actionButtons(
    manager,
    "export-troubleshooting",
  )) {
    button.addEventListener("click", () => {
      // Round 5: feedback appears next to the button (Settings tab) as well
      // as in the workflow status, and the scrubbed JSON is also offered as
      // a browser download.
      const troubleshootingStatus = (text: string): void => {
        workflowStatus(manager).textContent = text;
        const slot =
          manager.host.shadowRoot?.querySelector<HTMLElement>(
            "[data-cbm-troubleshooting-status]",
          );
        if (slot !== null && slot !== undefined) {
          slot.textContent = text;
        }
      };
      troubleshootingStatus("Building the content-free troubleshooting bundle…");
      void (async () => {
        const activeRuntime = runtime;
        if (activeRuntime === null) {
          troubleshootingStatus(
            "Attach the local archive first; the troubleshooting bundle is written to its _logs/troubleshooting folder.");
          return;
        }
        const stats = operationalActivityStats();
        const generatedAt = new Date().toISOString();
        const exported =
          buildRuntimeTroubleshootingExport({
            generatedAt,
            productVersion: PRODUCT_VERSION_FOR_DIAGNOSTICS,
            rawUserAgent:
              windowValue.navigator.userAgent,
            userscriptManagerName:
              "Violentmonkey",
            userscriptManagerVersion: "0",
            capabilities: Object.freeze({
              fileSystemAccess:
                "showDirectoryPicker" in windowValue,
              webLocks:
                windowValue.navigator.locks !== undefined,
              dedicatedWorker:
                typeof Worker === "function",
            }),
            diagnostics: Object.freeze([]),
            aggregateCounts: Object.freeze({
              retainedActivityEvents: stats.eventCount,
              activityPersistenceFailures:
                stats.persistenceFailures +
                stats.archivePersistenceFailures,
            }),
            loggerPersistenceFailures:
              stats.persistenceFailures,
            correlations: Object.freeze([
              Object.freeze({
                scope: "other" as const,
                rawId: activeRuntime.archiveUuid,
              }),
            ]),
            // Ephemeral: pseudonyms are not linkable across exports and the
            // key is never written anywhere.
            pseudonymKey:
              windowValue.crypto.randomUUID() +
              windowValue.crypto.randomUUID(),
          });
        const path =
          TROUBLESHOOTING_EXPORT_DIRECTORY +
          "/" +
          exported.fileName;
        await activeRuntime.filesystem.writeChunks(
          path,
          [new TextEncoder().encode(exported.text)],
        );
        recordOperationalActivity({
          category: "filesystem",
          eventType: "troubleshooting.bundle-exported",
          message:
            "Content-free troubleshooting bundle written to the local archive (review before sharing).",
          data: Object.freeze({ path }),
        });
        let downloaded = false;
        try {
          const blob = new Blob([exported.text], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const anchor = windowValue.document.createElement("a");
          anchor.href = url;
          anchor.download = exported.fileName;
          anchor.rel = "noopener";
          anchor.style.display = "none";
          windowValue.document.body.append(anchor);
          anchor.click();
          anchor.remove();
          windowValue.setTimeout(() => URL.revokeObjectURL(url), 60_000);
          downloaded = true;
        } catch {
          downloaded = false;
        }
        troubleshootingStatus(
          "Troubleshooting bundle written to " +
          path +
          " in the local archive" +
          (downloaded ? " and offered as a browser download (" + exported.fileName + ")" : "") +
          ". It is content-free by default; review it before sharing.");
        manager.host.dataset.cbmTroubleshootingBundle = path;
      })().catch((error: unknown) => {
        troubleshootingStatus(
          "Troubleshooting bundle export failed: " +
          (error instanceof Error ? error.message : String(error)));
      });
    });
  }

  for (const button of actionButtons(
    manager,
    "refresh-archive",
  )) {
    button.addEventListener("click", () => {
      void refreshArchiveVisibility().catch(
        (error) =>
          handleArchiveRefreshFailure(
            error,
          ),
      );
    });
  }

  for (const button of actionButtons(
    manager,
    "generate-derived",
  )) {
    button.addEventListener(
      "click",
      () => {
        void generateOptionalDerivedOutputs();
      },
    );
  }

  for (const button of actionButtons(
    manager,
    "regenerate-reader",
  )) {
    button.addEventListener(
      "click",
      () => {
        void generateOptionalDerivedOutputs(
          "reader",
        );
      },
    );
  }

  for (const button of actionButtons(
    manager,
    "refresh-outputs",
  )) {
    button.addEventListener(
      "click",
      () => {
        void refreshOutputsFromArchive();
      },
    );
  }

  for (const button of actionButtons(
    manager,
    "run-selected-sync",
  )) {
    button.addEventListener("click", () => {
      const selectedCount =
        selection.getProjection()
          .selectedConversationIds
          .length;
      if (
        runtime === null ||
        selectedCount === 0
      ) {
        const reason =
          runtime === null
            ? "archive-not-attached"
            : "zero-selection";
        recordOperationalActivity({
          category: "ui",
          eventType:
            "run.preflight-blocked",
          severity: "warn",
          message:
            "Run selected was blocked before run creation because required preconditions were not satisfied.",
          data: Object.freeze({
            mode:
              "incremental-sync",
            reason,
            selectedCount,
            archiveAttached:
              runtime !== null,
          }),
        });
        workflowStatus(
          manager,
        ).textContent =
          runtime === null
            ? "Choose or reconnect the canonical local archive before running selected conversations."
            : "Select at least one conversation before using Run selected.";
        refreshWorkflowActionability();
        return;
      }
      const importOnlyReason =
        importOnlySelectionBlockedReason({
          preparedImportActive:
            preparedSource !== null,
          liveInventoryConversationIds,
          selectedConversationIds:
            selection.getProjection()
              .selectedConversationIds,
        });
      if (importOnlyReason !== null) {
        recordOperationalActivity({
          category: "ui",
          eventType:
            "run.preflight-blocked",
          severity: "warn",
          message:
            "Run selected was blocked: the selection exists only in the fallback import, not in the signed-in inventory.",
          data: Object.freeze({
            mode: "incremental-sync",
            reason: "import-only-selection",
            selectedCount,
          }),
        });
        workflowStatus(manager).textContent =
          importOnlyReason;
        refreshWorkflowActionability();
        return;
      }
      const incremental =
        workflowButtons(manager).find(
          (candidate) =>
            candidate.classList.contains(
              "mode-card",
            ) &&
            candidate.dataset.cbmMode ===
            "incremental-sync",
        );
      incremental?.click();
    });
  }

  for (const button of actionButtons(
    manager,
    "run-recovery",
  )) {
    button.addEventListener("click", () => {
      const recovery =
        workflowButtons(manager).find(
          (candidate) =>
            candidate.classList.contains(
              "mode-card",
            ) &&
            candidate.dataset.cbmMode ===
            "recovery",
        );
      recovery?.click();
    });
  }

  let operatorReviewUnavailable = false;

  // The run claim is exposed here only between the claim and the lease hand-off, so a
  // synchronous exception in that window can never leak the busy/settlement state.
  let preLeaseRunClaim: ActiveOperationClaim | null = null;
  let preLeaseRunLease: Awaited<ReturnType<typeof acquireRunLeaseOrExplain>> = null;

  for (const button of actionButtons(
    manager,
    "resume-run",
  )) {
    button.addEventListener(
      "click",
      () => {
        if (
          runtime === null ||
          running
        ) {
          return;
        }
        void (async () => {
          const selectedRunId =
            resumableRun?.runId ?? null;
          if (selectedRunId === null) {
            workflowStatus(
              manager,
            ).textContent =
              "No resumable interrupted run is selected. Refresh Archive before retrying.";
            return;
          }
          const settlement =
            await closeIndexRunsWithTerminalForensicHistory(
              runtime!,
            );
          const closedThisRun =
            settlement.closed.some(
              (closed) =>
                closed.runId === selectedRunId,
            );
          const withheldThisRun =
            settlement.withheldRunIds.includes(
              selectedRunId,
            );
          if (closedThisRun || withheldThisRun) {
            resumableRun = null;
            workflowStatus(
              manager,
            ).textContent =
              closedThisRun
                ? "Run " +
                  selectedRunId +
                  " was not resumed. Its forensic history is already terminal, so completed archive work was kept and the index lineage was closed. Start a new backup for anything still pending."
                : "Run " +
                  selectedRunId +
                  " was not resumed. Its forensic history is already terminal, so Resume stays unavailable. The index could not record that closure; completed archive work was left unchanged.";
            await refreshArchiveVisibility();
            return;
          }
          const liveRuns =
            await runtime!.worker.client
              .productionResumableRuns();
          const liveRun =
            liveRuns.find(
              (candidate) =>
                candidate.runId ===
                selectedRunId,
            ) ??
            null;
          if (liveRun === null) {
            resumableRun = null;
            workflowStatus(
              manager,
            ).textContent =
              "No resumable interrupted run remains. Refresh Archive before retrying.";
            await refreshArchiveVisibility();
            return;
          }

          const [
            resumeValidation,
            resumeHierarchy,
          ] = await Promise.all([
            runtime!.worker.client
              .validate(),
            runtime!.worker.client
              .hierarchy(),
          ]);
          const resumeConversationIds =
            Object.freeze(
              resumeHierarchy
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
          const resumeRecoveryState =
            await inspectLocalRecoveryState(
              runtime!,
              resumeValidation.valid,
              resumeConversationIds,
            );
          localRecoveryHealth =
            resumeRecoveryState.health;
          recoveryActionable =
            !localRecoveryHealth.ready;
          refreshWorkflowActionability();

          const interactionId =
            "resume-" +
            Date.now().toString(36) +
            "-" +
            (
              typeof windowValue.crypto
                ?.randomUUID ===
                "function"
                ? windowValue.crypto
                    .randomUUID()
                    .replaceAll("-", "")
                    .slice(0, 12)
                : Math.random()
                    .toString(36)
                    .slice(2, 14)
            );
          const issuedAt = now();
          const authorization =
            authorizeManualResume(
              liveRun,
              {
                action: "resume",
                origin:
                  "foreground-user",
                runId:
                  liveRun.runId,
                interactionId,
                issuedAt,
              },
              localRecoveryHealth,
            );
          recordOperationalActivity({
            category: "ui",
            eventType:
              "run.manual-resume-authorized",
            message:
              "Explicit foreground-user Resume authorized provider work for the interrupted run lineage.",
            data: Object.freeze({
              runId:
                liveRun.runId,
              mode:
                liveRun.mode,
              interactionId,
              completed:
                liveRun.counts
                  .completed,
              failed:
                liveRun.counts.failed,
              pending:
                liveRun.counts.pending,
            }),
          });
          await executeMode(
            liveRun.mode,
            {
              run: liveRun,
              authorization,
            },
          );
        })().catch(
          (error) => {
            const message =
              error instanceof Error
                ? error.message
                : String(error);
            workflowStatus(
              manager,
            ).textContent =
              "Manual Resume was not started: " +
              message;
            recordOperationalActivity({
              category: "error",
              eventType:
                "run.manual-resume-blocked",
              severity: "error",
              message:
                "Manual Resume failed before or during explicit authorization.",
              data: Object.freeze({
                errorName:
                  error instanceof Error
                    ? error.name
                    : "UnknownError",
                errorMessage:
                  message,
              }),
            });
          },
        );
      },
    );
  }

  for (const button of actionButtons(
    manager,
    "stop-run",
  )) {
    button.addEventListener(
      "click",
      () => {
        if (manager.host.dataset.cbmActiveOperation === "scan") {
          void presentOperatorReview({
            title: "Stop the inventory scan",
            confirmLabel: "Stop scan",
            allowConfirm: true,
            lines: [
              "The scan stops and no backup run starts.",
              "You can scan again at any time.",
              "Nothing restarts by itself.",
            ],
          }).then((accepted) => {
            if (accepted) {
              activeRunStop?.();
            }
          });
          return;
        }
        void presentOperatorReview({
          title: "Stop the active run",
          confirmLabel: "Stop run",
          allowConfirm: true,
          lines: [
            "Committed archive files remain.",
            "Unfinished work may stay resumable; if it does, Resume is offered on the Run tab.",
            "Resume does not start by itself after Stop.",
          ],
        }).then((accepted) => {
          if (accepted) {
            activeRunStop?.();
          }
        });
      },
    );
  }

  for (const button of actionButtons(
    manager,
    "pause-acquisition",
  )) {
    button.addEventListener("click", () => {
      if (requestScheduler.isAcquisitionPaused()) {
        requestScheduler.resumeAcquisition();
        workflowStatus(manager).textContent =
          "Acquisition scheduling resumed. Local processing was not stopped.";
      } else {
        requestScheduler.pauseAcquisition();
        workflowStatus(manager).textContent =
          "New acquisition scheduling is paused. Local processing of work already in flight continues.";
      }
      syncPauseState(
        manager,
        requestScheduler.isAcquisitionPaused(),
      );
    });
  }

  for (const button of actionButtons(
    manager,
    "skip-current",
  )) {
    button.addEventListener("click", () => {
      if (activeUserSkip === null) {
        workflowStatus(manager).textContent =
          "Skip is available only during an active backup run.";
        return;
      }
      if (activeUserSkip.orderedIds.length === 0) {
        workflowStatus(manager).textContent =
          "Skip names a conversation after the run scope is known. The in-flight conversation keeps its real result.";
        return;
      }
      const currentIndex =
        activeUserSkip.inFlightId === null
          ? -1
          : activeUserSkip.orderedIds.indexOf(
              activeUserSkip.inFlightId,
            );
      const searchFrom =
        currentIndex >= 0 ? currentIndex + 1 : 0;
      let targetId: string | null = null;
      for (
        let index = searchFrom;
        index < activeUserSkip.orderedIds.length;
        index += 1
      ) {
        const candidate =
          activeUserSkip.orderedIds[index] ?? null;
        if (
          candidate !== null &&
          candidate !== activeUserSkip.inFlightId &&
          !activeUserSkip.settled.has(candidate) &&
          !activeUserSkip.skipped.has(candidate)
        ) {
          targetId = candidate;
          break;
        }
      }
      if (targetId === null) {
        workflowStatus(manager).textContent =
          "There is no later conversation to skip. The in-flight conversation keeps its real result.";
        return;
      }
      activeUserSkip.skipped.add(targetId);
      workflowStatus(manager).textContent =
        "Conversation " +
        targetId +
        " will be recorded as user-skipped when its turn starts. The in-flight conversation keeps its real result.";
    });
  }

  for (const button of actionButtons(
    manager,
    "verify-archive",
  )) {
    button.addEventListener("click", () => {
      void verifyAttachedArchive();
    });
  }

  for (const button of workflowButtons(manager)) {
    const mode =
      button.dataset.cbmMode as
        | ArchiveWorkflowMode
        | undefined;
    if (mode === undefined) {
      continue;
    }
    button.addEventListener(
      "click",
      () => {
        void executeMode(mode);
      },
    );
  }
  manager.host.shadowRoot?.addEventListener(
    "click",
    (event) => {
      for (const entry of event.composedPath()) {
        if (
          typeof entry !== "object" ||
          entry === null ||
          !("getAttribute" in entry) ||
          typeof entry.getAttribute !== "function"
        ) {
          continue;
        }
        const action = entry.getAttribute(
          "data-cbm-action",
        );
        if (action === "reconnect-archive") {
          const button = entry as HTMLButtonElement;
          if (!button.disabled) {
            void reconnectRememberedArchive();
          }
          return;
        }
        if (action === "forget-archive-folder") {
          void forgetRememberedArchive();
          return;
        }
      }
    },
  );
  describeInitialWorkflowAvailability(
    manager,
  );
  refreshWorkflowActionability();

  const controller:
    ProductionEntrypointController =
    Object.freeze({
      version:
        PRODUCTION_ENTRYPOINT_VERSION,
      manager,
      selection,
      async destroy(): Promise<void> {
        if (destroyPromise !== null) {
          return destroyPromise;
        }
        destroyed = true;
        refreshWorkflowActionability();

        const operation =
          (async (): Promise<void> => {
            await waitForActiveOperationSettlement();
            if (
              archiveAttachmentPromise !== null
            ) {
              try {
                await archiveAttachmentPromise;
              } catch {
                // Destruction still owns cleanup after an interrupted attach.
              }
            }
            if (
              activityArchiveSink !== null
            ) {
              await detachOperationalActivityArchiveSink(
                activityArchiveSink,
              );
              activityArchiveSink =
                null;
            }
            runtime?.close();
            runtime = null;
            requestScheduler.dispose();
            selection.destroy();
            settingsPanel.destroy();
            collisionDecision.destroy();
            manager.destroy();
            preparedSource = null;
            CONTROLLERS.delete(
              manager.host,
            );
            if (
              globalProductionController(
                windowValue,
              ) === controller
            ) {
              registerGlobalProductionController(
                windowValue,
                null,
              );
            }
          })();
        destroyPromise = operation;
        return operation;
      },
    });
  CONTROLLERS.set(
    manager.host,
    controller,
  );
  registerGlobalProductionController(
    windowValue,
    controller,
  );
  if (localQaArea !== null) {
    const seenGeneration = workflowStatusGeneration;
    void attachArchiveDestination(false).catch((error: unknown) => {
      if (!publishWorkflowStatusIfCurrent(
        seenGeneration,
        "Local QA archive connection failed: " +
          (error instanceof Error ? error.message : String(error)),
      )) {
        return;
      }
      manager.host.dataset.cbmArchiveAttached = "false";
      refreshWorkflowActionability();
    });
  }
  void initializeArchiveReconnect();
  return controller;
}
