import type {
  NormalizedConversation,
  NormalizedJsonValue,
} from "../domain/normalized-content.js";
import { stringifyDeterministicJson } from "../shared/deterministic-json.js";
import { IncrementalSha256, sha256Text } from "../shared/sha256.js";

export const OPTIONAL_DERIVED_OUTPUT_VERIFIER_VERSION = "t041-1" as const;

const SHARE_ROOT = "Derived/Redacted Share Copy/" as const;
const SHARE_MANIFEST = "redacted-share-copy-manifest.json" as const;
const READER_ROOT = "Derived/Offline Reader/" as const;
const READER_MANIFEST =
  "Derived/Offline Reader/reader-manifest.json" as const;
const READER_INDEX =
  "Derived/Offline Reader/index.html" as const;
const READER_DATA =
  "Derived/Offline Reader/reader-data.json" as const;
const READER_CACHE =
  "Derived/Offline Reader/reader-cache/search-index.json" as const;

export type OptionalDerivedVerificationDisposition =
  | "pass"
  | "warn"
  | "fail";

export interface OptionalDerivedArtifact {
  readonly relativePath: string;
  readonly bytes: Uint8Array;
}

export interface CanonicalOptionalSource {
  readonly conversation: NormalizedConversation;
  readonly standardMarkdown: string;
  readonly fullFidelityMarkdown: string;
}

export interface DeclaredConversionLimitation {
  readonly conversationId: string;
  readonly location: string;
  readonly sourceType: string;
  readonly reason: string;
}

export interface OptionalDerivedOutputVerificationInput {
  readonly canonicalSources: readonly CanonicalOptionalSource[];
  readonly optionalArtifacts: readonly OptionalDerivedArtifact[];
  readonly declaredLimitations?: readonly DeclaredConversionLimitation[];
}

export interface OptionalDerivedOutputVerificationCheck {
  readonly id: string;
  readonly disposition: OptionalDerivedVerificationDisposition;
  readonly detail: string;
}

export interface OptionalDerivedOutputVerificationResult {
  readonly schemaVersion: 1;
  readonly verifier: "T041";
  readonly verifierVersion:
    typeof OPTIONAL_DERIVED_OUTPUT_VERIFIER_VERSION;
  readonly independentOfOptionalProducer: true;
  readonly completionAuthority: false;
  readonly evidenceAuthority: false;
  readonly upgradesCanonicalCompleteness: false;
  readonly optionalArtifactsSupplied: boolean;
  readonly disposition: OptionalDerivedVerificationDisposition;
  readonly passCount: number;
  readonly warnCount: number;
  readonly failCount: number;
  readonly checks: readonly OptionalDerivedOutputVerificationCheck[];
  readonly cleanOptionalVerificationAllowed: boolean;
}

interface UnknownExpectation {
  readonly conversationId: string;
  readonly location: string;
  readonly sourceType: string;
  readonly diagnostic: string;
  readonly raw: NormalizedJsonValue;
}

interface FileRecord {
  readonly relativePath: string;
  readonly byteSize: number;
  readonly sha256: string;
}

function check(
  id: string,
  disposition: OptionalDerivedVerificationDisposition,
  detail: string,
): OptionalDerivedOutputVerificationCheck {
  return Object.freeze({ id, disposition, detail });
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(
  artifact: OptionalDerivedArtifact,
  checks: OptionalDerivedOutputVerificationCheck[],
): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(decodeUtf8(artifact.bytes)) as unknown;
    if (!isRecord(parsed)) {
      throw new Error("JSON root is not an object");
    }
    return parsed;
  } catch (error) {
    checks.push(check(
      `json:${artifact.relativePath}`,
      "fail",
      error instanceof Error
        ? `${artifact.relativePath}: ${error.message}`
        : `${artifact.relativePath}: invalid JSON`,
    ));
    return null;
  }
}

function stableJson(value: NormalizedJsonValue): string {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    return Object.is(value, -0) ? "0" : JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  const record = value as {
    readonly [key: string]: NormalizedJsonValue;
  };
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key] ?? null)}`)
    .join(",")}}`;
}

function containsExactTextToken(
  text: string,
  token: string,
): boolean {
  const escaped = token.replaceAll(
    /[.*+?^${}()|[\]\\]/gu,
    "\\$&",
  );
  return new RegExp(
    `(?:^|[^A-Za-z0-9_])${escaped}(?=$|[^A-Za-z0-9_])`,
    "u",
  ).test(text);
}

function unknownExpectations(
  source: CanonicalOptionalSource,
): readonly UnknownExpectation[] {
  const expectations: UnknownExpectation[] = [];
  for (const message of source.conversation.messages) {
    message.content.forEach((block, index) => {
      if (block.kind !== "unknown") {
        return;
      }
      expectations.push(Object.freeze({
        conversationId: source.conversation.conversationId,
        location:
          `message:${message.messageId}:content:${String(index)}`,
        sourceType: block.sourceType,
        diagnostic: block.diagnostic,
        raw: block.raw,
      }));
    });
  }
  source.conversation.nonMessageObjects.forEach((object, index) => {
    if (object.objectKind !== "unknown") {
      return;
    }
    expectations.push(Object.freeze({
      conversationId: source.conversation.conversationId,
      location: `non-message:${String(index)}`,
      sourceType: object.sourceType,
      diagnostic: object.diagnostic ?? "UNKNOWN_PROVIDER_OBJECT",
      raw: object.rawPayload,
    }));
  });
  return Object.freeze(expectations);
}

function hasExplicitUnknownRepresentation(
  markdown: string,
  expectation: UnknownExpectation,
): boolean {
  return (
    containsExactTextToken(markdown, expectation.sourceType) &&
    containsExactTextToken(markdown, expectation.diagnostic) &&
    markdown.includes(stableJson(expectation.raw))
  );
}

function validLimitation(
  limitations: readonly DeclaredConversionLimitation[],
  expectation: UnknownExpectation,
): DeclaredConversionLimitation | undefined {
  return limitations.find((item) =>
    item.conversationId === expectation.conversationId &&
    item.location === expectation.location &&
    item.sourceType === expectation.sourceType &&
    item.reason.trim().length > 0
  );
}

function verifyUnsupportedTypes(
  sources: readonly CanonicalOptionalSource[],
  limitations: readonly DeclaredConversionLimitation[],
  checks: OptionalDerivedOutputVerificationCheck[],
): void {
  let total = 0;
  for (const source of sources) {
    for (const expectation of unknownExpectations(source)) {
      total += 1;
      const explicit = hasExplicitUnknownRepresentation(
        source.fullFidelityMarkdown,
        expectation,
      );
      const limitation = validLimitation(limitations, expectation);
      checks.push(check(
        `unsupported:${expectation.conversationId}:${expectation.location}`,
        explicit || limitation !== undefined ? "pass" : "fail",
        explicit
          ? `${expectation.sourceType} is explicitly represented in the canonical Full Fidelity Markdown`
          : limitation !== undefined
            ? `${expectation.sourceType} has declared conversion limitation: ${limitation.reason}`
            : `${expectation.sourceType} disappeared without explicit representation or a declared conversion limitation`,
      ));
    }
  }
  if (total === 0) {
    checks.push(check(
      "unsupported:none",
      "pass",
      "no normalized unknown content requires a representation/limitation decision",
    ));
  }
}

function uniqueSources(
  sources: readonly CanonicalOptionalSource[],
  checks: OptionalDerivedOutputVerificationCheck[],
): Map<string, CanonicalOptionalSource> {
  const byId = new Map<string, CanonicalOptionalSource>();
  for (const source of sources) {
    const id = source.conversation.conversationId;
    if (byId.has(id)) {
      checks.push(check(
        `canonical-source:${id}`,
        "fail",
        "canonical source identity is duplicated",
      ));
      continue;
    }
    byId.set(id, source);
  }
  return byId;
}

function artifactMap(
  artifacts: readonly OptionalDerivedArtifact[],
  checks: OptionalDerivedOutputVerificationCheck[],
): Map<string, OptionalDerivedArtifact> {
  const byPath = new Map<string, OptionalDerivedArtifact>();
  for (const artifact of artifacts) {
    if (byPath.has(artifact.relativePath)) {
      checks.push(check(
        `optional-path:${artifact.relativePath}`,
        "fail",
        "optional derived artifact path is duplicated",
      ));
      continue;
    }
    byPath.set(artifact.relativePath, artifact);
  }
  return byPath;
}

function fileRecords(value: unknown): readonly FileRecord[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const records: FileRecord[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.relativePath !== "string" ||
      typeof item.byteSize !== "number" ||
      !Number.isSafeInteger(item.byteSize) ||
      item.byteSize < 0 ||
      typeof item.sha256 !== "string"
    ) {
      return null;
    }
    records.push({
      relativePath: item.relativePath,
      byteSize: item.byteSize,
      sha256: item.sha256,
    });
  }
  return records;
}

const VERIFICATION_BATCH_SIZE = 16;
const HASH_CHUNK_BYTES = 8 * 1024 * 1024;

function* hashArtifactBytes(bytes: Uint8Array): Generator<void, string> {
  const hash = new IncrementalSha256();
  for (let offset = 0; offset < bytes.length; offset += HASH_CHUNK_BYTES) {
    if (offset > 0) {
      yield;
    }
    hash.update(bytes.subarray(offset, offset + HASH_CHUNK_BYTES));
  }
  return hash.digestHex();
}

function* verifyListedFiles(
  scope: string,
  manifest: Record<string, unknown>,
  artifacts: ReadonlyMap<string, OptionalDerivedArtifact>,
  checks: OptionalDerivedOutputVerificationCheck[],
): Generator<void> {
  const records = fileRecords(manifest.files);
  if (records === null) {
    checks.push(check(
      `files:${scope}`,
      "fail",
      "derived manifest file inventory is missing or malformed",
    ));
    return;
  }
  const problems: string[] = [];
  for (const [index, record] of records.entries()) {
    if (index > 0 && index % VERIFICATION_BATCH_SIZE === 0) {
      yield;
    }
    const artifact = artifacts.get(record.relativePath);
    if (artifact === undefined) {
      problems.push(`missing ${record.relativePath}`);
      continue;
    }
    if (artifact.bytes.byteLength !== record.byteSize) {
      problems.push(`byte length mismatch ${record.relativePath}`);
    }
    if ((yield* hashArtifactBytes(artifact.bytes)) !== record.sha256) {
      problems.push(`SHA-256 mismatch ${record.relativePath}`);
    }
  }
  checks.push(check(
    `files:${scope}`,
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? `${String(records.length)} listed derived files match their manifest hashes and lengths`
      : problems.slice(0, 5).join("; "),
  ));
}

function falseFlag(
  manifest: Record<string, unknown>,
  key: string,
): boolean {
  return manifest[key] === false;
}

function shareManifestPaths(
  artifacts: ReadonlyMap<string, OptionalDerivedArtifact>,
): readonly string[] {
  return [...artifacts.keys()]
    .filter((path) =>
      path.startsWith(SHARE_ROOT) &&
      path.endsWith("/" + SHARE_MANIFEST)
    )
    .sort();
}

function* verifyShareCopies(
  sources: ReadonlyMap<string, CanonicalOptionalSource>,
  artifacts: ReadonlyMap<string, OptionalDerivedArtifact>,
  checks: OptionalDerivedOutputVerificationCheck[],
): Generator<void> {
  const sharePaths = [...artifacts.keys()].filter((path) =>
    path.startsWith(SHARE_ROOT)
  );
  const manifests = shareManifestPaths(artifacts);
  if (sharePaths.length === 0) {
    checks.push(check(
      "share-copy:not-supplied",
      "pass",
      "redacted share copy is optional and was not supplied",
    ));
    return;
  }
  if (manifests.length === 0) {
    checks.push(check(
      "share-copy:manifest",
      "fail",
      "redacted share-copy artifacts were supplied without a manifest",
    ));
    return;
  }

  for (const [index, path] of manifests.entries()) {
    if (index > 0 && index % VERIFICATION_BATCH_SIZE === 0) {
      yield;
    }
    const artifact = artifacts.get(path);
    if (artifact === undefined) {
      continue;
    }
    const manifest = parseJson(artifact, checks);
    if (manifest === null) {
      continue;
    }
    const conversationId =
      typeof manifest.conversationId === "string"
        ? manifest.conversationId
        : null;
    const source =
      conversationId === null ? undefined : sources.get(conversationId);
    checks.push(check(
      `share-copy:identity:${path}`,
      source === undefined ? "fail" : "pass",
      source === undefined
        ? "share-copy conversation identity does not match a canonical source"
        : `share-copy identity matches canonical conversation ${conversationId}`,
    ));

    const nonAuthority =
      falseFlag(manifest, "archiveAuthority") &&
      falseFlag(manifest, "upgradesCanonicalCompleteness") &&
      falseFlag(manifest, "canonicalMutationAllowed") &&
      falseFlag(manifest, "replacesCanonicalArtifacts");
    checks.push(check(
      `share-copy:authority:${path}`,
      nonAuthority ? "pass" : "fail",
      nonAuthority
        ? "share copy explicitly remains derived and non-authoritative"
        : "share-copy manifest attempted or failed to disclaim canonical authority/completeness",
    ));

    if (source !== undefined) {
      const expected = new Map([
        ["standard-markdown", sha256Text(source.standardMarkdown)],
        [
          "full-fidelity-markdown",
          sha256Text(source.fullFidelityMarkdown),
        ],
      ]);
      const copies = Array.isArray(manifest.copies)
        ? manifest.copies
        : [];
      const seen = new Map<string, string>();
      let malformed = false;
      for (const copy of copies) {
        if (
          !isRecord(copy) ||
          typeof copy.role !== "string" ||
          typeof copy.sourceSha256 !== "string"
        ) {
          malformed = true;
          continue;
        }
        seen.set(copy.role, copy.sourceSha256);
      }
      const identityOk =
        !malformed &&
        [...expected].every(
          ([role, hash]) => seen.get(role) === hash,
        );
      checks.push(check(
        `share-copy:source-binding:${conversationId}`,
        identityOk ? "pass" : "fail",
        identityOk
          ? "share-copy source hashes match both accepted canonical Markdown artifacts"
          : "share-copy source hashes do not match accepted canonical Markdown identity",
      ));
    }
    yield* verifyListedFiles(
      `share-copy:${conversationId ?? path}`,
      manifest,
      artifacts,
      checks,
    );
  }
}

const READER_DATA_SCRIPT_PATTERN =
  /^window\.CBM_READER_DATA=window\.CBM_READER_DATA\|\|\{\};\nwindow\.CBM_READER_DATA\[("(?:[^"\\]|\\.)*")\]=([\s\S]*);\n$/u;

interface ParsedConversationScript {
  readonly id: string;
  readonly data: Record<string, unknown>;
}

function parseConversationScript(
  artifact: OptionalDerivedArtifact,
): ParsedConversationScript | null {
  try {
    const match = READER_DATA_SCRIPT_PATTERN.exec(
      decodeUtf8(artifact.bytes),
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

function* verifyReaderConversationFiles(
  sources: ReadonlyMap<string, CanonicalOptionalSource>,
  data: Record<string, unknown>,
  artifacts: ReadonlyMap<string, OptionalDerivedArtifact>,
  checks: OptionalDerivedOutputVerificationCheck[],
): Generator<void> {
  const conversations = Array.isArray(data.conversations)
    ? data.conversations
    : null;
  if (conversations === null) {
    checks.push(check(
      "reader:identity",
      "fail",
      "reader-data conversations are missing",
    ));
    return;
  }
  const problems: string[] = [];
  const seen = new Set<string>();
  const referenced = new Set<string>();
  for (const [index, item] of conversations.entries()) {
    if (index > 0 && index % VERIFICATION_BATCH_SIZE === 0) {
      yield;
    }
    if (
      !isRecord(item) ||
      typeof item.canonicalConversationId !== "string" ||
      typeof item.dataFile !== "string"
    ) {
      problems.push("malformed reader conversation");
      continue;
    }
    const id = item.canonicalConversationId;
    if (seen.has(id)) {
      problems.push(`duplicate reader conversation ${id}`);
      continue;
    }
    seen.add(id);
    const source = sources.get(id);
    if (source === undefined) {
      problems.push(`unknown reader conversation ${id}`);
      continue;
    }
    const path = READER_ROOT + item.dataFile;
    if (
      !item.dataFile.startsWith("data/") ||
      item.dataFile.includes("..")
    ) {
      problems.push(`reader data file path is not under data/ for ${id}`);
      continue;
    }
    referenced.add(path);
    const artifact = artifacts.get(path);
    if (artifact === undefined) {
      problems.push(`missing conversation data file for ${id}`);
      continue;
    }
    const parsed = parseConversationScript(artifact);
    if (parsed === null || parsed.id !== id) {
      problems.push(`conversation data file is not a valid reader script for ${id}`);
      continue;
    }
    const sourceHashes = parsed.data.source;
    if (
      parsed.data.canonicalConversationId !== id ||
      !isRecord(sourceHashes) ||
      sourceHashes.standardMarkdownSha256 !==
        sha256Text(source.standardMarkdown) ||
      sourceHashes.fullFidelityMarkdownSha256 !==
        sha256Text(source.fullFidelityMarkdown)
    ) {
      problems.push(`Markdown identity mismatch for ${id}`);
    }
    const recomputed = conversationPayloadSha256(parsed.data);
    if (
      !isRecord(sourceHashes) ||
      sourceHashes.payloadSha256 !== recomputed
    ) {
      problems.push(`payload self-hash mismatch for ${id}`);
    }
  }
  for (const id of sources.keys()) {
    if (!seen.has(id)) {
      problems.push(`canonical conversation ${id} is missing from the reader`);
    }
  }
  for (const path of artifacts.keys()) {
    if (
      path.startsWith(READER_ROOT + "data/") &&
      !referenced.has(path)
    ) {
      problems.push(`unreferenced conversation data file ${path}`);
    }
  }
  checks.push(check(
    "reader:identity",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? `${String(seen.size)} reader conversation(s) exactly match canonical identities and accepted Markdown hashes`
      : problems.slice(0, 5).join("; "),
  ));
}

const READER_DATA_OPEN =
  '<script id="reader-data" type="application/json">';

interface ReaderIndexParts {
  readonly shell: string;
  readonly dataBlock: string;
}

/**
 * The reader-data element is inert conversation and search data. Resource
 * checks (CSP, remote URLs) see the shell with that element removed.
 * The data block runs from the open tag up to the following reader.js
 * script, minus its own closing tag, so a breakout `</script` stays inside
 * the block instead of being treated as the closer.
 */
function splitReaderIndex(html: string): ReaderIndexParts | null {
  const openAt = html.indexOf(READER_DATA_OPEN);
  if (openAt < 0) {
    return null;
  }
  const start = openAt + READER_DATA_OPEN.length;
  const readerJsAt = html.indexOf('<script src="reader.js">', start);
  const regionEnd = readerJsAt >= 0 ? readerJsAt : html.length;
  const region = html.slice(start, regionEnd);
  const closeMatch = /<\/script>\s*$/iu.exec(region);
  const dataBlock =
    closeMatch === null ? region : region.slice(0, closeMatch.index);
  return {
    shell: html.slice(0, openAt) + html.slice(regionEnd),
    dataBlock,
  };
}

/**
 * Same algorithm as the reader producer: SHA-256 of deterministic JSON of
 * the payload with `source.payloadSha256` removed. This module does not
 * import the producer.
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
    stringifyDeterministicJson({ ...data, source }),
  );
}

function* indexCarriesListAndSearch(
  embedded: Record<string, unknown>,
  data: Record<string, unknown>,
): Generator<void, boolean> {
  if (
    !Array.isArray(embedded.conversations) ||
    !Array.isArray(data.conversations) ||
    !Array.isArray(embedded.searchRecords)
  ) {
    return false;
  }
  if (
    stableJson(embedded.conversations as NormalizedJsonValue) !==
    stableJson(data.conversations as NormalizedJsonValue)
  ) {
    return false;
  }
  const expected = data.searchRecordsSha256;
  if (typeof expected === "string") {
    const serialized = stringifyDeterministicJson(embedded.searchRecords);
    yield;
    const bytes = new TextEncoder().encode(serialized);
    yield;
    return (yield* hashArtifactBytes(bytes)) === expected;
  }
  return (
    Array.isArray(data.searchRecords) &&
    stableJson(embedded.searchRecords as NormalizedJsonValue) ===
      stableJson(data.searchRecords as NormalizedJsonValue)
  );
}

function* verifyReaderOfflineSafety(
  data: Record<string, unknown>,
  artifacts: ReadonlyMap<string, OptionalDerivedArtifact>,
  checks: OptionalDerivedOutputVerificationCheck[],
): Generator<void> {
  const index = artifacts.get(READER_INDEX);
  const problems: string[] = [];
  if (index === undefined) {
    problems.push("index.html is missing");
  } else {
    const html = decodeUtf8(index.bytes);
    const parts = splitReaderIndex(html);
    const shell = parts?.shell ?? html;
    if (
      parts !== null &&
      (/<\/script/iu.test(parts.dataBlock) ||
        /<!--/iu.test(parts.dataBlock))
    ) {
      problems.push(
        "index.html reader-data block can break out of its script element",
      );
    }
    if (!shell.includes("connect-src 'none'")) {
      problems.push("index.html does not forbid network connections");
    }
    yield;
    let embedded: Record<string, unknown> | null = null;
    if (parts !== null) {
      try {
        const parsed = JSON.parse(parts.dataBlock) as unknown;
        embedded = isRecord(parsed) ? parsed : null;
      } catch {
        embedded = null;
      }
    }
    yield;
    if (
      embedded === null ||
      !(yield* indexCarriesListAndSearch(embedded, data))
    ) {
      problems.push(
        "index.html does not carry the reader-data conversation list and search data",
      );
    }
    if (/https?:\/\//iu.test(shell)) {
      problems.push("index.html references a remote URL");
    }
  }
  for (const name of ["reader.js", "reader.css"]) {
    const artifact = artifacts.get(READER_ROOT + name);
    if (
      artifact !== undefined &&
      /https?:\/\//iu.test(decodeUtf8(artifact.bytes))
    ) {
      problems.push(`${name} references a remote URL`);
    }
  }
  checks.push(check(
    "reader:offline-safety",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? "reader index carries the list and search data, forbids network connections and has no remote URL"
      : problems.slice(0, 5).join("; "),
  ));
}

function* verifyReader(
  sources: ReadonlyMap<string, CanonicalOptionalSource>,
  artifacts: ReadonlyMap<string, OptionalDerivedArtifact>,
  checks: OptionalDerivedOutputVerificationCheck[],
): Generator<void> {
  const readerPaths = [...artifacts.keys()].filter((path) =>
    path.startsWith(READER_ROOT)
  );
  if (readerPaths.length === 0) {
    checks.push(check(
      "reader:not-supplied",
      "pass",
      "offline reader is optional and was not supplied",
    ));
    return;
  }
  const manifestArtifact = artifacts.get(READER_MANIFEST);
  const dataArtifact = artifacts.get(READER_DATA);
  if (manifestArtifact === undefined || dataArtifact === undefined) {
    checks.push(check(
      "reader:required-derived-files",
      "fail",
      "offline reader artifacts require reader-manifest.json and reader-data.json",
    ));
    return;
  }
  const manifest = parseJson(manifestArtifact, checks);
  const data = parseJson(dataArtifact, checks);
  if (manifest === null || data === null) {
    return;
  }

  const nonAuthority =
    falseFlag(manifest, "archiveAuthority") &&
    falseFlag(manifest, "upgradesCanonicalCompleteness") &&
    falseFlag(manifest, "canonicalMutationAllowed") &&
    manifest.readOnly === true &&
    falseFlag(data, "archiveAuthority") &&
    falseFlag(data, "upgradesCanonicalCompleteness") &&
    data.readOnly === true;
  checks.push(check(
    "reader:authority",
    nonAuthority ? "pass" : "fail",
    nonAuthority
      ? "offline reader explicitly remains read-only, derived, and non-authoritative"
      : "offline reader attempted or failed to disclaim canonical authority/completeness",
  ));

  yield* verifyReaderConversationFiles(sources, data, artifacts, checks);
  yield;
  yield* verifyReaderOfflineSafety(data, artifacts, checks);

  yield;
  yield* verifyListedFiles("offline-reader", manifest, artifacts, checks);

  const cache = artifacts.get(READER_CACHE);
  if (cache !== undefined) {
    yield;
    const parsed = parseJson(cache, checks);
    const nonEvidence =
      parsed !== null && parsed.evidenceAuthority === false;
    checks.push(check(
      "reader:cache-authority",
      nonEvidence ? "pass" : "fail",
      nonEvidence
        ? "reader cache explicitly has no evidence authority"
        : "reader cache did not explicitly disclaim evidence authority",
    ));
  }
}

export function verifyOptionalDerivedOutputs(
  input: OptionalDerivedOutputVerificationInput,
): OptionalDerivedOutputVerificationResult {
  const work = verifyOptionalDerivedOutputWork(input);
  let step = work.next();
  while (!step.done) {
    step = work.next();
  }
  return step.value;
}

/** Run the same independent checks, with no result until all work completes. */
export async function verifyOptionalDerivedOutputsYielding(
  input: OptionalDerivedOutputVerificationInput,
  yieldBetween: () => Promise<void>,
): Promise<OptionalDerivedOutputVerificationResult> {
  const work = verifyOptionalDerivedOutputWork(input);
  let step = work.next();
  while (!step.done) {
    await yieldBetween();
    step = work.next();
  }
  return step.value;
}

function* verifyOptionalDerivedOutputWork(
  input: OptionalDerivedOutputVerificationInput,
): Generator<void, OptionalDerivedOutputVerificationResult> {
  const checks: OptionalDerivedOutputVerificationCheck[] = [];
  const limitations = input.declaredLimitations ?? [];
  const sources = uniqueSources(input.canonicalSources, checks);
  verifyUnsupportedTypes(input.canonicalSources, limitations, checks);
  const artifacts = artifactMap(input.optionalArtifacts, checks);
  yield* verifyShareCopies(sources, artifacts, checks);
  yield;
  yield* verifyReader(sources, artifacts, checks);

  checks.push(check(
    "optional-output-authority-boundary",
    "pass",
    "T041 verifies optional derived outputs but never makes them canonical evidence or a completeness upgrade",
  ));

  const failCount =
    checks.filter((item) => item.disposition === "fail").length;
  const warnCount =
    checks.filter((item) => item.disposition === "warn").length;
  const passCount =
    checks.filter((item) => item.disposition === "pass").length;
  const disposition: OptionalDerivedVerificationDisposition =
    failCount > 0 ? "fail" : warnCount > 0 ? "warn" : "pass";

  return Object.freeze({
    schemaVersion: 1 as const,
    verifier: "T041" as const,
    verifierVersion: OPTIONAL_DERIVED_OUTPUT_VERIFIER_VERSION,
    independentOfOptionalProducer: true as const,
    completionAuthority: false as const,
    evidenceAuthority: false as const,
    upgradesCanonicalCompleteness: false as const,
    optionalArtifactsSupplied: input.optionalArtifacts.length > 0,
    disposition,
    passCount,
    warnCount,
    failCount,
    checks: Object.freeze(checks),
    cleanOptionalVerificationAllowed: disposition === "pass",
  });
}
