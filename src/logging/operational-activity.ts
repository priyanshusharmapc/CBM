import {
  createForensicPrivacyTransform,
} from "../security/privacy-redaction.js";
import type {
  ForensicEventCategory,
  ForensicEventSeverity,
  ForensicJsonObject,
  ForensicLogger,
} from "./forensic-logger.js";

export const OPERATIONAL_ACTIVITY_VERSION =
  "operational-activity-1" as const;

export const MAX_OPERATIONAL_ACTIVITY_EVENTS = 20_000;
export const OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT = 500;
export const OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT =
  MAX_OPERATIONAL_ACTIVITY_EVENTS;

export const OPERATIONAL_ACTIVITY_RETENTION_CONTRACT =
  Object.freeze({
    memoryEventLimit:
      MAX_OPERATIONAL_ACTIVITY_EVENTS,
    uiEventLimit:
      OPERATIONAL_ACTIVITY_UI_EVENT_LIMIT,
    exportEventLimit:
      OPERATIONAL_ACTIVITY_EXPORT_EVENT_LIMIT,
    archivePolicy:
      "retained-backfill-plus-full-attached-stream" as const,
  });

export interface OperationalActivityInput {
  readonly category: ForensicEventCategory;
  readonly eventType: string;
  readonly occurredAt?: string;
  readonly severity?: ForensicEventSeverity;
  readonly message?: string | null;
  readonly data?: ForensicJsonObject;
}

export interface OperationalActivityEvent {
  readonly activitySequence: number;
  readonly category: ForensicEventCategory;
  readonly eventType: string;
  readonly occurredAt: string;
  readonly severity: ForensicEventSeverity;
  readonly message: string | null;
  readonly data: ForensicJsonObject;
}

export interface OperationalActivityStats {
  readonly version: typeof OPERATIONAL_ACTIVITY_VERSION;
  readonly eventCount: number;
  readonly firstSequence: number | null;
  readonly lastSequence: number | null;
  readonly durableThroughActivitySequence: number;
  readonly persistenceFailures: number;
  readonly forensicLoggerAttached: boolean;
  readonly archiveDurableThroughActivitySequence: number;
  readonly archivePersistenceFailures: number;
  readonly archiveSinkAttached: boolean;
}

export type OperationalActivityListener = (
  event: OperationalActivityEvent,
  stats: OperationalActivityStats,
) => void;

export const OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE = 128;

/**
 * BUG-R8-07: partial archive batches wait this long for more events before a
 * segment is written, so a busy run produces ~128-event segments instead of
 * one tiny segment per await. Full batches and explicit flushes write now.
 */
export const OPERATIONAL_ACTIVITY_ARCHIVE_COALESCE_MS = 1000;

export interface OperationalActivityJournalOptions {
  readonly archiveCoalesceMs?: number;
}

export type OperationalActivityArchiveSink = (
  events: readonly OperationalActivityEvent[],
) => Promise<void>;

export interface OperationalActivityForensicAttachOptions {
  readonly replayAfterActivitySequence?: number;
}

function nonEmpty(value: string, label: string): void {
  if (value.trim().length === 0) {
    throw new TypeError(label + " must be non-empty");
  }
}

function cloneData(
  value: ForensicJsonObject | undefined,
): ForensicJsonObject {
  if (value === undefined) {
    return Object.freeze({});
  }
  return Object.freeze(
    JSON.parse(JSON.stringify(value)) as Record<
      string,
      import("./forensic-logger.js").ForensicJsonValue
    >,
  );
}

export class OperationalActivityJournal {
  readonly #events: OperationalActivityEvent[] = [];
  readonly #listeners =
    new Set<OperationalActivityListener>();
  #nextSequence = 1;
  #durableThroughActivitySequence = 0;
  #persistenceFailures = 0;
  #logger: ForensicLogger | null = null;
  #tail: Promise<void> = Promise.resolve();
  #archiveSink:
    OperationalActivityArchiveSink | null = null;
  #archiveTail: Promise<void> =
    Promise.resolve();
  readonly #archivePending: OperationalActivityEvent[] = [];
  #archiveDrainScheduled = false;
  #archiveFlushRequests = 0;
  #archiveCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #archiveCoalesceMs: number;
  #archiveDurableThroughActivitySequence = 0;
  #archivePersistenceFailures = 0;
  // Counted into archivePersistenceFailures. No new stats field.
  #archiveEventsDropped = 0;
  #archiveWriteInFlight = false;
  readonly #privacyTransform =
    createForensicPrivacyTransform();

  constructor(
    options: OperationalActivityJournalOptions = {},
  ) {
    const coalesceMs =
      options.archiveCoalesceMs ??
      OPERATIONAL_ACTIVITY_ARCHIVE_COALESCE_MS;
    if (!Number.isSafeInteger(coalesceMs) || coalesceMs < 0) {
      throw new TypeError(
        "archiveCoalesceMs must be a non-negative safe integer",
      );
    }
    this.#archiveCoalesceMs = coalesceMs;
  }

  #clearArchiveCoalesceTimer(): void {
    if (this.#archiveCoalesceTimer !== null) {
      clearTimeout(this.#archiveCoalesceTimer);
      this.#archiveCoalesceTimer = null;
    }
  }

  stats(): OperationalActivityStats {
    return Object.freeze({
      version: OPERATIONAL_ACTIVITY_VERSION,
      eventCount: this.#events.length,
      firstSequence:
        this.#events[0]?.activitySequence ?? null,
      lastSequence:
        this.#events.at(-1)?.activitySequence ?? null,
      durableThroughActivitySequence:
        this.#durableThroughActivitySequence,
      persistenceFailures:
        this.#persistenceFailures,
      forensicLoggerAttached:
        this.#logger !== null,
      archiveDurableThroughActivitySequence:
        this.#archiveDurableThroughActivitySequence,
      archivePersistenceFailures:
        this.#archivePersistenceFailures +
        this.#archiveEventsDropped,
      archiveSinkAttached:
        this.#archiveSink !== null,
    });
  }

  snapshot(
    limit = MAX_OPERATIONAL_ACTIVITY_EVENTS,
  ): readonly OperationalActivityEvent[] {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new TypeError(
        "operational activity snapshot limit must be a positive safe integer",
      );
    }
    return Object.freeze(
      this.#events.slice(-limit),
    );
  }

  sanitizedSnapshot(
    limit = MAX_OPERATIONAL_ACTIVITY_EVENTS,
  ): readonly OperationalActivityEvent[] {
    return Object.freeze(
      this.snapshot(limit).map(
        (event) =>
          this.#archiveSafeEvent(
            event,
          ),
      ),
    );
  }

  ndjson(
    limit = MAX_OPERATIONAL_ACTIVITY_EVENTS,
  ): string {
    const safe =
      this.sanitizedSnapshot(limit);
    return (
      safe
        .map((event) => JSON.stringify(event))
        .join("\n") +
      (safe.length === 0 ? "" : "\n")
    );
  }

  subscribe(
    listener: OperationalActivityListener,
  ): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  record(
    input: OperationalActivityInput,
  ): OperationalActivityEvent {
    nonEmpty(input.eventType, "eventType");
    const event = Object.freeze({
      activitySequence: this.#nextSequence,
      category: input.category,
      eventType: input.eventType,
      occurredAt:
        input.occurredAt ?? new Date().toISOString(),
      severity: input.severity ?? "info",
      message:
        input.message === undefined
          ? null
          : input.message,
      data: cloneData(input.data),
    });
    this.#nextSequence += 1;
    this.#events.push(event);
    if (
      this.#events.length >
      MAX_OPERATIONAL_ACTIVITY_EVENTS
    ) {
      // Round 7b: evict the oldest debug event first so high-volume debug
      // noise (filesystem tracing) cannot flush warn/info/error evidence;
      // fall back to the oldest event when no debug event remains.
      let excess =
        this.#events.length -
        MAX_OPERATIONAL_ACTIVITY_EVENTS;
      for (
        let index = 0;
        index < this.#events.length && excess > 0;
      ) {
        if (this.#events[index]!.severity === "debug") {
          this.#events.splice(index, 1);
          excess -= 1;
        } else {
          index += 1;
        }
      }
      if (excess > 0) {
        this.#events.splice(0, excess);
      }
    }
    this.#notify(event);
    if (
      this.#logger !== null &&
      this.#shouldMirrorToForensic(
        event,
      )
    ) {
      this.#enqueuePersistence(
        this.#logger,
        event,
      );
    }
    if (this.#archiveSink !== null) {
      // The detailed operational stream is always persisted through the
      // lightweight local activity sink. T028 remains the integrity-oriented
      // run journal and mirrors only high-severity operational failures in
      // addition to its explicit canonical run events.
      this.#enqueueArchivePersistence(
        this.#archiveSink,
        event,
      );
    }
    return event;
  }

  async attachForensicLogger(
    logger: ForensicLogger,
    options: OperationalActivityForensicAttachOptions = {},
  ): Promise<void> {
    const replayAfterActivitySequence =
      options.replayAfterActivitySequence ?? 0;
    if (
      !Number.isSafeInteger(
        replayAfterActivitySequence,
      ) ||
      replayAfterActivitySequence < 0
    ) {
      throw new TypeError(
        "replayAfterActivitySequence must be a non-negative safe integer",
      );
    }
    if (
      this.#logger !== null &&
      this.#logger !== logger
    ) {
      await this.detachForensicLogger(
        this.#logger,
      );
    }
    this.#logger = logger;
    const replayBoundary = Math.max(
      this.#durableThroughActivitySequence,
      replayAfterActivitySequence,
    );
    const backlog = this.#events.filter(
      (event) =>
        event.activitySequence >
          replayBoundary &&
        this.#shouldMirrorToForensic(
          event,
        ),
    );
    for (const event of backlog) {
      this.#enqueuePersistence(
        logger,
        event,
      );
    }
    await this.flush();
  }

  async detachForensicLogger(
    logger: ForensicLogger,
  ): Promise<void> {
    await this.flush();
    if (this.#logger === logger) {
      this.#logger = null;
    }
  }

  async attachArchiveSink(
    sink: OperationalActivityArchiveSink,
  ): Promise<void> {
    if (this.#archiveSink === sink) {
      await this.flushArchive();
      return;
    }
    if (this.#archiveSink !== null) {
      await this.detachArchiveSink(
        this.#archiveSink,
      );
    }
    this.#archiveSink = sink;
    const backlog = this.#events.filter(
      (event) =>
        event.activitySequence >
        this.#archiveDurableThroughActivitySequence,
    );
    for (const event of backlog) {
      this.#enqueueArchivePersistence(
        sink,
        event,
      );
    }
    await this.flushArchive();
  }

  async detachArchiveSink(
    sink?: OperationalActivityArchiveSink,
  ): Promise<void> {
    const attached = this.#archiveSink;
    if (
      attached === null ||
      (sink !== undefined &&
        attached !== sink)
    ) {
      return;
    }
    await this.flushArchive();
    if (this.#archivePending.length > 0) {
      throw new Error(
        "cannot detach archive activity sink while unreconciled events remain pending",
      );
    }
    if (this.#archiveSink === attached) {
      this.#archiveSink = null;
    }
  }

  async flushArchive(): Promise<void> {
    this.#archiveFlushRequests += 1;
    try {
      await this.#flushArchiveNow();
    } finally {
      this.#archiveFlushRequests -= 1;
    }
  }

  async #flushArchiveNow(): Promise<void> {
    this.#clearArchiveCoalesceTimer();
    const failuresAtStart =
      this.#archivePersistenceFailures;
    while (
      this.#archiveDrainScheduled ||
      this.#archivePending.length > 0
    ) {
      if (
        !this.#archiveDrainScheduled &&
        this.#archiveSink !== null
      ) {
        this.#scheduleArchiveDrain(
          this.#archiveSink,
        );
      }
      await this.#archiveTail;
      if (
        this.#archivePersistenceFailures >
        failuresAtStart
      ) {
        break;
      }
      if (
        this.#archiveSink === null &&
        this.#archivePending.length > 0
      ) {
        break;
      }
    }
  }

  async flush(): Promise<void> {
    await Promise.all([
      this.#tail,
      this.flushArchive(),
    ]);
  }

  #notify(
    event: OperationalActivityEvent,
  ): void {
    const stats = this.stats();
    for (const listener of this.#listeners) {
      try {
        listener(event, stats);
      } catch {
        // Diagnostics observers must never break the product workflow.
      }
    }
  }

  #shouldMirrorToForensic(
    event: OperationalActivityEvent,
  ): boolean {
    return (
      event.severity === "error" ||
      event.severity === "fatal"
    );
  }

  #archiveSafeEvent(
    event: OperationalActivityEvent,
  ): OperationalActivityEvent {
    const payload =
      this.#privacyTransform(
        Object.freeze({
          message: event.message,
          data: event.data,
        }),
        Object.freeze({
          runId: "operational-activity",
          attemptId: "archive-session",
          attemptNumber: 1,
          sequence:
            event.activitySequence,
          category: event.category,
          eventType:
            event.eventType,
        }),
      );
    return Object.freeze({
      ...event,
      message: payload.message,
      data: payload.data,
    });
  }

  #boundArchivePending(): void {
    if (this.#archivePersistenceFailures === 0) {
      return;
    }
    const limit = MAX_OPERATIONAL_ACTIVITY_EVENTS;
    if (this.#archivePending.length <= limit) {
      return;
    }
    // Keep the batch currently passed to the sink at the front so a
    // later splice still removes the entries that were written.
    const start = this.#archiveWriteInFlight
      ? Math.min(
          OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE,
          this.#archivePending.length,
        )
      : 0;
    let excess =
      this.#archivePending.length - limit;
    let dropped = 0;
    for (
      let index = start;
      index < this.#archivePending.length &&
      excess > 0;
    ) {
      if (
        this.#archivePending[index]!.severity ===
        "debug"
      ) {
        this.#archivePending.splice(index, 1);
        excess -= 1;
        dropped += 1;
      } else {
        index += 1;
      }
    }
    if (excess > 0) {
      const available =
        this.#archivePending.length - start;
      const dropCount = Math.min(
        excess,
        available,
      );
      if (dropCount > 0) {
        this.#archivePending.splice(
          start,
          dropCount,
        );
        dropped += dropCount;
      }
    }
    if (dropped > 0) {
      this.#archiveEventsDropped += dropped;
    }
  }

  #enqueueArchivePersistence(
    sink: OperationalActivityArchiveSink,
    event: OperationalActivityEvent,
  ): void {
    this.#archivePending.push(
      this.#archiveSafeEvent(event),
    );
    this.#boundArchivePending();
    if (
      this.#archiveCoalesceMs === 0 ||
      this.#archivePending.length >=
        OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE
    ) {
      this.#clearArchiveCoalesceTimer();
      this.#scheduleArchiveDrain(sink);
      return;
    }
    if (
      this.#archiveCoalesceTimer === null &&
      !this.#archiveDrainScheduled
    ) {
      this.#archiveCoalesceTimer = setTimeout(() => {
        this.#archiveCoalesceTimer = null;
        if (this.#archiveSink === sink) {
          this.#scheduleArchiveDrain(sink);
        }
      }, this.#archiveCoalesceMs);
    }
  }

  #scheduleArchiveDrain(
    sink: OperationalActivityArchiveSink,
  ): void {
    if (this.#archiveDrainScheduled) {
      return;
    }
    this.#archiveDrainScheduled = true;
    this.#archiveTail =
      this.#archiveTail.then(
        async () => {
          let persistenceFailed = false;
          try {
            let first = true;
            while (
              this.#archiveSink === sink &&
              this.#archivePending.length > 0 &&
              // BUG-R8-07b: after the first batch, keep draining only full
              // batches (or when a flush is waiting); a partial remainder
              // goes back to the coalescing timer instead of becoming a
              // tiny segment written back-to-back with the previous one.
              (first ||
                this.#archiveFlushRequests > 0 ||
                this.#archiveCoalesceMs === 0 ||
                this.#archivePending.length >=
                  OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE)
            ) {
              first = false;
              this.#boundArchivePending();
              const batch = Object.freeze(
                this.#archivePending.slice(
                  0,
                  OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE,
                ),
              );
              try {
                this.#archiveWriteInFlight = true;
                await sink(batch);
                this.#archivePending.splice(
                  0,
                  batch.length,
                );
                const lastSequence =
                  batch.at(-1)?.activitySequence ?? 0;
                this.#archiveDurableThroughActivitySequence =
                  Math.max(
                    this.#archiveDurableThroughActivitySequence,
                    lastSequence,
                  );
              } catch {
                this.#archivePersistenceFailures += 1;
                persistenceFailed = true;
                this.#boundArchivePending();
                break;
              } finally {
                this.#archiveWriteInFlight = false;
              }
            }
          } finally {
            this.#archiveDrainScheduled = false;
            if (
              !persistenceFailed &&
              this.#archiveSink === sink &&
              this.#archivePending.length > 0
            ) {
              if (
                this.#archiveCoalesceMs === 0 ||
                this.#archivePending.length >=
                  OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE
              ) {
                this.#scheduleArchiveDrain(sink);
              } else if (this.#archiveCoalesceTimer === null) {
                this.#archiveCoalesceTimer = setTimeout(() => {
                  this.#archiveCoalesceTimer = null;
                  if (this.#archiveSink === sink) {
                    this.#scheduleArchiveDrain(sink);
                  }
                }, this.#archiveCoalesceMs);
              }
            }
          }
        },
      );
  }

  #enqueuePersistence(
    logger: ForensicLogger,
    event: OperationalActivityEvent,
  ): void {
    this.#tail = this.#tail.then(
      async () => {
        if (this.#logger !== logger) {
          return;
        }
        try {
          await logger.record({
            category: event.category,
            eventType: event.eventType,
            occurredAt: event.occurredAt,
            severity: event.severity,
            message: event.message,
            data: Object.freeze({
              ...event.data,
              activitySequence:
                event.activitySequence,
            }),
          });
          this.#durableThroughActivitySequence =
            Math.max(
              this.#durableThroughActivitySequence,
              event.activitySequence,
            );
        } catch {
          this.#persistenceFailures += 1;
          if (this.#logger === logger) {
            this.#logger = null;
          }
        }
      },
    );
  }
}

const JOURNAL = new OperationalActivityJournal();

export function recordOperationalActivity(
  input: OperationalActivityInput,
): OperationalActivityEvent {
  return JOURNAL.record(input);
}

export function operationalActivitySnapshot(
  limit?: number,
): readonly OperationalActivityEvent[] {
  return limit === undefined
    ? JOURNAL.snapshot()
    : JOURNAL.snapshot(limit);
}

export function operationalActivitySanitizedSnapshot(
  limit?: number,
): readonly OperationalActivityEvent[] {
  return limit === undefined
    ? JOURNAL.sanitizedSnapshot()
    : JOURNAL.sanitizedSnapshot(
        limit,
      );
}

export function operationalActivityNdjson(
  limit?: number,
): string {
  return limit === undefined
    ? JOURNAL.ndjson()
    : JOURNAL.ndjson(limit);
}

export function operationalActivityStats():
  OperationalActivityStats {
  return JOURNAL.stats();
}

export function subscribeOperationalActivity(
  listener: OperationalActivityListener,
): () => void {
  return JOURNAL.subscribe(listener);
}

export async function attachOperationalActivityLogger(
  logger: ForensicLogger,
  options: OperationalActivityForensicAttachOptions = {},
): Promise<void> {
  await JOURNAL.attachForensicLogger(
    logger,
    options,
  );
}

export async function detachOperationalActivityLogger(
  logger: ForensicLogger,
): Promise<void> {
  await JOURNAL.detachForensicLogger(logger);
}

export async function flushOperationalActivity():
  Promise<void> {
  await JOURNAL.flush();
}

export async function attachOperationalActivityArchiveSink(
  sink: OperationalActivityArchiveSink,
): Promise<void> {
  await JOURNAL.attachArchiveSink(sink);
}

export async function detachOperationalActivityArchiveSink(
  sink?: OperationalActivityArchiveSink,
): Promise<void> {
  await JOURNAL.detachArchiveSink(sink);
}

export async function flushOperationalActivityArchive():
  Promise<void> {
  await JOURNAL.flushArchive();
}

