/**
 * BUG-R9-06: archive activity segments are written compactly.
 *
 * Live P3 evidence: `_logs/_activity` was 76% of the archive, and 95% of it
 * was routine `filesystem.*` debug tracing (each operation as a `-started` and
 * a `-complete` event, each repeating the same message). Coverage is kept —
 * every operation still has one line with its path, result and sequence — but
 * a successful debug `-started` event whose matching `-complete` (same
 * operation and path) is in the same segment is folded into that line, and
 * the line uses short keys (see ACTIVITY_SEGMENT_STORAGE_NOTE). Unmatched `-started` events (a hang or a failure) and every
 * non-debug or non-filesystem event are written unchanged.
 */
import type { OperationalActivityEvent } from "./operational-activity.js";

export const ACTIVITY_SEGMENT_SCHEMA_VERSION = 2;

export const ACTIVITY_SEGMENT_STORAGE_NOTE =
  "privacy-scrubbed ordered NDJSON batches under segments/; filenames encode inclusive first-last activity sequence; " +
  "schema 2: a successful debug filesystem operation is one compact line " +
  '{"s":activitySequence,"t":occurredAt,"fs":operation,"p":relativePath,"d":data,"ss":startedSequence,"ms":durationMs}; ' +
  "its paired -started event is folded in; every other event is a full JSON event line";

const STARTED = "-started";
const COMPLETE = "-complete";

function relativePathOf(event: OperationalActivityEvent): string | null {
  const data = event.data as Readonly<Record<string, unknown>> | null;
  const value = data?.relativePath;
  return typeof value === "string" ? value : null;
}

function foldable(event: OperationalActivityEvent): boolean {
  return event.category === "filesystem" && event.severity === "debug";
}

export function compactActivitySegment(
  events: readonly OperationalActivityEvent[],
): readonly Record<string, unknown>[] {
  // Pair each foldable -started with the first later -complete of the same
  // operation and path.
  const startedFor = new Map<number, OperationalActivityEvent>();
  const open = new Map<string, OperationalActivityEvent[]>();
  for (const event of events) {
    if (!foldable(event)) {
      continue;
    }
    const path = relativePathOf(event);
    if (path === null) {
      continue;
    }
    if (event.eventType.endsWith(STARTED)) {
      const key = `${event.eventType.slice(0, -STARTED.length)}\u0000${path}`;
      const queue = open.get(key);
      if (queue === undefined) {
        open.set(key, [event]);
      } else {
        queue.push(event);
      }
    } else if (event.eventType.endsWith(COMPLETE)) {
      const key = `${event.eventType.slice(0, -COMPLETE.length)}\u0000${path}`;
      const started = open.get(key)?.shift();
      if (started !== undefined) {
        startedFor.set(event.activitySequence, started);
      }
    }
  }
  const folded = new Set<number>(
    [...startedFor.values()].map((event) => event.activitySequence),
  );
  const lines: Record<string, unknown>[] = [];
  for (const event of events) {
    if (folded.has(event.activitySequence)) {
      continue;
    }
    const started = startedFor.get(event.activitySequence);
    if (!foldable(event)) {
      lines.push({ ...event });
      continue;
    }
    // Compact line: s=activitySequence, t=occurredAt, fs=operation (event
    // type without "filesystem." and "-complete"), p=relativePath,
    // d=remaining data, ss=startedSequence, ms=duration in milliseconds.
    const data = { ...((event.data ?? {}) as Record<string, unknown>) };
    const path = data.relativePath;
    delete data.relativePath;
    const line: Record<string, unknown> = {
      s: event.activitySequence,
      t: event.occurredAt,
      fs: event.eventType.replace(/^filesystem\./u, "").replace(/-complete$/u, ""),
      ...(typeof path === "string" ? { p: path } : {}),
      ...(Object.keys(data).length === 0 ? {} : { d: data }),
      ...(started === undefined
        ? {}
        : {
            ss: started.activitySequence,
            ms: Math.max(
              0,
              Date.parse(event.occurredAt) - Date.parse(started.occurredAt),
            ),
          }),
    };
    lines.push(line);
  }
  return lines;
}

export function activitySegmentNdjson(
  events: readonly OperationalActivityEvent[],
): string {
  return `${compactActivitySegment(events).map((line) => JSON.stringify(line)).join("\n")}\n`;
}
