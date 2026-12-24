import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  readAcceptedRevisionLedgerEntry,
  readConversationLedgerMetrics,
  readRejectedCandidateLedgerEntry,
  recordAcceptedRevisionLedger,
  recordInitialAcceptedRevisionLedger,
  recordRejectedCandidate,
  recordUnchangedConversationCheck,
} from "../../src/index/revision-ledger.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";

const RAW_1 = "1".repeat(64);
const RAW_2 = "2".repeat(64);
const RAW_3 = "3".repeat(64);
const INDEX_1 = "a".repeat(64);

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

async function seededDatabase(
  runtime: SqliteRuntimePort,
): Promise<SqliteDatabasePort> {
  const database = openTransientSqliteDatabase(runtime);
  initializeArchiveIndex(database, {
    archiveUuid: "archive-ledger-test",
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
       'conversation-1',
       NULL,
       'Ledger Test',
       'General/Ledger Test/',
       'general',
       1,
       ?1,
       NULL,
       'COMPLETE',
       'ACCEPTED',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       0, 0, 0, 0
     )`,
    [RAW_1],
  );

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
       'conversation-1',
       1,
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       'General/Ledger Test/Raw Conversation.json',
       ?1,
       'fingerprint-1',
       'STRUCTURED_COMPLETE',
       'COMPLETE',
       4,
       2,
       1,
       NULL,
       'initial',
       'initial archive',
       NULL,
       1
     )`,
    [RAW_1],
  );

  for (const runId of [
    "run-unchanged",
    "run-increment",
    "run-repair",
    "run-rejected",
  ]) {
    execute(
      database,
      `INSERT INTO runs(
         run_id,
         mode,
         started_at,
         ended_at,
         status,
         scope_json,
         settings_fingerprint,
         archive_base_generation,
         archive_final_generation,
         summary_relpath,
         forensic_manifest_relpath
       ) VALUES(
         ?1,
         'incremental-sync',
         '2026-10-04T00:00:00.000Z',
         NULL,
         'RUNNING',
         '{}',
         'settings-1',
         0,
         NULL,
         NULL,
         NULL
       )`,
      [runId],
    );
  }

  return database;
}

describe("T007 revision/increment/repair/rejection ledgers", () => {
  it("records a first accepted revision without fabricating an increment baseline", async () => {
    const runtime = await sqlite();
    const database = openTransientSqliteDatabase(runtime);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-initial-ledger-test",
        now: "2026-10-05T05:10:00.000Z",
      });
      execute(
        database,
        `INSERT INTO runs(
           run_id, mode, started_at, ended_at, status,
           scope_json, settings_fingerprint,
           archive_base_generation, archive_final_generation,
           summary_relpath, forensic_manifest_relpath
         ) VALUES(
           'run-initial', 'full-export',
           '2026-10-05T05:10:00.000Z', NULL, 'RUNNING',
           '{}', 'settings-initial', 0, NULL, NULL, NULL
         )`,
      );

      const entry =
        recordInitialAcceptedRevisionLedger(
          database,
          {
            changeId: "change-initial",
            commitId: "commit-initial",
            conversationId: "conversation-initial",
            runId: "run-initial",
            displayTitle: "Initial Conversation",
            canonicalRelpath:
              "General/Initial Conversation/",
            sourceScope: "general",
            projectId: null,
            projectDisplayName: null,
            projectCanonicalRelpath: null,
            acceptedAt:
              "2026-10-05T05:11:00.000Z",
            observedAt:
              "2026-10-05T05:10:30.000Z",
            transactionStartedAt:
              "2026-10-05T05:10:45.000Z",
            rawRelpath:
              "General/Initial Conversation/Raw Conversation.json",
            currentRawSha256: RAW_1,
            sourceFingerprint: RAW_1,
            sourceClass: "structured-complete",
            completenessState: "COMPLETE",
            diagnosticCodes: ["PRIVATE_REASONING_OMITTED"],
            counts: {
              messageCount: 2,
              exchangeCount: 1,
              assetCount: 0,
            },
            baseIndexSha256: INDEX_1,
          },
        );

      expect(entry).toMatchObject({
        changeType: "ACCEPTED_INITIAL",
        revisionNumber: 1,
        oldHash: null,
        newHash: RAW_1,
        transactionState: "COMMITTED",
        metrics: {
          syncCheckCount: 1,
          acceptedRevisionNumber: 1,
          incrementCount: 0,
          repairCount: 0,
          rejectedCandidateCount: 0,
        },
      });
      expect(
        readConversationLedgerMetrics(
          database,
          "conversation-initial",
        ),
      ).toEqual(entry.metrics);
      expect(
        queryRows<{
          current_revision: number;
          increment_count: number;
        }>(
          database,
          `SELECT current_revision, increment_count
           FROM conversations
           WHERE conversation_id = 'conversation-initial'`,
        ),
      ).toEqual([
        {
          current_revision: 1,
          increment_count: 0,
        },
      ]);
      expect(
        queryRows<{
          state: string;
          candidate_revision: number;
        }>(
          database,
          `SELECT state, candidate_revision
           FROM transactions
           WHERE commit_id = 'commit-initial'`,
        ),
      ).toEqual([
        {
          state: "COMMITTED",
          candidate_revision: 1,
        },
      ]);
      expect(
        queryRows<{ acceptance_reason: string }>(
          database,
          `SELECT acceptance_reason
           FROM conversation_revisions
           WHERE conversation_id = 'conversation-initial'`,
        ),
      ).toEqual([
        { acceptance_reason: "initial archive; PRIVATE_REASONING_OMITTED" },
      ]);
    } finally {
      database.close();
    }
  });

  it("counts an unchanged check without advancing revision or increment metrics", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const metrics = recordUnchangedConversationCheck(database, {
        conversationId: "conversation-1",
        runId: "run-unchanged",
        checkedAt: "2026-10-04T00:01:00.000Z",
        classification: "identical",
        candidateRawSha256: RAW_1,
      });

      expect(metrics).toEqual({
        syncCheckCount: 1,
        acceptedRevisionNumber: 1,
        incrementCount: 0,
        repairCount: 0,
        rejectedCandidateCount: 0,
      });
      expect(
        queryRows<{ status: string; commit_id: string | null }>(
          database,
          `SELECT status, commit_id
           FROM run_items
           WHERE run_id = 'run-unchanged'
             AND conversation_id = 'conversation-1'`,
        ),
      ).toEqual([{ status: "UNCHANGED", commit_id: null }]);
      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM change_ledger",
        )[0]?.count,
      ).toBe(0);
    } finally {
      database.close();
    }
  });

  it("records an accepted changed revision with reconstructable COMMITTED ledger evidence", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const entry = recordAcceptedRevisionLedger(database, {
        changeId: "change-2",
        commitId: "commit-2",
        conversationId: "conversation-1",
        runId: "run-increment",
        kind: "increment",
        classification: "strict continuation",
        acceptanceReason: "later exchange appended",
        acceptedAt: "2026-10-04T00:02:00.000Z",
        observedAt: "2026-10-04T00:01:30.000Z",
        transactionStartedAt: "2026-10-04T00:01:35.000Z",
        rawRelpath: "General/Ledger Test/Raw Conversation.json",
        currentRawSha256: RAW_2,
        sourceFingerprint: "fingerprint-2",
        sourceClass: "STRUCTURED_COMPLETE",
        completenessState: "COMPLETE",
        counts: {
          messageCount: 6,
          exchangeCount: 3,
          assetCount: 1,
        },
        baseIndexSha256: INDEX_1,
        location: {
          displayTitle: "Ledger Test Renamed",
          canonicalRelpath:
            "Projects/Project Two/Conversations/Ledger Test Renamed/",
          sourceScope: "projects",
          projectId: "project-2",
          projectDisplayName: "Project Two",
          projectCanonicalRelpath: "Projects/Project Two/",
        },
      });

      expect(entry.changeType).toBe("ACCEPTED_INCREMENT");
      expect(entry.details.previous).toMatchObject({
        revisionNumber: 1,
        rawSha256: RAW_1,
        counts: {
          messageCount: 4,
          exchangeCount: 2,
          assetCount: 1,
        },
      });
      expect(entry.details.current).toMatchObject({
        revisionNumber: 2,
        rawSha256: RAW_2,
        counts: {
          messageCount: 6,
          exchangeCount: 3,
          assetCount: 1,
        },
      });
      expect(entry.details.metrics).toEqual({
        syncCheckCount: 1,
        acceptedRevisionNumber: 2,
        incrementCount: 1,
        repairCount: 0,
        rejectedCandidateCount: 0,
      });

      const reread = readAcceptedRevisionLedgerEntry(
        database,
        "change-2",
      );
      expect(reread).toEqual(entry);
      expect(
        readConversationLedgerMetrics(
          database,
          "conversation-1",
        ),
      ).toEqual(entry.details.metrics);
      expect(
        queryRows<{
          revision_no: number;
          is_current: number;
          previous_raw_sha256: string | null;
        }>(
          database,
          `SELECT revision_no, is_current, previous_raw_sha256
           FROM conversation_revisions
           WHERE conversation_id = 'conversation-1'
           ORDER BY revision_no`,
        ),
      ).toEqual([
        {
          revision_no: 1,
          is_current: 0,
          previous_raw_sha256: null,
        },
        {
          revision_no: 2,
          is_current: 1,
          previous_raw_sha256: RAW_1,
        },
      ]);
      expect(
        queryRows<{
          display_title: string;
          canonical_relpath: string;
          source_scope: string;
          project_id: string | null;
        }>(
          database,
          `SELECT display_title, canonical_relpath, source_scope, project_id
           FROM conversations
           WHERE conversation_id = 'conversation-1'`,
        ),
      ).toEqual([
        {
          display_title: "Ledger Test Renamed",
          canonical_relpath:
            "Projects/Project Two/Conversations/Ledger Test Renamed/",
          source_scope: "projects",
          project_id: "project-2",
        },
      ]);
      expect(
        queryRows<{
          display_name: string;
          canonical_relpath: string;
        }>(
          database,
          `SELECT display_name, canonical_relpath
           FROM projects
           WHERE project_id = 'project-2'`,
        ),
      ).toEqual([
        {
          display_name: "Project Two",
          canonical_relpath: "Projects/Project Two/",
        },
      ]);
      expect(
        queryRows<{
          revision_no: number;
          state: string;
          reason: string;
        }>(
          database,
          `SELECT revision_no, state, reason
           FROM semantic_work_queue
           WHERE conversation_id = 'conversation-1'
             AND revision_no = 2`,
        ),
      ).toEqual([
        {
          revision_no: 2,
          state: "PENDING",
          reason: "accepted revision requires R0-R4 derivation",
        },
      ]);
    } finally {
      database.close();
    }
  });

  it("accounts an accepted repair independently while still advancing the changed revision count", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const entry = recordAcceptedRevisionLedger(database, {
        changeId: "change-repair",
        commitId: "commit-repair",
        conversationId: "conversation-1",
        runId: "run-repair",
        kind: "repair",
        classification: "valid repair",
        acceptanceReason: "corrected deterministic source defect",
        acceptedAt: "2026-10-04T00:03:00.000Z",
        observedAt: "2026-10-04T00:02:30.000Z",
        transactionStartedAt: "2026-10-04T00:02:35.000Z",
        rawRelpath: "General/Ledger Test/Raw Conversation.json",
        currentRawSha256: RAW_3,
        sourceFingerprint: "fingerprint-repair",
        sourceClass: "STRUCTURED_COMPLETE",
        completenessState: "COMPLETE",
        counts: {
          messageCount: 4,
          exchangeCount: 2,
          assetCount: 1,
        },
        baseIndexSha256: INDEX_1,
      });

      expect(entry.changeType).toBe("ACCEPTED_REPAIR");
      expect(entry.details.metrics).toEqual({
        syncCheckCount: 1,
        acceptedRevisionNumber: 2,
        incrementCount: 1,
        repairCount: 1,
        rejectedCandidateCount: 0,
      });
    } finally {
      database.close();
    }
  });

  it("records rejected candidate evidence without advancing accepted revision or increment counters", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const entry = recordRejectedCandidate(database, {
        rejectionId: "reject-1",
        conversationId: "conversation-1",
        runId: "run-rejected",
        observedAt: "2026-10-04T00:04:00.000Z",
        classification: "stale/truncated",
        rejectionReason: "candidate omitted accepted messages",
        completenessState: "PARTIAL",
        candidateRawSha256: RAW_2,
        counts: {
          messageCount: 2,
          exchangeCount: 1,
          assetCount: 0,
        },
      });

      expect(entry.details.accepted).toMatchObject({
        revisionNumber: 1,
        rawSha256: RAW_1,
      });
      expect(entry.details.candidate).toMatchObject({
        rawSha256: RAW_2,
        counts: {
          messageCount: 2,
          exchangeCount: 1,
          assetCount: 0,
        },
      });
      expect(entry.details.metrics).toEqual({
        syncCheckCount: 1,
        acceptedRevisionNumber: 1,
        incrementCount: 0,
        repairCount: 0,
        rejectedCandidateCount: 1,
      });
      expect(
        readRejectedCandidateLedgerEntry(
          database,
          "reject-1",
        ),
      ).toEqual(entry);
    } finally {
      database.close();
    }
  });

  it("survives SQLite export/reload with accepted and rejected evidence reconstructable", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      recordRejectedCandidate(database, {
        rejectionId: "reject-reload",
        conversationId: "conversation-1",
        runId: "run-rejected",
        observedAt: "2026-10-04T00:05:00.000Z",
        classification: "uncertain",
        rejectionReason: "deterministic evidence could not prove safety",
        completenessState: "UNKNOWN",
        candidateRawSha256: RAW_2,
        counts: {
          messageCount: 4,
          exchangeCount: 2,
          assetCount: 0,
        },
      });
      recordAcceptedRevisionLedger(database, {
        changeId: "change-reload",
        commitId: "commit-reload",
        conversationId: "conversation-1",
        runId: "run-increment",
        kind: "increment",
        classification: "safe enrichment",
        acceptanceReason: "missing metadata was added safely",
        acceptedAt: "2026-10-04T00:06:00.000Z",
        observedAt: "2026-10-04T00:05:30.000Z",
        transactionStartedAt: "2026-10-04T00:05:35.000Z",
        rawRelpath: "General/Ledger Test/Raw Conversation.json",
        currentRawSha256: RAW_3,
        sourceFingerprint: "fingerprint-reload",
        sourceClass: "STRUCTURED_COMPLETE",
        completenessState: "COMPLETE",
        counts: {
          messageCount: 4,
          exchangeCount: 2,
          assetCount: 1,
        },
        baseIndexSha256: INDEX_1,
      });

      const bytes = exportSqliteDatabase(runtime, database);
      database.close();

      const reopened = openTransientSqliteDatabase(
        runtime,
        bytes,
      );
      try {
        expect(
          readAcceptedRevisionLedgerEntry(
            reopened,
            "change-reload",
          ).details.reason,
        ).toBe("missing metadata was added safely");
        expect(
          readRejectedCandidateLedgerEntry(
            reopened,
            "reject-reload",
          ).details.reason,
        ).toBe(
          "deterministic evidence could not prove safety",
        );
        expect(
          readConversationLedgerMetrics(
            reopened,
            "conversation-1",
          ),
        ).toEqual({
          syncCheckCount: 2,
          acceptedRevisionNumber: 2,
          incrementCount: 1,
          repairCount: 0,
          rejectedCandidateCount: 1,
        });
      } finally {
        reopened.close();
      }
    } finally {
      try {
        database.close();
      } catch {
        // The database may already be closed after export.
      }
    }
  });
});

describe("R8 revision-ledger archive generation", () => {
  it("an unchanged check bumps the generation but preserves last_commit_id", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const read = () => queryRows<{ g: number; c: string | null }>(database, "SELECT current_index_generation AS g, last_commit_id AS c FROM archive_state WHERE id = 1")[0];
      execute(database, "PRAGMA foreign_keys = OFF", []);
      execute(database, "UPDATE archive_state SET last_commit_id = ?1 WHERE id = 1", ["commit-fake-0001"]);
      execute(database, "PRAGMA foreign_keys = ON", []);
      const before = read()!;
      expect(before.c).toBe("commit-fake-0001");
      recordUnchangedConversationCheck(database, { conversationId: "conversation-1", runId: "run-unchanged", checkedAt: "2026-10-04T00:02:00.000Z", classification: "identical", candidateRawSha256: RAW_1 });
      expect(read()).toEqual({ g: Number(before.g) + 1, c: "commit-fake-0001" });
    } finally {
      database.close();
    }
  });
});

describe("archive flags and unchanged location", () => {
  function flagRow(database: SqliteDatabasePort, conversationId: string) {
    return queryRows<{
      is_starred: number | null;
      is_archived: number | null;
      is_pinned: number | null;
    }>(
      database,
      `SELECT is_starred, is_archived, is_pinned
       FROM conversations
       WHERE conversation_id = ?1`,
      [conversationId],
    );
  }

  it("keeps seeded flags when null or undefined is passed and writes 0 for explicit false", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      execute(
        database,
        `UPDATE conversations
         SET is_starred = 1, is_archived = 1, is_pinned = 1
         WHERE conversation_id = 'conversation-1'`,
      );
      recordUnchangedConversationCheck(database, {
        conversationId: "conversation-1",
        runId: "run-unchanged",
        checkedAt: "2026-10-04T00:01:00.000Z",
        classification: "identical",
        candidateRawSha256: RAW_1,
        isStarred: null,
        isPinned: null,
      });
      expect(flagRow(database, "conversation-1")).toEqual([
        { is_starred: 1, is_archived: 1, is_pinned: 1 },
      ]);
      expect(
        queryRows<{ count: number }>(
          database,
          `SELECT COUNT(*) AS count
           FROM conversation_revisions
           WHERE conversation_id = 'conversation-1'`,
        )[0]?.count,
      ).toBe(1);

      recordUnchangedConversationCheck(database, {
        conversationId: "conversation-1",
        runId: "run-unchanged",
        checkedAt: "2026-10-04T00:01:30.000Z",
        classification: "identical",
        candidateRawSha256: RAW_1,
        isStarred: false,
        isArchived: false,
        isPinned: false,
      });
      expect(flagRow(database, "conversation-1")).toEqual([
        { is_starred: 0, is_archived: 0, is_pinned: 0 },
      ]);

      execute(
        database,
        `UPDATE conversations
         SET is_starred = 1, is_archived = 1, is_pinned = 1
         WHERE conversation_id = 'conversation-1'`,
      );
      recordAcceptedRevisionLedger(database, {
        changeId: "change-flags",
        commitId: "commit-flags",
        conversationId: "conversation-1",
        runId: "run-increment",
        kind: "increment",
        classification: "strict continuation",
        acceptanceReason: "later exchange appended",
        acceptedAt: "2026-10-04T00:02:00.000Z",
        observedAt: "2026-10-04T00:01:30.000Z",
        transactionStartedAt: "2026-10-04T00:01:35.000Z",
        rawRelpath: "General/Ledger Test/Raw Conversation.json",
        currentRawSha256: RAW_2,
        sourceFingerprint: "fingerprint-2",
        sourceClass: "STRUCTURED_COMPLETE",
        completenessState: "COMPLETE",
        isStarred: null,
        isPinned: null,
        counts: {
          messageCount: 6,
          exchangeCount: 3,
          assetCount: 1,
        },
        baseIndexSha256: INDEX_1,
      });
      expect(flagRow(database, "conversation-1")).toEqual([
        { is_starred: 1, is_archived: 1, is_pinned: 1 },
      ]);
    } finally {
      database.close();
    }
  });

  it("stores SQL NULL when an initial insert passes null archive flags", async () => {
    const runtime = await sqlite();
    const database = openTransientSqliteDatabase(runtime);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-null-flag-test",
        now: "2026-10-05T05:10:00.000Z",
      });
      execute(
        database,
        `INSERT INTO runs(
           run_id, mode, started_at, ended_at, status,
           scope_json, settings_fingerprint,
           archive_base_generation, archive_final_generation,
           summary_relpath, forensic_manifest_relpath
         ) VALUES(
           'run-null-flags', 'full-export',
           '2026-10-05T05:10:00.000Z', NULL, 'RUNNING',
           '{}', 'settings-null-flags', 0, NULL, NULL, NULL
         )`,
      );
      recordInitialAcceptedRevisionLedger(database, {
        changeId: "change-null-flags",
        commitId: "commit-null-flags",
        conversationId: "conversation-null-flags",
        runId: "run-null-flags",
        displayTitle: "Null Flags",
        canonicalRelpath: "General/Null Flags/",
        sourceScope: "general",
        projectId: null,
        projectDisplayName: null,
        projectCanonicalRelpath: null,
        acceptedAt: "2026-10-05T05:11:00.000Z",
        observedAt: "2026-10-05T05:10:30.000Z",
        transactionStartedAt: "2026-10-05T05:10:45.000Z",
        rawRelpath: "General/Null Flags/Raw Conversation.json",
        currentRawSha256: RAW_1,
        sourceFingerprint: RAW_1,
        sourceClass: "structured-complete",
        completenessState: "COMPLETE",
        isStarred: null,
        isArchived: null,
        isPinned: null,
        counts: {
          messageCount: 1,
          exchangeCount: 1,
          assetCount: 0,
        },
        baseIndexSha256: INDEX_1,
      });
      expect(flagRow(database, "conversation-null-flags")).toEqual([
        { is_starred: null, is_archived: null, is_pinned: null },
      ]);
    } finally {
      database.close();
    }
  });

  it("moves an unchanged conversation's index location without a new revision", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const revisionCount = () =>
        queryRows<{ count: number }>(
          database,
          `SELECT COUNT(*) AS count
           FROM conversation_revisions
           WHERE conversation_id = 'conversation-1'`,
        )[0]?.count;
      const ledgerCount = () =>
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM change_ledger",
        )[0]?.count;
      const transactionCount = () =>
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM transactions",
        )[0]?.count;
      expect(revisionCount()).toBe(1);

      recordUnchangedConversationCheck(database, {
        conversationId: "conversation-1",
        runId: "run-unchanged",
        checkedAt: "2026-10-04T00:01:00.000Z",
        classification: "identical",
        candidateRawSha256: RAW_1,
        projectId: null,
        projectDisplayName: null,
        projectCanonicalRelpath: null,
        canonicalRelpath: "General/Ledger Test/",
        sourceScope: "general",
        displayTitle: "Ledger Test",
      });
      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM projects",
        )[0]?.count,
      ).toBe(0);
      expect(revisionCount()).toBe(1);

      recordUnchangedConversationCheck(database, {
        conversationId: "conversation-1",
        runId: "run-unchanged",
        checkedAt: "2026-10-04T00:02:00.000Z",
        classification: "identical",
        candidateRawSha256: RAW_1,
        projectId: "project-moved",
        projectDisplayName: "Moved Project",
        projectCanonicalRelpath: "Projects/Moved Project/",
        canonicalRelpath: "Projects/Moved Project/Conversations/Ledger Test/",
        sourceScope: "projects",
        displayTitle: "Ledger Test Moved",
      });
      expect(
        queryRows<{
          project_id: string | null;
          display_title: string;
          canonical_relpath: string;
          source_scope: string;
          current_raw_sha256: string;
          current_revision: number;
        }>(
          database,
          `SELECT project_id, display_title, canonical_relpath, source_scope,
                  current_raw_sha256, current_revision
           FROM conversations
           WHERE conversation_id = 'conversation-1'`,
        ),
      ).toEqual([
        {
          project_id: "project-moved",
          display_title: "Ledger Test Moved",
          canonical_relpath: "Projects/Moved Project/Conversations/Ledger Test/",
          source_scope: "projects",
          current_raw_sha256: RAW_1,
          current_revision: 1,
        },
      ]);
      expect(
        queryRows<{
          display_name: string;
          canonical_relpath: string;
        }>(
          database,
          `SELECT display_name, canonical_relpath
           FROM projects
           WHERE project_id = 'project-moved'`,
        ),
      ).toEqual([
        {
          display_name: "Moved Project",
          canonical_relpath: "Projects/Moved Project/",
        },
      ]);
      expect(revisionCount()).toBe(1);
      expect(ledgerCount()).toBe(0);
      expect(transactionCount()).toBe(0);
    } finally {
      database.close();
    }
  });
});
