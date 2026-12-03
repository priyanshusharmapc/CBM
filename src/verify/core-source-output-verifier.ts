import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { parseNormalizedConversation } from "../domain/normalized-content.js";
import type {
  NormalizedContentBlock,
  NormalizedConversation,
  NormalizedJsonObject,
  NormalizedJsonValue,
  NormalizedMessage,
} from "../domain/normalized-content.js";
import {
  paginationTerminationProven,
  type PaginationProof,
} from "../ingest/pagination-progress.js";
import type {
  SourceCompletenessState,
  SourceTrustClass,
} from "../ingest/source-trust.js";
import { NORMALIZED_CONVERSATION_JSON_SCHEMA } from "../interop/archive-system/normalized-conversation-schema.js";
import { sha256Bytes } from "../shared/sha256.js";
import {
  expectReadingCopy,
  expectedCanvasContent,
  expectedReadingBlock,
  expectedReplyText,
  READING_NOISE_PATTERNS,
} from "./reading-expectations.js";

export const CORE_SOURCE_OUTPUT_VERIFIER_VERSION = "t038-3" as const;

const RAW_PATH = "Raw Conversation.json";
const NORMALIZED_PATH = "Normalized Conversation.json";
const RECORD_PATH = "_record.json";
const STANDARD_MARKDOWN_PATH = "Conversation.md";
const FULL_MARKDOWN_PATH = "Conversation - Full Fidelity.md";
const STANDARD_DOCX_PATH = "Conversation.docx";

const REQUIRED_PATHS = [
  RAW_PATH,
  NORMALIZED_PATH,
  RECORD_PATH,
  STANDARD_MARKDOWN_PATH,
  FULL_MARKDOWN_PATH,
  STANDARD_DOCX_PATH,
] as const;

type HumanProfile = "standard" | "full-fidelity";
type HumanFormat = "markdown" | "docx";

export type VerificationDisposition = "pass" | "warn" | "fail";

export interface CoreVerifierArtifactBytes {
  readonly relativePath: string;
  readonly bytes: Uint8Array;
}

export interface CoreSourceCompletenessInput {
  readonly completenessState: SourceCompletenessState;
  readonly trustClass: SourceTrustClass;
  readonly paginationProof: PaginationProof | null;
  readonly paginationProofs?: readonly PaginationProof[];
  readonly paginationRequired?: boolean;
}

/** Accepted stored-attachment evidence measured from the stored bytes (index row). */
export interface StoredAttachmentEvidence {
  readonly byteSize: number | null;
  readonly sha256: string | null;
  /** Archive-root path of the stored file, as the index holds it. */
  readonly archivePath: string | null;
}

export interface CoreVerifierInput {
  readonly artifacts: readonly CoreVerifierArtifactBytes[];
  readonly sourceCompleteness: CoreSourceCompletenessInput | null;
  /**
   * Optional accepted VERIFIED attachment evidence keyed by provider id. When
   * given, the Normalized attachment records must agree with it.
   */
  readonly storedAttachments?: ReadonlyMap<string, StoredAttachmentEvidence>;
}

export interface VerificationCheck {
  readonly id: string;
  readonly disposition: VerificationDisposition;
  readonly detail: string;
}

export interface CoreVerificationResult {
  readonly schemaVersion: 1;
  readonly verifier: "T038";
  readonly verifierVersion: typeof CORE_SOURCE_OUTPUT_VERIFIER_VERSION;
  readonly independentOfProducer: true;
  readonly producerSuccessIsVerifierSuccess: false;
  readonly markdownParserVerifierImplemented: false;
  readonly docxPackageVerifierImplemented: false;
  readonly completionEvaluatorImplemented: false;
  readonly optionalOutputVerifierImplemented: false;
  readonly disposition: VerificationDisposition;
  readonly passCount: number;
  readonly warnCount: number;
  readonly failCount: number;
  readonly checks: readonly VerificationCheck[];
  readonly cleanVerifiedCompleteAllowed: boolean;
  readonly mandatoryFailureBlocksCleanComplete: true;
  readonly independentVerificationPassed: boolean;
  readonly completenessPassed: boolean;
  readonly evidenceIds: readonly string[];
}

interface OpenedHumanOutput {
  readonly profile: HumanProfile;
  readonly format: HumanFormat;
  readonly text: string;
  readonly paragraphs: readonly string[];
  readonly proseHasCitationNoise: boolean;
  /** DOCX reading copy: turn numbers from its turn-N bookmarks, in document order. */
  readonly turnBookmarks: readonly number[];
}

interface RecordTranscript {
  readonly path: string;
  readonly sha256: string;
  readonly byteLength: number;
}

interface OpenedRecord {
  readonly conversationId: string;
  readonly title: string | null;
  readonly messageCount: number;
  readonly verificationStatus: string | null;
  readonly rawSha256: string;
  readonly rawByteLength: number;
  readonly normalizedSha256: string;
  readonly normalizedByteLength: number;
  readonly rawAuthority: {
    readonly byteAuthority: string | null;
    readonly originalByteSha256: string | null;
    readonly canonicalObjectSha256: string | null;
  };
  readonly transcripts: readonly RecordTranscript[];
}

/** Output Set v2 reading-copy turn headings ("## You · 3"). */
const READING_MARKDOWN_TURN = /^## You · (\d+)$/;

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

export async function verifyCoreSourceOutput(
  input: CoreVerifierInput,
): Promise<CoreVerificationResult> {
  const checks: VerificationCheck[] = [];
  const byPath = indexArtifacts(input.artifacts, checks);
  const opened = new Map<string, Uint8Array>();
  for (const path of REQUIRED_PATHS) {
    const bytes = byPath.get(path);
    if (bytes === undefined) {
      checks.push(check(
        `exists:${path}`,
        "fail",
        `${path} is missing from the reopened artifact set`,
      ));
      continue;
    }
    opened.set(path, bytes);
    checks.push(check(
      `exists:${path}`,
      "pass",
      `${path} was reopened (${String(bytes.byteLength)} bytes)`,
    ));
  }

  const recordBytes = opened.get(RECORD_PATH);
  const record = recordBytes === undefined
    ? null
    : readRecord(recordBytes, checks);
  if (recordBytes !== undefined && record !== null) {
    compareDeclaredHashes(opened, record, checks);
  }

  const rawBytes = opened.get(RAW_PATH);
  const normalizedBytes = opened.get(NORMALIZED_PATH);
  const raw = rawBytes === undefined ? null : readRawObject(rawBytes, checks);
  const normalized = normalizedBytes === undefined
    ? null
    : readNormalized(normalizedBytes, checks);
  if (raw !== null && normalized !== null && record !== null) {
    compareIdentity(raw, normalized, record, checks);
  }
  if (rawBytes !== undefined && record !== null) {
    compareRawAuthority(rawBytes, record, checks);
  }
  if (rawBytes !== undefined && normalized !== null && record !== null) {
    compareNormalizedEnvelope(normalized, rawBytes, record, checks);
    if (raw !== null && normalized.conversation !== undefined) {
      compareTreeHeader(normalized, raw, checks);
    }
    if (normalizedBytes !== undefined) {
      compareClosedKeys(normalizedBytes, checks);
    }
    compareAttachmentEvidence(normalized, input.storedAttachments, checks);
  }

  const humans = await openHumanOutputs(opened, checks);
  // Output Set v2: three human-readable outputs (two reading copies, one Full Fidelity).
  if (normalized !== null && humans.size === 3) {
    compareOutputs(
      normalized,
      humans,
      raw === null ? null : optionalString(raw.title),
      checks,
    );
  } else if (opened.size === REQUIRED_PATHS.length) {
    checks.push(check(
      "reopen-blocked",
      "fail",
      "source or human-readable outputs could not be reopened, so fidelity was not accepted",
    ));
  }

  const sourcePassed = compareSourceCompleteness(
    input.sourceCompleteness,
    checks,
  );
  checks.push(check(
    "producer-verification-status-not-authority",
    "pass",
    record === null
      ? "no record verification status was available; producer success was not consulted"
      : `ignored record verificationStatus ${JSON.stringify(record.verificationStatus)}; producer success is not verifier success`,
  ));
  const optionalCount = [...byPath.keys()].filter(
    (path) => !REQUIRED_PATHS.includes(path as (typeof REQUIRED_PATHS)[number]),
  ).length;
  checks.push(check(
    "optional-artifacts-not-authority",
    "pass",
    optionalCount === 0
      ? "no optional derived artifacts were supplied"
      : `${String(optionalCount)} optional derived artifact(s) were ignored and cannot upgrade canonical completeness`,
  ));

  return summarize(checks, sourcePassed);
}

function summarize(
  checks: readonly VerificationCheck[],
  sourcePassed: boolean,
): CoreVerificationResult {
  const passCount = checks.filter((item) => item.disposition === "pass").length;
  const warnCount = checks.filter((item) => item.disposition === "warn").length;
  const failCount = checks.filter((item) => item.disposition === "fail").length;
  const outputFailed = checks.some(
    (item) =>
      item.disposition === "fail" &&
      item.id !== "source-completeness",
  );
  const disposition: VerificationDisposition = failCount > 0
    ? "fail"
    : warnCount > 0
      ? "warn"
      : "pass";
  const independentVerificationPassed = !outputFailed;
  const cleanVerifiedCompleteAllowed =
    independentVerificationPassed &&
    sourcePassed &&
    warnCount === 0 &&
    disposition === "pass";
  return Object.freeze({
    schemaVersion: 1 as const,
    verifier: "T038" as const,
    verifierVersion: CORE_SOURCE_OUTPUT_VERIFIER_VERSION,
    independentOfProducer: true as const,
    producerSuccessIsVerifierSuccess: false as const,
    markdownParserVerifierImplemented: false as const,
    docxPackageVerifierImplemented: false as const,
    completionEvaluatorImplemented: false as const,
    optionalOutputVerifierImplemented: false as const,
    disposition,
    passCount,
    warnCount,
    failCount,
    checks: Object.freeze([...checks]),
    cleanVerifiedCompleteAllowed,
    mandatoryFailureBlocksCleanComplete: true as const,
    independentVerificationPassed,
    completenessPassed: sourcePassed,
    evidenceIds: Object.freeze(checks.map((item) => item.id)),
  });
}

function check(
  id: string,
  disposition: VerificationDisposition,
  detail: string,
): VerificationCheck {
  return Object.freeze({ id, disposition, detail });
}

function indexArtifacts(
  artifacts: readonly CoreVerifierArtifactBytes[],
  checks: VerificationCheck[],
): Map<string, Uint8Array> {
  const byPath = new Map<string, Uint8Array>();
  const seen = new Set<string>();
  for (const artifact of artifacts) {
    if (seen.has(artifact.relativePath)) {
      checks.push(check(
        `duplicate:${artifact.relativePath}`,
        "fail",
        `artifact path ${artifact.relativePath} was supplied more than once`,
      ));
      continue;
    }
    seen.add(artifact.relativePath);
    byPath.set(artifact.relativePath, artifact.bytes);
  }
  return byPath;
}

function compareDeclaredHashes(
  opened: ReadonlyMap<string, Uint8Array>,
  record: OpenedRecord,
  checks: VerificationCheck[],
): void {
  compareOneHash(
    checks,
    "hash:raw",
    opened.get(RAW_PATH),
    record.rawSha256,
    record.rawByteLength,
  );
  compareOneHash(
    checks,
    "hash:normalized",
    opened.get(NORMALIZED_PATH),
    record.normalizedSha256,
    record.normalizedByteLength,
  );
  for (const transcript of record.transcripts) {
    compareOneHash(
      checks,
      `hash:${transcript.path}`,
      opened.get(transcript.path),
      transcript.sha256,
      transcript.byteLength,
    );
  }
  const declared = new Set(record.transcripts.map((item) => item.path));
  for (const path of [
    STANDARD_MARKDOWN_PATH,
    FULL_MARKDOWN_PATH,
    STANDARD_DOCX_PATH,
  ]) {
    if (!declared.has(path)) {
      checks.push(check(
        `manifest:${path}`,
        "fail",
        `${path} is not declared in the record transcript manifest`,
      ));
    }
  }
}

function compareOneHash(
  checks: VerificationCheck[],
  id: string,
  bytes: Uint8Array | undefined,
  expectedSha256: string,
  expectedLength: number,
): void {
  if (bytes === undefined) {
    checks.push(check(id, "fail", "bytes were not reopened"));
    return;
  }
  const actual = sha256Bytes(bytes);
  if (actual !== expectedSha256 || bytes.byteLength !== expectedLength) {
    checks.push(check(
      id,
      "fail",
      `reopened SHA-256 ${actual} length ${String(bytes.byteLength)} does not match record ${expectedSha256} length ${String(expectedLength)}`,
    ));
    return;
  }
  checks.push(check(
    id,
    "pass",
    `reopened SHA-256 matches the record (${actual})`,
  ));
}

function compareIdentity(
  raw: Record<string, unknown>,
  normalized: NormalizedConversation,
  record: OpenedRecord,
  checks: VerificationCheck[],
): void {
  const rawId = rawConversationId(raw);
  const rawTitle = optionalString(raw.title);
  if (
    rawId === null ||
    rawId !== normalized.conversationId ||
    rawId !== record.conversationId ||
    rawTitle !== record.title
  ) {
    checks.push(check(
      "identity-agreement",
      "fail",
      "raw, normalized, and record conversation identity or title do not agree",
    ));
  } else {
    checks.push(check(
      "identity-agreement",
      "pass",
      `conversation ${rawId} agrees across raw, normalized, and record`,
    ));
  }
  if (record.messageCount !== normalized.messages.length) {
    checks.push(check(
      "record-message-count",
      "fail",
      `record messageCount ${String(record.messageCount)} does not match reopened normalized message count ${String(normalized.messages.length)}`,
    ));
  } else {
    checks.push(check(
      "record-message-count",
      "pass",
      `record messageCount matches normalized messages (${String(record.messageCount)})`,
    ));
  }
}

/**
 * Spec 05 43.3 (REQ-OUT-030/036): the record's Raw byte authority label must
 * agree with the stored bytes. "original-bytes" claims the stored bytes are the
 * served body, so its original byte hash is the stored SHA-256; a
 * "canonical-object" Raw never claims an original byte hash. The label is never
 * omitted, and the product adds no BOM.
 */
function compareRawAuthority(
  rawBytes: Uint8Array,
  record: OpenedRecord,
  checks: VerificationCheck[],
): void {
  const problems: string[] = [];
  const stored = sha256Bytes(rawBytes);
  const authority = record.rawAuthority;
  if (authority.byteAuthority === "original-bytes") {
    if (authority.originalByteSha256 !== stored) {
      problems.push(
        `original-bytes Raw records original byte hash ${String(authority.originalByteSha256)} but the stored bytes hash to ${stored}`,
      );
    }
  } else if (authority.byteAuthority === "canonical-object") {
    if (authority.originalByteSha256 !== null) {
      problems.push("canonical-object Raw claims an original byte hash");
    }
    if (authority.canonicalObjectSha256 !== stored) {
      problems.push(
        `canonical-object Raw records canonical hash ${String(authority.canonicalObjectSha256)} but the stored bytes hash to ${stored}`,
      );
    }
  } else {
    problems.push(`Raw byte authority label ${JSON.stringify(authority.byteAuthority)} is missing or unknown`);
  }
  if (rawBytes.length >= 3 && rawBytes[0] === 0xef && rawBytes[1] === 0xbb && rawBytes[2] === 0xbf) {
    problems.push("Raw bytes begin with a UTF-8 byte order mark");
  }
  checks.push(check(
    "raw:byte-authority",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? `Raw byte authority ${String(authority.byteAuthority)} agrees with the stored bytes`
      : problems.join("; "),
  ));
}

const NORMALIZED_SCHEMA_ID = "chatgpt-backup-manager/normalized-conversation";
const NORMALIZED_SCHEMA_VERSION = "2.0.0";

/**
 * Spec 05 43.4 (REQ-OUT-031/036): the Normalized file is a schema 2 envelope
 * whose header agrees with the Raw bytes, the record and the reading copies'
 * numbers. Expectations are recomputed here from the messages themselves.
 */
function compareNormalizedEnvelope(
  normalized: NormalizedConversation,
  rawBytes: Uint8Array,
  record: OpenedRecord,
  checks: VerificationCheck[],
): void {
  const problems: string[] = [];
  const header = normalized.conversation;
  const attachments = normalized.attachments;
  if (
    normalized.schema !== NORMALIZED_SCHEMA_ID ||
    normalized.schemaVersion !== NORMALIZED_SCHEMA_VERSION ||
    header === undefined ||
    attachments === undefined
  ) {
    checks.push(check(
      "normalized:envelope",
      "fail",
      `Normalized Conversation.json is not a complete schema ${NORMALIZED_SCHEMA_VERSION} envelope (schema ${JSON.stringify(normalized.schema ?? null)}, version ${JSON.stringify(normalized.schemaVersion ?? null)})`,
    ));
    return;
  }
  const selected = selectActiveMessages(normalized).messages;
  const expected = expectReadingCopy(selected);

  if (header.source.rawSha256 !== sha256Bytes(rawBytes)) {
    problems.push("envelope source.rawSha256 is not the SHA-256 of the stored Raw bytes");
  }
  if (header.source.byteAuthority !== record.rawAuthority.byteAuthority) {
    problems.push(
      `envelope byteAuthority ${JSON.stringify(header.source.byteAuthority)} differs from the record's ${JSON.stringify(record.rawAuthority.byteAuthority)}`,
    );
  }
  const counts = header.counts;
  const comparisons: readonly (readonly [string, number, number])[] = [
    ["messages", counts.messages, normalized.messages.length],
    ["activePathMessages", counts.activePathMessages, selected.length],
    ["turns", counts.turns, expected.turnCount],
    ["attachments", counts.attachments, attachments.length],
  ];
  for (const [name, declared, actual] of comparisons) {
    if (declared !== actual) {
      problems.push(`envelope counts.${name} is ${String(declared)} but the file has ${String(actual)}`);
    }
  }
  if (header.activePath.length !== selected.length) {
    problems.push(
      `envelope activePath lists ${String(header.activePath.length)} message(s) but the active path has ${String(selected.length)}`,
    );
  } else {
    header.activePath.forEach((entry, index) => {
      const message = expected.entries[index];
      if (
        message === undefined ||
        entry.messageId !== message.message.messageId ||
        entry.messageNumber !== message.messageNumber ||
        entry.turnNumber !== message.turnNumber
      ) {
        problems.push(
          `envelope activePath entry ${String(index + 1)} (${entry.messageId}, message ${String(entry.messageNumber)}, turn ${String(entry.turnNumber)}) does not match the active path (message ${String(message?.messageNumber)}, turn ${String(message?.turnNumber)})`,
        );
      }
    });
  }

  const messageIds = new Set(normalized.messages.map((message) => message.messageId));
  const recordKeys = new Set<string>();
  for (const attachment of attachments) {
    for (const messageId of attachment.messageIds) {
      if (!messageIds.has(messageId)) {
        problems.push(`attachment ${String(attachment.originalName)} cites unknown message ${messageId}`);
      }
    }
    if (attachment.sha256 !== null && !/^[0-9a-f]{64}$/.test(attachment.sha256)) {
      problems.push(`attachment ${String(attachment.originalName)} has a malformed SHA-256`);
    }
    if (attachment.archivePath !== null && (attachment.archivePath.startsWith("/") || attachment.archivePath.split("/").includes(".."))) {
      problems.push(`attachment ${String(attachment.originalName)} has a non-archive-relative path ${attachment.archivePath}`);
    }
    if (attachment.providerId !== null) {
      recordKeys.add(attachment.providerId);
    }
  }
  for (const message of normalized.messages) {
    for (const block of message.content) {
      if (block.kind !== "file-attachment" && block.kind !== "image") {
        continue;
      }
      const providerId = block.asset.providerId;
      if (providerId !== null && !recordKeys.has(providerId)) {
        problems.push(`attachment ${providerId} is used by message ${message.messageId} but has no attachments[] record`);
      }
    }
  }
  checks.push(check(
    "normalized:envelope",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? `schema ${NORMALIZED_SCHEMA_VERSION} envelope agrees with the Raw bytes, the record and the reading-copy numbers`
      : problems.slice(0, 6).join("; "),
  ));
}

const PLACEHOLDER_MODEL_SLUG = /^(auto|default|unknown)$/i;

function usableSlug(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || PLACEHOLDER_MODEL_SLUG.test(trimmed) ? null : trimmed;
}

function extrasString(message: NormalizedMessage, key: string): string | null {
  const value = message.sourceExtras?.[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Spec 05 43.4 (REQ-OUT-031/036): the header summary is recomputed from the
 * Raw tree and the messages, never trusted. The active path is the chain of
 * `parent` links from the Raw `current_node`; counts and models come from that
 * chain and the tree linkage. Nothing here comes from a producer module.
 */
function compareTreeHeader(
  normalized: NormalizedConversation,
  raw: Record<string, unknown>,
  checks: VerificationCheck[],
): void {
  const header = normalized.conversation;
  if (header === undefined) {
    return;
  }
  const problems: string[] = [];
  const mapping = isRecord(raw.mapping) ? raw.mapping : null;
  const currentNode = typeof raw.current_node === "string" ? raw.current_node : null;
  if (mapping === null || currentNode === null) {
    checks.push(check(
      "normalized:tree-header",
      "fail",
      "the Raw conversation has no mapping or current_node to recompute the envelope header from",
    ));
    return;
  }
  const node = (id: string): Record<string, unknown> | null => {
    const value = mapping[id];
    return isRecord(value) ? value : null;
  };
  // Root-first chain of node ids from current_node (cycle-safe).
  const chain: string[] = [];
  const seen = new Set<string>();
  for (let id: string | null = currentNode; id !== null && !seen.has(id); ) {
    seen.add(id);
    chain.unshift(id);
    const parent: unknown = node(id)?.parent;
    id = typeof parent === "string" && parent.length > 0 ? parent : null;
  }

  if (header.counts.treeNodes !== Object.keys(mapping).length) {
    problems.push(
      `counts.treeNodes is ${String(header.counts.treeNodes)} but the Raw tree has ${String(Object.keys(mapping).length)} node(s)`,
    );
  }
  if (header.currentNodeId !== currentNode) {
    problems.push(
      `currentNodeId ${JSON.stringify(header.currentNodeId)} is not the Raw current_node ${JSON.stringify(currentNode)}`,
    );
  }

  const designation = readDesignation(normalized.sourceExtras);
  const designated = designation.status === "provider-designated";
  const selected = selectActiveMessages(normalized).messages;
  const nodeIdOf = (message: NormalizedMessage): string =>
    extrasString(message, "sourceNodeId") ?? message.messageId;

  header.activePath.forEach((entry, index) => {
    const message = selected[index];
    if (message !== undefined && entry.nodeId !== nodeIdOf(message)) {
      problems.push(
        `activePath entry ${String(index + 1)} nodeId ${entry.nodeId} is not the source node ${nodeIdOf(message)} of message ${message.messageId}`,
      );
    }
  });
  if (designated) {
    const withMessage = new Set(selected.map((message) => nodeIdOf(message)));
    const expectedNodes = chain.filter((id) => withMessage.has(id));
    const declared: string[] = [];
    for (const entry of header.activePath) {
      if (declared[declared.length - 1] !== entry.nodeId) {
        declared.push(entry.nodeId);
      }
    }
    if (declared.join("\n") !== expectedNodes.join("\n")) {
      problems.push(
        `activePath nodes ${JSON.stringify(declared)} are not the Raw current_node chain ${JSON.stringify(expectedNodes)}`,
      );
    }
  }

  // Alternate branches: subtrees that leave the active chain (spec 05 43.9).
  let branches = 0;
  if (designated) {
    const active = new Set(chain);
    const byNode = new Map<string, NormalizedMessage>();
    for (const message of normalized.messages) {
      const id = extrasString(message, "sourceNodeId");
      if (id !== null && !byNode.has(id)) {
        byNode.set(id, message);
      }
    }
    for (const [id, message] of byNode) {
      const parent = extrasString(message, "parentNodeId");
      if (!active.has(id) && (parent === null || active.has(parent) || !byNode.has(parent))) {
        branches += 1;
      }
    }
  }
  if (header.counts.alternateBranches !== branches) {
    problems.push(
      `counts.alternateBranches is ${String(header.counts.alternateBranches)} but the tree has ${String(branches)}`,
    );
  }

  // Models: distinct resolved slugs on the active path, first use first.
  const models: string[] = [];
  for (const message of selected) {
    const rawMessage = node(nodeIdOf(message))?.message;
    const metadata = isRecord(rawMessage) && isRecord(rawMessage.metadata) ? rawMessage.metadata : null;
    const slug =
      usableSlug(metadata?.resolved_model_slug) ??
      usableSlug(metadata?.model_slug) ??
      usableSlug(message.sourceExtras?.modelSlug);
    if (slug !== null && !models.includes(slug)) {
      models.push(slug);
    }
  }
  if (header.models.join("\n") !== models.join("\n")) {
    problems.push(
      `models ${JSON.stringify(header.models)} are not the distinct resolved models in first-use order ${JSON.stringify(models)}`,
    );
  }
  checks.push(check(
    "normalized:tree-header",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? "tree node and branch counts, current node, active-path nodes and models agree with the Raw tree"
      : problems.slice(0, 6).join("; "),
  ));
}

/** Keys the published, closed schema allows at one object level. */
interface ClosedSchemaNode {
  readonly $ref?: string;
  readonly anyOf?: readonly ClosedSchemaNode[];
  readonly type?: string;
  readonly additionalProperties?: unknown;
  readonly properties?: Record<string, ClosedSchemaNode>;
  readonly items?: ClosedSchemaNode;
}

/** Levels the runtime check keeps open; the qualification-time schema run covers them. */
const OPEN_ENVELOPE_KEYS = new Set(["messages", "nonMessageObjects", "sourceExtras"]);

/**
 * Spec 05 43.4: the published schema is closed (additionalProperties false)
 * for the envelope, header, its nested objects and attachment records. This
 * walks the Normalized JSON against that published contract and reports any
 * key the schema does not allow. It is not a general JSON Schema engine, and
 * it reads only the schema object, never a producer.
 */
function closedKeyProblems(
  value: unknown,
  schema: ClosedSchemaNode,
  defs: Readonly<Record<string, ClosedSchemaNode>>,
  path: string,
  out: string[],
): void {
  let node = schema;
  if (node.$ref !== undefined) {
    const resolved = defs[node.$ref.replace("#/$defs/", "")];
    if (resolved === undefined) {
      return;
    }
    node = resolved;
  }
  if (node.anyOf !== undefined) {
    const wantsObject = isRecord(value);
    const wantsArray = Array.isArray(value);
    const branch = node.anyOf.find((candidate) => {
      const resolved = candidate.$ref === undefined ? candidate : defs[candidate.$ref.replace("#/$defs/", "")];
      return wantsObject
        ? resolved?.type === "object" && resolved.properties !== undefined
        : wantsArray && resolved?.type === "array";
    });
    if (branch !== undefined) {
      closedKeyProblems(value, branch, defs, path, out);
    }
    return;
  }
  if (Array.isArray(value) && node.type === "array" && node.items !== undefined) {
    value.forEach((item, index) => closedKeyProblems(item, node.items as ClosedSchemaNode, defs, `${path}[${String(index)}]`, out));
    return;
  }
  if (
    isRecord(value) &&
    node.type === "object" &&
    node.additionalProperties === false &&
    node.properties !== undefined
  ) {
    const allowed = node.properties;
    for (const key of Object.keys(value)) {
      const child = allowed[key];
      if (child === undefined) {
        out.push(`${path === "" ? "" : path + "."}${key} is not allowed by the published schema`);
      } else if (!(path === "" && OPEN_ENVELOPE_KEYS.has(key))) {
        closedKeyProblems(value[key], child, defs, path === "" ? key : `${path}.${key}`, out);
      }
    }
  }
}

function compareClosedKeys(normalizedBytes: Uint8Array, checks: VerificationCheck[]): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeUtf8(normalizedBytes));
  } catch {
    return;
  }
  const schema = NORMALIZED_CONVERSATION_JSON_SCHEMA as unknown as ClosedSchemaNode & {
    readonly $defs: Record<string, ClosedSchemaNode>;
  };
  const problems: string[] = [];
  closedKeyProblems(parsed, schema, schema.$defs, "", problems);
  checks.push(check(
    "normalized:closed-keys",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? "the envelope, header, nested header objects and attachment records carry only keys the published schema allows"
      : problems.slice(0, 6).join("; "),
  ));
}

/**
 * Spec 05 43.4: attachment byteSize and sha256 are filled from the stored
 * bytes, so the Normalized file, the index and _record.json agree. The
 * authoritative stored evidence (accepted VERIFIED index rows, whose size and
 * hash were measured from the stored bytes) is supplied by the caller; with no
 * evidence there is nothing to compare and the check says so.
 */
function compareAttachmentEvidence(
  normalized: NormalizedConversation,
  stored: ReadonlyMap<string, StoredAttachmentEvidence> | undefined,
  checks: VerificationCheck[],
): void {
  if (stored === undefined || stored.size === 0) {
    checks.push(check(
      "normalized:attachment-evidence",
      "pass",
      "no accepted stored attachment evidence was supplied; attachment size and hash were not compared",
    ));
    return;
  }
  const problems: string[] = [];
  const records = new Map(
    (normalized.attachments ?? [])
      .filter((attachment) => attachment.providerId !== null)
      .map((attachment) => [attachment.providerId as string, attachment] as const),
  );
  for (const [providerId, evidence] of stored) {
    const record = records.get(providerId);
    if (record === undefined) {
      problems.push(`accepted stored attachment ${providerId} has no attachments[] record`);
      continue;
    }
    if (record.byteSize !== evidence.byteSize) {
      problems.push(`attachment ${providerId} byteSize ${String(record.byteSize)} differs from the stored ${String(evidence.byteSize)}`);
    }
    if (record.sha256 !== evidence.sha256) {
      problems.push(`attachment ${providerId} sha256 differs from the stored bytes' hash`);
    }
    if (evidence.archivePath !== null && record.archivePath !== evidence.archivePath) {
      problems.push(`attachment ${providerId} archivePath ${String(record.archivePath)} differs from the index path ${evidence.archivePath}`);
    }
  }
  checks.push(check(
    "normalized:attachment-evidence",
    problems.length === 0 ? "pass" : "fail",
    problems.length === 0
      ? `attachment size, hash and path agree with the accepted stored evidence (${String(stored.size)})`
      : problems.slice(0, 6).join("; "),
  ));
}

function compareSourceCompleteness(
  source: CoreSourceCompletenessInput | null,
  checks: VerificationCheck[],
): boolean {
  if (source === null) {
    checks.push(check(
      "source-completeness",
      "fail",
      "source completeness evidence was not supplied, so clean verified-complete is blocked",
    ));
    return false;
  }
  const paginationProofs =
    source.paginationProofs ??
    (source.paginationProof === null
      ? Object.freeze([] as PaginationProof[])
      : Object.freeze([
          source.paginationProof,
        ]));
  const paginationRequired =
    source.paginationRequired === true;
  const paginationOk =
    paginationProofs.length === 0
      ? !paginationRequired
      : paginationProofs.every(
          paginationTerminationProven,
        );
  const classifiedComplete =
    source.completenessState === "COMPLETE" &&
    source.trustClass === "structured-complete";
  if (!classifiedComplete || !paginationOk) {
    const paginationDetail =
      paginationProofs.length === 0
        ? paginationRequired
          ? "required pagination proof missing"
          : "no pagination proof"
        : paginationProofs
            .map(
              (proof) =>
                `pagination ${proof.state}/${String(proof.terminationReason)}`,
            )
            .join(", ");
    checks.push(check(
      "source-completeness",
      "fail",
      `source ${source.trustClass}/${source.completenessState} with ${paginationDetail} cannot be labeled verified-complete; renderer success does not upgrade it`,
    ));
    return false;
  }
  checks.push(check(
    "source-completeness",
    "pass",
    paginationProofs.length === 0
      ? "structured-complete source is explicitly non-paginated"
      : "structured-complete source has explicit pagination termination",
  ));
  return true;
}

function compareOutputs(
  normalized: NormalizedConversation,
  humans: ReadonlyMap<string, OpenedHumanOutput>,
  title: string | null,
  checks: VerificationCheck[],
): void {
  const selected = selectActiveMessages(normalized);
  const expected = expectReadingCopy(selected.messages);
  const numbered = expected.entries;
  const userNumbers = numbered
    .filter((entry) => entry.message.role.role === "user")
    .map((entry) => entry.messageNumber);
  const expectedTurns = Array.from({ length: expected.turnCount }, (_, index) => index + 1);
  const regions = representativeIndexes(numbered.length);
  const needles = coverageNeedles(normalized, selected.messages);
  const readingEvidence = needles
    .filter((needle) => needle.profiles.includes("standard"))
    .map((needle) => needle.text);
  if (title !== null) {
    readingEvidence.push(title);
  }

  for (const output of humans.values()) {
    const key = `${output.profile}:${output.format}`;
    const reading = output.profile === "standard";
    const searchable = output.format === "markdown"
      ? unescapeMarkdown(output.text)
      : output.text;
    // Reading copies number turns ("## You · N" / bookmark turn-N); Full
    // Fidelity numbers every active-path message ("### Message N").
    const renderedNumbers = reading
      ? output.format === "markdown"
        ? markdownNumbers(output.text, READING_MARKDOWN_TURN)
        : output.turnBookmarks
      : markdownNumbers(output.text, /^### Message (\d+)$/);
    const expectedNumbers = reading
      ? expectedTurns
      : numbered.map((entry) => entry.messageNumber);
    checks.push(check(
      `count:${reading ? "turns" : "messages"}:${key}`,
      sameNumbers(renderedNumbers, expectedNumbers) ? "pass" : "fail",
      sameNumbers(renderedNumbers, expectedNumbers)
        ? `rendered ${reading ? "turn" : "message"} numbers match the source (${String(expectedNumbers.length)})`
        : `rendered ${reading ? "turn" : "message"} numbers ${JSON.stringify(renderedNumbers)} do not match the source ${JSON.stringify(expectedNumbers)}`,
    ));
    if (!reading) {
      const promptNumbers = markdownNumbers(output.text, /^### (?:Turn \d+|Before first turn) · \[Message (\d+)\]/);
      checks.push(check(
        `count:prompts:${key}`,
        sameNumbers(promptNumbers, userNumbers) ? "pass" : "fail",
        sameNumbers(promptNumbers, userNumbers)
          ? `Prompt Index covers every selected user message (${String(userNumbers.length)})`
          : `Prompt Index message numbers ${JSON.stringify(promptNumbers)} do not match selected user messages ${JSON.stringify(userNumbers)}`,
      ));
    }

    const renderedSet = new Set(renderedNumbers);
    const isPresent = (entry: (typeof numbered)[number]): boolean =>
      reading
        ? !entry.visible || entry.turnNumber === null || renderedSet.has(entry.turnNumber)
        : containsIdToken(searchable, entry.message.messageId);
    const describe = (entry: (typeof numbered)[number]): string =>
      reading ? `turn ${String(entry.turnNumber)}` : entry.message.messageId;

    for (const region of regions) {
      const entry = numbered[region.index];
      if (entry === undefined) {
        continue;
      }
      const present = isPresent(entry);
      checks.push(check(
        `region:${region.name}:${key}`,
        present ? "pass" : "fail",
        present
          ? `${region.name} message ${describe(entry)} is present`
          : `${region.name} message ${describe(entry)} is absent; a leading prefix or recent-turn excerpt is not full coverage`,
      ));
    }

    const missing = numbered.filter((entry) => !isPresent(entry));
    checks.push(check(
      `coverage:message-ids:${key}`,
      missing.length === 0 ? "pass" : "fail",
      missing.length === 0
        ? reading
          ? "every visible turn is present"
          : "every selected message id is present"
        : `missing ${reading ? "turns" : "message ids"}: ${missing.map(describe).join(", ")}`,
    ));

    const applicable = needles.filter((needle) =>
      needle.profiles.includes(output.profile) &&
      (needle.formats === undefined || needle.formats.includes(output.format)),
    );
    const missingNeedles = applicable.filter(
      (needle) => !containsNeedle(output, needle.text),
    );
    checks.push(check(
      `coverage:evidence:${key}`,
      missingNeedles.length === 0 ? "pass" : "fail",
      missingNeedles.length === 0
        ? `required ${output.profile} evidence strings are present (${String(applicable.length)})`
        : `missing evidence: ${missingNeedles.slice(0, 5).map((needle) => needle.label).join(", ")}`,
    ));

    if (reading) {
      // REQ-OUT-028/036: catalogued noise never appears in a reading copy.
      const noise = READING_NOISE_PATTERNS.filter((entry) =>
        entry.label === "provider citation marker" ? output.proseHasCitationNoise : entry.pattern.test(output.text),
      ).map((entry) => entry.label);
      const leakedIds = numbered
        .filter((entry) => entry.message.messageId.length >= 8 && containsIdToken(output.text, entry.message.messageId))
        .map((entry) => entry.message.messageId);
      if (leakedIds.length > 0) {
        noise.push(`message identifiers (${leakedIds.slice(0, 3).join(", ")})`);
      }
      checks.push(check(
        `profile:noise:${key}`,
        noise.length === 0 ? "pass" : "fail",
        noise.length === 0
          ? "the reading copy contains no catalogued noise"
          : `the reading copy contains catalogued noise: ${noise.join("; ")}`,
      ));

      // Positive coverage tolerates renderer transformations and treats
      // punctuation-only source as covered. Neither proves an auxiliary leak.
      const outputText = normalizeEvidenceText(output.text);
      const unescapedText = output.format === "markdown"
        ? normalizeEvidenceText(unescapeMarkdown(output.text))
        : outputText;
      const leaks = needles.filter((needle) => {
        if (needle.identifier === true || needle.profiles.length !== 1 ||
            needle.profiles[0] !== "full-fidelity") return false;
        const literal = normalizeEvidenceText(output.format === "docx"
          ? xmlSafeText(needle.text)
          : needle.text);
        if (lettersAndDigits(literal).length < 12 ||
            (!outputText.includes(literal) && !unescapedText.includes(literal))) return false;
        // An answer may legitimately quote text also present in tool output.
        return !readingEvidence.some((text) =>
          normalizeEvidenceText(text).includes(literal) ||
          normalizeEvidenceText(visibleMarkdownText(text)).includes(literal));
      });
      if (leaks.length > 0) {
        checks.push(check(
          `profile:auxiliary-leak:${key}`,
          "warn",
          `standard output contains full-fidelity-only evidence (${leaks.slice(0, 3).map((needle) => needle.label).join(", ")}); this is not a coverage loss`,
        ));
      }
    }
  }

  if (title !== null) {
    for (const output of humans.values()) {
      const present = containsNeedle(output, title);
      checks.push(check(
        `title:${output.profile}:${output.format}`,
        present ? "pass" : "fail",
        present
          ? "conversation title is present"
          : "conversation title is absent from the reopened output",
      ));
    }
  }
}

interface CoverageNeedle {
  readonly label: string;
  readonly text: string;
  readonly profiles: readonly HumanProfile[];
  /** Restricts the needle to one format (an image name is visible in Markdown, not as DOCX text). */
  readonly formats?: readonly HumanFormat[];
  /** Provider identifiers (message ids): short tokens that are not auxiliary content. */
  readonly identifier?: boolean;
}

function coverageNeedles(
  conversation: NormalizedConversation,
  selected: readonly NormalizedMessage[],
): readonly CoverageNeedle[] {
  const needles: CoverageNeedle[] = [];
  const push = (
    label: string,
    text: string | null,
    profiles: readonly HumanProfile[],
  ): void => {
    if (text === null || text.length === 0) {
      return;
    }
    needles.push({ label, text, profiles });
  };
  const full: readonly HumanProfile[] = ["full-fidelity"];
  for (const message of selected) {
    if (message.messageId.length > 0) {
      needles.push({ label: `message ${message.messageId}`, text: message.messageId, profiles: full, identifier: true });
    }
    for (const [index, block] of message.content.entries()) {
      pushBlock(needles, `${message.messageId}#${String(index)}`, message, block);
    }
  }
  for (const [index, object] of conversation.nonMessageObjects.entries()) {
    push(
      `non-message ${String(index)} title`,
      object.title,
      full,
    );
    push(
      `non-message ${String(index)} type`,
      object.sourceType,
      full,
    );
    for (const value of jsonStrings(object.rawPayload)) {
      push(`non-message ${String(index)} payload`, value, full);
    }
  }
  return Object.freeze(needles);
}

function pushBlock(
  needles: CoverageNeedle[],
  label: string,
  message: NormalizedMessage,
  block: NormalizedContentBlock,
): void {
  const reading = expectedReadingBlock(message, block);
  const both: readonly HumanProfile[] = ["standard", "full-fidelity"];
  const full: readonly HumanProfile[] = ["full-fidelity"];
  const profiles = reading ? both : full;
  const push = (suffix: string, text: string | null, only?: readonly HumanProfile[], formats?: readonly HumanFormat[]): void => {
    if (text === null || text.length === 0) {
      return;
    }
    needles.push({
      label: `${label} ${suffix}`,
      text,
      profiles: only ?? profiles,
      ...(formats === undefined ? {} : { formats }),
    });
  };
  switch (block.kind) {
    case "text":
      if (reading && message.role.role !== "user") {
        // The reading copy shows the reply without provider markup.
        const shown = expectedReplyText(block.text);
        pushSemanticTextEvidence(needles, label + " text", block.text, full);
        pushSemanticTextEvidence(needles, label + " reading-text", shown, ["standard"]);
      } else {
        pushSemanticTextEvidence(needles, label + " text", block.text, profiles);
      }
      break;
    case "code": {
      push("code", block.code, full);
      const canvas = reading ? expectedCanvasContent(message, block) : null;
      if (canvas !== null) {
        pushSemanticTextEvidence(needles, label + " canvas", canvas, ["standard"]);
      }
      break;
    }
    case "execution-output":
      push("execution", block.output);
      break;
    case "file-attachment":
    case "video-realtime-media-reference":
      push("asset", block.asset.originalName);
      if (block.asset.sourceId !== null && block.asset.sourceId.length > 0) {
        needles.push({ label: `${label} asset-id`, text: block.asset.sourceId, profiles: full, identifier: true });
      }
      break;
    case "image":
      // A reading-copy DOCX shows the picture itself; its name is visible
      // text only in Markdown (alt text) and in Full Fidelity.
      push("asset", block.asset.originalName, full);
      if (reading) {
        push("asset", block.asset.originalName, ["standard"], ["markdown"]);
      }
      if (block.asset.sourceId !== null && block.asset.sourceId.length > 0) {
        needles.push({ label: `${label} asset-id`, text: block.asset.sourceId, profiles: full, identifier: true });
      }
      break;
    case "audio-transcription":
      if (block.transcript !== null) {
        pushSemanticTextEvidence(
          needles,
          label + " transcript",
          block.transcript,
          profiles,
        );
      }
      push("asset", block.asset?.originalName ?? null);
      break;
    case "citation-reference":
      push("citation-title", block.reference.title);
      if (block.reference.sourceId !== null && block.reference.sourceId.length > 0) {
        needles.push({ label: `${label} citation-id`, text: block.reference.sourceId, profiles: full, identifier: true });
      }
      break;
    case "search-source-group":
      push("query", block.query);
      for (const source of block.sources) {
        push("source-title", source.title);
      }
      break;
    case "tool-call":
      push("tool", block.toolName);
      break;
    case "tool-result":
      push("tool", block.toolName);
      break;
    case "artifact":
      push("artifact-title", block.title);
      push("artifact-type", block.sourceType, full);
      break;
    case "deep-research":
      push("research-title", block.title);
      if (block.content !== null) {
        for (const line of block.content.split("\n")) {
          push("research-line", line.trim().replace(/^#{1,6}\s+/, ""));
        }
      }
      for (const source of block.sources) {
        push("research-source", source.title);
      }
      for (const value of activityStrings(block.rawPayload)) {
        needles.push({
          label: `${label} research-activity`,
          text: value,
          profiles: full,
        });
      }
      break;
    case "reasoning-summary":
      pushSemanticTextEvidence(
        needles,
        label + " reasoning",
        block.summary,
        profiles,
      );
      break;
    case "unknown":
      push("unknown-type", block.sourceType);
      for (const value of jsonStrings(block.raw)) {
        push("unknown-payload", value);
      }
      break;
    default: {
      const unreachable: never = block;
      void unreachable;
    }
  }
}

function tableDelimiterLine(
  line: string,
): boolean {
  const trimmed =
    line.trim();
  if (
    !trimmed.includes("|")
  ) {
    return false;
  }
  const cells =
    trimmed
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map(
        (cell) =>
          cell.trim(),
      );
  return (
    cells.length >= 2 &&
    cells.every(
      (cell) =>
        /^:?-{3,}:?$/.test(
          cell,
        ),
    )
  );
}

function semanticTableCells(
  line: string,
): readonly string[] {
  const trimmed =
    line.trim();
  const body =
    trimmed
      .replace(/^\|/, "")
      .replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  let escaped = false;
  for (const character of body) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }
    if (character === "\\") {
      current += character;
      escaped = true;
      continue;
    }
    if (character === "|") {
      const value =
        current.trim();
      if (value.length > 0) {
        cells.push(value);
      }
      current = "";
      continue;
    }
    current += character;
  }
  const tail =
    current.trim();
  if (tail.length > 0) {
    cells.push(tail);
  }
  return Object.freeze(
    cells,
  );
}

function semanticTableRow(
  lines: readonly string[],
  index: number,
): boolean {
  const line =
    lines[index] ?? "";
  if (!line.includes("|")) {
    return false;
  }

  for (
    let cursor =
      index - 1;
    cursor >= 0;
    cursor -= 1
  ) {
    const previous =
      lines[cursor] ?? "";
    if (
      previous.trim().length ===
      0
    ) {
      break;
    }
    if (
      tableDelimiterLine(
        previous,
      )
    ) {
      return true;
    }
    if (
      !previous.includes("|")
    ) {
      break;
    }
  }

  return (
    index + 1 <
      lines.length &&
    tableDelimiterLine(
      lines[index + 1] ?? "",
    )
  );
}

function stripStructuralPrefix(
  line: string,
): string {
  return line
    .trim()
    .replace(
      /^#{1,6}\s+/,
      "",
    )
    .replace(
      /^>\s?/,
      "",
    )
    .replace(
      /^[-+*]\s+/,
      "",
    )
    .replace(
      /^\d{1,9}[.)]\s+/,
      "",
    )
    .trim();
}

function pushSemanticTextEvidence(
  needles: CoverageNeedle[],
  label: string,
  text: string,
  profiles:
    readonly HumanProfile[],
): void {
  const lines =
    text.replace(
      /\r\n?/g,
      "\n",
    ).split("\n");

  // Lines inside a multi-line display-math block are LaTeX source: visible
  // in Markdown, but a DOCX carries them as native Office Math.
  let inDisplayMath = false;
  for (
    let index = 0;
    index < lines.length;
    index += 1
  ) {
    const line =
      lines[index] ?? "";
    const trimmed =
      line.trim();
    if (trimmed === "$$" || trimmed === "\\[" || trimmed === "\\]") {
      inDisplayMath = trimmed === "$$" ? !inDisplayMath : trimmed === "\\[";
      continue;
    }
    if (inDisplayMath) {
      if (trimmed.length > 0) {
        needles.push({ label: label + " math " + String(index + 1), text: trimmed, profiles, formats: ["markdown"] });
      }
      continue;
    }
    if (
      trimmed.length === 0 ||
      /^([-*_])(?:\s*\1){2,}$/.test(
        trimmed,
      )
    ) {
      continue;
    }

    if (
      tableDelimiterLine(
        line,
      )
    ) {
      continue;
    }

    if (
      semanticTableRow(
        lines,
        index,
      )
    ) {
      for (
        const [
          cellIndex,
          cell,
        ] of
          semanticTableCells(
            line,
          ).entries()
      ) {
        const semantic =
          stripStructuralPrefix(
            cell,
          );
        if (
          semantic.length === 0
        ) {
          continue;
        }
        needles.push({
          label:
            label +
            " table-cell " +
            String(
              cellIndex + 1,
            ),
          text: semantic,
          profiles,
        });
      }
      continue;
    }

    const semantic =
      stripStructuralPrefix(
        line,
      );
    if (
      semantic.length === 0
    ) {
      continue;
    }
    needles.push({
      label:
        label +
        " line " +
        String(index + 1),
      text: semantic,
      profiles,
    });
  }
}

function activityStrings(
  payload: NormalizedJsonValue | null,
): readonly string[] {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return [];
  }
  const values: string[] = [];
  for (const [key, value] of Object.entries(payload)) {
    if (!ACTIVITY_KEYS.has(key.toLowerCase().replace(/[_-]/g, ""))) {
      continue;
    }
    values.push(...jsonStrings(value));
  }
  return values;
}

function jsonStrings(value: NormalizedJsonValue): readonly string[] {
  if (typeof value === "string") {
    return value.length === 0 ? [] : [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => jsonStrings(item));
  }
  if (value !== null && typeof value === "object") {
    return Object.values(value).flatMap((item) => jsonStrings(item));
  }
  return [];
}

function representativeIndexes(
  count: number,
): readonly { readonly name: "opening" | "middle" | "trailing"; readonly index: number }[] {
  if (count <= 0) {
    return [];
  }
  const regions: { name: "opening" | "middle" | "trailing"; index: number }[] = [
    { name: "opening", index: 0 },
  ];
  if (count >= 3) {
    regions.push({ name: "middle", index: Math.floor((count - 1) / 2) });
  }
  regions.push({ name: "trailing", index: count - 1 });
  return regions;
}

function normalizeEvidenceText(
  text: string,
): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*\|\s*/g, "|")
    .trim();
}

function containsNeedle(
  output: OpenedHumanOutput,
  needle: string,
): boolean {
  const outputText =
    output.format === "markdown"
      ? unescapeMarkdown(
          output.text,
        )
      : output.text;
  const needleText =
    output.format === "markdown"
      ? unescapeMarkdown(
          needle,
        )
      : xmlSafeText(
          needle,
        );
  const normalizedNeedle =
    normalizeEvidenceText(
      needleText,
    );
  if (
    normalizedNeedle.length ===
    0
  ) {
    return true;
  }
  const normalizedOutput =
    normalizeEvidenceText(
      outputText,
    );
  if (
    normalizedOutput.includes(
      normalizedNeedle,
    )
  ) {
    return true;
  }
  // Source text is literal: the Markdown renderer escapes every source
  // backslash, so reopened output (after unescaping) carries the literal
  // source backslashes. Unescaping the needle as well would drop them
  // (e.g. a source "\*" would be sought as "*"), so also accept the literal
  // source needle. Math segments are emitted unescaped and stay covered by
  // the unescaped-needle comparison above.
  if (output.format === "markdown") {
    const literalNeedle =
      normalizeEvidenceText(
        needle,
      );
    if (
      literalNeedle.length > 0 &&
      normalizedOutput.includes(
        literalNeedle,
      )
    ) {
      return true;
    }
    // Round 9: assistant Markdown is passed through with documented
    // containment (LaTeX delimiters as $/$$, nested heading levels, HTML tags
    // shown as text, provider citation markers made readable). Those change
    // punctuation only, so the letters and digits of every source line must
    // still appear in order.
    const lettersNeedle = lettersAndDigits(needle);
    if (lettersNeedle.length === 0) {
      // A punctuation-only line (a setext underline, `\[`, `---`) carries no
      // visible text; ATX headings and $$ fences replace it.
      return true;
    }
    const outputLetters = lettersAndDigits(decodeEntities(outputText));
    return (
      outputLetters.includes(lettersNeedle) ||
      outputLetters.includes(lettersAndDigits(visibleMarkdownText(needle)))
    );
  }
  // Round 9: DOCX renders assistant Markdown as Word formatting, so the
  // Markdown punctuation (**, #, |, $) is not text; letters and digits stay.
  // A punctuation-only source line (a lone `\[`, `---`, `|---|`) is pure
  // formatting and has no visible text to find.
  const outputLetters = lettersAndDigits(outputText);
  // Equations are native Office Math, so the text on either side of each
  // formula is a separate run of document text: each segment must be present.
  const segments = withoutMath(needle).split(MATH_GAP);
  return segments.every((segment) => {
    const lettersNeedle = lettersAndDigits(xmlSafeText(segment));
    if (lettersNeedle.length === 0 || outputLetters.includes(lettersNeedle)) {
      return true;
    }
    // Link destinations, titles and task markers are not visible document
    // text; compare against the independently parsed visible text instead.
    const visible = lettersAndDigits(xmlSafeText(visibleMarkdownText(segment)));
    return visible.length === 0 || outputLetters.includes(visible);
  });
}

const MATH_GAP = "\u0000";

/** Removes $..$, $$..$$, \(..\) and \[..\] math, which a DOCX carries as Office Math. */
function withoutMath(text: string): string {
  return text
    .replace(/\$\$[\s\S]*?\$\$/g, MATH_GAP)
    .replace(/\\\[[\s\S]*?\\\]/g, MATH_GAP)
    .replace(/\\\([\s\S]*?\\\)/g, MATH_GAP)
    .replace(/\$[^$\n]+\$/g, MATH_GAP);
}

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#160;/g, " ")
    .replace(/&amp;/g, "&");
}

/** Visible text of one source Markdown line, parsed with mdast + GFM. */
function visibleMarkdownText(line: string): string {
  let tree: unknown;
  try {
    // Evidence lines may arrive without their list marker; a leading GFM
    // task box is a checkbox glyph in the document, not text.
    // Footnote labels are renumbered/scoped by renderers (BUG-R9-19).
    const visibleLine = line
      .replace(/^(\s*(?:[-*+]|\d+[.)])?\s*)\[[ xX]\]\s/u, "$1")
      .replace(/\[\^[^\]\s]+\]/gu, "");
    tree = fromMarkdown(visibleLine, {
      extensions: [gfm()],
      mdastExtensions: [gfmFromMarkdown()],
    });
  } catch {
    return line;
  }
  const parts: string[] = [];
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== "object") {
      return;
    }
    const record = node as { type?: string; value?: unknown; alt?: unknown; children?: unknown };
    if (
      (record.type === "text" || record.type === "inlineCode" ||
        record.type === "code" || record.type === "html") &&
      typeof record.value === "string"
    ) {
      parts.push(record.value);
    }
    if (record.type === "image" && typeof record.alt === "string") {
      parts.push(record.alt);
    }
    if (Array.isArray(record.children)) {
      for (const child of record.children) {
        walk(child);
      }
    }
  };
  walk(tree);
  return parts.join(" ");
}

function lettersAndDigits(text: string): string {
  return text.replace(/[^\p{L}\p{N}]+/gu, "");
}

function sameNumbers(actual: readonly number[], expected: readonly number[]): boolean {
  if (actual.length !== expected.length) {
    return false;
  }
  return actual.every((value, index) => value === expected[index]);
}

function markdownNumbers(text: string, pattern: RegExp): number[] {
  const numbers: number[] = [];
  for (const line of text.split("\n")) {
    const match = pattern.exec(line.trim());
    const value = match?.[1];
    if (value !== undefined) {
      numbers.push(Number(value));
    }
  }
  return numbers;
}

function paragraphNumbers(
  paragraphs: readonly string[],
  pattern: RegExp,
): number[] {
  const numbers: number[] = [];
  for (const paragraph of paragraphs) {
    const match = pattern.exec(paragraph.trim());
    const value = match?.[1];
    if (value !== undefined) {
      numbers.push(Number(value));
    }
  }
  return numbers;
}

function selectActiveMessages(
  conversation: NormalizedConversation,
): { readonly messages: readonly NormalizedMessage[] } {
  const designation = readDesignation(conversation.sourceExtras);
  if (designation.status !== "provider-designated") {
    return { messages: conversation.messages };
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
  return { messages: selected };
}

function readDesignation(
  extras: NormalizedJsonObject | null,
):
  | {
      readonly status: "provider-designated";
      readonly activePathNodeIds: readonly string[];
    }
  | { readonly status: "not-designated" }
  | { readonly status: "unusable" } {
  if (extras === null || !Object.hasOwn(extras, "branchTree")) {
    return { status: "not-designated" };
  }
  const branchTree = jsonObject(extras.branchTree);
  if (branchTree === null) {
    return { status: "unusable" };
  }
  const currentNodeId = optionalString(branchTree.currentNodeId);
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
    activePathNodeIds: activePath.filter(
      (item): item is string => typeof item === "string",
    ),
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

async function openHumanOutputs(
  opened: ReadonlyMap<string, Uint8Array>,
  checks: VerificationCheck[],
): Promise<Map<string, OpenedHumanOutput>> {
  const outputs = new Map<string, OpenedHumanOutput>();
  const specs: readonly {
    readonly path: string;
    readonly profile: HumanProfile;
    readonly format: HumanFormat;
  }[] = [
    { path: STANDARD_MARKDOWN_PATH, profile: "standard", format: "markdown" },
    { path: FULL_MARKDOWN_PATH, profile: "full-fidelity", format: "markdown" },
    { path: STANDARD_DOCX_PATH, profile: "standard", format: "docx" },
  ];
  for (const spec of specs) {
    const bytes = opened.get(spec.path);
    if (bytes === undefined) {
      continue;
    }
    try {
      const xml = spec.format === "docx" ? await zipEntryText(bytes, "word/document.xml") : "";
      const rawText = spec.format === "markdown" ? decodeUtf8(bytes) : docxVisibleText(xml);
      const text = spec.format === "markdown" && spec.profile === "standard"
        ? withoutReadingCitationLinks(rawText) : rawText;
      const paragraphs = spec.format === "docx"
        ? text.split("\n")
        : [];
      const turnBookmarks = spec.format === "docx"
        ? [...xml.matchAll(/<w:bookmarkStart\b[^>]*w:name="turn-(\d+)"/g)].map((match) => Number(match[1]))
        : [];
      outputs.set(spec.path, {
        profile: spec.profile,
        format: spec.format,
        text,
        paragraphs,
        proseHasCitationNoise: spec.profile === "standard" && proseHasCitationNoise(spec.format, text, xml),
        turnBookmarks,
      });
      checks.push(check(
        `reopen:${spec.path}`,
        "pass",
        `${spec.path} text was reopened without a producer renderer`,
      ));
    } catch (error) {
      checks.push(check(
        `reopen:${spec.path}`,
        "fail",
        error instanceof Error ? error.message : "output could not be reopened",
      ));
    }
  }
  return outputs;
}

function readRawObject(
  bytes: Uint8Array,
  checks: VerificationCheck[],
): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(decodeUtf8(bytes)) as unknown;
    if (!isRecord(parsed)) {
      throw new Error("raw conversation JSON must be an object");
    }
    checks.push(check("reopen:raw", "pass", "raw JSON was reopened"));
    return parsed;
  } catch (error) {
    checks.push(check(
      "reopen:raw",
      "fail",
      error instanceof Error ? error.message : "raw JSON could not be reopened",
    ));
    return null;
  }
}

function readNormalized(
  bytes: Uint8Array,
  checks: VerificationCheck[],
): NormalizedConversation | null {
  try {
    const parsed = parseNormalizedConversation(decodeUtf8(bytes));
    checks.push(check(
      "reopen:normalized",
      "pass",
      "normalized JSON was reopened through the public normalized contract",
    ));
    return parsed;
  } catch (error) {
    checks.push(check(
      "reopen:normalized",
      "fail",
      error instanceof Error
        ? error.message
        : "normalized JSON could not be reopened",
    ));
    return null;
  }
}

function readRecord(
  bytes: Uint8Array,
  checks: VerificationCheck[],
): OpenedRecord | null {
  try {
    const parsed = JSON.parse(decodeUtf8(bytes)) as unknown;
    if (!isRecord(parsed)) {
      throw new Error("record JSON must be an object");
    }
    const conversationId = optionalString(parsed.conversationId);
    const raw = jsonObject(parsed.raw);
    const normalized = jsonObject(parsed.normalized);
    if (
      conversationId === null ||
      raw === null ||
      normalized === null ||
      typeof parsed.messageCount !== "number"
    ) {
      throw new Error("record is missing conversation identity or hash sections");
    }
    const transcripts = [
      ...readTranscripts(parsed.markdownTranscripts),
      ...readTranscripts(parsed.docxTranscripts),
    ];
    checks.push(check("reopen:record", "pass", "record JSON was reopened"));
    return {
      conversationId,
      title: optionalString(parsed.title),
      messageCount: parsed.messageCount,
      verificationStatus: optionalString(parsed.verificationStatus),
      rawSha256: requiredSha(raw.sha256, "raw sha256"),
      rawByteLength: requiredLength(raw.byteLength, "raw byteLength"),
      normalizedSha256: requiredSha(normalized.sha256, "normalized sha256"),
      normalizedByteLength: requiredLength(
        normalized.byteLength,
        "normalized byteLength",
      ),
      rawAuthority: {
        byteAuthority: optionalString(raw.byteAuthority),
        originalByteSha256: optionalString(raw.originalByteSha256),
        canonicalObjectSha256: optionalString(raw.canonicalObjectSha256),
      },
      transcripts,
    };
  } catch (error) {
    checks.push(check(
      "reopen:record",
      "fail",
      error instanceof Error ? error.message : "record JSON could not be reopened",
    ));
    return null;
  }
}

function readTranscripts(value: unknown): RecordTranscript[] {
  if (!Array.isArray(value)) {
    throw new Error("record transcript manifest must be an array");
  }
  return value.map((item) => {
    if (!isRecord(item)) {
      throw new Error("record transcript entry must be an object");
    }
    const path = optionalString(item.path);
    if (path === null) {
      throw new Error("record transcript path is missing");
    }
    return {
      path,
      sha256: requiredSha(item.sha256, `${path} sha256`),
      byteLength: requiredLength(item.byteLength, `${path} byteLength`),
    };
  });
}

/** T039 checks citation structure. Core coverage compares the prose itself. */
function withoutReadingCitationLinks(markdown: string): string {
  if (!markdown.includes("[\\[")) {
    return markdown;
  }
  const spans: { start: number; end: number }[] = [];
  function visit(node: Nodes): void {
    if (node.type === "link" && node.position !== undefined) {
      const start = node.position.start.offset!;
      const end = node.position.end.offset!;
      if (/^\[\\\[\d+\\\]\]\(/.test(markdown.slice(start, end))) {
        spans.push({ start, end });
        return;
      }
    }
    if ("children" in node) {
      node.children.forEach(visit);
    }
  }
  visit(fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }));
  let text = markdown;
  for (const { start, end } of spans.reverse()) {
    text = text.slice(0, start) + text.slice(end);
  }
  return text;
}

function proseHasCitationNoise(format: HumanFormat, text: string, xml: string): boolean {
  const marker = /[\uE200-\uE204\uE2F0\uE2F1]/u;
  if (!marker.test(text)) {
    return false;
  }
  if (format === "docx") {
    return [...xml.matchAll(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g)].some(([run]) =>
      !/<w:rFonts\b[^>]*w:ascii="Consolas"/.test(run) && marker.test(run));
  }
  function visit(node: Nodes): boolean {
    if (node.type === "code" || node.type === "inlineCode") {
      return false;
    }
    return ("value" in node && marker.test(node.value)) || ("children" in node && node.children.some(visit));
  }
  return visit(fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }));
}

function docxVisibleText(xml: string): string {
  // T040 independently validates numeric superscripts and their positions.
  const prose = xml.includes("<w:vertAlign") ? xml.replace(/<w:r(?:\s[^>]*)?>[\s\S]*?<\/w:r>/g, (run) =>
    /<w:vertAlign\b[^>]*w:val="superscript"/.test(run) &&
    /<w:t(?:\s[^>]*)?>\d+(?:,\d+)*<\/w:t>/.test(run) ? "" : run) : xml;
  const paragraphs = prose.split(/<\/w:p>/).map((part) => {
    const withBreaks = part
      .replace(/<w:br\b[^>]*\/>/g, "\n")
      .replace(/<w:tab\b[^>]*\/>/g, "\t");
    return decodeXml(withBreaks.replace(/<[^>]+>/g, "")).trim();
  });
  return paragraphs.filter((paragraph) => paragraph.length > 0).join("\n");
}

async function zipEntryText(
  bytes: Uint8Array,
  name: string,
): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 30 <= bytes.byteLength) {
    const signature = view.getUint32(offset, true);
    if (signature === 0x02014b50 || signature === 0x06054b50) {
      break;
    }
    if (signature !== 0x04034b50) {
      throw new Error("DOCX bytes are not a ZIP archive; package verification remains T040");
    }
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const fileNameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + fileNameLength + extraLength;
    const entryName = decodeUtf8(bytes.subarray(nameStart, nameStart + fileNameLength));
    if ((flags & 0x1) !== 0) {
      throw new Error("encrypted DOCX entries cannot be reopened");
    }
    if ((flags & 0x8) !== 0 && compressedSize === 0) {
      throw new Error("DOCX data descriptors are not reopened by the core verifier");
    }
    if (dataStart + compressedSize > bytes.byteLength) {
      throw new Error("DOCX local entry exceeds the reopened bytes");
    }
    if (entryName === name) {
      const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
      const inflated = method === 0
        ? compressed
        : method === 8
          ? await inflateRaw(compressed)
          : null;
      if (inflated === null) {
        throw new Error(`unsupported ZIP method ${String(method)} for ${name}`);
      }
      return decodeUtf8(inflated);
    }
    offset = dataStart + compressedSize;
  }
  throw new Error(`${name} was not present; this is a reopen failure, not a T040 package verdict`);
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const copy = new ArrayBuffer(compressed.byteLength);
  new Uint8Array(copy).set(compressed);
  const stream = new Blob([copy]).stream().pipeThrough(
    new DecompressionStream("deflate-raw"),
  );
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function unescapeMarkdown(
  text: string,
): string {
  let result = "";
  for (
    let index = 0;
    index < text.length;
    index += 1
  ) {
    const character =
      text[index] ?? "";
    const next =
      text[index + 1] ?? "";
    if (
      character === "\\" &&
      next.length > 0
    ) {
      const code =
        next.charCodeAt(0);
      const commonMarkEscapable =
        (
          code >= 0x21 &&
          code <= 0x2f
        ) ||
        (
          code >= 0x3a &&
          code <= 0x40
        ) ||
        (
          code >= 0x5b &&
          code <= 0x60
        ) ||
        (
          code >= 0x7b &&
          code <= 0x7e
        );
      if (
        commonMarkEscapable
      ) {
        result += next;
        index += 1;
        continue;
      }
    }
    result += character;
  }
  return result;
}

function xmlSafeText(text: string): string {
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

function decodeXml(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (entity, body: string) => {
    if (body === "amp") return "&";
    if (body === "lt") return "<";
    if (body === "gt") return ">";
    if (body === "quot") return "\"";
    if (body === "apos") return "'";
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
    }
    return entity;
  });
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

function rawConversationId(raw: Record<string, unknown>): string | null {
  const id = optionalString(raw.id);
  const conversationId = optionalString(raw.conversation_id);
  if (id !== null && conversationId !== null && id !== conversationId) {
    return null;
  }
  return id ?? conversationId;
}

function requiredSha(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value)) {
    throw new Error(`${label} must be lowercase SHA-256 hex`);
  }
  return value;
}

function requiredLength(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return value;
}

function optionalString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  return value.length === 0 ? null : value;
}

function jsonObject(value: unknown): NormalizedJsonObject | null {
  if (!isRecord(value)) {
    return null;
  }
  return value as NormalizedJsonObject;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
