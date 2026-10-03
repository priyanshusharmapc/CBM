import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  assertArchiveIndexValid,
  initializeArchiveIndex,
  queryRows,
  readArchiveIndexState,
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
  it("creates the exact v1 table baseline with foreign keys enabled", async () => {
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
        schemaVersion: 1,
        archiveStateCount: 1,
      });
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
