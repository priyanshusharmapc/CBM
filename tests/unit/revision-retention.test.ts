import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  markConversationTransactionVerified,
  prepareConversationTransaction,
  promoteConversationTransaction,
  recoverConversationTransaction,
  stageConversationTransactionArtifacts,
  stageConversationTransactionIndex,
  type ConversationTransactionManifest,
  type ConversationTransactionPreparation,
  type ConversationTransactionPreparationGuard,
  type ConversationTransactionPromotionGuard,
} from "../../src/archive/conversation-transaction.js";
import {
  acceptedRevisionManifestPath,
  acceptedRevisionRawPath,
  finalizeAcceptedRawRetention,
} from "../../src/archive/revision-retention.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);
const sha = (character: string): string =>
  character.repeat(64);

const ROOT = "General/Retention Test";
const REJECTED_RAW =
  ROOT + "/Revisions/Rejected Candidates/Raw Conversation.json";

function targetsFor(root: string) {
  return [
    ["raw", root + "/Raw Conversation.json"],
    ["normalized", root + "/Normalized Conversation.json"],
    ["standard-markdown", root + "/Conversation.md"],
    ["standard-docx", root + "/Conversation.docx"],
    [
      "full-fidelity-markdown",
      root + "/Conversation - Full Fidelity.md",
    ],
    [
      "full-fidelity-docx",
      root + "/Conversation - Full Fidelity.docx",
    ],
  ] as const;
}

function revisionHash(revision: number): string {
  const digit = String(revision % 10);
  return sha(digit);
}

function indexHash(revision: number): string {
  const digits = "abcdef0123456789";
  const character = digits[revision % digits.length] ?? "a";
  return sha(character);
}

function preparation(
  revision: number,
  commitId = "tx-revision-" + revision,
): ConversationTransactionPreparation {
  const baseRevision = revision - 1;
  return {
    commitId,
    conversationId: "conversation-retention",
    runId: "run-retention",
    startedAt: "2026-10-04T00:00:00.000Z",
    baseRevision,
    candidateRevision: revision,
    baseRawSha256: revisionHash(baseRevision),
    candidateRawSha256: revisionHash(revision),
    baseIndexSha256: indexHash(baseRevision),
    candidateIndexSha256: indexHash(revision),
    artifacts: targetsFor(ROOT).map(([role, targetPath]) => ({
      role,
      targetPath,
      candidateSha256: revisionHash(revision),
      expectedByteLength: 1,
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
  };
}

const verifiedGate = {
  deterministicComparisonPassed: true,
  normalizationPassed: true,
  requiredOutputsGenerated: true,
  independentVerificationPassed: true,
  completenessPassed: true,
  evidenceIds: ["verification:t008"],
} as const;

function seedAcceptedRevisionOne(
  memory: MemoryFileSystemAccess,
): FileSystemAccessArchiveAdapter {
  for (const [, targetPath] of targetsFor(ROOT)) {
    memory.setFile(targetPath, bytes(1));
  }
  memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, bytes(1, 1));
  memory.setFile(REJECTED_RAW, bytes(99));
  return new FileSystemAccessArchiveAdapter(memory.root);
}

async function commitRevision(
  filesystem: FileSystemAccessArchiveAdapter,
  revision: number,
  commitId = "tx-revision-" + revision,
): Promise<ConversationTransactionManifest> {
  const input = preparation(revision, commitId);
  const guard = guardFor(input);
  await prepareConversationTransaction(
    filesystem,
    input,
    guard,
  );
  await stageConversationTransactionArtifacts(
    filesystem,
    input.commitId,
    targetsFor(ROOT).map(([, targetPath]) => ({
      targetPath,
      chunks: [bytes(revision)],
    })),
    "2026-10-04T00:01:00.000Z",
  );
  await markConversationTransactionVerified(
    filesystem,
    input.commitId,
    verifiedGate,
    "2026-10-04T00:02:00.000Z",
  );
  await stageConversationTransactionIndex(
    filesystem,
    input.commitId,
    bytes(revision, revision),
    "2026-10-04T00:03:00.000Z",
  );
  const result = await promoteConversationTransaction(
    filesystem,
    input.commitId,
    guard,
    "2026-10-04T00:04:00.000Z",
  );
  expect(result.cleanupPendingPaths).toEqual([]);
  return result.manifest;
}

async function finalize(
  filesystem: FileSystemAccessArchiveAdapter,
  manifest: ConversationTransactionManifest,
) {
  return finalizeAcceptedRawRetention(
    filesystem,
    manifest,
    {
      semanticWorkCueCommitted: true,
      semanticWorkCueEvidenceId:
        "semantic-work-cue:" + manifest.candidateRevision,
      finalizedAt: "2026-10-04T00:05:00.000Z",
    },
  );
}

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function seedLedger(
  database: SqliteDatabasePort,
  throughRevision: number,
): void {
  initializeArchiveIndex(database, {
    archiveUuid: "archive-t008",
    now: "2026-10-04T00:00:00.000Z",
  });
  execute(
    database,
    `INSERT INTO conversations(
       conversation_id,
       project_id,
       display_title,
       canonical_relpath,
       source_scope,
       current_revision,
       current_raw_sha256,
       current_normalized_sha256,
       completeness_state,
       status,
       first_archived_at,
       last_checked_at,
       last_accepted_at,
       sync_check_count,
       increment_count,
       repair_count,
       rejected_candidate_count
     ) VALUES(
       'conversation-retention',
       NULL,
       'Retention Test',
       ?1,
       'general',
       ?2,
       ?3,
       NULL,
       'COMPLETE',
       'ACCEPTED',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       ?4,
       ?5,
       0,
       0
     )`,
    [
      ROOT + "/",
      throughRevision,
      revisionHash(throughRevision),
      throughRevision - 1,
      throughRevision - 1,
    ],
  );

  for (let revision = 1; revision <= throughRevision; revision += 1) {
    execute(
      database,
      `INSERT INTO conversation_revisions(
         conversation_id,
         revision_no,
         accepted_at,
         source_observed_at,
         raw_relpath,
         raw_sha256,
         source_fingerprint,
         source_class,
         completeness_state,
         message_count,
         exchange_count,
         asset_count,
         previous_raw_sha256,
         acceptance_class,
         acceptance_reason,
         run_id,
         is_current
       ) VALUES(
         'conversation-retention',
         ?1,
         '2026-10-04T00:00:00.000Z',
         '2026-10-04T00:00:00.000Z',
         ?2,
         ?3,
         ?4,
         'STRUCTURED_COMPLETE',
         'COMPLETE',
         ?1,
         ?1,
         0,
         ?5,
         'strict continuation',
         'retention qualification',
         NULL,
         ?6
       )`,
      [
        revision,
        revision === throughRevision
          ? ROOT + "/Raw Conversation.json"
          : acceptedRevisionRawPath(ROOT, revision),
        revisionHash(revision),
        "fingerprint-" + revision,
        revision === 1 ? null : revisionHash(revision - 1),
        revision === throughRevision ? 1 : 0,
      ],
    );
  }
}

describe("T008 three-accepted-Raw retention", () => {
  it("keeps root current plus two prior Raw snapshots at revisions 4 and 5, with rejected candidates separate", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = seedAcceptedRevisionOne(memory);

    const revision2 = await commitRevision(filesystem, 2);
    await finalize(filesystem, revision2);
    const revision3 = await commitRevision(filesystem, 3);
    await finalize(filesystem, revision3);

    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 1)),
    ).toEqual(bytes(1));
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 2)),
    ).toEqual(bytes(2));

    const revision4 = await commitRevision(filesystem, 4);
    const final4 = await finalize(filesystem, revision4);

    expect(final4.prunedRawRevisionNumbers).toEqual([1]);
    expect(memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(
      bytes(4),
    );
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 1)),
    ).toBeUndefined();
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 2)),
    ).toEqual(bytes(2));
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 3)),
    ).toEqual(bytes(3));
    expect(
      memory.getFile(acceptedRevisionManifestPath(ROOT, 1)),
    ).toBeDefined();
    expect(memory.getFile(REJECTED_RAW)).toEqual(bytes(99));

    const revision5 = await commitRevision(filesystem, 5);
    const final5 = await finalize(filesystem, revision5);

    expect(final5.prunedRawRevisionNumbers).toEqual([2]);
    expect(final5.alreadyAbsentRevisionNumbers).toEqual([1]);
    expect(memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(
      bytes(5),
    );
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 2)),
    ).toBeUndefined();
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 3)),
    ).toEqual(bytes(3));
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 4)),
    ).toEqual(bytes(4));
    expect(
      memory.getFile(acceptedRevisionManifestPath(ROOT, 2)),
    ).toBeDefined();
    expect(memory.getFile(REJECTED_RAW)).toEqual(bytes(99));
  });

  it("forbids pruning until commit, verification, commit evidence, and semantic-work cue closure", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = seedAcceptedRevisionOne(memory);
    const committed = await commitRevision(filesystem, 2);

    await expect(
      finalizeAcceptedRawRetention(
        filesystem,
        { ...committed, state: "INDEX_STAGED" },
        {
          semanticWorkCueCommitted: true,
          semanticWorkCueEvidenceId: "cue",
          finalizedAt: "2026-10-04T00:05:00.000Z",
        },
      ),
    ).rejects.toMatchObject({
      code: "TRANSACTION_NOT_COMMITTED",
    });

    await expect(
      finalizeAcceptedRawRetention(
        filesystem,
        committed,
        {
          semanticWorkCueCommitted: false,
          semanticWorkCueEvidenceId: "",
          finalizedAt: "2026-10-04T00:05:00.000Z",
        },
      ),
    ).rejects.toMatchObject({
      code: "SEMANTIC_WORK_CUE_REQUIRED",
    });
  });

  it("leaves extra safe history and does not prune rollback history when revision 4 promotion is interrupted", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = seedAcceptedRevisionOne(memory);

    await finalize(filesystem, await commitRevision(filesystem, 2));
    await finalize(filesystem, await commitRevision(filesystem, 3));

    const input = preparation(4, "tx-revision-4-crash");
    const guard = guardFor(input);
    await prepareConversationTransaction(
      filesystem,
      input,
      guard,
    );
    await stageConversationTransactionArtifacts(
      filesystem,
      input.commitId,
      targetsFor(ROOT).map(([, targetPath]) => ({
        targetPath,
        chunks: [bytes(4)],
      })),
      "2026-10-04T00:11:00.000Z",
    );
    await markConversationTransactionVerified(
      filesystem,
      input.commitId,
      verifiedGate,
      "2026-10-04T00:12:00.000Z",
    );
    await stageConversationTransactionIndex(
      filesystem,
      input.commitId,
      bytes(4, 4),
      "2026-10-04T00:13:00.000Z",
    );

    memory.setFaults({
      partialWriteFailureFor: new Set([
        ROOT + "/Raw Conversation.json.prev",
      ]),
    });

    await expect(
      promoteConversationTransaction(
        filesystem,
        input.commitId,
        guard,
        "2026-10-04T00:14:00.000Z",
      ),
    ).rejects.toMatchObject({ code: "PROMOTION_FAILED" });

    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 1)),
    ).toEqual(bytes(1));
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 2)),
    ).toEqual(bytes(2));
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 3)),
    ).toEqual(bytes(3));

    memory.clearFaults();
    const recovered = await recoverConversationTransaction(
      filesystem,
      input.commitId,
      "2026-10-04T00:15:00.000Z",
    );
    expect(recovered.state).toBe("ABORTED");
    expect(memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(
      bytes(3),
    );
    expect(
      memory.getFile(acceptedRevisionRawPath(ROOT, 1)),
    ).toEqual(bytes(1));
  });

  it("prunes only Raw bytes while aged-out revision ledger metadata remains durable", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = seedAcceptedRevisionOne(memory);
    await finalize(filesystem, await commitRevision(filesystem, 2));
    await finalize(filesystem, await commitRevision(filesystem, 3));
    await finalize(filesystem, await commitRevision(filesystem, 4));
    const revision5 = await commitRevision(filesystem, 5);
    await finalize(filesystem, revision5);

    const runtime = await sqlite();
    const database = openTransientSqliteDatabase(runtime);
    try {
      seedLedger(database, 5);
      expect(
        queryRows<{ revision_no: number; raw_sha256: string }>(
          database,
          `SELECT revision_no, raw_sha256
           FROM conversation_revisions
           WHERE conversation_id = 'conversation-retention'
           ORDER BY revision_no`,
        ),
      ).toEqual([
        { revision_no: 1, raw_sha256: revisionHash(1) },
        { revision_no: 2, raw_sha256: revisionHash(2) },
        { revision_no: 3, raw_sha256: revisionHash(3) },
        { revision_no: 4, raw_sha256: revisionHash(4) },
        { revision_no: 5, raw_sha256: revisionHash(5) },
      ]);
      expect(
        memory.getFile(acceptedRevisionRawPath(ROOT, 1)),
      ).toBeUndefined();
      expect(
        memory.getFile(acceptedRevisionRawPath(ROOT, 2)),
      ).toBeUndefined();
      expect(
        memory.getFile(acceptedRevisionManifestPath(ROOT, 1)),
      ).toBeDefined();
      expect(
        memory.getFile(acceptedRevisionManifestPath(ROOT, 2)),
      ).toBeDefined();
    } finally {
      database.close();
    }
  });
});
