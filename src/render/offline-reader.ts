import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { maskMath, splitFences } from "./provider-markdown.js";
import {
  conversationIdentity,
  projectIdentity,
} from "../domain/identity.js";
import type {
  NormalizedConversation,
  NormalizedJsonObject,
  NormalizedJsonValue,
} from "../domain/normalized-content.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
import { sha256Bytes } from "../shared/sha256.js";
import {
  activePathStatement,
  projectHumanReadablePath,
  type HumanReadableProjection,
} from "./human-readable-path.js";
import {
  type DerivedFile,
} from "./redacted-share-copy.js";

export const OFFLINE_READER_VERSION = "t036-1" as const;

export const OFFLINE_READER_DIRECTORY =
  "Derived/Offline Reader" as const;

export const OFFLINE_READER_CACHE_DIRECTORY =
  "Derived/Offline Reader/reader-cache" as const;

export const OFFLINE_READER_CACHE_FILENAME =
  "search-index.json" as const;

const BANNER =
  "Derived Offline Archive Reader. Read-only. Not archive authority. Not a redacted share copy. Search and this cache are not evidence. Deleting the reader cache or this reader does not delete canonical archive objects and does not change canonical completeness.";

export class OfflineReaderError extends Error {
  readonly code:
    | "INVALID_IDENTITY"
    | "DUPLICATE_CONVERSATION"
    | "INVALID_PROJECT"
    | "INVALID_ATTACHMENT_PATH"
    | "INVALID_VENDOR"
    | "MISSING_READER_DATA";

  constructor(code: OfflineReaderError["code"], message: string) {
    super(message);
    this.name = "OfflineReaderError";
    this.code = code;
  }
}

export interface OfflineReaderAttachmentLink {
  readonly sourceId: string;
  readonly archiveRelativePath: string;
}

export interface OfflineReaderConversationInput {
  readonly conversationId: string;
  readonly projectId: string | null;
  readonly projectTitle: string | null;
  readonly title: string;
  readonly standardMarkdown: string;
  readonly fullFidelityMarkdown: string;
  readonly conversation: NormalizedConversation;
  readonly attachmentLinks?: readonly OfflineReaderAttachmentLink[];
}

export interface OfflineReaderFont {
  readonly filename: string;
  readonly bytes: Uint8Array;
}

export interface OfflineReaderVendors {
  readonly dompurifyJavaScript: string;
  readonly katexJavaScript: string;
  readonly katexStylesheet: string;
  readonly katexWoff2: readonly OfflineReaderFont[];
}

export interface OfflineReaderInput {
  readonly conversations: readonly OfflineReaderConversationInput[];
  readonly vendors: OfflineReaderVendors;
}

export interface OfflineReaderResult {
  readonly files: readonly DerivedFile[];
  readonly manifest: NormalizedJsonObject;
  readonly archiveAuthority: false;
  readonly readOnly: true;
  readonly upgradesCanonicalCompleteness: false;
}

interface SearchRecord {
  readonly conversationId: string;
  readonly projectId: string | null;
  readonly field:
    | "title"
    | "prompt"
    | "standard-markdown"
    | "full-fidelity-markdown";
  readonly anchor: string | null;
  readonly text: string;
}

export function generateOfflineReader(
  input: OfflineReaderInput,
): OfflineReaderResult {
  const vendors = validateVendors(input.vendors);
  const prepared = prepareConversations(input.conversations);
  const searchRecords = buildSearchRecords(prepared);
  const readerData = readerDataObject(prepared, searchRecords);
  const readerDataText = serializeCanonicalJson(readerData) + "\n";
  const cacheText = cacheTextFor(searchRecords);
  const files: DerivedFile[] = [
    textFile(
      OFFLINE_READER_DIRECTORY + "/index.html",
      "text/html",
      renderIndexHtml(readerDataText),
    ),
    textFile(
      OFFLINE_READER_DIRECTORY + "/reader.js",
      "text/javascript",
      READER_SCRIPT,
    ),
    textFile(
      OFFLINE_READER_DIRECTORY + "/reader.css",
      "text/css",
      READER_CSS,
    ),
    textFile(
      OFFLINE_READER_DIRECTORY + "/reader-data.json",
      "application/json",
      readerDataText,
    ),
    textFile(
      OFFLINE_READER_CACHE_DIRECTORY +
        "/" +
        OFFLINE_READER_CACHE_FILENAME,
      "application/json",
      cacheText,
    ),
    textFile(
      OFFLINE_READER_DIRECTORY + "/vendor/purify.min.js",
      "text/javascript",
      vendors.dompurifyJavaScript,
    ),
    textFile(
      OFFLINE_READER_DIRECTORY + "/vendor/katex.min.js",
      "text/javascript",
      vendors.katexJavaScript,
    ),
    textFile(
      OFFLINE_READER_DIRECTORY + "/vendor/katex.min.css",
      "text/css",
      vendors.katexStylesheet,
    ),
  ];
  for (const font of vendors.katexWoff2) {
    files.push(
      Object.freeze({
        relativePath:
          OFFLINE_READER_DIRECTORY +
          "/vendor/fonts/" +
          font.filename,
        mediaType: "font/woff2",
        bytes: font.bytes,
      }),
    );
  }
  const listed = files
    .map((file) => fileRecord(file))
    .sort((left, right) =>
      String(left.relativePath).localeCompare(
        String(right.relativePath),
      ),
    );
  const manifest: NormalizedJsonObject = {
    schemaVersion: OFFLINE_READER_VERSION,
    task: "T036",
    kind: "offline-reader",
    archiveAuthority: false,
    readOnly: true,
    canonicalMutationAllowed: false,
    canBackup: false,
    canResolveCollisions: false,
    canEditSqlite: false,
    canCloudSync: false,
    upgradesCanonicalCompleteness: false,
    searchIndexIsEvidence: false,
    liveAcquisitionEnabled: false,
    pdfFileEmitted: false,
    printStylesheetIncluded: true,
    sanitizer: "dompurify",
    math: "katex",
    assets: "local-bundled",
    remoteCdnRequired: false,
    cachePath:
      OFFLINE_READER_CACHE_DIRECTORY +
      "/" +
      OFFLINE_READER_CACHE_FILENAME,
    verificationStatus: "not-independently-verified",
    displayHtmlIsCanonical: false,
    limitations: [
      "Display HTML is a disposable view of accepted Markdown, not a canonical transcript.",
      "No PDF file is emitted. Print uses the local print stylesheet.",
      "Branch view highlights the provider active path. Richer timelines are deferred.",
      "The reader is not redacted and is not a share copy.",
      "Optional outputs do not upgrade canonical completeness.",
    ],
    files: listed,
  };
  files.push(
    textFile(
      OFFLINE_READER_DIRECTORY + "/reader-manifest.json",
      "application/json",
      serializeCanonicalJson(manifest) + "\n",
    ),
  );
  files.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath),
  );
  return Object.freeze({
    files: Object.freeze(files),
    manifest,
    archiveAuthority: false,
    readOnly: true,
    upgradesCanonicalCompleteness: false,
  });
}

export function isOfflineReaderCachePath(path: string): boolean {
  return (
    path === OFFLINE_READER_CACHE_DIRECTORY ||
    path.startsWith(OFFLINE_READER_CACHE_DIRECTORY + "/")
  );
}

export function withoutOfflineReaderCache(
  files: readonly DerivedFile[],
): readonly DerivedFile[] {
  return Object.freeze(
    files.filter(
      (file) => !isOfflineReaderCachePath(file.relativePath),
    ),
  );
}

export function rebuildOfflineReaderCache(
  files: readonly DerivedFile[],
): readonly DerivedFile[] {
  const kept = withoutOfflineReaderCache(files);
  const dataPath = OFFLINE_READER_DIRECTORY + "/reader-data.json";
  const dataFile = kept.find(
    (file) => file.relativePath === dataPath,
  );
  if (dataFile === undefined) {
    throw new OfflineReaderError(
      "MISSING_READER_DATA",
      "reader cache can be rebuilt only from derived reader data",
    );
  }
  const parsed = JSON.parse(
    new TextDecoder().decode(dataFile.bytes),
  ) as { readonly searchRecords?: unknown };
  if (!Array.isArray(parsed.searchRecords)) {
    throw new OfflineReaderError(
      "MISSING_READER_DATA",
      "reader data is missing search records",
    );
  }
  const cache = textFile(
    OFFLINE_READER_CACHE_DIRECTORY +
      "/" +
      OFFLINE_READER_CACHE_FILENAME,
    "application/json",
    cacheTextFor(parsed.searchRecords as readonly SearchRecord[]),
  );
  return Object.freeze(
    [...kept, cache].sort((left, right) =>
      left.relativePath.localeCompare(right.relativePath),
    ),
  );
}

function readerRelativeAssetHref(archiveRelativePath: string): string {
  return (
    "../../" +
    archiveRelativePath
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/")
  );
}

function conversationRelativeDestination(
  archiveRelativePath: string,
): string | null {
  const parts = archiveRelativePath.split("/");
  const index = parts.lastIndexOf("Attachments");
  if (index < 0 || index >= parts.length - 1) {
    return null;
  }
  return parts.slice(index).join("/");
}

function decodeHtmlAttribute(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&#39;", "'")
    .replaceAll("&amp;", "&");
}

function decodePathSegments(value: string): string {
  try {
    return value
      .split("/")
      .map((segment) => decodeURIComponent(segment))
      .join("/");
  } catch {
    return value;
  }
}

function rebaseReaderAssetDestinations(
  html: string,
  archivePaths: readonly string[],
): string {
  const byDestination = new Map<string, string>();
  for (const archivePath of archivePaths) {
    const relative = conversationRelativeDestination(archivePath);
    if (relative === null) {
      continue;
    }
    const href = readerRelativeAssetHref(archivePath);
    byDestination.set(relative, href);
    byDestination.set(
      relative
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/"),
      href,
    );
  }
  if (byDestination.size === 0) {
    return html;
  }
  return html.replace(
    /(\s)(href|src)="([^"]*)"/g,
    (match, space: string, attr: string, destination: string) => {
      const htmlDecoded = decodeHtmlAttribute(destination);
      const href =
        byDestination.get(destination) ??
        byDestination.get(htmlDecoded) ??
        byDestination.get(decodePathSegments(htmlDecoded));
      if (href === undefined) {
        return match;
      }
      return `${space}${attr}="${href}"`;
    },
  );
}

function indentedCodePlaceholder(
  markdown: string,
  open: string,
  close: string,
): string {
  const candidates = ["\uE000", "\uE000\uE013", "\uE014\uE015"];
  for (const candidate of candidates) {
    if (
      !markdown.includes(candidate) &&
      !open.includes(candidate) &&
      !close.includes(candidate)
    ) {
      return candidate;
    }
  }
  return "\uE016\uE017";
}

function indentWidth(line: string): number {
  let width = 0;
  for (const character of line) {
    if (character === " ") {
      width += 1;
      continue;
    }
    if (character === "\t") {
      width += 4 - (width % 4);
      continue;
    }
    break;
  }
  return width;
}

function isAtxHeading(line: string): boolean {
  return /^ {0,3}#{1,6}(?:[ \t]|$)/.test(line);
}

function isThematicBreak(line: string): boolean {
  return /^ {0,3}(?:(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$/.test(
    line,
  );
}

function listMarker(
  line: string,
): { readonly contentColumn: number } | null {
  const match = /^( {0,3})([-+*]|\d{1,9}[.)])([ \t]|$)/.exec(line);
  if (match === null) {
    return null;
  }
  const markerColumn = (match[1] ?? "").length;
  const marker = match[2] ?? "";
  const gap = match[3] ?? "";
  let contentColumn = markerColumn + marker.length;
  if (gap === "\t") {
    contentColumn += 4 - (contentColumn % 4);
  } else {
    contentColumn += 1;
  }
  return { contentColumn };
}

function protectIndentedCodeDollars(text: string, token: string): string {
  const lines = text.split("\n");
  const lists: number[] = [];
  let inParagraph = false;
  const output: string[] = [];
  for (const line of lines) {
    if (line.trim().length === 0) {
      inParagraph = false;
      output.push(line);
      continue;
    }
    const width = indentWidth(line);
    while (lists.length > 0 && width < (lists[lists.length - 1] ?? 0)) {
      lists.pop();
    }
    const floor =
      (lists.length === 0 ? 0 : (lists[lists.length - 1] ?? 0)) + 4;
    if (!inParagraph && width >= floor) {
      output.push(line.replaceAll("$", token));
      continue;
    }
    const marker = listMarker(line);
    if (marker !== null) {
      lists.push(marker.contentColumn);
    }
    output.push(line);
    inParagraph = !isAtxHeading(line) && !isThematicBreak(line);
  }
  return output.join("\n");
}

function protectIndentedCodeRegions(markdown: string, token: string): string {
  return splitFences(markdown)
    .map((chunk) =>
      chunk.kind === "fence"
        ? chunk.lines.join("\n")
        : protectIndentedCodeDollars(chunk.lines.join("\n"), token),
    )
    .join("\n");
}

/**
 * BUG-R9-15: the reader used a line-based Markdown approximation that showed
 * backslash escapes literally, ignored lists, blockquotes, emphasis and
 * nested structure. It now renders CommonMark + GFM with micromark (raw HTML
 * is escaped, not executed) and keeps math for KaTeX.
 */
export function renderReaderDisplayHtml(markdown: string): string {
  const maths: { tex: string; display: boolean }[] = [];
  let open = "\uE010";
  let close = "\uE011";
  if (markdown.includes(open) || markdown.includes(close)) {
    open = "\uE012\uE010";
    close = "\uE011\uE012";
  }
  const indentedToken = indentedCodePlaceholder(markdown, open, close);
  const masked = maskMath(
    protectIndentedCodeRegions(markdown, indentedToken),
    (tex, display) => {
      maths.push({ tex, display });
      return `${open}${String(maths.length - 1)}${close}`;
    },
  ).replaceAll(indentedToken, "$");
  let html = micromark(masked, {
    allowDangerousHtml: false,
    allowDangerousProtocol: false,
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()],
  });
  html = html.replace(
    /<h3>Message (\d+)<\/h3>/g,
    (_match, number: string) =>
      `<h3 id="message-${number}">Message ${number}</h3>`,
  );
  // REQ-OUT-027: reading-copy labels ("You · #2") keep the same anchors.
  html = html.replace(
    /<h3>(You|ChatGPT|System|Tool|Other) · #(\d+)<\/h3>/gu,
    (_match, speaker: string, number: string) =>
      `<h3 id="message-${number}">${speaker} · #${number}</h3>`,
  );
  const pattern = new RegExp(`${open}(\\d+)${close}`, "g");
  html = html.replace(pattern, (_match, index: string) => {
    const math = maths[Number(index)];
    if (math === undefined) {
      return "";
    }
    return `<span class="reader-math" data-display="${math.display ? "block" : "inline"}">${escapeHtml(math.tex)}</span>`;
  });
  return html.trimEnd();
}

function prepareConversations(
  conversations: readonly OfflineReaderConversationInput[],
): readonly PreparedConversation[] {
  const seen = new Set<string>();
  const prepared: PreparedConversation[] = [];
  for (const input of conversations) {
    let canonicalId: string;
    try {
      canonicalId = conversationIdentity(input.conversationId).id;
    } catch (error) {
      throw new OfflineReaderError(
        "INVALID_IDENTITY",
        error instanceof Error
          ? error.message
          : "conversation id is not canonical",
      );
    }
    if (input.conversation.conversationId !== canonicalId) {
      throw new OfflineReaderError(
        "INVALID_IDENTITY",
        "normalized conversation id must match the canonical conversation id",
      );
    }
    if (seen.has(canonicalId)) {
      throw new OfflineReaderError(
        "DUPLICATE_CONVERSATION",
        "reader input repeats a canonical conversation id",
      );
    }
    seen.add(canonicalId);
    let projectId: string | null = null;
    if (input.projectId !== null) {
      try {
        projectId = projectIdentity(input.projectId).id;
      } catch (error) {
        throw new OfflineReaderError(
          "INVALID_PROJECT",
          error instanceof Error
            ? error.message
            : "project id is not canonical",
        );
      }
      if (
        input.projectTitle === null ||
        input.projectTitle.trim().length === 0
      ) {
        throw new OfflineReaderError(
          "INVALID_PROJECT",
          "a project conversation requires a project title",
        );
      }
    } else if (input.projectTitle !== null) {
      throw new OfflineReaderError(
        "INVALID_PROJECT",
        "General conversations do not take a project title",
      );
    }
    const links = new Map<string, string>();
    for (const link of input.attachmentLinks ?? []) {
      assertArchiveRelative(link.archiveRelativePath);
      links.set(link.sourceId, link.archiveRelativePath);
    }
    const archivePaths = [...links.values()];
    const projection = projectHumanReadablePath(input.conversation);
    prepared.push({
      canonicalConversationId: canonicalId,
      canonicalProjectId: projectId,
      projectTitle: input.projectTitle,
      title: input.title,
      standardMarkdown: input.standardMarkdown,
      fullFidelityMarkdown: input.fullFidelityMarkdown,
      prompts: projection.prompts.map((prompt) => ({
        messageNumber: prompt.messageNumber,
        exchangeNumber: prompt.exchangeNumber,
        anchor: prompt.markdownAnchor,
        text:
          prompt.textBlocks.length === 0
            ? ""
            : prompt.textBlocks.map((block) => block.text).join("\n"),
      })),
      attachments: collectAttachments(
        input.conversation,
        projection,
        links,
      ),
      branch: branchView(input.conversation, projection),
      standardHtml: rebaseReaderAssetDestinations(
        renderReaderDisplayHtml(input.standardMarkdown),
        archivePaths,
      ),
      fullFidelityHtml: rebaseReaderAssetDestinations(
        renderReaderDisplayHtml(input.fullFidelityMarkdown),
        archivePaths,
      ),
    });
  }
  prepared.sort((left, right) => {
    const leftGeneral = left.canonicalProjectId === null ? 0 : 1;
    const rightGeneral = right.canonicalProjectId === null ? 0 : 1;
    if (leftGeneral !== rightGeneral) {
      return leftGeneral - rightGeneral;
    }
    const project = (left.canonicalProjectId ?? "").localeCompare(
      right.canonicalProjectId ?? "",
    );
    if (project !== 0) {
      return project;
    }
    const title = left.title.localeCompare(right.title);
    if (title !== 0) {
      return title;
    }
    return left.canonicalConversationId.localeCompare(
      right.canonicalConversationId,
    );
  });
  return prepared;
}

interface PreparedConversation {
  readonly canonicalConversationId: string;
  readonly canonicalProjectId: string | null;
  readonly projectTitle: string | null;
  readonly title: string;
  readonly standardMarkdown: string;
  readonly fullFidelityMarkdown: string;
  readonly prompts: readonly {
    readonly messageNumber: number;
    readonly exchangeNumber: number;
    readonly anchor: string;
    readonly text: string;
  }[];
  readonly attachments: readonly NormalizedJsonObject[];
  readonly branch: NormalizedJsonObject;
  readonly standardHtml: string;
  readonly fullFidelityHtml: string;
}

function readerDataObject(
  conversations: readonly PreparedConversation[],
  searchRecords: readonly SearchRecord[],
): NormalizedJsonObject {
  return {
    schemaVersion: OFFLINE_READER_VERSION,
    archiveAuthority: false,
    readOnly: true,
    upgradesCanonicalCompleteness: false,
    banner: BANNER,
    conversations: conversations.map((conversation) => ({
      canonicalConversationId: conversation.canonicalConversationId,
      canonicalProjectId: conversation.canonicalProjectId,
      projectTitle: conversation.projectTitle,
      title: conversation.title,
      standardMarkdown: conversation.standardMarkdown,
      fullFidelityMarkdown: conversation.fullFidelityMarkdown,
      prompts: conversation.prompts.map((prompt) => ({
        messageNumber: prompt.messageNumber,
        exchangeNumber: prompt.exchangeNumber,
        anchor: prompt.anchor,
        text: prompt.text,
      })),
      attachments: conversation.attachments,
      branch: conversation.branch,
      display: {
        standardHtml: conversation.standardHtml,
        fullFidelityHtml: conversation.fullFidelityHtml,
        canonical: false,
      },
    })),
    searchRecords: searchRecords.map((record) => ({
      conversationId: record.conversationId,
      projectId: record.projectId,
      field: record.field,
      anchor: record.anchor,
      text: record.text,
    })),
  };
}

function buildSearchRecords(
  conversations: readonly PreparedConversation[],
): readonly SearchRecord[] {
  const records: SearchRecord[] = [];
  for (const conversation of conversations) {
    records.push({
      conversationId: conversation.canonicalConversationId,
      projectId: conversation.canonicalProjectId,
      field: "title",
      anchor: null,
      text: conversation.title,
    });
    for (const prompt of conversation.prompts) {
      records.push({
        conversationId: conversation.canonicalConversationId,
        projectId: conversation.canonicalProjectId,
        field: "prompt",
        anchor: prompt.anchor,
        text: prompt.text,
      });
    }
    records.push({
      conversationId: conversation.canonicalConversationId,
      projectId: conversation.canonicalProjectId,
      field: "standard-markdown",
      anchor: null,
      text: conversation.standardMarkdown,
    });
    records.push({
      conversationId: conversation.canonicalConversationId,
      projectId: conversation.canonicalProjectId,
      field: "full-fidelity-markdown",
      anchor: null,
      text: conversation.fullFidelityMarkdown,
    });
  }
  return records;
}

function cacheTextFor(records: readonly SearchRecord[]): string {
  const value: NormalizedJsonValue = {
    schemaVersion: OFFLINE_READER_VERSION,
    evidenceAuthority: false,
    records: records.map((record) => ({
      conversationId: record.conversationId,
      projectId: record.projectId,
      field: record.field,
      anchor: record.anchor,
      text: record.text,
    })),
  };
  return serializeCanonicalJson(value) + "\n";
}

function collectAttachments(
  conversation: NormalizedConversation,
  projection: HumanReadableProjection,
  links: ReadonlyMap<string, string>,
): readonly NormalizedJsonObject[] {
  const onPath = new Set(
    projection.messages.map((entry) => entry.message.messageId),
  );
  const attachments: NormalizedJsonObject[] = [];
  for (const message of conversation.messages) {
    for (const block of message.content) {
      const asset =
        block.kind === "file-attachment" ||
        block.kind === "image" ||
        block.kind === "audio-transcription" ||
        block.kind === "video-realtime-media-reference"
          ? block.asset
          : null;
      if (asset === null) {
        continue;
      }
      const sourceId = asset.sourceId;
      attachments.push({
        messageId: message.messageId,
        onActivePath: onPath.has(message.messageId),
        name: asset.originalName,
        contentType: asset.mimeType ?? asset.category.kind,
        category: asset.category.kind,
        sha256: asset.sha256,
        archiveRelativePath:
          sourceId === null ? null : (links.get(sourceId) ?? null),
      });
    }
  }
  return attachments;
}

function branchView(
  conversation: NormalizedConversation,
  projection: HumanReadableProjection,
): NormalizedJsonObject {
  const designation = projection.designation;
  const active = new Set(
    designation.status === "provider-designated"
      ? designation.activePathNodeIds
      : [],
  );
  const nodes = readBranchNodes(conversation);
  const omitted = new Set(projection.omittedMessageIds);
  const offPath = conversation.messages
    .filter((message) => omitted.has(message.messageId))
    .map((message) => ({
      messageId: message.messageId,
      role: message.role.role,
      text: message.content
        .flatMap((block) =>
          block.kind === "text" ? [block.text] : [],
        )
        .join("\n"),
      canonicalTranscript: false,
    }));
  return {
    status: designation.status,
    summary: activePathStatement(projection),
    currentNodeId:
      designation.status === "provider-designated"
        ? designation.currentNodeId
        : null,
    activePathNodeIds:
      designation.status === "provider-designated"
        ? designation.activePathNodeIds
        : [],
    nodes: nodes.map((node) => ({
      id: node.id,
      parentId: node.parentId,
      childIds: node.childIds,
      onActivePath: active.has(node.id),
    })),
    offPathMessages: offPath,
  };
}


function jsonObject(
  value: NormalizedJsonValue | undefined,
): NormalizedJsonObject | null {
  if (
    value === undefined ||
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }
  return value as NormalizedJsonObject;
}

function readBranchNodes(
  conversation: NormalizedConversation,
): readonly {
  readonly id: string;
  readonly parentId: string | null;
  readonly childIds: readonly string[];
}[] {
  const extras = conversation.sourceExtras;
  if (extras === null || !Object.hasOwn(extras, "branchTree")) {
    return [];
  }
  const tree = jsonObject(extras.branchTree);
  if (tree === null) {
    return [];
  }
  const nodeList = tree.nodes;
  if (!Array.isArray(nodeList)) {
    return [];
  }
  const nodes: {
    id: string;
    parentId: string | null;
    childIds: string[];
  }[] = [];
  for (const node of nodeList) {
    const record = jsonObject(node);
    if (record === null) {
      continue;
    }
    const id = record.id;
    if (typeof id !== "string" || id.length === 0) {
      continue;
    }
    const parentValue = record.parentId;
    const parentId = typeof parentValue === "string" ? parentValue : null;
    const childValue = record.childIds;
    const childIds = Array.isArray(childValue)
      ? childValue.filter(
          (child): child is string =>
            typeof child === "string" && child.length > 0,
        )
      : [];
    nodes.push({ id, parentId, childIds });
  }
  nodes.sort((left, right) => left.id.localeCompare(right.id));
  return nodes;
}

function validateVendors(
  vendors: OfflineReaderVendors,
): OfflineReaderVendors {
  if (
    vendors.dompurifyJavaScript.trim().length === 0 ||
    vendors.katexJavaScript.trim().length === 0 ||
    vendors.katexStylesheet.trim().length === 0
  ) {
    throw new OfflineReaderError(
      "INVALID_VENDOR",
      "DOMPurify and KaTeX local assets are required",
    );
  }
  const fonts: OfflineReaderFont[] = [];
  const names = new Set<string>();
  for (const font of vendors.katexWoff2) {
    if (!/^KaTeX_[\w.-]+\.woff2$/.test(font.filename)) {
      throw new OfflineReaderError(
        "INVALID_VENDOR",
        "KaTeX font filename is not a local woff2 asset",
      );
    }
    if (names.has(font.filename)) {
      throw new OfflineReaderError(
        "INVALID_VENDOR",
        "duplicate KaTeX font",
      );
    }
    names.add(font.filename);
    fonts.push(font);
  }
  fonts.sort((left, right) =>
    left.filename.localeCompare(right.filename),
  );
  const stylesheet = vendors.katexStylesheet.replace(
    /url\(fonts\/([^)]+)\)/g,
    (_match, name: string) => {
      const base = name.replace(/\.(?:woff2|woff|ttf)$/u, "");
      const woff2 = base + ".woff2";
      if (!names.has(woff2)) {
        throw new OfflineReaderError(
          "INVALID_VENDOR",
          "KaTeX stylesheet references a font that was not bundled locally",
        );
      }
      return "url(fonts/" + woff2 + ")";
    },
  );
  if (/url\((?!fonts\/)/.test(stylesheet) || /https?:/i.test(stylesheet)) {
    throw new OfflineReaderError(
      "INVALID_VENDOR",
      "KaTeX stylesheet must not reference a remote asset",
    );
  }
  return Object.freeze({
    dompurifyJavaScript: vendors.dompurifyJavaScript,
    katexJavaScript: vendors.katexJavaScript,
    katexStylesheet: stylesheet.endsWith("\n")
      ? stylesheet
      : stylesheet + "\n",
    katexWoff2: Object.freeze(fonts),
  });
}

function assertArchiveRelative(path: string): void {
  const parts = path.split("/");
  if (
    path.length === 0 ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes(":") ||
    parts.some(
      (part) => part.length === 0 || part === "." || part === "..",
    )
  ) {
    throw new OfflineReaderError(
      "INVALID_ATTACHMENT_PATH",
      "attachment links must be archive-relative and cannot traverse",
    );
  }
}

function renderIndexHtml(readerDataText: string): string {
  const embedded = readerDataText
    .trimEnd()
    .replaceAll("<", "\\u003c");
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\'; font-src \'self\'; img-src \'self\' data:; form-action \'none\'; connect-src \'none\'; base-uri \'none\';">',
    "<title>Offline Archive Reader (derived, not archive authority)</title>",
    '<link rel="stylesheet" href="reader.css">',
    '<link rel="stylesheet" href="vendor/katex.min.css">',
    "</head>",
    "<body>",
    `<header><p id="banner">${escapeHtml(BANNER)}</p></header>`,
    '<input id="search" type="search" aria-label="Search derived reader">',
    '<button id="print" type="button">Print</button>',
    '<button id="profile-standard" type="button">Standard</button>',
    '<button id="profile-full" type="button">Full Fidelity</button>',
    '<nav id="projects"></nav>',
    '<nav id="outline"></nav>',
    '<section id="attachments"></section>',
    '<section id="branch"></section>',
    '<article id="view"></article>',
    '<script src="vendor/purify.min.js"></script>',
    '<script src="vendor/katex.min.js"></script>',
    `<script id="reader-data" type="application/json">${embedded}</script>`,
    '<script src="reader.js"></script>',
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

function closesFence(line: string, marker: string): boolean {
  const trimmed = line.trim();
  return (
    trimmed.length >= marker.length &&
    trimmed.split("").every((character) => character === marker[0]) &&
    trimmed.startsWith(marker)
  );
}

function isStructural(line: string): boolean {
  return (
    /^( {0,3})(`{3,}|~{3,})/.test(line) ||
    /^(#{1,6}) /.test(line) ||
    isTableStart([line, ""], 0)
  );
}

function isTableStart(
  lines: readonly string[],
  index: number,
): boolean {
  const header = lines[index] ?? "";
  const separator = lines[index + 1] ?? "";
  return (
    header.includes("|") &&
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(
      separator,
    )
  );
}

function splitRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith("|")) {
    value = value.slice(1);
  }
  if (value.endsWith("|")) {
    value = value.slice(0, -1);
  }
  return value.split(/(?<!\\)\|/).map((cell) =>
    cell.trim().replaceAll("\\|", "|"),
  );
}

function renderTable(
  header: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const head = header
    .map((cell) => `<th>${renderInline(cell)}</th>`)
    .join("");
  const body = rows
    .map(
      (row) =>
        "<tr>" +
        row.map((cell) => `<td>${renderInline(cell)}</td>`).join("") +
        "</tr>",
    )
    .join("");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function renderInline(text: string): string {
  let html = "";
  let index = 0;
  while (index < text.length) {
    const math = matchMathAt(text, index);
    if (math !== null) {
      const raw = text.slice(index, math.end);
      const display = raw.startsWith("$$") || raw.startsWith("\\[");
      const tex = raw
        .replace(/^\$\$|^\\\[|^\\\(|^\$/, "")
        .replace(/\$\$$|\\\]$|\\\)$|\$$/, "");
      html += `<span class="reader-math" data-display="${display ? "block" : "inline"}">${escapeHtml(tex)}</span>`;
      index = math.end;
      continue;
    }
    const link = matchLink(text, index);
    if (link !== null) {
      html += link.html;
      index = link.end;
      continue;
    }
    html += escapeHtml(text[index] ?? "");
    index += 1;
  }
  return html;
}

function matchLink(
  text: string,
  index: number,
): { readonly end: number; readonly html: string } | null {
  if (text[index] !== "[") {
    return null;
  }
  const labelEnd = text.indexOf("]", index + 1);
  if (labelEnd === -1 || text[labelEnd + 1] !== "(") {
    return null;
  }
  const urlEnd = text.indexOf(")", labelEnd + 2);
  if (urlEnd === -1) {
    return null;
  }
  const label = text.slice(index + 1, labelEnd);
  const url = text.slice(labelEnd + 2, urlEnd).trim();
  const safe =
    /^https?:\/\//.test(url) ||
    (!/^[a-z][a-z0-9+.-]*:/i.test(url) &&
      !url.startsWith("//") &&
      !url.split("/").includes(".."));
  if (!safe) {
    return {
      end: urlEnd + 1,
      html: escapeHtml(text.slice(index, urlEnd + 1)),
    };
  }
  return {
    end: urlEnd + 1,
    html: `<a href="${escapeAttribute(url)}">${escapeHtml(label)}</a>`,
  };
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

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttribute(value: string): string {
  return escapeHtml(value).replaceAll("'", "&#39;");
}

function fileRecord(file: DerivedFile): NormalizedJsonObject {
  return {
    relativePath: file.relativePath,
    mediaType: file.mediaType,
    byteSize: file.bytes.byteLength,
    sha256: sha256Bytes(file.bytes),
  };
}

function textFile(
  relativePath: string,
  mediaType: string,
  text: string,
): DerivedFile {
  return Object.freeze({
    relativePath,
    mediaType,
    bytes: new TextEncoder().encode(text),
  });
}

const READER_SCRIPT = `"use strict";
(function () {
  var dataElement = document.getElementById("reader-data");
  if (dataElement === null) {
    throw new Error("offline reader data is missing");
  }
  var data = JSON.parse(dataElement.textContent || "");
  var selected = data.conversations.length === 0 ? null : data.conversations[0].canonicalConversationId;
  var profile = "standard";

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setHtml(id, html) {
    var clean = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      ADD_ATTR: ["id", "data-display"]
    });
    document.getElementById(id).innerHTML = clean;
  }

  function conversationById(id) {
    for (var index = 0; index < data.conversations.length; index += 1) {
      if (data.conversations[index].canonicalConversationId === id) {
        return data.conversations[index];
      }
    }
    return null;
  }

  function contains(value, needle) {
    return String(value === null || value === undefined ? "" : value).toLowerCase().indexOf(needle) !== -1;
  }

  function decodeEntities(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&#x([0-9a-f]+);/gi, function (entity, hex) {
        var code = parseInt(hex, 16);
        if (code < 0 || code > 1114111 || (code >= 55296 && code <= 57343)) {
          return entity;
        }
        return String.fromCodePoint(code);
      })
      .replace(/&#([0-9]+);/g, function (entity, dec) {
        var code = parseInt(dec, 10);
        if (code < 0 || code > 1114111 || (code >= 55296 && code <= 57343)) {
          return entity;
        }
        return String.fromCodePoint(code);
      })
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, "\\"")
      .replace(/&apos;/gi, "'")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/gi, "&");
  }

  function visibleHtmlText(html) {
    return decodeEntities(String(html === null || html === undefined ? "" : html).replace(/<[^>]+>/g, " "));
  }

  function readerAssetHref(archivePath) {
    return "../../" + String(archivePath).split("/").map(function (segment) {
      return encodeURIComponent(segment);
    }).join("/");
  }

  function matches(conversation, query) {
    if (query.length === 0) {
      return true;
    }
    var needle = query.toLowerCase();
    if (contains(conversation.title, needle) || contains(conversation.projectTitle, needle)) {
      return true;
    }
    if (contains(conversation.standardMarkdown, needle) || contains(decodeEntities(conversation.standardMarkdown), needle)) {
      return true;
    }
    if (contains(conversation.fullFidelityMarkdown, needle) || contains(decodeEntities(conversation.fullFidelityMarkdown), needle)) {
      return true;
    }
    var display = conversation.display || {};
    if (contains(visibleHtmlText(display.standardHtml), needle) || contains(visibleHtmlText(display.fullFidelityHtml), needle)) {
      return true;
    }
    var prompts = conversation.prompts || [];
    for (var index = 0; index < prompts.length; index += 1) {
      if (contains(prompts[index].text, needle) || contains(decodeEntities(prompts[index].text), needle)) {
        return true;
      }
    }
    var attachments = conversation.attachments || [];
    for (var attachmentIndex = 0; attachmentIndex < attachments.length; attachmentIndex += 1) {
      var attachment = attachments[attachmentIndex];
      if (contains(attachment.name, needle) || contains(attachment.archiveRelativePath, needle)) {
        return true;
      }
    }
    var offPathMessages = conversation.branch && conversation.branch.offPathMessages ? conversation.branch.offPathMessages : [];
    for (var offIndex = 0; offIndex < offPathMessages.length; offIndex += 1) {
      if (contains(offPathMessages[offIndex].text, needle)) {
        return true;
      }
    }
    return false;
  }

  function firstMatchingId(query) {
    for (var matchIndex = 0; matchIndex < data.conversations.length; matchIndex += 1) {
      if (matches(data.conversations[matchIndex], query)) {
        return data.conversations[matchIndex].canonicalConversationId;
      }
    }
    return null;
  }

  function render(query) {
    var groups = "";
    var seenProject = "";
    for (var index = 0; index < data.conversations.length; index += 1) {
      var conversation = data.conversations[index];
      if (!matches(conversation, query)) {
        continue;
      }
      var key = conversation.canonicalProjectId === null ? "general" : String(conversation.canonicalProjectId);
      if (key !== seenProject) {
        seenProject = key;
        var label = conversation.canonicalProjectId === null ? "General" : String(conversation.projectTitle);
        groups += "<h2>" + escapeHtml(label) + "</h2>";
      }
      groups += "<button type=\\"button\\" data-conversation=\\"" + escapeHtml(conversation.canonicalConversationId) + "\\">" + escapeHtml(conversation.title) + "</button>";
    }
    setHtml("projects", groups);
    var current = conversationById(selected);
    if (current === null || !matches(current, query)) {
      selected = firstMatchingId(query);
      current = conversationById(selected);
    }
    if (current === null) {
      setHtml("outline", "");
      setHtml("attachments", "");
      setHtml("branch", "");
      setHtml("view", "");
      return;
    }
    var outline = "";
    for (var promptIndex = 0; promptIndex < current.prompts.length; promptIndex += 1) {
      var prompt = current.prompts[promptIndex];
      outline += "<p><a href=\\"#" + escapeHtml(prompt.anchor) + "\\">Message " + escapeHtml(String(prompt.messageNumber)) + "</a></p>";
      outline += "<pre>" + escapeHtml(prompt.text) + "</pre>";
    }
    setHtml("outline", outline);
    var attachments = "";
    for (var attachmentIndex = 0; attachmentIndex < current.attachments.length; attachmentIndex += 1) {
      var attachment = current.attachments[attachmentIndex];
      attachments += "<p>" + escapeHtml(attachment.contentType) + " " + escapeHtml(attachment.name === null ? "unnamed" : attachment.name);
      if (attachment.archiveRelativePath !== null) {
        attachments += " <a href=\\"" + escapeHtml(readerAssetHref(attachment.archiveRelativePath)) + "\\">" + escapeHtml(attachment.archiveRelativePath) + "</a>";
      }
      attachments += "</p>";
    }
    setHtml("attachments", attachments);
    var branch = "<p>" + escapeHtml(current.branch.summary) + "</p>";
    for (var nodeIndex = 0; nodeIndex < current.branch.nodes.length; nodeIndex += 1) {
      var node = current.branch.nodes[nodeIndex];
      branch += "<p>" + escapeHtml(node.id) + (node.onActivePath === true ? " active-path" : " off-path") + "</p>";
    }
    for (var offIndex = 0; offIndex < current.branch.offPathMessages.length; offIndex += 1) {
      var offPath = current.branch.offPathMessages[offIndex];
      branch += "<p>off-path " + escapeHtml(offPath.messageId) + "</p><pre>" + escapeHtml(offPath.text) + "</pre>";
    }
    setHtml("branch", branch);
    setHtml("view", profile === "full-fidelity" ? current.display.fullFidelityHtml : current.display.standardHtml);
    if (typeof katex !== "undefined" && document.querySelectorAll) {
      var math = document.querySelectorAll(".reader-math");
      for (var mathIndex = 0; mathIndex < math.length; mathIndex += 1) {
        katex.render(math[mathIndex].textContent || "", math[mathIndex], {
          throwOnError: false,
          displayMode: math[mathIndex].getAttribute("data-display") === "block"
        });
      }
    }
  }

  document.getElementById("projects").addEventListener("click", function (event) {
    var target = event.target;
    if (target && target.getAttribute && target.getAttribute("data-conversation")) {
      selected = target.getAttribute("data-conversation");
      render(document.getElementById("search").value || "");
    }
  });
  document.getElementById("search").addEventListener("input", function (event) {
    render(String(event.target && event.target.value || ""));
  });
  document.getElementById("profile-standard").addEventListener("click", function () {
    profile = "standard";
    render(document.getElementById("search").value || "");
  });
  document.getElementById("profile-full").addEventListener("click", function () {
    profile = "full-fidelity";
    render(document.getElementById("search").value || "");
  });
  document.getElementById("print").addEventListener("click", function () {
    window.print();
  });
  render("");
})();
`;

const READER_CSS = `body { font-family: sans-serif; margin: 1rem; }
#banner { border: 1px solid #444; padding: 0.75rem; }
a:focus, button:focus, input:focus { outline: 2px solid #125; }
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto; } }
@media print {
  #search, #print, #profile-standard, #profile-full, #projects { display: none; }
}
`;
