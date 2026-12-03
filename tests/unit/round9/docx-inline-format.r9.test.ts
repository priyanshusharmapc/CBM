// BUG-R9-03: inline Markdown formatting becomes real Word run properties.
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { normalizeProviderExposedConversation } from "../../../src/domain/normalized-content.js";
import { renderStructuralDocx } from "../../../src/render/structural-docx.js";
import { renderCorpus } from "../../fixtures/round9/corpus.js";

function runsOf(xml: string): { text: string; b: boolean; i: boolean; strike: boolean; mono: boolean }[] {
  return [...xml.matchAll(/<w:r>(.*?)<\/w:r>/gs)].map((m) => {
    const body = m[1]!;
    return {
      text: [...body.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(""),
      b: /<w:b\/>|<w:b w:val="true"\/>/.test(body),
      i: /<w:i\/>|<w:i w:val="true"\/>/.test(body),
      strike: /<w:strike\/>|<w:strike w:val="true"\/>/.test(body),
      mono: /Consolas|Courier/.test(body),
    };
  });
}

describe("BUG-R9-03 DOCX inline formatting", () => {
  it("bold/italic/strike/code runs of the corpus paragraph carry exact run properties", async () => {
    const { baseline } = await renderCorpus();
    const docx = baseline.artifacts.find((a) => a.relativePath === "Conversation.docx")!;
    const xml = await (await JSZip.loadAsync(docx.bytes)).file("word/document.xml")!.async("string");
    const para = [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].map((m) => m[0]).find((p) => p.includes("A paragraph with "))!;
    const runs = runsOf(para).filter((r) => r.text.length > 0);
    const pick = (t: string) => runs.find((r) => r.text === t);
    expect(pick("bold")).toMatchObject({ b: true, i: false, strike: false, mono: false });
    expect(pick("italic")).toMatchObject({ b: false, i: true });
    expect(pick("both")).toMatchObject({ b: true, i: true });
    expect(pick("strike")).toMatchObject({ strike: true, b: false });
    expect(pick("inline code")).toMatchObject({ mono: true, b: false });
    expect(pick("A paragraph with ")).toMatchObject({ b: false, i: false, strike: false, mono: false });
  });

  it("keeps linked image identity and linked math (as a native equation) in document.xml", async () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "exp-fid-002",
      messages: [
        {
          messageId: "m-prompt",
          sourceRole: "user",
          content: [{ type: "text", text: "Show links." }],
        },
        {
          messageId: "m-image",
          sourceRole: "assistant",
          content: [{ type: "text", text: "Click [![diagram alt](https://example.com/a.png)](https://example.com/page)." }],
        },
        {
          messageId: "m-math",
          sourceRole: "assistant",
          content: [{ type: "text", text: "See [equation $x^2$](https://example.com/math)." }],
        },
      ],
      nonMessageObjects: [],
    });
    const bytes = await renderStructuralDocx({
      conversation,
      profile: "standard",
      title: "EXP-FID-002",
    });
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file("word/document.xml")!.async("string");
    const rels = await zip.file("word/_rels/document.xml.rels")!.async("string");
    // Linked image identity: its alt text and URL stay visible inside the link.
    expect(xml).toContain("diagram alt");
    expect(xml).toContain("https://example.com/a.png");
    expect(rels).toContain("https://example.com/page");
    // REQ-OUT-029: the linked formula is a native equation inside the link
    // (x squared), not literal TeX; LaTeX is only the conversion fallback.
    const link = [...xml.matchAll(/<w:hyperlink\b[^>]*>[\s\S]*?<\/w:hyperlink>/gu)]
      .map((match) => match[0])
      .find((part) => part.includes("equation "));
    expect(link).toBeDefined();
    expect(link).toMatch(/<m:oMath>[\s\S]*<m:sSup>[\s\S]*<m:t[^>]*>x<\/m:t>[\s\S]*<m:t[^>]*>2<\/m:t>[\s\S]*<\/m:oMath>/u);
    expect(rels).toContain("https://example.com/math");
    expect(xml).not.toContain("x^2");
    expect(xml).not.toContain("\uE010");
    expect(xml).not.toContain("\uE011");
  });
});
