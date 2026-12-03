import { expect, it } from "vitest";
import { parseNormalizedConversation, serializeNormalizedConversation } from "../../src/domain/normalized-content.js";
import { normalizeProviderConversationRecord } from "../../src/ingest/official-export.js";
import { TILE_TOKEN, TILE_URL, STONE_URL } from "../fixtures/inline-citations.js";

it("normalizes only complete supported provider citations and preserves order and the validated anchor", () => {
  const candidate = normalizeProviderConversationRecord({
    id: "synthetic-ingestion",
    current_node: "answer",
    mapping: {
      answer: { id: "answer", parent: null, children: [], message: {
        id: "answer", author: { role: "assistant" },
        content: { content_type: "text", parts: ["Three tiles " + TILE_TOKEN] },
        metadata: {
          citations: [{ start_ix: 1, end_ix: 9, metadata: { url: "https://source.invalid/legacy" } }],
          content_references: [
            { type: "grouped_webpages", matched_text: TILE_TOKEN, items: [
              { url: TILE_URL, title: "First", user_id: "synthetic-account" },
              { title: "Unresolved" },
              null, {},
            ] },
            { type: "webpage", matched_text: "\uE200cite\uE202positionless\uE201",
              items: [{ href: STONE_URL, id: "stone" }] },
            { type: "webpage", matched_text: TILE_TOKEN, url: "https://source.invalid/no-items" },
            ...["hidden", "sources_footnote", "image_v2"].map((type) => ({
              type, matched_text: TILE_TOKEN, items: [{ url: TILE_URL }],
            })),
            ...["plain", "prefix" + TILE_TOKEN, TILE_TOKEN + "\n", TILE_TOKEN + TILE_TOKEN].map((matched_text) => ({
              type: "grouped_webpages", matched_text, items: [{ url: TILE_URL }],
            })),
          ],
        },
      } },
    },
  }, {
    sourcePath: "conversations.json", sourceRef: "synthetic", sourceFormat: "openai-official-export",
    producerType: "test", producerId: "synthetic",
  });
  const normalized = parseNormalizedConversation(serializeNormalizedConversation(candidate.normalized));
  const citations = normalized.messages[0]?.content.filter((block) => block.kind === "citation-reference");
  expect(citations?.map((block) => block.reference.url)).toEqual([TILE_URL, null, STONE_URL]);
  expect(citations?.[0]?.reference.sourceExtras?.user_id).toBe("[redacted]");
  expect(citations?.[1]?.reference.diagnostic).toContain("no URL/source identity");
  expect(citations?.[0]?.sourceExtras).toEqual({ matched_text: TILE_TOKEN, type: "grouped_webpages" });
  expect(citations?.[2]?.sourceExtras?.matched_text).toBe("\uE200cite\uE202positionless\uE201");
});
