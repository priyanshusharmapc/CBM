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

async function documentXml(markdown: string): Promise<{ xml: string; numbering: DocxNumberingState }> {
  const numbering = createDocxNumbering();
  const blocks = markdownToDocxBlocks(markdown, numbering);
  const document = new Document({
    numbering: { config: numbering.config },
    sections: [{ children: blocks }],
  });
  const zip = await JSZip.loadAsync(await Packer.toArrayBuffer(document));
  return { xml: (await zip.file("word/document.xml")?.async("string")) ?? "", numbering };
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

  it("indents a code block inside a list item under the item text", async () => {
    const { xml } = await documentXml("1. Install it:\n\n   ```bash\n   npm install\n   ```\n2. Done");
    expect(paragraphContaining(xml, "npm install")).toContain('<w:ind w:left="720"/>');
  });

  it("keeps the bullet when a list item starts with display math", async () => {
    const { xml } = await documentXml("- $$x^2 + y^2$$\n- plain item");
    expect(paragraphContaining(xml, "x^2 + y^2")).toContain("<w:numPr>");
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
