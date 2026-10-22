import { describe, expect, it } from "vitest";

import {
  invalidateBackupCompleteMarker,
  persistBackupCompleteMarker,
  reconcileProductionCompletionEvidence,
  resolveProductionAttemptTransactionState,
  verifyBackupCompletePrecondition,
  verifyProductionIntegrityArtifacts,
} from "../../src/application/production-completion.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  ensureProductionRequiredRootDirectories,
  type ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import type {
  ProductionCompletionIndexEvidence,
  ProductionConversationIndexState,
} from "../../src/index/production-operations.js";

const encoder = new TextEncoder();
const ROOT = "General/Completion Evidence";
const CONVERSATION_ID = "conversation-completion-evidence";

function bytes(text: string): Uint8Array {
  return encoder.encode(text);
}

const files = Object.freeze([
  { relativePath: "Raw Conversation.json", bytes: bytes('{"raw":true}\n') },
  { relativePath: "Normalized Conversation.json", bytes: bytes('{"normalized":true}\n') },
  { relativePath: "Conversation.md", bytes: bytes("standard markdown\n") },
  { relativePath: "Conversation.docx", bytes: bytes("standard docx") },
  { relativePath: "Conversation - Full Fidelity.md", bytes: bytes("full markdown\n") },
  { relativePath: "Conversation - Full Fidelity.docx", bytes: bytes("full docx") },
]);

const roleByPath = new Map([
  ["Raw Conversation.json", "raw"],
  ["Normalized Conversation.json", "normalized"],
  ["Conversation.md", "standard-markdown"],
  ["Conversation.docx", "standard-docx"],
  ["Conversation - Full Fidelity.md", "full-fidelity-markdown"],
  ["Conversation - Full Fidelity.docx", "full-fidelity-docx"],
]);

const outputKindByRole = new Map([
  ["normalized", "normalized"],
  ["standard-markdown", "standard-markdown"],
  ["standard-docx", "standard-docx"],
  ["full-fidelity-markdown", "full-fidelity-markdown"],
  ["full-fidelity-docx", "full-fidelity-docx"],
]);

const checks = {
  T038: [{ id: "core", disposition: "pass", detail: "ok" }],
  T039: [{ id: "markdown", disposition: "pass", detail: "ok" }],
  T040: [{ id: "docx", disposition: "pass", detail: "ok" }],
} as const;

function verificationValue() {
  const byPath = new Map(files.map((entry) => [entry.relativePath, entry]));
  const raw = byPath.get("Raw Conversation.json")!;
  const normalized = byPath.get("Normalized Conversation.json")!;
  return {
    schemaVersion: 1,
    task: "T037",
    conversationId: CONVERSATION_ID,
    revision: 1,
    runId: "run-accepted-evidence",
    sourceRawSha256: sha256Bytes(raw.bytes),
    normalizedSha256: sha256Bytes(normalized.bytes),
    verifiedAt: "2026-10-08T02:00:00.000Z",
    currentDerivativesRegeneratedFromScratch: true,
    producerSuccessIsVerifierSuccess: false,
    outputs: files.map((entry) => ({
      role: roleByPath.get(entry.relativePath)!,
      relativePath: entry.relativePath,
      sha256: sha256Bytes(entry.bytes),
      byteLength: entry.bytes.byteLength,
    })),
    verifiers: {
      T038: {
        disposition: "pass",
        verifierVersion: "core-test",
        evidenceIds: ["core-evidence"],
        checks: checks.T038,
      },
      T039: {
        disposition: "pass",
        verifierVersion: "markdown-test",
        checks: checks.T039,
      },
      T040: {
        disposition: "pass",
        verifierVersion: "docx-test",
        checks: checks.T040,
      },
    },
  };
}

function state(): ProductionConversationIndexState {
  const value = verificationValue();
  return {
    conversationId: CONVERSATION_ID,
    projectId: null,
    displayTitle: "Completion Evidence",
    canonicalRelpath: ROOT + "/",
    sourceScope: "general",
    currentRevision: 1,
    currentRawSha256: value.sourceRawSha256,
    currentNormalizedSha256: value.normalizedSha256,
    completenessState: "COMPLETE",
    status: "ACCEPTED",
    isStarred: false,
    isArchived: false,
    isPinned: false,
    sourceFingerprint: "fingerprint",
    sourceClass: "structured-complete",
    sourceObservedAt: "2026-10-08T02:00:00.000Z",
    rawRelpath: ROOT + "/Raw Conversation.json",
    messageCount: 1,
    exchangeCount: 1,
    assetCount: 0,
    metrics: {
      acceptedRevisionNumber: 1,
      syncCheckCount: 1,
      incrementCount: 0,
      repairCount: 0,
      rejectedCandidateCount: 0,
    },
  };
}

function indexEvidence(): ProductionCompletionIndexEvidence {
  const value = verificationValue();
  const outputByRole = new Map(
    value.outputs.map((entry) => [entry.role, entry]),
  );
  return {
    conversationId: CONVERSATION_ID,
    currentRevision: 1,
    transaction: null,
    outputs: [...outputKindByRole.entries()].map(([role, outputKind]) => {
      const expected = outputByRole.get(role)!;
      return {
        outputKind,
        relpath: expected.relativePath,
        sha256: expected.sha256,
        byteSize: expected.byteLength,
        verifierState: "PASS",
        verifiedAt: value.verifiedAt,
      };
    }).sort((left, right) =>
      left.outputKind < right.outputKind ? -1 :
      left.outputKind > right.outputKind ? 1 : 0
    ),
    verifications: (["T038", "T039", "T040"] as const).map((verifier) => ({
      verificationId: "verification-" + verifier,
      runId: value.runId,
      verifier,
      scope:
        verifier === "T038"
          ? "core-source-output"
          : verifier === "T039"
            ? "markdown-fidelity"
            : "docx-package-fidelity",
      state: "PASS",
      checksJson: JSON.stringify(checks[verifier]),
      evidenceRelpath: ROOT + "/_verification.json",
      createdAt: value.verifiedAt,
    })),
  };
}

function artifactBytes(
  value: unknown = verificationValue(),
): Uint8Array {
  return encoder.encode(JSON.stringify(value) + "\n");
}

describe("production completion canonical integrity evidence", () => {
  function integrityHarness() {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    return { memory, filesystem };
  }

  function backupPreconditionRuntime(
    filesystem: FileSystemAccessArchiveAdapter,
    runs: readonly {
      readonly runId: string;
      readonly status: string;
      readonly endedAt: string | null;
    }[],
  ): ProductionArchiveRuntime {
    return {
      archiveUuid: "archive-integrity",
      filesystem,
      worker: {
        client: {
          productionRecentRuns:
            async () => runs,
        },
      },
    } as unknown as ProductionArchiveRuntime;
  }

  function integrityWriterRuntime(
    filesystem: FileSystemAccessArchiveAdapter,
  ): ProductionArchiveRuntime {
    return {
      archiveUuid: "archive-integrity",
      filesystem,
      currentIndexSha256: async () => {
        const indexBytes =
          await filesystem.readAllBytes(
            CANONICAL_ARCHIVE_INDEX_PATH,
            { maxBytes: 1024 * 1024 },
          );
        return sha256Bytes(indexBytes);
      },
      createCoordinator: () => ({
        runExclusive: async (
          _expected: unknown,
          action: (context: unknown) => Promise<unknown>,
        ) =>
          action({
            assertHeld: async () => undefined,
          }),
      }),
    } as unknown as ProductionArchiveRuntime;
  }

  function seedIntegrityTargets(
    memory: MemoryFileSystemAccess,
  ): void {
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      encoder.encode("sqlite-integrity-fixture"),
    );
    for (
      const artifact of
        buildArchiveSystemArtifacts()
    ) {
      memory.setFile(
        artifact.path,
        encoder.encode(artifact.content),
      );
    }
  }

  function seedBoundIntegrity(
    memory: MemoryFileSystemAccess,
    options: {
      readonly omitIndex?: boolean;
    } = {},
  ): void {
    const entries: Array<{
      path: string;
      byteLength: number;
      sha256: string;
    }> = [];

    const add = (
      path: string,
      data: Uint8Array,
      persist = true,
    ): void => {
      if (persist) {
        memory.setFile(path, data);
      }
      entries.push({
        path,
        byteLength: data.byteLength,
        sha256: sha256Bytes(data),
      });
    };

    add(
      CANONICAL_ARCHIVE_INDEX_PATH,
      encoder.encode("sqlite-integrity-fixture"),
      options.omitIndex !== true,
    );
    for (
      const artifact of
        buildArchiveSystemArtifacts()
    ) {
      add(
        artifact.path,
        encoder.encode(
          artifact.content,
        ),
      );
    }
    entries.sort((left, right) =>
      left.path < right.path
        ? -1
        : left.path > right.path
          ? 1
          : 0,
    );

    memory.setFile(
      "_integrity/archive-manifest.json",
      encoder.encode(
        JSON.stringify(
          {
            schemaVersion: 1,
            archiveUuid:
              "archive-integrity",
            runId: "run-integrity",
            generatedAt:
              "2026-10-09T00:00:00.000Z",
            files: entries.map(
              (entry) => entry.path,
            ),
            requiredRootPaths:
              ARCHIVE_CONTRACT
                .requiredRootPaths,
          },
          null,
          2,
        ) + "\n",
      ),
    );
    memory.setFile(
      "_integrity/hash-ledger.ndjson",
      encoder.encode(
        entries
          .map(
            (entry) =>
              JSON.stringify(
                entry,
              ),
          )
          .join("\n") +
          "\n",
      ),
    );
  }

  it("accepts hash-bound canonical integrity evidence", async () => {
    const { memory, filesystem } = integrityHarness();
    seedBoundIntegrity(memory);

    await expect(
      verifyProductionIntegrityArtifacts(
        filesystem,
        "archive-integrity",
      ),
    ).resolves.toEqual({
      valid: true,
      issueCodes: [],
    });
  });

  it("fails closed when either canonical integrity artifact is missing", async () => {
    const { memory, filesystem } = integrityHarness();
    memory.setFile(
      "_integrity/archive-manifest.json",
      encoder.encode('{"schemaVersion":1}\n'),
    );

    const result =
      await verifyProductionIntegrityArtifacts(filesystem);
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "integrity-hash-ledger-missing",
    );
  });

  it("fails closed when canonical integrity evidence is malformed", async () => {
    const { memory, filesystem } = integrityHarness();
    memory.setFile(
      "_integrity/archive-manifest.json",
      encoder.encode("[]\n"),
    );
    memory.setFile(
      "_integrity/hash-ledger.ndjson",
      encoder.encode("not-json\n"),
    );

    const result =
      await verifyProductionIntegrityArtifacts(filesystem);
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toEqual([
      "integrity-hash-ledger-malformed",
      "integrity-manifest-malformed",
    ]);
  });

  it("does not accept hash-bound integrity metadata when its declared canonical file is absent", async () => {
    const { memory, filesystem } = integrityHarness();
    seedBoundIntegrity(memory, {
      omitIndex: true,
    });

    const result =
      await verifyProductionIntegrityArtifacts(
        filesystem,
        "archive-integrity",
      );
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "integrity-ledger-file-missing",
    );
  });

  it("rejects canonical file drift against the marker-bound integrity ledger", async () => {
    const { memory, filesystem } = integrityHarness();
    seedBoundIntegrity(memory);
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      encoder.encode("sqlite-integrity-fixture-tampered"),
    );

    const result =
      await verifyProductionIntegrityArtifacts(
        filesystem,
        "archive-integrity",
      );
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "integrity-ledger-file-mismatch",
    );
  });

  it("materializes every canonical required root and invalidates BACKUP_COMPLETE after a non-clean run", async () => {
    const { memory, filesystem } = integrityHarness();
    await ensureProductionRequiredRootDirectories(
      filesystem,
    );
    seedIntegrityTargets(memory);
    const runtime =
      integrityWriterRuntime(filesystem);
    const reportPath =
      "_logs/run-clean/execution-report.json";
    memory.setFile(
      reportPath,
      encoder.encode("{\"clean\":true}\n"),
    );

    await persistBackupCompleteMarker(
      runtime,
      {
        report: {
          cleanComplete: true,
          headline: "clean-complete",
          runId: "run-clean",
        },
        artifact: {
          path: reportPath,
        },
      } as never,
      "2026-10-09T00:05:00.000Z",
    );

    await expect(
      filesystem.fileExists(
        "_integrity/archive-manifest.json",
      ),
    ).resolves.toBe(true);
    await expect(
      filesystem.fileExists(
        "_integrity/hash-ledger.ndjson",
      ),
    ).resolves.toBe(true);
    await expect(
      filesystem.fileExists(
        "BACKUP_COMPLETE.json",
      ),
    ).resolves.toBe(true);

    for (
      const requiredPath of
        ARCHIVE_CONTRACT.requiredRootPaths
    ) {
      if (requiredPath.endsWith("/")) {
        await expect(
          filesystem.directoryExists(
            requiredPath.slice(0, -1),
          ),
        ).resolves.toBe(true);
      } else {
        await expect(
          filesystem.fileExists(
            requiredPath,
          ),
        ).resolves.toBe(true);
      }
    }

    await invalidateBackupCompleteMarker(
      runtime,
      "run-partial",
    );
    await expect(
      filesystem.fileExists(
        "BACKUP_COMPLETE.json",
      ),
    ).resolves.toBe(false);
  });

  it("allows first-clean bootstrap without a prior BACKUP_COMPLETE marker", async () => {
    const { filesystem } = integrityHarness();
    const runtime =
      backupPreconditionRuntime(
        filesystem,
        [
          {
            runId: "run-current",
            status: "RUNNING",
            endedAt: null,
          },
        ],
      );

    await expect(
      verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      ),
    ).resolves.toEqual({
      valid: true,
      priorCompletedRunId: null,
      issueCodes: [],
    });
  });

  it("blocks later clean completion when the prior BACKUP_COMPLETE marker is missing or malformed", async () => {
    const { memory, filesystem } = integrityHarness();
    const runtime =
      backupPreconditionRuntime(
        filesystem,
        [
          {
            runId: "run-current",
            status: "RUNNING",
            endedAt: null,
          },
          {
            runId: "run-prior",
            status: "COMPLETED",
            endedAt:
              "2026-10-08T23:59:00.000Z",
          },
        ],
      );

    const missing =
      await verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      );
    expect(missing.valid).toBe(false);
    expect(missing.issueCodes).toContain(
      "backup-complete-missing",
    );

    memory.setFile(
      "BACKUP_COMPLETE.json",
      encoder.encode("{}\n"),
    );
    const malformed =
      await verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      );
    expect(malformed.valid).toBe(false);
    expect(malformed.issueCodes).toContain(
      "backup-complete-malformed",
    );
  });

  it("allows a later recovery run to re-establish completeness after a non-clean terminal run", async () => {
    const { filesystem } = integrityHarness();
    const runtime =
      backupPreconditionRuntime(
        filesystem,
        [
          {
            runId: "run-current",
            status: "RUNNING",
            endedAt: null,
          },
          {
            runId: "run-partial",
            status: "PARTIAL",
            endedAt:
              "2026-10-09T00:01:00.000Z",
          },
          {
            runId: "run-clean-before-partial",
            status: "COMPLETED",
            endedAt:
              "2026-10-08T23:59:00.000Z",
          },
        ],
      );

    await expect(
      verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      ),
    ).resolves.toEqual({
      valid: true,
      priorCompletedRunId: null,
      issueCodes: [],
    });
  });
});

describe("production completion durable evidence reconciliation", () => {
  it("accepts a persisted verification artifact and SQLite bindings that match reopened bytes", () => {
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: files,
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issueCodes).toEqual([]);
  });

  it("accepts canonical record evidence in addition to the six required completion roles", () => {
    const record = {
      relativePath: "_record.json",
      bytes: bytes('{"record":true}\n'),
    };
    const value = verificationValue();
    value.outputs.push({
      role: "other",
      relativePath: record.relativePath,
      sha256: sha256Bytes(record.bytes),
      byteLength: record.bytes.byteLength,
    });
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: [...files, record],
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issueCodes).toEqual([]);
  });

  it("reconciles T038 local replay when only pagination-proof detail is non-reopenable", () => {
    const durableCoreChecks = [
      {
        id: "source-completeness",
        disposition: "pass",
        detail:
          "structured-complete source has explicit pagination termination",
      },
      ...checks.T038,
    ];
    const freshCoreChecks = [
      {
        id: "source-completeness",
        disposition: "pass",
        detail:
          "structured-complete source is explicitly non-paginated",
      },
      ...checks.T038,
    ];
    const baseValue = verificationValue();
    const value = {
      ...baseValue,
      verifiers: {
        ...baseValue.verifiers,
        T038: {
          ...baseValue.verifiers.T038,
          checks: durableCoreChecks,
        },
      },
    };
    const evidence = indexEvidence();
    const reboundEvidence: ProductionCompletionIndexEvidence = {
      ...evidence,
      verifications: evidence.verifications.map((verification) =>
        verification.verifier === "T038"
          ? {
              ...verification,
              checksJson:
                JSON.stringify(durableCoreChecks),
            }
          : verification
      ),
    };
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: reboundEvidence,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        core: {
          disposition: "pass",
          checks: freshCoreChecks,
        },
        markdown: {
          disposition: "pass",
          checks: checks.T039,
        },
        docx: {
          disposition: "pass",
          checks: checks.T040,
        },
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issueCodes).toEqual([]);
  });

  it("fails closed when persisted _verification.json is tampered", () => {
    const value = verificationValue();
    value.normalizedSha256 = "f".repeat(64);
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: files,
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "verification-artifact-normalized-hash-mismatch",
    );
  });

  it("fails closed when a current output binding disagrees with reopened bytes", () => {
    const evidence = indexEvidence();
    const tampered: ProductionCompletionIndexEvidence = {
      ...evidence,
      outputs: evidence.outputs.map((output, index) =>
        index === 0
          ? { ...output, sha256: "e".repeat(64) }
          : output
      ),
    };
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: tampered,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain("index-output-binding-mismatch");
  });

  it("fails closed when verification_results points at different evidence", () => {
    const evidence = indexEvidence();
    const tampered: ProductionCompletionIndexEvidence = {
      ...evidence,
      verifications: evidence.verifications.map((verification, index) =>
        index === 0
          ? { ...verification, evidenceRelpath: ROOT + "/wrong.json" }
          : verification
      ),
    };
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: tampered,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "index-verification-binding-mismatch",
    );
  });
});

describe("production completion current-attempt transaction truth", () => {
  it("uses the durable current-run transaction when the engine attempt failed", () => {
    const evidence = indexEvidence();
    const state = resolveProductionAttemptTransactionState(
      {
        kind: "engine-failure",
      },
      {
        ...evidence,
        transaction: {
          commitId: "commit-recovery",
          state: "RECOVERY_REQUIRED",
          candidateRevision: 2,
          startedAt: "2026-10-08T02:10:00.000Z",
        },
      },
    );
    expect(state).toBe("RECOVERY_REQUIRED");
  });

  it("treats unchanged/rejected attempts with no transaction as not applicable", () => {
    const evidence = indexEvidence();
    expect(
      resolveProductionAttemptTransactionState(
        {
          kind: "engine-result",
          terminalDisposition: "UNCHANGED",
          transactionState: null,
          commitId: null,
        },
        evidence,
      ),
    ).toBe("NOT_APPLICABLE");
    expect(
      resolveProductionAttemptTransactionState(
        {
          kind: "engine-result",
          terminalDisposition: "REJECTED",
          transactionState: null,
          commitId: null,
        },
        evidence,
      ),
    ).toBe("NOT_APPLICABLE");
  });

  it("does not infer COMMITTED from accepted state when the current transaction is missing", () => {
    const evidence = indexEvidence();
    expect(
      resolveProductionAttemptTransactionState(
        { kind: "engine-failure" },
        evidence,
      ),
    ).toBe("MISSING");
    expect(
      resolveProductionAttemptTransactionState(
        {
          kind: "engine-result",
          terminalDisposition: "COMMITTED",
          transactionState: "COMMITTED",
          commitId: "missing-current-commit",
        },
        evidence,
      ),
    ).toBe("MISSING");
  });
});
