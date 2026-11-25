import { describe, expect, it } from "vitest";

import {
  inspectConversationTransactionRecoveryHealth,
  reconcileConversationTransactionRecovery,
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
} from "../../src/archive/conversation-transaction.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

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

describe("T006 conversation transaction state machine", () => {
  it("requires positive writer coordination and matching base evidence at PREPARED", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-prepare-guard",
      "conversation-1",
      "General/C",
    );

    await expect(
      prepareConversationTransaction(
        filesystem,
        input,
        guardFor(input, {
          writerCoordinationValidated: false,
        }),
      ),
    ).rejects.toMatchObject({
      code: "WRITER_COORDINATION_REQUIRED",
    });

    await expect(
      prepareConversationTransaction(
        filesystem,
        input,
        guardFor(input, {
          baseIndexSha256: sha("7"),
        }),
      ),
    ).rejects.toMatchObject({
      code: "CONCURRENT_BASE_CHANGED",
    });

    expect(
      await filesystem.fileExists(
        "_transactions/tx-prepare-guard/transaction.json",
      ),
    ).toBe(false);
  });

  it("rejects a tampered durable artifact stage path before Recovery can delete an unrelated archive file", async () => {
    const root = "General/ManifestTamper";
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-manifest-path-tamper",
      "conversation-manifest-path-tamper",
      root,
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );

    const sentinelPath =
      "General/Protected/keep-me.txt";
    memory.setFile(
      sentinelPath,
      bytes(9, 9, 9),
    );
    const manifestPath =
      "_transactions/tx-manifest-path-tamper/transaction.json";
    const manifest = JSON.parse(
      new TextDecoder().decode(
        memory.getFile(manifestPath)!,
      ),
    ) as {
      artifacts: Array<Record<string, unknown>>;
    };
    manifest.artifacts[0]!.stagedPath =
      sentinelPath;
    memory.setFile(
      manifestPath,
      new TextEncoder().encode(
        JSON.stringify(manifest) + "\n",
      ),
    );

    await expect(
      recoverConversationTransaction(
        filesystem,
        input.commitId,
        "2026-10-03T18:12:00Z",
      ),
    ).rejects.toMatchObject({
      code: "DURABLE_MANIFEST_CORRUPT",
    });
    expect(
      memory.getFile(sentinelPath),
    ).toEqual(bytes(9, 9, 9));
  });

  it("rejects malformed durable revision, hash, recovery, and terminal-state fields", async () => {
    const root =
      "General/ManifestFieldTamper";
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-manifest-field-tamper",
      "conversation-manifest-field-tamper",
      root,
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );

    const manifestPath =
      "_transactions/tx-manifest-field-tamper/transaction.json";
    const original = new TextDecoder().decode(
      memory.getFile(manifestPath)!,
    );
    const mutations: Array<
      (value: Record<string, unknown>) => void
    > = [
      (value) => {
        value.candidateRevision = 99;
      },
      (value) => {
        value.candidateRawSha256 =
          "not-a-sha";
      },
      (value) => {
        value.recoveryPreparedTargets = [
          "General/Unexpected/Raw Conversation.json",
        ];
      },
      (value) => {
        value.state = "COMMITTED";
      },
    ];

    for (const mutate of mutations) {
      const value = JSON.parse(
        original,
      ) as Record<string, unknown>;
      mutate(value);
      memory.setFile(
        manifestPath,
        new TextEncoder().encode(
          JSON.stringify(value) + "\n",
        ),
      );
      await expect(
        readConversationTransactionManifest(
          filesystem,
          input.commitId,
        ),
      ).rejects.toMatchObject({
        code:
          "DURABLE_MANIFEST_CORRUPT",
      });
    }
  });

  it("stages all required current artifacts without mutating accepted targets", async () => {
    const root = "General/C";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-stage",
      "conversation-1",
      root,
      { baseRevision: 1 },
    );

    const prepared = await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );
    expect(prepared.state).toBe("PREPARED");

    const staged = await stageConversationTransactionArtifacts(
      filesystem,
      "tx-stage",
      candidates(root, 2),
      "2026-10-03T18:11:00Z",
    );

    expect(staged.state).toBe("STAGED");
    for (const artifact of staged.artifacts) {
      expect(memory.getFile(artifact.targetPath)).toEqual(bytes(1));
      expect(memory.getFile(artifact.stagedPath)).toEqual(bytes(2));
    }
  });

  it("rejects same-size staged artifact bytes whose SHA-256 does not match the prepared manifest", async () => {
    const root = "General/HashMismatch";
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-artifact-hash-mismatch",
      "conversation-hash-mismatch",
      root,
      { candidateValue: 3 },
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );

    await expect(
      stageConversationTransactionArtifacts(
        filesystem,
        input.commitId,
        candidates(root, 2),
        "2026-10-03T18:11:00Z",
      ),
    ).rejects.toMatchObject({
      code: "STAGE_HASH_MISMATCH",
    });

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          input.commitId,
        )
      ).state,
    ).toBe("PREPARED");
  });

  it("rejects a candidate Archive Index image whose SHA-256 does not match the prepared manifest", async () => {
    const root = "General/IndexHashMismatch";
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-index-hash-mismatch",
      "conversation-index-hash-mismatch",
      root,
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      input.commitId,
      candidates(root, 2),
      "2026-10-03T18:11:00Z",
    );
    await markConversationTransactionVerified(
      filesystem,
      input.commitId,
      verifiedGate,
      "2026-10-03T18:12:00Z",
    );

    await expect(
      stageConversationTransactionIndex(
        filesystem,
        input.commitId,
        bytes(3, 3),
        "2026-10-03T18:13:00Z",
      ),
    ).rejects.toMatchObject({
      code: "STAGE_HASH_MISMATCH",
    });

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          input.commitId,
        )
      ).state,
    ).toBe("VERIFIED");
    expect(
      memory.getFile(`${CANONICAL_ARCHIVE_INDEX_PATH}.next`),
    ).toBeUndefined();
  });

  it("refuses verification closure until every required gate passes with evidence", async () => {
    const root = "General/C";
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-gate",
      "conversation-1",
      root,
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      "tx-gate",
      candidates(root, 2),
      "2026-10-03T18:11:00Z",
    );

    await expect(
      markConversationTransactionVerified(
        filesystem,
        "tx-gate",
        {
          ...verifiedGate,
          independentVerificationPassed: false,
        },
        "2026-10-03T18:12:00Z",
      ),
    ).rejects.toMatchObject({
      code: "VERIFICATION_GATE_FAILED",
    });

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          "tx-gate",
        )
      ).state,
    ).toBe("STAGED");
  });

  it("commits current artifacts and SQLite independently while retaining recovery evidence", async () => {
    const root = "General/C";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-commit",
      "conversation-1",
      root,
      { baseRevision: 1 },
    );
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );

    const result = await promoteConversationTransaction(
      filesystem,
      "tx-commit",
      guard,
      "2026-10-03T18:14:00Z",
    );

    expect(result.manifest.state).toBe("COMMITTED");
    expect(result.cleanupPendingPaths).toEqual([]);
    for (const artifact of result.manifest.artifacts) {
      expect(memory.getFile(artifact.targetPath)).toEqual(bytes(2));
      expect(memory.getFile(artifact.previousPath)).toBeUndefined();
      expect(memory.getFile(artifact.stagedPath)).toBeUndefined();
    }
    expect(
      memory.getFile(
        root + "/Revisions/Revision 0001/Raw Conversation.json",
      ),
    ).toEqual(bytes(1));
    expect(
      memory.getFile(
        root + "/Revisions/Revision 0001/revision-manifest.json",
      ),
    ).toBeDefined();
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(
      bytes(2, 2),
    );
    expect(
      memory.getFile(`${CANONICAL_ARCHIVE_INDEX_PATH}.prev`),
    ).toBeUndefined();
    expect(
      memory.getFile(transactionCommitEvidencePath("tx-commit")),
    ).toBeDefined();
  });

  it("rechecks the accepted base immediately before promotion", async () => {
    const root = "General/C";
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-cas",
      "conversation-1",
      root,
    );
    await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );

    await expect(
      promoteConversationTransaction(
        filesystem,
        "tx-cas",
        guardFor(input, {
          baseRevision: 1,
          baseRawSha256: sha("1"),
          baseIndexSha256: sha("2"),
        }),
        "2026-10-03T18:14:00Z",
      ),
    ).rejects.toMatchObject({
      code: "CONCURRENT_BASE_CHANGED",
    });

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          "tx-cas",
        )
      ).state,
    ).toBe("INDEX_STAGED");
  });

  it("stops canonical artifact promotion when the writer lease fence is lost mid-promotion", async () => {
    const root = "General/LeaseFenceArtifact";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-lease-fence-artifact",
      "conversation-lease-fence-artifact",
      root,
      { baseRevision: 1 },
    );
    await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );

    const baseGuard = guardFor(input);
    let leaseFenceChecks = 0;
    const guard = {
      observeAcceptedBase:
        baseGuard.observeAcceptedBase.bind(baseGuard),
      async assertWriterLeaseHeld() {
        leaseFenceChecks += 1;
        if (leaseFenceChecks === 2) {
          throw new Error("injected writer lease loss");
        }
      },
    };

    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-03T18:14:00Z",
      ),
    ).rejects.toMatchObject({
      code: "PROMOTION_FAILED",
    });

    expect(leaseFenceChecks).toBe(2);
    expect(memory.getFile(targets[0][1])).toEqual(bytes(2));
    expect(memory.getFile(targets[1][1])).toEqual(bytes(1));
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(
      bytes(7, 7),
    );
    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          input.commitId,
        )
      ).state,
    ).toBe("RECOVERY_REQUIRED");
  });

  it("fences canonical Index promotion after all artifact replacements", async () => {
    const root = "General/LeaseFenceIndex";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-lease-fence-index",
      "conversation-lease-fence-index",
      root,
      { baseRevision: 1 },
    );
    await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );

    const baseGuard = guardFor(input);
    let leaseFenceChecks = 0;
    const guard = {
      observeAcceptedBase:
        baseGuard.observeAcceptedBase.bind(baseGuard),
      async assertWriterLeaseHeld() {
        leaseFenceChecks += 1;
        if (leaseFenceChecks === targets.length + 1) {
          throw new Error("injected writer lease loss before index");
        }
      },
    };

    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-03T18:14:00Z",
      ),
    ).rejects.toMatchObject({
      code: "PROMOTION_FAILED",
    });

    expect(leaseFenceChecks).toBe(targets.length + 1);
    for (const [, targetPath] of targets) {
      expect(memory.getFile(targetPath)).toEqual(bytes(2));
    }
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(
      bytes(7, 7),
    );
  });

  it("cleans safe-replace residue when recovery reopens an already COMMITTED transaction", async () => {
    const root = "General/CommittedResidue";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-committed-residue",
      "conversation-committed-residue",
      root,
      { baseRevision: 1 },
    );
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );
    const committed = await promoteConversationTransaction(
      filesystem,
      input.commitId,
      guard,
      "2026-10-03T18:14:00Z",
    );
    expect(committed.manifest.state).toBe("COMMITTED");

    const nonRawArtifact =
      committed.manifest.artifacts.find(
        (artifact) => artifact.role === "normalized",
      );
    expect(nonRawArtifact).toBeDefined();

    memory.setFile(
      committed.manifest.artifacts[0]!.stagedPath,
      bytes(2),
    );
    memory.setFile(
      nonRawArtifact!.previousPath,
      bytes(1),
    );
    memory.setFile(
      `${CANONICAL_ARCHIVE_INDEX_PATH}.next`,
      bytes(2, 2),
    );
    memory.setFile(
      `${CANONICAL_ARCHIVE_INDEX_PATH}.prev`,
      bytes(7, 7),
    );

    const recovered = await recoverConversationTransaction(
      filesystem,
      input.commitId,
      "2026-10-03T18:15:00Z",
    );

    expect(recovered.state).toBe("COMMITTED");
    expect(
      memory.getFile(
        committed.manifest.artifacts[0]!.stagedPath,
      ),
    ).toBeUndefined();
    expect(
      memory.getFile(nonRawArtifact!.previousPath),
    ).toBeUndefined();
    expect(
      memory.getFile(
        `${CANONICAL_ARCHIVE_INDEX_PATH}.next`,
      ),
    ).toBeUndefined();
    expect(
      memory.getFile(
        `${CANONICAL_ARCHIVE_INDEX_PATH}.prev`,
      ),
    ).toBeUndefined();
  });

  it("promotes a reorganization from the old accepted Raw source and durably cleans obsolete current paths", async () => {
    const oldRoot = "General/Before Move";
    const newRoot = "Projects/Project Two/Conversations/After Move";
    const oldTargets = targetsFor(oldRoot);
    const newTargets = targetsFor(newRoot);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of oldTargets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const base = preparation(
      "tx-reorganization",
      "conversation-reorganization",
      newRoot,
      {
        baseRevision: 1,
        baseRawSha256: sha256Bytes(bytes(1)),
      },
    );
    const input: ConversationTransactionPreparation = {
      ...base,
      baseRawSourcePath: oldRoot + "/Raw Conversation.json",
      obsoleteAcceptedPaths: oldTargets.map(([, targetPath]) => targetPath),
    };
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      newRoot,
      2,
    );
    const cleanupFailurePath =
      oldRoot + "/Normalized Conversation.json";
    memory.setFaults({
      failRemoveFor: new Set([cleanupFailurePath]),
    });

    const committed = await promoteConversationTransaction(
      filesystem,
      input.commitId,
      guard,
      "2026-10-03T18:14:00Z",
    );

    expect(committed.manifest.state).toBe("COMMITTED");
    expect(committed.cleanupPendingPaths).toContain(
      cleanupFailurePath,
    );
    expect(
      memory.getFile(
        newRoot + "/Revisions/Revision 0001/Raw Conversation.json",
      ),
    ).toEqual(bytes(1));
    for (const [, targetPath] of newTargets) {
      expect(memory.getFile(targetPath)).toEqual(bytes(2));
    }
    expect(memory.getFile(cleanupFailurePath)).toEqual(bytes(1));
    expect(
      memory.getFile(oldRoot + "/Raw Conversation.json"),
    ).toBeUndefined();

    memory.clearFaults();
    const recovered = await recoverConversationTransaction(
      filesystem,
      input.commitId,
      "2026-10-03T18:15:00Z",
    );
    expect(recovered.state).toBe("COMMITTED");
    expect(memory.getFile(cleanupFailurePath)).toBeUndefined();
  });

  it("carries the retained Raw window into the new conversation root during reorganization", async () => {
    const oldRoot = "General/Reorganization History";
    const newRoot =
      "Projects/Project Two/Conversations/Reorganization History";
    const oldTargets = targetsFor(oldRoot);
    const newTargets = targetsFor(newRoot);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of oldTargets) {
      memory.setFile(targetPath, bytes(2));
    }
    const oldRevisionOneRaw =
      oldRoot +
      "/Revisions/Revision 0001/Raw Conversation.json";
    const oldRevisionOneManifest =
      oldRoot +
      "/Revisions/Revision 0001/revision-manifest.json";
    memory.setFile(oldRevisionOneRaw, bytes(1));
    memory.setFile(
      oldRevisionOneManifest,
      new TextEncoder().encode(
        JSON.stringify({
          schemaVersion: 1,
          conversationId: "conversation-reorganization-history",
          revisionNumber: 1,
          rawSha256: sha256Bytes(bytes(1)),
          rawPath: oldRevisionOneRaw,
          sourceRawPath:
            oldRoot + "/Raw Conversation.json",
          retainedAt: "2026-10-03T17:00:00Z",
          firstRetainingCommitId:
            "tx-prior-revision-two",
        }) + "\n",
      ),
    );
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      bytes(7, 7),
    );
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const base = preparation(
      "tx-reorganization-history",
      "conversation-reorganization-history",
      newRoot,
      {
        baseRevision: 2,
        baseRawSha256: sha256Bytes(bytes(2)),
        candidateValue: 3,
        candidateIndexSha256:
          sha256Bytes(bytes(3, 3)),
      },
    );
    const input: ConversationTransactionPreparation = {
      ...base,
      baseRawSourcePath:
        oldRoot + "/Raw Conversation.json",
      obsoleteAcceptedPaths:
        oldTargets.map(([, targetPath]) => targetPath),
    };
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      newRoot,
      3,
    );

    const committed =
      await promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-03T18:14:20Z",
      );

    expect(committed.manifest.state).toBe("COMMITTED");
    for (const [, targetPath] of newTargets) {
      expect(memory.getFile(targetPath)).toEqual(bytes(3));
    }
    expect(
      memory.getFile(
        newRoot +
          "/Revisions/Revision 0002/Raw Conversation.json",
      ),
    ).toEqual(bytes(2));
    expect(
      memory.getFile(
        newRoot +
          "/Revisions/Revision 0001/Raw Conversation.json",
      ),
    ).toEqual(bytes(1));
    const relocatedManifestBytes =
      memory.getFile(
        newRoot +
          "/Revisions/Revision 0001/revision-manifest.json",
      );
    expect(relocatedManifestBytes).toBeDefined();
    const relocatedManifest = JSON.parse(
      new TextDecoder().decode(relocatedManifestBytes),
    ) as {
      rawPath: string;
      rawSha256: string;
      conversationId: string;
      revisionNumber: number;
    };
    expect(relocatedManifest).toMatchObject({
      conversationId:
        "conversation-reorganization-history",
      revisionNumber: 1,
      rawSha256: sha256Bytes(bytes(1)),
      rawPath:
        newRoot +
        "/Revisions/Revision 0001/Raw Conversation.json",
    });
  });

  it("rejects a relocation whose declared base Raw source does not match the accepted base hash", async () => {
    const oldRoot = "General/Relocation Source Drift";
    const newRoot = "Projects/Project Two/Conversations/Relocation Source Drift";
    const oldTargets = targetsFor(oldRoot);
    const newTargets = targetsFor(newRoot);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of oldTargets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(
      oldRoot + "/Raw Conversation.json",
      bytes(9),
    );
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      bytes(7, 7),
    );
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const base = preparation(
      "tx-reorganization-source-drift",
      "conversation-reorganization-source-drift",
      newRoot,
      {
        baseRevision: 1,
        baseRawSha256: sha256Bytes(bytes(1)),
      },
    );
    const input: ConversationTransactionPreparation = {
      ...base,
      baseRawSourcePath:
        oldRoot + "/Raw Conversation.json",
      obsoleteAcceptedPaths:
        oldTargets.map(([, targetPath]) => targetPath),
    };
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      newRoot,
      2,
    );

    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-03T18:14:30Z",
      ),
    ).rejects.toMatchObject({
      code: "PROMOTION_FAILED",
    });

    for (const [, targetPath] of newTargets) {
      expect(memory.getFile(targetPath)).toBeUndefined();
    }
    expect(
      memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH),
    ).toEqual(bytes(7, 7));
    expect(
      memory.getFile(oldRoot + "/Raw Conversation.json"),
    ).toEqual(bytes(9));
  });

  it("preserves safe relocation retention evidence when interrupted promotion rolls back", async () => {
    const oldRoot = "General/Reorganization Rollback";
    const newRoot =
      "Projects/Project Two/Conversations/Reorganization Rollback";
    const oldTargets = targetsFor(oldRoot);
    const newTargets = targetsFor(newRoot);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of oldTargets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      bytes(7, 7),
    );
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const base = preparation(
      "tx-reorganization-rollback",
      "conversation-reorganization-rollback",
      newRoot,
      {
        baseRevision: 1,
        baseRawSha256: sha256Bytes(bytes(1)),
      },
    );
    const input: ConversationTransactionPreparation = {
      ...base,
      baseRawSourcePath:
        oldRoot + "/Raw Conversation.json",
      obsoleteAcceptedPaths:
        oldTargets.map(([, targetPath]) => targetPath),
    };
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      newRoot,
      2,
    );
    memory.setFaults({
      partialWriteFailureFor:
        new Set([newTargets[1]![1]]),
    });

    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-03T18:14:40Z",
      ),
    ).rejects.toMatchObject({
      code: "PROMOTION_FAILED",
    });
    expect(
      memory.getFile(
        newRoot +
          "/Revisions/Revision 0001/Raw Conversation.json",
      ),
    ).toEqual(bytes(1));

    memory.clearFaults();
    const recovered =
      await recoverConversationTransaction(
        filesystem,
        input.commitId,
        "2026-10-03T18:15:40Z",
      );
    expect(recovered.state).toBe("ABORTED");
    expect(
      memory.getFile(
        newRoot +
          "/Revisions/Revision 0001/Raw Conversation.json",
      ),
    ).toEqual(bytes(1));
    expect(
      memory.getFile(
        newRoot +
          "/Revisions/Revision 0001/revision-manifest.json",
      ),
    ).toBeDefined();
    for (const [, targetPath] of oldTargets) {
      expect(memory.getFile(targetPath)).toEqual(bytes(1));
    }
    expect(
      memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH),
    ).toEqual(bytes(7, 7));
  });

  it("recovers an interrupted promotion back to the prior accepted state", async () => {
    const root = "General/C";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-recover",
      "conversation-1",
      root,
      { baseRevision: 1 },
    );
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );

    memory.setFaults({
      partialWriteFailureFor: new Set([targets[1][1]]),
    });

    await expect(
      promoteConversationTransaction(
        filesystem,
        "tx-recover",
        guard,
        "2026-10-03T18:14:00Z",
      ),
    ).rejects.toMatchObject({ code: "PROMOTION_FAILED" });

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          "tx-recover",
        )
      ).state,
    ).toBe("RECOVERY_REQUIRED");

    memory.clearFaults();
    const recovered = await recoverConversationTransaction(
      filesystem,
      "tx-recover",
      "2026-10-03T18:15:00Z",
    );

    expect(recovered.state).toBe("ABORTED");
    expect(recovered.recoveryAction).toBe(
      "restored-prior-accepted-state",
    );
    for (const [, targetPath] of targets) {
      expect(memory.getFile(targetPath)).toEqual(bytes(1));
    }
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(
      bytes(7, 7),
    );
  });

  it("keeps an earlier committed conversation accepted when a different later conversation fails", async () => {
    const firstRoot = "General/First";
    const laterRoot = "General/Later";
    const firstTargets = targetsFor(firstRoot);
    const laterTargets = targetsFor(laterRoot);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    const firstInput = preparation(
      "tx-first",
      "conversation-1",
      firstRoot,
    );
    const firstGuard = await advanceToIndexStaged(
      filesystem,
      firstInput,
      firstRoot,
      2,
    );
    const first = await promoteConversationTransaction(
      filesystem,
      "tx-first",
      firstGuard,
      "2026-10-03T18:14:00Z",
    );
    expect(first.manifest.state).toBe("COMMITTED");

    const firstRaw = memory.getFile(firstTargets[0][1]);
    const firstIndex = memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH);

    const laterInput = preparation(
      "tx-later",
      "conversation-2",
      laterRoot,
      {
        baseIndexSha256:
          sha256Bytes(bytes(2, 2)),
        candidateValue: 3,
      },
    );
    const laterGuard = await advanceToIndexStaged(
      filesystem,
      laterInput,
      laterRoot,
      3,
    );
    memory.setFaults({
      partialWriteFailureFor: new Set([laterTargets[2][1]]),
    });

    await expect(
      promoteConversationTransaction(
        filesystem,
        "tx-later",
        laterGuard,
        "2026-10-03T18:16:00Z",
      ),
    ).rejects.toMatchObject({ code: "PROMOTION_FAILED" });

    expect(
      (
        await readConversationTransactionManifest(
          filesystem,
          "tx-first",
        )
      ).state,
    ).toBe("COMMITTED");
    expect(memory.getFile(firstTargets[0][1])).toEqual(firstRaw);
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(
      firstIndex,
    );
  });

  it("can explicitly abort a pre-promotion transaction without touching accepted state", async () => {
    const root = "General/C";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-abort",
      "conversation-1",
      root,
      { baseRevision: 1 },
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      "tx-abort",
      candidates(root, 2),
      "2026-10-03T18:11:00Z",
    );

    const aborted = await abortConversationTransaction(
      filesystem,
      "tx-abort",
      "2026-10-03T18:12:00Z",
    );
    expect(aborted.state).toBe("ABORTED");
    for (const artifact of aborted.artifacts) {
      expect(memory.getFile(artifact.targetPath)).toEqual(bytes(1));
      expect(memory.getFile(artifact.stagedPath)).toBeUndefined();
    }
  });
  it("does not restore unverified .prev residue when recovery snapshot preparation fails", async () => {
    const root = "General/CrashBeforePreviousVerified";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1, 2, 3, 4));
    }
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-prev-copy-crash",
      "conversation-prev-copy-crash",
      root,
      { baseRevision: 1 },
    );
    const guard = await advanceToIndexStaged(
      filesystem,
      input,
      root,
      2,
    );

    const firstTarget = targets[0][1];
    memory.setFaults({
      partialWriteFailureFor: new Set([
        `${firstTarget}.prev`,
      ]),
    });

    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-03T18:14:00Z",
      ),
    ).rejects.toMatchObject({ code: "PROMOTION_FAILED" });

    const failed =
      await readConversationTransactionManifest(
        filesystem,
        input.commitId,
      );
    expect(failed.state).toBe("RECOVERY_REQUIRED");
    expect(failed.recoveryPreparedTargets).not.toContain(
      firstTarget,
    );
    expect(memory.getFile(firstTarget)).toEqual(
      bytes(1, 2, 3, 4),
    );
    expect(memory.getFile(`${firstTarget}.prev`)).toBeDefined();

    memory.clearFaults();
    const recovered = await recoverConversationTransaction(
      filesystem,
      input.commitId,
      "2026-10-03T18:15:00Z",
    );

    expect(recovered.state).toBe("ABORTED");
    expect(memory.getFile(firstTarget)).toEqual(
      bytes(1, 2, 3, 4),
    );
    expect(memory.getFile(`${firstTarget}.prev`)).toBeUndefined();
  });


  it("recovers a crash while replacing the durable transaction manifest", async () => {
    const root = "General/ControlManifestCrash";
    const targets = targetsFor(root);
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targets) {
      memory.setFile(targetPath, bytes(1));
    }
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(
      "tx-control-crash",
      "conversation-control-crash",
      root,
      { baseRevision: 1 },
    );
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );

    const manifestPath =
      "_transactions/tx-control-crash/transaction.json";
    memory.setFaults({
      partialWriteFailureFor: new Set([
        `${manifestPath}.prev`,
      ]),
    });

    await expect(
      stageConversationTransactionArtifacts(
        filesystem,
        input.commitId,
        candidates(root, 2),
        "2026-10-03T18:11:00Z",
      ),
    ).rejects.toThrow("injected partial write failure");

    memory.clearFaults();
    const recoveredControl =
      await readConversationTransactionManifest(
        filesystem,
        input.commitId,
      );

    expect(recoveredControl.state).toBe("PREPARED");
    expect(
      memory.getFile(`${manifestPath}.next`),
    ).toBeUndefined();
    expect(
      memory.getFile(`${manifestPath}.prev`),
    ).toBeUndefined();

    const aborted = await recoverConversationTransaction(
      filesystem,
      input.commitId,
      "2026-10-03T18:12:00Z",
    );
    expect(aborted.state).toBe("ABORTED");
    for (const artifact of aborted.artifacts) {
      expect(memory.getFile(artifact.targetPath)).toEqual(
        bytes(1),
      );
      expect(memory.getFile(artifact.stagedPath)).toBeUndefined();
    }
  });


});

function decodeControl(file: Uint8Array | undefined): Record<string, unknown> {
  if (file === undefined) {
    throw new Error("missing control bytes");
  }
  return JSON.parse(new TextDecoder().decode(file)) as Record<string, unknown>;
}

function encodeControl(value: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`);
}

async function crashRetainedPreviousManifest(
  commitId: string,
  conversationId: string,
  root: string,
) {
  const memory = new MemoryFileSystemAccess();
  for (const [, targetPath] of targetsFor(root)) {
    memory.setFile(targetPath, bytes(4));
  }
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  const input = preparation(commitId, conversationId, root, {
    baseRevision: 1,
  });
  await prepareConversationTransaction(
    filesystem,
    input,
    guardFor(input),
  );
  const manifestPath = `_transactions/${commitId}/transaction.json`;
  const prepared = memory.getFile(manifestPath);
  memory.setFaults({
    failRemoveFor: new Set([`${manifestPath}.prev`]),
  });
  await expect(
    stageConversationTransactionArtifacts(
      filesystem,
      commitId,
      candidates(root, 2),
      "2026-10-03T18:11:00Z",
    ),
  ).rejects.toThrow("injected remove failure");
  memory.clearFaults();
  return {
    memory,
    filesystem,
    manifestPath,
    prepared,
    root,
  };
}

async function crashFirstManifestTarget(
  commitId: string,
  conversationId: string,
  root: string,
) {
  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  const input = preparation(commitId, conversationId, root);
  const manifestPath = `_transactions/${commitId}/transaction.json`;
  memory.setFaults({
    partialWriteFailureFor: new Set([manifestPath]),
  });
  await expect(
    prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    ),
  ).rejects.toThrow("injected partial write failure");
  memory.clearFaults();
  return { memory, filesystem, manifestPath, root };
}

describe("durable manifest residue repairs", () => {
  it("F1-CONTROL-CLEANUP-NEXT-REMOVED-PREV-RETAINED keeps the verified staged manifest without inspection mutation", async () => {
    const commitId = "tx-f1-cleanup-prev";
    const root = "General/F1CleanupPrev";
    const crashed = await crashRetainedPreviousManifest(
      commitId,
      "conversation-f1",
      root,
    );
    const { memory, filesystem, manifestPath, prepared } = crashed;
    const staged = memory.getFile(manifestPath);
    const retainedPrev = memory.getFile(`${manifestPath}.prev`);

    expect(prepared).toBeDefined();
    expect(staged).toBeDefined();
    expect(decodeControl(prepared).state).toBe("PREPARED");
    expect(decodeControl(staged).state).toBe("STAGED");
    expect(retainedPrev).toEqual(prepared);
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();
    expect(
      memory.getFile(
        `_transactions/${commitId}/stage/${root}/Raw Conversation.json`,
      ),
    ).toBeDefined();

    const health = await inspectConversationTransactionRecoveryHealth(
      filesystem,
    );
    expect(health).toEqual({
      ready: false,
      transactionCount: 1,
      pendingCommitIds: [commitId],
      cleanupCommitIds: [],
    });
    expect(memory.getFile(manifestPath)).toEqual(staged);
    expect(memory.getFile(`${manifestPath}.prev`)).toEqual(prepared);
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toEqual(bytes(4));
    }

    const finished = await readConversationTransactionManifest(
      filesystem,
      commitId,
    );
    expect(finished.state).toBe("STAGED");
    expect(memory.getFile(manifestPath)).toEqual(staged);
    expect(memory.getFile(`${manifestPath}.prev`)).toBeUndefined();
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toEqual(bytes(4));
    }

    const recovered = await reconcileConversationTransactionRecovery(
      filesystem,
      "2026-10-03T18:12:00Z",
    );
    expect(recovered).toEqual({
      ready: true,
      transactionCount: 1,
      pendingCommitIds: [],
      cleanupCommitIds: [],
    });
    expect(
      (await readConversationTransactionManifest(filesystem, commitId)).state,
    ).toBe("ABORTED");
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toEqual(bytes(4));
      expect(memory.getFile(`${targetPath}.prev`)).toBeUndefined();
    }
  });

  it("F1-CONTROL-CLEANUP-VERIFIED-TO-INDEX-STAGED removes only previous residue", async () => {
    const commitId = "tx-f1-verified-index-staged";
    const root = "General/F1VerifiedIndexStaged";
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targetsFor(root)) {
      memory.setFile(targetPath, bytes(4));
    }
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const input = preparation(commitId, "conversation-f1-index", root, {
      baseRevision: 1,
    });
    await prepareConversationTransaction(
      filesystem,
      input,
      guardFor(input),
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      commitId,
      candidates(root, 2),
      "2026-10-03T18:11:00Z",
    );
    await markConversationTransactionVerified(
      filesystem,
      commitId,
      verifiedGate,
      "2026-10-03T18:12:00Z",
    );
    const manifestPath = `_transactions/${commitId}/transaction.json`;
    const verified = memory.getFile(manifestPath);
    const indexStagedPath = `${CANONICAL_ARCHIVE_INDEX_PATH}.next`;
    memory.setFaults({
      failRemoveFor: new Set([`${manifestPath}.prev`]),
    });
    await expect(
      stageConversationTransactionIndex(
        filesystem,
        commitId,
        bytes(2, 2),
        "2026-10-03T18:13:00Z",
      ),
    ).rejects.toThrow("injected remove failure");
    memory.clearFaults();

    const indexed = memory.getFile(manifestPath);
    const retainedPrev = memory.getFile(`${manifestPath}.prev`);
    const indexTarget = memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH);
    const indexStaged = memory.getFile(indexStagedPath);
    const indexPrev = memory.getFile(
      `${CANONICAL_ARCHIVE_INDEX_PATH}.prev`,
    );
    expect(verified).toBeDefined();
    expect(indexed).toBeDefined();
    expect(indexStaged).toBeDefined();
    expect(decodeControl(verified).state).toBe("VERIFIED");
    expect(decodeControl(indexed).state).toBe("INDEX_STAGED");
    expect(retainedPrev).toEqual(verified);
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();

    const health = await inspectConversationTransactionRecoveryHealth(
      filesystem,
    );
    expect(health).toEqual({
      ready: false,
      transactionCount: 1,
      pendingCommitIds: [commitId],
      cleanupCommitIds: [],
    });
    expect(memory.getFile(manifestPath)).toEqual(indexed);
    expect(memory.getFile(`${manifestPath}.prev`)).toEqual(verified);
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(indexTarget);
    expect(memory.getFile(indexStagedPath)).toEqual(indexStaged);
    expect(
      memory.getFile(`${CANONICAL_ARCHIVE_INDEX_PATH}.prev`),
    ).toEqual(indexPrev);
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toEqual(bytes(4));
    }

    const finished = await readConversationTransactionManifest(
      filesystem,
      commitId,
    );
    expect(finished.state).toBe("INDEX_STAGED");
    expect(memory.getFile(manifestPath)).toEqual(indexed);
    expect(memory.getFile(`${manifestPath}.prev`)).toBeUndefined();
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();
    expect(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(indexTarget);
    expect(memory.getFile(indexStagedPath)).toEqual(indexStaged);
    expect(
      memory.getFile(`${CANONICAL_ARCHIVE_INDEX_PATH}.prev`),
    ).toEqual(indexPrev);
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toEqual(bytes(4));
    }

    const beforeRecovery =
      await inspectConversationTransactionRecoveryHealth(filesystem);
    expect(beforeRecovery.ready).toBe(false);
    expect(beforeRecovery.pendingCommitIds).toEqual([commitId]);

    const recovered = await recoverConversationTransaction(
      filesystem,
      commitId,
      "2026-10-03T18:14:00Z",
    );
    expect(recovered.state).toBe("ABORTED");
    expect(await inspectConversationTransactionRecoveryHealth(filesystem)).toEqual({
      ready: true,
      transactionCount: 1,
      pendingCommitIds: [],
      cleanupCommitIds: [],
    });
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toEqual(bytes(4));
    }
  });

  it("F2-FIRST-MANIFEST-PARTIAL-TARGET-DISCARDS-NEXT reapplies the staged manifest only after inspection", async () => {
    const commitId = "tx-f2-partial-target";
    const root = "General/F2PartialTarget";
    const crashed = await crashFirstManifestTarget(
      commitId,
      "conversation-f2",
      root,
    );
    const { memory, filesystem, manifestPath } = crashed;
    const torn = memory.getFile(manifestPath);
    const stagedNext = memory.getFile(`${manifestPath}.next`);

    expect(torn).toBeDefined();
    expect(stagedNext).toBeDefined();
    expect(memory.getFile(`${manifestPath}.prev`)).toBeUndefined();
    expect(() => decodeControl(torn)).toThrow();
    expect(decodeControl(stagedNext).state).toBe("PREPARED");
    expect(decodeControl(stagedNext).commitId).toBe(commitId);
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toBeUndefined();
    }

    const health = await inspectConversationTransactionRecoveryHealth(
      filesystem,
    );
    expect(health).toEqual({
      ready: false,
      transactionCount: 1,
      pendingCommitIds: [commitId],
      cleanupCommitIds: [],
    });
    expect(memory.getFile(manifestPath)).toEqual(torn);
    expect(memory.getFile(`${manifestPath}.next`)).toEqual(stagedNext);
    expect(memory.getFile(`${manifestPath}.prev`)).toBeUndefined();

    const finished = await readConversationTransactionManifest(
      filesystem,
      commitId,
    );
    expect(finished.state).toBe("PREPARED");
    expect(memory.getFile(manifestPath)).toEqual(stagedNext);
    expect(memory.getFile(`${manifestPath}.next`)).toBeUndefined();
    expect(memory.getFile(`${manifestPath}.prev`)).toBeUndefined();
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toBeUndefined();
    }

    const aborted = await recoverConversationTransaction(
      filesystem,
      commitId,
      "2026-10-03T18:12:00Z",
    );
    expect(aborted.state).toBe("ABORTED");
    for (const [, targetPath] of targetsFor(root)) {
      expect(memory.getFile(targetPath)).toBeUndefined();
    }
  });

  it("retains durable manifest bytes when identity or state rank conflicts", async () => {
    const identity = await crashRetainedPreviousManifest(
      "tx-f1-identity-conflict",
      "conversation-f1-identity",
      "General/F1Identity",
    );
    const previous = decodeControl(
      identity.memory.getFile(`${identity.manifestPath}.prev`),
    );
    previous.conversationId = "conversation-other";
    const conflictPrev = encodeControl(previous);
    identity.memory.setFile(`${identity.manifestPath}.prev`, conflictPrev);
    const identityTarget = identity.memory.getFile(identity.manifestPath);
    await expect(
      inspectConversationTransactionRecoveryHealth(identity.filesystem),
    ).rejects.toMatchObject({ code: "DURABLE_MANIFEST_CORRUPT" });
    await expect(
      readConversationTransactionManifest(
        identity.filesystem,
        "tx-f1-identity-conflict",
      ),
    ).rejects.toMatchObject({ code: "DURABLE_MANIFEST_CORRUPT" });
    expect(identity.memory.getFile(identity.manifestPath)).toEqual(
      identityTarget,
    );
    expect(
      identity.memory.getFile(`${identity.manifestPath}.prev`),
    ).toEqual(conflictPrev);
    expect(
      identity.memory.getFile(`${identity.manifestPath}.next`),
    ).toBeUndefined();

    const ranked = await crashRetainedPreviousManifest(
      "tx-f1-rank-conflict",
      "conversation-f1-rank",
      "General/F1Rank",
    );
    const laterPrevious = decodeControl(ranked.memory.getFile(ranked.manifestPath));
    laterPrevious.updatedAt = "2026-10-03T19:00:00Z";
    const rankedPrev = encodeControl(laterPrevious);
    const rankedTarget = ranked.prepared;
    if (rankedTarget === undefined) {
      throw new Error("missing prepared control fixture");
    }
    ranked.memory.setFile(ranked.manifestPath, rankedTarget);
    ranked.memory.setFile(`${ranked.manifestPath}.prev`, rankedPrev);
    await expect(
      inspectConversationTransactionRecoveryHealth(ranked.filesystem),
    ).rejects.toMatchObject({ code: "DURABLE_MANIFEST_CORRUPT" });
    await expect(
      readConversationTransactionManifest(
        ranked.filesystem,
        "tx-f1-rank-conflict",
      ),
    ).rejects.toMatchObject({ code: "DURABLE_MANIFEST_CORRUPT" });
    expect(ranked.memory.getFile(ranked.manifestPath)).toEqual(rankedTarget);
    expect(ranked.memory.getFile(`${ranked.manifestPath}.prev`)).toEqual(
      rankedPrev,
    );
    expect(ranked.memory.getFile(`${ranked.manifestPath}.next`)).toBeUndefined();
  });

  it("retains a first-manifest staged candidate when its commit identity conflicts", async () => {
    const crashed = await crashFirstManifestTarget(
      "tx-f2-commit-conflict",
      "conversation-f2-conflict",
      "General/F2CommitConflict",
    );
    const next = decodeControl(
      crashed.memory.getFile(`${crashed.manifestPath}.next`),
    );
    next.commitId = "other-commit";
    const conflictNext = encodeControl(next);
    const torn = crashed.memory.getFile(crashed.manifestPath);
    crashed.memory.setFile(`${crashed.manifestPath}.next`, conflictNext);
    await expect(
      inspectConversationTransactionRecoveryHealth(crashed.filesystem),
    ).rejects.toMatchObject({ code: "DURABLE_MANIFEST_CORRUPT" });
    await expect(
      readConversationTransactionManifest(
        crashed.filesystem,
        "tx-f2-commit-conflict",
      ),
    ).rejects.toMatchObject({ code: "DURABLE_MANIFEST_CORRUPT" });
    expect(crashed.memory.getFile(crashed.manifestPath)).toEqual(torn);
    expect(crashed.memory.getFile(`${crashed.manifestPath}.next`)).toEqual(
      conflictNext,
    );
    expect(
      crashed.memory.getFile(`${crashed.manifestPath}.prev`),
    ).toBeUndefined();
  });
});

describe("R8 committed cleanup detection", () => {
  it("flags a COMMITTED transaction when only the index staged file, or only the index previous file, remains", async () => {
    const root = "General/C";
    const memory = new MemoryFileSystemAccess();
    for (const [, targetPath] of targetsFor(root)) memory.setFile(targetPath, bytes(1));
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(7, 7));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const guard = await advanceToIndexStaged(filesystem, preparation("tx-clean", "conversation-1", root, { baseRevision: 1 }), root, 2);
    await promoteConversationTransaction(filesystem, "tx-clean", guard, "2026-10-03T18:14:00Z");
    expect(await inspectConversationTransactionRecoveryHealth(filesystem)).toEqual({ ready: true, transactionCount: 1, pendingCommitIds: [], cleanupCommitIds: [] });
    memory.setFile(`${CANONICAL_ARCHIVE_INDEX_PATH}.next`, bytes(9));
    expect(await inspectConversationTransactionRecoveryHealth(filesystem)).toEqual({ ready: false, transactionCount: 1, pendingCommitIds: [], cleanupCommitIds: ["tx-clean"] });
  });
});
