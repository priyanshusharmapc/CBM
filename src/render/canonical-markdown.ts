import {
  serializeCanonicalJson,
} from "../ingest/canonical-candidate.js";
import type {
  NormalizedArtifactBlock,
  NormalizedAssetReference,
  NormalizedCitationReference,
  NormalizedContentBlock,
  NormalizedConversation,
  NormalizedDeepResearchBlock,
  NormalizedJsonObject,
  NormalizedJsonValue,
  NormalizedMessageRole,
  NormalizedNonMessageObject,
  NormalizedRole,
} from "../domain/normalized-content.js";
import {
  FIDELITY_EVENTS_VERSION,
  blockIncludedInProfile,
  deepResearchActivityRegions,
  includeNonMessageObjects,
  segmentResearchReport,
} from "./fidelity-events.js";
import {
  HUMAN_READABLE_PATH_VERSION,
  activePathStatement,
  omissionStatement,
  projectHumanReadablePath,
  timestampStatement,
  type HumanReadableMessage,
  type HumanReadableProjection,
  type PromptIndexEntry,
} from "./human-readable-path.js";
import {
  escapePlainLine,
  escapePlainText,
  prepareProviderMarkdown,
} from "./provider-markdown.js";
import {
  assetEvidenceFor,
  compactStampText,
  conversationModel,
  conversationStatus,
  readingAssetFacts,
  readingBlockVisible,
  readingDate,
  readingSpeaker,
  sameStamp,
  stampText,
  statusLabel,
  type RenderPresentation,
} from "./presentation.js";
import {
  artifactDocumentBody,
  canmoreTextdocBody,
} from "./artifact-document.js";
import type { CanmoreTextdocRender } from "./artifact-document.js";
import type { SourceTimestamp } from "./human-readable-path.js";

/** How a text block is interpreted: assistant Markdown or literal typed text. */
export type TextMode = "markdown" | "plain";

export function textModeForRole(role: NormalizedMessageRole): TextMode {
  return role === "assistant" ? "markdown" : "plain";
}

export const EMPTY_MESSAGE_NOTE =
  "This message has no visible content in this profile (the provider sent empty text).";

export const CANONICAL_MARKDOWN_VERSION = "t032-1" as const;
export const STANDARD_MARKDOWN_FILENAME = "Conversation.md" as const;
export const FULL_FIDELITY_MARKDOWN_FILENAME =
  "Conversation - Full Fidelity.md" as const;

export type CanonicalMarkdownProfile =
  | "standard"
  | "full-fidelity";

export type CitationPresentation = "inline" | "reference";

export type MarkdownPresentationAddition =
  | "yaml-frontmatter"
  | "toc";

export interface CanonicalMarkdownInput {
  readonly conversation: NormalizedConversation;
  readonly profile: CanonicalMarkdownProfile;
  readonly title: string | null;
  readonly citationPresentation?: CitationPresentation;
  readonly presentation?: RenderPresentation;
}

interface CitationDefinition {
  readonly id: string;
  readonly url: string;
  readonly title: string | null;
}

interface TextSegment {
  readonly kind: "math" | "prose";
  readonly text: string;
}

const ROLE_LABELS: Record<NormalizedMessageRole, string> = {
  user: "User",
  assistant: "Assistant",
  system: "System",
  tool: "Tool",
  other: "Other",
};

const AUXILIARY_PRESERVATION_NOTE =
  "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.";

export function selectCodeFence(content: string): string {
  return "`".repeat(longestBacktickRun(content, 2) + 1);
}

function selectInlineCodeDelimiter(content: string): string {
  return "`".repeat(longestBacktickRun(content, 0) + 1);
}

function longestBacktickRun(content: string, floor: number): number {
  let longest = floor;
  const runs = content.match(/`+/g);
  if (runs !== null) {
    for (const run of runs) {
      if (run.length > longest) {
        longest = run.length;
      }
    }
  }
  return longest;
}

export function renderCanonicalMarkdown(
  input: CanonicalMarkdownInput,
): string {
  const citationPresentation =
    input.citationPresentation ?? "inline";
  const citations: CitationDefinition[] = [];
  const projection = projectHumanReadablePath(input.conversation);
  // REQ-OUT-027: the standard transcript is a reading copy (title, model,
  // date and the conversation); provenance stays in Full Fidelity.
  const sections =
    input.profile === "standard"
      ? [
          renderReadingHeader(input, projection),
          renderReadingConversation(input, projection, citationPresentation, citations),
        ]
      : [
          renderTitle(input),
          renderMetadata(input, projection),
          renderPromptIndex(projection),
          renderTranscript(input, projection, citationPresentation, citations),
        ];
  if (
    includeNonMessageObjects(input.profile) &&
    input.conversation.nonMessageObjects.length > 0
  ) {
    sections.push(
      renderNonMessageObjects(
        input.conversation.nonMessageObjects,
      ),
    );
  }
  if (
    citationPresentation === "reference" &&
    citations.length > 0
  ) {
    sections.push(renderCitationDefinitions(citations));
  }
  return `${sections.join("\n\n")}\n`;
}

export function applyMarkdownPresentationAddition(
  canonicalMarkdown: string,
  addition: MarkdownPresentationAddition,
  meta: {
    readonly conversationId: string;
    readonly profile: CanonicalMarkdownProfile;
    readonly title: string | null;
  },
): string {
  if (!canonicalMarkdown.endsWith("\n")) {
    throw new Error(
      "canonical markdown must already end with one newline",
    );
  }
  if (addition === "yaml-frontmatter") {
    const frontmatter = [
      "---",
      `conversationId: ${JSON.stringify(meta.conversationId)}`,
      `markdownProfile: ${JSON.stringify(meta.profile)}`,
      `title: ${meta.title === null ? "null" : JSON.stringify(meta.title)}`,
      "---",
      "",
      "",
    ].join("\n");
    return frontmatter + canonicalMarkdown;
  }
  return insertTableOfContents(canonicalMarkdown);
}

function renderReadingHeader(
  input: CanonicalMarkdownInput,
  projection: HumanReadableProjection,
): string {
  const model = conversationModel(input.conversation);
  const date = readingDate(projection.conversationCreated, input.presentation);
  const visible = projection.messages.filter((entry) => readingVisible(entry, input.profile)).length;
  return [
    `*ChatGPT${model === null ? "" : ` · ${escapePlainLine(model)}`}*`,
    "",
    renderTitle(input),
    "",
    `${date === null ? "" : `${date} · `}${String(visible)} messages`,
  ].join("\n");
}

/** A message appears in the reading copy when it has content for that profile. */
function readingVisible(entry: HumanReadableMessage, profile: CanonicalMarkdownProfile): boolean {
  return entry.message.content.some((block) => includeInProfile(block, profile) && readingBlockVisible(block));
}

function renderReadingConversation(
  input: CanonicalMarkdownInput,
  projection: HumanReadableProjection,
  citationPresentation: CitationPresentation,
  citations: CitationDefinition[],
): string {
  const parts = ["## Conversation"];
  for (const entry of projection.messages) {
    if (!readingVisible(entry, input.profile)) {
      continue;
    }
    const message = entry.message;
    const mode = textModeForRole(message.role.role);
    const scope = `m${String(entry.messageNumber)}`;
    parts.push(`### ${readingSpeaker(message.role.role)} · #${String(entry.messageNumber)}`);
    for (const block of message.content) {
      if (!includeInProfile(block, input.profile) || !readingBlockVisible(block)) {
        continue;
      }
      if (block.kind === "code") {
        const textdoc = canmoreTextdocBody(messageRecipient(message.sourceExtras), block.code);
        if (textdoc !== null) {
          parts.push(renderCanmoreTextdoc(textdoc, block.code, block.language, scope));
          continue;
        }
      }
      const rendered = renderBlock(
        block,
        input.profile,
        citationPresentation,
        citations,
        mode,
        input.presentation,
        scope,
      );
      if (rendered.length > 0) {
        parts.push(rendered);
      }
    }
  }
  if (parts.length === 1) {
    parts.push("No messages are present on the rendered path.");
  }
  return parts.join("\n\n");
}

function renderTitle(input: CanonicalMarkdownInput): string {
  const heading =
    input.title === null
      ? input.conversation.conversationId
      : singleLine(input.title);
  return `# ${escapePlainLine(heading)}`;
}

function renderMetadata(
  input: CanonicalMarkdownInput,
  projection: HumanReadableProjection,
): string {
  const title =
    input.title === null
      ? "unavailable"
      : codeSpan(input.title);
  return [
    "## Conversation metadata",
    "",
    `- Title: ${title}`,
    `- Conversation ID: ${codeSpan(input.conversation.conversationId)}`,
    `- Markdown profile: ${input.profile}`,
    `- Serializer: project-owned canonical markdown ${CANONICAL_MARKDOWN_VERSION}`,
    `- Human-readable path: ${HUMAN_READABLE_PATH_VERSION}`,
    `- Fidelity events: ${FIDELITY_EVENTS_VERSION}`,
    `- ${activePathStatement(projection)}`,
    `- ${omissionStatement(projection)}`,
    `- ${stampLine("Created", projection.conversationCreated, input.presentation)}`,
    `- ${stampLine("Updated", projection.conversationUpdated, input.presentation)}`,
    ...statusLines(input),
  ].join("\n");
}

function statusLines(input: CanonicalMarkdownInput): string[] {
  const status = conversationStatus(input.conversation);
  const lines = [
    `- Archived: ${statusLabel(status.archived)}`,
    `- Starred: ${statusLabel(status.starred)}`,
    `- Pinned: ${statusLabel(status.pinned)}`,
  ];
  const buildId = input.presentation?.buildId;
  if (buildId !== undefined) {
    lines.push(`- Product build: ${codeSpan(buildId)}`);
  }
  return lines;
}

export function stampLine(
  label: string,
  stamp: SourceTimestamp,
  presentation: RenderPresentation | undefined,
): string {
  return stampText(label, stamp, presentation);
}

function renderPromptIndex(
  projection: HumanReadableProjection,
): string {
  const lines = [
    "## Prompt Index",
    "",
    activePathStatement(projection),
    "",
    omissionStatement(projection),
    "",
  ];
  if (projection.prompts.length === 0) {
    lines.push("No canonical-path user prompts are present.");
    return lines.join("\n");
  }
  for (const prompt of projection.prompts) {
    lines.push(`### Prompt for message ${String(prompt.messageNumber)}`);
    lines.push("");
    lines.push(
      `- Exchange ${String(prompt.exchangeNumber)} · [Jump to message ${String(prompt.messageNumber)}](#${prompt.markdownAnchor})`,
    );
    lines.push("");
    lines.push(renderVerbatimPrompt(prompt));
    lines.push("");
  }
  return lines.join("\n").replace(/\n+$/, "");
}

function renderVerbatimPrompt(prompt: PromptIndexEntry): string {
  if (prompt.textBlocks.length === 0) {
    return "Prompt text: absent";
  }
  return prompt.textBlocks
    .map((block, index) => {
      const label = `Verbatim text block ${String(index + 1)} of ${String(prompt.textBlocks.length)}:`;
      return `${label}\n\n${fenced(block.text, "")}`;
    })
    .join("\n\n");
}

function renderTranscript(
  input: CanonicalMarkdownInput,
  projection: HumanReadableProjection,
  citationPresentation: CitationPresentation,
  citations: CitationDefinition[],
): string {
  const messages = projection.messages.map((message) =>
    renderMessage(
      message,
      input.profile,
      citationPresentation,
      citations,
      input.presentation,
    ),
  );
  return ["## Transcript", ...messages].join("\n\n");
}

function renderMessage(
  entry: HumanReadableMessage,
  profile: CanonicalMarkdownProfile,
  citationPresentation: CitationPresentation,
  citations: CitationDefinition[],
  presentation?: RenderPresentation,
): string {
  const message = entry.message;
  const mode = textModeForRole(message.role.role);
  // Compact message header: the role, then exchange/id/time on one line in
  // the standard transcript; the Full Fidelity transcript keeps the exact
  // source timestamps on their own lines.
  const identity = `Exchange ${String(entry.exchangeNumber)} · Message ID: ${codeSpan(message.messageId)}`;
  const header =
    profile === "standard"
      ? [
          `- Role: ${roleLabel(message.role)}`,
          `- ${identity} · ${compactStampText("Created", entry.created, presentation)}${
            sameStamp(entry.created, entry.updated)
              ? ""
              : ` · ${compactStampText("Updated", entry.updated, presentation)}`
          }`,
        ]
      : [
          `- Role: ${roleLabel(message.role)}`,
          `- ${identity}`,
          `- ${stampLine("Created", entry.created, presentation)}`,
          `- ${stampLine("Updated", entry.updated, presentation)}`,
        ];
  const parts = [
    `### Message ${String(entry.messageNumber)}`,
    header.join("\n"),
  ];
  let omittedAuxiliary = 0;
  for (const block of message.content) {
    if (!includeInProfile(block, profile)) {
      omittedAuxiliary += 1;
      continue;
    }
    if (block.kind === "code") {
      const textdoc = canmoreTextdocBody(
        messageRecipient(message.sourceExtras),
        block.code,
      );
      if (textdoc !== null) {
        parts.push(
          renderCanmoreTextdoc(
            textdoc,
            block.code,
            block.language,
            `m${String(entry.messageNumber)}`,
          ),
        );
        continue;
      }
    }
    const rendered = renderBlock(
      block,
      profile,
      citationPresentation,
      citations,
      mode,
      presentation,
      `m${String(entry.messageNumber)}`,
    );
    if (rendered.length > 0) {
      parts.push(rendered);
    }
  }
  if (omittedAuxiliary > 0 && profile === "standard") {
    parts.push(AUXILIARY_PRESERVATION_NOTE);
  }
  if (parts.length === 2) {
    parts.push(EMPTY_MESSAGE_NOTE);
  }
  return parts.join("\n\n");
}

function includeInProfile(
  block: NormalizedContentBlock,
  profile: CanonicalMarkdownProfile,
): boolean {
  return blockIncludedInProfile(block.kind, profile);
}

function roleLabel(role: NormalizedRole): string {
  const label = ROLE_LABELS[role.role];
  if (role.sourceRole === role.role) {
    return label;
  }
  return `${label} (${escapePlainLine(role.sourceRole)})`;
}

function renderBlock(
  block: NormalizedContentBlock,
  profile: CanonicalMarkdownProfile,
  citationPresentation: CitationPresentation,
  citations: CitationDefinition[],
  mode: TextMode = "markdown",
  presentation?: RenderPresentation,
  footnoteScope?: string,
): string {
  switch (block.kind) {
    case "text":
      return renderText(block.text, mode, footnoteScope);
    case "code":
      return renderCode(block.code, block.language);
    case "execution-output":
      return renderExecution(block);
    case "file-attachment":
      return renderAsset("Attachment", block.asset, null, null, null, presentation, profile === "standard");
    case "image":
      return renderAsset(
        "Image",
        block.asset,
        block.altText,
        block.caption,
        null,
        presentation,
        profile === "standard",
      );
    case "audio-transcription":
      return renderAudio(block, presentation, profile === "standard");
    case "video-realtime-media-reference":
      return renderAsset(
        "Video or realtime media",
        block.asset,
        null,
        null,
        block.description,
        presentation,
        profile === "standard",
      );
    case "citation-reference":
      return renderCitation(
        block.reference,
        citationPresentation,
        citations,
        profile === "standard",
      );
    case "search-source-group":
      return renderSearch(block, citationPresentation, citations, profile === "standard");
    case "tool-call":
      return renderToolCall(block);
    case "tool-result":
      return renderToolResult(block);
    case "artifact":
      return renderArtifact(block);
    case "deep-research":
      return renderDeepResearch(
        block,
        profile,
        citationPresentation,
        citations,
      );
    case "reasoning-summary":
      return renderReasoning(block);
    case "unknown":
      return renderUnknown(block);
    default: {
      const unreachable: never = block;
      return unreachable;
    }
  }
}

function renderText(
  text: string,
  mode: TextMode = "markdown",
  footnoteScope?: string,
  headingOffset?: number,
): string {
  if (text.length === 0) {
    return "";
  }
  // BUG-R9-02: assistant text is Markdown and is passed through with
  // containment only; typed text is escaped as literal text.
  return mode === "markdown"
    ? prepareProviderMarkdown(text, {
        ...(footnoteScope === undefined ? {} : { footnoteScope }),
        ...(headingOffset === undefined ? {} : { headingOffset }),
      })
    : escapePlainText(text);
}

/** Heading offset for Canvas bodies: one level below the Canvas title. */
const CANVAS_HEADING_OFFSET = 4;

function isTableStart(header: string, delimiter: string): boolean {
  const headerCells = splitRow(header);
  const delimiterCells = splitRow(delimiter);
  if (headerCells === null || delimiterCells === null) {
    return false;
  }
  return (
    delimiterCells.length > 0 &&
    delimiterCells.every((cell) => /^:?-{3,}:?$/.test(cell))
  );
}

function consumeTable(
  lines: readonly string[],
  start: number,
): { readonly markdown: string; readonly nextIndex: number } {
  const header = splitRow(lines[start] ?? "") ?? [];
  const delimiter = splitRow(lines[start + 1] ?? "") ?? [];
  const body: string[][] = [];
  let index = start + 2;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim().length === 0) {
      break;
    }
    const cells = splitRow(line);
    if (cells === null) {
      break;
    }
    body.push(cells);
    index += 1;
  }
  const width = Math.max(
    header.length,
    delimiter.length,
    ...body.map((row) => row.length),
  );
  const aligns = delimiter.map(delimiterAlign);
  while (aligns.length < width) {
    aligns.push("none");
  }
  const rendered = [
    renderTableRow(padRow(header, width)),
    renderDelimiterRow(aligns),
    ...body.map((row) => renderTableRow(padRow(row, width))),
  ];
  return {
    markdown: rendered.join("\n"),
    nextIndex: index,
  };
}

function padRow(
  cells: readonly string[],
  width: number,
): readonly string[] {
  const padded = [...cells];
  while (padded.length < width) {
    padded.push("");
  }
  return padded;
}

function delimiterAlign(
  cell: string,
): "none" | "left" | "right" | "center" {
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
  return "none";
}

function renderDelimiterRow(
  aligns: readonly ("none" | "left" | "right" | "center")[],
): string {
  const cells = aligns.map((align) => {
    if (align === "left") {
      return ":---";
    }
    if (align === "right") {
      return "---:";
    }
    if (align === "center") {
      return ":---:";
    }
    return "---";
  });
  return `| ${cells.join(" | ")} |`;
}

function renderTableRow(cells: readonly string[]): string {
  return `| ${cells.map((cell) => escapeTableCell(cell)).join(" | ")} |`;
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

function escapeTableCell(cell: string): string {
  return segmentText(cell)
    .map((segment) =>
      segment.kind === "math"
        ? segment.text
        : escapeInline(segment.text).replaceAll("\n", " "),
    )
    .join("");
}

function messageRecipient(
  extras: NormalizedJsonObject | null,
): string | null {
  const recipient = extras?.recipient;
  return typeof recipient === "string" ? recipient : null;
}

function renderCanmoreTextdoc(
  textdoc: CanmoreTextdocRender,
  code: string,
  language: string | null,
  footnoteScope: string,
): string {
  // The Canvas title nests below "### Message N"; the Canvas body's own
  // headings nest below the title.
  const body =
    textdoc.language === null
      ? renderText(textdoc.content, "markdown", footnoteScope, CANVAS_HEADING_OFFSET)
      : renderCode(textdoc.content, textdoc.language);
  return [
    `#### ${escapeProseLine(textdoc.title)}`,
    "",
    body,
    "",
    "Technical structure:",
    "",
    renderCode(code, language),
  ].join("\n");
}

function renderCode(
  code: string,
  language: string | null,
): string {
  // BUG-R9-07: the provider's placeholder language "unknown" is not a
  // language; it is not emitted as a fence label.
  const label = isPlaceholderLanguage(language) ? null : language;
  const note =
    label !== null && !isSafeInfoString(label)
      ? `Language: ${codeSpan(label)}`
      : null;
  const info =
    label !== null && isSafeInfoString(label)
      ? label
      : "";
  const fence = fenced(code, info);
  return note === null ? fence : `${note}\n\n${fence}`;
}

function renderExecution(block: {
  readonly output: string;
  readonly stream: string;
  readonly exitCode: number | null;
}): string {
  const info = isSafeInfoString(block.stream) ? block.stream : "";
  return [
    "**Execution output**",
    "",
    `- Stream: ${codeSpan(block.stream)}`,
    `- Exit code: ${block.exitCode === null ? "unavailable" : String(block.exitCode)}`,
    "",
    fenced(block.output, info),
  ].join("\n");
}

export function isPlaceholderLanguage(language: string | null): boolean {
  return language !== null && language.trim().toLowerCase() === "unknown";
}

/** Percent-encodes each path segment so a relative link survives spaces. */
export function relativeLinkDestination(relpath: string): string {
  return relpath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function renderAsset(
  label: string,
  asset: NormalizedAssetReference,
  altText: string | null,
  caption: string | null,
  description: string | null,
  presentation?: RenderPresentation,
  compact = false,
): string {
  const evidence = assetEvidenceFor(presentation, asset);
  if (compact) {
    return renderReadingAsset(label, asset, evidence, altText, caption, description);
  }
  const lines = [`**${label}**`, ""];
  if (evidence !== null) {
    const shown = evidence.originalName ?? asset.originalName ?? evidence.relpath;
    const destination = relativeLinkDestination(evidence.relpath);
    if (label === "Image" && (evidence.mimeType ?? asset.mimeType ?? "").startsWith("image/")) {
      lines.push(`![${escapeLinkLabel(altText ?? shown)}](${destination})`, "");
    }
    lines.push(`- Stored file: [${escapeLinkLabel(shown)}](${destination})`);
  }
  for (const line of optionalExactLine("Alt text", altText)) {
    lines.push(line);
  }
  for (const line of optionalExactLine("Caption", caption)) {
    lines.push(line);
  }
  for (const line of optionalExactLine("Description", description)) {
    lines.push(line);
  }
  lines.push(
    `- Original name: ${exactOrUnavailable(asset.originalName ?? evidence?.originalName ?? null)}`,
    `- MIME type: ${exactOrUnavailable(asset.mimeType ?? evidence?.mimeType ?? null)}`,
    `- Byte size: ${asset.byteSize !== null ? String(asset.byteSize) : evidence !== null ? String(evidence.byteSize) : "unavailable"}`,
    `- SHA-256: ${exactOrUnavailable(asset.sha256 ?? evidence?.sha256 ?? null)}`,
    `- Source ID: ${exactOrUnavailable(asset.sourceId)}`,
    `- Provider ID: ${exactOrUnavailable(asset.providerId)}`,
    `- Category: ${codeSpan(asset.category.kind)}`,
    `- Source category: ${codeSpan(asset.category.sourceCategory)}`,
  );
  return lines.join("\n");
}

/**
 * REQ-OUT-027: a reading-copy file is one line (name, type, size and a link
 * to the stored copy) plus any alt text, caption or description. Hashes,
 * provider ids and categories stay in Full Fidelity.
 */
function renderReadingAsset(
  label: string,
  asset: NormalizedAssetReference,
  evidence: ReturnType<typeof assetEvidenceFor>,
  altText: string | null,
  caption: string | null,
  description: string | null,
): string {
  const facts = readingAssetFacts(asset, evidence);
  const lines: string[] = [];
  const destination = evidence === null ? null : relativeLinkDestination(evidence.relpath);
  if (
    destination !== null &&
    label === "Image" &&
    (facts.mimeType ?? "").startsWith("image/")
  ) {
    lines.push(`![${escapeLinkLabel(altText ?? facts.name ?? "image")}](${destination})`, "");
  }
  const summary = [`**${label}**`];
  if (facts.name !== null) {
    summary.push(codeSpan(facts.name));
  }
  if (facts.mimeType !== null) {
    summary.push(codeSpan(facts.mimeType));
  }
  if (facts.size !== null) {
    summary.push(facts.size);
  }
  if (destination !== null) {
    summary.push(`[open file](${destination})`);
  }
  lines.push(summary.join(" · "));
  const details = [
    ...optionalExactLine("Alt text", altText),
    ...optionalExactLine("Caption", caption),
    ...optionalExactLine("Description", description),
  ];
  if (details.length > 0) {
    lines.push("", ...details);
  }
  return lines.join("\n");
}

function renderAudio(block: {
  readonly asset: NormalizedAssetReference | null;
  readonly transcript: string | null;
  readonly durationMs: number | null;
}, presentation?: RenderPresentation, compact = false): string {
  if (compact) {
    // REQ-OUT-027: one "Voice message" line (name, type, size, link when
    // known), then the transcript.
    const parts = [
      block.asset === null
        ? "**Voice message**"
        : renderAsset("Voice message", block.asset, null, null, null, presentation, true),
    ];
    if (block.transcript !== null) {
      parts.push("", renderText(block.transcript, "plain"));
    }
    return parts.join("\n");
  }
  const parts = ["**Audio transcription**"];
  if (block.asset !== null) {
    // BUG-R9-21: the asset heading needs its own paragraph, otherwise the two
    // bold labels merge into one line ("Audio transcription Audio asset").
    parts.push("", renderAsset("Audio asset", block.asset, null, null, null, presentation));
  } else {
    parts.push("- Asset: unavailable");
  }
  parts.push(
    `- Duration milliseconds: ${block.durationMs === null ? "unavailable" : String(block.durationMs)}`,
  );
  if (block.transcript !== null) {
    parts.push("", renderText(block.transcript, "plain"));
  }
  return parts.join("\n");
}

function renderCitation(
  reference: NormalizedCitationReference,
  presentation: CitationPresentation,
  citations: CitationDefinition[],
  reading = false,
): string {
  // REQ-OUT-027: provider source ids and diagnostics are Full Fidelity detail.
  const diagnostic =
    reading || reference.diagnostic === null
      ? ""
      : ` Diagnostic: ${codeSpan(reference.diagnostic)}`;
  const source =
    reading || reference.sourceId === null
      ? ""
      : ` Source ID: ${codeSpan(reference.sourceId)}`;
  if (reference.url === null) {
    const label =
      reference.title === null
        ? "Unresolved citation"
        : codeSpan(reference.title);
    return `${label}.${source}${diagnostic}`.trim();
  }
  if (!isDestinationSafe(reference.url)) {
    const label =
      reference.title === null
        ? "Citation"
        : codeSpan(reference.title);
    return `${label}. URL: ${codeSpan(reference.url)}.${source}${diagnostic}`;
  }
  if (presentation === "reference") {
    const id = `cite-${String(citations.length + 1).padStart(3, "0")}`;
    citations.push({
      id,
      url: reference.url,
      title: reference.title,
    });
    const label = escapeLinkLabel(
      reference.title ?? reference.url,
    );
    return `[${label}][${id}].${source}${diagnostic}`;
  }
  const label = escapeLinkLabel(reference.title ?? reference.url);
  return `[${label}](${linkDestination(reference.url)}).${source}${diagnostic}`;
}

function renderSearch(
  block: {
    readonly query: string | null;
    readonly sources: readonly NormalizedCitationReference[];
  },
  presentation: CitationPresentation,
  citations: CitationDefinition[],
  reading = false,
): string {
  const lines = [
    "**Search**",
    "",
    `- Query: ${block.query === null ? "unavailable" : codeSpan(block.query)}`,
  ];
  if (block.sources.length > 0) {
    lines.push("", "Sources:");
    for (const source of block.sources) {
      lines.push(
        "",
        renderCitation(source, presentation, citations, reading),
      );
    }
  }
  return lines.join("\n");
}

function renderToolCall(block: {
  readonly toolName: string;
  readonly callId: string | null;
  readonly arguments: NormalizedJsonValue;
}): string {
  return [
    "**Tool call**",
    "",
    `- Tool name: ${codeSpan(block.toolName)}`,
    `- Call ID: ${exactOrUnavailable(block.callId)}`,
    "",
    fenced(serializeCanonicalJson(block.arguments), "json"),
  ].join("\n");
}

function renderToolResult(block: {
  readonly toolName: string;
  readonly callId: string | null;
  readonly result: NormalizedJsonValue;
}): string {
  return [
    "**Tool result**",
    "",
    `- Tool name: ${codeSpan(block.toolName)}`,
    `- Call ID: ${exactOrUnavailable(block.callId)}`,
    "",
    fenced(serializeCanonicalJson(block.result), "json"),
  ].join("\n");
}

function renderArtifact(block: NormalizedArtifactBlock): string {
  return [
    "**Artifact**",
    "",
    `- Kind: ${codeSpan(block.artifactKind)}`,
    `- Source type: ${codeSpan(block.sourceType)}`,
    `- Source ID: ${exactOrUnavailable(block.sourceId)}`,
    `- Title: ${exactOrUnavailable(block.title)}`,
    "",
    fenced(serializeCanonicalJson(block.rawPayload), "json"),
  ].join("\n");
}

function renderDeepResearch(
  block: NormalizedDeepResearchBlock,
  profile: CanonicalMarkdownProfile,
  presentation: CitationPresentation,
  citations: CitationDefinition[],
): string {
  const parts = [
    "**Deep Research**",
    "",
    `- Title: ${exactOrUnavailable(block.title)}`,
  ];
  if (block.content !== null) {
    for (const segment of segmentResearchReport(block.content)) {
      parts.push("", renderResearchSegment(segment));
    }
  }
  if (block.sources.length > 0) {
    parts.push("", "Sources:");
    for (const source of block.sources) {
      parts.push("", renderCitation(source, presentation, citations, profile === "standard"));
    }
  }
  if (profile === "full-fidelity") {
    for (const region of deepResearchActivityRegions(block.rawPayload)) {
      parts.push(
        "",
        "**Deep Research activity**",
        "",
        `- Field: ${codeSpan(region.key)}`,
        "",
        fenced(region.canonicalJson, "json"),
      );
    }
  }
  const includePayload =
    block.rawPayload !== null &&
    (profile === "full-fidelity" || block.content === null);
  if (includePayload && block.rawPayload !== null) {
    parts.push(
      "",
      "Technical structure:",
      "",
      fenced(serializeCanonicalJson(block.rawPayload), "json"),
    );
  }
  return parts.join("\n");
}

function renderResearchSegment(
  segment: ReturnType<typeof segmentResearchReport>[number],
): string {
  if (segment.kind === "heading") {
    return `${"#".repeat(segment.level)} ${prepareProviderMarkdown(segment.text.replaceAll("\n", " "))}`;
  }
  if (segment.kind === "code") {
    return renderCode(segment.code, segment.language);
  }
  return renderText(segment.text);
}

function renderReasoning(block: {
  readonly summary: string;
  readonly metadata: NormalizedJsonValue | null;
}): string {
  const parts = [
    "**Provider-exposed reasoning summary**",
    "",
    renderText(block.summary, "markdown"),
  ];
  if (block.metadata !== null) {
    parts.push(
      "",
      fenced(serializeCanonicalJson(block.metadata), "json"),
    );
  }
  return parts.join("\n");
}

function renderUnknown(block: {
  readonly sourceType: string;
  readonly raw: NormalizedJsonValue;
  readonly diagnostic: string;
}): string {
  return [
    "**Unknown provider content**",
    "",
    `- Source type: ${codeSpan(block.sourceType)}`,
    `- Diagnostic: ${codeSpan(block.diagnostic)}`,
    "",
    fenced(serializeCanonicalJson(block.raw), "json"),
  ].join("\n");
}

function renderNonMessageObjects(
  objects: readonly NormalizedNonMessageObject[],
): string {
  const rendered = objects.map((object) => {
    const documentBody = artifactDocumentBody(object);
    if (documentBody !== null) {
      const title =
        object.title === null ? "Canvas document" : object.title;
      const body =
        documentBody.language === null
          ? renderText(documentBody.content, "markdown")
          : renderCode(
              documentBody.content,
              documentBody.language,
            );
      return [
        `### ${escapeProseLine(title)}`,
        "",
        `- Canvas source type: ${codeSpan(object.sourceType)}`,
        `- Canvas source ID: ${exactOrUnavailable(object.sourceId)}`,
        "",
        body,
        "",
        "Technical structure:",
        "",
        fenced(serializeCanonicalJson(object.rawPayload), "json"),
      ].join("\n");
    }
    const lines = [
      `### ${escapeProseLine(object.objectKind)}`,
      "",
      `- Source type: ${codeSpan(object.sourceType)}`,
      `- Source ID: ${exactOrUnavailable(object.sourceId)}`,
      `- Title: ${exactOrUnavailable(object.title)}`,
      `- Diagnostic: ${object.diagnostic === null ? "unavailable" : codeSpan(object.diagnostic)}`,
      "",
      fenced(serializeCanonicalJson(object.rawPayload), "json"),
    ];
    return lines.join("\n");
  });
  return ["## Non-message objects", "", ...rendered].join("\n\n");
}

function renderCitationDefinitions(
  citations: readonly CitationDefinition[],
): string {
  const lines = ["## Citation references", ""];
  for (const citation of citations) {
    const title =
      citation.title === null
        ? ""
        : ` ${JSON.stringify(citation.title)}`;
    lines.push(
      `[${citation.id}]: ${linkDestination(citation.url)}${title}`,
    );
  }
  return lines.join("\n");
}

function segmentText(text: string): readonly TextSegment[] {
  const segments: TextSegment[] = [];
  let proseStart = 0;
  let index = 0;
  while (index < text.length) {
    const math = matchMathAt(text, index);
    if (math !== null) {
      if (index > proseStart) {
        segments.push({
          kind: "prose",
          text: text.slice(proseStart, index),
        });
      }
      segments.push({
        kind: "math",
        text: text.slice(index, math.end),
      });
      index = math.end;
      proseStart = index;
      continue;
    }
    index += 1;
  }
  if (proseStart < text.length || segments.length === 0) {
    segments.push({
      kind: "prose",
      text: text.slice(proseStart),
    });
  }
  return segments;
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
    isDigit(next)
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

function isDigit(character: string): boolean {
  return character >= "0" && character <= "9";
}

function escapeProseLinePreservingMath(line: string): string {
  const escaped = segmentText(line)
    .map((segment) =>
      segment.kind === "math"
        ? segment.text
        : escapeInline(segment.text),
    )
    .join("");

  return escaped
    .replace(/^( {0,3})(#{1,6})(?=\s|$)/, "$1\\$2")
    .replace(/^( {0,3})(\d{1,9})\.(?=\s)/, "$1$2\\.")
    .replace(/^( {0,3})([-+])(?=\s)/, "$1\\$2");
}

function escapeProseLine(line: string): string {
  const escaped = escapeInline(line)
    .replace(/^( {0,3})(#{1,6})(?=\s|$)/, "$1\\$2")
    .replace(/^( {0,3})(\d{1,9})\.(?=\s)/, "$1$2\\.")
    .replace(/^( {0,3})([-+])(?=\s)/, "$1\\$2");
  return escaped;
}

function escapeInline(text: string): string {
  let escaped = "";
  for (const character of text) {
    if (
      character === "\\" ||
      character === "`" ||
      character === "*" ||
      character === "_" ||
      character === "[" ||
      character === "]" ||
      character === "<" ||
      character === ">" ||
      character === "|"
    ) {
      escaped += `\\${character}`;
    } else {
      escaped += character;
    }
  }
  return escaped;
}

function escapeLinkLabel(text: string): string {
  return escapeInline(text).replaceAll("\n", " ");
}

function fenced(content: string, info: string): string {
  const fence = selectCodeFence(content);
  const body =
    content.length === 0 || content.endsWith("\n")
      ? content
      : `${content}\n`;
  return `${fence}${info}\n${body}${fence}`;
}

function isSafeInfoString(value: string): boolean {
  return /^[A-Za-z0-9_+.#-]{1,64}$/.test(value);
}

function codeSpan(value: string): string {
  const fence = selectInlineCodeDelimiter(value);
  const needsSpace =
    value.startsWith("`") ||
    value.endsWith("`") ||
    value.startsWith(" ") ||
    value.endsWith(" ");
  const body = needsSpace ? ` ${value} ` : value;
  return `${fence}${body}${fence}`;
}

function exactOrUnavailable(value: string | null): string {
  return value === null ? "unavailable" : codeSpan(value);
}

function optionalExactLine(
  label: string,
  value: string | null,
): readonly string[] {
  if (value === null) {
    return [];
  }
  return [`- ${label}: ${codeSpan(value)}`];
}

function isDestinationSafe(url: string): boolean {
  return !/[\s<>`]/.test(url);
}

function linkDestination(url: string): string {
  if (/[()]/.test(url)) {
    return `<${url}>`;
  }
  return url;
}

function singleLine(value: string): string {
  return value.replaceAll("\r", " ").replaceAll("\n", " ");
}

function insertTableOfContents(markdown: string): string {
  const headings: { readonly level: number; readonly text: string }[] =
    [];
  for (const line of markdown.split("\n")) {
    const match = /^(#{1,6}) +(.*)$/.exec(line);
    if (match === null) {
      continue;
    }
    headings.push({
      level: match[1]?.length ?? 1,
      text: match[2] ?? "",
    });
  }
  const seen = new Map<string, number>();
  const items = headings.map((heading) => {
    const base = headingAnchor(heading.text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const anchor = count === 0 ? base : `${base}-${String(count)}`;
    const indent = "  ".repeat(Math.max(0, heading.level - 1));
    return `${indent}- [${heading.text}](#${anchor})`;
  });
  const toc = ["## Contents", "", ...items, ""].join("\n");
  const marker = "\n## Transcript\n";
  const at = markdown.indexOf(marker);
  if (at === -1) {
    return `${toc}\n${markdown}`;
  }
  return `${markdown.slice(0, at)}\n${toc}${markdown.slice(at)}`;
}

function headingAnchor(text: string): string {
  const lowered = text.trim().toLowerCase();
  const stripped = lowered.replace(/[^\p{L}\p{N}\s-]/gu, "");
  const dashed = stripped.trim().replace(/\s+/g, "-");
  return dashed.length === 0 ? "section" : dashed;
}
