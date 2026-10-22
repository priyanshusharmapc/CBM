// Deterministic golden views of the corpus outputs. DOCX goldens are the
// paragraph-level text of word/document.xml plus a structure summary, so a
// diff is reviewable; the byte hash is pinned separately.
import JSZip from "jszip";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import type { RawNormalizedBaseline } from "../../../src/render/raw-normalized-baseline.js";

export async function docxParagraphs(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = (await zip.file("word/document.xml")?.async("string")) ?? "";
  const lines: string[] = [];
  for (const paragraph of xml.split(/(?=<w:p[ >])/u)) {
    if (!paragraph.startsWith("<w:p")) continue;
    const style = /<w:pStyle w:val="([^"]+)"/u.exec(paragraph)?.[1] ?? "";
    const num = /<w:numId w:val="(\d+)"\/>/u.exec(paragraph) === null ? "" : `list${/<w:ilvl w:val="(\d+)"/u.exec(paragraph)?.[1] ?? "0"}`;
    const flags = [
      style,
      num,
      /<w:b\/>/u.test(paragraph) ? "b" : "",
      /<w:i\/>/u.test(paragraph) ? "i" : "",
      /<w:strike\/>/u.test(paragraph) ? "s" : "",
      /Consolas/u.test(paragraph) ? "mono" : "",
      /Cambria Math/u.test(paragraph) ? "math" : "",
      /<w:hyperlink/u.test(paragraph) ? "link" : "",
      /<w:drawing>/u.test(paragraph) ? "image" : "",
      /<w:tc>/u.test(paragraph) ? "cell" : "",
    ].filter((flag) => flag.length > 0).join(",");
    const text = [...paragraph.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/gu)].map((match) => match[1]).join("");
    lines.push(`[${flags}] ${text}`);
  }
  return `${lines.join("\n")}\n`;
}

export function gfmHtmlOf(markdown: string): string {
  return micromark(markdown, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
}

export async function goldenFiles(baseline: RawNormalizedBaseline): Promise<[string, string][]> {
  const files: [string, string][] = [];
  const hashes: Record<string, string> = {};
  for (const artifact of baseline.artifacts) {
    hashes[artifact.relativePath] = artifact.sha256;
    if (artifact.kind === "markdown-transcript") {
      const text = new TextDecoder().decode(artifact.bytes);
      files.push([artifact.relativePath, text]);
      files.push([`${artifact.relativePath}.gfm.html`, gfmHtmlOf(text)]);
    }
    if (artifact.kind === "docx-transcript") {
      files.push([`${artifact.relativePath}.paragraphs.txt`, await docxParagraphs(artifact.bytes)]);
    }
  }
  files.push(["hashes.json", `${JSON.stringify(hashes, null, 2)}\n`]);
  return files;
}
