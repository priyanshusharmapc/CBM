import { describe, expect, it } from "vitest";
import { sanitizeFilesystemSegment } from "../../../src/archive/path-planner.js";
import { localTimeLabel } from "../../../src/render/presentation.js";

describe("BUG-R9-25 Windows reserved device names", () => {
  it("prefixes every reserved form and leaves look-alikes alone", () => {
    const cases: [string, string][] = [
      ["CON", "_CON"], ["con.txt", "_con.txt"], ["COM\u00b9", "_COM\u00b9"], ["lpt\u00b3.md", "_lpt\u00b3.md"],
      ["CONIN$", "_CONIN$"], ["conout$.log", "_conout$.log"], ["CON .txt", "_CON .txt"], ["nul ", "_nul"],
      ["COM0", "COM0"], ["CONSOLE", "CONSOLE"], ["con-notes", "con-notes"], ["COM10", "COM10"],
    ];
    expect(cases.map(([v]) => sanitizeFilesystemSegment(v))).toEqual(cases.map(([, e]) => e));
  });
});

describe("Round 9 hunt: local time across DST transitions", () => {
  it("uses the offset in force at each instant (no fix needed; regression guard)", () => {
    expect([
      localTimeLabel("2026-03-08T06:59:59Z", "America/New_York"),
      localTimeLabel("2026-03-08T07:00:00Z", "America/New_York"),
      localTimeLabel("2026-11-01T05:30:00Z", "America/New_York"),
      localTimeLabel("2026-11-01T06:30:00Z", "America/New_York"),
      localTimeLabel("2026-01-01T00:00:00Z", "Asia/Kathmandu"),
      localTimeLabel("not a date", "UTC"),
      localTimeLabel("2026-01-01T00:00:00Z", "Not/AZone"),
    ]).toEqual([
      "2026-03-08 01:59:59 America/New_York (UTC-05:00)",
      "2026-03-08 03:00:00 America/New_York (UTC-04:00)",
      "2026-11-01 01:30:00 America/New_York (UTC-04:00)",
      "2026-11-01 01:30:00 America/New_York (UTC-05:00)",
      "2026-01-01 05:45:00 Asia/Kathmandu (UTC+05:45)",
      null,
      null,
    ]);
  });

  it("labels pre-1900 local-mean-time instants instead of rounding them to minutes", () => {
    expect(
      localTimeLabel(
        "1850-01-01T00:00:00Z",
        "Asia/Calcutta",
      ),
    ).toContain("Asia/Calcutta (LMT)");
  });
});
