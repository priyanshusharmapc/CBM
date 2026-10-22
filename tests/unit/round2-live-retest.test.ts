import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  SIDEBAR_FOOTER_RESERVE_PX,
  computeLauncherClusterBox,
  nextMenuItemIndex,
  runSelectedBlockedReason,
} from "../../src/ui/operational-manager.js";
import {
  formatInventoryScopeCounts,
  inventoryScopeCounts,
} from "../../src/ui/selection-import.js";

const intersects = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// Live retest geometry (screen px / DPR 1.5 → CSS px), 1280x800 CSS viewport:
// account row x 4-169, y ~705-737; avatar x 9-25, y 713-729.
const viewport = { width: 1280, height: 737 };
const sidebar = { left: 0, top: 0, right: 172, bottom: 737, width: 172, height: 737 };
const accountRow = { left: 4, top: 705, right: 169, bottom: 737, width: 165, height: 32 };
const avatar = { left: 9, top: 713, right: 25, bottom: 729, width: 16, height: 16 };
const QUICK_MENU_HEIGHT = 255 / 1.5;

describe("UI-3 round 2: launcher clears an unrecognised account row", () => {
  it("reserves the sidebar footer even when no account markup was detected", () => {
    const box = computeLauncherClusterBox(viewport, sidebar, null);
    const rect = { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height };
    expect(intersects(rect, accountRow)).toBe(false);
    expect(intersects(rect, avatar)).toBe(false);
    expect(rect.bottom).toBeLessThanOrEqual(sidebar.bottom - SIDEBAR_FOOTER_RESERVE_PX);
  });

  it("keeps the quick-action menu (grows upward from the launcher) clear of the row", () => {
    const box = computeLauncherClusterBox(viewport, sidebar, null);
    const clusterBottom = box.top + box.height;
    const menuTop = clusterBottom - box.height - 5 - QUICK_MENU_HEIGHT;
    expect(clusterBottom).toBeLessThan(accountRow.top);
    expect(menuTop).toBeGreaterThanOrEqual(0);
  });

  it("fixed fallback (no sidebar resolved) also reserves the bottom-left account area", () => {
    const box = computeLauncherClusterBox(viewport, null, null);
    const rect = { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height };
    expect(intersects(rect, accountRow)).toBe(false);
  });

  it("uses markup-independent hit-testing and recomputes on sidebar resize", () => {
    const source = readFileSync(new URL("../../src/ui/operational-manager.ts", import.meta.url), "utf8");
    expect(source).toContain("documentValue.elementsFromPoint(x, y)");
    expect(source).toContain("sidebarResizeObserver.observe(observedSidebar)");
  });
});

describe("UI-4 round 2: launcher menu keyboard pattern", () => {
  it("moves focus through items with arrows, Home and End, wrapping", () => {
    expect(nextMenuItemIndex(-1, 5, "ArrowDown")).toBe(0);
    expect(nextMenuItemIndex(0, 5, "ArrowDown")).toBe(1);
    expect(nextMenuItemIndex(4, 5, "ArrowDown")).toBe(0);
    expect(nextMenuItemIndex(0, 5, "ArrowUp")).toBe(4);
    expect(nextMenuItemIndex(-1, 5, "ArrowUp")).toBe(4);
    expect(nextMenuItemIndex(2, 5, "Home")).toBe(0);
    expect(nextMenuItemIndex(2, 5, "End")).toBe(4);
    expect(nextMenuItemIndex(2, 5, "x")).toBeNull();
    expect(nextMenuItemIndex(0, 0, "ArrowDown")).toBeNull();
  });

  it("focuses the first item on keyboard open and returns focus to the launcher on Escape", () => {
    const source = readFileSync(new URL("../../src/ui/operational-manager.ts", import.meta.url), "utf8");
    expect(source).toMatch(/if \(opening\) \{\s*focusMenuItem\(0\);/u);
    expect(source).toMatch(/setMenuOpen\(false\);\s*launcher\.focus\(\);/u);
    expect(source).toContain('menu.addEventListener("keydown", onMenuKeyDown)');
  });
});

describe("DS-3 round 2: per-scope counts in the Selection view", () => {
  const record = (scopes: string[], state: { active: boolean; starred: boolean; archived: boolean }) => ({
    scopes,
    observedState: state,
  });
  const inventory = {
    conversations: [
      record(["general"], { active: true, starred: false, archived: false }),
      record(["general"], { active: true, starred: true, archived: false }),
      record(["projects"], { active: true, starred: false, archived: false }),
      record(["general"], { active: false, starred: false, archived: true }),
    ],
  } as unknown as Parameters<typeof inventoryScopeCounts>[0];

  it("counts General/Projects/active/starred/archived over the inventory", () => {
    expect(inventoryScopeCounts(inventory)).toEqual({ general: 3, projects: 1, active: 3, starred: 1, archived: 1 });
  });

  it("renders the counts in the visible status line and next to each scope checkbox", () => {
    expect(formatInventoryScopeCounts(inventoryScopeCounts(inventory))).toBe(
      "Scopes: General 3 · Projects 1 · active 3 · starred 1 · archived 1",
    );
    const source = readFileSync(new URL("../../src/ui/selection-import.ts", import.meta.url), "utf8");
    expect(source).toContain("formatInventoryScopeCounts(scopeCounts) +");
    expect(source).toContain("(${String(scopeCounts[scope])})");
    expect(source).toContain("(${String(scopeCounts[status])})");
  });
});

describe("DS-5 round 2: selection reason when an archive is attached", () => {
  it("shows the selection reason, not the archive reason, with an archive attached and 0 selected", () => {
    const reason = runSelectedBlockedReason({
      destroyed: false, running: false, attaching: false, archiveReady: true,
      resumablePending: false, recoveryPending: false, selectedCount: 0,
    });
    expect(reason).toBe("Select at least one conversation to run a backup.");
    expect(reason).not.toMatch(/archive/u);
  });
});
