import { readFileSync } from "node:fs";

import { ARCHIVE_INDEX_SCHEMA_VERSION } from "../../src/index/schema.js";
import { describe, expect, it } from "vitest";

import {
  CompletionEvaluatorError,
  evaluateCompletion,
  persistExecutionReport,
  readExecutionReport,
  type CompletionEvaluationInput,
  type ContentState,
  type ObservedObjectState,
} from "../../src/application/completion-evaluator.js";
import { REQUIRED_TRANSACTION_ARTIFACT_ROLES } from "../../src/archive/conversation-transaction.js";
import type {
  ArchiveIndexState,
  ArchiveIndexValidation,
} from "../../src/index/archive-index.js";
import type { ProblemRecord } from "../../src/index/problem-registry.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
} from "../../src/logging/forensic-logger.js";
import { CORE_SOURCE_OUTPUT_VERIFIER_VERSION } from "../../src/verify/core-source-output-verifier.js";
import type { CoreVerificationResult } from "../../src/verify/core-source-output-verifier.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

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
      schemaVersion: ARCHIVE_INDEX_SCHEMA_VERSION,
      archiveStateCount: 1,
    },
    state: {
      archiveUuid: "archive-1",
      schemaVersion: ARCHIVE_INDEX_SCHEMA_VERSION,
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
    ...overrides,
  };
}

function mixedRequiredOutputInput(
  order: readonly [string, string],
  missingId: string,
): CompletionEvaluationInput {
  const ids = ["conv-1", "conv-2"] as const;
  return baseInput({
    scope: {
      description: "two selected conversations with mixed required outputs",
      conversationIds: [...ids],
      attachmentIds: [],
      projectSourceIds: [],
    },
    selectedObjects: order.map((objectId) => ({
      objectId,
      kind: "conversation" as const,
      observedState: "complete" as const,
    })),
    sourceContent: ids.map((objectId) => ({
      objectId,
      sourceCompleteness: "COMPLETE" as const,
      trustClass: "structured-complete" as const,
      contentState: "complete" as const,
      rendererSucceeded: true,
    })),
    outputs: order.flatMap((objectId) =>
      REQUIRED_TRANSACTION_ARTIFACT_ROLES.map((role) => ({
        objectId,
        role,
        presence: objectId === missingId
          ? "missing" as const
          : "present" as const,
        producerSucceeded: objectId !== missingId,
      })),
    ),
    verifiers: ids.map((objectId) => ({
      objectId,
      core: passingCore(),
      producerVerificationStatus: "verified",
    })),
    markdownFidelityEvidence: ids.map((objectId) => ({
      objectId,
      evidence: {
        verifier: "T039" as const,
        independentOfProducer: true as const,
        disposition: "pass" as const,
        failCount: 0,
        warnCount: 0,
        cleanFidelityAllowed: true,
      },
    })),
    docxPackageEvidence: ids.map((objectId) => ({
      objectId,
      evidence: {
        verifier: "T040" as const,
        independentOfProducer: true as const,
        disposition: "pass" as const,
        failCount: 0,
        warnCount: 0,
        cleanFidelityAllowed: true,
      },
    })),
    transactions: ids.map((objectId) => ({
      objectId,
      state: "COMMITTED" as const,
    })),
    accounting: {
      newCount: 2,
      changedCount: 0,
      unchangedCount: 0,
      repairCount: 0,
      rejectedCount: 0,
      acceptedIncrementCount: 0,
    },
  });
}

describe("T030 completion evaluator", () => {
  it("keeps axes separate and requires T039 and T040 success for clean completion", () => {
    const report = evaluateCompletion(baseInput());

    expect(report.authority).toBe("T030");
    expect(report.cleanComplete).toBe(true);
    expect(report.headline).toBe("clean-complete");
    expect(report.producerSuccessIsVerifierSuccess).toBe(false);
    expect(report.markdownFidelityVerified).toBe(true);
    expect(report.docxPackageVerified).toBe(true);
    expect(report.markdownParserVerifierImplemented).toBe(true);
    expect(report.docxPackageVerifierImplemented).toBe(true);
    expect(report.workflowCanDeclareFinalCompletion).toBe(false);
    expect(report.axes.sourceContent).toEqual({
      sourceState: "complete",
      contentState: "complete",
      rendererCanUpgradeSource: false,
      blocksCleanComplete: false,
    });
    expect(report.axes.asset.state).toBe("not-applicable");
    expect(report.axes.output).toMatchObject({
      presence: "present",
      markdownFidelity: "pass",
      docxPackageVerification: "pass",
      claimsMarkdownFidelity: true,
      claimsDocxPackageVerification: true,
      blocksCleanComplete: false,
    });
    expect(report.axes.verifier).toMatchObject({
      coreOwner: "T038",
      markdownParserOwner: "T039",
      docxPackageOwner: "T040",
      successClaimedForMarkdownParser: true,
      successClaimedForDocxPackage: true,
      producerSuccessIgnored: true,
      blocksCleanComplete: false,
    });
    expect(report.axes.logger.owner).toBe("T028");
    expect(report.axes.problem.owner).toBe("T020");
    expect(report.axes.transaction.owner).toBe("T006");
    expect(report.axes.index.owner).toBe("T011");
    expect(report.forensicLogLocator.executionReportPath).toBe(
      "_logs/run-t030/execution-report.json",
    );
    expect(report.accounting).toMatchObject({
      newCount: 0,
      changedCount: 1,
      acceptedIncrementCount: 1,
      unchangedCount: 0,
      repairCount: 0,
      rejectedCount: 0,
    });
    const kinds = new Set(
      report.terminalPartition.objects.map((entry) => entry.kind),
    );
    expect(kinds).toEqual(new Set([
      "conversation",
      "required-output",
      "verification-requirement",
    ]));
    expect(
      report.terminalPartition.objects.every(
        (entry) => entry.terminalClass === "complete",
      ),
    ).toBe(true);
  });

  it("allows a clean unchanged conversation with no current T006 transaction", () => {
    const report = evaluateCompletion(
      baseInput({
        transactions: [
          {
            objectId: "conv-1",
            state: "NOT_APPLICABLE",
          },
        ],
        accounting: {
          newCount: 0,
          changedCount: 0,
          unchangedCount: 1,
          repairCount: 0,
          rejectedCount: 0,
          acceptedIncrementCount: 0,
        },
      }),
    );

    expect(report.cleanComplete).toBe(true);
    expect(report.headline).toBe("clean-complete");
    expect(
      report.blockingReasons,
    ).not.toContain("transaction-missing");
    expect(
      report.axes.transaction,
    ).toEqual({
      owner: "T006",
      blocksCleanComplete: false,
    });
  });

  it("surfaces exact completion-evidence failures as durable blocking reasons", () => {
    const report = evaluateCompletion(baseInput({
      filesystem: {
        healthy: false,
        issueCount: 1,
      },
      completionEvidenceIssues: [
        "verification-artifact-normalized-hash-mismatch",
      ],
    }));

    expect(report.cleanComplete).toBe(false);
    expect(report.blockingReasons).toContain(
      "completion-evidence:verification-artifact-normalized-hash-mismatch",
    );
    expect(report.axes.filesystem.blocksCleanComplete).toBe(true);
  });

  it("does not let pending, retry, partial, missing-asset, or logger-failed become clean complete", () => {
    const pending = evaluateCompletion(baseInput({
      selectedObjects: [
        { objectId: "conv-1", kind: "conversation", observedState: "pending" },
      ],
      outputs: REQUIRED_TRANSACTION_ARTIFACT_ROLES.map((role) => ({
        objectId: "conv-1",
        role,
        presence: "not-applicable" as const,
        producerSucceeded: false,
      })),
      verifiers: [
        {
          objectId: "conv-1",
          core: null,
          producerVerificationStatus: null,
        },
      ],
      transactions: [
        { objectId: "conv-1", state: "NOT_APPLICABLE" },
      ],
    }));
    expect(pending.cleanComplete).toBe(false);
    expect(pending.headline).not.toBe("clean-complete");
    expect(pending.blockingReasons).toContain("non-terminal-object");
    expect(
      pending.terminalPartition.objects.find((entry) =>
        entry.kind === "conversation",
      )?.observedState,
    ).toBe("pending");

    const retry = evaluateCompletion(baseInput({
      selectedObjects: [
        {
          objectId: "conv-1",
          kind: "conversation",
          observedState: "retry_wait",
        },
      ],
      outputs: REQUIRED_TRANSACTION_ARTIFACT_ROLES.map((role) => ({
        objectId: "conv-1",
        role,
        presence: "not-applicable" as const,
        producerSucceeded: false,
      })),
      verifiers: [
        {
          objectId: "conv-1",
          core: null,
          producerVerificationStatus: null,
        },
      ],
      transactions: [
        { objectId: "conv-1", state: "NOT_APPLICABLE" },
      ],
    }));
    expect(retry.cleanComplete).toBe(false);
    expect(retry.blockingReasons).toContain("retry-wait");

    const partial = evaluateCompletion(baseInput({
      sourceContent: [
        {
          objectId: "conv-1",
          sourceCompleteness: "PARTIAL",
          trustClass: "structured-partial",
          contentState: "complete",
          rendererSucceeded: true,
        },
      ],
      verifiers: [
        {
          objectId: "conv-1",
          core: passingCore({
            completenessPassed: true,
            cleanVerifiedCompleteAllowed: true,
          }),
          producerVerificationStatus: "verified",
        },
      ],
    }));
    expect(partial.cleanComplete).toBe(false);
    expect(partial.axes.sourceContent.sourceState).toBe("partial");
    expect(partial.axes.sourceContent.contentState).toBe("complete");
    expect(partial.axes.sourceContent.rendererCanUpgradeSource).toBe(false);
    expect(partial.axes.output.presence).toBe("present");
    expect(partial.blockingReasons).toContain("partial-source");
    expect(partial.blockingReasons).toContain("source-verifier-disagreement");
    expect(partial.blockingReasons).toContain("renderer-cannot-upgrade-source");

    const missingAsset = evaluateCompletion(baseInput({
      scope: {
        description: "content complete with a missing asset",
        conversationIds: ["conv-1"],
        attachmentIds: ["asset-1"],
        projectSourceIds: [],
      },
      selectedObjects: [
        { objectId: "conv-1", kind: "conversation", observedState: "complete" },
        { objectId: "asset-1", kind: "attachment", observedState: "complete" },
      ],
      assets: [{ objectId: "asset-1", state: "missing" }],
    }));
    expect(missingAsset.cleanComplete).toBe(false);
    expect(missingAsset.axes.sourceContent.contentState).toBe("complete");
    expect(missingAsset.axes.sourceContent.sourceState).toBe("complete");
    expect(missingAsset.axes.asset.state).toBe("missing");
    expect(missingAsset.axes.asset.blocksCleanComplete).toBe(true);
    expect(missingAsset.axes.sourceContent.blocksCleanComplete).toBe(false);
    expect(missingAsset.blockingReasons).toContain("missing-asset");
    expect(missingAsset.headline).not.toBe("clean-complete");

    const loggerFailed = evaluateCompletion(baseInput({
      logger: {
        health: "FAILED",
        state: "FAILED",
        reconciled: false,
        lossTotal: 2,
        summaryPath: forensicRunSummaryPath(RUN_ID),
        manifestPath: forensicRunManifestPath(RUN_ID),
      },
    }));
    expect(loggerFailed.cleanComplete).toBe(false);
    expect(loggerFailed.axes.logger.failed).toBe(true);
    expect(loggerFailed.axes.logger.health).toBe("FAILED");
    expect(loggerFailed.blockingReasons).toContain("logger-failed");
    expect(loggerFailed.errorBearing).toBe(true);
    expect(loggerFailed.axes.sourceContent.sourceState).toBe("complete");
  });

  it("keeps persistent HTTP 500 problems visible and error-bearing", () => {
    const report = evaluateCompletion(baseInput({
      problems: [httpProblem("OPEN")],
    }));

    expect(report.cleanComplete).toBe(false);
    expect(report.headline).toBe("partial");
    expect(report.errorBearing).toBe(true);
    expect(report.axes.problem.unresolvedHttp5xxCount).toBe(1);
    expect(report.axes.problem.http5xx[0]).toMatchObject({
      problemId: "problem-http-500",
      state: "OPEN",
      conversationId: "conv-1",
      lastHttpStatus: 500,
    });
    expect(report.blockingReasons).toContain("unresolved-http-500");
  });

  it("does not treat producer verification status as verifier success", () => {
    const report = evaluateCompletion(baseInput({
      verifiers: [
        {
          objectId: "conv-1",
          core: null,
          producerVerificationStatus: "verified",
        },
      ],
    }));

    expect(report.cleanComplete).toBe(false);
    expect(report.producerSuccessIsVerifierSuccess).toBe(false);
    expect(report.axes.verifier.producerSuccessIgnored).toBe(true);
    expect(report.axes.verifier.blocksCleanComplete).toBe(true);
    expect(report.axes.output.claimsMarkdownFidelity).toBe(true);
    expect(report.axes.output.claimsDocxPackageVerification).toBe(true);
    expect(report.blockingReasons).toContain("producer-success-not-verifier");
    expect(report.blockingReasons).toContain("verifier-not-run");
  });

  it("rejects a workflow report that already claims final completion", () => {
    expect(() =>
      evaluateCompletion(baseInput({
        workflowReport: {
          finalCompletionAuthority: "T030",
          finalCompletionClassified: true,
        } as never,
      })),
    ).toThrow(CompletionEvaluatorError);
  });

  it("persists the execution report and reads the same bytes back", async () => {
    const report = evaluateCompletion(baseInput());
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const persisted = await persistExecutionReport(filesystem, report);
    const readBack = await readExecutionReport(filesystem, RUN_ID);

    expect(persisted.path).toBe("_logs/run-t030/execution-report.json");
    expect(persisted.report.persisted).toBe(true);
    expect(readBack).toEqual(persisted.report);
    expect(readBack.cleanComplete).toBe(true);
    expect(readBack.markdownFidelityVerified).toBe(true);
    expect(persisted.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("restores the prior validated execution report after an interrupted replacement", async () => {
    const initial =
      evaluateCompletion(baseInput());
    const replacement =
      evaluateCompletion(
        baseInput({
          problems: [
            httpProblem("OPEN"),
          ],
        }),
      );
    const memory =
      new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    const first =
      await persistExecutionReport(
        filesystem,
        initial,
      );
    expect(first.report.cleanComplete).toBe(
      true,
    );

    const target =
      "_logs/run-t030/execution-report.json";
    memory.setFaults({
      partialWriteFailureFor:
        new Set([target]),
    });
    await expect(
      persistExecutionReport(
        filesystem,
        replacement,
      ),
    ).rejects.toThrow();
    memory.clearFaults();

    const recovered =
      await readExecutionReport(
        filesystem,
        RUN_ID,
      );
    expect(recovered.cleanComplete).toBe(
      true,
    );
    expect(recovered.blockingReasons).toEqual(
      [],
    );
    expect(
      memory.getFile(target + ".next"),
    ).toBeUndefined();
    expect(
      memory.getFile(target + ".prev"),
    ).toBeUndefined();
  });

  it("blocks clean completion when T039 passes but T040 evidence is missing", async () => {
    const passed = evaluateCompletion(baseInput({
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
      docxPackageEvidence: [],
    }));
    expect(passed.cleanComplete).toBe(false);
    expect(passed.authority).toBe("T030");
    expect(passed.markdownFidelityVerified).toBe(true);
    expect(passed.markdownParserVerifierImplemented).toBe(true);
    expect(passed.docxPackageVerified).toBe(false);
    expect(passed.docxPackageVerifierImplemented).toBe(true);
    expect(passed.axes.output.markdownFidelity).toBe("pass");
    expect(passed.axes.output.claimsMarkdownFidelity).toBe(true);
    expect(passed.axes.output.claimsDocxPackageVerification).toBe(false);
    expect(passed.axes.output.docxPackageVerification).toBe("incomplete");
    expect(passed.axes.verifier.markdownParserImplemented).toBe(true);
    expect(passed.axes.verifier.successClaimedForMarkdownParser).toBe(true);
    expect(passed.axes.verifier.docxPackageImplemented).toBe(true);
    expect(passed.axes.verifier.successClaimedForDocxPackage).toBe(false);
    expect(passed.blockingReasons).toContain("docx-package-incomplete");
    expect(passed.headline).toBe("partial");
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const persisted = await persistExecutionReport(filesystem, passed);
    expect((await readExecutionReport(filesystem, RUN_ID)).markdownFidelityVerified).toBe(true);
    expect(persisted.report.docxPackageVerified).toBe(false);

    const failed = evaluateCompletion(baseInput({
      markdownFidelityEvidence: [
        {
          objectId: "conv-1",
          evidence: {
            verifier: "T039",
            independentOfProducer: true,
            disposition: "fail",
            failCount: 2,
            warnCount: 0,
            cleanFidelityAllowed: false,
          },
        },
      ],
      docxPackageEvidence: [],
    }));
    expect(failed.cleanComplete).toBe(false);
    expect(failed.markdownFidelityVerified).toBe(false);
    expect(failed.axes.output.markdownFidelity).toBe("fail");
    expect(failed.axes.output.claimsMarkdownFidelity).toBe(false);
    expect(failed.axes.output.claimsDocxPackageVerification).toBe(false);
    expect(failed.axes.verifier.successClaimedForMarkdownParser).toBe(false);
    expect(failed.blockingReasons).toContain("markdown-fidelity-failed");
  });

  it("blocks clean completion when T040 passes but T039 evidence is missing", () => {
    const passed = evaluateCompletion(baseInput({
      markdownFidelityEvidence: [],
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
    }));
    expect(passed.cleanComplete).toBe(false);
    expect(passed.authority).toBe("T030");
    expect(passed.docxPackageVerified).toBe(true);
    expect(passed.docxPackageVerifierImplemented).toBe(true);
    expect(passed.markdownFidelityVerified).toBe(false);
    expect(passed.markdownParserVerifierImplemented).toBe(true);
    expect(passed.axes.output.docxPackageVerification).toBe("pass");
    expect(passed.axes.output.claimsDocxPackageVerification).toBe(true);
    expect(passed.axes.output.claimsMarkdownFidelity).toBe(false);
    expect(passed.axes.output.markdownFidelity).toBe("incomplete");
    expect(passed.axes.verifier.docxPackageImplemented).toBe(true);
    expect(passed.axes.verifier.successClaimedForDocxPackage).toBe(true);
    expect(passed.axes.verifier.markdownParserImplemented).toBe(true);
    expect(passed.axes.verifier.successClaimedForMarkdownParser).toBe(false);
    expect(passed.blockingReasons).toContain("markdown-fidelity-incomplete");
    expect(passed.headline).toBe("partial");

    const failed = evaluateCompletion(baseInput({
      docxPackageEvidence: [
        {
          objectId: "conv-1",
          evidence: {
            verifier: "T040",
            independentOfProducer: true,
            disposition: "fail",
            failCount: 1,
            warnCount: 0,
            cleanFidelityAllowed: false,
          },
        },
      ],
    }));
    expect(failed.cleanComplete).toBe(false);
    expect(failed.docxPackageVerified).toBe(false);
    expect(failed.docxPackageVerifierImplemented).toBe(true);
    expect(failed.axes.output.docxPackageVerification).toBe("fail");
    expect(failed.axes.output.claimsDocxPackageVerification).toBe(false);
    expect(failed.blockingReasons).toContain("docx-package-failed");

    const absent = evaluateCompletion(baseInput({
      markdownFidelityEvidence: [],
      docxPackageEvidence: [],
    }));
    expect(absent.markdownFidelityVerified).toBe(false);
    expect(absent.docxPackageVerified).toBe(false);
    expect(absent.markdownParserVerifierImplemented).toBe(true);
    expect(absent.docxPackageVerifierImplemented).toBe(true);
    expect(absent.axes.output.markdownFidelity).toBe("incomplete");
    expect(absent.axes.output.docxPackageVerification).toBe("incomplete");
    expect(absent.axes.output.claimsMarkdownFidelity).toBe(false);
    expect(absent.axes.output.claimsDocxPackageVerification).toBe(false);
    expect(absent.cleanComplete).toBe(false);
    expect(absent.headline).toBe("partial");
    expect(absent.blockingReasons).toContain("markdown-fidelity-incomplete");
    expect(absent.blockingReasons).toContain("docx-package-incomplete");
    expect(absent.blockingReasons).not.toContain("missing-output");
  });

  it("refuses clean-complete when accounting cannot belong to the selected set", () => {
    const report = evaluateCompletion(baseInput({
      accounting: {
        newCount: 0,
        changedCount: 0,
        unchangedCount: 0,
        repairCount: 1,
        rejectedCount: 4,
        acceptedIncrementCount: 3,
      },
    }));

    expect(report.cleanComplete).toBe(false);
    expect(report.headline).not.toBe("clean-complete");
    expect(report.blockingReasons).toContain("accounting-contradiction");
    expect(report.blockingReasons).not.toEqual([]);
  });

  it.each([
    {
      label: "accepted increment without a changed conversation",
      accounting: {
        newCount: 1,
        changedCount: 0,
        unchangedCount: 0,
        repairCount: 0,
        rejectedCount: 0,
        acceptedIncrementCount: 1,
      },
    },
    {
      label: "repair plus increment exceeding changedCount",
      accounting: {
        newCount: 0,
        changedCount: 1,
        unchangedCount: 0,
        repairCount: 1,
        rejectedCount: 0,
        acceptedIncrementCount: 1,
      },
    },
    {
      label: "partition that does not equal the selected conversations",
      accounting: {
        newCount: 0,
        changedCount: 0,
        unchangedCount: 0,
        repairCount: 0,
        rejectedCount: 4,
        acceptedIncrementCount: 0,
      },
    },
  ])("refuses clean-complete for $label", ({ accounting }) => {
    const report = evaluateCompletion(baseInput({ accounting }));

    expect(report.cleanComplete).toBe(false);
    expect(report.headline).not.toBe("clean-complete");
    expect(report.blockingReasons).toContain("accounting-contradiction");
  });

  it.each([
    ["conv-1", "conv-2"],
    ["conv-2", "conv-1"],
  ] as const)(
    "reports missing required-output presence when %s is evaluated before %s",
    (first, second) => {
      for (const missingId of [first, second]) {
        const report = evaluateCompletion(
          mixedRequiredOutputInput([first, second], missingId),
        );

        expect(report.axes.output.presence).toBe("missing");
        expect(report.axes.output.blocksCleanComplete).toBe(true);
        expect(report.blockingReasons).toContain("missing-output");
        expect(report.cleanComplete).toBe(false);
        expect(report.headline).not.toBe("clean-complete");
      }
    },
  );
});

describe("T030 completion module boundary", () => {
  it("does not import renderers or T039/T040 parsers", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/completion-evaluator.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(source).not.toMatch(/from ["'].*\/render\//);
    expect(source).not.toContain("remark");
    expect(source).not.toContain("mammoth");
    expect(source).not.toContain("docx-preview");
    expect(source).not.toContain("unified");
  });

  it("uses locale-neutral code-unit ordering in durable execution-report canonicalization", async () => {
    const report = {
      ...evaluateCompletion(baseInput()),
    } as Record<string, unknown>;
    report["ä"] = 1;
    report.z = 2;

    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    await persistExecutionReport(
      filesystem,
      report as never,
    );

    const bytes = memory.getFile(
      "_logs/run-t030/execution-report.json",
    );
    expect(bytes).toBeDefined();
    const text = new TextDecoder().decode(bytes);
    expect(text.indexOf('"z"')).toBeLessThan(
      text.indexOf('"ä"'),
    );
  });

  it("preserves reserved enumerable JSON keys in durable execution-report canonicalization", async () => {
    const report = {
      ...evaluateCompletion(baseInput()),
    };
    Object.defineProperty(
      report,
      "__proto__",
      {
        value: {
          forwardCompatibleEvidence: "kept",
        },
        enumerable: true,
        configurable: true,
        writable: true,
      },
    );

    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);

    await persistExecutionReport(
      filesystem,
      report,
    );

    const bytes = memory.getFile(
      "_logs/run-t030/execution-report.json",
    );
    expect(bytes).toBeDefined();
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain(
      '"__proto__": {',
    );
    expect(text).toContain(
      '"forwardCompatibleEvidence": "kept"',
    );
  });

});

describe("R8 workflow summary contradiction (mutation gap)", () => {
  const claim = (o: Record<string, unknown> = {}) => ({
    finalCompletionAuthority: "T030", finalCompletionClassified: false, runId: RUN_ID, mode: "full-export",
    summary: { selected: 1 }, ...o,
  }) as never;
  it("a consistent workflow report keeps clean completion", () => {
    const r = evaluateCompletion(baseInput({ workflowReport: claim() }));
    expect([r.cleanComplete, r.blockingReasons.includes("workflow-summary-contradiction")]).toEqual([true, false]);
  });
  it.each([
    ["runId", { runId: "run-other" }],
    ["mode", { mode: "incremental" }],
    ["selected", { summary: { selected: 2 } }],
  ])("a %s mismatch is a workflow-summary-contradiction", (_n, o) => {
    const r = evaluateCompletion(baseInput({ workflowReport: claim(o) }));
    expect([r.cleanComplete, r.blockingReasons.includes("workflow-summary-contradiction")]).toEqual([false, true]);
  });
});
