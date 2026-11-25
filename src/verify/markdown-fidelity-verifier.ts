import type { Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type {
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

  checkIdentity(profile, input, parsed, checks);
  if (profile === "standard") {
    // REQ-OUT-027: reading copy - speaker labels, no ids, no Prompt Index.
    checkReadingMessages(included, transcript, checks);
    pushGroup(checks, "prompts:standard", [], "reading copy carries no Prompt Index");
  } else {
    checkMessages(profile, included.map((item) => item.message), transcript, parsed, checks);
    checkPrompts(profile, selected.messages, prompt, checks);
  }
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
  if (profile === "standard") {
    checkReadingCoverage(included, transcript, checks);
  } else {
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
  const profileItem = parsed.listItems.find((item) =>
    item.startsWith("Markdown profile:"),
  );
  if (profile === "full-fidelity" && profileItem !== `Markdown profile: ${profile}`) {
    problems.push("markdown profile marker does not match the document profile");
  }
  pushGroup(checks, `identity:${profile}`, problems, "title, id, and profile marker match");
}

const READING_LABEL = /^(You|ChatGPT|System|Tool|Other) · #(\d+)$/u;
const READING_SPEAKERS: Readonly<Record<string, string>> = {
  user: "You",
  assistant: "ChatGPT",
  system: "System",
  tool: "Tool",
  other: "Other",
};

/** REQ-OUT-027: expected reading-copy labels for messages with visible content. */
function expectedReadingLabels(
  included: readonly { readonly message: NormalizedMessage; readonly blocks: readonly NormalizedContentBlock[] }[],
): string[] {
  return included.flatMap((item, index) =>
    !item.blocks.some(shownInReadingCopy)
      ? []
      : [`${READING_SPEAKERS[item.message.role.role] ?? "Other"} · #${String(index + 1)}`],
  );
}
/**
 * REQ-OUT-027 (verifier copy, independent of the renderer): whitespace-only
 * text is not reading content, so a message made only of it has no label.
 */
function shownInReadingCopy(block: NormalizedContentBlock): boolean {
  return block.kind !== "text" || block.text.trim().length > 0;
}
function checkReadingMessages(
  included: readonly { readonly message: NormalizedMessage; readonly blocks: readonly NormalizedContentBlock[] }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const labels = transcript.headings.filter((text) => READING_LABEL.test(text));
  const expected = expectedReadingLabels(included);
  pushGroup(
    checks,
    "messages:standard",
    labels.join("\n") === expected.join("\n")
      ? []
      : [`reading-copy labels ${JSON.stringify(labels)} do not match ${JSON.stringify(expected)}`],
    "reading-copy speakers and message numbers match",
  );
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
    if (item.text.startsWith("Role: ")) {
      roles.push(item.text);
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
    const heading = `Prompt for message ${String(number)}`;
    if (!prompt.headings.includes(heading)) {
      problems.push(`${heading} is missing`);
    }
    const jump = prompt.links.some((link) =>
      link.text === `Jump to message ${String(number)}` &&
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
  if (userIndex === 0 && prompt.headings.some((text) => text.startsWith("Prompt for message"))) {
    problems.push("prompt headings exist without user messages");
  }
  pushGroup(checks, `prompts:${profile}`, problems, "prompt index preserves every user text block");
}

function checkOmitted(
  profile: MarkdownFidelityProfile,
  omittedIds: readonly string[],
  parsed: ParsedDocument,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  for (const messageId of omittedIds) {
    if (parsed.inlineCodes.includes(messageId)) {
      problems.push(`off-path message ${messageId} appears in the parsed markdown`);
    }
  }
  pushGroup(
    checks,
    `active-path:${profile}`,
    problems,
    "off-path message ids are absent",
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
): void {
  const problems: string[] = [];
  const citations = collectCitations(included);
  const expectedUrls: string[] = [];
  for (const citation of citations) {
    if (citation.url !== null && destinationSafe(citation.url)) {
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
    if (citation.title !== null && !parsed.inlineCodes.includes(citation.title) &&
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
  const transcriptMarker = profile === "standard" ? "## Conversation" : "## Transcript";
  const transcriptStart = markdown.indexOf(transcriptMarker);
  const transcriptTail =
    transcriptStart < 0
      ? ""
      : markdown.slice(transcriptStart + transcriptMarker.length);
  const nextSection = /\n##\s+/.exec(transcriptTail);
  const rawTranscript =
    nextSection === null
      ? transcriptTail
      : transcriptTail.slice(0, nextSection.index);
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

/**
 * REQ-OUT-027: the reading copy has no message ids, so the opening, middle
 * and trailing messages with visible content are found by their "#N" label.
 */
function checkReadingCoverage(
  included: readonly { readonly message: NormalizedMessage; readonly blocks: readonly NormalizedContentBlock[] }[],
  transcript: SectionFacts,
  checks: MarkdownFidelityCheck[],
): void {
  const problems: string[] = [];
  const rendered = new Set(
    transcript.headings
      .map((text) => READING_LABEL.exec(text)?.[2])
      .filter((value): value is string => value !== undefined),
  );
  const visible = included
    .map((item, index) => ({ blocks: item.blocks, number: index + 1 }))
    .filter((entry) => entry.blocks.some(shownInReadingCopy));
  if (visible.length === 0) {
    pushGroup(checks, "coverage:standard", problems, "no messages to sample");
    return;
  }
  const picks = new Set<number>([0, visible.length - 1]);
  if (visible.length >= 3) {
    picks.add(Math.floor((visible.length - 1) / 2));
  }
  for (const index of picks) {
    const entry = visible[index];
    if (entry !== undefined && !rendered.has(String(entry.number))) {
      problems.push(`representative message #${String(entry.number)} is missing`);
    }
  }
  pushGroup(checks, "coverage:standard", problems, "opening, middle, and trailing messages are present");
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
  if (text === "Transcript" || text === "Conversation") {
    return "transcript";
  }
  if (text === "Non-message objects") {
    return "objects";
  }
  if (text === "Citation references") {
    return "citations";
  }
  if (text === "Conversation metadata") {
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
