/**
 * Round 9 (BUG-R9-02/R9-03): provider message text is Markdown authored by
 * ChatGPT (assistant) or literal text typed by a person (user/tool/system).
 *
 * - `prepareProviderMarkdown` passes assistant Markdown through faithfully and
 *   only applies containment so one message cannot break the CBM document:
 *   ATX/setext headings are nested below the message heading, unterminated
 *   fences are closed, HTML-looking tags are shown as text (ChatGPT does not
 *   render raw HTML), lone `$` is escaped, and LaTeX `\(..\)` / `\[..\]`
 *   delimiters (which CommonMark would read as escaped brackets) are rewritten
 *   to `$..$` / `$$..$$` with the TeX body byte-identical.
 * - `escapePlainText` renders literal text so every character and every line
 *   break survives a CommonMark/GFM renderer.
 *
 * Both functions never touch code spans or fenced code.
 */

export const PROVIDER_MARKDOWN_VERSION = "r9-1" as const;
export const HEADING_LEVEL_OFFSET = 3;

export interface MathTokenizer {
  (tex: string, display: boolean): string;
}

export interface PrepareOptions {
  /** When set, math is replaced by the returned token instead of `$`-form. */
  readonly mathToken?: MathTokenizer;
  /**
   * BUG-R9-19: GFM footnote labels are document-global, so two messages that
   * both use `[^1]` would collide in one transcript. When set, every footnote
   * label outside code is prefixed with this scope (`[^m3-1]`).
   */
  readonly footnoteScope?: string;
  /**
   * Levels added to ATX/setext headings so they nest below the enclosing
   * CBM heading. Message bodies use HEADING_LEVEL_OFFSET; a Canvas document
   * body sits one level deeper, below its own title heading.
   */
  readonly headingOffset?: number;
}

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})(.*)$/;

export interface FenceState {
  readonly char: string;
  readonly length: number;
  readonly indent: string;
}

function fenceOpen(line: string): FenceState | null {
  const match = FENCE_OPEN.exec(line);
  if (match === null) {
    return null;
  }
  const marker = match[2] ?? "";
  const info = match[3] ?? "";
  if (marker.startsWith("`") && info.includes("`")) {
    return null;
  }
  return { char: marker[0] ?? "`", length: marker.length, indent: match[1] ?? "" };
}

function fenceCloses(line: string, fence: FenceState): boolean {
  const match = /^(\s*)(`{3,}|~{3,})\s*$/.exec(line);
  return (
    match !== null &&
    (match[2] ?? "")[0] === fence.char &&
    (match[2] ?? "").length >= fence.length
  );
}

export interface FenceChunk {
  kind: "prose" | "fence";
  lines: string[];
  closed: boolean;
  fence: FenceState | null;
}

/** Splits text into alternating prose chunks and verbatim fenced-code chunks. */
export function splitFences(text: string): FenceChunk[] {
  const lines = text.split("\n");
  const chunks: FenceChunk[] = [];
  let current: FenceChunk | null = null;
  let fence: FenceState | null = null;
  for (const line of lines) {
    if (fence !== null && current !== null) {
      current.lines.push(line);
      if (fenceCloses(line, fence)) {
        current.closed = true;
        fence = null;
        current = null;
      }
      continue;
    }
    const opened = fenceOpen(line);
    if (opened !== null) {
      fence = opened;
      current = { kind: "fence", lines: [line], closed: false, fence: opened };
      chunks.push(current);
      continue;
    }
    if (current === null || current.kind !== "prose") {
      current = { kind: "prose", lines: [], closed: true, fence: null };
      chunks.push(current);
    }
    current.lines.push(line);
  }
  return chunks;
}

const LIST_OR_BLOCK =
  /^\s*([-+*]|\d{1,9}[.)])(\s|$)|^\s*>|^\s*\||^\s*#{1,6}(\s|$)/;

function demoteHeadings(
  lines: readonly string[],
  offset: number = HEADING_LEVEL_OFFSET,
): string[] {
  const output: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const atx = /^( {0,3})(#{1,6})(?=[ \t]|$)(.*)$/.exec(line);
    if (atx !== null) {
      const level = Math.min(
        6,
        (atx[2] ?? "#").length + offset,
      );
      output.push(`${atx[1] ?? ""}${"#".repeat(level)}${atx[3] ?? ""}`);
      continue;
    }
    const next = lines[index + 1];
    const previousBlank =
      index === 0 || (lines[index - 1] ?? "").trim().length === 0;
    if (
      next !== undefined &&
      /^ {0,3}(=+|-+)[ \t]*$/.test(next) &&
      line.trim().length > 0 &&
      !LIST_OR_BLOCK.test(line) &&
      previousBlank
    ) {
      const level = Math.min(
        6,
        (next.trim().startsWith("=") ? 1 : 2) + offset,
      );
      output.push(`${"#".repeat(level)} ${line.trim()}`);
      index += 1;
      continue;
    }
    output.push(line);
  }
  return output;
}

const PUA_OPEN = "\uE200";
const PUA_SEP = "\uE202";
const PUA_CLOSE = "\uE201";

function backtickRun(text: string, index: number): number {
  let end = index;
  while (text[end] === "`") {
    end += 1;
  }
  return end - index;
}

function findClosingBackticks(
  text: string,
  from: number,
  length: number,
): number {
  let cursor = from;
  while (cursor < text.length) {
    const at = text.indexOf("`", cursor);
    if (at === -1) {
      return -1;
    }
    const run = backtickRun(text, at);
    if (run === length) {
      return at;
    }
    cursor = at + run;
  }
  return -1;
}

/** `$x$`: no space after opener, none before closer, closer not before a digit, one line. */
export function inlineDollarMathEnd(text: string, index: number): number {
  const next = text[index + 1];
  // A digit after the opener is currency (`$9`), as in the R8 reader rule.
  if (next === undefined || /\s/.test(next) || next === "$" || /[0-9]/.test(next)) {
    return -1;
  }
  for (let cursor = index + 1; cursor < text.length; cursor += 1) {
    const character = text[cursor];
    if (character === "\n") {
      return -1;
    }
    if (character === "\\") {
      cursor += 1;
      continue;
    }
    if (character === "$") {
      const before = text[cursor - 1] ?? "";
      const after = text[cursor + 1] ?? "";
      if (/\s/.test(before) || /[0-9]/.test(after)) {
        return -1;
      }
      return cursor;
    }
  }
  return -1;
}

function emitMath(
  tex: string,
  display: boolean,
  original: string,
  options: PrepareOptions,
): string {
  if (options.mathToken !== undefined) {
    return options.mathToken(tex, display);
  }
  if (display) {
    if (tex.includes("$$") || tex.trim().length === 0) {
      return original.replaceAll("\\", "\\\\");
    }
    return `$$${tex}$$`;
  }
  const trimmed = tex.trim();
  if (trimmed.length === 0 || trimmed.includes("$")) {
    return original.replaceAll("\\", "\\\\");
  }
  return `$${trimmed}$`;
}

function citationToken(body: string): string {
  const parts = body.split(PUA_SEP);
  const name = parts[0] ?? "";
  const args = parts.slice(1).filter((part) => part.length > 0);
  return `\\[${name}${args.length === 0 ? "" : `: ${args.join(", ")}`}\\]`;
}

/** Transforms one prose chunk (no fenced code inside). */
function transformProse(text: string, options: PrepareOptions): string {
  let output = "";
  let index = 0;
  while (index < text.length) {
    const character = text[index] ?? "";
    if (character === "`") {
      const run = backtickRun(text, index);
      const close = findClosingBackticks(text, index + run, run);
      if (close === -1) {
        output += text.slice(index, index + run);
        index += run;
        continue;
      }
      output += text.slice(index, close + run);
      index = close + run;
      continue;
    }
    if (character === "\\") {
      const next = text[index + 1];
      if (next === "[" || next === "(") {
        const closer = next === "[" ? "\\]" : "\\)";
        const close = text.indexOf(closer, index + 2);
        if (close !== -1) {
          const tex = text.slice(index + 2, close);
          output += emitMath(
            tex,
            next === "[",
            text.slice(index, close + 2),
            options,
          );
          index = close + 2;
          continue;
        }
      }
      output += text.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (character === "$") {
      if (text[index + 1] === "$") {
        const close = text.indexOf("$$", index + 2);
        if (close !== -1 && close > index + 2) {
          const tex = text.slice(index + 2, close);
          output +=
            options.mathToken === undefined
              ? text.slice(index, close + 2)
              : options.mathToken(tex, true);
          index = close + 2;
          continue;
        }
        output += "\\$\\$";
        index += 2;
        continue;
      }
      const end = inlineDollarMathEnd(text, index);
      if (end !== -1) {
        const tex = text.slice(index + 1, end);
        output +=
          options.mathToken === undefined
            ? text.slice(index, end + 1)
            : options.mathToken(tex, false);
        index = end + 1;
        continue;
      }
      output += "\\$";
      index += 1;
      continue;
    }
    if (character === "<") {
      const rest = text.slice(index);
      const autolink = /^<(https?:\/\/|mailto:)[^\s<>]*>/i.exec(rest);
      if (autolink !== null) {
        output += autolink[0];
        index += autolink[0].length;
        continue;
      }
      const next = text[index + 1] ?? "";
      if (/[A-Za-z/!?]/.test(next)) {
        output += "&lt;";
        index += 1;
        continue;
      }
    }
    if (character === PUA_OPEN) {
      const close = text.indexOf(PUA_CLOSE, index + 1);
      if (close !== -1) {
        output += citationToken(text.slice(index + 1, close));
        index = close + 1;
        continue;
      }
    }
    if (character === "\uE203" || character === "\uE204") {
      index += 1;
      continue;
    }
    output += character;
    index += 1;
  }
  return output;
}

interface ProseSubChunk {
  readonly kind: "prose" | "indented-code";
  readonly lines: string[];
}

function leadingColumns(line: string): number {
  let columns = 0;
  for (const ch of line) {
    if (ch === " ") {
      columns += 1;
    } else if (ch === "\t") {
      columns += 4 - (columns % 4);
    } else {
      break;
    }
  }
  return columns;
}

function listMarkerContentColumn(line: string): number | null {
  const match = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]+|$)(.*)$/.exec(line);
  if (match === null) {
    return null;
  }
  const lead = leadingColumns(match[1] ?? "");
  const markerWidth = (match[2] ?? "").length;
  const gapRaw = match[3] ?? "";
  if (gapRaw.length === 0) {
    return lead + markerWidth + 1;
  }
  // CommonMark: a gap of 5+ columns starts an indented code block inside the item.
  const gapWidth = leadingColumns((match[1] ?? "") + (match[2] ?? "") + gapRaw) - (lead + markerWidth);
  return gapWidth >= 5 ? lead + markerWidth + 1 : lead + markerWidth + gapWidth;
}

/**
 * Splits a non-fenced chunk into ordinary prose and CommonMark top-level
 * indented code blocks (4+ columns after a blank line or chunk start, outside
 * any enclosing list item). Indented code blocks must remain untouched so
 * `<tag>`, `</tag>`, `$`, and `#` survive round-trip verification verbatim.
 */
function splitIndentedCode(lines: readonly string[]): ProseSubChunk[] {
  const chunks: ProseSubChunk[] = [];
  const listStack: number[] = [];
  let current: ProseSubChunk | null = null;
  let previousBlank = true;

  const pushProse = (line: string): void => {
    if (current === null || current.kind !== "prose") {
      current = { kind: "prose", lines: [] };
      chunks.push(current);
    }
    current.lines.push(line);
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? "";
    const blank = line.trim().length === 0;

    if (blank) {
      pushProse(line);
      previousBlank = true;
      continue;
    }

    const columns = leadingColumns(line);
    while (listStack.length > 0 && columns < listStack[listStack.length - 1]!) {
      listStack.pop();
    }

    if (listStack.length === 0 && previousBlank && columns >= 4) {
      const codeLines: string[] = [line];
      const pendingBlanks: string[] = [];
      let cursor = index + 1;
      while (cursor < lines.length) {
        const next = lines[cursor] ?? "";
        if (next.trim().length === 0) {
          pendingBlanks.push(next);
          cursor += 1;
          continue;
        }
        if (leadingColumns(next) >= 4) {
          codeLines.push(...pendingBlanks, next);
          pendingBlanks.length = 0;
          cursor += 1;
          continue;
        }
        break;
      }
      chunks.push({ kind: "indented-code", lines: codeLines });
      current = null;
      if (pendingBlanks.length > 0) {
        for (const trailingBlank of pendingBlanks) {
          pushProse(trailingBlank);
        }
        previousBlank = true;
      } else {
        previousBlank = false;
      }
      index = cursor - 1;
      continue;
    }

    const markerContent = listMarkerContentColumn(line);
    if (markerContent !== null) {
      listStack.push(markerContent);
    }
    pushProse(line);
    previousBlank = false;
  }

  return chunks;
}

/** Faithful assistant Markdown with document containment. Code is untouched. */
export function prepareProviderMarkdown(
  text: string,
  options: PrepareOptions = {},
): string {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const pieces: string[] = [];
  for (const chunk of splitFences(normalized)) {
    if (chunk.kind === "fence") {
      const lines = [...chunk.lines];
      if (!chunk.closed && chunk.fence !== null) {
        while (
          lines.length > 1 &&
          (lines[lines.length - 1] ?? "").length === 0
        ) {
          lines.pop();
        }
        lines.push(
          chunk.fence.indent +
            chunk.fence.char.repeat(chunk.fence.length),
        );
      }
      pieces.push(lines.join("\n"));
      continue;
    }
    for (const sub of splitIndentedCode(chunk.lines)) {
      if (sub.kind === "indented-code") {
        pieces.push(sub.lines.join("\n"));
        continue;
      }
      const prose = demoteHeadings(
        sub.lines,
        options.headingOffset ?? HEADING_LEVEL_OFFSET,
      ).join("\n");
      pieces.push(
        transformProse(
          options.footnoteScope === undefined
            ? prose
            : scopeFootnotes(prose, options.footnoteScope),
          options,
        ),
      );
    }
  }
  return pieces.join("\n");
}

const CODE_SPAN = /(`+)[\s\S]*?[^`]\1(?!`)|(`+)\2/g;
const FOOTNOTE_LABEL = /\[\^([^\]\s]+)\]/g;

/** Prefixes GFM footnote labels outside code spans (BUG-R9-19). */
export function scopeFootnotes(text: string, scope: string): string {
  let output = "";
  let last = 0;
  for (const match of text.matchAll(CODE_SPAN)) {
    const start = match.index ?? 0;
    output += text.slice(last, start).replace(
      FOOTNOTE_LABEL,
      (_whole, label: string) => `[^${scope}-${label}]`,
    );
    output += match[0];
    last = start + match[0].length;
  }
  return output + text.slice(last).replace(
    FOOTNOTE_LABEL,
    (_whole, label: string) => `[^${scope}-${label}]`,
  );
}

const PLAIN_ESCAPE = new Set([
  "\\", "`", "*", "_", "[", "]", "<", ">", "|", "~", "$", "&", "#", "!",
]);

/**
 * Literal text for CommonMark/GFM: every character and every line break
 * renders as typed. Used for user prompts and CBM-owned metadata strings.
 */
export function escapePlainText(text: string): string {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const rendered = normalized.split("\n").map((line) => escapePlainLine(line));
  return rendered
    .map((line, index) => {
      const next = rendered[index + 1];
      return line.length > 0 && next !== undefined && next.length > 0
        ? `${line}\\`
        : line;
    })
    .join("\n");
}

const DELIMITER_ROW = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/;

/**
 * Output Set v2 reading copy (REQ-OUT-033, noise category N5): the user's
 * prompt renders exactly as typed, but only characters that would otherwise
 * create formatting are escaped, so the Markdown source stays clean. Line
 * breaks are kept with two trailing spaces (invisible) instead of a visible
 * backslash.
 */
export function escapeUserLiteral(text: string): string {
  const normalized = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const sourceLines = normalized.split("\n");
  const tableLike = sourceLines.some((line) => line.includes("|") && DELIMITER_ROW.test(line));
  const linkLike = /\]\(|\]\[|\[\^/.test(normalized);
  const rendered = sourceLines.map((line) => escapeUserLine(line.replace(/[ \t]+$/, ""), tableLike, linkLike));
  return rendered
    .map((line, index) => {
      const next = rendered[index + 1];
      return line.length > 0 && next !== undefined && next.length > 0 ? `${line}  ` : line;
    })
    .join("\n");
}

function isWordCharacter(character: string | undefined): boolean {
  return character !== undefined && /[\p{L}\p{N}]/u.test(character);
}

function escapeUserLine(line: string, tableLike: boolean, linkLike: boolean): string {
  if (line.trim().length === 0) {
    return "";
  }
  const leading = /^[ \t]*/.exec(line)?.[0] ?? "";
  const body = line.slice(leading.length);
  const characters = [...body];
  let escaped = "";
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index]!;
    const previous = characters[index - 1];
    const next = characters[index + 1];
    switch (character) {
      case "\\":
        escaped += next !== undefined && /[!-/:-@[-`{-~]/.test(next) ? "\\\\" : "\\";
        break;
      case "`":
      case "*":
      case "$":
        escaped += `\\${character}`;
        break;
      case "_":
        escaped += isWordCharacter(previous) && isWordCharacter(next) ? "_" : "\\_";
        break;
      case "~":
        escaped += next === "~" || previous === "~" ? "\\~" : "~";
        break;
      case "[":
      case "]":
        escaped += linkLike ? `\\${character}` : character;
        break;
      case "|":
        escaped += tableLike ? "\\|" : "|";
        break;
      case "<":
        escaped += next !== undefined && /[A-Za-z/!?]/.test(next) ? "\\<" : "<";
        break;
      case "&":
        escaped += /^&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/i.test(characters.slice(index).join("")) ? "\\&" : "&";
        break;
      default:
        escaped += character;
    }
  }
  // Block markers only matter at the start of a line.
  escaped = escaped
    .replace(/^(#{1,6})(?=\s|$)/, "\\$1")
    .replace(/^>/, "\\>")
    .replace(/^([-+])(?=\s|$)/, "\\$1")
    .replace(/^(=+|-+)$/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
  const indent = leading.replaceAll("\t", "    ").replaceAll(" ", "&#160;");
  return indent + escaped;
}

export function escapePlainLine(line: string): string {
  if (line.trim().length === 0) {
    return "";
  }
  const leading = /^[ \t]*/.exec(line)?.[0] ?? "";
  const body = line.slice(leading.length);
  let escaped = "";
  for (const character of body) {
    escaped += PLAIN_ESCAPE.has(character) ? `\\${character}` : character;
  }
  escaped = escaped
    .replace(/^([-+=])/, "\\$1")
    .replace(/^(\d{1,9})([.)])/, "$1\\$2");
  const indent = leading.replaceAll("\t", "    ").replaceAll(" ", "&#160;");
  return indent + escaped;
}

/**
 * Replaces `$..$` / `$$..$$` math in already-rendered CBM Markdown with
 * tokens, skipping fenced code, code spans and backslash escapes. Used by
 * renderers that parse the Markdown (offline reader, DOCX).
 */
export function maskMath(
  markdown: string,
  mathToken: MathTokenizer,
): string {
  const pieces: string[] = [];
  for (const chunk of splitFences(markdown)) {
    if (chunk.kind === "fence") {
      pieces.push(chunk.lines.join("\n"));
      continue;
    }
    for (const sub of splitIndentedCode(chunk.lines)) {
      if (sub.kind === "indented-code") {
        pieces.push(sub.lines.join("\n"));
        continue;
      }
      const text = sub.lines.join("\n");
      let output = "";
      let index = 0;
      while (index < text.length) {
        const character = text[index] ?? "";
        if (character === "`") {
          const run = backtickRun(text, index);
          const close = findClosingBackticks(text, index + run, run);
          const end = close === -1 ? index + run : close + run;
          output += text.slice(index, end);
          index = end;
          continue;
        }
        if (character === "\\") {
          output += text.slice(index, index + 2);
          index += 2;
          continue;
        }
        if (character === "$") {
          if (text[index + 1] === "$") {
            const close = text.indexOf("$$", index + 2);
            if (close !== -1 && close > index + 2) {
              output += mathToken(text.slice(index + 2, close), true);
              index = close + 2;
              continue;
            }
          } else {
            const end = inlineDollarMathEnd(text, index);
            if (end !== -1) {
              output += mathToken(text.slice(index + 1, end), false);
              index = end + 1;
              continue;
            }
          }
        }
        output += character;
        index += 1;
      }
      pieces.push(output);
    }
  }
  return pieces.join("\n");
}
