import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  normalizeProviderExposedConversation,
  type NormalizedJsonValue,
} from "../../src/domain/normalized-content.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  initializeArchiveIndex,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  rebuildDeterministicArchiveIndex,
} from "../../src/index/rebuild.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  buildRawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";
import {
  collectProductionArchiveIndexRebuildSnapshot,
  preserveDamagedArchiveIndex,
} from "../../src/application/production-index-recovery.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

function rawFixture(): NormalizedJsonValue {
  return {
    id: "recovery-conv",
    conversation_id: "recovery-conv",
    title: "Filesystem Recovery Fixture",
    project_id: null,
    project_name: null,
    create_time: 1,
    update_time: 2,
    current_node: "assistant",
    mapping: {
      user: {
        id: "user",
        parent: null,
        children: ["assistant"],
        message: {
          id: "m-user",
          author: { role: "user" },
          content: { parts: ["Prompt"] },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: "m-assistant",
          author: { role: "assistant" },
          content: { parts: ["Answer"] },
        },
      },
    },
  };
}

async function seedConversation(
  memory: MemoryFileSystemAccess,
): Promise<void> {
  const normalized =
    normalizeProviderExposedConversation({
      conversationId: "recovery-conv",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [
            { type: "text", text: "Prompt" },
          ],
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "Answer" },
          ],
        },
      ],
    });
  const baseline =
    await buildRawNormalizedBaseline({
      raw: {
        authority: "canonical-object",
        value: rawFixture(),
      },
      normalized,
    });
  for (const artifact of baseline.artifacts) {
    memory.setFile(
      "General/Filesystem Recovery/" +
        artifact.relativePath,
      artifact.bytes,
    );
  }
}

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  return openTransientSqliteDatabase(sqlite);
}

describe("filesystem-first production index Recovery", () => {
  it("collects a validated canonical conversation into a deterministic rebuild snapshot", async () => {
    const memory = new MemoryFileSystemAccess();
    await seedConversation(memory);
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );

    const report =
      await collectProductionArchiveIndexRebuildSnapshot({
        filesystem,
        archiveUuid: "archive-recovery-test",
        now: "2026-10-12T00:00:00.000Z",
      });

    expect(
      report.recoveredConversationIds,
    ).toEqual(["recovery-conv"]);
    expect(
      report.skippedConversationRoots,
    ).toEqual([]);
    expect(
      report.snapshot.archiveState,
    ).toMatchObject({
      archive_uuid: "archive-recovery-test",
      current_index_generation: 0,
    });
    expect(
      report.snapshot.rows.conversations,
    ).toEqual([
      expect.objectContaining({
        conversation_id: "recovery-conv",
        canonical_relpath:
          "General/Filesystem Recovery/",
        current_revision: 1,
        status: "RECOVERY_REQUIRED",
        completeness_state: "PARTIAL",
      }),
    ]);
    expect(
      report.snapshot.rows.conversation_revisions,
    ).toEqual([
      expect.objectContaining({
        conversation_id: "recovery-conv",
        revision_no: 1,
        raw_relpath:
          "General/Filesystem Recovery/Raw Conversation.json",
        source_class: "manual-recovery",
        is_current: 1,
      }),
    ]);

    const db = await database();
    initializeArchiveIndex(db, {
      archiveUuid: "bootstrap",
      now: "2026-10-12T00:00:00.000Z",
    });
    expect(() =>
      rebuildDeterministicArchiveIndex(
        db,
        report.snapshot,
      ),
    ).not.toThrow();
    db.close();
  });

  it("preserves invalid index bytes as recovery evidence before replacement", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    const damaged = new Uint8Array([1, 2, 3, 4]);

    const path =
      await preserveDamagedArchiveIndex(
        filesystem,
        damaged,
      );

    expect(path).toMatch(
      /^Index\/Recovery Evidence\/Archive Index\.invalid\.[0-9a-f]+\.sqlite$/,
    );
    expect(memory.getFile(path)).toEqual(damaged);
  });
  it("round 5: rebuilt output rows use the canonical conversation-relative basis and run history is restored from _logs", async () => {
    const memory = new MemoryFileSystemAccess();
    await seedConversation(memory);
    const enc = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    memory.setFile("_logs/run-full-export-aaa/execution-report.json", enc({
      runId: "run-full-export-aaa", mode: "full-export", cleanComplete: true,
      startedAt: "2026-10-13T19:10:15.598Z", endedAt: "2026-10-13T19:10:55.507Z",
      scope: { conversationIds: ["recovery-conv"] },
    }));
    memory.setFile("_logs/run-full-export-aaa/Run Summary.md", new TextEncoder().encode("# s"));
    memory.setFile("_logs/run-incremental-sync-bbb/execution-report.json", enc({
      runId: "run-incremental-sync-bbb", mode: "incremental-sync", cleanComplete: false,
      startedAt: "2026-10-13T19:20:00.000Z", endedAt: "2026-10-13T19:21:00.000Z", scope: {},
    }));
    memory.setFile("_logs/run-full-export-ccc/cancellation-summary.json", enc({
      runId: "run-full-export-ccc", mode: "full-export", status: "CANCELLED", endedAt: "2026-10-13T19:30:00.000Z",
    }));
    memory.setFile("_logs/run-full-export-ddd/events-0001.ndjson", new TextEncoder().encode("{}\n"));
    memory.setFile("_logs/run-full-export-eee/execution-report.json", new TextEncoder().encode("{not json"));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const report = await collectProductionArchiveIndexRebuildSnapshot({
      filesystem, archiveUuid: "archive-recovery-test", now: "2026-10-14T00:00:00.000Z",
    });
    const outputs = report.snapshot.rows.conversation_outputs ?? [];
    expect(outputs.length).toBeGreaterThan(0);
    for (const row of outputs) {
      expect(row.output_kind).not.toBe("raw");
      expect(String(row.relpath)).not.toContain("/");
    }
    const runs = report.snapshot.rows.runs ?? [];
    expect(runs.map((row) => [row.run_id, row.status])).toEqual([
      ["run-full-export-aaa", "COMPLETED"],
      ["run-full-export-ccc", "CANCELLED"],
      ["run-incremental-sync-bbb", "PARTIAL"],
    ]);
    expect(runs[0]).toMatchObject({
      ended_at: "2026-10-13T19:10:55.507Z",
      summary_relpath: "_logs/run-full-export-aaa/Run Summary.md",
      forensic_manifest_relpath: null,
    });
    const db = await database();
    initializeArchiveIndex(db, { archiveUuid: "bootstrap", now: "2026-10-14T00:00:00.000Z" });
    expect(() => rebuildDeterministicArchiveIndex(db, report.snapshot)).not.toThrow();
    db.close();
  });
});
