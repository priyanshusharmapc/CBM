import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  assertArchiveIndexValid,
  initializeArchiveIndex,
  projectIndexCompletionAxis,
  queryRows,
  readArchiveIndexState,
  validateArchiveIndex,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  ARCHIVE_INDEX_SCHEMA_VERSION,
  ARCHIVE_INDEX_TABLE_NAMES,
} from "../../src/index/schema.js";

async function runtime(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

describe("T011 SQLite Archive Index schema", () => {
  it("creates the exact v2 table baseline with foreign keys enabled", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      const state = initializeArchiveIndex(database, {
        archiveUuid: "archive-schema-test",
        now: "2026-10-03T00:00:00.000Z",
      });

      expect(state.schemaVersion).toBe(
        ARCHIVE_INDEX_SCHEMA_VERSION,
      );
      expect(state.archiveUuid).toBe(
        "archive-schema-test",
      );

      const tableRows = queryRows<{ name: string }>(
        database,
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      );
      expect(tableRows.map((row) => row.name)).toEqual(
        [...ARCHIVE_INDEX_TABLE_NAMES].sort(),
      );

      expect(assertArchiveIndexValid(database)).toMatchObject({
        valid: true,
        quickCheck: "ok",
        foreignKeyIssueCount: 0,
        foreignKeysEnabled: true,
        schemaVersion: ARCHIVE_INDEX_SCHEMA_VERSION,
        archiveStateCount: 1,
      });
    } finally {
      database.close();
    }
  });

  it("migrates a v1 conversations table forward without losing rows", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      database.exec(`
        CREATE TABLE schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO schema_meta(key, value) VALUES
          ('schema_version', '1'),
          ('archive_contract_version', '1.0.0');
        CREATE TABLE archive_state(
          id INTEGER PRIMARY KEY,
          archive_uuid TEXT NOT NULL UNIQUE,
          schema_version INTEGER NOT NULL,
          archive_contract_version TEXT NOT NULL,
          current_index_generation INTEGER NOT NULL,
          current_index_sha256 TEXT,
          last_commit_id TEXT,
          updated_at TEXT NOT NULL
        );
        INSERT INTO archive_state(
          id, archive_uuid, schema_version, archive_contract_version,
          current_index_generation, current_index_sha256, last_commit_id, updated_at
        ) VALUES(1, 'archive-v1', 1, '1.0.0', 0, NULL, NULL, '2026-10-10T00:00:00.000Z');
        CREATE TABLE conversations(
          conversation_id TEXT PRIMARY KEY,
          project_id TEXT,
          display_title TEXT NOT NULL,
          canonical_relpath TEXT NOT NULL UNIQUE,
          source_scope TEXT NOT NULL,
          current_revision INTEGER NOT NULL DEFAULT 0,
          current_raw_sha256 TEXT,
          current_normalized_sha256 TEXT,
          completeness_state TEXT NOT NULL,
          status TEXT NOT NULL,
          first_archived_at TEXT,
          last_checked_at TEXT,
          last_accepted_at TEXT,
          sync_check_count INTEGER NOT NULL DEFAULT 0,
          increment_count INTEGER NOT NULL DEFAULT 0,
          repair_count INTEGER NOT NULL DEFAULT 0,
          rejected_candidate_count INTEGER NOT NULL DEFAULT 0
        );
        INSERT INTO conversations(
          conversation_id, display_title, canonical_relpath, source_scope,
          completeness_state, status
        ) VALUES('legacy-v1', 'Legacy', 'General/Legacy/', 'general', 'COMPLETE', 'ACCEPTED');
      `);

      const state = initializeArchiveIndex(database, {
        archiveUuid: "archive-v1",
        now: "2026-10-10T00:01:00.000Z",
      });
      const columns = queryRows<{ name: string }>(
        database,
        "PRAGMA table_info(conversations)",
      ).map((row) => row.name);
      expect(state.schemaVersion).toBe(
        ARCHIVE_INDEX_SCHEMA_VERSION,
      );
      expect(columns).toEqual(
        expect.arrayContaining([
          "is_starred",
          "is_archived",
          "is_pinned",
          "output_format_version",
        ]),
      );
      expect(
        queryRows<{ conversation_id: string }>(
          database,
          "SELECT conversation_id FROM conversations WHERE conversation_id = 'legacy-v1'",
        ),
      ).toEqual([{ conversation_id: "legacy-v1" }]);
      expect(
        queryRows<{ schema_version: string }>(
          database,
          "SELECT value AS schema_version FROM schema_meta WHERE key = 'schema_version'",
        ),
      ).toEqual([{ schema_version: String(ARCHIVE_INDEX_SCHEMA_VERSION) }]);
    } finally {
      database.close();
    }
  });

  it("migrates a v2 index forward and keeps a missing output format version", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      database.exec(`
        CREATE TABLE schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO schema_meta(key, value) VALUES
          ('schema_version', '2'),
          ('archive_contract_version', '1.0.0');
        CREATE TABLE archive_state(
          id INTEGER PRIMARY KEY,
          archive_uuid TEXT NOT NULL UNIQUE,
          schema_version INTEGER NOT NULL,
          archive_contract_version TEXT NOT NULL,
          current_index_generation INTEGER NOT NULL,
          current_index_sha256 TEXT,
          last_commit_id TEXT,
          updated_at TEXT NOT NULL
        );
        INSERT INTO archive_state(
          id, archive_uuid, schema_version, archive_contract_version,
          current_index_generation, current_index_sha256, last_commit_id, updated_at
        ) VALUES(1, 'archive-v2', 2, '1.0.0', 3, NULL, NULL, '2026-10-11T00:00:00.000Z');
        CREATE TABLE conversations(
          conversation_id TEXT PRIMARY KEY,
          project_id TEXT,
          display_title TEXT NOT NULL,
          canonical_relpath TEXT NOT NULL UNIQUE,
          source_scope TEXT NOT NULL,
          current_revision INTEGER NOT NULL DEFAULT 0,
          current_raw_sha256 TEXT,
          current_normalized_sha256 TEXT,
          completeness_state TEXT NOT NULL,
          status TEXT NOT NULL,
          is_starred INTEGER,
          is_archived INTEGER,
          is_pinned INTEGER,
          first_archived_at TEXT,
          last_checked_at TEXT,
          last_accepted_at TEXT,
          sync_check_count INTEGER NOT NULL DEFAULT 0,
          increment_count INTEGER NOT NULL DEFAULT 0,
          repair_count INTEGER NOT NULL DEFAULT 0,
          rejected_candidate_count INTEGER NOT NULL DEFAULT 0
        );
        INSERT INTO conversations(
          conversation_id, display_title, canonical_relpath, source_scope,
          current_revision, completeness_state, status, sync_check_count
        ) VALUES('legacy-v2', 'Legacy v2', 'General/Legacy v2/', 'general', 1, 'COMPLETE', 'ACCEPTED', 4);
      `);
      const state = initializeArchiveIndex(database, {
        archiveUuid: "archive-v2",
        now: "2026-10-11T00:01:00.000Z",
      });
      expect(state.schemaVersion).toBe(ARCHIVE_INDEX_SCHEMA_VERSION);
      expect(validateArchiveIndex(database).quickCheck).toBe("ok");
      expect(
        queryRows<{
          readonly conversation_id: string;
          readonly output_format_version: number | null;
          readonly sync_check_count: number | bigint;
        }>(
          database,
          "SELECT conversation_id, output_format_version, sync_check_count FROM conversations",
        ),
      ).toEqual([
        {
          conversation_id: "legacy-v2",
          output_format_version: null,
          sync_check_count: 4,
        },
      ]);
    } finally {
      database.close();
    }
  });

  it("fails closed on archive contract-version drift in schema metadata or archive_state", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-contract-drift",
        now: "2026-10-08T00:00:00.000Z",
      });

      database.exec(
        "UPDATE schema_meta SET value = '9.9.9' WHERE key = 'archive_contract_version'",
      );
      expect(validateArchiveIndex(database).valid).toBe(false);

      database.exec(
        "UPDATE schema_meta SET value = '1.0.0' WHERE key = 'archive_contract_version'; " +
          "UPDATE archive_state SET archive_contract_version = '9.9.9' WHERE id = 1",
      );
      const validation = validateArchiveIndex(database);
      const state = readArchiveIndexState(database) ?? null;
      expect(validation.valid).toBe(false);
      expect(
        projectIndexCompletionAxis(
          validation,
          state,
        ).valid,
      ).toBe(false);
    } finally {
      database.close();
    }
  });

  it("declares lineage FKs and still fails closed on externally injected orphan lineage", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-lineage-drift",
        now: "2026-10-08T00:00:00.000Z",
      });

      type ForeignKeyRow = {
        readonly table: string;
        readonly from: string;
        readonly to: string;
        readonly on_delete: string;
      };
      expect(
        queryRows<ForeignKeyRow>(
          database,
          "PRAGMA foreign_key_list(conversation_revisions)",
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table: "runs",
            from: "run_id",
            to: "run_id",
            on_delete: "SET NULL",
          }),
        ]),
      );
      expect(
        queryRows<ForeignKeyRow>(
          database,
          "PRAGMA foreign_key_list(ingest_sources)",
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table: "runs",
            from: "run_id",
            to: "run_id",
            on_delete: "SET NULL",
          }),
        ]),
      );
      expect(
        queryRows<ForeignKeyRow>(
          database,
          "PRAGMA foreign_key_list(run_items)",
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table: "transactions",
            from: "commit_id",
            to: "commit_id",
            on_delete: "SET NULL",
          }),
        ]),
      );
      expect(
        queryRows<ForeignKeyRow>(
          database,
          "PRAGMA foreign_key_list(archive_state)",
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table: "transactions",
            from: "last_commit_id",
            to: "commit_id",
            on_delete: "SET NULL",
          }),
        ]),
      );

      database.exec("PRAGMA foreign_keys = OFF");
      database.exec(`
        INSERT INTO conversations(
          conversation_id, display_title, canonical_relpath, source_scope,
          current_revision, current_raw_sha256, completeness_state, status
        ) VALUES(
          'conversation-lineage', 'Lineage', 'General/Lineage/', 'general',
          1, 'raw-lineage', 'COMPLETE', 'ACCEPTED'
        );
        INSERT INTO conversation_revisions(
          conversation_id, revision_no, accepted_at, raw_relpath, raw_sha256,
          source_fingerprint, source_class, completeness_state, message_count,
          exchange_count, asset_count, acceptance_class, acceptance_reason,
          run_id, is_current
        ) VALUES(
          'conversation-lineage', 1, '2026-10-08T00:00:00.000Z',
          'General/Lineage/Raw Conversation.json', 'raw-lineage',
          'fingerprint-lineage', 'STRUCTURED_COMPLETE', 'COMPLETE',
          1, 1, 0, 'initial', 'test', 'missing-run', 1
        );
        INSERT INTO ingest_sources(
          ingest_id, run_id, source_type, trust_class, completeness_state,
          metadata_json, created_at
        ) VALUES(
          'ingest-lineage', 'missing-run-2', 'fixture', 'structured-complete',
          'COMPLETE', '{}', '2026-10-08T00:00:00.000Z'
        );
        INSERT INTO runs(
          run_id, mode, started_at, status, scope_json, settings_fingerprint
        ) VALUES(
          'run-lineage', 'incremental-sync', '2026-10-08T00:00:00.000Z',
          'RUNNING', '{}', 'settings'
        );
        INSERT INTO run_items(
          run_id, conversation_id, status, attempt_count, commit_id
        ) VALUES(
          'run-lineage', 'conversation-lineage', 'COMMITTED', 1,
          'missing-commit'
        );
        UPDATE archive_state
        SET last_commit_id = 'missing-archive-commit'
        WHERE id = 1;
      `);
      database.exec("PRAGMA foreign_keys = ON");

      const validation = validateArchiveIndex(database);
      expect(validation.foreignKeyIssueCount).toBe(4);
      expect(validation.lineageIssueCount).toBe(4);
      expect(validation.valid).toBe(false);
    } finally {
      database.close();
    }
  });

  it("migrates the legacy run_items conversation foreign key without losing durable attempt rows", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-run-items-migration",
        now: "2026-10-09T00:00:00.000Z",
      });
      database.exec(`
        INSERT INTO conversations(
          conversation_id, display_title, canonical_relpath, source_scope,
          completeness_state, status
        ) VALUES(
          'conversation-existing',
          'Existing',
          'General/Existing/',
          'general',
          'UNKNOWN',
          'DISCOVERED'
        );
        INSERT INTO runs(
          run_id, mode, started_at, status, scope_json, settings_fingerprint
        ) VALUES(
          'run-existing',
          'incremental-sync',
          '2026-10-09T00:00:00.000Z',
          'RUNNING',
          '{}',
          'settings'
        );
        DROP TABLE run_items;
        CREATE TABLE run_items (
          run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
          conversation_id TEXT NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
          status TEXT NOT NULL,
          candidate_class TEXT,
          attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
          error_code TEXT,
          commit_id TEXT REFERENCES transactions(commit_id) ON DELETE SET NULL,
          PRIMARY KEY (run_id, conversation_id)
        );
        CREATE INDEX idx_run_items_status
          ON run_items(run_id, status);
        INSERT INTO run_items(
          run_id, conversation_id, status, candidate_class,
          attempt_count, error_code, commit_id
        ) VALUES(
          'run-existing',
          'conversation-existing',
          'FAILED',
          'ENGINE_FAILURE',
          2,
          'Error',
          NULL
        );
      `);

      initializeArchiveIndex(database, {
        archiveUuid: "archive-run-items-migration",
        now: "2026-10-09T00:01:00.000Z",
      });

      expect(
        queryRows<{
          table: string;
          from: string;
        }>(
          database,
          "PRAGMA foreign_key_list(run_items)",
        ),
      ).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            table: "conversations",
            from: "conversation_id",
          }),
        ]),
      );
      expect(
        queryRows<{
          conversation_id: string;
          status: string;
          attempt_count: number;
        }>(
          database,
          `SELECT conversation_id, status, attempt_count
           FROM run_items
           WHERE run_id = 'run-existing'`,
        ),
      ).toEqual([
        {
          conversation_id: "conversation-existing",
          status: "FAILED",
          attempt_count: 2,
        },
      ]);
    } finally {
      database.close();
    }
  });

  it("allows run_items to durably track a selected attempt before first conversation acceptance", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-run-attempt-scope",
        now: "2026-10-09T00:00:00.000Z",
      });

      database.exec(
        `INSERT INTO runs(
           run_id, mode, started_at, status, scope_json, settings_fingerprint
         ) VALUES(
           'run-attempt-scope', 'incremental-sync',
           '2026-10-09T00:00:00.000Z', 'RUNNING', '{}', 'settings'
         )`,
      );

      expect(() =>
        database.exec(
          `INSERT INTO run_items(
             run_id, conversation_id, status, attempt_count
           ) VALUES(
             'run-attempt-scope', 'conversation-not-yet-accepted', 'RUNNING', 1
           )`,
        ),
      ).not.toThrow();

      expect(
        queryRows<{
          conversation_id: string;
          status: string;
          attempt_count: number;
        }>(
          database,
          `SELECT conversation_id, status, attempt_count
           FROM run_items
           WHERE run_id = 'run-attempt-scope'`,
        ),
      ).toEqual([
        {
          conversation_id:
            "conversation-not-yet-accepted",
          status: "RUNNING",
          attempt_count: 1,
        },
      ]);
    } finally {
      database.close();
    }
  });

  it("fails closed when conversations disagree with their sole current revision", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-current-drift",
        now: "2026-10-08T00:00:00.000Z",
      });
      database.exec(`
        INSERT INTO conversations(
          conversation_id, display_title, canonical_relpath, source_scope,
          current_revision, current_raw_sha256, completeness_state, status
        ) VALUES
          (
            'conversation-current', 'Current', 'General/Current/', 'general',
            1, 'raw-expected', 'COMPLETE', 'ACCEPTED'
          ),
          (
            'conversation-discovered', 'Discovered', 'General/Discovered/', 'general',
            0, NULL, 'UNKNOWN', 'DISCOVERED'
          );
        INSERT INTO conversation_revisions(
          conversation_id, revision_no, accepted_at, raw_relpath, raw_sha256,
          source_fingerprint, source_class, completeness_state, message_count,
          exchange_count, asset_count, acceptance_class, acceptance_reason,
          run_id, is_current
        ) VALUES(
          'conversation-current', 1, '2026-10-08T00:00:00.000Z',
          'General/Current/Raw Conversation.json', 'raw-actual',
          'fingerprint-current', 'STRUCTURED_COMPLETE', 'COMPLETE',
          1, 1, 0, 'initial', 'test', NULL, 1
        );
      `);

      const validation = validateArchiveIndex(database);
      expect(
        validation.logicalCurrentRevisionIssueCount,
      ).toBe(1);
      expect(validation.valid).toBe(false);
    } finally {
      database.close();
    }
  });

  it("exports and reopens the canonical SQLite image without browser-private persistence", async () => {
    const sqlite = await runtime();
    const database = openTransientSqliteDatabase(sqlite);
    try {
      initializeArchiveIndex(database, {
        archiveUuid: "archive-export-test",
        now: "2026-10-03T00:00:00.000Z",
      });
      database.exec(
        "INSERT INTO projects(project_id, display_name, canonical_relpath, source_scope, status) VALUES('project-1', 'Project One', 'Projects/Project One/', 'projects', 'ACTIVE')",
      );

      const bytes = exportSqliteDatabase(
        sqlite,
        database,
      );
      expect(bytes.byteLength).toBeGreaterThan(0);

      const reopened = openTransientSqliteDatabase(
        sqlite,
        bytes,
      );
      try {
        initializeArchiveIndex(reopened, {
          archiveUuid: "archive-export-test",
          now: "2026-10-03T00:00:00.000Z",
        });
        expect(
          readArchiveIndexState(reopened)?.archiveUuid,
        ).toBe("archive-export-test");
        expect(
          queryRows<{ project_id: string }>(
            reopened,
            "SELECT project_id FROM projects",
          ),
        ).toEqual([{ project_id: "project-1" }]);

        reopened.exec(
          "CREATE TABLE imported_growth(value TEXT); INSERT INTO imported_growth(value) VALUES(printf('%.*c', 32768, 'x'));",
        );
        expect(
          queryRows<{ length: number }>(
            reopened,
            "SELECT length(value) AS length FROM imported_growth",
          ),
        ).toEqual([{ length: 32768 }]);
      } finally {
        reopened.close();
      }
    } finally {
      database.close();
    }
  });
});
