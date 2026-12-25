import { readFileSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it, vi } from "vitest";

const workerBridge = vi.hoisted(() => ({
  client: null as object | null,
  dispose: (): void => {},
}));

vi.mock("../../src/index/bundled-worker.js", () => ({
  BUNDLED_SQLITE_WORKER_VERSION: "bundled-sqlite-worker-1",
  createBundledArchiveIndexWorker: () => {
    if (workerBridge.client === null) {
      throw new Error("in-process Archive Index worker was not installed");
    }
    return {
      version: "bundled-sqlite-worker-1" as const,
      client: workerBridge.client,
      dispose: workerBridge.dispose,
    };
  },
}));

import {
  omitWithheldTerminalForensicRuns,
  settleResumableRunsClosedByTerminalForensicHistory,
  terminalIndexFinishForForensicClosure,
  type TerminalForensicIndexGateway,
} from "../../src/application/manual-resume.js";
import {
  openProductionArchiveRuntime,
  type ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import { createArchiveIndexWorkerSession } from "../../src/index/sqlite-worker-session.js";
import {
  ArchiveIndexWorkerClient,
  type ArchiveIndexWorkerTransport,
} from "../../src/index/sqlite-worker-client.js";
import { queryRows } from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
  openForensicLogger,
  readForensicRunManifest,
  readVerifiedForensicSummaryText,
} from "../../src/logging/forensic-logger.js";
import type { ArchiveIndexWorkerResponse } from "../../src/index/worker-protocol.js";
import type { ArchiveDirectoryHandleLike } from "../../src/filesystem/file-system-access.js";
import { StreamingSha256 } from "../../src/security/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const STARTED_AT = "2026-11-23T04:59:36.636Z";
const FINALIZED_AT = "2026-11-23T05:01:48.122Z";
const RUN_ID = "run-incremental-sync-terminal-mismatch";

function locksNavigator(): Navigator {
  return {
    locks: {
      request: async (
        _name: string,
        optionsOrCallback:
          | LockOptions
          | ((lock: Lock | null) => unknown),
        maybeCallback?: (lock: Lock | null) => unknown,
      ) => {
        const callback =
          typeof optionsOrCallback === "function"
            ? optionsOrCallback
            : maybeCallback;
        if (callback === undefined) {
          throw new Error("lock callback missing");
        }
        return callback(null);
      },
    },
  } as Navigator;
}

async function installWorker(): Promise<() => void> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const session = createArchiveIndexWorkerSession(async () => sqlite);
  const listeners = new Set<
    (event: MessageEvent<ArchiveIndexWorkerResponse>) => void
  >();
  const transport: ArchiveIndexWorkerTransport = {
    postMessage(message) {
      void session.handle(message).then((dispatch) => {
        const event = {
          data: dispatch.response,
        } as MessageEvent<ArchiveIndexWorkerResponse>;
        for (const listener of listeners) {
          listener(event);
        }
      });
    },
    addEventListener(type, listener) {
      if (type === "message") {
        listeners.add(
          listener as (
            event: MessageEvent<ArchiveIndexWorkerResponse>,
          ) => void,
        );
      }
    },
    removeEventListener(type, listener) {
      if (type === "message") {
        listeners.delete(
          listener as (
            event: MessageEvent<ArchiveIndexWorkerResponse>,
          ) => void,
        );
      }
    },
  };
  const client = new ArchiveIndexWorkerClient(transport);
  workerBridge.client = client;
  workerBridge.dispose = () => {
    client.dispose();
    session.close();
  };
  return () => {
    workerBridge.dispose();
    workerBridge.client = null;
  };
}

function gatewayFor(
  runtime: ProductionArchiveRuntime,
  persistFinish: TerminalForensicIndexGateway["persistFinish"] = (
    runOrCommitId,
    finish,
  ) =>
    runtime.persistIndexMutation(runOrCommitId, () =>
      runtime.worker.client.finishProductionRun(finish),
    ),
): TerminalForensicIndexGateway {
  return {
    listResumableRuns: () =>
      runtime.worker.client.productionResumableRuns(),
    persistFinish,
  };
}

async function seedRunningRun(
  runtime: ProductionArchiveRuntime,
): Promise<void> {
  await runtime.persistIndexMutation(RUN_ID + "-start", () =>
    runtime.worker.client.startProductionRun({
      runId: RUN_ID,
      mode: "incremental-sync",
      startedAt: STARTED_AT,
      scopeJson: JSON.stringify({
        selectedConversationIds: ["c1", "c2"],
      }),
      settingsFingerprint: "settings-live",
    }),
  );
  await runtime.persistIndexMutation(RUN_ID + "-c1", () =>
    runtime.worker.client.startProductionRunItemAttempt({
      runId: RUN_ID,
      conversationId: "c1",
    }),
  );
  await runtime.persistIndexMutation(RUN_ID + "-c1-settle", () =>
    runtime.worker.client.settleProductionRunItemAttempt({
      runId: RUN_ID,
      conversationId: "c1",
      status: "FAILED",
      candidateClass: "uncertain",
      errorCode: "INDEX_REPLACEMENT_RECOVERY_REQUIRED",
    }),
  );
  await runtime.persistIndexMutation(RUN_ID + "-c2", () =>
    runtime.worker.client.startProductionRunItemAttempt({
      runId: RUN_ID,
      conversationId: "c2",
    }),
  );
}

async function itemStatuses(
  runtime: ProductionArchiveRuntime,
  sqlite: SqliteRuntimePort,
): Promise<readonly string[]> {
  const bytes = await runtime.worker.client.exportDatabase();
  const db = openTransientSqliteDatabase(sqlite, bytes);
  try {
    return queryRows<{ status: string }>(
      db,
      "SELECT status FROM run_items WHERE run_id = ?1 ORDER BY conversation_id",
      [RUN_ID],
    ).map((row) => row.status);
  } finally {
    db.close();
  }
}

function readBootstrapSource(): string {
  return [
    "../../src/bootstrap/entrypoint-presenters.ts",
    "../../src/bootstrap/entrypoint-resume.ts",
    "../../src/bootstrap/entrypoint-archive-outputs.ts",
    "../../src/bootstrap/entrypoint-live-discovery.ts",
    "../../src/bootstrap/entrypoint-run-controller.ts",
    "../../src/bootstrap/production-entrypoint.ts",
  ]
    .map((relativePath) =>
      readFileSync(
        new URL(relativePath, import.meta.url),
        "utf8",
      ),
    )
    .join("\n")
    .replace(/__ctx: EntryPoint(?:ArchiveOutputs|LiveDiscovery|RunController)Context,?\s*/gu, "")
    .replace(/__ctx\./gu, "");
}

describe("terminal forensic closure through the archive worker", () => {
  it("refuses to treat an uncertain summary as a successful close", () => {
    expect(terminalIndexFinishForForensicClosure("FINALIZED", null)).toBe(
      "FAILED",
    );
    expect(
      terminalIndexFinishForForensicClosure(
        "FINALIZED",
        "Run status is not on its own line\nRun status: COMPLETED extra",
      ),
    ).toBe("FAILED");
    expect(
      terminalIndexFinishForForensicClosure(
        "FAILED",
        "Run status: COMPLETED",
      ),
    ).toBe("FAILED");
    expect(
      terminalIndexFinishForForensicClosure(
        "FINALIZED",
        "Run status: COMPLETED",
      ),
    ).toBe("COMPLETED");
    expect(terminalIndexFinishForForensicClosure("PAUSED", null)).toBeNull();
    expect(terminalIndexFinishForForensicClosure("ACTIVE", null)).toBeNull();
  });

  it("archive refresh and Resume share the worker persistIndexMutation settlement", async () => {
    const source = readBootstrapSource();
    expect(source).toContain(
      "settleResumableRunsClosedByTerminalForensicHistory(",
    );
    expect(source).toContain("activeRuntime.persistIndexMutation(");
    expect(source).toContain(".finishProductionRun(");
    expect(source).toContain("omitWithheldTerminalForensicRuns(");
    expect(source).not.toContain("readForensicRunManifest(");
    expect(source).not.toContain("finishProductionArchiveRun(");
    const refreshAt = source.indexOf("async function refreshArchiveVisibility(");
    const resumeAt = source.indexOf('actionButtons(\n    manager,\n    "resume-run",');
    const callAt = source.indexOf(
      "settleResumableRunsClosedByTerminalForensicHistory(",
    );
    expect(callAt).toBeGreaterThan(0);
    expect(refreshAt).toBeGreaterThan(callAt);
    expect(resumeAt).toBeGreaterThan(callAt);
    expect(
      source.indexOf("closeIndexRunsWithTerminalForensicHistory(", refreshAt),
    ).toBeGreaterThan(refreshAt);
    expect(
      source.indexOf("closeIndexRunsWithTerminalForensicHistory(", resumeAt),
    ).toBeGreaterThan(resumeAt);
  });

  it("closes a terminal lineage through persistIndexMutation and keeps item rows", async () => {
    const closeWorker = await installWorker();
    const sqlite =
      (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const runtime = await openRuntime(memory.root, filesystem);
    try {
      await seedRunningRun(runtime);
      const beforeItems = await itemStatuses(runtime, sqlite);
      expect(beforeItems).toEqual(["FAILED", "RUNNING"]);
      const logger = await openForensicLogger(filesystem, {
        runId: RUN_ID,
        attemptId: "attempt-1",
        attemptReason: "incremental-sync",
        startedAt: STARTED_AT,
      });
      await logger.finalize({
        finalizedAt: FINALIZED_AT,
        runStatus: "FAILED",
      });
      const beforeManifest = await readForensicRunManifest(filesystem, RUN_ID);

      const report =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime),
          "2026-11-23T05:10:00.000Z",
        );
      expect(report.closed).toEqual([{ runId: RUN_ID, status: "FAILED" }]);
      expect(report.withheldRunIds).toEqual([]);
      expect(
        (await runtime.worker.client.productionResumableRuns()).map(
          (run) => run.runId,
        ),
      ).not.toContain(RUN_ID);
      const recent = await runtime.worker.client.productionRecentRuns(5);
      expect(recent.find((run) => run.runId === RUN_ID)?.status).toBe(
        "FAILED",
      );
      expect(await itemStatuses(runtime, sqlite)).toEqual(beforeItems);
      await expect(
        openForensicLogger(filesystem, {
          runId: RUN_ID,
          attemptId: "attempt-2",
          attemptReason: "manual-resume:incremental-sync",
          startedAt: "2026-11-23T05:10:00.000Z",
        }),
      ).rejects.toMatchObject({ code: "RUN_TERMINAL" });
      const afterManifest = await readForensicRunManifest(filesystem, RUN_ID);
      expect(afterManifest?.attempts).toEqual(beforeManifest?.attempts);
      expect(afterManifest?.state).toBe("FINALIZED");
    } finally {
      runtime.close();
      closeWorker();
    }
  });

  it("does not promote COMPLETED when the summary status is rewritten after finalization", async () => {
    const closeWorker = await installWorker();
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const runtime = await openRuntime(memory.root, filesystem);
    try {
      await seedRunningRun(runtime);
      const logger = await openForensicLogger(filesystem, {
        runId: RUN_ID,
        attemptId: "attempt-1",
        attemptReason: "incremental-sync",
        startedAt: STARTED_AT,
      });
      await logger.finalize({
        finalizedAt: FINALIZED_AT,
        runStatus: "FAILED",
      });
      const manifest = await readForensicRunManifest(filesystem, RUN_ID);
      expect(manifest?.summarySha256).toEqual(expect.any(String));
      const summaryPath = forensicRunSummaryPath(RUN_ID);
      const original = new TextDecoder().decode(memory.getFile(summaryPath)!);
      expect(original).toContain("Run status: FAILED");
      expect(
        await readVerifiedForensicSummaryText(filesystem, manifest!),
      ).toContain("Run status: FAILED");
      const malformed = new Uint8Array([0xff]);
      memory.setFile(summaryPath, malformed);
      expect(
        await readVerifiedForensicSummaryText(filesystem, {
          summaryPath,
          summarySha256: new StreamingSha256().update(malformed).digestHex(),
        }),
      ).toBeNull();
      memory.setFile(
        summaryPath,
        new TextEncoder().encode(
          original.replace("Run status: FAILED", "Run status: COMPLETED"),
        ),
      );
      expect(
        await readVerifiedForensicSummaryText(filesystem, manifest!),
      ).toBeNull();
      expect(
        await readVerifiedForensicSummaryText(filesystem, {
          ...manifest!,
          summarySha256: null,
        }),
      ).toBeNull();

      const report =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime),
          "2026-11-23T05:10:00.000Z",
        );
      expect(report.closed).toEqual([{ runId: RUN_ID, status: "FAILED" }]);
      expect(
        (await runtime.worker.client.productionRecentRuns(5)).find(
          (run) => run.runId === RUN_ID,
        )?.status,
      ).toBe("FAILED");
    } finally {
      runtime.close();
      closeWorker();
    }
  });

  it("does not close a paused manifest or an actively owned run", async () => {
    const closeWorker = await installWorker();
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const runtime = await openRuntime(memory.root, filesystem);
    try {
      await seedRunningRun(runtime);
      const logger = await openForensicLogger(filesystem, {
        runId: RUN_ID,
        attemptId: "attempt-1",
        attemptReason: "incremental-sync",
        startedAt: STARTED_AT,
      });
      await logger.pauseForResume(FINALIZED_AT);
      const paused =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime),
          "2026-11-23T05:10:00.000Z",
        );
      expect(paused.closed).toEqual([]);
      expect(
        (await runtime.worker.client.productionResumableRuns()).map(
          (run) => run.runId,
        ),
      ).toEqual([RUN_ID]);

      const nextAttempt = await openForensicLogger(filesystem, {
        runId: RUN_ID,
        attemptId: "attempt-2",
        attemptReason: "manual-resume:incremental-sync",
        startedAt: FINALIZED_AT,
      });
      await nextAttempt.finalize({
        finalizedAt: FINALIZED_AT,
        runStatus: "FAILED",
      });
      let persisted = 0;
      const owned =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime, async () => {
            persisted += 1;
          }),
          "2026-11-23T05:10:00.000Z",
          { ownedRunIds: [RUN_ID] },
        );
      expect(owned.skippedOwnedRunIds).toEqual([RUN_ID]);
      expect(owned.closed).toEqual([]);
      expect(persisted).toBe(0);
      expect(
        (await runtime.worker.client.productionResumableRuns()).map(
          (run) => run.runId,
        ),
      ).toEqual([RUN_ID]);
    } finally {
      runtime.close();
      closeWorker();
    }
  });

  it("withholds a known terminal lineage when the index write fails and ignores corrupt manifests", async () => {
    const closeWorker = await installWorker();
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const runtime = await openRuntime(memory.root, filesystem);
    try {
      await seedRunningRun(runtime);
      memory.setFile(
        forensicRunManifestPath(RUN_ID),
        new TextEncoder().encode("{"),
      );
      const corrupt =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime),
          "2026-11-23T05:10:00.000Z",
        );
      expect(corrupt.closed).toEqual([]);
      expect(corrupt.withheldRunIds).toEqual([]);
      expect(
        (await runtime.worker.client.productionRecentRuns(5)).find(
          (run) => run.runId === RUN_ID,
        )?.status,
      ).toBe("RUNNING");
      memory.files.delete(forensicRunManifestPath(RUN_ID));

      const logger = await openForensicLogger(filesystem, {
        runId: RUN_ID,
        attemptId: "attempt-1",
        attemptReason: "incremental-sync",
        startedAt: STARTED_AT,
      });
      await logger.finalize({
        finalizedAt: FINALIZED_AT,
        runStatus: "FAILED",
      });
      const failedWrite =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime, async () => {
            throw new Error("index replacement recovery required");
          }),
          "2026-11-23T05:10:00.000Z",
        );
      expect(failedWrite.closed).toEqual([]);
      expect(failedWrite.withheldRunIds).toEqual([RUN_ID]);
      const stillOpen =
        await runtime.worker.client.productionResumableRuns();
      expect(stillOpen.map((run) => run.runId)).toEqual([RUN_ID]);
      expect(
        omitWithheldTerminalForensicRuns(
          stillOpen,
          failedWrite.withheldRunIds,
        ).map((run) => run.runId),
      ).toEqual([]);
      expect(
        (await runtime.worker.client.productionRecentRuns(5)).find(
          (run) => run.runId === RUN_ID,
        )?.status,
      ).toBe("RUNNING");

      memory.setFile(
        forensicRunSummaryPath(RUN_ID),
        new TextEncoder().encode("this summary has no trustworthy run status"),
      );
      const uncertainSummary =
        await settleResumableRunsClosedByTerminalForensicHistory(
          filesystem,
          gatewayFor(runtime),
          "2026-11-23T05:10:00.000Z",
        );
      expect(uncertainSummary.closed).toEqual([
        { runId: RUN_ID, status: "FAILED" },
      ]);
      expect(
        (await runtime.worker.client.productionRecentRuns(5)).find(
          (run) => run.runId === RUN_ID,
        )?.status,
      ).toBe("FAILED");
    } finally {
      runtime.close();
      closeWorker();
    }
  });
});

async function openRuntime(
  rootHandle: ArchiveDirectoryHandleLike,
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<ProductionArchiveRuntime> {
  return openProductionArchiveRuntime({
    filesystem,
    rootHandle,
    windowValue: {} as Window,
    navigatorValue: locksNavigator(),
    now: () => "2026-11-23T05:10:00.000Z",
    idFactory: () => "terminal-forensic",
    qualifyWritable: false,
  });
}
