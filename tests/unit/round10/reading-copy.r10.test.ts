// REQ-OUT-027 (ADR-0042): the Standard transcript is a reading copy and Full
// Fidelity keeps every identifier, timestamp and index. Fake content only.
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
        sourceExtras: { createTime: 1790000002 },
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

  it("opens with the model, title, short date and visible message count", () => {
    expect(standard.startsWith("*ChatGPT · gpt-fake*\n\n# Reading\n\n")).toBe(true);
    expect(standard).toContain("\n21 Sep 2026 · 2 messages\n");
  });

  it("labels each visible message with its speaker and Message Number", () => {
    expect(standard.match(/^### .+$/gmu)).toEqual(["### You · #1", "### ChatGPT · #3"]);
    // The whitespace-only tool message keeps its number in Full Fidelity.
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
      "1790000001",
      "Prompt Index",
      "Exchange",
      "Created:",
      "Markdown profile",
    ]) {
      expect(standard, detail).not.toContain(detail);
      expect(full, detail).toContain(detail);
    }
  });

  it("shows an attachment as one line with name, type and readable size", () => {
    expect(standard).toContain("**Attachment** · `notes.txt` · `text/plain` · 2.0 KB");
    expect(standard).toContain("[Source page](https://example.com/s).");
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
