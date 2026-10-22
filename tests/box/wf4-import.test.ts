import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { preparePastedConversationsJsonForUi } from "../../src/ui/selection-import.js";

describe("WF-4 official-export conversations.json fixture (box)", () => {
  it("imports 3 synthetic conversations including a branching one", async () => {
    const text = readFileSync("/workspace/cbm/fixtures/official-export-fixture.json", "utf8");
    const prepared = await preparePastedConversationsJsonForUi(text, "official-export-fixture.json");
    const r = prepared.result as unknown as { candidates: readonly { conversationId: unknown; normalized?: { messages?: readonly unknown[] } }[]; diagnostics: readonly { errorCode?: string }[] };
    const row = {
      candidates: r.candidates.length,
      ids: r.candidates.map((c) => String((c as { conversationId?: unknown; identity?: unknown }).conversationId ?? JSON.stringify((c as Record<string, unknown>)["identity"] ?? Object.keys(c)))).sort(),
      messageCounts: r.candidates.map((c) => c.normalized?.messages?.length ?? null),
      diagnostics: r.diagnostics.map((d) => d.errorCode ?? "?"),
    };
    writeFileSync("/workspace/cbm/r6/wf4-results.json", JSON.stringify(row, null, 2));
    expect(row.candidates).toBe(3);
  });
});
