import { describe, expect, it } from "vitest";

import {
  createStatusAnnouncementPolicy,
  type StatusWrite,
} from "../../src/ui/status-announcer.js";

function harness() {
  let clock = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const said: string[] = [];
  const policy = createStatusAnnouncementPolicy({
    now: () => clock,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { at: clock + ms, fn });
      return id;
    },
    clearTimer: (handle) => {
      timers.delete(handle as number);
    },
    announce: (text) => {
      said.push(text);
    },
  });
  const advanceTo = (ms: number): void => {
    for (;;) {
      const due = [...timers.entries()]
        .filter(([, timer]) => timer.at <= ms)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (due === undefined) break;
      timers.delete(due[0]);
      clock = due[1].at;
      due[1].fn();
    }
    clock = ms;
  };
  const progress = (
    phase: string,
    count: number,
    rateLimited = false,
  ): StatusWrite => ({
    kind: "progress",
    text: phase + " " + String(count),
    phase,
    count,
    rateLimited,
  });
  return { policy, said, advanceTo, progress, timers };
}

describe("U5-A structured status announcements", () => {
  it("announces same-phase progress once, then at most once per 15 s when the count changes", () => {
    const { policy, said, advanceTo, progress } = harness();
    for (let second = 0; second < 10; second += 1) {
      advanceTo(second * 1000);
      policy.write(progress("Listing conversations", second));
    }
    expect(said).toHaveLength(1);
    advanceTo(16_000);
    policy.write(progress("Listing conversations", 12));
    expect(said).toHaveLength(2);
    expect(said[1]).toContain("12");
  });

  it("announces phase changes and rate-limit start/end once, never countdown changes", () => {
    const { policy, said, advanceTo, progress } = harness();
    policy.write(progress("Listing conversations", 5));
    advanceTo(1000);
    policy.write(progress("Listing Projects", 5));
    expect(said).toHaveLength(2);
    advanceTo(2000);
    policy.write(progress("Listing Projects", 5, true));
    expect(said).toHaveLength(3);
    for (let second = 3; second < 8; second += 1) {
      advanceTo(second * 1000);
      policy.write(progress("Listing Projects", 5, true));
    }
    expect(said).toHaveLength(3);
    advanceTo(9000);
    policy.write(progress("Listing Projects", 5, false));
    expect(said).toHaveLength(4);
  });

  it("announces events immediately and dedupes identical text for 2 s", () => {
    const { policy, said, advanceTo } = harness();
    policy.write({ kind: "event", text: "Scan finished" });
    expect(said).toEqual(["Scan finished"]);
    advanceTo(500);
    policy.write({ kind: "event", text: "Scan finished" });
    expect(said).toHaveLength(1);
    advanceTo(2500);
    policy.write({ kind: "event", text: "Scan finished" });
    expect(said).toHaveLength(2);
  });

  it("throttles a burst of distinct events and announces the latest after a quiet period", () => {
    const { policy, said, advanceTo } = harness();
    for (let index = 0; index < 6; index += 1) {
      advanceTo(index * 500);
      policy.write({ kind: "event", text: "Event " + String(index) });
    }
    expect(said.length).toBeLessThanOrEqual(2);
    advanceTo(2500 + 5000);
    expect(said).toHaveLength(3);
    expect(said[2]).toBe("Event 5");
  });

  it("resets progress and event state so the next run announces again", () => {
    const { policy, said, advanceTo, progress } = harness();
    policy.write(progress("Scanning", 0));
    policy.write({ kind: "event", text: "Done" });
    expect(said).toHaveLength(2);
    advanceTo(100);
    policy.reset();
    policy.write(progress("Scanning", 0));
    policy.write({ kind: "event", text: "Done" });
    expect(said).toHaveLength(4);
  });

  it("announces major phases directly and stops after dispose", () => {
    const { policy, said, timers, advanceTo } = harness();
    policy.announceMajor("Preparing backup");
    expect(said).toEqual(["Preparing backup"]);
    for (let index = 0; index < 4; index += 1) {
      advanceTo(index * 100);
      policy.write({ kind: "event", text: "E" + String(index) });
    }
    expect(timers.size).toBe(1);
    policy.dispose();
    expect(timers.size).toBe(0);
    policy.write({ kind: "event", text: "after" });
    expect(said).not.toContain("after");
  });
});
