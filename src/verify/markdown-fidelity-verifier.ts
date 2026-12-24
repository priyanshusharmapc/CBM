import type { Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type {
  NormalizedAssetReference,
  NormalizedCitationReference,
  NormalizedContentBlock,
  NormalizedConversation,
  NormalizedJsonObject,
  NormalizedJsonValue,
  NormalizedMessage,
  NormalizedMessageRole,
} from "../domain/normalized-content.js";

export const MARKDOWN_FIDELITY_VERIFIER_VERSION = "t039-1" as const;

export const MARKDOWN_PARSER_PACKAGES = Object.freeze([
  Object.freeze({ name: "unified", version: "11.0.5", license: "MIT" }),
  Object.freeze({ name: "remark-parse", version: "11.0.0", license: "MIT" }),
  Object.freeze({ name: "remark-gfm", version: "4.0.1", license: "MIT" }),
]);

import {
  expectReadingCopy,
  type ExpectedReadingEntry,
  expectedCanvasContent,
  expectedReadingBlock,
  expectedReplyText,
  READING_NOISE_PATTERNS,
  citationEventProblems,
  citationPosition,
  expectedSourceUrl,
  readingCitationEvents,
  type ReadingCitationEvent,
} from "./reading-expectations.js";

const PARSER_ID = "unified/remark-parse+remark-gfm" as const;

const AUXILIARY_NOTE =
  "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.";

const ROLE_LABELS: Record<NormalizedMessageRole, string> = {
  user: "User",
  assistant: "Assistant",
  system: "System",
  tool: "Tool",
  other: "Other",
};

const STANDARD_KINDS = new Set<NormalizedContentBlock["kind"]>([
  "text",
  "code",
  "file-attachment",
  "image",
  "audio-transcription",
  "video-realtime-media-reference",
  "citation-reference",
  "search-source-group",
  "artifact",
  "deep-research",
]);

const ACTIVITY_KEYS = new Set([
  "activity",
  "activities",
  "search",
  "searches",
  "searchactivity",
  "searchresults",
  "tool",
  "tools",
  "toolactivity",
  "technical",
  "technicalactivity",
  "event",
  "events",
  "step",
  "steps",
  "panel",
  "panels",
  "timeline",
  "timelines",
  "sourceactivity",
  "researchactivity",
]);

export type MarkdownFidelityProfile = "standard" | "full-fidelity";

export type MarkdownFidelityDisposition = "pass" | "warn" | "fail";

export interface MarkdownFidelityDocument {
  readonly profile: MarkdownFidelityProfile;
  readonly bytes: Uint8Array;
}

export interface MarkdownFidelityInput {
  readonly conversation: NormalizedConversation;
  readonly title: string | null;
  readonly documents: readonly MarkdownFidelityDocument[];
  /**
   * Optional stored-file evidence: path of each stored attachment relative to
   * the conversation folder, keyed by provider id or source id. When given,
   * the reading-copy attachment card must link to that stored file.
   */
  readonly storedAssetPaths?: ReadonlyMap<string, string>;
}

export interface MarkdownFidelityCheck {
  readonly id: string;
  readonly disposition: MarkdownFidelityDisposition;
  readonly detail: string;
}

export interface MarkdownFidelityResult {
  readonly schemaVersion: 1;
  readonly verifier: "T039";
  readonly verifierVersion: typeof MARKDOWN_FIDELITY_VERIFIER_VERSION;
  readonly independentOfProducer: true;
  readonly producerSuccessIsVerifierSuccess: false;
  readonly parser: typeof PARSER_ID;
  readonly parserPackages: typeof MARKDOWN_PARSER_PACKAGES;
  readonly docxPackageVerifierImplemented: false;
  readonly completionAuthority: false;
  readonly disposition: MarkdownFidelityDisposition;
  readonly passCount: number;
  readonly warnCount: number;
  readonly failCount: number;
  readonly checks: readonly MarkdownFidelityCheck[];
  readonly cleanFidelityAllowed: boolean;
}

interface MdNode {
  readonly type: string;
  readonly position?: { readonly start: { readonly offset: number }; readonly end: { readonly offset: number } };
  readonly ordered?: boolean;
  readonly start?: number;
  readonly value?: string;
  readonly url?: string;
  readonly identifier?: string;
  readonly lang?: string | null;
  readonly depth?: number;
  readonly align?: readonly (string | null)[] | null;
  readonly children?: readonly MdNode[];
}

interface CodeFact {
  readonly value: string;
  readonly lang: string | null;
  used: boolean;
}

interface TableFact {
  readonly align: readonly (string | null)[];
  readonly rows: readonly (readonly string[])[];
  used: boolean;
}

interface OrderedItem {
  readonly section: string;
  readonly text: string;
}

interface ParsedDocument {
  readonly headings: readonly { readonly depth: number; readonly text: string }[];
  readonly listItems: readonly string[];
  readonly orderedListItems: readonly OrderedItem[];
  readonly inlineCodes: readonly string[];
  readonly text: string;
  readonly sections: ReadonlyMap<string, SectionFacts>;
  readonly urls: readonly string[];
}

interface SectionLink {
  readonly url: string;
  readonly text: string;
}

interface SectionFacts {
  codes: CodeFact[];
  tables: TableFact[];
  text: string;
  inlineCodes: string[];
  headings: string[];
  links: SectionLink[];
}

interface ExpectedTable {
  readonly align: readonly (string | null)[];
  readonly rows: readonly (readonly string[])[];
}

interface ResearchPieces {
  readonly codes: readonly { readonly value: string; readonly lang: string | null }[];
  readonly tables: readonly ExpectedTable[];
  readonly headings: readonly string[];
  readonly prose: readonly string[];
}

const PROFILES: readonly MarkdownFidelityProfile[] = [
  "standard",
  "full-fidelity",
];

export function verifyMarkdownFidelity(
  input: MarkdownFidelityInput,
): MarkdownFidelityResult {
  const checks: MarkdownFidelityCheck[] = [];
  const byProfile = new Map<MarkdownFidelityProfile, MarkdownFidelityDocument>();
  for (const document of input.documents) {
    if (byProfile.has(document.profile)) {
      checks.push(check(
        `document:${document.profile}`,
        "fail",
        `duplicate ${document.profile} markdown document`,
      ));
      continue;
    }
    byProfile.set(document.profile, document);
  }

  const selected = selectActiveMessages(input.conversation);
  for (const profile of PROFILES) {
    const document = byProfile.get(profile);
    if (document === undefined) {
      checks.push(check(
        `document:${profile}`,
        "fail",
        `${profile} markdown bytes were not supplied`,
      ));
      continue;
    }
    let markdown: string;
    try {
      markdown = decodeUtf8(document.bytes);
    } catch (error) {
      checks.push(check(
        `parse:${profile}`,
        "fail",
        error instanceof Error ? error.message : "markdown bytes were not UTF-8",
      ));
      continue;
    }
    let tree: MdNode;
    try {
      tree = parseMarkdown(markdown);
    } catch (error) {
      checks.push(check(
        `parse:${profile}`,
        "fail",
        error instanceof Error ? error.message : "independent parser failed",
      ));
      continue;
    }
    if (tree.type !== "root") {
      checks.push(check(
        `parse:${profile}`,
        "fail",
        "independent parser did not return a root",
      ));
      continue;
    }
    checks.push(check(
      `parse:${profile}`,
      "pass",
      `${profile} markdown parsed with ${PARSER_ID}`,
    ));
    const parsed = inspect(tree);
    compareProfile(
      profile,
      input,
      selected,
      parsed,
      markdown,
      checks,
    );
  }

  const failCount = checks.filter((item) => item.disposition === "fail").length;
  const warnCount = checks.filter((item) => item.disposition === "warn").length;
  const passCount = checks.filter((item) => item.disposition === "pass").length;
  const disposition: MarkdownFidelityDisposition =
    failCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";
  return Object.freeze({
    schemaVersion: 1 as const,
    verifier: "T039" as const,
    verifierVersion: MARKDOWN_FIDELITY_VERIFIER_VERSION,
    independentOfProducer: true as const,
    producerSuccessIsVerifierSuccess: false as const,
    parser: PARSER_ID,
    parserPackages: MARKDOWN_PARSER_PACKAGES,
    docxPackageVerifierImplemented: false as const,
    completionAuthority: false as const,
    disposition,
    passCount,
    warnCount,
    failCount,
    checks: Object.freeze(checks),
    cleanFidelityAllowed: disposition === "pass",
  });
}

function compareProfile(
  profile: MarkdownFidelityProfile,
  input: MarkdownFidelityInput,
  selected: {
    readonly messages: readonly NormalizedMessage[];
    readonly omittedMessageIds: readonly string[];
  },
  parsed: ParsedDocument,
  markdown: string,
  checks: MarkdownFidelityCheck[],
): void {
  const transcript = section(parsed, "transcript");
  const prompt = section(parsed, "prompt");
  const objects = section(parsed, "objects");
  const included = selected.messages.map((message) => ({
    message,
    blocks: message.content.filter((block) => includedInProfile(block.kind, profile)),
  }));

  if (profile === "standard") {
    checkReadingCopy(input, selected.messages, parsed, markdown, checks);
    checkOmitted(profile, selected.omittedMessageIds, parsed, checks);
  } else {
    checkIdentity(profile, input, parsed, checks);
    checkMessages(profile, included.map((item) => item.message), transcript, parsed, checks);
    checkPrompts(profile, selected.messages, prompt, checks);
    checkFullFidelityNumbers(selected.messages, parsed, checks);
    checkBranchAppendix(input.conversation, selected.messages, parsed, checks);
    checkOmitted(profile, selected.omittedMessageIds, parsed, checks);
    checkFences(profile, included, transcript, checks);
    checkTables(profile, included, transcript, checks);
    checkLinks(profile, included, parsed, checks);
    checkMath(profile, included, markdown, checks);
    checkPlainText(profile, included, transcript, checks);
    checkAssets(profile, included, transcript, checks);
    checkArtifacts(profile, included, transcript, checks);
    checkAuxiliary(profile, selected.messages, included, transcript, checks);
    checkObjects(profile, input.conversation, objects, checks);
    checkCoverage(profile, selected.messages, parsed, checks);
  }
  checks.push(check(
    `round-trip:${profile}`,
    checks.some((item) =>
      item.id.endsWith(`:${profile}`) &&
      item.id !== `round-trip:${profile}` &&
      item.disposition === "fail",
    )
      ? "fail"
      : "pass",
    checks.some((item) =>
      item.id.endsWith(`:${profile}`) &&
      item.id !== `round-trip:${profile}` &&
      item.disposition === "fail",
    )
      ? "parsed structure does not match normalized source evidence"
      : "parsed structure matches normalized source evidence; pass/fail does not use the markdown producer",
  ));
}

function checkIdentity(
  profile: MarkdownFidelityProfile,
  input: MarkdownFidelityInput,
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const heading = parsed.headings.find((item) => item.depth === 1);
  const expectedTitle = input.title === null
    ? input.conversation.conversationId
    : input.title.replaceAll("\r", " ").replaceAll("\n", " ");
  const problems: string[] = [];
  if (heading === undefined || heading.text !== expectedTitle) {
    problems.push("title heading does not match source title");
  }
  if (profile === "full-fidelity" && !parsed.inlineCodes.includes(input.conversation.conversationId)) {
    problems.push("conversation id is missing from parsed inline code");
  }
  pushGroup(checks, `identity:${profile}`, problems, "title and conversation id match");
}

/**
 * Output Set v2 reading copy (spec 05 section 43.6, REQ-OUT-028/033/036),
 * judged against expectations derived independently of the renderer.
 */
function markdownCitationReadback(markdown: string): { events: ReadingCitationEvent[]; prose: string } {
  const ast = parseMarkdown(markdown);
  const events: ReadingCitationEvent[] = [];
  const remove: { start: number; end: number }[] = [];
  const markerNumber = (node: MdNode): string | undefined => {
    const span = node.position;
    return node.type === "link" && span !== undefined &&
      markdown.slice(span.start.offset, span.end.offset).startsWith("[\\[")
      ? /^\[(\d+)\]$/.exec(plain(node))?.[1] : undefined;
  };
  function visit(node: MdNode): void {
    if (node.type !== "heading" && node.type !== "paragraph" && node.type !== "tableCell") {
      node.children?.forEach(visit);
      return;
    }
    let text = "";
    const markers: { offset: number; number: string; url: string }[] = [];
    function inline(part: MdNode): void {
      const span = part.position;
      const number = markerNumber(part);
      if (number !== undefined && part.url !== undefined && span !== undefined) {
        markers.push({ offset: text.length, number, url: part.url });
        remove.push({ start: span.start.offset, end: span.end.offset });
      } else if (part.type === "text" || part.type === "inlineCode" || part.type === "html") {
        text += part.value ?? "";
      } else {
        part.children?.forEach(inline);
      }
    }
    inline(node);
    for (const marker of markers) {
      events.push({ kind: "marker", number: marker.number, urls: [marker.url],
        position: citationPosition(text.slice(0, marker.offset), text.slice(marker.offset)) });
    }
  }
  const top = ast.children ?? [];
  for (let index = 0; index < top.length; index += 1) {
    const node = top[index]!;
    const turn = node.type === "heading" && node.depth === 2 ? /^You · (\d+)$/u.exec(plain(node)) : null;
    if (turn !== null) {
      events.push({ kind: "turn", number: Number(turn[1]) });
      continue;
    }
    const label = node.type === "paragraph" && node.children?.length === 1 && node.children[0]?.type === "emphasis";
    const list = top[index + 1];
    if (label && plain(node) === "Sources" && list?.type === "list" && list.ordered === true) {
      const links = (list.children ?? []).map((item) => {
        const row = item.children?.length === 1 ? item.children[0] : undefined;
        const link = row?.children?.length === 1 ? row.children[0] : undefined;
        return link?.type === "link" ? link : null;
      });
      events.push({ kind: "sources", start: list.start ?? 0,
        urls: links.map((link) => link?.url ?? ""), labels: links.map((link) => link === null ? "" : plain(link)) });
      index += 1;
      continue;
    }
    visit(node);
  }
  let prose = markdown;
  for (const span of remove.reverse()) {
    prose = prose.slice(0, span.start) + prose.slice(span.end);
  }
  return { events, prose };
}

function checkReadingCopy(
  input: MarkdownFidelityInput,
  messages: readonly NormalizedMessage[],
  parsed: ParsedDocument,
  markdown: string,
  checks: MarkdownFidelityCheck[],
): void {
  const expected = expectReadingCopy(messages);
  const expectedCitations = readingCitationEvents(expected.entries, "markdown");
  const readback = markdownCitationReadback(markdown);
  pushGroup(checks, "citations:standard", citationEventProblems(expectedCitations, readback.events),
    "inline citation positions, numbers, destinations, and message source lists match");
  markdown = readback.prose;
  parsed = inspect(parseMarkdown(markdown));
  const transcript = section(parsed, "transcript");
  const preamble = section(parsed, "preamble");

  const identity: string[] = [];
  const heading = parsed.headings.find((item) => item.depth === 1);
  const expectedTitle = (input.title === null ? input.conversation.conversationId : input.title)
    .replace(/\s+/g, " ")
    .trim();
  if (heading === undefined || heading.text !== expectedTitle) {
    identity.push("title heading does not match source title");
  }
  const turnPhrase = `${String(expected.turnCount)} ${expected.turnCount === 1 ? "turn" : "turns"}`;
  if (!preamble.text.includes(turnPhrase)) {
    identity.push(`header line does not state "${turnPhrase}"`);
  }
  pushGroup(checks, "identity:standard", identity, "title and header line match");

  const turns = transcript.headings.filter((text) => READING_TURN.test(text));
  const expectedTurns = Array.from({ length: expected.turnCount }, (_, index) => `You · ${String(index + 1)}`);
  pushGroup(
    checks,
    "messages:standard",
    turns.join("\n") === expectedTurns.join("\n")
      ? []
      : [`reading-copy turns ${JSON.stringify(turns)} do not match ${JSON.stringify(expectedTurns)}`],
    "turn headings run 1..N in order",
  );
  pushGroup(checks, "prompts:standard", [], "reading copy carries no Prompt Index");

  // The visible blocks a reader sees, in the form the reading copy shows them.
  const included = expected.entries
    .filter((entry) => entry.visible)
    .map((entry) => ({
      message: entry.message,
      blocks: entry.message.content
        .filter((block) => expectedReadingBlock(entry.message, block))
        .map((block): NormalizedContentBlock => {
          if (block.kind === "text" && entry.message.role.role !== "user") {
            return { ...block, text: expectedReplyText(block.text) };
          }
          if (block.kind === "code") {
            return { kind: "text", text: expectedCanvasContent(entry.message, block) ?? "", sourceExtras: null };
          }
          return block;
        }),
    }));
  checkFences("standard", included, transcript, checks);
  checkTables("standard", included, transcript, checks);
  checkLinks("standard", included, parsed, checks, expectedCitations);
  checkMath("standard", included, markdown, checks);
  checkPlainText("standard", included, transcript, checks);
  checkTurnContent(expected.entries, markdown, checks);

  const assets: string[] = [];
  const cardAssets: NormalizedAssetReference[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      const asset = assetOf(block);
      const name = asset?.originalName ?? null;
      if (name !== null && name.length > 0 && !markdown.includes(name) && !markdown.includes(escapeLinkText(name))) {
        assets.push(`file ${name} is not named in the reading copy`);
      } else if (block.kind === "file-attachment" && name !== null && name.length > 0) {
        cardAssets.push(block.asset);
      }
    }
  }
  assets.push(...attachmentCardProblems(cardAssets, markdown, input.storedAssetPaths));
  pushGroup(checks, "assets:standard", assets, "every visible file and image is named");

  const research: string[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      if (block.kind !== "deep-research") {
        continue;
      }
      if (block.title !== null && !transcript.headings.includes(block.title)) {
        research.push("deep research title is missing");
      }
      if (block.content !== null) {
        const pieces = splitResearch(block.content);
        for (const headingText of pieces.headings) {
          if (!transcript.headings.includes(headingText)) {
            research.push("deep research heading is missing");
          }
        }
        for (const line of pieces.prose) {
          if (!transcript.text.includes(line)) {
            research.push("deep research prose is missing");
          }
        }
      }
    }
  }
  pushGroup(checks, "auxiliary:standard", research, "Deep Research reports are complete");
  pushGroup(checks, "objects:standard", [], "non-message objects are not required for the reading copy");

  const noise = READING_NOISE_PATTERNS.filter((entry) => entry.pattern.test(entry.label === "provider citation marker" ? parsed.text : markdown)).map((entry) => entry.label);
  noise.push(...hiddenTokenLeaks(messages, included, markdown, expectedTitle));
  for (const message of messages) {
    if (message.messageId.length >= 8 && (parsed.inlineCodes.includes(message.messageId) || markdown.includes(message.messageId))) {
      noise.push(`message identifier ${message.messageId}`);
    }
  }
  pushGroup(checks, "noise:standard", noise, "no catalogued noise in the reading copy");

  const coverage: string[] = [];
  if (expected.turnCount > 0) {
    const picks = new Set([1, expected.turnCount, Math.ceil(expected.turnCount / 2)]);
    for (const turn of picks) {
      if (!turns.includes(`You · ${String(turn)}`)) {
        coverage.push(`representative turn ${String(turn)} is missing`);
      }
    }
  }
  pushGroup(checks, "coverage:standard", coverage, "opening, middle, and trailing turns are present");
}

const READING_TURN = /^You · \d+$/u;

/**
 * Spec 05 43.6/43.7 attachment card facts, derived here from the normalized
 * asset alone (never from a renderer): a readable type label and a readable
 * size. When the normalized asset carries no byte size or MIME type, the
 * stored-file evidence the producer had cannot be known, so only the forms it
 * could have written are accepted.
 */
interface AttachmentCardFacts {
  /** Every acceptable "<type> · <size>" detail string; "" means no details. */
  readonly options: readonly string[];
  /** True when the size is not in the normalized asset and any readable size is accepted. */
  readonly sizeFree: boolean;
}

const CARD_TRAILING_SIZE = /(?:^| · )(?:size unknown|\d+ bytes?|\d+(?:\.\d)? (?:KB|MB|GB|TB))$/u;

function cardReadableSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "size unknown";
  }
  if (bytes < 1024) {
    const whole = Math.round(bytes);
    return `${String(whole)} ${whole === 1 ? "byte" : "bytes"}`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit] ?? "TB"}`;
}

function cardTypeLabels(name: string, mimeType: string | null): (string | null)[] {
  const extension = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toUpperCase() ?? null;
  if (mimeType === null) {
    return extension === null ? [null] : [extension, `${extension} image`];
  }
  if (mimeType.startsWith("image/")) {
    return [`${extension ?? mimeType.slice(6).toUpperCase()} image`];
  }
  if (extension !== null) {
    return [extension];
  }
  const subtype = mimeType.split("/")[1] ?? mimeType;
  return [subtype.length <= 12 ? subtype.toUpperCase() : null];
}

function attachmentCardFacts(asset: {
  readonly originalName: string | null;
  readonly mimeType: string | null;
  readonly byteSize: number | null;
}): AttachmentCardFacts {
  const sizes = asset.byteSize === null ? [null] : [cardReadableSize(asset.byteSize)];
  const options = new Set<string>();
  for (const type of cardTypeLabels(asset.originalName ?? "", asset.mimeType)) {
    for (const size of sizes) {
      options.add([type, size].filter((part): part is string => part !== null).join(" · "));
    }
  }
  return { options: [...options], sizeFree: asset.byteSize === null };
}

/** Whether the card's details (the text after the name) are one the normalized asset allows. */
function cardDetailsAllowed(details: string, facts: AttachmentCardFacts): boolean {
  if (facts.options.includes(details)) {
    return true;
  }
  return facts.sizeFree && facts.options.includes(details.replace(CARD_TRAILING_SIZE, "").trim());
}

/**
 * Spec 05 43.6: an attachment card is one line, "*Attachment:* [name](path) ·
 * TYPE · size". The name alone is not enough: a wrong type label or a wrong
 * readable size misdescribes the file, so the whole line is checked against
 * facts derived from the normalized asset. Cards are matched to lines
 * one-to-one by name.
 */
function attachmentCardProblems(
  assets: readonly NormalizedAssetReference[],
  markdown: string,
  storedPaths: ReadonlyMap<string, string> | undefined,
): string[] {
  const problems: string[] = [];
  const prefix = "*Attachment:* ";
  const lines = markdown.split("\n").filter((line) => line.startsWith(prefix)).map((line) => line.slice(prefix.length));
  const used = new Set<number>();
  for (const asset of assets) {
    const name = asset.originalName ?? "";
    const facts = attachmentCardFacts(asset);
    let found = false;
    let matched = false;
    let seen = "";
    lines.forEach((line, index) => {
      if (matched || used.has(index) || (!line.includes(name) && !line.includes(escapeLinkText(name)))) {
        return;
      }
      found = true;
      seen = line;
      if (cardLineAllowed(line, name, facts)) {
        matched = true;
        used.add(index);
      }
    });
    if (!matched) {
      problems.push(
        found
          ? `attachment card for ${name} shows "${seen}" but the file is ${JSON.stringify(facts.options)}`
          : `attachment card for ${name} is missing`,
      );
      continue;
    }
    const stored = storedPaths === undefined ? undefined : [asset.providerId, asset.sourceId]
      .map((key) => (key === null ? undefined : storedPaths.get(key)))
      .find((value) => value !== undefined);
    if (stored !== undefined) {
      const destination = stored.split("/").map((segment) => encodeURIComponent(segment)).join("/");
      if (!lines.some((line) => line.includes(`](${destination})`) && (line.includes(name) || line.includes(escapeLinkText(name))))) {
        problems.push(`attachment ${name} does not link to its stored file ${destination}`);
      }
    }
  }
  return problems;
}

/**
 * Hidden-activity tokens (tool name, execution output, reasoning) of at least
 * this many compact characters are looked for anywhere in the reading copy.
 */
const MIN_LEAK_TOKEN_LENGTH = 6;
/**
 * Shorter tokens (a tool named "bio") occur inside ordinary words, so they are
 * only a leak as a whole word in the turns, and only when that word is not
 * ordinary reading content too. A single character cannot prove a leak.
 */
const MIN_SHORT_LEAK_TOKEN_LENGTH = 2;

function wholeWord(token: string): RegExp {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "u");
}

function hiddenActivityTokens(messages: readonly NormalizedMessage[]): string[] {
  const tokens: string[] = [];
  for (const message of messages) {
    for (const block of message.content) {
      if (includedInProfile(block.kind, "standard")) {
        continue;
      }
      if (block.kind === "tool-call" || block.kind === "tool-result") {
        tokens.push(block.toolName);
      } else if (block.kind === "execution-output") {
        tokens.push(block.output);
      } else if (block.kind === "reasoning-summary") {
        tokens.push(block.summary);
      } else if (block.kind === "unknown") {
        tokens.push(block.sourceType);
      }
    }
  }
  return tokens.filter((token) => token.length > 0);
}

const FIXED_READER_CHROME_COMPACT = new Set(["ChatGPT", "GeneratedbyChatGPT", "Generated"]);

function isFixedReaderChrome(token: string): boolean {
  return FIXED_READER_CHROME_COMPACT.has(token.replace(/\s+/g, ""));
}

/**
 * Spec 05 43.5 N1: hidden-by-default activity must not reach the reading copy.
 * A token of MIN_LEAK_TOKEN_LENGTH compact characters or more is a leak
 * wherever it appears and is not ordinary reading text. A shorter token is a
 * leak only as a whole word inside the turns, and only when no ordinary
 * reading text contains it as a whole word: "biography" in a reply neither
 * hides a stray "bio" line nor makes the reply a false positive.
 */
function hiddenTokenLeaks(
  messages: readonly NormalizedMessage[],
  included: readonly { readonly blocks: readonly NormalizedContentBlock[] }[],
  markdown: string,
  title: string,
): string[] {
  const problems: string[] = [];
  const ordinary: string[] = [title];
  for (const entry of included) {
    for (const block of entry.blocks) {
      if (block.kind === "text") {
        ordinary.push(block.text);
      } else if (block.kind === "code") {
        ordinary.push(block.code);
      } else {
        ordinary.push(assetOf(block)?.originalName ?? "");
      }
    }
  }
  const lines = markdown.split("\n").map((line) => line.trim());
  const firstTurn = lines.findIndex((line) => /^## You · 1$/u.test(line));
  const turnLines = firstTurn < 0 ? lines : lines.slice(firstTurn);
  const compactMarkdown = markdown.replace(/\s+/g, "");
  for (const whole of hiddenActivityTokens(messages)) {
    // Multi-line output (execution results, reasoning) leaks line by line,
    // so each line is a token of its own as well as the whole text.
    for (const token of new Set([whole, ...whole.split(/\r\n|\r|\n/)].map((item) => item.trim()))) {
      const compactToken = token.replace(/\s+/g, "");
      if (compactToken.length < MIN_SHORT_LEAK_TOKEN_LENGTH || !/\p{L}/u.test(compactToken)) {
        // A bare "1" of execution output occurs in "1 turn"; it proves nothing.
        continue;
      }
      if (isFixedReaderChrome(token)) {
        continue;
      }
      if (compactToken.length >= MIN_LEAK_TOKEN_LENGTH) {
        if (!ordinary.some((piece) => piece.includes(token)) && compactMarkdown.includes(compactToken)) {
          problems.push(`reading copy includes hidden activity ${token}`);
        }
        continue;
      }
      const word = wholeWord(token);
      if (ordinary.some((piece) => word.test(piece))) {
        continue;
      }
      if (turnLines.some((line) => line === token || word.test(line))) {
        problems.push(`reading copy includes hidden activity ${token}`);
      }
    }
  }
  return problems;
}

/** The line is the name part followed by one of the allowed " · type · size" tails and nothing else. */
function cardLineAllowed(line: string, name: string, facts: AttachmentCardFacts): boolean {
  const heads = facts.sizeFree ? [line, line.replace(CARD_TRAILING_SIZE, "")] : [line];
  for (const text of heads) {
    for (const option of facts.options) {
      const tail = option === "" ? "" : ` · ${option}`;
      if (!text.endsWith(tail)) {
        continue;
      }
      const head = text.slice(0, text.length - tail.length);
      const namesFile = head.includes(name) || head.includes(escapeLinkText(name));
      const oneNamePart = name.includes(" · ") || !head.includes(" · ");
      if (head.length > 0 && namesFile && oneNamePart) {
        return true;
      }
    }
  }
  return false;
}

function escapeLinkText(text: string): string {
  return text.replace(/([\\[\]])/g, "\\$1");
}

function checkMessages(
  profile: MarkdownFidelityProfile,
  messages: readonly NormalizedMessage[],
  transcript: SectionFacts,
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const headings = transcript.headings.filter((text) => /^Message \d+$/.test(text));
  const expected = messages.map((_, index) => `Message ${String(index + 1)}`);
  if (headings.join("\n") !== expected.join("\n")) {
    problems.push(
      `message headings ${JSON.stringify(headings)} do not match ${JSON.stringify(expected)}`,
    );
  }
  const roles = transcriptListRoles(parsed, transcript);
  const expectedRoles = messages.map((message) => `Role: ${roleLabel(message)}`);
  if (roles.join("\n") !== expectedRoles.join("\n")) {
    problems.push(
      `role sequence ${JSON.stringify(roles)} does not match ${JSON.stringify(expectedRoles)}`,
    );
  }
  for (const message of messages) {
    if (!transcript.inlineCodes.includes(message.messageId)) {
      problems.push(`message id ${message.messageId} is missing`);
    }
  }
  pushGroup(checks, `messages:${profile}`, problems, "message count, order, roles, and ids match");
}

function transcriptListRoles(
  parsed: ParsedDocument,
  transcript: SectionFacts,
): string[] {
  const roles: string[] = [];
  let inTranscript = false;
  for (const item of parsed.orderedListItems) {
    if (item.section === "transcript") {
      inTranscript = true;
    }
    if (!inTranscript || item.section !== "transcript") {
      continue;
    }
    const facts = item.text.split(" · ");
    if (facts.length >= 2 && /^(Turn \d+|Before first turn)$/.test(facts[0] ?? "")) {
      roles.push(`Role: ${facts[1] ?? ""}`);
    }
  }
  void transcript;
  return roles;
}

function checkPrompts(
  profile: MarkdownFidelityProfile,
  messages: readonly NormalizedMessage[],
  prompt: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  let userIndex = 0;
  messages.forEach((message, index) => {
    if (message.role.role !== "user") {
      return;
    }
    userIndex += 1;
    const number = index + 1;
    const heading = `Message ${String(number)}`;
    if (!prompt.headings.some((text) => /^(Turn \d+|Before first turn) · Message \d+$/.test(text) && text.endsWith(` · ${heading}`))) {
      problems.push(`Prompt Index entry for ${heading} is missing`);
    }
    const jump = prompt.links.some((link) =>
      link.text === heading &&
      link.url.startsWith("#"),
    );
    if (!jump) {
      problems.push(`prompt ${String(number)} has no jump link`);
    }
    const textBlocks = message.content.filter((block) => block.kind === "text");
    if (textBlocks.length === 0) {
      if (!prompt.text.includes("Prompt text: absent")) {
        problems.push(`prompt ${String(number)} does not record absent text`);
      }
      return;
    }
    for (const block of textBlocks) {
      if (block.kind !== "text") {
        continue;
      }
      const taken = takeCode(prompt.codes, block.text, null);
      if (!taken) {
        problems.push(`prompt ${String(number)} verbatim text is missing or truncated`);
      }
    }
  });
  if (userIndex === 0 && prompt.headings.some((text) => /· Message \d+$/.test(text))) {
    problems.push("prompt headings exist without user messages");
  }
  pushGroup(checks, `prompts:${profile}`, problems, "prompt index preserves every user text block");
}

/**
 * Spec 05 43.9: Full Fidelity shows both numbers. Every active-path message
 * names its Turn (the reading copies' turn number, or "Before first turn"),
 * and every Prompt Index heading pairs the right Turn with the right Message.
 * Expectations come from the normalized conversation alone.
 */
function checkFullFidelityNumbers(
  messages: readonly NormalizedMessage[],
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const entries = expectReadingCopy(messages).entries;
  const turnLabel = (turn: number | null): string => (turn === null ? "Before first turn" : `Turn ${String(turn)}`);

  const metadataTurns: string[] = [];
  let inTranscript = false;
  for (const item of parsed.orderedListItems) {
    if (item.section === "transcript") {
      inTranscript = true;
    }
    if (!inTranscript || item.section !== "transcript") {
      continue;
    }
    const first = item.text.split(" · ")[0] ?? "";
    if (/^(Turn \d+|Before first turn)$/u.test(first)) {
      metadataTurns.push(first);
    }
  }
  const expectedTurns = entries.map((entry) => turnLabel(entry.turnNumber));
  if (metadataTurns.join("\n") !== expectedTurns.join("\n")) {
    problems.push(
      `message turn numbers ${JSON.stringify(metadataTurns)} do not match ${JSON.stringify(expectedTurns)}`,
    );
  }

  const indexHeadings = section(parsed, "prompt").headings.filter((text) =>
    /^(Turn \d+|Before first turn) · Message \d+$/u.test(text),
  );
  const expectedIndex = entries
    .filter((entry) => entry.message.role.role === "user")
    .map((entry) => `${turnLabel(entry.turnNumber)} · Message ${String(entry.messageNumber)}`);
  if (indexHeadings.join("\n") !== expectedIndex.join("\n")) {
    problems.push(
      `Prompt Index headings ${JSON.stringify(indexHeadings)} do not match ${JSON.stringify(expectedIndex)}`,
    );
  }
  pushGroup(checks, "numbers:full-fidelity", problems, "message and turn numbers match the reading copies");
}

interface ExpectedBranch {
  readonly kind: string;
  readonly from: number | null;
  readonly messages: number;
}

/**
 * Alternate branches re-derived from the normalized tree linkage: each subtree
 * that leaves the provider-designated active path, hanging from a message
 * number on that path (or from the start of the conversation).
 */
function expectedBranches(
  conversation: NormalizedConversation,
  activeMessages: readonly NormalizedMessage[],
): ExpectedBranch[] {
  const designation = readDesignation(conversation.sourceExtras);
  if (designation.status !== "provider-designated") {
    return [];
  }
  const extra = (message: NormalizedMessage, key: string): string | null =>
    message.sourceExtras === null ? null : optionalString(message.sourceExtras[key]);
  const active = new Set(designation.activePathNodeIds);
  const byNode = new Map<string, NormalizedMessage>();
  for (const message of conversation.messages) {
    const nodeId = extra(message, "sourceNodeId");
    if (nodeId !== null) {
      byNode.set(nodeId, message);
    }
  }
  const numberByNode = new Map<string, number>();
  activeMessages.forEach((message, index) => {
    const nodeId = extra(message, "sourceNodeId");
    if (nodeId !== null && !numberByNode.has(nodeId)) {
      numberByNode.set(nodeId, index + 1);
    }
  });
  const children = (message: NormalizedMessage): string[] => {
    const value = message.sourceExtras?.childNodeIds;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  };
  const branches: ExpectedBranch[] = [];
  for (const [nodeId, root] of byNode) {
    const parent = extra(root, "parentNodeId");
    if (active.has(nodeId) || !(parent === null || active.has(parent) || !byNode.has(parent))) {
      continue;
    }
    const seen = new Set<string>();
    const visit = (id: string): void => {
      const message = byNode.get(id);
      if (message === undefined || seen.has(id) || active.has(id)) {
        return;
      }
      seen.add(id);
      for (const child of children(message)) {
        visit(child);
      }
    };
    visit(nodeId);
    const role = root.role.role;
    branches.push({
      kind: role === "user" ? "edited prompt" : role === "assistant" ? "regenerated reply" : "alternative",
      from: parent === null ? null : numberByNode.get(parent) ?? null,
      messages: seen.size,
    });
  }
  return branches;
}

/**
 * Spec 05 43.9 appendix "Other versions": each alternate branch has a heading
 * "Branch <b> · <edited prompt | regenerated reply> after Message <m>" (or "at
 * the start of the conversation") and its messages are numbered "Branch <b> ·
 * <k>". Branch numbers run 1..B in document order, message numbers 1..k inside
 * each branch, branches follow the active path order, and a conversation
 * without branches has no appendix.
 */
function checkBranchAppendix(
  conversation: NormalizedConversation,
  activeMessages: readonly NormalizedMessage[],
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const expected = expectedBranches(conversation, activeMessages);
  const headings = section(parsed, "branches").headings;
  const hasAppendix = parsed.headings.some((item) => item.depth === 2 && item.text === "Other versions");
  if (expected.length === 0) {
    if (hasAppendix) {
      problems.push("the Other versions appendix is present but the conversation has no alternate branch");
    }
    pushGroup(checks, "branches:full-fidelity", problems, "alternate-branch appendix matches the conversation tree");
    return;
  }
  if (!hasAppendix) {
    problems.push(`the Other versions appendix is missing (${String(expected.length)} alternate branch(es))`);
    pushGroup(checks, "branches:full-fidelity", problems, "alternate-branch appendix matches the conversation tree");
    return;
  }
  const actual: { kind: string; from: number | null; messages: number }[] = [];
  let branchNumber = 0;
  for (const heading of headings) {
    const branch = /^Branch (\d+) · (edited prompt|regenerated reply|alternative) (?:at the start of the conversation|after Message (\d+))$/u.exec(heading);
    if (branch !== null) {
      branchNumber += 1;
      if (Number(branch[1]) !== branchNumber) {
        problems.push(`branch heading "${heading}" is out of sequence (expected Branch ${String(branchNumber)})`);
      }
      actual.push({
        kind: branch[2] ?? "",
        from: branch[3] === undefined ? null : Number(branch[3]),
        messages: 0,
      });
      continue;
    }
    const message = /^Branch (\d+) · (\d+)$/u.exec(heading);
    const current = actual[actual.length - 1];
    if (message === null || current === undefined) {
      continue;
    }
    current.messages += 1;
    if (Number(message[1]) !== branchNumber || Number(message[2]) !== current.messages) {
      problems.push(
        `branch message heading "${heading}" should be "Branch ${String(branchNumber)} · ${String(current.messages)}"`,
      );
    }
  }
  const describe = (item: ExpectedBranch): string =>
    `${item.kind} ${item.from === null ? "at start" : `after Message ${String(item.from)}`} (${String(item.messages)} message(s))`;
  const sorted = (items: readonly ExpectedBranch[]): string[] => items.map(describe).sort();
  if (sorted(actual).join("\n") !== sorted(expected).join("\n")) {
    problems.push(
      `alternate branches ${JSON.stringify(sorted(actual))} do not match the tree ${JSON.stringify(sorted(expected))}`,
    );
  }
  let previous = -1;
  for (const item of actual) {
    const position = item.from === null ? 0 : item.from;
    if (position < previous) {
      problems.push("alternate branches are not in active-path order");
      break;
    }
    previous = position;
  }
  pushGroup(checks, "branches:full-fidelity", problems, "alternate-branch appendix matches the conversation tree");
}

/**
 * Spec 05 43.6 (REQ-OUT-028/036): the reading copy carries every visible
 * prompt and reply in full, under the turn the reader saw them in. The
 * conversation is cut at the "## You · N" headings and each turn's section is
 * parsed on its own, so a prompt or reply that is dropped, truncated or moved
 * to another turn is a failure; only the position inside a turn is left to the
 * block checks (fences, tables, links, math, assets).
 */
function checkTurnContent(
  entries: readonly ExpectedReadingEntry[],
  markdown: string,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const buckets = new Map<number | null, string[]>();
  let current: number | null = null;
  for (const line of markdown.split("\n")) {
    const heading = /^## You · (\d+)$/u.exec(line);
    if (heading !== null) {
      current = Number(heading[1]);
    }
    const bucket = buckets.get(current);
    if (bucket === undefined) {
      buckets.set(current, [line]);
    } else {
      bucket.push(line);
    }
  }
  const sectionTexts = new Map<number | null, { readonly plain: string; readonly letters: string }>();
  const sectionCodes = new Map<number | null, readonly string[]>();
  const textOf = (turn: number | null): { readonly plain: string; readonly letters: string } => {
    const cached = sectionTexts.get(turn);
    if (cached !== undefined) {
      return cached;
    }
    const lines = turn === null ? [...(buckets.get(null) ?? [])] : buckets.get(turn) ?? [];
    // A reply that precedes the first turn is part of the preamble bucket.
    const tree = parseMarkdown(lines.join("\n"));
    // Prompt lines are compared on the paragraph text; replies on every word of the turn (headings included).
    const value = { plain: inspect(tree).text.replaceAll(" ", " "), letters: lettersOnly(plain(tree)) };
    sectionTexts.set(turn, value);
    sectionCodes.set(turn, fencedCodeValues(tree));
    return value;
  };

  for (const entry of entries) {
    if (!entry.visible) {
      continue;
    }
    const where = entry.turnNumber === null ? "before the first turn" : `in turn ${String(entry.turnNumber)}`;
    const section = textOf(entry.turnNumber);
    for (const block of entry.message.content) {
      if (!expectedReadingBlock(entry.message, block)) {
        continue;
      }
      if (block.kind === "text" && entry.message.role.role === "user") {
        for (const line of block.text.replaceAll("\r\n", "\n").split("\n")) {
          const expected = line.replace(/\s+$/u, "").replaceAll("\t", "    ");
          if (expected.trim().length > 0 && !section.plain.includes(expected)) {
            problems.push(`prompt line ${JSON.stringify(expected.slice(0, 60))} is not ${where}`);
          }
        }
      } else if (block.kind === "text" || block.kind === "code") {
        const body =
          block.kind === "text" ? expectedReplyText(block.text) : expectedCanvasContent(entry.message, block) ?? "";
        if (block.kind === "code" && canvasCodeIsFenced(entry.message, block)) {
          const expected = expectedCodeValue(body);
          const codes = sectionCodes.get(entry.turnNumber) ?? [];
          if (expected.length > 0 && !codes.some((value) => value === expected)) {
            problems.push(`reply text ${JSON.stringify(body.slice(0, 60))} is not ${where}`);
          }
        } else {
          for (const paragraph of proseParagraphs(parseMarkdown(body))) {
            const letters = lettersOnly(paragraph);
            if (letters.length > 0 && !section.letters.includes(letters)) {
              problems.push(`reply text ${JSON.stringify(paragraph.slice(0, 60))} is not ${where}`);
            }
          }
        }
      }
    }
  }
  pushGroup(checks, "turn-content:standard", problems, "every visible prompt and reply sits in its own turn");
}

function canvasRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function canvasString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === "string" ? value : null;
}

function canvasBodyLanguage(object: Record<string, unknown>): string | null | undefined {
  const nested = object.document;
  if (nested !== undefined) {
    const nestedObject = canvasRecord(nested);
    if (nestedObject !== null) {
      const nestedLanguage = canvasBodyLanguage(nestedObject);
      if (nestedLanguage !== undefined) {
        return nestedLanguage;
      }
    }
  }
  const content = ["content", "body", "markdown", "text", "code"]
    .map((key) => canvasString(object, key))
    .find((value) => value !== null);
  if (content === undefined || content === null) {
    return undefined;
  }
  const type = canvasString(object, "type")?.toLowerCase();
  return canvasString(object, "language") ?? canvasString(object, "lang") ?? (type === "code" ? "text" : null);
}

function canvasFenceLanguage(object: Record<string, unknown>, fallback: string | null): string | null {
  const type = canvasString(object, "type")?.trim().toLowerCase() ?? "";
  if (type === "document" || type === "text" || type === "markdown") {
    return null;
  }
  if (type === "code" || type.startsWith("code/")) {
    const explicit = canvasString(object, "language") ?? canvasString(object, "lang");
    if (explicit !== null && explicit.trim().length > 0) {
      return explicit;
    }
    const suffix = type.startsWith("code/") ? type.slice("code/".length) : "";
    if (suffix.length > 0) {
      return suffix;
    }
    return fallback ?? "text";
  }
  const nested = canvasRecord(object.document);
  if (nested !== null) {
    return canvasFenceLanguage(nested, fallback);
  }
  return fallback;
}

function canvasCodeIsFenced(message: NormalizedMessage, block: NormalizedContentBlock): boolean {
  if (block.kind !== "code") {
    return false;
  }
  const recipient = message.sourceExtras === null ? null : optionalString(message.sourceExtras.recipient);
  if (recipient !== "canmore.create_textdoc" && recipient !== "canmore.update_textdoc") {
    return false;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(block.code);
  } catch {
    return false;
  }
  const object = canvasRecord(parsed);
  if (object === null) {
    return false;
  }
  const fallback = canvasBodyLanguage(object);
  if (fallback === undefined) {
    return false;
  }
  return canvasFenceLanguage(object, fallback) !== null;
}

function fencedCodeValues(node: MdNode): string[] {
  if (node.type === "code") {
    return [node.value ?? ""];
  }
  return (node.children ?? []).flatMap((child) => fencedCodeValues(child));
}

/** Paragraph, heading and list-item texts of a Markdown tree; code and tables have their own checks. */
function proseParagraphs(node: MdNode): string[] {
  if (node.type === "code" || node.type === "table" || node.type === "html" || node.type === "yaml") {
    return [];
  }
  if (node.type === "paragraph" || node.type === "heading") {
    const text = plainKeepingHtml(node).trim();
    return text.length > 0 ? [text] : [];
  }
  return (node.children ?? []).flatMap((child) => proseParagraphs(child));
}

/** Inline HTML typed in a reply is shown as literal text by the reading copy, so it counts as words. */
function plainKeepingHtml(node: MdNode): string {
  if (node.type === "html") {
    return node.value ?? "";
  }
  if (node.type === "text" || node.type === "inlineCode") {
    return node.value ?? "";
  }
  return (node.children ?? []).map((child) => plainKeepingHtml(child)).join("");
}

function checkOmitted(
  profile: MarkdownFidelityProfile,
  omittedIds: readonly string[],
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const transcript = section(parsed, "transcript");
  const branches = section(parsed, "branches");
  for (const messageId of omittedIds) {
    if (transcript.inlineCodes.includes(messageId) || (profile === "standard" && parsed.inlineCodes.includes(messageId))) {
      problems.push(`off-path message ${messageId} appears on the current path`);
    }
    if (profile === "full-fidelity" && !branches.inlineCodes.includes(messageId)) {
      problems.push(`off-path message ${messageId} is missing from Other versions`);
    }
  }
  pushGroup(
    checks,
    `active-path:${profile}`,
    problems,
    profile === "full-fidelity"
      ? "off-path messages are listed only under Other versions"
      : "off-path message ids are absent",
  );
}

function checkFences(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      if (block.kind === "text" && entryTextMode(entry) === "markdown") {
        for (const code of sourceMarkdownFacts(block.text).codes) {
          if (!takeCode(transcript.codes, code.value, code.lang)) {
            problems.push("a fenced code block inside message Markdown is missing or altered");
          }
        }
      }
      if (block.kind === "code") {
        const lang =
          safeInfo(block.language) && block.language.toLowerCase() !== "unknown"
            ? block.language
            : null;
        if (!takeCode(transcript.codes, block.code, lang)) {
          problems.push("code fence value or language does not match source code");
        }
        if (
          block.language !== null &&
          !safeInfo(block.language)
        ) {
          if (!transcript.inlineCodes.includes(block.language)) {
            problems.push("unsafe language identifier is missing");
          }
        }
      }
      if (block.kind === "deep-research" && block.content !== null) {
        for (const code of splitResearch(block.content).codes) {
          if (!takeCode(transcript.codes, code.value, code.lang)) {
            problems.push("deep research code fence does not match source");
          }
        }
      }
    }
  }
  pushGroup(checks, `fences:${profile}`, problems, "code fences match source code and languages");
}

function checkTables(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const expected: ExpectedTable[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      if (block.kind === "text" && entryTextMode(entry) === "markdown") {
        expected.push(...sourceMarkdownFacts(block.text).tables);
      }
      if (block.kind === "deep-research" && block.content !== null) {
        expected.push(...splitResearch(block.content).tables);
      }
    }
  }
  for (const table of expected) {
    const match = transcript.tables.find((candidate) =>
      !candidate.used && sameTable(candidate, table),
    );
    if (match === undefined) {
      problems.push("a source table is missing or its cells/alignment differ");
      continue;
    }
    match.used = true;
  }
  pushGroup(
    checks,
    `tables:${profile}`,
    problems,
    expected.length === 0
      ? "no source tables were required"
      : "parsed tables match source cells and alignment",
  );
}

function checkLinks(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
  readingCitations?: readonly ReadingCitationEvent[],
): void {
  const problems: string[] = [];
  const citations = collectCitations(included).filter((citation) => profile !== "standard" || expectedSourceUrl(citation.url));
  const expectedUrls: string[] = readingCitations?.flatMap((event) => event.kind === "sources" ? event.urls : []) ?? [];
  for (const citation of citations) {
    if (readingCitations === undefined && citation.url !== null && destinationSafe(citation.url)) {
      expectedUrls.push(citation.url);
    }
  }
  const sourceUrls: string[] = [];
  for (const entry of included) {
    if (entryTextMode(entry) !== "markdown") {
      continue;
    }
    for (const block of entry.blocks) {
      if (block.kind === "text") {
        sourceUrls.push(...sourceMarkdownFacts(block.text).urls);
      }
    }
  }
  const actual = parsed.urls.filter((url) => {
    if (url.startsWith("#") || url.startsWith("Attachments/")) {
      return false;
    }
    const at = sourceUrls.indexOf(url);
    if (at !== -1) {
      sourceUrls.splice(at, 1);
      return false;
    }
    return true;
  });
  const remaining = [...actual];
  for (const url of expectedUrls) {
    const index = remaining.indexOf(url);
    if (index === -1) {
      problems.push(`citation destination ${url} was not parsed`);
      continue;
    }
    remaining.splice(index, 1);
  }
  for (const extra of remaining) {
    problems.push(`parsed destination ${extra} is not a source citation`);
  }
  for (const citation of citations) {
    if (citation.url === null) {
      if (citation.title === null) {
        if (!parsed.text.includes("Unresolved citation")) {
          problems.push("unresolved citation has no visible label");
        }
      } else if (!parsed.inlineCodes.includes(citation.title)) {
        problems.push("unresolved citation title is missing");
      }
      continue;
    }
    if (!destinationSafe(citation.url)) {
      if (parsed.urls.includes(citation.url)) {
        problems.push("unsafe citation destination was emitted as a link");
      }
      if (!parsed.inlineCodes.includes(citation.url)) {
        problems.push("unsafe citation destination is missing from inline code");
      }
    }
    if (profile === "full-fidelity" && citation.title !== null && !parsed.inlineCodes.includes(citation.title) &&
      !parsed.text.includes(citation.title)) {
      problems.push("citation title is missing");
    }
    // REQ-OUT-027: provider source ids are Full Fidelity detail.
    if (profile === "full-fidelity" && citation.sourceId !== null && !parsed.inlineCodes.includes(citation.sourceId)) {
      problems.push("citation source id is missing");
    }
  }
  pushGroup(checks, `links:${profile}`, problems, "links and citations match source destinations");
}

function checkMath(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  markdown: string,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  // REQ-OUT-027: the reading copy's transcript section is "## Conversation".
  let rawTranscript: string;
  if (profile === "standard") {
    // A reply before the first prompt (or a conversation without one) opens
    // with its "**ChatGPT**" label instead of a "## You · N" turn heading.
    const firstTurn = markdown.search(/\n(?:## You · \d+|\*\*ChatGPT\*\*)\n/);
    rawTranscript = firstTurn < 0 ? "" : markdown.slice(firstTurn);
  } else {
    const transcriptMarker = "## Transcript";
    const transcriptStart = markdown.indexOf(transcriptMarker);
    const transcriptTail =
      transcriptStart < 0
        ? ""
        : markdown.slice(transcriptStart + transcriptMarker.length);
    const nextSection = /\n##\s+/.exec(transcriptTail);
    rawTranscript =
      nextSection === null
        ? transcriptTail
        : transcriptTail.slice(0, nextSection.index);
  }
  const expected = new Map<string, number>();

  for (const entry of included) {
    for (const block of entry.blocks) {
      const texts: string[] = [];
      if (block.kind === "text") {
        if (entryTextMode(entry) === "plain") {
          continue;
        }
        texts.push(block.text);
      } else if (block.kind === "reasoning-summary") {
        texts.push(block.summary);
      } else if (block.kind === "deep-research" && block.content !== null) {
        texts.push(...splitResearch(block.content).prose);
      }
      for (const text of texts) {
        for (const span of mathSpans(text)) {
          expected.set(span, (expected.get(span) ?? 0) + 1);
        }
      }
    }
  }

  for (const [span, required] of expected) {
    const observed = Math.max(
      ...canonicalMathForms(span).map((form) => countOccurrences(rawTranscript, form)),
    );
    if (observed < required) {
      problems.push(
        `math source ${JSON.stringify(span)} occurred ${String(observed)} time(s) in raw Transcript but ${String(required)} were required`,
      );
    }
  }

  pushGroup(
    checks,
    `math:${profile}`,
    problems,
    "math source spans remain verbatim in the raw Transcript while the independent CommonMark tree validates surrounding structure",
  );
}
function checkAssets(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      const asset = assetOf(block);
      if (asset === null) {
        continue;
      }
      // REQ-OUT-027: the reading copy names the file and its type; hashes and
      // provider identifiers belong to Full Fidelity.
      const identities = profile === "standard"
        ? [asset.originalName, asset.mimeType]
        : [asset.originalName, asset.mimeType, asset.sha256, asset.sourceId, asset.providerId];
      for (const value of identities) {
        if (value !== null && !transcript.inlineCodes.includes(value)) {
          problems.push(`asset identity ${value} is missing`);
        }
      }
      if (block.kind === "image") {
        if (block.altText !== null && !transcript.inlineCodes.includes(block.altText)) {
          problems.push("image alt text is missing");
        }
        if (block.caption !== null && !transcript.inlineCodes.includes(block.caption)) {
          problems.push("image caption is missing");
        }
      }
      if (
        block.kind === "video-realtime-media-reference" &&
        block.description !== null &&
        !transcript.inlineCodes.includes(block.description)
      ) {
        problems.push("media description is missing");
      }
    }
  }
  pushGroup(checks, `assets:${profile}`, problems, "asset identities survive parsing");
}

function checkArtifacts(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      if (block.kind !== "artifact") {
        continue;
      }
      for (const value of [block.artifactKind, block.sourceType, block.sourceId, block.title]) {
        if (value !== null && !transcript.inlineCodes.includes(value)) {
          problems.push(`artifact field ${value} is missing`);
        }
      }
      if (!takeJson(transcript.codes, block.rawPayload)) {
        problems.push("artifact payload was not parsed from a JSON code block");
      }
    }
  }
  pushGroup(checks, `artifacts:${profile}`, problems, "artifacts keep identity and payload");
}

function checkAuxiliary(
  profile: MarkdownFidelityProfile,
  messages: readonly NormalizedMessage[],
  included: readonly {
    readonly message: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const omittedMessages = messages.filter((message) =>
    message.content.some((block) => !includedInProfile(block.kind, "standard")),
  ).length;
  const noteCount = countOccurrences(transcript.text, AUXILIARY_NOTE);
  if (profile === "standard") {
    // REQ-OUT-027: the reading copy omits auxiliary content without notices.
    if (omittedMessages > 0 && noteCount > 0) {
      problems.push("reading copy still carries auxiliary-content notices");
    }
  } else if (noteCount > 0) {
    problems.push("full fidelity still claims auxiliary content was omitted");
  }

  if (profile === "full-fidelity") {
    for (const entry of included) {
      for (const block of entry.blocks) {
        if (block.kind === "tool-call") {
          if (!transcript.inlineCodes.includes(block.toolName)) {
            problems.push("tool call name is missing");
          }
          if (block.callId !== null && !transcript.inlineCodes.includes(block.callId)) {
            problems.push("tool call id is missing");
          }
          if (!takeJson(transcript.codes, block.arguments)) {
            problems.push("tool call arguments were not parsed");
          }
        } else if (block.kind === "tool-result") {
          if (!transcript.inlineCodes.includes(block.toolName)) {
            problems.push("tool result name is missing");
          }
          if (!takeJson(transcript.codes, block.result)) {
            problems.push("tool result payload was not parsed");
          }
        } else if (block.kind === "execution-output") {
          const lang = safeInfo(block.stream) ? block.stream : null;
          if (!takeCode(transcript.codes, block.output, lang)) {
            problems.push("execution output fence does not match");
          }
        } else if (block.kind === "reasoning-summary") {
          if (!transcript.text.includes(block.summary)) {
            problems.push("provider-exposed reasoning summary is missing");
          }
          if (block.metadata !== null && !takeJson(transcript.codes, block.metadata)) {
            problems.push("reasoning metadata was not parsed");
          }
        } else if (block.kind === "unknown") {
          if (!transcript.inlineCodes.includes(block.sourceType)) {
            problems.push("unknown content type is missing");
          }
          if (!takeJson(transcript.codes, block.raw)) {
            problems.push("unknown content payload was not parsed");
          }
        } else if (block.kind === "deep-research") {
          if (block.title !== null && !transcript.inlineCodes.includes(block.title)) {
            problems.push("deep research title is missing");
          }
          if (block.content !== null) {
            const pieces = splitResearch(block.content);
            for (const heading of pieces.headings) {
              if (!transcript.headings.includes(heading)) {
                problems.push("deep research heading is missing");
              }
            }
            for (const line of pieces.prose) {
              if (!transcript.text.includes(line)) {
                problems.push("deep research prose is missing");
              }
            }
          }
          if (block.rawPayload !== null) {
            for (const [key, value] of activityEntries(block.rawPayload)) {
              if (!transcript.inlineCodes.includes(key)) {
                problems.push(`deep research activity ${key} is missing`);
              }
              if (!takeJson(transcript.codes, value)) {
                problems.push(`deep research activity ${key} payload was not parsed`);
              }
            }
            if (!takeJson(transcript.codes, block.rawPayload)) {
              problems.push("deep research technical payload was not parsed");
            }
          }
        }
      }
    }
  } else {
    for (const entry of included) {
      for (const block of entry.blocks) {
        if (block.kind === "deep-research") {
          if (block.title !== null && !transcript.inlineCodes.includes(block.title)) {
            problems.push("deep research title is missing");
          }
          if (block.content !== null) {
            const pieces = splitResearch(block.content);
            for (const heading of pieces.headings) {
              if (!transcript.headings.includes(heading)) {
                problems.push("deep research heading is missing");
              }
            }
            for (const line of pieces.prose) {
              if (!transcript.text.includes(line)) {
                problems.push("deep research prose is missing");
              }
            }
          }
          if (block.content === null && block.rawPayload !== null) {
            if (!takeJson(transcript.codes, block.rawPayload)) {
              problems.push("deep research payload was not parsed");
            }
          }
        }
      }
    }
  }
  pushGroup(checks, `auxiliary:${profile}`, problems, "auxiliary coverage matches the profile");
}

function checkObjects(
  profile: MarkdownFidelityProfile,
  conversation: NormalizedConversation,
  objects: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  if (profile !== "full-fidelity") {
    pushGroup(checks, `objects:${profile}`, problems, "non-message objects are not required for standard");
    return;
  }
  for (const object of conversation.nonMessageObjects) {
    const titledCanvas =
      object.objectKind === "canvas" &&
      object.title !== null &&
      objects.headings.includes(object.title);
    if (
      !titledCanvas &&
      !objects.headings.includes(object.objectKind) &&
      !objects.inlineCodes.includes(object.objectKind)
    ) {
      problems.push(`non-message object kind ${object.objectKind} is missing`);
    }
    for (const value of [object.sourceType, object.sourceId]) {
      if (value !== null && !objects.inlineCodes.includes(value)) {
        problems.push(`non-message object field ${value} is missing`);
      }
    }
    if (
      object.title !== null &&
      !objects.inlineCodes.includes(object.title) &&
      !objects.headings.includes(object.title)
    ) {
      problems.push(`non-message object field ${object.title} is missing`);
    }
    if (!takeJson(objects.codes, object.rawPayload)) {
      problems.push("non-message object payload was not parsed");
    }
    if (object.objectKind === "canvas") {
      const payload = object.rawPayload;
      const body =
        typeof payload === "object" &&
        payload !== null &&
        !Array.isArray(payload)
          ? ["content", "body", "markdown", "text", "code"]
              .map((key) =>
                typeof (payload as Readonly<Record<string, unknown>>)[key] === "string"
                  ? (payload as Readonly<Record<string, unknown>>)[key] as string
                  : null,
              )
              .find((value) => value !== null) ?? null
          : typeof payload === "string"
            ? payload
            : null;
      if (body !== null && !objects.text.includes(body)) {
        problems.push("Canvas document body is missing");
      }
    }
  }
  pushGroup(checks, `objects:${profile}`, problems, "non-message objects match source identity");
}

function checkCoverage(
  profile: MarkdownFidelityProfile,
  messages: readonly NormalizedMessage[],
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  if (messages.length === 0) {
    pushGroup(checks, `coverage:${profile}`, problems, "no messages to sample");
    return;
  }
  const indexes = new Set<number>([0, messages.length - 1]);
  if (messages.length >= 3) {
    indexes.add(Math.floor((messages.length - 1) / 2));
  }
  for (const index of indexes) {
    const message = messages[index];
    if (message !== undefined && !parsed.inlineCodes.includes(message.messageId)) {
      problems.push(`representative message ${message.messageId} is missing`);
    }
  }
  pushGroup(checks, `coverage:${profile}`, problems, "opening, middle, and trailing messages are present");
}

function collectCitations(
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
): NormalizedCitationReference[] {
  const citations: NormalizedCitationReference[] = [];
  for (const entry of included) {
    for (const block of entry.blocks) {
      if (block.kind === "citation-reference") {
        citations.push(block.reference);
      } else if (block.kind === "search-source-group" || block.kind === "deep-research") {
        citations.push(...block.sources);
      }
    }
  }
  return citations;
}

function includedInProfile(
  kind: NormalizedContentBlock["kind"],
  profile: MarkdownFidelityProfile,
): boolean {
  if (profile === "full-fidelity") {
    return true;
  }
  return STANDARD_KINDS.has(kind);
}

function assetOf(
  block: NormalizedContentBlock,
): { readonly originalName: string | null; readonly mimeType: string | null; readonly sha256: string | null; readonly sourceId: string | null; readonly providerId: string | null } | null {
  if (
    block.kind === "file-attachment" ||
    block.kind === "image" ||
    block.kind === "video-realtime-media-reference"
  ) {
    return block.asset;
  }
  if (block.kind === "audio-transcription") {
    return block.asset;
  }
  return null;
}

function activityEntries(
  payload: NormalizedJsonValue,
): readonly (readonly [string, NormalizedJsonValue])[] {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return [];
  }
  const entries: (readonly [string, NormalizedJsonValue])[] = [];
  for (const [key, value] of Object.entries(payload)) {
    const normalized = key.toLowerCase().replace(/[_-]/g, "");
    if (ACTIVITY_KEYS.has(normalized)) {
      entries.push([key, value]);
    }
  }
  return entries;
}

function roleLabel(message: NormalizedMessage): string {
  const label = ROLE_LABELS[message.role.role];
  if (message.role.sourceRole === message.role.role) {
    return label;
  }
  return `${label} (${message.role.sourceRole})`;
}

function selectActiveMessages(
  conversation: NormalizedConversation,
): {
  readonly messages: readonly NormalizedMessage[];
  readonly omittedMessageIds: readonly string[];
} {
  const designation = readDesignation(conversation.sourceExtras);
  if (designation.status !== "provider-designated") {
    return {
      messages: conversation.messages,
      omittedMessageIds: [],
    };
  }
  const byNode = new Map<string, NormalizedMessage[]>();
  const pathIds = new Set(designation.activePathNodeIds);
  for (const message of conversation.messages) {
    const nodeId = linkedNodeId(message, pathIds);
    if (nodeId === null) {
      continue;
    }
    const group = byNode.get(nodeId);
    if (group === undefined) {
      byNode.set(nodeId, [message]);
    } else {
      group.push(message);
    }
  }
  const selected: NormalizedMessage[] = [];
  const used = new Set<NormalizedMessage>();
  for (const nodeId of designation.activePathNodeIds) {
    const group = byNode.get(nodeId);
    if (group === undefined) {
      continue;
    }
    for (const message of group) {
      if (used.has(message)) {
        continue;
      }
      used.add(message);
      selected.push(message);
    }
  }
  return {
    messages: selected,
    omittedMessageIds: conversation.messages
      .filter((message) => !used.has(message))
      .map((message) => message.messageId),
  };
}

function readDesignation(
  extras: NormalizedJsonObject | null,
):
  | { readonly status: "provider-designated"; readonly activePathNodeIds: readonly string[] }
  | { readonly status: "not-designated" }
  | { readonly status: "unusable" } {
  if (extras === null || !Object.hasOwn(extras, "branchTree")) {
    return { status: "not-designated" };
  }
  const branchTreeValue = extras.branchTree;
  if (branchTreeValue === undefined) {
    return { status: "unusable" };
  }
  const branchTree = jsonObject(branchTreeValue);
  if (branchTree === null) {
    return { status: "unusable" };
  }
  const currentNodeId = typeof branchTree.currentNodeId === "string" &&
      branchTree.currentNodeId.length > 0
    ? branchTree.currentNodeId
    : null;
  const activePath = branchTree.activePathNodeIds;
  if (
    currentNodeId === null ||
    !Array.isArray(activePath) ||
    activePath.length === 0 ||
    activePath.some((item) => typeof item !== "string" || item.length === 0)
  ) {
    return { status: "unusable" };
  }
  return {
    status: "provider-designated",
    activePathNodeIds: activePath.filter((item): item is string => typeof item === "string"),
  };
}

function linkedNodeId(
  message: NormalizedMessage,
  pathIds: ReadonlySet<string>,
): string | null {
  const sourceNodeId = message.sourceExtras === null
    ? null
    : optionalString(message.sourceExtras.sourceNodeId);
  if (sourceNodeId !== null) {
    return sourceNodeId;
  }
  if (pathIds.has(message.messageId)) {
    return message.messageId;
  }
  return null;
}

function parseMarkdown(markdown: string): MdNode {
  const tree: Root = unified().use(remarkParse).use(remarkGfm).parse(markdown);
  return tree as unknown as MdNode;
}

function inspect(tree: MdNode): ParsedDocument {
  const headings: { depth: number; text: string }[] = [];
  const orderedListItems: { section: string; text: string }[] = [];
  const inlineCodes: string[] = [];
  const textParts: string[] = [];
  const urls: string[] = [];
  const definitions = new Map<string, string>();
  const references: string[] = [];
  const sections = new Map<string, SectionFacts>();
  let sectionName = "preamble";

  const ensure = (name: string): SectionFacts => {
    const existing = sections.get(name);
    if (existing !== undefined) {
      return existing;
    }
    const created: SectionFacts = {
      codes: [],
      tables: [],
      text: "",
      inlineCodes: [],
      headings: [],
      links: [],
    };
    sections.set(name, created);
    return created;
  };

  const visit = (node: MdNode): void => {
    if (node.type === "heading") {
      const text = plain(node);
      // R9: only CBM's own level-2 headings switch sections; headings inside
      // message content are nested at level 4+ and cannot hijack a section.
      if ((node.depth ?? 0) <= 2) {
        sectionName = sectionForHeading(text, sectionName);
      }
      const current = ensure(sectionName);
      current.headings.push(text);
      headings.push({ depth: node.depth ?? 0, text });
    } else if (
      node.type === "paragraph" &&
      sectionName === "preamble" &&
      (node.children ?? []).length === 1 &&
      (node.children ?? [])[0]?.type === "strong"
    ) {
      // The "**ChatGPT**" reply label of a reply that precedes the first turn
      // (spec 05 section 43.6) opens the transcript, as a turn heading would.
      sectionName = "transcript";
    } else if (node.type === "listItem") {
      orderedListItems.push({ section: sectionName, text: plain(node) });
    } else if (node.type === "code") {
      ensure(sectionName).codes.push({
        value: node.value ?? "",
        lang: node.lang ?? null,
        used: false,
      });
    } else if (node.type === "table") {
      ensure(sectionName).tables.push({
        align: node.align ?? [],
        rows: (node.children ?? []).map((row) =>
          (row.children ?? []).map((cell) => plain(cell)),
        ),
        used: false,
      });
    } else if (node.type === "inlineCode") {
      const value = node.value ?? "";
      inlineCodes.push(value);
      ensure(sectionName).inlineCodes.push(value);
    } else if (node.type === "text") {
      textParts.push(node.value ?? "");
      const current = ensure(sectionName);
      current.text += node.value ?? "";
    } else if (node.type === "link") {
      if (node.url !== undefined) {
        urls.push(node.url);
        ensure(sectionName).links.push({
          url: node.url,
          text: plain(node),
        });
      }
    } else if (node.type === "definition") {
      if (node.identifier !== undefined && node.url !== undefined) {
        definitions.set(node.identifier, node.url);
        urls.push(node.url);
      }
    } else if (node.type === "linkReference") {
      if (node.identifier !== undefined) {
        references.push(node.identifier);
      }
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  };
  visit(tree);
  for (const identifier of references) {
    const url = definitions.get(identifier);
    if (url !== undefined && !urls.includes(url)) {
      urls.push(url);
    }
  }
  return {
    headings,
    listItems: orderedListItems.map((item) => item.text),
    orderedListItems,
    inlineCodes,
    text: textParts.join(""),
    sections,
    urls,
  };
}

function sectionForHeading(text: string, current: string): string {
  if (text === "Prompt Index") {
    return "prompt";
  }
  if (text === "Transcript" || text === "Conversation" || READING_TURN.test(text)) {
    return "transcript";
  }
  if (text === "Other versions") {
    return "branches";
  }
  if (text === "Non-message objects") {
    return "objects";
  }
  if (text === "Citation references") {
    return "citations";
  }
  if (text === "Conversation metadata" || text === "Conversation details") {
    return "metadata";
  }
  return current;
}

function section(parsed: ParsedDocument, name: string): SectionFacts {
  return parsed.sections.get(name) ?? {
    codes: [],
    tables: [],
    text: "",
    inlineCodes: [],
    headings: [],
    links: [],
  };
}

function plain(node: MdNode): string {
  if (node.type === "text" || node.type === "inlineCode") {
    return node.value ?? "";
  }
  if (node.type === "break") {
    return "\n";
  }
  let text = "";
  for (const child of node.children ?? []) {
    text += plain(child);
  }
  return text;
}

function takeCode(
  codes: CodeFact[],
  source: string,
  lang: string | null,
): boolean {
  const expected = expectedCodeValue(source);
  const match = codes.find((code) =>
    !code.used &&
    code.value === expected &&
    (lang === null ? code.lang === null : code.lang === lang),
  );
  if (match === undefined) {
    return false;
  }
  match.used = true;
  return true;
}

function takeJson(codes: CodeFact[], value: NormalizedJsonValue): boolean {
  const match = codes.find((code) => {
    if (code.used || code.lang !== "json") {
      return false;
    }
    try {
      return jsonEqual(JSON.parse(code.value) as unknown, value);
    } catch {
      return false;
    }
  });
  if (match === undefined) {
    return false;
  }
  match.used = true;
  return true;
}

function expectedCodeValue(content: string): string {
  const body = content.length === 0 || content.endsWith("\n")
    ? content
    : `${content}\n`;
  return body.replace(/^(\r?\n|\r)|(\r?\n|\r)$/g, "");
}

function extractTables(text: string): ExpectedTable[] {
  const lines = text.split("\n");
  const tables: ExpectedTable[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const header = splitRow(lines[index] ?? "");
    const delimiter = splitRow(lines[index + 1] ?? "");
    if (
      header === null ||
      delimiter === null ||
      delimiter.length === 0 ||
      !delimiter.every((cell) => /^:?-{3,}:?$/.test(cell))
    ) {
      continue;
    }
    const body: string[][] = [];
    let cursor = index + 2;
    while (cursor < lines.length) {
      const line = lines[cursor] ?? "";
      if (line.trim().length === 0) {
        break;
      }
      const cells = splitRow(line);
      if (cells === null) {
        break;
      }
      body.push(cells);
      cursor += 1;
    }
    const width = Math.max(
      header.length,
      delimiter.length,
      ...body.map((row) => row.length),
      0,
    );
    const align = delimiter.map(delimiterAlign);
    while (align.length < width) {
      align.push(null);
    }
    tables.push({
      align: align.slice(0, width),
      rows: [padRow(header, width), ...body.map((row) => padRow(row, width))],
    });
    index = cursor - 1;
  }
  return tables;
}

function splitResearch(content: string): ResearchPieces {
  const lines = content.split("\n");
  const codes: { value: string; lang: string | null }[] = [];
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const fence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[index] ?? "");
    if (fence === null) {
      kept.push(lines[index] ?? "");
      continue;
    }
    const marker = fence[1] ?? "";
    const info = (fence[2] ?? "").trim().split(/\s+/u)[0] ?? "";
    const close = findFenceClose(lines, index + 1, marker[0] ?? "`", marker.length);
    if (close === -1) {
      kept.push(lines[index] ?? "");
      continue;
    }
    codes.push({
      value: lines.slice(index + 1, close).join("\n"),
      lang: info.length === 0 || !safeInfo(info) ? null : info,
    });
    index = close;
  }
  const tables = extractTables(kept.join("\n"));
  const tableLines = new Set<string>();
  for (const table of tables) {
    // table lines are removed from prose by skipping delimiter-shaped regions below
    void table;
  }
  const headings: string[] = [];
  const prose: string[] = [];
  const sourceLines = kept;
  for (let index = 0; index < sourceLines.length; index += 1) {
    const header = splitRow(sourceLines[index] ?? "");
    const delimiter = splitRow(sourceLines[index + 1] ?? "");
    if (
      header !== null &&
      delimiter !== null &&
      delimiter.length > 0 &&
      delimiter.every((cell) => /^:?-{3,}:?$/.test(cell))
    ) {
      index += 1;
      while (index + 1 < sourceLines.length) {
        const next = sourceLines[index + 1] ?? "";
        if (next.trim().length === 0 || splitRow(next) === null) {
          break;
        }
        index += 1;
      }
      continue;
    }
    const heading = /^ {0,3}#{1,6} +(.*)$/.exec(sourceLines[index] ?? "");
    if (heading !== null) {
      headings.push((heading[1] ?? "").trim());
      continue;
    }
    const line = (sourceLines[index] ?? "").trim();
    if (line.length > 0) {
      prose.push(line);
    }
  }
  void tableLines;
  return { codes, tables, headings, prose };
}

function findFenceClose(
  lines: readonly string[],
  start: number,
  markerCharacter: string,
  minimumLength: number,
): number {
  const pattern = new RegExp(
    "^ {0,3}" +
      (markerCharacter === "`" ? "`" : "~") +
      "{" +
      String(minimumLength) +
      ",}[ \\t]*$",
  );
  for (let index = start; index < lines.length; index += 1) {
    if (pattern.test(lines[index] ?? "")) {
      return index;
    }
  }
  return -1;
}

function splitRow(line: string): string[] | null {
  if (!line.includes("|")) {
    return null;
  }
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] ?? "";
    if (character === "\\" && index + 1 < line.length) {
      current += character + (line[index + 1] ?? "");
      index += 1;
      continue;
    }
    if (character === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  if (cells[0] === "") {
    cells.shift();
  }
  if (cells.length > 0 && cells[cells.length - 1] === "") {
    cells.pop();
  }
  return cells.length >= 2 ? cells : null;
}

function delimiterAlign(cell: string): "left" | "right" | "center" | null {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  if (left && right) {
    return "center";
  }
  if (right) {
    return "right";
  }
  if (left) {
    return "left";
  }
  return null;
}

function padRow(cells: readonly string[], width: number): readonly string[] {
  const padded = [...cells];
  while (padded.length < width) {
    padded.push("");
  }
  return padded;
}

function sameTable(
  actual: TableFact,
  expected: ExpectedTable,
): boolean {
  return JSON.stringify(actual.align) === JSON.stringify(expected.align) &&
    JSON.stringify(actual.rows) === JSON.stringify(expected.rows);
}

function mathSpans(text: string): string[] {
  const spans: string[] = [];
  let index = 0;
  while (index < text.length) {
    const match = matchMathAt(text, index);
    if (match !== null) {
      spans.push(text.slice(index, match.end));
      index = match.end;
      continue;
    }
    index += 1;
  }
  return spans;
}

function matchMathAt(
  text: string,
  index: number,
): { readonly end: number } | null {
  if (isEscaped(text, index)) {
    return null;
  }
  if (text.startsWith("$$", index)) {
    const close = text.indexOf("$$", index + 2);
    return close === -1 ? null : { end: close + 2 };
  }
  if (text.startsWith("\\[", index)) {
    const close = text.indexOf("\\]", index + 2);
    return close === -1 ? null : { end: close + 2 };
  }
  if (text.startsWith("\\(", index)) {
    const close = text.indexOf("\\)", index + 2);
    return close === -1 ? null : { end: close + 2 };
  }
  if (text[index] !== "$" || text[index + 1] === "$") {
    return null;
  }
  const next = text[index + 1];
  if (
    next === undefined ||
    next === " " ||
    next === "\n" ||
    next === "\t" ||
    (next >= "0" && next <= "9")
  ) {
    return null;
  }
  for (let cursor = index + 1; cursor < text.length; cursor += 1) {
    const character = text[cursor];
    if (character === "\n") {
      return null;
    }
    if (
      character === "$" &&
      !isEscaped(text, cursor) &&
      text[cursor - 1] !== " " &&
      text[cursor - 1] !== "\t"
    ) {
      return { end: cursor + 1 };
    }
  }
  return null;
}

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (
    let cursor = index - 1;
    cursor >= 0 && text[cursor] === "\\";
    cursor -= 1
  ) {
    count += 1;
  }
  return count % 2 === 1;
}

function safeInfo(value: string | null): value is string {
  return value !== null && /^[A-Za-z0-9_+.#-]{1,64}$/.test(value);
}

function destinationSafe(url: string): boolean {
  return !/[\s<>`]/.test(url);
}

function countOccurrences(text: string, needle: string): number {
  if (needle.length === 0) {
    return 0;
  }
  let count = 0;
  let from = 0;
  while (from <= text.length) {
    const at = text.indexOf(needle, from);
    if (at === -1) {
      return count;
    }
    count += 1;
    from = at + needle.length;
  }
  return count;
}

function jsonEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }
  if (typeof left !== typeof right) {
    return false;
  }
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => jsonEqual(item, right[index]));
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = new Set([...Object.keys(leftRecord), ...Object.keys(rightRecord)]);
  for (const key of keys) {
    if (!jsonEqual(leftRecord[key], rightRecord[key])) {
      return false;
    }
  }
  return true;
}

function jsonObject(value: NormalizedJsonValue): NormalizedJsonObject | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as NormalizedJsonObject;
}

function optionalString(value: NormalizedJsonValue | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function decodeUtf8(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  return text;
}

function pushGroup(
  checks: MarkdownFidelityCheck[],
  id: string,
  problems: readonly string[],
  okDetail: string,
): void {
  if (problems.length === 0) {
    checks.push(check(id, "pass", okDetail));
    return;
  }
  checks.push(check(id, "fail", problems[0] ?? "fidelity check failed"));
}

function check(
  id: string,
  disposition: MarkdownFidelityDisposition,
  detail: string,
): MarkdownFidelityCheck {
  return Object.freeze({ id, disposition, detail });
}


// ---------------------------------------------------------------------------
// Round 9: role-aware expectations.
//
// Assistant text is provider Markdown and is checked by parsing the SOURCE
// text independently (tables, fenced code, links). Typed text (user, tool,
// system) is literal and is checked character-for-character against the
// parsed transcript text. The contract for LaTeX delimiters is documented in
// ADR-0032 (round 9): `\(x\)` may be written as `$x$` and `\[x\]` as `$$x$$`.
// ---------------------------------------------------------------------------

type EntryTextMode = "markdown" | "plain";

function entryTextMode(entry: {
  readonly message?: NormalizedMessage;
  readonly blocks?: readonly NormalizedContentBlock[];
}): EntryTextMode {
  return entry.message === undefined || entry.message.role.role === "assistant"
    ? "markdown"
    : "plain";
}

export function canonicalMathForms(span: string): string[] {
  const forms = [span, span.replaceAll("\\", "\\\\")];
  if (span.startsWith("\\[") && span.endsWith("\\]")) {
    forms.push(`$$${span.slice(2, -2)}$$`);
  } else if (span.startsWith("\\(") && span.endsWith("\\)")) {
    forms.push(`$${span.slice(2, -2).trim()}$`);
  }
  return forms;
}

function canonicalizeSourceMath(text: string): string {
  let output = "";
  let index = 0;
  while (index < text.length) {
    const match = matchMathAt(text, index);
    if (match !== null) {
      const span = text.slice(index, match.end);
      const forms = canonicalMathForms(span);
      output += forms[forms.length - 1] ?? span;
      index = match.end;
      continue;
    }
    output += text[index] ?? "";
    index += 1;
  }
  return output;
}

interface SourceMarkdownFacts {
  readonly codes: { readonly value: string; readonly lang: string | null }[];
  readonly tables: ExpectedTable[];
  readonly urls: string[];
}

function sourceMarkdownFacts(text: string): SourceMarkdownFacts {
  const codes: { value: string; lang: string | null }[] = [];
  const urls: string[] = [];
  const visitRaw = (node: MdNode): void => {
    if (node.type === "code") {
      const lang = node.lang ?? null;
      codes.push({
        value: node.value ?? "",
        lang: lang === null || lang.toLowerCase() === "unknown" ? null : lang,
      });
    } else if (node.type === "link" && node.url !== undefined) {
      urls.push(node.url);
    } else if (node.type === "definition" && node.url !== undefined) {
      urls.push(node.url);
    }
    for (const child of node.children ?? []) {
      visitRaw(child);
    }
  };
  visitRaw(parseMarkdown(text));
  const tables: ExpectedTable[] = [];
  const visitTables = (node: MdNode): void => {
    if (node.type === "table") {
      tables.push({
        align: (node.align ?? []) as ExpectedTable["align"],
        rows: (node.children ?? []).map((row) =>
          (row.children ?? []).map((cell) => plain(cell)),
        ),
      });
    }
    for (const child of node.children ?? []) {
      visitTables(child);
    }
  };
  visitTables(parseMarkdown(canonicalizeSourceMath(text)));
  return { codes, tables, urls };
}

/** Letters and digits only: formatting, punctuation and markers are not content. */
function lettersOnly(value: string): string {
  return value.replace(/[^\p{L}\p{N}]+/gu, "");
}

function normalizePlainCompare(text: string): string {
  return text.replaceAll("\u00a0", " ");
}

function checkPlainText(
  profile: MarkdownFidelityProfile,
  included: readonly {
    readonly message: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const haystack = normalizePlainCompare(transcript.text);
  for (const entry of included) {
    if (entryTextMode(entry) !== "plain") {
      continue;
    }
    for (const block of entry.blocks) {
      const texts =
        block.kind === "text"
          ? [block.text]
          : block.kind === "audio-transcription" && block.transcript !== null
            ? [block.transcript]
            : [];
      for (const text of texts) {
        for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
          const expected = line.replace(/\s+$/u, "");
          if (expected.trim().length === 0) {
            continue;
          }
          if (!haystack.includes(expected.replaceAll("\t", "    "))) {
            problems.push(`literal text line is not rendered verbatim: ${JSON.stringify(expected.slice(0, 60))}`);
          }
        }
      }
    }
  }
  pushGroup(checks, `plain-text:${profile}`, problems, "typed text renders character-for-character with its line breaks");
}
