/**
 * Round 9 (BUG-R9-03): assistant Markdown -> WordprocessingML structure.
 *
 * The DOCX is still built directly from the normalized model (REQ-OUT-014:
 * no HTML and no conversion of the CBM Markdown file). What changed is that
 * the provider's own Markdown inside a text block is parsed into an mdast
 * tree (micromark + GFM) and each node becomes a native Word construct:
 * headings, bold/italic/strike runs, inline code, fenced code with its
 * language, nested numbered/bulleted lists, task items, tables with column
 * alignment, blockquotes, thematic breaks, links and footnote references.
 * Math is masked before parsing (so `_` and `*` inside TeX are not read as
 * emphasis) and is written as Cambria Math text; display math gets its own
 * centred paragraph.
 */
import {
  AlignmentType,
  BorderStyle,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type INumberingOptions,
  type ParagraphChild,
} from "docx";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

import { prepareProviderMarkdown } from "./provider-markdown.js";

export type DocxBlock = Paragraph | Table;

export interface DocxNumberingConfig {
  reference: string;
  levels: INumberingOptions["config"][number]["levels"];
}

export interface DocxNumberingState {
  readonly config: DocxNumberingConfig[];
  orderedSerial: number;
}

export const LIST_LEVELS = 6;
export const BULLET_REFERENCE = "structural-bullets";
const CONTENT_WIDTH_DXA = 10080;
const BODY_FONT = "Calibri";
const CODE_FONT = "Consolas";
const MATH_FONT = "Cambria Math";
const THIN = { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC" } as const;

interface MdNode {
  readonly type: string;
  readonly children?: MdNode[];
  readonly value?: string;
  readonly depth?: number;
  readonly ordered?: boolean | null;
  readonly start?: number | null;
  readonly checked?: boolean | null;
  readonly lang?: string | null;
  readonly url?: string;
  readonly alt?: string | null;
  readonly title?: string | null;
  readonly align?: (string | null)[] | null;
  readonly identifier?: string;
  readonly label?: string | null;
}

interface RunStyle {
  readonly bold?: boolean;
  readonly italics?: boolean;
  readonly strike?: boolean;
}

interface Ctx {
  readonly numbering: DocxNumberingState;
  readonly maths: readonly { readonly tex: string; readonly display: boolean }[];
  readonly open: string;
  readonly close: string;
}

export function xmlSafeText(text: string): string {
  let safe = "";
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff)
    ) {
      safe += character;
    } else {
      safe += "\uFFFD";
    }
  }
  return safe;
}

function listLevels(ordered: boolean): DocxNumberingConfig["levels"] {
  const bullets = ["•", "◦", "▪", "•", "◦", "▪"];
  return Array.from({ length: LIST_LEVELS }, (_, level) => ({
    level,
    format: ordered ? LevelFormat.DECIMAL : LevelFormat.BULLET,
    text: ordered ? `%${String(level + 1)}.` : (bullets[level] ?? "•"),
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } },
    },
  }));
}

export function createDocxNumbering(): DocxNumberingState {
  return {
    orderedSerial: 0,
    config: [{ reference: BULLET_REFERENCE, levels: listLevels(false) }],
  };
}

function nextOrdered(state: DocxNumberingState, start: number): string {
  const reference = `structural-ordered-${String(state.orderedSerial)}`;
  state.orderedSerial += 1;
  const levels = listLevels(true).map((level, index) =>
    index === 0 && start !== 1 ? { ...level, start } : level,
  );
  state.config.push({ reference, levels });
  return reference;
}

function headingFor(depth: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  if (depth <= 4) {
    return HeadingLevel.HEADING_4;
  }
  if (depth === 5) {
    return HeadingLevel.HEADING_5;
  }
  return HeadingLevel.HEADING_6;
}

function textRuns(text: string, style: RunStyle, ctx: Ctx): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  const pattern = new RegExp(`${ctx.open}(\\d+)${ctx.close}`, "g");
  let last = 0;
  const push = (value: string): void => {
    const lines = value.split("\n");
    lines.forEach((line, index) => {
      if (index > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      if (line.length > 0) {
        runs.push(
          new TextRun({
            text: xmlSafeText(line),
            font: BODY_FONT,
            size: 22,
            ...style,
          }),
        );
      }
    });
  };
  for (const match of text.matchAll(pattern)) {
    push(text.slice(last, match.index));
    const math = ctx.maths[Number(match[1])];
    if (math !== undefined) {
      // Display math inside a running paragraph sits on its own line.
      if (math.display && runs.length > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      runs.push(mathRun(math.tex, style));
      if (math.display) {
        runs.push(new TextRun({ break: 1 }));
      }
    }
    last = (match.index ?? 0) + match[0].length;
  }
  push(text.slice(last));
  return runs;
}

function mathRun(tex: string, style: RunStyle = {}): TextRun {
  return new TextRun({
    text: xmlSafeText(tex.trim()),
    font: MATH_FONT,
    italics: true,
    size: 22,
    ...(style.bold === true ? { bold: true } : {}),
  });
}

function inlineCodeRun(value: string): TextRun {
  return new TextRun({
    text: xmlSafeText(value),
    font: CODE_FONT,
    size: 20,
    shading: { type: "clear", fill: "EFEFEF" },
  });
}

export function isSafeHyperlink(url: string): boolean {
  return !/[\s<>`]/.test(url) && /^(https?:|mailto:)/i.test(url);
}

function inlines(
  nodes: readonly MdNode[],
  style: RunStyle,
  ctx: Ctx,
): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  for (const node of nodes) {
    switch (node.type) {
      case "text":
        runs.push(...textRuns(node.value ?? "", style, ctx));
        break;
      case "strong":
        runs.push(...inlines(node.children ?? [], { ...style, bold: true }, ctx));
        break;
      case "emphasis":
        runs.push(...inlines(node.children ?? [], { ...style, italics: true }, ctx));
        break;
      case "delete":
        runs.push(...inlines(node.children ?? [], { ...style, strike: true }, ctx));
        break;
      case "inlineCode":
        runs.push(inlineCodeRun(node.value ?? ""));
        break;
      case "break":
        runs.push(new TextRun({ break: 1 }));
        break;
      case "link": {
        const url = node.url ?? "";
        const label = inlines(node.children ?? [], style, ctx);
        if (isSafeHyperlink(url)) {
          runs.push(
            new ExternalHyperlink({
              link: url,
              children: plainOf(node).length === 0
                ? [new TextRun({ text: xmlSafeText(url), style: "Hyperlink" })]
                : [new TextRun({ text: xmlSafeText(plainOf(node)), style: "Hyperlink", ...style })],
            }),
          );
        } else {
          runs.push(...label);
          if (url.length > 0 && url !== plainOf(node)) {
            runs.push(new TextRun({ text: xmlSafeText(` (${url})`), font: BODY_FONT, size: 22 }));
          }
        }
        break;
      }
      case "image": {
        const url = node.url ?? "";
        const alt = node.alt ?? "";
        runs.push(new TextRun({ text: xmlSafeText(`[Image: ${alt}] `), italics: true, font: BODY_FONT, size: 22 }));
        if (isSafeHyperlink(url)) {
          runs.push(new ExternalHyperlink({ link: url, children: [new TextRun({ text: xmlSafeText(url), style: "Hyperlink" })] }));
        } else if (url.length > 0) {
          runs.push(new TextRun({ text: xmlSafeText(url), font: BODY_FONT, size: 22 }));
        }
        break;
      }
      case "footnoteReference":
        runs.push(new TextRun({ text: xmlSafeText(`[${node.label ?? node.identifier ?? ""}]`), superScript: true, font: BODY_FONT, size: 22 }));
        break;
      case "html":
        runs.push(...textRuns(node.value ?? "", style, ctx));
        break;
      default:
        if (node.children !== undefined) {
          runs.push(...inlines(node.children, style, ctx));
        } else if (node.value !== undefined) {
          runs.push(...textRuns(node.value, style, ctx));
        }
    }
  }
  return runs;
}

function plainOf(node: MdNode): string {
  if (node.value !== undefined && node.children === undefined) {
    return node.value;
  }
  return (node.children ?? []).map(plainOf).join("");
}

export function codeBlocks(code: string, language: string | null): DocxBlock[] {
  const label = language === null || language.trim().length === 0 ? "Code" : `Code · ${language}`;
  const runs: TextRun[] = [];
  code.split("\n").forEach((line, index) => {
    if (index > 0) {
      runs.push(new TextRun({ break: 1 }));
    }
    runs.push(new TextRun({ text: xmlSafeText(line), font: CODE_FONT, size: 20 }));
  });
  return [
    new Paragraph({
      spacing: { before: 120, after: 0 },
      keepNext: true,
      children: [new TextRun({ text: xmlSafeText(label), bold: true, font: BODY_FONT, size: 18, color: "555555" })],
    }),
    new Paragraph({
      shading: { type: "clear", fill: "F4F4F4" },
      border: { top: THIN, bottom: THIN, left: THIN, right: THIN },
      spacing: { before: 0, after: 160 },
      children: runs,
    }),
  ];
}

function displayMathIndex(node: MdNode, ctx: Ctx): number | null {
  const children = node.children ?? [];
  if (children.length !== 1 || children[0]?.type !== "text") {
    return null;
  }
  const value = (children[0].value ?? "").trim();
  const match = new RegExp(`^${ctx.open}(\\d+)${ctx.close}$`).exec(value);
  if (match === null) {
    return null;
  }
  const index = Number(match[1]);
  return ctx.maths[index]?.display === true ? index : null;
}

interface ParagraphDecoration {
  readonly numbering?: { readonly reference: string; readonly level: number };
  readonly indentLeft?: number;
  readonly quote?: boolean;
  readonly prefix?: string;
}

function paragraphFor(
  node: MdNode,
  ctx: Ctx,
  decoration: ParagraphDecoration,
): Paragraph {
  const children = inlines(node.children ?? [], decoration.quote === true ? { italics: true } : {}, ctx);
  if (decoration.prefix !== undefined) {
    children.unshift(new TextRun({ text: decoration.prefix, font: "Segoe UI Symbol", size: 22 }));
  }
  return new Paragraph({
    spacing: { after: decoration.numbering === undefined ? 160 : 60 },
    ...(decoration.numbering === undefined ? {} : { numbering: decoration.numbering }),
    ...(decoration.indentLeft === undefined ? {} : { indent: { left: decoration.indentLeft } }),
    ...(decoration.quote === true
      ? { border: { left: { style: BorderStyle.SINGLE, size: 12, color: "BBBBBB", space: 8 } } }
      : {}),
    children: children.length === 0 ? [new TextRun({ text: "", font: BODY_FONT })] : children,
  });
}

function table(node: MdNode, ctx: Ctx): Table {
  const rows = node.children ?? [];
  // BUG-R9-20: GFM fixes the column count from the header row; excess body
  // cells are ignored and missing ones are empty.
  const width = Math.max(1, (rows[0]?.children ?? []).length);
  const columnWidth = Math.max(1, Math.floor(CONTENT_WIDTH_DXA / width));
  const align = node.align ?? [];
  const alignment = (index: number) =>
    align[index] === "center"
      ? AlignmentType.CENTER
      : align[index] === "right"
        ? AlignmentType.RIGHT
        : AlignmentType.LEFT;
  return new Table({
    width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
    columnWidths: Array.from({ length: width }, () => columnWidth),
    rows: rows.map((row, rowIndex) => {
      const cells = [...(row.children ?? [])].slice(0, width);
      while (cells.length < width) {
        cells.push({ type: "tableCell", children: [] });
      }
      return new TableRow({
        tableHeader: rowIndex === 0,
        cantSplit: true,
        children: cells.map((cell, cellIndex) =>
          new TableCell({
            width: { size: columnWidth, type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 80, right: 80 },
            ...(rowIndex === 0 ? { shading: { type: "clear" as const, fill: "E8EEF4" } } : {}),
            borders: { top: THIN, bottom: THIN, left: THIN, right: THIN },
            children: [
              new Paragraph({
                alignment: alignment(cellIndex),
                children: (() => {
                  const runs = inlines(cell.children ?? [], rowIndex === 0 ? { bold: true } : {}, ctx);
                  return runs.length === 0 ? [new TextRun({ text: "" })] : runs;
                })(),
              }),
            ],
          }),
        ),
      });
    }),
  });
}

function blocks(
  nodes: readonly MdNode[],
  ctx: Ctx,
  out: DocxBlock[],
  context: { readonly listLevel: number; readonly quote: boolean; readonly item?: ParagraphDecoration },
): void {
  let firstInItem = context.item !== undefined;
  for (const node of nodes) {
    const decoration: ParagraphDecoration = firstInItem && context.item !== undefined
      ? { ...context.item, quote: context.quote }
      : context.listLevel > 0
        ? { indentLeft: 720 * context.listLevel, quote: context.quote }
        : context.quote
          ? { indentLeft: 360, quote: true }
          : {};
    switch (node.type) {
      case "heading":
        out.push(
          new Paragraph({
            heading: headingFor(node.depth ?? 4),
            keepNext: true,
            spacing: { before: 200, after: 80 },
            children: inlines(node.children ?? [], {}, ctx),
          }),
        );
        break;
      case "paragraph": {
        const mathIndex = displayMathIndex(node, ctx);
        if (mathIndex !== null) {
          out.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 120, after: 120 },
              children: [mathRun(ctx.maths[mathIndex]?.tex ?? "")],
            }),
          );
        } else {
          out.push(paragraphFor(node, ctx, decoration));
        }
        break;
      }
      case "list": {
        const ordered = node.ordered === true;
        const reference = ordered ? nextOrdered(ctx.numbering, node.start ?? 1) : BULLET_REFERENCE;
        const level = Math.min(LIST_LEVELS - 1, context.listLevel);
        for (const item of node.children ?? []) {
          const prefix =
            item.checked === true ? "☑ " : item.checked === false ? "☐ " : undefined;
          const itemChildren = item.children ?? [];
          const first = itemChildren[0];
          if (first === undefined || first.type !== "paragraph") {
            out.push(
              new Paragraph({
                numbering: { reference, level },
                children: [new TextRun({ text: prefix ?? "", font: BODY_FONT })],
              }),
            );
          }
          blocks(itemChildren, ctx, out, {
            listLevel: context.listLevel + 1,
            quote: context.quote,
            item: { numbering: { reference, level }, ...(prefix === undefined ? {} : { prefix }) },
          });
        }
        break;
      }
      case "code":
        out.push(...codeBlocks(node.value ?? "", node.lang === undefined || node.lang === null || node.lang.toLowerCase() === "unknown" ? null : node.lang));
        break;
      case "blockquote":
        blocks(node.children ?? [], ctx, out, { listLevel: context.listLevel, quote: true });
        break;
      case "table":
        out.push(table(node, ctx));
        break;
      case "thematicBreak":
        out.push(
          new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } },
            spacing: { after: 160 },
            children: [],
          }),
        );
        break;
      case "html":
        out.push(paragraphFor({ type: "paragraph", children: [{ type: "text", value: node.value ?? "" }] }, ctx, decoration));
        break;
      case "footnoteDefinition":
        out.push(
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({ text: xmlSafeText(`[${node.label ?? node.identifier ?? ""}] `), superScript: true, font: BODY_FONT, size: 22 }),
              ...(node.children ?? []).flatMap((child) => inlines(child.children ?? [], {}, ctx)),
            ],
          }),
        );
        break;
      case "definition":
        break;
      default:
        if (node.children !== undefined) {
          blocks(node.children, ctx, out, context);
        }
    }
    firstInItem = false;
  }
}

/** Renders assistant Markdown text as native DOCX blocks. */
export function markdownToDocxBlocks(
  text: string,
  numbering: DocxNumberingState,
): DocxBlock[] {
  const maths: { tex: string; display: boolean }[] = [];
  let open = "\uE010";
  let close = "\uE011";
  if (text.includes(open) || text.includes(close)) {
    open = "\uE012\uE010";
    close = "\uE011\uE012";
  }
  const prepared = prepareProviderMarkdown(text, {
    mathToken: (tex, display) => {
      maths.push({ tex, display });
      return `${open}${String(maths.length - 1)}${close}`;
    },
  });
  const tree = fromMarkdown(prepared, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  }) as unknown as MdNode;
  const out: DocxBlock[] = [];
  blocks(tree.children ?? [], { numbering, maths, open, close }, out, { listLevel: 0, quote: false });
  return out;
}

/** Literal typed text: paragraphs split on blank lines, line breaks kept. */
export function plainTextToDocxBlocks(text: string): DocxBlock[] {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const out: DocxBlock[] = [];
  for (const paragraph of normalized.split(/\n[ \t]*\n/)) {
    if (paragraph.trim().length === 0) {
      continue;
    }
    const runs: TextRun[] = [];
    paragraph.split("\n").forEach((line, index) => {
      if (index > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      runs.push(new TextRun({ text: xmlSafeText(line), font: BODY_FONT, size: 22 }));
    });
    out.push(new Paragraph({ spacing: { after: 160 }, children: runs }));
  }
  return out;
}

/** Pixel size of PNG / JPEG / GIF / BMP / WebP bytes, or null. */
export function imageDimensions(
  bytes: Uint8Array,
): { readonly type: "png" | "jpg" | "gif" | "bmp"; readonly width: number; readonly height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { type: "png", width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { type: "gif", width: view.getUint16(6, true), height: view.getUint16(8, true) };
  }
  if (bytes.length >= 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return { type: "bmp", width: Math.abs(view.getInt32(18, true)), height: Math.abs(view.getInt32(22, true)) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1] ?? 0;
      const length = view.getUint16(offset + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { type: "jpg", width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) };
      }
      offset += 2 + length;
    }
  }
  return null;
}
