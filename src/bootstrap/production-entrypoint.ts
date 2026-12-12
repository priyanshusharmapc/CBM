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
  let primary: "attach-archive" | "scan-live" | null;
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
  for (const action of ["attach-archive", "scan-live"] as const) {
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

const RUN_MODE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  "full-export": "Full Export",
  "incremental-sync": "Incremental Sync",
  "current-thread": "Current Thread",
  recovery: "Recovery",
});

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
  const savedNow =
    "The conversation being saved now is not skipped.";
  if (!input.scopeKnown) {
    return (
      "Skip next conversation skips the next conversation that has not started. " +
      savedNow +
      " The conversation is named after the run scope is known."
    );
  }
  if (input.targetLabel === null) {
    return (
      "Skip next conversation skips the next conversation that has not started. " +
      "There is no later unstarted conversation. " +
      savedNow
    );
  }
  return (
    "Skip next conversation skips the next conversation that has not started. Next: " +
    input.targetLabel +
    ". " +
    savedNow
  );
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
  return sha256Text(
    LEGACY_SETTINGS_FINGERPRINT_PREFIX +
      JSON.stringify(settings),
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

export function installProductionEntrypoint(
  documentValue: Document,
  windowValue: Window,
): ProductionEntrypointController {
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
    runtimeSettings = next;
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

  // Read-only checks used to classify a failed refresh and to gate Recovery. Nothing here
  // writes, renames or removes archive files.
  async function indexBytesValidForRuntime(
    activeRuntime: ProductionArchiveRuntime,
    bytes: Uint8Array,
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

  async function diskIndexValidForRuntime(
    activeRuntime: ProductionArchiveRuntime,
  ): Promise<boolean> {
    try {
      return await indexBytesValidForRuntime(
        activeRuntime,
        await activeRuntime.currentIndexBytes(),
      );
    } catch {
      return false;
    }
  }

  /** True when a staged (.next) or previous (.prev) image validates for the attached archive UUID. */
  async function validReplacementCandidateExists(
    activeRuntime: ProductionArchiveRuntime,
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
        if (await indexBytesValidForRuntime(activeRuntime, bytes)) {
          return true;
        }
      } catch {
        // An unreadable candidate is not eligible.
      }
    }
    return false;
  }

  /** Dashboard rows and the Archive card must not keep a ready / index-valid claim once the disk index is unverified. */
  function markArchiveViewsUnverified(reason: string): void {
    const shadow = manager.host.shadowRoot;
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

  /** T2: applied the moment the attached-index block holds, without waiting for a later Refresh health. */
  function applyIndexBlockedViews(): void {
    if (destroyed) {
      return;
    }
    markArchiveViewsUnverified(
      "the attached archive's index on disk is missing or invalid",
    );
    try {
      renderArchiveRefreshFailure(manager, INDEX_BLOCKED_REASON, true, {
        heading: "Archive index needs attention",
        warning:
          "The attached archive's index on disk is missing or invalid. Ordinary workflows stay blocked. Use Attach to rebuild the archive index, or reattach the archive.",
      });
    } catch {
      // The Dashboard rows and the marker above already carry the truthful state.
    }
    refreshWorkflowActionability();
  }

  /** Restores the idle Run tab after a pending-start state that ended without a run. */
  function clearPendingRunState(): void {
    const section = manager.host.shadowRoot?.querySelector<HTMLElement>(
      '[data-cbm-section="operational-state"]',
    );
    if (section?.dataset.cbmRuntimeStatus === "pending-start") {
      renderNoActiveOperationalState(manager);
    }
  }

  async function handleArchiveRefreshFailure(
    error: unknown,
  ): Promise<void> {
    if (destroyed) {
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
    const failedRuntime = runtime;
    let diskIndexUnusable = false;
    let candidateValid = false;
    if (failedRuntime !== null) {
      diskIndexUnusable = !(await diskIndexValidForRuntime(failedRuntime));
      if (diskIndexUnusable) {
        candidateValid = await validReplacementCandidateExists(failedRuntime);
      }
      if (destroyed || runtime !== failedRuntime) {
        return;
      }
    }
    const blockIndex = diskIndexUnusable && !candidateValid;
    if (blockIndex) {
      attachedIndexBlockedReason = INDEX_BLOCKED_REASON;
    } else if (diskIndexUnusable && candidateValid) {
      // Recovery may rebuild from the validated candidate; ordinary workflows stay blocked by recoveryActionable.
      attachedIndexBlockedReason = null;
    }

    localRecoveryHealth =
      Object.freeze({
        ready: false,
        reason:
          "Archive refresh failed: " +
          message,
      });
    recoveryActionable = !blockIndex;
    manager.host.dataset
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
          runtime?.archiveUuid ?? null,
      }),
    });

    try {
      renderArchiveRefreshFailure(
        manager,
        errorName + ": " + message,
        attachedIndexBlockedReason !== null,
      );
    } catch {
      // Keep the primary refresh failure visible through the workflow
      // status even if the Archive visibility slot itself is unavailable.
    }

    // The Dashboard must not keep a stale "ready" or "index valid" claim after the disk read failed.
    markArchiveViewsUnverified(localRecoveryHealth.reason);

    // W1: a complete sentence, exact action labels, and only the actions that are actually available.
    const trimmedMessage = message.trim();
    const messageSentence = /[.!?]$/.test(trimmedMessage)
      ? trimmedMessage
      : trimmedMessage + ".";
    const visibleDetail =
      "Archive refresh failed: " +
      messageSentence +
      (attachedIndexBlockedReason !== null
        ? " Ordinary backup actions stay blocked. Use Attach to rebuild the archive index, or reattach the archive."
        : " Ordinary backup actions stay blocked. Use Recovery on the Problems tab, or use Refresh health in Settings to check again.");
    workflowStatus(
      manager,
    ).textContent =
      visibleDetail;

    const problemsSection =
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        '[data-cbm-section="problems"]',
      );
    if (
      problemsSection !== null &&
      problemsSection !== undefined
    ) {
      const documentValue =
        manager.host.ownerDocument;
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
      saveProblemsBeforeTransientFailure(manager, problemsSection);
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
      syncProblemsMenuCount(manager, 1);
    }

    refreshWorkflowActionability();
  }

  async function closeIndexRunsWithTerminalForensicHistory(
    activeRuntime: ProductionArchiveRuntime,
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
        now(),
        {
          ownedRunIds:
            activeOwnedRunId === null
              ? []
              : [activeOwnedRunId],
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

  async function refreshArchiveVisibility():
    Promise<void> {
    if (runtime === null) {
      renderNoArchiveSelected(manager);
      renderDashboard([
        "Build: " + (manager.host.dataset.cbmBuildId ?? "dev"),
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
        await closeIndexRunsWithTerminalForensicHistory(
          runtime,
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
      runtime.worker.client.validate(),
      runtime.worker.client.hierarchy(),
      runtime.currentIndexBytes().then(
        (bytes) =>
          runtime?.worker.client.inspect(
            bytes,
          ),
      ),
      runtime.worker.client
        .productionRecentRuns(
          MIN_RETAINED_FORENSIC_RUNS,
        ),
      runtime.worker.client
        .productionResumableRuns(),
    ]);
    const visibleResumableRuns =
      omitWithheldTerminalForensicRuns(
        indexedResumableRuns,
        withheldTerminalRunIds,
      );
    if (
      destroyed ||
      runtime === null ||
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
      inspected.state.archiveUuid !== runtime.archiveUuid
    ) {
      throw new Error(
        "The archive index on disk does not belong to the attached archive.",
      );
    }
    // Complete disk validation for this archive succeeded: an earlier index block no longer applies.
    attachedIndexBlockedReason = null;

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
        await inspectLocalRecoveryState(
          runtime,
          validation.valid,
          conversationIds,
        );
      localRecoveryHealth =
        recoveryState.health;
      recoveryActionable =
        !recoveryState.health.ready;
    } catch (error) {
      localRecoveryHealth =
        Object.freeze({
          ready: false,
          reason:
            error instanceof Error
              ? error.message
              : String(error),
        });
      recoveryActionable = true;
    }
    // T1: a successful refresh retires any transient failure card and restores the real Problems content.
    restoreProblemsAfterSuccessfulRefresh(manager, recoveryActionable);
    const activeArchiveRuntime =
      runtime;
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
      manager,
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
          optionalDerivedResult?.reader ??
          null,
        shareCopies:
          optionalDerivedResult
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
        manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-section="archive-visibility"]',
        );
      if (visibility !== null && visibility !== undefined) {
        visibility.dataset.cbmArchiveRecovery =
          localRecoveryHealth.ready ? "stable" : "required";
        if (!localRecoveryHealth.ready) {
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
              localRecoveryHealth.reason +
              " · choose Recovery (local only, no ChatGPT requests).";
          }
        }
      }
      if (!localRecoveryHealth.ready && !running) {
        workflowStatus(manager).textContent =
          "Recovery required before ordinary runs: " +
          localRecoveryHealth.reason +
          ". Choose Recovery; it works only on local archive files and makes no ChatGPT requests.";
        manager.host.dataset.cbmRecoveryPrompt = "required";
      } else {
        delete manager.host.dataset.cbmRecoveryPrompt;
      }
    }
    const previouslySelectedRunId =
      resumableRun?.runId ?? null;
    resumableRun =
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
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-resume-state]",
      );
    const resumeRunSelect =
      manager.host.shadowRoot?.querySelector<HTMLSelectElement>(
        "[data-cbm-resume-run-select]",
      );
    const renderResumableRunSelection =
      (): void => {
        manager.host.dataset
          .cbmResumableRunCount =
          String(visibleResumableRuns.length);
        if (
          resumeState === null ||
          resumeState === undefined
        ) {
          return;
        }
        if (resumableRun === null) {
          resumeState.textContent =
            "No resumable interrupted run is currently detected.";
          delete manager.host.dataset
            .cbmResumableRunId;
          return;
        }
        manager.host.dataset
          .cbmResumableRunId =
          resumableRun.runId;
        const multiRunNote =
          visibleResumableRuns.length > 1
            ? " " +
              String(
                visibleResumableRuns.length,
              ) +
              " resumable lineages are available; the selector above controls the exact lineage."
            : "";
        if (
          !localRecoveryHealth.ready
        ) {
          resumeState.textContent =
            "Interrupted " +
            resumableRun.mode +
            " run " +
            resumableRun.runId +
            " detected, but Resume is blocked until local Recovery completes: " +
            localRecoveryHealth.reason +
            "." +
            multiRunNote;
          return;
        }
        resumeState.textContent =
          "Interrupted " +
          resumableRun.mode +
          " run " +
          resumableRun.runId +
          " detected. Completed " +
          String(
            resumableRun.counts.completed,
          ) +
          ", failed " +
          String(
            resumableRun.counts.failed,
          ) +
          ", pending " +
          String(
            resumableRun.counts.pending,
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
    renderDashboard([
      "Build: " + (manager.host.dataset.cbmBuildId ?? "dev"),
      "Archive contract: " + ARCHIVE_CONTRACT_VERSION,
      "Destination: attached local archive",
      "Local recovery state: " +
        (localRecoveryHealth.ready
          ? "ready"
          : "required \u00b7 " + localRecoveryHealth.reason),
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
          : resumableRun !== null &&
              lastRun.runId === resumableRun.runId &&
              lastRun.status === "RUNNING"
            ? "interrupted, waiting for Resume · " + lastRun.mode
            : lastRun.status + " · " + lastRun.mode),
      "Last verification: " +
        (lastOperatorVerification === null
          ? (validation.valid
              ? "the archive index is readable"
              : "the archive index needs attention") +
            " · quick_check " +
            validation.quickCheck
          : lastOperatorVerification.join(" · ")),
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
    selection.setFailureConversationIds(failureIds);

    if (
      resumeRunSelect !== null &&
      resumeRunSelect !== undefined
    ) {
      const options =
        visibleResumableRuns.map((run) => {
          const option =
            manager.host.ownerDocument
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
        running ||
        visibleResumableRuns.length === 0 ||
        !localRecoveryHealth.ready;
      if (resumableRun !== null) {
        resumeRunSelect.value =
          resumableRun.runId;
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
        resumableRun = selected;
        renderResumableRunSelection();
        refreshWorkflowActionability();
      };
    }
    renderResumableRunSelection();
    refreshWorkflowActionability();
    const recentRunsSection =
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        '[data-cbm-section="recent-runs"]',
      );
    if (
      recentRunsSection !== null &&
      recentRunsSection !== undefined
    ) {
      const doc =
        manager.host.ownerDocument;
      const heading =
        doc.createElement("h2");
      heading.textContent =
        "Recent run logs";
      heading.tabIndex = -1;
      const policy =
        doc.createElement("p");
      policy.className =
        "projection-note";
      policy.textContent =
        "Run logs are retained without automatic pruning. This view exposes the seven most recent indexed runs; failed and problem-bearing evidence remains in the local archive unless the owner removes it.";
      if (recentRuns.length === 0) {
        const empty =
          doc.createElement("p");
        empty.textContent =
          "No indexed runs are available yet.";
        recentRunsSection.replaceChildren(
          heading,
          policy,
          empty,
        );
      } else {
        const list =
          doc.createElement("div");
        list.className =
          "problem-list";
        for (const run of recentRuns) {
          const item =
            doc.createElement("article");
          item.className =
            "problem";
          const title =
            doc.createElement("strong");
          title.className =
            "problem-title";
          title.textContent =
            run.mode +
            " · " +
            run.status;
          const identity =
            doc.createElement("span");
          identity.className =
            "problem-identity";
          identity.textContent =
            run.runId;
          const detail =
            doc.createElement("p");
          detail.className =
            "problem-meta";
          detail.textContent = [
            "started " +
              run.startedAt,
            run.endedAt === null
              ? "still running / not finalized"
              : "ended " +
                run.endedAt,
            run.summaryRelpath === null
              ? "summary not bound"
              : "summary " +
                run.summaryRelpath,
            run.forensicManifestRelpath ===
              null
              ? "manifest not bound"
              : "manifest " +
                run.forensicManifestRelpath,
          ].join(" · ");
          item.append(
            title,
            identity,
            detail,
          );
          list.append(item);
        }
        recentRunsSection.replaceChildren(
          heading,
          policy,
          list,
        );
      }
    }
    const latestTerminalRun =
      recentRuns.find(
        (run) =>
          run.endedAt !== null &&
          run.status !== "RUNNING",
      ) ?? null;
    if (
      latestTerminalRun !== null &&
      reviewedRunId !==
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
            await runtime.filesystem.readAllBytes(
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
            await runtime.worker.client
              .productionProblems(
                latestTerminalRun.runId,
                projection.conversationIds,
              );
          if (
            !destroyed &&
            runtime !== null
          ) {
            const blockingDetail =
              projection.blockingReasons.length === 0
                ? ""
                : " Blocking reasons: " +
                  projection.blockingReasons.join(
                    ", ",
                  ) +
                  ".";
            renderRunReview(manager, {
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
                await archiveStatusForProblems(
                  durableProblems,
                ),
              actions: problemReviewActions(),
            });
            presentProblemsRecoveryContext(manager, recoveryActionable);
            reviewedRunId =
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
          runtime.archiveUuid,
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

  // "all": Generate & verify derived outputs (share copies and the Offline
  // Reader). "reader": the Archive-tab Regenerate
  // Offline Reader action. "automatic-reader": after a run that changed the
  // archive; it never rewrites the run summary shown to the operator.
  async function generateOptionalDerivedOutputs(
    derivedMode:
      | "all"
      | "reader"
      | "automatic-reader" = "all",
  ): Promise<void> {
    const automaticReader =
      derivedMode ===
      "automatic-reader";
    if (
      destroyed ||
      running ||
      runtime === null ||
      recoveryActionable ||
      resumableRun !== null
    ) {
      if (!automaticReader) {
        workflowStatus(
          manager,
        ).textContent =
          runtime === null
            ? "Attach a canonical local archive before generating derived outputs."
            : "Derived outputs require an idle, recovery-stable archive with no interrupted run pending.";
      } else if (!destroyed) {
        manager.host.dataset
          .cbmOfflineReader =
          "skipped";
      }
      refreshWorkflowActionability();
      return;
    }
    if (localOutputLeaseWait !== null) {
      if (!automaticReader) {
        workflowStatus(manager).textContent =
          localOutputLeaseWait === "refresh"
            ? "Refresh outputs is already waiting for the archive run lease, so derived copies were not started."
            : "Derived copies are already waiting for the archive run lease. No second request was started.";
      } else if (!destroyed) {
        manager.host.dataset.cbmOfflineReader = "skipped";
      }
      return;
    }

    const activeRuntime =
      runtime;
    localOutputLeaseWait = "derived";
    if (!automaticReader) {
      workflowStatus(manager).textContent =
        derivedMode === "reader"
          ? "The Offline Reader is waiting for the archive run lease. Nothing has been regenerated yet, and no ChatGPT request is made."
          : "Derived copies are waiting for the archive run lease. Nothing has been generated yet, and no ChatGPT request is made.";
    }
    refreshWorkflowActionability();
    const derivedRunLease =
      await acquireRunLeaseOrExplain(
        activeRuntime,
        "derived-outputs",
      );
    if (derivedRunLease === null) {
      localOutputLeaseWait = null;
      if (!destroyed) {
        refreshWorkflowActionability();
      }
      return;
    }
    const operationId =
      "derived-" +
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

    try {
      await settingsPanel.ready;
    } catch (error) {
      localOutputLeaseWait = null;
      await derivedRunLease.release().catch(() => undefined);
      if (!destroyed) {
        refreshWorkflowActionability();
      }
      throw error;
    }
    const readerSettingOn =
      settingsPanel.runtimeSettings()
        .outputs.offlineReader;
    // The lease wait above can interleave with another operation's claim (ADR-0046).
    const derivedClaim = claimActiveOperation();
    if (derivedClaim === null) {
      await derivedRunLease.release().catch(() => undefined);
      localOutputLeaseWait = null;
      if (!destroyed) {
        if (!automaticReader) {
          workflowStatus(manager).textContent =
            "Another operation is already running, so derived outputs were not started.";
        } else {
          manager.host.dataset.cbmOfflineReader = "skipped";
        }
        refreshWorkflowActionability();
      }
      return;
    }
    localOutputLeaseWait = null;
    refreshWorkflowActionability();
    manager.host.dataset
      .cbmOfflineReader =
      "generating";
    if (derivedMode === "all") {
      manager.host.dataset
        .cbmDerivedOutputs =
        "generating";
    }
    if (!automaticReader) {
      workflowStatus(
        manager,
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
        destroyed ||
        runtime !== activeRuntime
      ) {
        return;
      }
      optionalDerivedResult =
        derivedMode !== "all" &&
        optionalDerivedResult !== null
          ? Object.freeze({
              ...optionalDerivedResult,
              reader: result.reader,
              readerSync:
                result.readerSync,
            })
          : result;
      manager.host.dataset
        .cbmOfflineReader =
        result.reader === null
          ? "off"
          : "verified";
      if (derivedMode === "all") {
        manager.host.dataset
          .cbmDerivedOutputs =
          "verified";
        manager.host.dataset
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
          manager,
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
      await refreshArchiveVisibility();
      if (!automaticReader) {
        manager.activateTab(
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
      manager.host.dataset
        .cbmOfflineReader =
        "failed";
      if (derivedMode === "all") {
        manager.host.dataset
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
        workflowStatus(manager)
          .textContent ?? "";
      workflowStatus(
        manager,
      ).textContent =
        derivedFailureWorkflowText(
          automaticReader,
          canonicalStatus,
          error,
        );
    } finally {
      await derivedRunLease.release().catch(() => undefined);
      releaseActiveOperation(derivedClaim);
      localOutputLeaseWait = null;
      if (!destroyed) {
        refreshWorkflowActionability();
      }
    }
  }

  async function refreshOutputsFromArchive(): Promise<void> {
    if (
      destroyed ||
      running ||
      runtime === null ||
      recoveryActionable ||
      resumableRun !== null
    ) {
      workflowStatus(manager).textContent =
        runtime === null
          ? "Attach a canonical local archive before refreshing outputs."
          : "Refresh outputs waits until the archive is idle, with no active run and no Resume-pending run.";
      refreshWorkflowActionability();
      return;
    }
    if (localOutputLeaseWait !== null) {
      workflowStatus(manager).textContent =
        localOutputLeaseWait === "derived"
          ? "Derived copies are already waiting for the archive run lease, so Refresh outputs was not started."
          : "Refresh outputs is already waiting for the archive run lease. No second request was started.";
      return;
    }
    const activeRuntime = runtime;
    localOutputLeaseWait = "refresh";
    workflowStatus(manager).textContent =
      "Refresh outputs is waiting for the archive run lease. Nothing has been rebuilt yet, and no ChatGPT request is made.";
    refreshWorkflowActionability();
    const refreshLease = await acquireRunLeaseOrExplain(
      activeRuntime,
      "refresh-outputs",
    );
    if (refreshLease === null) {
      localOutputLeaseWait = null;
      if (!destroyed) {
        refreshWorkflowActionability();
      }
      return;
    }
    const operationId =
      "refresh-outputs-" +
      (typeof windowValue.crypto?.randomUUID === "function"
        ? windowValue.crypto.randomUUID().replaceAll("-", "").slice(0, 24)
        : Math.random().toString(36).slice(2, 26));
    // The lease wait above can interleave with another operation's claim (ADR-0046).
    const refreshClaim = claimActiveOperation();
    if (refreshClaim === null) {
      await refreshLease.release().catch(() => undefined);
      localOutputLeaseWait = null;
      if (!destroyed) {
        workflowStatus(manager).textContent =
          "Another operation is already running, so Refresh outputs was not started.";
        refreshWorkflowActionability();
      }
      return;
    }
    localOutputLeaseWait = null;
    refreshWorkflowActionability();
    manager.host.dataset.cbmOutputRefresh = "running";
    workflowStatus(manager).textContent =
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
        now(),
      );
      forensicLogger = await openForensicLogger(
        activeRuntime.filesystem,
        {
          runId: operationId,
          attemptId: "attempt-1",
          attemptReason: "refresh-outputs",
          startedAt: now(),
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
        occurredAt: now(),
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
        now,
      });
      if (destroyed || runtime !== activeRuntime) {
        return;
      }
      manager.host.dataset.cbmOutputRefresh =
        report.failed === 0 ? "verified" : "partial";
      await forensicLogger.record({
        category: "run",
        eventType: "outputs.refresh-completed",
        occurredAt: now(),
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
      workflowStatus(manager).textContent =
        "Refresh outputs finished: " +
        String(report.refreshed) +
        " regenerated, " +
        String(report.skipped) +
        " already current, " +
        String(report.failed) +
        " failed, " +
        String(report.legacyDocxDeleted) +
        " legacy Full Fidelity DOCX file(s) deleted. No provider request was made.";
      await refreshArchiveVisibility();
      manager.activateTab("archive");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      manager.host.dataset.cbmOutputRefresh = "failed";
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
      workflowStatus(manager).textContent =
        "Refresh outputs failed without a provider request: " + message;
    } finally {
      if (forensicLogger !== null) {
        try {
          await forensicLogger.finalize({
            finalizedAt: now(),
            runStatus: manager.host.dataset.cbmOutputRefresh === "failed"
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
      releaseActiveOperation(refreshClaim);
      localOutputLeaseWait = null;
      if (!destroyed) {
        refreshWorkflowActionability();
      }
    }
    if (
      !destroyed &&
      runtime === activeRuntime &&
      manager.host.dataset.cbmOutputRefresh !== "failed"
    ) {
      await generateOptionalDerivedOutputs("reader");
    }
  }

  async function attachArchiveDestination(
    replaceExisting: boolean,
    allowFilesystemRecovery = false,
  ): Promise<ProductionArchiveRuntime> {
    if (
      !replaceExisting &&
      runtime !== null
    ) {
      return runtime;
    }
    if (archiveAttachmentPromise !== null) {
      return archiveAttachmentPromise;
    }
    if (destroyed) {
      throw new Error(
        "production entrypoint is destroyed",
      );
    }
    if (replaceExisting && running) {
      throw new Error(
        "archive destination cannot change while a workflow is running",
      );
    }

    const attachment =
      (async (): Promise<ProductionArchiveRuntime> => {
        const previousRuntime = runtime;
        const previousActivityArchiveSink =
          activityArchiveSink;
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            localQaArea === null ? "archive.destination-picker-opened" : "archive.local-qa-connect-started",
          message:
            replaceExisting &&
            previousRuntime !== null
              ? "Replacement canonical archive destination selection started."
              : "Canonical archive destination selection started.",
        });
        const runtimeInput = {
          windowValue,
          navigatorValue: windowValue.navigator,
          now,
          allowFilesystemRecovery,
        };
        const localQa = localQaArea === null ? null : await connectLocalQaArchive(localQaArea, createLocalQaFetch(
          windowValue.fetch.bind(windowValue),
          typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest : undefined,
        ));
        const opened = localQa !== null
          ? await openProductionArchiveRuntime({
              ...runtimeInput,
              rootHandle: localQa,
              filesystem: localQa.filesystem,
            })
          : await selectAndOpenProductionArchiveRuntime({
            ...runtimeInput,
            pickerHost:
              windowValue as unknown as DirectoryPickerHostLike,
          });
        if (destroyed) {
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
              activitySessionId +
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
              activitySessionId +
              "/session.json",
            [
              new TextEncoder().encode(
                JSON.stringify(
                  {
                    schemaVersion:
                      ACTIVITY_SEGMENT_SCHEMA_VERSION,
                    sessionId:
                      activitySessionId,
                    startedAt: now(),
                    archiveUuid:
                      opened.archiveUuid,
                    retentionPolicy:
                      "run logs are retained without automatic pruning; the UI exposes at least the seven most recent indexed runs",
                    eventStorage:
                      ACTIVITY_SEGMENT_STORAGE_NOTE,
                  },
                  null,
                  2,
                ) + "\n",
              ),
            ],
          );
          if (destroyed) {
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
          if (destroyed) {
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
            !destroyed &&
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
        runtime = opened;
        optionalDerivedResult = null;
        activityArchiveSink =
          nextActivityArchiveSink;
        reviewedRunId = null;
        resumableRun = null;
        localRecoveryHealth =
          Object.freeze({
            ready: true,
            reason:
              "local transaction recovery state is stable",
          });
        recoveryActionable = false;
        manager.host.dataset.cbmActivityLogPath =
          "_logs/_activity/" +
          activitySessionId +
          "/";
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.activity-sink-attached",
          message:
            "Privacy-scrubbed operational activity persistence attached to the selected local archive.",
          data: Object.freeze({
            sessionId:
              activitySessionId,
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
        attachedIndexBlockedReason = null;
        manager.host.dataset.cbmArchiveAttached =
          "true";
        setTextSlots(
          manager,
          "[data-cbm-destination-state]",
          localQaArea === null ? "Attached" : "Local QA archive connected",
        );
        setTextSlots(
          manager,
          "[data-cbm-settings-archive-state]",
          localQa === null
            ? "Canonical local archive attached."
            : localQa.rootPath + "\\" + (localQaArea ?? "").replaceAll("/", "\\"),
        );
        manager.setWorkflowStage("scan");
        await refreshArchiveVisibility();
        if (!destroyed) {
          workflowStatusGeneration += 1;
          if (manager.host.dataset.cbmRecoveryPrompt !== "required") {
            workflowStatus(manager).textContent = connectedArchiveWorkflowStatus({
              provider: localQa === null ? "directory" : "local-qa",
              replacedExisting: previousRuntime !== null,
              localQaArea,
              localQaRoot: localQa?.rootPath ?? null,
            });
          }
        }
        return opened;
      })();

    archiveAttachmentPromise = attachment;
    refreshWorkflowActionability();
    try {
      return await attachment;
    } finally {
      if (
        archiveAttachmentPromise ===
        attachment
      ) {
        archiveAttachmentPromise = null;
      }
      if (!destroyed) {
        refreshWorkflowActionability();
      }
    }
  }

  /**
   * Bug 2: read-only inspection of the currently attached archive's on-disk index. The block
   * clears only when the inspection is valid, has a state, and names the attached archive; any
   * thrown or invalid inspection keeps it. Nothing is written, detached or cleared.
   */
  async function revalidateAttachedIndex(): Promise<void> {
    if (attachedIndexBlockedReason === null || destroyed) {
      return;
    }
    const current = runtime;
    if (current === null) {
      attachedIndexBlockedReason = null;
      refreshWorkflowActionability();
      return;
    }
    try {
      const bytes = await current.currentIndexBytes();
      const inspected = await current.worker.client.inspect(bytes);
      if (
        runtime === current &&
        inspected.validation.valid &&
        inspected.state !== null &&
        inspected.state !== undefined &&
        inspected.state.archiveUuid === current.archiveUuid
      ) {
        attachedIndexBlockedReason = null;
      }
    } catch {
      // An unreadable or invalid disk index keeps the block.
    }
    if (destroyed) {
      return;
    }
    if (attachedIndexBlockedReason !== null) {
      // T2: the block holds, so the Dashboard and Archive & Verify must say so now.
      applyIndexBlockedViews();
      return;
    }
    refreshWorkflowActionability();
    // The block was cleared: rebuild the views that the block had marked unverified.
    try {
      await refreshArchiveVisibility();
    } catch (refreshError) {
      await handleArchiveRefreshFailure(refreshError);
    }
  }

  async function ensureRuntime():
    Promise<ProductionArchiveRuntime> {
    if (runtime !== null) {
      return runtime;
    }
    return attachArchiveDestination(false);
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

  function applyResolvedInventory(
    nextInventory:
      ReconciledArchiveInventory,
    requestedConversationIds:
      readonly string[],
    metadata:
      readonly ConversationSelectionMetadata[] =
      Object.freeze([]),
    origin?: "live-scan",
  ): readonly string[] {
    const preserved =
      reconcileConversationSelectionForInventory(
        nextInventory,
        requestedConversationIds,
      );
    inventory = nextInventory;
    selection.setInventory(
      nextInventory,
      metadata,
      ...(origin === undefined ? [] : [origin] as const),
    );
    if (preserved.length > 0) {
      selection.setState(
        Object.freeze({
          ...selection.getState(),
          selectedConversationIds:
            preserved,
        }),
      );
    }
    return preserved;
  }

  function inventoryTransportRetryOptions(
    label: "scan" | "run",
    aborted: () => boolean,
    onProgress: () => void,
  ) {
    const connectivity =
      createWindowConnectivityPort(
        windowValue,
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
          windowValue.setTimeout(resolve, 5_000);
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
        workflowStatus(manager).textContent =
          "Network connection to ChatGPT lost; waiting for connectivity, then retrying the inventory listing automatically…";
      },
    });
  }

  function refuseScanWhileOperationActive(): void {
    if (manager.host.dataset.cbmActiveOperation === "scan") {
      return;
    }
    setTextSlots(
      manager,
      "[data-cbm-scan-state]",
      "Scan not started: another archive operation is already in progress. No ChatGPT request was made.",
    );
  }

  async function scanLiveInventory(): Promise<void> {
    if (destroyed) {
      return;
    }
    if (running) {
      refuseScanWhileOperationActive();
      return;
    }
    await settingsPanel.ready;
    if (destroyed) {
      return;
    }
    if (running) {
      refuseScanWhileOperationActive();
      return;
    }
    beginActiveOperation();
    const scanAbortController =
      new AbortController();
    activeRunStop = () => {
      if (scanAbortController.signal.aborted) {
        return;
      }
      scanAbortController.abort(
        new Error("inventory scan stopped by operator"),
      );
      requestScheduler.dispose();
      workflowStatus(manager).textContent =
        "Stopping the inventory scan safely.";
      manager.host.dataset.cbmScanStop =
        "requested";
    };
    setWorkflowBusy(
      manager,
      true,
      requestScheduler.isAcquisitionPaused(),
    );
    setActiveOperation(manager, { kind: "scan" });
    refreshWorkflowActionability();
    recordOperationalActivity({
      category: "ui",
      eventType:
        "scan.user-requested",
      message:
        "Signed-in inventory scan requested by the user.",
    });
    setTextSlots(
      manager,
      "[data-cbm-scan-state]",
      "Scanning…",
    );
    workflowStatus(manager).textContent =
      "Scanning the signed-in ChatGPT account for conversations and Projects.";
    manager.setWorkflowStage("scan");
    let scanTicker: number | null = null;
    let scanStopWatch: (() => void) | null = null;
    let scanStallError = null as Error | null;
    let scanUnsubscribe: (() => void) | null = null;
    try {
      const activeSettings =
        runtimeSettings ??
        settingsPanel.runtimeSettings();
      const permission =
        createLiveChatGptRemoteRequestPermission({
          runId:
            "scan-" +
            Date.now().toString(36),
          origin: "foreground-user",
        });
      const client = new ChatGptLiveClient({
        scheduler: requestScheduler,
        permission,
        fetchImpl:
          windowValue.fetch.bind(windowValue),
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
        isPaused: () => requestScheduler.isAcquisitionPaused(),
        stallAdvice:
          "The scan was stopped; wait a few minutes and choose Scan again.",
        setInterval: (fn, ms) => windowValue.setInterval(fn, ms),
        clearInterval: (h) => windowValue.clearInterval(h as number),
        onStatus: (status) => {
          if (status.rateLimited) {
            manager.host.dataset.cbmScanRateLimited = "true";
          } else {
            delete manager.host.dataset.cbmScanRateLimited;
          }
          setProgressStatus(manager, {
            text: status.text,
            phase: status.phase,
            discovered: status.discovered,
            rateLimited: status.rateLimited,
          });
        },
        onStall: (error) => {
          scanStallError = error;
          scanAbortController.abort(error);
          requestScheduler.dispose();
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
                delete manager.host.dataset.cbmScanRateLimited;
                setTextSlots(
                  manager,
                  "[data-cbm-scan-state]",
                  phase,
                );
                setProgressStatus(manager, {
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
          inventoryTransportRetryOptions(
            "scan",
            () => scanAbortController.signal.aborted,
            () => scanWatch.responseProgress(),
          ),
        );
      const liveInventory =
        await buildProductionLiveInventory(
          remoteInventory,
        );
      inventory = liveInventory;
      liveInventoryConversationIds =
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
      selection.setInventory(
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
        manager,
        "[data-cbm-scan-state]",
        `${String(count)} found`,
      );
      dashboardAttention = null;
      manager.host.dataset.cbmLiveSession =
        "inventory-ready";
      workflowStatus(manager).textContent =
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
      manager.setWorkflowStage("select");
      manager.activateTab("selection");
    } catch (error) {
      if (scanStallError !== null) {
        recordOperationalActivity({
          category: "error",
          eventType: "scan.inventory-stalled",
          severity: "error",
          message: scanStallError.message,
        });
        setTextSlots(manager, "[data-cbm-scan-state]", "Scan timed out");
        manager.host.dataset.cbmLiveSession = "scan-error";
        workflowStatus(manager).textContent =
          "Signed-in scan failed: " + scanStallError.message;
        return;
      }
      if (scanAbortController.signal.aborted) {
        setTextSlots(
          manager,
          "[data-cbm-scan-state]",
          "Scan cancelled",
        );
        manager.host.dataset.cbmLiveSession =
          "scan-cancelled";
        workflowStatus(manager).textContent =
          "Inventory scan cancelled by the operator; selection remains incomplete.";
        return;
      }
      // The signed-in inventory is no longer known to be available.
      liveInventoryConversationIds = null;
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
        manager,
        "[data-cbm-scan-state]",
        "Scan failed",
      );
      manager.host.dataset.cbmLiveSession =
        error instanceof ChatGptLiveClientError &&
        error.code === "AUTH_REQUIRED"
          ? "auth-required"
          : "scan-error";
      const rateLimited =
        error instanceof ChatGptLiveClientError &&
        error.status === 429;
      if (isTransientTransportFailure(error)) {
        manager.host.dataset.cbmLiveSession =
          "scan-network-error";
        workflowStatus(manager).textContent =
          "Signed-in scan failed: the network connection to ChatGPT was lost (" +
          message +
          ") and the automatic retry after reconnecting also failed. Nothing was changed; check the connection and choose Scan again.";
        return;
      }
      workflowStatus(manager).textContent =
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
      delete manager.host.dataset.cbmScanRateLimited;
      endActiveOperation();
      activeRunStop = null;
      if (
        scanAbortController.signal.aborted ||
        requestScheduler.isAcquisitionPaused()
      ) {
        replaceIdleRequestScheduler();
      }
      if (!destroyed) {
        setWorkflowBusy(
          manager,
          false,
          requestScheduler.isAcquisitionPaused(),
        );
        refreshWorkflowActionability();
      }
    }
  }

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

  async function resolveLiveFirstSource(
    mode: ArchiveWorkflowMode,
    id: string,
    requestedConversationIds:
      readonly string[],
    requestedProjectIds:
      readonly string[],
    requestedAttachmentIds:
      readonly string[],
    requestedProjectSourceIds:
      readonly string[],
    activeSettings:
      RuntimeSettings,
    localProcessingPool:
      LocalProcessingPool,
    fallbackSource:
      PreparedImportSource | null,
    resumeAuthorization:
      ManualResumeAuthorization | null = null,
    runSignal:
      AbortSignal | undefined = undefined,
    prepareTick:
      | ((status: {
          readonly text: string;
          readonly rateLimited: boolean;
        }) => void)
      | null = null,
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
      if (runtime === null) {
        throw new Error(
          "Recovery requires an attached canonical local archive.",
        );
      }
      const hierarchy =
        await runtime.worker.client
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
        inventory,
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
          requestScheduler,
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
          windowValue.fetch.bind(
            windowValue,
          ),
        localProcessingPool,
        retryPolicy:
          retryPolicyFromSettings(
            activeSettings,
          ),
        signal:
          resolveAbort.signal,
      });
    acquisitionClient = client;

    let liveInventoryReady = false;
    try {
      workflowStatus(
        manager,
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
                    inventory.conversations,
                  route: currentChatRoute(
                    windowValue.location,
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
        isPaused: () => requestScheduler.isAcquisitionPaused(),
        stallAdvice:
          "The run stopped before changing the archive; wait a few minutes and start it again.",
        setInterval: (fn, ms) => windowValue.setInterval(fn, ms),
        clearInterval: (h) => windowValue.clearInterval(h as number),
        onStatus: (status) => {
          setProgressStatus(manager, {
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
                    manager,
                    "[data-cbm-scan-state]",
                    phase,
                  );
                  setProgressStatus(manager, {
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
            inventoryTransportRetryOptions(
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
      liveInventoryConversationIds =
        new Set(
          liveInventory.conversations.map(
            (record) =>
              String(record.identity.id),
          ),
        );
      const selectedIds =
        applyResolvedInventory(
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
        manager,
        "[data-cbm-scan-state]",
        String(liveInventory.conversations.length) + " found",
      );
      workflowStatus(manager).textContent =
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
              windowValue,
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
        if (runtime === null) {
          throw new Error(
            "Project Source acquisition requires an attached canonical local archive.",
          );
        }
        persistedProjectSources =
          await persistSelectedProductionProjectSources({
            client,
            inventory:
              remoteInventory,
            runtime,
            selectedProjectSourceIds:
              effectiveSelection
                .projectSourceIds,
            runId: id,
            observedAt: now(),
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
      if (runtime !== null) {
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
                runtime,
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
      liveInventoryConversationIds = null;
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
          : applyResolvedInventory(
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
        manager,
      ).textContent =
        "Signed-in acquisition was unavailable, so this run is using the explicitly prepared import fallback.";
      if (
        error instanceof
        ChatGptLiveClientError &&
        error.code ===
          "AUTH_REQUIRED"
      ) {
        manager.host.dataset
          .cbmLiveSession =
          "auth-required-fallback";
      } else {
        manager.host.dataset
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

  function problemReviewActions(): NonNullable<
    Parameters<typeof renderRunReview>[1]["actions"]
  > {
    return {
      retry(conversationId: string): void {
        if (running || runtime === null) {
          workflowStatus(manager).textContent =
            "Retry waits until the active run is idle and an archive is attached.";
          return;
        }
        selection.setState(
          Object.freeze({
            ...selection.getState(),
            selectedConversationIds: Object.freeze([
              conversationId,
            ]),
          }),
        );
        workflowButtons(manager)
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
        if (runtime === null) {
          throw new Error(
            "Attach an archive before changing problem state.",
          );
        }
        await runtime.worker.client.setProductionProblemState(
          problemId,
          state,
        );
      },
      jump(conversationId: string): void {
        const logFilter =
          manager.host.shadowRoot?.querySelector<HTMLInputElement>(
            "[data-cbm-log-conversation]",
          );
        if (
          logFilter !== null &&
          logFilter !== undefined
        ) {
          logFilter.value = conversationId;
          logFilter.dispatchEvent(new Event("input"));
        }
        manager.host.dataset.cbmLogConversation =
          conversationId;
        manager.activateTab("activity");
      },
    };
  }

  function renderArchiveVerification(
    lines: readonly string[],
  ): void {
    const body =
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-archive-verification-body]",
      );
    if (body === null || body === undefined) {
      return;
    }
    body.replaceChildren();
    for (const line of lines) {
      const row =
        manager.host.ownerDocument.createElement("p");
      row.className = "projection-note";
      row.textContent = line;
      body.append(row);
    }
  }

  function renderDashboard(lines: readonly string[]): void {
    const body =
      manager.host.shadowRoot?.querySelector<HTMLElement>(
        "[data-cbm-dashboard-body]",
      );
    if (body === null || body === undefined) {
      return;
    }
    body.replaceChildren();
    for (const line of lines) {
      const row =
        manager.host.ownerDocument.createElement("p");
      row.className = "projection-note";
      row.textContent = line;
      body.append(row);
    }
  }

  let operatorReviewUnavailable = false;

  function presentOperatorReview(input: {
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
    operatorReviewUnavailable = false;
    if (operatorReviewOpen) {
      return Promise.resolve(false);
    }
    const shadow = manager.host.shadowRoot;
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
      operatorReviewUnavailable = true;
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
        manager.host.ownerDocument,
        body,
        input.groups,
      );
    } else {
      for (const line of input.lines) {
        const row =
          manager.host.ownerDocument.createElement("p");
        row.textContent = line;
        body.append(row);
      }
    }
    confirm.textContent = input.confirmLabel;
    confirm.hidden = !input.allowConfirm;
    dialog.hidden = false;
    operatorReviewOpen = true;
    return new Promise((resolve) => {
      const finish = (accepted: boolean): void => {
        confirm.removeEventListener("click", onConfirm);
        cancel.removeEventListener("click", onCancel);
        dialog.hidden = true;
        operatorReviewOpen = false;
        resolve(accepted);
      };
      const onConfirm = (): void => finish(true);
      const onCancel = (): void => finish(false);
      confirm.addEventListener("click", onConfirm);
      cancel.addEventListener("click", onCancel);
    });
  }

  // The run claim is exposed here only between the claim and the lease hand-off, so a
  // synchronous exception in that window can never leak the busy/settlement state.
  let preLeaseRunClaim: ActiveOperationClaim | null = null;
  let preLeaseRunLease: Awaited<ReturnType<typeof acquireRunLeaseOrExplain>> = null;

  async function executeMode(
    mode: ArchiveWorkflowMode,
    resumeContext:
      | {
          readonly run:
            ResumableRunSnapshot;
          readonly authorization:
            ManualResumeAuthorization;
        }
      | null = null,
  ): Promise<void> {
    try {
      await executeModeBody(mode, resumeContext);
    } catch (error) {
      const claim = preLeaseRunClaim;
      const heldLease = preLeaseRunLease;
      preLeaseRunClaim = null;
      pendingStartValue = null;
      preLeaseRunLease = null;
      await heldLease?.release().catch(() => undefined);
      // Only the claim owner clears shared state; another operation's slot is never touched.
      if (claim !== null && activeOperationClaim === claim) {
        activeRunStop = null;
        activeUserSkip = null;
        if (laneTimer !== null) {
          window.clearInterval(laneTimer);
          laneTimer = null;
        }
        if (!destroyed) {
          setWorkflowBusy(manager, false, requestScheduler.isAcquisitionPaused());
          // Clear any Recovery-preparation reason left on Stop, Pause and Skip.
          setRecoveryPreparationControlsLocked(manager, false);
          clearPendingRunState();
        }
        releaseActiveOperation(claim);
        if (!destroyed) {
          refreshWorkflowActionability();
        }
      }
      throw error;
    }
  }

  async function executeModeBody(
    mode: ArchiveWorkflowMode,
    resumeContext:
      | {
          readonly run:
            ResumableRunSnapshot;
          readonly authorization:
            ManualResumeAuthorization;
        }
      | null = null,
  ): Promise<void> {
    if (
      destroyed ||
      running
    ) {
      return;
    }
    await settingsPanel.ready;
    if (
      destroyed ||
      running
    ) {
      return;
    }
    const activeSettings =
      runtimeSettings ??
      settingsPanel.runtimeSettings();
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
          manager,
        ).textContent =
          "Resume is blocked because the relevant execution settings do not match the interrupted run, or its durable settings evidence is incomplete. Restore the prior run settings or use Recovery.";
        manager.activateTab(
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
        ? selection.getProjection()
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
      selection.getState();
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
        manager,
      ).textContent =
        "The interrupted run has no durable object scope to resume. Use Recovery to inspect the local archive state.";
      manager.activateTab(
        "problems",
      );
      return;
    }

    if (runtime === null) {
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
        manager,
      ).textContent =
        "Choose or reconnect the canonical local archive before starting a backup or recovery run.";
      manager.setWorkflowStage(
        "destination",
      );
      manager.activateTab(
        "overview",
      );
      refreshWorkflowActionability();
      return;
    }

    if (
      resumeContext === null &&
      mode !== "recovery" &&
      resumableRun !== null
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
            resumableRun.runId,
        }),
      });
      workflowStatus(
        manager,
      ).textContent =
        "Resume or recover interrupted run " +
        resumableRun.runId +
        " before starting another Full Export, Incremental Sync, or Current Thread run.";
      refreshWorkflowActionability();
      return;
    }

    let recoveryReconciledIndexReplacement = false;
    // Exactly one claim per Recovery: taken before the lease wait, reused by the run phase.
    let recoveryPreludeClaim: ActiveOperationClaim | null = null;
    if (
      mode === "recovery" &&
      resumeContext === null
    ) {
      const recoveryClaim = claimActiveOperation();
      if (recoveryClaim === null) {
        workflowStatus(manager).textContent =
          "Another operation is already running, so Recovery was not started.";
        return;
      }
      recoveryPreludeClaim = recoveryClaim;
      preLeaseRunClaim = recoveryClaim;
      pendingStartValue = "recovery-preparation";
      const recoveryRuntime = runtime;
      let recoveryContinuesToRun = false;
      // Releases only this Recovery's own claim; used by every exit that does not continue to the run phase.
      const abortRecoveryPrelude = (): void => {
        if (preLeaseRunClaim === recoveryClaim) {
          preLeaseRunClaim = null;
          pendingStartValue = null;
        }
        if (activeOperationClaim === recoveryClaim) {
          if (!destroyed) {
            setWorkflowBusy(
              manager,
              false,
              requestScheduler.isAcquisitionPaused(),
            );
            setRecoveryPreparationControlsLocked(manager, false);
            clearPendingRunState();
          }
          releaseActiveOperation(recoveryClaim);
          if (!destroyed) {
            refreshWorkflowActionability();
          }
        }
      };
      const preludeStale = (): boolean =>
        destroyed || runtime !== recoveryRuntime;
      setWorkflowBusy(
        manager,
        true,
        requestScheduler.isAcquisitionPaused(),
      );
      setActiveOperation(manager, {
        kind: "run",
        label: runOperationLabel(mode, false),
        stage: "recovery-preparation",
        mode,
      });
      setRecoveryPreparationControlsLocked(manager, true);
      refreshWorkflowActionability();
      workflowStatus(manager).textContent =
        "Waiting for the archive run lease before Recovery starts. " +
        RECOVERY_PREPARATION_CONTROL_REASON;
      renderPendingRunOperationalState(manager, "recovery-preparation");
      const recoveryPreludeLease =
        await acquireRunLeaseOrExplain(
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
        const candidateExists = await validReplacementCandidateExists(preludeRuntime);
        const diskValid = candidateExists || (await diskIndexValidForRuntime(preludeRuntime));
        if (preludeStale()) {
          return;
        }
        if (!candidateExists && !diskValid) {
          attachedIndexBlockedReason = INDEX_BLOCKED_REASON;
          recoveryActionable = false;
          localRecoveryHealth = Object.freeze({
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
          workflowStatus(manager).textContent =
            "Recovery was not started: the attached archive's index on disk is missing, invalid, or belongs to another archive, and no valid replacement exists. Nothing was changed. Rebuild it with Attach, or reattach the archive.";
          applyIndexBlockedViews();
          return;
        }
        const indexRecoveryRequired =
          await runtime
            .indexReplacementRecoveryRequired();
        if (preludeStale()) {
          return;
        }
        recoveryReconciledIndexReplacement =
          indexRecoveryRequired;
        if (indexRecoveryRequired) {
          await runtime
            .reconcileCanonicalIndexReplacement(
              "manual-index-recovery-" +
                runtime.ownerId,
            );
          if (!(await diskIndexValidForRuntime(runtime))) {
            throw new Error(
              "the canonical Archive Index on disk is still not valid for the attached archive after reconciliation",
            );
          }
        }

        const before =
          await inspectConversationTransactionRecoveryHealth(
            runtime.filesystem,
          );
        if (!before.ready) {
          await reconcileProductionTransactionRecovery(
            runtime,
            now(),
          );
        }
        if (preludeStale()) {
          return;
        }

        const [
          recoveryValidation,
          localHierarchy,
        ] = await Promise.all([
          runtime.worker.client.validate(),
          runtime.worker.client.hierarchy(),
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
          await inspectLocalRecoveryState(
            runtime,
            recoveryValidation.valid,
            localConversationIds,
          );
        if (preludeStale()) {
          return;
        }
        // A ready result is only reported after the refresh below succeeds; until then the
        // previous health and actionability stay in force.
        if (!recoveryState.health.ready) {
          localRecoveryHealth =
            recoveryState.health;
          recoveryActionable = true;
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
            await refreshArchiveVisibility();
          } catch (refreshError) {
            // Never report a healthy archive after a failed refresh.
            await handleArchiveRefreshFailure(refreshError);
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
            manager,
          ).textContent =
            recoveryDoneMessage;
          manager.host.dataset.cbmRecoveryResult =
            recoveryReconciledIndexReplacement
              ? "index-replacement-completed"
              : "no-local-work";
          refreshWorkflowActionability();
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
            manager,
          ).textContent =
            "Recovery remains required, but no indexed conversation scope can be processed: " +
            recoveryState.health.reason;
          refreshWorkflowActionability();
          return;
        }
        // Unhealthy conversations remain: the run phase reuses this Recovery's single claim.
        recoveryContinuesToRun = true;
        // The run phase installs its real Stop and Pause targets and re-enables the controls.
        setRecoveryPreparationControlsLocked(manager, false);
      } catch (error) {
        localRecoveryHealth =
          Object.freeze({
            ready: false,
            reason:
              error instanceof Error
                ? error.message
                : String(error),
          });
        recoveryActionable = true;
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
          manager,
        ).textContent =
          "Recovery could not safely reconcile local transaction state: " +
          localRecoveryHealth.reason;
        refreshWorkflowActionability();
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
      preparedSource;
    let releaseRunPreparedSource:
      (() => Promise<void>) | null = null;
    optionalDerivedResult = null;
    const archiveLabel =
      runtime?.archiveUuid ??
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
      if (runtime !== null) {
        try {
          const hierarchy =
            await runtime.worker.client.hierarchy();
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
              windowValue.location,
            )
          : null;
      const currentId =
        currentRoute?.conversationId ??
        null;
      const currentRecord =
        currentId === null
          ? null
          : inventory.conversations.find(
              (record) =>
                String(record.identity.id) ===
                currentId,
            ) ?? null;
      const currentProjectNames =
        currentRecord === null
          ? []
          : currentRecord.projectIds.map(
              (projectId) =>
                inventory.projects.find(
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
          : inventory.conversations.map((record) =>
              String(record.identity.id),
            );
      const inventoryAcquiredAtStart =
        explicitIds.length === 0 &&
        inventory.conversations.length === 0 &&
        liveInventoryConversationIds === null;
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
        inventory.conversationAttachments.filter(
          (record) =>
            record.conversationIds.some((id) =>
              reviewScopeSet.has(String(id)),
            ),
        ).length;
      const settings = runtimeSettings;
      const inheritAttachments =
        settings?.processing.attachmentsInheritParent !==
        false;
      const reviewLines: readonly string[] = [          scopeText,
          "Destination: " + archiveLabel,
          "Permission: " +
            (localRecoveryHealth.ready
              ? "local archive health is ready"
              : localRecoveryHealth.reason),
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
          preparedSource === null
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
              inventory.conversations.length === 0
                ? 0
                : [...localIds].filter(
                    (id) =>
                      !inventory.conversations.some(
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
            reviewLine(preparedSource === null ? "Source: " : "Source order: "),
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
      ];      const accepted = await presentOperatorReview({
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
        if (!operatorReviewUnavailable) {
          workflowStatus(manager).textContent =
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
        workflowStatus(manager).textContent =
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
      recoveryPreludeClaim ?? claimActiveOperation();
    if (operationClaim === null) {
      workflowStatus(manager).textContent =
        "Another operation is already running, so the backup was not started.";
      return;
    }
    preLeaseRunClaim = operationClaim;
    pendingStartValue =
      mode === "recovery" ? "recovery-preparation" : "lease-wait";
    const skipOrder =
      mode === "current-thread"
        ? requestedConversationIds
        : requestedConversationIds.length > 0
          ? requestedConversationIds
          : inventory.conversations.map(
              (record) =>
                String(record.identity.id),
            );
    activeUserSkip = {
      skipNext: false,
      inFlightId: null,
      orderedIds: [...skipOrder].sort((left, right) =>
        left.localeCompare(right),
      ),
      skipped: new Set<string>(),
      settled: new Set<string>(),
    };
    if (laneTimer !== null) {
      window.clearInterval(laneTimer);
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
    laneTimer = window.setInterval(() => {
      refreshActiveRunSkipNote();
      const root = manager.host.shadowRoot;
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
      const lane = acquisitionClient?.transportLane();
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
      manager,
      true,
      requestScheduler.isAcquisitionPaused(),
    );
    setActiveOperation(manager, {
      kind: "run",
      label: runOperationLabel(mode, resumeContext !== null),
      stage: mode === "recovery" ? "recovery-preparation" : "pending",
      mode,
    });
    if (mode !== "recovery") {
      setLeaseWaitControls(manager, true);
    }
    refreshWorkflowActionability();
    workflowStatus(manager).textContent =
      "Waiting for the archive run lease before the backup starts. No ChatGPT request has been made yet.";
    renderPendingRunOperationalState(
      manager,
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
    manager.setWorkflowStage("run");
    manager.activateTab("run");

    const id =
      resumeContext?.run.runId ??
      runId(
        windowValue,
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
    activeRunStop = () => {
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
      requestScheduler.dispose();
      localProcessing?.dispose();
      workflowStatus(manager).textContent = leaseGranted
        ? "Stopping the active backup safely. In-flight work is being settled before the run is terminalized."
        : "Stopping before the backup starts. No ChatGPT request has been made.";
      manager.host.dataset.cbmRunStop =
        "requested";
    };
    // Identity of this attempt's shared state, so a lease refusal can undo only
    // what this attempt set and never another operation's controls.
    const ownRunStop = activeRunStop;
    const ownLaneTimer = laneTimer;
    const ownUserSkip = activeUserSkip;
    // Undo only what this attempt set before the lease wait, then release exactly once.
    const unwindPendingRun = (): void => {
      if (activeRunStop === ownRunStop) {
        activeRunStop = null;
        if (!destroyed) {
          if (ownLaneTimer !== null && laneTimer === ownLaneTimer) {
            window.clearInterval(laneTimer);
            laneTimer = null;
          }
          if (activeUserSkip === ownUserSkip) {
            activeUserSkip = null;
          }
          if (
            stopRequested ||
            requestScheduler.isAcquisitionPaused()
          ) {
            replaceIdleRequestScheduler();
          }
          setWorkflowBusy(
            manager,
            false,
            requestScheduler.isAcquisitionPaused(),
          );
          clearPendingRunState();
        }
      }
      releaseActiveOperation(operationClaim);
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
      runtime === null
        ? null
        : await acquireRunLeaseOrExplain(
            runtime,
            mode,
          );
    if (runLease === null) {
      preLeaseRunClaim = null;
      pendingStartValue = null;
      unwindPendingRun();
      manager.activateTab("overview");
      refreshWorkflowActionability();
      return;
    }
    preLeaseRunLease = runLease;
    if (stopRequested || destroyed) {
      preLeaseRunClaim = null;
      pendingStartValue = null;
      preLeaseRunLease = null;
      // Stopped (or destroyed) while the lease was pending: nothing may start.
      await runLease.release().catch(() => undefined);
      unwindPendingRun();
      if (!destroyed) {
        recordOperationalActivity({
          category: "run",
          eventType: "run.stopped-before-start",
          severity: "warn",
          message:
            "The run was stopped before the archive lease was used; nothing was started.",
          data: Object.freeze({ runId: id, mode }),
        });
        workflowStatus(manager).textContent =
          "Stopped before the backup started. Nothing was changed.";
        manager.activateTab("overview");
        refreshWorkflowActionability();
      }
      return;
    }
    const runPrepareStartedAtMs =
      Date.now();
    runElapsedOriginMs = runPrepareStartedAtMs;
    renderWorkflowRunState(
      manager,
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
    preLeaseRunClaim = null;
    pendingStartValue = null;
    preLeaseRunLease = null;
    leaseGranted = true;
    // The run phase has started: the bar title moves from pending/preparing to in progress.
    if (mode !== "recovery") {
      setLeaseWaitControls(manager, false);
    }
    setActiveOperation(manager, {
      kind: "run",
      label: runOperationLabel(mode, resumeContext !== null),
      stage: "active",
      mode,
    });
    refreshActiveRunSkipNote();
    activeOwnedRunId = id;
    try {
      releaseRunPreparedSource =
        runPreparedSource?.retain() ?? null;
      refreshWorkflowActionability();
      localProcessing =
        createBundledLocalProcessingPool(
          windowValue,
          localProcessingPoolOptionsFromSettings(
            activeSettings,
          ),
        );
      activeRuntime =
        runtime;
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
        now();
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
          : await resolveLiveFirstSource(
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
                  manager,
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
        inventory = runInventory;
      }
      const source =
        resolvedSource.source;
      const progressiveLiveSource =
        resolvedSource.progressiveLiveSource;
      const selected =
        resolvedSource
          .selectedConversationIds;
      knownSourceMode = resolvedSource.sourceMode;
      manager.host.dataset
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
        occurredAt: now(),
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
                    occurredAt: now(),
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
          now,
          collisionDecision:
            collisionDecision.port,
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
      if (activeUserSkip !== null) {
        const engineOrder = [
          ...workflowSelectedConversationIds,
        ].sort((left, right) =>
          left.localeCompare(right),
        );
        activeUserSkip.orderedIds.splice(
          0,
          activeUserSkip.orderedIds.length,
          ...engineOrder,
        );
        refreshActiveRunSkipNote();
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
          requestScheduler.snapshot();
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
            requestScheduler.isAcquisitionPaused(),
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
          activeUserSkip?.settled.add(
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
          manager,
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
                acquisitionClient === null ||
                acquisitionClient.transportLane()
                  .lastHttpStatus === null
                  ? "no response yet"
                  : String(
                      acquisitionClient.transportLane()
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
                acquisitionClient === null ||
                acquisitionClient.transportLane()
                  .retryCountdownMs === null
                  ? "no retry wait"
                  : String(
                      acquisitionClient.transportLane()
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
                requestScheduler.isAcquisitionPaused()
                  ? "paused — local processing continues"
                  : "scheduling",
              ],
            ],
          },
        );
      };

      renderWorkflowRunState(
        manager,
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
        manager,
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
                ...(activeUserSkip === null
                  ? {}
                  : { userSkip: activeUserSkip }),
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
                ...(activeUserSkip === null
                  ? {}
                  : { userSkip: activeUserSkip }),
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
                ...(activeUserSkip === null
                  ? {}
                  : { userSkip: activeUserSkip }),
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
                ...(activeUserSkip === null
                  ? {}
                  : { userSkip: activeUserSkip }),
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
              now(),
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
          const recoveredAt = now();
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
        now();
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
        now();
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
        now();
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
        now();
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
        manager,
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
        manager,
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
      dashboardAttention =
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
      workflowStatus(manager).textContent =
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
      renderRunReview(manager, {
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
          await archiveStatusForProblems(
            completion.problems,
          ),
        actions: problemReviewActions(),
      });
      presentProblemsRecoveryContext(manager, recoveryActionable);
      reviewedRunId = id;
      manager.setWorkflowStage("review");
      manager.activateTab("review");
      await refreshArchiveVisibility();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      const failureAt = now();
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
          manager,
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
        workflowStatus(manager).textContent =
          cancelDetail;
        manager.host.dataset.cbmRunStop =
          cancellationPersisted
            ? "cancelled"
            : "recovery-required";
        manager.setWorkflowStage(
          "review",
        );
        manager.activateTab(
          "review",
        );
        try {
          await refreshArchiveVisibility();
        } catch {
          // Projection refresh failure never changes durable cancellation truth.
        }
        // Round 5: Review shows the cancelled run's terminal accounting
        // instead of "No completed run is available for review".
        {
          const reviewSection =
            manager.host.shadowRoot?.querySelector<HTMLElement>(
              '[data-cbm-section="review"]',
            );
          if (reviewSection !== null && reviewSection !== undefined) {
            const doc = manager.host.ownerDocument;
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
              createReviewActions(manager),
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
        manager.activateTab(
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
          manager,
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
          manager,
        ).textContent =
          terminalTruthDetail;
        const reviewSection =
          manager.host.shadowRoot?.querySelector<HTMLElement>(
            '[data-cbm-section="review"]',
          );
        if (
          reviewSection !== null &&
          reviewSection !== undefined
        ) {
          const heading =
            documentValue.createElement(
              "h2",
            );
          heading.textContent =
            "Run status preserved";
          const detail =
            documentValue.createElement(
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
        manager.setWorkflowStage(
          "review",
        );
        manager.activateTab(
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
        manager,
        {
          runId: id,
          mode,
          phase: "failed",
          detail:
            visibleFailureDetail,
          ...(knownSourceMode === undefined ? {} : { sourceMode: knownSourceMode }),
        },
      );
      dashboardAttention =
        "The last backup needs attention. Open Results for what happened and Problems for the record.";
      workflowStatus(manager).textContent =
        `${mode} did not complete. ${failureReason}` +
        (targetUnrecoverable && terminalFailurePersisted
          ? CURRENT_THREAD_TARGET_CLOSED_STATUS
          : `${failureGuidance} Technical details are on the Run tab.`);
      const reviewSection =
        manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-section="review"]',
        );
      const problemsSection =
        manager.host.shadowRoot?.querySelector<HTMLElement>(
          '[data-cbm-section="problems"]',
        );
      if (reviewSection !== null &&
          reviewSection !== undefined) {
        const heading =
          documentValue.createElement("h2");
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
          documentValue.createElement("p");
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
          createReviewActions(manager, true),
          technicalDetailsDisclosure(
            documentValue,
            visibleFailureDetail,
          ),
        );
      }
      if (problemsSection !== null &&
          problemsSection !== undefined) {
        const heading =
          documentValue.createElement("h2");
        heading.textContent = "Problems";
        const item =
          documentValue.createElement("article");
        item.className = "problem";
        const header =
          documentValue.createElement("div");
        header.className = "problem-header";
        const title =
          documentValue.createElement("strong");
        title.className = "problem-title";
        title.textContent = targetUnrecoverable
          ? "Current Thread could not be resumed"
          : "Backup run failed";
        const badge =
          documentValue.createElement("span");
        badge.className = "problem-badge";
        badge.dataset.tone = "danger";
        badge.textContent = "BLOCKED · ERROR";
        header.append(title, badge);
        const reason =
          documentValue.createElement("p");
        reason.className = "problem-meta";
        reason.textContent =
          (targetUnrecoverable
            ? failureReason
            : message + " ") +
          failureGuidance;
        const actions =
          documentValue.createElement("div");
        actions.className = "problem-actions";
        const feedback =
          documentValue.createElement("p");
        feedback.className = "problem-meta";
        feedback.dataset.cbmProblemFeedback = "";
        const copy =
          documentValue.createElement("button");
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
            documentValue,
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
        syncProblemsMenuCount(manager, kept.length + 1);
      }
      manager.setWorkflowStage("review");
      manager.activateTab("review");
      focusPanelHeading(manager, "review");
      if (runtime !== null) {
        try {
          await refreshArchiveVisibility();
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
      activeRunStop = null;
      if (
        (stopRequested ||
          requestScheduler.isAcquisitionPaused()) &&
        !destroyed
      ) {
        replaceIdleRequestScheduler();
      }
      await runLease.release().catch(() => undefined);
      activeOwnedRunId = null;
      releaseActiveOperation(operationClaim);
      activeUserSkip = null;
      acquisitionClient = null;
      if (laneTimer !== null) {
        window.clearInterval(laneTimer);
        laneTimer = null;
      }
      if (!destroyed) {
        setWorkflowBusy(
          manager,
          false,
          requestScheduler.isAcquisitionPaused(),
        );
        refreshWorkflowActionability();
      }
      // Spec 05 43.10: the Offline Reader is rebuilt automatically after a
      // run that changed the archive, unless Settings switched it off.
      if (
        archiveChangedByRun &&
        !destroyed &&
        settingsPanel.runtimeSettings()
          .outputs.offlineReader
      ) {
        void generateOptionalDerivedOutputs(
          "automatic-reader",
        );
      }
    }
  }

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

  async function verifyAttachedArchive(): Promise<void> {
    if (verificationInFlight) {
      workflowStatus(manager).textContent =
        "Archive verification is already running.";
      return;
    }
    if (running) {
      workflowStatus(manager).textContent =
        "Archive verification waits until the active backup run settles.";
      return;
    }
    const activeRuntime = runtime;
    if (activeRuntime === null) {
      workflowStatus(manager).textContent =
        "Attach an archive before verification. This check does not contact ChatGPT.";
      manager.activateTab("archive");
      return;
    }
    verificationInFlight = true;
    try {
      await performArchiveVerification(activeRuntime);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      workflowStatus(manager).textContent =
        "Archive verification failed safely: " + message;
      recordOperationalActivity({
        category: "error",
        eventType: "ui.archive-verification-failed",
        severity: "error",
        message: "Archive verification failed.",
        data: Object.freeze({ message }),
      });
    } finally {
      verificationInFlight = false;
      refreshWorkflowActionability();
    }
  }

  async function performArchiveVerification(
    activeRuntime: ProductionArchiveRuntime,
  ): Promise<void> {
    const validation =
      await activeRuntime.worker.client.validate();
    const hierarchy =
      await activeRuntime.worker.client.hierarchy();
    const conversationIds = hierarchy
      .filter((row) => row.node_type === "conversation")
      .map((row) => row.canonical_id);
    const inspected = await inspectLocalRecoveryState(
      activeRuntime,
      validation.valid,
      conversationIds,
    );
    localRecoveryHealth = inspected.health;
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
      localRecoveryHealth.ready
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
        (localRecoveryHealth.ready
          ? "none"
          : localRecoveryHealth.reason),
      "This check did not contact ChatGPT.",
    ];
    lastOperatorVerification = Object.freeze([...lines]);
    renderDashboard(lines);
    renderArchiveVerification(lines);
    workflowStatus(manager).textContent = lines.join(" ");
    manager.activateTab("archive");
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
  return controller;
}
