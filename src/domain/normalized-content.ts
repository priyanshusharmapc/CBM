import {
  stringifyDeterministicJson,
} from "../shared/deterministic-json.js";

/** Schema 2 document identity (spec 05 section 43.4, REQ-OUT-031). */
export const NORMALIZED_CONVERSATION_SCHEMA_ID =
  "chatgpt-backup-manager/normalized-conversation" as const;

export const NORMALIZED_CONVERSATION_SCHEMA_VERSION =
  "2.0.0" as const;

/**
 * Product pipeline state. It belongs in `_record.json`, `_verification.json`
 * and the index, never in Normalized Conversation.json.
 */
export const NORMALIZED_PIPELINE_STATE_KEYS = [
  "outputBaseline",
  "verificationStatus",
  "independentVerifierOwner",
  "htmlArtifactEmitted",
  "branchAnnexEmitted",
  "markdownTranscriptsEmitted",
  "docxTranscriptsEmitted",
  "canonicalTranscriptsEmitted",
  "rendererVersions",
  "serializerVersion",
] as const;

export type NormalizedJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly NormalizedJsonValue[]
  | {
      readonly [key: string]: NormalizedJsonValue;
    };

export type NormalizedJsonObject = Readonly<
  Record<string, NormalizedJsonValue>
>;

export type NormalizedMessageRole =
  | "user"
  | "assistant"
  | "system"
  | "tool"
  | "other";

export interface NormalizedRole {
  readonly role: NormalizedMessageRole;
  readonly sourceRole: string;
}

export type NormalizedAssetCategoryKind =
  | "file"
  | "image"
  | "audio"
  | "video"
  | "realtime"
  | "other";

export interface NormalizedAssetCategory {
  readonly kind: NormalizedAssetCategoryKind;
  readonly sourceCategory: string;
}

export interface NormalizedAssetReference {
  readonly sourceId: string | null;
  readonly providerId: string | null;
  readonly originalName: string | null;
  readonly mimeType: string | null;
  readonly byteSize: number | null;
  readonly sha256: string | null;
  readonly category: NormalizedAssetCategory;
  readonly sourceExtras: NormalizedJsonObject | null;
}

export interface NormalizedCitationReference {
  readonly title: string | null;
  readonly url: string | null;
  readonly sourceId: string | null;
  readonly diagnostic: string | null;
  readonly sourceExtras: NormalizedJsonObject | null;
}

interface NormalizedBlockBase {
  readonly sourceExtras: NormalizedJsonObject | null;
}

export interface NormalizedTextBlock
  extends NormalizedBlockBase {
  readonly kind: "text";
  readonly text: string;
}

export interface NormalizedCodeBlock
  extends NormalizedBlockBase {
  readonly kind: "code";
  readonly code: string;
  readonly language: string | null;
}

export interface NormalizedExecutionOutputBlock
  extends NormalizedBlockBase {
  readonly kind: "execution-output";
  readonly output: string;
  readonly stream: "stdout" | "stderr" | "result" | "other";
  readonly exitCode: number | null;
}

export interface NormalizedFileAttachmentBlock
  extends NormalizedBlockBase {
  readonly kind: "file-attachment";
  readonly asset: NormalizedAssetReference;
}

export interface NormalizedImageBlock
  extends NormalizedBlockBase {
  readonly kind: "image";
  readonly asset: NormalizedAssetReference;
  readonly altText: string | null;
  readonly caption: string | null;
}

export interface NormalizedAudioTranscriptionBlock
  extends NormalizedBlockBase {
  readonly kind: "audio-transcription";
  readonly asset: NormalizedAssetReference | null;
  readonly transcript: string | null;
  readonly durationMs: number | null;
}

export interface NormalizedVideoRealtimeMediaBlock
  extends NormalizedBlockBase {
  readonly kind: "video-realtime-media-reference";
  readonly asset: NormalizedAssetReference;
  readonly description: string | null;
}

export interface NormalizedCitationBlock
  extends NormalizedBlockBase {
  readonly kind: "citation-reference";
  readonly reference: NormalizedCitationReference;
}

export interface NormalizedSearchSourceGroupBlock
  extends NormalizedBlockBase {
  readonly kind: "search-source-group";
  readonly query: string | null;
  readonly sources: readonly NormalizedCitationReference[];
}

export interface NormalizedToolCallBlock
  extends NormalizedBlockBase {
  readonly kind: "tool-call";
  readonly toolName: string;
  readonly callId: string | null;
  readonly arguments: NormalizedJsonValue;
}

export interface NormalizedToolResultBlock
  extends NormalizedBlockBase {
  readonly kind: "tool-result";
  readonly toolName: string;
  readonly callId: string | null;
  readonly result: NormalizedJsonValue;
}

export type NormalizedArtifactKind =
  | "canvas"
  | "text-doc"
  | "artifact"
  | "other-provider-object";

export interface NormalizedArtifactBlock
  extends NormalizedBlockBase {
  readonly kind: "artifact";
  readonly artifactKind: NormalizedArtifactKind;
  readonly sourceType: string;
  readonly sourceId: string | null;
  readonly title: string | null;
  readonly rawPayload: NormalizedJsonValue;
}

export interface NormalizedDeepResearchBlock
  extends NormalizedBlockBase {
  readonly kind: "deep-research";
  readonly title: string | null;
  readonly content: string | null;
  readonly sources: readonly NormalizedCitationReference[];
  readonly rawPayload: NormalizedJsonValue | null;
}

export interface NormalizedReasoningSummaryBlock
  extends NormalizedBlockBase {
  readonly kind: "reasoning-summary";
  readonly exposure: "provider-exposed-summary";
  readonly summary: string;
  readonly metadata: NormalizedJsonValue | null;
}

export interface NormalizedUnknownBlock
  extends NormalizedBlockBase {
  readonly kind: "unknown";
  readonly sourceType: string;
  readonly raw: NormalizedJsonValue;
  readonly diagnostic: "UNKNOWN_PROVIDER_CONTENT";
}

export type NormalizedContentBlock =
  | NormalizedTextBlock
  | NormalizedCodeBlock
  | NormalizedExecutionOutputBlock
  | NormalizedFileAttachmentBlock
  | NormalizedImageBlock
  | NormalizedAudioTranscriptionBlock
  | NormalizedVideoRealtimeMediaBlock
  | NormalizedCitationBlock
  | NormalizedSearchSourceGroupBlock
  | NormalizedToolCallBlock
  | NormalizedToolResultBlock
  | NormalizedArtifactBlock
  | NormalizedDeepResearchBlock
  | NormalizedReasoningSummaryBlock
  | NormalizedUnknownBlock;

export interface NormalizedMessage {
  readonly messageId: string;
  readonly role: NormalizedRole;
  readonly content: readonly NormalizedContentBlock[];
  readonly sourceExtras: NormalizedJsonObject | null;
}

export interface NormalizedNonMessageObject {
  readonly kind: "non-message-object";
  readonly objectKind: NormalizedArtifactKind | "unknown";
  readonly sourceType: string;
  readonly sourceId: string | null;
  readonly title: string | null;
  readonly rawPayload: NormalizedJsonValue;
  readonly diagnostic:
    | null
    | "UNKNOWN_PROVIDER_OBJECT";
  readonly sourceExtras: NormalizedJsonObject | null;
}

/** Provider value unchanged, plus a derived UTC instant when one can be derived. */
export interface NormalizedTimestamp {
  readonly source: NormalizedJsonValue;
  readonly iso: string | null;
}

export interface NormalizedNamedRef {
  readonly id: string | null;
  readonly name: string | null;
}

export interface NormalizedGizmoRef {
  readonly id: string | null;
  readonly type: string | null;
}

export interface NormalizedConversationFlags {
  readonly archived: boolean | null;
  readonly starred: boolean | null;
  readonly pinned: boolean | null;
}

export interface NormalizedActivePathEntry {
  readonly nodeId: string;
  readonly messageId: string;
  readonly messageNumber: number;
  readonly turnNumber: number | null;
}

export interface NormalizedConversationCounts {
  readonly treeNodes: number;
  readonly messages: number;
  readonly activePathMessages: number;
  readonly turns: number;
  readonly alternateBranches: number;
  readonly attachments: number;
}

export interface NormalizedConversationSource {
  readonly kind: string | null;
  readonly sourceRef: string | null;
  readonly rawSha256: string | null;
  readonly byteAuthority:
    | "original-bytes"
    | "canonical-object"
    | null;
}

/** Schema 2 header. Absent on an in-memory schema 1 conversation. */
export interface NormalizedConversationHeader {
  readonly title: string | null;
  readonly project: NormalizedNamedRef | null;
  readonly gizmo: NormalizedGizmoRef | null;
  readonly createdAt: NormalizedTimestamp;
  readonly updatedAt: NormalizedTimestamp;
  readonly flags: NormalizedConversationFlags;
  readonly models: readonly string[];
  readonly source: NormalizedConversationSource;
  readonly currentNodeId: string | null;
  readonly activePath: readonly NormalizedActivePathEntry[];
  readonly counts: NormalizedConversationCounts;
}

export type NormalizedAttachmentKind =
  | "file"
  | "image"
  | "generated-image";

/** One logical attachment. Sizes and hashes are the stored bytes when stored. */
export interface NormalizedAttachmentRecord {
  readonly providerId: string | null;
  readonly originalName: string | null;
  readonly displayName: string | null;
  readonly kind: NormalizedAttachmentKind;
  readonly mimeType: string | null;
  readonly byteSize: number | null;
  readonly sha256: string | null;
  readonly archivePath: string | null;
  readonly messageIds: readonly string[];
}

export interface NormalizedConversation {
  readonly conversationId: string;
  readonly messages: readonly NormalizedMessage[];
  readonly nonMessageObjects:
    readonly NormalizedNonMessageObject[];
  readonly sourceExtras: NormalizedJsonObject | null;
  /** Present on a schema 2 file. Schema 1 objects omit the envelope. */
  readonly schema?: typeof NORMALIZED_CONVERSATION_SCHEMA_ID;
  readonly schemaVersion?:
    typeof NORMALIZED_CONVERSATION_SCHEMA_VERSION;
  readonly conversation?: NormalizedConversationHeader;
  readonly attachments?:
    readonly NormalizedAttachmentRecord[];
}

export interface SourceAssetReferenceInput {
  readonly sourceId?: string | null;
  readonly providerId?: string | null;
  readonly originalName?: string | null;
  readonly mimeType?: string | null;
  readonly byteSize?: number | null;
  readonly sha256?: string | null;
  readonly sourceCategory: string;
  readonly sourceExtras?: NormalizedJsonObject | null;
}

export interface SourceCitationReferenceInput {
  readonly title?: string | null;
  readonly url?: string | null;
  readonly sourceId?: string | null;
  readonly diagnostic?: string | null;
  readonly sourceExtras?: NormalizedJsonObject | null;
}

interface SourceBlockBase {
  readonly sourceExtras?: NormalizedJsonObject | null;
}

export interface SourceTextBlock extends SourceBlockBase {
  readonly type: "text";
  readonly text: string;
}

export interface SourceCodeBlock extends SourceBlockBase {
  readonly type: "code";
  readonly code: string;
  readonly language?: string | null;
}

export interface SourceExecutionOutputBlock
  extends SourceBlockBase {
  readonly type: "execution-output";
  readonly output: string;
  readonly stream?: "stdout" | "stderr" | "result" | "other";
  readonly exitCode?: number | null;
}

export interface SourceFileAttachmentBlock
  extends SourceBlockBase {
  readonly type: "file-attachment";
  readonly asset: SourceAssetReferenceInput;
}

export interface SourceImageBlock extends SourceBlockBase {
  readonly type: "image";
  readonly asset: SourceAssetReferenceInput;
  readonly altText?: string | null;
  readonly caption?: string | null;
}

export interface SourceAudioTranscriptionBlock
  extends SourceBlockBase {
  readonly type: "audio-transcription";
  readonly asset?: SourceAssetReferenceInput | null;
  readonly transcript?: string | null;
  readonly durationMs?: number | null;
}

export interface SourceVideoRealtimeMediaBlock
  extends SourceBlockBase {
  readonly type: "video-realtime-media-reference";
  readonly asset: SourceAssetReferenceInput;
  readonly description?: string | null;
}

export interface SourceCitationBlock
  extends SourceBlockBase {
  readonly type: "citation-reference";
  readonly reference: SourceCitationReferenceInput;
}

export interface SourceSearchSourceGroupBlock
  extends SourceBlockBase {
  readonly type: "search-source-group";
  readonly query?: string | null;
  readonly sources: readonly SourceCitationReferenceInput[];
}

export interface SourceToolCallBlock
  extends SourceBlockBase {
  readonly type: "tool-call";
  readonly toolName: string;
  readonly callId?: string | null;
  readonly arguments: NormalizedJsonValue;
}

export interface SourceToolResultBlock
  extends SourceBlockBase {
  readonly type: "tool-result";
  readonly toolName: string;
  readonly callId?: string | null;
  readonly result: NormalizedJsonValue;
}

export interface SourceArtifactBlock
  extends SourceBlockBase {
  readonly type: "artifact";
  readonly artifactKind:
    | "canvas"
    | "text-doc"
    | "artifact"
    | "other-provider-object";
  readonly sourceType: string;
  readonly sourceId?: string | null;
  readonly title?: string | null;
  readonly rawPayload: NormalizedJsonValue;
}

export interface SourceDeepResearchBlock
  extends SourceBlockBase {
  readonly type: "deep-research";
  readonly title?: string | null;
  readonly content?: string | null;
  readonly sources?: readonly SourceCitationReferenceInput[];
  readonly rawPayload?: NormalizedJsonValue | null;
}

export interface SourceReasoningSummaryBlock
  extends SourceBlockBase {
  readonly type: "reasoning-summary";
  readonly exposure: "provider-exposed";
  readonly summary: string;
  readonly metadata?: NormalizedJsonValue | null;
}

export interface SourceUnknownBlock
  extends SourceBlockBase {
  readonly type: "unknown";
  readonly sourceType: string;
  readonly raw: NormalizedJsonValue;
}

export interface SourcePrivateReasoningBlock
  extends SourceBlockBase {
  readonly type:
    | "private-reasoning"
    | "chain-of-thought";
  readonly raw?: NormalizedJsonValue;
}

export type ProviderExposedContentBlock =
  | SourceTextBlock
  | SourceCodeBlock
  | SourceExecutionOutputBlock
  | SourceFileAttachmentBlock
  | SourceImageBlock
  | SourceAudioTranscriptionBlock
  | SourceVideoRealtimeMediaBlock
  | SourceCitationBlock
  | SourceSearchSourceGroupBlock
  | SourceToolCallBlock
  | SourceToolResultBlock
  | SourceArtifactBlock
  | SourceDeepResearchBlock
  | SourceReasoningSummaryBlock
  | SourceUnknownBlock
  | SourcePrivateReasoningBlock;

export interface ProviderExposedMessageInput {
  readonly messageId: string;
  readonly sourceRole: string;
  readonly content: readonly ProviderExposedContentBlock[];
  readonly sourceExtras?: NormalizedJsonObject | null;
}

export interface ProviderExposedNonMessageObjectInput {
  readonly objectKind:
    | "canvas"
    | "text-doc"
    | "artifact"
    | "other-provider-object"
    | "unknown";
  readonly sourceType: string;
  readonly sourceId?: string | null;
  readonly title?: string | null;
  readonly rawPayload: NormalizedJsonValue;
  readonly sourceExtras?: NormalizedJsonObject | null;
}

export interface ProviderExposedConversationInput {
  readonly conversationId: string;
  readonly messages: readonly ProviderExposedMessageInput[];
  readonly nonMessageObjects?:
    readonly ProviderExposedNonMessageObjectInput[];
  readonly sourceExtras?: NormalizedJsonObject | null;
}

export class NormalizedContentError extends Error {
  readonly code:
    | "INVALID_CONTENT"
    | "INVALID_JSON"
    | "PRIVATE_REASONING_FORBIDDEN"
    | "UNRESOLVED_REFERENCE_DIAGNOSTIC_REQUIRED"
    | "UNSUPPORTED_SOURCE_BLOCK"
    | "UNSUPPORTED_NORMALIZED_BLOCK";

  constructor(
    code: NormalizedContentError["code"],
    message: string,
  ) {
    super(message);
    this.name = "NormalizedContentError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  if (typeof value !== "string") {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be a string",
    );
  }
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function nullableNonEmpty(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return nonEmpty(value, label);
}

function exactText(
  value: unknown,
  label: string,
): string {
  if (typeof value !== "string") {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be a string",
    );
  }
  return value;
}

function optionalExactText(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be a string or null",
    );
  }
  return value;
}

function assertFiniteNonNegative(
  value: number,
  label: string,
): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be a finite non-negative number",
    );
  }
  return value;
}

function assertIntegerOrNull(
  value: number | null | undefined,
  label: string,
): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (!Number.isSafeInteger(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be a safe integer or null",
    );
  }
  return value;
}

function cloneJsonInternal(
  value: unknown,
  seen: Set<object>,
): NormalizedJsonValue {
  if (value === null) {
    return null;
  }
  if (
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new NormalizedContentError(
        "INVALID_JSON",
        "JSON numbers must be finite",
      );
    }
    return value;
  }
  if (typeof value !== "object") {
    throw new NormalizedContentError(
      "INVALID_JSON",
      "source evidence must be JSON-compatible",
    );
  }

  if (seen.has(value)) {
    throw new NormalizedContentError(
      "INVALID_JSON",
      "source evidence cannot contain cycles",
    );
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return Object.freeze(
        value.map((entry) =>
          cloneJsonInternal(entry, seen),
        ),
      );
    }

    const source = value as Record<string, unknown>;
    const target: Record<string, NormalizedJsonValue> = {};
    for (const key of Object.keys(source)) {
      const entry = source[key];
      if (entry === undefined) {
        throw new NormalizedContentError(
          "INVALID_JSON",
          "source evidence cannot contain undefined values",
        );
      }
      Object.defineProperty(target, key, {
        value: cloneJsonInternal(entry, seen),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return Object.freeze(target);
  } finally {
    seen.delete(value);
  }
}

export function cloneNormalizedJson(
  value: unknown,
): NormalizedJsonValue {
  return cloneJsonInternal(value, new Set<object>());
}

function cloneJsonObject(
  value:
    | NormalizedJsonObject
    | null
    | undefined,
): NormalizedJsonObject | null {
  if (value === undefined || value === null) {
    return null;
  }
  const cloned = cloneNormalizedJson(value);
  if (
    cloned === null ||
    Array.isArray(cloned) ||
    typeof cloned !== "object"
  ) {
    throw new NormalizedContentError(
      "INVALID_JSON",
      "sourceExtras must be a JSON object",
    );
  }
  return cloned as NormalizedJsonObject;
}

export function normalizeProviderRole(
  sourceRole: string,
): NormalizedRole {
  const exact = nonEmpty(sourceRole, "sourceRole");
  const normalized = exact.toLowerCase();
  const role: NormalizedMessageRole =
    normalized === "user" ||
    normalized === "assistant" ||
    normalized === "system" ||
    normalized === "tool"
      ? normalized
      : "other";

  return Object.freeze({
    role,
    sourceRole: exact,
  });
}

export function normalizeAssetCategory(
  sourceCategory: string,
): NormalizedAssetCategory {
  const exact = nonEmpty(
    sourceCategory,
    "sourceCategory",
  );
  const normalized = exact.toLowerCase();
  let kind: NormalizedAssetCategoryKind;
  switch (normalized) {
    case "file":
    case "attachment":
      kind = "file";
      break;
    case "image":
      kind = "image";
      break;
    case "audio":
    case "transcription":
      kind = "audio";
      break;
    case "video":
      kind = "video";
      break;
    case "realtime":
    case "realtime-media":
      kind = "realtime";
      break;
    default:
      kind = "other";
      break;
  }
  return Object.freeze({
    kind,
    sourceCategory: exact,
  });
}

function normalizeSha256(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "sha256 must be lowercase 64-character hex",
    );
  }
  return normalized;
}

export function normalizeAssetReference(
  input: SourceAssetReferenceInput,
): NormalizedAssetReference {
  const byteSize =
    input.byteSize === undefined ||
    input.byteSize === null
      ? null
      : assertFiniteNonNegative(
          input.byteSize,
          "asset byteSize",
        );
  if (
    byteSize !== null &&
    !Number.isSafeInteger(byteSize)
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "asset byteSize must be a safe integer",
    );
  }

  return Object.freeze({
    sourceId: nullableNonEmpty(
      input.sourceId,
      "asset sourceId",
    ),
    providerId: nullableNonEmpty(
      input.providerId,
      "asset providerId",
    ),
    originalName: nullableNonEmpty(
      input.originalName,
      "asset originalName",
    ),
    mimeType:
      input.mimeType === undefined ||
      input.mimeType === null
        ? null
        : nonEmpty(
            input.mimeType,
            "asset mimeType",
          ).toLowerCase(),
    byteSize,
    sha256: normalizeSha256(input.sha256),
    category: normalizeAssetCategory(
      input.sourceCategory,
    ),
    sourceExtras: cloneJsonObject(
      input.sourceExtras,
    ),
  });
}

export function normalizeCitationReference(
  input: SourceCitationReferenceInput,
): NormalizedCitationReference {
  const title = nullableNonEmpty(
    input.title,
    "citation title",
  );
  const url = nullableNonEmpty(
    input.url,
    "citation url",
  );
  const sourceId = nullableNonEmpty(
    input.sourceId,
    "citation sourceId",
  );
  const diagnostic = nullableNonEmpty(
    input.diagnostic,
    "citation diagnostic",
  );

  if (
    url === null &&
    sourceId === null &&
    diagnostic === null
  ) {
    throw new NormalizedContentError(
      "UNRESOLVED_REFERENCE_DIAGNOSTIC_REQUIRED",
      "a citation without URL/source identity must retain an unresolved-reference diagnostic",
    );
  }

  return Object.freeze({
    title,
    url,
    sourceId,
    diagnostic,
    sourceExtras: cloneJsonObject(
      input.sourceExtras,
    ),
  });
}

function baseExtras(
  block: SourceBlockBase,
): NormalizedJsonObject | null {
  return cloneJsonObject(block.sourceExtras);
}

export function normalizeProviderExposedBlock(
  block: ProviderExposedContentBlock,
): NormalizedContentBlock {
  switch (block.type) {
    case "text":
      return Object.freeze({
        kind: "text",
        text: exactText(block.text, "text"),
        sourceExtras: baseExtras(block),
      });

    case "code":
      return Object.freeze({
        kind: "code",
        code: exactText(block.code, "code"),
        language: nullableNonEmpty(
          block.language,
          "code language",
        ),
        sourceExtras: baseExtras(block),
      });

    case "execution-output":
      return Object.freeze({
        kind: "execution-output",
        output: exactText(
          block.output,
          "execution output",
        ),
        stream: block.stream ?? "result",
        exitCode: assertIntegerOrNull(
          block.exitCode,
          "execution exitCode",
        ),
        sourceExtras: baseExtras(block),
      });

    case "file-attachment":
      return Object.freeze({
        kind: "file-attachment",
        asset: normalizeAssetReference(block.asset),
        sourceExtras: baseExtras(block),
      });

    case "image":
      return Object.freeze({
        kind: "image",
        asset: normalizeAssetReference(block.asset),
        altText: optionalExactText(
          block.altText,
          "image altText",
        ),
        caption: optionalExactText(
          block.caption,
          "image caption",
        ),
        sourceExtras: baseExtras(block),
      });

    case "audio-transcription": {
      const durationMs =
        block.durationMs === undefined ||
        block.durationMs === null
          ? null
          : assertFiniteNonNegative(
              block.durationMs,
              "audio durationMs",
            );
      return Object.freeze({
        kind: "audio-transcription",
        asset:
          block.asset === undefined ||
          block.asset === null
            ? null
            : normalizeAssetReference(block.asset),
        transcript: optionalExactText(
          block.transcript,
          "audio transcript",
        ),
        durationMs,
        sourceExtras: baseExtras(block),
      });
    }

    case "video-realtime-media-reference":
      return Object.freeze({
        kind: "video-realtime-media-reference",
        asset: normalizeAssetReference(block.asset),
        description: optionalExactText(
          block.description,
          "media description",
        ),
        sourceExtras: baseExtras(block),
      });

    case "citation-reference":
      return Object.freeze({
        kind: "citation-reference",
        reference: normalizeCitationReference(
          block.reference,
        ),
        sourceExtras: baseExtras(block),
      });

    case "search-source-group":
      return Object.freeze({
        kind: "search-source-group",
        query: optionalExactText(
          block.query,
          "search query",
        ),
        sources: Object.freeze(
          block.sources.map((source) =>
            normalizeCitationReference(source),
          ),
        ),
        sourceExtras: baseExtras(block),
      });

    case "tool-call":
      return Object.freeze({
        kind: "tool-call",
        toolName: nonEmpty(
          block.toolName,
          "toolName",
        ),
        callId: nullableNonEmpty(
          block.callId,
          "tool callId",
        ),
        arguments: cloneNormalizedJson(
          block.arguments,
        ),
        sourceExtras: baseExtras(block),
      });

    case "tool-result":
      return Object.freeze({
        kind: "tool-result",
        toolName: nonEmpty(
          block.toolName,
          "toolName",
        ),
        callId: nullableNonEmpty(
          block.callId,
          "tool callId",
        ),
        result: cloneNormalizedJson(block.result),
        sourceExtras: baseExtras(block),
      });

    case "artifact":
      return Object.freeze({
        kind: "artifact",
        artifactKind: block.artifactKind,
        sourceType: nonEmpty(
          block.sourceType,
          "artifact sourceType",
        ),
        sourceId: nullableNonEmpty(
          block.sourceId,
          "artifact sourceId",
        ),
        title: optionalExactText(
          block.title,
          "artifact title",
        ),
        rawPayload: cloneNormalizedJson(
          block.rawPayload,
        ),
        sourceExtras: baseExtras(block),
      });

    case "deep-research":
      return Object.freeze({
        kind: "deep-research",
        title: optionalExactText(
          block.title,
          "deep research title",
        ),
        content: optionalExactText(
          block.content,
          "deep research content",
        ),
        sources: Object.freeze(
          (block.sources ?? []).map((source) =>
            normalizeCitationReference(source),
          ),
        ),
        rawPayload:
          block.rawPayload === undefined ||
          block.rawPayload === null
            ? null
            : cloneNormalizedJson(
                block.rawPayload,
              ),
        sourceExtras: baseExtras(block),
      });

    case "reasoning-summary":
      if (block.exposure !== "provider-exposed") {
        throw new NormalizedContentError(
          "PRIVATE_REASONING_FORBIDDEN",
          "only provider-exposed reasoning summaries may be normalized",
        );
      }
      return Object.freeze({
        kind: "reasoning-summary",
        exposure: "provider-exposed-summary",
        summary: exactText(
          block.summary,
          "reasoning summary",
        ),
        metadata:
          block.metadata === undefined ||
          block.metadata === null
            ? null
            : cloneNormalizedJson(block.metadata),
        sourceExtras: baseExtras(block),
      });

    case "unknown":
      return Object.freeze({
        kind: "unknown",
        sourceType: nonEmpty(
          block.sourceType,
          "unknown sourceType",
        ),
        raw: cloneNormalizedJson(block.raw),
        diagnostic: "UNKNOWN_PROVIDER_CONTENT",
        sourceExtras: baseExtras(block),
      });

    case "private-reasoning":
    case "chain-of-thought":
      throw new NormalizedContentError(
        "PRIVATE_REASONING_FORBIDDEN",
        "hidden/private chain-of-thought is not an extraction or normalization target",
      );

    default: {
      const unknownBlock = block as {
        readonly type?: unknown;
      };
      throw new NormalizedContentError(
        "UNSUPPORTED_SOURCE_BLOCK",
        "unsupported provider content block type: " +
          String(unknownBlock.type),
      );
    }
  }
}

export function normalizeProviderExposedMessage(
  input: ProviderExposedMessageInput,
): NormalizedMessage {
  return Object.freeze({
    messageId: nonEmpty(
      input.messageId,
      "messageId",
    ),
    role: normalizeProviderRole(input.sourceRole),
    content: Object.freeze(
      input.content.map((block) =>
        normalizeProviderExposedBlock(block),
      ),
    ),
    sourceExtras: cloneJsonObject(
      input.sourceExtras,
    ),
  });
}

export function normalizeProviderExposedNonMessageObject(
  input: ProviderExposedNonMessageObjectInput,
): NormalizedNonMessageObject {
  const knownKinds = new Set([
    "canvas",
    "text-doc",
    "artifact",
    "other-provider-object",
    "unknown",
  ]);
  if (!knownKinds.has(input.objectKind)) {
    throw new NormalizedContentError(
      "UNSUPPORTED_SOURCE_BLOCK",
      "unsupported provider non-message object kind: " +
        String(input.objectKind),
    );
  }

  return Object.freeze({
    kind: "non-message-object" as const,
    objectKind: input.objectKind,
    sourceType: nonEmpty(
      input.sourceType,
      "non-message sourceType",
    ),
    sourceId: nullableNonEmpty(
      input.sourceId,
      "non-message sourceId",
    ),
    title: optionalExactText(
      input.title,
      "non-message title",
    ),
    rawPayload: cloneNormalizedJson(
      input.rawPayload,
    ),
    diagnostic:
      input.objectKind === "unknown"
        ? ("UNKNOWN_PROVIDER_OBJECT" as const)
        : null,
    sourceExtras: cloneJsonObject(
      input.sourceExtras,
    ),
  });
}

function assertUniqueMessageIds(
  messages: readonly NormalizedMessage[],
): void {
  const seen = new Set<string>();
  for (const message of messages) {
    if (seen.has(message.messageId)) {
      throw new NormalizedContentError(
        "INVALID_CONTENT",
        "normalized conversation contains duplicate messageId: " +
          message.messageId,
      );
    }
    seen.add(message.messageId);
  }
}

export function normalizeProviderExposedConversation(
  input: ProviderExposedConversationInput,
): NormalizedConversation {
  const messages = Object.freeze(
    input.messages.map((message) =>
      normalizeProviderExposedMessage(message),
    ),
  );
  assertUniqueMessageIds(messages);
  return Object.freeze({
    conversationId: nonEmpty(
      input.conversationId,
      "conversationId",
    ),
    messages,
    nonMessageObjects: Object.freeze(
      (input.nonMessageObjects ?? []).map((object) =>
        normalizeProviderExposedNonMessageObject(object),
      ),
    ),
    sourceExtras: cloneJsonObject(
      input.sourceExtras,
    ),
  });
}

const BLOCK_KINDS = new Set<string>([
  "text",
  "code",
  "execution-output",
  "file-attachment",
  "image",
  "audio-transcription",
  "video-realtime-media-reference",
  "citation-reference",
  "search-source-group",
  "tool-call",
  "tool-result",
  "artifact",
  "deep-research",
  "reasoning-summary",
  "unknown",
]);

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function requireNullableString(
  value: unknown,
  label: string,
): void {
  if (value !== null && typeof value !== "string") {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be string or null",
    );
  }
}

function requireNonEmptyString(
  value: unknown,
  label: string,
): void {
  nonEmpty(exactText(value, label), label);
}

function requireNullableNonEmptyString(
  value: unknown,
  label: string,
): void {
  if (value !== null) {
    requireNonEmptyString(value, label);
  }
}

function requireJsonObjectOrNull(
  value: unknown,
  label: string,
): void {
  if (
    value !== null &&
    (!isRecord(value) || Array.isArray(value))
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be object or null",
    );
  }
  if (value !== null) {
    cloneNormalizedJson(value);
  }
}

function validateAssetReference(value: unknown): void {
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "asset reference must be an object",
    );
  }
  requireNullableNonEmptyString(
    value.sourceId,
    "asset sourceId",
  );
  requireNullableNonEmptyString(
    value.providerId,
    "asset providerId",
  );
  requireNullableNonEmptyString(
    value.originalName,
    "asset originalName",
  );
  requireNullableNonEmptyString(
    value.mimeType,
    "asset mimeType",
  );
  requireNullableString(value.sha256, "asset sha256");
  if (
    value.sha256 !== null &&
    (typeof value.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(value.sha256))
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "asset sha256 must be lowercase 64-character hex or null",
    );
  }
  if (
    value.byteSize !== null &&
    (typeof value.byteSize !== "number" ||
      !Number.isSafeInteger(value.byteSize) ||
      value.byteSize < 0)
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "asset byteSize must be non-negative safe integer or null",
    );
  }
  if (
    !isRecord(value.category) ||
    ![
      "file",
      "image",
      "audio",
      "video",
      "realtime",
      "other",
    ].includes(String(value.category.kind)) ||
    typeof value.category.sourceCategory !== "string" ||
    value.category.sourceCategory.trim().length === 0
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "asset category is invalid",
    );
  }
  requireJsonObjectOrNull(
    value.sourceExtras,
    "asset sourceExtras",
  );
}

function validateCitationReferenceValue(value: unknown): void {
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "citation reference must be an object",
    );
  }
  requireNullableNonEmptyString(
    value.title,
    "citation title",
  );
  requireNullableNonEmptyString(
    value.url,
    "citation url",
  );
  requireNullableNonEmptyString(
    value.sourceId,
    "citation sourceId",
  );
  requireNullableNonEmptyString(
    value.diagnostic,
    "citation diagnostic",
  );
  if (
    value.url === null &&
    value.sourceId === null &&
    value.diagnostic === null
  ) {
    throw new NormalizedContentError(
      "UNRESOLVED_REFERENCE_DIAGNOSTIC_REQUIRED",
      "normalized unresolved citation must retain a diagnostic",
    );
  }
  requireJsonObjectOrNull(
    value.sourceExtras,
    "citation sourceExtras",
  );
}

function validateNormalizedBlock(
  value: unknown,
): asserts value is NormalizedContentBlock {
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "UNSUPPORTED_NORMALIZED_BLOCK",
      "normalized block must be an object",
    );
  }
  const kind = value.kind;
  if (
    typeof kind !== "string" ||
    !BLOCK_KINDS.has(kind)
  ) {
    throw new NormalizedContentError(
      "UNSUPPORTED_NORMALIZED_BLOCK",
      "normalized block kind is unsupported",
    );
  }

  requireJsonObjectOrNull(
    value.sourceExtras,
    "block sourceExtras",
  );

  switch (kind) {
    case "text":
      exactText(value.text, "text");
      break;
    case "code":
      exactText(value.code, "code");
      requireNullableString(
        value.language,
        "code language",
      );
      break;
    case "execution-output":
      exactText(value.output, "execution output");
      if (
        !["stdout", "stderr", "result", "other"].includes(
          String(value.stream),
        )
      ) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "execution output stream is invalid",
        );
      }
      if (
        value.exitCode !== null &&
        (typeof value.exitCode !== "number" ||
          !Number.isSafeInteger(value.exitCode))
      ) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "execution exitCode must be safe integer or null",
        );
      }
      break;
    case "file-attachment":
      validateAssetReference(value.asset);
      break;
    case "image":
      validateAssetReference(value.asset);
      requireNullableString(value.altText, "image altText");
      requireNullableString(value.caption, "image caption");
      break;
    case "audio-transcription":
      if (value.asset !== null) {
        validateAssetReference(value.asset);
      }
      requireNullableString(
        value.transcript,
        "audio transcript",
      );
      if (
        value.durationMs !== null &&
        (typeof value.durationMs !== "number" ||
          !Number.isFinite(value.durationMs) ||
          value.durationMs < 0)
      ) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "audio durationMs must be finite non-negative number or null",
        );
      }
      break;
    case "video-realtime-media-reference":
      validateAssetReference(value.asset);
      requireNullableString(
        value.description,
        "media description",
      );
      break;
    case "citation-reference":
      validateCitationReferenceValue(value.reference);
      break;
    case "search-source-group":
      requireNullableString(value.query, "search query");
      if (!Array.isArray(value.sources)) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "search sources must be an array",
        );
      }
      for (const source of value.sources) {
        validateCitationReferenceValue(source);
      }
      break;
    case "tool-call":
      requireNonEmptyString(value.toolName, "toolName");
      requireNullableString(value.callId, "tool callId");
      cloneNormalizedJson(value.arguments);
      break;
    case "tool-result":
      requireNonEmptyString(value.toolName, "toolName");
      requireNullableString(value.callId, "tool callId");
      cloneNormalizedJson(value.result);
      break;
    case "artifact":
      if (
        ![
          "canvas",
          "text-doc",
          "artifact",
          "other-provider-object",
        ].includes(String(value.artifactKind))
      ) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "artifact kind is invalid",
        );
      }
      requireNonEmptyString(
        value.sourceType,
        "artifact sourceType",
      );
      requireNullableString(value.sourceId, "artifact sourceId");
      requireNullableString(value.title, "artifact title");
      cloneNormalizedJson(value.rawPayload);
      break;
    case "deep-research":
      requireNullableString(
        value.title,
        "deep research title",
      );
      requireNullableString(
        value.content,
        "deep research content",
      );
      if (!Array.isArray(value.sources)) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "deep research sources must be an array",
        );
      }
      for (const source of value.sources) {
        validateCitationReferenceValue(source);
      }
      if (value.rawPayload !== null) {
        cloneNormalizedJson(value.rawPayload);
      }
      break;
    case "reasoning-summary":
      if (
        value.exposure !== "provider-exposed-summary"
      ) {
        throw new NormalizedContentError(
          "PRIVATE_REASONING_FORBIDDEN",
          "normalized reasoning must be provider-exposed summary only",
        );
      }
      exactText(value.summary, "reasoning summary");
      if (value.metadata !== null) {
        cloneNormalizedJson(value.metadata);
      }
      break;
    case "unknown":
      if (
        value.diagnostic !==
          "UNKNOWN_PROVIDER_CONTENT" ||
        typeof value.sourceType !== "string" ||
        value.sourceType.trim().length === 0
      ) {
        throw new NormalizedContentError(
          "UNSUPPORTED_NORMALIZED_BLOCK",
          "unknown content must preserve source type and unknown diagnostic",
        );
      }
      cloneNormalizedJson(value.raw);
      break;
  }

  cloneNormalizedJson(value);
}

function validateNormalizedMessage(
  value: unknown,
): asserts value is NormalizedMessage {
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "normalized message must be an object",
    );
  }
  if (
    typeof value.messageId !== "string" ||
    value.messageId.trim().length === 0 ||
    !isRecord(value.role) ||
    !Array.isArray(value.content)
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "normalized message is missing required fields",
    );
  }

  const role = value.role;
  if (
    typeof role.role !== "string" ||
    ![
      "user",
      "assistant",
      "system",
      "tool",
      "other",
    ].includes(role.role) ||
    typeof role.sourceRole !== "string" ||
    role.sourceRole.trim().length === 0
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "normalized message role is invalid",
    );
  }

  for (const block of value.content) {
    validateNormalizedBlock(block);
  }
  cloneNormalizedJson(value);
}

export function serializeNormalizedMessage(
  message: NormalizedMessage,
): string {
  validateNormalizedMessage(message);
  return stringifyDeterministicJson(
    message,
  );
}

export function parseNormalizedMessage(
  serialized: string,
): NormalizedMessage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new NormalizedContentError(
      "INVALID_JSON",
      "normalized message JSON could not be parsed",
    );
  }
  validateNormalizedMessage(parsed);
  return parsed;
}

function validateNormalizedNonMessageObject(
  value: unknown,
): asserts value is NormalizedNonMessageObject {
  if (
    !isRecord(value) ||
    value.kind !== "non-message-object" ||
    typeof value.sourceType !== "string" ||
    value.sourceType.trim().length === 0
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "normalized non-message object is invalid",
    );
  }
  if (
    ![
      "canvas",
      "text-doc",
      "artifact",
      "other-provider-object",
      "unknown",
    ].includes(String(value.objectKind))
  ) {
    throw new NormalizedContentError(
      "UNSUPPORTED_NORMALIZED_BLOCK",
      "normalized non-message object kind is unsupported",
    );
  }
  requireNullableNonEmptyString(
    value.sourceId,
    "non-message sourceId",
  );
  requireNullableString(
    value.title,
    "non-message title",
  );
  cloneNormalizedJson(value.rawPayload);
  requireJsonObjectOrNull(
    value.sourceExtras,
    "non-message sourceExtras",
  );
  if (
    value.objectKind === "unknown"
      ? value.diagnostic !== "UNKNOWN_PROVIDER_OBJECT"
      : value.diagnostic !== null
  ) {
    throw new NormalizedContentError(
      "UNSUPPORTED_NORMALIZED_BLOCK",
      "non-message unknown diagnostic does not match object kind",
    );
  }
}

const PLACEHOLDER_MODEL =
  /^(auto|default|unknown)$/i;

function requireCount(
  value: unknown,
  label: string,
): void {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be a non-negative integer",
    );
  }
}

function requireNullableBoolean(
  value: unknown,
  label: string,
): void {
  if (value !== null && typeof value !== "boolean") {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be boolean or null",
    );
  }
}

function validateTimestamp(
  value: unknown,
  label: string,
): void {
  if (!isRecord(value) || !Object.hasOwn(value, "source")) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be {source, iso}",
    );
  }
  if (value.source !== undefined) {
    cloneNormalizedJson(value.source);
  }
  if (
    value.iso !== null &&
    typeof value.iso !== "string"
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + ".iso must be a string or null",
    );
  }
}

function validateNamedRef(
  value: unknown,
  label: string,
): void {
  if (value === null) {
    return;
  }
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      label + " must be an object or null",
    );
  }
  requireNullableString(value.id, label + ".id");
  requireNullableString(value.name, label + ".name");
}

function validateGizmoRef(value: unknown): void {
  if (value === null) {
    return;
  }
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "gizmo must be an object or null",
    );
  }
  requireNullableString(value.id, "gizmo.id");
  requireNullableString(value.type, "gizmo.type");
}

/**
 * Top-level keys that make up the persisted schema-2 envelope. The
 * validator and the T018 comparison projection share this list so they
 * cannot drift apart.
 */
export const NORMALIZED_SCHEMA2_ENVELOPE_KEYS = [
  "schema",
  "schemaVersion",
  "conversation",
  "attachments",
] as const;

function hasSchema2Envelope(
  value: Record<string, unknown>,
): boolean {
  return NORMALIZED_SCHEMA2_ENVELOPE_KEYS.some((key) =>
    Object.hasOwn(value, key),
  );
}

function validateSchema2Envelope(
  value: Record<string, unknown>,
): void {
  if (
    value.schema !== NORMALIZED_CONVERSATION_SCHEMA_ID ||
    value.schemaVersion !==
      NORMALIZED_CONVERSATION_SCHEMA_VERSION ||
    !isRecord(value.conversation) ||
    !Array.isArray(value.attachments)
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "schema 2 envelope is incomplete",
    );
  }
  const header = value.conversation;
  requireNullableString(header.title, "conversation.title");
  validateNamedRef(header.project, "project");
  validateGizmoRef(header.gizmo);
  validateTimestamp(header.createdAt, "createdAt");
  validateTimestamp(header.updatedAt, "updatedAt");
  if (!isRecord(header.flags)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "conversation.flags must be an object",
    );
  }
  requireNullableBoolean(header.flags.archived, "flags.archived");
  requireNullableBoolean(header.flags.starred, "flags.starred");
  requireNullableBoolean(header.flags.pinned, "flags.pinned");
  if (!Array.isArray(header.models)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "conversation.models must be an array",
    );
  }
  for (const model of header.models) {
    if (
      typeof model !== "string" ||
      model.trim().length === 0 ||
      PLACEHOLDER_MODEL.test(model)
    ) {
      throw new NormalizedContentError(
        "INVALID_CONTENT",
        "conversation.models must be resolved model slugs",
      );
    }
  }
  if (!isRecord(header.source)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "conversation.source must be an object",
    );
  }
  requireNullableString(header.source.kind, "source.kind");
  requireNullableString(
    header.source.sourceRef,
    "source.sourceRef",
  );
  if (
    header.source.rawSha256 !== null &&
    (typeof header.source.rawSha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(header.source.rawSha256))
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "source.rawSha256 must be lowercase hex or null",
    );
  }
  if (
    header.source.byteAuthority !== null &&
    header.source.byteAuthority !== "original-bytes" &&
    header.source.byteAuthority !== "canonical-object"
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "source.byteAuthority is invalid",
    );
  }
  requireNullableNonEmptyString(
    header.currentNodeId,
    "currentNodeId",
  );
  if (!Array.isArray(header.activePath)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "activePath must be an array",
    );
  }
  for (const entry of header.activePath) {
    if (
      !isRecord(entry) ||
      typeof entry.nodeId !== "string" ||
      entry.nodeId.length === 0 ||
      typeof entry.messageId !== "string" ||
      entry.messageId.length === 0
    ) {
      throw new NormalizedContentError(
        "INVALID_CONTENT",
        "activePath entry is invalid",
      );
    }
    requireCount(entry.messageNumber, "messageNumber");
    if (entry.messageNumber === 0) {
      throw new NormalizedContentError(
        "INVALID_CONTENT",
        "messageNumber starts at 1",
      );
    }
    if (entry.turnNumber !== null) {
      requireCount(entry.turnNumber, "turnNumber");
      if (entry.turnNumber === 0) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "turnNumber starts at 1",
        );
      }
    }
  }
  if (!isRecord(header.counts)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "conversation.counts must be an object",
    );
  }
  for (const key of [
    "treeNodes",
    "messages",
    "activePathMessages",
    "turns",
    "alternateBranches",
    "attachments",
  ]) {
    requireCount(header.counts[key], "counts." + key);
  }
  for (const attachment of value.attachments) {
    validateAttachmentRecord(attachment);
  }
  for (const key of NORMALIZED_PIPELINE_STATE_KEYS) {
    if (Object.hasOwn(value, key)) {
      throw new NormalizedContentError(
        "INVALID_CONTENT",
        "normalized conversation must not carry pipeline state",
      );
    }
  }
}

function validateAttachmentRecord(value: unknown): void {
  if (!isRecord(value)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "attachment record must be an object",
    );
  }
  requireNullableString(value.providerId, "attachment.providerId");
  requireNullableString(
    value.originalName,
    "attachment.originalName",
  );
  requireNullableString(
    value.displayName,
    "attachment.displayName",
  );
  if (
    value.kind !== "file" &&
    value.kind !== "image" &&
    value.kind !== "generated-image"
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "attachment.kind is invalid",
    );
  }
  requireNullableString(value.mimeType, "attachment.mimeType");
  if (value.byteSize !== null) {
    requireCount(value.byteSize, "attachment.byteSize");
  }
  if (
    value.sha256 !== null &&
    (typeof value.sha256 !== "string" ||
      !/^[0-9a-f]{64}$/.test(value.sha256))
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "attachment.sha256 must be lowercase hex or null",
    );
  }
  requireNullableString(
    value.archivePath,
    "attachment.archivePath",
  );
  if (!Array.isArray(value.messageIds)) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "attachment.messageIds must be an array",
    );
  }
  for (const messageId of value.messageIds) {
    if (
      typeof messageId !== "string" ||
      messageId.length === 0
    ) {
      throw new NormalizedContentError(
        "INVALID_CONTENT",
        "attachment.messageIds must be non-empty strings",
      );
    }
  }
}

function validateNormalizedConversation(
  value: unknown,
): asserts value is NormalizedConversation {
  if (
    !isRecord(value) ||
    typeof value.conversationId !== "string" ||
    value.conversationId.trim().length === 0 ||
    !Array.isArray(value.messages) ||
    !Array.isArray(value.nonMessageObjects)
  ) {
    throw new NormalizedContentError(
      "INVALID_CONTENT",
      "normalized conversation is missing required fields",
    );
  }
  for (const message of value.messages) {
    validateNormalizedMessage(message);
  }
  assertUniqueMessageIds(
    value.messages as readonly NormalizedMessage[],
  );
  for (const object of value.nonMessageObjects) {
    validateNormalizedNonMessageObject(object);
  }
  requireJsonObjectOrNull(
    value.sourceExtras,
    "conversation sourceExtras",
  );
  if (isRecord(value.sourceExtras)) {
    const extras = value.sourceExtras;
    for (const key of NORMALIZED_PIPELINE_STATE_KEYS) {
      if (Object.hasOwn(extras, key)) {
        throw new NormalizedContentError(
          "INVALID_CONTENT",
          "normalized conversation must not carry pipeline state",
        );
      }
    }
  }
  if (hasSchema2Envelope(value)) {
    validateSchema2Envelope(value);
  }
  cloneNormalizedJson(value);
}

export function serializeNormalizedConversation(
  conversation: NormalizedConversation,
): string {
  validateNormalizedConversation(conversation);
  return stringifyDeterministicJson(
    conversation,
  );
}

export function parseNormalizedConversation(
  serialized: string,
): NormalizedConversation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new NormalizedContentError(
      "INVALID_JSON",
      "normalized conversation JSON could not be parsed",
    );
  }
  validateNormalizedConversation(parsed);
  return parsed;
}
