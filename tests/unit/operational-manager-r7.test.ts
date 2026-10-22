import { describe, expect, it } from "vitest";
import { importOnlySelectionBlockedReason } from "../../src/ui/operational-manager.js";

describe("round 7 WF-4: importOnlySelectionBlockedReason", () => {
  it("blocks import-only ids when a signed-in inventory is known and explains the fallback design", () => {
    const reason = importOnlySelectionBlockedReason({
      preparedImportActive: true, liveInventoryConversationIds: new Set(["live-1"]),
      selectedConversationIds: ["fixture-conv-0001", "live-1"],
    });
    expect(reason).toMatch(/^1 selected conversation\(s\) exist only in the prepared import/u);
    expect(reason).toContain("fallback source");
  });
  it("allows runs when no live inventory is known (signed out), when no import is active, or when all ids are live", () => {
    expect(importOnlySelectionBlockedReason({ preparedImportActive: true, liveInventoryConversationIds: null, selectedConversationIds: ["x"] })).toBeNull();
    expect(importOnlySelectionBlockedReason({ preparedImportActive: false, liveInventoryConversationIds: new Set(), selectedConversationIds: ["x"] })).toBeNull();
    expect(importOnlySelectionBlockedReason({ preparedImportActive: true, liveInventoryConversationIds: new Set(["x"]), selectedConversationIds: ["x"] })).toBeNull();
  });
});
