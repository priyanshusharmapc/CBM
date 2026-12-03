import { expect, it } from "vitest";
import { normalizeProviderExposedConversation, type ProviderExposedContentBlock } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import { buildReadingCopy } from "../../src/render/reading-copy.js";
import { TILE_TOKEN, TILE_URL, STONE_URL, citationReplies } from "../fixtures/inline-citations.js";

const repeat = "\uE200cite\uE202repeat\uE201";
const missing = "\uE200cite\uE202missing\uE201";
const code = "\uE200cite\uE202code\uE201";
const cite = (url: string, matchedText?: string): ProviderExposedContentBlock => ({
  type: "citation-reference",
  reference: { url },
  ...(matchedText === undefined ? {} : { sourceExtras: { matched_text: matchedText } }),
});

it("orders grouped and repeated sources by exact prose occurrence and keeps code and research separate", () => {
  const prose = "Tiles " + TILE_TOKEN + " and again" + repeat + ". No source" + missing + ".\n\n" +
    "Code: " + String.fromCharCode(96) + code + String.fromCharCode(96) + ".\n\n~~~text\n" + code + "\n~~~";
  const listOnly = "https://source.invalid/list-only";
  const codeSource = "https://source.invalid/code";
  const report = "Research text " + TILE_TOKEN;
  const conversation = normalizeProviderExposedConversation({
    conversationId: "synthetic-projection",
    messages: [{ messageId: "reply", sourceRole: "assistant", content: [
      cite(listOnly), cite(TILE_URL, repeat),
      { type: "text", text: prose },
      cite(TILE_URL, TILE_TOKEN), cite(STONE_URL, TILE_TOKEN), cite(codeSource, code),
      cite("javascript:unsafe", missing), cite("https://source.invalid/not safe", missing),
      { type: "citation-reference", reference: { sourceId: "unresolved" }, sourceExtras: { matched_text: missing } },
      { type: "deep-research", title: "Research", content: report, sources: [{ url: "https://source.invalid/research" }] },
    ] }],
  });
  const blocks = buildReadingCopy({ conversation, title: null }).turns[0]?.replyBlocks;
  expect(blocks?.map((block) => block.kind)).toEqual(["reply-markdown", "deep-research", "sources"]);
  expect(blocks?.[0]).toMatchObject({
    text: "Tiles\uE2F01,2\uE2F1 and again\uE2F01\uE2F1. No source.\n\n" +
      "Code: " + String.fromCharCode(96) + code + String.fromCharCode(96) + ".\n\n~~~text\n" + code + "\n~~~",
  });
  expect(blocks?.[1]).toMatchObject({ block: { content: report } });
  expect(blocks?.[2]).toMatchObject({ sources: [TILE_URL, STONE_URL, listOnly, codeSource].map((url) => ({ url })) });
});

it("restarts ordinals and emits each message Sources list in place", () => {
  const conversation = citationReplies();
  const input = { conversation, title: "Inventory", profile: "standard" as const };
  const markdown = renderCanonicalMarkdown(input);
  expect(renderCanonicalMarkdown(input)).toBe(markdown);
  expect(markdown).toContain("blue tiles[\\[1\\]](" + TILE_URL + "). Another sentence follows.\n\n" +
    "*Sources*\n\n1. [Tile inventory](" + TILE_URL + ")\n\n" +
    "There are two black stones[\\[1\\]](" + STONE_URL + "). A separate reply.\n\n" +
    "*Sources*\n\n1. [Stone inventory](" + STONE_URL + ")");
});
