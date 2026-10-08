import { describe, expect, it } from "vitest";

import {
  CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
  CANONICAL_ARCHIVE_OBJECT_RULES,
  runRecovery,
} from "../../src/application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
} from "../../src/application/production-canonical-engine.js";
import type {
  ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  markConversationTransactionVerified,
  prepareConversationTransaction,
  promoteConversationTransaction,
  readConversationTransactionManifest,
  stageConversationTransactionArtifacts,
  stageConversationTransactionIndex,
  type ConversationTransactionPreparation,
  type ConversationTransactionPreparationGuard,
  type ConversationTransactionPromotionGuard,
} from "../../src/archive/conversation-transaction.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);

const REQUIRED_RECOVERY_FILES = [
  "Raw Conversation.json",
  "Normalized Conversation.json",
  "Conversation.md",
  "Conversation.docx",
  "Conversation - Full Fidelity.md",
  "Conversation - Full Fidelity.docx",
  "_verification.json",
  "_record.json",
] as const;

const TRANSACTION_TARGETS = [
  ["raw", "Raw Conversation.json"],
  ["normalized", "Normalized Conversation.json"],
  ["standard-markdown", "Conversation.md"],
  ["standard-docx", "Conversation.docx"],
  ["full-fidelity-markdown", "Conversation - Full Fidelity.md"],
  ["full-fidelity-docx", "Conversation - Full Fidelity.docx"],
] as const;

function seedHealthyConversation(
  memory: MemoryFileSystemAccess,
  root = "General/C",
): void {
  for (const name of REQUIRED_RECOVERY_FILES) {
    memory.setFile(root + "/" + name, bytes(1));
  }
}

function runtimeStub(
  memory: MemoryFileSystemAccess,
  attachments: readonly Readonly<Record<string, unknown>>[] = [],
): ProductionArchiveRuntime {
  const filesystem =
    new FileSystemAccessArchiveAdapter(memory.root);
  return {
    version: "production-runtime-1",
    filesystem,
    rootHandle: memory.root,
    archiveUuid: "archive-recovery-test",
    ownerId: "owner-recovery-test",
    pathBudget: {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 220,
      maxSegmentLength: 96,
      collisionSuffixReserve: 20,
    },
    worker: {
      client: {
        async productionConversationState() {
          return {
            conversationId: "conversation-1",
            projectId: null,
            displayTitle: "C",
            canonicalRelpath: "General/C/",
            sourceScope: "general",
            currentRevision: 1,
            currentRawSha256: sha256Bytes(bytes(1)),
            currentNormalizedSha256: sha256Bytes(bytes(1)),
            completenessState: "COMPLETE",
            status: "ACCEPTED",
            sourceFingerprint: "source",
            sourceClass: "STRUCTURED_COMPLETE",
            sourceObservedAt: "2026-10-08T00:00:00.000Z",
            rawRelpath: "General/C/Raw Conversation.json",
            messageCount: 1,
            exchangeCount: 1,
            assetCount: attachments.length,
            metrics: {
              syncCheckCount: 1,
              incrementCount: 0,
              repairCount: 0,
              rejectedCandidateCount: 0,
            },
          };
        },
        async productionConversationAttachments() {
          return attachments;
        },
        async validate() {
          return {
            valid: true,
            quickCheck: "ok",
            foreignKeyIssueCount: 0,
            foreignKeysEnabled: true,
            schemaVersion: 1,
            archiveStateCount: 1,
          };
        },
      },
    },
    async currentIndexBytes() {
      return memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? bytes();
    },
    async currentIndexSha256() {
      return sha256Bytes(
        memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? bytes(),
      );
    },
    async replaceCanonicalIndex() {},
    async persistIndexMutation<T>(
      _id: string,
      mutate: () => Promise<T>,
    ): Promise<T> {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator() {
      throw new Error("not needed by recovery test");
    },
    close() {},
  } as unknown as ProductionArchiveRuntime;
}

function recoveryRequest(engine: ReturnType<typeof createProductionCanonicalEngine>) {
  return runRecovery(
    {
      runId: "recovery-run",
      conversations: [
        {
          conversationId: "conversation-1",
          displayTitle: "C",
          scope: "general",
          projectId: null,
          archiveRelpath: "General/C",
        },
      ],
    },
    engine,
  );
}

function transactionPreparation(): ConversationTransactionPreparation {
  const candidate = bytes(2);
  const baseIndex = bytes(1, 1);
  const candidateIndex = bytes(2, 2);
  return {
    commitId: "tx-recovery-engine",
    conversationId: "conversation-1",
    runId: "interrupted-run",
    startedAt: "2026-10-08T00:00:00.000Z",
    baseRevision: 1,
    candidateRevision: 2,
    baseRawSha256: sha256Bytes(bytes(1)),
    candidateRawSha256: sha256Bytes(candidate),
    baseIndexSha256: sha256Bytes(baseIndex),
    candidateIndexSha256: sha256Bytes(candidateIndex),
    artifacts: TRANSACTION_TARGETS.map(([role, name]) => ({
      role,
      targetPath: "General/C/" + name,
      candidateSha256: sha256Bytes(candidate),
      expectedByteLength: candidate.byteLength,
    })),
  };
}

function guardFor(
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

describe("production local Recovery authority", () => {
  it("reconciles a filesystem-only RECOVERY_REQUIRED T006 transaction before reporting health", async () => {
    const memory = new MemoryFileSystemAccess();
    seedHealthyConversation(memory);
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(1, 1));
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const input = transactionPreparation();
    const guard = guardFor(input);

    await prepareConversationTransaction(
      filesystem,
      input,
      guard,
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      input.commitId,
      TRANSACTION_TARGETS.map(([, name]) => ({
        targetPath: "General/C/" + name,
        chunks: [bytes(2)],
      })),
      "2026-10-08T00:01:00.000Z",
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
        evidenceIds: ["verification:recovery"],
      },
      "2026-10-08T00:02:00.000Z",
    );
    await stageConversationTransactionIndex(
      filesystem,
      input.commitId,
      bytes(2, 2),
      "2026-10-08T00:03:00.000Z",
    );

    memory.setFaults({
      failWriteFor: new Set([
        "General/C/Normalized Conversation.json",
      ]),
    });
    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-08T00:04:00.000Z",
      ),
    ).rejects.toMatchObject({
      code: "PROMOTION_FAILED",
    });
    memory.clearFaults();

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          input.commitId,
        )
      ).state,
    ).toBe("RECOVERY_REQUIRED");

    const engine = createProductionCanonicalEngine({
      runtime: runtimeStub(memory),
      source: null,
      now: () => "2026-10-08T00:05:00.000Z",
    });

    await recoveryRequest(engine);

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          input.commitId,
        )
      ).state,
    ).not.toBe("RECOVERY_REQUIRED");
  });

  it("does not report PASS when canonical _record.json is missing", async () => {
    const memory = new MemoryFileSystemAccess();
    seedHealthyConversation(memory);
    memory.files.delete("General/C/_record.json");

    const engine = createProductionCanonicalEngine({
      runtime: runtimeStub(memory),
      source: null,
      now: () => "2026-10-08T00:10:00.000Z",
    });
    const report = await recoveryRequest(engine);

    expect(report.summary).toMatchObject({
      unchanged: 0,
      unavailable: 1,
      failed: 0,
    });
    expect(report.objectExecutions[0]).toMatchObject({
      kind: "engine-result",
      result: {
        terminalDisposition: "UNAVAILABLE",
        verificationState: "WARN",
      },
    });
  });

  it("does not report PASS when an accepted attachment is missing", async () => {
    const memory = new MemoryFileSystemAccess();
    seedHealthyConversation(memory);
    const attachmentBytes = bytes(9, 8, 7);
    const engine = createProductionCanonicalEngine({
      runtime: runtimeStub(memory, [
        {
          assetId: "provider:asset-1",
          providerId: "asset-1",
          fallbackIdentity: null,
          displayName: "note.bin",
          mimeType: "application/octet-stream",
          byteSize: attachmentBytes.byteLength,
          sha256: sha256Bytes(attachmentBytes),
          relpath: "General/C/Attachments/attachment_note.bin",
          firstSeenAt: "2026-10-08T00:00:00.000Z",
          integrityState: "VERIFIED",
        },
      ]),
      source: null,
      now: () => "2026-10-08T00:10:00.000Z",
    });
    const report = await recoveryRequest(engine);

    expect(report.summary).toMatchObject({
      unchanged: 0,
      unavailable: 1,
      failed: 0,
    });
  });
});
