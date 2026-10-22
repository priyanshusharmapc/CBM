import { describe, expect, it } from "vitest";

import {
  projectDurableRunReview,
} from "../../src/application/durable-run-review.js";

describe("durable run Review projection", () => {
  it("reconstructs clean completion accounting from a persisted T030 report", () => {
    const projection =
      projectDurableRunReview(
        {
          authority: "T030",
          runId: "run-clean",
          mode: "incremental-sync",
          headline: "clean-complete",
          relativePath:
            "_logs/run-clean/execution-report.json",
          scope: {
            conversationIds: [
              "conversation-1",
            ],
          },
          accounting: {
            newCount: 1,
            changedCount: 0,
            unchangedCount: 0,
            repairCount: 0,
            rejectedCount: 0,
            acceptedIncrementCount: 0,
          },
          blockingReasons: [],
          terminalPartition: {
            objects: [
              {
                kind: "conversation",
                terminalClass: "complete",
              },
            ],
          },
        },
        {
          runId: "run-clean",
          mode: "incremental-sync",
        },
      );

    expect(projection).toMatchObject({
      headline: "clean-complete",
      artifactPath:
        "_logs/run-clean/execution-report.json",
      summary: {
        selected: 1,
        committed: 1,
        unchanged: 0,
        rejected: 0,
        unavailable: 0,
        failed: 0,
      },
    });
  });

  it("reconstructs unavailable failure accounting without inventing run_items evidence", () => {
    const projection =
      projectDurableRunReview(
        {
          authority: "T030",
          runId: "run-unavailable",
          mode: "incremental-sync",
          headline: "failed",
          relativePath:
            "_logs/run-unavailable/execution-report.json",
          scope: {
            conversationIds: [
              "conversation-unavailable",
            ],
          },
          accounting: {
            newCount: 0,
            changedCount: 0,
            unchangedCount: 0,
            repairCount: 0,
            rejectedCount: 0,
            acceptedIncrementCount: 0,
          },
          blockingReasons: [
            "missing-content",
            "unresolved-problem",
          ],
          terminalPartition: {
            objects: [
              {
                kind: "conversation",
                terminalClass: "unavailable",
              },
              {
                kind: "required-output",
                terminalClass: "failed",
              },
            ],
          },
        },
        {
          runId: "run-unavailable",
          mode: "incremental-sync",
        },
      );

    expect(projection).toMatchObject({
      headline: "failed",
      blockingReasons: [
        "missing-content",
        "unresolved-problem",
      ],
      summary: {
        selected: 1,
        committed: 0,
        unavailable: 1,
        failed: 0,
      },
    });
  });

  it("reconstructs user-skipped terminal accounting after reconnect", () => {
    const projection =
      projectDurableRunReview(
        {
          authority: "T030",
          runId: "run-skipped",
          mode: "incremental-sync",
          headline: "partial",
          relativePath:
            "_logs/run-skipped/execution-report.json",
          scope: {
            conversationIds: [
              "conversation-complete",
              "conversation-skipped",
            ],
          },
          accounting: {
            newCount: 1,
            changedCount: 0,
            unchangedCount: 0,
            repairCount: 0,
            rejectedCount: 0,
            acceptedIncrementCount: 0,
          },
          blockingReasons: [],
          terminalPartition: {
            objects: [
              {
                kind: "conversation",
                terminalClass: "complete",
              },
              {
                kind: "conversation",
                terminalClass: "skipped_by_user",
              },
            ],
          },
        },
        {
          runId: "run-skipped",
          mode: "incremental-sync",
        },
      );

    expect(projection.summary).toMatchObject({
      selected: 2,
      committed: 1,
      skipped: 1,
      failed: 0,
    });
  });

  it("does not double-count changed repair/increment subcategories during reconnect", () => {
    for (const accounting of [
      {
        newCount: 0,
        changedCount: 1,
        unchangedCount: 0,
        repairCount: 1,
        rejectedCount: 0,
        acceptedIncrementCount: 0,
      },
      {
        newCount: 0,
        changedCount: 1,
        unchangedCount: 0,
        repairCount: 0,
        rejectedCount: 0,
        acceptedIncrementCount: 1,
      },
    ]) {
      const projection = projectDurableRunReview(
        {
          authority: "T030",
          runId: "run-changed",
          mode: "incremental-sync",
          headline: "clean-complete",
          relativePath:
            "_logs/run-changed/execution-report.json",
          scope: {
            conversationIds: ["conversation-1"],
          },
          accounting,
          blockingReasons: [],
          terminalPartition: {
            objects: [
              {
                kind: "conversation",
                terminalClass: "complete",
              },
            ],
          },
        },
        {
          runId: "run-changed",
          mode: "incremental-sync",
        },
      );

      expect(projection.summary).toMatchObject({
        selected: 1,
        committed: 1,
        failed: 0,
      });
    }
  });

  it("rejects a report that does not belong to the durable run", () => {
    expect(() =>
      projectDurableRunReview(
        {
          authority: "T030",
          runId: "run-other",
          mode: "incremental-sync",
          headline: "failed",
          relativePath:
            "_logs/run-other/execution-report.json",
          scope: { conversationIds: [] },
          accounting: {
            newCount: 0,
            changedCount: 0,
            unchangedCount: 0,
            repairCount: 0,
            rejectedCount: 0,
            acceptedIncrementCount: 0,
          },
          blockingReasons: [],
          terminalPartition: {
            objects: [],
          },
        },
        {
          runId: "run-expected",
          mode: "incremental-sync",
        },
      ),
    ).toThrow(/runId does not match/);
  });
});
