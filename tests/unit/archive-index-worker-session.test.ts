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

  it("inspects a healthy exported archive image with foreign-key enforcement enabled on the transient connection", async () => {
    const session = createArchiveIndexWorkerSession(runtime);

    const initialized = await session.handle({
      id: "init-inspect-existing",
      type: "initialize",
      archiveUuid: "archive-inspect-existing",
      now: "2026-10-07T03:30:00.000Z",
    });
    expect(initialized.response).toMatchObject({
      ok: true,
      type: "initialize",
      result: { valid: true },
    });

    const exported = await session.handle({
      id: "export-inspect-existing",
      type: "export",
    });
    if (
      !exported.response.ok ||
      exported.response.type !== "export"
    ) {
      throw new Error("expected exported healthy index image");
    }

    const inspected = await session.handle({
      id: "inspect-existing",
      type: "inspect",
      databaseBytes:
        exported.response.result.databaseBytes.slice(0),
    });
    expect(inspected.response).toMatchObject({
      ok: true,
      type: "inspect",
      result: {
        state: {
          archiveUuid: "archive-inspect-existing",
          currentIndexGeneration: 0,
        },
        validation: {
          valid: true,
          quickCheck: "ok",
          foreignKeyIssueCount: 0,
          foreignKeysEnabled: true,
          archiveStateCount: 1,
        },
      },
    });

    session.close();
  });

  it("preserves the last healthy database when replacement initialization fails", async () => {
    const session = createArchiveIndexWorkerSession(runtime);

    const initialized = await session.handle({
      id: "init-stable",
      type: "initialize",
      archiveUuid: "archive-stable",
      now: "2026-10-05T00:00:00.000Z",
    });
    expect(initialized.response).toMatchObject({
      ok: true,
      type: "initialize",
      result: { valid: true },
    });

    const before = await session.handle({
      id: "export-before-failed-reinit",
      type: "export",
    });
    if (
      !before.response.ok ||
      before.response.type !== "export"
    ) {
      throw new Error("expected healthy export before failed reinitialize");
    }
    const beforeBytes = new Uint8Array(
      before.response.result.databaseBytes,
    );

    const failed = await session.handle({
      id: "init-invalid",
      type: "initialize",
      archiveUuid: "archive-invalid",
      now: "2026-10-05T00:01:00.000Z",
      databaseBytes: new Uint8Array([
        1, 2, 3, 4, 5, 6, 7, 8,
      ]).buffer,
    });
    expect(failed.response.ok).toBe(false);

    const validated = await session.handle({
      id: "validate-after-failed-reinit",
      type: "validate",
    });
    expect(validated.response).toMatchObject({
      ok: true,
      type: "validate",
      result: { valid: true },
    });

    const after = await session.handle({
      id: "export-after-failed-reinit",
      type: "export",
    });
    if (
      !after.response.ok ||
      after.response.type !== "export"
    ) {
      throw new Error("expected healthy export after failed reinitialize");
    }
    expect(
      new Uint8Array(after.response.result.databaseBytes),
    ).toEqual(beforeBytes);

    session.close();
  });


  it("retries a transient SQLite runtime initialization failure instead of caching the rejected promise", async () => {
    let attempts = 0;
    const session = createArchiveIndexWorkerSession(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error(
            "synthetic transient SQLite runtime init failure",
          );
        }
        return runtime();
      },
    );

    const first = await session.handle({
      id: "init-transient-failure",
      type: "initialize",
      archiveUuid: "archive-runtime-retry",
      now: "2026-10-05T00:02:00.000Z",
    });
    expect(first.response).toMatchObject({
      ok: false,
      type: "initialize",
    });

    const second = await session.handle({
      id: "init-transient-retry",
      type: "initialize",
      archiveUuid: "archive-runtime-retry",
      now: "2026-10-05T00:03:00.000Z",
    });
    expect(second.response).toMatchObject({
      ok: true,
      type: "initialize",
      result: { valid: true },
    });
    expect(attempts).toBe(2);

    session.close();
  });


  it("projects resumable production runs across the SQLite worker boundary without mutating them", async () => {
    const session =
      createArchiveIndexWorkerSession(
        runtime,
      );
    await session.handle({
      id: "resume-init",
      type: "initialize",
      archiveUuid:
        "archive-resume-worker",
      now:
        "2026-10-07T05:00:00.000Z",
    });
    const started =
      await session.handle({
        id: "resume-start",
        type:
          "production-start-run",
        input: {
          runId:
            "run-resume-worker",
          mode:
            "incremental-sync",
          startedAt:
            "2026-10-07T05:01:00.000Z",
          scopeJson:
            JSON.stringify({
              destination:
                "Disposable Resume Archive",
              selectedConversationIds: [
                "conversation-pending",
              ],
            }),
          settingsFingerprint:
            "settings-resume-worker",
        },
      });
    expect(started.response).toMatchObject({
      ok: true,
      type:
        "production-start-run",
    });

    const before =
      await session.handle({
        id: "resume-before",
        type: "export",
      });
    if (
      !before.response.ok ||
      before.response.type !==
        "export"
    ) {
      throw new Error(
        "expected archive export before resumable projection",
      );
    }
    const beforeBytes =
      new Uint8Array(
        before.response.result
          .databaseBytes,
      );

    const resumable =
      await session.handle({
        id: "resume-query",
        type:
          "production-resumable-runs",
      });
    expect(
      resumable.response,
    ).toMatchObject({
      ok: true,
      type:
        "production-resumable-runs",
      result: [
        {
          runId:
            "run-resume-worker",
          mode:
            "incremental-sync",
          runStatus: "RUNNING",
          destination:
            "Disposable Resume Archive",
          settingsFingerprint:
            "settings-resume-worker",
          counts: {
            total: 1,
            completed: 0,
            failed: 0,
            pending: 1,
          },
          items: [
            {
              conversationId:
                "conversation-pending",
              status: "PENDING",
              attemptCount: 0,
              classification:
                "pending",
            },
          ],
          remoteAdmission:
            "BLOCKED_UNTIL_EXPLICIT_USER_ACTION",
          localSafeStatePreserved:
            true,
        },
      ],
    });

    const after =
      await session.handle({
        id: "resume-after",
        type: "export",
      });
    if (
      !after.response.ok ||
      after.response.type !==
        "export"
    ) {
      throw new Error(
        "expected archive export after resumable projection",
      );
    }
    expect(
      new Uint8Array(
        after.response.result
          .databaseBytes,
      ),
    ).toEqual(beforeBytes);

    session.close();
  });

  it("updates an open production run scope across the worker protocol without replacing its lineage", async () => {
    const session =
      createArchiveIndexWorkerSession(
        runtime,
      );
    await session.handle({
      id: "scope-init",
      type: "initialize",
      archiveUuid:
        "archive-scope-worker",
      now:
        "2026-10-09T00:00:00.000Z",
    });
    const started =
      await session.handle({
        id: "scope-start",
        type:
          "production-start-run",
        input: {
          runId:
            "run-scope-worker",
          mode: "full-export",
          startedAt:
            "2026-10-09T00:01:00.000Z",
          scopeJson:
            JSON.stringify({
              selectedConversationIds: [],
              scopeResolution:
                "pending-provider-inventory",
            }),
          settingsFingerprint:
            "settings-scope-worker",
        },
      });
    expect(started.response).toMatchObject({
      ok: true,
      type:
        "production-start-run",
    });

    const resolvedScope =
      JSON.stringify({
        selectedConversationIds: [
          "conversation-a",
          "conversation-b",
        ],
        scopeResolution:
          "resolved",
        sourceMode: "live",
      });
    const updated =
      await session.handle({
        id: "scope-update",
        type:
          "production-update-run-scope",
        input: {
          runId:
            "run-scope-worker",
          scopeJson:
            resolvedScope,
        },
      });
    expect(updated.response).toMatchObject({
      ok: true,
      type:
        "production-update-run-scope",
    });

    const resumable =
      await session.handle({
        id: "scope-resumable",
        type:
          "production-resumable-runs",
      });
    expect(resumable.response).toMatchObject({
      ok: true,
      type:
        "production-resumable-runs",
      result: [
        {
          runId:
            "run-scope-worker",
          mode: "full-export",
          runStatus: "RUNNING",
          startedAt:
            "2026-10-09T00:01:00.000Z",
          scopeJson:
            resolvedScope,
          settingsFingerprint:
            "settings-scope-worker",
        },
      ],
    });

    session.close();
  });

  it("preserves worker message order when initialize is awaiting runtime and close arrives next", async () => {
    let releaseRuntime!: () => void;
    const runtimeGate = new Promise<void>((resolve) => {
      releaseRuntime = resolve;
    });

    const session = createArchiveIndexWorkerSession(
      async () => {
        await runtimeGate;
        return runtime();
      },
    );

    const initialize = session.handle({
      id: "ordered-init",
      type: "initialize",
      archiveUuid: "archive-ordered",
      now: "2026-10-05T01:05:00.000Z",
    });
    const close = session.handle({
      id: "ordered-close",
      type: "close",
    });

    releaseRuntime();

    await expect(initialize).resolves.toMatchObject({
      response: {
        ok: true,
        type: "initialize",
      },
    });
    await expect(close).resolves.toMatchObject({
      response: {
        ok: true,
        type: "close",
      },
    });

    const validate = await session.handle({
      id: "ordered-validate",
      type: "validate",
    });
    expect(validate.response).toMatchObject({
      ok: false,
      type: "validate",
    });

    session.close();
  });

});

describe("R8 worker session response shapes", () => {
  it("propagates a coded error's code, omits code for uncoded errors, and returns ok:true attachment lists", async () => {
    const session = createArchiveIndexWorkerSession(runtime);
    expect((await session.handle({ id: "b", type: "initialize", archiveUuid: "", now: "bad" } as never)).response).toEqual({
      id: "b", ok: false, type: "initialize",
      error: { name: "ArchiveIndexError", message: "archiveUuid must be non-empty", code: "INVALID_ARCHIVE_UUID" },
    });
    expect((await session.handle({ id: "e", type: "export" })).response).toEqual({
      id: "e", ok: false, type: "export", error: { name: "Error", message: "Archive Index worker is not initialized" },
    });
    await session.handle({ id: "i", type: "initialize", archiveUuid: "archive-r8", now: "2026-10-03T00:00:00.000Z" });
    expect((await session.handle({ id: "pa", type: "production-conversation-attachments", conversationId: "none" } as never)).response).toEqual({
      id: "pa", ok: true, type: "production-conversation-attachments", result: [],
    });
    session.close();
  });
});
