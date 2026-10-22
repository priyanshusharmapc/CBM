import { describe, expect, it, vi } from "vitest";
import { OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE, OperationalActivityJournal } from "../../../src/logging/operational-activity.js";

// BUG-R8-07: live run fresh:81 wrote 41,436 activity
// events as 6,393 segment files (median ~6 events each), because every
// await between events let the archive drain run with a tiny batch.
describe("BUG-R8-07 activity archive segments are coalesced", () => {
  it("events recorded across many async gaps are persisted in full batches, in order, with nothing lost", async () => {
    vi.useFakeTimers();
    try {
      const journal = new OperationalActivityJournal({ archiveCoalesceMs: 40 });
      const batches: number[][] = [];
      await journal.attachArchiveSink(async (events) => {
        batches.push(events.map((e) => e.activitySequence));
      });
      const total = 300;
      for (let i = 0; i < total; i += 1) {
        journal.record({ category: "filesystem", eventType: "filesystem.synthetic", occurredAt: "2026-10-14T00:00:00.000Z" });
        if (i % 3 === 2) {
          // Yield to async work without approaching the 40ms coalescing deadline.
          await vi.advanceTimersByTimeAsync(0);
        }
      }
      expect(batches.map((batch) => batch.length)).toEqual([
        OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE,
        OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE,
      ]);
      expect(batches.flat()).toEqual(Array.from({ length: 2 * OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE }, (_, i) => i + 1));
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(2 * OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE);
      const flush = journal.flush();
      await vi.advanceTimersByTimeAsync(0);
      await flush;
      expect(batches.flat()).toEqual(Array.from({ length: total }, (_, i) => i + 1));
      expect(batches.length).toBeLessThanOrEqual(Math.ceil(total / OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE) + 1);
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(total);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it("a full batch is written without waiting for the coalescing window", async () => {
    vi.useFakeTimers();
    try {
      const journal = new OperationalActivityJournal({ archiveCoalesceMs: 60_000 });
      const sizes: number[] = [];
      await journal.attachArchiveSink(async (events) => {
        sizes.push(events.length);
        await new Promise<void>((resolve) => setTimeout(resolve, 4));
      });
      for (let i = 0; i < OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE; i += 1) {
        journal.record({ category: "filesystem", eventType: "filesystem.synthetic", occurredAt: "2026-10-14T00:00:00.000Z" });
      }
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(4);
      expect(sizes).toEqual([OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE]);
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE);

      journal.record({ category: "filesystem", eventType: "filesystem.synthetic", occurredAt: "2026-10-14T00:00:00.000Z" });
      await vi.advanceTimersByTimeAsync(0);
      expect(sizes).toEqual([OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE]);
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE);

      const flush = journal.flushArchive();
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(4);
      await flush;
      expect(sizes).toEqual([OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE, 1]);
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE + 1);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});

describe("BUG-R8-07b live-shaped: a slow sink with a steady event stream", () => {
  it("does not write a small segment after every sink call while events keep arriving", async () => {
    vi.useFakeTimers();
    try {
      const coalesceMs = 30;
      const sinkLatencyMs = 4;
      const total = 600;
      const journal = new OperationalActivityJournal({ archiveCoalesceMs: coalesceMs });
      const sizes: number[] = [];
      const seqs: number[] = [];
      const partialRemainderSizesAtSinkCompletion: number[] = [];
      let produced = 0;
      let activeSinks = 0;

      await journal.attachArchiveSink(async (events) => {
        activeSinks += 1;
        sizes.push(events.length);
        seqs.push(...events.map((e) => e.activitySequence));
        try {
          await new Promise<void>((resolve) => setTimeout(resolve, sinkLatencyMs));
        } finally {
          activeSinks -= 1;
          const durableBeforeThisSink = journal.stats().archiveDurableThroughActivitySequence;
          const remainderAfterThisSink = produced - durableBeforeThisSink - events.length;
          if (remainderAfterThisSink > 0 && remainderAfterThisSink < OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE) {
            // A partial remainder must wait for the configured coalescing timer.
            partialRemainderSizesAtSinkCompletion.push(sizes.length);
          }
        }
      });

      const settleCompletedSinks = async (): Promise<void> => {
        let attempts = 0;
        while (activeSinks > 0 && attempts < 10) {
          const firstNewCheck = partialRemainderSizesAtSinkCompletion.length;
          await vi.advanceTimersByTimeAsync(sinkLatencyMs);
          await vi.advanceTimersByTimeAsync(0);
          for (let index = firstNewCheck; index < partialRemainderSizesAtSinkCompletion.length; index += 1) {
            expect(sizes.length).toBe(partialRemainderSizesAtSinkCompletion[index]);
          }
          attempts += 1;
        }
        expect(activeSinks).toBe(0);
      };

      for (let i = 0; i < total; i += 1) {
        produced = i + 1;
        journal.record({ category: "filesystem", eventType: "filesystem.file-exists-started", occurredAt: "2026-10-14T00:00:00.000Z" });
        if (i % 2 === 1) {
          const firstNewCheck = partialRemainderSizesAtSinkCompletion.length;
          await vi.advanceTimersByTimeAsync(1);
          await vi.advanceTimersByTimeAsync(0);
          for (let index = firstNewCheck; index < partialRemainderSizesAtSinkCompletion.length; index += 1) {
            expect(sizes.length).toBe(partialRemainderSizesAtSinkCompletion[index]);
          }
        }
      }

      await settleCompletedSinks();
      expect(partialRemainderSizesAtSinkCompletion.length).toBeGreaterThan(0);
      const durableBeforeCoalescingDeadline = journal.stats().archiveDurableThroughActivitySequence;
      const pendingBeforeCoalescingDeadline = total - durableBeforeCoalescingDeadline;
      expect(pendingBeforeCoalescingDeadline).toBeGreaterThan(0);
      expect(pendingBeforeCoalescingDeadline).toBeLessThan(OPERATIONAL_ACTIVITY_ARCHIVE_BATCH_SIZE);
      const sizesBeforeCoalescingDeadline = sizes.length;
      await vi.advanceTimersByTimeAsync(0);
      expect(sizes).toHaveLength(sizesBeforeCoalescingDeadline);
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(durableBeforeCoalescingDeadline);

      await vi.advanceTimersByTimeAsync(coalesceMs);
      await vi.advanceTimersByTimeAsync(0);
      expect(sizes).toHaveLength(sizesBeforeCoalescingDeadline + 1);
      await settleCompletedSinks();
      await vi.advanceTimersByTimeAsync(0);
      expect(seqs).toEqual(Array.from({ length: total }, (_, i) => i + 1));
      // 600 events must not become dozens of tiny segments; allow timer-boundary partials.
      expect(sizes.length).toBeLessThanOrEqual(12);
      expect(sizes.filter((n) => n < 16).length).toBeLessThanOrEqual(2);
      expect(journal.stats().archiveDurableThroughActivitySequence).toBe(total);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
