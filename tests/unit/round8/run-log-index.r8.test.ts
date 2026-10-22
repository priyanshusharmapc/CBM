import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";
import { execute, initializeArchiveIndex, queryRows, type SqliteDatabasePort } from "../../../src/index/archive-index.js";
import { openTransientSqliteDatabase, type SqliteRuntimePort } from "../../../src/index/sqlite-runtime.js";
import { RunForensicLogIndexError, bindRunForensicLogArtifacts, readRunForensicLogBinding } from "../../../src/logging/run-log-index.js";

async function db(): Promise<SqliteDatabasePort> {
  const sqlite = (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const d = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(d, { archiveUuid: "archive-r8-fake", now: "2026-10-14T00:00:00.000Z" });
  execute(d, `INSERT INTO runs(run_id,mode,started_at,status,scope_json,settings_fingerprint,archive_base_generation) VALUES('run-r8.a_1','Full Export','2026-10-14T00:00:00.000Z','RUNNING','{}','fp',1)`);
  return d;
}
function errCode(f: () => unknown): string { try { f(); return "OK"; } catch (e) { return (e as RunForensicLogIndexError).code; } }
describe("R8 run-log-index (verified output)", () => {
  it("binds and reads back exact relative paths", async () => {
    const d = await db();
    expect(readRunForensicLogBinding(d, "run-r8.a_1")).toBe(null);
    const b = bindRunForensicLogArtifacts(d, "run-r8.a_1");
    expect(b).toEqual({ runId: "run-r8.a_1", summaryPath: "_logs/run-r8.a_1/Run Summary.md", manifestPath: "_logs/run-r8.a_1/run-manifest.json" });
    expect(readRunForensicLogBinding(d, "run-r8.a_1")).toEqual(b);
    expect(queryRows(d, "SELECT summary_relpath s, forensic_manifest_relpath m FROM runs", [])).toEqual([{ s: "_logs/run-r8.a_1/Run Summary.md", m: "_logs/run-r8.a_1/run-manifest.json" }]);
  });
  it("rejects bad ids and unknown runs with exact codes", async () => {
    const d = await db();
    expect(errCode(() => bindRunForensicLogArtifacts(d, "missing"))).toBe("RUN_NOT_FOUND");
    expect(errCode(() => bindRunForensicLogArtifacts(d, "bad/id"))).toBe("INVALID_RUN_ID");
    expect(errCode(() => readRunForensicLogBinding(d, ""))).toBe("INVALID_RUN_ID");
    expect(errCode(() => readRunForensicLogBinding(d, "x".repeat(129)))).toBe("INVALID_RUN_ID");
    expect(errCode(() => readRunForensicLogBinding(d, "x".repeat(128)))).toBe("OK");
    execute(d, "UPDATE runs SET summary_relpath='s' WHERE run_id='run-r8.a_1'");
    expect(readRunForensicLogBinding(d, "run-r8.a_1")).toBe(null);
  });
});
