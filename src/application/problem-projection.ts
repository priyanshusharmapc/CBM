import type {
  WorkflowConversationSelection,
  WorkflowObjectExecution,
} from "./archive-workflows.js";
import type {
  ReconciledArchiveInventory,
} from "../domain/archive-inventory.js";
import type {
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

export function problemInputForExecution(
  execution: WorkflowObjectExecution,
  runId: string,
  occurredAt: string,
  inventory: ReconciledArchiveInventory,
): ProblemOccurrenceInput | null {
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
        "archive-verification-failure" as const,
      severity: "ERROR" as const,
      state: "OPEN" as const,
      retryEligible: true,
      occurredAt,
      runId,
      attemptNumber: 1,
      httpStatus: null,
      errorCode:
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
      attemptNumber: 1,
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
      attemptNumber: 1,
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
    attemptNumber: 1,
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
