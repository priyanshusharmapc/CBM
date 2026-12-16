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
  applyRunLogRetention,
  formatShortDisplayId,
  readRunLogRetentionEvidence,
  runLogRetentionPolicy,
  writeRunLogRetentionReceipt,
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

interface ActiveOperationClaim {
  readonly id: number;
}

export interface EntryPointRunControllerContext {
  acquireRunLeaseOrExplain: (activeRuntime: ProductionArchiveRuntime, operation: string) => Promise<ArchiveRunLeaseHandle | null>;
  acquisitionClient: ChatGptLiveClient | null;
  activeOperationClaim: ActiveOperationClaim | null;
  activeOwnedRunId: string | null;
  activeRunStop: (() => void) | null;
  activeUserSkip: UserSkipControl | null;
  applyIndexBlockedViews: () => void;
  archiveStatusForProblems: (problems: readonly ProblemRecord[]) => Promise<ReadonlyMap<string, string>>;
  attachedIndexBlockedReason: string | null;
  claimActiveOperation: () => ActiveOperationClaim | null;
  clearPendingRunState: () => void;
  collisionDecision: import("Z:/ORCA/Workspace/ChatGPTBackupManager/CBM/src/ui/production-collision-decision").ProductionCollisionDecisionUiController;
  dashboardAttention: string | null;
  destroyed: boolean;
  diskIndexValidForRuntime: (activeRuntime: ProductionArchiveRuntime) => Promise<boolean>;
  documentValue: Document;
  executeModeBody: (mode: "full-export" | "incremental-sync" | "current-thread" | "recovery", resumeContext?: { readonly run: ResumableRunSnapshot; readonly authorization: ManualResumeAuthorization; } | null) => Promise<void>;
  generateOptionalDerivedOutputs: (derivedMode?: "all" | "reader" | "automatic-reader") => Promise<void>;
  handleArchiveRefreshFailure: (error: unknown) => Promise<void>;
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
  inventory: ReconciledArchiveInventory;
  laneTimer: number | null;
  lastLogRetention: RunLogRetentionOutcome | null;
  liveInventoryConversationIds: ReadonlySet<string> | null;
  localRecoveryHealth: ManualResumeLocalRecoveryHealth;
  manager: OperationalManagerController;
  now: () => string;
  operatorReviewOpen: boolean;
  operatorReviewUnavailable: boolean;
  optionalDerivedResult: OptionalDerivedProductionResult | null;
  pendingStartValue: "lease-wait" | "recovery-preparation" | null;
  preLeaseRunClaim: ActiveOperationClaim | null;
  preLeaseRunLease: ArchiveRunLeaseHandle | null;
  preparedSource: PreparedImportSource | null;
  presentOperatorReview: (input: { readonly title: string; readonly lines: readonly string[]; readonly confirmLabel: string; readonly allowConfirm: boolean; readonly groups?: readonly ReviewGroup[]; }) => Promise<boolean>;
  problemReviewActions: () => { readonly retry: (conversationId: string) => void; readonly setProblemState: (problemId: string, state: "DEFERRED" | "USER_REVIEWED") => Promise<void>; readonly jump: (conversationId: string) => void; };
  recoveryActionable: boolean;
  refreshActiveRunSkipNote: () => void;
  refreshArchiveVisibility: () => Promise<void>;
  refreshWorkflowActionability: (projection?: SelectionUiProjection) => void;
  releaseActiveOperation: (claim: ActiveOperationClaim) => boolean;
  replaceIdleRequestScheduler: () => void;
  requestScheduler: CentralRequestScheduler;
  resolveLiveFirstSource: (mode: "full-export" | "incremental-sync" | "current-thread" | "recovery", id: string, requestedConversationIds: readonly string[], requestedProjectIds: readonly string[], requestedAttachmentIds: readonly string[], requestedProjectSourceIds: readonly string[], activeSettings: RuntimeSettings, localProcessingPool: LocalProcessingPool, fallbackSource: PreparedImportSource | null, resumeAuthorization?: ManualResumeAuthorization | null, runSignal?: AbortSignal | undefined, prepareTick?: ((status: { readonly text: string; readonly rateLimited: boolean; }) => void) | null) => Promise<{ readonly source: PreparedImportSource | null; readonly progressiveLiveSource: ProgressiveProductionLiveSource | null; readonly sourceRef: string | null; readonly inventory: ReconciledArchiveInventory; readonly sourceMode: "live" | "prepared-fallback" | "recovery"; readonly selectedConversationIds: readonly string[]; readonly selectedAttachmentIds: readonly string[]; readonly selectedProjectSourceIds: readonly string[]; readonly persistedProjectSources: readonly PersistedProductionProjectSource[]; readonly unavailableProjectSources?: readonly ProductionProjectSourceUnavailable[]; }>;
  resumableRun: ResumableRunSnapshot | null;
  reviewedRunId: string | null;
  running: boolean;
  runtime: ProductionArchiveRuntime | null;
  runtimeSettings: RuntimeSettings | null;
  selection: SelectionImportUiController;
  settingsPanel: SettingsPanelController;
  validReplacementCandidateExists: (activeRuntime: ProductionArchiveRuntime) => Promise<boolean>;
  windowValue: Window;
}

function problemReviewActions(__ctx: EntryPointRunControllerContext): NonNullable<
    Parameters<typeof renderRunReview>[1]["actions"]
  > {
    return {
      retry(conversationId: string): void {
        if (__ctx.running || __ctx.runtime === null) {
          workflowStatus(__ctx.manager).textContent =
            "Retry waits until the active run is idle and an archive is attached.";
          return;
        }
        __ctx.selection.setState(
          Object.freeze({
            ...__ctx.selection.getState(),
            selectedConversationIds: Object.freeze([
              conversationId,
            ]),
          }),
        );
        workflowButtons(__ctx.manager)
          .find(
            (candidate) =>
              candidate.classList.contains("mode-card") &&
              candidate.dataset.cbmMode ===
                "incremental-sync",
          )
          ?.click();
      },
      async setProblemState(
        problemId: string,
        state: "DEFERRED" | "USER_REVIEWED",
      ): Promise<void> {
        if (__ctx.runtime === null) {
          throw new Error(
            "Attach an archive before changing problem state.",
          );
        }
        await __ctx.runtime.worker.client.setProductionProblemState(
          problemId,
          state,
        );
      },
      jump(conversationId: string): void {
        const logFilter =
          __ctx.manager.host.shadowRoot?.querySelector<HTMLInputElement>(
            "[data-cbm-log-conversation]",
          );
        if (
          logFilter !== null &&
          logFilter !== undefined
        ) {
          logFilter.value = conversationId;
          logFilter.dispatchEvent(new Event("input"));
        }
        __ctx.manager.host.dataset.cbmLogConversation =
          conversationId;
        __ctx.manager.activateTab("activity");
      },
    };
  }

function presentOperatorReview(__ctx: EntryPointRunControllerContext, input: {
    readonly title: string;
    readonly lines: readonly string[];
    readonly confirmLabel: string;
    readonly allowConfirm: boolean;
    /**
     * U5-E: optional presentation grouping. When present, the dialog renders
     * titled description lists instead of flat paragraphs. The decision and
     * the facts are the same; `lines` stays the flat list of the same facts.
     */
    readonly groups?: readonly ReviewGroup[];
  }): Promise<boolean> {
    __ctx.operatorReviewUnavailable = false;
    if (__ctx.operatorReviewOpen) {
      return Promise.resolve(false);
    }
    const shadow = __ctx.manager.host.shadowRoot;
    const dialog =
      shadow?.querySelector<HTMLElement>(
        "[data-cbm-preflight]",
      );
    const title =
      shadow?.querySelector<HTMLElement>(
        "[data-cbm-preflight-title]",
      );
    const body =
      shadow?.querySelector<HTMLElement>(
        "[data-cbm-preflight-body]",
      );
    const confirm =
      shadow?.querySelector<HTMLButtonElement>(
        "[data-cbm-preflight-confirm]",
      );
    const cancel =
      shadow?.querySelector<HTMLButtonElement>(
        "[data-cbm-preflight-cancel]",
      );
    if (
      dialog === null ||
      dialog === undefined ||
      title === null ||
      title === undefined ||
      body === null ||
      body === undefined ||
      confirm === null ||
      confirm === undefined ||
      cancel === null ||
      cancel === undefined
    ) {
      // Fail closed: a damaged confirmation dialog can never accept an
      // operation. The diagnostic is content-free (no title, lines, ids).
      __ctx.operatorReviewUnavailable = true;
      const statusSlot =
        shadow?.querySelector<HTMLElement>(
          "[data-cbm-workflow-status]",
        );
      if (statusSlot !== null && statusSlot !== undefined) {
        statusSlot.textContent =
          "Confirmation dialog is unavailable. The operation was not started.";
      }
      return Promise.resolve(false);
    }
    title.textContent = input.title;
    body.replaceChildren();
    if (input.groups !== undefined) {
      renderReviewGroups(
        __ctx.manager.host.ownerDocument,
        body,
        input.groups,
      );
    } else {
      for (const line of input.lines) {
        const row =
          __ctx.manager.host.ownerDocument.createElement("p");
        row.textContent = line;
        body.append(row);
      }
    }
    confirm.textContent = input.confirmLabel;
    confirm.hidden = !input.allowConfirm;
    dialog.hidden = false;
    __ctx.operatorReviewOpen = true;
    return new Promise((resolve) => {
      const finish = (accepted: boolean): void => {
        confirm.removeEventListener("click", onConfirm);
        cancel.removeEventListener("click", onCancel);
        dialog.hidden = true;
        __ctx.operatorReviewOpen = false;
        resolve(accepted);
      };
      const onConfirm = (): void => finish(true);
      const onCancel = (): void => finish(false);
      confirm.addEventListener("click", onConfirm);
      cancel.addEventListener("click", onCancel);
    });
  }

async function executeMode(__ctx: EntryPointRunControllerContext, mode: ArchiveWorkflowMode, resumeContext:
      | {
          readonly run:
            ResumableRunSnapshot;
          readonly authorization:
            ManualResumeAuthorization;
        }
      | null = null
  ): Promise<void> {
    try {
      await __ctx.executeModeBody(mode, resumeContext);
    } catch (error) {
      const claim = __ctx.preLeaseRunClaim;
      const heldLease = __ctx.preLeaseRunLease;
      __ctx.preLeaseRunClaim = null;
      __ctx.pendingStartValue = null;
      __ctx.preLeaseRunLease = null;
      await heldLease?.release().catch(() => undefined);
      // Only the claim owner clears shared state; another operation's slot is never touched.
      if (claim !== null && __ctx.activeOperationClaim === claim) {
        __ctx.activeRunStop = null;
        __ctx.activeUserSkip = null;
        if (__ctx.laneTimer !== null) {
          window.clearInterval(__ctx.laneTimer);
          __ctx.laneTimer = null;
        }
        if (!__ctx.destroyed) {
          setWorkflowBusy(__ctx.manager, false, __ctx.requestScheduler.isAcquisitionPaused());
          // Clear any Recovery-preparation reason left on Stop, Pause and Skip.
          setRecoveryPreparationControlsLocked(__ctx.manager, false);
          __ctx.clearPendingRunState();
        }
        __ctx.releaseActiveOperation(claim);
        if (!__ctx.destroyed) {
          __ctx.refreshWorkflowActionability();
        }
      }
      throw error;
    }
  }

async function executeModeBody(__ctx: EntryPointRunControllerContext, mode: ArchiveWorkflowMode, resumeContext:
      | {
          readonly run:
            ResumableRunSnapshot;
          readonly authorization:
            ManualResumeAuthorization;
        }
      | null = null
  ): Promise<void> {
    if (
      __ctx.destroyed ||
      __ctx.running
    ) {
      return;
    }
    await __ctx.settingsPanel.ready;
    if (
      __ctx.destroyed ||
      __ctx.running
    ) {
      return;
    }
    const activeSettings =
      __ctx.runtimeSettings ??
      __ctx.settingsPanel.runtimeSettings();
    let archiveChangedByRun = false;
    const activeResumeCompatibilitySettings =
      resumeCompatibilitySettings(
        activeSettings,
      );
    const activeSettingsFingerprint =
      fingerprintResumeCompatibilitySettings(
        activeResumeCompatibilitySettings,
      );
    const resumeSettingsEvidence =
      resumeContext === null
        ? Object.freeze({
            runtimeSettingsSnapshot:
              activeSettings,
            resumeCompatibilitySettings:
              activeResumeCompatibilitySettings,
          })
        : resumeSettingsEvidenceFromScope(
            resumeContext.run.scopeJson,
          );
    if (resumeContext !== null) {
      const durableCompatibilitySettings =
        resumeSettingsEvidence[
          "resumeCompatibilitySettings"
        ];
      const durableRuntimeSettingsSnapshot =
        resumeSettingsEvidence[
          "runtimeSettingsSnapshot"
        ];
      const hasNewResumeEvidence =
        durableCompatibilitySettings !==
          undefined ||
        durableRuntimeSettingsSnapshot !==
          undefined;
      const compatible =
        hasNewResumeEvidence
          ? durableCompatibilitySettings !==
              undefined &&
            durableRuntimeSettingsSnapshot !==
              undefined &&
            fingerprintResumeCompatibilitySettings(
              durableCompatibilitySettings,
            ) ===
              resumeContext.run
                .settingsFingerprint &&
            activeSettingsFingerprint ===
              resumeContext.run
                .settingsFingerprint
          : legacyRuntimeSettingsFingerprint(
              activeSettings,
            ) ===
              resumeContext.run
                .settingsFingerprint;
      if (!compatible) {
        workflowStatus(
          __ctx.manager,
        ).textContent =
          "Resume is blocked because the relevant execution settings do not match the interrupted run, or its durable settings evidence is incomplete. Restore the prior run settings or use Recovery.";
        __ctx.manager.activateTab(
          "settings",
        );
        return;
      }
    }
  
    const admissionUnfinishedResumeIds =
      resumeContext === null
        ? Object.freeze(
            [] as string[],
          )
        : Object.freeze(
            resumeContext.run.items
              .filter(
                (item) =>
                  item.classification !==
                  "completed",
              )
              .map(
                (item) =>
                  item.conversationId,
              ),
          );
    let unfinishedResumeIds:
      readonly string[] =
      Object.freeze([]);
    let requestedConversationIds =
      resumeContext === null
        ? __ctx.selection.getProjection()
            .selectedConversationIds
        : resumeContext.run.items.length ===
            0
          ? (() => {
              try {
                const parsed =
                  JSON.parse(
                    resumeContext.run
                      .scopeJson,
                  ) as {
                    readonly selectedConversationIds?:
                      unknown;
                  };
                return Array.isArray(
                  parsed.selectedConversationIds,
                )
                  ? Object.freeze(
                      parsed.selectedConversationIds.filter(
                        (
                          id,
                        ): id is string =>
                          typeof id ===
                            "string" &&
                          id.length > 0,
                      ),
                    )
                  : Object.freeze(
                      [] as string[],
                    );
              } catch {
                return Object.freeze(
                  [] as string[],
                );
              }
            })()
          : admissionUnfinishedResumeIds;
    const requestedSelectionState =
      __ctx.selection.getState();
    let requestedProjectIds =
      resumeContext === null
        ? requestedSelectionState
            .projectIds
        : stringArrayFromScope(
            resumeContext.run.scopeJson,
            "selectedProjectIds",
          );
    let requestedAttachmentIds =
      resumeContext === null
        ? requestedSelectionState
            .selectedAttachmentIds
        : stringArrayFromScope(
            resumeContext.run.scopeJson,
            "selectedAttachmentIds",
          );
    let requestedProjectSourceIds =
      resumeContext === null
        ? requestedSelectionState
            .selectedProjectSourceIds
        : stringArrayFromScope(
            resumeContext.run.scopeJson,
            "selectedProjectSourceIds",
          );
  
    const resumeScopeResolution =
      resumeContext === null
        ? null
        : scopeResolutionFromScope(
            resumeContext.run.scopeJson,
          );
    let resumePendingProviderScope =
      resumeContext !== null &&
      resumeContext.run.items.length ===
        0 &&
      resumeScopeResolution ===
        "pending-provider-inventory";
    let resumeNeedsLocalFinalization =
      resumeContext !== null &&
      resumeContext.run.items.length >
        0 &&
      requestedConversationIds.length ===
        0;
  
    if (
      resumeContext !== null &&
      requestedConversationIds.length ===
        0 &&
      !resumeNeedsLocalFinalization &&
      !resumePendingProviderScope
    ) {
      workflowStatus(
        __ctx.manager,
      ).textContent =
        "The interrupted run has no durable object scope to resume. Use Recovery to inspect the local archive state.";
      __ctx.manager.activateTab(
        "problems",
      );
      return;
    }
  
    if (__ctx.runtime === null) {
      recordOperationalActivity({
        category: "ui",
        eventType:
          "run.preflight-blocked",
        severity: "warn",
        message:
          "Backup run was blocked before run creation because no canonical local archive was attached.",
        data: Object.freeze({
          mode,
          selectedCount:
            requestedConversationIds
              .length,
          archiveAttached:
            false,
          reason:
            "archive-not-attached",
        }),
      });
      workflowStatus(
        __ctx.manager,
      ).textContent =
        "Choose or reconnect the canonical local archive before starting a backup or recovery run.";
      __ctx.manager.setWorkflowStage(
        "destination",
      );
      __ctx.manager.activateTab(
        "overview",
      );
      __ctx.refreshWorkflowActionability();
      return;
    }
  
    if (
      resumeContext === null &&
      mode !== "recovery" &&
      __ctx.resumableRun !== null
    ) {
      recordOperationalActivity({
        category: "ui",
        eventType:
          "run.preflight-blocked",
        severity: "warn",
        message:
          "A new ordinary backup run was blocked because an interrupted run is still open.",
        data: Object.freeze({
          mode,
          reason:
            "resumable-run-open",
          resumableRunId:
            __ctx.resumableRun.runId,
        }),
      });
      workflowStatus(
        __ctx.manager,
      ).textContent =
        "Resume or recover interrupted run " +
        __ctx.resumableRun.runId +
        " before starting another Full Export, Incremental Sync, or Current Thread run.";
      __ctx.refreshWorkflowActionability();
      return;
    }
  
    let recoveryReconciledIndexReplacement = false;
    // Exactly one claim per Recovery: taken before the lease wait, reused by the run phase.
    let recoveryPreludeClaim: ActiveOperationClaim | null = null;
    if (
      mode === "recovery" &&
      resumeContext === null
    ) {
      const recoveryClaim = __ctx.claimActiveOperation();
      if (recoveryClaim === null) {
        workflowStatus(__ctx.manager).textContent =
          "Another operation is already running, so Recovery was not started.";
        return;
      }
      recoveryPreludeClaim = recoveryClaim;
      __ctx.preLeaseRunClaim = recoveryClaim;
      __ctx.pendingStartValue = "recovery-preparation";
      const recoveryRuntime = __ctx.runtime;
      let recoveryContinuesToRun = false;
      // Releases only this Recovery's own claim; used by every exit that does not continue to the run phase.
      const abortRecoveryPrelude = (): void => {
        if (__ctx.preLeaseRunClaim === recoveryClaim) {
          __ctx.preLeaseRunClaim = null;
          __ctx.pendingStartValue = null;
        }
        if (__ctx.activeOperationClaim === recoveryClaim) {
          if (!__ctx.destroyed) {
            setWorkflowBusy(
              __ctx.manager,
              false,
              __ctx.requestScheduler.isAcquisitionPaused(),
            );
            setRecoveryPreparationControlsLocked(__ctx.manager, false);
            __ctx.clearPendingRunState();
          }
          __ctx.releaseActiveOperation(recoveryClaim);
          if (!__ctx.destroyed) {
            __ctx.refreshWorkflowActionability();
          }
        }
      };
      const preludeStale = (): boolean =>
        __ctx.destroyed || __ctx.runtime !== recoveryRuntime;
      setWorkflowBusy(
        __ctx.manager,
        true,
        __ctx.requestScheduler.isAcquisitionPaused(),
      );
      setActiveOperation(__ctx.manager, {
        kind: "run",
        label: runOperationLabel(mode, false),
        stage: "recovery-preparation",
        mode,
      });
      setRecoveryPreparationControlsLocked(__ctx.manager, true);
      __ctx.refreshWorkflowActionability();
      workflowStatus(__ctx.manager).textContent =
        "Waiting for the archive run lease before Recovery starts. " +
        RECOVERY_PREPARATION_CONTROL_REASON;
      renderPendingRunOperationalState(__ctx.manager, "recovery-preparation");
      const recoveryPreludeLease =
        await __ctx.acquireRunLeaseOrExplain(
          recoveryRuntime,
          "recovery",
        );
      if (recoveryPreludeLease === null) {
        abortRecoveryPrelude();
        return;
      }
      if (preludeStale()) {
        await recoveryPreludeLease.release().catch(() => undefined);
        abortRecoveryPrelude();
        return;
      }
      try {
        // Fail closed before any transaction recovery or reconciliation: without a valid
        // same-UUID replacement candidate, the main index on disk must validate for this archive.
        const preludeRuntime = recoveryRuntime;
        const candidateExists = await __ctx.validReplacementCandidateExists(preludeRuntime);
        const diskValid = candidateExists || (await __ctx.diskIndexValidForRuntime(preludeRuntime));
        if (preludeStale()) {
          return;
        }
        if (!candidateExists && !diskValid) {
          __ctx.attachedIndexBlockedReason = INDEX_BLOCKED_REASON;
          __ctx.recoveryActionable = false;
          __ctx.localRecoveryHealth = Object.freeze({
            ready: false,
            reason:
              "the attached archive's index on disk is missing, invalid, or belongs to another archive",
          });
          recordOperationalActivity({
            category: "filesystem",
            eventType: "recovery.blocked-invalid-index",
            severity: "warn",
            message:
              "Recovery was not started because the canonical Archive Index on disk is invalid for the attached archive and no valid replacement candidate exists.",
          });
          workflowStatus(__ctx.manager).textContent =
            "Recovery was not started: the attached archive's index on disk is missing, invalid, or belongs to another archive, and no valid replacement exists. Nothing was changed. Rebuild it with Attach, or reattach the archive.";
          __ctx.applyIndexBlockedViews();
          return;
        }
        const indexRecoveryRequired =
          await __ctx.runtime
            .indexReplacementRecoveryRequired();
        if (preludeStale()) {
          return;
        }
        recoveryReconciledIndexReplacement =
          indexRecoveryRequired;
        if (indexRecoveryRequired) {
          await __ctx.runtime
            .reconcileCanonicalIndexReplacement(
              "manual-index-recovery-" +
                __ctx.runtime.ownerId,
            );
          if (!(await __ctx.diskIndexValidForRuntime(__ctx.runtime))) {
            throw new Error(
              "the canonical Archive Index on disk is still not valid for the attached archive after reconciliation",
            );
          }
        }
  
        const before =
          await inspectConversationTransactionRecoveryHealth(
            __ctx.runtime.filesystem,
          );
        if (!before.ready) {
          await reconcileProductionTransactionRecovery(
            __ctx.runtime,
            __ctx.now(),
          );
        }
        if (preludeStale()) {
          return;
        }
  
        const [
          recoveryValidation,
          localHierarchy,
        ] = await Promise.all([
          __ctx.runtime.worker.client.validate(),
          __ctx.runtime.worker.client.hierarchy(),
        ]);
        const localConversationIds =
          Object.freeze(
            localHierarchy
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
        const recoveryState =
          await __ctx.inspectLocalRecoveryState(
            __ctx.runtime,
            recoveryValidation.valid,
            localConversationIds,
          );
        if (preludeStale()) {
          return;
        }
        // A ready result is only reported after the refresh below succeeds; until then the
        // previous health and actionability stay in force.
        if (!recoveryState.health.ready) {
          __ctx.localRecoveryHealth =
            recoveryState.health;
          __ctx.recoveryActionable = true;
        }
        requestedConversationIds =
          recoveryState
            .unhealthyConversationIds;
  
        if (recoveryState.health.ready) {
          const recoveryDoneMessage =
            recoveryReconciledIndexReplacement
              ? "Recovery completed the interrupted canonical Archive Index replacement from local files (no ChatGPT requests); the archive is locally healthy."
              : before.ready
                ? "Recovery is not required: the attached archive is already locally healthy."
                : "Recovery completed local transaction reconciliation; no additional conversation-level recovery work remains.";
          try {
            await __ctx.refreshArchiveVisibility();
          } catch (refreshError) {
            // Never report a healthy archive after a failed refresh.
            await __ctx.handleArchiveRefreshFailure(refreshError);
            return;
          }
          recordOperationalActivity({
            category: "filesystem",
            eventType:
              "recovery.no-local-work",
            message:
              before.ready
                ? "Recovery found no recoverable local state."
                : "Recovery reconciled pending local transaction state; no conversation-level recovery work remains.",
          });
          workflowStatus(
            __ctx.manager,
          ).textContent =
            recoveryDoneMessage;
          __ctx.manager.host.dataset.cbmRecoveryResult =
            recoveryReconciledIndexReplacement
              ? "index-replacement-completed"
              : "no-local-work";
          __ctx.refreshWorkflowActionability();
          return;
        }
  
        if (
          requestedConversationIds.length ===
          0
        ) {
          recordOperationalActivity({
            category: "filesystem",
            eventType:
              "recovery.no-conversation-scope",
            severity: "warn",
            message:
              "Recovery detected unhealthy local archive state but no indexed conversation scope can be processed.",
            data: Object.freeze({
              reason:
                recoveryState.health
                  .reason,
            }),
          });
          workflowStatus(
            __ctx.manager,
          ).textContent =
            "Recovery remains required, but no indexed conversation scope can be processed: " +
            recoveryState.health.reason;
          __ctx.refreshWorkflowActionability();
          return;
        }
        // Unhealthy conversations remain: the run phase reuses this Recovery's single claim.
        recoveryContinuesToRun = true;
        // The run phase installs its real Stop and Pause targets and re-enables the controls.
        setRecoveryPreparationControlsLocked(__ctx.manager, false);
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
        recordOperationalActivity({
          category: "error",
          eventType:
            "recovery.local-reconciliation-failed",
          severity: "error",
          message:
            "Local transaction Recovery could not be reconciled safely.",
          data: Object.freeze({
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
        workflowStatus(
          __ctx.manager,
        ).textContent =
          "Recovery could not safely reconcile local transaction state: " +
          __ctx.localRecoveryHealth.reason;
        __ctx.refreshWorkflowActionability();
        return;
      } finally {
        await recoveryPreludeLease
          .release()
          .catch(() => undefined);
        if (!recoveryContinuesToRun) {
          abortRecoveryPrelude();
        }
      }
    }
  
    const runPreparedSource =
      __ctx.preparedSource;
    let releaseRunPreparedSource:
      (() => Promise<void>) | null = null;
    __ctx.optionalDerivedResult = null;
    const archiveLabel =
      __ctx.runtime?.archiveUuid ??
      "No archive identity";
    // The conversation shown on the Current Thread review is the run target.
    // It is captured here once and persisted before any provider request.
    let reviewedCurrentThreadId:
      string | null = null;
    if (
      resumeContext === null &&
      (mode === "full-export" ||
        mode === "incremental-sync" ||
        mode === "current-thread")
    ) {
      const localIds = new Set<string>();
      if (__ctx.runtime !== null) {
        try {
          const hierarchy =
            await __ctx.runtime.worker.client.hierarchy();
          for (const row of hierarchy) {
            if (row.node_type === "conversation") {
              localIds.add(row.canonical_id);
            }
          }
        } catch {
          // The review still states that canonical comparison classifies the rest.
        }
      }
      const currentRoute =
        mode === "current-thread"
          ? currentChatRoute(
              __ctx.windowValue.location,
            )
          : null;
      const currentId =
        currentRoute?.conversationId ??
        null;
      const currentRecord =
        currentId === null
          ? null
          : __ctx.inventory.conversations.find(
              (record) =>
                String(record.identity.id) ===
                currentId,
            ) ?? null;
      const currentProjectNames =
        currentRecord === null
          ? []
          : currentRecord.projectIds.map(
              (projectId) =>
                __ctx.inventory.projects.find(
                  (project) =>
                    String(
                      project.identity.id,
                    ) === String(projectId),
                )?.displayNames[0] ??
                String(projectId),
            );
      const currentContextText =
        currentRoute === null
          ? "unknown (no open conversation)"
          : currentProjectNames.length > 0
            ? "Project " +
              currentProjectNames.join(", ")
            : currentRoute.context ===
                "project"
              ? "ChatGPT Project (" +
                (currentRoute.gizmoSegment ??
                  "unnamed") +
                "); the Project name appears after a scan"
              : currentRoute.context ===
                  "custom-gpt"
                ? "custom GPT (" +
                  (currentRoute.gizmoSegment ??
                    "unnamed") +
                  ")"
                : "none (general chat)";
      const explicitIds =
        mode === "current-thread"
          ? currentId === null
            ? []
            : [currentId]
          : requestedConversationIds;
      const reviewScopeIds =
        mode === "current-thread" ||
        explicitIds.length > 0
          ? explicitIds
          : __ctx.inventory.conversations.map((record) =>
              String(record.identity.id),
            );
      const inventoryAcquiredAtStart =
        explicitIds.length === 0 &&
        __ctx.inventory.conversations.length === 0 &&
        __ctx.liveInventoryConversationIds === null;
      const scopeText =
        mode === "current-thread"
          ? currentId === null
            ? "Current Thread needs an open conversation (a /c/<conversation-id> page, including Project and custom-GPT chats)."
            : "Current Thread backs up one conversation through the canonical archive."
          : explicitIds.length === 0
            ? inventoryAcquiredAtStart && mode === "full-export"
              ? "No signed-in inventory is on screen yet. Confirming starts Full Export, which acquires that inventory when the run starts and then backs up every conversation it finds."
              : inventoryAcquiredAtStart
                ? "No signed-in inventory is on screen yet. Confirming starts Incremental Sync, which acquires that inventory when the run starts and then reconciles every conversation it finds."
                : mode === "full-export"
                  ? "No individual conversations are selected. Confirming exports every conversation in the current inventory."
                  : "No individual conversations are selected. Confirming reconciles every conversation in the current inventory."
            : String(explicitIds.length) +
              " selected conversation(s) will enter this run.";
      const newCount = reviewScopeIds.filter(
        (id) => !localIds.has(id),
      ).length;
      const archivedCount = reviewScopeIds.filter(
        (id) => localIds.has(id),
      ).length;
      const reviewScopeSet = new Set(reviewScopeIds);
      const knownScopeAttachments =
        __ctx.inventory.conversationAttachments.filter(
          (record) =>
            record.conversationIds.some((id) =>
              reviewScopeSet.has(String(id)),
            ),
        ).length;
      const settings = __ctx.runtimeSettings;
      const inheritAttachments =
        settings?.processing.attachmentsInheritParent !==
        false;
      const reviewLines: readonly string[] = [          scopeText,
          "Destination: " + archiveLabel,
          "Permission: " +
            (__ctx.localRecoveryHealth.ready
              ? "local archive health is ready"
              : __ctx.localRecoveryHealth.reason),
          mode === "current-thread"
            ? "Conversation id: " +
              (currentId ?? "missing")
            : "Selected conversations: " +
              (inventoryAcquiredAtStart
                ? "none yet; the run acquires the signed-in inventory at start"
                : String(reviewScopeIds.length) +
                  (explicitIds.length === 0
                    ? " (every conversation in the current inventory)"
                    : "")),
          mode === "current-thread"
            ? "Title: " +
              (currentRecord === null
                ? "title appears after inventory contains this conversation"
                : currentRecord.displayTitles[0] ??
                  currentId ??
                  "untitled")
            : "Project Sources selected: " +
              String(requestedProjectSourceIds.length),
          ...(mode === "current-thread"
            ? [
                "Project context: " +
                  currentContextText,
                "Your Select-tab selection is not changed by this run.",
              ]
            : []),
          "Known attachments in this scope: " +
            String(
              inheritAttachments
                ? knownScopeAttachments
                : requestedAttachmentIds.length,
            ) +
            (inheritAttachments
              ? " (attachments inherit the selected conversations; explicit checkboxes " +
                String(requestedAttachmentIds.length) +
                ")"
              : " (explicit attachment checkboxes only)"),
          "Scan scopes: " +
            (settings?.acquisition.scanScopes.join(", ") ??
              "default"),
          "Retries: immediate " +
            String(
              settings?.acquisition.immediateRetryCount ??
                "default",
            ) +
            " · late rounds " +
            String(
              settings?.acquisition.lateRetryRounds ??
                "default",
            ),
          __ctx.preparedSource === null
            ? "Source: signed-in ChatGPT."
            : "Source order: the signed-in account is scanned first. This prepared import is used only if that scan fails. The counts above describe the inventory now on screen.",
          "New to this archive: " +
            (inventoryAcquiredAtStart && mode !== "current-thread"
              ? "counted after the signed-in inventory is acquired at run start"
              : String(
                  mode === "current-thread"
                    ? currentId !== null &&
                      !localIds.has(currentId)
                      ? 1
                      : 0
                    : newCount,
                )),
          "Already archived, comparison still required: " +
            String(
              mode === "current-thread"
                ? currentId !== null &&
                  localIds.has(currentId)
                  ? 1
                  : 0
                : archivedCount,
            ),
          "Remote missing: " +
            String(
              __ctx.inventory.conversations.length === 0
                ? 0
                : [...localIds].filter(
                    (id) =>
                      !__ctx.inventory.conversations.some(
                        (record) =>
                          String(record.identity.id) ===
                          id,
                      ),
                  ).length,
            ) +
            " archived conversation(s) are absent from the current inventory.",
          "Awaiting canonical comparison: " +
            String(
              mode === "current-thread"
                ? currentId !== null &&
                  localIds.has(currentId)
                  ? 1
                  : 0
                : archivedCount,
            ) +
            ". Unchanged, updated candidate, repair needed, remote older, protected, external modification, and verification needed are subdivisions of that comparison and are counted when the run compares source evidence.",
          "Scheduler spacing ms: " +
            String(
              settings?.acquisition.requestSpacingMs ??
                "default",
            ) +
            " · jitter max ms: " +
            String(
              settings?.acquisition.jitterMaxMs ??
                "default",
            ),
          "Timeouts inventory/conversation/file ms: " +
            String(
              settings?.acquisition.inventoryTimeoutMs ??
                "default",
            ) +
            "/" +
            String(
              settings?.acquisition
                .conversationTimeoutMs ?? "default",
            ) +
            "/" +
            String(
              settings?.acquisition.fileTimeoutMs ??
                "default",
            ),
          "Verification after run: " +
            String(settings?.archive.verifyAfterRun ?? true),
          "Outputs: raw JSON, normalized JSON, Markdown, and DOCX remain mandatory.",
      ];
      // U5-E: the same facts, grouped for reading. Rows are looked up by
      // their exact wording so the flat list and the groups cannot diverge.
      const reviewLine = (prefix: string): string =>
        reviewLines.find((line) => line.startsWith(prefix)) ?? "";
      const awaitingLine = reviewLine("Awaiting canonical comparison: ");
      const awaitingSplit = awaitingLine.indexOf(". ");
      const timeoutValues = [
        settings?.acquisition.inventoryTimeoutMs,
        settings?.acquisition.conversationTimeoutMs,
        settings?.acquisition.fileTimeoutMs,
      ];
      const reviewGroups: readonly ReviewGroup[] = [
        {
          title: "Scope",
          rows: [
            scopeText,
            ...(mode === "current-thread"
              ? [
                  reviewLine("Conversation id: "),
                  reviewLine("Title: "),
                  reviewLine("Project context: "),
                  "Your Select-tab selection is not changed by this run.",
                ]
              : [
                  reviewLine("Selected conversations: "),
                  reviewLine("Project Sources selected: "),
                ]),
            reviewLine("Known attachments in this scope: "),
            reviewLine("Scan scopes: "),
            reviewLine(__ctx.preparedSource === null ? "Source: " : "Source order: "),
          ],
        },
        {
          title: "Destination",
          rows: [
            reviewLine("Destination: "),
            reviewLine("Permission: "),
          ],
        },
        {
          title: "Comparison",
          rows: [
            reviewLine("New to this archive: "),
            reviewLine("Already archived, comparison still required: "),
            reviewLine("Remote missing: "),
            awaitingSplit < 0
              ? awaitingLine
              : {
                  text: awaitingLine.slice(0, awaitingSplit + 1),
                  details: {
                    summary: "What is compared?",
                    text: awaitingLine.slice(awaitingSplit + 2),
                  },
                },
          ],
        },
        {
          title: "Settings used",
          rows: [
            reviewLine("Scheduler spacing ms: "),
            "Timeouts inventory/conversation/file: " +
              formatTimeoutTriplet(timeoutValues),
            reviewLine("Retries: "),
            "Verify after run: " +
              ((settings?.archive.verifyAfterRun ?? true) ? "on" : "off"),
          ],
        },
        {
          title: "Outputs",
          rows: [reviewLine("Outputs: ")],
        },
      ];      const accepted = await __ctx.presentOperatorReview({
        title:
          mode === "current-thread"
            ? "Review Current Thread"
            : mode === "full-export"
              ? "Review Full Export"
              : "Review Incremental Sync",
        confirmLabel: "Start backup",
        allowConfirm:
          mode !== "current-thread" ||
          currentId !== null,
        lines: reviewLines,
        groups: reviewGroups,
      });
      if (!accepted) {
        // A missing/invalid dialog keeps its specific diagnostic; an
        // ordinary Cancel keeps the generic status.
        if (!__ctx.operatorReviewUnavailable) {
          workflowStatus(__ctx.manager).textContent =
            "The run was not started.";
        }
        return;
      }
      if (mode === "current-thread") {
        reviewedCurrentThreadId =
          currentId;
      }
    }
    if (
      mode === "current-thread" &&
      resumeContext === null
    ) {
      if (reviewedCurrentThreadId === null) {
        workflowStatus(__ctx.manager).textContent =
          CURRENT_THREAD_ROUTE_REQUIRED +
          " The run was not started.";
        return;
      }
      // A fresh Current Thread run's scope is exactly the reviewed
      // conversation, never the Select-tab selection.
      requestedConversationIds =
        Object.freeze([
          reviewedCurrentThreadId,
        ]);
    }
    // Claim the single active operation after confirmation and route checks and before any
    // shared run state changes or the archive-lease wait, so a Scan cannot interleave.
    const operationClaim =
      recoveryPreludeClaim ?? __ctx.claimActiveOperation();
    if (operationClaim === null) {
      workflowStatus(__ctx.manager).textContent =
        "Another operation is already running, so the backup was not started.";
      return;
    }
    __ctx.preLeaseRunClaim = operationClaim;
    __ctx.pendingStartValue =
      mode === "recovery" ? "recovery-preparation" : "lease-wait";
    const skipOrder =
      mode === "current-thread"
        ? requestedConversationIds
        : requestedConversationIds.length > 0
          ? requestedConversationIds
          : __ctx.inventory.conversations.map(
              (record) =>
                String(record.identity.id),
            );
    __ctx.activeUserSkip = {
      skipNext: false,
      inFlightId: null,
      orderedIds: [...skipOrder].sort((left, right) =>
        left.localeCompare(right),
      ),
      skipped: new Set<string>(),
      settled: new Set<string>(),
    };
    if (__ctx.laneTimer !== null) {
      window.clearInterval(__ctx.laneTimer);
    }
    // Acquisition-lane values for the conversation in progress. Progress events
    // render the lanes; this 1 s timer keeps the attempt and elapsed time current
    // while a request is still waiting.
    const liveLane: {
      conversationId: string | null;
      startedAtMs: number | null;
      attempt: number | null;
    } = { conversationId: null, startedAtMs: null, attempt: null };
    let runElapsedOriginMs: number | null = null;
    __ctx.laneTimer = window.setInterval(() => {
      __ctx.refreshActiveRunSkipNote();
      const root = __ctx.manager.host.shadowRoot;
      if (root === null) {
        return;
      }
      const runElapsed = root.querySelector<HTMLElement>(
        '[data-cbm-lane="run-elapsed"]',
      );
      if (runElapsed !== null && runElapsedOriginMs !== null) {
        runElapsed.textContent = formatDurationMs(
          Date.now() - runElapsedOriginMs,
        );
      }
      const lane = __ctx.acquisitionClient?.transportLane();
      if (lane === undefined) {
        return;
      }
      const http = root.querySelector<HTMLElement>(
        '[data-cbm-lane="http-status"]',
      );
      const retry = root.querySelector<HTMLElement>(
        '[data-cbm-lane="retry-countdown"]',
      );
      const attempt = root.querySelector<HTMLElement>(
        '[data-cbm-lane="attempt"]',
      );
      const elapsed = root.querySelector<HTMLElement>(
        '[data-cbm-lane="conversation-elapsed"]',
      );
      if (attempt !== null && liveLane.attempt !== null) {
        attempt.textContent = String(liveLane.attempt);
      }
      if (elapsed !== null && liveLane.startedAtMs !== null) {
        elapsed.textContent =
          String(Math.max(0, Date.now() - liveLane.startedAtMs)) +
          " ms";
      }
      if (http !== null) {
        http.textContent =
          lane.lastHttpStatus === null
            ? "no response yet"
            : String(lane.lastHttpStatus);
      }
      if (retry !== null) {
        retry.textContent =
          lane.retryCountdownMs === null
            ? "no retry wait"
            : String(lane.retryCountdownMs) + " ms";
      }
    }, 1000);
    setWorkflowBusy(
      __ctx.manager,
      true,
      __ctx.requestScheduler.isAcquisitionPaused(),
    );
    setActiveOperation(__ctx.manager, {
      kind: "run",
      label: runOperationLabel(mode, resumeContext !== null),
      stage: mode === "recovery" ? "recovery-preparation" : "pending",
      mode,
    });
    if (mode !== "recovery") {
      setLeaseWaitControls(__ctx.manager, true);
    }
    __ctx.refreshWorkflowActionability();
    workflowStatus(__ctx.manager).textContent =
      "Waiting for the archive run lease before the backup starts. No ChatGPT request has been made yet.";
    renderPendingRunOperationalState(
      __ctx.manager,
      mode === "recovery" ? "recovery-preparation" : "lease-wait",
    );
    recordOperationalActivity({
      category: "ui",
      eventType:
        "run.user-requested",
      message:
        "Backup run requested by the user.",
      data: Object.freeze({
        mode,
        selectedCount:
          requestedConversationIds
            .length,
      }),
    });
    __ctx.manager.setWorkflowStage("run");
    __ctx.manager.activateTab("run");
  
    const id =
      resumeContext?.run.runId ??
      runId(
        __ctx.windowValue,
        mode,
      );
    let runStarted = false;
    // B1: the source mode once it is resolved, so terminal renders can name it.
    let knownSourceMode: "live" | "prepared-fallback" | "recovery" | undefined;
    let continuationRun:
      ResumableRunSnapshot | null =
      resumeContext?.run ?? null;
    let durableRunLineageExists =
      resumeContext !== null;
    let activeRuntime:
      ProductionArchiveRuntime | null =
      null;
    let forensicLogger:
      ForensicLogger | null = null;
    let forensicFinalized = false;
    let durableTerminalStatus:
      ReturnType<
        typeof finalStatusFromCompletion
      > | null = null;
    let durableTerminalPublishedAt:
      string | null = null;
    let runStartedAt:
      string | null = null;
    let localProcessing:
      BundledLocalProcessingPool | null =
      null;
    let stopRequested = false;
    // False while the run only waits for the archive lease; no provider or run work exists yet.
    let leaseGranted = false;
    const runAbortController =
      new AbortController();
    __ctx.activeRunStop = () => {
      if (stopRequested) {
        return;
      }
      stopRequested = true;
      runAbortController.abort(
        new Error("operator requested stop"),
      );
      recordOperationalActivity({
        category: "ui",
        eventType:
          "run.stop-requested",
        severity: "warn",
        message:
          "The operator requested that the active backup stop.",
        data: Object.freeze({
          runId: id,
          mode,
        }),
      });
      __ctx.requestScheduler.dispose();
      localProcessing?.dispose();
      workflowStatus(__ctx.manager).textContent = leaseGranted
        ? "Stopping the active backup safely. In-flight work is being settled before the run is terminalized."
        : "Stopping before the backup starts. No ChatGPT request has been made.";
      __ctx.manager.host.dataset.cbmRunStop =
        "requested";
    };
    // Identity of this attempt's shared state, so a lease refusal can undo only
    // what this attempt set and never another operation's controls.
    const ownRunStop = __ctx.activeRunStop;
    const ownLaneTimer = __ctx.laneTimer;
    const ownUserSkip = __ctx.activeUserSkip;
    // Undo only what this attempt set before the lease wait, then release exactly once.
    const unwindPendingRun = (): void => {
      if (__ctx.activeRunStop === ownRunStop) {
        __ctx.activeRunStop = null;
        if (!__ctx.destroyed) {
          if (ownLaneTimer !== null && __ctx.laneTimer === ownLaneTimer) {
            window.clearInterval(__ctx.laneTimer);
            __ctx.laneTimer = null;
          }
          if (__ctx.activeUserSkip === ownUserSkip) {
            __ctx.activeUserSkip = null;
          }
          if (
            stopRequested ||
            __ctx.requestScheduler.isAcquisitionPaused()
          ) {
            __ctx.replaceIdleRequestScheduler();
          }
          setWorkflowBusy(
            __ctx.manager,
            false,
            __ctx.requestScheduler.isAcquisitionPaused(),
          );
          __ctx.clearPendingRunState();
        }
      }
      __ctx.releaseActiveOperation(operationClaim);
    };
  
    let runCountersSnapshot: {
      readonly selected: number;
      readonly completed: number;
      readonly committed: number;
      readonly unchanged: number;
      readonly rejected: number;
      readonly unavailable: number;
      readonly failed: number;
      readonly skipped: number;
    } | null = null;
    const runLease =
      __ctx.runtime === null
        ? null
        : await __ctx.acquireRunLeaseOrExplain(
            __ctx.runtime,
            mode,
          );
    if (runLease === null) {
      __ctx.preLeaseRunClaim = null;
      __ctx.pendingStartValue = null;
      unwindPendingRun();
      __ctx.manager.activateTab("overview");
      __ctx.refreshWorkflowActionability();
      return;
    }
    __ctx.preLeaseRunLease = runLease;
    if (stopRequested || __ctx.destroyed) {
      __ctx.preLeaseRunClaim = null;
      __ctx.pendingStartValue = null;
      __ctx.preLeaseRunLease = null;
      // Stopped (or destroyed) while the lease was pending: nothing may start.
      await runLease.release().catch(() => undefined);
      unwindPendingRun();
      if (!__ctx.destroyed) {
        recordOperationalActivity({
          category: "run",
          eventType: "run.stopped-before-start",
          severity: "warn",
          message:
            "The run was stopped before the archive lease was used; nothing was started.",
          data: Object.freeze({ runId: id, mode }),
        });
        workflowStatus(__ctx.manager).textContent =
          "Stopped before the backup started. Nothing was changed.";
        __ctx.manager.activateTab("overview");
        __ctx.refreshWorkflowActionability();
      }
      return;
    }
    const runPrepareStartedAtMs =
      Date.now();
    runElapsedOriginMs = runPrepareStartedAtMs;
    renderWorkflowRunState(
      __ctx.manager,
      {
        runId: id,
        mode,
        phase: "starting",
        detail:
          resumeContext !== null
            ? "Manual Resume authorized. Reopening the interrupted run lineage and reacquiring only unfinished objects."
            : mode === "recovery"
              ? "Opening the canonical local archive and preparing recovery scope."
              : "Preparing the archive and resolving the signed-in ChatGPT source before canonical object execution begins.",
        ...(requestedConversationIds.length > 0
          ? {
              selected:
                requestedConversationIds.length,
            }
          : {}),
        completed: 0,
        currentObject:
          resumeContext !== null
            ? "Revalidating interrupted run state"
            : mode === "recovery"
              ? "Opening local recovery state"
              : "Resolving signed-in source",
        currentOrdinal: 0,
        elapsedMs: 0,
        etaMs: null,
        ...(mode === "recovery"
          ? {
              sourceMode:
                "recovery" as const,
            }
          : {}),
      },
    );
  
    // Hand-off: from here the run's own try/finally owns the lease and the claim.
    __ctx.preLeaseRunClaim = null;
    __ctx.pendingStartValue = null;
    __ctx.preLeaseRunLease = null;
    leaseGranted = true;
    // The run phase has started: the bar title moves from pending/preparing to in progress.
    if (mode !== "recovery") {
      setLeaseWaitControls(__ctx.manager, false);
    }
    setActiveOperation(__ctx.manager, {
      kind: "run",
      label: runOperationLabel(mode, resumeContext !== null),
      stage: "active",
      mode,
    });
    __ctx.refreshActiveRunSkipNote();
    __ctx.activeOwnedRunId = id;
    try {
      releaseRunPreparedSource =
        runPreparedSource?.retain() ?? null;
      __ctx.refreshWorkflowActionability();
      localProcessing =
        createBundledLocalProcessingPool(
          __ctx.windowValue,
          localProcessingPoolOptionsFromSettings(
            activeSettings,
          ),
        );
      activeRuntime =
        __ctx.runtime;
      if (
        resumeContext !== null
      ) {
        const liveResume =
          (
            await activeRuntime
              .worker.client
              .productionResumableRuns()
          ).find(
            (candidate) =>
              candidate.runId === id,
          ) ?? null;
        const continuation =
          resumeContinuationFromLiveProjection(
            liveResume,
            {
              runId: id,
              mode:
                resumeContext
                  .authorization
                  .mode,
              settingsFingerprint:
                resumeContext
                  .authorization
                  .settingsFingerprint,
            },
          );
        continuationRun =
          continuation.run;
        unfinishedResumeIds =
          continuation.unfinishedConversationIds;
        requestedConversationIds =
          continuation.requestedConversationIds;
        requestedProjectIds =
          continuation.requestedProjectIds;
        requestedAttachmentIds =
          continuation.requestedAttachmentIds;
        requestedProjectSourceIds =
          continuation.requestedProjectSourceIds;
        resumePendingProviderScope =
          continuation.pendingProviderScope;
        resumeNeedsLocalFinalization =
          continuation.needsLocalFinalization;
        runStarted = true;
        if (
          mode === "current-thread" &&
          scopeResolutionFromScope(
            continuation.run.scopeJson,
          ) === "pending-provider-inventory"
        ) {
          // The run was interrupted before its provider scope resolved. Its
          // provisional selectedConversationIds (which the resumable
          // projection also surfaces as pending items) is trusted only when
          // it is the durable reviewed target. A legacy run without that
          // target throws a non-resumable error, and the failure path closes
          // it as FAILED before any provider request.
          const reviewedTarget =
            currentThreadResumeTargetFromScope(
              continuation.run.scopeJson,
            );
          requestedConversationIds =
            Object.freeze([
              reviewedTarget,
            ]);
          unfinishedResumeIds =
            Object.freeze(
              unfinishedResumeIds.filter(
                (conversationId) =>
                  conversationId ===
                  reviewedTarget,
              ),
            );
        }
      }
      const forensicReplayBoundary =
        operationalActivityStats()
          .lastSequence ?? 0;
      const attemptStartedAt =
        __ctx.now();
      runStartedAt =
        attemptStartedAt;
      const startedAt =
        continuationRun?.startedAt ??
        attemptStartedAt;
      forensicLogger =
        await openForensicLogger(
          activeRuntime.filesystem,
          {
            runId: id,
            attemptId:
              resumeContext === null
                ? "attempt-1"
                : resumeContext
                    .authorization
                    .interactionId,
            attemptReason:
              resumeContext === null
                ? mode
                : "manual-resume:" +
                  mode,
            startedAt:
              attemptStartedAt,
          },
        );
      await attachOperationalActivityLogger(
        forensicLogger,
        {
          replayAfterActivitySequence:
            forensicReplayBoundary,
        },
      );
      recordOperationalActivity({
        category: "logger",
        eventType:
          "logger.operational-activity-attached",
        message:
          "Session-wide operational activity journal attached to the durable run logger.",
        data: Object.freeze({
          runId: id,
          mode,
        }),
      });
      await forensicLogger.record({
        category: "run",
        eventType:
          "run.production-started",
        occurredAt:
          runStartedAt,
        severity: "info",
        message:
          "Production live-first workflow started.",
        data: Object.freeze({
          mode,
          liveAcquisition:
            LIVE_ACQUISITION_RELEASE_STATUS,
        }),
      });
  
      const backupCompletePrecondition =
        resumeContext === null
          ? await verifyBackupCompletePrecondition(
              activeRuntime,
              id,
            )
          : backupCompletePreconditionFromScope(
                continuationRun!
                  .scopeJson,
              ) ??
              await verifyBackupCompletePrecondition(
                activeRuntime,
                id,
              );
  
      if (resumeContext === null) {
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "catalog.run-index-start",
          message:
            "Persisting provisional production run lineage before provider-facing acquisition.",
          data: Object.freeze({
            runId: id,
            mode,
            requestedCount:
              requestedConversationIds.length,
          }),
        });
        await activeRuntime.persistIndexMutation(
          id + "-start",
          () =>
            activeRuntime!.worker.client
              .startProductionRun({
                runId: id,
                mode,
                startedAt,
                scopeJson:
                  JSON.stringify({
                    mode,
                    selectedConversationIds:
                      requestedConversationIds,
                    ...(mode === "current-thread"
                      ? {
                          [CURRENT_THREAD_TARGET_SCOPE_KEY]:
                            currentThreadTargetFromRequest(
                              requestedConversationIds,
                            ),
                        }
                      : {}),
                    selectedProjectIds:
                      requestedProjectIds,
                    selectedAttachmentIds:
                      requestedAttachmentIds,
                    selectedProjectSourceIds:
                      requestedProjectSourceIds,
                    scopeResolution:
                      mode === "recovery"
                        ? "pending-local-recovery"
                        : "pending-provider-inventory",
                    backupCompletePrecondition,
                    sourceRef: null,
                    liveAcquisition:
                      LIVE_ACQUISITION_RELEASE_STATUS,
                    sourceMode:
                      mode === "recovery"
                        ? "recovery"
                        : "pending",
                    runtimeSettingsSnapshot:
                      activeSettings,
                    resumeCompatibilitySettings:
                      activeResumeCompatibilitySettings,
                  }),
                settingsFingerprint:
                  activeSettingsFingerprint,
              }),
        );
        durableRunLineageExists = true;
        runStarted = true;
        await invalidateBackupCompleteMarker(
          activeRuntime,
          id,
        );
      }
  
      const resolvedSource =
        resumeNeedsLocalFinalization
          ? Object.freeze({
              source: null,
              progressiveLiveSource: null,
              sourceRef: null,
              inventory:
                reconcileArchiveInventory(
                  Object.freeze([]),
                ),
              sourceMode:
                "recovery" as const,
              selectedConversationIds:
                Object.freeze(
                  [] as string[],
                ),
              selectedAttachmentIds:
                Object.freeze(
                  [] as string[],
                ),
              selectedProjectSourceIds:
                Object.freeze(
                  [] as string[],
                ),
              persistedProjectSources:
                Object.freeze(
                  [] as PersistedProductionProjectSource[],
                ),
            })
          : await __ctx.resolveLiveFirstSource(
              mode,
              id,
              requestedConversationIds,
              requestedProjectIds,
              requestedAttachmentIds,
              requestedProjectSourceIds,
              activeSettings,
              localProcessing.pool,
              runPreparedSource,
              resumeContext
                ?.authorization ??
                null,
              runAbortController.signal,
              (status) => {
                if (stopRequested) return;
                renderWorkflowRunState(
                  __ctx.manager,
                  {
                    runId: id,
                    mode,
                    phase: "starting",
                    detail: status.text,
                    ...(requestedConversationIds.length > 0
                      ? {
                          selected:
                            requestedConversationIds.length,
                        }
                      : {}),
                    completed: 0,
                    currentObject:
                      status.rateLimited
                        ? "Resolving signed-in source (rate-limited by ChatGPT)"
                        : "Resolving signed-in source",
                    currentOrdinal: 0,
                    elapsedMs:
                      Date.now() -
                      runPrepareStartedAtMs,
                    etaMs: null,
                  },
                );
              },
            );
      if (stopRequested) {
        const stopError =
          new Error(
            "operator requested stop",
          ) as Error & {
            code: string;
          };
        stopError.code =
          "OPERATOR_STOP_REQUESTED";
        throw stopError;
      }
      const runInventory =
        resolvedSource.inventory;
      if (mode !== "current-thread") {
        // Current Thread keeps its one-conversation inventory local to the
        // run; the operator's scanned inventory stays in place.
        __ctx.inventory = runInventory;
      }
      const source =
        resolvedSource.source;
      const progressiveLiveSource =
        resolvedSource.progressiveLiveSource;
      const selected =
        resolvedSource
          .selectedConversationIds;
      knownSourceMode = resolvedSource.sourceMode;
      __ctx.manager.host.dataset
        .cbmRunSource =
        resolvedSource.sourceMode;
      recordOperationalActivity({
        category: "acquisition",
        eventType:
          "acquisition.source-resolved",
        message:
          "Run source resolution completed.",
        data: Object.freeze({
          mode,
          sourceMode:
            resolvedSource.sourceMode,
          selectedCount:
            resolvedSource
              .selectedConversationIds
              .length,
          sourceRef:
            resolvedSource.sourceRef,
        }),
      });
      await forensicLogger.record({
        category: "acquisition",
        eventType:
          "source.production-resolved",
        occurredAt: __ctx.now(),
        severity: "info",
        message:
          resolvedSource.sourceMode ===
          "live"
            ? "Signed-in ChatGPT source resolved."
            : resolvedSource.sourceMode ===
                "prepared-fallback"
              ? "Prepared import fallback resolved after live acquisition was unavailable."
              : "Recovery is operating on local archive state.",
        data: Object.freeze({
          mode,
          sourceMode:
            resolvedSource.sourceMode,
          sourceRef:
            resolvedSource.sourceRef,
        }),
      });
  
      const persistSourceProblems =
        async (
          prepared:
            PreparedImportSource,
          mutationSuffix: string,
        ): Promise<void> => {
          const sourceProblems =
            prepared.result.diagnostics.filter(
              (diagnostic) =>
                diagnostic.code ===
                  "LIVE_CONVERSATION_FETCH_FAILED" ||
                diagnostic.code ===
                  "LIVE_CONVERSATION_DEFERRED",
            );
          if (sourceProblems.length === 0) {
            return;
          }
          await activeRuntime!.persistIndexMutation(
            id +
              "-source-problems-" +
              mutationSuffix,
            async () => {
              for (
                const diagnostic of
                  sourceProblems
              ) {
                const conversationId =
                  diagnostic.sourcePath ??
                  "unknown-conversation";
                const httpStatus =
                  diagnostic.httpStatus ??
                  null;
                const isHttp5xx =
                  httpStatus !== null &&
                  httpStatus >= 500 &&
                  httpStatus <= 599;
                await activeRuntime!.worker.client
                  .recordProductionProblem({
                    category:
                      isHttp5xx
                        ? "conversation-http-5xx"
                        : "conversation-source-failure",
                    severity:
                      diagnostic.code ===
                        "LIVE_CONVERSATION_FETCH_FAILED"
                        ? "ERROR"
                        : "WARNING",
                    state:
                      diagnostic.code ===
                        "LIVE_CONVERSATION_DEFERRED"
                        ? "DEFERRED"
                        : "OPEN",
                    retryEligible:
                      diagnostic.retryEligible ??
                      true,
                    occurredAt: __ctx.now(),
                    runId: id,
                    attemptNumber:
                      diagnostic.attemptNumber ??
                      1,
                    httpStatus,
                    errorCode:
                      diagnostic.errorCode ??
                      diagnostic.code,
                    errorMessage:
                      diagnostic.detail,
                    retryState:
                      diagnostic.retryState ??
                      (
                        diagnostic.code ===
                          "LIVE_CONVERSATION_DEFERRED"
                          ? "deferred"
                          : "retry-exhausted"
                      ),
                    evidenceIds:
                      Object.freeze([]),
                    context:
                      Object.freeze({
                        conversationId,
                        conversationTitle:
                          conversationId,
                        scope: null,
                        projectId: null,
                        projectName: null,
                        archiveRelpath:
                          null,
                      }),
                  });
              }
            },
          );
        };
  
      if (source !== null) {
        await persistSourceProblems(
          source,
          "initial",
        );
      }
  
      const engineForSource = (
        engineSource:
          PreparedImportSource | null,
      ): CanonicalArchiveObjectEnginePort =>
        createProductionCanonicalEngine({
          runtime: activeRuntime!,
          source: engineSource,
          now: __ctx.now,
          collisionDecision:
            __ctx.collisionDecision.port,
          localProcessingPool:
            localProcessing!.pool,
        });
      const engine:
        CanonicalArchiveObjectEnginePort | null =
        progressiveLiveSource === null
          ? engineForSource(source)
          : null;
      const preservedResumeItems =
        new Map(
          (
            continuationRun?.items ??
            []
          )
            .filter(
              (item) =>
                item.classification ===
                "completed",
            )
            .map((item) => [
              item.conversationId,
              item,
            ]),
        );
      const attemptNumberByConversation =
        new Map<string, number>();
      const resolvedScopeConversationIds =
        selected.length > 0
          ? Object.freeze([
              ...selected,
            ])
          : Object.freeze(
              runInventory.conversations.map(
                (record) =>
                  String(
                    record.identity.id,
                  ),
              ),
            );
      const workflowSelectedConversationIds =
        resumeContext === null ||
        resumePendingProviderScope
          ? resolvedScopeConversationIds
          : unfinishedResumeIds;
      if (__ctx.activeUserSkip !== null) {
        const engineOrder = [
          ...workflowSelectedConversationIds,
        ].sort((left, right) =>
          left.localeCompare(right),
        );
        __ctx.activeUserSkip.orderedIds.splice(
          0,
          __ctx.activeUserSkip.orderedIds.length,
          ...engineOrder,
        );
        __ctx.refreshActiveRunSkipNote();
      }
      const workflowEngine:
        CanonicalArchiveObjectEnginePort =
        Object.freeze({
          ...(progressiveLiveSource === null
            ? {}
            : {
                deferredRetryController:
                  progressiveLiveSource
                    .deferredRetryController,
              }),
          async processConversation(
            request:
              Parameters<
                CanonicalArchiveObjectEnginePort[
                  "processConversation"
                ]
              >[0],
          ) {
            const conversationId =
              String(
                request.selection
                  .conversationId,
              );
            const prior =
              preservedResumeItems.get(
                conversationId,
              );
            if (prior !== undefined) {
              return preservedResumeResult(
                prior,
                request.selection
                  .conversationId,
              );
            }
  
            const attemptState =
              await activeRuntime!.persistIndexMutation(
                id +
                  "-attempt-" +
                  String(request.ordinal) +
                  "-start",
                () =>
                  activeRuntime!.worker.client
                    .startProductionRunItemAttempt({
                      runId: id,
                      conversationId,
                    }),
              );
            attemptNumberByConversation.set(
              conversationId,
              attemptState.attemptCount,
            );
            if (liveLane.conversationId === conversationId) {
              liveLane.attempt = attemptState.attemptCount;
            }
  
            let progressiveLease:
              ProgressiveProductionLiveSourceLease | null =
              null;
            try {
              let activeEngine =
                engine;
              if (
                progressiveLiveSource !==
                null
              ) {
                const lease =
                  await progressiveLiveSource
                    .acquireConversation(
                      conversationId,
                    );
                progressiveLease =
                  lease;
                await persistSourceProblems(
                  lease.source,
                  "conversation-" +
                    String(
                      request.ordinal,
                    ),
                );
                activeEngine =
                  engineForSource(
                    lease.source,
                  );
              }
              if (activeEngine === null) {
                throw new Error(
                  "production canonical engine is unavailable for the resolved source mode",
                );
              }
  
              const result =
                await activeEngine
                  .processConversation(
                    request,
                  );
              const terminalDisposition =
                result.terminalDisposition;
              if (
                terminalDisposition !==
                  "COMMITTED" &&
                terminalDisposition !==
                  "UNCHANGED" &&
                terminalDisposition !==
                  "SKIPPED"
              ) {
                const failedStatus:
                  | "REJECTED"
                  | "UNAVAILABLE"
                  | "FAILED" =
                  terminalDisposition ===
                    "REJECTED"
                    ? "REJECTED"
                    : terminalDisposition ===
                        "UNAVAILABLE"
                      ? "UNAVAILABLE"
                      : "FAILED";
                await activeRuntime!.persistIndexMutation(
                  id +
                    "-attempt-" +
                    String(request.ordinal) +
                    "-settle",
                  () =>
                    activeRuntime!.worker.client
                      .settleProductionRunItemAttempt({
                        runId: id,
                        conversationId,
                        status:
                          failedStatus,
                        candidateClass:
                          result
                            .comparisonDisposition,
                        // Round 4: a verifier rejection carries an explicit
                        // code instead of whichever evidence id came first.
                        errorCode:
                          failedStatus === "REJECTED" &&
                          result.comparisonDisposition ===
                            "HOLD_UNCERTAIN" &&
                          (result.verificationState === "FAIL" ||
                            result.verificationState === "WARN")
                            ? "VERIFICATION_REJECTED"
                            : result.evidenceIds[0] ??
                              null,
                      }),
                );
              }
              return result;
            } catch (error) {
              const errorCode =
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
                  : error instanceof Error
                    ? error.name
                    : "UNKNOWN_ENGINE_FAILURE";
              const deferredLiveFailure =
                progressiveLiveSource !== null &&
                errorCode ===
                  "SOURCE_CONVERSATION_MISSING" &&
                (
                  progressiveLease === null ||
                  progressiveLease.source.result.diagnostics.some(
                    (diagnostic) =>
                      diagnostic.sourcePath ===
                        conversationId &&
                      diagnostic.retryEligible === true,
                  )
                );
              const effectiveErrorCode =
                deferredLiveFailure
                  ? "LIVE_CONVERSATION_DEFERRED"
                  : errorCode;
              const surfacedError =
                deferredLiveFailure &&
                error instanceof Error
                  ? Object.assign(error, {
                      code:
                        "LIVE_CONVERSATION_DEFERRED",
                    })
                  : error;
              const cancelled =
                stopRequested ||
                errorCode ===
                  "REMOTE_REQUEST_CANCELLED" ||
                errorCode ===
                  "LOCAL_PROCESSING_CANCELLED";
              try {
                await activeRuntime!.persistIndexMutation(
                  id +
                    "-attempt-" +
                    String(request.ordinal) +
                    (
                      cancelled
                        ? "-cancelled"
                        : "-failed"
                    ),
                  () =>
                    activeRuntime!.worker.client
                      .settleProductionRunItemAttempt({
                        runId: id,
                        conversationId,
                        status:
                          cancelled
                            ? "CANCELLED"
                            : "FAILED",
                        candidateClass:
                          cancelled
                            ? "OPERATOR_CANCELLED"
                            : "ENGINE_FAILURE",
                        errorCode:
                          cancelled
                            ? "OPERATOR_STOP_REQUESTED"
                            : effectiveErrorCode,
                      }),
                );
              } catch {
                // Preserve the primary engine failure. The durable RUNNING
                // attempt remains explicitly resumable if settlement cannot
                // itself be published.
              }
              throw surfacedError;
            } finally {
              if (
                progressiveLease !==
                null
              ) {
                await progressiveLease
                  .release();
                const workingSet =
                  progressiveLiveSource!
                    .snapshot();
                recordOperationalActivity({
                  category:
                    "acquisition",
                  eventType:
                    "acquisition.live-working-set-settled",
                  message:
                    "Progressive signed-in source released the settled conversation working set.",
                  data:
                    Object.freeze({
                      totalConversationCount:
                        workingSet
                          .totalConversationCount,
                      startedConversationCount:
                        workingSet
                          .startedConversationCount,
                      settledConversationCount:
                        workingSet
                          .settledConversationCount,
                      failedAcquisitionCount:
                        workingSet
                          .failedAcquisitionCount,
                      activeLeaseCount:
                        workingSet
                          .activeLeaseCount,
                      retainedCandidateCount:
                        workingSet
                          .retainedCandidateCount,
                      peakRetainedCandidateCount:
                        workingSet
                          .peakRetainedCandidateCount,
                    }),
                });
              }
            }
          },
        });
  
      const providerTelemetry = () => {
        const snapshot =
          __ctx.requestScheduler.snapshot();
        return Object.freeze({
          queued: snapshot.queued,
          running: snapshot.running,
          succeeded: snapshot.succeeded,
          failed: snapshot.failed,
          cancelled: snapshot.cancelled,
          totalAdmissions:
            snapshot.totalAdmissions,
          pacingDelayMs:
            snapshot.pacingDelayMs,
          adaptiveSlowdownLevel:
            snapshot.adaptiveSlowdownLevel,
          acquisitionPaused:
            __ctx.requestScheduler.isAcquisitionPaused(),
        });
      };
  
      const processingTelemetry = () => {
        const snapshot =
          localProcessing!.pool.snapshot();
        return Object.freeze({
          configuredConcurrency:
            snapshot.configuredConcurrency,
          configuredBufferItems:
            snapshot.configuredBufferItems,
          configuredBufferBytes:
            snapshot.configuredBufferBytes,
          bufferedItems:
            snapshot.bufferedItems,
          bufferedBytes:
            snapshot.bufferedBytes,
          queued: snapshot.queued,
          running: snapshot.running,
          succeeded: snapshot.succeeded,
          failed: snapshot.failed,
          cancelled: snapshot.cancelled,
        });
      };
  
      const runStartedAtMs = Date.now();
      const preservedCompletedCount =
        continuationRun?.counts.completed ??
        0;
      const totalObjectsForProgress =
        continuationRun?.counts.total ??
        workflowSelectedConversationIds.length;
      let objectStartedAtMs =
        runStartedAtMs;
      let newlyCompletedObjects = 0;
      let completedObjects =
        preservedCompletedCount;
      let committedObjects = 0;
      let unchangedObjects = 0;
      let rejectedObjects = 0;
      let unavailableObjects = 0;
      let failedObjects = 0;
      // Round 6: deferred live failures are waiting for a late retry round,
      // not failed, until the run settles.
      let retryWaitingObjects = 0;
      let skippedObjects = 0;
      let settledDurationTotalMs = 0;
      const latestProgressExecutionByConversation =
        new Map<string, WorkflowObjectExecution>();
  
      const applyProgressExecutionContribution = (
        execution: WorkflowObjectExecution,
        direction: 1 | -1,
      ): void => {
        if (
          execution.kind ===
          "engine-failure"
        ) {
          if (execution.errorCode === "LIVE_CONVERSATION_DEFERRED") {
            retryWaitingObjects += direction;
          } else {
            failedObjects += direction;
          }
          return;
        }
        switch (
          execution.result
            .terminalDisposition
        ) {
          case "COMMITTED":
            committedObjects += direction;
            break;
          case "UNCHANGED":
            unchangedObjects += direction;
            break;
          case "REJECTED":
            rejectedObjects += direction;
            break;
          case "UNAVAILABLE":
            unavailableObjects += direction;
            break;
          case "SKIPPED":
            skippedObjects += direction;
            break;
          case "FAILED":
            failedObjects += direction;
            break;
        }
      };
  
      const observeWorkflowProgress = (
        event: ArchiveWorkflowProgressEvent,
      ): void => {
        const nowMs = Date.now();
        const conversationId =
          String(
            event.selection
              .conversationId,
          );
        const preserved =
          preservedResumeItems.has(
            conversationId,
          );
        if (
          event.phase ===
          "object-start"
        ) {
          if (preserved) {
            recordOperationalActivity({
              category: "processing",
              eventType:
                "processing.object-preserved",
              message:
                "Previously terminal Resume object was preserved without new processing.",
              data: Object.freeze({
                runId: id,
                conversationId,
                priorAttemptCount:
                  preservedResumeItems.get(
                    conversationId,
                  )?.attemptCount ??
                  null,
              }),
            });
          } else {
            objectStartedAtMs = nowMs;
            liveLane.conversationId = conversationId;
            liveLane.startedAtMs = nowMs;
            liveLane.attempt =
              attemptNumberByConversation.get(conversationId) ===
              undefined
                ? null
                : attemptNumberByConversation.get(conversationId)! + 1;
            recordOperationalActivity({
              category: "processing",
              eventType:
                "processing.object-started",
              message:
                "Canonical object processing started.",
              data: Object.freeze({
                runId: id,
                conversationId,
                ordinal:
                  event.ordinal,
                total:
                  totalObjectsForProgress,
              }),
            });
          }
        } else {
          __ctx.activeUserSkip?.settled.add(
            conversationId,
          );
          if (liveLane.conversationId === conversationId) {
            liveLane.startedAtMs = null;
          }
          if (preserved) {
            completedObjects =
              Math.max(
                completedObjects,
                preservedCompletedCount,
              );
          }
          const execution =
            event.execution;
          if (
            !preserved &&
            execution !== null
          ) {
            const previousExecution =
              latestProgressExecutionByConversation
                .get(conversationId);
            if (
              previousExecution === undefined
            ) {
              settledDurationTotalMs +=
                Math.max(
                  0,
                  nowMs -
                    objectStartedAtMs,
                );
            } else {
              applyProgressExecutionContribution(
                previousExecution,
                -1,
              );
            }
            latestProgressExecutionByConversation
              .set(
                conversationId,
                execution,
              );
            newlyCompletedObjects =
              latestProgressExecutionByConversation
                .size;
            completedObjects =
              preservedCompletedCount +
              newlyCompletedObjects;
            applyProgressExecutionContribution(
              execution,
              1,
            );
          } else if (
            preserved &&
            execution !== null
          ) {
            applyProgressExecutionContribution(
              execution,
              1,
            );
          }
          if (
            execution?.kind ===
            "engine-failure"
          ) {
            const deferredForRetry =
              execution.errorCode ===
              "LIVE_CONVERSATION_DEFERRED";
            recordOperationalActivity({
              category: deferredForRetry
                ? "api"
                : "error",
              eventType: deferredForRetry
                ? "processing.object-deferred-for-retry"
                : "processing.object-engine-failed",
              severity: deferredForRetry
                ? "warn"
                : "error",
              message: deferredForRetry
                ? "Conversation deferred for a late retry round (not a failure yet)."
                : "Canonical object engine failed.",
              data: Object.freeze({
                errorCode:
                  execution.errorCode ??
                  null,
                runId: id,
                conversationId:
                  String(
                    event.selection
                      .conversationId,
                  ),
                errorName:
                  execution.errorName,
                errorMessage:
                  execution.errorMessage,
              }),
            });
          } else if (
            execution?.kind ===
            "engine-result"
          ) {
            recordOperationalActivity({
              category: "verification",
              eventType:
                "verification.object-settled",
              severity:
                execution.result
                  .terminalDisposition ===
                  "COMMITTED" ||
                execution.result
                  .terminalDisposition ===
                  "UNCHANGED"
                  ? "info"
                  : "warn",
              message:
                "Canonical object verification and execution settled.",
              data: Object.freeze({
                runId: id,
                conversationId:
                  String(
                    event.selection
                      .conversationId,
                  ),
                terminalDisposition:
                  execution.result
                    .terminalDisposition,
                comparisonDisposition:
                  execution.result
                    .comparisonDisposition,
                transactionState:
                  execution.result
                    .transactionState,
                outputState:
                  execution.result
                    .outputState,
                indexState:
                  execution.result
                    .indexState,
                verificationState:
                  execution.result
                    .verificationState,
                commitId:
                  execution.result
                    .commitId,
                evidenceIds:
                  execution.result
                    .evidenceIds,
              }),
            });
          }
        }
        const elapsedMs =
          Math.max(
            0,
            nowMs -
              runStartedAtMs,
          );
        const averageMs =
          newlyCompletedObjects > 0
            ? settledDurationTotalMs /
              newlyCompletedObjects
            : null;
        const etaMs =
          averageMs === null
            ? null
            : Math.max(
                0,
                averageMs *
                  (totalObjectsForProgress -
                    completedObjects),
              );
        runCountersSnapshot = Object.freeze({
          selected: totalObjectsForProgress,
          completed: completedObjects,
          committed: committedObjects,
          unchanged: unchangedObjects,
          rejected: rejectedObjects,
          unavailable: unavailableObjects,
          failed: failedObjects,
          skipped: skippedObjects,
        });
        renderWorkflowRunState(
          __ctx.manager,
          {
            runId: id,
            mode,
            phase: "running",
            detail:
              "Canonical object execution is flowing through comparison, transaction, outputs, index, and independent verification.",
            selected:
              totalObjectsForProgress,
            completed:
              completedObjects,
            currentObject:
              event.selection
                .displayTitles[0] ??
              String(
                event.selection
                  .conversationId,
              ),
            currentOrdinal:
              Math.min(
                totalObjectsForProgress,
                preservedCompletedCount +
                  event.ordinal +
                  1,
              ),
            elapsedMs,
            etaMs,
            committed:
              committedObjects,
            unchanged:
              unchangedObjects,
            rejected:
              rejectedObjects,
            unavailable:
              unavailableObjects,
            failed:
              failedObjects,
            retryWaiting:
              retryWaitingObjects,
            skipped:
              skippedObjects,
            sourceMode:
              resolvedSource.sourceMode,
            provider:
              providerTelemetry(),
            processing:
              processingTelemetry(),
            lanes: [
              [
                "Run id",
                id,
              ],
              [
                "Mode",
                mode,
              ],
              [
                "Conversation",
                event.selection.displayTitles[0] ??
                  "untitled",
              ],
              [
                "Conversation id",
                String(event.selection.conversationId),
              ],
              [
                "Project ids",
                event.selection.projectIds.join(", ") ||
                  "General",
              ],
              [
                "Attempt",
                // The durable attempt number of this conversation, not its
                // position in the run (that is the "Object N of M" line).
                laneAttemptText(
                  preserved
                    ? (preservedResumeItems.get(conversationId)
                        ?.attemptCount ?? null)
                    : event.phase === "object-start"
                      ? liveLane.attempt
                      : (attemptNumberByConversation.get(
                          conversationId,
                        ) ?? null),
                ),
              ],
              [
                // Transport-wide: the status of the most recent provider
                // response, which can belong to an earlier request.
                "Last HTTP status",
                __ctx.acquisitionClient === null ||
                __ctx.acquisitionClient.transportLane()
                  .lastHttpStatus === null
                  ? "no response yet"
                  : String(
                      __ctx.acquisitionClient.transportLane()
                        .lastHttpStatus,
                    ),
              ],
              [
                "Conversation elapsed",
                String(Math.max(0, nowMs - objectStartedAtMs)) +
                  " ms",
              ],
              [
                "Retry countdown",
                __ctx.acquisitionClient === null ||
                __ctx.acquisitionClient.transportLane()
                  .retryCountdownMs === null
                  ? "no retry wait"
                  : String(
                      __ctx.acquisitionClient.transportLane()
                        .retryCountdownMs,
                    ) + " ms",
              ],
              [
                "Jitter / pacing",
                String(
                  providerTelemetry().pacingDelayMs ?? 0,
                ) + " ms",
              ],
              [
                "Global cooldown",
                "level " +
                  String(
                    providerTelemetry()
                      .adaptiveSlowdownLevel,
                  ),
              ],
              [
                "Worker concurrency",
                String(
                  processingTelemetry()
                    .configuredConcurrency,
                ),
              ],
              [
                "Transaction id",
                event.execution?.kind === "engine-result"
                  ? event.execution.result.commitId ??
                    "not committed in this phase"
                  : "not committed in this phase",
              ],
              [
                "Relative path",
                event.selection.archiveRelpath ??
                  "assigned during commit",
              ],
              [
                "Logger health",
                forensicLogger === null
                  ? "not attached"
                  : "attached",
              ],
              [
                "Acquisition pause",
                __ctx.requestScheduler.isAcquisitionPaused()
                  ? "paused — local processing continues"
                  : "scheduling",
              ],
            ],
          },
        );
      };
  
      renderWorkflowRunState(
        __ctx.manager,
        {
          runId: id,
          mode,
          phase: "starting",
          detail:
            "Opening canonical run state under the archive-wide writer lease.",
          selected:
            workflowSelectedConversationIds.length,
          completed:
            continuationRun?.counts.completed ??
            0,
          currentObject: null,
          currentOrdinal: 0,
          elapsedMs:
            Date.now() - runPrepareStartedAtMs,
          etaMs: null,
          sourceMode:
            resolvedSource.sourceMode,
          provider:
            providerTelemetry(),
          processing:
            processingTelemetry(),
        },
      );
  
      if (
        resumeContext === null ||
        resumePendingProviderScope
      ) {
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "catalog.run-index-scope-resolved",
          message:
            "Refining the existing production run scope after source resolution without changing its lineage.",
          data: Object.freeze({
            runId: id,
            mode,
            selectedCount:
              workflowSelectedConversationIds.length,
            sourceMode:
              resolvedSource.sourceMode,
            resumedPendingScope:
              resumePendingProviderScope,
          }),
        });
        await activeRuntime.persistIndexMutation(
          id + "-scope",
          () =>
            activeRuntime!.worker.client
              .updateProductionRunScope({
                runId: id,
                scopeJson:
                  JSON.stringify({
                    mode,
                    selectedConversationIds:
                      workflowSelectedConversationIds,
                    ...(mode === "current-thread"
                      ? {
                          [CURRENT_THREAD_TARGET_SCOPE_KEY]:
                            currentThreadTargetFromRequest(
                              requestedConversationIds,
                            ),
                        }
                      : {}),
                    selectedProjectIds:
                      requestedProjectIds,
                    selectedAttachmentIds:
                      resolvedSource
                        .selectedAttachmentIds,
                    selectedProjectSourceIds:
                      resolvedSource
                        .selectedProjectSourceIds,
                    scopeResolution:
                      "resolved",
                    backupCompletePrecondition,
                    sourceRef:
                      resolvedSource.sourceRef,
                    liveAcquisition:
                      LIVE_ACQUISITION_RELEASE_STATUS,
                    sourceMode:
                      resolvedSource.sourceMode,
                    ...resumeSettingsEvidence,
                  }),
              }),
        );
      }
  
      if (resumeContext !== null) {
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "catalog.run-index-resume",
          message:
            "Manual Resume preserved the existing canonical run row and lineage.",
          data: Object.freeze({
            runId: id,
            mode,
            selectedCount:
              workflowSelectedConversationIds.length,
            priorCompleted:
              continuationRun!.counts
                .completed,
            priorFailed:
              continuationRun!.counts
                .failed,
            priorPending:
              continuationRun!.counts
                .pending,
            resumedPendingScope:
              resumePendingProviderScope,
          }),
        });
        await invalidateBackupCompleteMarker(
          activeRuntime,
          id,
        );
      }
  
      renderWorkflowRunState(
        __ctx.manager,
        {
          runId: id,
          mode,
          phase: "running",
          detail:
            "Canonical T021 object execution is active through T018 comparison, T052 coordination, T006 promotion, independent verification, and the SQLite worker.",
          selected:
            workflowSelectedConversationIds.length,
          completed:
            continuationRun?.counts.completed ??
            0,
          currentObject: null,
          currentOrdinal: 0,
          elapsedMs:
            Date.now() -
            runStartedAtMs,
          etaMs: null,
          sourceMode:
            resolvedSource.sourceMode,
          provider:
            providerTelemetry(),
          processing:
            processingTelemetry(),
        },
      );
  
      let report:
        ArchiveWorkflowRunReport;
      if (
        resumeNeedsLocalFinalization &&
        resumeContext !== null
      ) {
        report =
          preservedResumeReport(
            continuationRun!,
          );
        recordOperationalActivity({
          category: "processing",
          eventType:
            "workflow.resume-local-finalization",
          message:
            "All durable run items were already terminal, so Manual Resume reconstructed the settled T021 report locally without provider replay.",
          data: Object.freeze({
            runId: id,
            mode,
            selected:
              report.summary.selected,
          }),
        });
      } else {
        switch (mode) {
        case "full-export":
          report =
            await runFullExport(
              {
                runId: id,
                inventory:
                  runInventory,
                ...(__ctx.activeUserSkip === null
                  ? {}
                  : { userSkip: __ctx.activeUserSkip }),
                ...(workflowSelectedConversationIds.length === 0
                  ? {}
                  : {
                      selectedConversationIds:
                        workflowSelectedConversationIds,
                    }),
              },
              workflowEngine,
              observeWorkflowProgress,
            );
          break;
        case "incremental-sync":
          report =
            await runIncrementalSync(
              {
                runId: id,
                inventory:
                  runInventory,
                ...(__ctx.activeUserSkip === null
                  ? {}
                  : { userSkip: __ctx.activeUserSkip }),
                ...(workflowSelectedConversationIds.length === 0
                  ? {}
                  : {
                      selectedConversationIds:
                        workflowSelectedConversationIds,
                    }),
              },
              workflowEngine,
              observeWorkflowProgress,
            );
          break;
        case "current-thread": {
          const conversationId =
            resumeContext === null
              ? currentThreadTargetFromRequest(
                  requestedConversationIds,
                )
              : selected[0] ??
                requestedConversationIds[0] ??
                null;
          if (
            conversationId === null
          ) {
            throw new Error(
              CURRENT_THREAD_ROUTE_REQUIRED,
            );
          }
          report =
            await runCurrentThread(
              {
                runId: id,
                inventory:
                  runInventory,
                conversationId,
                ...(__ctx.activeUserSkip === null
                  ? {}
                  : { userSkip: __ctx.activeUserSkip }),
              },
              workflowEngine,
              observeWorkflowProgress,
            );
          break;
        }
        case "recovery": {
          const hierarchy =
            await activeRuntime.worker.client
              .hierarchy();
          const resumeScope =
            new Set(
              workflowSelectedConversationIds,
            );
          const conversations =
            hierarchy
              .filter(
                (row) =>
                  row.node_type ===
                    "conversation" &&
                  resumeScope.has(
                    row.canonical_id,
                  ),
              )
              .map((row) => ({
                conversationId:
                  row.canonical_id,
                displayTitle:
                  row.display_name,
                scope: null,
                projectId: null,
                archiveRelpath:
                  row.canonical_relpath.replace(
                    /\/+$/,
                    "",
                  ),
              }));
          report =
            await runRecovery(
              {
                runId: id,
                conversations,
                ...(__ctx.activeUserSkip === null
                  ? {}
                  : { userSkip: __ctx.activeUserSkip }),
              },
              workflowEngine,
              observeWorkflowProgress,
            );
          break;
        }
      }
      }
  
      if (stopRequested) {
        const stopError =
          new Error(
            "operator requested stop",
          ) as Error & {
            code: string;
          };
        stopError.code =
          "OPERATOR_STOP_REQUESTED";
        throw stopError;
      }
  
      if (
        resumeContext !== null &&
        !resumeNeedsLocalFinalization
      ) {
        report =
          mergePreservedResumeReport(
            continuationRun!,
            report,
          );
      }
      archiveChangedByRun =
        report.summary.committed > 0;
  
      recordOperationalActivity({
        category: "processing",
        eventType:
          "workflow.object-execution-complete",
        severity:
          report.summary.failed > 0
            ? "error"
            : report.summary.unavailable > 0 ||
                report.summary.rejected > 0 ||
                report.summary.skipped > 0
              ? "warn"
              : "info",
        message:
          "Canonical object execution completed for the selected scope.",
        data: Object.freeze({
          runId: id,
          mode,
          selected:
            report.summary.selected,
          committed:
            report.summary.committed,
          unchanged:
            report.summary.unchanged,
          rejected:
            report.summary.rejected,
          unavailable:
            report.summary.unavailable,
          skipped:
            report.summary.skipped,
          failed:
            report.summary.failed,
        }),
      });
  
      const durableObjectProblems =
        report.objectExecutions
          .filter(
            (execution) =>
              !preservedResumeItems.has(
                String(
                  execution.selection
                    .conversationId,
                ),
              ),
          )
          .map((execution) => {
            const conversationId =
              String(
                execution.selection
                  .conversationId,
              );
            if (
              execution.kind ===
                "engine-result" &&
              execution.result
                .terminalDisposition ===
                "SKIPPED"
            ) {
              return null;
            }
            const attemptNumber =
              attemptNumberByConversation.get(
                conversationId,
              );
            if (
              attemptNumber ===
              undefined
            ) {
              throw new Error(
                "durable run-item attempt number is missing for Problem projection: " +
                  conversationId,
              );
            }
            return problemInputForExecution(
              execution,
              id,
              __ctx.now(),
              runInventory,
              attemptNumber,
            );
          })
          .filter(
            (
              problem,
            ): problem is ProblemOccurrenceInput =>
              problem !== null,
          );
      if (
        durableObjectProblems.length >
        0
      ) {
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "problems.persistence-started",
          severity: "warn",
          message:
            "Persisting durable problem records for non-successful objects.",
          data: Object.freeze({
            runId: id,
            problemCount:
              durableObjectProblems.length,
          }),
        });
        await activeRuntime.persistIndexMutation(
          id + "-object-problems",
          async () => {
            for (
              const problem of
                durableObjectProblems
            ) {
              recordOperationalActivity({
                category: "catalog",
                eventType:
                  "problem.recording-started",
                severity: "warn",
                message:
                  "Durable problem occurrence is being recorded.",
                data: Object.freeze({
                  runId: id,
                  category:
                    problem.category,
                  errorCode:
                    problem.errorCode ??
                    null,
                  retryState:
                    problem.retryState ??
                    null,
                  httpStatus:
                    problem.httpStatus ??
                    null,
                }),
              });
              await activeRuntime!.worker.client
                .recordProductionProblem(
                  problem,
                );
            }
          },
        );
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "problems.persistence-complete",
          severity: "warn",
          message:
            "Durable problem records were persisted.",
          data: Object.freeze({
            runId: id,
            problemCount:
              durableObjectProblems.length,
          }),
        });
      }
  
      const successfulConversationIds =
        new Set(
          report.objectExecutions
            .filter(
              (execution) =>
                execution.kind ===
                  "engine-result" &&
                (
                  execution.result
                    .terminalDisposition ===
                    "COMMITTED" ||
                  execution.result
                    .terminalDisposition ===
                    "UNCHANGED"
                ),
            )
            .map((execution) =>
              String(
                execution.selection
                  .conversationId,
              ),
            ),
        );
      const allObjectsSuccessful =
        report.summary.failed === 0 &&
        report.summary.unavailable === 0 &&
        report.summary.rejected === 0 &&
        report.summary.committed +
          report.summary.unchanged ===
          report.summary.selected;
      if (
        successfulConversationIds.size >
          0 ||
        allObjectsSuccessful
      ) {
        const unresolvedProblems =
          await activeRuntime.worker.client
            .productionProblems(
              id,
              Object.freeze([
                ...successfulConversationIds,
              ]),
            );
        const recoverableProblems =
          selectRecoverableProblems(
            unresolvedProblems,
            {
              runId: id,
              successfulConversationIds,
              allObjectsSuccessful,
            },
          );
        if (
          recoverableProblems.length >
          0
        ) {
          const recoveryMethod =
            resolvedSource.sourceMode ===
            "live"
              ? "native-structured" as const
              : resolvedSource.sourceMode ===
                  "prepared-fallback"
                ? "official-export" as const
                : "manual-recovery" as const;
          const recoveredAt = __ctx.now();
          await activeRuntime.persistIndexMutation(
            id + "-problem-recovery",
            async () => {
              for (
                const problem of
                  recoverableProblems
              ) {
                await activeRuntime!.worker.client
                  .recoverProductionProblem({
                    category:
                      problem.category,
                    conversationId:
                      problem
                        .linkedConversationId ??
                      problem.detail.context
                        .conversationId,
                    recoveredAt,
                    runId: id,
                    method:
                      recoveryMethod,
                    sourceType:
                      "production-" +
                      resolvedSource
                        .sourceMode,
                    sourceRef:
                      resolvedSource.sourceRef,
                    evidenceIds:
                      Object.freeze([
                        "workflow.t021-settled",
                      ]),
                    archiveRelpath:
                      problem.detail.context
                        .archiveRelpath,
                    notes:
                      "A later production retry/recovery settled the affected object without a remaining T021 failure.",
                  });
              }
            },
          );
          recordOperationalActivity({
            category: "catalog",
            eventType:
              "problems.recovery-complete",
            message:
              "Durable retry-eligible problems were marked RECOVERED after successful object settlement.",
            data: Object.freeze({
              runId: id,
              recoveredCount:
                recoverableProblems.length,
            }),
          });
        }
      }
  
      const preliminaryStatus =
        finalRunStatus(report);
      const workflowEndedAt =
        __ctx.now();
      await forensicLogger.record({
        category: "processing",
        eventType:
          "workflow.t021-settled",
        occurredAt:
          workflowEndedAt,
        severity:
          preliminaryStatus ===
          "FAILED"
            ? "error"
            : preliminaryStatus ===
                "PARTIAL"
              ? "warn"
              : "info",
        message:
          "T021 workflow object execution settled.",
        data: Object.freeze({
          selected:
            report.summary.selected,
          committed:
            report.summary.committed,
          unchanged:
            report.summary.unchanged,
          rejected:
            report.summary.rejected,
          unavailable:
            report.summary.unavailable,
          skipped:
            report.summary.skipped,
          failed:
            report.summary.failed,
        }),
      });
  
      recordOperationalActivity({
        category: "logger",
        eventType:
          "logger.run-finalization-started",
        message:
          "Operational event capture is being flushed before forensic run finalization.",
        data: Object.freeze({
          runId: id,
          preliminaryStatus,
        }),
      });
      await flushOperationalActivity();
      await detachOperationalActivityLogger(
        forensicLogger,
      );
      const forensicManifest =
        await forensicLogger.finalize({
          finalizedAt:
            workflowEndedAt,
          runStatus:
            "T030_PENDING",
          importantPoints: [
            "T021 preliminary status: " +
              preliminaryStatus + ".",
            `T021 ${mode} settled with ${String(report.summary.committed)} committed, ${String(report.summary.unchanged)} unchanged, ${String(report.summary.rejected)} rejected, ${String(report.summary.unavailable)} unavailable, and ${String(report.summary.failed)} failed.`,
            "T030 remains the final completion authority.",
          ],
        });
      forensicFinalized = true;
      const forensicVerification =
        await verifyForensicRun(
          activeRuntime.filesystem,
          id,
        );
      recordOperationalActivity({
        category: "logger",
        eventType:
          "logger.run-verification-complete",
        severity:
          forensicVerification.valid
            ? "info"
            : "error",
        message:
          "Independent forensic log verification completed.",
        data: Object.freeze({
          runId: id,
          valid:
            forensicVerification.valid,
          issues:
            forensicVerification.issues,
          durableEventCount:
            forensicVerification
              .scan.durableEventCount,
          segmentCount:
            forensicVerification
              .scan.segments.length,
        }),
      });
      await activeRuntime.persistIndexMutation(
        id + "-forensic-bind",
        () =>
          activeRuntime!.worker.client
            .bindProductionRunForensicLog(
              id,
            ),
      );
  
      const completionEvaluatedAt =
        __ctx.now();
      const completion =
        await finalizeProductionCompletion({
          runtime:
            activeRuntime,
          workflow: report,
          startedAt:
            startedAt,
          endedAt:
            completionEvaluatedAt,
          sourceFallback:
            progressiveLiveSource !==
            null
              ? progressiveLiveSource
                  .completionAssessment()
              : source === null
                ? null
                : {
                    trustClass:
                      source.assessment
                        .trustClass,
                    completenessState:
                      source.assessment
                        .completenessState,
                  },
          forensicManifest,
          forensicVerification,
          projectSources: [
            ...resolvedSource
              .persistedProjectSources
              .map((projectSource) =>
                Object.freeze({
                  sourceId:
                    projectSource
                      .sourceId,
                  verified:
                    projectSource
                      .verified as boolean,
                }),
              ),
            // BUG-R8-06: a refused Source is reported as unverified, so the
            // run completes but is never presented as backup-complete.
            ...(("unavailableProjectSources" in resolvedSource
              ? (resolvedSource as { readonly unavailableProjectSources?: readonly ProductionProjectSourceUnavailable[] }).unavailableProjectSources
              : undefined) ?? [])
              .map((failure: ProductionProjectSourceUnavailable) =>
                Object.freeze({
                  sourceId: failure.sourceId,
                  verified: false,
                  providerRead: "refused" as const,
                  displayName: failure.displayName,
                }),
              ),
          ],
          backupCompletePrecondition,
        });
      if (
        activeSettings.archive
          .verifyAfterRun
      ) {
        recordOperationalActivity({
          category: "verification",
          eventType:
            "verification.optional-archive-audit-started",
          message:
            "Optional archive-level post-run verification started after mandatory T030 evidence collection.",
          data: Object.freeze({
            runId: id,
          }),
        });
        const optionalValidation =
          await activeRuntime.worker.client
            .validate();
        const optionalIndexBytes =
          await activeRuntime
            .currentIndexBytes();
        const optionalInspection =
          await activeRuntime.worker.client
            .inspect(
              optionalIndexBytes,
            );
        const optionalAuditValid =
          optionalValidation.valid &&
          optionalInspection.validation
            .valid &&
          optionalInspection.state !==
            null &&
          optionalInspection.state
            .archiveUuid ===
            activeRuntime.archiveUuid;
        recordOperationalActivity({
          category: "verification",
          eventType:
            "verification.optional-archive-audit-complete",
          severity:
            optionalAuditValid
              ? "info"
              : "error",
          message:
            optionalAuditValid
              ? "Optional archive-level post-run verification passed."
              : "Optional archive-level post-run verification failed.",
          data: Object.freeze({
            runId: id,
            valid:
              optionalAuditValid,
          }),
        });
        if (!optionalAuditValid) {
          throw new Error(
            "optional archive-level post-run verification failed",
          );
        }
      } else {
        recordOperationalActivity({
          category: "verification",
          eventType:
            "verification.optional-archive-audit-skipped",
          message:
            "Optional archive-level post-run verification is disabled; mandatory per-object and T030 verification remain active.",
          data: Object.freeze({
            runId: id,
          }),
        });
      }
  
      const status =
        finalStatusFromCompletion(
          completion,
        );
      const forensicTerminalSummaryAt =
        __ctx.now();
      await amendFinalizedForensicRunSummary(
        activeRuntime.filesystem,
        id,
        {
          finalizedAt:
            forensicTerminalSummaryAt,
          runStatus: status,
          importantPoints: [
            "T030 terminal classification: " +
              completion.report.headline +
              ".",
            "The canonical run row is published only after this terminal summary is rebound and verified.",
          ],
        },
      );
      recordOperationalActivity({
        category: "logger",
        eventType:
          "logger.terminal-summary-rebound",
        message:
          "Forensic summary was rebound to the T030 terminal classification.",
        data: Object.freeze({
          runId: id,
          status,
          completionHeadline:
            completion.report.headline,
        }),
      });
  
      const terminalPublishedAt =
        __ctx.now();
      recordOperationalActivity({
        category: "catalog",
        eventType:
          "catalog.run-index-finish",
        message:
          "Persisting terminal production run status into the canonical Archive Index.",
        data: Object.freeze({
          runId: id,
          status,
          terminalPublishedAt,
          completionHeadline:
            completion.report.headline,
        }),
      });
      await activeRuntime.persistIndexMutation(
        id + "-finish",
        () =>
          activeRuntime!.worker.client
            .finishProductionRun({
              runId: id,
              endedAt:
                terminalPublishedAt,
              status,
            }),
      );
      durableTerminalStatus =
        status;
      try {
        const retention =
          activeSettings.logging.runLogRetention;
        const retentionRuns =
          await activeRuntime.worker.client
            .productionRecentRuns(1000);
        const resumableRunIds = (
          await activeRuntime.worker.client
            .productionResumableRuns()
        ).map((run) => run.runId);
        const retentionResult =
          await applyRunLogRetention({
            filesystem: activeRuntime!.filesystem,
            retention,
            currentRunId: id,
            runs: retentionRuns,
            protectedRunIds: resumableRunIds,
            loadEvidence: async (run) => {
              const evidence =
                await readRunLogRetentionEvidence(
                  activeRuntime!.filesystem,
                  run.runId,
                );
              const problems =
                await activeRuntime!.worker.client
                  .productionProblems(
                    run.runId,
                    [],
                  )
                  .catch(() => null);
              return {
                loggerHealth:
                  evidence.loggerHealth,
                hasUnresolvedProblems:
                  problems === null ||
                  problems.length > 0,
              };
            },
          });
        __ctx.lastLogRetention = {
          runId: id,
          policy: retentionResult.policy,
          removedRunIds:
            retentionResult.removedRunIds,
          warning: retentionResult.warning,
        };
        if (
          retentionResult.removedRunIds.length > 0 ||
          retentionResult.warning !== null
        ) {
          try {
            await writeRunLogRetentionReceipt(
              activeRuntime!.filesystem,
              {
                runId: id,
                policy: retentionResult.policy,
                removedRunIds:
                  retentionResult.removedRunIds,
                warning: retentionResult.warning,
                recordedAt: __ctx.now(),
              },
            );
          } catch {
            // Retention remains non-fatal even if its receipt cannot be written.
          }
        }
        recordOperationalActivity({
          category: "logger",
          eventType:
            "logging.run-log-retention",
          message:
            "Run log retention evaluated after durable finalization.",
          data: Object.freeze({
            runId: id,
            policy: retentionResult.policy,
            removedCount:
              retentionResult.removedRunIds.length,
            warning: retentionResult.warning,
          }),
        });
      } catch (error) {
        __ctx.lastLogRetention = {
          runId: id,
          policy: runLogRetentionPolicy(
            activeSettings.logging.runLogRetention,
          ),
          removedRunIds: Object.freeze([]),
          warning:
            "Cleanup after run " +
            formatShortDisplayId(id) +
            " did not finish: " +
            (error instanceof Error
              ? error.message
              : String(error)) +
            ". Nothing else was removed.",
        };
      }
      durableTerminalPublishedAt =
        terminalPublishedAt;
      runStarted = false;
      if (status === "COMPLETED") {
        await persistBackupCompleteMarker(
          activeRuntime,
          completion,
          terminalPublishedAt,
        );
      } else {
        await invalidateBackupCompleteMarker(
          activeRuntime,
          id,
        );
      }
  
      const firstEngineFailure =
        report.objectExecutions.find(
          (execution) =>
            execution.kind ===
            "engine-failure",
        );
      const firstNonSuccessResult =
        report.objectExecutions.find(
          (execution) =>
            execution.kind ===
              "engine-result" &&
            execution.result
              .terminalDisposition !==
              "COMMITTED" &&
            execution.result
              .terminalDisposition !==
              "UNCHANGED" &&
            execution.result
              .terminalDisposition !==
              "SKIPPED",
        );
      const failureDetail =
        firstEngineFailure?.kind ===
        "engine-failure"
          ? ` First engine failure: ${firstEngineFailure.errorName}: ${firstEngineFailure.errorMessage}`
          : firstNonSuccessResult?.kind ===
                "engine-result"
            ? ` First non-success result: ${firstNonSuccessResult.result.terminalDisposition}/${firstNonSuccessResult.result.comparisonDisposition}/${firstNonSuccessResult.result.verificationState}; evidence ${firstNonSuccessResult.result.evidenceIds.join(",") || "none"}.`
            : "";
      renderWorkflowRunState(
        __ctx.manager,
        {
          runId: id,
          mode,
          phase:
            operationalPhase(status),
          detail:
            "Backup " +
            (completion.report.headline === "clean-complete"
              ? "finished."
              : completion.report.headline === "partial"
                ? "finished with attention required."
                : completion.report.headline === "cancelled"
                  ? "was stopped."
                  : "failed.") +
            " Open Results for the outcome, Problems and Technical details.",
          selected:
            report.summary.selected,
          committed:
            report.summary.committed,
          unchanged:
            report.summary.unchanged,
          rejected:
            report.summary.rejected,
          unavailable:
            report.summary.unavailable,
          failed:
            report.summary.failed,
          skipped:
            report.summary.skipped,
          retryWaiting:
            completion.problems.filter(
              (problem) =>
                problem.state === "RETRY_WAIT",
            ).length,
          blocked:
            completion.problems.filter(
              (problem) =>
                problem.state === "BLOCKED",
            ).length,
          completed:
            report.summary.selected,
          currentObject: null,
          currentOrdinal:
            report.summary.selected,
          elapsedMs:
            Date.now() -
            runStartedAtMs,
          etaMs: 0,
          sourceMode:
            resolvedSource.sourceMode,
          provider:
            providerTelemetry(),
          processing:
            processingTelemetry(),
        },
      );
      const semanticPending =
        completion.semanticStatuses.filter(
          (item) =>
            item.workState !==
            "CURRENT",
        ).length;
  
      const terminalCountSet = (
        selected: number,
        state: string,
      ): OperationalCountSet => {
        const base = {
          selected,
          complete: 0,
          pending: 0,
          retryWait: 0,
          partial: 0,
          unavailable: 0,
          failed: 0,
        };
        if (selected === 0) {
          return Object.freeze(base);
        }
        switch (state) {
          case "complete":
            return Object.freeze({
              ...base,
              complete: selected,
            });
          case "pending":
            return Object.freeze({
              ...base,
              pending: selected,
            });
          case "retry-wait":
            return Object.freeze({
              ...base,
              retryWait: selected,
            });
          case "unavailable":
            return Object.freeze({
              ...base,
              unavailable: selected,
            });
          case "missing":
          case "failed":
            return Object.freeze({
              ...base,
              failed: selected,
            });
          default:
            return Object.freeze({
              ...base,
              partial: selected,
            });
        }
      };
  
      const providerState =
        providerTelemetry();
      const processingState =
        processingTelemetry();
      const semanticCounts =
        completion.semanticStatuses.reduce(
          (
            counts,
            item,
          ) => {
            switch (item.workState) {
              case "CURRENT":
                counts.completed += 1;
                break;
              case "CLAIMED":
                counts.active += 1;
                break;
              case "FAILED":
              case "BLOCKED":
                counts.failed += 1;
                break;
              case "LAGGING":
                counts.lagging += 1;
                counts.queued += 1;
                break;
              case "PENDING":
              case "MISSING":
                counts.queued += 1;
                break;
            }
            return counts;
          },
          {
            queued: 0,
            active: 0,
            completed: 0,
            failed: 0,
            lagging: 0,
          },
        );
  
      const comparisonPhase:
        OperationalRuntimeState["pipeline"]["comparison"] =
        report.objectExecutions.some(
          (execution) =>
            execution.kind ===
            "engine-failure" ||
            (
              execution.kind ===
                "engine-result" &&
              (
                execution.result
                  .terminalDisposition ===
                  "FAILED" ||
                execution.result
                  .verificationState ===
                  "FAIL"
              )
            ),
        )
          ? "failed"
          : report.objectExecutions.some(
                (execution) =>
                  execution.kind ===
                    "engine-result" &&
                  (
                    execution.result
                      .comparisonDisposition ===
                      "REJECT_PRESERVE_ACCEPTED" ||
                    execution.result
                      .comparisonDisposition ===
                      "HOLD_UNCERTAIN"
                  ),
              )
            ? "rejected"
            : report.objectExecutions.some(
                  (execution) =>
                    execution.kind ===
                      "engine-result" &&
                    (
                      execution.result
                        .comparisonDisposition ===
                        "PROCEED_INCREMENT" ||
                      execution.result
                        .comparisonDisposition ===
                        "PROCEED_REPAIR"
                    ),
                )
              ? "accepted-changed"
              : report.objectExecutions.some(
                    (execution) =>
                      execution.kind ===
                        "engine-result" &&
                      execution.result
                        .comparisonDisposition ===
                        "NEW_OBJECT",
                  )
                ? "accepted-new"
                : report.objectExecutions.some(
                      (execution) =>
                        execution.kind ===
                          "engine-result" &&
                        execution.result
                          .comparisonDisposition ===
                          "SKIP_IDENTICAL",
                    )
                  ? "unchanged"
                  : "not-started";
  
      const semanticPhase:
        OperationalRuntimeState["pipeline"]["semantic"] =
        semanticCounts.failed > 0
          ? "failed"
          : semanticCounts.active > 0
            ? "running"
            : semanticCounts.queued > 0
              ? "queued"
              : "caught-up";
  
      const operationalRuntime:
        OperationalRuntimeState =
        Object.freeze({
          runId: id,
          acquisition: Object.freeze({
            phase: "complete",
            admittedRequests:
              providerState.totalAdmissions,
            completedRequests:
              providerState.succeeded +
              providerState.failed +
              providerState.cancelled,
            activeRequests:
              providerState.running,
          }),
          processing: Object.freeze({
            phase:
              processingState.failed > 0
                ? "failed"
                : processingState.running > 0 ||
                    processingState.queued > 0
                  ? "draining"
                  : "complete",
            queued:
              processingState.queued,
            active:
              processingState.running,
            completed:
              processingState.succeeded,
            failed:
              processingState.failed,
          }),
          buffers: Object.freeze({
            items:
              processingState.bufferedItems,
            capacityItems:
              processingState.configuredBufferItems,
            bytes:
              processingState.bufferedBytes,
            capacityBytes:
              processingState.configuredBufferBytes,
          }),
          attachments:
            terminalCountSet(
              completion.report.scope
                .attachmentIds.length,
              completion.report.axes.asset
                .state,
            ),
          sources:
            projectSourceCompletionCounts(completion.report),
          retry: Object.freeze({
            phase: "none",
            attempt:
              providerState.failed,
            cooldownUntil: null,
            reason: null,
          }),
          pipeline: Object.freeze({
            comparison:
              comparisonPhase,
            transaction:
              report.summary.failed > 0
                ? "MIXED_OR_FAILED"
                : "SETTLED",
            rendering:
              completion.report.axes.output
                .presence === "present"
                ? "complete"
                : completion.report.axes
                      .output.presence ===
                    "missing"
                  ? "failed"
                  : "not-started",
            verification:
              completion.report.headline ===
              "clean-complete"
                ? "pass"
                : completion.report
                      .headline ===
                    "failed"
                  ? "fail"
                  : "warn",
            sqlite:
              completion.report.axes.index
                .present
                ? completion.report.axes
                    .index.valid
                  ? "valid"
                  : "invalid"
                : "not-started",
            collisions:
              completion.report.collisions
                .unresolvedCollisionCount ===
              0
                ? "resolved"
                : "failed",
            semantic:
              semanticPhase,
          }),
          semantics:
            Object.freeze(
              semanticCounts,
            ),
        });
  
      const forensicEvents:
        ForensicEvent[] = [];
      for await (
        const event of iterateForensicEvents(
          activeRuntime.filesystem,
          id,
        )
      ) {
        forensicEvents.push(event);
        if (
          forensicEvents.length >
          250
        ) {
          forensicEvents.shift();
        }
      }
      renderOperationalProjection(
        __ctx.manager,
        projectOperationalState({
          runtime:
            operationalRuntime,
          completion:
            completion.report,
          forensicEvents,
        }),
      );
      // The shell status line stays short and plain: counts and the T030
      // classification, then where to look. The execution report path, the
      // semantic count and any raw engine failure are in Results > Technical
      // details.
      __ctx.dashboardAttention =
        completion.report.headline === "clean-complete" ||
        completion.report.headline === "cancelled"
          ? null
          : "The last backup needs attention. Open Results for the outcome and Problems for what to do next.";
      const plainOutcome =
        completion.report.headline === "clean-complete"
          ? "Complete"
          : completion.report.headline === "partial"
            ? "Partial"
            : completion.report.headline === "cancelled"
              ? "Stopped"
              : completion.report.headline === "failed"
                ? "Failed"
                : completion.report.headline;
      workflowStatus(__ctx.manager).textContent =
        `${mode} settled: committed ${String(report.summary.committed)}, unchanged ${String(report.summary.unchanged)}, rejected ${String(report.summary.rejected)}, unavailable ${String(report.summary.unavailable)}, skipped ${String(report.summary.skipped)}, failed ${String(report.summary.failed)}; ${plainOutcome}.` +
        (completion.report.headline === "clean-complete"
          ? " Details are in Results."
          : " Open Results for the outcome and Problems for what needs attention.");
      recordOperationalActivity({
        category: "verification",
        eventType:
          "completion.t030-classified",
        severity:
          completion.report.headline ===
          "clean-complete"
            ? "info"
            : completion.report.headline ===
                "failed"
              ? "error"
              : "warn",
        message:
          "T030 final completion authority classified the run.",
        data: Object.freeze({
          runId: id,
          headline:
            completion.report.headline,
          artifactPath:
            completion.artifact.path,
          semanticPending,
          blockingReasons:
            completion.report
              .blockingReasons,
        }),
      });
      renderRunReview(__ctx.manager, {
        mode,
        headline:
          completion.report.headline,
        summary: report.summary,
        artifactPath:
          completion.artifact.path,
        semanticPending,
        failureDetail,
        ...(completion.report.reviewNotes === undefined
          ? {}
          : {
              reviewNotes:
                completion.report.reviewNotes,
            }),
        durableProblems:
          completion.problems,
        archiveStatusByConversationId:
          await __ctx.archiveStatusForProblems(
            completion.problems,
          ),
        actions: __ctx.problemReviewActions(),
      });
      presentProblemsRecoveryContext(__ctx.manager, __ctx.recoveryActionable);
      __ctx.reviewedRunId = id;
      __ctx.manager.setWorkflowStage("review");
      __ctx.manager.activateTab("review");
      await __ctx.refreshArchiveVisibility();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      const failureAt = __ctx.now();
      const failureCode =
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
          : error instanceof Error
            ? error.name
            : "UNKNOWN_WORKFLOW_FAILURE";
      if (
        stopRequested &&
        durableTerminalStatus === null
      ) {
        recordOperationalActivity({
          category: "ui",
          eventType:
            "run.stop-settled",
          severity: "warn",
          message:
            "The operator stop request settled the active backup.",
          data: Object.freeze({
            runId: id,
            mode,
            durableRunLineageExists,
          }),
        });
        if (
          forensicLogger !== null &&
          !forensicFinalized
        ) {
          try {
            await flushOperationalActivity();
            await detachOperationalActivityLogger(
              forensicLogger,
            );
            if (
              forensicLogger.snapshot()
                .acceptingEvents
            ) {
              await forensicLogger.finalize({
                finalizedAt:
                  failureAt,
                runStatus:
                  durableRunLineageExists
                    ? "CANCELLED"
                    : "NOT_CREATED",
                importantPoints: [
                  durableRunLineageExists
                    ? "The operator explicitly stopped the active backup before normal completion."
                    : "The operator stopped setup before a durable run lineage was created.",
                ],
              });
            }
            forensicFinalized =
              !forensicLogger.snapshot()
                .acceptingEvents;
          } catch {
            // Durable run cancellation still proceeds if forensic closure needs Recovery.
          }
        }
        if (
          activeRuntime !== null &&
          durableRunLineageExists &&
          runStarted
        ) {
          try {
            await activeRuntime
              .persistIndexMutation(
                id + "-cancelled",
                () =>
                  activeRuntime!.worker.client
                    .finishProductionRun({
                      runId: id,
                      endedAt:
                        failureAt,
                      status:
                        "CANCELLED",
                    }),
              );
            durableTerminalStatus =
              "CANCELLED";
            durableTerminalPublishedAt =
              failureAt;
            runStarted = false;
            await invalidateBackupCompleteMarker(
              activeRuntime,
              id,
            );
          } catch {
            // Recovery remains authoritative if terminal cancellation cannot be persisted.
          }
        }
        if (
          forensicFinalized &&
          forensicLogger !== null &&
          activeRuntime !== null &&
          durableRunLineageExists
        ) {
          try {
            await activeRuntime
              .persistIndexMutation(
                id +
                  "-forensic-bind-cancelled",
                () =>
                  activeRuntime!.worker.client
                    .bindProductionRunForensicLog(
                      id,
                    ),
              );
          } catch {
            // Keep cancellation truth visible even if log binding needs Recovery.
          }
        }
        const cancellationPersisted =
          durableTerminalStatus ===
          "CANCELLED";
        const detail =
          cancellationPersisted
            ? "Backup stopped by you before it finished. Conversations already saved stay in the archive."
            : durableRunLineageExists
              ? "Stop was requested, but the cancelled state could not be saved. Use Recovery before starting another backup."
              : "Backup setup was stopped before a durable run was created.";
        // Round 4: keep the accounting of work accepted before the stop
        // visible (it is durably indexed) and refresh archive projections.
        const cancelCountersLive =
          runCountersSnapshot as typeof runCountersSnapshot | null as {
            readonly selected: number;
            readonly completed: number;
            readonly committed: number;
            readonly unchanged: number;
            readonly rejected: number;
            readonly unavailable: number;
            readonly failed: number;
            readonly skipped: number;
          } | null;
        // Round 5: the terminal accounting of a stopped run comes from the
        // durable run_items, so items stopped mid-attempt or never attempted
        // are "cancelled / not attempted", never "failed".
        let durableCancelCounters: {
          readonly selected: number;
          readonly completed: number;
          readonly committed: number;
          readonly unchanged: number;
          readonly rejected: number;
          readonly unavailable: number;
          readonly failed: number;
          readonly skipped: number;
          readonly cancelled: number;
        } | null = null;
        let cancelStartedAt: string | null = null;
        if (cancellationPersisted && activeRuntime !== null) {
          try {
            const history =
              await activeRuntime.worker.client.productionRecentRuns(25);
            const entry = history.find((run) => run.runId === id);
            if (entry !== undefined) {
              cancelStartedAt = entry.startedAt;
              const c = entry.itemStatusCounts;
              const sumOf = (prefix: string): number =>
                Object.entries(c)
                  .filter(([status]) => status.startsWith(prefix))
                  .reduce((total, [, n]) => total + n, 0);
              const committed = sumOf("ACCEPTED");
              const unchanged = c.UNCHANGED ?? 0;
              const rejected = c.REJECTED ?? 0;
              const unavailable = c.UNAVAILABLE ?? 0;
              const failed = c.FAILED ?? 0;
              const skipped = c.SKIPPED ?? 0;
              const recorded = Object.values(c).reduce((a, b) => a + b, 0);
              const selected = Math.max(
                cancelCountersLive?.selected ?? recorded,
                recorded,
              );
              const cancelled =
                (c.CANCELLED ?? 0) + (c.RUNNING ?? 0) + (selected - recorded);
              durableCancelCounters = Object.freeze({
                selected,
                completed: committed + unchanged + rejected + unavailable + failed + skipped,
                committed,
                unchanged,
                rejected,
                unavailable,
                failed,
                skipped,
                cancelled,
              });
            }
          } catch {
            // Fall back to the live progress snapshot.
          }
        }
        const cancelCounters: {
          readonly selected: number;
          readonly completed: number;
          readonly committed: number;
          readonly unchanged: number;
          readonly rejected: number;
          readonly unavailable: number;
          readonly failed: number;
          readonly skipped: number;
          readonly cancelled?: number;
        } | null = durableCancelCounters ?? cancelCountersLive;
        const cancelDetail =
          (cancelCounters === null
            ? detail
            : detail +
              " Before the stop: committed " +
              String(cancelCounters.committed) +
              ", unchanged " +
              String(cancelCounters.unchanged) +
              ", failed " +
              String(cancelCounters.failed) +
              (cancelCounters.cancelled === undefined
                ? ""
                : "; not attempted " +
                  String(cancelCounters.cancelled)) +
              " of " +
              String(cancelCounters.selected) +
              " selected.") +
          (cancellationPersisted ? " Details are in Results." : "");
        renderWorkflowRunState(
          __ctx.manager,
          {
            runId: id,
            mode,
            phase:
              cancellationPersisted
                ? "cancelled"
                : "failed",
            detail: cancelDetail,
            ...(knownSourceMode === undefined ? {} : { sourceMode: knownSourceMode }),
            ...(cancelCounters ?? {}),
          },
        );
        if (
          cancellationPersisted &&
          activeRuntime !== null
        ) {
          try {
            await activeRuntime.filesystem.writeChunks(
              "_logs/" + id + "/cancellation-summary.json",
              [
                new TextEncoder().encode(
                  JSON.stringify(
                    {
                      schemaVersion: 1,
                      runId: id,
                      mode,
                      status: "CANCELLED",
                      startedAt: cancelStartedAt,
                      endedAt: failureAt,
                      counters: cancelCounters,
                      note:
                        "Operator stop. Accepted items stay canonical and indexed; the full execution report is produced only by normal completion evaluation.",
                    },
                    null,
                    2,
                  ) + "\n",
                ),
              ],
            );
          } catch {
            // The durable CANCELLED run row remains the authority.
          }
        }
        workflowStatus(__ctx.manager).textContent =
          cancelDetail;
        __ctx.manager.host.dataset.cbmRunStop =
          cancellationPersisted
            ? "cancelled"
            : "recovery-required";
        __ctx.manager.setWorkflowStage(
          "review",
        );
        __ctx.manager.activateTab(
          "review",
        );
        try {
          await __ctx.refreshArchiveVisibility();
        } catch {
          // Projection refresh failure never changes durable cancellation truth.
        }
        // Round 5: Review shows the cancelled run's terminal accounting
        // instead of "No completed run is available for review".
        {
          const reviewSection =
            __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
              '[data-cbm-section="review"]',
            );
          if (reviewSection !== null && reviewSection !== undefined) {
            const doc = __ctx.manager.host.ownerDocument;
            const heading = doc.createElement("h2");
            heading.textContent = cancellationPersisted
              ? "Backup cancelled"
              : "Backup stop needs Recovery";
            const note = doc.createElement("p");
            note.className = "projection-note";
            note.textContent = cancellationPersisted
              ? "The backup was stopped before it finished. Conversations already saved stay in the archive and its index."
              : "Stop was requested, but the cancelled state could not be saved. Use Recovery before starting another backup.";
            const kpis = doc.createElement("div");
            kpis.className = "review-kpis";
            const rows: readonly (readonly [string, number])[] =
              cancelCounters === null
                ? []
                : [
                    ["Selected", cancelCounters.selected],
                    ["Committed", cancelCounters.committed],
                    ["Unchanged", cancelCounters.unchanged],
                    ["Rejected", cancelCounters.rejected],
                    ["Unavailable", cancelCounters.unavailable],
                    ["Failed", cancelCounters.failed],
                    ...(cancelCounters.cancelled === undefined
                      ? []
                      : [["Cancelled / not attempted", cancelCounters.cancelled] as const]),
                  ];
            for (const [label, value] of rows) {
              const card = doc.createElement("div");
              card.className = "kpi";
              const strong = doc.createElement("strong");
              strong.textContent = String(value);
              const span = doc.createElement("span");
              span.textContent = label;
              card.append(strong, span);
              kpis.append(card);
            }
            reviewSection.dataset.cbmReviewState = "cancelled";
            reviewSection.replaceChildren(
              heading,
              note,
              kpis,
              createReviewActions(__ctx.manager),
              technicalDetailsDisclosure(
                doc,
                mode + " · " + id +
                  (cancellationPersisted
                    ? " · CANCELLED · _logs/" + id + "/cancellation-summary.json"
                    : "") +
                  ". Accepted items remain canonical and indexed.",
              ),
            );
          }
        }
        __ctx.manager.activateTab(
          "review",
        );
        return;
      }
  
      if (
        durableTerminalStatus !== null
      ) {
        const terminalTruthDetail =
          "Run " +
          id +
          " remains durably " +
          durableTerminalStatus +
          (durableTerminalPublishedAt ===
          null
            ? "."
            : " since " +
              durableTerminalPublishedAt +
              ".") +
          " Post-terminal follow-up failed: " +
          failureCode +
          ": " +
          message;
        recordOperationalActivity({
          category: "ui",
          eventType:
            "workflow.post-terminal-follow-up-failed",
          severity: "error",
          message:
            "A post-terminal projection or follow-up failed without changing the durable run status.",
          data: Object.freeze({
            runId: id,
            mode,
            durableTerminalStatus,
            durableTerminalPublishedAt,
            failureCode,
            errorMessage:
              message,
          }),
        });
        renderWorkflowRunState(
          __ctx.manager,
          {
            runId: id,
            mode,
            phase:
              operationalPhase(
                durableTerminalStatus,
              ),
            detail:
              terminalTruthDetail,
            ...(knownSourceMode === undefined ? {} : { sourceMode: knownSourceMode }),
          },
        );
        workflowStatus(
          __ctx.manager,
        ).textContent =
          terminalTruthDetail;
        const reviewSection =
          __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
            '[data-cbm-section="review"]',
          );
        if (
          reviewSection !== null &&
          reviewSection !== undefined
        ) {
          const heading =
            __ctx.documentValue.createElement(
              "h2",
            );
          heading.textContent =
            "Run status preserved";
          const detail =
            __ctx.documentValue.createElement(
              "p",
            );
          detail.className =
            "projection-note";
          detail.textContent =
            terminalTruthDetail;
          reviewSection.replaceChildren(
            heading,
            detail,
          );
        }
        __ctx.manager.setWorkflowStage(
          "review",
        );
        __ctx.manager.activateTab(
          "review",
        );
        return;
      }
  
      // A Current Thread run with no durable reviewed target can never resume
      // correctly, so it is closed as FAILED instead of kept resumable (which
      // would leave every ordinary mode disabled for this archive).
      const targetUnrecoverable =
        failureCode ===
        CURRENT_THREAD_TARGET_UNRECOVERABLE_CODE;
      const preserveInterruptedRun =
        resumeContext !== null &&
        runStarted &&
        !targetUnrecoverable;
      let terminalFailurePersisted =
        false;
      let resumableFailurePreserved =
        false;
      let durableFailureProblemPersisted =
        false;
      if (
        forensicLogger !== null &&
        !forensicFinalized
      ) {
        try {
          recordOperationalActivity({
            category: "error",
            eventType:
              "workflow.production-failed",
            severity: "error",
            message:
              "Production workflow failed before normal terminal completion.",
            data: Object.freeze({
              runId: id,
              mode,
              errorName:
                error instanceof Error
                  ? error.name
                  : "UnknownError",
              errorCode:
                failureCode,
              errorMessage:
                message,
            }),
          });
          await flushOperationalActivity();
          await detachOperationalActivityLogger(
            forensicLogger,
          );
        } catch {
          // Preserve the primary workflow failure.
        }
        try {
          if (
            forensicLogger.snapshot()
              .acceptingEvents
          ) {
            await forensicLogger.record({
              category: "error",
              eventType:
                "workflow.production-failed",
              occurredAt:
                failureAt,
              severity: "error",
              message,
              data: Object.freeze({
                mode,
                failureCode,
              }),
            });
            if (preserveInterruptedRun) {
              await forensicLogger
                .pauseForResume(
                  failureAt,
                );
              resumableFailurePreserved =
                true;
            } else {
              await forensicLogger.finalize({
                finalizedAt:
                  failureAt,
                runStatus:
                  durableRunLineageExists
                    ? "FAILED"
                    : "NOT_CREATED",
                importantPoints: [
                  durableRunLineageExists
                    ? "Production workflow failed before T030 could classify a successful terminal run."
                    : "Production setup failed before a durable run lineage was created.",
                  message,
                ],
              });
            }
          }
          forensicFinalized =
            !forensicLogger.snapshot()
              .acceptingEvents;
        } catch {
          // A failed forensic finalization already persists its own FAILED evidence best-effort.
        }
        if (
          activeRuntime !== null &&
          durableRunLineageExists
        ) {
          try {
            await activeRuntime
              .persistIndexMutation(
                id +
                  "-forensic-bind-failed",
                () =>
                  activeRuntime!.worker.client
                    .bindProductionRunForensicLog(
                      id,
                    ),
              );
          } catch {
            // Run failure terminalization must continue even if log binding cannot be refreshed.
          }
        }
      }
      if (
        activeRuntime !== null &&
        durableRunLineageExists
      ) {
        try {
          await activeRuntime
            .persistIndexMutation(
              id +
                "-workflow-failure-problem",
              () =>
                activeRuntime!.worker.client
                  .recordProductionProblem({
                    category:
                      "integrity-failure",
                    severity: "ERROR",
                    state: "BLOCKED",
                    retryEligible:
                      !targetUnrecoverable,
                    occurredAt:
                      failureAt,
                    runId: id,
                    attemptNumber:
                      forensicLogger
                        ?.attemptNumber ??
                      1,
                    httpStatus: null,
                    errorCode:
                      failureCode,
                    errorMessage:
                      message,
                    retryState:
                      targetUnrecoverable
                        ? "start-new-run"
                        : "manual-resume-required",
                    evidenceIds:
                      Object.freeze([
                        "workflow.production-failed",
                      ]),
                    context:
                      Object.freeze({
                        conversationId:
                          "run:" + id,
                        conversationTitle:
                          mode +
                          " run finalization",
                        scope: null,
                        projectId: null,
                        projectName: null,
                        archiveRelpath:
                          null,
                      }),
                  }),
            );
          durableFailureProblemPersisted =
            true;
        } catch {
          // Terminalization must still be attempted if problem persistence fails.
        }
      }
      if (
        runStarted &&
        activeRuntime !== null &&
        !preserveInterruptedRun
      ) {
        try {
          await activeRuntime
            .persistIndexMutation(
              id + "-failed",
              () =>
                activeRuntime!.worker.client
                  .finishProductionRun({
                    runId: id,
                    endedAt:
                      failureAt,
                    status: "FAILED",
                  }),
            );
          runStarted = false;
          terminalFailurePersisted =
            true;
        } catch {
          // The primary workflow failure remains authoritative.
        }
      }
      if (
        forensicFinalized &&
        forensicLogger !== null &&
        activeRuntime !== null &&
        !preserveInterruptedRun
      ) {
        const forensicFailureStatus =
          !durableRunLineageExists
            ? "NOT_CREATED"
            : terminalFailurePersisted
              ? "FAILED"
              : "RECOVERY_REQUIRED";
        try {
          await amendFinalizedForensicRunSummary(
            activeRuntime.filesystem,
            id,
            {
              finalizedAt:
                failureAt,
              runStatus:
                forensicFailureStatus,
              importantPoints: [
                terminalFailurePersisted
                  ? "The production run was durably terminalized as FAILED after forensic event closure."
                  : "The production workflow failed after forensic event closure, and terminal run-state publication requires Recovery.",
                failureCode +
                  ": " +
                  message,
              ],
            },
          );
        } catch {
          // Preserve the primary workflow failure and the already-durable forensic event stream.
        }
      }
  
      const failureGuidance =
        !durableRunLineageExists
          ? "The backup run was not created because setup failed before a durable run lineage was established. Correct the setup error and start the backup again."
          : resumableFailurePreserved
            ? durableFailureProblemPersisted
            ? "The Resume attempt stopped, but the original interrupted run remains open and resumable. A durable problem record was saved; correct the transient cause and retry Resume."
            : "The Resume attempt stopped, but the original interrupted run remains open and resumable. Inspect Activity and the archive logs, then retry Resume after correcting the cause."
          : terminalFailurePersisted
            ? targetUnrecoverable
              ? CURRENT_THREAD_TARGET_CLOSED_GUIDANCE +
                (durableFailureProblemPersisted
                  ? " A problem record was saved in Problems."
                  : " The detailed problem record could not be saved.")
              : durableFailureProblemPersisted
                ? "The run was marked FAILED and a durable problem record was saved. Review Problems, then retry or use Recovery after correcting the cause."
                : "The run was marked FAILED, but the detailed problem record could not be saved. Inspect Activity and the archive logs before retrying."
            : (targetUnrecoverable
                ? "Resume made no ChatGPT request. "
                : "") +
              "The terminal run state could not be persisted. Reconnect this archive and use Recovery before starting another backup.";
      // A refused legacy Current Thread Resume states its reason in plain
      // words; the generic guidance alone would wrongly suggest a retry.
      const failureReason =
        targetUnrecoverable
          ? CURRENT_THREAD_TARGET_UNRECOVERABLE_REASON +
            " "
          : "";
      const visibleFailureDetail =
        failureCode +
        ": " +
        (targetUnrecoverable
          ? failureReason
          : message + " ") +
        failureGuidance;
      renderWorkflowRunState(
        __ctx.manager,
        {
          runId: id,
          mode,
          phase: "failed",
          detail:
            visibleFailureDetail,
          ...(knownSourceMode === undefined ? {} : { sourceMode: knownSourceMode }),
        },
      );
      __ctx.dashboardAttention =
        "The last backup needs attention. Open Results for what happened and Problems for the record.";
      workflowStatus(__ctx.manager).textContent =
        `${mode} did not complete. ${failureReason}` +
        (targetUnrecoverable && terminalFailurePersisted
          ? CURRENT_THREAD_TARGET_CLOSED_STATUS
          : `${failureGuidance} Technical details are on the Run tab.`);
      const reviewSection =
        __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-section="review"]',
        );
      const problemsSection =
        __ctx.manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-section="problems"]',
        );
      if (reviewSection !== null &&
          reviewSection !== undefined) {
        const heading =
          __ctx.documentValue.createElement("h2");
        heading.textContent =
          !durableRunLineageExists
            ? "Backup was not started"
            : resumableFailurePreserved
              ? "Resume interrupted"
              : terminalFailurePersisted
                ? "Backup failed"
                : "Backup needs recovery";
        // Plain reason and next step first, a direct route to Problems, and
        // the failure code only inside Technical details (same pattern as the
        // settled Results).
        const detail =
          __ctx.documentValue.createElement("p");
        detail.className =
          "projection-note";
        detail.textContent =
          (targetUnrecoverable
            ? failureReason
            : message + " ") +
          failureGuidance;
        reviewSection.replaceChildren(
          heading,
          detail,
          createReviewActions(__ctx.manager, true),
          technicalDetailsDisclosure(
            __ctx.documentValue,
            visibleFailureDetail,
          ),
        );
      }
      if (problemsSection !== null &&
          problemsSection !== undefined) {
        const heading =
          __ctx.documentValue.createElement("h2");
        heading.textContent = "Problems";
        const item =
          __ctx.documentValue.createElement("article");
        item.className = "problem";
        const header =
          __ctx.documentValue.createElement("div");
        header.className = "problem-header";
        const title =
          __ctx.documentValue.createElement("strong");
        title.className = "problem-title";
        title.textContent = targetUnrecoverable
          ? "Current Thread could not be resumed"
          : "Backup run failed";
        const badge =
          __ctx.documentValue.createElement("span");
        badge.className = "problem-badge";
        badge.dataset.tone = "danger";
        badge.textContent = "BLOCKED · ERROR";
        header.append(title, badge);
        const reason =
          __ctx.documentValue.createElement("p");
        reason.className = "problem-meta";
        reason.textContent =
          (targetUnrecoverable
            ? failureReason
            : message + " ") +
          failureGuidance;
        const actions =
          __ctx.documentValue.createElement("div");
        actions.className = "problem-actions";
        const feedback =
          __ctx.documentValue.createElement("p");
        feedback.className = "problem-meta";
        feedback.dataset.cbmProblemFeedback = "";
        const copy =
          __ctx.documentValue.createElement("button");
        copy.type = "button";
        copy.className = "control";
        copy.textContent = "Copy explanation";
        copy.addEventListener("click", () => {
          const copied = reason.textContent ?? "";
          try {
            navigator.clipboard.writeText(copied).then(
              () => {
                feedback.textContent = "Copied";
              },
              () => {
                feedback.textContent = "Could not copy";
              },
            );
          } catch {
            feedback.textContent = "Could not copy";
          }
        });
        actions.append(copy);
        item.append(
          header,
          reason,
          actions,
          feedback,
          technicalDetailsDisclosure(
            __ctx.documentValue,
            visibleFailureDetail,
          ),
        );
        const kept = Array.from(
          problemsSection.querySelectorAll("article.problem"),
        ).filter((card) => !card.classList.contains("problem-clean"));
        problemsSection.querySelector("[data-cbm-problems-empty]")?.remove();
        problemsSection.querySelector(".problem-clean")?.remove();
        if (problemsSection.querySelector("h2") === null) {
          problemsSection.prepend(heading);
        }
        problemsSection.append(item);
        syncProblemsMenuCount(__ctx.manager, kept.length + 1);
      }
      __ctx.manager.setWorkflowStage("review");
      __ctx.manager.activateTab("review");
      focusPanelHeading(__ctx.manager, "review");
      if (__ctx.runtime !== null) {
        try {
          await __ctx.refreshArchiveVisibility();
        } catch {
          // Keep the primary workflow failure visible.
        }
      }
    } finally {
      if (
        forensicLogger !== null &&
        !forensicFinalized
      ) {
        try {
          await flushOperationalActivity();
          await detachOperationalActivityLogger(
            forensicLogger,
          );
        } catch {
          // The primary workflow state remains authoritative.
        }
      }
      if (
        releaseRunPreparedSource !== null
      ) {
        try {
          await releaseRunPreparedSource();
        } catch (error) {
          recordOperationalActivity({
            category: "error",
            eventType:
              "prepared-source.release-failed",
            severity: "warn",
            message:
              "A retired prepared source could not be closed after the active run released it.",
            data: Object.freeze({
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
      localProcessing?.dispose();
      localProcessing = null;
      __ctx.activeRunStop = null;
      if (
        (stopRequested ||
          __ctx.requestScheduler.isAcquisitionPaused()) &&
        !__ctx.destroyed
      ) {
        __ctx.replaceIdleRequestScheduler();
      }
      await runLease.release().catch(() => undefined);
      __ctx.activeOwnedRunId = null;
      __ctx.releaseActiveOperation(operationClaim);
      __ctx.activeUserSkip = null;
      __ctx.acquisitionClient = null;
      if (__ctx.laneTimer !== null) {
        window.clearInterval(__ctx.laneTimer);
        __ctx.laneTimer = null;
      }
      if (!__ctx.destroyed) {
        setWorkflowBusy(
          __ctx.manager,
          false,
          __ctx.requestScheduler.isAcquisitionPaused(),
        );
        __ctx.refreshWorkflowActionability();
      }
      // Spec 05 43.10: the Offline Reader is rebuilt automatically after a
      // run that changed the archive, unless Settings switched it off.
      if (
        archiveChangedByRun &&
        !__ctx.destroyed &&
        __ctx.settingsPanel.runtimeSettings()
          .outputs.offlineReader
      ) {
        void __ctx.generateOptionalDerivedOutputs(
          "automatic-reader",
        );
      }
    }
  }

export function createRunController(__ctx: EntryPointRunControllerContext) {
    return {
      problemReviewActions: ((...args: any[]): any => (problemReviewActions as any)(__ctx, ...args)) as () => { readonly retry: (conversationId: string) => void; readonly setProblemState: (problemId: string, state: "DEFERRED" | "USER_REVIEWED") => Promise<void>; readonly jump: (conversationId: string) => void; },
      presentOperatorReview: ((...args: any[]): any => (presentOperatorReview as any)(__ctx, ...args)) as (input: { readonly title: string; readonly lines: readonly string[]; readonly confirmLabel: string; readonly allowConfirm: boolean; readonly groups?: readonly ReviewGroup[]; }) => Promise<boolean>,
      executeMode: ((...args: any[]): any => (executeMode as any)(__ctx, ...args)) as (mode: "full-export" | "incremental-sync" | "current-thread" | "recovery", resumeContext?: { readonly run: ResumableRunSnapshot; readonly authorization: ManualResumeAuthorization; } | null) => Promise<void>,
      executeModeBody: ((...args: any[]): any => (executeModeBody as any)(__ctx, ...args)) as (mode: "full-export" | "incremental-sync" | "current-thread" | "recovery", resumeContext?: { readonly run: ResumableRunSnapshot; readonly authorization: ManualResumeAuthorization; } | null) => Promise<void>,
    };
  }
