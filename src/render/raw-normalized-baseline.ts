import {
  assetEvidenceFor,
  conversationStatus,
  type RenderPresentation,
} from "./presentation.js";
import type {
  ConversationTransactionPreparation,
  TransactionArtifactRole,
} from "../archive/conversation-transaction.js";
import {
  NORMALIZED_CONVERSATION_SCHEMA_ID,
  NORMALIZED_CONVERSATION_SCHEMA_VERSION,
  NORMALIZED_PIPELINE_STATE_KEYS,
  parseNormalizedConversation,
  serializeNormalizedConversation,
  type NormalizedAssetReference,
  type NormalizedAttachmentKind,
  type NormalizedAttachmentRecord,
  type NormalizedContentBlock,
  type NormalizedConversation,
  type NormalizedConversationHeader,
  type NormalizedJsonObject,
  type NormalizedJsonValue,
  type NormalizedMessage,
  type NormalizedTimestamp,
} from "../domain/normalized-content.js";
import { buildReadingCopy } from "./reading-copy.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
import {
  CANONICAL_MARKDOWN_VERSION,
  renderCanonicalMarkdown,
  type CanonicalMarkdownProfile,
} from "./canonical-markdown.js";
import {
  DOCX_MEDIA_TYPE,
  STANDARD_DOCX_FILENAME,
  STRUCTURAL_DOCX_VERSION,
  renderStructuralDocx,
  type StructuralDocxProfile,
} from "./structural-docx.js";
import {
  compareCodeUnitStrings,
} from "../shared/deterministic-json.js";
import { sha256Bytes } from "../shared/sha256.js";
import { OUTPUT_FORMAT_VERSION } from "../domain/output-format-version.js";

export const RAW_NORMALIZED_BASELINE_VERSION = 1 as const;
export const RAW_CONVERSATION_FILENAME =
  "Raw Conversation.json" as const;
export const NORMALIZED_CONVERSATION_FILENAME =
  "Normalized Conversation.json" as const;
export const CONVERSATION_RECORD_FILENAME = "_record.json" as const;
export const DEFERRED_OUTPUTS_DIRECTORY =
  "Deferred Outputs" as const;

export const MARKDOWN_TRANSCRIPT_OUTPUTS = [
  {
    role: "standard-markdown",
    profile: "standard",
    filename: "Conversation.md",
  },
  {
    role: "full-fidelity-markdown",
    profile: "full-fidelity",
    filename: "Conversation - Full Fidelity.md",
  },
] as const satisfies readonly {
  readonly role: "standard-markdown" | "full-fidelity-markdown";
  readonly profile: CanonicalMarkdownProfile;
  readonly filename: string;
}[];

export const DOCX_TRANSCRIPT_OUTPUTS = [
  {
    role: "standard-docx",
    profile: "standard",
    filename: STANDARD_DOCX_FILENAME,
  },
] as const satisfies readonly {
  // Output Set v2: Conversation - Full Fidelity.docx is retired (spec 05 section 43.1).
  readonly role: "standard-docx";
  readonly profile: StructuralDocxProfile;
  readonly filename: string;
}[];

const BASELINE_EXTRA_KEYS = [
  "rawIntegrity",
  "branchTree",
] as const;

const PLACEHOLDER_MODEL = /^(auto|default|unknown)$/i;

export type RawByteAuthority =
  | "original-bytes"
  | "canonical-object";

export type RawBaselineSource =
  | {
      readonly authority: "original-bytes";
      readonly bytes: Uint8Array;
    }
  | {
      readonly authority: "canonical-object";
      readonly value: NormalizedJsonValue;
    }
  | {
      /**
       * Internal, for Refresh outputs only: an ACCEPTED canonical-object Raw
       * whose stored bytes are kept exactly as they are (spec 05 43.3). The
       * bytes are parsed but never re-serialized; the label stays
       * canonical-object, there is no original byte hash, and the canonical
       * hash is the stored bytes' hash, as when it was first accepted.
       */
      readonly authority: "canonical-object-stored-bytes";
      readonly bytes: Uint8Array;
    };

export interface RawNormalizedBaselineInput {
  readonly raw: RawBaselineSource;
  readonly normalized: NormalizedConversation;
  /** Round 9: renderer-side evidence (stored assets, time zone, build id). */
  readonly presentation?: RenderPresentation;
}

export interface BaselineArtifact {
  readonly kind:
    | "raw"
    | "normalized"
    | "markdown-transcript"
    | "docx-transcript"
    | "record";
  readonly role: TransactionArtifactRole;
  readonly relativePath: string;
  readonly mediaType:
    | "application/json"
    | "text/markdown"
    | typeof DOCX_MEDIA_TYPE;
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly transcriptEmitted: boolean;
  readonly htmlEmitted: false;
}

export interface RawNormalizedBaseline {
  readonly schemaVersion: typeof RAW_NORMALIZED_BASELINE_VERSION;
  readonly conversationId: string;
  readonly byteAuthority: RawByteAuthority;
  readonly originalByteSha256: string | null;
  readonly canonicalObjectSha256: string;
  readonly branchNodeIds: readonly string[];
  readonly activePathNodeIds: readonly string[];
  readonly htmlArtifactEmitted: false;
  readonly branchAnnexEmitted: false;
  readonly markdownTranscriptsEmitted: true;
  readonly docxTranscriptsEmitted: true;
  readonly canonicalTranscriptsEmitted: true;
  readonly verificationStatus: "not-independently-verified";
  readonly independentVerifierOwner: "T038";
  readonly normalized: NormalizedConversation;
  readonly artifacts: readonly BaselineArtifact[];
}

export class RawNormalizedBaselineError extends Error {
  readonly code:
    | "INVALID_RAW_JSON"
    | "IDENTITY_MISMATCH"
    | "MISSING_MAPPING"
    | "MISSING_CURRENT_NODE"
    | "CURRENT_NODE_NOT_IN_MAPPING"
    | "INCONSISTENT_NODE_ID"
    | "INCOMPLETE_BRANCH_TREE"
    | "BRANCH_CYCLE"
    | "HTML_ARTIFACT_FORBIDDEN"
    | "NORMALIZED_READBACK_FAILED";

  constructor(
    code: RawNormalizedBaselineError["code"],
    message: string,
  ) {
    super(message);
    this.name = "RawNormalizedBaselineError";
    this.code = code;
  }
}

interface ExtractedNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly childIds: readonly string[];
  readonly hasMessage: boolean;
}

interface ExtractedBranchTree {
  readonly currentNodeId: string;
  readonly nodes: readonly ExtractedNode[];
  readonly activePathNodeIds: readonly string[];
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "raw conversation bytes are not valid UTF-8",
    );
  }
}

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  );
}

/**
 * Section 4 / 43.3 acceptance check for one conversation-detail body.
 * A failing body is not repaired. A UTF-8 BOM is rejected because JSON
 * has no BOM and stripping it would change the source.
 */
export function assertAcceptableRawConversationBytes(
  bytes: Uint8Array,
  expectedConversationId?: string | null,
): Record<string, unknown> {
  if (hasUtf8Bom(bytes)) {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "UTF-8 BOM prefix is not accepted; stripping it would repair the source",
    );
  }
  const text = decodeUtf8(bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "raw conversation JSON did not parse",
    );
  }
  if (!isRecord(parsed)) {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "raw conversation JSON must be an object",
    );
  }
  const conversationId = rawConversationId(parsed);
  if (
    expectedConversationId !== undefined &&
    expectedConversationId !== null &&
    conversationId !== expectedConversationId
  ) {
    throw new RawNormalizedBaselineError(
      "IDENTITY_MISMATCH",
      "raw conversation identity does not match the requested conversation",
    );
  }
  extractBranchTree(parsed);
  return parsed;
}

export function rejectedCandidateManifestBytes(input: {
  readonly conversationId: string;
  readonly reasonCode: string;
  readonly reason: string;
  readonly rawSha256: string;
  readonly observedAt: string;
  readonly byteLength: number;
}): Uint8Array {
  const text = `${serializeCanonicalJson({
    schemaVersion: 1,
    outcome: "rejected",
    conversationId: input.conversationId,
    reasonCode: input.reasonCode,
    reason: input.reason,
    rawSha256: input.rawSha256,
    byteLength: input.byteLength,
    observedAt: input.observedAt,
  })}\n`;
  return utf8(text);
}

function hashedJsonArtifact(input: {
  readonly kind: BaselineArtifact["kind"];
  readonly role: TransactionArtifactRole;
  readonly relativePath: string;
  readonly text: string;
}): BaselineArtifact {
  const bytes = utf8(input.text);
  return Object.freeze({
    kind: input.kind,
    role: input.role,
    relativePath: input.relativePath,
    mediaType: "application/json",
    bytes,
    sha256: sha256Bytes(bytes),
    transcriptEmitted: false,
    htmlEmitted: false,
  });
}

function canonicalJsonArtifact(input: {
  readonly kind: BaselineArtifact["kind"];
  readonly role: TransactionArtifactRole;
  readonly relativePath: string;
  readonly value: NormalizedJsonValue;
}): BaselineArtifact {
  return hashedJsonArtifact({
    kind: input.kind,
    role: input.role,
    relativePath: input.relativePath,
    text: `${serializeCanonicalJson(input.value)}\n`,
  });
}


function markdownTranscriptArtifact(input: {
  readonly role: "standard-markdown" | "full-fidelity-markdown";
  readonly relativePath: string;
  readonly text: string;
}): BaselineArtifact {
  const text = input.text.endsWith("\n") ? input.text : `${input.text}\n`;
  const bytes = utf8(text);
  return Object.freeze({
    kind: "markdown-transcript",
    role: input.role,
    relativePath: input.relativePath,
    mediaType: "text/markdown",
    bytes,
    sha256: sha256Bytes(bytes),
    transcriptEmitted: true,
    htmlEmitted: false,
  });
}

function assertNoHtmlPath(relativePath: string): void {
  const filename = relativePath.split("/").at(-1) ?? relativePath;
  if (filename.endsWith(".html") || filename.endsWith(".htm")) {
    throw new RawNormalizedBaselineError(
      "HTML_ARTIFACT_FORBIDDEN",
      "baseline output cannot emit an HTML artifact",
    );
  }
}

function docxTranscriptArtifact(input: {
  readonly role: "standard-docx";
  readonly relativePath: string;
  readonly bytes: Uint8Array;
}): BaselineArtifact {
  return Object.freeze({
    kind: "docx-transcript",
    role: input.role,
    relativePath: input.relativePath,
    mediaType: DOCX_MEDIA_TYPE,
    bytes: input.bytes,
    sha256: sha256Bytes(input.bytes),
    transcriptEmitted: true,
    htmlEmitted: false,
  });
}

function nonEmptyString(
  value: unknown,
): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : value;
}

function rawConversationId(
  raw: Record<string, unknown>,
): string {
  const id = nonEmptyString(raw.id);
  const conversationId = nonEmptyString(raw.conversation_id);
  if (
    id !== null &&
    conversationId !== null &&
    id !== conversationId
  ) {
    throw new RawNormalizedBaselineError(
      "IDENTITY_MISMATCH",
      "raw conversation id fields disagree",
    );
  }
  const resolved = id ?? conversationId;
  if (resolved === null) {
    throw new RawNormalizedBaselineError(
      "IDENTITY_MISMATCH",
      "raw conversation JSON is missing a conversation id",
    );
  }
  return resolved;
}

function optionalFiniteNumber(
  value: unknown,
): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : null;
}

function extractBranchTree(
  raw: Record<string, unknown>,
): ExtractedBranchTree {
  const mapping = raw.mapping;
  if (!isRecord(mapping)) {
    throw new RawNormalizedBaselineError(
      "MISSING_MAPPING",
      "raw conversation JSON must retain a mapping/tree object",
    );
  }

  const currentNodeId = nonEmptyString(raw.current_node);
  if (currentNodeId === null) {
    throw new RawNormalizedBaselineError(
      "MISSING_CURRENT_NODE",
      "raw conversation JSON must retain current_node",
    );
  }

  const nodes = new Map<string, ExtractedNode>();
  for (const [key, rawNode] of Object.entries(mapping)) {
    if (!isRecord(rawNode)) {
      throw new RawNormalizedBaselineError(
        "INCOMPLETE_BRANCH_TREE",
        "every mapping entry must be an object",
      );
    }
    const declaredId = nonEmptyString(rawNode.id);
    const id = declaredId ?? key;
    if (declaredId !== null && declaredId !== key) {
      throw new RawNormalizedBaselineError(
        "INCONSISTENT_NODE_ID",
        "mapping key and node id must identify the same branch node",
      );
    }
    if (nodes.has(id)) {
      throw new RawNormalizedBaselineError(
        "INCOMPLETE_BRANCH_TREE",
        "mapping contains a duplicate branch node id",
      );
    }
    if (
      rawNode.message !== undefined &&
      rawNode.message !== null &&
      !isRecord(rawNode.message)
    ) {
      throw new RawNormalizedBaselineError(
        "INCOMPLETE_BRANCH_TREE",
        "message structure is not a JSON object",
      );
    }

    let parentId: string | null = null;
    if (rawNode.parent !== undefined && rawNode.parent !== null) {
      parentId = nonEmptyString(rawNode.parent);
      if (parentId === null) {
        throw new RawNormalizedBaselineError(
          "INCOMPLETE_BRANCH_TREE",
          "branch parent must be a non-empty string or null",
        );
      }
    }

    const childIds: string[] = [];
    if (rawNode.children !== undefined) {
      if (!Array.isArray(rawNode.children)) {
        throw new RawNormalizedBaselineError(
          "INCOMPLETE_BRANCH_TREE",
          "branch children must be an array when present",
        );
      }
      for (const child of rawNode.children) {
        const childId = nonEmptyString(child);
        if (childId === null) {
          throw new RawNormalizedBaselineError(
            "INCOMPLETE_BRANCH_TREE",
            "branch child ids must be non-empty strings",
          );
        }
        if (childIds.includes(childId)) {
          throw new RawNormalizedBaselineError(
            "INCOMPLETE_BRANCH_TREE",
            "a branch node repeats a child id",
          );
        }
        childIds.push(childId);
      }
    }

    nodes.set(
      id,
      Object.freeze({
        id,
        parentId,
        childIds: Object.freeze(childIds),
        hasMessage: isRecord(rawNode.message),
      }),
    );
  }

  if (!nodes.has(currentNodeId)) {
    throw new RawNormalizedBaselineError(
      "CURRENT_NODE_NOT_IN_MAPPING",
      "current_node is not present in the raw mapping",
    );
  }

  for (const node of nodes.values()) {
    if (
      node.parentId !== null &&
      !nodes.has(node.parentId)
    ) {
      throw new RawNormalizedBaselineError(
        "INCOMPLETE_BRANCH_TREE",
        "a branch parent does not resolve inside the raw mapping",
      );
    }
    for (const childId of node.childIds) {
      if (!nodes.has(childId)) {
        throw new RawNormalizedBaselineError(
          "INCOMPLETE_BRANCH_TREE",
          "a branch child does not resolve inside the raw mapping",
        );
      }
    }
  }

  const visitState = new Map<string, "visiting" | "done">();
  const visit = (id: string): void => {
    const state = visitState.get(id);
    if (state === "done") {
      return;
    }
    if (state === "visiting") {
      throw new RawNormalizedBaselineError(
        "BRANCH_CYCLE",
        "raw branch parent links contain a cycle",
      );
    }
    visitState.set(id, "visiting");
    const parentId = nodes.get(id)?.parentId ?? null;
    if (parentId !== null) {
      visit(parentId);
    }
    visitState.set(id, "done");
  };
  for (const id of nodes.keys()) {
    visit(id);
  }

  const reversed: string[] = [];
  const seen = new Set<string>();
  let cursor: string | null = currentNodeId;
  while (cursor !== null) {
    if (seen.has(cursor)) {
      throw new RawNormalizedBaselineError(
        "BRANCH_CYCLE",
        "active path contains a cycle",
      );
    }
    seen.add(cursor);
    reversed.push(cursor);
    cursor = nodes.get(cursor)?.parentId ?? null;
  }

  const orderedNodes = Object.freeze(
    [...nodes.values()].sort((left, right) =>
      compareCodeUnitStrings(
        left.id,
        right.id,
      ),
    ),
  );

  return Object.freeze({
    currentNodeId,
    nodes: orderedNodes,
    activePathNodeIds: Object.freeze(reversed.reverse()),
  });
}

function branchTreeJson(
  tree: ExtractedBranchTree,
): NormalizedJsonObject {
  return {
    annexRequired: false,
    currentNodeId: tree.currentNodeId,
    nodeCount: tree.nodes.length,
    activePathNodeIds: tree.activePathNodeIds,
    nodes: tree.nodes.map((node) => ({
      id: node.id,
      parentId: node.parentId,
      childIds: node.childIds,
      hasMessage: node.hasMessage,
    })),
  };
}

function assetInventoryEntry(
  messageId: string,
  block: NormalizedContentBlock,
  presentation: RenderPresentation | undefined,
): NormalizedJsonObject | null {
  const asset: NormalizedAssetReference | null =
    block.kind === "file-attachment" ||
    block.kind === "image" ||
    block.kind === "video-realtime-media-reference"
      ? block.asset
      : block.kind === "audio-transcription"
        ? block.asset
        : null;
  if (asset === null) {
    return null;
  }
  const stored = assetEvidenceFor(presentation, asset);
  return {
    messageId,
    kind: block.kind,
    sourceId: asset.sourceId,
    originalName: stored?.originalName ?? asset.originalName,
    byteSize: stored === null ? asset.byteSize : stored.byteSize,
    sha256: stored === null ? asset.sha256 : stored.sha256,
  };
}

function attachmentInventory(
  conversation: NormalizedConversation,
  presentation: RenderPresentation | undefined,
): readonly NormalizedJsonObject[] {
  const entries: NormalizedJsonObject[] = [];
  for (const message of conversation.messages) {
    for (const block of message.content) {
      const entry = assetInventoryEntry(
        message.messageId,
        block,
        presentation,
      );
      if (entry !== null) {
        entries.push(entry);
      }
    }
  }
  entries.sort((left, right) => {
    const messageOrder =
      compareCodeUnitStrings(
        String(left.messageId),
        String(right.messageId),
      );
    if (messageOrder !== 0) {
      return messageOrder;
    }
    const kindOrder =
      compareCodeUnitStrings(
        String(left.kind),
        String(right.kind),
      );
    if (kindOrder !== 0) {
      return kindOrder;
    }
    return compareCodeUnitStrings(
      String(left.sourceId),
      String(right.sourceId),
    );
  });
  return Object.freeze(entries);
}

function pipelineStateKey(key: string): boolean {
  return (
    NORMALIZED_PIPELINE_STATE_KEYS as readonly string[]
  ).includes(key);
}

function withBaselineExtras(
  conversation: NormalizedConversation,
  extras: NormalizedJsonObject,
): NormalizedConversation {
  const preserved: Record<string, NormalizedJsonValue> = {};
  const existing = conversation.sourceExtras;
  if (existing !== null) {
    for (const key of Object.keys(existing)) {
      if (
        pipelineStateKey(key) ||
        BASELINE_EXTRA_KEYS.includes(
          key as (typeof BASELINE_EXTRA_KEYS)[number],
        )
      ) {
        continue;
      }
      const value = existing[key];
      if (value !== undefined) {
        Object.defineProperty(
          preserved,
          key,
          {
            value,
            enumerable: true,
            configurable: true,
            writable: true,
          },
        );
      }
    }
  }
  return Object.freeze({
    conversationId: conversation.conversationId,
    messages: conversation.messages,
    nonMessageObjects: conversation.nonMessageObjects,
    sourceExtras: Object.freeze({
      ...preserved,
      rawIntegrity: extras.rawIntegrity ?? null,
      branchTree: extras.branchTree ?? null,
    }),
  });
}

function extraString(
  extras: NormalizedJsonObject | null,
  key: string,
): string | null {
  if (extras === null) {
    return null;
  }
  const value = extras[key];
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

function isoFromEpochSeconds(seconds: number): string | null {
  const milliseconds = seconds * 1000;
  if (!Number.isFinite(milliseconds)) {
    return null;
  }
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  try {
    return date.toISOString();
  } catch {
    return null;
  }
}

/** Provider value unchanged, plus a derived UTC ISO-8601 instant or null. */
function timestampOf(value: unknown): NormalizedTimestamp {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Object.freeze({
      source: value,
      iso: isoFromEpochSeconds(value),
    });
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = Date.parse(value);
    return Object.freeze({
      source: value,
      iso: Number.isFinite(parsed)
        ? new Date(parsed).toISOString()
        : null,
    });
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "object" && value !== null)
  ) {
    return Object.freeze({
      source:
        value === undefined
          ? null
          : (value as NormalizedJsonValue),
      iso: null,
    });
  }
  return Object.freeze({ source: null, iso: null });
}

function providerTime(
  raw: Record<string, unknown>,
  rawKey: string,
  extras: NormalizedJsonObject | null,
  extraKey: string,
): unknown {
  if (Object.hasOwn(raw, rawKey)) {
    return raw[rawKey];
  }
  if (extras !== null && Object.hasOwn(extras, extraKey)) {
    return extras[extraKey];
  }
  return undefined;
}

function recordOrNull(
  value: unknown,
): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

function isProjectGizmo(
  id: string | null,
  type: string | null,
): boolean {
  return (
    type === "snorlax" ||
    (id !== null && id.startsWith("g-p-"))
  );
}

function gizmoFields(raw: Record<string, unknown>): {
  readonly id: string | null;
  readonly type: string | null;
} {
  const directId = textOrNull(raw.gizmo_id);
  const directType = textOrNull(raw.gizmo_type);
  if (directId !== null || directType !== null) {
    return { id: directId, type: directType };
  }
  const outer = recordOrNull(raw.gizmo);
  if (outer === null) {
    return { id: null, type: null };
  }
  const inner = recordOrNull(outer.gizmo) ?? outer;
  return {
    id:
      textOrNull(inner.id) ?? textOrNull(inner.gizmo_id),
    type:
      textOrNull(inner.gizmo_type) ??
      textOrNull(inner.type) ??
      textOrNull(outer.gizmo_type),
  };
}

function rawMappingMessage(
  raw: Record<string, unknown>,
  nodeId: string,
): Record<string, unknown> | null {
  const mapping = recordOrNull(raw.mapping);
  if (mapping === null) {
    return null;
  }
  const node = recordOrNull(mapping[nodeId]);
  if (node === null) {
    return null;
  }
  return recordOrNull(node.message);
}

function usableModelSlug(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    PLACEHOLDER_MODEL.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Resolved slug first, then the provider slug. A placeholder such as
 * "auto" is never a model (REQ-OUT-035).
 */
function resolvedModelSlug(
  message: NormalizedMessage,
  raw: Record<string, unknown>,
): string | null {
  const nodeId =
    extraString(message.sourceExtras, "sourceNodeId") ??
    message.messageId;
  const rawMessage = rawMappingMessage(raw, nodeId);
  const metadata =
    rawMessage === null
      ? null
      : recordOrNull(rawMessage.metadata);
  return (
    (metadata === null
      ? null
      : usableModelSlug(metadata.resolved_model_slug)) ??
    (metadata === null
      ? null
      : usableModelSlug(metadata.model_slug)) ??
    usableModelSlug(message.sourceExtras?.modelSlug)
  );
}

function countAlternateBranches(
  conversation: NormalizedConversation,
  activePathNodeIds: readonly string[],
  designated: boolean,
): number {
  if (!designated) {
    return 0;
  }
  const active = new Set(activePathNodeIds);
  const byNode = new Map<string, NormalizedMessage>();
  for (const message of conversation.messages) {
    const nodeId = extraString(
      message.sourceExtras,
      "sourceNodeId",
    );
    if (nodeId !== null && !byNode.has(nodeId)) {
      byNode.set(nodeId, message);
    }
  }
  let count = 0;
  for (const [nodeId, message] of byNode) {
    if (active.has(nodeId)) {
      continue;
    }
    const parent = extraString(
      message.sourceExtras,
      "parentNodeId",
    );
    if (
      parent === null ||
      active.has(parent) ||
      !byNode.has(parent)
    ) {
      count += 1;
    }
  }
  return count;
}

function generatedImage(
  message: NormalizedMessage,
  asset: NormalizedAssetReference,
): boolean {
  const category = asset.category.sourceCategory.toLowerCase();
  if (
    category.includes("generat") ||
    category.includes("dalle")
  ) {
    return true;
  }
  const contentType = asset.sourceExtras?.content_type;
  if (
    typeof contentType === "string" &&
    /generat|dalle/i.test(contentType)
  ) {
    return true;
  }
  return (
    asset.originalName === null &&
    (message.role.role === "assistant" ||
      message.role.role === "tool")
  );
}

function attachmentKind(
  message: NormalizedMessage,
  block: NormalizedContentBlock,
  asset: NormalizedAssetReference,
): NormalizedAttachmentKind {
  const mime = (asset.mimeType ?? "").toLowerCase();
  const image =
    block.kind === "image" || mime.startsWith("image/");
  if (!image) {
    return "file";
  }
  return generatedImage(message, asset)
    ? "generated-image"
    : "image";
}

function blockAsset(
  block: NormalizedContentBlock,
): NormalizedAssetReference | null {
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

function logicalAttachmentKey(
  asset: NormalizedAssetReference,
  messageId: string,
  blockIndex: number,
): string {
  if (asset.providerId !== null) {
    return "provider:" + asset.providerId;
  }
  if (asset.sourceId !== null) {
    return "source:" + asset.sourceId;
  }
  return (
    "occurrence:" +
    messageId +
    ":" +
    String(blockIndex)
  );
}

/**
 * One record per logical attachment. Names and archive paths come from the
 * stored-asset record when one was passed in; sizes and hashes are the
 * stored bytes, or null when the bytes are not stored yet.
 */
function envelopeAttachments(
  conversation: NormalizedConversation,
  presentation: RenderPresentation | undefined,
): readonly NormalizedAttachmentRecord[] {
  const records = new Map<
    string,
    {
      providerId: string | null;
      originalName: string | null;
      displayName: string | null;
      kind: NormalizedAttachmentKind;
      mimeType: string | null;
      byteSize: number | null;
      sha256: string | null;
      archivePath: string | null;
      messageIds: string[];
    }
  >();
  for (const message of conversation.messages) {
    message.content.forEach((block, blockIndex) => {
      const asset = blockAsset(block);
      if (asset === null) {
        return;
      }
      const key = logicalAttachmentKey(
        asset,
        message.messageId,
        blockIndex,
      );
      const existing = records.get(key);
      if (existing !== undefined) {
        if (
          !existing.messageIds.includes(message.messageId)
        ) {
          existing.messageIds.push(message.messageId);
        }
        return;
      }
      const stored = assetEvidenceFor(presentation, asset);
      const originalName =
        stored?.originalName ?? asset.originalName;
      records.set(key, {
        providerId: asset.providerId,
        originalName,
        displayName: originalName,
        kind: attachmentKind(message, block, asset),
        mimeType: stored?.mimeType ?? asset.mimeType,
        byteSize: stored === null ? null : stored.byteSize,
        sha256: stored === null ? null : stored.sha256,
        archivePath:
          stored?.archiveRelpath ?? stored?.relpath ?? null,
        messageIds: [message.messageId],
      });
    });
  }
  return Object.freeze(
    [...records.values()].map((record) =>
      Object.freeze({
        ...record,
        messageIds: Object.freeze(record.messageIds),
      }),
    ),
  );
}

function schema2Header(input: {
  readonly raw: Record<string, unknown>;
  readonly conversation: NormalizedConversation;
  readonly tree: ExtractedBranchTree;
  readonly byteAuthority: RawByteAuthority;
  readonly rawSha256: string;
  readonly presentation: RenderPresentation | undefined;
  readonly attachments: readonly NormalizedAttachmentRecord[];
}): NormalizedConversationHeader {
  const extras = input.conversation.sourceExtras;
  const reading = buildReadingCopy({
    conversation: input.conversation,
    title: nonEmptyString(input.raw.title),
    ...(input.presentation === undefined
      ? {}
      : { presentation: input.presentation }),
  });
  const designated =
    reading.projection.designation.status ===
    "provider-designated";
  const activeNodeIds = designated
    ? reading.projection.designation.activePathNodeIds
    : input.tree.activePathNodeIds;
  const activePath = reading.projection.messages.map(
    (entry) => {
      const nodeId =
        extraString(entry.message.sourceExtras, "sourceNodeId") ??
        entry.message.messageId;
      return Object.freeze({
        nodeId,
        messageId: entry.message.messageId,
        messageNumber: entry.messageNumber,
        turnNumber:
          reading.turnByMessageNumber.get(
            entry.messageNumber,
          ) ?? null,
      });
    },
  );
  const models: string[] = [];
  for (const entry of reading.projection.messages) {
    const slug = resolvedModelSlug(
      entry.message,
      input.raw,
    );
    if (slug !== null && !models.includes(slug)) {
      models.push(slug);
    }
  }
  const flags = conversationStatus(input.conversation);
  const gizmo = gizmoFields(input.raw);
  const projectId =
    textOrNull(input.raw.project_id) ??
    extraString(extras, "project_id");
  const projectName =
    textOrNull(input.raw.project_name) ??
    extraString(extras, "project_name") ??
    (input.presentation?.projectName === undefined
      ? null
      : textOrNull(input.presentation.projectName));
  const projectGizmo = isProjectGizmo(gizmo.id, gizmo.type);
  const project =
    projectId === null &&
    projectName === null &&
    !projectGizmo
      ? null
      : Object.freeze({
          id: projectId ?? (projectGizmo ? gizmo.id : null),
          name: projectName,
        });
  return Object.freeze({
    title: nonEmptyString(input.raw.title),
    project,
    gizmo:
      gizmo.id === null || projectGizmo
        ? null
        : Object.freeze({ id: gizmo.id, type: gizmo.type }),
    createdAt: timestampOf(
      providerTime(input.raw, "create_time", extras, "createTime"),
    ),
    updatedAt: timestampOf(
      providerTime(input.raw, "update_time", extras, "updateTime"),
    ),
    flags: Object.freeze({
      archived: flags.archived,
      starred: flags.starred,
      pinned: flags.pinned,
    }),
    models: Object.freeze(models),
    source: Object.freeze({
      kind: extraString(extras, "sourceFormat"),
      sourceRef:
        extraString(extras, "sourcePath") ??
        extraString(extras, "shardPath"),
      rawSha256: input.rawSha256,
      byteAuthority: input.byteAuthority,
    }),
    currentNodeId: input.tree.currentNodeId,
    activePath: Object.freeze(activePath),
    counts: Object.freeze({
      treeNodes: input.tree.nodes.length,
      messages: input.conversation.messages.length,
      activePathMessages: activePath.length,
      turns: reading.header.turnCount,
      alternateBranches: countAlternateBranches(
        input.conversation,
        activeNodeIds,
        designated,
      ),
      attachments: input.attachments.length,
    }),
  });
}

function schema2Document(input: {
  readonly base: NormalizedConversation;
  readonly raw: Record<string, unknown>;
  readonly tree: ExtractedBranchTree;
  readonly byteAuthority: RawByteAuthority;
  readonly rawSha256: string;
  readonly presentation: RenderPresentation | undefined;
}): NormalizedConversation {
  const attachments = envelopeAttachments(
    input.base,
    input.presentation,
  );
  return Object.freeze({
    schema: NORMALIZED_CONVERSATION_SCHEMA_ID,
    schemaVersion: NORMALIZED_CONVERSATION_SCHEMA_VERSION,
    conversationId: input.base.conversationId,
    conversation: schema2Header({
      raw: input.raw,
      conversation: input.base,
      tree: input.tree,
      byteAuthority: input.byteAuthority,
      rawSha256: input.rawSha256,
      presentation: input.presentation,
      attachments,
    }),
    messages: input.base.messages,
    attachments,
    nonMessageObjects: input.base.nonMessageObjects,
    sourceExtras: input.base.sourceExtras,
  });
}

function parseRawSource(source: RawBaselineSource): {
  readonly rawObject: Record<string, unknown>;
  readonly storedBytes: Uint8Array;
  readonly byteAuthority: RawByteAuthority;
  readonly originalByteSha256: string | null;
  readonly canonicalObjectSha256: string;
} {
  if (
    source.authority === "original-bytes" ||
    source.authority === "canonical-object-stored-bytes"
  ) {
    const storedBytes = new Uint8Array(source.bytes);
    if (hasUtf8Bom(storedBytes)) {
      throw new RawNormalizedBaselineError(
        "INVALID_RAW_JSON",
        "UTF-8 BOM prefix is not accepted; stripping it would repair the source",
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeUtf8(storedBytes)) as unknown;
    } catch {
      throw new RawNormalizedBaselineError(
        "INVALID_RAW_JSON",
        "raw conversation JSON did not parse",
      );
    }
    if (!isRecord(parsed)) {
      throw new RawNormalizedBaselineError(
        "INVALID_RAW_JSON",
        "raw conversation JSON must be an object",
      );
    }
    const canonicalText = `${serializeCanonicalJson(
      parsed as NormalizedJsonValue,
    )}\n`;
    if (source.authority === "canonical-object-stored-bytes") {
      return {
        rawObject: parsed,
        storedBytes,
        byteAuthority: "canonical-object",
        originalByteSha256: null,
        canonicalObjectSha256: sha256Bytes(storedBytes),
      };
    }
    return {
      rawObject: parsed,
      storedBytes,
      byteAuthority: "original-bytes",
      originalByteSha256: sha256Bytes(storedBytes),
      canonicalObjectSha256: sha256Bytes(utf8(canonicalText)),
    };
  }

  if (
    source.value === null ||
    Array.isArray(source.value) ||
    typeof source.value !== "object"
  ) {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "raw conversation JSON must be an object",
    );
  }
  const canonicalText = `${serializeCanonicalJson(source.value)}\n`;
  const storedBytes = utf8(canonicalText);
  const parsed = JSON.parse(canonicalText) as unknown;
  if (!isRecord(parsed)) {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "canonical raw conversation JSON must be an object",
    );
  }
  return {
    rawObject: parsed,
    storedBytes,
    byteAuthority: "canonical-object",
    originalByteSha256: null,
    canonicalObjectSha256: sha256Bytes(storedBytes),
  };
}

export async function buildRawNormalizedBaseline(
  input: RawNormalizedBaselineInput,
): Promise<RawNormalizedBaseline> {
  const parsed = parseRawSource(input.raw);
  const conversationId = rawConversationId(parsed.rawObject);
  if (input.normalized.conversationId !== conversationId) {
    throw new RawNormalizedBaselineError(
      "IDENTITY_MISMATCH",
      "normalized conversationId must equal the raw conversation id",
    );
  }

  const tree = extractBranchTree(parsed.rawObject);
  const storedSha256 = sha256Bytes(parsed.storedBytes);
  const normalized = schema2Document({
    base: withBaselineExtras(input.normalized, {
      rawIntegrity: {
        byteAuthority: parsed.byteAuthority,
        originalByteSha256: parsed.originalByteSha256,
        canonicalObjectSha256: parsed.canonicalObjectSha256,
        storedSha256,
      },
      branchTree: branchTreeJson(tree),
    }),
    raw: parsed.rawObject,
    tree,
    byteAuthority: parsed.byteAuthority,
    rawSha256: storedSha256,
    presentation: input.presentation,
  });

  let normalizedText: string;
  try {
    normalizedText = `${serializeNormalizedConversation(normalized)}\n`;
    const reopened = parseNormalizedConversation(normalizedText);
    if (
      serializeNormalizedConversation(reopened) + "\n" !==
      normalizedText
    ) {
      throw new Error("normalized readback drifted");
    }
  } catch (error) {
    if (error instanceof RawNormalizedBaselineError) {
      throw error;
    }
    throw new RawNormalizedBaselineError(
      "NORMALIZED_READBACK_FAILED",
      "normalized baseline JSON did not reopen through the T015 parser",
    );
  }

  const rawArtifact: BaselineArtifact = Object.freeze({
    kind: "raw",
    role: "raw",
    relativePath: RAW_CONVERSATION_FILENAME,
    mediaType: "application/json",
    bytes: parsed.storedBytes,
    sha256: storedSha256,
    transcriptEmitted: false,
    htmlEmitted: false,
  });

  const normalizedArtifact = hashedJsonArtifact({
    kind: "normalized",
    role: "normalized",
    relativePath: NORMALIZED_CONVERSATION_FILENAME,
    text: normalizedText,
  });

  const title = nonEmptyString(parsed.rawObject.title);
  const markdownArtifacts = MARKDOWN_TRANSCRIPT_OUTPUTS.map((output) =>
    markdownTranscriptArtifact({
      role: output.role,
      relativePath: output.filename,
      text: renderCanonicalMarkdown({
        conversation: normalized,
        profile: output.profile,
        title,
        ...(input.presentation === undefined
          ? {}
          : { presentation: input.presentation }),
      }),
    }),
  );
  const markdownByRole = new Map(
    markdownArtifacts.map((artifact) => [artifact.role, artifact]),
  );

  const docxArtifacts: BaselineArtifact[] = [];
  for (const output of DOCX_TRANSCRIPT_OUTPUTS) {
    const bytes = await renderStructuralDocx({
      conversation: normalized,
      title,
      ...(input.presentation === undefined
        ? {}
        : { presentation: input.presentation }),
    });
    docxArtifacts.push(
      docxTranscriptArtifact({
        role: output.role,
        relativePath: output.filename,
        bytes,
      }),
    );
  }
  const docxByRole = new Map(
    docxArtifacts.map((artifact) => [artifact.role, artifact]),
  );

  const activePathMessageCount = tree.activePathNodeIds.filter(
    (id) => tree.nodes.find((node) => node.id === id)?.hasMessage,
  ).length;

  const record = canonicalJsonArtifact({
    kind: "record",
    role: "other",
    relativePath: CONVERSATION_RECORD_FILENAME,
    value: {
      schemaVersion: RAW_NORMALIZED_BASELINE_VERSION,
      kind: "conversation-record",
      outputFormatVersion: OUTPUT_FORMAT_VERSION,
      conversationId,
      title: nonEmptyString(parsed.rawObject.title),
      projectId: nonEmptyString(parsed.rawObject.project_id),
      projectName: nonEmptyString(parsed.rawObject.project_name),
      createTime: optionalFiniteNumber(parsed.rawObject.create_time),
      updateTime: optionalFiniteNumber(parsed.rawObject.update_time),
      messageCount: normalized.messages.length,
      activePathMessageCount,
      attachmentInventory: attachmentInventory(
        normalized,
        input.presentation,
      ),
      raw: {
        path: rawArtifact.relativePath,
        sha256: rawArtifact.sha256,
        byteLength: rawArtifact.bytes.byteLength,
        byteAuthority: parsed.byteAuthority,
        originalByteSha256: parsed.originalByteSha256,
        canonicalObjectSha256: parsed.canonicalObjectSha256,
      },
      normalized: {
        path: normalizedArtifact.relativePath,
        sha256: normalizedArtifact.sha256,
        byteLength: normalizedArtifact.bytes.byteLength,
      },
      branch: {
        currentNodeId: tree.currentNodeId,
        nodeCount: tree.nodes.length,
        nodeIds: tree.nodes.map((node) => node.id),
        activePathNodeIds: tree.activePathNodeIds,
        annexRequired: false,
      },
      htmlArtifact: null,
      markdownTranscripts: MARKDOWN_TRANSCRIPT_OUTPUTS.map((output) => {
        const artifact = markdownByRole.get(output.role);
        if (artifact === undefined) {
          throw new RawNormalizedBaselineError(
            "INCOMPLETE_BRANCH_TREE",
            "markdown transcript inventory is incomplete",
          );
        }
        return {
          role: output.role,
          profile: output.profile,
          path: artifact.relativePath,
          sha256: artifact.sha256,
          byteLength: artifact.bytes.byteLength,
          mediaType: "text/markdown",
          transcriptEmitted: true,
          htmlEmitted: false,
          serializerVersion: CANONICAL_MARKDOWN_VERSION,
        };
      }),
      deferredRoles: [],
      docxTranscripts: DOCX_TRANSCRIPT_OUTPUTS.map((output) => {
        const artifact = docxByRole.get(output.role);
        if (artifact === undefined) {
          throw new RawNormalizedBaselineError(
            "INCOMPLETE_BRANCH_TREE",
            "DOCX transcript inventory is incomplete",
          );
        }
        return {
          role: output.role,
          profile: output.profile,
          path: artifact.relativePath,
          sha256: artifact.sha256,
          byteLength: artifact.bytes.byteLength,
          mediaType: DOCX_MEDIA_TYPE,
          transcriptEmitted: true,
          htmlEmitted: false,
          generator: "dolanmiu/docx",
          generatorVersion: "9.8.1",
          generatorLicense: "MIT",
          structuralMethod: "direct-ooxml",
          serializerVersion: STRUCTURAL_DOCX_VERSION,
        };
      }),
      rendererVersions: {
        baseline: "t031-1",
        markdown: CANONICAL_MARKDOWN_VERSION,
        docx: STRUCTURAL_DOCX_VERSION,
      },
      verificationStatus: "not-independently-verified",
      independentVerifierOwner: "T038",
    },
  });

  const standardMarkdown = markdownByRole.get("standard-markdown");
  const fullFidelityMarkdown = markdownByRole.get("full-fidelity-markdown");
  const standardDocx = docxByRole.get("standard-docx");
  if (
    standardMarkdown === undefined ||
    fullFidelityMarkdown === undefined ||
    standardDocx === undefined
  ) {
    throw new RawNormalizedBaselineError(
      "INCOMPLETE_BRANCH_TREE",
      "renderer artifact inventory is incomplete",
    );
  }

  const artifacts = Object.freeze([
    rawArtifact,
    normalizedArtifact,
    standardMarkdown,
    standardDocx,
    fullFidelityMarkdown,
    record,
  ]);

  for (const artifact of artifacts) {
    assertNoHtmlPath(artifact.relativePath);
    if (artifact.htmlEmitted !== false) {
      throw new RawNormalizedBaselineError(
        "HTML_ARTIFACT_FORBIDDEN",
        "HTML artifacts are forbidden",
      );
    }
    if (artifact.kind === "markdown-transcript") {
      if (
        artifact.mediaType !== "text/markdown" ||
        artifact.transcriptEmitted !== true
      ) {
        throw new RawNormalizedBaselineError(
          "HTML_ARTIFACT_FORBIDDEN",
          "markdown transcripts must be text/markdown",
        );
      }
    } else if (artifact.kind === "docx-transcript") {
      if (
        artifact.mediaType !== DOCX_MEDIA_TYPE ||
        artifact.transcriptEmitted !== true ||
        !artifact.relativePath.endsWith(".docx") ||
        artifact.relativePath.includes("Deferred Outputs/")
      ) {
        throw new RawNormalizedBaselineError(
          "HTML_ARTIFACT_FORBIDDEN",
          "DOCX transcripts must be structural OOXML files",
        );
      }
    } else if (
      artifact.mediaType !== "application/json" ||
      artifact.transcriptEmitted !== false
    ) {
      throw new RawNormalizedBaselineError(
        "HTML_ARTIFACT_FORBIDDEN",
        "non-transcript baseline artifacts must remain JSON",
      );
    }
  }

  const nodeIds = tree.nodes.map((node) => node.id);
  if (nodeIds.length !== new Set(nodeIds).size) {
    throw new RawNormalizedBaselineError(
      "INCOMPLETE_BRANCH_TREE",
      "branch evidence dropped or duplicated a mapping node",
    );
  }

  return Object.freeze({
    schemaVersion: RAW_NORMALIZED_BASELINE_VERSION,
    conversationId,
    byteAuthority: parsed.byteAuthority,
    originalByteSha256: parsed.originalByteSha256,
    canonicalObjectSha256: parsed.canonicalObjectSha256,
    branchNodeIds: Object.freeze(nodeIds),
    activePathNodeIds: tree.activePathNodeIds,
    htmlArtifactEmitted: false,
    branchAnnexEmitted: false,
    markdownTranscriptsEmitted: true,
    docxTranscriptsEmitted: true,
    canonicalTranscriptsEmitted: true,
    verificationStatus: "not-independently-verified",
    independentVerifierOwner: "T038",
    normalized,
    artifacts,
  });
}

export function reopenRawBaseline(bytes: Uint8Array): NormalizedJsonValue {
  const text = decodeUtf8(bytes);
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!isRecord(parsed)) {
      throw new Error("not an object");
    }
    return parsed as NormalizedJsonValue;
  } catch {
    throw new RawNormalizedBaselineError(
      "INVALID_RAW_JSON",
      "stored raw conversation JSON could not be reopened",
    );
  }
}

export function reopenNormalizedBaseline(
  bytes: Uint8Array,
): NormalizedConversation {
  try {
    return parseNormalizedConversation(decodeUtf8(bytes));
  } catch {
    throw new RawNormalizedBaselineError(
      "NORMALIZED_READBACK_FAILED",
      "stored normalized conversation JSON could not be reopened",
    );
  }
}

export function baselineArtifact(
  baseline: RawNormalizedBaseline,
  role: TransactionArtifactRole,
): BaselineArtifact {
  const artifact = baseline.artifacts.find(
    (candidate) => candidate.role === role,
  );
  if (artifact === undefined) {
    throw new RawNormalizedBaselineError(
      "INCOMPLETE_BRANCH_TREE",
      `baseline is missing artifact role ${role}`,
    );
  }
  return artifact;
}

function joinConversationPath(
  conversationRoot: string,
  relativePath: string,
): string {
  const root = conversationRoot.replace(/\/+$/, "");
  return root.length === 0
    ? relativePath
    : `${root}/${relativePath}`;
}

export function createBaselineTransactionPreparation(input: {
  readonly baseline: RawNormalizedBaseline;
  readonly conversationRoot: string;
  readonly commitId: string;
  readonly runId?: string;
  readonly startedAt: string;
  readonly baseRevision: number | null;
  readonly baseRawSha256: string | null;
  readonly baseIndexSha256: string | null;
  readonly candidateIndexSha256: string;
}): ConversationTransactionPreparation {
  const raw = baselineArtifact(input.baseline, "raw");
  return {
    commitId: input.commitId,
    conversationId: input.baseline.conversationId,
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    startedAt: input.startedAt,
    baseRevision: input.baseRevision,
    candidateRevision: (input.baseRevision ?? 0) + 1,
    baseRawSha256: input.baseRawSha256,
    candidateRawSha256: raw.sha256,
    baseIndexSha256: input.baseIndexSha256,
    candidateIndexSha256: input.candidateIndexSha256,
    artifacts: input.baseline.artifacts.map((artifact) => ({
      role: artifact.role,
      targetPath: joinConversationPath(
        input.conversationRoot,
        artifact.relativePath,
      ),
      candidateSha256: artifact.sha256,
      expectedByteLength: artifact.bytes.byteLength,
    })),
  };
}
