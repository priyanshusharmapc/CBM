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
    // The off-path prompt is a legitimate "Other versions" entry in Full
    // Fidelity (spec 05 section 43.9) and never part of the reading copy or
    // of the Full Fidelity transcript itself.
    const appendixAt = full.indexOf("\n## Other versions\n");
    expect(appendixAt).toBeGreaterThan(0);
    const fullBeforeAppendix = full.slice(0, appendixAt);
    const appendix = full.slice(appendixAt);
    const branchHeading = "### Branch 1 · edited prompt at the start of the conversation";
    expect(standard).not.toContain(OFF_PATH);
    expect(fullBeforeAppendix).not.toContain(OFF_PATH);
    expect(appendix).toContain(branchHeading);
    expect(appendix.indexOf(OFF_PATH)).toBeGreaterThan(appendix.indexOf(branchHeading));
    expect(full.split(OFF_PATH).length - 1).toBe(1);

    for (const markdown of [standard, full]) {
      expect(markdown).toContain(LONG_PROMPT);
      expect(markdown).toContain("second block");
      expect(markdown).toContain("still the same exchange");
      // Raw provider epoch values stay in JSON (spec 05 section 43.9).
      expect(markdown).not.toContain("1700000000");
      expect(markdown).not.toContain("notes.txt");
      expect(markdown).not.toContain("Prompt text: absent");
      expect(markdown).not.toContain("1970-01-01T00:00:10.000Z");
      expect(markdown).not.toContain("\u2026");
      expect(markdown).not.toContain("...");
      expect(markdown).toContain("answer\u0000tail");
    }
    // Full Fidelity keeps message headings, speakers, turn numbers, ids and
    // every source timestamp in readable form (43.9 transcript format).
    expect(full.split("### Message ").length - 1).toBe(3);
    expect(full).toContain("### Message 3");
    expect(full).toContain("- Turn 1 · **User** · 2023-11-14 22:13:20 UTC · ID `m-a`");
    expect(full).toContain("- Turn 1 · **User** · source-clock (provider value) · ID `m-b`");
    expect(full).toContain("- Turn 1 · **Assistant** · unknown · ID `m-c`");
    expect(full).toContain("- Created: unknown");
    // REQ-OUT-027 / 43.6: the reading copy has one "## You · N" turn and a
    // "**ChatGPT**" reply, with no ids, message numbers or per-message times.
    expect(standard.match(/^## You · \d+$/gmu)).toEqual(["## You · 1"]);
    expect(standard.match(/^\*\*ChatGPT\*\*$/gmu)).toEqual(["**ChatGPT**"]);
    for (const absent of ["Message ID", "Exchange", "Created:", "Updated:", "source-clock", "Role:", "Message 1", "· #"]) {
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
  it("renders the full prompt verbatim in the reading DOCX and skips off-path text", async () => {
    // Spec 05 section 43.1: the Full Fidelity DOCX is retired; Conversation.docx
    // is the reading copy, which has no Prompt Index, ids or timestamps.
    const bytes = await renderStructuralDocx({
      conversation: branched(),
      profile: "standard",
      title: "Path",
    });
    const xml = await documentXml(bytes);
    expect(xml).toContain(LONG_PROMPT);
    expect(xml).toContain("second block");
    expect(xml).toContain("still the same exchange");
    expect(xml).not.toContain(OFF_PATH);
    expect(xml).not.toContain("notes.txt");
    expect(xml).not.toContain("Prompt Index");
    expect(xml).not.toContain("Message ID");
    expect(xml).not.toContain("Exchange 1");
    expect(xml).not.toContain("1700000000");
    expect(xml).not.toContain("1970-01-01T00:00:10.000Z");
    expect(xml).toContain("w:bookmarkStart");
    expect(xml).not.toContain("…");
  });
});
