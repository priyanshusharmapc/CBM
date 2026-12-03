/**
 * Conversation.docx: the beautified reading copy (Output Set v2, spec 05
 * section 43.7, REQ-OUT-027/029/032). One design, approved by the owner on
 * 2026-11-28:
 * - a pale title band with a green edge (model line, title, date and turns);
 * - a centred "TURN N" marker (Heading 2, bookmark turn-N) above each exchange;
 * - "You" on the right with the prompt in a soft green bubble;
 * - "ChatGPT · model" on the left with the reply as plain text;
 * - a small footer with the title and "page / pages".
 * There is no Contents list and no number on the speaker labels.
 *
 * Direct structural OOXML through dolanmiu/docx; HTML is never emitted or
 * converted. Conversation - Full Fidelity.docx is retired (section 43.1).
 */
import {
  AlignmentType,
  BookmarkEnd,
  BookmarkStart,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from "docx";

import type {
  NormalizedAssetReference,
  NormalizedCitationReference,
  NormalizedConversation,
} from "../domain/normalized-content.js";
import {
  codeBlocks,
  createDocxNumbering,
  imageDimensions,
  markdownToDocxBlocks,
  READING_CONTENT_WIDTH_DXA,
  type DocxBlock,
  type DocxNumberingState,
} from "./docx-markdown.js";
import {
  assetEvidenceFor,
  readingAssetFacts,
  type RenderPresentation,
} from "./presentation.js";
import {
  buildReadingCopy,
  fileTypeLabel,
  type ReadingBlock,
  type ReadingCopy,
  type ReadingTurn,
  isReadingSourceUrl,
  READING_CITATION_PLACEHOLDER,
} from "./reading-copy.js";

export const STRUCTURAL_DOCX_VERSION = "reading-docx-4" as const;
export const STRUCTURAL_DOCX_LIBRARY = "dolanmiu/docx" as const;
export const STRUCTURAL_DOCX_LIBRARY_VERSION = "9.8.1" as const;
export const STRUCTURAL_DOCX_LICENSE = "MIT" as const;
export const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as const;
export const STANDARD_DOCX_FILENAME = "Conversation.docx" as const;
/** Retired by Output Set v2; kept only so legacy files can be recognised and removed. */
export const FULL_FIDELITY_DOCX_FILENAME =
  "Conversation - Full Fidelity.docx" as const;

export type StructuralDocxProfile = "standard";

export interface StructuralDocxInput {
  readonly conversation: NormalizedConversation;
  /** Only the reading copy exists; the field is accepted for call-site compatibility. */
  readonly profile?: StructuralDocxProfile;
  readonly title: string | null;
  readonly presentation?: RenderPresentation;
}

const FIXED_DOCUMENT_TIME_MS = Date.UTC(2020, 0, 1);
const RANDOM_SEED = 0x1a2b3c4d;

// A4 portrait, 2 cm margins.
const PAGE_WIDTH_DXA = 11906;
const PAGE_HEIGHT_DXA = 16838;
const MARGIN_DXA = 1134;
const FULL = READING_CONTENT_WIDTH_DXA;
const DXA_PER_PX = 1440 / 96;

const UI_FONT = "Calibri";
const TEXT = "1F2328";
const MUTED = "6E7781";
const LINK = "0969DA";
const ACCENT = "10A37F";
const NONE = { style: BorderStyle.NONE, size: 0, color: "auto" } as const;

const TITLE_COLOR = "0F3D2E";
const TITLE_SIZE = 52;
/** Reply heading sizes (half-points); reply headings start at level 3. */
const HEADING_SIZES = { h3: 34, h4: 29, h5: 25, h6: 23 } as const;
/** Width of the user's bubble (long prompts take the full width). */
const BUBBLE_WIDTH = Math.round(FULL * 0.7);

export async function renderStructuralDocx(
  input: StructuralDocxInput,
): Promise<Uint8Array> {
  const bufferPromise = withDeterministicDocumentGlobals(() => {
    const numbering = createDocxNumbering();
    const copy = buildReadingCopy({
      conversation: input.conversation,
      title: input.title,
      ...(input.presentation === undefined ? {} : { presentation: input.presentation }),
    });
    const children: DocxBlock[] = [];
    renderHeader(copy, children);
    copy.turns.forEach((turn, index) => {
      renderTurn(copy, turn, index, numbering, input.presentation, children);
    });
    if (copy.turns.length === 0) {
      children.push(new Paragraph({ children: [run("This conversation has no visible messages.", { color: MUTED })] }));
    }
    const { h3, h4, h5, h6 } = HEADING_SIZES;
    const heading = (size: number, before: number) => ({
      run: { font: UI_FONT, size, bold: true, italics: false, color: TEXT },
      paragraph: { spacing: { before, after: 100 } },
    });
    const document = new Document({
      title: xmlSafe(copy.header.title),
      subject: "ChatGPT conversation",
      creator: "ChatGPT Backup Manager",
      description: "Reading copy",
      numbering: { config: numbering.config },
      styles: {
        default: {
          document: {
            run: { font: UI_FONT, size: 22, color: TEXT },
            paragraph: { spacing: { line: 288, after: 140 } },
          },
          heading1: { run: { font: UI_FONT, size: TITLE_SIZE, bold: true, color: TITLE_COLOR }, paragraph: { spacing: { before: 0, after: 80 } } },
          heading2: heading(h3 + 4, 320),
          heading3: heading(h3, 320),
          heading4: heading(h4, 260),
          heading5: heading(h5, 220),
          heading6: heading(h6, 200),
        },
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: PAGE_WIDTH_DXA, height: PAGE_HEIGHT_DXA },
              margin: { top: MARGIN_DXA, right: MARGIN_DXA, bottom: MARGIN_DXA, left: MARGIN_DXA, header: 567, footer: 567 },
            },
          },
          footers: { default: footer(copy) },
          children,
        },
      ],
    });
    return Packer.toArrayBuffer(document);
  });
  return new Uint8Array(await bufferPromise);
}

/* ------------------------------------------------------------------------ */
/* Small building blocks                                                     */
/* ------------------------------------------------------------------------ */

function run(
  text: string,
  options: { readonly size?: number; readonly bold?: boolean; readonly italics?: boolean; readonly color?: string; readonly font?: string; readonly spacing?: number } = {},
): TextRun {
  return new TextRun({
    text: xmlSafe(text),
    font: options.font ?? UI_FONT,
    size: options.size ?? 22,
    ...(options.bold === undefined ? {} : { bold: options.bold }),
    ...(options.italics === undefined ? {} : { italics: options.italics }),
    ...(options.spacing === undefined ? {} : { characterSpacing: options.spacing }),
    color: options.color ?? TEXT,
  });
}

function textWithBreaks(
  text: string,
  options: { readonly color?: string; readonly font?: string; readonly size?: number; readonly italics?: boolean } = {},
): TextRun[] {
  const lines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").replace(/\n+$/, "").split("\n");
  const runs: TextRun[] = [];
  lines.forEach((line, index) => {
    if (index > 0) {
      runs.push(new TextRun({ break: 1 }));
    }
    if (line.length > 0) {
      runs.push(run(line, options));
    }
  });
  return runs;
}

/** A single-cell layout table: a padded panel placed left or right. */
function panel(
  children: readonly DocxBlock[],
  options: {
    readonly align: "left" | "right" | "center";
    readonly width: number;
    readonly fill?: string;
    readonly leftBar?: { readonly size: number; readonly color: string };
    readonly margins: { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number };
    /**
     * One row per block: long panels then break between rows like ordinary
     * text. (A single row whose first paragraphs are "keep with next" makes
     * Word move the whole row to a new page.)
     */
    readonly rowPerBlock?: boolean;
    /** Keep a short panel on one page. */
    readonly cantSplit?: boolean;
  },
): Table {
  const cell = (content: readonly DocxBlock[], top: number, bottom: number): TableCell =>
    new TableCell({
      width: { size: options.width, type: WidthType.DXA },
      margins: { ...options.margins, top, bottom },
      ...(options.fill === undefined ? {} : { shading: { type: "clear" as const, fill: options.fill, color: "auto" } }),
      borders: {
        top: NONE,
        bottom: NONE,
        right: NONE,
        left: options.leftBar === undefined ? NONE : { style: BorderStyle.SINGLE, size: options.leftBar.size, color: options.leftBar.color },
      },
      children: content.length === 0 ? [new Paragraph({ children: [] })] : [...content],
    });
  const groups = options.rowPerBlock === true && children.length > 1 ? children.map((block) => [block]) : [children];
  return new Table({
    alignment: options.align === "right" ? AlignmentType.RIGHT : options.align === "center" ? AlignmentType.CENTER : AlignmentType.LEFT,
    width: { size: options.width, type: WidthType.DXA },
    columnWidths: [options.width],
    layout: TableLayoutType.FIXED,
    borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
    rows: groups.map(
      (group, index) =>
        new TableRow({
          ...(options.cantSplit === true ? { cantSplit: true } : {}),
          children: [
            cell(group, index === 0 ? options.margins.top : 0, index === groups.length - 1 ? options.margins.bottom : 0),
          ],
        }),
    ),
  });
}

function spacer(after: number): Paragraph {
  return new Paragraph({ spacing: { before: 0, after, line: 120 }, children: [] });
}

function relativeTarget(relpath: string): string {
  return relpath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/* ------------------------------------------------------------------------ */
/* Header and footer                                                         */
/* ------------------------------------------------------------------------ */

/** Date, turn count and Project; the model is already on the band's top line. */
function metaParts(copy: ReadingCopy): string[] {
  const parts: string[] = [];
  if (copy.header.date !== null) {
    parts.push(copy.header.date);
  }
  parts.push(`${String(copy.header.turnCount)} ${copy.header.turnCount === 1 ? "turn" : "turns"}`);
  if (copy.header.projectName !== null && copy.header.projectName.trim().length > 0) {
    parts.push(`Project: ${copy.header.projectName.trim()}`);
  }
  return parts;
}

/** The title band: a pale panel with a strong green edge. */
function renderHeader(copy: ReadingCopy, children: DocxBlock[]): void {
  const models = copy.header.models.join(", ");
  children.push(
    panel(
      [
        new Paragraph({
          spacing: { after: 100 },
          children: [run(`CHATGPT${models.length > 0 ? `  ·  ${models.toUpperCase()}` : ""}`, { size: 15, bold: true, color: ACCENT, spacing: 40 })],
        }),
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          keepNext: true,
          spacing: { before: 0, after: 120 },
          children: [run(copy.header.title, { size: TITLE_SIZE, bold: true, color: TITLE_COLOR })],
        }),
        new Paragraph({ spacing: { after: 0 }, children: [run(metaParts(copy).join("   ·   "), { size: 18, color: "4B6B5E" })] }),
      ],
      { align: "left", width: FULL, fill: "EEF7F2", leftBar: { size: 48, color: ACCENT }, margins: { top: 360, bottom: 360, left: 420, right: 420 } },
    ),
    spacer(300),
  );
}

function footer(copy: ReadingCopy): Footer {
  const page = [
    new TextRun({ children: [PageNumber.CURRENT], size: 16, font: UI_FONT, color: MUTED }),
    new TextRun({ text: " / ", size: 16, font: UI_FONT, color: MUTED }),
    new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, font: UI_FONT, color: MUTED }),
  ];
  return new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [run(`${copy.header.title}   ·   `, { size: 16, color: MUTED }), ...page],
      }),
    ],
  });
}

/* ------------------------------------------------------------------------ */
/* Turns                                                                     */
/* ------------------------------------------------------------------------ */

/**
 * The turn marker is a Heading 2 so Word's Navigation Pane lists every turn
 * (and the reply's own sections under it). It carries the turn-N bookmark.
 */
function turnHeading(turnNumber: number, first: boolean): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    alignment: AlignmentType.CENTER,
    keepNext: true,
    keepLines: true,
    spacing: { before: first ? 60 : 520, after: 240 },
    // Explicit bookmark ids (the turn number) keep the package reproducible;
    // the library's Bookmark draws ids from a process-wide counter.
    children: [
      new BookmarkStart(`turn-${String(turnNumber)}`, turnNumber),
      run(`—   TURN ${String(turnNumber)}   —`, { size: 15, bold: true, color: ACCENT, spacing: 30 }),
      new BookmarkEnd(turnNumber),
    ],
  });
}

/** "● You" (right) or "● ChatGPT · model" (left), kept with what follows. */
function speakerLine(
  name: string,
  options: { readonly color: string; readonly detail?: string; readonly align?: "left" | "right"; readonly after?: number },
): Paragraph {
  const detail = options.detail !== undefined && options.detail.length > 0 ? [run(`  ·  ${options.detail}`, { size: 16, color: MUTED })] : [];
  return new Paragraph({
    alignment: options.align === "right" ? AlignmentType.RIGHT : AlignmentType.LEFT,
    keepNext: true,
    keepLines: true,
    spacing: { before: 0, after: options.after ?? 80 },
    children: [run("● ", { size: 16, color: ACCENT }), run(name, { size: 19, bold: true, color: options.color }), ...detail],
  });
}

interface BubbleStyle {
  readonly width: number;
  readonly fill: string;
  readonly text: string;
  readonly link: string;
  readonly muted: string;
}

const LONG_PROMPT_LINES = 18;
const LONG_PROMPT_CHARACTERS = 1200;
const SHORT_PROMPT_LINES = 15;

function promptLineCount(turn: ReadingTurn): { readonly lines: number; readonly characters: number } {
  let lines = 0;
  let characters = 0;
  for (const block of turn.promptBlocks) {
    if (block.kind === "prompt-text") {
      lines += block.text.split("\n").length;
      characters += block.text.length;
    } else {
      lines += 3;
    }
  }
  return { lines, characters };
}

/** The user's prompt as a right-hand bubble: files and images first, then the text. */
function promptBubble(
  turn: ReadingTurn,
  style: BubbleStyle,
  presentation: RenderPresentation | undefined,
): Table {
  // Long prompts take the full width so a pasted document stays readable;
  // short prompts never split across a page break.
  const size = promptLineCount(turn);
  const long = size.lines > LONG_PROMPT_LINES || size.characters > LONG_PROMPT_CHARACTERS;
  const width = long ? FULL : style.width;
  const inner: DocxBlock[] = [];
  const innerWidthPx = Math.floor((width - 440) / DXA_PER_PX);
  const ordered = [
    ...turn.promptBlocks.filter((block) => block.kind !== "prompt-text"),
    ...turn.promptBlocks.filter((block) => block.kind === "prompt-text"),
  ];
  ordered.forEach((block, index) => {
    const last = index === ordered.length - 1;
    switch (block.kind) {
      case "prompt-text":
        inner.push(new Paragraph({ spacing: { before: 0, after: last ? 0 : 120 }, children: textWithBreaks(block.text, { color: style.text }) }));
        return;
      case "image": {
        const image = imageRun(block.block.asset, block.block.altText, presentation, innerWidthPx);
        const caption = block.block.caption;
        inner.push(
          new Paragraph({
            spacing: { before: 0, after: caption ? 60 : last ? 0 : 120 },
            children: image === null ? fileLine(block.block.asset, presentation, "Image", style) : [image],
          }),
        );
        if (caption) {
          inner.push(new Paragraph({
            spacing: { before: 0, after: last ? 0 : 120 },
            children: textWithBreaks(caption, { size: 16, italics: true, color: style.muted }),
          }));
        }
        return;
      }
      case "attachment":
        inner.push(new Paragraph({ spacing: { before: 0, after: last ? 0 : 100 }, children: fileLine(block.asset, presentation, "Attachment", style) }));
        return;
      case "audio":
        if (block.block.asset !== null) {
          inner.push(new Paragraph({ spacing: { after: 80 }, children: fileLine(block.block.asset, presentation, "Voice message", style) }));
        }
        if (block.block.transcript !== null) {
          inner.push(new Paragraph({ spacing: { after: last ? 0 : 120 }, children: textWithBreaks(block.block.transcript, { color: style.text }) }));
        }
        return;
      case "video":
        inner.push(new Paragraph({ spacing: { after: last ? 0 : 100 }, children: fileLine(block.block.asset, presentation, "Video", style) }));
        return;
      default:
        return;
    }
  });
  return panel(inner, {
    align: "right",
    width,
    fill: style.fill,
    margins: { top: 170, bottom: 170, left: 240, right: 240 },
    cantSplit: size.lines <= SHORT_PROMPT_LINES,
  });
}

/** One line for a file inside a prompt bubble: a small label, the linked name, then type and size. */
function fileLine(
  asset: NormalizedAssetReference,
  presentation: RenderPresentation | undefined,
  label: string,
  style: BubbleStyle,
): ParagraphChild[] {
  const evidence = assetEvidenceFor(presentation, asset);
  const facts = readingAssetFacts(asset, evidence);
  const name = facts.name ?? evidence?.relpath.split("/").pop() ?? label;
  const nameRun = run(name, { size: 20, bold: true, color: evidence === null ? style.text : style.link });
  const details = [fileTypeLabel(facts.name, facts.mimeType), facts.size].filter((part): part is string => part !== null);
  return [
    run(`${label}   `, { size: 15, color: style.muted }),
    evidence === null ? nameRun : new ExternalHyperlink({ link: relativeTarget(evidence.relpath), children: [nameRun] }),
    ...(details.length === 0 ? [] : [run(`   ${details.join(" · ")}`, { size: 16, color: style.muted })]),
  ];
}

function imageRun(
  asset: NormalizedAssetReference,
  altText: string | null,
  presentation: RenderPresentation | undefined,
  maxWidthPx: number,
): ImageRun | null {
  const evidence = assetEvidenceFor(presentation, asset);
  const bytes = evidence?.bytes;
  const size = bytes === undefined ? null : imageDimensions(bytes);
  if (evidence === null || bytes === undefined || size === null || size.width <= 0 || size.height <= 0) {
    return null;
  }
  const scale = Math.min(1, maxWidthPx / size.width);
  const storedLeaf = evidence.relpath.split("/").pop();
  const name = evidence.originalName ?? asset.originalName ?? (storedLeaf !== undefined && storedLeaf.length > 0 ? storedLeaf : "image");
  return new ImageRun({
    type: size.type,
    data: bytes,
    transformation: { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) },
    altText: { name: xmlSafe(name), title: xmlSafe(name), description: xmlSafe(altText ?? name) },
  });
}

/** A picture up to this height (about 9.5 cm) is kept on one page with its note. */
const KEEP_IMAGE_MAX_HEIGHT_PX = 360;
const KEEP_NOTE_MAX_CHARACTERS = 160;

/** Rendered height of an embedded picture in CSS pixels, or Infinity when it is not embedded. */
function scaledImageHeightPx(
  asset: NormalizedAssetReference,
  presentation: RenderPresentation | undefined,
  maxWidthPx: number,
): number {
  const bytes = assetEvidenceFor(presentation, asset)?.bytes;
  const size = bytes === undefined ? null : imageDimensions(bytes);
  if (size === null || size.width <= 0 || size.height <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.max(1, Math.round(size.height * Math.min(1, maxWidthPx / size.width)));
}

function renderTurn(
  copy: ReadingCopy,
  turn: ReadingTurn,
  index: number,
  numbering: DocxNumberingState,
  presentation: RenderPresentation | undefined,
  children: DocxBlock[],
): void {
  const number = turn.turnNumber;
  const replies: DocxBlock[] = [];
  for (const block of turn.replyBlocks) {
    renderReplyBlock(block, numbering, presentation, replies);
  }
  if (number !== null) {
    children.push(
      turnHeading(number, index === 0),
      speakerLine("You", { color: "0E6B4F", align: "right" }),
      promptBubble(turn, { width: BUBBLE_WIDTH, fill: "E7F5EE", text: TEXT, link: LINK, muted: MUTED }, presentation),
      spacer(260),
    );
  }
  if (replies.length > 0) {
    children.push(speakerLine("ChatGPT", { color: TEXT, detail: copy.header.models.join(", "), after: 100 }), ...replies);
  }
}

function docTitle(title: string): Paragraph {
  return new Paragraph({ heading: HeadingLevel.HEADING_3, keepNext: true, children: [run(title, { size: 30, bold: true })] });
}

function renderReplyBlock(
  block: ReadingBlock,
  numbering: DocxNumberingState,
  presentation: RenderPresentation | undefined,
  children: DocxBlock[],
): void {
  const markdown = (text: string, headingOffset: number, citationMarker?: RegExp) =>
    markdownToDocxBlocks(text, numbering, {
      headingOffset,
      contentWidth: FULL,
      bodyFont: UI_FONT,
      headingFont: UI_FONT,
      sectionRules: true,
      ...(citationMarker === undefined ? {} : { citationMarker }),
    });
  switch (block.kind) {
    case "reply-markdown":
      children.push(...markdown(block.text, 2, READING_CITATION_PLACEHOLDER));
      return;
    case "document":
      children.push(docTitle(block.title));
      children.push(...(block.language === null ? markdown(block.content, 3) : codeBlocks(block.content, block.language)));
      return;
    case "image": {
      const maxWidthPx = Math.floor((FULL / DXA_PER_PX) * 0.75);
      const image = imageRun(block.block.asset, block.block.altText, presentation, maxWidthPx);
      const note = [block.block.caption, block.generated ? "Generated by ChatGPT" : null].filter((part): part is string => part !== null);
      // Bounded pagination: a compact picture and its one-line note stay on
      // one page, so the note is never stranded alone at the top of the next
      // page. A tall picture or a long note flows normally, so a large
      // keep-together group can never leave a big gap behind.
      const noteText = note.join("  ·  ");
      const keepGroup =
        image !== null &&
        note.length > 0 &&
        !/[\r\n]/.test(noteText) &&
        noteText.length <= KEEP_NOTE_MAX_CHARACTERS &&
        scaledImageHeightPx(block.block.asset, presentation, maxWidthPx) <= KEEP_IMAGE_MAX_HEIGHT_PX;
      children.push(
        image === null
          ? new Paragraph({ children: replyFileLine(block.block.asset, presentation, "Image") })
          : new Paragraph({
              spacing: { before: 60, after: 60 },
              ...(keepGroup ? { keepNext: true, keepLines: true } : {}),
              children: [image],
            }),
      );
      if (note.length > 0) {
        children.push(
          new Paragraph({
            spacing: { after: 160 },
            ...(keepGroup ? { keepLines: true } : {}),
            children: [run(noteText, { size: 16, italics: true, color: MUTED })],
          }),
        );
      }
      return;
    }
    case "attachment":
      children.push(new Paragraph({ children: replyFileLine(block.asset, presentation, "File") }));
      return;
    case "audio":
      if (block.block.asset !== null) {
        children.push(new Paragraph({ children: replyFileLine(block.block.asset, presentation, "Voice message") }));
      }
      if (block.block.transcript !== null) {
        children.push(...markdown(block.block.transcript, 2));
      }
      return;
    case "video":
      children.push(new Paragraph({ children: replyFileLine(block.block.asset, presentation, "Video") }));
      if (block.block.description !== null) {
        children.push(new Paragraph({ children: [run(block.block.description)] }));
      }
      return;
    case "artifact":
      children.push(docTitle(block.block.title ?? "Document"));
      if (typeof block.block.rawPayload === "string" && block.block.rawPayload.trim().length > 0) {
        children.push(...markdown(block.block.rawPayload, 3));
      }
      return;
    case "deep-research":
      if (block.block.title !== null) {
        children.push(docTitle(block.block.title));
      }
      if (block.block.content !== null) {
        children.push(...markdown(block.block.content, 3));
      }
      renderSources(block.block.sources, children);
      return;
    case "sources":
      renderSources(block.sources, children);
      return;
    default:
      return;
  }
}

function replyFileLine(
  asset: NormalizedAssetReference,
  presentation: RenderPresentation | undefined,
  label: string,
): ParagraphChild[] {
  const evidence = assetEvidenceFor(presentation, asset);
  const facts = readingAssetFacts(asset, evidence);
  const name = facts.name ?? evidence?.relpath.split("/").pop() ?? label;
  const nameRun = run(name, { size: 20, bold: true, color: evidence === null ? TEXT : LINK });
  const details = [fileTypeLabel(facts.name, facts.mimeType), facts.size].filter((part): part is string => part !== null);
  return [
    run(`${label}   `, { size: 15, color: MUTED }),
    evidence === null ? nameRun : new ExternalHyperlink({ link: relativeTarget(evidence.relpath), children: [nameRun] }),
    ...(details.length === 0 ? [] : [run(`   ${details.join(" · ")}`, { size: 16, color: MUTED })]),
  ];
}

function sourceHost(url: string): string | null {
  try {
    return new URL(url).host.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** A small numbered source list under the reply. */
function renderSources(sources: readonly NormalizedCitationReference[], children: DocxBlock[]): void {
  const usable = sources.filter((source) => isReadingSourceUrl(source.url));
  if (usable.length === 0) {
    return;
  }
  children.push(new Paragraph({ keepNext: true, spacing: { before: 160, after: 40 }, children: [run("Sources", { size: 17, bold: true, color: MUTED })] }));
  usable.forEach((source, index) => {
    const label = source.title ?? sourceHost(source.url!) ?? source.url!;
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 20 },
        children: [
          run(`${String(index + 1)}. `, { size: 17, color: MUTED }),
          new ExternalHyperlink({ link: source.url!, children: [run(label, { size: 17, color: LINK })] }),
        ],
      }),
    );
  });
}

/* ------------------------------------------------------------------------ */
/* Determinism                                                               */
/* ------------------------------------------------------------------------ */

function xmlSafe(text: string): string {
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
      safe += "�";
    }
  }
  return safe;
}

function withDeterministicDocumentGlobals<T>(
  produce: () => T,
): T {
  const originalDate = Date;
  const originalRandom = Math.random;
  let seed = RANDOM_SEED;
  function FixedDate(this: Date, ...args: unknown[]): Date {
    if (!new.target) {
      return new originalDate(FIXED_DOCUMENT_TIME_MS);
    }
    if (args.length === 0) {
      return new originalDate(FIXED_DOCUMENT_TIME_MS);
    }
    return new originalDate(
      ...(args as ConstructorParameters<DateConstructor>),
    );
  }
  FixedDate.now = () => FIXED_DOCUMENT_TIME_MS;
  FixedDate.parse = originalDate.parse.bind(originalDate);
  FixedDate.UTC = originalDate.UTC.bind(originalDate);
  FixedDate.prototype = originalDate.prototype;
  Object.setPrototypeOf(FixedDate, originalDate);
  const patchedRandom = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const scope = globalThis as { Date: DateConstructor };
  scope.Date = FixedDate as unknown as DateConstructor;
  Math.random = patchedRandom;
  try {
    return produce();
  } finally {
    scope.Date = originalDate;
    Math.random = originalRandom;
  }
}
