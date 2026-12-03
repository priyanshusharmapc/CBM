// REQ-OUT-027 (amended 2026-11-28, spec 05 section 43.6): Conversation.md is a
// reading copy; Conversation - Full Fidelity.md keeps every identifier,
// timestamp and index. Fake content only.
import { describe, expect, it } from "vitest";
import { normalizeProviderExposedConversation } from "../../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../../src/render/canonical-markdown.js";
import { readableByteSize } from "../../../src/render/presentation.js";
import { verifyMarkdownFidelity } from "../../../src/verify/markdown-fidelity-verifier.js";

const SHA = "cd".repeat(32);

function chat() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-reading",
    sourceExtras: { createTime: 1790000000, topLevelExtras: { default_model_slug: "gpt-fake" } },
    messages: [
      {
        messageId: "msg-question",
        sourceRole: "user",
        sourceExtras: { createTime: 1790000001 },
        content: [
          { type: "text", text: "What is in the file?" },
          {
            type: "file-attachment",
            asset: {
              sourceId: "file-src-1",
              providerId: "file-provider-1",
              originalName: "notes.txt",
              mimeType: "text/plain",
              byteSize: 2048,
              sha256: SHA,
              sourceCategory: "file",
            },
          },
        ],
      },
      { messageId: "msg-empty", sourceRole: "tool", content: [{ type: "text", text: "   " }] },
      {
        messageId: "msg-answer",
        sourceRole: "assistant",
        sourceExtras: { createTime: 1790000002, modelSlug: "gpt-fake" },
        content: [
          { type: "text", text: "It lists **two** items." },
          { type: "citation-reference", reference: { title: "Source page", url: "https://example.com/s", sourceId: "cite-src-9" } },
        ],
      },
    ],
  });
}

describe("REQ-OUT-027 reading copy", () => {
  const standard = renderCanonicalMarkdown({ conversation: chat(), profile: "standard", title: "Reading" });
  const full = renderCanonicalMarkdown({ conversation: chat(), profile: "full-fidelity", title: "Reading" });

  it("opens with the title and one italic line: short date, turn count and model", () => {
    // Spec 05 section 43.6: "# <Title>" then "*<date> · <N> turns · <model>*".
    expect(standard.startsWith("# Reading\n\n*21 Sep 2026 · 1 turn · GPT-fake*\n\n")).toBe(true);
    expect(standard).not.toContain("## Conversation details");
  });

  it("labels each turn \"You · N\" and the reply \"ChatGPT\", without message numbers", () => {
    expect(standard.match(/^## .+$/gmu)).toEqual(["## You · 1"]);
    expect(standard.match(/^\*\*ChatGPT\*\*$/gmu)).toEqual(["**ChatGPT**"]);
    expect(standard).not.toMatch(/·\s*#\d/u);
    expect(standard).not.toContain("Message 2");
    // The whitespace-only tool message is omitted from the reading copy (N2)
    // but keeps its Message Number in Full Fidelity.
    expect(full).toContain("### Message 2");
  });

  it("leaves provenance, ids, hashes and the Prompt Index to Full Fidelity", () => {
    for (const detail of [
      "conv-reading",
      "msg-question",
      "msg-answer",
      "file-src-1",
      "file-provider-1",
      "cite-src-9",
      SHA,
      "Prompt Index",
      "Turn 1 · **User**",
      "Created:",
    ]) {
      expect(standard, detail).not.toContain(detail);
      expect(full, detail).toContain(detail);
    }
    // Timestamps: readable in Full Fidelity, absent from the reading copy; the
    // raw provider epoch values stay in JSON (spec 05 section 43.9).
    expect(standard).not.toContain("14:13:21");
    expect(full).toContain("2026-09-21 14:13:21 UTC");
    for (const raw of ["1790000000", "1790000001", "1790000002"]) {
      expect(standard, raw).not.toContain(raw);
      expect(full, raw).not.toContain(raw);
    }
    // Exchange numbers and the old profile line are gone from both outputs.
    for (const retired of ["Exchange", "Markdown profile"]) {
      expect(standard, retired).not.toContain(retired);
      expect(full, retired).not.toContain(retired);
    }
  });

  it("shows an attachment as one line with name, type and readable size", () => {
    expect(standard).toContain("*Attachment:* notes.txt · TXT · 2.0 KB\n");
    // No MIME type, byte count or hash in the reading copy (N4).
    expect(standard).not.toContain("text/plain");
    expect(standard).not.toContain("2048");
    expect(standard).toContain("1. [Source page](https://example.com/s)");
  });

  it("passes the independent Markdown verifier for both profiles", () => {
    const result = verifyMarkdownFidelity({
      conversation: chat(),
      title: "Reading",
      documents: [
        { profile: "standard", bytes: new TextEncoder().encode(standard) },
        { profile: "full-fidelity", bytes: new TextEncoder().encode(full) },
      ],
    });
    expect(result.checks.filter((check) => check.disposition !== "pass")).toEqual([]);
  });

  it("formats byte sizes for reading", () => {
    expect(readableByteSize(1)).toBe("1 byte");
    expect(readableByteSize(70)).toBe("70 bytes");
    expect(readableByteSize(1536)).toBe("1.5 KB");
    expect(readableByteSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
