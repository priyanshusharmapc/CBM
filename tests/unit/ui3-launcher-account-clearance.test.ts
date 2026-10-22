import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CHATGPT_ACCOUNT_ROW_SELECTORS,
  CHATGPT_LAUNCHER_CONTROL_SELECTORS,
  computeLauncherClusterBox,
  computeSidebarFooterRect,
} from "../../src/ui/operational-manager.js";

const intersects = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

// Geometry measured from the cloud QA screenshot (1024x640 viewport):
// sidebar 0..181 wide, account avatar row ~ y 610..636, footer Upgrade button.
const viewport = { width: 1024, height: 640 };
const sidebar = { left: 0, top: 44, right: 181, bottom: 640, width: 181, height: 596 };
const avatar = { left: 6, top: 612, right: 24, bottom: 634, width: 18, height: 22 };
const nameButton = { left: 4, top: 608, right: 130, bottom: 638, width: 126, height: 30 };
const upgrade = { left: 140, top: 614, right: 178, bottom: 632, width: 38, height: 18 };
const recentChat = { left: 4, top: 398, right: 178, bottom: 414, width: 174, height: 16 };

describe("UI-3 launcher clears the ChatGPT account footer row", () => {
  it("derives the account footer from bottom-band controls and ignores the chat list", () => {
    const footer = computeSidebarFooterRect(sidebar, [recentChat, avatar, nameButton, upgrade]);
    expect(footer).not.toBeNull();
    expect(footer?.top).toBe(608);
    expect(footer?.left).toBe(4);
    expect(footer?.right).toBe(178);
  });

  it("regression: without an account rect the launcher no longer lands on the avatar row", () => {
    const box = computeLauncherClusterBox(viewport, sidebar, null);
    const rect = { ...box, right: box.left + box.width, bottom: box.top + box.height };
    // Round 1 asserted the observed defect here; round 2 reserves the footer.
    expect(intersects(rect, nameButton)).toBe(false);
  });

  it("places the launcher above the account footer, clear of avatar, name and Upgrade", () => {
    const footer = computeSidebarFooterRect(sidebar, [recentChat, avatar, nameButton, upgrade]);
    const box = computeLauncherClusterBox(viewport, sidebar, footer);
    const rect = { ...box, right: box.left + box.width, bottom: box.top + box.height };
    expect(box.avoidsAccount).toBe(true);
    for (const control of [avatar, nameButton, upgrade]) {
      expect(intersects(rect, control)).toBe(false);
    }
    expect(rect.bottom).toBeLessThanOrEqual(608);
  });

  it("lifts the fixed fallback launcher above an account row it would cover", () => {
    const account = { left: 0, top: 590, right: 260, bottom: 630, width: 260, height: 40 };
    const box = computeLauncherClusterBox({ width: 1000, height: 640 }, null, account);
    expect(box.avoidsAccount).toBe(true);
    expect(box.top + box.height).toBeLessThanOrEqual(account.top);
  });

  it("keeps the launcher-anchor selectors intact and only extends account detection", () => {
    for (const selector of CHATGPT_LAUNCHER_CONTROL_SELECTORS) {
      expect(CHATGPT_ACCOUNT_ROW_SELECTORS).toContain(selector);
    }
  });

  it("does not attach a native title tooltip to the launcher", () => {
    const source = readFileSync(new URL("../../src/ui/operational-manager.ts", import.meta.url), "utf8");
    expect(source).not.toContain('aria-expanded="false" title="ChatGPT Backup Manager"');
    expect(source).toContain('launcher.removeAttribute("title")');
  });
});
