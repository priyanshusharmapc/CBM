import { ARCHIVE_INDEX_SCHEMA_VERSION } from "../../src/index/schema.js";
import { describe, expect, it } from "vitest";

import {
  evaluateCompletion,
  type CompletionEvaluationInput,
} from "../../src/application/completion-evaluator.js";
import { REQUIRED_TRANSACTION_ARTIFACT_ROLES } from "../../src/archive/conversation-transaction.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
  type ForensicEvent,
} from "../../src/logging/forensic-logger.js";
import {
  CORE_SOURCE_OUTPUT_VERIFIER_VERSION,
  type CoreVerificationResult,
} from "../../src/verify/core-source-output-verifier.js";
import {
  projectOperationalState,
  projectSourceCompletionCounts,
  type OperationalRuntimeState,
} from "../../src/ui/operational-state.js";

const RUN_ID = "run-t043";

describe("Project Source terminal projection", () => {
  it("shows three complete sources independently of a not-applicable attachment axis", () => {
    const input = completionInput();
    const ids = ["source-a", "source-b", "source-c"];
    const report = evaluateCompletion({
      ...input,
      scope: { ...input.scope, projectSourceIds: ids },
      selectedObjects: [...input.selectedObjects, ...ids.map((objectId) => ({
        objectId, kind: "project-source" as const, observedState: "complete" as const,
      }))],
    });
    expect(report.axes.asset.state).toBe("not-applicable");
    expect(report.cleanComplete).toBe(true);
    expect(projectSourceCompletionCounts(report)).toEqual({
      selected: 3, complete: 3, pending: 0, retryWait: 0, partial: 0, unavailable: 0, failed: 0,
    });
  });

  it("keeps an unavailable selected source visible and non-clean", () => {
    const input = completionInput();
    const ids = ["source-a", "source-b", "source-c"];
    const report = evaluateCompletion({
      ...input,
      scope: { ...input.scope, projectSourceIds: ids },
      selectedObjects: [...input.selectedObjects, ...ids.map((objectId, index) => ({
        objectId, kind: "project-source" as const,
        observedState: index === 2 ? "unavailable" as const : "complete" as const,
      }))],
    });
    expect(report.cleanComplete).toBe(false);
    expect(projectSourceCompletionCounts(report)).toMatchObject({ selected: 3, complete: 2, unavailable: 1 });
    const missing = { ...report, terminalPartition: { ...report.terminalPartition, objects: report.terminalPartition.objects.filter((item) => item.objectId !== "source-c") } };
    expect(projectSourceCompletionCounts(missing)).toMatchObject({ selected: 3, complete: 2, partial: 1 });
  });
});

function passingCore(): CoreVerificationResult {
  return {
    schemaVersion: 1,
    verifier: "T038",
    verifierVersion: CORE_SOURCE_OUTPUT_VERIFIER_VERSION,
    independentOfProducer: true,
    producerSuccessIsVerifierSuccess: false,
    markdownParserVerifierImplemented: false,
    docxPackageVerifierImplemented: false,
    completionEvaluatorImplemented: false,
    optionalOutputVerifierImplemented: false,
    disposition: "pass",
    passCount: 1,
    warnCount: 0,
    failCount: 0,
    checks: Object.freeze([
      {
        id: "source-completeness",
        disposition: "pass",
        detail: "structured-complete",
      },
    ]),
    cleanVerifiedCompleteAllowed: true,
    mandatoryFailureBlocksCleanComplete: true,
    independentVerificationPassed: true,
    completenessPassed: true,
    evidenceIds: Object.freeze(["source-completeness"]),
  };
}

function completionInput(): CompletionEvaluationInput {
  return {
    runId: RUN_ID,
    mode: "incremental-sync",
    scope: {
      description: "General + Project Alpha",
      conversationIds: ["conv-1"],
      attachmentIds: [],
      projectSourceIds: [],
    },
    startedAt: "2026-10-04T10:00:00.000Z",
    endedAt: "2026-10-04T10:05:00.000Z",
    selectedObjects: [
      {
        objectId: "conv-1",
        kind: "conversation",
        observedState: "complete",
      },
    ],
    sourceContent: [
      {
        objectId: "conv-1",
        sourceCompleteness: "COMPLETE",
        trustClass: "structured-complete",
        contentState: "complete",
        rendererSucceeded: true,
      },
    ],
    assets: [],
    outputs: REQUIRED_TRANSACTION_ARTIFACT_ROLES.map((role) => ({
      objectId: "conv-1",
      role,
      presence: "present" as const,
      producerSucceeded: true,
    })),
    verifiers: [
      {
        objectId: "conv-1",
        core: passingCore(),
        producerVerificationStatus: "verified",
      },
    ],
    markdownFidelityEvidence: [
      {
        objectId: "conv-1",
        evidence: {
          verifier: "T039",
          independentOfProducer: true,
          disposition: "pass",
          failCount: 0,
          warnCount: 0,
          cleanFidelityAllowed: true,
        },
      },
    ],
    docxPackageEvidence: [
      {
        objectId: "conv-1",
        evidence: {
          verifier: "T040",
          independentOfProducer: true,
          disposition: "pass",
          failCount: 0,
          warnCount: 0,
          cleanFidelityAllowed: true,
        },
      },
    ],
    transactions: [
      { objectId: "conv-1", state: "COMMITTED" },
    ],
    logger: {
      health: "HEALTHY",
      state: "FINALIZED",
      reconciled: true,
      lossTotal: 0,
      summaryPath: forensicRunSummaryPath(RUN_ID),
      manifestPath: forensicRunManifestPath(RUN_ID),
    },
    problems: [],
    indexValidation: {
      valid: true,
      quickCheck: "ok",
      foreignKeyIssueCount: 0,
      foreignKeysEnabled: true,
      schemaVersion: ARCHIVE_INDEX_SCHEMA_VERSION,
      archiveStateCount: 1,
    },
    indexState: {
      archiveUuid: "archive-t043",
      schemaVersion: ARCHIVE_INDEX_SCHEMA_VERSION,
      archiveContractVersion: "1.0.0",
      currentIndexGeneration: 5,
      currentIndexSha256: "abc123",
      lastCommitId: "commit-t043",
      updatedAt: "2026-10-04T10:04:00.000Z",
    },
    filesystem: {
      healthy: true,
      issueCount: 0,
    },
    catalogManifest: {
      reconciled: true,
      integrityReconciled: true,
    },
    accounting: {
      newCount: 0,
      changedCount: 1,
      unchangedCount: 0,
      repairCount: 0,
      rejectedCount: 0,
      acceptedIncrementCount: 1,
    },
    collisions: {
      collisionCount: 0,
      manuallyResolvedCount: 0,
      automaticallyVersionedCount: 0,
      exactResultingPaths: [],
      outcomes: [],
    },
    unresolvedCollisionCount: 0,
    workflowReport: null,
  };
}

function runtime(): OperationalRuntimeState {
  return {
    runId: RUN_ID,
    acquisition: {
      phase: "complete",
      admittedRequests: 4,
      completedRequests: 4,
      activeRequests: 0,
    },
    processing: {
      phase: "complete",
      queued: 0,
      active: 0,
      completed: 7,
      failed: 0,
    },
    buffers: {
      items: 0,
      capacityItems: 64,
      bytes: 0,
      capacityBytes: 16_777_216,
    },
    attachments: {
      selected: 2,
      complete: 2,
      pending: 0,
      retryWait: 0,
      partial: 0,
      unavailable: 0,
      failed: 0,
    },
    sources: {
      selected: 1,
      complete: 1,
      pending: 0,
      retryWait: 0,
      partial: 0,
      unavailable: 0,
      failed: 0,
    },
    retry: {
      phase: "none",
      attempt: 0,
      cooldownUntil: null,
      reason: null,
    },
    pipeline: {
      comparison: "accepted-changed",
      transaction: "COMMITTED",
      rendering: "complete",
      verification: "pass",
      sqlite: "valid",
      collisions: "resolved",
      semantic: "caught-up",
    },
    semantics: {
      queued: 0,
      active: 0,
      completed: 3,
      failed: 0,
      lagging: 0,
    },
  };
}

function event(
  sequence: number,
  category: ForensicEvent["category"],
  eventType: string,
): ForensicEvent {
  return {
    schemaVersion: 1,
    runId: RUN_ID,
    attemptId: "attempt-t043",
    attemptNumber: 1,
    sequence,
    category,
    eventType,
    severity: "info",
    occurredAt: `2026-10-04T10:00:0${String(sequence)}.000Z`,
    capturedAt: `2026-10-04T10:00:0${String(sequence)}.100Z`,
    persistedAt: `2026-10-04T10:00:0${String(sequence)}.200Z`,
    message: `event ${String(sequence)}`,
    data: {},
  };
}

describe("T043 operational state projection", () => {
  it("projects explicit runtime/T030 state and ordered T028 events without generic working labels", () => {
    const report = evaluateCompletion(completionInput());
    const projection = projectOperationalState({
      runtime: runtime(),
      completion: report,
      forensicEvents: [
        event(3, "verification", "verification.pass"),
        event(1, "run", "run.start"),
        event(2, "processing", "processing.complete"),
      ],
    });

    expect(projection.runId).toBe(RUN_ID);
    expect(projection.completionSource).toBe("T030");
    expect(projection.liveLogSource).toBe("T028");
    expect(projection.unexplainedGenericStateCount).toBe(0);
    expect(projection.cards).toHaveLength(13);
    expect(
      projection.cards.map((card) => card.key),
    ).toEqual([
      "overall",
      "acquisition",
      "processing",
      "buffers",
      "attachments",
      "sources",
      "problems",
      "retry",
      "pipeline",
      "sqlite",
      "collisions",
      "semantics",
      "completion",
    ]);
    expect(
      projection.cards.some(
        (card) =>
          card.state.toLowerCase() === "working" ||
          card.detail.toLowerCase().includes(" working "),
      ),
    ).toBe(false);
    expect(
      projection.cards.find((card) => card.key === "acquisition"),
    ).toMatchObject({
      state: "complete",
      detail: "admitted 4 · active 0 · completed 4",
    });
    expect(
      projection.cards.find((card) => card.key === "sqlite"),
    ).toMatchObject({
      state: "valid",
      detail: "present true · valid true · blocks clean complete false",
    });
    expect(
      projection.cards.find((card) => card.key === "completion"),
    ).toMatchObject({
      state: "clean-complete",
      detail: "no T030 blocking reasons",
    });
    expect(
      projection.liveLog.map((item) => item.sequence),
    ).toEqual([1, 2, 3]);
    expect(
      projection.liveLog.map((item) => item.category),
    ).toEqual(["run", "processing", "verification"]);
  });

  it("rejects count, index, collision, and run-id contradictions instead of displaying them", () => {
    const report = evaluateCompletion(completionInput());
    const baseRuntime = runtime();
    const invalidCounts: OperationalRuntimeState = {
      ...baseRuntime,
      attachments: {
        ...baseRuntime.attachments,
        selected: 3,
      },
    };

    expect(() =>
      projectOperationalState({
        runtime: invalidCounts,
        completion: report,
        forensicEvents: [],
      }),
    ).toThrow(/classified counts must equal selected/);

    const invalidIndex = {
      ...runtime(),
      pipeline: {
        ...runtime().pipeline,
        sqlite: "invalid" as const,
      },
    };
    expect(
      projectOperationalState({
        runtime: invalidIndex,
        completion: report,
        forensicEvents: [],
      }).cards.find((card) => card.key === "sqlite")?.state,
    ).toBe("invalid");

    expect(() =>
      projectOperationalState({
        runtime: {
          ...runtime(),
          runId: "wrong-run",
        },
        completion: report,
        forensicEvents: [],
      }),
    ).toThrow(/runId/);
  });

  it("rejects forensic events from another run", () => {
    const report = evaluateCompletion(completionInput());
    const wrong = {
      ...event(1, "run", "run.start"),
      runId: "other-run",
    };

    expect(() =>
      projectOperationalState({
        runtime: runtime(),
        completion: report,
        forensicEvents: [wrong],
      }),
    ).toThrow(/event runId/);
  });
});

import { renderWorkflowRunState } from "../../src/ui/operational-state.js";
describe("R8 operational-state gap tests", () => {
  it("rejects a negative safe-integer count with INVALID_COUNT and the exact label", () => {
    const report = evaluateCompletion(completionInput());
    const base = runtime();
    expect(() => projectOperationalState({ runtime: { ...base, retry: { ...base.retry, attempt: -1 } }, completion: report, forensicEvents: [] }))
      .toThrowError(/^retry\.attempt must be a non-negative safe integer$/);
    expect(() => projectOperationalState({ runtime: { ...base, retry: { ...base.retry, attempt: 1.5 } }, completion: report, forensicEvents: [] }))
      .toThrowError(/^retry\.attempt must be a non-negative safe integer$/);
  });
  it("renderWorkflowRunState throws the exact slot error when the sections are missing", () => {
    const controller = { host: { shadowRoot: { querySelector: () => null }, ownerDocument: {} } } as never;
    expect(() => renderWorkflowRunState(controller, { runId: "r", mode: "m", phase: "running", detail: "d" }))
      .toThrow(new Error("T043 operational-state/live-log slots are missing"));
    const onlyLog = { host: { shadowRoot: { querySelector: (sel: string) => (sel.includes("live-log") ? { dataset: {} } : null) }, ownerDocument: {} } } as never;
    expect(() => renderWorkflowRunState(onlyLog, { runId: "r", mode: "m", phase: "running", detail: "d" }))
      .toThrow(new Error("T043 operational-state/live-log slots are missing"));
  });
});
