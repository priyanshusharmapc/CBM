import { describe, expect, it } from "vitest";
import { Uint8ArrayReader, ZipReader, TextWriter } from "@zip.js/zip.js";
import { normalizeProviderExposedConversation } from "../../../src/domain/normalized-content.js";
import { renderStructuralDocx } from "../../../src/render/structural-docx.js";

async function docXml(bytes: Uint8Array): Promise<string> {
  const r = new ZipReader(new Uint8ArrayReader(bytes));
  let xml = "";
  for (const e of await r.getEntries()) if (!e.directory && e.filename === "word/document.xml") xml = await e.getData!(new TextWriter());
  await r.close();
  return xml;
}
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe("r8 DOCX citation labels", () => {
  it("label is title, else url, else 'Unresolved citation'", async () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "fake-conv-cite",
      messages: [{ messageId: "m1", sourceRole: "assistant", content: [
        { type: "text", text: "Fake answer with sources." },
        { type: "citation-reference", reference: { url: "https://example.invalid/fake-url-only" } },
        { type: "citation-reference", reference: { title: "Fake Titled Source", url: "https://example.invalid/titled" } },
        { type: "citation-reference", reference: { sourceId: "fake-src-1" } },
      ] }],
      nonMessageObjects: [],
    } as never);
    const xml = await docXml(await renderStructuralDocx({ conversation, profile: "full-fidelity", title: "Fake" }));
    expect(count(xml, "Unresolved citation")).toBe(1);
    expect(count(xml, "Fake Titled Source")).toBe(1);
    expect(xml).toContain("https://example.invalid/fake-url-only");
    expect(xml).toContain("Source ID: fake-src-1");
  });
});
