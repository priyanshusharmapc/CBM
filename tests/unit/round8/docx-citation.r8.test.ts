import { describe, expect, it } from "vitest";
import { Uint8ArrayReader, ZipReader, TextWriter } from "@zip.js/zip.js";
import { normalizeProviderExposedConversation } from "../../../src/domain/normalized-content.js";
import { renderStructuralDocx } from "../../../src/render/structural-docx.js";

async function part(bytes: Uint8Array, name: string): Promise<string> {
  const r = new ZipReader(new Uint8ArrayReader(bytes));
  let xml = "";
  for (const e of await r.getEntries()) if (!e.directory && e.filename === name) xml = await e.getData!(new TextWriter());
  await r.close();
  return xml;
}
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe("r8 DOCX citation labels", () => {
  // Spec 05 43.6/43.7 (REQ-OUT-027): the reading copy lists resolved sources
  // as a numbered "Sources" list; an unresolved citation (no destination) is
  // dropped from it. A source's label is its title, else its host; the full
  // URL is the link target.
  it("label is title, else host (link target is the url); unresolved citations are dropped", async () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "fake-conv-cite",
      messages: [
        { messageId: "m0", sourceRole: "user", content: [{ type: "text", text: "Sources please." }] },
        { messageId: "m1", sourceRole: "assistant", content: [
          { type: "text", text: "Fake answer with sources." },
          { type: "citation-reference", reference: { url: "https://example.invalid/fake-url-only" } },
          { type: "citation-reference", reference: { title: "Fake Titled Source", url: "https://example.invalid/titled" } },
          { type: "citation-reference", reference: { sourceId: "fake-src-1" } },
        ] },
      ],
      nonMessageObjects: [],
    } as never);
    const bytes = await renderStructuralDocx({ conversation, profile: "standard", title: "Fake" });
    const xml = await part(bytes, "word/document.xml");
    const rels = await part(bytes, "word/_rels/document.xml.rels");
    const visible = [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/gu)].map((m) => m[1]);
    expect(count(xml, "Unresolved citation")).toBe(0);
    expect(visible).not.toContain("fake-src-1");
    expect(xml).not.toContain("Source ID:");
    expect(count(xml, "Fake Titled Source")).toBe(1);
    // A url-only source is labelled by its host; its url is the link target.
    expect(visible).toContain("example.invalid");
    expect(rels).toContain("https://example.invalid/fake-url-only");
    expect(rels).toContain("https://example.invalid/titled");
    // Numbered, in order, under one "Sources" label.
    expect(visible).toContain("Sources");
    expect(visible.filter((text) => /^\d+\. $/u.test(text ?? ""))).toEqual(["1. ", "2. "]);
  });
});
