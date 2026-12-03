import { mkdirSync, writeFileSync } from "node:fs";
import { Document, Packer, Paragraph, TextRun } from "docx";
import { TextWriter, Uint8ArrayReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";
import { latexToOmml } from "../../src/render/omml.js";

const CASES: readonly (readonly [string, boolean])[] = [
  ["F:\\mathbb{R}^n\\to\\mathbb{R}^n", false],
  ["x_{k+1}=F(x_k),\\qquad k\\in\\mathbb{N}_0", true],
  ["\\rho(A)=\\max\\{|\\lambda|:\\lambda\\in\\sigma(A)\\}", true],
  ["\\|A\\| = \\sup_{x\\neq0}\\frac{\\|Ax\\|}{\\|x\\|}", true],
  ["\\int_0^1(1-t)\\,D^2F(x_\\ast+ty)[y,y]\\,dt", true],
  ["\\sum_{i=1}^{n} a_i^2 \\leq \\left(\\sum_{i=1}^{n} |a_i|\\right)^2", true],
  ["\\boxed{y_{k+1}=Ay_k+R(y_k).}", true],
  ["r=\\sqrt{1/\\pi}\\approx 0.564", false],
  ["\\sqrt[3]{x}+\\hat{\\theta}+\\bar{x}+\\vec{v}", false],
  ["\\begin{pmatrix}a & b\\\\ c & d\\end{pmatrix}", true],
  ["\\begin{aligned} f(x) &= x^2 \\\\ &= x\\cdot x \\end{aligned}", true],
  ["\\lim_{x\\to 0}\\frac{\\sin x}{x}=1", true],
  ["\\binom{n}{k}", false],
  ["\\text{if } x>0", false],
];

describe("LaTeX to native Word equations (REQ-OUT-029)", () => {
  it.each(CASES)("converts %s", (tex, display) => {
    expect(latexToOmml(tex, display)).not.toBeNull();
  });

  it("returns null instead of throwing for source KaTeX rejects", () => {
    expect(latexToOmml("\\frac{1}{", true)).toBeNull();
    expect(latexToOmml("   ", false)).toBeNull();
  });

  it("produces a Word package whose document part carries OMML", async () => {
    const children = CASES.map(([tex, display]) => {
      const result = latexToOmml(tex, display)!;
      return new Paragraph({
        children: display
          ? [result.component as unknown as TextRun]
          : [new TextRun("Inline: "), result.component as unknown as TextRun, new TextRun(" end.")],
      });
    });
    const bytes = new Uint8Array(await Packer.toArrayBuffer(new Document({ sections: [{ children }] })));
    const out = process.env.CBM_OMML_SAMPLE_DIR;
    if (out !== undefined && out.length > 0) {
      mkdirSync(out, { recursive: true });
      writeFileSync(`${out}/omml-sample.docx`, bytes);
    }
    const reader = new ZipReader(new Uint8ArrayReader(bytes));
    const entries = await reader.getEntries();
    const documentEntry = entries.find((entry) => entry.filename === "word/document.xml") as FileEntry;
    const xml = await documentEntry.getData(new TextWriter());
    await reader.close();
    expect(xml).toContain("<m:oMathPara>");
    expect(xml.match(/<m:oMathParaPr><m:jc m:val="center"\/><\/m:oMathParaPr>/gu))
      .toHaveLength(CASES.filter(([, display]) => display).length);
    expect(xml).toContain('<m:dPr><m:begChr m:val="{"/><m:endChr m:val="}"/></m:dPr>');
    expect(xml).toContain('<m:dPr><m:begChr m:val="|"/><m:endChr m:val="|"/></m:dPr>');
    expect(xml).toContain("<m:eqArr>");
    expect(xml).toContain("<m:aln/>");
    expect(xml).toMatch(/<\/m:e><m:e><m:r><m:t xml:space="preserve">\u200B<\/m:t><\/m:r><m:r><m:rPr><m:aln\/>/u);
    expect(xml).toContain("<m:m>");
    expect(xml).toContain("<m:nary>");
    expect(xml).toContain("<m:f>");
    expect(xml).toContain('xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"');
  });
});
