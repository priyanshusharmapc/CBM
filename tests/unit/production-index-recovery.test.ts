import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  runIncrementalSync,
} from "../../src/application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
  type ProductionCanonicalSource,
} from "../../src/application/production-canonical-engine.js";
import {
  ensureProductionRequiredRootDirectories,
  type ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  buildProductionImportInventory,
} from "../../src/application/production-source.js";
import {
  normalizeProviderExposedConversation,
  type NormalizedJsonObject,
  type NormalizedJsonValue,
} from "../../src/domain/normalized-content.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
  readArchiveIndexState,
  type SqliteDatabasePort,
  validateArchiveIndex,
} from "../../src/index/archive-index.js";
import {
  rebuildDeterministicArchiveIndex,
} from "../../src/index/rebuild.js";
import {
  applyInitialProductionAcceptance,
  readProductionConversationIndexState,
  startProductionArchiveRun,
} from "../../src/index/production-operations.js";
import {
  normalizeProviderConversationRecord,
  type OfficialExportAssetCatalogEntry,
  type OfficialExportIngestionResult,
} from "../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
} from "../../src/ingest/source-trust.js";
import {
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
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
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";

const encoder = new TextEncoder();

function rawFixture(
  conversationId = "recovery-conv",
  title = "Filesystem Recovery Fixture",
  rawFlags: Readonly<Record<string, NormalizedJsonValue>> = {},
): NormalizedJsonObject {
  return {
    id: conversationId,
    conversation_id: conversationId,
    title,
    project_id: null,
    project_name: null,
    create_time: 1,
    update_time: 2,
    current_node: "assistant",
    ...rawFlags,
    mapping: {
      user: {
        id: "user",
        parent: null,
        children: ["assistant"],
        message: {
          id: "m-user",
          author: { role: "user" },
          content: { content_type: "text", parts: ["Prompt"] },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: "m-assistant",
          author: { role: "assistant" },
          content: { content_type: "text", parts: ["Answer"] },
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

type ArchiveFlagTuple = {
  readonly isStarred: boolean | null;
  readonly isArchived: boolean | null;
  readonly isPinned: boolean | null;
};

interface ArchiveFlagCase {
  readonly conversationId: string;
  readonly rawFlags: Readonly<
    Record<string, NormalizedJsonValue>
  >;
  readonly expected: ArchiveFlagTuple;
}

const ARCHIVE_FLAG_CASES: readonly ArchiveFlagCase[] = [
  {
    conversationId: "rebuild-flags-true-false",
    rawFlags: {
      is_starred: true,
      is_archived: false,
      is_pinned: true,
    },
    expected: {
      isStarred: true,
      isArchived: false,
      isPinned: true,
    },
  },
  {
    conversationId: "rebuild-flags-false-true",
    rawFlags: {
      is_starred: false,
      is_archived: true,
      is_pinned: false,
    },
    expected: {
      isStarred: false,
      isArchived: true,
      isPinned: false,
    },
  },
  {
    conversationId: "rebuild-flags-explicit-null",
    rawFlags: {
      is_starred: null,
      is_archived: null,
      is_pinned: null,
    },
    expected: {
      isStarred: null,
      isArchived: null,
      isPinned: null,
    },
  },
  {
    conversationId: "rebuild-flags-missing",
    rawFlags: {},
    expected: {
      isStarred: null,
      isArchived: null,
      isPinned: null,
    },
  },
  {
    conversationId: "rebuild-flags-invalid-types",
    rawFlags: {
      is_starred: "true",
      is_archived: 2,
      is_pinned: "false",
    },
    expected: {
      isStarred: null,
      isArchived: null,
      isPinned: null,
    },
  },
  {
    conversationId: "rebuild-flags-pinned-time",
    rawFlags: {
      is_starred: true,
      is_archived: false,
      pinned_time: 1_729_950_003,
    },
    expected: {
      isStarred: true,
      isArchived: false,
      isPinned: true,
    },
  },
];

function productionArchiveFlagSource(
  scenarios: readonly ArchiveFlagCase[],
): ProductionCanonicalSource {
  const catalog: readonly OfficialExportAssetCatalogEntry[] =
    Object.freeze([]);
  const rawRecords = scenarios.map((scenario) =>
    rawFixture(
      scenario.conversationId,
      "Synthetic " + scenario.conversationId,
      scenario.rawFlags,
    ),
  );
  const candidates = rawRecords.map((raw) =>
    normalizeProviderConversationRecord(raw, {
      sourcePath: "conversations.json",
      sourceRef: "production-index-recovery-test",
      sourceFormat: "official-export-fixture",
      producerType: "test-fixture",
      producerId: "production-index-recovery-test",
      catalog,
    }),
  );
  const result: OfficialExportIngestionResult = Object.freeze({
    sourceKind: "conversations-json",
    sourceRef: "production-index-recovery-test",
    sourceSha256: sha256Bytes(
      encoder.encode(JSON.stringify(rawRecords)),
    ),
    conversationShardPaths: Object.freeze(["conversations.json"]),
    candidates: Object.freeze(candidates),
    assetCatalog: catalog,
    diagnostics: Object.freeze([]),
  });
  const conversationIds = Object.freeze(
    scenarios.map((scenario) => scenario.conversationId),
  );
  return Object.freeze({
    result,
    assessment: assessOfficialExportIngestion(result),
    discovery: Object.freeze({
      inventoryComplete: true,
      paginationComplete: true,
      detailTerminationProven: true,
      detailCompleteConversationIds: conversationIds,
      paginationRequired: false,
      paginationProofs: Object.freeze([]),
    }),
    async readEntryBytes(entryPath: string) {
      throw new Error(
        "unexpected external asset read in text-only fixture: " + entryPath,
      );
    },
  });
}

async function productionArchiveFlagRuntime(
  sqlite: SqliteRuntimePort,
): Promise<{
  readonly database: SqliteDatabasePort;
  readonly memory: MemoryFileSystemAccess;
  readonly filesystem: FileSystemAccessArchiveAdapter;
  readonly runtime: ProductionArchiveRuntime;
}> {
  const database = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(database, {
    archiveUuid: "archive-rebuild-flags-test",
    now: "2026-10-26T12:30:00.000Z",
  });

  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  await ensureProductionRequiredRootDirectories(filesystem);
  for (const artifact of buildArchiveSystemArtifacts()) {
    memory.setFile(artifact.path, encoder.encode(artifact.content));
  }
  memory.setFile(
    CANONICAL_ARCHIVE_INDEX_PATH,
    exportSqliteDatabase(sqlite, database),
  );

  const client = {
    async productionConversationState(conversationId: string) {
      return readProductionConversationIndexState(database, conversationId);
    },
    async productionConversationAttachments() {
      return [];
    },
    async productionAttachmentState() {
      return null;
    },
    async productionProjectSourceState() {
      return null;
    },
    async hierarchy() {
      return [];
    },
    async validate() {
      return validateArchiveIndex(database);
    },
    async inspect() {
      return { state: readArchiveIndexState(database) ?? null };
    },
    async applyInitialProductionAcceptance(
      input: Parameters<typeof applyInitialProductionAcceptance>[1],
    ) {
      return applyInitialProductionAcceptance(database, input);
    },
    async exportDatabase() {
      return exportSqliteDatabase(sqlite, database);
    },
  };

  const runtime = {
    version: "production-runtime-1",
    filesystem,
    rootHandle: memory.root,
    archiveUuid: "archive-rebuild-flags-test",
    ownerId: "owner-rebuild-flags-test",
    pathBudget: {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 240,
      maxSegmentLength: 96,
      collisionSuffixReserve: 20,
    },
    worker: { client },
    async currentIndexBytes() {
      return filesystem.readAllBytes(CANONICAL_ARCHIVE_INDEX_PATH, {
        maxBytes: 64 * 1024 * 1024,
      });
    },
    async currentIndexSha256() {
      return sha256Bytes(
        await filesystem.readAllBytes(CANONICAL_ARCHIVE_INDEX_PATH, {
          maxBytes: 64 * 1024 * 1024,
        }),
      );
    },
    async indexReplacementRecoveryRequired() {
      return false;
    },
    async reconcileCanonicalIndexReplacement() {},
    async replaceCanonicalIndex(bytes: Uint8Array) {
      await filesystem.writeBytes(CANONICAL_ARCHIVE_INDEX_PATH, bytes);
    },
    async persistIndexMutation<T>(_id: string, mutate: () => Promise<T>) {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(
      _id: string,
      observeAcceptedBase: () => Promise<unknown>,
    ) {
      return {
        version: "test-coordinator",
        archiveUuid: "archive-rebuild-flags-test",
        ownerId: "owner-rebuild-flags-test",
        async runExclusive<T>(
          _expected: unknown,
          action: (context: unknown) => Promise<T>,
        ) {
          const guard = {
            async observeAcceptedBase() {
              return {
                writerCoordinationValidated: true as const,
                ...(await observeAcceptedBase() as object),
              };
            },
            async assertWriterLeaseHeld() {},
          };
          return action({
            guard,
            async assertHeld() {},
            async renew() {
              return {};
            },
          });
        },
      };
    },
    close() {
      database.close();
    },
  } as unknown as ProductionArchiveRuntime;

  return { database, memory, filesystem, runtime };
}

async function runProductionArchiveFlagWorkflow(input: {
  readonly sqlite: SqliteRuntimePort;
  readonly database: SqliteDatabasePort;
  readonly memory: MemoryFileSystemAccess;
  readonly runtime: ProductionArchiveRuntime;
  readonly scenarios: readonly ArchiveFlagCase[];
}) {
  const runId = "run-rebuild-flags-test";
  startProductionArchiveRun(input.database, {
    runId,
    mode: "incremental-sync",
    startedAt: "2026-10-26T12:30:00.000Z",
    settingsFingerprint: "synthetic-settings-fingerprint",
    scopeJson: JSON.stringify({
      conversationIds: input.scenarios.map(
        (scenario) => scenario.conversationId,
      ),
    }),
  });
  input.memory.setFile(
    CANONICAL_ARCHIVE_INDEX_PATH,
    exportSqliteDatabase(input.sqlite, input.database),
  );

  const source = productionArchiveFlagSource(input.scenarios);
  const inventory = await buildProductionImportInventory(source.result);
  let tick = 0;
  const engine = createProductionCanonicalEngine({
    runtime: input.runtime,
    source,
    now: () =>
      new Date(Date.UTC(2026, 9, 26, 12, 30, tick++)).toISOString(),
    nowMs: () => tick++,
    sleep: async () => {},
  });
  return runIncrementalSync(
    {
      runId,
      inventory,
      selectedConversationIds: input.scenarios.map(
        (scenario) => scenario.conversationId,
      ),
    },
    engine,
  );
}

function archiveFlagProjection(
  value: Awaited<ReturnType<typeof readProductionConversationIndexState>>,
): ArchiveFlagTuple | null {
  if (value === null) {
    return null;
  }
  return {
    isStarred: value.isStarred,
    isArchived: value.isArchived,
    isPinned: value.isPinned,
  };
}

function archiveFlagSqliteValue(value: boolean | null): 0 | 1 | null {
  return value === null ? null : value ? 1 : 0;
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

  it("recovers archive flags only from hash-bound canonical Raw across engine, SQLite reopen, and filesystem rebuild", async () => {
    const sqlite =
      (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
    const { database, memory, filesystem, runtime } =
      await productionArchiveFlagRuntime(sqlite);
    let reopened: SqliteDatabasePort | null = null;
    let rebuilt: SqliteDatabasePort | null = null;
    try {
      const workflow = await runProductionArchiveFlagWorkflow({
        sqlite,
        database,
        memory,
        runtime,
        scenarios: ARCHIVE_FLAG_CASES,
      });
      expect(workflow.summary.committed).toBe(
        ARCHIVE_FLAG_CASES.length,
      );
      expect(
        workflow.objectExecutions.every(
          (execution) => execution.kind === "engine-result",
        ),
      ).toBe(true);

      const expected = Object.fromEntries(
        ARCHIVE_FLAG_CASES.map((scenario) => [
          scenario.conversationId,
          scenario.expected,
        ]),
      );
      const expectedStorage = Object.fromEntries(
        ARCHIVE_FLAG_CASES.map((scenario) => [
          scenario.conversationId,
          {
            isStarred: archiveFlagSqliteValue(
              scenario.expected.isStarred,
            ),
            isArchived: archiveFlagSqliteValue(
              scenario.expected.isArchived,
            ),
            isPinned: archiveFlagSqliteValue(
              scenario.expected.isPinned,
            ),
          },
        ]),
      );
      const indexedBeforeReopen = Object.fromEntries(
        ARCHIVE_FLAG_CASES.map((scenario) => [
          scenario.conversationId,
          archiveFlagProjection(
            readProductionConversationIndexState(
              database,
              scenario.conversationId,
            ),
          ),
        ]),
      );
      expect(indexedBeforeReopen).toEqual(expected);

      for (const scenario of ARCHIVE_FLAG_CASES) {
        const state = readProductionConversationIndexState(
          database,
          scenario.conversationId,
        );
        expect(state).not.toBeNull();
        const root = state!.canonicalRelpath.replace(/\/+$/u, "");
        const rawBytes = await filesystem.readAllBytes(
          root + "/Raw Conversation.json",
          { maxBytes: 10_000_000 },
        );
        const raw = JSON.parse(
          new TextDecoder().decode(rawBytes),
        ) as Record<string, unknown>;
        for (const key of [
          "is_starred",
          "is_archived",
          "is_pinned",
          "pinned_time",
        ]) {
          if (Object.prototype.hasOwnProperty.call(scenario.rawFlags, key)) {
            expect(raw).toHaveProperty(key, scenario.rawFlags[key]);
          } else {
            expect(raw).not.toHaveProperty(key);
          }
        }
        const recordBytes = await filesystem.readAllBytes(
          root + "/_record.json",
          { maxBytes: 1_000_000 },
        );
        const record = JSON.parse(
          new TextDecoder().decode(recordBytes),
        ) as Record<string, unknown>;
        expect(record).toMatchObject({
          schemaVersion: 1,
          kind: "conversation-record",
          conversationId: scenario.conversationId,
          raw: {
            path: "Raw Conversation.json",
            sha256: sha256Bytes(rawBytes),
            byteLength: rawBytes.byteLength,
          },
        });
      }

      const canonicalBytes = await filesystem.readAllBytes(
        CANONICAL_ARCHIVE_INDEX_PATH,
        { maxBytes: 64 * 1024 * 1024 },
      );
      const reopenedDatabase = openTransientSqliteDatabase(
        sqlite,
        canonicalBytes,
      );
      reopened = reopenedDatabase;
      const indexedAfterReopen = Object.fromEntries(
        ARCHIVE_FLAG_CASES.map((scenario) => [
          scenario.conversationId,
          archiveFlagProjection(
            readProductionConversationIndexState(
              reopenedDatabase,
              scenario.conversationId,
            ),
          ),
        ]),
      );
      expect(indexedAfterReopen).toEqual(expected);

      for (const scenario of ARCHIVE_FLAG_CASES) {
        execute(
          reopenedDatabase,
          `UPDATE conversations
           SET is_starred = 1, is_archived = 1, is_pinned = 1
           WHERE conversation_id = ?1`,
          [scenario.conversationId],
        );
      }
      const staleIndexFlags = Object.fromEntries(
        ARCHIVE_FLAG_CASES.map((scenario) => [
          scenario.conversationId,
          archiveFlagProjection(
            readProductionConversationIndexState(
              reopenedDatabase,
              scenario.conversationId,
            ),
          ),
        ]),
      );
      expect(staleIndexFlags).toEqual(
        Object.fromEntries(
          ARCHIVE_FLAG_CASES.map((scenario) => [
            scenario.conversationId,
            {
              isStarred: true,
              isArchived: true,
              isPinned: true,
            },
          ]),
        ),
      );
      await filesystem.writeBytes(
        CANONICAL_ARCHIVE_INDEX_PATH,
        exportSqliteDatabase(sqlite, reopenedDatabase),
      );

      const recovery =
        await collectProductionArchiveIndexRebuildSnapshot({
          filesystem,
          archiveUuid: "archive-rebuild-flags-test",
          now: "2026-10-26T12:31:00.000Z",
        });
      expect(recovery.recoveredConversationIds).toEqual(
        ARCHIVE_FLAG_CASES.map(
          (scenario) => scenario.conversationId,
        ).sort(),
      );
      const snapshotFlags = Object.fromEntries(
        (recovery.snapshot.rows.conversations ?? []).map((row) => [
          String(row.conversation_id),
          {
            isStarred: row.is_starred ?? null,
            isArchived: row.is_archived ?? null,
            isPinned: row.is_pinned ?? null,
          },
        ]),
      );
      expect(snapshotFlags).toEqual(expectedStorage);

      const rebuiltDatabase = openTransientSqliteDatabase(sqlite);
      rebuilt = rebuiltDatabase;
      initializeArchiveIndex(rebuiltDatabase, {
        archiveUuid: "archive-rebuild-flags-test",
        now: "2026-10-26T12:31:00.000Z",
      });
      rebuildDeterministicArchiveIndex(
        rebuiltDatabase,
        recovery.snapshot,
      );
      const rebuiltFlags = Object.fromEntries(
        ARCHIVE_FLAG_CASES.map((scenario) => [
          scenario.conversationId,
          archiveFlagProjection(
            readProductionConversationIndexState(
              rebuiltDatabase,
              scenario.conversationId,
            ),
          ),
        ]),
      );
      expect(rebuiltFlags).toEqual(expected);

      const rebuiltRows = queryRows<{
        readonly conversation_id: string;
        readonly is_starred: number | null;
        readonly is_archived: number | null;
        readonly is_pinned: number | null;
      }>(
        rebuiltDatabase,
        `SELECT conversation_id, is_starred, is_archived, is_pinned
         FROM conversations
         ORDER BY conversation_id`,
      );
      const rebuiltStorageFlags = Object.fromEntries(
        rebuiltRows.map((row) => [
          row.conversation_id,
          {
            isStarred: row.is_starred,
            isArchived: row.is_archived,
            isPinned: row.is_pinned,
          },
        ]),
      );
      expect(rebuiltStorageFlags).toEqual(expectedStorage);
    } finally {
      rebuilt?.close();
      reopened?.close();
      runtime.close();
    }
  }, 180_000);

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
