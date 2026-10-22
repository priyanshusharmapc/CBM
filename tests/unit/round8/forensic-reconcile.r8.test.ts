import { describe, expect, it } from "vitest";

import { FileSystemAccessArchiveAdapter } from "../../../src/filesystem/file-system-access.js";
import {
  forensicRunManifestPath,
  openForensicLogger,
  reconcileForensicRun,
  type ForensicLoggerClock,
} from "../../../src/logging/forensic-logger.js";
import { MemoryFileSystemAccess } from "../../helpers/memory-file-system-access.js";

class FakeClock implements ForensicLoggerClock {
  #next = 0;
  now(): string {
    return new Date(Date.UTC(2026, 9, 15, 0, 0, this.#next++)).toISOString();
  }
}

/**
 * R8J gap (forensic-logger reconcile): a crash between a durable segment
 * write and the manifest update leaves a valid but lagging run-manifest.json.
 * Reconcile must report the drift; it rewrites the manifest only when asked.
 */
async function laggingManifestRun(runId: string) {
  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  const logger = await openForensicLogger(filesystem, {
    runId,
    attemptId: "attempt-1",
    attemptReason: "r8j-lagging-manifest",
    startedAt: "2026-10-15T00:00:00.000Z",
    segmentMaxBytes: 4096,
    eventMaxBytes: 2048,
    clock: new FakeClock(),
  });
  const manifestPath = forensicRunManifestPath(runId);
  const stale = memory.getFile(manifestPath)!;
  await Promise.all(
    [0, 1, 2].map((ordinal) =>
      logger.record({
        category: "run",
        eventType: "run.fixture",
        occurredAt: "2026-10-15T00:00:0" + String(ordinal) + ".000Z",
        severity: "info",
        message: "fixture " + String(ordinal),
        data: Object.freeze({ ordinal }),
      }),
    ),
  );
  await logger.finalize({ finalizedAt: "2026-10-15T00:01:00.000Z", runStatus: "COMPLETED" });
  const finalized = memory.getFile(manifestPath)!;
  memory.setFile(manifestPath, stale);
  return { memory, filesystem, manifestPath, stale, finalized };
}

describe("R8J gap: reconcileForensicRun repairManifest option", () => {
  it("default (no repair) reports drift but leaves run-manifest.json byte-identical", async () => {
    const run = await laggingManifestRun("run-r8j-lag-a");
    const result = await reconcileForensicRun(run.filesystem, "run-r8j-lag-a", { now: "2026-10-15T00:02:00.000Z" });
    expect(result.repaired).toBe(false);
    expect([...result.issues]).toEqual(ISSUES);
    expect(run.memory.getFile(run.manifestPath)).toEqual(run.stale);
    expect(result.manifest.durableEventCount).toBe(EVENTS);
    expect(result.manifest.loggerHealth).toBe("DEGRADED");
  });

  it("repairManifest:true persists the reconciled manifest", async () => {
    const run = await laggingManifestRun("run-r8j-lag-b");
    const result = await reconcileForensicRun(run.filesystem, "run-r8j-lag-b", { repairManifest: true, now: "2026-10-15T00:02:00.000Z" });
    expect(result.repaired).toBe(true);
    expect([...result.issues]).toEqual(ISSUES);
    const persisted = JSON.parse(new TextDecoder().decode(run.memory.getFile(run.manifestPath)!)) as Record<string, unknown>;
    expect([persisted.durableEventCount, persisted.indexedEventCount, persisted.loggerHealth, persisted.updatedAt]).toEqual([EVENTS, EVENTS, "DEGRADED", "2026-10-15T00:02:00.000Z"]);
    expect(run.memory.getFile(run.manifestPath)).not.toEqual(run.stale);
  });
});
const ISSUES = ["SEGMENT_INDEX_MISMATCH", "DURABLE_COUNT_MISMATCH", "INDEX_COUNT_MISMATCH", "INTEGRITY_CONTINUITY_MISMATCH"];
// 3 recorded events + 1 event the logger writes itself (observed).
const EVENTS = 4;
