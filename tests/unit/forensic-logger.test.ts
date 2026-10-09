
import { describe, expect, it } from "vitest";

import {
  FileSystemAccessArchiveAdapter,
  type ArchiveFileSystem,
} from "../../src/filesystem/file-system-access.js";
import {
  DEFAULT_FORENSIC_SEGMENT_MAX_BYTES,
  FORENSIC_EVENT_CATEGORIES,
  amendFinalizedForensicRunSummary,
  ForensicLoggerError,
  forensicEventSegmentPath,
  forensicRunManifestPath,
  forensicRunSummaryPath,
  iterateForensicEvents,
  openForensicLogger,
  readForensicRunManifest,
  reconcileForensicRun,
  verifyForensicRun,
  type ForensicEvent,
  type ForensicLoggerClock,
} from "../../src/logging/forensic-logger.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";
import {
  subscribeOperationalActivity,
  type OperationalActivityEvent,
} from "../../src/logging/operational-activity.js";

class FakeClock implements ForensicLoggerClock {
  #next = 0;

  now(): string {
    const value = new Date(
      Date.UTC(2026, 9, 4, 0, 0, this.#next),
    ).toISOString();
    this.#next += 1;
    return value;
  }
}

function harness() {
  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(
    memory.root,
  );
  return { memory, filesystem };
}

async function events(
  filesystem: FileSystemAccessArchiveAdapter,
  runId: string,
): Promise<ForensicEvent[]> {
  const result: ForensicEvent[] = [];
  for await (const event of iterateForensicEvents(
    filesystem,
    runId,
    { segmentReadMaxBytes: 8192 },
  )) {
    result.push(event);
  }
  return result;
}

function textFile(
  memory: MemoryFileSystemAccess,
  path: string,
): string {
  const bytes = memory.getFile(path);
  if (bytes === undefined) {
    throw new Error("expected file: " + path);
  }
  return new TextDecoder().decode(bytes);
}

class GatedArchiveFileSystem implements ArchiveFileSystem {
  readonly authority = "selected-local-archive-root" as const;
  readonly browserPrivateStateAuthoritative = false as const;
  readonly cachedHandleAuthoritative = false as const;

  readonly #delegate: ArchiveFileSystem;
  #targetPath: string | null = null;
  #pausedResolve: (() => void) | null = null;
  #releaseResolve: (() => void) | null = null;
  #paused = Promise.resolve();
  #release = Promise.resolve();

  constructor(delegate: ArchiveFileSystem) {
    this.#delegate = delegate;
  }

  gateNextWrite(path: string): void {
    this.#targetPath = path;
    this.#paused = new Promise<void>((resolve) => {
      this.#pausedResolve = resolve;
    });
    this.#release = new Promise<void>((resolve) => {
      this.#releaseResolve = resolve;
    });
  }

  async waitUntilWritePaused(): Promise<void> {
    await this.#paused;
  }

  releaseWrite(): void {
    this.#releaseResolve?.();
    this.#releaseResolve = null;
  }

  fileExists(path: string): Promise<boolean> {
    return this.#delegate.fileExists(path);
  }

  directoryExists(path: string): Promise<boolean> {
    return this.#delegate.directoryExists(path);
  }

  listDirectory(path: string) {
    return this.#delegate.listDirectory(path);
  }

  ensureDirectory(path: string): Promise<void> {
    return this.#delegate.ensureDirectory(path);
  }

  readChunks(
    path: string,
    options?: { readonly chunkSize?: number },
  ): AsyncIterable<Uint8Array> {
    return this.#delegate.readChunks(path, options);
  }

  async writeChunks(
    path: string,
    chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
    options?: { readonly chunkSize?: number },
  ): Promise<void> {
    if (path === this.#targetPath) {
      this.#targetPath = null;
      this.#pausedResolve?.();
      this.#pausedResolve = null;
      await this.#release;
    }
    await this.#delegate.writeChunks(path, chunks, options);
  }

  createWritableStream(
    path: string,
    options?: { readonly chunkSize?: number },
  ): Promise<WritableStream<Uint8Array>> {
    return this.#delegate.createWritableStream(path, options);
  }

  removeFile(path: string): Promise<boolean> {
    return this.#delegate.removeFile(path);
  }

  copyFile(
    sourcePath: string,
    destinationPath: string,
    options?: {
      readonly overwrite?: boolean;
      readonly chunkSize?: number;
    },
  ): Promise<void> {
    return this.#delegate.copyFile(sourcePath, destinationPath, options);
  }

  filesEqual(
    leftPath: string,
    rightPath: string,
    options?: { readonly chunkSize?: number },
  ): Promise<boolean> {
    return this.#delegate.filesEqual(leftPath, rightPath, options);
  }
}

describe("T028 forensic logging core", () => {
  it("uses the Plan-selected 64 MiB default segment limit", () => {
    expect(DEFAULT_FORENSIC_SEGMENT_MAX_BYTES).toBe(
      64 * 1024 * 1024,
    );
  });

  it("rejects corrupted durable manifest control fields before read, reconcile, verify, or reopen can consume them", async () => {
    const { memory, filesystem } = harness();
    const runId = "run-control-corruption";
    const logger = await openForensicLogger(filesystem, {
      runId,
      attemptId: "attempt-1",
      attemptReason: "control-corruption-regression",
      startedAt: "2026-10-09T00:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });
    await logger.finalize({
      finalizedAt: "2026-10-09T00:01:00.000Z",
      runStatus: "COMPLETED",
    });

    const manifestPath = forensicRunManifestPath(runId);
    const baseline = JSON.parse(
      textFile(memory, manifestPath),
    ) as Record<string, unknown>;
    const writeManifest = (
      value: Record<string, unknown>,
    ): void => {
      memory.setFile(
        manifestPath,
        new TextEncoder().encode(
          JSON.stringify(value, null, 2) + "\n",
        ),
      );
    };
    const cloneBaseline = (): Record<string, unknown> =>
      JSON.parse(JSON.stringify(baseline)) as Record<string, unknown>;

    const corruptions: readonly {
      readonly label: string;
      readonly mutate: (value: Record<string, unknown>) => void;
    }[] = [
      {
        label: "state",
        mutate: (value) => {
          value.state = "CORRUPT_STATE";
        },
      },
      {
        label: "canonical paths",
        mutate: (value) => {
          value.summaryPath = "../outside-summary.md";
        },
      },
      {
        label: "attempt ordering",
        mutate: (value) => {
          const attempts = value.attempts as Record<string, unknown>[];
          attempts[0]!.attemptNumber = 9;
        },
      },
      {
        label: "segment evidence",
        mutate: (value) => {
          const segments = value.segments as Record<string, unknown>[];
          segments[0]!.partNumber = 2;
        },
      },
      {
        label: "loss accounting",
        mutate: (value) => {
          const loss = value.loss as Record<string, unknown>;
          loss.total = Number(loss.total) + 1;
        },
      },
      {
        label: "final flush",
        mutate: (value) => {
          const finalFlush =
            value.finalFlush as Record<string, unknown>;
          finalFlush.quiescent = false;
        },
      },
    ];

    for (const corruption of corruptions) {
      const tampered = cloneBaseline();
      corruption.mutate(tampered);
      writeManifest(tampered);
      await expect(
        readForensicRunManifest(filesystem, runId),
        corruption.label,
      ).rejects.toMatchObject({
        code: "DURABLE_CONTROL_CORRUPT",
      });
    }

    const tampered = cloneBaseline();
    const loss = tampered.loss as Record<string, unknown>;
    loss.total = Number(loss.total) + 1;
    writeManifest(tampered);

    await expect(
      reconcileForensicRun(filesystem, runId),
    ).rejects.toMatchObject({
      code: "DURABLE_CONTROL_CORRUPT",
    });
    await expect(
      verifyForensicRun(filesystem, runId),
    ).rejects.toMatchObject({
      code: "DURABLE_CONTROL_CORRUPT",
    });
    await expect(
      openForensicLogger(filesystem, {
        runId,
        attemptId: "attempt-2",
        attemptReason: "resume-after-corruption",
        startedAt: "2026-10-09T00:02:00.000Z",
        segmentMaxBytes: 4096,
        eventMaxBytes: 2048,
        clock: new FakeClock(),
      }),
    ).rejects.toMatchObject({
      code: "DURABLE_CONTROL_CORRUPT",
    });
  });

  it("persists all required lifecycle categories with occurrence, capture, persistence, ordered sequence, summary, and final integrity", async () => {
    const { memory, filesystem } = harness();
    const clock = new FakeClock();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-basic",
      attemptId: "attempt-1",
      attemptReason: "full-export",
      startedAt: "2026-10-03T23:59:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock,
    });

    const pending = FORENSIC_EVENT_CATEGORIES.map(
      (category, index) =>
        logger.record({
          category,
          eventType: category + ".fixture",
          occurredAt:
            "2026-10-03T23:58:" +
            String(index).padStart(2, "0") +
            ".000Z",
          severity:
            category === "error" ? "error" : "info",
          message: "fixture " + category,
          data: Object.freeze({
            ordinal: index,
            lifecycle: category,
          }),
        }),
    );

    const finalized = await logger.finalize({
      finalizedAt: "2026-10-04T00:30:00.000Z",
      runStatus: "COMPLETED",
      importantPoints: [
        "Synthetic T028 qualification completed.",
      ],
    });
    await Promise.all(pending);

    expect(finalized.state).toBe("FINALIZED");
    expect(finalized.loggerHealth).toBe("HEALTHY");
    expect(finalized.finalFlush).toMatchObject({
      quiescent: true,
      sequenceReconciled: true,
      durableCountReconciled: true,
      indexCountReconciled: true,
      integrityContinuityReconciled: true,
    });
    expect(finalized.integrityContinuitySha256).toMatch(
      /^[0-9a-f]{64}$/,
    );

    const allEvents = await events(
      filesystem,
      "run-basic",
    );
    expect(allEvents).toHaveLength(
      FORENSIC_EVENT_CATEGORIES.length + 1,
    );
    expect(
      new Set(allEvents.map((event) => event.category)),
    ).toEqual(new Set(FORENSIC_EVENT_CATEGORIES));
    expect(
      allEvents.map((event) => event.sequence),
    ).toEqual(
      Array.from(
        { length: allEvents.length },
        (_, index) => index + 1,
      ),
    );

    const firstFixture = allEvents[1];
    expect(firstFixture).toBeDefined();
    expect(firstFixture?.occurredAt).toBe(
      "2026-10-03T23:58:00.000Z",
    );
    expect(firstFixture?.capturedAt).not.toBe(
      firstFixture?.occurredAt,
    );
    expect(firstFixture?.persistedAt).not.toBe(
      firstFixture?.capturedAt,
    );

    const summary = textFile(
      memory,
      forensicRunSummaryPath("run-basic"),
    );
    expect(summary.startsWith(
      "# Run Summary\n\n## Important points\n",
    )).toBe(true);
    expect(summary).toContain(
      "Synthetic T028 qualification completed.",
    );

    const verification = await verifyForensicRun(
      filesystem,
      "run-basic",
    );
    expect(verification).toMatchObject({
      valid: true,
      issues: [],
    });
  });

  it("binds durable attempt history to run.attempt-start events", async () => {
    const { memory, filesystem } = harness();
    const runId = "run-attempt-binding";
    const logger = await openForensicLogger(filesystem, {
      runId,
      attemptId: "attempt-1",
      attemptReason: "initial",
      startedAt: "2026-10-09T00:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });
    await logger.finalize({
      finalizedAt: "2026-10-09T00:01:00.000Z",
      runStatus: "COMPLETED",
    });

    const manifestPath = forensicRunManifestPath(runId);
    const manifest = JSON.parse(
      textFile(memory, manifestPath),
    ) as {
      attempts: Array<{ reason: string }>;
    };
    manifest.attempts[0]!.reason = "tampered-reason";
    memory.setFile(
      manifestPath,
      new TextEncoder().encode(
        JSON.stringify(manifest, null, 2) + "\n",
      ),
    );

    const verification = await verifyForensicRun(
      filesystem,
      runId,
    );
    expect(verification.valid).toBe(false);
    expect(verification.issues).toContain(
      "ATTEMPT_HISTORY_MISMATCH",
    );
  });

  it("rebinds a finalized forensic summary to later durable terminal truth without mutating events", async () => {
    const { memory, filesystem } =
      harness();
    const runId =
      "run-terminal-summary-amendment";
    const logger =
      await openForensicLogger(
        filesystem,
        {
          runId,
          attemptId: "attempt-1",
          attemptReason:
            "terminal-summary-amendment",
          startedAt:
            "2026-10-10T00:00:00.000Z",
          segmentMaxBytes: 4096,
          eventMaxBytes: 2048,
          clock: new FakeClock(),
        },
      );
    await logger.record({
      category: "processing",
      eventType:
        "workflow.t021-settled",
      occurredAt:
        "2026-10-10T00:01:00.000Z",
      message:
        "Object execution settled before T030.",
    });
    const initial =
      await logger.finalize({
        finalizedAt:
          "2026-10-10T00:01:01.000Z",
        runStatus:
          "T030_PENDING",
        importantPoints: [
          "T030 remains the terminal authority.",
        ],
      });
    const beforeEvents =
      await events(
        filesystem,
        runId,
      );

    const amended =
      await amendFinalizedForensicRunSummary(
        filesystem,
        runId,
        {
          finalizedAt:
            "2026-10-10T00:01:05.000Z",
          runStatus: "FAILED",
          importantPoints: [
            "T030 failed after forensic event closure.",
          ],
        },
      );

    const summary =
      textFile(
        memory,
        forensicRunSummaryPath(runId),
      );
    expect(summary).toContain(
      "Run status: FAILED",
    );
    expect(summary).not.toContain(
      "Run status: T030_PENDING",
    );
    expect(
      amended.summarySha256,
    ).not.toBe(
      initial.summarySha256,
    );
    expect(
      await events(
        filesystem,
        runId,
      ),
    ).toEqual(beforeEvents);
    expect(
      (
        await verifyForensicRun(
          filesystem,
          runId,
        )
      ).valid,
    ).toBe(true);
  });

  it("integrity-binds Run Summary.md to the finalized manifest", async () => {
    const { memory, filesystem } = harness();
    const runId = "run-summary-binding";
    const logger = await openForensicLogger(filesystem, {
      runId,
      attemptId: "attempt-1",
      attemptReason: "summary-binding",
      startedAt: "2026-10-09T00:10:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });
    await logger.finalize({
      finalizedAt: "2026-10-09T00:11:00.000Z",
      runStatus: "COMPLETED",
      importantPoints: ["original summary evidence"],
    });

    memory.setFile(
      forensicRunSummaryPath(runId),
      new TextEncoder().encode(
        "# Run Summary\n\nTampered after finalization.\n",
      ),
    );

    const verification = await verifyForensicRun(
      filesystem,
      runId,
    );
    expect(verification.valid).toBe(false);
    expect(verification.issues).toContain(
      "RUN_SUMMARY_HASH_MISMATCH",
    );
  });

  it("refuses to reopen terminal forensic runs as a new active attempt", async () => {
    const { filesystem } = harness();
    const runId = "run-terminal-immutable";
    const logger = await openForensicLogger(filesystem, {
      runId,
      attemptId: "attempt-1",
      attemptReason: "initial",
      startedAt: "2026-10-09T01:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });
    await logger.finalize({
      finalizedAt: "2026-10-09T01:01:00.000Z",
      runStatus: "COMPLETED",
    });

    await expect(
      openForensicLogger(filesystem, {
        runId,
        attemptId: "attempt-2",
        attemptReason: "illegal-reopen",
        startedAt: "2026-10-09T01:02:00.000Z",
        segmentMaxBytes: 4096,
        eventMaxBytes: 2048,
        clock: new FakeClock(),
      }),
    ).rejects.toMatchObject({
      code: "RUN_TERMINAL",
    });

    const manifest = await readForensicRunManifest(
      filesystem,
      runId,
    );
    expect(manifest?.state).toBe("FINALIZED");
    expect(manifest?.attempts).toHaveLength(1);
  });

  it("never reuses an assigned sequence when an older manifest write completes after a newer record was captured", async () => {
    const { filesystem } = harness();
    const gated = new GatedArchiveFileSystem(filesystem);
    const runId = "run-sequence-concurrency";
    const logger = await openForensicLogger(gated, {
      runId,
      attemptId: "attempt-1",
      attemptReason: "sequence-concurrency-regression",
      startedAt: "2026-10-07T02:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });

    gated.gateNextWrite(
      forensicRunManifestPath(runId) + ".next",
    );

    const first = logger.record({
      category: "processing",
      eventType: "processing.first",
      occurredAt: "2026-10-07T02:00:01.000Z",
    });

    await gated.waitUntilWritePaused();

    const second = logger.record({
      category: "run",
      eventType: "workflow.concurrent-mirror",
      occurredAt: "2026-10-07T02:00:02.000Z",
      severity: "warn",
    });

    expect(logger.snapshot().lastAssignedSequence).toBe(3);

    gated.releaseWrite();
    await first;

    const third = logger.record({
      category: "verification",
      eventType: "verification.after-stale-write",
      occurredAt: "2026-10-07T02:00:03.000Z",
    });

    await Promise.all([second, third]);

    const final = await logger.finalize({
      finalizedAt: "2026-10-07T02:00:10.000Z",
      runStatus: "COMPLETED",
    });

    const sequences = (await events(filesystem, runId)).map(
      (event) => event.sequence,
    );
    expect(sequences).toEqual([1, 2, 3, 4]);
    expect(new Set(sequences).size).toBe(sequences.length);
    expect(final.lastAssignedSequence).toBe(4);
    expect(final.state).toBe("FINALIZED");
    expect(final.finalFlush?.sequenceReconciled).toBe(true);
    expect(
      (await verifyForensicRun(filesystem, runId)).valid,
    ).toBe(true);
  });

  it("does not feed forensic logger _logs I/O back into operational filesystem logging", async () => {
    const { filesystem } = harness();
    const observed:
      OperationalActivityEvent[] = [];
    const unsubscribe =
      subscribeOperationalActivity(
        (event) => {
          observed.push(event);
        },
      );
    try {
      const logger =
        await openForensicLogger(
          filesystem,
          {
            runId:
              "run-no-recursion",
            attemptId:
              "attempt-1",
            attemptReason:
              "qualification",
            startedAt:
              "2026-10-07T00:00:00.000Z",
            segmentMaxBytes:
              4096,
            eventMaxBytes:
              2048,
            clock:
              new FakeClock(),
          },
        );
      await logger.record({
        category: "processing",
        eventType:
          "fixture.no-recursion",
        occurredAt:
          "2026-10-07T00:00:01.000Z",
        message:
          "one durable event",
      });
      await logger.finalize({
        finalizedAt:
          "2026-10-07T00:00:02.000Z",
        runStatus:
          "COMPLETED",
      });
    } finally {
      unsubscribe();
    }

    expect(
      observed.filter(
        (event) =>
          event.eventType.startsWith(
            "filesystem.",
          ),
      ),
    ).toEqual([]);
  });

  it("rotates ordered NDJSON segments within the configured bound and chains hashes/ranges", async () => {
    const { filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-rotation",
      attemptId: "attempt-1",
      attemptReason: "rotation-test",
      startedAt: "2026-10-04T01:00:00.000Z",
      segmentMaxBytes: 900,
      eventMaxBytes: 800,
      clock: new FakeClock(),
    });

    for (let index = 0; index < 8; index += 1) {
      await logger.record({
        category: "processing",
        eventType: "processing.large-fixture",
        occurredAt:
          "2026-10-04T01:00:" +
          String(index).padStart(2, "0") +
          ".000Z",
        message: "x".repeat(260),
        data: Object.freeze({
          index,
          payload: "y".repeat(100),
        }),
      });
    }

    const manifest = await logger.finalize({
      finalizedAt: "2026-10-04T01:30:00.000Z",
      runStatus: "COMPLETED",
    });

    expect(manifest.segments.length).toBeGreaterThan(1);
    expect(
      manifest.segments.map(
        (segment) => segment.partNumber,
      ),
    ).toEqual(
      Array.from(
        { length: manifest.segments.length },
        (_, index) => index + 1,
      ),
    );
    for (const segment of manifest.segments) {
      expect(segment.byteSize).toBeLessThanOrEqual(900);
      expect(segment.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(segment.continuitySha256).toMatch(
        /^[0-9a-f]{64}$/,
      );
      expect(segment.firstSequence).toBeLessThanOrEqual(
        segment.lastSequence,
      );
    }
    expect(
      new Set(
        manifest.segments.map(
          (segment) => segment.continuitySha256,
        ),
      ).size,
    ).toBe(manifest.segments.length);
  });

  it("counts and discloses pre-init loss and event truncation without hiding the surviving event", async () => {
    const { memory, filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-loss-disclosure",
      attemptId: "attempt-1",
      attemptReason: "loss-test",
      startedAt: "2026-10-04T02:00:00.000Z",
      preInitLostEvents: 2,
      segmentMaxBytes: 2048,
      eventMaxBytes: 1024,
      clock: new FakeClock(),
    });

    const result = await logger.record({
      category: "api",
      eventType: "api.oversized-response-metadata",
      occurredAt: "2026-10-04T02:01:00.000Z",
      message: "m".repeat(1200),
      data: Object.freeze({
        oversized: "z".repeat(1200),
      }),
    });
    expect(result.state).toBe("INDEXED");
    expect(result.event?.eventType).toBe(
      "logger.event-truncated",
    );

    const manifest = await logger.finalize({
      finalizedAt: "2026-10-04T02:30:00.000Z",
      runStatus: "COMPLETED_WITH_LOG_LOSS",
    });
    expect(manifest.loggerHealth).toBe("DEGRADED");
    expect(manifest.loss).toMatchObject({
      preInit: 2,
      truncated: 1,
      persistence: 0,
      total: 3,
    });

    const allEvents = await events(
      filesystem,
      "run-loss-disclosure",
    );
    expect(
      allEvents.some(
        (event) =>
          event.eventType ===
          "logger.event-truncated",
      ),
    ).toBe(true);
    expect(
      textFile(
        memory,
        forensicRunSummaryPath(
          "run-loss-disclosure",
        ),
      ),
    ).toContain("- Total: 3");
  });

  it("degrades on segment persistence loss, preserves a sequence gap, recovers safe-replace residue, and reconciles final counts", async () => {
    const { memory, filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-persistence-loss",
      attemptId: "attempt-1",
      attemptReason: "persistence-fault",
      startedAt: "2026-10-04T03:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });

    const segmentNext =
      forensicEventSegmentPath(
        "run-persistence-loss",
        1,
      ) + ".next";
    memory.setFaults({
      partialWriteFailureFor: new Set([
        segmentNext,
      ]),
    });
    const lost = await logger.record({
      category: "filesystem",
      eventType: "filesystem.injected-failure",
      occurredAt: "2026-10-04T03:01:00.000Z",
    });
    expect(lost).toMatchObject({
      sequence: 2,
      state: "LOST",
      event: null,
      loggerHealth: "DEGRADED",
    });

    memory.clearFaults();
    const recovered = await logger.record({
      category: "filesystem",
      eventType: "filesystem.after-recovery",
      occurredAt: "2026-10-04T03:02:00.000Z",
    });
    expect(recovered).toMatchObject({
      sequence: 3,
      state: "INDEXED",
    });

    const manifest = await logger.finalize({
      finalizedAt: "2026-10-04T03:30:00.000Z",
      runStatus: "COMPLETED_WITH_LOG_LOSS",
    });
    expect(manifest.loggerHealth).toBe("DEGRADED");
    expect(manifest.loss.persistence).toBe(1);
    expect(manifest.lastAssignedSequence).toBe(3);
    expect(manifest.durableEventCount).toBe(2);
    expect(manifest.finalFlush).toMatchObject({
      missingAssignedSequenceCount: 1,
      sequenceReconciled: true,
    });

    const allEvents = await events(
      filesystem,
      "run-persistence-loss",
    );
    expect(
      allEvents.map((event) => event.sequence),
    ).toEqual([1, 3]);
    expect(
      (
        await verifyForensicRun(
          filesystem,
          "run-persistence-loss",
        )
      ).valid,
    ).toBe(true);
  });

  it("degrades on manifest/index persistence failure and repairs durable state after restart", async () => {
    const { memory, filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-index-restart",
      attemptId: "attempt-a",
      attemptReason: "first-attempt",
      startedAt: "2026-10-04T04:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });

    memory.setFaults({
      failWriteFor: new Set([
        forensicRunManifestPath(
          "run-index-restart",
        ) + ".next",
      ]),
    });
    const unindexed = await logger.record({
      category: "catalog",
      eventType: "catalog.durable-unindexed",
      occurredAt: "2026-10-04T04:01:00.000Z",
    });
    expect(unindexed).toMatchObject({
      sequence: 2,
      state: "DURABLE_UNINDEXED",
      loggerHealth: "DEGRADED",
    });

    memory.clearFaults();

    const resumed = await openForensicLogger(
      filesystem,
      {
        runId: "run-index-restart",
        attemptId: "attempt-b",
        attemptReason: "resume",
        startedAt: "2026-10-04T04:10:00.000Z",
        segmentMaxBytes: 4096,
        eventMaxBytes: 2048,
        clock: new FakeClock(),
      },
    );

    expect(resumed.attemptNumber).toBe(2);
    const afterOpen = await readForensicRunManifest(
      filesystem,
      "run-index-restart",
    );
    expect(
      afterOpen?.attempts.map(
        (attempt) => attempt.attemptId,
      ),
    ).toEqual(["attempt-a", "attempt-b"]);
    expect(afterOpen?.loss.index).toBeGreaterThanOrEqual(1);
    expect(afterOpen?.loggerHealth).toBe("DEGRADED");

    const final = await resumed.finalize({
      finalizedAt: "2026-10-04T04:30:00.000Z",
      runStatus: "COMPLETED",
    });
    expect(final.attempts).toHaveLength(2);
    expect(final.attempts[0]).toMatchObject({
      attemptId: "attempt-a",
      attemptNumber: 1,
      reason: "first-attempt",
      startedAt: "2026-10-04T04:00:00.000Z",
      firstAssignedSequence: 1,
    });
    expect(final.attempts[1]).toMatchObject({
      attemptId: "attempt-b",
      attemptNumber: 2,
      reason: "resume",
      firstAssignedSequence: 3,
    });

    expect(
      (await events(filesystem, "run-index-restart"))
        .map((event) => event.sequence),
    ).toEqual([1, 2, 3]);
    expect(
      (
        await verifyForensicRun(
          filesystem,
          "run-index-restart",
        )
      ).valid,
    ).toBe(true);
  });

  it("preserves immutable attempt history across an explicit pause and resume", async () => {
    const { filesystem } = harness();
    const first = await openForensicLogger(filesystem, {
      runId: "run-resume",
      attemptId: "attempt-1",
      attemptReason: "initial",
      startedAt: "2026-10-04T05:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });
    await first.record({
      category: "processing",
      eventType: "processing.before-pause",
      occurredAt: "2026-10-04T05:01:00.000Z",
    });
    const paused = await first.pauseForResume(
      "2026-10-04T05:02:00.000Z",
    );
    expect(paused.state).toBe("PAUSED");

    const second = await openForensicLogger(
      filesystem,
      {
        runId: "run-resume",
        attemptId: "attempt-2",
        attemptReason: "manual-resume",
        startedAt: "2026-10-04T05:10:00.000Z",
        segmentMaxBytes: 4096,
        eventMaxBytes: 2048,
        clock: new FakeClock(),
      },
    );
    await second.record({
      category: "processing",
      eventType: "processing.after-resume",
      occurredAt: "2026-10-04T05:11:00.000Z",
    });
    const final = await second.finalize({
      finalizedAt: "2026-10-04T05:30:00.000Z",
      runStatus: "COMPLETED",
    });

    expect(final.attempts).toEqual([
      {
        attemptId: "attempt-1",
        attemptNumber: 1,
        reason: "initial",
        startedAt: "2026-10-04T05:00:00.000Z",
        firstAssignedSequence: 1,
      },
      {
        attemptId: "attempt-2",
        attemptNumber: 2,
        reason: "manual-resume",
        startedAt: "2026-10-04T05:10:00.000Z",
        firstAssignedSequence: 3,
      },
    ]);
    expect(final.segments.length).toBeGreaterThanOrEqual(2);
  });

  it("marks logger health FAILED when final summary flush loses evidence", async () => {
    const { memory, filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-flush-failure",
      attemptId: "attempt-1",
      attemptReason: "flush-fault",
      startedAt: "2026-10-04T06:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });
    await logger.record({
      category: "verification",
      eventType: "verification.before-flush",
      occurredAt: "2026-10-04T06:01:00.000Z",
    });

    memory.setFaults({
      failWriteFor: new Set([
        forensicRunSummaryPath(
          "run-flush-failure",
        ) + ".next",
      ]),
    });

    await expect(
      logger.finalize({
        finalizedAt: "2026-10-04T06:30:00.000Z",
        runStatus: "FAILED",
      }),
    ).rejects.toMatchObject({
      code: "FINAL_FLUSH_FAILED",
    });

    expect(logger.snapshot()).toMatchObject({
      acceptingEvents: false,
      state: "FAILED",
      loggerHealth: "FAILED",
      loss: {
        flush: 1,
      },
    });

    memory.clearFaults();
    const manifest = await readForensicRunManifest(
      filesystem,
      "run-flush-failure",
    );
    expect(manifest).toMatchObject({
      state: "FAILED",
      loggerHealth: "FAILED",
      loss: { flush: 1 },
    });
  });

  it("waits for already-captured events before quiescent finalization and rejects post-final events", async () => {
    const { filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-quiescent",
      attemptId: "attempt-1",
      attemptReason: "quiescence",
      startedAt: "2026-10-04T07:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
    });

    const first = logger.record({
      category: "ui",
      eventType: "ui.pending-one",
      occurredAt: "2026-10-04T07:01:00.000Z",
    });
    const second = logger.record({
      category: "api",
      eventType: "api.pending-two",
      occurredAt: "2026-10-04T07:02:00.000Z",
    });

    const final = await logger.finalize({
      finalizedAt: "2026-10-04T07:30:00.000Z",
      runStatus: "COMPLETED",
    });
    expect((await first).state).toBe("INDEXED");
    expect((await second).state).toBe("INDEXED");
    expect(final.durableEventCount).toBe(3);
    expect(final.finalFlush?.quiescent).toBe(true);

    await expect(
      logger.record({
        category: "ui",
        eventType: "ui.after-final",
        occurredAt: "2026-10-04T07:31:00.000Z",
      }),
    ).rejects.toBeInstanceOf(ForensicLoggerError);
  });

  it("exposes a payload-transform hook for T029 without embedding redaction policy in T028", async () => {
    const { filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-transform-hook",
      attemptId: "attempt-1",
      attemptReason: "transform-hook",
      startedAt: "2026-10-04T08:00:00.000Z",
      segmentMaxBytes: 4096,
      eventMaxBytes: 2048,
      clock: new FakeClock(),
      payloadTransform: (payload) =>
        Object.freeze({
          message:
            payload.message === null
              ? null
              : "[TRANSFORMED]",
          data: Object.freeze({
            hookApplied: true,
          }),
        }),
    });
    const result = await logger.record({
      category: "api",
      eventType: "api.transform-me",
      occurredAt: "2026-10-04T08:01:00.000Z",
      message: "sensitive placeholder",
      data: Object.freeze({
        original: "placeholder",
      }),
    });
    expect(result.event).toMatchObject({
      message: "[TRANSFORMED]",
      data: { hookApplied: true },
    });
    await logger.finalize({
      finalizedAt: "2026-10-04T08:30:00.000Z",
      runStatus: "COMPLETED",
    });
  });

  it("persists reserved JSON keys as evidence without prototype mutation or silent loss", async () => {
    const { filesystem } = harness();
    const logger = await openForensicLogger(filesystem, {
      runId: "run-reserved-keys",
      attemptId: "attempt-1",
      attemptReason: "reserved-key-fixture",
      startedAt: "2026-10-05T01:10:00.000Z",
      segmentMaxBytes: 8192,
      eventMaxBytes: 4096,
      clock: new FakeClock(),
    });

    const dangerous = JSON.parse(
      '{"__proto__":{"polluted":"forensic"},"constructor":"literal","safe":9}',
    );
    const result = await logger.record({
      category: "processing",
      eventType: "processing.reserved-keys",
      occurredAt: "2026-10-05T01:10:01.000Z",
      data: dangerous,
    });

    expect(result.state).toBe("INDEXED");
    expect(
      Object.prototype.hasOwnProperty.call(
        result.event?.data ?? {},
        "__proto__",
      ),
    ).toBe(true);
    expect(
      Object.getPrototypeOf(
        result.event?.data ?? {},
      ),
    ).not.toMatchObject({
      polluted: "forensic",
    });

    await logger.pauseForResume(
      "2026-10-05T01:10:02.000Z",
    );
    const persisted = (
      await events(filesystem, "run-reserved-keys")
    ).find(
      (event) =>
        event.eventType ===
        "processing.reserved-keys",
    );
    expect(persisted).toBeDefined();
    expect(
      Object.prototype.hasOwnProperty.call(
        persisted?.data ?? {},
        "__proto__",
      ),
    ).toBe(true);
    expect(JSON.stringify(persisted?.data)).toContain(
      '"__proto__":{"polluted":"forensic"}',
    );
  });

});
