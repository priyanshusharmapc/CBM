import type { Nodes } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
/**
 * Verifier-side expectations for the Output Set v2 reading copies
 * (spec 05 sections 43.5-43.7, REQ-OUT-028/036).
 *
 * This module is deliberately independent of the renderers: it re-derives,
 * from the normalized conversation alone, which messages a reader sees, how
 * turns are numbered, what text must appear, and which noise must not. It
 * imports nothing from src/render.
 */
import type {
  NormalizedCitationReference,
  NormalizedContentBlock,
  NormalizedJsonObject,
  NormalizedMessage,
} from "../domain/normalized-content.js";

const HIDDEN_CONTENT_TYPES = new Set([
  "user_editable_context",
  "model_editable_context",
  "system_error",
  "thoughts",
  "reasoning_recap",
]);

const CANVAS_RECIPIENTS = new Set(["canmore.create_textdoc", "canmore.update_textdoc"]);

function extrasValue(extras: NormalizedJsonObject | null, key: string): unknown {
  return extras === null ? undefined : extras[key];
}

function extrasString(extras: NormalizedJsonObject | null, key: string): string | null {
  const value = extrasValue(extras, key);
  return typeof value === "string" && value.length > 0 ? value : null;
}

export type ExpectedReadingRole = "prompt" | "reply" | "hidden";

export function expectedReadingRole(message: NormalizedMessage): ExpectedReadingRole {
  if (extrasValue(message.sourceExtras, "visuallyHidden") === true) {
    return "hidden";
  }
  const contentType = extrasString(message.sourceExtras, "contentType");
  if (contentType !== null && HIDDEN_CONTENT_TYPES.has(contentType)) {
    return "hidden";
  }
  const role = message.role.role;
  if (role === "user") {
    return "prompt";
  }
  return role === "assistant" || role === "tool" ? "reply" : "hidden";
}

/** Canvas document body carried by a canmore tool call, when present. */
export function expectedCanvasContent(message: NormalizedMessage, block: NormalizedContentBlock): string | null {
  if (block.kind !== "code") {
    return null;
  }
  const recipient = extrasString(message.sourceExtras, "recipient");
  if (recipient === null || !CANVAS_RECIPIENTS.has(recipient)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(block.code);
  } catch {
    return null;
  }
  // Same body search as the provider's textdoc shape: a nested document first,
  // then the first of content/body/markdown/text/code.
  const body = (value: unknown): string | null => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }
    const record = value as Record<string, unknown>;
    const nested = body(record.document);
    if (nested !== null) {
      return nested;
    }
    for (const key of ["content", "body", "markdown", "text", "code"]) {
      const candidate = record[key];
      if (typeof candidate === "string") {
        return candidate;
      }
    }
    return null;
  };
  const content = body(parsed);
  return content !== null && content.trim().length > 0 ? content : null;
}

/** Reply text as the reader sees it: provider directives and citation markers removed. */
export function expectedReplyText(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  let open = 0;
  for (const line of lines) {
    if (/^\s{0,3}:::[A-Za-z][\w-]*(\{.*\})?\s*$/.test(line)) {
      open += 1;
      const title = /\btitle="([^"]*)"/.exec(line)?.[1];
      if (title !== undefined && title.trim().length > 0) {
        kept.push(title);
      }
      continue;
    }
    if (open > 0 && /^\s{0,3}:::\s*$/.test(line)) {
      open -= 1;
      continue;
    }
    kept.push(line);
  }
  const body = kept.join("\n");
  if (!/[\uE200-\uE204]/u.test(body)) {
    return body;
  }
  let cursor = 0;
  let result = "";
  const strip = (text: string) => text.replace(/\uE200[^\uE201]*\uE201|[\uE200-\uE204]/gu, "");
  function visit(node: Nodes): void {
    if ((node.type === "code" || node.type === "inlineCode") && node.position !== undefined) {
      const start = node.position.start.offset!;
      const end = node.position.end.offset!;
      result += strip(body.slice(cursor, start)) + body.slice(start, end);
      cursor = end;
    } else if ("children" in node) {
      node.children.forEach(visit);
    }
  }
  visit(unified().use(remarkParse).use(remarkGfm).parse(body));
  return result + strip(body.slice(cursor));
}

/** Whether a block is part of the reading copy (spec 05 section 43.5 noise catalogue). */
export function expectedReadingBlock(message: NormalizedMessage, block: NormalizedContentBlock): boolean {
  const role = expectedReadingRole(message);
  if (role === "hidden") {
    return false;
  }
  const isTool = message.role.role === "tool";
  switch (block.kind) {
    case "text":
      if (isTool) {
        return false;
      }
      return role === "prompt"
        ? block.text.trim().length > 0
        : expectedReplyText(block.text).trim().length > 0;
    case "code":
      return expectedCanvasContent(message, block) !== null;
    case "image":
    case "file-attachment":
      return true;
    case "audio-transcription":
    case "video-realtime-media-reference":
    case "artifact":
      return !isTool;
    case "deep-research":
      return true;
    case "citation-reference":
      return role === "reply" && expectedSourceUrl(block.reference.url);
    default:
      return false;
  }
}

export interface ExpectedReadingEntry {
  readonly message: NormalizedMessage;
  /** 1-based position on the active path (Full Fidelity Message Number). */
  readonly messageNumber: number;
  readonly turnNumber: number | null;
  readonly visible: boolean;
}

export interface ExpectedReadingCopy {
  readonly entries: readonly ExpectedReadingEntry[];
  readonly turnCount: number;
}

/** Turn numbering: a visible prompt opens a turn; consecutive visible prompts share it. */
export function expectReadingCopy(activeMessages: readonly NormalizedMessage[]): ExpectedReadingCopy {
  const entries: ExpectedReadingEntry[] = [];
  let turn: number | null = null;
  let turnCount = 0;
  let replySeenInTurn = false;
  activeMessages.forEach((message, index) => {
    const role = expectedReadingRole(message);
    const visible = role !== "hidden" && message.content.some((block) => expectedReadingBlock(message, block));
    if (visible && role === "prompt") {
      if (turn === null || replySeenInTurn) {
        turnCount += 1;
        turn = turnCount;
        replySeenInTurn = false;
      }
    } else if (visible && role === "reply") {
      replySeenInTurn = true;
    }
    entries.push({ message, messageNumber: index + 1, turnNumber: turn, visible });
  });
  return { entries, turnCount };
}

/**
 * Literal patterns that never belong in a reading copy (noise categories
 * N2-N4). Message identifiers are checked separately by each verifier.
 */
export const READING_NOISE_PATTERNS: readonly { readonly label: string; readonly pattern: RegExp }[] = [
  { label: "provider directive markup", pattern: /(^|\n)\s{0,3}:::[A-Za-z][\w-]*\{/ },
  { label: "provider citation marker", pattern: /[\uE200-\uE204\uE2F0\uE2F1]/u },
  { label: "provider status payload", pattern: /\{"skipped_mainline":/ },
  { label: "Prompt Index", pattern: /(^|\n)#{1,6} Prompt Index\b/ },
  { label: "message identifier label", pattern: /\bMessage ID\b/ },
  { label: "hash label", pattern: /\bSHA-256\b/ },
  { label: "build internals", pattern: /\b(t03[0-9]-\d|Serializer: |HTML is not emitted)\b/ },
];

export function expectedSourceUrl(url: string | null): url is string {
  return url !== null && /^(?:http|https|mailto):/i.test(url) && !/[\s<>\x60]/u.test(url);
}

export interface CitationPosition {
  readonly before: string;
  readonly after: string;
}

export type ReadingCitationEvent =
  | { readonly kind: "turn"; readonly number: number }
  | { readonly kind: "marker"; readonly number: string; readonly urls: readonly string[]; readonly position: CitationPosition }
  | { readonly kind: "sources"; readonly start: number; readonly urls: readonly string[]; readonly labels: readonly string[] };

export function citationPosition(before: string, after: string): CitationPosition {
  const compact = (text: string) => text.replace(/[^\p{L}\p{N}.!?]+/gu, "");
  return { before: compact(before).slice(-24), after: compact(after).slice(0, 24) };
}

function expectedSourceLabel(reference: NormalizedCitationReference): string {
  if (reference.title !== null) {
    return reference.title;
  }
  const url = reference.url!;
  try {
    return new URL(url).host.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

export function readingCitationEvents(
  entries: readonly ExpectedReadingEntry[],
  format: "markdown" | "docx",
): ReadingCitationEvent[] {
  const result: ReadingCitationEvent[] = [];
  let turn: number | null = null;
  for (const { message, turnNumber, visible } of entries) {
    if (turnNumber !== null && turnNumber !== turn) {
      result.push({ kind: "turn", number: turnNumber });
      turn = turnNumber;
    }
    if (!visible || expectedReadingRole(message) !== "reply") {
      continue;
    }
    const references = message.content.flatMap((block) =>
      block.kind === "citation-reference" && expectedSourceUrl(block.reference.url)
        ? [{ ...block.reference, url: block.reference.url, token: block.sourceExtras?.matched_text }] : []);
    const numbered: string[] = [];
    const labels: string[] = [];
    const ordinal = (reference: (typeof references)[number]): string => {
      const { url } = reference;
      if (!numbered.includes(url)) {
        numbered.push(url);
        labels.push(expectedSourceLabel(reference));
      }
      return String(numbered.indexOf(url) + 1);
    };
    for (const block of message.content) {
      if (block.kind === "deep-research") {
        const eligible = block.sources.filter((source) => expectedSourceUrl(source.url));
        if (eligible.length > 0) {
          result.push({ kind: "sources", start: 1, urls: eligible.map((source) => source.url!),
            labels: eligible.map(expectedSourceLabel) });
        }
      }
      if (block.kind !== "text" || message.role.role === "tool" || references.length === 0 ||
          !block.text.includes("\uE200")) {
        continue;
      }
      const ast = unified().use(remarkParse).use(remarkGfm).parse(block.text);
      function visit(node: Nodes): void {
        if (node.type !== "paragraph" && node.type !== "heading" && node.type !== "tableCell") {
          if ("children" in node) {
            node.children.forEach(visit);
          }
          return;
        }
        const tokenPattern = /\uE200[^\uE201]*\uE201/gu;
        let prose = "";
        const found: { offset: number; sources: typeof references }[] = [];
        function inline(part: Nodes, canBind = true): void {
          if (part.type === "text") {
            let last = 0;
            for (const match of part.value.matchAll(tokenPattern)) {
              prose += part.value.slice(last, match.index);
              last = match.index + match[0].length;
              if (canBind && /^\uE200cite(?:\uE202[^\s\uE200-\uE204]+)+\uE201$/u.test(match[0])) {
                const sources = references.filter((reference, index) => reference.token === match[0] &&
                  references.findIndex((other) => other.url === reference.url && other.token === match[0]) === index);
                if (sources.length > 0) {
                  found.push({ offset: prose.length, sources });
                }
              }
            }
            prose += part.value.slice(last);
          } else if (part.type === "inlineCode" || part.type === "html") {
            prose += part.value;
          } else if ("children" in part) {
            part.children.forEach((child) => inline(child, canBind && part.type !== "link" && part.type !== "linkReference"));
          }
        }
        inline(node);
        for (const marker of found) {
          const position = citationPosition(prose.slice(0, marker.offset), prose.slice(marker.offset));
          const numbers = marker.sources.map(ordinal);
          if (format === "docx") {
            result.push({ kind: "marker", number: numbers.join(","), urls: [], position });
          } else {
            marker.sources.forEach(({ url }, index) => {
              result.push({ kind: "marker", number: numbers[index]!, urls: [url], position });
            });
          }
        }
      }
      visit(ast);
    }
    references.forEach(ordinal);
    if (numbered.length > 0) {
      result.push({ kind: "sources", start: 1, urls: numbered, labels });
    }
  }
  return result;
}

export function citationEventProblems(
  expected: readonly ReadingCitationEvent[],
  actual: readonly ReadingCitationEvent[],
): string[] {
  // Ignore turns entirely in documents with no reading citations.
  if (![...expected, ...actual].some((event) => event.kind !== "turn")) {
    return [];
  }
  const mismatch = expected.findIndex((event, index) => JSON.stringify(event) !== JSON.stringify(actual[index]));
  const at = mismatch < 0 ? expected.length : mismatch;
  return mismatch < 0 && actual.length === expected.length ? [] :
    ["citation event " + String(at + 1) + " expected " + JSON.stringify(expected[at]) +
      " but found " + JSON.stringify(actual[at])];
}
