import {
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { performance } from "node:perf_hooks";
import process from "node:process";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  evaluateCompletion,
  type CompletionEvaluationInput,
} from "../../src/application/completion-evaluator.js";
import {
  archiveAbsolutePathLength,
  planArchiveLayout,
  type ArchivePathBudget,
} from "../../src/archive/path-planner.js";
import {
  markConversationTransactionVerified,
  prepareConversationTransaction,
  readConversationTransactionManifest,
  recoverConversationTransaction,
  stageConversationTransactionArtifacts,
  type ConversationTransactionPreparation,
  type ConversationTransactionPreparationGuard,
  type ConversationTransactionPromotionGuard,
  REQUIRED_TRANSACTION_ARTIFACT_ROLES,
} from "../../src/archive/conversation-transaction.js";
import {
  conversationIdentity,
  projectIdentity,
  projectSourceIdentity,
} from "../../src/domain/identity.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  assessRecoverySource,
  recoveryAdmission,
} from "../../src/ingest/source-trust.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
} from "../../src/logging/forensic-logger.js";
import {
  isRetryableHttpFailure,
} from "../../src/scheduler/retry-policy.js";
import {
  sanitizeUrlCredentials,
} from "../../src/security/privacy-redaction.js";
import {
  CORE_SOURCE_OUTPUT_VERIFIER_VERSION,
  type CoreVerificationResult,
} from "../../src/verify/core-source-output-verifier.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";
import {
  FaultInjectedArchiveFileSystem,
} from "./harness/fault-injected-filesystem.js";
import {
  SUITE_A_HTTP_FAULT_FIXTURES,
  SUITE_A_NON_HTTP_FAULTS,
  SyntheticApiConnectionError,
  SyntheticChatGptApi,
} from "./harness/synthetic-api.js";
import {
  SUITE_A_SCALE_TIERS,
  corpusFingerprint,
  generateSuiteACorpus,
} from "./harness/corpus.js";
import {
  EXPECTED_MASTER_REGRESSION_COUNT,
  MASTER_REGRESSION_ANCHORS,
} from "./master-regressions.js";

const RUN_ID = "run-t047";
const SCALE_SEED = 0x47a11ce;
const PATH_BUDGET: ArchivePathBudget = Object.freeze({
  archiveRootAbsoluteLength: 24,
  maxAbsolutePathLength: 320,
  maxSegmentLength: 96,
  collisionSuffixReserve: 24,
});

function sha(character: string): string {
  return character.repeat(64);
}

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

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

function baseCompletionInput(
  overrides: Partial<CompletionEvaluationInput> = {},
): CompletionEvaluationInput {
  return {
    runId: RUN_ID,
    mode: "full-export",
    scope: {
      description: "Suite A synthetic scope",
      conversationIds: ["conv-1"],
      attachmentIds: [],
      projectSourceIds: [],
    },
    startedAt: "2026-10-04T15:00:00.000Z",
    endedAt: "2026-10-04T15:05:00.000Z",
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
      schemaVersion: 1,
      archiveStateCount: 1,
    },
    indexState: {
      archiveUuid: "archive-t047",
      schemaVersion: 1,
      archiveContractVersion: "1.0.0",
      currentIndexGeneration: 1,
      currentIndexSha256: "index-t047",
      lastCommitId: "commit-t047",
      updatedAt: "2026-10-04T15:04:00.000Z",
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

function transactionTargets(root: string) {
  return [
    ["raw", `${root}/Raw Conversation.json`, "a"],
    ["normalized", `${root}/Normalized Conversation.json`, "b"],
    ["standard-markdown", `${root}/Conversation.md`, "c"],
    ["standard-docx", `${root}/Conversation.docx`, "d"],
    [
      "full-fidelity-markdown",
      `${root}/Conversation - Full Fidelity.md`,
      "e",
    ],
    [
      "full-fidelity-docx",
      `${root}/Conversation - Full Fidelity.docx`,
      "f",
    ],
  ] as const;
}

function transactionPreparation(
  commitId: string,
  root: string,
): ConversationTransactionPreparation {
  return {
    commitId,
    conversationId: "conv-t047-crash",
    runId: RUN_ID,
    startedAt: "2026-10-04T15:00:00.000Z",
    baseRevision: 1,
    candidateRevision: 2,
    baseRawSha256: sha("1"),
    candidateRawSha256:
      sha256Bytes(bytes(2)),
    baseIndexSha256: sha("2"),
    candidateIndexSha256: sha("9"),
    artifacts: transactionTargets(root).map(
      ([role, targetPath]) => ({
        role,
        targetPath,
        candidateSha256:
          sha256Bytes(bytes(2)),
        expectedByteLength: 1,
      }),
    ),
  };
}

function transactionGuard(
  input: ConversationTransactionPreparation,
): ConversationTransactionPreparationGuard &
  ConversationTransactionPromotionGuard {
  return {
    async observeAcceptedBase() {
      return {
        writerCoordinationValidated: true,
        baseRevision: input.baseRevision,
        baseRawSha256: input.baseRawSha256,
        baseIndexSha256: input.baseIndexSha256,
      };
    },
    async assertWriterLeaseHeld() {},
  };
}

function transactionCandidates(
  root: string,
): readonly {
  readonly targetPath: string;
  readonly chunks: readonly Uint8Array[];
}[] {
  return transactionTargets(root).map(
    ([, targetPath]) => ({
      targetPath,
      chunks: [bytes(2)],
    }),
  );
}

describe("T047 Suite A deterministic synthetic API", () => {
  it("covers the complete planned HTTP and non-HTTP fault catalog without hidden retries", () => {
    for (const fixture of SUITE_A_HTTP_FAULT_FIXTURES) {
      const api = new SyntheticChatGptApi([fixture]);
      const response = api.request({
        resource: "conversation-detail",
        id: "conv-1",
      });
      expect(response.status).toBe(fixture.status);
      expect(api.requests).toHaveLength(1);
      if (
        fixture.status === 429 &&
        fixture.retryAfterSeconds !== null &&
        fixture.retryAfterSeconds !== undefined
      ) {
        expect(response.headers["retry-after"]).toBe(
          String(fixture.retryAfterSeconds),
        );
      }
    }

    for (const fault of SUITE_A_NON_HTTP_FAULTS) {
      const api = new SyntheticChatGptApi([
        {
          status: 200,
          fault,
          body: {
            conversation_id: "conv-1",
            items: [1, 2, 3],
            nextCursor: "next",
            total: 3,
          },
        },
      ]);
      if (fault === "connection-failure") {
        expect(() =>
          api.request({
            resource: "conversation-detail",
            id: "conv-1",
          }),
        ).toThrow(SyntheticApiConnectionError);
      } else {
        const response = api.request({
          resource: "conversation-detail",
          id: "conv-1",
          cursor: "cursor-1",
        });
        expect(response.fault).toBe(fault);
        expect(api.requests).toHaveLength(1);
      }
    }
  });

  it("keeps HTTP status authority separate from arbitrary numeric body text", () => {
    const api = new SyntheticChatGptApi([
      {
        status: 200,
        body: {
          message:
            "This arbitrary text contains 429 and 500 but is not an HTTP status.",
        },
      },
    ]);
    const response = api.request({
      resource: "conversation-detail",
      id: "conv-1",
    });

    expect(response.status).toBe(200);
    expect(
      isRetryableHttpFailure({
        status: response.status,
        retryAfter: null,
        message: response.bodyText,
      }),
    ).toBe(false);
  });
});

describe("T047 property and fuzz invariants", () => {
  it("keeps generated archive descendants inside full path and segment budgets", () => {
    fc.assert(
      fc.property(
        fc.string({ maxLength: 240 }),
        fc.array(
          fc.string({ maxLength: 160 }),
          { maxLength: 4 },
        ),
        (title, filenames) => {
          const plan = planArchiveLayout({
            budget: PATH_BUDGET,
            generalConversations: [
              {
                identity:
                  conversationIdentity("fuzz-conversation"),
                originalTitle: title,
                attachmentOriginalFilenames: filenames,
              },
            ],
            projects: [
              {
                identity:
                  projectIdentity("fuzz-project"),
                originalTitle:
                  "Project " + title,
                projectSources: [
                  {
                    identity:
                      projectSourceIdentity("fuzz-source"),
                    originalFilename:
                      filenames[0] ??
                      "source.pdf",
                  },
                ],
              },
            ],
          });

          for (const relativePath of plan.allPaths) {
            expect(
              archiveAbsolutePathLength(
                relativePath,
                PATH_BUDGET,
              ),
            ).toBeLessThanOrEqual(
              PATH_BUDGET.maxAbsolutePathLength,
            );
            for (const segment of relativePath.split("/")) {
              expect(segment.length).toBeLessThanOrEqual(
                PATH_BUDGET.maxSegmentLength,
              );
            }
          }
        },
      ),
      {
        seed: 0x470047,
        numRuns: 250,
        endOnFailure: true,
      },
    );
  });

  it("removes credential-bearing signed URL material across fuzzed token values", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9_-]{1,48}$/),
        (token) => {
          const source =
            `https://bucket.s3.amazonaws.com/object?X-Amz-Credential=${token}&X-Amz-Signature=${token}&safe=1`;
          const result = sanitizeUrlCredentials(source);
          const sanitized = new URL(result.value);
          expect(
            sanitized.searchParams.get("X-Amz-Credential"),
          ).toBe("[REDACTED]");
          expect(
            sanitized.searchParams.get("X-Amz-Signature"),
          ).toBe("[REDACTED]");
          expect(
            sanitized.searchParams.get("safe"),
          ).toBe("1");
          expect(
            result.findings.filter(
              (finding) =>
                finding.classification ===
                "SIGNED_URL_CREDENTIAL",
            ).length,
          ).toBeGreaterThanOrEqual(2);
        },
      ),
      {
        seed: 0x470029,
        numRuns: 150,
      },
    );
  });

  it("keeps DOM fallback and truncated/virtualized recovery evidence PARTIAL instead of upgrading it", () => {
    const assessment = assessRecoverySource({
      trustClass: "dom-fallback",
      candidates: [],
      diagnostics: [
        {
          code: "VIRTUALIZED_DOM_WINDOW",
          severity: "warning",
          detail:
            "synthetic DOM contains opening/middle/trailing windows but cannot prove complete source pagination",
        },
      ],
    });
    const admission = recoveryAdmission(assessment);

    expect(assessment.completenessState).toBe("PARTIAL");
    expect(assessment.sourceCompleteClaimAllowed).toBe(false);
    expect(assessment.verifiedCompleteClaimAllowed).toBe(false);
    expect(admission.eligible).toBe(false);
  });
});

describe("T047 mutation and historical defect killers", () => {
  it("keeps a failed Project Source visible and blocks clean completion", () => {
    const input = baseCompletionInput({
      scope: {
        description:
          "conversation plus failed Project Source",
        conversationIds: ["conv-1"],
        attachmentIds: [],
        projectSourceIds: ["source-1"],
      },
      selectedObjects: [
        {
          objectId: "conv-1",
          kind: "conversation",
          observedState: "complete",
        },
        {
          objectId: "source-1",
          kind: "project-source",
          observedState: "failed",
        },
      ],
    });
    const report = evaluateCompletion(input);

    expect(report.cleanComplete).toBe(false);
    expect(report.errorBearing).toBe(true);
    expect(
      report.terminalPartition.objects.find(
        (entry) => entry.objectId === "source-1",
      ),
    ).toMatchObject({
      terminalClass: "failed",
    });
  });

  it("does not infer object ownership from an unrelated global browser error", () => {
    const bootstrap = readFileSync(
      "src/bootstrap/index.ts",
      "utf8",
    );
    const logging = readFileSync(
      "src/logging/forensic-logger.ts",
      "utf8",
    );

    for (const source of [bootstrap, logging]) {
      expect(source).not.toContain("window.onerror");
      expect(source).not.toContain(
        'addEventListener("unhandledrejection"',
      );
      expect(source).not.toContain(
        "addEventListener('unhandledrejection'",
      );
    }
  });

  it("kills false-completion mutants even when outputs and verifiers all look healthy", () => {
    const report = evaluateCompletion(
      baseCompletionInput({
        selectedObjects: [
          {
            objectId: "conv-1",
            kind: "conversation",
            observedState: "failed",
          },
        ],
      }),
    );

    expect(report.cleanComplete).toBe(false);
    expect(report.headline).not.toBe("clean-complete");
  });

  it("preserves the permanent MASTER regression registry and behavioral test anchors", () => {
    expect(MASTER_REGRESSION_ANCHORS).toHaveLength(
      EXPECTED_MASTER_REGRESSION_COUNT,
    );
    expect(
      new Set(
        MASTER_REGRESSION_ANCHORS.map(
          (entry) => entry.defectClass,
        ),
      ).size,
    ).toBe(EXPECTED_MASTER_REGRESSION_COUNT);

    for (const anchor of MASTER_REGRESSION_ANCHORS) {
      const source = readFileSync(
        anchor.testFile,
        "utf8",
      );
      expect(
        source,
        anchor.defectClass,
      ).toContain(anchor.requiredMarker);
    }
  });
});

describe("T047 crash and recovery matrix", () => {
  it("leaves the prior accepted state authoritative when a synthetic filesystem fault interrupts staging", async () => {
    const root = "General/Suite A Crash";
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of transactionTargets(root)) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      bytes(7, 7),
    );
    const plain =
      new FileSystemAccessArchiveAdapter(memory.root);
    const input = transactionPreparation(
      "suite-a-stage-crash",
      root,
    );
    await prepareConversationTransaction(
      plain,
      input,
      transactionGuard(input),
    );

    const faulted =
      new FaultInjectedArchiveFileSystem(
        plain,
        [
          {
            operation: "writeChunks",
            occurrence: 1,
            message: "crash during candidate staging",
          },
        ],
      );

    await expect(
      stageConversationTransactionArtifacts(
        faulted,
        input.commitId,
        transactionCandidates(root),
        "2026-10-04T15:01:00.000Z",
      ),
    ).rejects.toMatchObject({
      operation: "writeChunks",
      occurrence: 1,
    });

    for (const [, targetPath] of transactionTargets(root)) {
      expect(memory.getFile(targetPath)).toEqual(
        bytes(1),
      );
    }
    expect(
      memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH),
    ).toEqual(bytes(7, 7));

    const recovered =
      await recoverConversationTransaction(
        plain,
        input.commitId,
        "2026-10-04T15:02:00.000Z",
      );
    expect(recovered.state).toBe("ABORTED");
  });

  it("makes pre-promotion crash states visible and recoverable without automatic network resume", async () => {
    const root = "General/Suite A Verified Crash";
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of transactionTargets(root)) {
      memory.setFile(targetPath, bytes(1));
    }
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const input = transactionPreparation(
      "suite-a-verified-crash",
      root,
    );

    await prepareConversationTransaction(
      filesystem,
      input,
      transactionGuard(input),
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      input.commitId,
      transactionCandidates(root),
      "2026-10-04T15:01:00.000Z",
    );
    await markConversationTransactionVerified(
      filesystem,
      input.commitId,
      {
        deterministicComparisonPassed: true,
        normalizationPassed: true,
        requiredOutputsGenerated: true,
        independentVerificationPassed: true,
        completenessPassed: true,
        evidenceIds: ["suite-a-verifier"],
      },
      "2026-10-04T15:02:00.000Z",
    );

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          input.commitId,
        )
      ).state,
    ).toBe("VERIFIED");

    const recovered =
      await recoverConversationTransaction(
        filesystem,
        input.commitId,
        "2026-10-04T15:03:00.000Z",
      );
    expect(recovered.state).toBe("ABORTED");

    for (const [, targetPath] of transactionTargets(root)) {
      expect(memory.getFile(targetPath)).toEqual(
        bytes(1),
      );
    }

    const bootstrap = readFileSync(
      "src/bootstrap/index.ts",
      "utf8",
    );
    expect(bootstrap).not.toContain("fetch(");
    expect(bootstrap).not.toContain("XMLHttpRequest");
  });
});

describe("T047 scale and soak qualification", () => {
  it("escalates deterministically through 100/1k/5k/10k and persists the largest passing tier", () => {
    const results: {
      tier: number;
      elapsedMs: number;
      heapDeltaBytes: number;
      fingerprint: string;
      correctness: boolean;
      qualified: boolean;
    }[] = [];

    for (const tier of SUITE_A_SCALE_TIERS) {
      const heapBefore = process.memoryUsage().heapUsed;
      const started = performance.now();
      const corpus = generateSuiteACorpus(
        tier,
        SCALE_SEED,
      );
      const elapsedMs =
        performance.now() - started;
      const heapDeltaBytes = Math.max(
        0,
        process.memoryUsage().heapUsed - heapBefore,
      );
      const duplicateIds =
        corpus.conversations.length -
        new Set(
          corpus.conversations.map(
            (item) => item.conversationId,
          ),
        ).size;
      const correctness =
        corpus.count === tier &&
        corpus.conversations.length === tier &&
        duplicateIds === 0 &&
        corpus.totalMessages >= tier * 2 &&
        corpus.totalAttachments >= 0 &&
        corpus.totalSources >= 0;
      const qualified =
        correctness &&
        elapsedMs < 30_000 &&
        heapDeltaBytes < 512 * 1024 * 1024;

      results.push({
        tier,
        elapsedMs:
          Math.round(elapsedMs * 100) / 100,
        heapDeltaBytes,
        fingerprint: corpusFingerprint(corpus),
        correctness,
        qualified,
      });

      const repeated = generateSuiteACorpus(
        tier,
        SCALE_SEED,
      );
      expect(corpusFingerprint(repeated)).toBe(
        corpusFingerprint(corpus),
      );
    }

    const passed = results
      .filter((entry) => entry.qualified)
      .map((entry) => entry.tier);
    const largestQualifiedTier =
      passed.at(-1) ?? null;

    mkdirSync("test-results/suite-a", {
      recursive: true,
    });
    writeFileSync(
      "test-results/suite-a/t047-scale-report.json",
      JSON.stringify(
        {
          schemaVersion: 1,
          task: "T047",
          seed: SCALE_SEED,
          tiers: results,
          largestQualifiedTier,
          note:
            "This report qualifies deterministic corpus-generation/correctness/memory/time gates. Browser SPA responsiveness is qualified separately by the T047 Playwright suite.",
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    expect(largestQualifiedTier).toBe(10_000);
  });

  it("repeats frozen deterministic qualification cycles without drift", () => {
    const fingerprints = Array.from(
      { length: 5 },
      () =>
        corpusFingerprint(
          generateSuiteACorpus(1_000, SCALE_SEED),
        ),
    );
    expect(new Set(fingerprints).size).toBe(1);
  });
});
