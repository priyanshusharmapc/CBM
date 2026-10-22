import type { RenderPresentation } from "./presentation.js";
import type {
  ConversationTransactionPreparation,
  TransactionArtifactRole,
} from "../archive/conversation-transaction.js";
import {
  parseNormalizedConversation,
  serializeNormalizedConversation,
  type NormalizedAssetReference,
  type NormalizedContentBlock,
  type NormalizedConversation,
  type NormalizedJsonObject,
  type NormalizedJsonValue,
} from "../domain/normalized-content.js";
import { serializeCanonicalJson } from "../ingest/canonical-candidate.js";
import {
  CANONICAL_MARKDOWN_VERSION,
  renderCanonicalMarkdown,
  type CanonicalMarkdownProfile,
} from "./canonical-markdown.js";
import {
  DOCX_MEDIA_TYPE,
  FULL_FIDELITY_DOCX_FILENAME,
  STANDARD_DOCX_FILENAME,
  STRUCTURAL_DOCX_VERSION,
  renderStructuralDocx,
  type StructuralDocxProfile,
} from "./structural-docx.js";
import {
  compareCodeUnitStrings,
} from "../shared/deterministic-json.js";
import { sha256Bytes } from "../shared/sha256.js";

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
  {
    role: "full-fidelity-docx",
    profile: "full-fidelity",
    filename: FULL_FIDELITY_DOCX_FILENAME,
  },
] as const satisfies readonly {
  readonly role: "standard-docx" | "full-fidelity-docx";
  readonly profile: StructuralDocxProfile;
  readonly filename: string;
}[];

const BASELINE_EXTRA_KEYS = [
  "outputBaseline",
  "rawIntegrity",
  "branchTree",
] as const;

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
  readonly role: "standard-docx" | "full-fidelity-docx";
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
  return {
    messageId,
    kind: block.kind,
    sourceId: asset.sourceId,
    originalName: asset.originalName,
    sha256: asset.sha256,
  };
}

function attachmentInventory(
  conversation: NormalizedConversation,
): readonly NormalizedJsonObject[] {
  const entries: NormalizedJsonObject[] = [];
  for (const message of conversation.messages) {
    for (const block of message.content) {
      const entry = assetInventoryEntry(
        message.messageId,
        block,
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

function withBaselineExtras(
  conversation: NormalizedConversation,
  extras: NormalizedJsonObject,
): NormalizedConversation {
  const preserved: Record<string, NormalizedJsonValue> = {};
  const existing = conversation.sourceExtras;
  if (existing !== null) {
    for (const key of Object.keys(existing)) {
      if (
        !BASELINE_EXTRA_KEYS.includes(
          key as (typeof BASELINE_EXTRA_KEYS)[number],
        )
      ) {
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
  }
  return Object.freeze({
    conversationId: conversation.conversationId,
    messages: conversation.messages,
    nonMessageObjects: conversation.nonMessageObjects,
    sourceExtras: Object.freeze({
      ...preserved,
      outputBaseline: extras.outputBaseline ?? null,
      rawIntegrity: extras.rawIntegrity ?? null,
      branchTree: extras.branchTree ?? null,
    }),
  });
}

function parseRawSource(source: RawBaselineSource): {
  readonly rawObject: Record<string, unknown>;
  readonly storedBytes: Uint8Array;
  readonly byteAuthority: RawByteAuthority;
  readonly originalByteSha256: string | null;
  readonly canonicalObjectSha256: string;
} {
  if (source.authority === "original-bytes") {
    const storedBytes = new Uint8Array(source.bytes);
    const parsed = JSON.parse(decodeUtf8(storedBytes)) as unknown;
    if (!isRecord(parsed)) {
      throw new RawNormalizedBaselineError(
        "INVALID_RAW_JSON",
        "raw conversation JSON must be an object",
      );
    }
    const canonicalText = `${serializeCanonicalJson(
      parsed as NormalizedJsonValue,
    )}\n`;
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
  const normalized = withBaselineExtras(input.normalized, {
    outputBaseline: {
      schemaVersion: RAW_NORMALIZED_BASELINE_VERSION,
      task: "T031",
      htmlArtifactEmitted: false,
      branchAnnexEmitted: false,
      markdownTranscriptsEmitted: true,
      docxTranscriptsEmitted: true,
      canonicalTranscriptsEmitted: true,
      verificationStatus: "not-independently-verified",
    },
    rawIntegrity: {
      byteAuthority: parsed.byteAuthority,
      originalByteSha256: parsed.originalByteSha256,
      canonicalObjectSha256: parsed.canonicalObjectSha256,
      storedSha256,
    },
    branchTree: branchTreeJson(tree),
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
      profile: output.profile,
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
      conversationId,
      title: nonEmptyString(parsed.rawObject.title),
      projectId: nonEmptyString(parsed.rawObject.project_id),
      projectName: nonEmptyString(parsed.rawObject.project_name),
      createTime: optionalFiniteNumber(parsed.rawObject.create_time),
      updateTime: optionalFiniteNumber(parsed.rawObject.update_time),
      messageCount: normalized.messages.length,
      activePathMessageCount,
      attachmentInventory: attachmentInventory(normalized),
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
  const fullFidelityDocx = docxByRole.get("full-fidelity-docx");
  if (
    standardMarkdown === undefined ||
    fullFidelityMarkdown === undefined ||
    standardDocx === undefined ||
    fullFidelityDocx === undefined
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
    fullFidelityDocx,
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
