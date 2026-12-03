import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { maskMath, splitFences } from "./provider-markdown.js";
import {
  conversationIdentity,
  projectIdentity,
} from "../domain/identity.js";
import {
  serializeNormalizedConversation,
  type NormalizedConversation,
  type NormalizedJsonObject,
  type NormalizedJsonValue,
} from "../domain/normalized-content.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
import { IncrementalSha256, sha256Text } from "../shared/sha256.js";
import {
  activePathStatement,
  projectHumanReadablePath,
  type HumanReadableProjection,
} from "./human-readable-path.js";
import {
  type DerivedFile,
} from "./redacted-share-copy.js";

export const OFFLINE_READER_VERSION = "t036-4" as const;

export const OFFLINE_READER_DIRECTORY =
  "Derived/Offline Reader" as const;

export const OFFLINE_READER_INDEX_PATH =
  "Derived/Offline Reader/index.html" as const;

export const OFFLINE_READER_DATA_PATH =
  "Derived/Offline Reader/reader-data.json" as const;

export const OFFLINE_READER_MANIFEST_PATH =
  "Derived/Offline Reader/reader-manifest.json" as const;

/** Per-conversation data files, loaded on demand as scripts (file:// safe). */
export const OFFLINE_READER_CONVERSATION_DIRECTORY =
  "Derived/Offline Reader/data" as const;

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

/** A conversation data file from a previous generation, reusable as is. */
export interface OfflineReaderReusableConversation {
  readonly inputSha256: string;
  readonly script: Uint8Array;
}

export interface OfflineReaderInput {
  readonly conversations: readonly OfflineReaderConversationInput[];
  readonly vendors: OfflineReaderVendors;
  /**
   * Previously generated conversation data files by canonical conversation
   * id. A file is kept only when its input key is unchanged and its payload
   * self-hash still matches the bytes. Omit to rebuild everything.
   */
  readonly reuse?: ReadonlyMap<string, OfflineReaderReusableConversation>;
  /** Called only when a conversation data file is rendered, not when reused. */
  readonly onConversationRendered?: (canonicalConversationId: string) => void;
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
    | "standard-markdown"
    | "attachment"
    | "off-path";
  readonly anchor: string | null;
  readonly text: string;
}

const CONVERSATION_SCRIPT_PATTERN =
  /^window\.CBM_READER_DATA=window\.CBM_READER_DATA\|\|\{\};\nwindow\.CBM_READER_DATA\[("(?:[^"\\]|\\.)*")\]=([\s\S]*);\n$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * SHA-256 of the conversation payload with `source.payloadSha256` removed.
 * The verifier repeats this exact algorithm and does not import this module.
 * `serializeCanonicalJson` is `stringifyDeterministicJson`.
 */
function conversationPayloadSha256(
  data: Record<string, unknown>,
): string | null {
  if (!isRecord(data.source)) {
    return null;
  }
  const source = { ...data.source };
  delete source.payloadSha256;
  return sha256Text(
    serializeCanonicalJson({ ...data, source } as NormalizedJsonValue),
  );
}

interface ParsedReaderScript {
  readonly id: string;
  readonly data: Record<string, unknown>;
}

function parseReaderScript(script: Uint8Array): ParsedReaderScript | null {
  try {
    const match = CONVERSATION_SCRIPT_PATTERN.exec(
      new TextDecoder("utf-8", { fatal: true }).decode(script),
    );
    if (match === null) {
      return null;
    }
    const id = JSON.parse(match[1] ?? "") as unknown;
    const data = JSON.parse(match[2] ?? "") as unknown;
    if (typeof id !== "string" || !isRecord(data)) {
      return null;
    }
    return { id, data };
  } catch {
    return null;
  }
}

/**
 * The input key a conversation data file was generated from, or null when
 * the file is not an intact reader data script. A structurally valid script
 * whose payload self-hash does not match its bytes is not intact, so it is
 * rendered again instead of reused.
 */
export function readOfflineReaderInputKey(
  script: Uint8Array,
): string | null {
  const parsed = parseReaderScript(script);
  if (parsed === null || !isRecord(parsed.data.source)) {
    return null;
  }
  const key = parsed.data.source.inputSha256;
  const stored = parsed.data.source.payloadSha256;
  const recomputed = conversationPayloadSha256(parsed.data);
  return parsed.data.canonicalConversationId === parsed.id &&
    typeof key === "string" &&
    /^[0-9a-f]{64}$/u.test(key) &&
    typeof stored === "string" &&
    stored === recomputed
    ? key
    : null;
}

/** Stable, file-name-safe data file path for one canonical conversation. */
export function offlineReaderConversationDataPath(
  canonicalConversationId: string,
): string {
  return (
    OFFLINE_READER_CONVERSATION_DIRECTORY +
    "/c-" +
    sha256Text(canonicalConversationId).slice(0, 32) +
    ".js"
  );
}

function conversationDataFile(
  conversation: PreparedConversation,
  input: OfflineReaderInput,
): DerivedFile {
  const reusable = input.reuse?.get(conversation.canonicalConversationId);
  const path = offlineReaderConversationDataPath(
    conversation.canonicalConversationId,
  );
  if (
    reusable !== undefined &&
    reusable.inputSha256 === conversation.inputSha256 &&
    readOfflineReaderInputKey(reusable.script) === conversation.inputSha256
  ) {
    return Object.freeze({
      relativePath: path,
      mediaType: "text/javascript",
      bytes: reusable.script,
    });
  }
  input.onConversationRendered?.(conversation.canonicalConversationId);
  return textFile(path, "text/javascript", conversationScript(conversation));
}

/** Yield so a long reader build does not stay one task on the page thread. */
export function yieldToEventLoop(): Promise<void> {
  const scheduler = (
    globalThis as {
      scheduler?: { yield?: () => Promise<void> };
    }
  ).scheduler;
  if (typeof scheduler?.yield === "function") {
    return scheduler.yield();
  }
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export function generateOfflineReader(
  input: OfflineReaderInput,
): OfflineReaderResult {
  const work = offlineReaderWork(input);
  let step = work.next();
  while (!step.done) {
    step = work.next();
  }
  return step.value;
}

/**
 * Same bytes as {@link generateOfflineReader}. Yields during input
 * preparation, conversation rendering, and final index/cache construction.
 */
export async function generateOfflineReaderYielding(
  input: OfflineReaderInput,
  yieldBetween: () => Promise<void> = yieldToEventLoop,
): Promise<OfflineReaderResult> {
  const work = offlineReaderWork(input);
  let step = work.next();
  while (!step.done) {
    await yieldBetween();
    step = work.next();
  }
  return step.value;
}

function* offlineReaderWork(
  input: OfflineReaderInput,
): Generator<void, OfflineReaderResult> {
  const vendors = validateVendors(input.vendors);
  const prepared = yield* prepareConversations(input.conversations);
  const conversationFiles: DerivedFile[] = [];
  for (const conversation of prepared) {
    yield;
    conversationFiles.push(conversationDataFile(conversation, input));
  }
  yield;
  return yield* finishOfflineReader(vendors, prepared, conversationFiles);
}

function* finishOfflineReader(
  vendors: ReturnType<typeof validateVendors>,
  prepared: readonly PreparedConversation[],
  conversationFiles: readonly DerivedFile[],
): Generator<void, OfflineReaderResult> {
  const searchRecords = buildSearchRecords(prepared);
  const indexDocument = readerIndexDocument(prepared, searchRecords);
  const indexText = serializeCanonicalJson(indexDocument) + "\n";
  yield;
  const indexFile = textFile(
    OFFLINE_READER_INDEX_PATH,
    "text/html",
    renderIndexHtml(indexText),
  );
  yield;
  const searchRecordBytes = new TextEncoder().encode(
    serializeCanonicalJson(searchRecordObjects(searchRecords)),
  );
  yield;
  const searchRecordsSha256 = yield* hashReaderBytes(searchRecordBytes);
  const listText =
    serializeCanonicalJson(readerListDocument(prepared, searchRecordsSha256)) +
    "\n";
  yield;
  const cacheText = cacheTextFor(searchRecords);
  yield;
  const files: DerivedFile[] = [
    indexFile,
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
      OFFLINE_READER_DATA_PATH,
      "application/json",
      listText,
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
  for (const conversationFile of conversationFiles) {
    files.push(conversationFile);
  }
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
  const listed: NormalizedJsonObject[] = [];
  let bytesSinceYield = 0;
  for (const file of files) {
    if (bytesSinceYield + file.bytes.byteLength >= READER_HASH_BATCH_BYTES) {
      yield;
      bytesSinceYield = 0;
    }
    listed.push(fileRecord(file, yield* hashReaderBytes(file.bytes)));
    bytesSinceYield += file.bytes.byteLength % READER_HASH_BATCH_BYTES;
  }
  listed.sort((left, right) =>
    String(left.relativePath).localeCompare(String(right.relativePath)),
  );
  const manifest: NormalizedJsonObject = {
    schemaVersion: OFFLINE_READER_VERSION,
    task: "T036",
    kind: "offline-reader",
    scope: "archive",
    entryPoint: OFFLINE_READER_INDEX_PATH,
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
    networkRequestsAllowed: false,
    conversationDataLoading: "on-demand-script-files",
    conversationCount: prepared.length,
    cachePath:
      OFFLINE_READER_CACHE_DIRECTORY +
      "/" +
      OFFLINE_READER_CACHE_FILENAME,
    verificationStatus: "not-independently-verified",
    displayHtmlIsCanonical: false,
    limitations: [
      "Display HTML is a disposable view of the accepted Markdown outputs, not a canonical transcript.",
      "Search covers titles, project names, reading-copy text, attachment names and alternate-branch text. It does not cover Full Fidelity-only detail.",
      "No PDF file is emitted. Print uses the local print stylesheet.",
      "The reader is not redacted and is not a share copy.",
      "Optional outputs do not upgrade canonical completeness.",
    ],
    files: listed,
  };
  files.push(
    textFile(
      OFFLINE_READER_MANIFEST_PATH,
      "application/json",
      serializeCanonicalJson(manifest) + "\n",
    ),
  );
  files.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath),
  );
  // Give the last manifest work its own turn before production verification.
  yield;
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

function searchRecordsFromReaderFiles(
  files: readonly DerivedFile[],
): readonly SearchRecord[] | null {
  const index = files.find(
    (file) => file.relativePath === OFFLINE_READER_INDEX_PATH,
  );
  if (index !== undefined) {
    const html = new TextDecoder().decode(index.bytes);
    const match =
      /<script id="reader-data" type="application\/json">([\s\S]*?)<\/script>/u.exec(
        html,
      );
    if (match !== null) {
      try {
        const parsed = JSON.parse(match[1] ?? "") as {
          readonly searchRecords?: unknown;
        };
        if (Array.isArray(parsed.searchRecords)) {
          return parsed.searchRecords as readonly SearchRecord[];
        }
      } catch {
        // Fall through to a legacy reader-data.json that still embeds search.
      }
    }
  }
  const dataFile = files.find(
    (file) => file.relativePath === OFFLINE_READER_DATA_PATH,
  );
  if (dataFile === undefined) {
    return null;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(dataFile.bytes)) as {
      readonly searchRecords?: unknown;
    };
    return Array.isArray(parsed.searchRecords)
      ? (parsed.searchRecords as readonly SearchRecord[])
      : null;
  } catch {
    return null;
  }
}

export function rebuildOfflineReaderCache(
  files: readonly DerivedFile[],
): readonly DerivedFile[] {
  const kept = withoutOfflineReaderCache(files);
  const records = searchRecordsFromReaderFiles(kept);
  if (records === null) {
    throw new OfflineReaderError(
      "MISSING_READER_DATA",
      "reader cache can be rebuilt only from the index search data",
    );
  }
  const cache = textFile(
    OFFLINE_READER_CACHE_DIRECTORY +
      "/" +
      OFFLINE_READER_CACHE_FILENAME,
    "application/json",
    cacheTextFor(records),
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

function bindReaderAssetDestinations(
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
  function attachmentHref(destination: string): string | undefined {
    const htmlDecoded = decodeHtmlAttribute(destination);
    return (
      byDestination.get(destination) ??
      byDestination.get(htmlDecoded) ??
      byDestination.get(decodePathSegments(htmlDecoded))
    );
  }

  // Raw HTML is escaped by micromark. Filter its generated image tags before
  // the browser parses them so only known archive files can load automatically.
  const imagesBound = html.replace(
    /<img src="([^"]*)" alt="([^"]*)"( title="([^"]*)")? \/>/gu,
    (
      _match,
      destination: string,
      alt: string,
      titleAttribute: string | undefined,
      title: string | undefined,
    ) => {
      const href = attachmentHref(destination);
      if (href !== undefined) {
        return `<img src="${href}" alt="${alt}"${titleAttribute ?? ""} />`;
      }
      // Micromark has already escaped both strings for HTML.
      const altLabel = alt.trim();
      const titleLabel = title?.trim();
      const label = altLabel || titleLabel;
      const context = altLabel && titleLabel ? ` (${titleLabel})` : "";
      return label ? `Image: ${label}${context}` : "Image";
    },
  );
  return imagesBound.replace(
    /(\s)href="([^"]*)"/gu,
    (match, space: string, destination: string) => {
      const href = attachmentHref(destination);
      return href === undefined ? match : `${space}href="${href}"`;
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
export type ReaderView = "reading" | "full-fidelity";

/**
 * Anchors are stamped only on the canonical transcript headings and only in
 * strict 1..N order, so conversation text that imitates such a heading never
 * receives a navigation id: "## You · N" in the reading copy (id turn-N) and
 * "### Message N" in Full Fidelity (id message-N).
 */
function stampTranscriptAnchors(html: string, view: ReaderView): string {
  const reading = view === "reading";
  const pattern = reading
    ? /<h2>You · (\d+)<\/h2>/gu
    : /<h3>Message (\d+)<\/h3>/gu;
  let expected = 1;
  return html.replace(pattern, (match, number: string) => {
    if (Number(number) !== expected) {
      return match;
    }
    expected += 1;
    return reading
      ? `<h2 id="turn-${number}">You · ${number}</h2>`
      : `<h3 id="message-${number}">Message ${number}</h3>`;
  });
}

export function renderReaderDisplayHtml(
  markdown: string,
  view: ReaderView = "reading",
  archivePaths: readonly string[] = [],
): string {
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
  html = stampTranscriptAnchors(
    bindReaderAssetDestinations(html, archivePaths),
    view,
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

function* prepareConversations(
  conversations: readonly OfflineReaderConversationInput[],
): Generator<void, readonly PreparedConversation[]> {
  const seen = new Set<string>();
  const prepared: PreparedConversation[] = [];
  for (const input of conversations) {
    if (prepared.length > 0 && prepared.length % 16 === 0) {
      yield;
    }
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
      standardMarkdownSha256: sha256Text(input.standardMarkdown),
      fullFidelityMarkdownSha256: sha256Text(input.fullFidelityMarkdown),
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
      inputSha256: sha256Text(
        serializeNormalizedConversation(input.conversation) +
          "\u0000" +
          JSON.stringify([
            OFFLINE_READER_VERSION,
            input.title,
            projectId,
            input.projectTitle,
            input.standardMarkdown,
            input.fullFidelityMarkdown,
            [...links.entries()].sort(([left], [right]) =>
              left.localeCompare(right),
            ),
          ]),
      ),
      // The display HTML is the expensive part, so it is rendered only for
      // conversations that are not reused from the previous generation.
      renderDisplay: () => ({
        standardHtml: renderReaderDisplayHtml(
          input.standardMarkdown,
          "reading",
          archivePaths,
        ),
        fullFidelityHtml: renderReaderDisplayHtml(
          input.fullFidelityMarkdown,
          "full-fidelity",
          archivePaths,
        ),
      }),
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
  readonly standardMarkdownSha256: string;
  readonly fullFidelityMarkdownSha256: string;
  readonly prompts: readonly {
    readonly messageNumber: number;
    readonly exchangeNumber: number;
    readonly anchor: string;
    readonly text: string;
  }[];
  readonly attachments: readonly NormalizedJsonObject[];
  readonly branch: NormalizedJsonObject;
  readonly inputSha256: string;
  readonly renderDisplay: () => {
    readonly standardHtml: string;
    readonly fullFidelityHtml: string;
  };
}

function conversationList(
  conversations: readonly PreparedConversation[],
): NormalizedJsonObject[] {
  return conversations.map((conversation) => ({
    canonicalConversationId: conversation.canonicalConversationId,
    canonicalProjectId: conversation.canonicalProjectId,
    projectTitle: conversation.projectTitle,
    title: conversation.title,
    dataFile: offlineReaderConversationDataPath(
      conversation.canonicalConversationId,
    ).slice(OFFLINE_READER_DIRECTORY.length + 1),
  }));
}

function searchRecordObjects(
  searchRecords: readonly SearchRecord[],
): NormalizedJsonObject[] {
  return searchRecords.map((record) => ({
    conversationId: record.conversationId,
    projectId: record.projectId,
    field: record.field,
    anchor: record.anchor,
    text: record.text,
  }));
}

/** Index page document: list plus the search data spec 05 43.10 requires. */
function readerIndexDocument(
  conversations: readonly PreparedConversation[],
  searchRecords: readonly SearchRecord[],
): NormalizedJsonObject {
  return {
    schemaVersion: OFFLINE_READER_VERSION,
    archiveAuthority: false,
    readOnly: true,
    upgradesCanonicalCompleteness: false,
    banner: BANNER,
    conversations: conversationList(conversations),
    searchRecords: searchRecordObjects(searchRecords),
  };
}

/**
 * Slim companion of the index. Archive visibility and the entrypoint need
 * the file and the conversation list. The search text stays in the index
 * page and the rebuildable cache; only its hash is repeated here.
 */
function readerListDocument(
  conversations: readonly PreparedConversation[],
  searchRecordsSha256: string,
): NormalizedJsonObject {
  return {
    schemaVersion: OFFLINE_READER_VERSION,
    archiveAuthority: false,
    readOnly: true,
    upgradesCanonicalCompleteness: false,
    banner: BANNER,
    conversations: conversationList(conversations),
    searchRecordsSha256,
  };
}

function conversationDataObject(
  conversation: PreparedConversation,
): NormalizedJsonObject {
  const display = conversation.renderDisplay();
  const source = {
    standardMarkdownSha256: conversation.standardMarkdownSha256,
    fullFidelityMarkdownSha256: conversation.fullFidelityMarkdownSha256,
    inputSha256: conversation.inputSha256,
  };
  const payload: NormalizedJsonObject = {
    schemaVersion: OFFLINE_READER_VERSION,
    archiveAuthority: false,
    readOnly: true,
    canonicalConversationId: conversation.canonicalConversationId,
    canonicalProjectId: conversation.canonicalProjectId,
    projectTitle: conversation.projectTitle,
    title: conversation.title,
    source,
    prompts: conversation.prompts.map((prompt) => ({
      messageNumber: prompt.messageNumber,
      exchangeNumber: prompt.exchangeNumber,
      anchor: prompt.anchor,
      text: prompt.text,
    })),
    attachments: conversation.attachments,
    branch: conversation.branch,
    display: {
      standardHtml: display.standardHtml,
      fullFidelityHtml: display.fullFidelityHtml,
      canonical: false,
    },
  };
  return {
    ...payload,
    source: {
      ...source,
      payloadSha256: sha256Text(serializeCanonicalJson(payload)),
    },
  };
}

/** JSON as a JavaScript literal that can never close a script or a string early. */
function scriptSafeJson(value: NormalizedJsonValue): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(" ", "\\u2028")
    .replaceAll(" ", "\\u2029");
}

/**
 * One conversation's content as a script. Loading it as a script (not
 * fetch) is what makes on-demand loading work from file://.
 */
function conversationScript(conversation: PreparedConversation): string {
  return (
    "window.CBM_READER_DATA=window.CBM_READER_DATA||{};\n" +
    "window.CBM_READER_DATA[" +
    scriptSafeJson(conversation.canonicalConversationId) +
    "]=" +
    scriptSafeJson(conversationDataObject(conversation)) +
    ";\n"
  );
}

function buildSearchRecords(
  conversations: readonly PreparedConversation[],
): readonly SearchRecord[] {
  const records: SearchRecord[] = [];
  for (const conversation of conversations) {
    const base = {
      conversationId: conversation.canonicalConversationId,
      projectId: conversation.canonicalProjectId,
      anchor: null,
    };
    records.push({ ...base, field: "title", text: conversation.title });
    records.push({
      ...base,
      field: "standard-markdown",
      text: conversation.standardMarkdown,
    });
    for (const attachment of conversation.attachments) {
      const text = [attachment.name, attachment.archiveRelativePath]
        .filter((part): part is string => typeof part === "string")
        .join(" ");
      if (text.length > 0) {
        records.push({ ...base, field: "attachment", text });
      }
    }
    const branch = conversation.branch as {
      readonly offPathMessages?: readonly { readonly text?: string }[];
    };
    for (const message of branch.offPathMessages ?? []) {
      if (typeof message.text === "string" && message.text.length > 0) {
        records.push({ ...base, field: "off-path", text: message.text });
      }
    }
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
    .replaceAll("<", "\\u003c")
    .replaceAll(" ", "\\u2028")
    .replaceAll(" ", "\\u2029");
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; font-src \'self\'; img-src \'self\' data:; form-action \'none\'; connect-src \'none\'; base-uri \'none\';">',
    "<title>Offline Archive Reader (derived, not archive authority)</title>",
    '<link rel="stylesheet" href="reader.css">',
    '<link rel="stylesheet" href="vendor/katex.min.css">',
    "</head>",
    "<body>",
    `<header><p id="banner">${escapeHtml(BANNER)}</p></header>`,
    '<div id="layout">',
    '<aside id="sidebar">',
    '<input id="search" type="search" placeholder="Search conversations" aria-label="Search derived reader">',
    '<p id="result-count" role="status"></p>',
    '<nav id="projects" aria-label="Conversations"></nav>',
    "</aside>",
    '<main id="main">',
    '<div id="toolbar">',
    '<h1 id="current-title"></h1>',
    '<div id="controls">',
    '<button id="profile-standard" type="button" aria-pressed="true">Reading copy</button>',
    '<button id="profile-full" type="button" aria-pressed="false">Full Fidelity</button>',
    '<button id="print" type="button">Print</button>',
    "</div>",
    "</div>",
    '<p id="load-status" role="status"></p>',
    '<nav id="outline" aria-label="Prompts"></nav>',
    '<section id="attachments"></section>',
    '<article id="view"></article>',
    '<section id="branch"></section>',
    "</main>",
    "</div>",
    "<noscript><p>The Offline Reader needs JavaScript. The archive's Conversation.md files can be opened directly.</p></noscript>",
    '<script src="vendor/purify.min.js"></script>',
    '<script src="vendor/katex.min.js"></script>',
    `<script id="reader-data" type="application/json">${embedded}</script>`,
    '<script src="reader.js"></script>',
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const READER_HASH_BATCH_BYTES = 8 * 1024 * 1024;

function* hashReaderBytes(bytes: Uint8Array): Generator<void, string> {
  const hasher = new IncrementalSha256();
  for (let offset = 0; offset < bytes.length; offset += READER_HASH_BATCH_BYTES) {
    if (offset > 0) {
      yield;
    }
    hasher.update(bytes.subarray(offset, offset + READER_HASH_BATCH_BYTES));
  }
  return hasher.digestHex();
}

function fileRecord(file: DerivedFile, sha256: string): NormalizedJsonObject {
  return {
    relativePath: file.relativePath,
    mediaType: file.mediaType,
    byteSize: file.bytes.byteLength,
    sha256,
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

const READER_SCRIPT = String.raw`"use strict";
(function () {
  var indexElement = document.getElementById("reader-data");
  if (indexElement === null) {
    throw new Error("offline reader index is missing");
  }
  var index = JSON.parse(indexElement.textContent || "");
  var entries = index.conversations;
  var store = (window.CBM_READER_DATA = window.CBM_READER_DATA || {});
  var searchable = {};
  var selected = null;
  var profile = "standard";
  var currentQuery = "";
  var loadToken = 0;
  var loading = {};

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

  function setText(id, text) {
    document.getElementById(id).textContent = text;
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
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&#39;/g, "'")
      .replace(/&amp;/gi, "&");
  }

  function readerAssetHref(archivePath) {
    return "../../" + String(archivePath).split("/").map(function (segment) {
      return encodeURIComponent(segment);
    }).join("/");
  }

  function buildSearch() {
    var parts = {};
    var records = index.searchRecords || [];
    for (var recordIndex = 0; recordIndex < records.length; recordIndex += 1) {
      var record = records[recordIndex];
      var list = parts[record.conversationId] || (parts[record.conversationId] = []);
      list.push(String(record.text === null || record.text === undefined ? "" : record.text));
    }
    for (var entryIndex = 0; entryIndex < entries.length; entryIndex += 1) {
      var entry = entries[entryIndex];
      var texts = (parts[entry.canonicalConversationId] || []).concat([
        String(entry.title),
        String(entry.projectTitle === null ? "" : entry.projectTitle)
      ]);
      var joined = texts.join("\n").toLowerCase();
      var decoded = decodeEntities(joined);
      searchable[entry.canonicalConversationId] = decoded === joined ? joined : joined + "\n" + decoded;
    }
  }

  function matches(entry, needle) {
    if (needle.length === 0) {
      return true;
    }
    return searchable[entry.canonicalConversationId].indexOf(needle) !== -1;
  }

  function entryById(id) {
    for (var position = 0; position < entries.length; position += 1) {
      if (entries[position].canonicalConversationId === id) {
        return entries[position];
      }
    }
    return null;
  }

  function firstMatching(needle) {
    for (var position = 0; position < entries.length; position += 1) {
      if (matches(entries[position], needle)) {
        return entries[position];
      }
    }
    return null;
  }

  function renderList() {
    var needle = currentQuery.toLowerCase();
    var groups = "";
    var seenProject = "";
    var count = 0;
    for (var position = 0; position < entries.length; position += 1) {
      var entry = entries[position];
      if (!matches(entry, needle)) {
        continue;
      }
      count += 1;
      var key = entry.canonicalProjectId === null ? "general" : String(entry.canonicalProjectId);
      if (key !== seenProject) {
        seenProject = key;
        var label = entry.canonicalProjectId === null ? "General" : String(entry.projectTitle);
        groups += "<h2>" + escapeHtml(label) + "</h2>";
      }
      var current = entry.canonicalConversationId === selected ? ' aria-current="true"' : "";
      groups += '<button type="button"' + current + ' data-conversation="' + escapeHtml(entry.canonicalConversationId) + '">' + escapeHtml(entry.title) + "</button>";
    }
    setHtml("projects", groups);
    setText("result-count", count + " of " + entries.length + " conversation(s)");
  }

  /* Conversation content is a separate script file per conversation. It is
     loaded with a script element because browsers block reading local files
     by request from file:// pages. */
  function loadConversation(entry) {
    var id = entry.canonicalConversationId;
    if (store[id] !== undefined) {
      return Promise.resolve(store[id]);
    }
    if (loading[id] !== undefined) {
      return loading[id];
    }
    var pending = new Promise(function (resolve, reject) {
      var script = document.createElement("script");
      script.onload = function () {
        delete loading[id];
        if (store[id] === undefined) {
          reject(new Error("conversation data file did not define " + id));
          return;
        }
        resolve(store[id]);
      };
      script.onerror = function () {
        delete loading[id];
        reject(new Error("conversation data file could not be loaded: " + entry.dataFile));
      };
      script.src = entry.dataFile;
      document.head.appendChild(script);
    });
    loading[id] = pending;
    return pending;
  }

  function clearConversation() {
    setText("current-title", "");
    setHtml("outline", "");
    setHtml("attachments", "");
    setHtml("branch", "");
    setHtml("view", "");
  }

  function renderMath() {
    if (typeof katex === "undefined" || !document.querySelectorAll) {
      return;
    }
    var math = document.querySelectorAll("#view .reader-math");
    for (var mathIndex = 0; mathIndex < math.length; mathIndex += 1) {
      katex.render(math[mathIndex].textContent || "", math[mathIndex], {
        throwOnError: false,
        displayMode: math[mathIndex].getAttribute("data-display") === "block"
      });
    }
  }

  function renderConversation(data) {
    var full = profile === "full-fidelity";
    setText("current-title", String(data.title));
    var outline = "";
    for (var promptIndex = 0; promptIndex < data.prompts.length; promptIndex += 1) {
      var prompt = data.prompts[promptIndex];
      var anchor = full ? "message-" + prompt.messageNumber : "turn-" + prompt.exchangeNumber;
      var label = full ? "Message " + prompt.messageNumber : "Turn " + prompt.exchangeNumber;
      var firstLine = String(prompt.text).split("\n")[0];
      var preview = firstLine.length > 120 ? firstLine.slice(0, 120) + "..." : firstLine;
      outline += '<p><a href="#' + escapeHtml(anchor) + '">' + escapeHtml(label) + "</a> " + escapeHtml(preview) + "</p>";
    }
    setHtml("outline", outline);
    var attachments = "";
    for (var attachmentIndex = 0; attachmentIndex < data.attachments.length; attachmentIndex += 1) {
      var attachment = data.attachments[attachmentIndex];
      attachments += "<p>" + escapeHtml(attachment.contentType) + " " + escapeHtml(attachment.name === null ? "unnamed" : attachment.name);
      if (attachment.archiveRelativePath !== null) {
        attachments += ' <a href="' + escapeHtml(readerAssetHref(attachment.archiveRelativePath)) + '">' + escapeHtml(attachment.archiveRelativePath) + "</a>";
      }
      attachments += "</p>";
    }
    setHtml("attachments", attachments);
    var branch = "";
    if (full) {
      branch = "<h2>Branches</h2><p>" + escapeHtml(data.branch.summary) + "</p>";
      for (var offIndex = 0; offIndex < data.branch.offPathMessages.length; offIndex += 1) {
        var offPath = data.branch.offPathMessages[offIndex];
        branch += "<p>Alternate branch message " + escapeHtml(offPath.messageId) + "</p><pre>" + escapeHtml(offPath.text) + "</pre>";
      }
    }
    setHtml("branch", branch);
    setHtml("view", full ? data.display.fullFidelityHtml : data.display.standardHtml);
    renderMath();
  }

  function showSelected() {
    var entry = selected === null ? null : entryById(selected);
    if (entry === null) {
      loadToken += 1;
      setText("load-status", "");
      clearConversation();
      return;
    }
    var token = (loadToken += 1);
    setText("load-status", "Loading conversation data...");
    loadConversation(entry).then(function (data) {
      if (token !== loadToken) {
        return;
      }
      setText("load-status", "");
      renderConversation(data);
    }, function (error) {
      if (token !== loadToken) {
        return;
      }
      clearConversation();
      setText("load-status", String(error && error.message ? error.message : error) + ". Regenerate the Offline Reader from the Archive tab.");
    });
  }

  function refresh() {
    var needle = currentQuery.toLowerCase();
    var current = selected === null ? null : entryById(selected);
    if (current === null || !matches(current, needle)) {
      var first = firstMatching(needle);
      var nextId = first === null ? null : first.canonicalConversationId;
      if (nextId !== selected) {
        selected = nextId;
        renderList();
        showSelected();
        return;
      }
    }
    renderList();
    if (selected === null) {
      showSelected();
    }
  }

  function setProfile(next) {
    profile = next;
    document.getElementById("profile-standard").setAttribute("aria-pressed", next === "standard" ? "true" : "false");
    document.getElementById("profile-full").setAttribute("aria-pressed", next === "full-fidelity" ? "true" : "false");
    showSelected();
  }

  document.getElementById("projects").addEventListener("click", function (event) {
    var target = event.target;
    if (target && target.getAttribute && target.getAttribute("data-conversation")) {
      selected = target.getAttribute("data-conversation");
      renderList();
      showSelected();
    }
  });
  document.getElementById("search").addEventListener("input", function (event) {
    currentQuery = String(event.target && event.target.value || "");
    refresh();
  });
  document.getElementById("profile-standard").addEventListener("click", function () {
    setProfile("standard");
  });
  document.getElementById("profile-full").addEventListener("click", function () {
    setProfile("full-fidelity");
  });
  document.getElementById("print").addEventListener("click", function () {
    window.print();
  });
  buildSearch();
  selected = entries.length === 0 ? null : entries[0].canonicalConversationId;
  renderList();
  showSelected();
})();
`;

const READER_CSS = `:root { color-scheme: light dark; --edge: #8886; --accent: #1f7a4d; }
* { box-sizing: border-box; }
body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0; line-height: 1.5; }
#banner { margin: 0; padding: 0.5rem 1rem; font-size: 0.8rem; border-bottom: 1px solid var(--edge); }
#layout { display: flex; align-items: flex-start; min-height: calc(100vh - 3rem); }
#sidebar { flex: 0 0 22rem; max-width: 40%; position: sticky; top: 0; max-height: 100vh; overflow: auto; padding: 0.75rem; border-right: 1px solid var(--edge); }
#search { width: 100%; padding: 0.4rem 0.5rem; font: inherit; }
#result-count { font-size: 0.8rem; opacity: 0.75; margin: 0.4rem 0; }
#projects h2 { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; margin: 1rem 0 0.25rem; opacity: 0.8; }
#projects button { display: block; width: 100%; text-align: left; padding: 0.35rem 0.5rem; margin: 1px 0; font: inherit; background: none; border: 1px solid transparent; border-radius: 4px; cursor: pointer; color: inherit; overflow-wrap: anywhere; }
#projects button:hover { border-color: var(--edge); }
#projects button[aria-current="true"] { border-color: var(--accent); background: #1f7a4d1a; }
#main { flex: 1 1 auto; min-width: 0; padding: 1rem 1.5rem; max-width: 60rem; }
#toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; }
#current-title { font-size: 1.3rem; margin: 0; overflow-wrap: anywhere; }
#controls button { font: inherit; padding: 0.3rem 0.7rem; margin-left: 0.25rem; cursor: pointer; }
#controls button[aria-pressed="true"] { background: var(--accent); color: #fff; border-color: var(--accent); }
#load-status { font-size: 0.85rem; opacity: 0.8; min-height: 1.2rem; }
#outline { font-size: 0.85rem; }
#outline p, #attachments p { margin: 0.15rem 0; }
#view { overflow-wrap: anywhere; }
#view pre { overflow: auto; padding: 0.6rem; border: 1px solid var(--edge); border-radius: 4px; }
#view img { max-width: 100%; height: auto; }
#view table { border-collapse: collapse; }
#view th, #view td { border: 1px solid var(--edge); padding: 0.25rem 0.5rem; }
#view blockquote { margin-left: 0; padding-left: 1rem; border-left: 3px solid var(--accent); }
#branch pre { white-space: pre-wrap; border: 1px solid var(--edge); padding: 0.5rem; }
a:focus, button:focus, input:focus { outline: 2px solid var(--accent); }
@media (max-width: 52rem) { #layout { flex-direction: column; } #sidebar { position: static; max-width: none; flex-basis: auto; width: 100%; max-height: 40vh; } }
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto; } }
@media print {
  #banner, #sidebar, #controls, #outline, #load-status { display: none; }
  #layout { display: block; }
  #main { max-width: none; padding: 0; }
}
`;
