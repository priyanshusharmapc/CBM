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
  type ArchiveWorkflowRunReport,
  type CanonicalArchiveObjectEnginePort,
  type CanonicalArchiveObjectResult,
  type WorkflowConversationSelection,
  type WorkflowObjectExecution,
} from "../application/archive-workflows.js";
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
  type ManualResumeAuthorization,
  type ManualResumeLocalRecoveryHealth,
  type ResumableRunItemSnapshot,
  type ResumableRunSnapshot,
} from "../application/manual-resume.js";
import {
  filterPreparedImportSourceAttachments,
} from "../application/prepared-source-selection.js";
import {
  problemInputForExecution,
} from "../application/problem-projection.js";
import {
  generateAndPersistOptionalDerivedOutputs,
  type OptionalDerivedProductionResult,
} from "../application/optional-derived-production.js";
import {
  selectAndOpenProductionArchiveRuntime,
  type ProductionArchiveRuntime,
} from "../application/production-archive-runtime.js";
import {
  MAX_PRODUCTION_PROJECT_SOURCE_BYTES,
  persistSelectedProductionProjectSources,
  type PersistedProductionProjectSource,
} from "../application/production-project-source.js";
import {
  resolveProductionSelection,
} from "../application/production-selection.js";
import {
  buildProductionImportInventory,
  currentChatConversationId,
} from "../application/production-source.js";
import {
  buildLiveInventoryFromPreparedSource,
  buildProductionLiveInventory,
  createProgressiveProductionLiveSource,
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
import type {
  DirectoryPickerHostLike,
} from "../filesystem/file-system-access.js";
import {
  sha256Text,
} from "../shared/sha256.js";
import type {
  ProblemOccurrenceInput,
  ProblemRecord,
} from "../index/problem-registry.js";
import {
  attachOperationalActivityArchiveSink,
  attachOperationalActivityLogger,
  detachOperationalActivityArchiveSink,
  detachOperationalActivityLogger,
  flushOperationalActivity,
  operationalActivityStats,
  recordOperationalActivity,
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
  installOperationalManager,
  type OperationalManagerController,
} from "../ui/operational-manager.js";
import {
  projectOperationalState,
  renderNoActiveOperationalState,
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
  type ConversationSelectionMetadata,
  type PreparedImportSource,
  type SelectionImportUiController,
  type SelectionUiProjection,
} from "../ui/selection-import.js";
import {
  mountSettingsPanel,
  type SettingsPanelController,
} from "../ui/settings-panel.js";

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

function workflowStatus(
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

function renderRunReview(
  manager: OperationalManagerController,
  input: {
    readonly mode: ArchiveWorkflowMode;
    readonly headline: string;
    readonly summary: ArchiveWorkflowRunReport["summary"];
    readonly artifactPath: string;
    readonly semanticPending: number | null;
    readonly failureDetail: string;
    readonly durableProblems:
      readonly ProblemRecord[];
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

  const doc = manager.host.ownerDocument;
  const heading = doc.createElement("h2");
  heading.textContent =
    input.headline === "clean-complete"
      ? "Backup complete"
      : input.headline === "partial"
        ? "Backup completed with attention required"
        : input.headline === "cancelled"
          ? "Backup cancelled"
          : "Backup failed";

  const note = doc.createElement("p");
  note.className = "projection-note";
  note.textContent =
    `${input.mode} · durable report ${input.artifactPath}`;

  const kpis = doc.createElement("div");
  kpis.className = "review-kpis";
  const rows = [
    ["Selected", input.summary.selected],
    ["Committed", input.summary.committed],
    ["Unchanged", input.summary.unchanged],
    ["Rejected", input.summary.rejected],
    ["Unavailable", input.summary.unavailable],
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

  const actions = doc.createElement("div");
  actions.className = "review-actions";
  const archiveButton =
    doc.createElement("button");
  archiveButton.type = "button";
  archiveButton.className = "control";
  archiveButton.textContent = "Inspect archive";
  archiveButton.addEventListener(
    "click",
    () => manager.activateTab("archive"),
  );
  const activityButton =
    doc.createElement("button");
  activityButton.type = "button";
  activityButton.className = "control";
  activityButton.textContent = "Open activity";
  activityButton.addEventListener(
    "click",
    () => manager.activateTab("activity"),
  );
  actions.append(
    archiveButton,
    activityButton,
  );

  const detail = doc.createElement("details");
  detail.className = "disclosure";
  const summary = doc.createElement("summary");
  summary.textContent = "Archive and completion details";
  const body = doc.createElement("div");
  body.className = "disclosure-body";
  const archiveState = doc.createElement("p");
  archiveState.textContent =
    `T030 completion: ${input.headline} · ${input.semanticPending === null ? "semantic status not recomputed during archive reconnect" : `semantic non-current: ${String(input.semanticPending)}`}.${input.failureDetail}`;
  body.append(archiveState);
  detail.append(summary, body);

  section.replaceChildren(
    heading,
    note,
    kpis,
    actions,
    detail,
  );

  const problemHeading = doc.createElement("h2");
  problemHeading.textContent = "Problems";

  if (input.durableProblems.length === 0) {
    const clean = doc.createElement("div");
    clean.className = "problem problem-clean";
    const cleanTitle = doc.createElement("strong");
    cleanTitle.textContent = "No action required";
    const cleanDetail = doc.createElement("p");
    cleanDetail.textContent =
      "The durable problem registry has no unresolved records for the selected conversations.";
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
      `${String(detail.cumulativeAttempts)} cumulative attempt(s)`,
      `first ${problem.firstSeenAt}`,
      `last ${problem.lastSeenAt}`,
    ].filter(
      (value): value is string =>
        value !== null,
    ).join(" · ");

    item.append(
      header,
      identity,
      reason,
    );
    list.append(item);
  }

  const problemActions = doc.createElement("div");
  problemActions.className = "problem-actions";
  const openActivity = doc.createElement("button");
  openActivity.type = "button";
  openActivity.className = "control primary";
  openActivity.textContent = "Open Activity";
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
  workflowStatus(manager).textContent =
    "Choose or reconnect the canonical local archive before starting a backup. Signed-in ChatGPT remains the primary source; prepared import is an explicit fallback.";
}

function setWorkflowBusy(
  manager: OperationalManagerController,
  busy: boolean,
): void {
  for (const button of workflowButtons(manager)) {
    button.disabled = busy;
    button.setAttribute(
      "aria-disabled",
      String(busy),
    );
  }
  for (const action of [
    "run-selected-sync",
    "run-recovery",
    "resume-run",
    "generate-derived",
  ]) {
    for (const button of actionButtons(
      manager,
      action,
    )) {
      button.disabled = busy;
      button.setAttribute(
        "aria-disabled",
        String(busy),
      );
    }
  }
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
      busy ||
      resumeRunSelect.options.length === 0;
  }
  for (const button of actionButtons(
    manager,
    "stop-run",
  )) {
    button.disabled = !busy;
    button.setAttribute(
      "aria-disabled",
      String(!busy),
    );
  }
  manager.host.dataset.cbmWorkflowBusy =
    String(busy);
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
  const collisionDecision =
    createProductionCollisionDecisionUi(
      manager,
      windowValue,
    );

  let preparedSource:
    PreparedImportSource | null = null;
  let inventory:
    ReconciledArchiveInventory =
    reconcileArchiveInventory([]);
  let runtime:
    ProductionArchiveRuntime | null = null;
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
  let running = false;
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

  function beginActiveOperation(): void {
    running = true;
    activeOperationSettlement =
      new Promise<void>((resolve) => {
        resolveActiveOperationSettlement =
          resolve;
      });
  }

  function endActiveOperation(): void {
    running = false;
    const resolve =
      resolveActiveOperationSettlement;
    resolveActiveOperationSettlement =
      null;
    activeOperationSettlement = null;
    resolve?.();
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

    const selectedReady =
      ordinaryWorkflowEnabled &&
      selectedCount > 0;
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
    }

    const recoveryReady =
      workflowEnabled &&
      recoveryActionable;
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
    for (const button of actionButtons(
      manager,
      "generate-derived",
    )) {
      button.disabled =
        !derivedReady;
      button.setAttribute(
        "aria-disabled",
        String(
          !derivedReady,
        ),
      );
    }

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

    localRecoveryHealth =
      Object.freeze({
        ready: false,
        reason:
          "Archive refresh failed: " +
          message,
      });
    recoveryActionable = true;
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
      );
    } catch {
      // Keep the primary refresh failure visible through the workflow
      // status even if the Archive visibility slot itself is unavailable.
    }

    const visibleDetail =
      "Archive refresh failed: " +
      message +
      " Ordinary backup actions are blocked until Refresh Archive or Recovery succeeds.";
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
      problemsSection.replaceChildren(
        heading,
        item,
      );
    }

    refreshWorkflowActionability();
  }

  async function refreshArchiveVisibility():
    Promise<void> {
    if (runtime === null) {
      renderNoArchiveSelected(manager);
      return;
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
      resumableRuns,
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
    if (
      destroyed ||
      runtime === null ||
      inspected === undefined
    ) {
      return;
    }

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
    const previouslySelectedRunId =
      resumableRun?.runId ?? null;
    resumableRun =
      (
        previouslySelectedRunId === null
          ? undefined
          : resumableRuns.find(
              (candidate) =>
                candidate.runId ===
                previouslySelectedRunId,
            )
      ) ??
      resumableRuns[0] ??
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
          String(resumableRuns.length);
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
          resumableRuns.length > 1
            ? " " +
              String(
                resumableRuns.length,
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

    if (
      resumeRunSelect !== null &&
      resumeRunSelect !== undefined
    ) {
      const options =
        resumableRuns.map((run) => {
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
        resumableRuns.length === 0;
      resumeRunSelect.disabled =
        running ||
        resumableRuns.length === 0;
      if (resumableRun !== null) {
        resumeRunSelect.value =
          resumableRun.runId;
      }
      resumeRunSelect.onchange = () => {
        const selected =
          resumableRuns.find(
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
              durableProblems,
            });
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
          resumableRuns.length,
      }),
    });
  }

  async function generateOptionalDerivedOutputs():
    Promise<void> {
    if (
      destroyed ||
      running ||
      runtime === null ||
      recoveryActionable ||
      resumableRun !== null
    ) {
      workflowStatus(
        manager,
      ).textContent =
        runtime === null
          ? "Attach a canonical local archive before generating derived outputs."
          : "Derived outputs require an idle, recovery-stable archive with no interrupted run pending.";
      refreshWorkflowActionability();
      return;
    }

    const activeRuntime =
      runtime;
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

    beginActiveOperation();
    refreshWorkflowActionability();
    manager.host.dataset
      .cbmDerivedOutputs =
      "generating";
    workflowStatus(
      manager,
    ).textContent =
      "Generating optional Reader and Redacted Share outputs from accepted canonical archive state, then independently verifying them before publication.";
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
        });
      if (
        destroyed ||
        runtime !== activeRuntime
      ) {
        return;
      }
      optionalDerivedResult =
        result;
      manager.host.dataset
        .cbmDerivedOutputs =
        "verified";
      manager.host.dataset
        .cbmDerivedVerification =
        result.verification
          .disposition;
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
      workflowStatus(
        manager,
      ).textContent =
        "Optional derived outputs generated and independently verified. They remain non-authoritative and do not change canonical completeness.";
      await refreshArchiveVisibility();
      manager.activateTab(
        "archive",
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      manager.host.dataset
        .cbmDerivedOutputs =
        "failed";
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
        }),
      });
      workflowStatus(
        manager,
      ).textContent =
        "Derived output generation failed without changing canonical archive authority: " +
        message;
    } finally {
      endActiveOperation();
      if (!destroyed) {
        refreshWorkflowActionability();
      }
    }
  }

  async function attachArchiveDestination(
    replaceExisting: boolean,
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
            "archive.destination-picker-opened",
          message:
            replaceExisting &&
            previousRuntime !== null
              ? "Replacement canonical archive destination selection started."
              : "Canonical archive destination selection started.",
        });
        const opened =
          await selectAndOpenProductionArchiveRuntime({
            pickerHost:
              windowValue as unknown as DirectoryPickerHostLike,
            windowValue,
            navigatorValue:
              windowValue.navigator,
            now,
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
                new TextEncoder().encode(
                  events
                    .map((event) =>
                      JSON.stringify(event),
                    )
                    .join("\n") +
                    "\n",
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
                    schemaVersion: 1,
                    sessionId:
                      activitySessionId,
                    startedAt: now(),
                    archiveUuid:
                      opened.archiveUuid,
                    retentionPolicy:
                      "run logs are retained without automatic pruning; the UI exposes at least the seven most recent indexed runs",
                    eventStorage:
                      "privacy-scrubbed ordered NDJSON batches under segments/; filenames encode inclusive first-last activity sequence",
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
        manager.host.dataset.cbmArchiveAttached =
          "true";
        setTextSlots(
          manager,
          "[data-cbm-destination-state]",
          "Attached",
        );
        setTextSlots(
          manager,
          "[data-cbm-settings-archive-state]",
          "Canonical local archive attached.",
        );
        manager.setWorkflowStage("scan");
        await refreshArchiveVisibility();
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

  async function scanLiveInventory(): Promise<void> {
    if (destroyed || running) {
      return;
    }
    await settingsPanel.ready;
    if (destroyed || running) {
      return;
    }
    beginActiveOperation();
    setWorkflowBusy(manager, true);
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
      });
      const remoteInventory =
        await client.inventory(
          activeSettings.acquisition
            .scanScopes,
        );
      const liveInventory =
        await buildProductionLiveInventory(
          remoteInventory,
        );
      inventory = liveInventory;
      const liveMetadata =
        liveInventorySelectionMetadata(
          remoteInventory,
        );
      selection.setInventory(
        liveInventory,
        liveMetadata,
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
            ? "Signed-in inventory scan completed, but some provider rows did not include a usable update/create timestamp."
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
      manager.host.dataset.cbmLiveSession =
        "inventory-ready";
      workflowStatus(manager).textContent =
        `Signed-in scan found ${String(count)} conversation(s). Review selection criteria before running a backup.`;
      manager.setWorkflowStage("select");
      manager.activateTab("selection");
    } catch (error) {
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
      workflowStatus(manager).textContent =
        `Signed-in scan failed: ${message}`;
    } finally {
      endActiveOperation();
      if (!destroyed) {
        setWorkflowBusy(manager, false);
        refreshWorkflowActionability();
      }
    }
  }

  for (const button of actionButtons(
    manager,
    "attach-archive",
  )) {
    button.addEventListener("click", () => {
      void attachArchiveDestination(true).catch(
        (error) => {
          const message =
            error instanceof Error
              ? error.message
              : String(error);
          workflowStatus(manager).textContent =
            `Archive attachment failed: ${message}`;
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
      const incremental =
        workflowButtons(manager).find(
          (candidate) =>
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
      });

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
        const conversationId =
          resumeAuthorization === null
            ? currentChatConversationId(
                windowValue.location,
              )
            : requestedConversationIds[0] ??
              null;
        if (
          conversationId === null
        ) {
          throw new Error(
            "Current Thread requires a /c/<conversation-id> ChatGPT route.",
          );
        }
        const liveSource =
          await prepareProductionLiveSource({
            client,
            inventory: null,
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
          });
        const liveInventory =
          await buildLiveInventoryFromPreparedSource(
            liveSource,
          );
        const selectedIds =
          applyResolvedInventory(
            liveInventory,
            [conversationId],
            preparedSourceSelectionMetadata(
              liveSource,
            ),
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

      const remoteInventory =
        await client.inventory(
          activeSettings.acquisition
            .scanScopes,
        );
      const liveInventory =
        await buildProductionLiveInventory(
          remoteInventory,
        );
      const selectedIds =
        applyResolvedInventory(
          liveInventory,
          requestedConversationIds,
          liveInventorySelectionMetadata(
            remoteInventory,
          ),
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
        });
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
        });
      let persistedProjectSources:
        readonly PersistedProductionProjectSource[] =
        Object.freeze([]);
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
          });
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
      });
    } catch (error) {
      if (
        fallbackSource === null
      ) {
        throw error;
      }
      const fallbackInventory =
        await buildProductionImportInventory(
          fallbackSource.result,
        );
      const fallbackRequestedIds =
        mode === "current-thread"
          ? (() => {
              const conversationId =
                resumeAuthorization === null
                  ? currentChatConversationId(
                      windowValue.location,
                    )
                  : requestedConversationIds[0] ??
                    null;
              if (
                conversationId === null
              ) {
                throw new Error(
                  "Current Thread requires a /c/<conversation-id> ChatGPT route.",
                );
              }
              return [
                conversationId,
              ] as const;
            })()
          : requestedConversationIds;
      const selectedIds =
        applyResolvedInventory(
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

    const unfinishedResumeIds =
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
          : unfinishedResumeIds;
    const requestedSelectionState =
      selection.getState();
    const requestedProjectIds =
      resumeContext === null
        ? requestedSelectionState
            .projectIds
        : stringArrayFromScope(
            resumeContext.run.scopeJson,
            "selectedProjectIds",
          );
    const requestedAttachmentIds =
      resumeContext === null
        ? requestedSelectionState
            .selectedAttachmentIds
        : stringArrayFromScope(
            resumeContext.run.scopeJson,
            "selectedAttachmentIds",
          );
    const requestedProjectSourceIds =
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
    const resumePendingProviderScope =
      resumeContext !== null &&
      resumeContext.run.items.length ===
        0 &&
      resumeScopeResolution ===
        "pending-provider-inventory";
    const resumeNeedsLocalFinalization =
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

    if (
      mode === "recovery" &&
      resumeContext === null
    ) {
      try {
        const indexRecoveryRequired =
          await runtime
            .indexReplacementRecoveryRequired();
        if (indexRecoveryRequired) {
          await runtime
            .reconcileCanonicalIndexReplacement(
              "manual-index-recovery-" +
                runtime.ownerId,
            );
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
        localRecoveryHealth =
          recoveryState.health;
        recoveryActionable =
          !recoveryState.health.ready;
        requestedConversationIds =
          recoveryState
            .unhealthyConversationIds;

        if (recoveryState.health.ready) {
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
            before.ready
              ? "Recovery is not required: the attached archive is already locally healthy."
              : "Recovery completed local transaction reconciliation; no additional conversation-level recovery work remains.";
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
      }
    }

    const runPreparedSource =
      preparedSource;
    let releaseRunPreparedSource:
      (() => Promise<void>) | null = null;
    optionalDerivedResult = null;
    setWorkflowBusy(
      manager,
      true,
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
    activeRunStop = () => {
      if (stopRequested) {
        return;
      }
      stopRequested = true;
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
      workflowStatus(manager).textContent =
        "Stopping the active backup safely. In-flight work is being settled before the run is terminalized.";
      manager.host.dataset.cbmRunStop =
        "requested";
    };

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

    try {
      releaseRunPreparedSource =
        runPreparedSource?.retain() ?? null;
      beginActiveOperation();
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
        if (liveResume === null) {
          throw new Error(
            "Interrupted run is no longer resumable. Refresh Archive before retrying.",
          );
        }
        runStarted = true;
      }
      const forensicReplayBoundary =
        operationalActivityStats()
          .lastSequence ?? 0;
      const attemptStartedAt =
        now();
      runStartedAt =
        attemptStartedAt;
      const startedAt =
        resumeContext?.run.startedAt ??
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
                resumeContext.run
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
      inventory = runInventory;
      const source =
        resolvedSource.source;
      const progressiveLiveSource =
        resolvedSource.progressiveLiveSource;
      const selected =
        resolvedSource
          .selectedConversationIds;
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
            resumeContext?.run.items ??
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
      const workflowEngine:
        CanonicalArchiveObjectEnginePort =
        Object.freeze({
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
                  "UNCHANGED"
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
                        errorCode:
                          result.evidenceIds[0] ??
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
                            : errorCode,
                      }),
                );
              } catch {
                // Preserve the primary engine failure. The durable RUNNING
                // attempt remains explicitly resumable if settlement cannot
                // itself be published.
              }
              throw error;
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
        resumeContext?.run.counts.completed ??
        0;
      const totalObjectsForProgress =
        resumeContext?.run.counts.total ??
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
      let settledDurationTotalMs = 0;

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
          if (!preserved) {
            settledDurationTotalMs +=
              Math.max(
                0,
                nowMs -
                  objectStartedAtMs,
              );
            newlyCompletedObjects += 1;
            completedObjects =
              preservedCompletedCount +
              newlyCompletedObjects;
          } else {
            completedObjects =
              Math.max(
                completedObjects,
                preservedCompletedCount,
              );
          }
          const execution =
            event.execution;
          if (
            execution?.kind ===
            "engine-failure"
          ) {
            failedObjects += 1;
            recordOperationalActivity({
              category: "error",
              eventType:
                "processing.object-engine-failed",
              severity: "error",
              message:
                "Canonical object engine failed.",
              data: Object.freeze({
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
            switch (
              execution.result
                .terminalDisposition
            ) {
              case "COMMITTED":
                committedObjects += 1;
                break;
              case "UNCHANGED":
                unchangedObjects += 1;
                break;
              case "REJECTED":
                rejectedObjects += 1;
                break;
              case "UNAVAILABLE":
                unavailableObjects += 1;
                break;
              case "FAILED":
                failedObjects += 1;
                break;
            }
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
            sourceMode:
              resolvedSource.sourceMode,
            provider:
              providerTelemetry(),
            processing:
              processingTelemetry(),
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
            resumeContext?.run.counts.completed ??
            0,
          currentObject: null,
          currentOrdinal: 0,
          elapsedMs: 0,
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
              resumeContext.run.counts
                .completed,
            priorFailed:
              resumeContext.run.counts
                .failed,
            priorPending:
              resumeContext.run.counts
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
            resumeContext?.run.counts.completed ??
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
            resumeContext.run,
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
              ? currentChatConversationId(
                  windowValue.location,
                )
              : selected[0] ??
                requestedConversationIds[0] ??
                null;
          if (
            conversationId === null
          ) {
            throw new Error(
              "Current Thread requires a /c/<conversation-id> ChatGPT route.",
            );
          }
          report =
            await runCurrentThread(
              {
                runId: id,
                inventory:
                  runInventory,
                conversationId,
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
            resumeContext.run,
            report,
          );
      }

      recordOperationalActivity({
        category: "processing",
        eventType:
          "workflow.object-execution-complete",
        severity:
          report.summary.failed > 0
            ? "error"
            : report.summary.unavailable > 0 ||
                report.summary.rejected > 0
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
          unresolvedProblems.filter(
            (problem) =>
              problem.retryEligible &&
              (
                (
                  problem
                    .linkedConversationId !==
                    null &&
                  successfulConversationIds.has(
                    problem
                      .linkedConversationId,
                  )
                ) ||
                (
                  allObjectsSuccessful &&
                  problem.detail.context
                    .conversationId ===
                    "run:" + id
                )
              ),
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
          projectSources:
            resolvedSource
              .persistedProjectSources
              .map((projectSource) =>
                Object.freeze({
                  sourceId:
                    projectSource
                      .sourceId,
                  verified:
                    projectSource
                      .verified,
                }),
              ),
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
              "UNCHANGED",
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
            `T030 classified this run as ${completion.report.headline}. Execution report: ${completion.artifact.path}. Semantic status is disclosed separately and is not silently promoted into a T030 rule.` +
            failureDetail,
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
            terminalCountSet(
              completion.report.scope
                .projectSourceIds.length,
              completion.report.axes.asset
                .state,
            ),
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
      workflowStatus(manager).textContent =
        `${mode} settled: committed ${String(report.summary.committed)}, unchanged ${String(report.summary.unchanged)}, rejected ${String(report.summary.rejected)}, unavailable ${String(report.summary.unavailable)}, failed ${String(report.summary.failed)}; T030 ${completion.report.headline}; semantic non-current ${String(semanticPending)}. ${completion.artifact.path}.${failureDetail}`;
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
        durableProblems:
          completion.problems,
      });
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
            ? "Backup stopped by the operator and durably terminalized as CANCELLED."
            : durableRunLineageExists
              ? "Backup stop was requested, but durable terminal publication needs Recovery before another ordinary run starts."
              : "Backup setup was stopped before a durable run was created.";
        renderWorkflowRunState(
          manager,
          {
            runId: id,
            mode,
            phase:
              cancellationPersisted
                ? "cancelled"
                : "failed",
            detail,
          },
        );
        workflowStatus(manager).textContent =
          detail;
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

      const preserveInterruptedRun =
        resumeContext !== null &&
        runStarted;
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
                    retryEligible: true,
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
                      "manual-resume-required",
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
            ? durableFailureProblemPersisted
              ? "The run was marked FAILED and a durable problem record was saved. Review Problems, then retry or use Recovery after correcting the cause."
              : "The run was marked FAILED, but the detailed problem record could not be saved. Inspect Activity and the archive logs before retrying."
            : "The terminal run state could not be persisted. Reconnect this archive and use Recovery before starting another backup.";
      const visibleFailureDetail =
        failureCode +
        ": " +
        message +
        " " +
        failureGuidance;
      renderWorkflowRunState(
        manager,
        {
          runId: id,
          mode,
          phase: "failed",
          detail:
            visibleFailureDetail,
        },
      );
      workflowStatus(manager).textContent =
        `${mode} did not complete: ${visibleFailureDetail}`;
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
        const detail =
          documentValue.createElement("p");
        detail.className =
          "projection-note";
        detail.textContent =
          visibleFailureDetail;
        reviewSection.replaceChildren(
          heading,
          detail,
        );
      }
      if (problemsSection !== null &&
          problemsSection !== undefined) {
        const heading =
          documentValue.createElement("h2");
        heading.textContent = "Problems";
        const item =
          documentValue.createElement("div");
        item.className = "problem";
        item.textContent =
          visibleFailureDetail;
        problemsSection.replaceChildren(
          heading,
          item,
        );
      }
      manager.setWorkflowStage("review");
      manager.activateTab("review");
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
        stopRequested &&
        !destroyed
      ) {
        requestScheduler =
          new CentralRequestScheduler({
            timingPolicy:
              requestTimingPolicyFromSettings(
                activeSettings,
              ),
            providerCoordination,
          });
      }
      endActiveOperation();
      if (!destroyed) {
        setWorkflowBusy(
          manager,
          false,
        );
        refreshWorkflowActionability();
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
        activeRunStop?.();
      },
    );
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
  return controller;
}
