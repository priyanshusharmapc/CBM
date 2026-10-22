// BUG-R9-06: activity segments fold routine filesystem tracing into one
// compact line per operation, keep everything else verbatim.
import { describe, expect, it } from "vitest";
import { activitySegmentNdjson } from "../../../src/logging/activity-segment-compaction.js";
import type { OperationalActivityEvent } from "../../../src/logging/operational-activity.js";

const event = (
  activitySequence: number,
  eventType: string,
  ms: number,
  data: Record<string, unknown>,
  severity: OperationalActivityEvent["severity"] = "debug",
  category = "filesystem",
): OperationalActivityEvent => ({
  activitySequence,
  category,
  eventType,
  occurredAt: new Date(Date.UTC(2026, 9, 17, 0, 0, 0, ms)).toISOString(),
  severity,
  message: "Archive filesystem operation.",
  data,
} as OperationalActivityEvent);

describe("BUG-R9-06 compact activity segments", () => {
  it("has the exact compact output", () => {
    const events = [
      event(1, "filesystem.file-exists-started", 0, { relativePath: "a.json" }),
      event(2, "filesystem.write-started", 1, { relativePath: "b.json" }),
      event(3, "filesystem.file-exists-complete", 4, { relativePath: "a.json", exists: true }),
      event(4, "index.worker-request-succeeded", 5, { op: "x" }, "info", "index"),
      event(5, "filesystem.read-started", 6, { relativePath: "c.json" }),
      event(6, "filesystem.read-failed", 7, { relativePath: "c.json", errorName: "NotReadableError" }, "error"),
      event(7, "filesystem.write-complete", 9, { relativePath: "b.json", bytesWritten: 3 }),
    ];
    expect(activitySegmentNdjson(events)).toBe([
      '{"s":3,"t":"2026-10-17T00:00:00.004Z","fs":"file-exists","p":"a.json","d":{"exists":true},"ss":1,"ms":4}',
      '{"activitySequence":4,"category":"index","eventType":"index.worker-request-succeeded","occurredAt":"2026-10-17T00:00:00.005Z","severity":"info","message":"Archive filesystem operation.","data":{"op":"x"}}',
      '{"s":5,"t":"2026-10-17T00:00:00.006Z","fs":"read-started","p":"c.json"}',
      '{"activitySequence":6,"category":"filesystem","eventType":"filesystem.read-failed","occurredAt":"2026-10-17T00:00:00.007Z","severity":"error","message":"Archive filesystem operation.","data":{"relativePath":"c.json","errorName":"NotReadableError"}}',
      '{"s":7,"t":"2026-10-17T00:00:00.009Z","fs":"write","p":"b.json","d":{"bytesWritten":3},"ss":2,"ms":8}',
      "",
    ].join("\n"));
  });

  it("pairs repeated operations on one path in order", () => {
    const events = [
      event(1, "filesystem.file-exists-started", 0, { relativePath: "a" }),
      event(2, "filesystem.file-exists-complete", 1, { relativePath: "a", exists: false }),
      event(3, "filesystem.file-exists-started", 2, { relativePath: "a" }),
      event(4, "filesystem.file-exists-complete", 5, { relativePath: "a", exists: true }),
    ];
    expect(activitySegmentNdjson(events).trim().split("\n").map((line) => JSON.parse(line) as { s: number; ss: number; ms: number }).map((line) => [line.s, line.ss, line.ms]))
      .toEqual([[2, 1, 1], [4, 3, 3]]);
  });
});
