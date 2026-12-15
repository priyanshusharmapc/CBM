import { describe, expect, it } from "vitest";

import {
  SCAN_SKIP_GUIDANCE,
  backupRunSkipGuidance,
  nextUnstartedSkipTarget,
  outputsBlockedReason,
} from "../../src/bootstrap/production-entrypoint.js";

describe("U5-C skip guidance", () => {
  it("tells a scan that Skip applies to backup runs", () => {
    expect(SCAN_SKIP_GUIDANCE).toContain("backup runs");
    expect(SCAN_SKIP_GUIDANCE).toContain("not to this scan");
    expect(SCAN_SKIP_GUIDANCE).not.toContain("has not started");
  });

  it("explains the next unstarted conversation and names it when the scope is known", () => {
    const unnamed = backupRunSkipGuidance({
      scopeKnown: false,
      targetLabel: null,
    });
    expect(unnamed).toContain("next unstarted conversation");
    expect(unnamed).toContain("not the one being saved now");
    expect(unnamed).toContain("run scope is known");

    const named = backupRunSkipGuidance({
      scopeKnown: true,
      targetLabel: "Fixture title (conv-2)",
    });
    expect(named).toContain("Next: Fixture title (conv-2).");
    expect(named).toContain("not the one being saved now");

    const none = backupRunSkipGuidance({
      scopeKnown: true,
      targetLabel: null,
    });
    expect(none).toContain("No later conversation is left");
  });

  it("selects the next unstarted id and leaves the in-flight conversation alone", () => {
    const control = {
      inFlightId: "b",
      orderedIds: ["a", "b", "c", "d"],
      settled: new Set(["a"]),
      skipped: new Set<string>(),
    };
    expect(nextUnstartedSkipTarget(control)).toBe("c");
    control.skipped.add("c");
    expect(nextUnstartedSkipTarget(control)).toBe("d");
    control.skipped.add("d");
    expect(nextUnstartedSkipTarget(control)).toBeNull();
    expect(
      nextUnstartedSkipTarget({
        inFlightId: null,
        orderedIds: [],
        settled: new Set(),
        skipped: new Set(),
      }),
    ).toBeNull();
  });
});

describe("Outputs disabled reason", () => {
  const idle = {
    destroyed: false,
    running: false,
    attaching: false,
    archiveReady: true,
    indexBlocked: false,
    resumablePending: false,
    recoveryPending: false,
  };

  it("uses Refresh outputs wording and does not reuse the derived-copies sentence", () => {
    const running = outputsBlockedReason({ ...idle, running: true });
    expect(running).toContain("Refresh outputs can run when the active operation finishes");
    expect(running).toContain("makes no ChatGPT request");
    expect(running).not.toContain("Derived copies");
    expect(outputsBlockedReason({ ...idle, archiveReady: false })).toContain(
      "Attach an archive before refreshing outputs",
    );
    expect(outputsBlockedReason({ ...idle, indexBlocked: true })).toContain(
      "healthy archive index",
    );
    expect(outputsBlockedReason({ ...idle, destroyed: true })).toBeNull();
    expect(outputsBlockedReason(idle)).toBeNull();
  });
});
