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
import type {
  ArchiveReconnectState,
} from "../filesystem/indexeddb-handle-cache.js";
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

function workflowButtons(
  manager: OperationalManagerController,
): readonly HTMLButtonElement[] {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "production entrypoint requires manager ShadowRoot",
    );
  }
  return Object.freeze(
    Array.from(
      shadow.querySelectorAll<HTMLButtonElement>(
        "button[data-cbm-mode]",
      ),
    ),
  );
}

export function connectedArchiveWorkflowStatus(input: {
  readonly provider: "directory" | "local-qa";
  readonly replacedExisting: boolean;
  readonly localQaArea: string | null;
  readonly localQaRoot: string | null;
}): string {
  if (input.provider === "local-qa") {
    const area = input.localQaArea ?? "scratch/current";
    const root = input.localQaRoot?.trim() ?? "";
    const location = root.length === 0
      ? area
      : root.replaceAll("/", "\\") + "\\" + area.replaceAll("/", "\\");
    return "Local QA archive connected at " + location + ".";
  }
  return input.replacedExisting
    ? "Canonical local archive destination switched and qualified."
    : "Canonical local archive attached and qualified.";
}

/**
 * U5-A: every `workflowStatus(manager).textContent = ...` write is an event by
 * default. Only `setProgressStatus` marks a write as progress, so the helper
 * clears any progress attributes before returning the slot.
 */
function workflowStatus(
  manager: OperationalManagerController,
): HTMLElement {
  const status = workflowStatusSlot(manager);
  delete status.dataset.cbmStatusKind;
  delete status.dataset.cbmStatusPhase;
  delete status.dataset.cbmStatusCount;
  delete status.dataset.cbmStatusRateLimited;
  return status;
}

function setProgressStatus(
  manager: OperationalManagerController,
  input: {
    readonly text: string;
    readonly phase: string;
    readonly discovered: number;
    readonly rateLimited: boolean;
  },
): void {
  const status = workflowStatusSlot(manager);
  status.dataset.cbmStatusKind = "progress";
  status.dataset.cbmStatusPhase = input.phase;
  status.dataset.cbmStatusCount = String(input.discovered);
  status.dataset.cbmStatusRateLimited = String(input.rateLimited);
  status.textContent = input.text;
}

function workflowStatusSlot(
  manager: OperationalManagerController,
): HTMLElement {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "production entrypoint requires manager ShadowRoot",
    );
  }
  const status =
    shadow.querySelector<HTMLElement>(
      "[data-cbm-workflow-status]",
    );
  if (status === null) {
    throw new Error(
      "production entrypoint workflow status slot is missing",
    );
  }
  return status;
}

function actionButtons(
  manager: OperationalManagerController,
  action: string,
): readonly HTMLButtonElement[] {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "production entrypoint requires manager ShadowRoot",
    );
  }
  return Object.freeze(
    Array.from(
      shadow.querySelectorAll<HTMLButtonElement>(
        `button[data-cbm-action="${action}"]`,
      ),
    ),
  );
}

function setTextSlots(
  manager: OperationalManagerController,
  selector: string,
  value: string,
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    return;
  }
  for (const node of Array.from(
    shadow.querySelectorAll<HTMLElement>(
      selector,
    ),
  )) {
    node.textContent = value;
  }
}

function providerTimestampIso(
  value: number | null,
): string | null {
  if (
    value === null ||
    !Number.isFinite(value)
  ) {
    return null;
  }
  const milliseconds =
    Math.abs(value) < 100_000_000_000
      ? value * 1000
      : value;
  const date =
    new Date(milliseconds);
  return Number.isNaN(
    date.getTime(),
  )
    ? null
    : date.toISOString();
}

function liveInventorySelectionMetadata(
  input: ChatGptLiveInventory,
): readonly ConversationSelectionMetadata[] {
  const byId =
    new Map<
      string,
      {
        readonly conversationId:
          string;
        readonly observedAt:
          string | null;
        readonly sortValue:
          number | null;
      }
    >();

  const summaries = [
    ...input.general,
    ...input.archived,
    ...input.starred,
    ...Array.from(
      input.projectConversations.values(),
    ).flat(),
  ];
  for (const conversation of summaries) {
    const sortValue =
      conversation.updateTime ??
      conversation.createTime;
    const observedAt =
      providerTimestampIso(
        sortValue,
      );
    const existing =
      byId.get(
        conversation.id,
      );
    const existingSort =
      existing?.sortValue ??
      Number.NEGATIVE_INFINITY;
    const nextSort =
      sortValue ??
      Number.NEGATIVE_INFINITY;
    if (
      existing === undefined ||
      nextSort >
        existingSort ||
      (
        existing.observedAt === null &&
        observedAt !== null
      )
    ) {
      byId.set(
        conversation.id,
        {
          conversationId:
            conversation.id,
          observedAt,
          sortValue,
        },
      );
    }
  }

  return Object.freeze(
    Array.from(
      byId.values(),
    )
      .sort(
        (left, right) =>
          left.conversationId.localeCompare(
            right.conversationId,
          ),
      )
      .map(
        ({
          conversationId,
          observedAt,
        }) =>
          Object.freeze({
            conversationId,
            observedAt,
          }),
      ),
  );
}

function preparedSourceSelectionMetadata(
  source: PreparedImportSource,
): readonly ConversationSelectionMetadata[] {
  return Object.freeze(
    source.result.candidates
      .map((candidate) => {
        const raw =
          candidate.rawSource;
        const record =
          typeof raw === "object" &&
          raw !== null &&
          !Array.isArray(raw)
            ? raw as Readonly<
                Record<string, unknown>
              >
            : {};
        const update =
          typeof record.update_time ===
            "number" &&
          Number.isFinite(
            record.update_time,
          )
            ? record.update_time
            : null;
        const created =
          typeof record.create_time ===
            "number" &&
          Number.isFinite(
            record.create_time,
          )
            ? record.create_time
            : null;
        return Object.freeze({
          conversationId:
            String(
              candidate.identity.id,
            ),
          observedAt:
            providerTimestampIso(
              update ??
              created,
            ),
        });
      })
      .sort(
        (left, right) =>
          left.conversationId.localeCompare(
            right.conversationId,
          ),
      ),
  );
}

/**
 * T1: a refresh failure temporarily replaces the Problems section with a transient error card. The
 * real section content is kept here and restored after a successful refresh, so a stale failure
 * (for example SQLITE_NOTADB) never outlives the recovery while real unresolved entries survive.
 */
const SAVED_PROBLEMS_SECTIONS = new WeakMap<
  HTMLElement,
  { readonly nodes: readonly Node[]; readonly menuText: string | null }
>();

function saveProblemsBeforeTransientFailure(
  manager: OperationalManagerController,
  section: HTMLElement,
): void {
  if (SAVED_PROBLEMS_SECTIONS.has(section)) {
    return;
  }
  const button = manager.host.shadowRoot?.querySelector<HTMLButtonElement>(
    '[data-cbm-menu="problems"]',
  );
  SAVED_PROBLEMS_SECTIONS.set(section, {
    nodes: Array.from(section.childNodes),
    menuText: button?.textContent ?? null,
  });
}

function restoreProblemsAfterSuccessfulRefresh(
  manager: OperationalManagerController,
  recoveryRequired: boolean,
): void {
  const section = manager.host.shadowRoot?.querySelector<HTMLElement>(
    '[data-cbm-section="problems"]',
  );
  if (section === null || section === undefined) {
    return;
  }
  const saved = SAVED_PROBLEMS_SECTIONS.get(section);
  if (saved === undefined) {
    return;
  }
  SAVED_PROBLEMS_SECTIONS.delete(section);
  section.replaceChildren(...saved.nodes);
  const button = manager.host.shadowRoot?.querySelector<HTMLButtonElement>(
    '[data-cbm-menu="problems"]',
  );
  if (button !== null && button !== undefined && saved.menuText !== null) {
    button.textContent = saved.menuText;
  }
  presentProblemsRecoveryContext(manager, recoveryRequired);
}

function syncProblemsMenuCount(
  manager: OperationalManagerController,
  count: number,
): void {
  const button =
    manager.host.shadowRoot?.querySelector<HTMLButtonElement>(
      '[data-cbm-menu="problems"]',
    );
  if (button === null || button === undefined) {
    return;
  }
  button.textContent =
    count > 0
      ? "Problems (" + String(count) + ")"
      : "Problems";
}

/** Run lane Attempt value: the durable attempt number once it is recorded. */
function laneAttemptText(attempt: number | null): string {
  return attempt === null ? "starting" : String(attempt);
}

/**
 * Results keep raw codes, run ids and report paths inside one collapsed
 * "Technical details" disclosure, after the plain outcome and next actions.
 */
function technicalDetailsDisclosure(
  doc: Document,
  text: string,
): HTMLElement {
  const disclosure = doc.createElement("details");
  disclosure.className = "disclosure";
  const summary = doc.createElement("summary");
  summary.textContent = "Technical details";
  const body = doc.createElement("div");
  body.className = "disclosure-body";
  const detail = doc.createElement("p");
  detail.className = "projection-note";
  detail.dataset.cbmTechnicalDetail = "";
  detail.textContent = text;
  body.append(detail);
  disclosure.append(summary, body);
  return disclosure;
}

/**
 * Move keyboard focus to the destination tab's heading, the same way Results
 * Logs focuses Recent run logs. The heading is not in the tab order.
 */
function focusPanelHeading(
  manager: OperationalManagerController,
  tab: "archive" | "problems" | "review",
): void {
  const heading =
    manager.host.shadowRoot?.querySelector<HTMLElement>(
      '[data-cbm-tab-panel="' + tab + '"] .section-heading h2',
    );
  if (heading === null || heading === undefined) {
    return;
  }
  heading.scrollIntoView({ block: "start" });
  if (!heading.hasAttribute("tabindex")) {
    heading.tabIndex = -1;
  }
  heading.focus();
}

/**
 * U6-5: the Results next actions. Inspect archive and Logs only switch tabs, so
 * they carry no gate and are shared by the completed, cancelled and failed
 * Results. Attention and failed Results also get Open Problems.
 */
function createReviewActions(
  manager: OperationalManagerController,
  includeProblems = false,
): HTMLElement {
  const doc = manager.host.ownerDocument;
  const actions = doc.createElement("div");
  actions.className = "review-actions";
  const archiveButton = doc.createElement("button");
  archiveButton.type = "button";
  archiveButton.className = "control";
  archiveButton.textContent = "Inspect archive";
  archiveButton.addEventListener(
    "click",
    () => {
      manager.activateTab("archive");
      focusPanelHeading(manager, "archive");
    },
  );
  const logsButton = doc.createElement("button");
  logsButton.type = "button";
  logsButton.className = "control";
  logsButton.textContent = "Logs";
  logsButton.addEventListener(
    "click",
    () => {
      manager.activateTab("activity");
      const recent = manager.host.shadowRoot?.querySelector<HTMLElement>(
        '[data-cbm-section="recent-runs"]',
      );
      recent?.scrollIntoView({ block: "start" });
      const heading = recent?.querySelector<HTMLElement>("h2");
      if (heading !== null && heading !== undefined) {
        if (!heading.hasAttribute("tabindex")) {
          heading.tabIndex = -1;
        }
        heading.focus();
      }
    },
  );
  // Attention Results get a direct route to the Problems tab (same tab activation as the other review actions).
  const problemsButton = doc.createElement("button");
  problemsButton.type = "button";
  problemsButton.className = "control primary";
  problemsButton.textContent = "Open Problems";
  problemsButton.addEventListener(
    "click",
    () => {
      manager.activateTab("problems");
      focusPanelHeading(manager, "problems");
    },
  );
  actions.append(
    ...(includeProblems ? [problemsButton] : []),
    archiveButton,
    logsButton,
  );
  return actions;
}

/**
 * U6-2: the Dashboard hero follows the archive, scan, selection and run state,
 * and each disabled backup mode shows a visible reason that its card also
 * exposes through aria-describedby. Presentation only: no action ID, handler or
 * enable/disable gate is changed here.
 */
const INDEX_BLOCKED_REASON =
  "The attached archive's index on disk is missing or invalid. Rebuild it with Attach, or reattach the archive.";

/** The hero highlights Choose archive, so its sentence names that control. Mode cards keep Attach. */
const INDEX_BLOCKED_HERO =
  "The attached archive's index on disk is missing or invalid. Choose archive to rebuild it, or use Attach on the destination card.";

export type DashboardOperationKind =
  | "scan"
  | "run"
  | "run-pending"
  | "recovery-preparation"
  | "local-outputs"
  | null;

/** Pure: the operation kind the Dashboard and Selection footer describe. */
export function dashboardOperationKind(
  running: boolean,
  activeOperation: string | undefined,
  pendingStart: "lease-wait" | "recovery-preparation" | null = null,
): DashboardOperationKind {
  if (!running) {
    return null;
  }
  // A claimed run that has not started its provider work is not "a backup in progress".
  if (activeOperation === "run" && pendingStart === "lease-wait") {
    return "run-pending";
  }
  if (activeOperation === "run" && pendingStart === "recovery-preparation") {
    return "recovery-preparation";
  }
  return activeOperation === "scan"
    ? "scan"
    : activeOperation === "run"
      ? "run"
      : "local-outputs";
}

export function presentDashboardGuidance(
  manager: OperationalManagerController,
  state: {
    readonly destroyed: boolean;
    readonly archiveReady: boolean;
    readonly attaching: boolean;
    readonly operation: DashboardOperationKind;
    readonly resumablePending: boolean;
    readonly recoveryPending: boolean;
    readonly scannedCount: number | null;
    readonly selectedCount: number;
    /** Bug 2: the attached archive's on-disk index is in question. */
    readonly indexBlocked?: boolean;
    /** Set after a failed or partial run so the hero does not fall back to the idle scan prompt. */
    readonly attentionText?: string | null;
    readonly reconnectState?: ArchiveReconnectState;
    readonly reconnectFolderName?: string;
  },
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null || state.destroyed) {
    return;
  }
  const plural = (count: number): string =>
    String(count) + (count === 1 ? " conversation" : " conversations");
  const scanBusy = "A scan is in progress. Use Stop scan in the bar above.";
  const runBusy =
    "A backup run is in progress. Use Pause or Stop in the bar above.";
  const outputsBusy =
    "Local outputs are updating. Backup modes unlock when they finish.";
  const runPending =
    "The backup has not started yet. It is waiting for the archive run lease. Use Stop in the bar above to cancel it.";
  const recoveryPreparing =
    "Recovery preparation is underway. It uses local files only and makes no ChatGPT requests. Controls become available when the Recovery run begins.";

  let backupReason: string | null = null;
  if (state.operation === "scan") {
    backupReason = scanBusy;
  } else if (state.operation === "run") {
    backupReason = runBusy;
  } else if (state.operation === "run-pending") {
    backupReason = runPending;
  } else if (state.operation === "recovery-preparation") {
    backupReason = recoveryPreparing;
  } else if (state.operation === "local-outputs") {
    backupReason = outputsBusy;
  } else if (state.indexBlocked === true) {
    backupReason = INDEX_BLOCKED_REASON;
  } else if (!state.archiveReady) {
    backupReason = state.attaching
      ? "The archive is being attached. Backup modes unlock when it is ready."
      : "Attach a local archive before starting a backup.";
  } else if (state.resumablePending) {
    backupReason =
      "An interrupted run is waiting. Resume it on the Run tab before starting another backup.";
  } else if (state.recoveryPending) {
    backupReason =
      "Recovery is required first. Use Recovery or open Problems.";
  }
  let recoveryReason: string | null = null;
  if (state.operation === "scan") {
    recoveryReason = scanBusy;
  } else if (state.operation === "run") {
    recoveryReason = runBusy;
  } else if (state.operation === "run-pending") {
    recoveryReason = runPending;
  } else if (state.operation === "recovery-preparation") {
    recoveryReason = recoveryPreparing;
  } else if (state.operation === "local-outputs") {
    recoveryReason = outputsBusy;
  } else if (state.indexBlocked === true) {
    recoveryReason = INDEX_BLOCKED_REASON;
  } else if (!state.archiveReady) {
    recoveryReason = "Recovery needs an attached archive.";
  } else if (!state.recoveryPending) {
    recoveryReason =
      "Recovery is available only when an interrupted or problem state is reported.";
  }
  for (const [kind, reason] of [
    ["full-export", backupReason],
    ["incremental-sync", backupReason],
    ["current-thread", backupReason],
    ["recovery", recoveryReason],
  ] as const) {
    const slot = shadow.querySelector<HTMLElement>(
      '[data-cbm-mode-reason="' + kind + '"]',
    );
    if (slot !== null) {
      slot.textContent = reason ?? "";
      slot.hidden = reason === null;
    }
  }

  let title = "Back up ChatGPT with a local canonical archive";
  let text: string;
  let primary: "attach-archive" | "scan-live" | "reconnect-archive" | null;
  if (state.operation === "scan") {
    primary = null;
    title = "Scanning ChatGPT";
    text = scanBusy;
  } else if (state.operation === "local-outputs") {
    primary = null;
    title = "Updating local outputs";
    text = outputsBusy;
  } else if (state.operation === "run") {
    primary = null;
    title = "A backup is in progress";
    text =
      "Use Pause or Stop in the bar above. Progress is on the Run tab.";
  } else if (state.operation === "run-pending") {
    primary = null;
    title = "Waiting for the archive run lease";
    text = runPending;
  } else if (state.operation === "recovery-preparation") {
    primary = null;
    title = "Recovery preparation is underway";
    text = recoveryPreparing;
  } else if (state.indexBlocked === true) {
    primary = "attach-archive";
    title = "Archive index needs attention";
    text = INDEX_BLOCKED_HERO;
  } else if (
    !state.archiveReady &&
    (state.reconnectState === "prompt" ||
      state.reconnectState === "ready")
  ) {
    primary = "reconnect-archive";
    title = "Reconnect your archive";
    text =
      "Reconnect “" +
      (state.reconnectFolderName ?? "the last used folder") +
      "” to continue, or choose a different archive folder.";
  } else if (!state.archiveReady) {
    primary = "attach-archive";
    text = state.attaching
      ? "Attaching the archive. Backup modes unlock when it is ready."
      : state.scannedCount === 0
        ? "The scan found no conversations. Choose the local archive folder first, or check Settings \u2014 Scan scopes."
      : state.scannedCount !== null
        ? plural(state.scannedCount) +
          " found. Choose the local archive folder to back them up."
        : "Next: choose the local archive folder. Backup modes unlock after it is attached. You can scan ChatGPT now to preview conversations.";
  } else if (state.resumablePending) {
    primary = null;
    title = "An interrupted run is waiting";
    text =
      "Open the Run tab to Resume it. Other backup modes stay locked until then.";
  } else if (state.recoveryPending) {
    primary = null;
    title = "Recovery is required";
    text = "Use Recovery below, or open Problems for the reason.";
  } else if (state.attentionText) {
    primary = null;
    title = "The last backup needs attention";
    text = state.attentionText;
  } else if (state.scannedCount === null) {
    primary = "scan-live";
    text =
      "Next: scan the signed-in account to list conversations, or start a backup mode below.";
  } else if (state.scannedCount === 0) {
    primary = "scan-live";
    text =
      "The scan found no conversations. Check Settings \u2014 Scan scopes, then scan again.";
  } else if (state.selectedCount > 0) {
    primary = null;
    text =
      plural(state.selectedCount) +
      " selected. Open Scan & Select and press Run selected, or start a backup mode below.";
  } else {
    primary = null;
    text =
      plural(state.scannedCount) +
      " found. Select some on Scan & Select, or start a Full Export of everything below.";
  }
  const heroTitle = shadow.querySelector<HTMLElement>(
    "[data-cbm-hero-title]",
  );
  if (heroTitle !== null) {
    heroTitle.textContent = title;
  }
  const heroText = shadow.querySelector<HTMLElement>(
    "[data-cbm-hero-text]",
  );
  if (heroText !== null) {
    heroText.textContent = text;
  }
  for (const action of ["attach-archive", "scan-live", "reconnect-archive"] as const) {
    for (const button of shadow.querySelectorAll<HTMLButtonElement>(
      '[data-cbm-tab-panel="overview"] .hero-actions > button[data-cbm-action="' +
        action +
        '"]',
    )) {
      button.classList.toggle("primary", primary === action);
    }
  }
}

const PROBLEMS_CLEAN_TITLE = "No action required";

const PROBLEMS_CLEAN_DETAIL =
  "The durable problem registry has no unresolved records for the selected conversations.";

const PROBLEMS_EMPTY_DEFAULT =
  "No unresolved problems. Problems from earlier runs stay listed here until they are resolved.";

/**
 * N2/P1: while local recovery is required, the zero-problem copy must say so, both in the
 * template paragraph and in the clean card a completed run renders. Presentation only;
 * "no unresolved backup problems" keeps its meaning.
 */
function presentProblemsRecoveryContext(
  manager: OperationalManagerController,
  recoveryRequired: boolean,
): void {
  const shadow = manager.host.shadowRoot;
  if (shadow === null) {
    return;
  }
  const empty = shadow.querySelector<HTMLElement>(
    "[data-cbm-problems-empty]",
  );
  // P2: while an operation runs, Recovery is not clickable, so the copy must not point at it.
  const busy =
    manager.host.dataset.cbmWorkflowBusy === "true";
  if (empty !== null) {
    empty.textContent = recoveryRequired
      ? busy
        ? "No unresolved backup problems. Local recovery is required. Recovery is available when the current operation finishes."
        : "No unresolved backup problems. Local recovery is required; use Recovery above."
      : PROBLEMS_EMPTY_DEFAULT;
  }
  const title = shadow.querySelector<HTMLElement>(
    "[data-cbm-problems-clean-title]",
  );
  if (title !== null) {
    title.textContent = recoveryRequired
      ? "No backup problems"
      : PROBLEMS_CLEAN_TITLE;
  }
  const detail = shadow.querySelector<HTMLElement>(
    "[data-cbm-problems-clean-detail]",
  );
  if (detail !== null) {
    detail.textContent = recoveryRequired
      ? PROBLEMS_CLEAN_DETAIL +
        (busy
          ? " Local recovery is required. Recovery is available when the current operation finishes."
          : " Local recovery is required; use Recovery above.")
      : PROBLEMS_CLEAN_DETAIL;
  }
}

function renderRunReview(
  manager: OperationalManagerController,
  input: {
    readonly mode: ArchiveWorkflowMode;
    readonly headline: string;
    readonly summary: ArchiveWorkflowRunReport["summary"];
    readonly artifactPath: string;
    readonly semanticPending: number | null;
    readonly failureDetail: string;
    readonly reviewNotes?: readonly string[];
    readonly durableProblems:
      readonly ProblemRecord[];
    readonly archiveStatusByConversationId?:
      ReadonlyMap<string, string>;
    readonly actions?: {
      readonly retry: (conversationId: string) => void;
      readonly setProblemState: (
        problemId: string,
        state: "DEFERRED" | "USER_REVIEWED",
      ) => Promise<void>;
      readonly jump: (conversationId: string) => void;
    };
  },
): void {
  const shadow = manager.host.shadowRoot;
  const section = shadow?.querySelector<HTMLElement>(
    '[data-cbm-section="review"]',
  );
  const problems = shadow?.querySelector<HTMLElement>(
    '[data-cbm-section="problems"]',
  );
  if (
    section === null ||
    section === undefined ||
    problems === null ||
    problems === undefined
  ) {
    return;
  }

  SAVED_PROBLEMS_SECTIONS.delete(problems);
  const doc = manager.host.ownerDocument;
  const heading = doc.createElement("h2");
  const permittedGaps =
    input.summary.failed === 0 &&
    input.summary.rejected === 0 &&
    (input.summary.skipped > 0 ||
      input.summary.unavailable > 0) &&
    input.headline !== "failed" &&
    input.headline !== "cancelled";
  heading.textContent =
    permittedGaps
      ? "Backup complete with permitted skips"
      : input.headline === "clean-complete"
        ? "Backup complete"
        : input.headline === "partial"
          ? "Backup completed with attention required"
          : input.headline === "cancelled"
            ? "Backup cancelled"
            : "Backup failed";

  const outcomeSentence = permittedGaps
    ? "The backup finished. Some conversations were skipped as the rules allow."
    : input.headline === "clean-complete"
      ? "The backup finished and every selected conversation was saved."
      : input.headline === "partial"
        ? "The backup finished, but some conversations need attention. Open Problems to see which ones and what to do next."
        : input.headline === "cancelled"
          ? "The backup was stopped before it finished. Conversations already saved stay in the archive."
          : "The backup failed before it finished. Open Problems for the reason and the next step.";
  const note = doc.createElement("p");
  note.className = "projection-note";
  note.textContent = outcomeSentence;
  const firstProblemTitle =
    input.durableProblems[0]?.detail.context.conversationTitle ?? "";
  const attentionNote = doc.createElement("p");
  attentionNote.className = "projection-note";
  attentionNote.dataset.cbmResultsAttention = "";
  attentionNote.textContent =
    firstProblemTitle === ""
      ? ""
      : "Needs attention first: " + firstProblemTitle + ".";
  attentionNote.hidden = firstProblemTitle === "";

  const kpis = doc.createElement("div");
  kpis.className = "review-kpis";
  const rows = [
    ["Selected", input.summary.selected],
    ["Committed", input.summary.committed],
    ["Unchanged", input.summary.unchanged],
    ["Rejected", input.summary.rejected],
    ["Unavailable", input.summary.unavailable],
    ["Skipped", input.summary.skipped],
    ["Failed", input.summary.failed],
  ] as const;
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

  const actions = createReviewActions(
    manager,
    input.durableProblems.length > 0 ||
      input.headline === "partial" ||
      input.headline === "failed",
  );

  const detail = doc.createElement("details");
  detail.className = "disclosure";
  const summary = doc.createElement("summary");
  summary.textContent = "Technical details";
  const body = doc.createElement("div");
  body.className = "disclosure-body";
  const archiveState = doc.createElement("p");
  const completionLabel =
    input.headline === "clean-complete"
      ? "complete"
      : input.headline === "partial"
        ? "attention required"
        : input.headline === "cancelled"
          ? "stopped"
          : "failed";
  const semanticLabel =
    input.semanticPending === null
      ? "refreshed on the next run"
      : input.semanticPending === 0
        ? "current"
        : String(input.semanticPending) + " conversation(s) not yet current";
  archiveState.textContent =
    "Completion: " + completionLabel + ". Semantic index: " + semanticLabel + ".";
  const technical = doc.createElement("p");
  technical.className = "projection-note";
  technical.dataset.cbmTechnicalDetail = "";
  technical.textContent =
    "T030 headline " + input.headline + "; semantic non-current " +
    (input.semanticPending === null
      ? "not recomputed during archive reconnect"
      : String(input.semanticPending)) +
    "." + input.failureDetail +
    " Execution report: " + input.artifactPath + "." +
    (input.headline === "cancelled"
      ? " Terminal state: CANCELLED, durably recorded."
      : "");
  body.append(archiveState, technical);
  for (const reviewNote of input.reviewNotes ?? []) {
    const note = doc.createElement("p");
    note.className = "projection-note";
    note.textContent = reviewNote;
    body.append(note);
  }
  detail.append(summary, body);

  section.replaceChildren(
    heading,
    note,
    attentionNote,
    kpis,
    actions,
    detail,
  );

  const problemHeading = doc.createElement("h2");
  problemHeading.textContent = "Problems";
  syncProblemsMenuCount(
    manager,
    input.durableProblems.length,
  );

  if (input.durableProblems.length === 0) {
    const clean = doc.createElement("div");
    clean.className = "problem problem-clean";
    clean.dataset.cbmProblemsClean = "true";
    const cleanTitle = doc.createElement("strong");
    cleanTitle.dataset.cbmProblemsCleanTitle = "true";
    cleanTitle.textContent = PROBLEMS_CLEAN_TITLE;
    const cleanDetail = doc.createElement("p");
    cleanDetail.dataset.cbmProblemsCleanDetail = "true";
    cleanDetail.textContent = PROBLEMS_CLEAN_DETAIL;
    clean.append(cleanTitle, cleanDetail);
    problems.replaceChildren(
      problemHeading,
      clean,
    );
    return;
  }

  const summaryBar = doc.createElement("div");
  summaryBar.className = "problem-summary";
  const summaryStrong = doc.createElement("strong");
  summaryStrong.textContent =
    `${String(input.durableProblems.length)} durable problem${input.durableProblems.length === 1 ? "" : "s"} require attention`;
  const summarySpan = doc.createElement("span");
  summarySpan.textContent =
    "These records survive later runs. Each item includes the latest reason, retry state, occurrence history, and affected conversation context.";
  summaryBar.append(
    summaryStrong,
    summarySpan,
  );

  const list = doc.createElement("div");
  list.className = "problem-list";
  for (const problem of input.durableProblems) {
    const item = doc.createElement("article");
    item.className = "problem";

    const title = doc.createElement("strong");
    title.className = "problem-title";
    title.textContent =
      problem.detail.context.conversationTitle ||
      problem.detail.context.conversationId;

    const badge = doc.createElement("span");
    badge.className = "problem-badge";
    badge.textContent =
      problem.state + " · " + problem.severity;
    badge.dataset.tone =
      problem.severity === "ERROR" ||
      problem.severity === "CRITICAL"
        ? "danger"
        : "attention";

    const header = doc.createElement("div");
    header.className = "problem-header";
    header.append(title, badge);

    const identity = doc.createElement("span");
    identity.className = "problem-identity";
    identity.textContent =
      problem.category +
      " · " +
      problem.detail.context.conversationId;

    const reason = doc.createElement("p");
    reason.className = "problem-meta";
    const detail = problem.detail;
    const latestReason =
      detail.lastErrorMessage ??
      detail.lastErrorCode ??
      "No error message was recorded.";
    reason.textContent = [
      latestReason,
      detail.lastErrorCode === null
        ? null
        : `code ${detail.lastErrorCode}`,
      detail.lastHttpStatus === null
        ? null
        : `HTTP ${String(detail.lastHttpStatus)}`,
      detail.currentRetryState === null
        ? null
        : `retry ${detail.currentRetryState}`,
      `${String(problem.occurrenceCount)} occurrence(s)`,
      `${String(
        detail.occurrences.filter(
          (occurrence) =>
            occurrence.runId !== null &&
            occurrence.runId === problem.linkedRunId,
        ).length,
      )} attempt(s) this run`,
      `${String(detail.cumulativeAttempts)} cumulative attempt(s)`,
      "archive status " +
        (input.archiveStatusByConversationId?.get(
          detail.context.conversationId,
        ) ??
          (detail.context.archiveRelpath === null
            ? "no accepted conversation row"
            : "path recorded")),
      "manual recovery " +
        (detail.recoveries.length === 0
          ? "none recorded"
          : detail.recoveries[
              detail.recoveries.length - 1
            ]!.method),
      `first ${problem.firstSeenAt}`,
      `last ${problem.lastSeenAt}`,
    ].filter(
      (value): value is string =>
        value !== null,
    ).join(" · ");

    const scopeLine = doc.createElement("p");
    scopeLine.className = "problem-meta";
    const scope = detail.context.scope;
    scopeLine.textContent =
      (scope === "project"
        ? "Project"
        : scope === "general"
          ? "General"
          : "Scope unavailable") +
      (detail.context.projectName === null
        ? ""
        : " · " + detail.context.projectName);
    const actions = doc.createElement("div");
    actions.className = "problem-actions";
    const feedback = doc.createElement("p");
    feedback.className = "problem-meta";
    feedback.dataset.cbmProblemFeedback = "";
    feedback.setAttribute("role", "status");
    const showFeedback = (text: string): void => {
      feedback.textContent = text;
    };
    const copyProblemText = (value: string): void => {
      try {
        navigator.clipboard.writeText(value).then(
          () => showFeedback("Copied"),
          () => showFeedback("Could not copy"),
        );
      } catch {
        showFeedback("Could not copy");
      }
    };
    const showProblemUpdateFailed = (): void => {
      showFeedback("Could not update this problem");
    };
    const copyId = doc.createElement("button");
    copyId.type = "button";
    copyId.className = "control";
    copyId.textContent = "Copy conversation ID";
    copyId.addEventListener("click", () => {
      copyProblemText(detail.context.conversationId);
    });
    const copyTitle = doc.createElement("button");
    copyTitle.type = "button";
    copyTitle.className = "control";
    copyTitle.textContent = "Copy title";
    copyTitle.addEventListener("click", () => {
      copyProblemText(detail.context.conversationTitle);
    });
    const retry = doc.createElement("button");
    retry.type = "button";
    retry.className = "control";
    retry.textContent = "Retry now";
    retry.disabled = problem.retryEligible !== true;
    retry.addEventListener("click", () => {
      input.actions?.retry(
        detail.context.conversationId,
      );
    });
    const later = doc.createElement("button");
    later.type = "button";
    later.className = "control";
    later.textContent = "Leave for later";
    later.addEventListener("click", () => {
      void input.actions
        ?.setProblemState(problem.problemId, "DEFERRED")
        .then(() => {
          badge.textContent = "DEFERRED · " + problem.severity;
          showFeedback("Left for later.");
        })
        .catch(() => showProblemUpdateFailed());
    });
    const reviewed = doc.createElement("button");
    reviewed.type = "button";
    reviewed.className = "control";
    reviewed.textContent = "Mark reviewed";
    reviewed.addEventListener("click", () => {
      void input.actions
        ?.setProblemState(
          problem.problemId,
          "USER_REVIEWED",
        )
        .then(() => {
          badge.textContent =
            "USER_REVIEWED · " + problem.severity;
          showFeedback("Marked reviewed.");
        })
        .catch(() => showProblemUpdateFailed());
    });
    const jump = doc.createElement("button");
    jump.type = "button";
    jump.className = "control";
    jump.textContent = "Show log events";
    jump.addEventListener("click", () => {
      input.actions?.jump(
        detail.context.conversationId,
      );
    });
    actions.append(
      copyId,
      copyTitle,
      retry,
      later,
      reviewed,
      jump,
    );
    item.append(
      header,
      identity,
      scopeLine,
      reason,
      actions,
      feedback,
    );
    list.append(item);
  }

  const problemActions = doc.createElement("div");
  problemActions.className = "problem-actions";
  const openActivity = doc.createElement("button");
  openActivity.type = "button";
  openActivity.className = "control primary";
  openActivity.textContent = "Open Logs";
  openActivity.addEventListener(
    "click",
    () => manager.activateTab("activity"),
  );
  const inspectArchive = doc.createElement("button");
  inspectArchive.type = "button";
  inspectArchive.className = "control";
  inspectArchive.textContent = "Inspect Archive";
  inspectArchive.addEventListener(
    "click",
    () => manager.activateTab("archive"),
  );
  problemActions.append(
    openActivity,
    inspectArchive,
  );

  problems.replaceChildren(
    problemHeading,
    summaryBar,
    list,
    problemActions,
  );
}

function describeInitialWorkflowAvailability(
  manager: OperationalManagerController,
): void {
  for (const button of workflowButtons(manager)) {
    button.disabled = true;
    button.setAttribute(
      "aria-disabled",
      "true",
    );
  }
  for (const action of [
    "run-selected-sync",
    "run-recovery",
    "resume-run",
    "stop-run",
    "generate-derived",
    "regenerate-reader",
    "refresh-outputs",
  ]) {
    for (const button of actionButtons(
      manager,
      action,
    )) {
      button.disabled = true;
      button.setAttribute(
        "aria-disabled",
        "true",
      );
    }
  }
  for (const button of manager.host.shadowRoot?.querySelectorAll<HTMLButtonElement>(
    "[data-cbm-show-when]",
  ) ?? []) {
    button.hidden = true;
  }
  workflowStatus(manager).textContent =
    "Choose or reconnect the canonical local archive before starting a backup. Signed-in ChatGPT remains the primary source; prepared import is an explicit fallback.";
}

/**
 * U5-B: the Pause control keeps one constant accessible name and exposes its
 * state with aria-pressed; the bar also shows visible paused-state text.
 */
function syncPauseState(
  manager: OperationalManagerController,
  paused: boolean,
): void {
  for (const button of actionButtons(
    manager,
    "pause-acquisition",
  )) {
    button.setAttribute(
      "aria-pressed",
      String(paused),
    );
  }
  if (manager.host.shadowRoot !== null) {
    applyAcquisitionPauseDisplay(manager.host.shadowRoot, paused);
  }
  const stateText =
    manager.host.shadowRoot?.querySelector<HTMLElement>(
      "[data-cbm-pause-state]",
    );
  if (stateText !== null && stateText !== undefined) {
    stateText.hidden = !paused;
  }
}

/** U5-E: one titled group of confirmation facts. */
interface ReviewGroup {
  readonly title: string;
  readonly rows: readonly ReviewRow[];
}

/**
 * A row is a sentence, or a "Label: value" fact rendered as a dt/dd pair.
 * The rendered text content keeps the original "Label: value" wording.
 */
type ReviewRow =
  | string
  | {
      readonly text: string;
      readonly details?: {
        readonly summary: string;
        readonly text: string;
      };
    };

function renderReviewGroups(
  documentValue: Document,
  body: HTMLElement,
  groups: readonly ReviewGroup[],
): void {
  for (const group of groups) {
    const section = documentValue.createElement("section");
    section.className = "preflight-group";
    const heading = documentValue.createElement("h3");
    heading.textContent = group.title;
    section.append(heading);
    let list: HTMLDListElement | null = null;
    for (const row of group.rows) {
      const text = typeof row === "string" ? row : row.text;
      const separator = text.indexOf(": ");
      if (separator <= 0 || separator > 60) {
        list = null;
        const sentence = documentValue.createElement("p");
        sentence.textContent = text;
        section.append(sentence);
      } else {
        if (list === null) {
          list = documentValue.createElement("dl");
          section.append(list);
        }
        const term = documentValue.createElement("dt");
        term.textContent = text.slice(0, separator + 2);
        const value = documentValue.createElement("dd");
        value.textContent = text.slice(separator + 2);
        list.append(term, value);
      }
      if (typeof row !== "string" && row.details !== undefined) {
        const details = documentValue.createElement("details");
        const summary = documentValue.createElement("summary");
        summary.textContent = row.details.summary;
        const detailText = documentValue.createElement("p");
        detailText.textContent = row.details.text;
        details.append(summary, detailText);
        section.append(details);
        list = null;
      }
    }
    body.append(section);
  }
}

function formatTimeoutTriplet(values: readonly (number | undefined)[]): string {
  if (values.some((value) => value === undefined)) {
    return values.map((value) => String(value ?? "default")).join("/") + " ms";
  }
  const numbers = values as readonly number[];
  return (
    numbers.map((value) => formatMillisecondHint(value).replace(/^= /u, "")).join(" / ") +
    " (" +
    numbers.map(String).join("/") +
    " ms)"
  );
}

/**
 * U5-C: names the active operation in the bar. A scan shows scan wording and
 * a Stop scan control; a run keeps the existing Stop wording and Skip. The
 * Stop action ID and handler are unchanged; only presentation differs.
 */
type ActiveOperationPresentation =
  | { readonly kind: "scan" }
  | {
      readonly kind: "run";
      readonly label: string;
      /**
       * Explicit stage, never parsed from status prose. "pending": claimed and waiting for the
       * archive lease. "recovery-preparation": Recovery is preparing locally. "active" (default):
       * the run phase has started.
       */
      readonly stage?: "pending" | "recovery-preparation" | "active";
      readonly mode?: string;
    }
  | null;

function runOperationLabel(
  mode: string,
  resumed: boolean,
): string {
  return resumed ? "Resume" : (RUN_MODE_LABELS[mode] ?? mode);
}

/** The active-operation bar title follows the explicit stage, so a pending or preparing run is never called in progress. */
function runBarHeading(
  operation: Exclude<ActiveOperationPresentation, null | { readonly kind: "scan" }>,
): string {
  if (operation.stage === "recovery-preparation") {
    return "Recovery preparation \u00b7 local files only";
  }
  if (operation.stage === "pending") {
    return "Backup waiting to start \u00b7 " + operation.label;
  }
  if (operation.mode === "recovery") {
    return "Recovery in progress";
  }
  return "Backup run in progress \u00b7 " + operation.label;
}

/** Shown only while a scan is the active operation. Skip does not apply to scans. */
export const SCAN_SKIP_GUIDANCE =
  "Skip applies to backup runs, not to this scan.";

/** The next unstarted conversation Skip would record. Same order as the Skip click. */
export function nextUnstartedSkipTarget(control: {
  readonly inFlightId: string | null;
  readonly orderedIds: readonly string[];
  readonly settled: ReadonlySet<string>;
  readonly skipped: ReadonlySet<string>;
}): string | null {
  const currentIndex =
    control.inFlightId === null
      ? -1
      : control.orderedIds.indexOf(control.inFlightId);
  const searchFrom = currentIndex >= 0 ? currentIndex + 1 : 0;
  for (
    let index = searchFrom;
    index < control.orderedIds.length;
    index += 1
  ) {
    const candidate = control.orderedIds[index] ?? null;
    if (
      candidate !== null &&
      candidate !== control.inFlightId &&
      !control.settled.has(candidate) &&
      !control.skipped.has(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

/**
 * Run-only explanation of the existing label. Skip still targets the next
 * unstarted conversation and leaves the in-flight conversation alone.
 */
export function backupRunSkipGuidance(input: {
  readonly scopeKnown: boolean;
  readonly targetLabel: string | null;
}): string {
  const behavior =
    "Skips the next unstarted conversation, not the one being saved now.";
  if (!input.scopeKnown) {
    return behavior + " The name appears when the run scope is known.";
  }
  if (input.targetLabel === null) {
    return behavior + " No later conversation is left.";
  }
  return behavior + " Next: " + input.targetLabel + ".";
}

function setActiveOperation(
  manager: OperationalManagerController,
  operation: ActiveOperationPresentation,
): void {
  const root = manager.host.shadowRoot;
  if (operation === null) {
    delete manager.host.dataset.cbmActiveOperation;
  } else {
    manager.host.dataset.cbmActiveOperation = operation.kind;
  }
  const heading =
    root?.querySelector<HTMLElement>(
      "[data-cbm-active-operation-heading]",
    );
  if (heading !== null && heading !== undefined) {
    heading.textContent =
      operation === null
        ? "Operation in progress"
        : operation.kind === "scan"
          ? "Scan in progress"
          : runBarHeading(operation);
  }
  for (const button of actionButtons(manager, "stop-run")) {
    button.textContent =
      operation?.kind === "scan" ? "Stop scan" : "Stop active run";
  }
  const scanning = operation?.kind === "scan";
  if (scanning) {
    // Skip has nothing to skip during a scan; it stays enabled for runs.
    for (const button of actionButtons(manager, "skip-current")) {
      button.disabled = true;
      button.setAttribute("aria-disabled", "true");
    }
  }
  const skipNote =
    root?.querySelector<HTMLElement>("[data-cbm-skip-note]");
  if (skipNote !== null && skipNote !== undefined) {
    // Active runs fill this note from the live skip target. Pending and
    // recovery preparation keep the lease or preparation reason instead.
    if (scanning) {
      skipNote.textContent = SCAN_SKIP_GUIDANCE;
      skipNote.hidden = false;
    } else if (
      operation === null ||
      operation.stage !== "active"
    ) {
      skipNote.hidden = true;
    }
  }
}

function setWorkflowBusy(
  manager: OperationalManagerController,
  busy: boolean,
  paused = false,
): void {
  // A false transition must not enable run actions. The caller's
  // refreshWorkflowActionability decides which of them are allowed.
  if (busy) {
    for (const button of workflowButtons(manager)) {
      button.disabled = true;
      button.setAttribute(
        "aria-disabled",
        "true",
      );
    }
    for (const action of [
      "run-selected-sync",
      "run-recovery",
      "resume-run",
      "generate-derived",
      "regenerate-reader",
      "refresh-outputs",
    ]) {
      for (const button of actionButtons(
        manager,
        action,
      )) {
        button.disabled = true;
        button.setAttribute(
          "aria-disabled",
          "true",
        );
      }
    }
  }
  const resumeRunSelect =
    manager.host.shadowRoot
      ?.querySelector<HTMLSelectElement>(
        "[data-cbm-resume-run-select]",
      );
  if (
    busy &&
    resumeRunSelect !== null &&
    resumeRunSelect !== undefined
  ) {
    resumeRunSelect.disabled = true;
  }
  for (const action of [
    "stop-run",
    "pause-acquisition",
    "skip-current",
  ]) {
    for (const button of actionButtons(
      manager,
      action,
    )) {
      const waitingForLease =
        action !== "stop-run" &&
        busy &&
        manager.host.dataset.cbmLeaseWait === "true";
      button.disabled = !busy || waitingForLease;
      button.setAttribute(
        "aria-disabled",
        String(!busy || waitingForLease),
      );
    }
  }
  const leaseWaitReason =
    manager.host.shadowRoot?.querySelector<HTMLElement>(
      "[data-cbm-lease-wait-reason]",
    );
  if (
    leaseWaitReason !== null &&
    leaseWaitReason !== undefined
  ) {
    leaseWaitReason.hidden =
      !busy ||
      manager.host.dataset.cbmLeaseWait !== "true";
  }
  if (!busy) {
    delete manager.host.dataset.cbmLeaseWait;
  }
  syncPauseState(manager, paused);
  if (!busy) {
    setActiveOperation(manager, null);
  }
  manager.host.dataset.cbmWorkflowBusy =
    String(busy);
}

/**
 * While a backup waits for the archive run lease, Pause and Skip have no run to act on. They
 * stay disabled with a visible reason. Stop stays enabled because it can abort the pending start.
 */
function setLeaseWaitControls(
  manager: OperationalManagerController,
  waiting: boolean,
): void {
  if (waiting) {
    manager.host.dataset.cbmLeaseWait = "true";
  } else {
    delete manager.host.dataset.cbmLeaseWait;
  }
  const busy = manager.host.dataset.cbmWorkflowBusy === "true";
  const disabled = !busy || waiting;
  for (const action of ["pause-acquisition", "skip-current"]) {
    for (const button of actionButtons(manager, action)) {
      button.disabled = disabled;
      button.setAttribute("aria-disabled", String(disabled));
      if (waiting) {
        button.setAttribute("aria-describedby", "cbm-lease-wait-reason");
      } else {
        button.removeAttribute("aria-describedby");
      }
    }
  }
  const leaseWaitReason =
    manager.host.shadowRoot?.querySelector<HTMLElement>(
      "[data-cbm-lease-wait-reason]",
    );
  if (leaseWaitReason !== null && leaseWaitReason !== undefined) {
    leaseWaitReason.hidden = !waiting;
  }
}

/**
 * Shows a group's visible reason (or hides it when the action is available). The reason slot
 * is referenced by aria-describedby from each action, so the reason is also announced.
 */
function setGroupReason(
  manager: OperationalManagerController,
  group: string,
  reason: string | null,
): void {
  const slot = manager.host.shadowRoot?.querySelector<HTMLElement>(
    '[data-cbm-group-reason="' + group + '"]',
  );
  if (slot !== null && slot !== undefined) {
    slot.textContent = reason ?? "";
    slot.hidden = reason === null;
  }
}

function derivedCopiesBlockedReason(input: {
  readonly destroyed: boolean;
  readonly running: boolean;
  readonly attaching: boolean;
  readonly archiveReady: boolean;
  readonly indexBlocked: boolean;
  readonly resumablePending: boolean;
  readonly recoveryPending: boolean;
}): string | null {
  if (input.destroyed) {
    return null;
  }
  if (input.running) {
    return "Derived copies can be generated when the active operation finishes.";
  }
  if (input.attaching) {
    return "Derived copies can be generated after the archive finishes attaching.";
  }
  if (input.indexBlocked) {
    return "Derived copies need a healthy archive index. Rebuild it with Attach, or reattach the archive.";
  }
  if (!input.archiveReady) {
    return "Attach an archive before generating derived copies.";
  }
  if (input.resumablePending) {
    return "Resume or dismiss the interrupted run before generating derived copies.";
  }
  if (input.recoveryPending) {
    return "Recovery is required first. Use Recovery on the Problems tab.";
  }
  return null;
}

/** Visible reason for the Outputs group. It is not the Derived copies reason. */
export function outputsBlockedReason(input: {
  readonly destroyed: boolean;
  readonly running: boolean;
  readonly attaching: boolean;
  readonly archiveReady: boolean;
  readonly indexBlocked: boolean;
  readonly resumablePending: boolean;
  readonly recoveryPending: boolean;
}): string | null {
  if (input.destroyed) {
    return null;
  }
  if (input.running) {
    return "Refresh outputs can run when the active operation finishes. It rebuilds reading copies locally and makes no ChatGPT request.";
  }
  if (input.attaching) {
    return "Refresh outputs can run after the archive finishes attaching. It makes no ChatGPT request.";
  }
  if (input.indexBlocked) {
    return "Refresh outputs needs a healthy archive index. Rebuild it with Attach, or reattach the archive. It makes no ChatGPT request.";
  }
  if (!input.archiveReady) {
    return "Attach an archive before refreshing outputs. Refresh outputs makes no ChatGPT request.";
  }
  if (input.resumablePending) {
    return "Resume or dismiss the interrupted run before refreshing outputs.";
  }
  if (input.recoveryPending) {
    return "Recovery is required first. Use Recovery on the Problems tab before refreshing outputs.";
  }
  return null;
}

const RECOVERY_PREPARATION_CONTROL_REASON =
  "Recovery preparation uses local files only and makes no ChatGPT requests. Controls become available when the Recovery run begins.";

/**
 * The Recovery prelude is local-only and has no Stop or Pause target, so those controls stay
 * disabled with a stated reason until the run phase installs its real controls.
 */
function setRecoveryPreparationControlsLocked(
  manager: OperationalManagerController,
  locked: boolean,
): void {
  for (const action of [
    "stop-run",
    "pause-acquisition",
    "skip-current",
  ]) {
    for (const button of actionButtons(manager, action)) {
      if (locked) {
        button.disabled = true;
        button.setAttribute("aria-disabled", "true");
        button.title = RECOVERY_PREPARATION_CONTROL_REASON;
      } else {
        button.title = "";
      }
    }
  }
}

function runId(
  windowValue: Window,
  mode: ArchiveWorkflowMode,
): string {
  const nonce =
    typeof windowValue.crypto?.randomUUID ===
    "function"
      ? windowValue.crypto
          .randomUUID()
          .replaceAll("-", "")
          .slice(0, 16)
      : Math.random()
          .toString(36)
          .slice(2, 18);
  return (
    "run-" +
    mode +
    "-" +
    Date.now().toString(36) +
    "-" +
    nonce
  ).slice(0, 128);
}

const RUN_MODE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "full-export": "Full Export",
  "incremental-sync": "Incremental Sync",
  "current-thread": "Current Thread",
  recovery: "Recovery",
});

export {
  workflowButtons,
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
  setActiveOperation,
  setWorkflowBusy,
  setLeaseWaitControls,
  setGroupReason,
  derivedCopiesBlockedReason,
  RECOVERY_PREPARATION_CONTROL_REASON,
  setRecoveryPreparationControlsLocked,
  runId,
  RUN_MODE_LABELS,
};
export type {
  ReviewGroup,
  ReviewRow,
  ActiveOperationPresentation,
};
