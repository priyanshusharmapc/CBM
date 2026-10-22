import { describe, expect, it } from "vitest";

import { runSelectedBlockedReason } from "../../src/ui/operational-manager.js";

const READY = {
  destroyed: false,
  running: false,
  attaching: false,
  archiveReady: true,
  resumablePending: false,
  recoveryPending: false,
  selectedCount: 2,
};

describe("DS-5 Run selected explains why it is disabled", () => {
  it("is allowed when an archive is attached and conversations are selected", () => {
    expect(runSelectedBlockedReason(READY)).toBeNull();
  });
  it("names the missing archive first", () => {
    expect(
      runSelectedBlockedReason({ ...READY, archiveReady: false, selectedCount: 0 }),
    ).toMatch(/Attach or create a local archive/u);
  });
  it("names an empty selection", () => {
    expect(runSelectedBlockedReason({ ...READY, selectedCount: 0 })).toMatch(
      /Select at least one conversation/u,
    );
  });
  it("names running, attaching, resume and recovery blockers", () => {
    expect(runSelectedBlockedReason({ ...READY, running: true })).toMatch(/in progress/u);
    expect(runSelectedBlockedReason({ ...READY, attaching: true })).toMatch(/Connecting/u);
    expect(runSelectedBlockedReason({ ...READY, resumablePending: true })).toMatch(/interrupted run/u);
    expect(runSelectedBlockedReason({ ...READY, recoveryPending: true })).toMatch(/Recovery/u);
  });
});

import { readFileSync } from "node:fs";

describe("DS-5 markup", () => {
  it("renders a visible reason slot described by the Run selected button", () => {
    const source = readFileSync(new URL("../../src/ui/operational-manager.ts", import.meta.url), "utf8");
    expect(source).toContain('aria-describedby="cbm-run-selected-reason"');
    expect(source).toContain("data-cbm-run-selected-reason");
    const entry = readFileSync(new URL("../../src/bootstrap/production-entrypoint.ts", import.meta.url), "utf8");
    expect(entry).toContain("runSelectedBlockedReason(");
    expect(entry).toContain("[data-cbm-run-selected-reason]");
  });
});
