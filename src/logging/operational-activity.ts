import type {
  ForensicEventCategory,
  ForensicEventSeverity,
  ForensicJsonObject,
  ForensicLogger,
} from "./forensic-logger.js";

export const OPERATIONAL_ACTIVITY_VERSION =
  "operational-activity-1" as const;

export const MAX_OPERATIONAL_ACTIVITY_EVENTS = 20_000;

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
}

export type OperationalActivityListener = (
  event: OperationalActivityEvent,
  stats: OperationalActivityStats,
) => void;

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

  ndjson(
    limit = MAX_OPERATIONAL_ACTIVITY_EVENTS,
  ): string {
    return (
      this.snapshot(limit)
        .map((event) => JSON.stringify(event))
        .join("\n") +
      (this.#events.length === 0 ? "" : "\n")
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
      this.#events.splice(
        0,
        this.#events.length -
          MAX_OPERATIONAL_ACTIVITY_EVENTS,
      );
    }
    this.#notify(event);
    if (this.#logger !== null) {
      this.#enqueuePersistence(
        this.#logger,
        event,
      );
    }
    return event;
  }

  async attachForensicLogger(
    logger: ForensicLogger,
  ): Promise<void> {
    if (
      this.#logger !== null &&
      this.#logger !== logger
    ) {
      await this.detachForensicLogger(
        this.#logger,
      );
    }
    this.#logger = logger;
    const backlog = this.#events.filter(
      (event) =>
        event.activitySequence >
        this.#durableThroughActivitySequence,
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

  async flush(): Promise<void> {
    await this.#tail;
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
): Promise<void> {
  await JOURNAL.attachForensicLogger(logger);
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
