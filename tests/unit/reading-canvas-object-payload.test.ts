import { TextWriter, Uint8ArrayReader, ZipReader } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderStructuralDocx } from "../../src/render/structural-docx.js";

// Spec 05 sections 43.5 (N1) and 43.6/43.7: a Canvas document is kept as a
// titled section followed by its content, also when the provider carries the
// body in an object payload.
describe("reading DOCX: Canvas artifact with an object payload", () => {
  it("contains the document title and its body text in document.xml", async () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "canvas-docx",
      messages: [
        { messageId: "u", sourceRole: "user", content: [{ type: "text", text: "Write it" }] },
        {
          messageId: "a",
          sourceRole: "assistant",
          content: [
            {
              type: "artifact",
              artifactKind: "canvas",
              sourceType: "canvas",
              sourceId: "canvas-1",
              title: "Plan doc",
              rawPayload: { body: "docx-canvas-body-token" },
            },
          ],
        },
      ],
    });
    const bytes = await renderStructuralDocx({ conversation, profile: "standard", title: "Canvas" });
    const reader = new ZipReader(new Uint8ArrayReader(bytes));
    let xml = "";
    for (const entry of await reader.getEntries()) {
      if (!entry.directory && entry.filename === "word/document.xml") {
        xml = await entry.getData(new TextWriter());
      }
    }
    await reader.close();
    expect(xml).toContain("Plan doc");
    expect(xml.indexOf("docx-canvas-body-token")).toBeGreaterThan(xml.indexOf("Plan doc"));
  });
});
