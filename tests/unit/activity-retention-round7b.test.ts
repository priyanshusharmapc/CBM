import { describe, expect, it } from "vitest";
import {
  MAX_OPERATIONAL_ACTIVITY_EVENTS,
  OperationalActivityJournal,
} from "../../src/logging/operational-activity.js";
import {
  LIVE_LOG_FILTER_VOCABULARY,
  liveLogFilterKeys,
} from "../../src/ui/operational-manager.js";

describe("round 7b activity retention and filters", () => {
  it("evicts debug noise before warn/info evidence", () => {
    const journal = new OperationalActivityJournal();
    journal.record({ category: "api", eventType: "retry.network-recovery-round-granted", severity: "warn" });
    journal.record({ category: "api", eventType: "retry.late-round-connectivity-check", severity: "info" });
    for (let i = 0; i < MAX_OPERATIONAL_ACTIVITY_EVENTS + 50; i += 1) {
      journal.record({ category: "filesystem", eventType: "filesystem.trace", severity: "debug" });
    }
    const events = journal.snapshot();
    expect(events.length).toBe(MAX_OPERATIONAL_ACTIVITY_EVENTS);
    expect(events.some((e) => e.eventType === "retry.network-recovery-round-granted")).toBe(true);
    expect(events.some((e) => e.eventType === "retry.late-round-connectivity-check")).toBe(true);
  });

  it("maps api retry events into the live-filter vocabulary", () => {
    const keys = liveLogFilterKeys({ category: "api", eventType: "retry.late-round-connectivity-check" });
    expect(keys).toContain("retry");
    expect(keys).toContain("acquisition");
    expect(LIVE_LOG_FILTER_VOCABULARY.length).toBe(13);
  });
});
