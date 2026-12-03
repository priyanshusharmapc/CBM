// Round 10 (2026-10-31 code pass): DOCX/Markdown formatting regressions.
import { Document, Packer } from "docx";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import {
  createDocxNumbering,
  markdownToDocxBlocks,
  type DocxNumberingState,
} from "../../../src/render/docx-markdown.js";
import { prepareProviderMarkdown } from "../../../src/render/provider-markdown.js";
import { compactStampText, sameStamp } from "../../../src/render/presentation.js";

async function documentXml(markdown: string): Promise<{ xml: string; numberingXml: string; numbering: DocxNumberingState }> {
  const numbering = createDocxNumbering();
  const blocks = markdownToDocxBlocks(markdown, numbering);
  const document = new Document({
    numbering: { config: numbering.config },
    sections: [{ children: blocks }],
  });
  const zip = await JSZip.loadAsync(await Packer.toArrayBuffer(document));
  return {
    xml: (await zip.file("word/document.xml")?.async("string")) ?? "",
    numberingXml: (await zip.file("word/numbering.xml")?.async("string")) ?? "",
    numbering,
  };
}

function paragraphContaining(xml: string, text: string): string {
  return xml.split(/(?=<w:p[ >])/u).find((paragraph) => paragraph.includes(text)) ?? "";
}

describe("R10 DOCX formatting", () => {
  it("gives hyperlink runs an explicit Calibri face instead of the reader default", async () => {
    const { xml } = await documentXml("See [the docs](https://example.com/a) and https://example.org/b.");
    const links = [...xml.matchAll(/<w:hyperlink[\s\S]*?<\/w:hyperlink>/gu)].map((match) => match[0]);
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) {
      expect(link).toContain('w:ascii="Calibri"');
    }
  });

  it("puts a nested ordered list's start value on its own level", async () => {
    // A blank line is needed: an ordered list not starting at 1 cannot
    // interrupt a paragraph in CommonMark.
    const { numbering } = await documentXml("1. first\n\n   3. nested three\n   4. nested four\n2. second");
    const nested = numbering.config.find((entry) =>
      entry.levels.some((level) => level.level === 1 && level.start === 3),
    );
    expect(nested).toBeDefined();
    expect(nested?.levels.find((level) => level.level === 0)?.start).toBeUndefined();
  });

  it("restarts a blank-separated ordered list at its explicit source number", async () => {
    const { xml, numberingXml } = await documentXml("1. one\n2. two\n3. three\n\n7. starts at seven\n8. eight");
    const numId = (label: string): string | undefined =>
      paragraphContaining(xml, label).match(/<w:numId w:val="(\d+)"\/>/u)?.[1];
    const restart = numId("starts at seven");
    expect(restart).toBeDefined();
    expect(restart).toBe(numId("eight"));
    expect(restart).not.toBe(numId("three"));
    const instance = numberingXml.split(/(?=<w:num w:numId=)/u)
      .find((part) => part.startsWith(`<w:num w:numId="${restart}">`));
    expect(instance).toContain('<w:lvlOverride w:ilvl="0"><w:startOverride w:val="7"/>');
  });

  it("indents a code block inside a list item under the item text", async () => {
    const { xml } = await documentXml("1. Install it:\n\n   ```bash\n   npm install\n   ```\n2. Done");
    expect(paragraphContaining(xml, "npm install")).toContain('<w:ind w:left="720"/>');
  });

  it("centers a display on its own source line between prose without blank lines", async () => {
    const { xml } = await documentXml("Before the equation\n\\[\nF(x)=x^2\n\\]\nAfter the equation");
    const equation = paragraphContaining(xml, "<m:oMathPara>");
    expect(equation).toContain('<w:jc w:val="center"/>');
    expect(equation).toContain('<m:jc m:val="center"/>');
    expect(equation).toContain("<m:sSup>");
    expect(equation).not.toContain("Before the equation");
    expect(equation).not.toContain("After the equation");
    expect(xml.indexOf("Before the equation")).toBeLessThan(xml.indexOf("<m:oMathPara>"));
    expect(xml.indexOf("</m:oMathPara>")).toBeLessThan(xml.indexOf("After the equation"));
  });

  it("keeps the bullet when a list item starts with display math", async () => {
    const { xml } = await documentXml("- $$x^2 + y^2$$\n- plain item");
    // REQ-OUT-029: the equation is native OMML, so the TeX is not literal text
    // any more; the item is the paragraph that carries the equation.
    const equation = paragraphContaining(xml, "<m:oMath>");
    expect(equation).toContain("<m:sSup>");
    expect(equation).toContain("<w:numPr>");
    // ... and the plain item is a numbered paragraph of the same list.
    const plain = paragraphContaining(xml, "plain item");
    expect(plain).toContain("<w:numPr>");
    expect(equation.match(/<w:numId w:val="(\d+)"\/>/u)?.[1]).toBe(plain.match(/<w:numId w:val="(\d+)"\/>/u)?.[1]);
  });
});

describe("R10 Markdown containment", () => {
  it("nests Canvas body headings one level below the Canvas title", () => {
    expect(prepareProviderMarkdown("# Title\n\nbody")).toContain("#### Title");
    expect(prepareProviderMarkdown("# Title\n\nbody", { headingOffset: 4 })).toContain("##### Title");
    expect(prepareProviderMarkdown("Title\n=====", { headingOffset: 4 })).toContain("##### Title");
  });
});

describe("R10 compact timestamps", () => {
  const stamp = { status: "present", source: "1790000002", derivedUtc: "2026-09-21T14:13:22.000Z" } as const;
  it("shows readable local time plus the exact source value", () => {
    expect(compactStampText("Created", stamp as never, { timeZone: "Asia/Kolkata" })).toBe(
      "Created: 2026-09-21 19:43:22 Asia/Kolkata (UTC+05:30) (source 1790000002)",
    );
    expect(compactStampText("Created", stamp as never, undefined)).toBe(
      "Created: 2026-09-21T14:13:22.000Z (source 1790000002)",
    );
    expect(
      compactStampText("Created", { status: "unknown", source: null, derivedUtc: null } as never, undefined),
    ).toBe("Created: unknown");
  });
  it("treats equal provider values as the same timestamp", () => {
    expect(sameStamp(stamp as never, { ...stamp } as never)).toBe(true);
    expect(sameStamp(stamp as never, { ...stamp, source: "1790000003" } as never)).toBe(false);
  });
});
