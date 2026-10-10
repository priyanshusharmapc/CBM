import {
  describe,
  expect,
  it,
} from "vitest";

import {
  MAX_OPERATIONAL_ACTIVITY_EVENTS,
  OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
  OPERATIONAL_ACTIVITY_RETENTION_CONTRACT,
  OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
  OperationalActivityJournal,
} from "../../src/logging/operational-activity.js";
import type {
  ForensicLogger,
} from "../../src/logging/forensic-logger.js";

describe("operational activity journal", () => {
  it("captures ordered activity, exports NDJSON, and exposes live stats", () => {
    const journal =
      new OperationalActivityJournal();

    const first =
      journal.record({
        category: "ui",
        eventType:
          "ui.manager-opened",
        occurredAt:
          "2026-10-07T00:00:00.000Z",
        message: "opened",
      });
    const second =
      journal.record({
        category: "api",
        eventType:
          "api.request-started",
        occurredAt:
          "2026-10-07T00:00:01.000Z",
        data: Object.freeze({
          requestId: "req-1",
        }),
      });

    expect(
      first.activitySequence,
    ).toBe(1);
    expect(
      second.activitySequence,
    ).toBe(2);
    expect(
      journal.snapshot().map(
        (event) => event.eventType,
      ),
    ).toEqual([
      "ui.manager-opened",
      "api.request-started",
    ]);
    expect(
      journal.ndjson(),
    ).toContain(
      '"eventType":"api.request-started"',
    );
    expect(
      journal.stats(),
    ).toMatchObject({
      eventCount: 2,
      firstSequence: 1,
      lastSequence: 2,
      archiveSinkAttached: false,
      forensicLoggerAttached: false,
      persistenceFailures: 0,
      archivePersistenceFailures: 0,
    });
  });

  it("keeps one explicit retention contract across memory, UI, export, and the durable archive stream", async () => {
    expect(
      OPERATIONAL_ACTIVITY_RETENTION_CONTRACT,
    ).toEqual({
      memoryEventLimit:
        MAX_OPERATIONAL_ACTIVITY_EVENTS,
      uiEventLimit:
        OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
      exportEventLimit:
        OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
      archivePolicy:
        "retained-backfill-plus-full-attached-stream",
    });
    expect(
      OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
    ).toBe(
      MAX_OPERATIONAL_ACTIVITY_EVENTS,
    );
    expect(
      OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
    ).toBeLessThan(
      OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
    );

    const journal =
      new OperationalActivityJournal();
    const persistedSequences: number[] = [];
    await journal.attachArchiveSink(
      async (events) => {
        persistedSequences.push(
          ...events.map(
            (event) =>
              event.activitySequence,
          ),
        );
      },
    );

    const total =
      MAX_OPERATIONAL_ACTIVITY_EVENTS +
      5;
    for (
      let index = 0;
      index < total;
      index += 1
    ) {
      journal.record({
        category: "filesystem",
        eventType:
          "retention.synthetic-" +
          String(index),
        occurredAt:
          "2026-10-10T00:00:00.000Z",
      });
    }
    await journal.flush();

    const retained =
      journal.snapshot();
    expect(retained).toHaveLength(
      MAX_OPERATIONAL_ACTIVITY_EVENTS,
    );
    expect(
      retained[0]?.activitySequence,
    ).toBe(6);
    expect(
      retained.at(-1)
        ?.activitySequence,
    ).toBe(total);

    const visible =
      journal.snapshot(
        OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
      );
    expect(visible).toHaveLength(
      OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
    );
    expect(
      visible.at(-1)
        ?.activitySequence,
    ).toBe(total);

    const exportedLines =
      journal
        .ndjson(
          OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
        )
        .trim()
        .split("\n");
    expect(exportedLines).toHaveLength(
      OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
    );

    expect(
      persistedSequences,
    ).toHaveLength(total);
    expect(persistedSequences[0]).toBe(1);
    expect(
      persistedSequences.at(-1),
    ).toBe(total);
    expect(
      journal.stats()
        .archiveDurableThroughActivitySequence,
    ).toBe(total);
  });

  it("replays buffered events to a secret-scrubbed local archive sink while preserving diagnostic identifiers", async () => {
    const journal =
      new OperationalActivityJournal();
    journal.record({
      category: "api",
      eventType:
        "api.request-created",
      occurredAt:
        "2026-10-07T00:00:00.000Z",
      message:
        "Authorization: Bearer secret-token-12345678",
      data: Object.freeze({
        authorization:
          "Bearer secret-token-12345678",
        conversationId:
          "private-conversation-id",
        endpoint:
          "/backend-api/conversation/:id",
      }),
    });

    const persisted:
      unknown[] = [];
    const sink = async (
      events: readonly unknown[],
    ): Promise<void> => {
      persisted.push(...events);
    };

    await journal.attachArchiveSink(
      sink,
    );

    expect(persisted).toHaveLength(1);
    const text =
      JSON.stringify(persisted[0]);
    expect(text).not.toContain(
      "secret-token-12345678",
    );
    expect(text).toContain(
      "[REDACTED_SECRET]",
    );
    expect(text).toContain(
      "private-conversation-id",
    );
    expect(
      journal.stats(),
    ).toMatchObject({
      archiveSinkAttached: true,
      archiveDurableThroughActivitySequence:
        1,
      archivePersistenceFailures: 0,
    });

    await journal.detachArchiveSink(
      sink,
    );
    expect(
      journal.stats()
        .archiveSinkAttached,
    ).toBe(false);
  });

  it("does not backfill pre-run operational failures across an explicit forensic replay boundary", async () => {
    const journal =
      new OperationalActivityJournal();
    journal.record({
      category: "api",
      eventType:
        "api.pre-run-failure",
      occurredAt:
        "2026-10-10T00:00:00.000Z",
      severity: "error",
      message:
        "unrelated pre-run failure",
    });
    const boundary =
      journal.stats().lastSequence ?? 0;

    const runEvents:
      unknown[] = [];
    const logger = {
      async record(
        event: unknown,
      ): Promise<void> {
        runEvents.push(event);
      },
    } as unknown as ForensicLogger;

    await (
      journal.attachForensicLogger as unknown as (
        logger: ForensicLogger,
        options: {
          readonly replayAfterActivitySequence:
            number;
        },
      ) => Promise<void>
    )(
      logger,
      {
        replayAfterActivitySequence:
          boundary,
      },
    );

    journal.record({
      category: "api",
      eventType:
        "api.current-run-failure",
      occurredAt:
        "2026-10-10T00:00:01.000Z",
      severity: "error",
      message:
        "current run failure",
    });
    await journal.flush();

    expect(
      runEvents,
    ).toHaveLength(1);
    expect(
      JSON.stringify(
        runEvents[0],
      ),
    ).toContain(
      "api.current-run-failure",
    );
    expect(
      JSON.stringify(runEvents),
    ).not.toContain(
      "api.pre-run-failure",
    );
  });

  it("persists every detail locally while mirroring only high-severity operational failures into T028", async () => {
    const journal =
      new OperationalActivityJournal();
    const archiveEvents:
      unknown[] = [];
    const sink = async (
      events: readonly unknown[],
    ): Promise<void> => {
      archiveEvents.push(...events);
    };

    journal.record({
      category: "ui",
      eventType:
        "ui.before-run",
      occurredAt:
        "2026-10-07T00:00:00.000Z",
    });
    await journal.attachArchiveSink(
      sink,
    );
    expect(archiveEvents).toHaveLength(
      1,
    );

    const runEvents:
      unknown[] = [];
    const logger = {
      async record(
        event: unknown,
      ): Promise<void> {
        runEvents.push(event);
      },
    } as unknown as ForensicLogger;

    await journal.attachForensicLogger(
      logger,
    );
    journal.record({
      category: "filesystem",
      eventType:
        "filesystem.write-complete",
      occurredAt:
        "2026-10-07T00:00:01.000Z",
      severity: "info",
    });
    journal.record({
      category: "api",
      eventType:
        "api.request-threw",
      occurredAt:
        "2026-10-07T00:00:02.000Z",
      severity: "error",
      message:
        "provider request failed",
    });
    await journal.flush();

    expect(runEvents).toHaveLength(1);
    expect(archiveEvents).toHaveLength(
      3,
    );
    expect(
      journal.stats(),
    ).toMatchObject({
      durableThroughActivitySequence:
        3,
      archiveDurableThroughActivitySequence:
        3,
      persistenceFailures: 0,
      archivePersistenceFailures: 0,
    });

    await journal.detachForensicLogger(
      logger,
    );
    journal.record({
      category: "ui",
      eventType:
        "ui.after-run",
      occurredAt:
        "2026-10-07T00:00:03.000Z",
    });
    await journal.flush();

    expect(archiveEvents).toHaveLength(
      4,
    );
    expect(
      journal.stats()
        .archiveDurableThroughActivitySequence,
    ).toBe(4);
  });

  it("batches large local-archive backlogs instead of issuing one persistence call per event", async () => {
    const journal =
      new OperationalActivityJournal();
    for (let index = 0; index < 1000; index += 1) {
      journal.record({
        category: "filesystem",
        eventType: "filesystem.synthetic-" + String(index),
        occurredAt:
          "2026-10-07T00:00:00.000Z",
      });
    }

    const batches: number[] = [];
    const persistedSequences: number[] = [];
    await journal.attachArchiveSink(
      async (events) => {
        batches.push(events.length);
        persistedSequences.push(
          ...events.map((event) =>
            event.activitySequence,
          ),
        );
      },
    );

    expect(batches.length).toBeLessThan(20);
    expect(Math.max(...batches)).toBeGreaterThan(1);
    expect(persistedSequences).toHaveLength(1000);
    expect(persistedSequences[0]).toBe(1);
    expect(persistedSequences.at(-1)).toBe(1000);
    expect(journal.stats()).toMatchObject({
      archiveDurableThroughActivitySequence:
        1000,
      archivePersistenceFailures: 0,
    });
  });

  it("keeps collecting activity if local archive persistence fails", async () => {
    const journal =
      new OperationalActivityJournal();
    const sink = async (): Promise<void> => {
      throw new Error(
        "simulated local persistence failure",
      );
    };
    await journal.attachArchiveSink(
      sink,
    );
    journal.record({
      category: "filesystem",
      eventType:
        "archive.write-attempted",
      occurredAt:
        "2026-10-07T00:00:00.000Z",
    });
    await journal.flush();

    expect(
      journal.snapshot(),
    ).toHaveLength(1);
    expect(
      journal.stats(),
    ).toMatchObject({
      archivePersistenceFailures: 1,
      archiveDurableThroughActivitySequence:
        0,
    });
  });

  it("flushes the previous archive sink before switching destinations", async () => {
    const journal =
      new OperationalActivityJournal();
    let releaseFirstSink!: () => void;
    let firstSinkStarted!: () => void;
    const firstSinkGate =
      new Promise<void>((resolve) => {
        releaseFirstSink = resolve;
      });
    const firstSinkStartedPromise =
      new Promise<void>((resolve) => {
        firstSinkStarted = resolve;
      });
    const firstSinkSequences: number[] = [];
    const secondSinkSequences: number[] = [];
    const firstSink = async (
      events: readonly {
        readonly activitySequence: number;
      }[],
    ): Promise<void> => {
      firstSinkStarted();
      await firstSinkGate;
      firstSinkSequences.push(
        ...events.map((event) =>
          event.activitySequence,
        ),
      );
    };
    const secondSink = async (
      events: readonly {
        readonly activitySequence: number;
      }[],
    ): Promise<void> => {
      secondSinkSequences.push(
        ...events.map((event) =>
          event.activitySequence,
        ),
      );
    };

    await journal.attachArchiveSink(
      firstSink,
    );
    journal.record({
      category: "filesystem",
      eventType: "archive.before-switch",
      occurredAt:
        "2026-10-07T00:00:00.000Z",
    });
    await firstSinkStartedPromise;

    const switching =
      journal.attachArchiveSink(
        secondSink,
      );
    releaseFirstSink();
    await switching;

    journal.record({
      category: "filesystem",
      eventType: "archive.after-switch",
      occurredAt:
        "2026-10-07T00:00:01.000Z",
    });
    await journal.flushArchive();

    expect(firstSinkSequences).toEqual([
      1,
    ]);
    expect(secondSinkSequences).toEqual([
      2,
    ]);
  });

  it("refuses to detach an archive sink while failed events remain unreconciled", async () => {
    const journal =
      new OperationalActivityJournal();
    let shouldFail = true;
    const persistedSequences: number[] = [];
    const sink = async (
      events: readonly {
        readonly activitySequence: number;
      }[],
    ): Promise<void> => {
      if (shouldFail) {
        throw new Error(
          "transient archive sink failure",
        );
      }
      persistedSequences.push(
        ...events.map((event) =>
          event.activitySequence,
        ),
      );
    };

    await journal.attachArchiveSink(
      sink,
    );
    journal.record({
      category: "filesystem",
      eventType: "archive.pending-detach",
      occurredAt:
        "2026-10-07T00:00:00.000Z",
    });
    await journal.flushArchive();

    await expect(
      journal.detachArchiveSink(
        sink,
      ),
    ).rejects.toThrow(
      /unreconciled/i,
    );
    expect(
      journal.stats().archiveSinkAttached,
    ).toBe(true);

    shouldFail = false;
    await journal.detachArchiveSink(
      sink,
    );
    expect(persistedSequences).toEqual([
      1,
    ]);
    expect(
      journal.stats().archiveSinkAttached,
    ).toBe(false);
  });

  it("retries a failed archive batch without losing its activity sequence", async () => {
    const journal =
      new OperationalActivityJournal();
    let attempts = 0;
    const persistedSequences: number[] = [];
    const sink = async (
      events: readonly {
        readonly activitySequence: number;
      }[],
    ): Promise<void> => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error(
          "transient archive sink failure",
        );
      }
      persistedSequences.push(
        ...events.map((event) =>
          event.activitySequence,
        ),
      );
    };

    await journal.attachArchiveSink(
      sink,
    );
    journal.record({
      category: "filesystem",
      eventType: "archive.first",
      occurredAt:
        "2026-10-07T00:00:00.000Z",
    });
    journal.record({
      category: "filesystem",
      eventType: "archive.second",
      occurredAt:
        "2026-10-07T00:00:01.000Z",
    });

    await journal.flushArchive();
    expect(persistedSequences).toEqual([]);
    expect(journal.stats()).toMatchObject({
      archivePersistenceFailures: 1,
      archiveDurableThroughActivitySequence:
        0,
    });

    await journal.flushArchive();
    expect(persistedSequences).toEqual([
      1,
      2,
    ]);
    expect(journal.stats()).toMatchObject({
      archivePersistenceFailures: 1,
      archiveDurableThroughActivitySequence:
        2,
    });
  });
});
