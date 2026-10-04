
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  execute,
  initializeArchiveIndex,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  RunForensicLogIndexError,
  bindRunForensicLogArtifacts,
  readRunForensicLogBinding,
} from "../../src/logging/run-log-index.js";

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const db = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(db, {
    archiveUuid: "archive-t028-run-log-index",
    now: "2026-10-04T09:00:00.000Z",
  });
  return db;
}

describe("T028 run forensic-log index binding", () => {
  it("binds canonical summary and manifest paths onto an existing T011 run row", async () => {
    const db = await database();
    try {
      execute(
        db,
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
           'run-t028',
           'Full Export',
           '2026-10-04T09:00:00.000Z',
           NULL,
           'RUNNING',
           '{"scope":"all"}',
           'settings-t028',
           7,
           NULL,
           NULL,
           NULL
         )`,
      );

      expect(
        bindRunForensicLogArtifacts(db, "run-t028"),
      ).toEqual({
        runId: "run-t028",
        summaryPath: "_logs/run-t028/Run Summary.md",
        manifestPath: "_logs/run-t028/run-manifest.json",
      });
      expect(
        readRunForensicLogBinding(db, "run-t028"),
      ).toEqual({
        runId: "run-t028",
        summaryPath: "_logs/run-t028/Run Summary.md",
        manifestPath: "_logs/run-t028/run-manifest.json",
      });
    } finally {
      db.close();
    }
  });

  it("returns null before the artifact binding is written", async () => {
    const db = await database();
    try {
      execute(
        db,
        `INSERT INTO runs(
           run_id,
           mode,
           started_at,
           status,
           scope_json,
           settings_fingerprint
         ) VALUES(
           'run-unbound',
           'Recovery',
           '2026-10-04T09:10:00.000Z',
           'RUNNING',
           '{"scope":"recovery"}',
           'settings-t028'
         )`,
      );

      expect(
        readRunForensicLogBinding(db, "run-unbound"),
      ).toBeNull();
    } finally {
      db.close();
    }
  });

  it("fails closed when binding a log to a run that does not exist", async () => {
    const db = await database();
    try {
      expect(() =>
        bindRunForensicLogArtifacts(
          db,
          "missing-run",
        ),
      ).toThrowError(RunForensicLogIndexError);

      try {
        bindRunForensicLogArtifacts(
          db,
          "missing-run",
        );
      } catch (error) {
        expect(error).toMatchObject({
          code: "RUN_NOT_FOUND",
        });
      }
    } finally {
      db.close();
    }
  });
});
