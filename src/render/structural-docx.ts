import {
  ImageRun,
  AlignmentType,
  BookmarkEnd,
  BookmarkStart,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  InternalHyperlink,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type INumberingOptions,
  type ParagraphChild,
} from "docx";

import type {
  NormalizedArtifactBlock,
  NormalizedAssetReference,
  NormalizedCitationReference,
  NormalizedContentBlock,
  NormalizedConversation,
  NormalizedDeepResearchBlock,
  NormalizedJsonValue,
  NormalizedMessageRole,
  NormalizedNonMessageObject,
  NormalizedRole,
} from "../domain/normalized-content.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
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
  codeBlocks,
  createDocxNumbering,
  imageDimensions,
  markdownToDocxBlocks,
  plainTextToDocxBlocks,
} from "./docx-markdown.js";
import {
  assetEvidenceFor,
  conversationStatus,
  stampText,
  statusLabel,
  type RenderPresentation,
} from "./presentation.js";
import { artifactDocumentBody } from "./artifact-document.js";

export const STRUCTURAL_DOCX_VERSION = "t033-1" as const;
export const STRUCTURAL_DOCX_LIBRARY = "dolanmiu/docx" as const;
export const STRUCTURAL_DOCX_LIBRARY_VERSION = "9.8.1" as const;
export const STRUCTURAL_DOCX_LICENSE = "MIT" as const;
export const DOCX_MEDIA_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document" as const;
export const STANDARD_DOCX_FILENAME = "Conversation.docx" as const;
export const FULL_FIDELITY_DOCX_FILENAME =
  "Conversation - Full Fidelity.docx" as const;

export type StructuralDocxProfile = "standard" | "full-fidelity";

export interface StructuralDocxInput {
  readonly conversation: NormalizedConversation;
  readonly profile: StructuralDocxProfile;
  readonly title: string | null;
  readonly presentation?: RenderPresentation;
}

const FIXED_DOCUMENT_TIME_MS = Date.UTC(2020, 0, 1);
const RANDOM_SEED = 0x1a2b3c4d;
const CONTENT_WIDTH_DXA = 10080;
const ROLE_LABELS: Record<NormalizedMessageRole, string> = {
  user: "User",
  assistant: "Assistant",
  system: "System",
  tool: "Tool",
  other: "Other",
};
const ROLE_COLORS: Record<NormalizedMessageRole, string> = {
  user: "1F4E79",
  assistant: "0B6A3C",
  system: "5C4B00",
  tool: "5C4B00",
  other: "5C4B00",
};
const AUXILIARY_PRESERVATION_NOTE =
  "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.";
const THIN_BORDER = {
  style: BorderStyle.SINGLE,
  size: 4,
  color: "CCCCCC",
} as const;

type Block = Paragraph | Table;

interface TextSegment {
  readonly kind: "math" | "prose";
  readonly text: string;
}

interface NumberingConfig {
  reference: string;
  levels: INumberingOptions["config"][number]["levels"];
}

interface NumberingState {
  readonly config: NumberingConfig[];
  orderedSerial: number;
}

export async function renderStructuralDocx(
  input: StructuralDocxInput,
): Promise<Uint8Array> {
  const bufferPromise = withDeterministicDocumentGlobals(() => {
    const numbering = createDocxNumbering();
    const children: Block[] = [];
    children.push(
      styledParagraph(displayTitle(input), {
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
      }),
    );
    children.push(
      styledParagraph("Conversation metadata", {
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
      }),
    );
    children.push(
      bodyParagraph(
        `Title: ${input.title === null ? "unavailable" : input.title}`,
      ),
    );
    children.push(
      bodyParagraph(`Conversation ID: ${input.conversation.conversationId}`),
    );
    children.push(bodyParagraph(`DOCX profile: ${input.profile}`));
    const projection = projectHumanReadablePath(input.conversation);
    children.push(bodyParagraph(activePathStatement(projection)));
    children.push(bodyParagraph(omissionStatement(projection)));
    children.push(
      bodyParagraph(
        stampText("Created", projection.conversationCreated, input.presentation),
      ),
    );
    children.push(
      bodyParagraph(
        stampText("Updated", projection.conversationUpdated, input.presentation),
      ),
    );
    const status = conversationStatus(input.conversation);
    children.push(bodyParagraph(`Archived: ${statusLabel(status.archived)}`));
    children.push(bodyParagraph(`Starred: ${statusLabel(status.starred)}`));
    children.push(bodyParagraph(`Pinned: ${statusLabel(status.pinned)}`));
    if (input.presentation?.buildId !== undefined) {
      children.push(bodyParagraph(`Product build: ${input.presentation.buildId}`));
    }
    children.push(
      bodyParagraph(
        `Generator: ${STRUCTURAL_DOCX_LIBRARY} ${STRUCTURAL_DOCX_LIBRARY_VERSION} (${STRUCTURAL_DOCX_LICENSE}), direct structural OOXML ${STRUCTURAL_DOCX_VERSION}. Human-readable path ${HUMAN_READABLE_PATH_VERSION}. Fidelity events ${FIDELITY_EVENTS_VERSION}. HTML is not emitted and HTML is not converted into this document.`,
      ),
    );
    renderPromptIndex(projection, children);
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      styledParagraph("Transcript", {
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
      }),
    );
    if (projection.messages.length === 0) {
      children.push(
        bodyParagraph(
          "No messages are present on the rendered path.",
        ),
      );
    }
    for (const message of projection.messages) {
      renderMessage(message, input.profile, numbering, children, input.presentation);
    }
    if (
      includeNonMessageObjects(input.profile) &&
      input.conversation.nonMessageObjects.length > 0
    ) {
      children.push(
        styledParagraph("Non-message objects", {
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
        }),
      );
      for (const object of input.conversation.nonMessageObjects) {
        renderNonMessageObject(object, numbering, children);
      }
    }

    const document = new Document({
      title: displayTitle(input),
      creator: "ChatGPT Backup Manager",
      description:
        "Direct structural OOXML/WordprocessingML. HTML is not emitted and HTML is not converted into this document.",
      numbering: { config: numbering.config },
      sections: [
        {
          properties: {
            page: {
              size: { width: 12240, height: 15840 },
              margin: {
                top: 1080,
                right: 1080,
                bottom: 1080,
                left: 1080,
                header: 720,
                footer: 720,
              },
            },
          },
          headers: {
            default: new Header({
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: `${input.profile} · ${input.conversation.conversationId}`,
                      size: 16,
                      color: "666666",
                      font: "Calibri",
                    }),
                  ],
                }),
              ],
            }),
          },
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: "Page ", size: 16, font: "Calibri" }),
                    new TextRun({
                      children: [PageNumber.CURRENT],
                      size: 16,
                      font: "Calibri",
                    }),
                  ],
                }),
              ],
            }),
          },
          children,
        },
      ],
    });
    return Packer.toArrayBuffer(document);
  });
  const arrayBuffer =
    await bufferPromise;
  return new Uint8Array(
    arrayBuffer,
  );
}

function renderPromptIndex(
  projection: HumanReadableProjection,
  children: Block[],
): void {
  children.push(
    styledParagraph("Prompt Index", {
      heading: HeadingLevel.HEADING_2,
      keepNext: true,
    }),
  );
  children.push(bodyParagraph(activePathStatement(projection)));
  children.push(bodyParagraph(omissionStatement(projection)));
  if (projection.prompts.length === 0) {
    children.push(
      bodyParagraph("No canonical-path user prompts are present."),
    );
    return;
  }
  for (const prompt of projection.prompts) {
    children.push(
      styledParagraph(
        `Prompt for message ${String(prompt.messageNumber)}`,
        {
          heading: HeadingLevel.HEADING_3,
          keepNext: true,
        },
      ),
    );
    children.push(
      bodyParagraph(`Message Number: ${String(prompt.messageNumber)}`),
    );
    children.push(
      bodyParagraph(`Exchange Number: ${String(prompt.exchangeNumber)}`),
    );
    children.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new InternalHyperlink({
            anchor: prompt.docxBookmark,
            children: [
              new TextRun({
                text: `Jump to message ${String(prompt.messageNumber)}`,
                style: "Hyperlink",
                font: "Calibri",
              }),
            ],
          }),
        ],
      }),
    );
    renderVerbatimPrompt(prompt, children);
  }
}

function renderVerbatimPrompt(
  prompt: PromptIndexEntry,
  children: Block[],
): void {
  if (prompt.textBlocks.length === 0) {
    children.push(bodyParagraph("Prompt text: absent"));
    return;
  }
  prompt.textBlocks.forEach((block, index) => {
    children.push(
      noteParagraph(
        `Verbatim text block ${String(index + 1)} of ${String(prompt.textBlocks.length)}`,
      ),
    );
    const lines = block.text.split("\n");
    if (lines.length === 0) {
      children.push(bodyParagraph(""));
      return;
    }
    for (const line of lines) {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [
            new TextRun({
              text: xmlSafe(line),
              font: "Consolas",
              size: 20,
            }),
          ],
        }),
      );
    }
  });
}

function renderMessage(
  entry: HumanReadableMessage,
  profile: StructuralDocxProfile,
  numbering: NumberingState,
  children: Block[],
  presentation?: RenderPresentation,
): void {
  const message = entry.message;
  const mode: "markdown" | "plain" =
    message.role.role === "assistant" ? "markdown" : "plain";
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_3,
      keepNext: true,
      keepLines: true,
      spacing: { before: 200, after: 80 },
      children: [
        new BookmarkStart(entry.docxBookmark, entry.messageNumber),
        new TextRun({
          text: xmlSafe(`Message ${String(entry.messageNumber)}`),
          font: "Calibri",
          color: ROLE_COLORS[message.role.role],
        }),
        new BookmarkEnd(entry.messageNumber),
      ] as unknown as readonly ParagraphChild[],
    }),
  );
  children.push(
    bodyParagraph(`Message Number: ${String(entry.messageNumber)}`),
  );
  children.push(
    bodyParagraph(`Exchange Number: ${String(entry.exchangeNumber)}`),
  );
  children.push(bodyParagraph(`Role: ${roleLabel(message.role)}`));
  children.push(bodyParagraph(`Message ID: ${message.messageId}`));
  children.push(bodyParagraph(stampText("Created", entry.created, presentation)));
  children.push(bodyParagraph(stampText("Updated", entry.updated, presentation)));
  let omittedAuxiliary = 0;
  let rendered = 0;
  for (const block of message.content) {
    if (!includeInProfile(block, profile)) {
      omittedAuxiliary += 1;
      continue;
    }
    const before = children.length;
    renderBlock(block, profile, numbering, children, mode, presentation);
    if (children.length > before) {
      rendered += 1;
    }
  }
  if (rendered === 0 && omittedAuxiliary === 0) {
    children.push(
      bodyParagraph("No content blocks are present in this message."),
    );
  }
  if (omittedAuxiliary > 0 && profile === "standard") {
    children.push(noteParagraph(AUXILIARY_PRESERVATION_NOTE));
  }
}

function includeInProfile(
  block: NormalizedContentBlock,
  profile: StructuralDocxProfile,
): boolean {
  return blockIncludedInProfile(block.kind, profile);
}

function renderBlock(
  block: NormalizedContentBlock,
  profile: StructuralDocxProfile,
  numbering: NumberingState,
  children: Block[],
  mode: "markdown" | "plain" = "markdown",
  presentation?: RenderPresentation,
): void {
  switch (block.kind) {
    case "text":
      renderText(block.text, numbering, children, mode);
      return;
    case "code":
      renderCode(block.code, block.language, children);
      return;
    case "execution-output":
      renderLabeledJson(
        "Execution output",
        [
          `Stream: ${block.stream}`,
          `Exit code: ${block.exitCode === null ? "unavailable" : String(block.exitCode)}`,
        ],
        block.output,
        children,
      );
      return;
    case "file-attachment":
      renderAsset("Attachment", block.asset, null, null, null, children, presentation);
      return;
    case "image": {
      const embedded = renderAsset(
        "Image",
        block.asset,
        block.altText,
        block.caption,
        null,
        children,
        presentation,
      );
      if (!embedded) {
        children.push(
          noteParagraph(
            "Image bytes are not embedded. The normalized model stores an attachment reference, not image bytes.",
          ),
        );
      }
      return;
    }
    case "audio-transcription":
      renderAudio(block, children, presentation);
      return;
    case "video-realtime-media-reference":
      renderAsset(
        "Video or realtime media",
        block.asset,
        null,
        null,
        block.description,
        children,
        presentation,
      );
      return;
    case "citation-reference":
      renderCitation(block.reference, children);
      return;
    case "search-source-group":
      children.push(
        noteParagraph(
          `Search. Query: ${block.query === null ? "unavailable" : block.query}`,
        ),
      );
      if (block.sources.length === 0) {
        children.push(bodyParagraph("Sources: none"));
      }
      for (const source of block.sources) {
        renderCitation(source, children);
      }
      return;
    case "tool-call":
      renderLabeledJson(
        "Tool call",
        [
          `Tool name: ${block.toolName}`,
          `Call ID: ${block.callId === null ? "unavailable" : block.callId}`,
        ],
        serializeCanonicalJson(block.arguments),
        children,
      );
      return;
    case "tool-result":
      renderLabeledJson(
        "Tool result",
        [
          `Tool name: ${block.toolName}`,
          `Call ID: ${block.callId === null ? "unavailable" : block.callId}`,
        ],
        serializeCanonicalJson(block.result),
        children,
      );
      return;
    case "artifact":
      renderArtifact(block, children);
      return;
    case "deep-research":
      renderDeepResearch(block, profile, numbering, children);
      return;
    case "reasoning-summary":
      children.push(noteParagraph("Provider-exposed reasoning summary"));
      renderText(block.summary, numbering, children, "markdown");
      if (block.metadata !== null) {
        renderCode(serializeCanonicalJson(block.metadata), "json", children);
      }
      return;
    case "unknown":
      renderLabeledJson(
        "Unknown provider content",
        [
          `Source type: ${block.sourceType}`,
          `Diagnostic: ${block.diagnostic}`,
        ],
        serializeCanonicalJson(block.raw),
        children,
      );
      return;
    default: {
      const unreachable: never = block;
      return unreachable;
    }
  }
}

function renderText(
  text: string,
  numbering: NumberingState,
  children: Block[],
  mode: "markdown" | "plain" = "markdown",
): void {
  // BUG-R9-03: assistant Markdown becomes native Word structure; typed text
  // stays literal with its line breaks.
  children.push(
    ...(mode === "markdown"
      ? markdownToDocxBlocks(text, numbering)
      : plainTextToDocxBlocks(text)),
  );
}

function renderCode(
  code: string,
  language: string | null,
  children: Block[],
): void {
  // BUG-R9-07: the provider placeholder "unknown" is not a language label.
  const label =
    language === null || language.trim().toLowerCase() === "unknown"
      ? null
      : language;
  children.push(...codeBlocks(code, label));
}

function renderAsset(
  label: string,
  asset: NormalizedAssetReference,
  altText: string | null,
  caption: string | null,
  description: string | null,
  children: Block[],
  presentation?: RenderPresentation,
): boolean {
  children.push(noteParagraph(label));
  const evidence = assetEvidenceFor(presentation, asset);
  let embedded = false;
  if (evidence !== null) {
    const bytes = evidence.bytes;
    const size = bytes === undefined ? null : imageDimensions(bytes);
    if (label === "Image" && bytes !== undefined && size !== null && size.width > 0 && size.height > 0) {
      const maxWidth = 600;
      const scale = Math.min(1, maxWidth / size.width);
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new ImageRun({
              type: size.type,
              data: bytes,
              transformation: {
                width: Math.max(1, Math.round(size.width * scale)),
                height: Math.max(1, Math.round(size.height * scale)),
              },
              altText: {
                name: xmlSafe(evidence.originalName ?? asset.originalName ?? "image"),
                title: xmlSafe(evidence.originalName ?? asset.originalName ?? "image"),
                description: xmlSafe(altText ?? evidence.originalName ?? asset.originalName ?? "image"),
              },
            }),
          ],
        }),
      );
      embedded = true;
    }
    children.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({ text: "Stored file: ", font: "Calibri", size: 22 }),
          new ExternalHyperlink({
            link: evidence.relpath
              .split("/")
              .map((segment) => encodeURIComponent(segment))
              .join("/"),
            children: [
              new TextRun({
                text: xmlSafe(evidence.relpath),
                style: "Hyperlink",
              }),
            ],
          }),
        ],
      }),
    );
  }
  for (const line of optionalLine("Alt text", altText)) {
    children.push(bodyParagraph(line));
  }
  for (const line of optionalLine("Caption", caption)) {
    children.push(bodyParagraph(line));
  }
  for (const line of optionalLine("Description", description)) {
    children.push(bodyParagraph(line));
  }
  children.push(
    bodyParagraph(
      `Original name: ${asset.originalName ?? evidence?.originalName ?? "unavailable"}`,
    ),
    bodyParagraph(
      `MIME type: ${asset.mimeType ?? evidence?.mimeType ?? "unavailable"}`,
    ),
    bodyParagraph(
      `Byte size: ${asset.byteSize !== null ? String(asset.byteSize) : evidence !== null ? String(evidence.byteSize) : "unavailable"}`,
    ),
    bodyParagraph(
      `SHA-256: ${asset.sha256 ?? evidence?.sha256 ?? "unavailable"}`,
    ),
    bodyParagraph(
      `Source ID: ${asset.sourceId === null ? "unavailable" : asset.sourceId}`,
    ),
    bodyParagraph(
      `Provider ID: ${asset.providerId === null ? "unavailable" : asset.providerId}`,
    ),
    bodyParagraph(`Category: ${asset.category.kind}`),
    bodyParagraph(`Source category: ${asset.category.sourceCategory}`),
  );
  return embedded;
}

function renderAudio(
  block: {
    readonly asset: NormalizedAssetReference | null;
    readonly transcript: string | null;
    readonly durationMs: number | null;
  },
  children: Block[],
  presentation?: RenderPresentation,
): void {
  children.push(noteParagraph("Audio transcription"));
  if (block.asset === null) {
    children.push(bodyParagraph("Asset: unavailable"));
  } else {
    renderAsset("Audio asset", block.asset, null, null, null, children, presentation);
  }
  children.push(
    bodyParagraph(
      `Duration milliseconds: ${block.durationMs === null ? "unavailable" : String(block.durationMs)}`,
    ),
  );
  if (block.transcript !== null) {
    children.push(...plainTextToDocxBlocks(block.transcript));
  }
}

function renderCitation(
  reference: NormalizedCitationReference,
  children: Block[],
): void {
  const label =
    reference.title === null
      ? reference.url === null
        ? "Unresolved citation"
        : reference.url
      : reference.title;
  const details = [
    reference.sourceId === null
      ? null
      : `Source ID: ${reference.sourceId}`,
    reference.diagnostic === null
      ? null
      : `Diagnostic: ${reference.diagnostic}`,
  ].filter((line): line is string => line !== null);
  if (reference.url === null || !isHyperlinkSafe(reference.url)) {
    const urlNote =
      reference.url === null
        ? "No URL is present. No destination was invented."
        : `URL is preserved as text and was not used as a hyperlink: ${reference.url}`;
    children.push(bodyParagraph(`${label}. ${urlNote}`));
    for (const line of details) {
      children.push(bodyParagraph(line));
    }
    return;
  }
  children.push(
    new Paragraph({
      spacing: { after: 80 },
      children: [
        new ExternalHyperlink({
          link: reference.url,
          children: [
            new TextRun({
              text: xmlSafe(label),
              style: "Hyperlink",
            }),
          ],
        }),
      ],
    }),
  );
  for (const line of details) {
    children.push(bodyParagraph(line));
  }
}

function renderArtifact(
  block: NormalizedArtifactBlock,
  children: Block[],
): void {
  renderLabeledJson(
    "Artifact",
    [
      `Kind: ${block.artifactKind}`,
      `Source type: ${block.sourceType}`,
      `Source ID: ${block.sourceId === null ? "unavailable" : block.sourceId}`,
      `Title: ${block.title === null ? "unavailable" : block.title}`,
    ],
    serializeCanonicalJson(block.rawPayload),
    children,
  );
  children.push(
    noteParagraph(
      "Artifact payload is represented as visible text because this renderer does not embed a separate artifact package.",
    ),
  );
}

function renderDeepResearch(
  block: NormalizedDeepResearchBlock,
  profile: StructuralDocxProfile,
  numbering: NumberingState,
  children: Block[],
): void {
  children.push(noteParagraph("Deep Research"));
  children.push(
    bodyParagraph(
      `Title: ${block.title === null ? "unavailable" : block.title}`,
    ),
  );
  if (block.content !== null) {
    for (const segment of segmentResearchReport(block.content)) {
      if (segment.kind === "code") {
        renderCode(segment.code, segment.language, children);
        continue;
      }
      if (segment.kind === "heading") {
        renderText(segment.sourceLine, numbering, children);
        continue;
      }
      renderText(segment.text, numbering, children);
    }
  }
  for (const source of block.sources) {
    renderCitation(source, children);
  }
  if (profile === "full-fidelity") {
    for (const region of deepResearchActivityRegions(block.rawPayload)) {
      children.push(
        noteParagraph(`Deep Research activity: ${region.key}`),
      );
      renderCode(region.canonicalJson, "json", children);
    }
  }
  const includePayload =
    block.rawPayload !== null &&
    (profile === "full-fidelity" || block.content === null);
  if (includePayload && block.rawPayload !== null) {
    children.push(noteParagraph("Technical structure"));
    renderCode(serializeCanonicalJson(block.rawPayload), "json", children);
  }
}

function renderNonMessageObject(
  object: NormalizedNonMessageObject,
  numbering: NumberingState,
  children: Block[],
): void {
  const documentBody = artifactDocumentBody(object);
  if (documentBody !== null) {
    children.push(
      styledParagraph(
        object.title ?? "Canvas document",
        {
          heading: HeadingLevel.HEADING_3,
          keepNext: true,
        },
      ),
    );
    children.push(
      bodyParagraph(`Canvas source type: ${object.sourceType}`),
      bodyParagraph(
        `Canvas source ID: ${object.sourceId === null ? "unavailable" : object.sourceId}`,
      ),
    );
    if (documentBody.language === null) {
      renderText(documentBody.content, numbering, children);
    } else {
      renderCode(
        documentBody.content,
        documentBody.language,
        children,
      );
    }
    children.push(noteParagraph("Technical structure"));
    renderCode(
      serializeCanonicalJson(object.rawPayload),
      "json",
      children,
    );
    return;
  }
  children.push(
    styledParagraph(object.objectKind, {
      heading: HeadingLevel.HEADING_3,
      keepNext: true,
    }),
  );
  renderLabeledJson(
    "Non-message object",
    [
      `Source type: ${object.sourceType}`,
      `Source ID: ${object.sourceId === null ? "unavailable" : object.sourceId}`,
      `Title: ${object.title === null ? "unavailable" : object.title}`,
      `Diagnostic: ${object.diagnostic === null ? "unavailable" : object.diagnostic}`,
    ],
    serializeCanonicalJson(object.rawPayload),
    children,
  );
}

function renderLabeledJson(
  label: string,
  lines: readonly string[],
  body: string,
  children: Block[],
): void {
  children.push(noteParagraph(label));
  for (const line of lines) {
    children.push(bodyParagraph(line));
  }
  renderCode(body, null, children);
}

function consumeTable(
  lines: readonly string[],
  start: number,
): { readonly table: Table; readonly nextIndex: number } {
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
    1,
  );
  const columnWidth = Math.max(1, Math.floor(CONTENT_WIDTH_DXA / width));
  const rows = [
    tableRow(padRow(header, width), columnWidth, true),
    ...body.map((row) => tableRow(padRow(row, width), columnWidth, false)),
  ];
  return {
    table: new Table({
      width: { size: CONTENT_WIDTH_DXA, type: WidthType.DXA },
      columnWidths: Array.from({ length: width }, () => columnWidth),
      rows,
    }),
    nextIndex: index,
  };
}

function tableRow(
  cells: readonly string[],
  columnWidth: number,
  header: boolean,
): TableRow {
  return new TableRow({
    tableHeader: header,
    cantSplit: true,
    children: cells.map(
      (cell) =>
        new TableCell({
          width: { size: columnWidth, type: WidthType.DXA },
          margins: { top: 60, bottom: 60, left: 80, right: 80 },
          ...(header
            ? { shading: { type: "clear" as const, fill: "E8EEF4" } }
            : {}),
          borders: {
            top: THIN_BORDER,
            bottom: THIN_BORDER,
            left: THIN_BORDER,
            right: THIN_BORDER,
          },
          children: [
            new Paragraph({
              children: proseRuns(cell),
            }),
          ],
        }),
    ),
  });
}

function createNumberingState(): NumberingState {
  const bulletLevels = [0, 1, 2].map((level) => ({
    level,
    format: LevelFormat.BULLET,
    text: "•",
    alignment: AlignmentType.LEFT,
    style: {
      paragraph: {
        indent: { left: 720 * (level + 1), hanging: 360 },
      },
    },
  }));
  return {
    orderedSerial: 0,
    config: [
      {
        reference: "structural-bullets",
        levels: bulletLevels,
      },
    ],
  };
}

function nextOrderedReference(state: NumberingState): string {
  const reference = `structural-ordered-${String(state.orderedSerial)}`;
  state.orderedSerial += 1;
  state.config.push({
    reference,
    levels: [0, 1, 2].map((level) => ({
      level,
      format: LevelFormat.DECIMAL,
      text: `%${String(level + 1)}.`,
      alignment: AlignmentType.LEFT,
      style: {
        paragraph: {
          indent: { left: 720 * (level + 1), hanging: 360 },
        },
      },
    })),
  });
  return reference;
}

function matchListItem(
  line: string,
): { readonly ordered: boolean; readonly level: number } | null {
  const match = /^( *)([-*+]|\d{1,9}[.)])\s+\S/.exec(line);
  if (match === null) {
    return null;
  }
  const indent = match[1]?.length ?? 0;
  const marker = match[2] ?? "-";
  return {
    ordered: /\d/.test(marker),
    level: Math.min(2, Math.floor(indent / 2)),
  };
}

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

function padRow(cells: readonly string[], width: number): string[] {
  const padded = [...cells];
  while (padded.length < width) {
    padded.push("");
  }
  return padded;
}

function proseRuns(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const lines = text.split("\n");
  lines.forEach((line, lineIndex) => {
    if (lineIndex > 0) {
      runs.push(new TextRun({ break: 1 }));
    }
    for (const segment of segmentText(line)) {
      if (segment.text.length === 0) {
        continue;
      }
      runs.push(
        new TextRun({
          text: xmlSafe(segment.text),
          italics: segment.kind === "math",
          font: segment.kind === "math" ? "Cambria Math" : "Calibri",
          size: 22,
        }),
      );
    }
  });
  if (runs.length === 0) {
    runs.push(new TextRun({ text: "", font: "Calibri", size: 22 }));
  }
  return runs;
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
    segments.push({ kind: "prose", text: text.slice(proseStart) });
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

function styledParagraph(
  text: string,
  options: {
    readonly heading: (typeof HeadingLevel)[keyof typeof HeadingLevel];
    readonly keepNext: boolean;
    readonly color?: string;
  },
): Paragraph {
  return new Paragraph({
    heading: options.heading,
    keepNext: options.keepNext,
    keepLines: true,
    spacing: { before: 200, after: 80 },
    children: [
      new TextRun({
        text: xmlSafe(text),
        font: "Calibri",
        ...(options.color === undefined ? {} : { color: options.color }),
      }),
    ],
  });
}

function bodyParagraph(text: string): Paragraph {
  return new Paragraph({
    spacing: { after: 80 },
    children: proseRuns(text),
  });
}

function noteParagraph(text: string): Paragraph {
  return new Paragraph({
    spacing: { before: 120, after: 80 },
    keepNext: true,
    children: [
      new TextRun({
        text: xmlSafe(text),
        bold: true,
        font: "Calibri",
        size: 22,
      }),
    ],
  });
}

function roleLabel(role: NormalizedRole): string {
  const label = ROLE_LABELS[role.role];
  if (role.sourceRole === role.role) {
    return label;
  }
  return `${label} (${role.sourceRole})`;
}

function displayTitle(input: StructuralDocxInput): string {
  return input.title === null
    ? input.conversation.conversationId
    : input.title.replaceAll("\r", " ").replaceAll("\n", " ");
}

function optionalLine(
  label: string,
  value: string | null,
): readonly string[] {
  return value === null ? [] : [`${label}: ${value}`];
}

function contentHeading(
  marks: number,
): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  if (marks <= 1) {
    return HeadingLevel.HEADING_4;
  }
  if (marks === 2) {
    return HeadingLevel.HEADING_5;
  }
  return HeadingLevel.HEADING_6;
}

function isHyperlinkSafe(url: string): boolean {
  if (/[\s<>`]/.test(url)) {
    return false;
  }
  return /^(https?:|mailto:)/i.test(url);
}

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
      safe += "\uFFFD";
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
