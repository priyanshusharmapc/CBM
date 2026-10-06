import {
  runCurrentThread,
  runFullExport,
  runIncrementalSync,
  runRecovery,
  type ArchiveWorkflowMode,
  type ArchiveWorkflowProgressEvent,
  type ArchiveWorkflowRunReport,
} from "../application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
} from "../application/production-canonical-engine.js";
import {
  finalizeProductionCompletion,
  type ProductionCompletionResult,
} from "../application/production-completion.js";
import {
  problemInputForExecution,
} from "../application/problem-projection.js";
import {
  selectAndOpenProductionArchiveRuntime,
  type ProductionArchiveRuntime,
} from "../application/production-archive-runtime.js";
import {
  buildProductionImportInventory,
  currentChatConversationId,
} from "../application/production-source.js";
import {
  buildLiveInventoryFromPreparedSource,
  buildProductionLiveInventory,
  prepareProductionLiveSource,
} from "../application/production-live-source.js";
import {
  ChatGptLiveClient,
  ChatGptLiveClientError,
} from "../acquisition/chatgpt-live-client.js";
import {
  CentralRequestScheduler,
  createLiveChatGptRemoteRequestPermission,
} from "../scheduler/request-scheduler.js";
import {
  localProcessingPoolOptionsFromSettings,
  requestTimingPolicyFromSettings,
  retryPolicyFromSettings,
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
  openForensicLogger,
  verifyForensicRun,
  type ForensicLogger,
} from "../logging/forensic-logger.js";
import {
  renderNoArchiveSelected,
  renderSelectedArchiveRuntime,
} from "../ui/archive-visibility.js";
import {
  installOperationalManager,
  type OperationalManagerController,
} from "../ui/operational-manager.js";
import {
  renderNoActiveOperationalState,
  renderWorkflowRunState,
} from "../ui/operational-state.js";
import {
  createProductionCollisionDecisionUi,
} from "../ui/production-collision-decision.js";
import {
  mountSelectionImportUi,
  reconcileConversationSelectionForInventory,
  type PreparedImportSource,
  type SelectionImportUiController,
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
  destroy(): void;
}

const CONTROLLERS = new WeakMap<
  HTMLElement,
  ProductionEntrypointController
>();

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

function renderRunReview(
  manager: OperationalManagerController,
  input: {
    readonly mode: ArchiveWorkflowMode;
    readonly headline: string;
    readonly report: ArchiveWorkflowRunReport;
    readonly artifactPath: string;
    readonly semanticPending: number;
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
    ["Selected", input.report.summary.selected],
    ["Committed", input.report.summary.committed],
    ["Unchanged", input.report.summary.unchanged],
    ["Rejected", input.report.summary.rejected],
    ["Unavailable", input.report.summary.unavailable],
    ["Failed", input.report.summary.failed],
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
    `T030 completion: ${input.headline} · semantic non-current: ${String(input.semanticPending)}.${input.failureDetail}`;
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
    button.disabled = false;
    button.setAttribute(
      "aria-disabled",
      "false",
    );
  }
  workflowStatus(manager).textContent =
    "Signed-in ChatGPT is the primary source for Full Export, Incremental Sync, and Current Thread. Prepared privacy-export/manual input remains a fallback. Recovery operates on the selected local archive.";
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
  let requestScheduler =
    new CentralRequestScheduler();
  let runtimeSettings:
    RuntimeSettings | null = null;
  let destroyed = false;
  let running = false;
  let selection:
    SelectionImportUiController;
  let settingsPanel:
    SettingsPanelController;

  const now = (): string =>
    new Date().toISOString();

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

  async function refreshArchiveVisibility():
    Promise<void> {
    if (runtime === null) {
      renderNoArchiveSelected(manager);
      return;
    }
    const [
      validation,
      hierarchy,
      inspected,
    ] = await Promise.all([
      runtime.worker.client.validate(),
      runtime.worker.client.hierarchy(),
      runtime.currentIndexBytes().then(
        (bytes) =>
          runtime?.worker.client.inspect(
            bytes,
          ),
      ),
    ]);
    if (
      destroyed ||
      runtime === null ||
      inspected === undefined
    ) {
      return;
    }
    renderSelectedArchiveRuntime(
      manager,
      {
        archiveUuid:
          runtime.archiveUuid,
        validation,
        generation:
          inspected.state
            ?.currentIndexGeneration ?? 0,
        conversationCount:
          hierarchy.filter(
            (row) =>
              row.node_type ===
              "conversation",
          ).length,
      },
    );
  }

  async function ensureRuntime():
    Promise<ProductionArchiveRuntime> {
    if (runtime !== null) {
      return runtime;
    }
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
    runtime = opened;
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
  }

  selection = mountSelectionImportUi({
    manager,
    inventory,
    async onPreparedImport(source) {
      preparedSource = source;
      inventory =
        await buildProductionImportInventory(
          source.result,
        );
      selection.setInventory(
        inventory,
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
  ): readonly string[] {
    const preserved =
      reconcileConversationSelectionForInventory(
        nextInventory,
        requestedConversationIds,
      );
    inventory = nextInventory;
    selection.setInventory(
      nextInventory,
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
    running = true;
    setWorkflowBusy(manager, true);
    setTextSlots(
      manager,
      "[data-cbm-scan-state]",
      "Scanning…",
    );
    workflowStatus(manager).textContent =
      "Scanning the signed-in ChatGPT account for conversations and Projects.";
    manager.setWorkflowStage("scan");
    try {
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
      });
      const activeSettings =
        runtimeSettings ??
        settingsPanel.runtimeSettings();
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
      selection.setInventory(liveInventory);
      const count =
        liveInventory.conversations.length;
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
      running = false;
      if (!destroyed) {
        setWorkflowBusy(manager, false);
      }
    }
  }

  for (const button of actionButtons(
    manager,
    "attach-archive",
  )) {
    button.addEventListener("click", () => {
      void ensureRuntime().catch((error) => {
        const message =
          error instanceof Error
            ? error.message
            : String(error);
        workflowStatus(manager).textContent =
          `Archive attachment failed: ${message}`;
      });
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
      void refreshArchiveVisibility();
    });
  }

  for (const button of actionButtons(
    manager,
    "run-selected-sync",
  )) {
    button.addEventListener("click", () => {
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
    activeSettings:
      RuntimeSettings,
    localProcessingPool:
      LocalProcessingPool,
  ): Promise<{
    readonly source:
      PreparedImportSource | null;
    readonly inventory:
      ReconciledArchiveInventory;
    readonly sourceMode:
      "live" | "prepared-fallback" | "recovery";
    readonly selectedConversationIds:
      readonly string[];
  }> {
    if (mode === "recovery") {
      return Object.freeze({
        source: null,
        inventory,
        sourceMode: "recovery" as const,
        selectedConversationIds:
          requestedConversationIds,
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
        fetchImpl:
          windowValue.fetch.bind(
            windowValue,
          ),
        localProcessingPool,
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
          currentChatConversationId(
            windowValue.location,
          );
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
          );
        return Object.freeze({
          source: liveSource,
          inventory:
            liveInventory,
          sourceMode: "live" as const,
          selectedConversationIds:
            selectedIds,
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
      const liveSource =
        await prepareProductionLiveSource({
          client,
          inventory:
            remoteInventory,
          conversationIds:
            requestedIds,
          retryPolicy:
            retryPolicyFromSettings(
              activeSettings,
            ),
        });
      return Object.freeze({
        source: liveSource,
        inventory:
          liveInventory,
        sourceMode: "live" as const,
        selectedConversationIds:
          selectedIds,
      });
    } catch (error) {
      if (
        preparedSource === null
      ) {
        throw error;
      }
      const fallbackInventory =
        await buildProductionImportInventory(
          preparedSource.result,
        );
      const fallbackRequestedIds =
        mode === "current-thread"
          ? (() => {
              const conversationId =
                currentChatConversationId(
                  windowValue.location,
                );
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
          preparedSource,
        inventory:
          fallbackInventory,
        sourceMode:
          "prepared-fallback" as const,
        selectedConversationIds:
          selectedIds,
      });
    }
  }

  async function executeMode(
    mode: ArchiveWorkflowMode,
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
    running = true;
    setWorkflowBusy(
      manager,
      true,
    );
    manager.setWorkflowStage("run");
    manager.activateTab("run");

    const id =
      runId(
        windowValue,
        mode,
      );
    const requestedConversationIds =
      selection.getProjection()
        .selectedConversationIds;
    let runStarted = false;
    let activeRuntime:
      ProductionArchiveRuntime | null =
      null;
    let forensicLogger:
      ForensicLogger | null = null;
    let forensicFinalized = false;
    let runStartedAt:
      string | null = null;
    let localProcessing:
      BundledLocalProcessingPool | null =
      null;

    renderWorkflowRunState(
      manager,
      {
        runId: id,
        mode,
        phase: "starting",
        detail:
          mode === "recovery"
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
          mode === "recovery"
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
      localProcessing =
        createBundledLocalProcessingPool(
          windowValue,
          localProcessingPoolOptionsFromSettings(
            activeSettings,
          ),
        );
      activeRuntime =
        await ensureRuntime();
      runStartedAt = now();
      const startedAt =
        runStartedAt;
      forensicLogger =
        await openForensicLogger(
          activeRuntime.filesystem,
          {
            runId: id,
            attemptId:
              "attempt-1",
            attemptReason: mode,
            startedAt:
              startedAt,
          },
        );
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

      const resolvedSource =
        await resolveLiveFirstSource(
          mode,
          id,
          requestedConversationIds,
          activeSettings,
          localProcessing.pool,
        );
      inventory =
        resolvedSource.inventory;
      const source =
        resolvedSource.source;
      const selected =
        resolvedSource
          .selectedConversationIds;
      manager.host.dataset
        .cbmRunSource =
        resolvedSource.sourceMode;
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
            source?.result.sourceRef ??
            null,
        }),
      });

      if (
        source !== null
      ) {
        const sourceProblems =
          source.result.diagnostics.filter(
            (diagnostic) =>
              diagnostic.code ===
                "LIVE_CONVERSATION_FETCH_FAILED" ||
              diagnostic.code ===
                "LIVE_CONVERSATION_DEFERRED",
          );
        if (sourceProblems.length > 0) {
          await activeRuntime.persistIndexMutation(
            id + "-source-problems",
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
        }
      }

      const engine =
        createProductionCanonicalEngine({
          runtime: activeRuntime,
          source,
          now,
          collisionDecision:
            collisionDecision.port,
          localProcessingPool:
            localProcessing.pool,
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
      let objectStartedAtMs =
        runStartedAtMs;
      let completedObjects = 0;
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
        if (
          event.phase ===
          "object-start"
        ) {
          objectStartedAtMs = nowMs;
        } else {
          settledDurationTotalMs +=
            Math.max(
              0,
              nowMs -
                objectStartedAtMs,
            );
          completedObjects =
            event.completed;
          const execution =
            event.execution;
          if (
            execution?.kind ===
            "engine-failure"
          ) {
            failedObjects += 1;
          } else if (
            execution?.kind ===
            "engine-result"
          ) {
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
          completedObjects > 0
            ? settledDurationTotalMs /
              completedObjects
            : null;
        const etaMs =
          averageMs === null
            ? null
            : Math.max(
                0,
                averageMs *
                  (event.total -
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
              event.total,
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
                event.total,
                event.ordinal + 1,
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
            selected.length,
          completed: 0,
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
                    selected,
                  sourceRef:
                    source?.result.sourceRef ??
                    null,
                  liveAcquisition:
                    LIVE_ACQUISITION_RELEASE_STATUS,
                  sourceMode:
                    resolvedSource.sourceMode,
                }),
              settingsFingerprint:
                sha256Text(
                  "production-entrypoint-settings-v2:" +
                    JSON.stringify(
                      runtimeSettings ??
                        settingsPanel.runtimeSettings(),
                    ),
                ),
            }),
      );
      runStarted = true;

      renderWorkflowRunState(
        manager,
        {
          runId: id,
          mode,
          phase: "running",
          detail:
            "Canonical T021 object execution is active through T018 comparison, T052 coordination, T006 promotion, independent verification, and the SQLite worker.",
          selected:
            selected.length,
          completed: 0,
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
      switch (mode) {
        case "full-export":
          report =
            await runFullExport(
              {
                runId: id,
                inventory,
                ...(selected.length === 0
                  ? {}
                  : {
                      selectedConversationIds:
                        selected,
                    }),
              },
              engine,
              observeWorkflowProgress,
            );
          break;
        case "incremental-sync":
          report =
            await runIncrementalSync(
              {
                runId: id,
                inventory,
                ...(selected.length === 0
                  ? {}
                  : {
                      selectedConversationIds:
                        selected,
                    }),
              },
              engine,
              observeWorkflowProgress,
            );
          break;
        case "current-thread": {
          const conversationId =
            currentChatConversationId(
              windowValue.location,
            );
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
                inventory,
                conversationId,
              },
              engine,
              observeWorkflowProgress,
            );
          break;
        }
        case "recovery": {
          const hierarchy =
            await activeRuntime.worker.client
              .hierarchy();
          const conversations =
            hierarchy
              .filter(
                (row) =>
                  row.node_type ===
                  "conversation",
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
              engine,
              observeWorkflowProgress,
            );
          break;
        }
      }

      const durableObjectProblems =
        report.objectExecutions
          .map((execution) =>
            problemInputForExecution(
              execution,
              id,
              now(),
              inventory,
            ),
          )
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
        await activeRuntime.persistIndexMutation(
          id + "-object-problems",
          async () => {
            for (
              const problem of
                durableObjectProblems
            ) {
              await activeRuntime!.worker.client
                .recordProductionProblem(
                  problem,
                );
            }
          },
        );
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

      const forensicManifest =
        await forensicLogger.finalize({
          finalizedAt:
            workflowEndedAt,
          runStatus:
            preliminaryStatus,
          importantPoints: [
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
      await activeRuntime.persistIndexMutation(
        id + "-forensic-bind",
        () =>
          activeRuntime!.worker.client
            .bindProductionRunForensicLog(
              id,
            ),
      );

      const completion =
        await finalizeProductionCompletion({
          runtime:
            activeRuntime,
          workflow: report,
          startedAt:
            startedAt,
          endedAt:
            workflowEndedAt,
          sourceFallback:
            source === null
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
        });
      const status =
        finalStatusFromCompletion(
          completion,
        );
      await activeRuntime.persistIndexMutation(
        id + "-finish",
        () =>
          activeRuntime!.worker.client
            .finishProductionRun({
              runId: id,
              endedAt:
                workflowEndedAt,
              status,
            }),
      );
      runStarted = false;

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
      workflowStatus(manager).textContent =
        `${mode} settled: committed ${String(report.summary.committed)}, unchanged ${String(report.summary.unchanged)}, rejected ${String(report.summary.rejected)}, unavailable ${String(report.summary.unavailable)}, failed ${String(report.summary.failed)}; T030 ${completion.report.headline}; semantic non-current ${String(semanticPending)}. ${completion.artifact.path}.${failureDetail}`;
      renderRunReview(manager, {
        mode,
        headline:
          completion.report.headline,
        report,
        artifactPath:
          completion.artifact.path,
        semanticPending,
        failureDetail,
        durableProblems:
          completion.problems,
      });
      manager.setWorkflowStage("review");
      manager.activateTab("review");
      await refreshArchiveVisibility();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      if (
        forensicLogger !== null &&
        !forensicFinalized
      ) {
        try {
          const failedAt =
            now();
          await forensicLogger.record({
            category: "error",
            eventType:
              "workflow.production-failed",
            occurredAt:
              failedAt,
            severity: "error",
            message,
            data: Object.freeze({
              mode,
            }),
          });
          await forensicLogger.finalize({
            finalizedAt:
              failedAt,
            runStatus: "FAILED",
            importantPoints: [
              "Production workflow failed before T030 could classify a successful terminal run.",
              message,
            ],
          });
          forensicFinalized = true;
          if (
            activeRuntime !==
            null
          ) {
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
          }
        } catch {
          // Preserve the primary workflow failure.
        }
      }
      if (
        runStarted &&
        activeRuntime !== null
      ) {
        try {
          await activeRuntime
            .persistIndexMutation(
              id + "-failed",
              () =>
                activeRuntime!.worker.client
                  .finishProductionRun({
                    runId: id,
                    endedAt: now(),
                    status: "FAILED",
                  }),
            );
        } catch {
          // The primary workflow failure remains authoritative.
        }
      }
      renderWorkflowRunState(
        manager,
        {
          runId: id,
          mode,
          phase: "failed",
          detail: message,
        },
      );
      workflowStatus(manager).textContent =
        `${mode} did not complete: ${message}`;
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
          "Backup did not complete";
        const detail =
          documentValue.createElement("p");
        detail.className =
          "projection-note";
        detail.textContent = message;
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
        item.textContent = message;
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
      localProcessing?.dispose();
      localProcessing = null;
      running = false;
      if (!destroyed) {
        setWorkflowBusy(
          manager,
          false,
        );
      }
    }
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
  manager.host.dataset.cbmWorkflowActionable =
    "true";

  const controller:
    ProductionEntrypointController =
    Object.freeze({
      version:
        PRODUCTION_ENTRYPOINT_VERSION,
      manager,
      selection,
      destroy(): void {
        if (destroyed) {
          return;
        }
        destroyed = true;
        selection.destroy();
        settingsPanel.destroy();
        collisionDecision.destroy();
        runtime?.close();
        runtime = null;
        requestScheduler.dispose();
        preparedSource = null;
        CONTROLLERS.delete(
          manager.host,
        );
        manager.destroy();
      },
    });
  CONTROLLERS.set(
    manager.host,
    controller,
  );
  return controller;
}
