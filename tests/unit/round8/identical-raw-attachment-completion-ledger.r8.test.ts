import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  applyAcceptedAttachmentIndexBinding,
  createAcceptedAttachmentIndexBinding,
  type AcceptedAttachmentIndexBinding,
} from "../../../src/archive/attachment-store.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../../src/index/archive-index.js";
import {
  applyIdenticalRawAttachmentCompletion,
} from "../../../src/index/production-operations.js";
import {
  recordAcceptedRevisionLedger,
  recordInitialAcceptedRevisionLedger,
  RevisionLedgerError,
} from "../../../src/index/revision-ledger.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../../src/index/sqlite-runtime.js";
import {
  createArchiveIndexWorkerSession,
} from "../../../src/index/sqlite-worker-session.js";

/**
 * BUG-R8-11: completing missing attachment binaries for an unchanged Raw must
 * not go through T007 changed-revision acceptance (which correctly refuses an
 * unchanged Raw hash). The new index operation binds the missing attachments
 * to the EXISTING current revision and records an unchanged sync check.
 */

const RAW_1 = "1".repeat(64);
const RAW_2 = "2".repeat(64);
const CONV = "conversation-r8-11";
const ROOT = "General/Attach Completion";
const IMG = "file_00000000111111111111111111111111";
const PDF = "file_00000000222222222222222222222222";
const CSV = "file_00000000333333333333333333333333";
const SHA_IMG = "a".repeat(64);
const SHA_PDF = "b".repeat(64);
const SHA_CSV = "c".repeat(64);

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function count(database: SqliteDatabasePort, sql: string): number {
  return Number(
    queryRows<{ n: number | bigint }>(database, sql)[0]?.n ?? -1,
  );
}

async function binding(
  providerId: string,
  name: string,
  sha256: string,
  ordinal: number,
  revisionNumber = 1,
): Promise<AcceptedAttachmentIndexBinding> {
  return createAcceptedAttachmentIndexBinding({
    conversationId: CONV,
    revisionNumber,
    providerId,
    originalFilename: name,
    mimeType: "application/octet-stream",
    byteSize: 10 + ordinal,
    sha256,
    relpath: ROOT + "/Attachments/attachment_" + name,
    firstSeenAt: "2026-10-14T06:12:00.000Z",
    role: "attachment",
    sourceMessageId: null,
    sourceEventPath: "file-service://" + providerId,
    occurrenceOrdinal: ordinal,
  });
}

async function seeded(
  runtime?: SqliteRuntimePort,
): Promise<SqliteDatabasePort> {
  const database = openTransientSqliteDatabase(runtime ?? (await sqlite()));
  initializeArchiveIndex(database, {
    archiveUuid: "archive-r8-11",
    now: "2026-10-14T05:00:00.000Z",
  });
  for (const runId of ["run-r8d", "run-r8-11"]) {
    execute(
      database,
      `INSERT INTO runs(
         run_id, mode, started_at, ended_at, status,
         scope_json, settings_fingerprint,
         archive_base_generation, archive_final_generation,
         summary_relpath, forensic_manifest_relpath
       ) VALUES(
         ?1, 'incremental-sync', '2026-10-14T05:00:00.000Z', NULL,
         'RUNNING', '{}', 'settings-r8-11', 0, NULL, NULL, NULL
       )`,
      [runId],
    );
  }
  recordInitialAcceptedRevisionLedger(database, {
    changeId: "change-r8d",
    commitId: "commit-r8d",
    conversationId: CONV,
    runId: "run-r8d",
    displayTitle: "Attach Completion",
    canonicalRelpath: ROOT + "/",
    sourceScope: "general",
    projectId: null,
    projectDisplayName: null,
    projectCanonicalRelpath: null,
    acceptedAt: "2026-10-14T05:00:01.000Z",
    observedAt: "2026-10-14T05:00:00.000Z",
    transactionStartedAt: "2026-10-14T05:00:00.500Z",
    rawRelpath: ROOT + "/Raw Conversation.json",
    currentRawSha256: RAW_1,
    sourceFingerprint: "f".repeat(64),
    sourceClass: "structured-complete",
    completenessState: "COMPLETE",
    counts: { messageCount: 3, exchangeCount: 1, assetCount: 1 },
    baseIndexSha256: null,
  });
  // Round 8d accepted only the content-part image.
  applyAcceptedAttachmentIndexBinding(
    database,
    await binding(IMG, IMG + ".png", SHA_IMG, 2),
  );
  return database;
}

describe("BUG-R8-11 identical Raw attachment completion (index/ledger)", () => {
  it("the T007 ledger still refuses a changed revision with an unchanged Raw hash (the live error)", async () => {
    const database = await seeded();
    try {
      let caught: unknown = null;
      try {
        recordAcceptedRevisionLedger(database, {
          changeId: "change-r8-11",
          commitId: "commit-r8-11",
          conversationId: CONV,
          runId: "run-r8-11",
          kind: "increment",
          classification: "safe-enrichment",
          acceptanceReason: "DETERMINISTIC_ENRICHMENT_PRESENT",
          acceptedAt: "2026-10-14T06:12:01.000Z",
          observedAt: null,
          transactionStartedAt: "2026-10-14T06:12:00.000Z",
          rawRelpath: ROOT + "/Raw Conversation.json",
          currentRawSha256: RAW_1,
          sourceFingerprint: "f".repeat(64),
          sourceClass: "structured-complete",
          completenessState: "COMPLETE",
          counts: { messageCount: 3, exchangeCount: 1, assetCount: 3 },
          baseIndexSha256: null,
        });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RevisionLedgerError);
      expect((caught as RevisionLedgerError).code).toBe(
        "ACCEPTED_HASH_UNCHANGED",
      );
      expect((caught as RevisionLedgerError).message).toBe(
        "accepted changed revision must change the Raw hash",
      );
    } finally {
      database.close();
    }
  });

  it("binds missing attachments to the current revision without a new revision or Raw hash change", async () => {
    const database = await seeded();
    try {
      const ledgerBefore = count(
        database,
        "SELECT COUNT(*) AS n FROM change_ledger",
      );
      const transactionsBefore = count(
        database,
        "SELECT COUNT(*) AS n FROM transactions",
      );
      const checksBefore = count(
        database,
        `SELECT sync_check_count AS n FROM conversations WHERE conversation_id = '${CONV}'`,
      );

      const result = applyIdenticalRawAttachmentCompletion(
        database,
        {
          conversationId: CONV,
          runId: "run-r8-11",
          checkedAt: "2026-10-14T06:12:02.000Z",
          candidateRawSha256: RAW_1,
          revisionNumber: 1,
          classification: "identical-raw-attachment-completion",
        },
        [
          await binding(PDF, "fake-invoice.pdf", SHA_PDF, 0),
          await binding(CSV, "fake-table.csv", SHA_CSV, 1),
        ],
      );

      expect(result).toEqual({
        revisionNumber: 1,
        rawSha256: RAW_1,
        assetsCreated: 2,
        relationsCreated: 2,
        syncCheckCount: checksBefore + 1,
      });
      expect(
        queryRows<{
          current_revision: number | bigint;
          current_raw_sha256: string;
          increment_count: number | bigint;
          repair_count: number | bigint;
        }>(
          database,
          `SELECT current_revision, current_raw_sha256, increment_count, repair_count
           FROM conversations WHERE conversation_id = ?1`,
          [CONV],
        ).map((row) => [
          Number(row.current_revision),
          row.current_raw_sha256,
          Number(row.increment_count),
          Number(row.repair_count),
        ]),
      ).toEqual([[1, RAW_1, 0, 0]]);
      expect(
        count(database, "SELECT COUNT(*) AS n FROM conversation_revisions"),
      ).toBe(1);
      expect(
        count(database, "SELECT COUNT(*) AS n FROM change_ledger"),
      ).toBe(ledgerBefore);
      expect(
        count(database, "SELECT COUNT(*) AS n FROM transactions"),
      ).toBe(transactionsBefore);
      expect(
        queryRows<{ asset_id: string; revision_no: number | bigint }>(
          database,
          `SELECT asset_id, revision_no FROM conversation_assets
           WHERE conversation_id = ?1 ORDER BY asset_id`,
          [CONV],
        ).map((row) => [row.asset_id, Number(row.revision_no)]),
      ).toEqual([
        ["provider:" + IMG, 1],
        ["provider:" + PDF, 1],
        ["provider:" + CSV, 1],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
      expect(
        queryRows<{ asset_id: string; sha256: string; relpath: string }>(
          database,
          "SELECT asset_id, sha256, relpath FROM assets ORDER BY asset_id",
        ).map((row) => [row.asset_id, row.sha256, row.relpath]),
      ).toEqual([
        ["provider:" + IMG, SHA_IMG, ROOT + "/Attachments/attachment_" + IMG + ".png"],
        ["provider:" + PDF, SHA_PDF, ROOT + "/Attachments/attachment_fake-invoice.pdf"],
        ["provider:" + CSV, SHA_CSV, ROOT + "/Attachments/attachment_fake-table.csv"],
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
      expect(
        queryRows<{ status: string; candidate_class: string | null }>(
          database,
          `SELECT status, candidate_class FROM run_items
           WHERE run_id = 'run-r8-11' AND conversation_id = ?1`,
          [CONV],
        ).map((row) => [row.status, row.candidate_class]),
      ).toEqual([["UNCHANGED", "identical-raw-attachment-completion"]]);
    } finally {
      database.close();
    }
  });

  it("fails closed without mutating attachments when Raw hash, revision, or bindings do not match", async () => {
    const database = await seeded();
    try {
      const base = {
        conversationId: CONV,
        runId: "run-r8-11",
        checkedAt: "2026-10-14T06:12:02.000Z",
        candidateRawSha256: RAW_1,
        revisionNumber: 1,
        classification: "identical-raw-attachment-completion",
      };
      const pdf = await binding(PDF, "fake-invoice.pdf", SHA_PDF, 0);
      const cases: Array<[string, () => unknown]> = [
        [
          "UNCHANGED_HASH_MISMATCH",
          () =>
            applyIdenticalRawAttachmentCompletion(
              database,
              { ...base, candidateRawSha256: RAW_2 },
              [pdf],
            ),
        ],
        [
          "BASE_STATE_MISMATCH",
          () =>
            applyIdenticalRawAttachmentCompletion(
              database,
              { ...base, revisionNumber: 2 },
              [pdf],
            ),
        ],
        [
          "INVALID_INPUT",
          () =>
            applyIdenticalRawAttachmentCompletion(database, base, []),
        ],
      ];
      const pdfRev2 = await binding(PDF, "fake-invoice.pdf", SHA_PDF, 0, 2);
      cases.push([
        "INVALID_INPUT",
        () =>
          applyIdenticalRawAttachmentCompletion(database, base, [pdfRev2]),
      ]);
      const codes: string[] = [];
      for (const [, run] of cases) {
        try {
          run();
          codes.push("NO_THROW");
        } catch (error) {
          codes.push(
            error instanceof RevisionLedgerError ? error.code : String(error),
          );
        }
      }
      expect(codes).toEqual(cases.map(([code]) => code));
      expect(count(database, "SELECT COUNT(*) AS n FROM assets")).toBe(1);
      expect(
        count(database, "SELECT COUNT(*) AS n FROM conversation_assets"),
      ).toBe(1);
    } finally {
      database.close();
    }
  });
  it("the bundled index worker session routes the completion request to the index operation", async () => {
    const runtime = await sqlite();
    const database = await seeded(runtime);
    const bytes = exportSqliteDatabase(runtime, database);
    database.close();
    const session = createArchiveIndexWorkerSession(async () => runtime);
    try {
      const initialized = await session.handle({
        id: "init-r8-11",
        type: "initialize",
        archiveUuid: "archive-r8-11",
        now: "2026-10-14T06:12:00.000Z",
        databaseBytes: bytes.slice().buffer,
      });
      expect(initialized.response).toMatchObject({ ok: true });
      const dispatched = await session.handle({
        id: "complete-r8-11",
        type: "production-identical-raw-attachment-completion",
        input: {
          conversationId: CONV,
          runId: "run-r8-11",
          checkedAt: "2026-10-14T06:12:02.000Z",
          candidateRawSha256: RAW_1,
          revisionNumber: 1,
          classification: "identical-raw-attachment-completion",
        },
        attachments: [await binding(PDF, "fake-invoice.pdf", SHA_PDF, 0)],
      });
      expect(dispatched.response).toEqual({
        id: "complete-r8-11",
        ok: true,
        type: "production-identical-raw-attachment-completion",
        result: {
          revisionNumber: 1,
          rawSha256: RAW_1,
          assetsCreated: 1,
          relationsCreated: 1,
          syncCheckCount: 2,
        },
      });
    } finally {
      session.close();
    }
  });
});
