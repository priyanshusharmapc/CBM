import { describe, expect, it } from "vitest";

import {
  markConversationTransactionVerified,
  prepareConversationTransaction,
  promoteConversationTransaction,
  readConversationTransactionManifest,
  recoverConversationTransaction,
  stageConversationTransactionArtifacts,
  stageConversationTransactionIndex,
  transactionManifestPath,
  type ConversationTransactionPreparation,
  type ConversationTransactionPreparationGuard,
  type ConversationTransactionPromotionGuard,
} from "../../src/archive/conversation-transaction.js";
import {
  FileSystemAccessArchiveAdapter,
  type ArchiveFileSystem,
} from "../../src/filesystem/file-system-access.js";
import {
  inspectSafeReplace,
  safeReplacePaths,
} from "../../src/filesystem/safe-replace.js";
import {
  readCanonicalArchiveIndexBytes,
  reconcileCanonicalArchiveIndexReplacement,
  selectCanonicalArchiveIndexOpenCandidate,
  stageCanonicalArchiveIndexBytes,
} from "../../src/index/archive-index-file.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);

describe("T011 canonical external Archive Index file", () => {
  it("stages canonical SQLite bytes under Index without browser-private authority", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const bytes = new Uint8Array([0x53, 0x51, 0x4c, 0x01]);

    const paths =
      await stageCanonicalArchiveIndexBytes(
        filesystem,
        bytes,
      );

    expect(paths.targetPath).toBe(
      "Index/Archive Index.sqlite",
    );
    expect(
      await inspectSafeReplace(filesystem, paths),
    ).toMatchObject({
      targetExists: false,
      stagedExists: true,
      previousExists: false,
      state: "staged-new-target",
    });

    await filesystem.copyFile(
      paths.stagedPath,
      paths.targetPath,
      { overwrite: true },
    );
    expect(
      await readCanonicalArchiveIndexBytes(filesystem),
    ).toEqual(bytes);
  });

  it("opens previous-only Index residue read-only for explicit Recovery", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(
      paths.previousPath,
      bytes(1),
    );

    const candidate =
      await selectCanonicalArchiveIndexOpenCandidate(
        filesystem,
        async (value) =>
          value.length === 1 &&
          value[0] === 1,
      );

    expect(candidate).toMatchObject({
      recoveryRequired: true,
      source: "previous",
    });
    expect(candidate.bytes).toEqual(bytes(1));
    expect(
      memory.getFile(paths.targetPath),
    ).toBeUndefined();
    expect(
      memory.getFile(paths.previousPath),
    ).toEqual(bytes(1));
  });

  it("restores the verified previous Index when the promoted target is corrupt", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(paths.targetPath, bytes(9));
    memory.setFile(paths.previousPath, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === 1 &&
        (candidate[0] === 1 || candidate[0] === 2),
    );

    expect(memory.getFile(paths.targetPath)).toEqual(bytes(1));
    expect(memory.getFile(paths.stagedPath)).toBeUndefined();
    expect(memory.getFile(paths.previousPath)).toBeUndefined();
  });

  it("does not mutate generic Index residue after the writer lease fence is lost", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(paths.targetPath, bytes(2));
    memory.setFile(paths.previousPath, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));
    let fenceChecks = 0;

    await expect(
      reconcileCanonicalArchiveIndexReplacement(
        filesystem,
        async (candidate) =>
          candidate.length === 1 &&
          (candidate[0] === 1 || candidate[0] === 2),
        async () => {
          fenceChecks += 1;
          throw new Error("injected writer lease loss");
        },
      ),
    ).rejects.toThrow("injected writer lease loss");

    expect(fenceChecks).toBe(1);
    expect(memory.getFile(paths.targetPath)).toEqual(bytes(2));
    expect(memory.getFile(paths.stagedPath)).toEqual(bytes(2));
    expect(memory.getFile(paths.previousPath)).toEqual(bytes(1));
  });

  it("keeps a verified promoted Index and cleans generic safe-replace residue", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(paths.targetPath, bytes(2));
    memory.setFile(paths.previousPath, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === 1 &&
        (candidate[0] === 1 || candidate[0] === 2),
    );

    expect(memory.getFile(paths.targetPath)).toEqual(bytes(2));
    expect(memory.getFile(paths.stagedPath)).toBeUndefined();
    expect(memory.getFile(paths.previousPath)).toBeUndefined();
  });

  it("enforces a bounded in-memory read of the canonical SQLite image", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile(
      "Index/Archive Index.sqlite",
      new Uint8Array([1, 2, 3, 4]),
    );
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);

    await expect(
      readCanonicalArchiveIndexBytes(filesystem, {
        maxBytes: 3,
      }),
    ).rejects.toThrow(
      "Archive Index exceeds the configured bounded read limit",
    );
  });

  it("keeps canonical index recovery evidence while a non-terminal transaction still owns it", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      CANONICAL_ARCHIVE_INDEX_PATH,
    );
    memory.setFile(paths.targetPath, bytes(2, 2));
    memory.setFile(paths.previousPath, bytes(7, 7));
    memory.setFile(paths.stagedPath, bytes(2, 2));
    memory.setFile(
      transactionManifestPath("tx-open-index"),
      manifestBytes({
        commitId: "tx-open-index",
        state: "PROMOTING",
        indexRecoveryEvidencePrepared: true,
        indexPromoted: false,
      }),
    );
    memory.setFile(
      transactionManifestPath("tx-done-index"),
      manifestBytes({
        commitId: "tx-done-index",
        state: "COMMITTED",
        indexRecoveryEvidencePrepared: true,
        indexPromoted: true,
      }),
    );

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === 2 &&
        candidate[0] === 2 &&
        candidate[1] === 2,
    );

    expect(memory.getFile(paths.targetPath)).toEqual(
      bytes(2, 2),
    );
    expect(memory.getFile(paths.previousPath)).toEqual(
      bytes(7, 7),
    );
    expect(memory.getFile(paths.stagedPath)).toEqual(
      bytes(2, 2),
    );
  });

  it("still cleans canonical index residue for terminal or unrelated transactions", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      CANONICAL_ARCHIVE_INDEX_PATH,
    );
    memory.setFile(paths.targetPath, bytes(2, 2));
    memory.setFile(paths.previousPath, bytes(7, 7));
    memory.setFile(paths.stagedPath, bytes(2, 2));
    memory.setFile(
      transactionManifestPath("tx-committed-index"),
      manifestBytes({
        commitId: "tx-committed-index",
        state: "COMMITTED",
        indexRecoveryEvidencePrepared: true,
        indexPromoted: true,
      }),
    );
    memory.setFile(
      transactionManifestPath("tx-aborted-index"),
      manifestBytes({
        commitId: "tx-aborted-index",
        state: "ABORTED",
        indexRecoveryEvidencePrepared: true,
        indexPromoted: true,
      }),
    );
    memory.setFile(
      transactionManifestPath("tx-prepared-other"),
      manifestBytes({
        commitId: "tx-prepared-other",
        state: "PREPARED",
        indexRecoveryEvidencePrepared: false,
        indexPromoted: false,
      }),
    );
    memory.directories.add("_transactions/..");
    memory.setFile(
      "transaction.json",
      manifestBytes({
        commitId: "..",
        state: "RECOVERY_REQUIRED",
        indexRecoveryEvidencePrepared: true,
        indexPromoted: true,
      }),
    );

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === 2 &&
        candidate[0] === 2 &&
        candidate[1] === 2,
    );

    expect(memory.getFile(paths.targetPath)).toEqual(
      bytes(2, 2),
    );
    expect(memory.getFile(paths.previousPath)).toBeUndefined();
    expect(memory.getFile(paths.stagedPath)).toBeUndefined();
    expect(memory.getFile("transaction.json")).toEqual(
      manifestBytes({
        commitId: "..",
        state: "RECOVERY_REQUIRED",
        indexRecoveryEvidencePrepared: true,
        indexPromoted: true,
      }),
    );
  });

  it("retains index rollback evidence when Recovery reconciles before an interrupted promotion", async () => {
    const root = "General/Probe";
    const targets = artifactTargets(root);
    const priorArtifact = bytes(1);
    const candidateArtifact = bytes(2);
    const priorIndex = bytes(7, 7);
    const candidateIndex = bytes(2, 2);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, priorArtifact);
    }
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      priorIndex,
    );
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const input = interruptedPromotionInput(
      "tx-index-promoted",
      "conversation-index-promoted",
      root,
    );
    const guard = await advanceInterruptedPromotion(
      filesystem,
      input,
      root,
    );
    const indexPaths = safeReplacePaths(
      CANONICAL_ARCHIVE_INDEX_PATH,
    );

    await expect(
      promoteConversationTransaction(
        filesystemFailingIndexReadback(filesystem),
        input.commitId,
        guard,
        "2026-10-03T18:14:00Z",
      ),
    ).rejects.toMatchObject({
      code: "PROMOTION_FAILED",
    });

    const interrupted =
      await readConversationTransactionManifest(
        filesystem,
        input.commitId,
      );
    expect(interrupted.state).toBe("RECOVERY_REQUIRED");
    expect(interrupted.indexPromoted).toBe(true);
    expect(
      interrupted.indexRecoveryEvidencePrepared,
    ).toBe(true);
    expect(memory.getFile(indexPaths.targetPath)).toEqual(
      candidateIndex,
    );
    expect(memory.getFile(indexPaths.previousPath)).toEqual(
      priorIndex,
    );
    expect(memory.getFile(indexPaths.stagedPath)).toEqual(
      candidateIndex,
    );

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === candidateIndex.length &&
        candidate.every(
          (value, index) => value === candidateIndex[index],
        ),
    );

    expect(memory.getFile(indexPaths.previousPath)).toEqual(
      priorIndex,
    );
    expect(memory.getFile(indexPaths.stagedPath)).toEqual(
      candidateIndex,
    );

    const recovered =
      await recoverConversationTransaction(
        filesystem,
        input.commitId,
        "2026-10-03T18:15:00Z",
      );
    const artifactBytes = targets.map(([, targetPath]) =>
      memory.getFile(targetPath),
    );
    const indexBytes = memory.getFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
    );
    const priorGeneration =
      artifactBytes.every(
        (value) =>
          value !== undefined &&
          bytesEqual(value, priorArtifact),
      ) && bytesEqual(indexBytes, priorIndex);
    const candidateGeneration =
      artifactBytes.every(
        (value) =>
          value !== undefined &&
          bytesEqual(value, candidateArtifact),
      ) && bytesEqual(indexBytes, candidateIndex);

    expect(
      recovered.state === "COMMITTED" ||
        recovered.state === "ABORTED",
    ).toBe(true);
    expect(priorGeneration || candidateGeneration).toBe(
      true,
    );
    expect(priorGeneration && candidateGeneration).toBe(
      false,
    );
  });
});

function bytesEqual(
  left: Uint8Array | undefined,
  right: Uint8Array,
): boolean {
  return (
    left !== undefined &&
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

function manifestBytes(input: {
  readonly commitId: string;
  readonly state: string;
  readonly indexRecoveryEvidencePrepared: boolean;
  readonly indexPromoted: boolean;
}): Uint8Array {
  return new TextEncoder().encode(
    `${JSON.stringify(
      {
        schemaVersion: 1,
        commitId: input.commitId,
        state: input.state,
        indexRecoveryEvidencePrepared:
          input.indexRecoveryEvidencePrepared,
        indexPromoted: input.indexPromoted,
      },
      null,
      2,
    )}\n`,
  );
}

function artifactTargets(root: string) {
  return [
    ["raw", `${root}/Raw Conversation.json`],
    ["normalized", `${root}/Normalized Conversation.json`],
    ["standard-markdown", `${root}/Conversation.md`],
    ["standard-docx", `${root}/Conversation.docx`],
    [
      "full-fidelity-markdown",
      `${root}/Conversation - Full Fidelity.md`,
    ],
    [
      "full-fidelity-docx",
      `${root}/Conversation - Full Fidelity.docx`,
    ],
  ] as const;
}

function interruptedPromotionInput(
  commitId: string,
  conversationId: string,
  root: string,
): ConversationTransactionPreparation {
  const candidateArtifact = bytes(2);
  const candidateIndex = bytes(2, 2);
  return {
    commitId,
    conversationId,
    runId: "run-1",
    startedAt: "2026-10-03T18:10:00Z",
    baseRevision: 1,
    candidateRevision: 2,
    baseRawSha256: "1".repeat(64),
    candidateRawSha256: sha256Bytes(candidateArtifact),
    baseIndexSha256: "2".repeat(64),
    candidateIndexSha256: sha256Bytes(candidateIndex),
    artifacts: artifactTargets(root).map(
      ([role, targetPath]) => ({
        role,
        targetPath,
        candidateSha256: sha256Bytes(candidateArtifact),
        expectedByteLength: 1,
      }),
    ),
  };
}

function promotionGuard(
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

async function advanceInterruptedPromotion(
  filesystem: FileSystemAccessArchiveAdapter,
  input: ConversationTransactionPreparation,
  root: string,
): Promise<
  ConversationTransactionPreparationGuard &
    ConversationTransactionPromotionGuard
> {
  const guard = promotionGuard(input);
  await prepareConversationTransaction(
    filesystem,
    input,
    guard,
  );
  await stageConversationTransactionArtifacts(
    filesystem,
    input.commitId,
    artifactTargets(root).map(([, targetPath]) => ({
      targetPath,
      chunks: [bytes(2)],
    })),
    "2026-10-03T18:11:00Z",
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
      evidenceIds: ["verification:as-001"],
    },
    "2026-10-03T18:12:00Z",
  );
  await stageConversationTransactionIndex(
    filesystem,
    input.commitId,
    bytes(2, 2),
    "2026-10-03T18:13:00Z",
  );
  return guard;
}

function filesystemFailingIndexReadback(
  filesystem: FileSystemAccessArchiveAdapter,
): ArchiveFileSystem {
  const indexPaths = safeReplacePaths(
    CANONICAL_ARCHIVE_INDEX_PATH,
  );
  const indexPathSet = new Set([
    indexPaths.targetPath,
    indexPaths.previousPath,
    indexPaths.stagedPath,
  ]);
  let indexComparisons = 0;
  return {
    authority: filesystem.authority,
    browserPrivateStateAuthoritative:
      filesystem.browserPrivateStateAuthoritative,
    cachedHandleAuthoritative:
      filesystem.cachedHandleAuthoritative,
    fileExists: (path) => filesystem.fileExists(path),
    directoryExists: (path) =>
      filesystem.directoryExists(path),
    listDirectory: (path) =>
      filesystem.listDirectory(path),
    ensureDirectory: (path) =>
      filesystem.ensureDirectory(path),
    readChunks: (path, options) =>
      filesystem.readChunks(path, options),
    writeChunks: (path, chunks, options) =>
      filesystem.writeChunks(path, chunks, options),
    createWritableStream: (path, options) =>
      filesystem.createWritableStream(path, options),
    removeFile: (path) => filesystem.removeFile(path),
    removeEmptyDirectory: (path) =>
      filesystem.removeEmptyDirectory(path),
    copyFile: (source, destination, options) =>
      filesystem.copyFile(source, destination, options),
    filesEqual: async (left, right, options) => {
      if (
        indexPathSet.has(left) ||
        indexPathSet.has(right)
      ) {
        indexComparisons += 1;
        if (indexComparisons === 3) {
          return false;
        }
      }
      return filesystem.filesEqual(left, right, options);
    },
  };
}
