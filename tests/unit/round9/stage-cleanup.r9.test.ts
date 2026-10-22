import { describe, expect, it } from "vitest";

import {
  inspectConversationTransactionRecoveryHealth,
  abortConversationTransaction,
  markConversationTransactionVerified,
  prepareConversationTransaction,
  promoteConversationTransaction,
  readConversationTransactionManifest,
  recoverConversationTransaction,
  stageConversationTransactionArtifacts,
  stageConversationTransactionIndex,
  transactionCommitEvidencePath,
  type ConversationTransactionPreparation,
  type ConversationTransactionPreparationGuard,
  type ConversationTransactionPromotionGuard,
} from "../../../src/archive/conversation-transaction.js";
import { FileSystemAccessArchiveAdapter } from "../../../src/filesystem/file-system-access.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../../src/index/schema.js";
import { sha256Bytes } from "../../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);
const sha = (character: string): string =>
  character.repeat(64);

function targetsFor(root: string) {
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

function preparation(
  commitId: string,
  conversationId: string,
  root: string,
  options: {
    readonly baseRevision?: number | null;
    readonly baseRawSha256?: string | null;
    readonly baseIndexSha256?: string | null;
    readonly candidateValue?: number;
    readonly candidateIndexSha256?: string;
  } = {},
): ConversationTransactionPreparation {
  const baseRevision = options.baseRevision ?? null;
  const baseRawSha256 =
    options.baseRawSha256 === undefined
      ? baseRevision === null
        ? null
        : sha("1")
      : options.baseRawSha256;
  const baseIndexSha256 =
    options.baseIndexSha256 === undefined
      ? baseRevision === null
        ? null
        : sha("2")
      : options.baseIndexSha256;
  const targets = targetsFor(root);
  const candidateValue = options.candidateValue ?? 2;
  const candidateArtifactSha256 =
    sha256Bytes(bytes(candidateValue));
  const candidateIndexSha256 =
    options.candidateIndexSha256 ??
    sha256Bytes(bytes(candidateValue, candidateValue));

  return {
    commitId,
    conversationId,
    runId: "run-1",
    startedAt: "2026-10-03T18:10:00Z",
    baseRevision,
    candidateRevision: (baseRevision ?? 0) + 1,
    baseRawSha256,
    candidateRawSha256: candidateArtifactSha256,
    baseIndexSha256,
    candidateIndexSha256,
    artifacts: targets.map(([role, targetPath]) => ({
      role,
      targetPath,
      candidateSha256: candidateArtifactSha256,
      expectedByteLength: 1,
    })),
  };
}

function candidates(root: string, value: number) {
  return targetsFor(root).map(([, targetPath]) => ({
    targetPath,
    chunks: [bytes(value)],
  }));
}

const verifiedGate = {
  deterministicComparisonPassed: true,
  normalizationPassed: true,
  requiredOutputsGenerated: true,
  independentVerificationPassed: true,
  completenessPassed: true,
  evidenceIds: ["verification:t006"],
} as const;

function guardFor(
  input: ConversationTransactionPreparation,
  overrides: Partial<{
    writerCoordinationValidated: boolean;
    baseRevision: number | null;
    baseRawSha256: string | null;
    baseIndexSha256: string | null;
  }> = {},
): ConversationTransactionPreparationGuard &
  ConversationTransactionPromotionGuard {
  return {
    async observeAcceptedBase() {
      return {
        writerCoordinationValidated:
          overrides.writerCoordinationValidated ?? true,
        baseRevision:
          overrides.baseRevision === undefined
            ? input.baseRevision
            : overrides.baseRevision,
        baseRawSha256:
          overrides.baseRawSha256 === undefined
            ? input.baseRawSha256
            : overrides.baseRawSha256,
        baseIndexSha256:
          overrides.baseIndexSha256 === undefined
            ? input.baseIndexSha256
            : overrides.baseIndexSha256,
      };
    },
    async assertWriterLeaseHeld() {},
  };
}

async function advanceToIndexStaged(
  filesystem: FileSystemAccessArchiveAdapter,
  input: ConversationTransactionPreparation,
  root: string,
  candidateValue: number,
): Promise<
  ConversationTransactionPreparationGuard &
    ConversationTransactionPromotionGuard
> {
  const guard = guardFor(input);
  await prepareConversationTransaction(
    filesystem,
    input,
    guard,
  );
  await stageConversationTransactionArtifacts(
    filesystem,
    input.commitId,
    candidates(root, candidateValue),
    "2026-10-03T18:11:00Z",
  );
  await markConversationTransactionVerified(
    filesystem,
    input.commitId,
    verifiedGate,
    "2026-10-03T18:12:00Z",
  );
  await stageConversationTransactionIndex(
    filesystem,
    input.commitId,
    bytes(candidateValue, candidateValue),
    "2026-10-03T18:13:00Z",
  );
  return guard;
}


describe("BUG-R9-16 committed transactions leave no empty stage/ folders", () => {
  it("removes the empty stage tree after a successful commit and keeps the evidence files", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(9));
    const input = preparation("tx-r9-stage", "conversation-1", "General/C", { candidateIndexSha256: sha256Bytes(bytes(2, 2)) });
    const guard = await advanceToIndexStaged(filesystem, input, "General/C", 2);
    expect([...memory.directories].filter((d) => d.startsWith("_transactions/tx-r9-stage/stage")).length).toBeGreaterThan(0);
    const result = await promoteConversationTransaction(filesystem, "tx-r9-stage", guard, "2026-10-03T18:14:00Z");
    expect(result.manifest.state).toBe("COMMITTED");
    expect(result.cleanupPendingPaths).toEqual([]);
    expect([...memory.directories].filter((d) => d.startsWith("_transactions/tx-r9-stage/stage")).sort()).toEqual([]);
    expect([...memory.files.keys()].filter((f) => f.startsWith("_transactions/tx-r9-stage/")).sort()).toEqual([
      "_transactions/tx-r9-stage/commit-evidence.json",
      "_transactions/tx-r9-stage/transaction.json",
    ]);
  });

  it("removeEmptyDirectory never removes a directory with content", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile("a/b/c.txt", bytes(1));
    expect(await filesystem.removeEmptyDirectory("a/b")).toBe(false);
    expect(await filesystem.removeEmptyDirectory("a/missing")).toBe(false);
    expect(memory.getFile("a/b/c.txt")).toEqual(bytes(1));
    await filesystem.removeFile("a/b/c.txt");
    expect(await filesystem.removeEmptyDirectory("a/b")).toBe(true);
    expect(memory.directories.has("a/b")).toBe(false);
  });
});
