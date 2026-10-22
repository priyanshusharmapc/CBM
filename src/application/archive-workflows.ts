import type {
  ConversationId,
  ProjectId,
} from "../domain/identity.js";
import {
  type ReconciledArchiveInventory,
  type SupportedArchiveScanScope,
} from "../domain/archive-inventory.js";
import {
  REQUIRED_TRANSACTION_ARTIFACT_ROLES,
  type ConversationTransactionState,
  type RequiredTransactionArtifactRole,
} from "../archive/conversation-transaction.js";
import type {
  CandidateComparisonDisposition,
} from "../ingest/candidate-comparison.js";
import {
  assertSafeArchiveRelativePath,
} from "../filesystem/path-safety.js";

export const ARCHIVE_WORKFLOW_SCHEMA_VERSION = 1 as const;

export const ARCHIVE_WORKFLOW_MODES = [
  "full-export",
  "incremental-sync",
  "current-thread",
  "recovery",
] as const;

export type ArchiveWorkflowMode =
  (typeof ARCHIVE_WORKFLOW_MODES)[number];

export const CANONICAL_ARCHIVE_WORKFLOW_PIPELINE = Object.freeze([
  "selection",
  "source-ingestion",
  "source-trust",
  "candidate-comparison",
  "transaction",
  "outputs",
  "index",
  "verification",
  "reporting",
] as const);

export const CANONICAL_ARCHIVE_AUTHORITY =
  "canonical-filesystem-and-index" as const;

export interface WorkflowConversationSelection {
  readonly conversationId: ConversationId;
  readonly displayTitles: readonly string[];
  readonly scopes: readonly SupportedArchiveScanScope[];
  readonly projectIds: readonly ProjectId[];
  readonly selectionOrigin:
    | "inventory"
    | "current-thread"
    | "filesystem-recovery";
  readonly archiveRelpath: string | null;
}

export interface RecoveryConversationSelectionInput {
  readonly conversationId: string;
  readonly displayTitle: string;
  readonly scope: "general" | "project" | null;
  readonly projectId: string | null;
  readonly archiveRelpath: string;
}

export interface FullExportWorkflowRequest {
  readonly mode: "full-export";
  readonly runId: string;
  readonly inventory: ReconciledArchiveInventory;
  readonly selectedConversationIds?: readonly string[];
  readonly userSkip?: UserSkipControl;
}

export interface IncrementalSyncWorkflowRequest {
  readonly mode: "incremental-sync";
  readonly runId: string;
  readonly inventory: ReconciledArchiveInventory;
  readonly selectedConversationIds?: readonly string[];
  readonly userSkip?: UserSkipControl;
}

export interface CurrentThreadWorkflowRequest {
  readonly mode: "current-thread";
  readonly runId: string;
  readonly inventory: ReconciledArchiveInventory;
  readonly conversationId: string;
  readonly userSkip?: UserSkipControl;
}

export interface RecoveryWorkflowRequest {
  readonly mode: "recovery";
  readonly runId: string;
  readonly conversations:
    readonly RecoveryConversationSelectionInput[];
  readonly userSkip?: UserSkipControl;
}

export type ArchiveWorkflowRequest =
  | FullExportWorkflowRequest
  | IncrementalSyncWorkflowRequest
  | CurrentThreadWorkflowRequest
  | RecoveryWorkflowRequest;

export interface CanonicalArchiveObjectRules {
  readonly archiveAuthority:
    typeof CANONICAL_ARCHIVE_AUTHORITY;
  readonly inventoryOwner: "T014";
  readonly comparisonOwner: "T018";
  readonly transactionOwner: "T006";
  readonly workflowOwner: "T021";
  readonly requiredArtifactRoles:
    readonly RequiredTransactionArtifactRole[];
  readonly independentVerificationRequired: true;
  readonly modeSpecificArchiveAuthorityAllowed: false;
}

export interface CanonicalArchiveObjectRequest {
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly ordinal: number;
  readonly selection: WorkflowConversationSelection;
  readonly pipeline:
    typeof CANONICAL_ARCHIVE_WORKFLOW_PIPELINE;
  readonly rules: CanonicalArchiveObjectRules;
}

export type CanonicalArchiveObjectTerminalDisposition =
  | "COMMITTED"
  | "UNCHANGED"
  | "REJECTED"
  | "UNAVAILABLE"
  | "SKIPPED"
  | "FAILED";

export interface UserSkipControl {
  skipNext: boolean;
  inFlightId: string | null;
  orderedIds: string[];
  readonly skipped: Set<string>;
  readonly settled: Set<string>;
}

export type CanonicalArchiveOutputState =
  | "SATISFIED"
  | "PRESERVED"
  | "FAILED"
  | "NOT_APPLICABLE";

export type CanonicalArchiveIndexState =
  | "UPDATED"
  | "PRESERVED"
  | "FAILED";

export type CanonicalArchiveVerificationState =
  | "PASS"
  | "WARN"
  | "FAIL"
  | "NOT_RUN";

export interface CanonicalArchiveObjectResult {
  readonly conversationId: ConversationId;
  readonly terminalDisposition:
    CanonicalArchiveObjectTerminalDisposition;
  readonly comparisonDisposition:
    | CandidateComparisonDisposition
    | "NEW_OBJECT"
    | "NOT_APPLICABLE";
  readonly transactionState:
    ConversationTransactionState | null;
  readonly outputState: CanonicalArchiveOutputState;
  readonly indexState: CanonicalArchiveIndexState;
  readonly verificationState:
    CanonicalArchiveVerificationState;
  readonly archiveAuthority:
    typeof CANONICAL_ARCHIVE_AUTHORITY;
  readonly commitId: string | null;
  readonly evidenceIds: readonly string[];
}

export interface CanonicalArchiveObjectEnginePort {
  processConversation(
    request: CanonicalArchiveObjectRequest,
  ): Promise<CanonicalArchiveObjectResult>;
  readonly deferredRetryController?: DeferredRetryController;
}

export interface DeferredRetryController {
  readonly maxRounds: number;
  canRetry(): boolean;
  beforeRound(round: number): Promise<void>;
  /**
   * Round 6: after the configured late rounds, grant one more (bounded)
   * round when deferred work remains because of transport/network failures
   * (the browser was offline), so it is retried once connectivity returns.
   */
  grantNetworkRecoveryRound?(): boolean;
}

export interface WorkflowEngineResult {
  readonly kind: "engine-result";
  readonly selection: WorkflowConversationSelection;
  readonly result: CanonicalArchiveObjectResult;
}

export interface WorkflowEngineFailure {
  readonly kind: "engine-failure";
  readonly selection: WorkflowConversationSelection;
  readonly errorName: string;
  readonly errorCode?: string | null;
  readonly errorMessage: string;
}

export type WorkflowObjectExecution =
  | WorkflowEngineResult
  | WorkflowEngineFailure;

export type ArchiveWorkflowProgressPhase =
  | "object-start"
  | "object-settled";

export interface ArchiveWorkflowProgressEvent {
  readonly phase: ArchiveWorkflowProgressPhase;
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly ordinal: number;
  readonly total: number;
  readonly completed: number;
  readonly selection: WorkflowConversationSelection;
  readonly execution: WorkflowObjectExecution | null;
}

export type ArchiveWorkflowProgressObserver = (
  event: ArchiveWorkflowProgressEvent,
) => void;

export interface ArchiveWorkflowRunSummary {
  readonly selected: number;
  readonly engineResults: number;
  readonly engineFailures: number;
  readonly committed: number;
  readonly unchanged: number;
  readonly rejected: number;
  readonly unavailable: number;
  readonly skipped: number;
  readonly failed: number;
}

export interface ArchiveWorkflowRunReport {
  readonly schemaVersion:
    typeof ARCHIVE_WORKFLOW_SCHEMA_VERSION;
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly archiveAuthority:
    typeof CANONICAL_ARCHIVE_AUTHORITY;
  readonly pipeline:
    typeof CANONICAL_ARCHIVE_WORKFLOW_PIPELINE;
  readonly objectExecutions:
    readonly WorkflowObjectExecution[];
  readonly summary: ArchiveWorkflowRunSummary;
  readonly finalCompletionAuthority: "T030";
  readonly finalCompletionClassified: false;
}

export class ArchiveWorkflowError extends Error {
  readonly code:
    | "INVALID_RUN_ID"
    | "EMPTY_SELECTION"
    | "SELECTION_NOT_FOUND"
    | "DUPLICATE_RECOVERY_IDENTITY"
    | "INVALID_RECOVERY_CONTEXT"
    | "ENGINE_RESULT_IDENTITY_MISMATCH"
    | "ENGINE_RESULT_AUTHORITY_MISMATCH"
    | "INVALID_COMMITTED_RESULT";

  constructor(
    code: ArchiveWorkflowError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ArchiveWorkflowError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new ArchiveWorkflowError(
      "INVALID_RUN_ID",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function stableStrings(
  values: readonly string[],
): readonly string[] {
  return Object.freeze(
    Array.from(new Set(values)).sort(
      (left, right) => left.localeCompare(right),
    ),
  );
}

function stableConversationSelection(
  input: WorkflowConversationSelection,
): WorkflowConversationSelection {
  return Object.freeze({
    conversationId: input.conversationId,
    displayTitles: stableStrings(
      input.displayTitles,
    ),
    scopes: Object.freeze(
      Array.from(new Set(input.scopes)).sort(
        (left, right) => left.localeCompare(right),
      ),
    ),
    projectIds: Object.freeze(
      Array.from(new Set(input.projectIds)).sort(
        (left, right) =>
          String(left).localeCompare(String(right)),
      ),
    ),
    selectionOrigin: input.selectionOrigin,
    archiveRelpath: input.archiveRelpath,
  });
}

function inventorySelections(
  inventory: ReconciledArchiveInventory,
  selectedConversationIds:
    readonly string[] | undefined,
  origin: "inventory" | "current-thread",
): readonly WorkflowConversationSelection[] {
  const byId = new Map(
    inventory.conversations.map((record) => [
      String(record.identity.id),
      record,
    ]),
  );

  const requestedIds =
    selectedConversationIds === undefined
      ? Array.from(byId.keys())
      : Array.from(
          new Set(
            selectedConversationIds.map((value) =>
              nonEmpty(value, "conversationId"),
            ),
          ),
        );

  if (requestedIds.length === 0) {
    throw new ArchiveWorkflowError(
      "EMPTY_SELECTION",
      "workflow selection cannot be empty",
    );
  }

  const selections = requestedIds.map((id) => {
    const record = byId.get(id);
    if (record === undefined) {
      throw new ArchiveWorkflowError(
        "SELECTION_NOT_FOUND",
        "selected conversation is not present in the reconciled inventory: " +
          id,
      );
    }

    return stableConversationSelection({
      conversationId: record.identity.id,
      displayTitles: record.displayTitles,
      scopes: record.scopes,
      projectIds: record.projectIds,
      selectionOrigin: origin,
      archiveRelpath: null,
    });
  });

  selections.sort((left, right) =>
    String(left.conversationId).localeCompare(
      String(right.conversationId),
    ),
  );

  return Object.freeze(selections);
}

function recoverySelections(
  conversations:
    readonly RecoveryConversationSelectionInput[],
): readonly WorkflowConversationSelection[] {
  if (conversations.length === 0) {
    throw new ArchiveWorkflowError(
      "EMPTY_SELECTION",
      "recovery selection cannot be empty",
    );
  }

  const byId = new Map<
    string,
    WorkflowConversationSelection
  >();

  for (const input of conversations) {
    const id = nonEmpty(
      input.conversationId,
      "conversationId",
    );
    const title = input.displayTitle.trim();
    if (title.length === 0) {
      throw new ArchiveWorkflowError(
        "INVALID_RECOVERY_CONTEXT",
        "recovery displayTitle must be non-empty",
      );
    }

    assertSafeArchiveRelativePath(
      input.archiveRelpath,
    );

    if (
      input.scope === "project" &&
      (input.projectId === null ||
        input.projectId.trim().length === 0)
    ) {
      throw new ArchiveWorkflowError(
        "INVALID_RECOVERY_CONTEXT",
        "project recovery context requires projectId",
      );
    }

    if (
      input.scope === "general" &&
      input.projectId !== null
    ) {
      throw new ArchiveWorkflowError(
        "INVALID_RECOVERY_CONTEXT",
        "general recovery context cannot claim projectId",
      );
    }

    const projectIds =
      input.projectId === null
        ? []
        : [input.projectId as ProjectId];
    const scopes =
      input.scope === null
        ? []
        : [
            (input.scope === "general"
              ? "general"
              : "projects") as SupportedArchiveScanScope,
          ];

    const selection = stableConversationSelection({
      conversationId: id as ConversationId,
      displayTitles: [title],
      scopes,
      projectIds,
      selectionOrigin: "filesystem-recovery",
      archiveRelpath: input.archiveRelpath,
    });

    const existing = byId.get(id);
    if (existing !== undefined) {
      const same =
        JSON.stringify(existing) ===
        JSON.stringify(selection);
      if (!same) {
        throw new ArchiveWorkflowError(
          "DUPLICATE_RECOVERY_IDENTITY",
          "recovery contains conflicting context for canonical conversation " +
            id,
        );
      }
      continue;
    }

    byId.set(id, selection);
  }

  return Object.freeze(
    Array.from(byId.values()).sort(
      (left, right) =>
        String(left.conversationId).localeCompare(
          String(right.conversationId),
        ),
    ),
  );
}

export function resolveArchiveWorkflowSelection(
  request: ArchiveWorkflowRequest,
): readonly WorkflowConversationSelection[] {
  switch (request.mode) {
    case "full-export":
    case "incremental-sync":
      return inventorySelections(
        request.inventory,
        request.selectedConversationIds,
        "inventory",
      );
    case "current-thread":
      return inventorySelections(
        request.inventory,
        [request.conversationId],
        "current-thread",
      );
    case "recovery":
      return recoverySelections(
        request.conversations,
      );
  }
}

export const CANONICAL_ARCHIVE_OBJECT_RULES:
  CanonicalArchiveObjectRules = Object.freeze({
    archiveAuthority:
      CANONICAL_ARCHIVE_AUTHORITY,
    inventoryOwner: "T014",
    comparisonOwner: "T018",
    transactionOwner: "T006",
    workflowOwner: "T021",
    requiredArtifactRoles:
      REQUIRED_TRANSACTION_ARTIFACT_ROLES,
    independentVerificationRequired: true,
    modeSpecificArchiveAuthorityAllowed: false,
  });

function validateEngineResult(
  selection: WorkflowConversationSelection,
  result: CanonicalArchiveObjectResult,
): void {
  if (
    result.conversationId !==
    selection.conversationId
  ) {
    throw new ArchiveWorkflowError(
      "ENGINE_RESULT_IDENTITY_MISMATCH",
      "canonical object engine returned a different conversation identity",
    );
  }

  if (
    result.archiveAuthority !==
    CANONICAL_ARCHIVE_AUTHORITY
  ) {
    throw new ArchiveWorkflowError(
      "ENGINE_RESULT_AUTHORITY_MISMATCH",
      "canonical object engine attempted to return a mode-specific or foreign archive authority",
    );
  }

  if (
    result.terminalDisposition === "COMMITTED" &&
    (result.transactionState !== "COMMITTED" ||
      result.outputState !== "SATISFIED" ||
      result.indexState !== "UPDATED" ||
      result.verificationState !== "PASS")
  ) {
    throw new ArchiveWorkflowError(
      "INVALID_COMMITTED_RESULT",
      "COMMITTED requires committed transaction, satisfied outputs, updated index, and passing verification",
    );
  }
}

function failureFrom(
  selection: WorkflowConversationSelection,
  error: unknown,
): WorkflowEngineFailure {
  if (error instanceof Error) {
    const errorCode =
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
        : null;
    return Object.freeze({
      kind: "engine-failure",
      selection,
      errorName: error.name,
      errorCode,
      errorMessage: error.message,
    });
  }

  return Object.freeze({
    kind: "engine-failure",
    selection,
    errorName: "UnknownError",
    errorCode: null,
    errorMessage: String(error),
  });
}

function isDeferredLiveFailure(
  execution: WorkflowObjectExecution,
): execution is WorkflowEngineFailure {
  return (
    execution.kind === "engine-failure" &&
    execution.errorCode ===
      "LIVE_CONVERSATION_DEFERRED"
  );
}

function summarize(
  executions: readonly WorkflowObjectExecution[],
): ArchiveWorkflowRunSummary {
  let engineResults = 0;
  let engineFailures = 0;
  let committed = 0;
  let unchanged = 0;
  let rejected = 0;
  let unavailable = 0;
  let skipped = 0;
  let failed = 0;

  for (const execution of executions) {
    if (execution.kind === "engine-failure") {
      engineFailures += 1;
      failed += 1;
      continue;
    }

    engineResults += 1;
    switch (
      execution.result.terminalDisposition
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
      case "SKIPPED":
        skipped += 1;
        break;
      case "FAILED":
        failed += 1;
        break;
    }
  }

  return Object.freeze({
    selected: executions.length,
    engineResults,
    engineFailures,
    committed,
    unchanged,
    rejected,
    unavailable,
    skipped,
    failed,
  });
}

function userSkippedResult(
  selection: WorkflowConversationSelection,
): CanonicalArchiveObjectResult {
  return Object.freeze({
    conversationId: selection.conversationId,
    terminalDisposition: "SKIPPED",
    comparisonDisposition: "NOT_APPLICABLE",
    transactionState: null,
    outputState: "NOT_APPLICABLE",
    indexState: "PRESERVED",
    verificationState: "NOT_RUN",
    archiveAuthority: CANONICAL_ARCHIVE_AUTHORITY,
    commitId: null,
    evidenceIds: Object.freeze([]),
  });
}

export async function executeArchiveWorkflow(
  request: ArchiveWorkflowRequest,
  engine: CanonicalArchiveObjectEnginePort,
  onProgress?: ArchiveWorkflowProgressObserver,
): Promise<ArchiveWorkflowRunReport> {
  const runId = nonEmpty(
    request.runId,
    "runId",
  );
  const selections =
    resolveArchiveWorkflowSelection(request);
  const executions: WorkflowObjectExecution[] = [];

  for (
    let ordinal = 0;
    ordinal < selections.length;
    ordinal += 1
  ) {
    const selection = selections[ordinal]!;
    const userSkip =
      "userSkip" in request
        ? request.userSkip
        : undefined;
    const conversationKey = String(
      selection.conversationId,
    );
    if (userSkip !== undefined) {
      userSkip.inFlightId = conversationKey;
    }
    if (userSkip?.skipNext === true) {
      userSkip.skipNext = false;
      userSkip.skipped.add(conversationKey);
    }
    if (userSkip?.skipped.has(conversationKey)) {
      if (userSkip !== undefined) {
        userSkip.inFlightId = null;
      }
      const execution = Object.freeze({
        kind: "engine-result" as const,
        selection,
        result: userSkippedResult(selection),
      });
      executions.push(execution);
      onProgress?.(Object.freeze({
        phase: "object-settled",
        runId,
        mode: request.mode,
        ordinal,
        total: selections.length,
        completed: executions.length,
        selection,
        execution,
      }));
      continue;
    }
    onProgress?.(Object.freeze({
      phase: "object-start",
      runId,
      mode: request.mode,
      ordinal,
      total: selections.length,
      completed: executions.length,
      selection,
      execution: null,
    }));
    try {
      const result =
        await engine.processConversation({
          runId,
          mode: request.mode,
          ordinal,
          selection,
          pipeline:
            CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
          rules: CANONICAL_ARCHIVE_OBJECT_RULES,
        });
      validateEngineResult(
        selection,
        result,
      );
      const execution = Object.freeze({
        kind: "engine-result" as const,
        selection,
        result,
      });
      executions.push(execution);
      onProgress?.(Object.freeze({
        phase: "object-settled",
        runId,
        mode: request.mode,
        ordinal,
        total: selections.length,
        completed: executions.length,
        selection,
        execution,
      }));
    } catch (error) {
      const execution =
        failureFrom(selection, error);
      executions.push(execution);
      onProgress?.(Object.freeze({
        phase: "object-settled",
        runId,
        mode: request.mode,
        ordinal,
        total: selections.length,
        completed: executions.length,
        selection,
        execution,
      }));
    } finally {
      if (userSkip !== undefined) {
        userSkip.inFlightId = null;
      }
    }
  }

  // Progressive live acquisition deliberately completes the initial pass
  // before late retries. Deferred live-source failures are retried in
  // run-level rounds, so each eligible conversation receives at most one
  // late attempt per round and unrelated conversations are never starved.
  const deferredRetryController =
    engine.deferredRetryController;
  const lateRetryRounds =
    deferredRetryController?.maxRounds ?? 1;
  for (
    let round = 1;
    ;
    round += 1
  ) {
    if (
      deferredRetryController !== undefined &&
      !deferredRetryController.canRetry()
    ) {
      break;
    }
    const deferredIndices = executions
      .map((execution, index) =>
        execution !== undefined &&
        isDeferredLiveFailure(execution)
          ? index
          : null,
      )
      .filter(
        (index): index is number =>
          index !== null,
      );
    if (deferredIndices.length === 0) {
      break;
    }
    if (
      round > lateRetryRounds &&
      deferredRetryController?.grantNetworkRecoveryRound?.() !== true
    ) {
      break;
    }
    if (deferredRetryController !== undefined) {
      await deferredRetryController.beforeRound(
        round,
      );
    }
    for (const index of deferredIndices) {
      if (
        deferredRetryController !== undefined &&
        !deferredRetryController.canRetry()
      ) {
        break;
      }
      const prior = executions[index];
      if (
        prior === undefined ||
        !isDeferredLiveFailure(prior)
      ) {
        continue;
      }
      const selection = prior.selection;
      onProgress?.(Object.freeze({
        phase: "object-start",
        runId,
        mode: request.mode,
        ordinal: index,
        total: selections.length,
        completed: executions.length,
        selection,
        execution: prior,
      }));
      try {
        const result =
          await engine.processConversation({
            runId,
            mode: request.mode,
            ordinal: index,
            selection,
            pipeline:
              CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
            rules: CANONICAL_ARCHIVE_OBJECT_RULES,
          });
        validateEngineResult(selection, result);
        const execution = Object.freeze({
          kind: "engine-result" as const,
          selection,
          result,
        });
        executions[index] = execution;
        onProgress?.(Object.freeze({
          phase: "object-settled",
          runId,
          mode: request.mode,
          ordinal: index,
          total: selections.length,
          completed: executions.length,
          selection,
          execution,
        }));
      } catch (error) {
        const execution = failureFrom(selection, error);
        executions[index] = execution;
        onProgress?.(Object.freeze({
          phase: "object-settled",
          runId,
          mode: request.mode,
          ordinal: index,
          total: selections.length,
          completed: executions.length,
          selection,
          execution,
        }));
      }
    }
  }

  const frozenExecutions =
    Object.freeze([...executions]);

  return Object.freeze({
    schemaVersion:
      ARCHIVE_WORKFLOW_SCHEMA_VERSION,
    runId,
    mode: request.mode,
    archiveAuthority:
      CANONICAL_ARCHIVE_AUTHORITY,
    pipeline:
      CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
    objectExecutions: frozenExecutions,
    summary: summarize(frozenExecutions),
    finalCompletionAuthority: "T030",
    finalCompletionClassified: false,
  });
}

export function runFullExport(
  input: Omit<
    FullExportWorkflowRequest,
    "mode"
  >,
  engine: CanonicalArchiveObjectEnginePort,
  onProgress?: ArchiveWorkflowProgressObserver,
): Promise<ArchiveWorkflowRunReport> {
  return executeArchiveWorkflow(
    {
      ...input,
      mode: "full-export",
    },
    engine,
    onProgress,
  );
}

export function runIncrementalSync(
  input: Omit<
    IncrementalSyncWorkflowRequest,
    "mode"
  >,
  engine: CanonicalArchiveObjectEnginePort,
  onProgress?: ArchiveWorkflowProgressObserver,
): Promise<ArchiveWorkflowRunReport> {
  return executeArchiveWorkflow(
    {
      ...input,
      mode: "incremental-sync",
    },
    engine,
    onProgress,
  );
}

export function runCurrentThread(
  input: Omit<
    CurrentThreadWorkflowRequest,
    "mode"
  >,
  engine: CanonicalArchiveObjectEnginePort,
  onProgress?: ArchiveWorkflowProgressObserver,
): Promise<ArchiveWorkflowRunReport> {
  return executeArchiveWorkflow(
    {
      ...input,
      mode: "current-thread",
    },
    engine,
    onProgress,
  );
}

export function runRecovery(
  input: Omit<
    RecoveryWorkflowRequest,
    "mode"
  >,
  engine: CanonicalArchiveObjectEnginePort,
  onProgress?: ArchiveWorkflowProgressObserver,
): Promise<ArchiveWorkflowRunReport> {
  return executeArchiveWorkflow(
    {
      ...input,
      mode: "recovery",
    },
    engine,
    onProgress,
  );
}
