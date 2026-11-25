import {
  TextWriter,
  Uint8ArrayReader,
  ZipReader,
} from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  projectHumanReadablePath,
} from "../../src/render/human-readable-path.js";
import { renderStructuralDocx } from "../../src/render/structural-docx.js";

const LONG_PROMPT = `${"A".repeat(8000)}END-OF-PROMPT-UNIQUE`;
const OFF_PATH = "DO-NOT-RENDER-THIS-PROMPT";

function branched() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-path",
    sourceExtras: {
      branchTree: {
        currentNodeId: "c",
        activePathNodeIds: ["a", "b", "c"],
        nodes: [],
      },
      createTime: null,
    },
    messages: [
      {
        messageId: "m-off",
        sourceRole: "user",
        content: [{ type: "text", text: OFF_PATH }],
        sourceExtras: { sourceNodeId: "d", createTime: 10 },
      },
      {
        messageId: "m-a",
        sourceRole: "user",
        content: [
          { type: "text", text: LONG_PROMPT },
          { type: "text", text: "second block" },
        ],
        sourceExtras: {
          sourceNodeId: "a",
          createTime: 1700000000,
          updateTime: null,
        },
      },
      {
        messageId: "m-b",
        sourceRole: "user",
        content: [{ type: "text", text: "still the same exchange" }],
        sourceExtras: {
          sourceNodeId: "b",
          createTime: "source-clock",
        },
      },
      {
        messageId: "m-c",
        sourceRole: "assistant",
        content: [{ type: "text", text: "answer\u0000tail" }],
        sourceExtras: { sourceNodeId: "c" },
      },
      {
        messageId: "m-file",
        sourceRole: "user",
        content: [
          {
            type: "file-attachment",
            asset: {
              sourceId: "file-1",
              originalName: "notes.txt",
              sourceCategory: "file",
            },
          },
        ],
      },
    ],
  });
}

describe("T034 shared human-readable path", () => {
  it("keeps the provider path, full prompts, and real timestamps only", () => {
    const conversation = branched();
    const projection = projectHumanReadablePath(conversation);
    expect(projection.designation.status).toBe("provider-designated");
    expect(projection.messages.map((message) => message.message.messageId)).toEqual([
      "m-a",
      "m-b",
      "m-c",
    ]);
    expect(projection.messages.map((message) => message.messageNumber)).toEqual([
      1, 2, 3,
    ]);
    expect(projection.messages.map((message) => message.exchangeNumber)).toEqual([
      1, 1, 1,
    ]);
    expect(projection.omittedMessageIds).toEqual(["m-off", "m-file"]);
    expect(projection.prompts).toHaveLength(2);
    expect(projection.prompts[0]?.textBlocks.map((block) => block.text)).toEqual([
      LONG_PROMPT,
      "second block",
    ]);
    expect(projection.prompts[1]?.textBlocks[0]?.text).toBe(
      "still the same exchange",
    );
    expect(projection.messages[0]?.created).toEqual({
      status: "present",
      source: "1700000000",
      derivedUtc: "2023-11-14T22:13:20.000Z",
    });
    expect(projection.messages[0]?.updated.status).toBe("unknown");
    expect(projection.messages[1]?.created).toEqual({
      status: "present",
      source: "source-clock",
      derivedUtc: null,
    });
    expect(projection.messages[2]?.created.status).toBe("unknown");
    expect(projection.conversationCreated.status).toBe("unknown");

    const standard = renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "Path",
    });
    const full = renderCanonicalMarkdown({
      conversation,
      profile: "full-fidelity",
      title: "Path",
    });
    for (const markdown of [standard, full]) {
      expect(markdown).toContain(LONG_PROMPT);
      expect(markdown).toContain("second block");
      expect(markdown).toContain("still the same exchange");
      expect(markdown).not.toContain(OFF_PATH);
      expect(markdown).not.toContain("notes.txt");
      expect(markdown).not.toContain("Prompt text: absent");
      expect(markdown).not.toContain("1970-01-01T00:00:10.000Z");
      expect(markdown).not.toContain("\u2026");
      expect(markdown).not.toContain("...");
      expect(markdown).toContain("answer\u0000tail");
    }
    // Full Fidelity keeps message headings, roles, exchange numbers, ids and
    // every source timestamp in long form.
    expect(full.split("### Message ").length - 1).toBe(3);
    expect(full.split("Role: Assistant").length - 1).toBe(1);
    expect(full).toContain("### Message 3");
    expect(full).toContain("Exchange 1 · Message ID:");
    expect(full).toContain("1700000000");
    expect(full).toContain("Created: source-clock");
    expect(full).toContain("Created: unknown");
    expect(full).toContain("Created: 1700000000; UTC derived from source seconds: 2023-11-14T22:13:20.000Z");
    // REQ-OUT-027: the reading copy numbers the same three messages and
    // carries no ids, exchange numbers or per-message timestamps.
    expect(standard.match(/^### (You|ChatGPT) · #\d+$/gmu)).toEqual([
      "### You · #1",
      "### You · #2",
      "### ChatGPT · #3",
    ]);
    for (const absent of ["Message ID", "Exchange", "Created:", "Updated:", "1700000000", "source-clock", "Role:"]) {
      expect(standard, absent).not.toContain(absent);
    }
  });

  it("does not invent a path or a timestamp when evidence is absent or unusable", () => {
    const plain = normalizeProviderExposedConversation({
      conversationId: "conv-plain",
      messages: [
        {
          messageId: "only",
          sourceRole: "assistant",
          content: [{ type: "text", text: "kept" }],
        },
      ],
    });
    const plainProjection = projectHumanReadablePath(plain);
    expect(plainProjection.designation.status).toBe("not-designated");
    expect(plainProjection.messages).toHaveLength(1);
    expect(plainProjection.prompts).toHaveLength(0);
    const plainMarkdown = renderCanonicalMarkdown({
      conversation: plain,
      profile: "standard",
      title: null,
    });
    // REQ-OUT-027: path notes and timestamps are Full Fidelity detail.
    expect(plainMarkdown).not.toContain("Active path");
    expect(plainMarkdown).not.toContain("Created:");
    expect(plainMarkdown).toContain("kept");
    const plainFull = renderCanonicalMarkdown({
      conversation: plain,
      profile: "full-fidelity",
      title: null,
    });
    expect(plainFull).toContain("Active path: not designated.");
    expect(plainFull).toContain("No canonical-path user prompts are present.");
    expect(plainFull).toContain("Created: unknown");

    const unusable = normalizeProviderExposedConversation({
      conversationId: "conv-bad",
      sourceExtras: { branchTree: { currentNodeId: 4 } },
      messages: [
        {
          messageId: "kept-message",
          sourceRole: "user",
          content: [{ type: "text", text: "still here" }],
        },
      ],
    });
    const bad = projectHumanReadablePath(unusable);
    expect(bad.designation.status).toBe("unusable");
    expect(bad.messages).toHaveLength(1);
    expect(
      renderCanonicalMarkdown({
        conversation: unusable,
        profile: "full-fidelity",
        title: "Bad",
      }),
    ).toContain("Active path: unknown.");
  });
});

async function documentXml(bytes: Uint8Array): Promise<string> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes));
  const entries = await reader.getEntries();
  const entry = entries.find((item) => item.filename === "word/document.xml");
  if (entry === undefined || entry.directory) {
    throw new Error("document.xml missing");
  }
  const xml = await entry.getData(new TextWriter());
  await reader.close();
  return xml;
}

describe("T034 DOCX uses the same path projection", () => {
  it("renders the full prompt index and skips off-path text", async () => {
    const bytes = await renderStructuralDocx({
      conversation: branched(),
      profile: "full-fidelity",
      title: "Path",
    });
    const xml = await documentXml(bytes);
    expect(xml).toContain(LONG_PROMPT);
    expect(xml).toContain("second block");
    expect(xml).not.toContain(OFF_PATH);
    expect(xml).not.toContain("notes.txt");
    expect(xml).toContain("Prompt Index");
    expect(xml).toContain("Exchange 1 · ");
    expect(xml).toContain("Message ID: m-a");
    expect(xml).toContain("Created: 1700000000; UTC derived from source seconds: 2023-11-14T22:13:20.000Z");
    expect(xml).toContain("Created: unknown");
    expect(xml).not.toContain("1970-01-01T00:00:10.000Z");
    expect(xml).toContain("w:bookmarkStart");
    expect(xml).not.toContain("…");
  });
});
