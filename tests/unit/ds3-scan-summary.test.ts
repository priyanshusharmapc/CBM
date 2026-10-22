import { describe, expect, it } from "vitest";

import {
  activityEventDetail,
  formatScanScopeSummary,
} from "../../src/ui/operational-manager.js";

describe("DS-3 scan scope summary and WARN visibility", () => {
  it("shows per-scope counts after a signed-in scan", () => {
    const text = formatScanScopeSummary({
      conversations: 9,
      general: 6,
      projects: 1,
      projectConversations: 2,
      starred: 1,
      archived: 0,
      dateUnavailable: 0,
    });
    expect(text).toContain("found 9 conversation(s)");
    expect(text).toContain("General 6");
    expect(text).toContain("Projects 1 (2 conversation(s))");
    expect(text).toContain("Starred 1");
    expect(text).toContain("Archived 0");
    expect(text).not.toContain("no usable provider date");
  });

  it("names missing date metadata when present", () => {
    const text = formatScanScopeSummary({
      conversations: 6, general: 6, projects: 0, projectConversations: 0,
      starred: 0, archived: 0, dateUnavailable: 6,
    });
    expect(text).toContain("6 conversation(s) have no usable provider date");
  });

  it("always shows the reason for WARN and ERROR activity events", () => {
    expect(activityEventDetail("warn", "why", false)).toBe(" · why");
    expect(activityEventDetail("error", "boom", false)).toBe(" · boom");
    expect(activityEventDetail("info", "detail", false)).toBe("");
    expect(activityEventDetail("info", "detail", true)).toBe(" · detail");
    expect(activityEventDetail("warn", null, false)).toBe("");
  });
});
