import {
  Uint8ArrayReader,
} from "@zip.js/zip.js/lib/zip-core-custom.js";
import type { FileEntry } from "@zip.js/zip.js";
import {
  ZipReader,
} from "@zip.js/zip.js/lib/zip-core-reader.js";
import {
  DOMParser,
  XMLSerializer,
} from "@xmldom/xmldom";
import { parseAsync, renderDocument } from "docx-preview";
import mammoth from "mammoth";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type {
  NormalizedAssetReference,
  NormalizedCitationReference,
  NormalizedContentBlock,
  NormalizedConversation,
  NormalizedJsonObject,
  NormalizedMessage,
  NormalizedMessageRole,
} from "../domain/normalized-content.js";

export const DOCX_PACKAGE_VERIFIER_VERSION = "t040-1" as const;

export const DOCX_VERIFIER_PACKAGES = Object.freeze([
  Object.freeze({
    name: "@zip.js/zip.js",
    version: "2.23.0",
    license: "BSD-3-Clause",
    role: "package-and-relationship-inspection",
  }),
  Object.freeze({
    name: "mammoth",
    version: "1.13.0",
    license: "BSD-2-Clause",
    role: "semantic-text-and-tables",
  }),
  Object.freeze({
    name: "docx-preview",
    version: "0.4.1",
    license: "Apache-2.0",
    role: "word-compatible-readback",
  }),
  Object.freeze({
    name: "@xmldom/xmldom",
    version: "0.8.15",
    license: "MIT",
    role: "docx-preview-host-when-DOMParser-is-absent",
  }),
]);

import {
  expectReadingCopy,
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

const SEMANTIC_PARSER = "mammoth" as const;
const READER = "docx-preview" as const;
const OFFICE_DOCUMENT_REL =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument";
const MAIN_CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const AUXILIARY_NOTE =
  "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.";
const IMAGE_FALLBACK =
  "Image bytes are not embedded. The normalized model stores an attachment reference, not image bytes.";
// Round 9: an image whose stored bytes are embedded is followed by a link
// to the stored file instead of the "not embedded" fallback note.
const EMBEDDED_IMAGE_MARKER = "Stored file: Attachments/";
// REQ-OUT-027: the reading copy links a stored file with a short "open file" link.
const READING_FILE_LINK = "· open file";
const UNRESOLVED_CITATION = "No destination was invented";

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

const REQUIRED_PARTS = [
  "[Content_Types].xml",
  "_rels/.rels",
  "word/document.xml",
  "word/_rels/document.xml.rels",
  "word/styles.xml",
] as const;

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

const MAX_VERIFIER_XML_ENTRY_BYTES = 16 * 1024 * 1024;
const MAX_VERIFIER_XML_AGGREGATE_BYTES = 64 * 1024 * 1024;

/** Output Set v2: Conversation.docx is the only DOCX output. */
const PROFILES = ["standard"] as const;

/** "full-fidelity" is accepted for legacy callers and ignored: that DOCX is retired. */
export type DocxPackageProfile = "standard" | "full-fidelity";

export type DocxPackageDisposition = "pass" | "warn" | "fail";

export interface DocxPackageDocument {
  readonly profile: DocxPackageProfile;
  readonly bytes: Uint8Array;
}

export interface DocxPackageInput {
  readonly conversation: NormalizedConversation;
  readonly title: string | null;
  readonly documents: readonly DocxPackageDocument[];
  /**
   * Optional stored-file evidence: path of each stored attachment relative to
   * the conversation folder, keyed by provider id or source id. When given,
   * the reading-copy attachment card must link to that stored file.
   */
  readonly storedAssetPaths?: ReadonlyMap<string, string>;
}

export interface DocxPackageCheck {
  readonly id: string;
  readonly disposition: DocxPackageDisposition;
  readonly detail: string;
}

export interface DocxPackageResult {
  readonly schemaVersion: 1;
  readonly verifier: "T040";
  readonly verifierVersion: typeof DOCX_PACKAGE_VERIFIER_VERSION;
  readonly independentOfProducer: true;
  readonly producerSuccessIsVerifierSuccess: false;
  readonly usesCoreVisibleTextScan: false;
  readonly semanticParser: typeof SEMANTIC_PARSER;
  readonly reader: typeof READER;
  readonly packages: typeof DOCX_VERIFIER_PACKAGES;
  readonly hostReaders: {
    readonly microsoftWordCompatible: "docx-preview";
    readonly libreOffice: "not-executed";
    readonly googleDocs: "not-executed";
  };
  readonly completionAuthority: false;
  readonly disposition: DocxPackageDisposition;
  readonly passCount: number;
  readonly warnCount: number;
  readonly failCount: number;
  readonly checks: readonly DocxPackageCheck[];
  readonly cleanFidelityAllowed: boolean;
}

interface OpenPackage {
  readonly names: ReadonlySet<string>;
  readonly text: ReadonlyMap<string, string>;
}

interface Relationship {
  readonly id: string;
  readonly type: string;
  readonly target: string;
  readonly external: boolean;
}

interface ExpectedTable {
  readonly rows: readonly (readonly string[])[];
}

interface SemanticView {
  readonly html: string;
  readonly text: string;
  readonly headings: readonly { readonly level: number; readonly text: string }[];
  readonly tables: readonly (readonly (readonly string[])[])[];
  readonly links: readonly { readonly href: string; readonly text: string }[];
}

const HOST_READERS = Object.freeze({
  microsoftWordCompatible: "docx-preview" as const,
  libreOffice: "not-executed" as const,
  googleDocs: "not-executed" as const,
});

export async function verifyDocxPackage(
  input: DocxPackageInput,
): Promise<DocxPackageResult> {
  const checks: DocxPackageCheck[] = [];
  const byProfile = new Map<DocxPackageProfile, DocxPackageDocument>();
  for (const document of input.documents) {
    if (byProfile.has(document.profile)) {
      checks.push(check(
        `document:${document.profile}`,
        "fail",
        `duplicate ${document.profile} docx document`,
      ));
      continue;
    }
    byProfile.set(document.profile, document);
  }
  const selected = selectActiveMessages(input.conversation);
  for (const profile of PROFILES as readonly DocxPackageProfile[]) {
    const document = byProfile.get(profile);
    if (document === undefined) {
      checks.push(check(
        `document:${profile}`,
        "fail",
        `${profile} docx bytes were not supplied`,
      ));
      continue;
    }
    await verifyDocument(profile, input, selected, document.bytes, checks);
  }
  const failCount = checks.filter((item) => item.disposition === "fail").length;
  const warnCount = checks.filter((item) => item.disposition === "warn").length;
  const passCount = checks.filter((item) => item.disposition === "pass").length;
  const disposition: DocxPackageDisposition =
    failCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";
  return Object.freeze({
    schemaVersion: 1 as const,
    verifier: "T040" as const,
    verifierVersion: DOCX_PACKAGE_VERIFIER_VERSION,
    independentOfProducer: true as const,
    producerSuccessIsVerifierSuccess: false as const,
    usesCoreVisibleTextScan: false as const,
    semanticParser: SEMANTIC_PARSER,
    reader: READER,
    packages: DOCX_VERIFIER_PACKAGES,
    hostReaders: HOST_READERS,
    completionAuthority: false as const,
    disposition,
    passCount,
    warnCount,
    failCount,
    checks: Object.freeze(checks),
    cleanFidelityAllowed: disposition === "pass",
  });
}

async function verifyDocument(
  profile: DocxPackageProfile,
  input: DocxPackageInput,
  selected: {
    readonly messages: readonly NormalizedMessage[];
    readonly omittedMessageIds: readonly string[];
  },
  bytes: Uint8Array,
  checks: DocxPackageCheck[],
): Promise<void> {
  let opened: OpenPackage | null;
  try {
    opened = await openPackage(bytes);
  } catch (error) {
    if (error instanceof VerifierXmlByteLimitError) {
      checks.push(check(
        `package:${profile}`,
        "fail",
        error.message,
      ));
      return;
    }
    throw error;
  }
  if (opened === null) {
    checks.push(check(
      `package:${profile}`,
      "fail",
      "DOCX bytes are not a readable OPC/ZIP package",
    ));
    return;
  }
  const packageProblems = packageProblemsFor(opened);
  pushGroup(
    checks,
    `package:${profile}`,
    packageProblems,
    "OPC package opened through zip.js and required WordprocessingML parts exist",
  );
  const relationshipProblems = relationshipProblemsFor(opened);
  pushGroup(
    checks,
    `relationships:${profile}`,
    relationshipProblems,
    "package relationships resolve and the office document part is word/document.xml",
  );
  const documentXml = opened.text.get("word/document.xml") ?? "";
  const portabilityProblems: string[] = [];
  if (/altChunk/i.test(documentXml)) {
    portabilityProblems.push("altChunk is not an acceptable canonical DOCX body");
  }
  if (!documentXml.includes("<w:sectPr") || !documentXml.includes("<w:document")) {
    portabilityProblems.push("document part is missing wordprocessingml body or section properties");
  }
  pushGroup(
    checks,
    `portability:${profile}`,
    portabilityProblems,
    "direct wordprocessingml body is present and altChunk is absent",
  );
  if (packageProblems.length > 0 || relationshipProblems.length > 0) {
    checks.push(check(
      `semantic:${profile}`,
      "fail",
      "semantic readback was not accepted because the package or relationships failed",
    ));
    checks.push(check(
      `reader:${profile}`,
      "fail",
      "docx-preview was not accepted because the package or relationships failed",
    ));
    return;
  }

  let semantic: SemanticView;
  try {
    semantic = await readMammoth(bytes);
  } catch (error) {
    checks.push(check(
      `semantic:${profile}`,
      "fail",
      error instanceof Error ? error.message : "mammoth semantic parse failed",
    ));
    semantic = {
      html: "",
      text: "",
      headings: [],
      tables: [],
      links: [],
    };
  }
  if (semantic.html.length > 0) {
    checks.push(check(
      `semantic:${profile}`,
      "pass",
      "mammoth extracted semantic HTML without using the DOCX generator",
    ));
  }
  if (profile === "standard") {
    compareReadingSemantic(input, selected, semantic, documentXml,
      opened.text.get("word/_rels/document.xml.rels") ?? "", checks);
  } else {
    compareSemantic(profile, input, selected, semantic, checks);
  }

  let readerText = "";
  try {
    readerText = await readPreview(bytes, profile === "standard" && /<w:vertAlign\b[^>]*w:val="superscript"/.test(documentXml));
    checks.push(check(
      `reader:${profile}`,
      "pass",
      "docx-preview parsed and rendered the package on the Word-compatible path",
    ));
  } catch (error) {
    checks.push(check(
      `reader:${profile}`,
      "fail",
      error instanceof Error ? error.message : "docx-preview readback failed",
    ));
  }
  if (readerText.length > 0) {
    const readerProblems = readerProblemsFor(profile, input, selected, readerText);
    pushGroup(
      checks,
      `reader-content:${profile}`,
      readerProblems,
      "docx-preview readback contains the required message, table, and code evidence",
    );
  }
  checks.push(check(
    `compatibility:${profile}`,
    checks.some((item) =>
      item.id === `reader:${profile}` && item.disposition === "fail",
    )
      ? "fail"
      : "pass",
    "Microsoft Word-compatible readback uses docx-preview. LibreOffice and Google Docs import were not executed because this local verifier does not shell out or upload.",
  ));
}

function packageProblemsFor(opened: OpenPackage): string[] {
  const problems: string[] = [];
  for (const part of REQUIRED_PARTS) {
    if (!opened.names.has(part)) {
      problems.push(`missing part ${part}`);
    }
  }
  const contentTypes = opened.text.get("[Content_Types].xml") ?? "";
  if (!contentTypes.includes(MAIN_CONTENT_TYPE)) {
    problems.push("content types do not declare the wordprocessingml main document");
  }
  return problems;
}

function relationshipProblemsFor(opened: OpenPackage): string[] {
  const problems: string[] = [];
  const rootRels = opened.text.get("_rels/.rels");
  if (rootRels === undefined) {
    problems.push("root relationships part is missing");
    return problems;
  }
  const root = parseRelationships(rootRels);
  const office = root.filter((item) => item.type === OFFICE_DOCUMENT_REL);
  if (office.length !== 1) {
    problems.push("package must have one office document relationship");
  }
  for (const item of office) {
    const resolved = resolveTarget("", item.target);
    if (
      resolved === null ||
      resolved !== "word/document.xml" ||
      !opened.names.has(resolved)
    ) {
      problems.push("office document relationship does not resolve safely to word/document.xml");
    }
  }
  const documentRels = opened.text.get("word/_rels/document.xml.rels");
  if (documentRels === undefined) {
    problems.push("document relationships part is missing");
    return problems;
  }
  for (const item of parseRelationships(documentRels)) {
    if (item.external || /^[a-z]+:/i.test(item.target)) {
      continue;
    }
    const resolved = resolveTarget("word/document.xml", item.target);
    if (resolved === null) {
      problems.push(
        `relationship ${item.id} target ${item.target} traverses above the package root`,
      );
      continue;
    }
    if (!opened.names.has(resolved)) {
      problems.push(`relationship ${item.id} target ${item.target} is missing`);
    }
  }
  return problems;
}

function packagePartName(filename: string): string | null {
  if (
    filename.length === 0 ||
    filename.includes("\\") ||
    filename.includes("\u0000") ||
    filename.startsWith("/") ||
    /^[A-Za-z]:/.test(filename)
  ) {
    return null;
  }
  const segments = filename.split("/");
  if (
    segments.some(
      (segment) =>
        segment.length === 0 ||
        segment === "." ||
        segment === "..",
    )
  ) {
    return null;
  }
  return segments.join("/");
}

class VerifierXmlByteLimitError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "VerifierXmlByteLimitError";
  }
}

function verifierByteLimitDetail(error: unknown): string | null {
  if (error instanceof VerifierXmlByteLimitError) {
    return error.message;
  }
  if (error instanceof Error) {
    if (error.message.includes("exceeded verifier byte limit")) {
      return error.message;
    }
    if (error.cause !== undefined) {
      return verifierByteLimitDetail(error.cause);
    }
  }
  return null;
}

async function readBoundedEntryText(
  entry: FileEntry,
  maxBytes: number,
  limitDetail: string,
): Promise<{ readonly text: string; readonly byteLength: number }> {
  if (
    typeof entry.uncompressedSize === "number" &&
    entry.uncompressedSize > maxBytes
  ) {
    throw new VerifierXmlByteLimitError(limitDetail);
  }

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      const copy = new Uint8Array(chunk);
      byteLength += copy.byteLength;
      if (byteLength > maxBytes) {
        throw new VerifierXmlByteLimitError(limitDetail);
      }
      chunks.push(copy);
    },
  });

  await entry.getData(sink, {
    strictness: "strict",
    checkAmbiguity: true,
    checkOverlappingEntry: true,
  });

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return Object.freeze({
    text: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    byteLength,
  });
}

async function openPackage(bytes: Uint8Array): Promise<OpenPackage | null> {
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return null;
  }

  const reader = new ZipReader(
    new Uint8ArrayReader(copyUint8(bytes)),
    {
      strictness: "strict",
      checkAmbiguity: true,
      filenameValidation: "strict",
    },
  );

  try {
    const entries = await reader.getEntries({
      checkAmbiguity: true,
      filenameValidation: "strict",
    });
    const names = new Set<string>();
    const text = new Map<string, string>();
    let aggregateXmlBytes = 0;

    for (const entry of entries) {
      if (entry.directory === true) {
        continue;
      }
      const name = packagePartName(entry.filename);
      if (name === null || names.has(name) || entry.encrypted === true) {
        return null;
      }
      names.add(name);

      if (name.endsWith(".xml") || name.endsWith(".rels")) {
        const remaining =
          MAX_VERIFIER_XML_AGGREGATE_BYTES - aggregateXmlBytes;
        if (remaining <= 0) {
          throw new VerifierXmlByteLimitError("XML+rels exceeded verifier byte limit");
        }
        const cap = Math.min(MAX_VERIFIER_XML_ENTRY_BYTES, remaining);
        const value = await readBoundedEntryText(
          entry,
          cap,
          cap < MAX_VERIFIER_XML_ENTRY_BYTES
            ? "XML+rels exceeded verifier byte limit"
            : `${name} exceeded verifier byte limit`,
        );
        aggregateXmlBytes += value.byteLength;
        text.set(name, value.text);
      }
    }

    if (names.size === 0) {
      return null;
    }
    return { names, text };
  } catch (error) {
    const detail = verifierByteLimitDetail(error);
    if (detail !== null) {
      throw error instanceof VerifierXmlByteLimitError
        ? error
        : new VerifierXmlByteLimitError(detail);
    }
    return null;
  } finally {
    await reader.close().catch(() => undefined);
  }
}

function parseRelationships(xml: string): Relationship[] {
  const found: Relationship[] = [];
  const pattern = /<Relationship\b([^>]*)\/>/g;
  for (const match of xml.matchAll(pattern)) {
    const body = match[1] ?? "";
    const type = attribute(body, "Type");
    const target = attribute(body, "Target");
    const id = attribute(body, "Id");
    if (type === null || target === null || id === null) {
      continue;
    }
    found.push({
      id,
      type,
      target: decodeXml(target),
      external: attribute(body, "TargetMode") === "External",
    });
  }
  return found;
}

function attribute(body: string, name: string): string | null {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(body);
  return match?.[1] ?? null;
}

function resolveTarget(
  partName: string,
  target: string,
): string | null {
  if (target.includes("\\") || target.includes("\u0000")) {
    return null;
  }
  if (target.startsWith("/")) {
    const absolute = target.slice(1);
    return packagePartName(absolute);
  }
  const slash = partName.lastIndexOf("/");
  const base = slash === -1 ? "" : partName.slice(0, slash + 1);
  const stack: string[] = [];
  for (const part of `${base}${target}`.split("/")) {
    if (part.length === 0 || part === ".") {
      continue;
    }
    if (part === "..") {
      if (stack.length === 0) {
        return null;
      }
      stack.pop();
      continue;
    }
    stack.push(part);
  }
  const resolved = stack.join("/");
  return packagePartName(resolved);
}

function mammothInput(
  bytes: Uint8Array,
): Parameters<
  typeof mammoth.convertToHtml
>[0] {
  const copy =
    copyUint8(bytes);
  const bufferConstructor =
    (
      globalThis as typeof globalThis & {
        Buffer?: {
          from(
            value: Uint8Array,
          ): unknown;
        };
      }
    ).Buffer;

  if (
    bufferConstructor !==
    undefined
  ) {
    return {
      buffer:
        bufferConstructor.from(
          copy,
        ),
    } as Parameters<
      typeof mammoth.convertToHtml
    >[0];
  }

  const arrayBuffer =
    copy.buffer.slice(
      copy.byteOffset,
      copy.byteOffset +
        copy.byteLength,
    ) as ArrayBuffer;
  return {
    arrayBuffer,
  } as Parameters<
    typeof mammoth.convertToHtml
  >[0];
}

async function readMammoth(bytes: Uint8Array): Promise<SemanticView> {
  const htmlResult =
    await mammoth.convertToHtml(
      mammothInput(bytes),
    );
  const textResult =
    await mammoth.extractRawText(
      mammothInput(bytes),
    );
  const html = htmlResult.value;
  return {
    html,
    text: textResult.value,
    headings: htmlHeadings(html),
    tables: htmlTables(html),
    links: htmlLinks(html),
  };
}

function compareSemantic(
  profile: DocxPackageProfile,
  input: DocxPackageInput,
  selected: {
    readonly messages: readonly NormalizedMessage[];
    readonly omittedMessageIds: readonly string[];
  },
  semantic: SemanticView,
  checks: DocxPackageCheck[],
): void {
  const included = selected.messages.map((message) => ({
    message,
    blocks: message.content.filter((block) => includedInProfile(block.kind, profile)),
  }));
  pushGroup(
    checks,
    `identity:${profile}`,
    identityProblems(profile, input, semantic),
    "title, conversation id, and profile marker match normalized evidence",
  );
  pushGroup(
    checks,
    `messages:${profile}`,
    profile === "standard" ? readingMessageProblems(included, semantic) : messageProblems(selected.messages, semantic),
    "message count, order, roles, and ids match",
  );
  pushGroup(
    checks,
    `prompts:${profile}`,
    profile === "standard" ? [] : promptProblems(selected.messages, semantic.text),
    "prompt index keeps verbatim user text",
  );
  pushGroup(
    checks,
    `text:${profile}`,
    textProblems(included, semantic.text),
    "ordinary message text survives independent semantic extraction",
  );
  pushGroup(
    checks,
    `tables:${profile}`,
    tableProblems(included, semantic.tables),
    "mammoth tables match normalized table cells",
  );
  pushGroup(
    checks,
    `code:${profile}`,
    codeProblems(included, semantic.text),
    "code text survives mammoth extraction",
  );
  pushGroup(
    checks,
    `links:${profile}`,
    linkProblems(included, semantic),
    "citation links match and unresolved citations are not invented",
  );
  pushGroup(
    checks,
    `assets:${profile}`,
    assetProblems(profile, included, semantic.text),
    "assets, image fallback, and artifacts are represented",
  );
  pushGroup(
    checks,
    `auxiliary:${profile}`,
    auxiliaryProblems(profile, selected.messages, semantic.text, input.conversation),
    "standard and full-fidelity coverage match the normalized blocks",
  );
  pushGroup(
    checks,
    `coverage:${profile}`,
    profile === "standard"
      ? readingCoverageProblems(selected, included, semantic)
      : coverageProblems(selected, semantic.text),
    profile === "standard"
      ? "opening, middle, and trailing reading labels are present and off-path ids are absent"
      : "opening, middle, and trailing message ids are present and off-path ids are absent",
  );
}

/**
 * Output Set v2 reading copy (spec 05 section 43.7, REQ-OUT-029/032/036),
 * judged against expectations derived independently of the renderer.
 */
function readingIncluded(
  messages: readonly NormalizedMessage[],
): {
  readonly turnCount: number;
  readonly included: { message: NormalizedMessage; blocks: NormalizedContentBlock[]; turnNumber: number | null }[];
} {
  const expected = expectReadingCopy(messages);
  return {
    turnCount: expected.turnCount,
    included: expected.entries
      .filter((entry) => entry.visible)
      .map((entry) => ({
        message: entry.message,
        turnNumber: entry.turnNumber,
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
      })),
  };
}

const WORD_PARAGRAPH = /<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g;
const WORD_RUN = /<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g;

function docxCitationReadback(xml: string, relationships: string): {
  events: ReadingCitationEvent[];
  paragraphs: { withMarkers: string; withoutMarkers: string }[];
  proseXml: string;
} {
  const targets = new Map(parseRelationships(relationships).filter((rel) =>
    rel.external && rel.type.endsWith("/hyperlink")).map((rel) => [rel.id, rel.target]));
  const events: ReadingCitationEvent[] = [];
  const paragraphs: { withMarkers: string; withoutMarkers: string }[] = [];
  const textOf = (part: string) => decodeXml(
    [...part.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((run) => run[1] ?? "").join(""),
  );
  const source = (paragraph: string): { number: number; url: string; label: string } | null => {
    const number = /^(\d+)\. /.exec(textOf(paragraph));
    const link = /<w:hyperlink\b([^>]*)>/.exec(paragraph);
    return number === null || link === null ? null : {
      number: Number(number[1]),
      url: targets.get(attribute(link[1]!, "r:id") ?? "") ?? "",
      label: textOf(paragraph).slice(number[0].length),
    };
  };
  const nodes = xml.match(WORD_PARAGRAPH) ?? [];
  for (let index = 0; index < nodes.length; index += 1) {
    const paragraph = nodes[index]!;
    const visible = textOf(paragraph);
    const turn = /^[—–-]\s*TURN (\d+)\s*[—–-]$/u.exec(visible);
    if (turn !== null) {
      events.push({ kind: "turn", number: Number(turn[1]) });
      continue;
    }
    const firstRow = visible === "Sources" ? source(nodes[index + 1] ?? "") : null;
    if (firstRow !== null) {
      const urls: string[] = [];
      const labels: string[] = [];
      for (let row: ReturnType<typeof source> = firstRow; row !== null; row = source(nodes[index + 1] ?? "")) {
        if (row.number !== firstRow.number + urls.length) {
          break;
        }
        urls.push(row.url);
        labels.push(row.label);
        index += 1;
      }
      events.push({ kind: "sources", start: firstRow.number, urls, labels });
      continue;
    }
    let text = "";
    const markers: { offset: number; number: string }[] = [];
    for (const match of paragraph.matchAll(WORD_RUN)) {
      const run = match[0];
      const value = textOf(run);
      if (/<w:vertAlign\b[^>]*w:val="superscript"/.test(run) && /^\d+(?:,\d+)*$/.test(value)) {
        markers.push({ offset: text.length, number: value });
      } else {
        text += value;
      }
    }
    if (markers.length > 0) {
      paragraphs.push({ withMarkers: visible, withoutMarkers: text });
    }
    for (const marker of markers) {
      events.push({ kind: "marker", number: marker.number, urls: [],
        position: citationPosition(text.slice(0, marker.offset), text.slice(marker.offset)) });
    }
  }
  const proseXml = paragraphs.length === 0 ? xml : xml.replace(WORD_RUN, (run) =>
    /<w:vertAlign\b[^>]*w:val="superscript"/.test(run) && /^\d+(?:,\d+)*$/.test(textOf(run)) ? "" : run);
  return { events, paragraphs, proseXml };
}

function compareReadingSemantic(
  input: DocxPackageInput,
  selected: {
    readonly messages: readonly NormalizedMessage[];
    readonly omittedMessageIds: readonly string[];
  },
  semantic: SemanticView,
  documentXml: string,
  relationshipsXml: string,
  checks: DocxPackageCheck[],
): void {
  const { turnCount, included } = readingIncluded(selected.messages);
  const readback = docxCitationReadback(documentXml, relationshipsXml);
  pushGroup(checks, "citations:standard",
    citationEventProblems(readingCitationEvents(expectReadingCopy(selected.messages).entries, "docx"), readback.events),
    "superscript citation positions, numbers, and message source relationships match");
  const htmlWithoutMarkers = semantic.html.replace(/<sup>\d+(?:,\d+)*<\/sup>/g, "");
  let prose = semantic.text;
  let from = 0;
  for (const { withMarkers, withoutMarkers } of readback.paragraphs) {
    const at = prose.indexOf(withMarkers, from);
    if (at >= 0) {
      prose = prose.slice(0, at) + withoutMarkers + prose.slice(at + withMarkers.length);
      from = at + withoutMarkers.length;
    }
  }
  const identity: string[] = [];
  const expectedTitle = (input.title === null ? input.conversation.conversationId : input.title).replace(/\s+/g, " ").trim();
  const heading = semantic.headings.find((item) => item.level === 1);
  if (heading === undefined || heading.text !== expectedTitle) {
    identity.push("title heading does not match source title");
  }
  const turnPhrase = `${String(turnCount)} ${turnCount === 1 ? "turn" : "turns"}`;
  if (!semantic.text.includes(turnPhrase)) {
    identity.push(`header line does not state "${turnPhrase}"`);
  }
  pushGroup(checks, "identity:standard", identity, "title and header line match");

  const bookmarks = [...documentXml.matchAll(/<w:bookmarkStart\b[^>]*w:name="turn-(\d+)"/g)].map((match) => Number(match[1]));
  const expectedTurns = Array.from({ length: turnCount }, (_, index) => index + 1);
  pushGroup(
    checks,
    "messages:standard",
    bookmarks.join(",") === expectedTurns.join(",")
      ? []
      : [`turn bookmarks ${JSON.stringify(bookmarks)} do not match ${JSON.stringify(expectedTurns)}`],
    "every visible turn is present in order",
  );
  pushGroup(checks, "prompts:standard", [], "reading copy carries no Prompt Index");
  pushGroup(checks, "text:standard", textProblems(included, prose), "prompt and reply text survives independent semantic extraction");
  pushGroup(
    checks,
    "turn-content:standard",
    turnContentProblems(included, documentParagraphTexts(readback.proseXml)),
    "every visible prompt and reply sits in its own turn",
  );
  pushGroup(checks, "tables:standard", tableProblems(included, htmlTables(htmlWithoutMarkers)), "mammoth tables match normalized table cells");
  pushGroup(checks, "code:standard", codeProblems(included, semantic.text), "code text survives mammoth extraction");
  pushGroup(checks, "links:standard", linkProblems(included, semantic, true), "source links match");

  const assets: string[] = [];
  // Every image is shown either as an embedded picture (a drawing) or, when
  // its bytes are not stored or not decodable, as a file line "Image   <name>"
  // (spec 05 43.7). A name is not guaranteed: a generated image can arrive
  // without one and then the line shows its stored leaf or the bare label. So
  // the pictures and fallback lines are counted from the package and matched
  // one-to-one with the normalized image blocks.
  const attachmentCards: NormalizedAssetReference[] = [];
  let drawingsLeft = (documentXml.match(/<w:drawing\b/g) ?? []).length;
  const fallbackLines = documentParagraphTexts(documentXml).filter((text) => IMAGE_FALLBACK_LINE.test(text));
  const imageNames: (string | null)[] = [];
  for (const item of included) {
    for (const block of item.blocks) {
      if (block.kind === "image") {
        imageNames.push(block.asset.originalName);
      } else if (block.kind === "file-attachment") {
        if (block.asset.originalName !== null && !semantic.text.includes(block.asset.originalName)) {
          assets.push(`attachment name ${block.asset.originalName} is missing`);
        } else if (block.asset.originalName !== null) {
          attachmentCards.push(block.asset);
        }
      } else if (block.kind === "deep-research" && block.title !== null && !semantic.text.includes(block.title)) {
        assets.push("deep research title is missing");
      }
    }
  }
  assets.push(...attachmentCardProblems(attachmentCards, documentParagraphTexts(documentXml), semantic.links, input.storedAssetPaths));
  // Named images first: the name on a fallback line, else the name anywhere in
  // the text, else a picture. Then nameless ones: a picture or a fallback line
  // each, never the same one twice.
  const lines = [...fallbackLines];
  let unmatched = 0;
  for (const name of imageNames.filter((value): value is string => value !== null)) {
    const at = lines.findIndex((line) => line.includes(name));
    if (at >= 0) {
      lines.splice(at, 1);
    } else if (semantic.text.includes(name)) {
      continue;
    } else if (drawingsLeft > 0) {
      drawingsLeft -= 1;
    } else {
      assets.push(`image name ${name} is missing and the image is not embedded`);
    }
  }
  for (const name of imageNames) {
    if (name !== null) {
      continue;
    }
    if (drawingsLeft > 0) {
      drawingsLeft -= 1;
    } else if (lines.length > 0) {
      lines.pop();
    } else {
      unmatched += 1;
    }
  }
  if (unmatched > 0) {
    assets.push(`${String(unmatched)} unnamed image(s) are neither embedded nor shown as an image line`);
  }
  pushGroup(checks, "assets:standard", assets, "attachments, images and reports are represented");

  const noise = READING_NOISE_PATTERNS.filter((entry) => {
    if (entry.label !== "provider citation marker") {
      return entry.pattern.test(semantic.text);
    }
    return [...documentXml.matchAll(WORD_RUN)].some(([run]) =>
      !/<w:rFonts\b[^>]*w:ascii="Consolas"/.test(run) && entry.pattern.test(run));
  }).map((entry) => entry.label);
  for (const message of selected.messages) {
    if (message.messageId.length >= 8 && containsIdToken(semantic.text, message.messageId)) {
      noise.push(`message identifier ${message.messageId}`);
    }
  }
  for (const id of selected.omittedMessageIds) {
    if (containsIdToken(semantic.text, id)) {
      noise.push(`off-path message id ${id}`);
    }
  }
  // N1 (spec 05 43.5): hidden-by-default activity (tool names, execution
  // output, reasoning, unknown payloads, non-message objects) must not appear.
  // This per-token leak check had been dropped when the reading-copy flow was
  // introduced; without it a leaked tool name or execution output passed.
  noise.push(
    ...auxiliaryProblems(
      "standard",
      selected.messages,
      semantic.text,
      input.conversation,
      documentParagraphTexts(documentXml),
      input.title ?? "",
    ),
  );
  pushGroup(checks, "auxiliary:standard", noise, "no catalogued noise in the reading copy");

  // Native equations (REQ-OUT-029): a formula that could not be converted is
  // shown as its LaTeX source; that is reported, not hidden.
  let formulas = 0;
  for (const item of included) {
    if (item.message.role.role === "user") {
      continue;
    }
    for (const block of item.blocks) {
      if (block.kind === "text") {
        formulas += maskSourceMath(block.text).maths.length;
      }
    }
  }
  const equations = (documentXml.match(/<m:oMath>/g) ?? []).length;
  checks.push(check(
    "equations:standard",
    equations >= formulas ? "pass" : "warn",
    equations >= formulas
      ? `every formula is a native equation (${String(formulas)})`
      : `${String(formulas - equations)} of ${String(formulas)} formula(s) are shown as LaTeX source`,
  ));

  const coverage: string[] = [];
  // A reading copy with no visible user prompt has no turns (turnCount 0):
  // there is no representative turn to require, and the bookmark list was
  // already compared with the expected (empty) list above.
  const picks = new Set(
    turnCount === 0 ? [] : [1, turnCount, Math.ceil(turnCount / 2)].filter((turn) => turn > 0),
  );
  for (const turn of picks) {
    if (!bookmarks.includes(turn)) {
      coverage.push(`representative turn ${String(turn)} is missing`);
    }
  }
  pushGroup(checks, "coverage:standard", coverage, "opening, middle, and trailing turns are present");
}

/**
 * Spec 05 43.7: a file is one line, a grey "Attachment" label, the original
 * name and "TYPE · size". The name alone is not enough: a wrong type label or
 * a wrong readable size misdescribes the file, so the whole line is checked
 * against facts derived from the normalized asset. Cards are matched to
 * paragraphs one-to-one by name.
 */
function attachmentCardProblems(
  assets: readonly NormalizedAssetReference[],
  paragraphs: readonly string[],
  links: readonly { readonly href: string; readonly text: string }[],
  storedPaths: ReadonlyMap<string, string> | undefined,
): string[] {
  const problems: string[] = [];
  // A prompt's file is labelled "Attachment", a reply's file "File" (spec 05 43.7).
  const lines = paragraphs
    .filter((text) => /^(?:Attachment|File) {3}/u.test(text))
    .map((text) => text.replace(/^(?:Attachment|File) {3}/u, ""));
  const used = new Set<number>();
  for (const asset of assets) {
    const name = asset.originalName ?? "";
    const facts = attachmentCardFacts(asset);
    let matched = false;
    let seen: string | null = null;
    for (const [index, line] of lines.entries()) {
      if (used.has(index) || !line.startsWith(name)) {
        continue;
      }
      const rest = line.slice(name.length);
      if (rest !== "" && !rest.startsWith("   ")) {
        continue;
      }
      seen = rest.trim();
      if (cardDetailsAllowed(seen, facts)) {
        matched = true;
        used.add(index);
        break;
      }
    }
    if (!matched) {
      problems.push(
        seen === null
          ? `attachment card for ${name} is missing`
          : `attachment card for ${name} shows "${seen}" but the file is ${JSON.stringify(facts.options)}`,
      );
      continue;
    }
    const stored = storedPaths === undefined ? undefined : [asset.providerId, asset.sourceId]
      .map((key) => (key === null ? undefined : storedPaths.get(key)))
      .find((value) => value !== undefined);
    if (stored !== undefined) {
      const destination = stored.split("/").map((segment) => encodeURIComponent(segment)).join("/");
      if (!links.some((link) => link.href === destination && link.text.includes(name))) {
        problems.push(`attachment ${name} does not link to its stored file ${destination}`);
      }
    }
  }
  return problems;
}

/** A reading-copy image line: the "Image" label, three spaces, then the stored name or the bare label. */
const IMAGE_FALLBACK_LINE = /^Image {3}\S/u;

/** Visible text of each paragraph (Word runs joined), parsed from the part's XML. */
function documentParagraphTexts(xml: string): string[] {
  return (xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? []).map((paragraph) =>
    decodeXml(
      [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((run) => run[1] ?? "").join(""),
    ),
  );
}

function identityProblems(
  profile: DocxPackageProfile,
  input: DocxPackageInput,
  semantic: SemanticView,
): string[] {
  const problems: string[] = [];
  const expectedTitle = input.title === null
    ? input.conversation.conversationId
    : input.title.replaceAll("\r", " ").replaceAll("\n", " ");
  const heading = semantic.headings.find((item) => item.level === 1);
  if (heading === undefined || heading.text !== expectedTitle) {
    problems.push("title heading does not match source title");
  }
  if (profile === "full-fidelity" && !semantic.text.includes(input.conversation.conversationId)) {
    problems.push("conversation id is missing");
  }
  if (profile === "full-fidelity" && !semantic.text.includes(`DOCX profile: ${profile}`)) {
    problems.push("docx profile marker does not match the document profile");
  }
  return problems;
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
function readingMessageProblems(
  included: readonly { readonly message: NormalizedMessage; readonly blocks: readonly NormalizedContentBlock[] }[],
  semantic: SemanticView,
): string[] {
  const labels = semantic.headings
    .map((item) => item.text)
    .filter((text) => READING_LABEL.test(text));
  return labels.join("\n") === expectedReadingLabels(included).join("\n")
    ? []
    : ["reading-copy speaker labels do not match visible normalized messages in order"];
}
function messageProblems(
  messages: readonly NormalizedMessage[],
  semantic: SemanticView,
): string[] {
  const problems: string[] = [];
  const headings = semantic.headings
    .map((item) => item.text)
    .filter((text) => /^Message \d+$/.test(text));
  const expected = messages.map((_, index) => `Message ${String(index + 1)}`);
  if (headings.join("\n") !== expected.join("\n")) {
    problems.push("message headings do not match normalized message count and order");
  }
  const roles = [...semantic.text.matchAll(/Role: (?:User|Assistant|System|Tool|Other)/g)]
    .map((match) => match[0]);
  const expectedRoles = messages.map((message) => `Role: ${ROLE_LABELS[message.role.role]}`);
  if (roles.join("\n") !== expectedRoles.join("\n")) {
    problems.push("role sequence does not match normalized messages");
  }
  for (const message of messages) {
    if (!containsIdToken(semantic.text, message.messageId)) {
      problems.push(`message id ${message.messageId} is missing`);
    }
  }
  return problems;
}

function promptProblems(
  messages: readonly NormalizedMessage[],
  text: string,
): string[] {
  const problems: string[] = [];
  const compactText = compact(text);
  messages.forEach((message, index) => {
    if (message.role.role !== "user") {
      return;
    }
    const number = index + 1;
    if (!text.includes(`Prompt for message ${String(number)}`)) {
      problems.push(`prompt heading ${String(number)} is missing`);
    }
    for (const block of message.content) {
      if (block.kind !== "text") {
        continue;
      }
      if (!compactText.includes(compact(block.text))) {
        problems.push(`prompt ${String(number)} verbatim text is missing or truncated`);
      }
    }
  });
  return problems;
}

function textProblems(
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  text: string,
): string[] {
  const problems: string[] = [];
  const compactText = compact(text);
  for (const item of included) {
    for (const block of item.blocks) {
      if (block.kind !== "text") {
        continue;
      }
      const markdown = isMarkdownEntry(item);
      const tokens = markdown
        ? markdownVisibleTokens(block.text)
        : ordinaryTextTokens(block.text);
      const lettersText = markdown ? lettersOnly(text) : "";
      for (const token of tokens) {
        const expected = markdown ? lettersOnly(token) : compact(token);
        const haystack = markdown ? lettersText : compactText;
        if (expected.length > 0 && !haystack.includes(expected)) {
          problems.push(`ordinary text is missing: ${token.slice(0, 80)}`);
        }
      }
    }
  }
  return problems;
}

/**
 * Spec 05 43.7 (REQ-OUT-028/036): every visible prompt and reply sits under
 * the turn the reader saw it in. The document is cut at the "TURN N" markers
 * and each turn's own text is searched, so text that is dropped, truncated or
 * moved into another turn fails even though the document as a whole still
 * contains it.
 */
function turnContentProblems(
  included: readonly {
    readonly message: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
    readonly turnNumber: number | null;
  }[],
  paragraphs: readonly string[],
): string[] {
  const buckets = new Map<number | null, string[]>();
  let current: number | null = null;
  for (const paragraph of paragraphs) {
    const marker = /^[—–-]\s*TURN (\d+)\s*[—–-]$/u.exec(paragraph.trim());
    if (marker !== null) {
      current = Number(marker[1]);
    }
    const bucket = buckets.get(current);
    if (bucket === undefined) {
      buckets.set(current, [paragraph]);
    } else {
      bucket.push(paragraph);
    }
  }
  const problems: string[] = [];
  for (const item of included) {
    const turn = (buckets.get(item.turnNumber) ?? []).join("\n");
    const compactTurn = compact(turn);
    const lettersTurn = lettersOnly(turn);
    const where = item.turnNumber === null ? "before the first turn" : `in turn ${String(item.turnNumber)}`;
    for (const block of item.blocks) {
      if (block.kind !== "text") {
        continue;
      }
      const markdown = isMarkdownEntry(item);
      for (const token of markdown ? markdownVisibleTokens(block.text) : ordinaryTextTokens(block.text)) {
        const expected = markdown ? lettersOnly(token) : compact(token);
        if (expected.length > 0 && !(markdown ? lettersTurn : compactTurn).includes(expected)) {
          problems.push(`text is not ${where}: ${token.slice(0, 80)}`);
        }
      }
    }
  }
  return problems;
}

function tableProblems(
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  tables: readonly (readonly (readonly string[])[])[],
): string[] {
  const expected = included.flatMap((item) =>
    item.blocks.flatMap((block) =>
      block.kind === "text"
        ? isMarkdownEntry(item)
          ? markdownSourceTables(block.text)
          : []
        : tablesInBlock(block),
    ),
  );
  const unused = tables.map((rows) => ({ rows, used: false }));
  const problems: string[] = [];
  for (const table of expected) {
    const found = unused.find((candidate) =>
      !candidate.used && sameTable(candidate.rows, table.rows),
    );
    if (found === undefined) {
      problems.push("a normalized table is missing from mammoth HTML");
      continue;
    }
    found.used = true;
  }
  return problems;
}

function codeProblems(
  included: readonly {
    readonly message?: NormalizedMessage;
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  text: string,
): string[] {
  const problems: string[] = [];
  const compactText = compact(text);
  for (const item of included) {
    for (const block of item.blocks) {
      const snippets =
        block.kind === "text" && isMarkdownEntry(item)
          ? markdownSourceCodes(block.text)
          : codeSnippets(block);
      for (const snippet of snippets) {
        if (compact(snippet).length === 0) {
          continue;
        }
        if (!compactText.includes(compact(snippet))) {
          problems.push("code text is missing from mammoth text");
        }
      }
    }
  }
  return problems;
}

function linkProblems(
  included: readonly {
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  semantic: SemanticView,
  reading = false,
): string[] {
  const problems: string[] = [];
  const hrefs = new Set(semantic.links.map((link) => link.href));
  for (const item of included) {
    for (const block of item.blocks) {
      for (const reference of citationsInBlock(block)) {
        if (reading && !expectedSourceUrl(reference.url)) {
          continue;
        }
        if (reference.url === null) {
          if (!semantic.text.includes(UNRESOLVED_CITATION)) {
            problems.push("unresolved citation does not keep the explicit no-destination fallback");
          }
          continue;
        }
        if (!hrefs.has(reference.url)) {
          problems.push(`citation url ${reference.url} is missing`);
        }
      }
    }
  }
  return problems;
}

function assetProblems(
  profile: DocxPackageProfile,
  included: readonly {
    readonly blocks: readonly NormalizedContentBlock[];
  }[],
  text: string,
): string[] {
  const problems: string[] = [];
  for (const item of included) {
    for (const block of item.blocks) {
      if (block.kind === "image") {
        if (block.asset.originalName !== null && !text.includes(block.asset.originalName)) {
          problems.push(`image name ${block.asset.originalName} is missing`);
        }
        if (
          !text.includes(IMAGE_FALLBACK) &&
          !text.includes(EMBEDDED_IMAGE_MARKER) &&
          !(profile === "standard" && text.includes(READING_FILE_LINK))
        ) {
          problems.push("image fallback is missing");
        }
      }
      if (block.kind === "file-attachment") {
        if (block.asset.originalName !== null && !text.includes(block.asset.originalName)) {
          problems.push(`attachment name ${block.asset.originalName} is missing`);
        }
        // REQ-OUT-027: hashes are Full Fidelity detail, not reading-copy text.
        if (profile === "full-fidelity" && block.asset.sha256 !== null && !text.includes(block.asset.sha256)) {
          problems.push("attachment hash is missing");
        }
      }
      if (block.kind === "artifact") {
        const token = block.sourceId ?? block.title;
        if (token !== null && !text.includes(token)) {
          problems.push(`artifact ${token} is missing`);
        }
      }
      if (block.kind === "deep-research") {
        if (block.title !== null && !text.includes(block.title)) {
          problems.push("deep research title is missing");
        }
      }
    }
  }
  return problems;
}

function auxiliaryProblems(
  profile: DocxPackageProfile,
  messages: readonly NormalizedMessage[],
  text: string,
  conversation: NormalizedConversation,
  paragraphs: readonly string[] = [],
  title = "",
): string[] {
  const problems: string[] = [];
  const auxiliaryMessages = messages.filter((message) =>
    message.content.some((block) => !includedInProfile(block.kind, "standard")),
  );
  const compactText = compact(text);
  if (profile === "standard") {
    // REQ-OUT-027: the reading copy omits auxiliary content without notices.
    if (auxiliaryMessages.length > 0 && text.includes(AUXILIARY_NOTE)) {
      problems.push("reading copy still carries auxiliary-content notices");
    }
    problems.push(...hiddenTokenLeaks(messages, compactText, paragraphs, title));
    for (const object of conversation.nonMessageObjects) {
      if (object.sourceId !== null && text.includes(object.sourceId)) {
        problems.push(`standard output includes non-message object ${object.sourceId}`);
      }
    }
    return problems;
  }
  for (const token of auxiliaryTokens(messages)) {
    const compactToken = compact(token);
    if (compactToken.length > 0 && !compactText.includes(compactToken)) {
      problems.push(`full fidelity is missing auxiliary token ${token}`);
    }
  }
  for (const object of conversation.nonMessageObjects) {
    const token = object.sourceId ?? object.title;
    if (token !== null && !text.includes(token)) {
      problems.push(`full fidelity is missing non-message object ${token}`);
    }
  }
  return problems;
}

/** The turn marker paragraph that opens the conversation; the title band above it is not content. */
const FIRST_TURN_MARKER = /^[—–-]\s*TURN 1\s*[—–-]$/u;

function wholeWord(token: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escapeIdForRegExp(token)}(?![\\p{L}\\p{N}_])`, "u");
}

/**
 * Spec 05 43.5 N1: hidden-by-default activity must not reach the reading copy.
 * A token of MIN_LEAK_TOKEN_LENGTH compact characters or more is a leak
 * wherever it appears and is not ordinary reading text. A shorter token (a
 * tool named "bio") is a leak only as a whole word inside the turns, and only
 * when no ordinary reading text contains it as a whole word: "biography" in a
 * reply neither hides a stray "bio" paragraph nor makes the reply a false
 * positive.
 */
function hiddenTokenLeaks(
  messages: readonly NormalizedMessage[],
  compactText: string,
  paragraphs: readonly string[],
  title: string,
): string[] {
  const problems: string[] = [];
  const firstTurn = paragraphs.findIndex((paragraph) => FIRST_TURN_MARKER.test(paragraph.trim()));
  const turnParagraphs = (firstTurn < 0 ? paragraphs : paragraphs.slice(firstTurn)).map((paragraph) =>
    paragraph.trim(),
  );
  const ordinary = ordinaryReadingText(messages, title);
  for (const whole of auxiliaryTokens(messages)) {
    // Multi-line output (execution results, reasoning) leaks line by line,
    // so each line is a token of its own as well as the whole text.
    for (const token of new Set([whole, ...whole.split(/\r\n|\r|\n/)].map((item) => item.trim()))) {
      const compactToken = compact(token);
      if (compactToken.length < MIN_SHORT_LEAK_TOKEN_LENGTH || !/\p{L}/u.test(compactToken)) {
        // A bare "1" of execution output occurs in "1 turn"; it proves nothing.
        continue;
      }
      if (compactToken.length >= MIN_LEAK_TOKEN_LENGTH) {
        if (!standardTextContains(messages, token) && compactText.includes(compactToken)) {
          problems.push(`standard output includes auxiliary token ${token}`);
        }
        continue;
      }
      const word = wholeWord(token);
      if (ordinary.some((piece) => word.test(piece))) {
        continue;
      }
      if (turnParagraphs.some((paragraph) => paragraph === token || word.test(paragraph))) {
        problems.push(`standard output includes auxiliary token ${token}`);
      }
    }
  }
  return problems;
}

/** Text, code and names a reader legitimately sees: the whole-word exemption for short tokens. */
function ordinaryReadingText(messages: readonly NormalizedMessage[], title: string): string[] {
  const pieces: string[] = [title];
  for (const message of messages) {
    for (const block of message.content) {
      if (!includedInProfile(block.kind, "standard")) {
        continue;
      }
      if (block.kind === "text") {
        pieces.push(block.text);
      } else if (block.kind === "code") {
        pieces.push(block.code);
      } else if (block.kind === "file-attachment" || block.kind === "image") {
        pieces.push(block.asset.originalName ?? "");
      }
    }
  }
  return pieces;
}

function escapeIdForRegExp(id: string): string {
  return id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// BUG-R8-03: ids must match as whole tokens; "m-u1" must not match inside "m-u1e".
function containsIdToken(text: string, id: string): boolean {
  if (id.length === 0) {
    return false;
  }
  return new RegExp(`(?<![A-Za-z0-9_\\-])${escapeIdForRegExp(id)}(?![A-Za-z0-9_\\-])`, "u").test(text);
}

function coverageProblems(
  selected: {
    readonly messages: readonly NormalizedMessage[];
    readonly omittedMessageIds: readonly string[];
  },
  text: string,
): string[] {
  const problems: string[] = [];
  const ids = selected.messages.map((message) => message.messageId);
  const required = [ids[0], ids[Math.floor((ids.length - 1) / 2)], ids[ids.length - 1]]
    .filter((id): id is string => id !== undefined);
  for (const id of required) {
    if (!containsIdToken(text, id)) {
      problems.push(`representative message id ${id} is missing`);
    }
  }
  const transcriptText = text.replace(
    /Off-path or unlinked messages omitted from this transcript: \d+ \([^)]*\)\. Full content remains in Normalized Conversation\.json and was not truncated\./g,
    "",
  );
  for (const id of selected.omittedMessageIds) {
    if (containsIdToken(transcriptText, id)) {
      problems.push(`off-path message id ${id} is present`);
    }
  }
  return problems;
}

/**
 * REQ-OUT-027: the reading copy carries no message ids, so representative
 * coverage is checked through the "#N" speaker labels of messages that have
 * visible content. Off-path ids must still be absent.
 */
function readingCoverageProblems(
  selected: {
    readonly messages: readonly NormalizedMessage[];
    readonly omittedMessageIds: readonly string[];
  },
  included: readonly { readonly message: NormalizedMessage; readonly blocks: readonly NormalizedContentBlock[] }[],
  semantic: SemanticView,
): string[] {
  const problems: string[] = [];
  const rendered = new Set(
    semantic.headings
      .map((item) => READING_LABEL.exec(item.text)?.[2])
      .filter((value): value is string => value !== undefined),
  );
  const visible = included
    .map((item, index) => ({ item, number: index + 1 }))
    .filter((entry) => entry.item.blocks.some(shownInReadingCopy));
  const required = [
    visible[0],
    visible[Math.floor((visible.length - 1) / 2)],
    visible[visible.length - 1],
  ].filter((entry): entry is { item: (typeof visible)[number]["item"]; number: number } => entry !== undefined);
  for (const entry of required) {
    if (!rendered.has(String(entry.number))) {
      problems.push(`representative message #${String(entry.number)} is missing`);
    }
  }
  for (const id of selected.omittedMessageIds) {
    if (containsIdToken(semantic.text, id)) {
      problems.push(`off-path message id ${id} is present`);
    }
  }
  return problems;
}

function readerProblemsFor(
  profile: DocxPackageProfile,
  input: DocxPackageInput,
  selected: {
    readonly messages: readonly NormalizedMessage[];
  },
  readerText: string,
): string[] {
  const problems: string[] = [];
  const compactReader = compact(readerText);
  const lettersReader = lettersOnly(readerText);
  // REQ-OUT-027: the Standard reading copy carries no conversation id,
  // profile marker or message ids; Full Fidelity still must.
  const reading = profile === "standard";
  if (!reading && !readerText.includes(input.conversation.conversationId)) {
    problems.push("reader text is missing the conversation id");
  }
  if (!reading && !readerText.includes(`DOCX profile: ${profile}`)) {
    problems.push("reader text is missing the profile marker");
  }
  const entries = reading
    ? readingIncluded(selected.messages).included
    : selected.messages.map((message) => ({ message, blocks: [...message.content] }));
  for (const { message, blocks } of entries) {
    if (!reading && !readerText.includes(message.messageId)) {
      problems.push(`reader text is missing message id ${message.messageId}`);
    }
    for (const block of blocks) {
      if (!includedInProfile(block.kind, profile) && !reading) {
        continue;
      }
      if (block.kind === "text") {
        const markdown = message.role.role === "assistant";
        const tokens = markdown
          ? markdownVisibleTokens(block.text)
          : ordinaryTextTokens(block.text);
        for (const token of tokens) {
          const expected = markdown ? lettersOnly(token) : compact(token);
          const haystack = markdown ? lettersReader : compactReader;
          if (expected.length > 0 && !haystack.includes(expected)) {
            problems.push(`reader text is missing ordinary text: ${token.slice(0, 80)}`);
          }
        }
      }
      const markdownTables = block.kind === "text" && message.role.role === "assistant";
      for (const table of markdownTables ? markdownSourceTables(block.text) : tablesInBlock(block)) {
        for (const row of table.rows) {
          for (const cell of row) {
            if (
              markdownTables
                ? !lettersReader.includes(lettersOnly(cell))
                : !compactReader.includes(compact(cell))
            ) {
              problems.push("reader text is missing a table cell");
            }
          }
        }
      }
      for (const snippet of codeSnippets(block)) {
        if (compact(snippet).length > 0 && !compactReader.includes(compact(snippet))) {
          problems.push("reader text is missing code text");
        }
      }
    }
  }
  return problems;
}

function ordinaryTextTokens(text: string): string[] {
  const lines = text.split("\n");
  const tokens: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    const next = lines[index + 1];
    if (next !== undefined && isTableStart(line, next)) {
      index += 2;
      while (index < lines.length) {
        const current = lines[index] ?? "";
        if (current.trim().length === 0 || splitRow(current) === null) {
          break;
        }
        index += 1;
      }
      continue;
    }
    let token = line.trim();
    if (token.length === 0) {
      index += 1;
      continue;
    }
    token = token
      .replace(/^#{1,6}\s+/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d{1,9}[.)]\s+/, "");
    if (token.length > 0) {
      tokens.push(token);
    }
    index += 1;
  }
  return tokens;
}

function tablesInBlock(block: NormalizedContentBlock): ExpectedTable[] {
  if (block.kind === "text") {
    return tablesInText(block.text);
  }
  if (block.kind === "deep-research" && block.content !== null) {
    return tablesInText(block.content);
  }
  return [];
}

function tablesInText(text: string): ExpectedTable[] {
  const lines = text.split("\n");
  const tables: ExpectedTable[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    const next = lines[index + 1];
    if (next !== undefined && isTableStart(line, next)) {
      const header = splitRow(line) ?? [];
      const body: string[][] = [];
      index += 2;
      while (index < lines.length) {
        const current = lines[index] ?? "";
        if (current.trim().length === 0) {
          break;
        }
        const cells = splitRow(current);
        if (cells === null) {
          break;
        }
        body.push(cells);
        index += 1;
      }
      tables.push({ rows: [header, ...body] });
      continue;
    }
    index += 1;
  }
  return tables;
}

function isTableStart(header: string, delimiter: string): boolean {
  const headerCells = splitRow(header);
  const delimiterCells = splitRow(delimiter);
  if (headerCells === null || delimiterCells === null) {
    return false;
  }
  return delimiterCells.length > 0 &&
    delimiterCells.every((cell) => /^:?-{3,}:?$/.test(cell));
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

function sameTable(
  actual: readonly (readonly string[])[],
  expected: readonly (readonly string[])[],
): boolean {
  if (actual.length !== expected.length) {
    return false;
  }
  return actual.every((row, rowIndex) => {
    const expectedRow = expected[rowIndex] ?? [];
    return row.length === expectedRow.length &&
      row.every((cell, cellIndex) => compact(cell) === compact(expectedRow[cellIndex] ?? ""));
  });
}

function codeSnippets(block: NormalizedContentBlock): string[] {
  if (block.kind === "code") {
    return [block.code];
  }
  if (block.kind === "deep-research" && block.content !== null) {
    const snippets: string[] = [];
    for (const match of block.content.matchAll(/`{3,}[^\n]*\n([\s\S]*?)`{3,}/g)) {
      snippets.push(match[1] ?? "");
    }
    return snippets;
  }
  return [];
}

function citationsInBlock(
  block: NormalizedContentBlock,
): readonly NormalizedCitationReference[] {
  if (block.kind === "citation-reference") {
    return [block.reference];
  }
  if (block.kind === "search-source-group") {
    return block.sources;
  }
  if (block.kind === "deep-research") {
    return block.sources;
  }
  return [];
}

function auxiliaryTokens(messages: readonly NormalizedMessage[]): string[] {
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

function standardTextContains(
  messages: readonly NormalizedMessage[],
  token: string,
): boolean {
  for (const message of messages) {
    for (const block of message.content) {
      if (!includedInProfile(block.kind, "standard")) {
        continue;
      }
      if (block.kind === "text" && block.text.includes(token)) {
        return true;
      }
      if (block.kind === "code" && block.code.includes(token)) {
        return true;
      }
    }
  }
  return false;
}

function includedInProfile(
  kind: NormalizedContentBlock["kind"],
  profile: DocxPackageProfile,
): boolean {
  if (profile === "full-fidelity") {
    return true;
  }
  return STANDARD_KINDS.has(kind);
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
  | { readonly status: "not-designated" } {
  if (extras === null || !Object.hasOwn(extras, "branchTree")) {
    return { status: "not-designated" };
  }
  const branchTreeValue = extras.branchTree;
  if (branchTreeValue === undefined || !isRecord(branchTreeValue)) {
    return { status: "not-designated" };
  }
  const currentNodeId = typeof branchTreeValue.currentNodeId === "string" &&
      branchTreeValue.currentNodeId.length > 0
    ? branchTreeValue.currentNodeId
    : null;
  const activePath = branchTreeValue.activePathNodeIds;
  if (
    currentNodeId === null ||
    !Array.isArray(activePath) ||
    activePath.length === 0 ||
    activePath.some((item) => typeof item !== "string" || item.length === 0)
  ) {
    return { status: "not-designated" };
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

async function readPreview(bytes: Uint8Array, ignoreCitationNumbers: boolean): Promise<string> {
  ensurePreviewHost();
  const parsed = await parseAsync(copyUint8(bytes));
  const nodes = await renderDocument(parsed, {
    ignoreFonts: true,
    inWrapper: true,
    experimental: false,
  });
  return nodes.map((node) => previewNodeText(node, ignoreCitationNumbers)).join("\n");
}

function previewNodeText(node: unknown, ignoreCitationNumbers: boolean): string {
  if (typeof node === "string") {
    return node;
  }
  if (node === null || typeof node !== "object") {
    return "";
  }
  const value = node as {
    readonly nodeName?: string;
    readonly childNodes?: ArrayLike<unknown>;
    readonly textContent?: string | null;
  };
  if (typeof value.nodeName === "string" && value.nodeName.toLowerCase() === "style") {
    return "";
  }
  if (ignoreCitationNumbers && value.nodeName?.toLowerCase() === "sup" && /^\d+(?:,\d+)*$/.test(value.textContent ?? "")) {
    return "";
  }
  if (ignoreCitationNumbers && (value.childNodes?.length ?? 0) > 0) {
    return Array.from(value.childNodes!, (child) => previewNodeText(child, true)).join("");
  }
  return value.textContent ?? "";
}

function ensurePreviewHost(): void {
  const sample = new DOMParser().parseFromString("<a/>", "application/xml");
  defineFirstElementChild(Object.getPrototypeOf(sample));
  const element = sample.documentElement;
  if (element !== null) {
    defineFirstElementChild(Object.getPrototypeOf(element));
  }
  const host = globalThis as typeof globalThis & {
    DOMParser?: typeof DOMParser;
    XMLSerializer?: typeof XMLSerializer;
    Node?: typeof Node;
    document?: Document;
  };
  if (host.DOMParser === undefined) {
    host.DOMParser = DOMParser;
  }
  if (host.XMLSerializer === undefined) {
    host.XMLSerializer = XMLSerializer;
  }
  if (host.Node === undefined) {
    // docx-preview keeps already-built nodes with `instanceof Node`. xmldom
    // elements are not instances of a host Node class, so a stand-in must
    // recognize them or the wrapper is rebuilt without document text.
    class HostNode {
      static ELEMENT_NODE = 1;
      static ATTRIBUTE_NODE = 2;
      static TEXT_NODE = 3;
      static CDATA_SECTION_NODE = 4;
      static PROCESSING_INSTRUCTION_NODE = 7;
      static COMMENT_NODE = 8;
      static DOCUMENT_NODE = 9;
      static DOCUMENT_FRAGMENT_NODE = 11;
      static [Symbol.hasInstance](value: unknown): boolean {
        return typeof value === "object" && value !== null && "nodeType" in value;
      }
    }
    host.Node = HostNode as unknown as typeof Node;
  }
  if (host.document === undefined) {
    const xmlDoc = new DOMParser().parseFromString("<root/>", "application/xml");
    const createElement = (tag: string): Element => {
      const created = xmlDoc.createElement(tag);
      Object.defineProperty(created, "style", {
        value: {},
        configurable: true,
      });
      Object.defineProperty(created, "classList", {
        value: {
          add() {},
          remove() {},
          toggle() {
            return false;
          },
          contains() {
            return false;
          },
        },
        configurable: true,
      });
      return created;
    };
    host.document = {
      createElement,
      createElementNS: (_namespace: string, tag: string) => createElement(tag),
      createTextNode: (text: string) => xmlDoc.createTextNode(text),
      createComment: (text: string) => xmlDoc.createComment(text),
      createDocumentFragment: () => xmlDoc.createDocumentFragment(),
      body: createElement("body"),
    } as unknown as Document;
  }
}

function defineFirstElementChild(proto: object): void {
  if (Object.prototype.hasOwnProperty.call(proto, "firstElementChild")) {
    return;
  }
  Object.defineProperty(proto, "firstElementChild", {
    configurable: true,
    get(this: ParentNode) {
      for (let index = 0; index < this.childNodes.length; index += 1) {
        const child = this.childNodes.item(index);
        if (child !== null && child.nodeType === 1) {
          return child;
        }
      }
      return null;
    },
  });
}

function htmlHeadings(
  html: string,
): { readonly level: number; readonly text: string }[] {
  const headings: { level: number; text: string }[] = [];
  for (const match of html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const level = Number(match[1]);
    headings.push({
      level,
      text: decodeHtml(stripTags(match[2] ?? "")).trim(),
    });
  }
  return headings;
}

function htmlTables(html: string): string[][][] {
  const tables: string[][][] = [];
  // Layout tables (prompt bubbles, reply panels) can contain content tables,
  // so tables are taken innermost first; each extracted table is replaced by
  // a marker before its container is read.
  const innermost = /<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table>/i;
  let remaining = html;
  for (let match = innermost.exec(remaining); match !== null; match = innermost.exec(remaining)) {
    const rows: string[][] = [];
    for (const row of (match[1] ?? "").matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells: string[] = [];
      for (const cell of (row[1] ?? "").matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)) {
        cells.push(decodeHtml(stripTags(cell[1] ?? "")).trim());
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }
    tables.push(rows);
    remaining = remaining.slice(0, match.index) + " " + remaining.slice(match.index + match[0].length);
  }
  return tables;
}

function htmlLinks(html: string): { readonly href: string; readonly text: string }[] {
  const links: { href: string; text: string }[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    links.push({
      href: decodeHtml(match[1] ?? ""),
      text: decodeHtml(stripTags(match[2] ?? "")).trim(),
    });
  }
  return links;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, "");
}

function decodeHtml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'");
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", "\"")
    .replaceAll("&apos;", "'");
}

/**
 * Round 9: assistant Markdown becomes Word formatting, and the renderer makes
 * provider citation markers readable, so assistant prose is compared on its
 * letters and digits in order (punctuation and markers are formatting).
 */
function lettersOnly(value: string): string {
  return value.replace(/[^\p{L}\p{N}]+/gu, "");
}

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

function compact(value: string): string {
  return value.replace(/\s+/g, "");
}

function copyUint8(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function copyArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return copyUint8(bytes).buffer as ArrayBuffer;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function check(
  id: string,
  disposition: DocxPackageDisposition,
  detail: string,
): DocxPackageCheck {
  return { id, disposition, detail };
}

function pushGroup(
  checks: DocxPackageCheck[],
  id: string,
  problems: readonly string[],
  ok: string,
): void {
  if (problems.length === 0) {
    checks.push(check(id, "pass", ok));
    return;
  }
  checks.push(check(id, "fail", problems.join("; ")));
}


// ---------------------------------------------------------------------------
// Round 9: assistant text is provider Markdown. The verifier parses the
// SOURCE text itself (remark + GFM, independent of the producer's micromark
// walk) and expects the visible text of every block, every table cell and
// every fenced code body in the DOCX. Math spans are masked before parsing so
// TeX is not read as emphasis, and are expected as their TeX body.
// ---------------------------------------------------------------------------

interface MdNodeLite {
  readonly type: string;
  readonly value?: string;
  readonly children?: MdNodeLite[];
  readonly url?: string;
  readonly alt?: string | null;
  readonly label?: string;
}

function isMarkdownEntry(item: { readonly message?: NormalizedMessage }): boolean {
  return item.message === undefined || item.message.role.role === "assistant";
}

function maskSourceMath(text: string): { readonly masked: string; readonly maths: string[] } {
  const maths: string[] = [];
  const maskProse = (prose: string): string => {
    let masked = "";
    let index = 0;
    while (index < prose.length) {
      const rest = prose.slice(index);
      if (rest.startsWith("`")) {
        const run = /^`+/.exec(rest)?.[0] ?? "`";
        const close = prose.indexOf(run, index + run.length);
        if (close !== -1) {
          masked += prose.slice(index, close + run.length);
          index = close + run.length;
          continue;
        }
      }
      if (rest.startsWith("\\") && !/^\\[[(]/.test(rest)) {
        masked += rest.slice(0, 2);
        index += 2;
        continue;
      }
      const match =
        /^\\\[([\s\S]*?)\\\]/.exec(rest) ??
        /^\\\(([\s\S]*?)\\\)/.exec(rest) ??
        /^\$\$([\s\S]+?)\$\$/.exec(rest) ??
        /^\$(?![\s$])([^\n$]*?[^\s\\$])\$(?![0-9])/.exec(rest) ??
        /^\$([^\s$\\])\$(?![0-9])/.exec(rest);
      if (match !== null) {
        maths.push((match[1] ?? "").trim());
        masked += `QZMATH${String(maths.length - 1)}QZ`;
        index += match[0].length;
        continue;
      }
      masked += prose[index] ?? "";
      index += 1;
    }
    return masked;
  };
  const out: string[] = [];
  let prose: string[] = [];
  let fence: string | null = null;
  for (const line of text.split("\n")) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1] ?? null;
    if (fence !== null) {
      out.push(line);
      if (marker !== null && marker[0] === fence[0] && marker.length >= fence.length && /^\s*[`~]+\s*$/.test(line)) {
        fence = null;
      }
      continue;
    }
    if (marker !== null) {
      if (prose.length > 0) {
        out.push(maskProse(prose.join("\n")));
        prose = [];
      }
      fence = marker;
      out.push(line);
      continue;
    }
    prose.push(line);
  }
  if (prose.length > 0) {
    out.push(maskProse(prose.join("\n")));
  }
  return { masked: out.join("\n"), maths };
}

function restoreMath(text: string, maths: readonly string[]): string {
  return text.replace(/QZMATH(\d+)QZ/g, (_m, n: string) => maths[Number(n)] ?? "");
}

function liteParse(text: string): MdNodeLite {
  return unified().use(remarkParse).use(remarkGfm).parse(text) as unknown as MdNodeLite;
}

function litePlain(node: MdNodeLite): string {
  return liteVisibleParts(node).join("");
}

function imageIdentityParts(node: MdNodeLite): string[] {
  const parts: string[] = [];
  if (typeof node.alt === "string" && node.alt.length > 0) {
    parts.push(node.alt);
  }
  if (typeof node.url === "string" && node.url.length > 0) {
    parts.push(node.url);
  }
  return parts;
}

function containsImage(node: MdNodeLite): boolean {
  return node.type === "image" || (node.children ?? []).some(containsImage);
}

function liteVisibleParts(node: MdNodeLite): string[] {
  if (node.type === "text" || node.type === "inlineCode" || node.type === "html") {
    // Inline HTML is shown as literal text by the renderer.
    return [node.value ?? ""];
  }
  if (node.type === "image") {
    return imageIdentityParts(node);
  }
  if (node.type === "footnoteReference") {
    return [`[${String(node.label ?? "")}]`];
  }
  if (node.type === "break") {
    return ["\n"];
  }
  const parts: string[] = [];
  let current = "";
  for (const child of node.children ?? []) {
    const childParts = liteVisibleParts(child);
    if (child.type === "image" || containsImage(child)) {
      if (current.length > 0) {
        parts.push(current);
        current = "";
      }
      for (const part of childParts) {
        if (part.length > 0) {
          parts.push(part);
        }
      }
      continue;
    }
    current += childParts.join("");
  }
  if (current.length > 0) {
    parts.push(current);
  }
  return parts;
}

function markdownVisibleTokens(text: string): string[] {
  const { masked, maths } = maskSourceMath(text);
  const tokens: string[] = [];
  void maths;
  const push = (value: string): void => {
    // Text on either side of an equation is checked as its own segment.
    for (const line of value.split("\n")) {
      for (const segment of line.split(/QZMATH\d+QZ/)) {
        if (lettersOnly(segment).length > 0) {
          tokens.push(segment.trim());
        }
      }
    }
  };
  const visit = (node: MdNodeLite): void => {
    if (node.type === "paragraph" || node.type === "heading") {
      for (const part of liteVisibleParts(node)) {
        push(part);
      }
      return;
    }
    if (node.type === "code" || node.type === "table" || node.type === "html") {
      return;
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  };
  visit(liteParse(masked));
  return tokens;
}

function markdownSourceTables(text: string): ExpectedTable[] {
  const { masked } = maskSourceMath(text);
  const tables: ExpectedTable[] = [];
  const visit = (node: MdNodeLite): void => {
    if (node.type === "table") {
      const rows = (node.children ?? []).map((row) =>
        // A formula in a cell is a native equation, which is not cell text.
        (row.children ?? []).map((cell) => litePlain(cell).replace(/QZMATH\d+QZ/g, "")),
      );
      // GFM: the header row fixes the column count; excess cells are ignored.
      const width = rows[0]?.length ?? 0;
      tables.push({ rows: rows.map((row) => { const padded = row.slice(0, width); while (padded.length < width) padded.push(""); return padded; }) });
      return;
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  };
  visit(liteParse(masked));
  return tables;
}

function markdownSourceCodes(text: string): string[] {
  const codes: string[] = [];
  const visit = (node: MdNodeLite): void => {
    if (node.type === "code") {
      codes.push(node.value ?? "");
      return;
    }
    for (const child of node.children ?? []) {
      visit(child);
    }
  };
  visit(liteParse(text));
  return codes;
}
