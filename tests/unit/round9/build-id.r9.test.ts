import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  CompletionEvaluatorError,
  evaluateCompletion,
  persistExecutionReport,
  readExecutionReport,
  type CompletionEvaluationInput,
  type ContentState,
  type ObservedObjectState,
} from "../../../src/application/completion-evaluator.js";
import { REQUIRED_TRANSACTION_ARTIFACT_ROLES } from "../../../src/archive/conversation-transaction.js";
import type {
  ArchiveIndexState,
  ArchiveIndexValidation,
} from "../../../src/index/archive-index.js";
import type { ProblemRecord } from "../../../src/index/problem-registry.js";
import { FileSystemAccessArchiveAdapter } from "../../../src/filesystem/file-system-access.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
} from "../../../src/logging/forensic-logger.js";
import { CORE_SOURCE_OUTPUT_VERIFIER_VERSION } from "../../../src/verify/core-source-output-verifier.js";
import type { CoreVerificationResult } from "../../../src/verify/core-source-output-verifier.js";
import { MemoryFileSystemAccess } from "../../helpers/memory-file-system-access.js";

const RUN_ID = "run-t030";

function passingCore(
  overrides: Partial<CoreVerificationResult> = {},
): CoreVerificationResult {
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
    ...overrides,
  };
}

function httpProblem(
  state: ProblemRecord["state"],
): ProblemRecord {
  return {
    problemId: "problem-http-500",
    category: "conversation-http-5xx",
    severity: "ERROR",
    state,
    firstSeenAt: "2026-10-04T00:00:00.000Z",
    lastSeenAt: "2026-10-04T00:01:00.000Z",
    occurrenceCount: 2,
    retryEligible: state === "RETRY_WAIT" || state === "OPEN",
    linkedRunId: RUN_ID,
    linkedConversationId: "conv-1",
    detail: {
      schemaVersion: 1,
      context: {
        conversationId: "conv-1",
        conversationTitle: "Visible title",
        scope: "general",
        projectId: null,
        projectName: null,
        archiveRelpath: "General/Visible title/",
      },
      occurrences: [],
      recoveries: [],
      runsAffected: [RUN_ID],
      cumulativeAttempts: 2,
      lastHttpStatus: 500,
      lastErrorCode: "HTTP_500",
      lastErrorMessage: "persistent server error",
      currentRetryState: state === "RETRY_WAIT" ? "retry_wait" : null,
      empiricalHypotheses: [],
    },
  };
}

function validIndex(): {
  validation: ArchiveIndexValidation;
  state: ArchiveIndexState;
} {
  return {
    validation: {
      valid: true,
      quickCheck: "ok",
      foreignKeyIssueCount: 0,
      foreignKeysEnabled: true,
      schemaVersion: 1,
      archiveStateCount: 1,
    },
    state: {
      archiveUuid: "archive-1",
      schemaVersion: 1,
      archiveContractVersion: "1.0.0",
      currentIndexGeneration: 3,
      currentIndexSha256: "abc123",
      lastCommitId: "commit-1",
      updatedAt: "2026-10-04T00:02:00.000Z",
    },
  };
}

function baseInput(
  overrides: Partial<CompletionEvaluationInput> = {},
): CompletionEvaluationInput {
  const index = validIndex();
  const observed: ObservedObjectState = "complete";
  const content: ContentState = "complete";
  return {
    runId: RUN_ID,
    mode: "full-export",
    scope: {
      description: "selected general conversation conv-1",
      conversationIds: ["conv-1"],
      attachmentIds: [],
      projectSourceIds: [],
    },
    startedAt: "2026-10-04T00:00:00.000Z",
    endedAt: "2026-10-04T00:05:00.000Z",
    selectedObjects: [
      {
        objectId: "conv-1",
        kind: "conversation",
        observedState: observed,
      },
    ],
    sourceContent: [
      {
        objectId: "conv-1",
        sourceCompleteness: "COMPLETE",
        trustClass: "structured-complete",
        contentState: content,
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
    indexValidation: index.validation,
    indexState: index.state,
    filesystem: { healthy: true, issueCount: 0 },
    catalogManifest: {
      reconciled: true,
      integrityReconciled: true,
    },
    accounting: {
      newCount: 1,
      changedCount: 0,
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
    ...overrides,
  };
}


import { PRODUCT_BUILD_ID } from "../../../src/shared/build-info.js";
describe("BUG-R9-14 execution report carries the product build id", () => {
  it("stamps productBuildId (\"dev\" outside an esbuild bundle)", () => {
    expect(PRODUCT_BUILD_ID).toBe("dev");
    const report = evaluateCompletion(baseInput());
    expect(report.productBuildId).toBe("dev");
    expect(Object.keys(report).slice(0, 4)).toEqual(["schemaVersion", "authority", "evaluatorVersion", "productBuildId"]);
  });
});

describe("BUG-R9-14 BACKUP_COMPLETE marker carries the product build id", () => {
  it("the marker literal includes productBuildId: PRODUCT_BUILD_ID", () => {
    const src = readFileSync(new URL("../../../src/application/production-completion.ts", import.meta.url), "utf8");
    expect(src).toMatch(/integrityHashLedgerSha256:\s*sha256Bytes\(\s*ledgerBytes,\s*\),\s*productBuildId:\s*PRODUCT_BUILD_ID,\s*\}\);/);
  });
});
