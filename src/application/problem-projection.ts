import type {
  WorkflowConversationSelection,
  WorkflowObjectExecution,
} from "./archive-workflows.js";
import type {
  ReconciledArchiveInventory,
} from "../domain/archive-inventory.js";
import type {
  ProblemCategory,
  ProblemConversationContext,
  ProblemOccurrenceInput,
} from "../index/problem-registry.js";

function projectDisplayName(
  inventory: ReconciledArchiveInventory,
  projectId: string,
): string | null {
  const record = inventory.projects.find(
    (candidate) =>
      String(candidate.identity.id) === projectId,
  );
  if (record === undefined) {
    return null;
  }
  for (const displayName of record.displayNames) {
    const normalized = displayName.trim();
    if (normalized.length > 0) {
      return normalized;
    }
  }
  return null;
}

export function problemContextForSelection(
  selection: WorkflowConversationSelection,
  inventory: ReconciledArchiveInventory,
): ProblemConversationContext {
  let scope: ProblemConversationContext["scope"] = null;
  let projectId: string | null = null;
  let projectName: string | null = null;

  if (
    selection.scopes.includes("projects") &&
    selection.projectIds.length === 1
  ) {
    const candidateProjectId =
      String(selection.projectIds[0]);
    const candidateProjectName =
      projectDisplayName(
        inventory,
        candidateProjectId,
      );
    if (candidateProjectName !== null) {
      scope = "project";
      projectId = candidateProjectId;
      projectName = candidateProjectName;
    }
  } else if (
    selection.scopes.includes("general") &&
    selection.projectIds.length === 0
  ) {
    scope = "general";
  }

  return Object.freeze({
    conversationId:
      String(selection.conversationId),
    conversationTitle:
      selection.displayTitles[0] ??
      String(selection.conversationId),
    scope,
    projectId,
    projectName,
    archiveRelpath:
      selection.archiveRelpath,
  });
}

function engineFailureCategory(
  execution: Extract<
    WorkflowObjectExecution,
    { readonly kind: "engine-failure" }
  >,
): ProblemCategory {
  const signal = [
    execution.errorCode ?? "",
    execution.errorName,
    execution.errorMessage,
  ]
    .join(" ")
    .toLowerCase();

  if (/attachment|asset/.test(signal)) {
    return "attachment-failure";
  }
  if (/project[-_ ]?source/.test(signal)) {
    return "project-source-failure";
  }
  if (/http[^0-9]*5[0-9]{2}|http[_ -]?5xx|5xx/.test(signal)) {
    return "conversation-http-5xx";
  }
  if (/source|required|conversation_missing|acquisition|provider|auth|fetch|network|request timeout|live client/.test(signal)) {
    return "conversation-source-failure";
  }
  if (/render|conversion|docx|markdown|output/.test(signal)) {
    return "conversion-verification-failure";
  }
  if (/integrity|hash|digest|checksum|sha[-_ ]?256|corrupt/.test(signal)) {
    return "integrity-failure";
  }
  if (/verify|verification|validator/.test(signal)) {
    return "archive-verification-failure";
  }
  if (/collision|filesystem|file system|file_system|path|transaction|promotion|lease|safe.?replace|destination|revision/.test(signal)) {
    return "filesystem-issue";
  }
  return "archive-verification-failure";
}

function canonicalAttemptNumber(
  value: number,
): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(
      "attemptNumber must be a positive safe integer",
    );
  }
  return value;
}

export function problemInputForExecution(
  execution: WorkflowObjectExecution,
  runId: string,
  occurredAt: string,
  inventory: ReconciledArchiveInventory,
  attemptNumber: number,
): ProblemOccurrenceInput | null {
  const durableAttemptNumber =
    canonicalAttemptNumber(
      attemptNumber,
    );
  const context =
    problemContextForSelection(
      execution.selection,
      inventory,
    );

  if (
    execution.kind ===
    "engine-failure"
  ) {
    return Object.freeze({
      category:
        engineFailureCategory(
          execution,
        ),
      severity: "ERROR" as const,
      state: "OPEN" as const,
      retryEligible: true,
      occurredAt,
      runId,
      attemptNumber:
        durableAttemptNumber,
      httpStatus: null,
      errorCode:
        execution.errorCode ??
        execution.errorName,
      errorMessage:
        execution.errorMessage,
      retryState:
        "eligible-after-review",
      evidenceIds:
        Object.freeze([]),
      context,
    });
  }

  const result = execution.result;
  if (
    result.terminalDisposition ===
      "COMMITTED" ||
    result.terminalDisposition ===
      "UNCHANGED"
  ) {
    return null;
  }

  if (
    result.terminalDisposition ===
    "REJECTED"
  ) {
    return Object.freeze({
      category:
        "protected-rejected-candidate" as const,
      severity: "WARNING" as const,
      state: "BLOCKED" as const,
      retryEligible: false,
      occurredAt,
      runId,
      attemptNumber:
        durableAttemptNumber,
      httpStatus: null,
      errorCode:
        "REJECTED",
      errorMessage:
        `Candidate rejected: comparison ${result.comparisonDisposition}; verification ${result.verificationState}`,
      retryState: null,
      evidenceIds:
        result.evidenceIds,
      context,
    });
  }

  if (
    result.terminalDisposition ===
    "SKIPPED"
  ) {
    return null;
  }

  if (
    result.terminalDisposition ===
    "UNAVAILABLE"
  ) {
    return Object.freeze({
      category:
        "conversation-source-failure" as const,
      severity: "WARNING" as const,
      state: "DEFERRED" as const,
      retryEligible: true,
      occurredAt,
      runId,
      attemptNumber:
        durableAttemptNumber,
      httpStatus: null,
      errorCode:
        "UNAVAILABLE",
      errorMessage:
        "Conversation was unavailable to the canonical workflow.",
      retryState:
        "deferred",
      evidenceIds:
        result.evidenceIds,
      context,
    });
  }

  const category =
    result.verificationState === "FAIL"
      ? "archive-verification-failure" as const
      : result.outputState === "FAILED"
        ? "conversion-verification-failure" as const
        : "filesystem-issue" as const;
  return Object.freeze({
    category,
    severity: "ERROR" as const,
    state: "OPEN" as const,
    retryEligible: true,
    occurredAt,
    runId,
    attemptNumber:
        durableAttemptNumber,
    httpStatus: null,
    errorCode:
      result.terminalDisposition,
    errorMessage:
      `Canonical object failed: output ${result.outputState}; index ${result.indexState}; verification ${result.verificationState}`,
    retryState:
      "eligible-after-review",
    evidenceIds:
      result.evidenceIds,
    context,
  });
}
