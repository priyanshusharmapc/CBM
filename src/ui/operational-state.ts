import type {
  ExecutionReport,
} from "../application/completion-evaluator.js";
import type {
  ForensicEvent,
} from "../logging/forensic-logger.js";
import type {
  OperationalManagerController,
} from "./operational-manager.js";

export const OPERATIONAL_STATE_PROJECTION_VERSION =
  "t043-1" as const;

export type AcquisitionPhase =
  | "idle"
  | "inventory"
  | "conversation"
  | "files"
  | "retry"
  | "cooldown"
  | "paused"
  | "complete"
  | "failed"
  | "cancelled";

export type ProcessingPhase =
  | "idle"
  | "queued"
  | "running"
  | "draining"
  | "complete"
  | "failed"
  | "cancelled";

export type ComparisonPhase =
  | "not-started"
  | "comparing"
  | "unchanged"
  | "accepted-new"
  | "accepted-changed"
  | "rejected"
  | "failed";

export type RenderingPhase =
  | "not-started"
  | "rendering"
  | "complete"
  | "failed";

export type VerificationPhase =
  | "not-started"
  | "verifying"
  | "pass"
  | "warn"
  | "fail";

export type SqlitePhase =
  | "not-started"
  | "opening"
  | "staging"
  | "promoting"
  | "valid"
  | "invalid"
  | "failed";

export type CollisionPhase =
  | "none"
  | "decision-required"
  | "resolved"
  | "failed";

export type SemanticPhase =
  | "idle"
  | "queued"
  | "running"
  | "caught-up"
  | "failed";

export type RetryPhase =
  | "none"
  | "immediate-retry"
  | "late-retry"
  | "cooldown";

export interface OperationalCountSet {
  readonly selected: number;
  readonly complete: number;
  readonly pending: number;
  readonly retryWait: number;
  readonly partial: number;
  readonly unavailable: number;
  readonly failed: number;
}

export function projectSourceCompletionCounts(
  report: Pick<ExecutionReport, "scope" | "terminalPartition">,
): OperationalCountSet {
  const states = new Map<string, string>();
  for (const item of report.terminalPartition.objects) {
    if (item.kind === "project-source") states.set(item.objectId, item.observedState);
  }
  const counts = {
    selected: report.scope.projectSourceIds.length,
    complete: 0, pending: 0, retryWait: 0, partial: 0, unavailable: 0, failed: 0,
  };
  for (const id of report.scope.projectSourceIds) {
    switch (states.get(id)) {
      case "complete": counts.complete += 1; break;
      case "pending": counts.pending += 1; break;
      case "retry-wait": counts.retryWait += 1; break;
      case "unavailable": counts.unavailable += 1; break;
      case "missing":
      case "failed": counts.failed += 1; break;
      default: counts.partial += 1;
    }
  }
  return Object.freeze(counts);
}

export interface OperationalRuntimeState {
  readonly runId: string;
  readonly acquisition: {
    readonly phase: AcquisitionPhase;
    readonly admittedRequests: number;
    readonly completedRequests: number;
    readonly activeRequests: number;
  };
  readonly processing: {
    readonly phase: ProcessingPhase;
    readonly queued: number;
    readonly active: number;
    readonly completed: number;
    readonly failed: number;
  };
  readonly buffers: {
    readonly items: number;
    readonly capacityItems: number;
    readonly bytes: number;
    readonly capacityBytes: number;
  };
  readonly attachments: OperationalCountSet;
  readonly sources: OperationalCountSet;
  readonly retry: {
    readonly phase: RetryPhase;
    readonly attempt: number;
    readonly cooldownUntil: string | null;
    readonly reason: string | null;
  };
  readonly pipeline: {
    readonly comparison: ComparisonPhase;
    readonly transaction: string;
    readonly rendering: RenderingPhase;
    readonly verification: VerificationPhase;
    readonly sqlite: SqlitePhase;
    readonly collisions: CollisionPhase;
    readonly semantic: SemanticPhase;
  };
  readonly semantics: {
    readonly queued: number;
    readonly active: number;
    readonly completed: number;
    readonly failed: number;
    readonly lagging: number;
  };
}

export interface OperationalStateCard {
  readonly key:
    | "overall"
    | "acquisition"
    | "processing"
    | "buffers"
    | "attachments"
    | "sources"
    | "problems"
    | "retry"
    | "pipeline"
    | "sqlite"
    | "collisions"
    | "semantics"
    | "completion";
  readonly label: string;
  readonly state: string;
  readonly detail: string;
}

export interface OperationalLogEntry {
  readonly sequence: number;
  readonly timestamp: string;
  readonly severity: string;
  readonly category: string;
  readonly eventType: string;
  readonly message: string;
}

export interface OperationalStateProjection {
  readonly schemaVersion: 1;
  readonly version:
    typeof OPERATIONAL_STATE_PROJECTION_VERSION;
  readonly runId: string;
  readonly cards: readonly OperationalStateCard[];
  readonly liveLog: readonly OperationalLogEntry[];
  readonly liveLogSource: "T028";
  readonly completionSource: "T030";
  readonly unexplainedGenericStateCount: 0;
}

export class OperationalStateProjectionError extends Error {
  readonly code:
    | "RUN_ID_MISMATCH"
    | "INVALID_COUNT"
    | "RUNTIME_REPORT_MISMATCH"
    | "FORENSIC_LOG_MISMATCH";

  constructor(
    code: OperationalStateProjectionError["code"],
    message: string,
  ) {
    super(message);
    this.name = "OperationalStateProjectionError";
    this.code = code;
  }
}

function assertCount(value: number, label: string): void {
  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new OperationalStateProjectionError(
      "INVALID_COUNT",
      `${label} must be a non-negative safe integer`,
    );
  }
}

function validateCountSet(
  value: OperationalCountSet,
  label: string,
): void {
  for (const [key, count] of Object.entries(value)) {
    assertCount(count, `${label}.${key}`);
  }
  const classified =
    value.complete +
    value.pending +
    value.retryWait +
    value.partial +
    value.unavailable +
    value.failed;
  if (classified !== value.selected) {
    throw new OperationalStateProjectionError(
      "RUNTIME_REPORT_MISMATCH",
      `${label} classified counts must equal selected`,
    );
  }
}

function countDetail(value: OperationalCountSet): string {
  return [
    `selected ${String(value.selected)}`,
    `complete ${String(value.complete)}`,
    `pending ${String(value.pending)}`,
    `retry ${String(value.retryWait)}`,
    `partial ${String(value.partial)}`,
    `unavailable ${String(value.unavailable)}`,
    `failed ${String(value.failed)}`,
  ].join(" · ");
}

function runtimeState(
  input: {
    readonly state: string;
    readonly detail: string;
  },
): Pick<OperationalStateCard, "state" | "detail"> {
  return Object.freeze({
    state: input.state,
    detail: input.detail,
  });
}

function validateRuntime(
  runtime: OperationalRuntimeState,
  report: ExecutionReport,
): void {
  if (runtime.runId !== report.runId) {
    throw new OperationalStateProjectionError(
      "RUN_ID_MISMATCH",
      "runtime runId must match the T030 execution report",
    );
  }

  for (const [label, value] of [
    ["acquisition.admittedRequests", runtime.acquisition.admittedRequests],
    ["acquisition.completedRequests", runtime.acquisition.completedRequests],
    ["acquisition.activeRequests", runtime.acquisition.activeRequests],
    ["processing.queued", runtime.processing.queued],
    ["processing.active", runtime.processing.active],
    ["processing.completed", runtime.processing.completed],
    ["processing.failed", runtime.processing.failed],
    ["buffers.items", runtime.buffers.items],
    ["buffers.capacityItems", runtime.buffers.capacityItems],
    ["buffers.bytes", runtime.buffers.bytes],
    ["buffers.capacityBytes", runtime.buffers.capacityBytes],
    ["retry.attempt", runtime.retry.attempt],
    ["semantics.queued", runtime.semantics.queued],
    ["semantics.active", runtime.semantics.active],
    ["semantics.completed", runtime.semantics.completed],
    ["semantics.failed", runtime.semantics.failed],
    ["semantics.lagging", runtime.semantics.lagging],
  ] as const) {
    assertCount(value, label);
  }
  validateCountSet(runtime.attachments, "attachments");
  validateCountSet(runtime.sources, "sources");

  if (
    runtime.buffers.items >
      runtime.buffers.capacityItems ||
    runtime.buffers.bytes >
      runtime.buffers.capacityBytes
  ) {
    throw new OperationalStateProjectionError(
      "RUNTIME_REPORT_MISMATCH",
      "buffer occupancy cannot exceed configured capacity",
    );
  }

  const runtimeIndexPresent =
    runtime.pipeline.sqlite !== "not-started";
  if (report.axes.index.present !== runtimeIndexPresent) {
    throw new OperationalStateProjectionError(
      "RUNTIME_REPORT_MISMATCH",
      "SQLite runtime presence does not match the T030 index axis",
    );
  }

  if (
    runtime.pipeline.sqlite === "valid" &&
    !report.axes.index.valid
  ) {
    throw new OperationalStateProjectionError(
      "RUNTIME_REPORT_MISMATCH",
      "SQLite runtime state claims valid while T030 index axis is invalid",
    );
  }

  if (
    runtime.pipeline.collisions === "resolved" &&
    report.collisions.unresolvedCollisionCount !== 0
  ) {
    throw new OperationalStateProjectionError(
      "RUNTIME_REPORT_MISMATCH",
      "collision runtime state claims resolved with unresolved T030 collisions",
    );
  }
}

function projectLog(
  runId: string,
  events: readonly ForensicEvent[],
): readonly OperationalLogEntry[] {
  const sorted = [...events].sort(
    (left, right) => left.sequence - right.sequence,
  );
  let previous = 0;
  for (const event of sorted) {
    if (event.runId !== runId) {
      throw new OperationalStateProjectionError(
        "FORENSIC_LOG_MISMATCH",
        "T028 event runId does not match operational run",
      );
    }
    if (event.sequence <= previous) {
      throw new OperationalStateProjectionError(
        "FORENSIC_LOG_MISMATCH",
        "T028 live log sequence must be strictly increasing",
      );
    }
    previous = event.sequence;
  }

  return Object.freeze(
    sorted.map((event) =>
      Object.freeze({
        sequence: event.sequence,
        timestamp: event.occurredAt,
        severity: event.severity,
        category: event.category,
        eventType: event.eventType,
        message: event.message ?? "",
      }),
    ),
  );
}

export function projectOperationalState(input: {
  readonly runtime: OperationalRuntimeState;
  readonly completion: ExecutionReport;
  readonly forensicEvents: readonly ForensicEvent[];
}): OperationalStateProjection {
  validateRuntime(input.runtime, input.completion);

  const problem = input.completion.axes.problem;
  const index = input.completion.axes.index;
  const collisions = input.completion.collisions;

  const cards: OperationalStateCard[] = [];

  const push = (
    card: OperationalStateCard,
  ): void => {
    cards.push(Object.freeze(card));
  };

  push({
    key: "overall",
    label: "Overall",
    state: input.completion.headline,
    detail:
      `mode ${input.completion.mode} · scope ${input.completion.scope.description}`,
  });

  push({
    key: "acquisition",
    label: "Acquisition",
    ...runtimeState({
      state: input.runtime.acquisition.phase,
      detail:
        `admitted ${String(input.runtime.acquisition.admittedRequests)} · active ${String(input.runtime.acquisition.activeRequests)} · completed ${String(input.runtime.acquisition.completedRequests)}`,
    }),
  });

  push({
    key: "processing",
    label: "Processing",
    state: input.runtime.processing.phase,
    detail:
      `queued ${String(input.runtime.processing.queued)} · active ${String(input.runtime.processing.active)} · completed ${String(input.runtime.processing.completed)} · failed ${String(input.runtime.processing.failed)}`,
  });

  push({
    key: "buffers",
    label: "Buffers",
    state:
      input.runtime.buffers.items === 0 &&
      input.runtime.buffers.bytes === 0
        ? "empty"
        : "occupied",
    detail:
      `${String(input.runtime.buffers.items)}/${String(input.runtime.buffers.capacityItems)} items · ${String(input.runtime.buffers.bytes)}/${String(input.runtime.buffers.capacityBytes)} bytes`,
  });

  push({
    key: "attachments",
    label: "Attachments",
    state:
      input.runtime.attachments.failed > 0
        ? "failed"
        : input.runtime.attachments.retryWait > 0
          ? "retry-wait"
          : input.runtime.attachments.pending > 0
            ? "pending"
            : input.runtime.attachments.partial > 0
              ? "partial"
              : "settled",
    detail: countDetail(input.runtime.attachments),
  });

  push({
    key: "sources",
    label: "Sources",
    state:
      input.runtime.sources.failed > 0
        ? "failed"
        : input.runtime.sources.retryWait > 0
          ? "retry-wait"
          : input.runtime.sources.pending > 0
            ? "pending"
            : input.runtime.sources.partial > 0
              ? "partial"
              : "settled",
    detail: countDetail(input.runtime.sources),
  });

  push({
    key: "problems",
    label: "Problems",
    state:
      problem.unresolvedCount === 0
        ? "none"
        : problem.errorBearing
          ? "error-bearing"
          : problem.retryWaitCount > 0
            ? "retry-wait"
            : "unresolved",
    detail:
      `unresolved ${String(problem.unresolvedCount)} · retry ${String(problem.retryWaitCount)} · HTTP 5xx ${String(problem.unresolvedHttp5xxCount)}`,
  });

  push({
    key: "retry",
    label: "Retry / cooldown",
    state: input.runtime.retry.phase,
    detail: [
      `attempt ${String(input.runtime.retry.attempt)}`,
      input.runtime.retry.cooldownUntil === null
        ? "no cooldown deadline"
        : `until ${input.runtime.retry.cooldownUntil}`,
      input.runtime.retry.reason === null
        ? "no retry reason"
        : input.runtime.retry.reason,
    ].join(" · "),
  });

  push({
    key: "pipeline",
    label: "Staging / comparison / rendering / verification",
    state: input.runtime.pipeline.verification,
    detail:
      `comparison ${input.runtime.pipeline.comparison} · transaction ${input.runtime.pipeline.transaction} · rendering ${input.runtime.pipeline.rendering} · verification ${input.runtime.pipeline.verification}`,
  });

  push({
    key: "sqlite",
    label: "SQLite / Archive Index",
    state: input.runtime.pipeline.sqlite,
    detail:
      `present ${String(index.present)} · valid ${String(index.valid)} · blocks clean complete ${String(index.blocksCleanComplete)}`,
  });

  push({
    key: "collisions",
    label: "Collisions",
    state: input.runtime.pipeline.collisions,
    detail:
      `total ${String(collisions.collisionCount ?? 0)} · unresolved ${String(collisions.unresolvedCollisionCount)} · manual ${String(collisions.manuallyResolvedCount ?? 0)} · automatic version ${String(collisions.automaticallyVersionedCount ?? 0)}`,
  });

  push({
    key: "semantics",
    label: "Semantic work",
    state: input.runtime.pipeline.semantic,
    detail:
      `queued ${String(input.runtime.semantics.queued)} · active ${String(input.runtime.semantics.active)} · completed ${String(input.runtime.semantics.completed)} · failed ${String(input.runtime.semantics.failed)} · lagging ${String(input.runtime.semantics.lagging)}`,
  });

  push({
    key: "completion",
    label: "Completion",
    state: input.completion.headline,
    detail:
      input.completion.blockingReasons.length === 0
        ? "no T030 blocking reasons"
        : input.completion.blockingReasons.join(" · "),
  });

  return Object.freeze({
    schemaVersion: 1 as const,
    version: OPERATIONAL_STATE_PROJECTION_VERSION,
    runId: input.runtime.runId,
    cards: Object.freeze(cards),
    liveLog: projectLog(
      input.runtime.runId,
      input.forensicEvents,
    ),
    liveLogSource: "T028" as const,
    completionSource: "T030" as const,
    unexplainedGenericStateCount: 0 as const,
  });
}

/** Item progress for the Run focus. A failed run never displays as 100% complete. */
export function terminalRunProgress(
  phase: string,
  selected: number,
  completed: number,
): { readonly percent: number; readonly label: string } {
  const ratio =
    selected > 0
      ? Math.min(100, Math.round((completed / selected) * 100))
      : phase === "complete" || phase === "partial" || phase === "cancelled"
        ? 100
        : 0;
  if (phase === "failed") {
    return {
      percent: Math.min(ratio, 99),
      label: "Failed",
    };
  }
  return { percent: ratio, label: `${String(ratio)}%` };
}

export function formatDurationMs(
  value: number | null | undefined,
): string {
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return "—";
  }
  const totalSeconds =
    Math.max(0, Math.round(value / 1000));
  const hours =
    Math.floor(totalSeconds / 3600);
  const minutes =
    Math.floor((totalSeconds % 3600) / 60);
  const seconds =
    totalSeconds % 60;
  if (hours > 0) {
    return `${String(hours)}h ${String(minutes)}m`;
  }
  if (minutes > 0) {
    return `${String(minutes)}m ${String(seconds)}s`;
  }
  return `${String(seconds)}s`;
}

function replaceChildren(
  element: Element,
  children: readonly Node[],
): void {
  while (element.firstChild !== null) {
    element.removeChild(element.firstChild);
  }
  for (const child of children) {
    element.appendChild(child);
  }
}

export function renderNoActiveOperationalState(
  controller: OperationalManagerController,
): void {
  const shadow = controller.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T043 requires the T042 manager ShadowRoot",
    );
  }

  const documentValue = controller.host.ownerDocument;
  const stateSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="operational-state"]',
  );
  const logSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="live-log"]',
  );
  if (stateSection === null || logSection === null) {
    throw new Error(
      "T043 operational-state/live-log slots are missing",
    );
  }

  stateSection.dataset.cbmRuntimeStatus =
    "no-active-run";
  logSection.dataset.cbmRuntimeStatus =
    "no-active-run";

  const stateHeading =
    documentValue.createElement("h2");
  stateHeading.textContent = "Operational state";
  const stateMessage =
    documentValue.createElement("p");
  stateMessage.className = "projection-note";
  stateMessage.textContent =
    "No backup run is active. Run details appear here when a backup starts. Scan progress is shown in the status line and the bar above.";
  replaceChildren(stateSection, [
    stateHeading,
    stateMessage,
  ]);

  const logHeading =
    documentValue.createElement("h2");
  logHeading.textContent = "Live forensic log";
  const logMessage =
    documentValue.createElement("p");
  logMessage.className = "projection-note";
  logMessage.textContent =
    "No backup run is active, so there is no run log to show.";
  replaceChildren(logSection, [
    logHeading,
    logMessage,
  ]);
}

/**
 * T4: while a claimed run waits for its archive lease, or Recovery prepares locally, the Run tab
 * must not claim that no run is pending and must not imply provider work is in progress.
 */
export function renderPendingRunOperationalState(
  controller: OperationalManagerController,
  phase: "lease-wait" | "recovery-preparation",
): void {
  const shadow = controller.host.shadowRoot;
  if (shadow === null) {
    return;
  }
  const documentValue = controller.host.ownerDocument;
  const stateSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="operational-state"]',
  );
  const logSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="live-log"]',
  );
  if (stateSection === null || logSection === null) {
    return;
  }
  stateSection.dataset.cbmRuntimeStatus = "pending-start";
  logSection.dataset.cbmRuntimeStatus = "pending-start";
  const stateHeading = documentValue.createElement("h2");
  stateHeading.textContent = "Operational state";
  const stateMessage = documentValue.createElement("p");
  stateMessage.className = "projection-note";
  stateMessage.textContent =
    phase === "recovery-preparation"
      ? "Recovery preparation is underway. It uses local files only and makes no ChatGPT requests. Run details appear here if Recovery continues into a run."
      : "The backup has not started yet. It is waiting for the archive run lease, and no ChatGPT request has been made.";
  replaceChildren(stateSection, [stateHeading, stateMessage]);
  const logHeading = documentValue.createElement("h2");
  logHeading.textContent = "Live forensic log";
  const logMessage = documentValue.createElement("p");
  logMessage.className = "projection-note";
  logMessage.textContent =
    phase === "recovery-preparation"
      ? "There is no run log yet: Recovery preparation is underway."
      : "There is no run log yet: the backup has not started.";
  replaceChildren(logSection, [logHeading, logMessage]);
}

const PACING_PAUSED_VALUE = "Paused";
const PACING_PAUSED_NOTE =
  "new acquisition scheduling is paused; in-flight work continues";

/**
 * U6-3: keep the visible Pacing tile and "Acquisition pause" lane row truthful
 * when Pause acquisition is toggled between full Run-state renders. Presentation
 * only; the scheduler state is read by the caller.
 */
export function applyAcquisitionPauseDisplay(
  root: ParentNode,
  paused: boolean,
): void {
  const tile = root.querySelector<HTMLElement>(
    '[data-cbm-tile="pacing"]',
  );
  if (tile !== null) {
    const value = tile.querySelector("strong");
    const note = tile.querySelector("small");
    if (value !== null) {
      value.textContent = paused
        ? PACING_PAUSED_VALUE
        : (tile.dataset.cbmLiveValue ?? "Ready");
    }
    if (note !== null) {
      note.textContent = paused
        ? PACING_PAUSED_NOTE
        : (tile.dataset.cbmLiveNote ?? "normal bounded pacing");
    }
  }
  const lane = root.querySelector<HTMLElement>(
    '[data-cbm-lane="acquisition-pause"]',
  );
  if (lane !== null) {
    lane.textContent = paused
      ? "paused — local processing continues"
      : "scheduling";
  }
}

export function renderWorkflowRunState(
  controller: OperationalManagerController,
  input: {
    readonly runId: string;
    readonly mode: string;
    readonly phase:
      | "starting"
      | "running"
      | "complete"
      | "partial"
      | "cancelled"
      | "failed";
    readonly detail: string;
    readonly selected?: number;
    readonly committed?: number;
    readonly unchanged?: number;
    readonly rejected?: number;
    readonly unavailable?: number;
    readonly failed?: number;
    readonly skipped?: number;
    /** Round 5: items stopped by the operator before or during their attempt. */
    readonly cancelled?: number;
    readonly retryWaiting?: number;
    readonly blocked?: number;
    readonly completed?: number;
    readonly currentObject?: string | null;
    readonly currentOrdinal?: number;
    readonly elapsedMs?: number;
    readonly etaMs?: number | null;
    readonly sourceMode?:
      | "live"
      | "prepared-fallback"
      | "recovery";
    readonly provider?: {
      readonly queued: number;
      readonly running: number;
      readonly succeeded: number;
      readonly failed: number;
      readonly cancelled: number;
      readonly totalAdmissions: number;
      readonly pacingDelayMs: number | null;
      readonly adaptiveSlowdownLevel: number;
      /** U6-3: new acquisition scheduling is paused (Pause acquisition). */
      readonly acquisitionPaused?: boolean;
    };
    readonly lanes?: readonly (readonly [string, string])[];
    readonly processing?: {
      readonly configuredConcurrency: number;
      readonly configuredBufferItems: number;
      readonly configuredBufferBytes: number;
      readonly bufferedItems: number;
      readonly bufferedBytes: number;
      readonly queued: number;
      readonly running: number;
      readonly succeeded: number;
      readonly failed: number;
      readonly cancelled: number;
    };
  },
): void {
  const shadow = controller.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T043 requires the T042 manager ShadowRoot",
    );
  }
  const documentValue =
    controller.host.ownerDocument;
  const stateSection =
    shadow.querySelector<HTMLElement>(
      '[data-cbm-section="operational-state"]',
    );
  const logSection =
    shadow.querySelector<HTMLElement>(
      '[data-cbm-section="live-log"]',
    );
  if (
    stateSection === null ||
    logSection === null
  ) {
    throw new Error(
      "T043 operational-state/live-log slots are missing",
    );
  }

  stateSection.dataset.cbmRuntimeStatus =
    input.phase;
  logSection.dataset.cbmRuntimeStatus =
    input.phase;

  // B1: after the run has ended, missing live telemetry is shown as ended, not as a pending placeholder.
  const isTerminalPhase =
    input.phase === "complete" ||
    input.phase === "partial" ||
    input.phase === "cancelled" ||
    input.phase === "failed";
  const runEnded = "Run ended";
  const notAttached = isTerminalPhase ? "Ended" : "Not attached";

  const heading =
    documentValue.createElement("h2");
  heading.textContent =
    input.phase === "starting"
      ? "Preparing backup"
      : input.phase === "running"
        ? "Backup in progress"
        : input.phase === "complete"
          ? "Run complete"
          : input.phase === "partial"
            ? "Run completed with attention required"
            : input.phase === "cancelled"
              ? "Run cancelled"
              : "Run failed";

  const status =
    documentValue.createElement("p");
  status.className = "projection-note";
  status.textContent =
    `${input.mode} · ${input.runId}`;

  const terminal =
    (input.committed ?? 0) +
    (input.unchanged ?? 0) +
    (input.rejected ?? 0) +
    (input.unavailable ?? 0) +
    (input.failed ?? 0);
  const selected =
    input.selected ?? 0;
  const completed =
    input.completed ?? terminal;
  const progressView = terminalRunProgress(
    input.phase,
    selected,
    completed,
  );
  const terminalPercent = progressView.percent;

  const progress =
    documentValue.createElement("div");
  progress.className = "progress-track";
  progress.setAttribute(
    "role",
    "progressbar",
  );
  progress.setAttribute(
    "aria-label",
    input.phase === "failed"
      ? "Items processed before the run failed"
      : "Backup progress",
  );
  progress.setAttribute(
    "aria-valuemin",
    "0",
  );
  progress.setAttribute(
    "aria-valuemax",
    "100",
  );
  if (selected > 0) {
    progress.setAttribute(
      "aria-valuenow",
      String(terminalPercent),
    );
  }
  const fill =
    documentValue.createElement("span");
  fill.className = "progress-fill";
  if (
    selected === 0 &&
    (input.phase === "starting" ||
      input.phase === "running")
  ) {
    fill.dataset.indeterminate = "true";
    fill.style.width = "35%";
  } else {
    fill.style.width =
      `${String(terminalPercent)}%`;
  }
  progress.append(fill);

  const focus =
    documentValue.createElement("div");
  focus.className = "run-focus";
  const focusCopy =
    documentValue.createElement("div");
  const focusEyebrow =
    documentValue.createElement("span");
  focusEyebrow.className =
    "run-focus-eyebrow";
  focusEyebrow.textContent =
    input.phase === "running"
      ? "Processing now"
      : input.phase === "starting"
        ? "Preparing"
        : "Run state";
  const focusTitle =
    documentValue.createElement("strong");
  focusTitle.textContent =
    input.currentObject?.trim().length
      ? input.currentObject
      : input.phase === "running"
        ? "Waiting for the next canonical object"
        : input.phase === "starting"
          ? "Opening the canonical execution pipeline"
          : input.phase === "failed"
            ? "Run did not finish"
            : "Canonical run settled";
  const focusDetail =
    documentValue.createElement("span");
  focusDetail.className =
    "run-focus-detail";
  focusDetail.textContent =
    input.currentOrdinal !== undefined &&
    input.selected !== undefined
      ? `Object ${String(input.currentOrdinal)} of ${String(input.selected)} · comparison → transaction → outputs → index → verification`
      : "Comparison → transaction → outputs → index → verification";
  focusCopy.append(
    focusEyebrow,
    focusTitle,
    focusDetail,
  );
  const focusPercent =
    documentValue.createElement("strong");
  focusPercent.className =
    "run-focus-percent";
  focusPercent.textContent = progressView.label;
  focus.append(
    focusCopy,
    focusPercent,
  );
  if (input.lanes !== undefined) {
    const lanes =
      documentValue.createElement("dl");
    lanes.className = "run-lanes";
    lanes.style.cssText =
      "display:grid;gap:2px 8px;margin:8px 0 0;width:100%;";
    for (const [label, value] of input.lanes) {
      const term =
        documentValue.createElement("dt");
      term.textContent = label;
      const detail =
        documentValue.createElement("dd");
      detail.textContent = value;
      if (label === "Last HTTP status") {
        detail.dataset.cbmLane = "http-status";
      } else if (label === "Retry countdown") {
        detail.dataset.cbmLane = "retry-countdown";
      } else if (label === "Run id") {
        detail.dataset.cbmLane = "run-id";
      } else if (label === "Acquisition pause") {
        detail.dataset.cbmLane = "acquisition-pause";
      } else if (label === "Attempt") {
        detail.dataset.cbmLane = "attempt";
      } else if (label === "Conversation") {
        detail.dataset.cbmLane = "conversation";
      } else if (label === "Conversation elapsed") {
        detail.dataset.cbmLane = "conversation-elapsed";
      }
      lanes.append(term, detail);
    }
    focus.append(lanes);
  }

  const kpis =
    documentValue.createElement("div");
  kpis.className = "run-kpis";
  const kpiRows: readonly [
    string,
    string,
  ][] = [
    [
      "Progress",
      input.phase === "failed" && input.selected === undefined
        ? "Not finished"
        : input.selected === undefined
          ? "Preparing"
          : `${String(completed)} / ${String(input.selected)}`,
    ],
    [
      "Elapsed",
      formatDurationMs(input.elapsedMs),
    ],
    [
      "ETA",
      input.phase === "failed"
        ? "Not finished"
        : input.phase === "complete" ||
          input.phase === "partial" ||
          input.phase === "cancelled"
        ? "Done"
        : input.etaMs === null
          ? "Calculating"
          : formatDurationMs(input.etaMs),
    ],
    [
      "Failed",
      input.failed === undefined
        ? "0"
        : String(input.failed),
    ],
    ["Skipped", String(input.skipped ?? 0)],
    ...(input.cancelled === undefined
      ? []
      : [["Cancelled / not attempted", String(input.cancelled)] as [string, string]]),
    [
      "Retry waiting",
      String(input.retryWaiting ?? 0),
    ],
    ["Blocked", String(input.blocked ?? 0)],
  ];
  for (const [label, value] of kpiRows) {
    const card =
      documentValue.createElement("div");
    card.className = "kpi";
    const strong =
      documentValue.createElement("strong");
    strong.textContent = value;
    if (label === "Elapsed") {
      strong.dataset.cbmLane = "run-elapsed";
    }
    const span =
      documentValue.createElement("span");
    span.textContent = label;
    card.append(strong, span);
    kpis.append(card);
  }

  const outcomes =
    documentValue.createElement("div");
  outcomes.className = "run-outcomes";
  const outcomeRows: readonly [
    string,
    number,
  ][] = [
    ["Committed", input.committed ?? 0],
    ["Unchanged", input.unchanged ?? 0],
    ["Rejected", input.rejected ?? 0],
    ["Unavailable", input.unavailable ?? 0],
    ["Failed", input.failed ?? 0],
    ["Skipped", input.skipped ?? 0],
    ...(input.cancelled === undefined
      ? []
      : [["Cancelled", input.cancelled] as [string, number]]),
    ["Retry waiting", input.retryWaiting ?? 0],
    ["Blocked", input.blocked ?? 0],
  ];
  for (const [label, value] of outcomeRows) {
    const chip =
      documentValue.createElement("span");
    chip.className =
      "run-outcome";
    if (
      label === "Failed" ||
      label === "Rejected" ||
      label === "Unavailable" ||
      label === "Skipped" ||
      // BUG-R8-16: an operator-cancelled item is not a success.
      label === "Cancelled" ||
      label === "Retry waiting" ||
      label === "Blocked"
    ) {
      chip.dataset.tone =
        value > 0 ? "attention" : "neutral";
    } else if (value > 0) {
      chip.dataset.tone = "good";
    }
    chip.textContent =
      `${label} ${String(value)}`;
    outcomes.append(chip);
  }

  const telemetry =
    documentValue.createElement("div");
  telemetry.className =
    "run-telemetry";
  const sourceLabel =
    input.sourceMode === "live"
      ? "Signed-in live"
      : input.sourceMode ===
          "prepared-fallback"
        ? "Prepared fallback"
        : input.sourceMode ===
            "recovery"
          ? "Local recovery"
          : isTerminalPhase
            ? "Not recorded"
            : "Resolving";
  const provider =
    input.provider;
  const pacingLiveValue =
    provider === undefined
      ? "—"
      : provider.pacingDelayMs === null
        ? "Ready"
        : formatDurationMs(
            provider.pacingDelayMs,
          );
  const pacingLiveNote =
    provider === undefined
      ? (isTerminalPhase ? runEnded : "Scheduler timing not available yet")
      : provider.adaptiveSlowdownLevel > 0
        ? `adaptive slowdown level ${String(provider.adaptiveSlowdownLevel)}`
        : "normal bounded pacing";
  const telemetryRows: readonly [
    string,
    string,
    string,
  ][] = [
    [
      "Source",
      sourceLabel,
      input.sourceMode === "live"
        ? "Current signed-in ChatGPT session"
        : input.sourceMode === "prepared-fallback"
          ? "Explicit imported source after live acquisition was unavailable"
          : input.sourceMode === "recovery"
            ? "Canonical local archive state"
            : isTerminalPhase
              ? runEnded
              : "Source acquisition has not settled yet",
    ],
    [
      "Provider lane",
      provider === undefined
        ? "—"
        : `${String(provider.running)} running · ${String(provider.queued)} queued`,
      provider === undefined
        ? (isTerminalPhase ? runEnded : "Remote request scheduler state is not available yet")
        : `single-request lane · ${String(provider.totalAdmissions)} admission(s)`,
    ],
    [
      "Requests",
      provider === undefined
        ? "—"
        : `${String(provider.succeeded)} ok · ${String(provider.failed)} failed`,
      provider === undefined
        ? (isTerminalPhase ? runEnded : "No request accounting yet")
        : `${String(provider.cancelled)} cancelled`,
    ],
    [
      "Pacing",
      provider?.acquisitionPaused === true
        ? PACING_PAUSED_VALUE
        : pacingLiveValue,
      provider?.acquisitionPaused === true
        ? PACING_PAUSED_NOTE
        : pacingLiveNote,
    ],
  ];
  for (
    const [
      label,
      value,
      description,
    ] of telemetryRows
  ) {
    const item =
      documentValue.createElement("div");
    item.className =
      "run-telemetry-item";
    if (label === "Pacing") {
      item.dataset.cbmTile = "pacing";
      item.dataset.cbmLiveValue = pacingLiveValue;
      item.dataset.cbmLiveNote = pacingLiveNote;
    }
    const span =
      documentValue.createElement("span");
    span.textContent = label;
    const strong =
      documentValue.createElement("strong");
    strong.textContent = value;
    const small =
      documentValue.createElement("small");
    small.textContent = description;
    item.append(
      span,
      strong,
      small,
    );
    telemetry.append(item);
  }

  const pipeline =
    documentValue.createElement("section");
  pipeline.className = "run-pipeline";
  const pipelineHeading =
    documentValue.createElement("div");
  pipelineHeading.className =
    "run-pipeline-heading";
  const pipelineTitle =
    documentValue.createElement("strong");
  pipelineTitle.textContent =
    "Live pipeline";
  const pipelineCaption =
    documentValue.createElement("span");
  pipelineCaption.textContent =
    "Real queue occupancy and canonical completion";
  pipelineHeading.append(
    pipelineTitle,
    pipelineCaption,
  );
  pipeline.append(pipelineHeading);

  const processing = input.processing;
  const laneRows: readonly {
    readonly label: string;
    readonly value: string;
    readonly percent: number | null;
    readonly detail: string;
  }[] = [
    {
      label: "Canonical completion",
      value:
        input.selected === undefined
          ? (isTerminalPhase ? "Not recorded" : "Preparing")
          : `${String(completed)} / ${String(input.selected)} objects`,
      percent:
        input.selected !== undefined &&
        input.selected > 0
          ? terminalPercent
          : null,
      detail:
        "Terminally accounted objects in the current run",
    },
    {
      label: "Processing buffer",
      value:
        processing === undefined
          ? notAttached
          : `${String(processing.bufferedItems)} / ${String(processing.configuredBufferItems)} items`,
      percent:
        processing === undefined
          ? null
          : Math.min(
              100,
              Math.round(
                (processing.bufferedItems /
                  processing.configuredBufferItems) *
                  100,
              ),
            ),
      detail:
        processing === undefined
          ? (isTerminalPhase ? runEnded : "Local worker telemetry is not available yet")
          : `${String(processing.queued)} queued · ${String(processing.running)} running`,
    },
    {
      label: "Buffer memory",
      value:
        processing === undefined
          ? notAttached
          : `${(processing.bufferedBytes / (1024 * 1024)).toFixed(1)} / ${(processing.configuredBufferBytes / (1024 * 1024)).toFixed(0)} MiB`,
      percent:
        processing === undefined
          ? null
          : Math.min(
              100,
              Math.round(
                (processing.bufferedBytes /
                  processing.configuredBufferBytes) *
                  100,
              ),
            ),
      detail:
        "Bounded in-memory local-processing admission",
    },
    {
      label: "Worker utilization",
      value:
        processing === undefined
          ? notAttached
          : `${String(processing.running)} / ${String(processing.configuredConcurrency)} workers`,
      percent:
        processing === undefined
          ? null
          : Math.min(
              100,
              Math.round(
                (processing.running /
                  processing.configuredConcurrency) *
                  100,
              ),
            ),
      detail:
        processing === undefined
          ? (isTerminalPhase ? runEnded : "Worker telemetry is not available yet")
          : `${String(processing.succeeded)} succeeded · ${String(processing.failed)} failed · ${String(processing.cancelled)} cancelled`,
    },
  ];

  for (const lane of laneRows) {
    const row =
      documentValue.createElement("div");
    row.className = "run-lane";
    const top =
      documentValue.createElement("div");
    top.className = "run-lane-top";
    const label =
      documentValue.createElement("strong");
    label.textContent = lane.label;
    const value =
      documentValue.createElement("span");
    value.textContent = lane.value;
    top.append(label, value);
    const bar =
      documentValue.createElement("div");
    bar.className = "run-lane-track";
    bar.setAttribute(
      "role",
      "progressbar",
    );
    bar.setAttribute(
      "aria-label",
      lane.label,
    );
    bar.setAttribute(
      "aria-valuemin",
      "0",
    );
    bar.setAttribute(
      "aria-valuemax",
      "100",
    );
    const laneFill =
      documentValue.createElement("span");
    laneFill.className =
      "run-lane-fill";
    if (lane.percent === null) {
      if (isTerminalPhase) {
        // Nothing is running: no pulsing indeterminate fill.
        laneFill.style.width = "0%";
      } else {
        laneFill.dataset.indeterminate =
          "true";
        laneFill.style.width = "30%";
      }
    } else {
      bar.setAttribute(
        "aria-valuenow",
        String(lane.percent),
      );
      laneFill.style.width =
        `${String(lane.percent)}%`;
    }
    bar.append(laneFill);
    const detail =
      documentValue.createElement("small");
    detail.textContent = lane.detail;
    row.append(top, bar, detail);
    pipeline.append(row);
  }

  const details =
    documentValue.createElement("details");
  details.className = "disclosure";
  const detailsSummary =
    documentValue.createElement("summary");
  detailsSummary.textContent =
    "Canonical engine details";
  const detailsBody =
    documentValue.createElement("div");
  detailsBody.className =
    "disclosure-body";
  const grid =
    documentValue.createElement("dl");
  grid.className = "state-grid";
  const completionState =
    input.phase === "complete"
      ? "clean candidate"
      : input.phase === "partial" ||
          input.phase === "failed"
        ? "classified"
        : "not-classified";
  const rows: readonly [
    string,
    string,
    string,
  ][] = [
    [
      "Run",
      input.phase,
      `${input.runId} · ${input.mode}`,
    ],
    [
      "Canonical engine",
      "attached",
      input.detail,
    ],
    [
      "T030 completion",
      completionState,
      input.phase === "starting" ||
        input.phase === "running"
        ? "T021 execution is active. Final clean/partial/failed completion remains owned by T030."
        : "The production completion path has settled this operational phase; Review presents the terminal run accounting.",
    ],
    ...(input.selected === undefined
      ? []
      : [[
          "Object summary",
          input.failed === 0
            ? "settled"
            : "error-bearing",
          `selected ${String(input.selected)} · committed ${String(input.committed ?? 0)} · unchanged ${String(input.unchanged ?? 0)} · rejected ${String(input.rejected ?? 0)} · unavailable ${String(input.unavailable ?? 0)} · failed ${String(input.failed ?? 0)}`,
        ] as [string, string, string]]),
  ];
  for (const [label, state, detail] of rows) {
    const item =
      documentValue.createElement("div");
    item.className = "state-item";
    const term =
      documentValue.createElement("dt");
    term.textContent = label;
    const value =
      documentValue.createElement("dd");
    const strong =
      documentValue.createElement("strong");
    strong.textContent = state;
    const span =
      documentValue.createElement("span");
    span.textContent = detail;
    value.append(strong, span);
    item.append(term, value);
    grid.append(item);
  }
  detailsBody.append(grid);
  details.append(
    detailsSummary,
    detailsBody,
  );

  replaceChildren(
    stateSection,
    [
      heading,
      status,
      focus,
      progress,
      kpis,
      outcomes,
      pipeline,
      telemetry,
      details,
    ],
  );

  const logHeading =
    documentValue.createElement("h2");
  logHeading.textContent =
    "Live forensic log";
  const logMessage =
    documentValue.createElement("p");
  logMessage.className =
    "projection-note";
  logMessage.textContent =
    "Forensic evidence is shown here only when a durable run log is attached. The Logs tab remains the dedicated diagnostics surface.";
  replaceChildren(
    logSection,
    [logHeading, logMessage],
  );
}

export function renderOperationalProjection(
  controller: OperationalManagerController,
  projection: OperationalStateProjection,
): void {
  const shadow = controller.host.shadowRoot;
  if (shadow === null) {
    throw new Error(
      "T043 requires the T042 manager ShadowRoot",
    );
  }

  const documentValue = controller.host.ownerDocument;
  const stateSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="operational-state"]',
  );
  const logSection = shadow.querySelector<HTMLElement>(
    '[data-cbm-section="live-log"]',
  );
  if (stateSection === null || logSection === null) {
    throw new Error(
      "T043 operational-state/live-log slots are missing",
    );
  }

  stateSection.dataset.cbmRuntimeStatus = "projected";
  logSection.dataset.cbmRuntimeStatus = "projected";

  const heading = documentValue.createElement("h2");
  heading.textContent = "Operational state";
  const grid = documentValue.createElement("dl");
  grid.className = "state-grid";

  for (const card of projection.cards) {
    const item = documentValue.createElement("div");
    item.className = "state-item";
    item.dataset.stateKey = card.key;

    const term = documentValue.createElement("dt");
    term.textContent = card.label;
    const value = documentValue.createElement("dd");

    const state = documentValue.createElement("strong");
    state.textContent = card.state;
    const detail = documentValue.createElement("span");
    detail.textContent = card.detail;

    value.append(state, detail);
    item.append(term, value);
    grid.append(item);
  }
  replaceChildren(stateSection, [heading, grid]);

  const logHeading = documentValue.createElement("h2");
  logHeading.textContent = "Live forensic log";
  const provenance = documentValue.createElement("p");
  provenance.className = "projection-note";
  provenance.textContent =
    `Projection of run log events for run ${projection.runId}; the completion result stays authoritative.`;

  const log = documentValue.createElement("ol");
  log.className = "live-log";
  log.setAttribute("aria-live", "off");
  log.setAttribute("aria-relevant", "additions text");

  if (projection.liveLog.length === 0) {
    const empty = documentValue.createElement("li");
    empty.textContent =
      "No durable forensic events are currently attached.";
    log.append(empty);
  } else {
    for (const event of projection.liveLog) {
      const item = documentValue.createElement("li");
      item.dataset.sequence = String(event.sequence);
      item.textContent = [
        event.timestamp,
        event.severity.toUpperCase(),
        event.category,
        event.eventType,
        event.message,
      ]
        .filter((value) => value.length > 0)
        .join(" · ");
      log.append(item);
    }
  }

  replaceChildren(logSection, [
    logHeading,
    provenance,
    log,
  ]);
}
