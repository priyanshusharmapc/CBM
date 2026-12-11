import { describe, expect, it } from "vitest";

import {
  dashboardOperationKind,
  presentDashboardGuidance,
  type DashboardOperationKind,
} from "../../src/bootstrap/production-entrypoint.js";
import { terminalRunProgress } from "../../src/ui/operational-state.js";
import type { OperationalManagerController } from "../../src/ui/operational-manager.js";

interface FakeNode {
  textContent: string;
  hidden: boolean;
}

function fakeManager(): {
  manager: OperationalManagerController;
  slots: Map<string, FakeNode>;
} {
  const slots = new Map<string, FakeNode>();
  for (const key of [
    "[data-cbm-hero-title]",
    "[data-cbm-hero-text]",
    '[data-cbm-mode-reason="full-export"]',
    '[data-cbm-mode-reason="incremental-sync"]',
    '[data-cbm-mode-reason="current-thread"]',
    '[data-cbm-mode-reason="recovery"]',
  ]) {
    slots.set(key, { textContent: "", hidden: true });
  }
  const shadowRoot = {
    querySelector: (selector: string) => slots.get(selector) ?? null,
    querySelectorAll: () => [],
  };
  return {
    manager: { host: { shadowRoot } } as unknown as OperationalManagerController,
    slots,
  };
}

function present(
  overrides: Partial<{
    archiveReady: boolean;
    attaching: boolean;
    operation: DashboardOperationKind;
    scannedCount: number | null;
    selectedCount: number;
    indexBlocked: boolean;
    attentionText: string | null;
  }>,
): Map<string, FakeNode> {
  const { manager, slots } = fakeManager();
  presentDashboardGuidance(manager, {
    destroyed: false,
    archiveReady: true,
    attaching: false,
    operation: null,
    resumablePending: false,
    recoveryPending: false,
    scannedCount: null,
    selectedCount: 0,
    ...overrides,
  });
  return slots;
}

const MODES = ["full-export", "incremental-sync", "current-thread", "recovery"];

describe("failed run progress", () => {
  it("does not present a fully processed failed run as 100 percent complete", () => {
    expect(terminalRunProgress("failed", 3, 3)).toEqual({ percent: 99, label: "Failed" });
    expect(terminalRunProgress("complete", 3, 3)).toEqual({ percent: 100, label: "100%" });
    expect(terminalRunProgress("cancelled", 0, 0)).toEqual({ percent: 100, label: "100%" });
  });
});

describe("Dashboard guidance by operation kind", () => {
  it("names a scan without backup wording", () => {
    const slots = present({ operation: "scan", archiveReady: false });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("Scanning ChatGPT");
    for (const mode of MODES) {
      const slot = slots.get('[data-cbm-mode-reason="' + mode + '"]')!;
      expect(slot.hidden).toBe(false);
      expect(slot.textContent).toBe("A scan is in progress. Use Stop scan in the bar above.");
    }
    const all = [...slots.values()].map((slot) => slot.textContent).join(" ");
    expect(all).not.toMatch(/backup run|Pause/);
  });

  it("names local output updates without Pause, Stop or a backup run", () => {
    const slots = present({ operation: "local-outputs" });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("Updating local outputs");
    for (const mode of MODES) {
      const slot = slots.get('[data-cbm-mode-reason="' + mode + '"]')!;
      expect(slot.hidden).toBe(false);
      expect(slot.textContent).toContain("unlock when they finish");
    }
    const all = [...slots.values()].map((slot) => slot.textContent).join(" ");
    expect(all).not.toMatch(/backup run|Pause|Stop/);
  });

  it("keeps the backup run wording for a run", () => {
    const slots = present({ operation: "run" });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("A backup is in progress");
    expect(slots.get('[data-cbm-mode-reason="full-export"]')?.textContent).toBe(
      "A backup run is in progress. Use Pause or Stop in the bar above.",
    );
  });

  it("says a claimed run has not started while it waits for its lease", () => {
    const slots = present({ operation: "run-pending" });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("Waiting for the archive run lease");
    const all = [...slots.values()].map((slot) => slot.textContent).join(" ");
    expect(all).toContain("has not started yet");
    expect(all).not.toMatch(/in progress|Pause/);
  });

  it("points the hero at Results after a failed run instead of the idle scan prompt", () => {
    const slots = present({
      attentionText: "The last backup needs attention. Open Results for the outcome and Problems for what to do next.",
      scannedCount: 14,
    });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("The last backup needs attention");
    expect(slots.get("[data-cbm-hero-text]")?.textContent).toContain("Open Results");
    expect(slots.get("[data-cbm-hero-text]")?.textContent).not.toContain("Next: scan");
  });

  it("names Choose archive in the invalid-index hero, and Attach on the mode cards", () => {
    const slots = present({ indexBlocked: true });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("Archive index needs attention");
    expect(slots.get("[data-cbm-hero-text]")?.textContent).toContain("Choose archive to rebuild it");
    expect(slots.get('[data-cbm-mode-reason="full-export"]')?.textContent).toContain("Rebuild it with Attach");
  });

  it("describes Recovery preparation as local and not stoppable, never as a backup in progress", () => {
    const slots = present({ operation: "recovery-preparation" });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("Recovery preparation is underway");
    const all = [...slots.values()].map((slot) => slot.textContent).join(" ");
    expect(all).toContain("local files only");
    expect(all).not.toMatch(/backup run is in progress|in the bar above|A backup is in progress/);
  });

  it("uses the no-archive and attaching copy", () => {
    expect(present({ archiveReady: false }).get("[data-cbm-hero-text]")?.textContent).toBe(
      "Next: choose the local archive folder. Backup modes unlock after it is attached. You can scan ChatGPT now to preview conversations.",
    );
    expect(
      present({ archiveReady: false, scannedCount: 14 }).get("[data-cbm-hero-text]")?.textContent,
    ).toBe("14 conversations found. Choose the local archive folder to back them up.");
    expect(
      present({ archiveReady: false, attaching: true }).get("[data-cbm-hero-text]")?.textContent,
    ).toBe("Attaching the archive. Backup modes unlock when it is ready.");
  });
});

describe("dashboardOperationKind", () => {
  it("maps the running flag and active-operation attribute", () => {
    expect(dashboardOperationKind(false, "scan")).toBeNull();
    expect(dashboardOperationKind(false, undefined)).toBeNull();
    expect(dashboardOperationKind(true, "scan")).toBe("scan");
    expect(dashboardOperationKind(true, "run")).toBe("run");
    expect(dashboardOperationKind(true, undefined)).toBe("local-outputs");
    expect(dashboardOperationKind(true, "run", "lease-wait")).toBe("run-pending");
    expect(dashboardOperationKind(true, "run", "recovery-preparation")).toBe("recovery-preparation");
    expect(dashboardOperationKind(true, "scan", "lease-wait")).toBe("scan");
  });
});

describe("B4: a settled scan that found 0 conversations", () => {
  it("never offers advice the user cannot follow, with or without an archive", () => {
    const withArchive = present({ scannedCount: 0 });
    const text = withArchive.get("[data-cbm-hero-text]")?.textContent ?? "";
    expect(text).toBe("The scan found no conversations. Check Settings \u2014 Scan scopes, then scan again.");
    expect(text).not.toMatch(/Select some|everything below/);
    const noArchive = present({ archiveReady: false, scannedCount: 0 });
    const noArchiveText = noArchive.get("[data-cbm-hero-text]")?.textContent ?? "";
    expect(noArchiveText).toBe("The scan found no conversations. Choose the local archive folder first, or check Settings \u2014 Scan scopes.");
    expect(noArchiveText).not.toMatch(/Select some|everything below|back them up/);
  });
});

describe("Bug 2: the attached archive's disk index is blocked", () => {
  it("explains every disabled mode and points to Attach", () => {
    const slots = present({ indexBlocked: true });
    expect(slots.get("[data-cbm-hero-title]")?.textContent).toBe("Archive index needs attention");
    for (const mode of MODES) {
      const slot = slots.get('[data-cbm-mode-reason="' + mode + '"]')!;
      expect(slot.hidden).toBe(false);
      expect(slot.textContent).toMatch(/index on disk is missing or invalid/);
    }
  });
  it("does not override a running operation's wording", () => {
    const slots = present({ indexBlocked: true, operation: "scan" });
    expect(slots.get('[data-cbm-mode-reason="full-export"]')?.textContent).toBe("A scan is in progress. Use Stop scan in the bar above.");
  });
});