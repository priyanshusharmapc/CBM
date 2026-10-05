import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  execute,
  initializeArchiveIndex,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  readProductionSemanticStatuses,
} from "../../src/index/production-operations.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";

async function database():
  Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as
      SqliteRuntimePort;
  const db =
    openTransientSqliteDatabase(
      sqlite,
    );
  initializeArchiveIndex(db, {
    archiveUuid:
      "archive-production-semantics-test",
    now:
      "2026-10-05T08:35:00.000Z",
  });
  return db;
}

function seedAcceptedConversation(
  db: SqliteDatabasePort,
): void {
  execute(
    db,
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
       'Production Semantic Test',
       'General/Production Semantic Test/',
       'general',
       1,
       ?1,
       ?2,
       'COMPLETE',
       'ACCEPTED',
       '2026-10-05T08:35:00.000Z',
       '2026-10-05T08:35:00.000Z',
       '2026-10-05T08:35:00.000Z',
       1, 0, 0, 0
     )`,
    [
      "1".repeat(64),
      "2".repeat(64),
    ],
  );
  execute(
    db,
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
       '2026-10-05T08:35:00.000Z',
       '2026-10-05T08:35:00.000Z',
       'General/Production Semantic Test/Raw Conversation.json',
       ?1,
       ?2,
       'structured-complete',
       'COMPLETE',
       2,
       1,
       0,
       NULL,
       'initial',
       'initial archive',
       NULL,
       1
     )`,
    [
      "1".repeat(64),
      "f".repeat(64),
    ],
  );
}

describe(
  "production semantic status projection",
  () => {
    it(
      "does not let a missing accepted conversation abort T030 disclosure",
      async () => {
        const db =
          await database();
        try {
          expect(
            readProductionSemanticStatuses(
              db,
              [
                "not-accepted",
              ],
            ),
          ).toEqual([]);
        } finally {
          db.close();
        }
      },
    );

    it(
      "reports missing optional semantics for a valid accepted revision",
      async () => {
        const db =
          await database();
        try {
          seedAcceptedConversation(
            db,
          );
          expect(
            readProductionSemanticStatuses(
              db,
              [
                "conversation-1",
              ],
            ),
          ).toEqual([
            expect.objectContaining({
              conversationId:
                "conversation-1",
              currentAcceptedRevision:
                1,
              workState:
                "MISSING",
              queueState:
                "MISSING",
              currentSemantic:
                null,
            }),
          ]);
        } finally {
          db.close();
        }
      },
    );
  },
);
