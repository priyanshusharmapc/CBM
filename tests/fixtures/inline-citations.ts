import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";

export const TILE_TOKEN = "\uE200cite\uE202synthetic-tiles\uE201";
export const TILE_URL = "https://source.invalid/tiles";
export const STONE_URL = "https://source.invalid/stones";

export function citationReplies() {
  return normalizeProviderExposedConversation({
    conversationId: "synthetic-citation-conversation",
    messages: [
      { messageId: "prompt", sourceRole: "user", content: [{ type: "text", text: "Describe the inventory." }] },
      { messageId: "tiles", sourceRole: "assistant", content: [
        { type: "text", text: "There are three blue tiles" + TILE_TOKEN + ". Another sentence follows." },
        { type: "citation-reference", reference: { title: "Tile inventory", url: TILE_URL },
          sourceExtras: { matched_text: TILE_TOKEN } },
      ] },
      { messageId: "stones", sourceRole: "assistant", content: [
        { type: "text", text: "There are two black stones" + TILE_TOKEN + ". A separate reply." },
        { type: "citation-reference", reference: { title: "Stone inventory", url: STONE_URL },
          sourceExtras: { matched_text: TILE_TOKEN } },
      ] },
    ],
  });
}
