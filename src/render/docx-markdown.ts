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

import { highlightCode, type CodeTokenKind } from "./code-highlight.js";
import { latexToOmml } from "./omml.js";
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
/** A4 portrait with 2 cm margins (reading copy, spec 05 section 43.7). */
export const READING_CONTENT_WIDTH_DXA = 11906 - 2 * 1134;
/** Set per conversion (markdownToDocxBlocks options) so replies can sit inside a narrower panel. */
let CONTENT_WIDTH_DXA: number = READING_CONTENT_WIDTH_DXA;
let BODY_FONT = "Calibri";
let HEADING_FONT = "Calibri";
/** Colour emoji in Word (Calibri has no emoji glyphs). */
const EMOJI_FONT = "Segoe UI Emoji";
const EMOJI = /(\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:️|\p{Emoji_Modifier}|‍\p{Extended_Pictographic}️?)*)/u;
const CODE_FONT = "Consolas";
const MATH_FONT = "Cambria Math";
const THIN = { style: BorderStyle.SINGLE, size: 4, color: "CCCCCC" } as const;

interface MdNode {
  readonly type: string;
  readonly position?: {
    readonly start: { readonly offset: number; readonly line: number };
    readonly end: { readonly line: number };
  };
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
  readonly inLink?: boolean;
  /** Heading text takes its size from the heading style, not the body size. */
  readonly inHeading?: boolean;
}

interface Ctx {
  readonly numbering: DocxNumberingState;
  readonly source: string;
  readonly maths: readonly { readonly tex: string; readonly display: boolean }[];
  readonly open: string;
  readonly close: string;
  readonly citationMarker?: RegExp;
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

function nextOrdered(
  state: DocxNumberingState,
  start: number,
  listLevel = 0,
): string {
  const reference = `structural-ordered-${String(state.orderedSerial)}`;
  state.orderedSerial += 1;
  // A nested ordered list uses its own reference at its own level, so the
  // start value belongs on that level (not level 0).
  const levels = listLevels(true).map((level, index) =>
    index === listLevel && start !== 1 ? { ...level, start } : level,
  );
  state.config.push({ reference, levels });
  return reference;
}

function headingFor(depth: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  // Spec 05 43.6/43.7: reply headings are demoted two levels (H1 -> H3,
  // clamped at H6), so the outline reads title (H1) > turn (H2) > reply (H3+).
  if (depth <= 3) {
    return HeadingLevel.HEADING_3;
  }
  if (depth === 4) {
    return HeadingLevel.HEADING_4;
  }
  if (depth === 5) {
    return HeadingLevel.HEADING_5;
  }
  return HeadingLevel.HEADING_6;
}

function textRuns(text: string, style: RunStyle, ctx: Ctx): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  const mathPattern = ctx.open + "(\\d+)" + ctx.close;
  const pattern = new RegExp(ctx.citationMarker === undefined
    ? mathPattern : mathPattern + "|" + ctx.citationMarker.source, "g");
  let last = 0;
  const push = (value: string): void => {
    const lines = value.split("\n");
    lines.forEach((line, index) => {
      if (index > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      for (const piece of line.split(EMOJI)) {
        if (piece.length === 0) {
          continue;
        }
        runs.push(
          new TextRun({
            text: xmlSafeText(piece),
            font: EMOJI.test(piece) && piece.length <= 16 ? EMOJI_FONT : style.inHeading === true ? HEADING_FONT : BODY_FONT,
            ...(style.inHeading === true ? {} : { size: 22 }),
            ...(style.bold === undefined ? {} : { bold: style.bold }),
            ...(style.italics === undefined ? {} : { italics: style.italics }),
            ...(style.strike === undefined ? {} : { strike: style.strike }),
          }),
        );
      }
    });
  };
  for (const match of text.matchAll(pattern)) {
    push(text.slice(last, match.index));
    const math = ctx.maths[Number(match[1])];
    if (match[2] !== undefined) {
      runs.push(new TextRun({ text: match[2], superScript: true, font: BODY_FONT }));
    } else if (math !== undefined) {
      // Display math inside a running paragraph sits on its own line.
      if (math.display && runs.length > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      runs.push(mathRun(math.tex, style, false));
      if (math.display) {
        runs.push(new TextRun({ break: 1 }));
      }
    }
    last = (match.index ?? 0) + match[0].length;
  }
  push(text.slice(last));
  return runs;
}

/** Formulas the last render could not convert (REQ-OUT-029 fallback accounting). */
let equationFallbacks = 0;

export function takeEquationFallbackCount(): number {
  const count = equationFallbacks;
  equationFallbacks = 0;
  return count;
}

/** Native Word equation for the LaTeX source, or its source in a math font. */
function mathRun(tex: string, style: RunStyle = {}, display = false): ParagraphChild {
  // Bold Markdown around a formula (**$x^2$**) must stay bold: the equation
  // carries it in its math run style (m:sty "b"), not in a Word run. \mathbf
  // keeps the structure (superscripts, fractions); \boldsymbol was tried and
  // flattens x^2 to the plain text "x2".
  const native =
    (style.bold === true ? latexToOmml(`\\mathbf{${tex}}`, display) : null) ??
    latexToOmml(tex, display);
  if (native !== null) {
    return native.component as unknown as ParagraphChild;
  }
  equationFallbacks += 1;
  return mathSourceRun(tex, style);
}

function mathSourceRun(tex: string, style: RunStyle = {}): TextRun {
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
        if (isSafeHyperlink(url)) {
          runs.push(
            new ExternalHyperlink({
              link: url,
              children: safeHyperlinkChildren(node, style, ctx),
            }),
          );
        } else {
          const label = inlines(node.children ?? [], style, ctx);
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
        if (isSafeHyperlink(url) && style.inLink !== true) {
          runs.push(new ExternalHyperlink({ link: url, children: [hyperlinkRun(url)] }));
        } else if (url.length > 0) {
          runs.push(new TextRun({
            text: xmlSafeText(url),
            font: BODY_FONT,
            size: 22,
            ...(isSafeHyperlink(url) ? { style: "Hyperlink" } : {}),
          }));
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

function linkLabelNeedsStructure(node: MdNode, ctx: Ctx): boolean {
  if (node.type === "image") {
    return true;
  }
  if (
    node.value !== undefined &&
    (node.value.includes(ctx.open) || node.value.includes(ctx.close))
  ) {
    return true;
  }
  return (node.children ?? []).some((child) => linkLabelNeedsStructure(child, ctx));
}

/**
 * Hyperlink text run. The font and size are explicit so a link never falls
 * back to the reader's default face (LibreOffice showed Times New Roman).
 */
export function hyperlinkRun(text: string, style: RunStyle = {}): TextRun {
  return new TextRun({
    text: xmlSafeText(text),
    style: "Hyperlink",
    font: BODY_FONT,
    size: 22,
    ...(style.bold === true ? { bold: true } : {}),
    ...(style.italics === true ? { italics: true } : {}),
    ...(style.strike === true ? { strike: true } : {}),
  });
}

function safeHyperlinkChildren(
  node: MdNode,
  style: RunStyle,
  ctx: Ctx,
): ParagraphChild[] {
  const url = node.url ?? "";
  const structured = inlines(node.children ?? [], { ...style, inLink: true }, ctx);
  if (!linkLabelNeedsStructure(node, ctx)) {
    const plain = plainOf(node);
    return plain.length === 0
      ? [hyperlinkRun(url)]
      : [hyperlinkRun(plain, style)];
  }
  if (structured.length === 0) {
    return [hyperlinkRun(url)];
  }
  return structured;
}

export function codeBlocks(
  code: string,
  language: string | null,
  indentLeft?: number,
): DocxBlock[] {
  const indent = indentLeft === undefined || indentLeft <= 0
    ? {}
    : { indent: { left: indentLeft } };
  const label = language === null || language.trim().length === 0 ? "Code" : `Code · ${language}`;
  const runs: TextRun[] = [];
  // Syntax colouring is presentation only; the run texts concatenate back to
  // the exact code.
  for (const token of highlightCode(code, language)) {
    token.text.split("\n").forEach((line, index) => {
      if (index > 0) {
        runs.push(new TextRun({ break: 1 }));
      }
      if (line.length > 0) {
        runs.push(
          new TextRun({
            text: xmlSafeText(line),
            font: CODE_FONT,
            size: 19,
            color: CODE_COLORS[token.kind],
            ...(token.kind === "comment" ? { italics: true } : {}),
          }),
        );
      }
    });
  }
  if (runs.length === 0) {
    runs.push(new TextRun({ text: "", font: CODE_FONT, size: 19 }));
  }
  return [
    new Paragraph({
      spacing: { before: 160, after: 0 },
      keepNext: true,
      ...indent,
      shading: { type: "clear", fill: "EAEEF2" },
      border: { top: CODE_BORDER, left: CODE_BORDER, right: CODE_BORDER },
      children: [new TextRun({ text: xmlSafeText(label), bold: true, font: BODY_FONT, size: 16, color: "57606A" })],
    }),
    new Paragraph({
      ...indent,
      shading: { type: "clear", fill: "F6F8FA" },
      border: { bottom: CODE_BORDER, left: CODE_BORDER, right: CODE_BORDER },
      spacing: { before: 0, after: 200, line: 264 },
      children: runs,
    }),
  ];
}

const CODE_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "D0D7DE", space: 4 } as const;
const TABLE_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "CFE3DA" } as const;
const CODE_COLORS: Record<CodeTokenKind, string> = {
  plain: "24292F",
  comment: "6E7781",
  string: "0A3069",
  keyword: "CF222E",
  number: "0550AE",
  literal: "0550AE",
};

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

function splitDisplayMathLines(node: MdNode, ctx: Ctx): readonly MdNode[] {
  if (node.type !== "paragraph") {
    return [node];
  }
  // A display on its own source line can still be inside an mdast
  // paragraph when the provider omitted the blank lines around it.
  const pattern = new RegExp(`^[ \\t]*${ctx.open}(\\d+)${ctx.close}[ \\t]*$`, "gm");
  const paragraphs: MdNode[] = [];
  let children: MdNode[] = [];
  const flush = (): void => {
    if (children.length > 0) {
      paragraphs.push({ type: "paragraph", children });
      children = [];
    }
  };
  for (const child of node.children ?? []) {
    if (child.type !== "text") {
      children.push(child);
      continue;
    }
    const value = child.value ?? "";
    if (!value.includes("\n")) {
      children.push(child);
      continue;
    }
    let end = 0;
    for (const match of value.matchAll(pattern)) {
      if (ctx.maths[Number(match[1])]?.display !== true) {
        continue;
      }
      const preceding = (end === 0 ? value.slice(0, match.index) : value.slice(end, match.index).trimStart()).trimEnd();
      if (preceding.length > 0) {
        children.push({ type: "text", value: preceding });
      }
      flush();
      paragraphs.push({ type: "paragraph", children: [{ type: "text", value: match[0] }] });
      end = match.index + match[0].length;
    }
    const remainder = end === 0 ? value : value.slice(end).trimStart();
    if (remainder.length > 0) {
      children.push({ type: "text", value: remainder });
    }
  }
  if (paragraphs.length === 0) {
    return [node];
  }
  flush();
  return paragraphs;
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
      ? {
          border: { left: { style: BorderStyle.SINGLE, size: 18, color: "9FD8C1", space: 10 } },
          shading: { type: "clear" as const, fill: "F5FAF7" },
        }
      : {}),
    children: children.length === 0 ? [new TextRun({ text: "", font: BODY_FONT })] : children,
  });
}

function table(node: MdNode, ctx: Ctx, indentLeft?: number): Table {
  const rows = node.children ?? [];
  // BUG-R9-20: GFM fixes the column count from the header row; excess body
  // cells are ignored and missing ones are empty.
  const width = Math.max(1, (rows[0]?.children ?? []).length);
  const indent = indentLeft === undefined || indentLeft <= 0 ? 0 : indentLeft;
  const tableWidth = CONTENT_WIDTH_DXA - indent;
  const columnWidth = Math.max(1, Math.floor(tableWidth / width));
  const align = node.align ?? [];
  const alignment = (index: number) =>
    align[index] === "center"
      ? AlignmentType.CENTER
      : align[index] === "right"
        ? AlignmentType.RIGHT
        : AlignmentType.LEFT;
  return new Table({
    width: { size: tableWidth, type: WidthType.DXA },
    ...(indent === 0 ? {} : { indent: { size: indent, type: WidthType.DXA } }),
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
            // Header row tinted; body rows banded for easier scanning.
            ...(rowIndex === 0
              ? { shading: { type: "clear" as const, fill: "E2F1EA" } }
              : rowIndex % 2 === 0
                ? { shading: { type: "clear" as const, fill: "F6FAF8" } }
                : {}),
            // A plain thin grid: cell borders carry no spacing (spacing
            // opened white gaps between cells in Word).
            borders: { top: TABLE_BORDER, bottom: TABLE_BORDER, left: TABLE_BORDER, right: TABLE_BORDER },
            children: [
              new Paragraph({
                alignment: alignment(cellIndex),
                spacing: { before: 0, after: 0 },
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
  for (const node of nodes.flatMap((child) => splitDisplayMathLines(child, ctx))) {
    const decoration: ParagraphDecoration = firstInItem && context.item !== undefined
      ? { ...context.item, quote: context.quote }
      : context.listLevel > 0
        ? { indentLeft: 720 * context.listLevel, quote: context.quote }
        : context.quote
          ? { indentLeft: 360, quote: true }
          : {};
    // Block content (code, tables, display math) nested in a list item or
    // quote lines up with that item's text instead of the page margin.
    const blockIndent =
      context.listLevel > 0 ? 720 * context.listLevel : context.quote ? 360 : undefined;
    switch (node.type) {
      case "heading":
        out.push(
          new Paragraph({
            heading: headingFor(node.depth ?? 4),
            keepNext: true,
            spacing: { before: (node as { sectionRule?: boolean }).sectionRule === true ? 360 : 200, after: 80 },
            ...((node as { sectionRule?: boolean }).sectionRule === true
              ? { border: { top: { style: BorderStyle.SINGLE, size: 4, color: "D5E3DC", space: 14 } } }
              : {}),
            children: inlines(node.children ?? [], { inHeading: true }, ctx),
          }),
        );
        break;
      case "paragraph": {
        const mathIndex = displayMathIndex(node, ctx);
        if (mathIndex !== null) {
          const math = mathRun(ctx.maths[mathIndex]?.tex ?? "", {}, decoration.numbering === undefined);
          out.push(
            decoration.numbering !== undefined
              ? // A list item whose first block is an equation keeps its
                // bullet/number; the equation sits on the item line.
                new Paragraph({
                  numbering: decoration.numbering,
                  spacing: { after: 60 },
                  children: [math],
                })
              : new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 120, after: 120 },
                  ...(blockIndent === undefined ? {} : { indent: { left: blockIndent } }),
                  children: [math],
                }),
          );
        } else {
          out.push(paragraphFor(node, ctx, decoration));
        }
        break;
      }
      case "list": {
        const ordered = node.ordered === true;
        const level = Math.min(LIST_LEVELS - 1, context.listLevel);
        let number = node.start ?? 1;
        let reference = ordered ? nextOrdered(ctx.numbering, number, level) : BULLET_REFERENCE;
        let previousEndLine: number | undefined;
        for (const item of node.children ?? []) {
          const position = item.position;
          if (ordered && position !== undefined && previousEndLine !== undefined && position.start.line > previousEndLine + 1) {
            // Markdown merges same-marker lists separated only by blank lines.
            // An explicit jump starts a new Word list. Repeated "1." is the
            // conventional Markdown shorthand for automatic numbering.
            const marker = /^(\d{1,9})[.)]/u.exec(ctx.source.slice(position.start.offset, position.start.offset + 10));
            if (marker !== null) {
              const start = Number(marker[1]);
              if (start !== 1 && start !== number) {
                number = start;
                reference = nextOrdered(ctx.numbering, start, level);
              }
            }
          }
          previousEndLine = position?.end.line;
          number += 1;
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
        out.push(...codeBlocks(node.value ?? "", node.lang === undefined || node.lang === null || node.lang.toLowerCase() === "unknown" ? null : node.lang, blockIndent));
        break;
      case "blockquote":
        blocks(node.children ?? [], ctx, out, { listLevel: context.listLevel, quote: true });
        break;
      case "table":
        out.push(table(node, ctx, blockIndent));
        break;
      case "thematicBreak":
        out.push(
          new Paragraph({
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "CFDCD6", space: 1 } },
            spacing: { before: 120, after: 240 },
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

/**
 * Pdfcrowd-style partitions: when a reply has three or more top-level
 * sections, each section heading after the first gets a thin rule above it,
 * unless the reply already separates it with its own thematic break.
 */
function markSectionHeadings(tree: MdNode): void {
  const top = tree.children ?? [];
  const depths = top.filter((node) => node.type === "heading").map((node) => node.depth ?? 6);
  if (depths.length === 0) {
    return;
  }
  const sectionDepth = Math.min(...depths);
  const sections = top.filter((node) => node.type === "heading" && node.depth === sectionDepth);
  if (sections.length < 3) {
    return;
  }
  top.forEach((node, index) => {
    if (node.type === "heading" && node.depth === sectionDepth && index > 0 && top[index - 1]?.type !== "thematicBreak") {
      (node as { sectionRule?: boolean }).sectionRule = true;
    }
  });
}

/** Renders assistant Markdown text as native DOCX blocks. */
export function markdownToDocxBlocks(
  text: string,
  numbering: DocxNumberingState,
  options: {
    readonly headingOffset?: number;
    readonly contentWidth?: number;
    readonly bodyFont?: string;
    readonly headingFont?: string;
    /** Thin rule above each top-level section heading of a long reply. */
    readonly sectionRules?: boolean;
    readonly citationMarker?: RegExp;
  } = {},
): DocxBlock[] {
  const previousWidth = CONTENT_WIDTH_DXA;
  const previousFont = BODY_FONT;
  const previousHeadingFont = HEADING_FONT;
  CONTENT_WIDTH_DXA = options.contentWidth ?? READING_CONTENT_WIDTH_DXA;
  BODY_FONT = options.bodyFont ?? "Calibri";
  HEADING_FONT = options.headingFont ?? BODY_FONT;
  try {
    return convertMarkdown(text, numbering, options);
  } finally {
    CONTENT_WIDTH_DXA = previousWidth;
    BODY_FONT = previousFont;
    HEADING_FONT = previousHeadingFont;
  }
}

function convertMarkdown(
  text: string,
  numbering: DocxNumberingState,
  options: { readonly headingOffset?: number; readonly sectionRules?: boolean; readonly citationMarker?: RegExp },
): DocxBlock[] {
  const maths: { tex: string; display: boolean }[] = [];
  let open = "\uE010";
  let close = "\uE011";
  if (text.includes(open) || text.includes(close)) {
    open = "\uE012\uE010";
    close = "\uE011\uE012";
  }
  const prepared = prepareProviderMarkdown(text, {
    ...(options.headingOffset === undefined ? {} : { headingOffset: options.headingOffset }),
    mathToken: (tex, display) => {
      maths.push({ tex, display });
      return `${open}${String(maths.length - 1)}${close}`;
    },
  });
  const tree = fromMarkdown(prepared, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  }) as unknown as MdNode;
  if (options.sectionRules === true) {
    markSectionHeadings(tree);
  }
  const out: DocxBlock[] = [];
  blocks(tree.children ?? [], {
    numbering, source: prepared, maths, open, close,
    ...(options.citationMarker === undefined ? {} : { citationMarker: options.citationMarker }),
  }, out, { listLevel: 0, quote: false });
  return out;
}

/**
 * Literal typed text: paragraphs split on blank lines, line breaks kept.
 * `box` draws the user's prompt as a tinted block with an accent bar, so
 * prompts stand apart from assistant replies.
 */
export function plainTextToDocxBlocks(
  text: string,
  options: { readonly box?: boolean } = {},
): DocxBlock[] {
  const boxed =
    options.box === true
      ? {
          shading: { type: "clear" as const, fill: "E6F4EA" },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: "2E7D4F", space: 10 },
          },
          indent: { left: 160, right: 160 },
        }
      : {};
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
    out.push(new Paragraph({ spacing: { after: 160 }, ...boxed, children: runs }));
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
