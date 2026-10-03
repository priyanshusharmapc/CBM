import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  createArchiveIndexWorkerSession,
} from "../../src/index/sqlite-worker-session.js";
import type { SqliteRuntimePort } from "../../src/index/sqlite-runtime.js";

async function runtime(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

describe("T011 SQLite dedicated-worker session protocol", () => {
  it("initializes, validates, exports, closes, and reopens a SQLite image through the worker session contract", async () => {
    const session = createArchiveIndexWorkerSession(runtime);

    const initialized = await session.handle({
      id: "init-1",
      type: "initialize",
      archiveUuid: "archive-worker-test",
      now: "2026-10-03T00:00:00.000Z",
    });
    expect(initialized.response).toMatchObject({
      id: "init-1",
      ok: true,
      type: "initialize",
      result: { valid: true },
    });

    const exported = await session.handle({
      id: "export-1",
      type: "export",
    });
    expect(exported.response.ok).toBe(true);
    expect(exported.transfer).toHaveLength(1);
    if (
      !exported.response.ok ||
      exported.response.type !== "export"
    ) {
      throw new Error("expected export response");
    }
    const bytes = new Uint8Array(
      exported.response.result.databaseBytes,
    );
    expect(bytes.byteLength).toBeGreaterThan(0);

    const closed = await session.handle({
      id: "close-1",
      type: "close",
    });
    expect(closed.response).toMatchObject({
      ok: true,
      type: "close",
    });

    const reopened = await session.handle({
      id: "init-2",
      type: "initialize",
      archiveUuid: "archive-worker-test",
      now: "2026-10-03T00:00:00.000Z",
      databaseBytes: bytes.slice().buffer,
    });
    expect(reopened.response).toMatchObject({
      ok: true,
      type: "initialize",
      result: { valid: true },
    });

    session.close();
  });
});
