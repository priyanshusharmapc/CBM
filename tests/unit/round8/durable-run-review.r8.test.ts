import { describe, expect, it } from "vitest";
import { projectDurableRunReview } from "../../../src/application/durable-run-review.js";

const report = (o: Record<string, unknown> = {}) => ({
  authority: "T030", runId: "run-fake", mode: "full-export", headline: "partial", relativePath: "_logs/run-fake/execution-report.json",
  scope: { conversationIds: ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"] },
  accounting: { newCount: 2, changedCount: 2, repairCount: 1, acceptedIncrementCount: 1, unchangedCount: 1, rejectedCount: 1 },
  terminalPartition: { objects: [
    { kind: "conversation", terminalClass: "unavailable" }, { kind: "conversation", terminalClass: "skipped_by_user" },
    { kind: "conversation", terminalClass: "failed" }, { kind: "attachment", terminalClass: "failed" }, { kind: "conversation", terminalClass: "committed" },
  ] },
  blockingReasons: ["one failed"], ...o,
});
const exp = { runId: "run-fake", mode: "full-export" } as const;
describe("R8 durable-run-review (verified output)", () => {
  it("projects exact accounting (attachments ignored, new+changed = committed)", () => {
    expect(projectDurableRunReview(report(), exp)).toEqual({
      runId: "run-fake", mode: "full-export", headline: "partial", artifactPath: "_logs/run-fake/execution-report.json",
      conversationIds: ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"], blockingReasons: ["one failed"],
      summary: { selected: 9, engineResults: 8, engineFailures: 1, committed: 4, unchanged: 1, rejected: 1, unavailable: 1, skipped: 1, failed: 1 },
    });
  });
  it("accepts terminal count exactly equal to selected, rejects one more", () => {
    expect(projectDurableRunReview(report({ scope: { conversationIds: ["a", "b", "c", "d", "e", "f", "g", "h", "i"].slice(0, 9) } }), exp).summary.selected).toBe(9);
    expect(() => projectDurableRunReview(report({ scope: { conversationIds: ["a", "b", "c", "d", "e", "f", "g", "h"] } }), exp)).toThrow("execution report terminal accounting exceeds selected conversations");
  });
  it.each([
    [{ authority: "T029" }, "execution report authority must be T030"],
    [{ runId: "other" }, "execution report runId does not match the durable run"],
    [{ mode: "incremental-sync" }, "execution report mode does not match the durable run"],
    [{ headline: "done" }, "execution report headline is unsupported"],
    [{ relativePath: " " }, "execution report relativePath must be a non-empty string"],
    [{ scope: [] }, "execution report scope must be an object"],
    [{ terminalPartition: { objects: {} } }, "execution report terminalPartition.objects must be an array"],
    [{ accounting: { newCount: 0, changedCount: 1, repairCount: 1, acceptedIncrementCount: 1, unchangedCount: 0, rejectedCount: 0 } }, "execution report changed subcategories exceed changedCount"],
    [{ accounting: { newCount: -1, changedCount: 0, repairCount: 0, acceptedIncrementCount: 0, unchangedCount: 0, rejectedCount: 0 } }, "newCount must be a non-negative safe integer"],
    [{ blockingReasons: ["ok", ""] }, "execution report blockingReasons[1] must be a non-empty string"],
  ])("rejects %j", (o, msg) => { expect(() => projectDurableRunReview(report(o), exp)).toThrow(msg); });
  it("rejects a non-object report", () => { expect(() => projectDurableRunReview(null, exp)).toThrow("execution report must be an object"); });
});
