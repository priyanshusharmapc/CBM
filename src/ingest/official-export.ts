import {
  ZipReader,
} from "@zip.js/zip.js/lib/zip-core-reader.js";

import {
  cloneNormalizedJson,
  normalizeProviderExposedConversation,
  type NormalizedJsonObject,
  type NormalizedJsonValue,
  type ProviderExposedContentBlock,
  type ProviderExposedMessageInput,
  type ProviderExposedNonMessageObjectInput,
} from "../domain/normalized-content.js";
import {
  createCanonicalIngestionCandidate,
  type CanonicalIngestionAssetReference,
  type CanonicalIngestionCandidate,
  type CanonicalIngestionDiagnostic,
} from "./canonical-candidate.js";
import {
  compareCodeUnitStrings,
  stringifyDeterministicJson,
} from "../shared/deterministic-json.js";
import {
  sha256Blob,
  sha256Bytes,
  sha256Text,
} from "../shared/sha256.js";

export const DEFAULT_MAX_CONVERSATION_JSON_BYTES =
  256 * 1024 * 1024;
const DEFAULT_MAX_CONVERSATION_SHARDS = 1024;
const DEFAULT_MAX_CONVERSATIONS = 1_000_000;
const DEFAULT_MAX_ENTRY_COUNT = 250_000;

export type OfficialExportSourceKind =
  | "zip"
  | "extracted-folder"
  | "conversations-json";

export interface OfficialExportEntryDescriptor {
  readonly path: string;
  readonly uncompressedSize: number | null;
  readonly compressedSize: number | null;
}

export interface OfficialExportSource {
  readonly kind: OfficialExportSourceKind;
  readonly sourceRef: string;
  sourceSha256(): Promise<string>;
  listEntries(): Promise<
    readonly OfficialExportEntryDescriptor[]
  >;
  readEntryBytes(
    path: string,
    maxBytes: number,
  ): Promise<Uint8Array>;
  close(): Promise<void>;
}

export interface OfficialExportIngestOptions {
  readonly maxConversationJsonBytes?: number;
  readonly maxConversationShards?: number;
  readonly maxConversations?: number;
  readonly maxEntryCount?: number;
}

export interface OfficialExportAssetCatalogEntry {
  readonly path: string;
  readonly uncompressedSize: number | null;
  readonly compressedSize: number | null;
}

export interface OfficialExportIngestionResult {
  readonly sourceKind: OfficialExportSourceKind;
  readonly sourceRef: string;
  readonly sourceSha256: string;
  readonly conversationShardPaths: readonly string[];
  readonly candidates:
    readonly CanonicalIngestionCandidate[];
  readonly assetCatalog:
    readonly OfficialExportAssetCatalogEntry[];
  readonly diagnostics:
    readonly CanonicalIngestionDiagnostic[];
}

export class OfficialExportIngestError extends Error {
  readonly code:
    | "INVALID_SOURCE_PATH"
    | "SOURCE_CLOSED"
    | "ENTRY_NOT_FOUND"
    | "ENTRY_TOO_LARGE"
    | "TOO_MANY_ENTRIES"
    | "CONVERSATIONS_JSON_NOT_FOUND"
    | "TOO_MANY_CONVERSATION_SHARDS"
    | "INVALID_CONVERSATIONS_JSON"
    | "TOO_MANY_CONVERSATIONS"
    | "INVALID_CONVERSATION"
    | "DUPLICATE_CONVERSATION_ID"
    | "ZIP_READ_FAILED";

  constructor(
    code: OfficialExportIngestError["code"],
    message: string,
  ) {
    super(message);
    this.name = "OfficialExportIngestError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0
  ) {
    throw new OfficialExportIngestError(
      "INVALID_CONVERSATION",
      label + " must be non-empty",
    );
  }
  return value;
}

function assertLimit(
  value: number,
  minimum: number,
  label: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    throw new TypeError(
      label +
        " must be a safe integer >= " +
        String(minimum),
    );
  }
  return value;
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

function normalizeSourcePath(path: string): string {
  if (typeof path !== "string") {
    throw new OfficialExportIngestError(
      "INVALID_SOURCE_PATH",
      "export entry path must be a string",
    );
  }
  const normalized = path.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (
    normalized.length === 0 ||
    normalized.startsWith("/") ||
    /^[A-Za-z]:\//.test(normalized) ||
    parts.some(
      (part) =>
        part.length === 0 ||
        part === "." ||
        part === ".." ||
        part.includes("\u0000"),
    )
  ) {
    throw new OfficialExportIngestError(
      "INVALID_SOURCE_PATH",
      "unsafe export entry path: " + path,
    );
  }
  return normalized;
}

function basename(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? path : path.slice(slash + 1);
}

function asJsonValue(value: unknown): NormalizedJsonValue {
  return cloneNormalizedJson(value);
}

function asJsonObject(
  value: Record<string, unknown>,
): NormalizedJsonObject {
  const cloned = cloneNormalizedJson(value);
  if (
    cloned === null ||
    Array.isArray(cloned) ||
    typeof cloned !== "object"
  ) {
    throw new OfficialExportIngestError(
      "INVALID_CONVERSATION",
      "expected JSON object",
    );
  }
  return cloned as NormalizedJsonObject;
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" &&
    value.trim().length > 0
    ? value
    : null;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isFinite(value)
    ? value
    : null;
}

function epochSecondsToIso(
  value: unknown,
): string | null {
  const seconds = optionalNumber(value);
  if (seconds === null) {
    return null;
  }
  const milliseconds = seconds * 1000;
  if (!Number.isFinite(milliseconds)) {
    return null;
  }
  const date = new Date(milliseconds);
  return Number.isNaN(date.getTime())
    ? null
    : date.toISOString();
}

function conversationShardName(
  path: string,
): boolean {
  const name = basename(path);
  return /^conversations(?:[-_]\d+(?:[-_][A-Za-z0-9.-]+)?)?\.json$/i.test(
    name,
  );
}

function normalizedShardDigits(
  path: string,
): string | null {
  const match =
    /^conversations[-_](\d+)(?:[-_][A-Za-z0-9.-]+)?\.json$/i.exec(
      basename(path),
    );
  if (match === null) {
    return null;
  }
  const digits = match[1] ?? "";
  return digits.replace(
    /^0+(?=\d)/,
    "",
  );
}

function compareShardPathDeterministically(
  left: string,
  right: string,
): number {
  const leftDigits =
    normalizedShardDigits(left);
  const rightDigits =
    normalizedShardDigits(right);
  if (
    leftDigits !== null &&
    rightDigits !== null
  ) {
    if (
      leftDigits.length !==
      rightDigits.length
    ) {
      return (
        leftDigits.length -
        rightDigits.length
      );
    }
    const numericOrder =
      compareCodeUnitStrings(
        leftDigits,
        rightDigits,
      );
    if (numericOrder !== 0) {
      return numericOrder;
    }
  }
  return compareCodeUnitStrings(
    left,
    right,
  );
}

function sortShardPaths(
  paths: readonly string[],
): readonly string[] {
  return Object.freeze(
    [...paths].sort((left, right) => {
      const leftName = basename(left).toLowerCase();
      const rightName = basename(right).toLowerCase();
      if (leftName === "conversations.json") {
        return rightName === "conversations.json"
          ? compareCodeUnitStrings(
              left,
              right,
            )
          : -1;
      }
      if (rightName === "conversations.json") {
        return 1;
      }
      return compareShardPathDeterministically(
        left,
        right,
      );
    }),
  );
}

function isLikelyMetadataFile(path: string): boolean {
  const name = basename(path).toLowerCase();
  return (
    conversationShardName(path) ||
    name === "user.json" ||
    name === "chatgpt-models.json" ||
    name === "message_feedback.json" ||
    name === "model_comparisons.json" ||
    name === "shared_conversations.json" ||
    name === "group_chats.json" ||
    name === "export.html"
  );
}

function bytesOf(value: string | Uint8Array): Uint8Array {
  return typeof value === "string"
    ? new TextEncoder().encode(value)
    : value.slice();
}

function manifestFingerprint(
  entries: readonly {
    readonly path: string;
    readonly bytes: Uint8Array;
  }[],
): string {
  const lines = [...entries]
    .sort((left, right) =>
      compareCodeUnitStrings(
        left.path,
        right.path,
      ),
    )
    .map(
      (entry) =>
        entry.path +
        "\u0000" +
        String(entry.bytes.byteLength) +
        "\u0000" +
        sha256Bytes(entry.bytes) +
        "\n",
    )
    .join("");
  return sha256Text(lines);
}

export function createOfficialExportFileMapSource(
  entries: Readonly<
    Record<string, string | Uint8Array>
  >,
  options: {
    readonly kind?:
      | "extracted-folder"
      | "conversations-json";
    readonly sourceRef?: string;
  } = {},
): OfficialExportSource {
  const normalizedEntries = new Map<
    string,
    Uint8Array
  >();
  for (const [path, data] of Object.entries(entries)) {
    const normalized = normalizeSourcePath(path);
    if (normalizedEntries.has(normalized)) {
      throw new OfficialExportIngestError(
        "INVALID_SOURCE_PATH",
        "duplicate export entry path: " + normalized,
      );
    }
    normalizedEntries.set(normalized, bytesOf(data));
  }

  const sourceKind =
    options.kind ??
    (normalizedEntries.size === 1 &&
    normalizedEntries.has("conversations.json")
      ? "conversations-json"
      : "extracted-folder");
  const sourceRef =
    options.sourceRef ??
    (sourceKind === "conversations-json"
      ? "conversations.json"
      : "user-selected-export-folder");

  let closed = false;

  function assertOpen(): void {
    if (closed) {
      throw new OfficialExportIngestError(
        "SOURCE_CLOSED",
        "official export source is closed",
      );
    }
  }

  return Object.freeze({
    kind: sourceKind,
    sourceRef,
    async sourceSha256() {
      assertOpen();
      const records = Array.from(
        normalizedEntries,
        ([path, bytes]) => ({ path, bytes }),
      );
      if (
        sourceKind === "conversations-json" &&
        records.length === 1
      ) {
        return sha256Bytes(records[0]?.bytes ?? new Uint8Array());
      }
      return manifestFingerprint(records);
    },
    async listEntries() {
      assertOpen();
      return Object.freeze(
        Array.from(normalizedEntries, ([path, bytes]) =>
          Object.freeze({
            path,
            uncompressedSize: bytes.byteLength,
            compressedSize: null,
          }),
        ).sort((left, right) =>
          compareCodeUnitStrings(
            left.path,
            right.path,
          ),
        ),
      );
    },
    async readEntryBytes(
      path: string,
      maxBytes: number,
    ) {
      assertOpen();
      assertLimit(maxBytes, 0, "maxBytes");
      const normalized = normalizeSourcePath(path);
      const bytes = normalizedEntries.get(normalized);
      if (bytes === undefined) {
        throw new OfficialExportIngestError(
          "ENTRY_NOT_FOUND",
          "export entry not found: " + normalized,
        );
      }
      if (bytes.byteLength > maxBytes) {
        throw new OfficialExportIngestError(
          "ENTRY_TOO_LARGE",
          "export entry exceeds byte limit: " + normalized,
        );
      }
      return bytes.slice();
    },
    async close() {
      closed = true;
    },
  });
}

export async function createOfficialExportZipSource(
  blob: Blob,
  sourceRef = "user-selected-chatgpt-export.zip",
): Promise<OfficialExportSource> {
  if (!(blob instanceof Blob)) {
    throw new TypeError("blob must be a Blob");
  }

  const blobReader = {
    size: blob.size,
    async readUint8Array(
      index: number,
      length: number,
    ): Promise<Uint8Array> {
      return new Uint8Array(
        await blob
          .slice(index, index + length)
          .arrayBuffer(),
      );
    },
    createReadable(options?: {
      readonly offset?: number;
      readonly size?: number;
    }): ReadableStream<Uint8Array> {
      const offset = options?.offset ?? 0;
      const size =
        options?.size ?? blob.size - offset;
      return blob
        .slice(offset, offset + size)
        .stream();
    },
  };

  const reader = new ZipReader(
    blobReader as unknown as ConstructorParameters<
      typeof ZipReader
    >[0],
    {
      checkAmbiguity: true,
      filenameValidation: "strict",
    },
  );

  let zipEntries;
  try {
    zipEntries = await reader.getEntries({
      checkAmbiguity: true,
      filenameValidation: "strict",
    });
  } catch (error) {
    await reader.close().catch(() => undefined);
    throw new OfficialExportIngestError(
      "ZIP_READ_FAILED",
      "unable to enumerate official export ZIP: " +
        String(error),
    );
  }

  const byPath = new Map<
    string,
    {
      readonly descriptor: OfficialExportEntryDescriptor;
      readonly read: (maxBytes: number) => Promise<Uint8Array>;
    }
  >();

  for (const entry of zipEntries) {
    if (entry.directory || !("getData" in entry)) {
      continue;
    }

    const path = normalizeSourcePath(entry.filename);
    if (byPath.has(path)) {
      await reader.close();
      throw new OfficialExportIngestError(
        "ZIP_READ_FAILED",
        "duplicate ZIP entry path: " + path,
      );
    }

    const uncompressedSize =
      typeof entry.uncompressedSize === "number"
        ? entry.uncompressedSize
        : null;
    const compressedSize =
      typeof entry.compressedSize === "number"
        ? entry.compressedSize
        : null;

    byPath.set(
      path,
      Object.freeze({
        descriptor: Object.freeze({
          path,
          uncompressedSize,
          compressedSize,
        }),
        async read(maxBytes: number) {
          assertLimit(maxBytes, 0, "maxBytes");
          if (
            uncompressedSize !== null &&
            uncompressedSize > maxBytes
          ) {
            throw new OfficialExportIngestError(
              "ENTRY_TOO_LARGE",
              "ZIP entry exceeds byte limit before extraction: " +
                path,
            );
          }

          const chunks: Uint8Array[] = [];
          let totalBytes = 0;
          let limitError:
            OfficialExportIngestError | null = null;
          const writable =
            new WritableStream<Uint8Array>({
              write(chunk) {
                const nextTotal =
                  totalBytes + chunk.byteLength;
                if (
                  !Number.isSafeInteger(
                    nextTotal,
                  ) ||
                  nextTotal > maxBytes
                ) {
                  limitError =
                    new OfficialExportIngestError(
                      "ENTRY_TOO_LARGE",
                      "ZIP entry exceeds byte limit during extraction: " +
                        path,
                    );
                  throw limitError;
                }
                chunks.push(chunk.slice());
                totalBytes = nextTotal;
              },
            });

          try {
            await entry.getData(
              writable,
              {
                checkCrc32: true,
                checkOverlappingEntry:
                  true,
                checkAmbiguity: true,
              },
            );
          } catch (error) {
            if (limitError !== null) {
              throw limitError;
            }
            if (
              error instanceof
              OfficialExportIngestError
            ) {
              throw error;
            }
            throw new OfficialExportIngestError(
              "ZIP_READ_FAILED",
              "unable to extract ZIP entry " +
                path +
                ": " +
                String(error),
            );
          }

          const bytes =
            new Uint8Array(totalBytes);
          let offset = 0;
          for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
          }
          return bytes;
        },
      }),
    );
  }

  let closed = false;
  let sourceHash: string | null = null;

  function assertOpen(): void {
    if (closed) {
      throw new OfficialExportIngestError(
        "SOURCE_CLOSED",
        "official export ZIP source is closed",
      );
    }
  }

  return Object.freeze({
    kind: "zip" as const,
    sourceRef,
    async sourceSha256() {
      assertOpen();
      sourceHash ??= await sha256Blob(blob);
      return sourceHash;
    },
    async listEntries() {
      assertOpen();
      return Object.freeze(
        Array.from(byPath.values(), (entry) =>
          entry.descriptor,
        ).sort((left, right) =>
          compareCodeUnitStrings(
            left.path,
            right.path,
          ),
        ),
      );
    },
    async readEntryBytes(
      path: string,
      maxBytes: number,
    ) {
      assertOpen();
      const normalized = normalizeSourcePath(path);
      const entry = byPath.get(normalized);
      if (entry === undefined) {
        throw new OfficialExportIngestError(
          "ENTRY_NOT_FOUND",
          "ZIP entry not found: " + normalized,
        );
      }
      return entry.read(maxBytes);
    },
    async close() {
      if (!closed) {
        closed = true;
        await reader.close();
      }
    },
  });
}

const ACCOUNT_USER_ID = /user-[A-Za-z0-9]{16,}/g;
const ACCOUNT_KEYS: ReadonlySet<string> = new Set([
  "user_id",
  "user_email",
  "email",
  "account_user_id",
]);

/**
 * BUG-R9-05: the provider's account user id (`user-…`) and the conversation
 * owner's email reach Normalized/derived outputs through upload names
 * (`user-…/<hash>/tmp/x.png`) and the `owner` object. Raw JSON stays
 * verbatim; normalized copies are redacted.
 */
export function redactAccountIdentifiers<T extends NormalizedJsonValue | null>(
  value: T,
): T {
  const visit = (item: NormalizedJsonValue, key: string | null): NormalizedJsonValue => {
    if (typeof item === "string") {
      if (key !== null && ACCOUNT_KEYS.has(key)) {
        return "[redacted]";
      }
      return item.replace(ACCOUNT_USER_ID, "user-[redacted]");
    }
    if (Array.isArray(item)) {
      return Object.freeze(item.map((entry) => visit(entry, null)));
    }
    if (item !== null && typeof item === "object") {
      const out: Record<string, NormalizedJsonValue> = {};
      for (const [entryKey, entryValue] of Object.entries(item)) {
        Object.defineProperty(out, entryKey, {
          value: visit(entryValue, entryKey),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      }
      return Object.freeze(out);
    }
    return item;
  };
  return (value === null ? null : visit(value, null)) as T;
}

/** A provider file name without any upload path prefix (BUG-R9-05). */
export function providerFileName(name: string | null): string | null {
  if (name === null) {
    return null;
  }
  const base = name.split(/[\\/]/).filter((piece) => piece.length > 0).pop();
  const cleaned = (base ?? "").replace(ACCOUNT_USER_ID, "user-[redacted]");
  return cleaned.length > 0 ? cleaned : null;
}

function cloneUnknownExtras(
  source: Record<string, unknown>,
  excludedKeys: ReadonlySet<string>,
): NormalizedJsonObject | null {
  const extras: Record<string, NormalizedJsonValue> =
    {};
  for (const key of Object.keys(source)) {
    if (excludedKeys.has(key)) {
      continue;
    }
    const value = source[key];
    if (value === undefined) {
      continue;
    }
    Object.defineProperty(extras, key, {
      value: asJsonValue(value),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return Object.keys(extras).length === 0
    ? null
    : Object.freeze(extras);
}

function sourceAssetPointer(
  value: unknown,
): string | null {
  return optionalString(value);
}

function providerIdFromAssetPointer(
  pointer: string,
): string | null {
  const withoutQuery = pointer.split(/[?#]/, 1)[0] ?? pointer;
  const slash = Math.max(
    withoutQuery.lastIndexOf("/"),
    withoutQuery.lastIndexOf(":"),
  );
  const tail = (
    slash >= 0
      ? withoutQuery.slice(slash + 1)
      : withoutQuery
  ).trim();
  return tail.length > 0 ? tail : null;
}

let sandboxIdentityConversationId: string | null = null;

function isSandboxAssetPointer(pointer: string): boolean {
  return /^sandbox:/i.test(pointer);
}

function sandboxProviderIdentity(
  pointer: string,
  conversationId: string,
): string {
  return "sandbox:" + conversationId + ":" + pointer;
}

function assignedProviderId(pointer: string): string | null {
  if (
    isSandboxAssetPointer(pointer) &&
    sandboxIdentityConversationId !== null
  ) {
    return sandboxProviderIdentity(
      pointer,
      sandboxIdentityConversationId,
    );
  }
  return providerIdFromAssetPointer(pointer);
}

function assetMatchCandidates(
  providerId: string | null,
  pointer: string,
  catalog: readonly OfficialExportAssetCatalogEntry[],
): readonly OfficialExportAssetCatalogEntry[] {
  const normalizedPointer = pointer.replace(/^\/+/, "");
  const direct = catalog.filter(
    (entry) =>
      entry.path === normalizedPointer ||
      entry.path.endsWith("/" + normalizedPointer),
  );
  if (direct.length > 0) {
    return direct;
  }
  if (providerId === null) {
    return [];
  }

  return catalog.filter((entry) => {
    const name = basename(entry.path);
    return (
      name === providerId ||
      name.startsWith(providerId + ".")
    );
  });
}

function resolveAssetReference(
  input: {
    readonly pointer: string;
    readonly originalName?: string | null;
    readonly mimeType?: string | null;
  },
  catalog: readonly OfficialExportAssetCatalogEntry[],
  diagnostics: CanonicalIngestionDiagnostic[],
): CanonicalIngestionAssetReference {
  const providerId = assignedProviderId(
    input.pointer,
  );
  const matches = assetMatchCandidates(
    providerIdFromAssetPointer(input.pointer),
    input.pointer,
    catalog,
  );

  let sourceEntryPath: string | null = null;
  if (matches.length === 1) {
    sourceEntryPath = matches[0]?.path ?? null;
  } else if (matches.length === 0) {
    diagnostics.push({
      code: "UNRESOLVED_ASSET_REFERENCE",
      severity: "warning",
      detail:
        "No export entry matched asset pointer " +
        input.pointer,
      sourcePath: null,
    });
  } else {
    diagnostics.push({
      code: "AMBIGUOUS_ASSET_REFERENCE",
      severity: "warning",
      detail:
        "Multiple export entries matched asset pointer " +
        input.pointer,
      sourcePath: null,
    });
  }

  return Object.freeze({
    sourcePointer: input.pointer,
    providerId,
    sourceEntryPath,
    displayName: input.originalName ?? null,
    mimeType: input.mimeType ?? null,
  });
}

const PROVIDER_CONTEXT_TOOL_CONTENT_TYPES: ReadonlySet<string> =
  new Set([
    "user_editable_context",
    "model_editable_context",
    "tether_browsing_display",
    "tether_quote",
    "system_error",
  ]);

function contentTypeOf(
  value: Record<string, unknown>,
): string | null {
  return (
    optionalString(value.content_type) ??
    optionalString(value.type)
  );
}

/** metadata.attachments of the message being normalized (BUG-R9-04). */
let currentMessageAttachments: readonly Record<string, unknown>[] = [];

function attachmentForPointer(
  pointer: string,
): Record<string, unknown> | null {
  if (isSandboxAssetPointer(pointer)) {
    for (const entry of currentMessageAttachments) {
      const id = optionalString(entry.id);
      if (id === pointer) {
        return entry;
      }
    }
    return null;
  }
  const providerId = providerIdFromAssetPointer(pointer);
  if (providerId === null) {
    return null;
  }
  for (const entry of currentMessageAttachments) {
    const id = optionalString(entry.id);
    if (id !== null && providerIdFromAssetPointer(id) === providerId) {
      return entry;
    }
  }
  return null;
}

function assetBlockFromPart(
  part: Record<string, unknown>,
  sourceType: string,
  catalog: readonly OfficialExportAssetCatalogEntry[],
  assetReferences: CanonicalIngestionAssetReference[],
  diagnostics: CanonicalIngestionDiagnostic[],
): ProviderExposedContentBlock | null {
  const pointer =
    sourceAssetPointer(part.asset_pointer) ??
    sourceAssetPointer(part.image_asset_pointer) ??
    sourceAssetPointer(part.file_id);
  if (pointer === null) {
    return null;
  }

  const metadata = isRecord(part.metadata)
    ? part.metadata
    : null;
  // BUG-R9-04: an uploaded image part (`image_asset_pointer`) carries no
  // name; the message's metadata.attachments entry with the same file id
  // does. Use it only when the part itself names nothing.
  const attachment = attachmentForPointer(pointer);
  const originalName = providerFileName(
    optionalString(part.name) ??
    optionalString(part.filename) ??
    (metadata === null
      ? null
      : optionalString(metadata.filename)) ??
    (attachment === null
      ? null
      : optionalString(attachment.name) ??
        optionalString(attachment.filename)),
  );
  const mimeType =
    optionalString(part.mime_type) ??
    optionalString(part.mimeType) ??
    (metadata === null
      ? null
      : optionalString(metadata.mime_type)) ??
    (attachment === null
      ? null
      : optionalString(attachment.mime_type) ??
        optionalString(attachment.mimeType));

  const resolved = resolveAssetReference(
    {
      pointer,
      originalName,
      mimeType,
    },
    catalog,
    diagnostics,
  );
  assetReferences.push(resolved);

  const asset = {
    sourceId: pointer,
    providerId: resolved.providerId,
    originalName,
    mimeType,
    sourceCategory: sourceType,
    sourceExtras: redactAccountIdentifiers(asJsonObject(part)),
  };

  const lower = sourceType.toLowerCase();
  if (lower.includes("image")) {
    return {
      type: "image",
      asset,
      altText:
        optionalString(part.alt_text) ??
        optionalString(part.alt),
      caption: optionalString(part.caption),
    };
  }
  if (
    lower.includes("audio") ||
    lower.includes("transcription")
  ) {
    return {
      type: "audio-transcription",
      asset,
      transcript:
        optionalString(part.transcript) ??
        optionalString(part.text),
      durationMs:
        typeof part.duration_ms === "number"
          ? part.duration_ms
          : null,
    };
  }
  if (
    lower.includes("video") ||
    lower.includes("realtime")
  ) {
    return {
      type: "video-realtime-media-reference",
      asset,
      description:
        optionalString(part.description) ??
        optionalString(part.caption),
    };
  }

  return {
    type: "file-attachment",
    asset,
  };
}

function unknownBlock(
  sourceType: string,
  raw: unknown,
): ProviderExposedContentBlock {
  return {
    type: "unknown",
    sourceType,
    raw: asJsonValue(raw),
  };
}

function partToBlocks(
  part: unknown,
  parentContentType: string,
  catalog: readonly OfficialExportAssetCatalogEntry[],
  assetReferences: CanonicalIngestionAssetReference[],
  diagnostics: CanonicalIngestionDiagnostic[],
): readonly ProviderExposedContentBlock[] {
  if (typeof part === "string") {
    return [
      {
        type: "text",
        text: part,
      },
    ];
  }

  if (!isRecord(part)) {
    return [
      unknownBlock(
        parentContentType + ":part",
        part === undefined ? null : part,
      ),
    ];
  }

  const sourceType =
    contentTypeOf(part) ??
    parentContentType + ":part";

  const assetBlock = assetBlockFromPart(
    part,
    sourceType,
    catalog,
    assetReferences,
    diagnostics,
  );
  if (assetBlock !== null) {
    return [assetBlock];
  }

  if (
    sourceType === "text" ||
    sourceType === "input_text" ||
    sourceType === "output_text"
  ) {
    const text =
      optionalString(part.text) ??
      optionalString(part.content);
    return text === null
      ? [unknownBlock(sourceType, part)]
      : [{ type: "text", text }];
  }

  if (typeof part.text === "string") {
    return [
      {
        type: "text",
        text: part.text,
        sourceExtras: redactAccountIdentifiers(asJsonObject(part)),
      },
    ];
  }

  return [unknownBlock(sourceType, part)];
}

function stringPayload(
  content: Record<string, unknown>,
): string | null {
  const direct =
    optionalString(content.text) ??
    optionalString(content.output) ??
    optionalString(content.code) ??
    optionalString(content.summary);
  if (direct !== null) {
    return direct;
  }
  if (Array.isArray(content.parts)) {
    const strings = content.parts.filter(
      (part): part is string =>
        typeof part === "string",
    );
    return strings.length > 0
      ? strings.join("\n")
      : null;
  }
  return null;
}

function citationFromUnknown(
  value: unknown,
): {
  readonly title?: string | null;
  readonly url?: string | null;
  readonly sourceId?: string | null;
  readonly diagnostic?: string | null;
  readonly sourceExtras?: NormalizedJsonObject | null;
} | null {
  if (!isRecord(value)) {
    return null;
  }
  const title = optionalString(value.title);
  const url =
    optionalString(value.url) ??
    optionalString(value.href);
  const sourceId =
    optionalString(value.source_id) ??
    optionalString(value.id);
  const diagnostic =
    url === null && sourceId === null
      ? "provider export reference has no URL/source identity"
      : null;
  return {
    title,
    url,
    sourceId,
    diagnostic,
    sourceExtras: asJsonObject(value),
  };
}

function citationsFromMessageMetadata(metadata: Record<string, unknown> | null): ProviderExposedContentBlock[] {
  const references = metadata?.content_references;
  if (!Array.isArray(references)) {
    return [];
  }
  return references.flatMap((entry: unknown): ProviderExposedContentBlock[] => {
    if (!isRecord(entry) || (entry.type !== "grouped_webpages" && entry.type !== "webpage") ||
        typeof entry.matched_text !== "string" ||
        !/^\uE200cite(?:\uE202[^\s\uE200-\uE204]+)+\uE201(?![\s\S])/u.test(entry.matched_text) ||
        !Array.isArray(entry.items)) {
      return [];
    }
    const sourceExtras = redactAccountIdentifiers(asJsonObject({
      matched_text: entry.matched_text,
      type: entry.type,
    }));
    return entry.items.flatMap((item: unknown): ProviderExposedContentBlock[] => {
      if (!isRecord(item)) {
        return [];
      }
      const reference = citationFromUnknown(redactAccountIdentifiers(asJsonObject(item)));
      if (reference === null || (reference.title === null && reference.url === null && reference.sourceId === null)) {
        return [];
      }
      return [{ type: "citation-reference", reference, sourceExtras }];
    });
  });
}

function contentToBlocks(
  content: unknown,
  catalog: readonly OfficialExportAssetCatalogEntry[],
  assetReferences: CanonicalIngestionAssetReference[],
  diagnostics: CanonicalIngestionDiagnostic[],
): readonly ProviderExposedContentBlock[] {
  if (!isRecord(content)) {
    return [
      unknownBlock(
        "missing-or-invalid-content",
        content === undefined ? null : content,
      ),
    ];
  }

  const contentType =
    contentTypeOf(content) ?? "unknown-content";

  if (
    contentType === "text" ||
    contentType === "multimodal_text"
  ) {
    if (!Array.isArray(content.parts)) {
      const direct = optionalString(content.text);
      return direct === null
        ? [unknownBlock(contentType, content)]
        : [{ type: "text", text: direct }];
    }

    return content.parts.flatMap((part) =>
      partToBlocks(
        part,
        contentType,
        catalog,
        assetReferences,
        diagnostics,
      ),
    );
  }

  if (contentType === "code") {
    const code = stringPayload(content);
    return code === null
      ? [unknownBlock(contentType, content)]
      : [
          {
            type: "code",
            code,
            language:
              optionalString(content.language) ??
              optionalString(content.lang),
            sourceExtras: asJsonObject(content),
          },
        ];
  }

  if (
    contentType === "execution_output" ||
    contentType === "execution-output"
  ) {
    const output = stringPayload(content);
    return output === null
      ? [unknownBlock(contentType, content)]
      : [
          {
            type: "execution-output",
            output,
            stream:
              content.stream === "stdout" ||
              content.stream === "stderr" ||
              content.stream === "result" ||
              content.stream === "other"
                ? content.stream
                : "result",
            exitCode:
              typeof content.exit_code === "number" &&
              Number.isSafeInteger(content.exit_code)
                ? content.exit_code
                : null,
            sourceExtras: asJsonObject(content),
          },
        ];
  }

  if (contentType === "thoughts") {
    const rawThoughts =
      Array.isArray(content.thoughts)
        ? content.thoughts
        : [];
    const blocks:
      ProviderExposedContentBlock[] =
      [];
    for (
      let index = 0;
      index < rawThoughts.length;
      index += 1
    ) {
      const thought =
        rawThoughts[index];
      if (!isRecord(thought)) {
        diagnostics.push({
          code: "PRIVATE_REASONING_OMITTED",
          severity: "warning",
          detail:
            "provider thoughts item did not expose a safe summary and was omitted",
          sourcePath: null,
        });
        continue;
      }
      const summary =
        optionalString(
          thought.summary,
        );
      if (summary === null) {
        diagnostics.push({
          code: "PRIVATE_REASONING_OMITTED",
          severity: "warning",
          detail:
            "provider thoughts item did not expose a safe summary and was omitted",
          sourcePath: null,
        });
        continue;
      }
      blocks.push({
        type:
          "reasoning-summary",
        exposure:
          "provider-exposed",
        summary,
        metadata:
          asJsonValue({
            sourceType:
              "thoughts",
            thoughtIndex:
              index,
          }),
      });
    }
    // BUG-R8-12: a thoughts message whose items expose no summary is
    // withheld private reasoning (REQ-INGEST-006), recorded above as a
    // PRIVATE_REASONING_OMITTED diagnostic. It is a declared omission, not
    // unsupported material. A non-array `thoughts` field is the same omission.
    if (!Array.isArray(content.thoughts)) {
      diagnostics.push({
        code: "PRIVATE_REASONING_OMITTED",
        severity: "warning",
        detail:
          "provider thoughts item did not expose a safe summary and was omitted",
        sourcePath: null,
      });
      return [];
    }
    return blocks;
  }

  if (
    contentType ===
      "reasoning_recap" ||
    contentType ===
      "reasoning-recap"
  ) {
    const summary =
      optionalString(
        content.content,
      ) ??
      optionalString(
        content.summary,
      ) ??
      optionalString(
        content.text,
      );
    if (summary === null) {
      diagnostics.push({
        code: "PRIVATE_REASONING_OMITTED",
        severity: "warning",
        detail:
          "provider reasoning_recap item did not expose a safe summary and was omitted",
        sourcePath: null,
      });
      return [];
    }
    return [
      {
        type:
          "reasoning-summary",
        exposure:
          "provider-exposed",
        summary,
        metadata:
          asJsonValue({
            sourceType:
              contentType,
          }),
      },
    ];
  }

  if (
    contentType === "reasoning_summary" ||
    contentType === "reasoning-summary"
  ) {
    const summary = stringPayload(content);
    return summary === null
      ? [unknownBlock(contentType, content)]
      : [
          {
            type: "reasoning-summary",
            exposure: "provider-exposed",
            summary,
            metadata:
              content.metadata === undefined
                ? null
                : asJsonValue(content.metadata),
            sourceExtras: asJsonObject(content),
          },
        ];
  }

  if (
    contentType === "tool_call" ||
    contentType === "tool-call"
  ) {
    const toolName =
      optionalString(content.tool_name) ??
      optionalString(content.name);
    if (toolName === null) {
      return [unknownBlock(contentType, content)];
    }
    return [
      {
        type: "tool-call",
        toolName,
        callId:
          optionalString(content.call_id) ??
          optionalString(content.id),
        arguments:
          content.arguments === undefined
            ? null
            : asJsonValue(content.arguments),
        sourceExtras: asJsonObject(content),
      },
    ];
  }

  if (
    contentType === "tool_result" ||
    contentType === "tool-result"
  ) {
    const toolName =
      optionalString(content.tool_name) ??
      optionalString(content.name);
    if (toolName === null) {
      return [unknownBlock(contentType, content)];
    }
    return [
      {
        type: "tool-result",
        toolName,
        callId:
          optionalString(content.call_id) ??
          optionalString(content.id),
        result:
          content.result === undefined
            ? asJsonValue(content)
            : asJsonValue(content.result),
        sourceExtras: asJsonObject(content),
      },
    ];
  }

  // BUG-R8-08: provider context and tool-display content types seen in
  // Project conversations (project instructions, file search over Project
  // Sources). They are structured provider records, not unknown material;
  // the whole payload is kept as a tool-result so nothing is dropped.
  if (PROVIDER_CONTEXT_TOOL_CONTENT_TYPES.has(contentType)) {
    return [
      {
        type: "tool-result",
        toolName: contentType,
        callId:
          optionalString(content.tether_id) ??
          null,
        result: asJsonValue(content),
        sourceExtras: asJsonObject(content),
      },
    ];
  }

  if (
    contentType === "deep_research" ||
    contentType === "deep-research"
  ) {
    const rawSources = Array.isArray(content.sources)
      ? content.sources
      : [];
    return [
      {
        type: "deep-research",
        title: optionalString(content.title),
        content: stringPayload(content),
        sources: rawSources.flatMap((source) => {
          const citation = citationFromUnknown(source);
          return citation === null ? [] : [citation];
        }),
        rawPayload: asJsonValue(content),
      },
    ];
  }

  const directAsset = assetBlockFromPart(
    content,
    contentType,
    catalog,
    assetReferences,
    diagnostics,
  );
  if (directAsset !== null) {
    return [directAsset];
  }

  return [unknownBlock(contentType, content)];
}

interface ExportMappingNode {
  readonly nodeId: string;
  readonly node: Record<string, unknown>;
  readonly parentId: string | null;
  readonly childIds: readonly string[];
}

function mappingNodes(
  mapping: unknown,
): readonly ExportMappingNode[] {
  if (!isRecord(mapping)) {
    throw new OfficialExportIngestError(
      "INVALID_CONVERSATION",
      "conversation mapping must be an object",
    );
  }

  const nodes = new Map<string, ExportMappingNode>();
  for (const [key, rawNode] of Object.entries(mapping)) {
    if (!isRecord(rawNode)) {
      continue;
    }
    const nodeId =
      optionalString(rawNode.id) ?? key;
    const parentId = optionalString(rawNode.parent);
    const childIds = Array.isArray(rawNode.children)
      ? rawNode.children.flatMap((child) => {
          const id = optionalString(child);
          return id === null ? [] : [id];
        })
      : [];
    nodes.set(
      nodeId,
      Object.freeze({
        nodeId,
        node: rawNode,
        parentId,
        childIds: Object.freeze(childIds),
      }),
    );
  }

  const roots = Array.from(nodes.values())
    .filter(
      (node) =>
        node.parentId === null ||
        !nodes.has(node.parentId),
    )
    .sort((left, right) =>
      compareCodeUnitStrings(
        left.nodeId,
        right.nodeId,
      ),
    );
  const visited = new Set<string>();
  const ordered: ExportMappingNode[] = [];

  const visit = (node: ExportMappingNode): void => {
    if (visited.has(node.nodeId)) {
      return;
    }
    visited.add(node.nodeId);
    ordered.push(node);
    for (const childId of node.childIds) {
      const child = nodes.get(childId);
      if (child !== undefined) {
        visit(child);
      }
    }
  };

  for (const root of roots) {
    visit(root);
  }

  for (const node of Array.from(nodes.values()).sort(
    (left, right) =>
      compareCodeUnitStrings(
        left.nodeId,
        right.nodeId,
      ),
  )) {
    visit(node);
  }

  return Object.freeze(ordered);
}

function messageSourceExtras(
  node: ExportMappingNode,
  message: Record<string, unknown>,
): NormalizedJsonObject {
  const author = isRecord(message.author)
    ? message.author
    : {};
  const metadata = isRecord(message.metadata)
    ? message.metadata
    : {};
  const content = isRecord(message.content)
    ? message.content
    : {};
  // Output Set v2 (REQ-OUT-028/035): the facts the reading copies need to
  // drop hidden-by-default messages and to name the model that answered.
  const modelSlug =
    optionalString(metadata.resolved_model_slug) ??
    optionalString(metadata.model_slug);
  return asJsonObject({
    contentType:
      optionalString(content.content_type),
    modelSlug,
    visuallyHidden:
      metadata.is_visually_hidden_from_conversation === true,
    sourceNodeId: node.nodeId,
    parentNodeId: node.parentId,
    childNodeIds: node.childIds,
    createTime:
      optionalNumber(message.create_time),
    updateTime:
      optionalNumber(message.update_time),
    authorName:
      optionalString(author.name),
    recipient:
      optionalString(message.recipient),
    channel:
      optionalString(message.channel),
    status:
      optionalString(message.status),
    endTurn:
      typeof message.end_turn === "boolean"
        ? message.end_turn
        : null,
  });
}


function seenProviderIds(
  assetReferences: CanonicalIngestionAssetReference[],
): Set<string> {
  const seen = new Set<string>();
  for (const reference of assetReferences) {
    if (reference.providerId !== null) {
      seen.add(reference.providerId);
    }
    if (isSandboxAssetPointer(reference.sourcePointer)) {
      const leaf = providerIdFromAssetPointer(
        reference.sourcePointer,
      );
      if (leaf !== null) {
        seen.add(leaf);
      }
    }
  }
  return seen;
}

function attachmentsFromMessageMetadata(
  rawMessage: Record<string, unknown>,
  catalog: readonly OfficialExportAssetCatalogEntry[],
  assetReferences: CanonicalIngestionAssetReference[],
  diagnostics: CanonicalIngestionDiagnostic[],
  executionScratchFiles: readonly Record<string, unknown>[],
): readonly ProviderExposedContentBlock[] {

  const metadata = isRecord(rawMessage.metadata)
    ? rawMessage.metadata
    : null;
  if (metadata === null || !Array.isArray(metadata.attachments)) {
    return Object.freeze([]);
  }

  const seen = seenProviderIds(assetReferences);
  const blocks: ProviderExposedContentBlock[] = [];

  for (const entry of metadata.attachments) {
    if (!isRecord(entry) || executionScratchFiles.includes(entry)) {
      continue;
    }
    const id = optionalString(entry.id);
    if (id === null) {
      continue;
    }
    const providerId = providerIdFromAssetPointer(id);
    if (providerId === null || seen.has(providerId)) {
      continue;
    }

    const originalName = providerFileName(
      optionalString(entry.name) ??
      optionalString(entry.filename),
    );
    const mimeType =
      optionalString(entry.mime_type) ??
      optionalString(entry.mimeType);
    // Prefer a file-service pointer so providerId extraction matches
    // content.parts asset_pointer shapes used by live and export fixtures.
    const pointer = id.includes("://")
      ? id
      : "file-service://" + id;
    const resolved = resolveAssetReference(
      {
        pointer,
        originalName,
        mimeType,
      },
      catalog,
      diagnostics,
    );
    assetReferences.push(resolved);
    seen.add(providerId);

    const asset = {
      sourceId: pointer,
      providerId: resolved.providerId,
      originalName,
      mimeType,
      sourceCategory: "metadata.attachments",
      sourceExtras: redactAccountIdentifiers(asJsonObject(entry)),
    };
    const lowerMime = (mimeType ?? "").toLowerCase();
    if (lowerMime.startsWith("image/")) {
      blocks.push({
        type: "image",
        asset,
        altText: null,
        caption: null,
      });
    } else {
      blocks.push({
        type: "file-attachment",
        asset,
      });
    }
  }

  return Object.freeze(blocks);
}

function messageInputFromNode(
  node: ExportMappingNode,
  catalog: readonly OfficialExportAssetCatalogEntry[],
  assetReferences: CanonicalIngestionAssetReference[],
  diagnostics: CanonicalIngestionDiagnostic[],
  liveProviderSource: boolean,
): ProviderExposedMessageInput | null {
  const rawMessage = node.node.message;
  if (rawMessage === null || rawMessage === undefined) {
    return null;
  }
  if (!isRecord(rawMessage)) {
    diagnostics.push({
      code: "INVALID_MESSAGE_NODE",
      severity: "warning",
      detail:
        "message node is not an object and was not normalized",
      sourcePath: node.nodeId,
    });
    return null;
  }

  const author = isRecord(rawMessage.author)
    ? rawMessage.author
    : {};
  const sourceRole =
    optionalString(author.role) ?? "unknown";
  const messageId =
    optionalString(rawMessage.id) ?? node.nodeId;

  // Content parts first (image_asset_pointer / file_attachment), then
  // metadata.attachments for uploads that never appear in parts (PDF/CSV).
  const rawMetadata = isRecord(rawMessage.metadata)
    ? rawMessage.metadata
    : null;
  currentMessageAttachments =
    rawMetadata !== null && Array.isArray(rawMetadata.attachments)
      ? rawMetadata.attachments.filter(isRecord)
      : [];
  const contentType = isRecord(rawMessage.content)
    ? contentTypeOf(rawMessage.content)
    : null;
  // The live provider lists execution scratch files as tool metadata.
  // Preserve their provenance without treating them as file downloads.
  const executionScratchFiles = liveProviderSource && sourceRole === "tool" &&
      (contentType === "execution_output" || contentType === "execution-output")
    ? currentMessageAttachments.filter((entry) =>
        /^user-[^/]+\/[^/]+\/tmp\/.+/i.test(
          optionalString(entry.name) ?? optionalString(entry.filename) ?? "",
        ))
    : [];
  let partBlocks: readonly ProviderExposedContentBlock[];
  try {
    partBlocks = contentToBlocks(
      rawMessage.content,
      catalog,
      assetReferences,
      diagnostics,
    );
  } finally {
    currentMessageAttachments = [];
  }
  const contentBlocks = [
    ...partBlocks,
    ...citationsFromMessageMetadata(rawMetadata),
    ...attachmentsFromMessageMetadata(
      rawMessage,
      catalog,
      assetReferences,
      diagnostics,
      executionScratchFiles,
    ),
  ];

  return {
    messageId,
    sourceRole,
    content: Object.freeze(contentBlocks),
    sourceExtras: {
      ...messageSourceExtras(node, rawMessage),
      ...(executionScratchFiles.length === 0 ? {} : {
        providerExecutionAttachments: executionScratchFiles.map((entry) =>
          redactAccountIdentifiers(asJsonObject(entry))),
      }),
    },
  };
}

function nonMessageObjectsFromConversation(
  conversation: Record<string, unknown>,
): readonly ProviderExposedNonMessageObjectInput[] {
  const objects: ProviderExposedNonMessageObjectInput[] = [];

  const candidates = [
    ["canvas", "canvas"] as const,
    ["canvases", "canvas"] as const,
    ["text_docs", "text-doc"] as const,
    ["artifacts", "artifact"] as const,
  ];

  for (const [key, objectKind] of candidates) {
    const value = conversation[key];
    const values = Array.isArray(value)
      ? value
      : isRecord(value)
        ? [value]
        : [];

    for (const entry of values) {
      if (!isRecord(entry)) {
        continue;
      }
      objects.push({
        objectKind,
        sourceType:
          optionalString(entry.type) ??
          optionalString(entry.content_type) ??
          key,
        sourceId:
          optionalString(entry.id) ??
          optionalString(entry.object_id),
        title:
          optionalString(entry.title) ??
          optionalString(entry.name),
        rawPayload: asJsonValue(entry),
      });
    }
  }

  return Object.freeze(objects);
}

const KNOWN_CONVERSATION_KEYS = new Set([
  "id",
  "conversation_id",
  "title",
  "create_time",
  "update_time",
  "mapping",
  "current_node",
  "canvas",
  "canvases",
  "text_docs",
  "artifacts",
]);

function conversationIdFromRecord(
  conversation: Record<string, unknown>,
): string {
  const id = optionalString(conversation.id);
  const conversationId = optionalString(
    conversation.conversation_id,
  );
  if (
    id !== null &&
    conversationId !== null &&
    id !== conversationId
  ) {
    throw new OfficialExportIngestError(
      "INVALID_CONVERSATION",
      "official export conversation id fields disagree",
    );
  }
  return nonEmpty(
    id ?? conversationId ?? "",
    "official export conversation id",
  );
}

function titleFromRecord(
  conversation: Record<string, unknown>,
  diagnostics: CanonicalIngestionDiagnostic[],
): string {
  const title = optionalString(conversation.title);
  if (title !== null) {
    return title;
  }
  diagnostics.push({
    code: "MISSING_CONVERSATION_TITLE",
    severity: "warning",
    detail:
      "official export conversation did not contain a non-empty title",
    sourcePath: null,
  });
  return "Untitled Conversation";
}

export function normalizeProviderConversationRecord(
  conversation: Record<string, unknown>,
  input: {
    readonly sourcePath: string;
    readonly catalog?:
      readonly OfficialExportAssetCatalogEntry[];
    readonly sourceRef: string;
    readonly sourceFormat: string;
    readonly producerType: string;
    readonly producerId: string;
    readonly unresolvedAssetSource?:
      "leave-null" | "provider-id";
  },
): CanonicalIngestionCandidate {
  const diagnostics: CanonicalIngestionDiagnostic[] = [];
  const assetReferences: CanonicalIngestionAssetReference[] =
    [];
  const conversationId =
    conversationIdFromRecord(conversation);
  sandboxIdentityConversationId = conversationId;
  let displayTitle: string;
  let nodes: ReturnType<typeof mappingNodes>;
  let messages: ProviderExposedMessageInput[];
  try {
    displayTitle = titleFromRecord(
      conversation,
      diagnostics,
    );
    nodes = mappingNodes(conversation.mapping);
    messages = nodes.flatMap((node) => {
      const message = messageInputFromNode(
        node,
        input.catalog ?? [],
        assetReferences,
        diagnostics,
        input.sourceFormat === "chatgpt-live-web",
      );
      return message === null ? [] : [message];
    });
  } finally {
    sandboxIdentityConversationId = null;
  }

  const topLevelExtras = redactAccountIdentifiers(cloneUnknownExtras(
    conversation,
    KNOWN_CONVERSATION_KEYS,
  ));
  const normalized =
    normalizeProviderExposedConversation({
      conversationId,
      messages,
      nonMessageObjects:
        nonMessageObjectsFromConversation(conversation),
      sourceExtras: asJsonObject({
        sourceFormat: input.sourceFormat,
        sourcePath: input.sourcePath,
        shardPath:
          input.sourceFormat ===
          "openai-official-export"
            ? input.sourcePath
            : null,
        currentNodeId:
          optionalString(conversation.current_node),
        createTime:
          optionalNumber(conversation.create_time),
        updateTime:
          optionalNumber(conversation.update_time),
        mappingNodeCount: nodes.length,
        topLevelExtras,
      }),
    });

  const resolvedAssetReferences =
    input.unresolvedAssetSource ===
    "provider-id"
      ? assetReferences.map(
          (reference) =>
            Object.freeze({
              ...reference,
              sourceEntryPath:
                reference
                  .sourceEntryPath ??
                (isSandboxAssetPointer(
                  reference.sourcePointer,
                )
                  ? reference.sourcePointer
                  : reference.providerId),
            }),
        )
      : assetReferences;
  const resolvedDiagnostics =
    input.unresolvedAssetSource ===
    "provider-id"
      ? diagnostics.filter(
          (diagnostic) =>
            diagnostic.code !==
            "UNRESOLVED_ASSET_REFERENCE",
        )
      : diagnostics;

  return createCanonicalIngestionCandidate({
    conversationId,
    displayTitle,
    rawSource: asJsonValue(conversation),
    normalized,
    producerType: input.producerType,
    producerId: input.producerId,
    sourceRef:
      input.sourceRef + "#" + input.sourcePath,
    observedAt:
      epochSecondsToIso(conversation.update_time) ??
      epochSecondsToIso(conversation.create_time),
    assetReferences:
      resolvedAssetReferences,
    diagnostics:
      resolvedDiagnostics,
  });
}

function utf8ByteLength(
  text: string,
  start: number,
  end: number,
): number {
  let total = 0;
  for (let index = start; index < end; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      total += 1;
    } else if (code < 0x800) {
      total += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      total += 4;
      index += 1;
    } else {
      total += 3;
    }
  }
  return total;
}

function skipJsonWhitespace(
  text: string,
  index: number,
): number {
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (
      code !== 0x20 &&
      code !== 0x09 &&
      code !== 0x0a &&
      code !== 0x0d
    ) {
      break;
    }
    index += 1;
  }
  return index;
}

function scanJsonString(
  text: string,
  index: number,
): number {
  index += 1;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "\"") {
      return index + 1;
    }
    index += 1;
  }
  throw new Error("unterminated string");
}

function scanJsonNumber(
  text: string,
  index: number,
): number {
  if (text[index] === "-") {
    index += 1;
  }
  if (text[index] === "0") {
    index += 1;
  } else if (
    text[index] !== undefined &&
    text[index]! >= "1" &&
    text[index]! <= "9"
  ) {
    while (
      text[index] !== undefined &&
      text[index]! >= "0" &&
      text[index]! <= "9"
    ) {
      index += 1;
    }
  } else {
    throw new Error("invalid number");
  }
  if (text[index] === ".") {
    index += 1;
    if (
      text[index] === undefined ||
      text[index]! < "0" ||
      text[index]! > "9"
    ) {
      throw new Error("invalid fraction");
    }
    while (
      text[index] !== undefined &&
      text[index]! >= "0" &&
      text[index]! <= "9"
    ) {
      index += 1;
    }
  }
  if (text[index] === "e" || text[index] === "E") {
    index += 1;
    if (text[index] === "+" || text[index] === "-") {
      index += 1;
    }
    if (
      text[index] === undefined ||
      text[index]! < "0" ||
      text[index]! > "9"
    ) {
      throw new Error("invalid exponent");
    }
    while (
      text[index] !== undefined &&
      text[index]! >= "0" &&
      text[index]! <= "9"
    ) {
      index += 1;
    }
  }
  return index;
}

function scanJsonLiteral(
  text: string,
  index: number,
  literal: string,
): number {
  if (text.slice(index, index + literal.length) !== literal) {
    throw new Error("invalid literal");
  }
  return index + literal.length;
}

function scanJsonContainer(
  text: string,
  index: number,
  open: "{" | "[",
  close: "}" | "]",
): number {
  const object = open === "{";
  index += 1;
  index = skipJsonWhitespace(text, index);
  if (text[index] === close) {
    return index + 1;
  }
  while (index < text.length) {
    if (object) {
      index = skipJsonWhitespace(text, index);
      if (text[index] !== "\"") {
        throw new Error("expected key");
      }
      index = scanJsonString(text, index);
      index = skipJsonWhitespace(text, index);
      if (text[index] !== ":") {
        throw new Error("expected colon");
      }
      index += 1;
    }
    index = scanJsonValue(
      text,
      skipJsonWhitespace(text, index),
    );
    index = skipJsonWhitespace(text, index);
    if (text[index] === close) {
      return index + 1;
    }
    if (text[index] !== ",") {
      throw new Error("expected comma");
    }
    index += 1;
  }
  throw new Error("unterminated container");
}

function scanJsonValue(
  text: string,
  index: number,
): number {
  const char = text[index];
  if (char === "\"") {
    return scanJsonString(text, index);
  }
  if (char === "{" || char === "[") {
    return scanJsonContainer(
      text,
      index,
      char,
      char === "{" ? "}" : "]",
    );
  }
  if (char === "t") {
    return scanJsonLiteral(text, index, "true");
  }
  if (char === "f") {
    return scanJsonLiteral(text, index, "false");
  }
  if (char === "n") {
    return scanJsonLiteral(text, index, "null");
  }
  if (
    char === "-" ||
    (char !== undefined && char >= "0" && char <= "9")
  ) {
    return scanJsonNumber(text, index);
  }
  throw new Error("invalid value");
}

function topLevelArrayElementSpans(
  text: string,
): readonly { readonly start: number; readonly end: number }[] | null {
  try {
    let index = skipJsonWhitespace(text, 0);
    if (text[index] !== "[") {
      return null;
    }
    index += 1;
    const spans: { start: number; end: number }[] = [];
    index = skipJsonWhitespace(text, index);
    if (text[index] === "]") {
      index = skipJsonWhitespace(text, index + 1);
      return index === text.length ? spans : null;
    }
    while (index < text.length) {
      index = skipJsonWhitespace(text, index);
      const start = index;
      index = scanJsonValue(text, index);
      spans.push({ start, end: index });
      index = skipJsonWhitespace(text, index);
      if (text[index] === "]") {
        index = skipJsonWhitespace(text, index + 1);
        return index === text.length ? spans : null;
      }
      if (text[index] !== ",") {
        return null;
      }
      index += 1;
    }
    return null;
  } catch {
    return null;
  }
}

function originalSlice(
  fileBytes: Uint8Array,
  text: string,
  bomLength: number,
  start: number,
  end: number,
): Uint8Array | null {
  const startByte =
    bomLength + utf8ByteLength(text, 0, start);
  const endByte =
    startByte + utf8ByteLength(text, start, end);
  if (endByte > fileBytes.length) {
    return null;
  }
  const slice = fileBytes.subarray(startByte, endByte);
  const encoded = new TextEncoder().encode(
    text.slice(start, end),
  );
  if (encoded.byteLength !== slice.byteLength) {
    return null;
  }
  for (let index = 0; index < encoded.byteLength; index += 1) {
    if (encoded[index] !== slice[index]) {
      return null;
    }
  }
  return new Uint8Array(slice);
}

/**
 * Exact source bytes of one conversation object inside an official-export
 * shard. Null when the object cannot be isolated without rewriting it.
 */
export function isolateOfficialExportConversationBytes(
  shardBytes: Uint8Array,
  conversation: Record<string, unknown>,
): Uint8Array | null {
  const isolated = isolateOfficialExportConversationElements(
    shardBytes,
  );
  if (isolated === null) {
    return null;
  }
  const expected = stringifyDeterministicJson(
    conversation as NormalizedJsonValue,
  );
  for (const bytes of isolated) {
    try {
      const parsed = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      ) as unknown;
      if (
        stringifyDeterministicJson(
          parsed as NormalizedJsonValue,
        ) === expected
      ) {
        return bytes;
      }
    } catch {
      continue;
    }
  }
  return null;
}

function isolatedElementMatches(
  bytes: Uint8Array,
  conversation: Record<string, unknown>,
): boolean {
  try {
    const parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    ) as unknown;
    return (
      stringifyDeterministicJson(
        parsed as NormalizedJsonValue,
      ) ===
      stringifyDeterministicJson(
        conversation as NormalizedJsonValue,
      )
    );
  } catch {
    return false;
  }
}

function isolateOfficialExportConversationElements(
  shardBytes: Uint8Array,
): readonly Uint8Array[] | null {
  const bom =
    shardBytes.length >= 3 &&
    shardBytes[0] === 0xef &&
    shardBytes[1] === 0xbb &&
    shardBytes[2] === 0xbf
      ? 3
      : 0;
  let text: string;
  try {
    text = new TextDecoder("utf-8", {
      fatal: true,
    }).decode(shardBytes);
  } catch {
    return null;
  }
  const body = shardBytes.subarray(bom);
  const reencoded = new TextEncoder().encode(text);
  if (reencoded.byteLength !== body.byteLength) {
    return null;
  }
  for (let index = 0; index < reencoded.byteLength; index += 1) {
    if (reencoded[index] !== body[index]) {
      return null;
    }
  }
  const spans = topLevelArrayElementSpans(text);
  if (spans === null) {
    return null;
  }
  const elements: Uint8Array[] = [];
  for (const span of spans) {
    const slice = originalSlice(
      shardBytes,
      text,
      bom,
      span.start,
      span.end,
    );
    if (slice === null) {
      return null;
    }
    elements.push(slice);
  }
  return elements;
}

function parseConversationShard(
  bytes: Uint8Array,
  path: string,
): readonly Record<string, unknown>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", {
        fatal: true,
      }).decode(bytes),
    );
  } catch (error) {
    throw new OfficialExportIngestError(
      "INVALID_CONVERSATIONS_JSON",
      "unable to parse " +
        path +
        " as UTF-8 JSON: " +
        String(error),
    );
  }

  if (!Array.isArray(parsed)) {
    throw new OfficialExportIngestError(
      "INVALID_CONVERSATIONS_JSON",
      path +
        " must contain an array of conversation objects",
    );
  }

  const conversations: Record<string, unknown>[] = [];
  for (const value of parsed) {
    if (!isRecord(value)) {
      throw new OfficialExportIngestError(
        "INVALID_CONVERSATIONS_JSON",
        path +
          " contains a non-object conversation record",
      );
    }
    conversations.push(value);
  }
  return Object.freeze(conversations);
}

export async function ingestOfficialOpenAiExport(
  source: OfficialExportSource,
  options: OfficialExportIngestOptions = {},
): Promise<OfficialExportIngestionResult> {
  const maxConversationJsonBytes = assertLimit(
    options.maxConversationJsonBytes ??
      DEFAULT_MAX_CONVERSATION_JSON_BYTES,
    1,
    "maxConversationJsonBytes",
  );
  const maxConversationShards = assertLimit(
    options.maxConversationShards ??
      DEFAULT_MAX_CONVERSATION_SHARDS,
    1,
    "maxConversationShards",
  );
  const maxConversations = assertLimit(
    options.maxConversations ??
      DEFAULT_MAX_CONVERSATIONS,
    1,
    "maxConversations",
  );
  const maxEntryCount = assertLimit(
    options.maxEntryCount ??
      DEFAULT_MAX_ENTRY_COUNT,
    1,
    "maxEntryCount",
  );

  const entries = await source.listEntries();
  if (entries.length > maxEntryCount) {
    throw new OfficialExportIngestError(
      "TOO_MANY_ENTRIES",
      "official export has more entries than configured limit",
    );
  }

  const shardPaths = sortShardPaths(
    entries
      .filter((entry) =>
        conversationShardName(entry.path),
      )
      .map((entry) => entry.path),
  );
  if (shardPaths.length === 0) {
    throw new OfficialExportIngestError(
      "CONVERSATIONS_JSON_NOT_FOUND",
      "official export contains no conversations.json or numbered conversation shard",
    );
  }
  if (shardPaths.length > maxConversationShards) {
    throw new OfficialExportIngestError(
      "TOO_MANY_CONVERSATION_SHARDS",
      "official export conversation shard count exceeds configured limit",
    );
  }

  const assetCatalog = Object.freeze(
    entries
      .filter(
        (entry) => !isLikelyMetadataFile(entry.path),
      )
      .map((entry) =>
        Object.freeze({
          path: entry.path,
          uncompressedSize:
            entry.uncompressedSize,
          compressedSize: entry.compressedSize,
        }),
      )
      .sort((left, right) =>
        compareCodeUnitStrings(
          left.path,
          right.path,
        ),
      ),
  );

  const candidatesById = new Map<
    string,
    CanonicalIngestionCandidate
  >();
  const ingestDiagnostics: CanonicalIngestionDiagnostic[] =
    [];
  let conversationCount = 0;

  for (const shardPath of shardPaths) {
    const bytes = await source.readEntryBytes(
      shardPath,
      maxConversationJsonBytes,
    );
    const conversations = parseConversationShard(
      bytes,
      shardPath,
    );
    const isolatedElements =
      isolateOfficialExportConversationElements(bytes);
    conversationCount += conversations.length;
    if (conversationCount > maxConversations) {
      throw new OfficialExportIngestError(
        "TOO_MANY_CONVERSATIONS",
        "official export conversation count exceeds configured limit",
      );
    }

    for (
      const [index, conversation] of conversations.entries()
    ) {
      const isolated =
        isolatedElements?.[index];
      const lossless =
        isolated !== undefined &&
        isolatedElementMatches(isolated, conversation);
      const normalized = normalizeProviderConversationRecord(
        conversation,
        {
          sourcePath: shardPath,
          catalog: assetCatalog,
          sourceRef: source.sourceRef,
          sourceFormat: "openai-official-export",
          producerType: "official-openai-export",
          producerId: "t016-official-export-adapter",
        },
      );
      const candidate =
        lossless && isolated !== undefined
          ? Object.freeze({
              ...normalized,
              originalRawBytes: isolated,
            })
          : normalized;
      const existing = candidatesById.get(
        candidate.identity.id,
      );
      if (existing === undefined) {
        candidatesById.set(
          candidate.identity.id,
          candidate,
        );
        continue;
      }

      if (
        existing.rawSha256 === candidate.rawSha256 &&
        existing.normalizedSha256 ===
          candidate.normalizedSha256
      ) {
        ingestDiagnostics.push({
          code: "DUPLICATE_IDENTICAL_CONVERSATION",
          severity: "info",
          detail:
            "identical canonical conversation appeared in multiple export shards: " +
            candidate.identity.id,
          sourcePath: shardPath,
        });
        continue;
      }

      throw new OfficialExportIngestError(
        "DUPLICATE_CONVERSATION_ID",
        "official export contains divergent records for canonical conversation " +
          candidate.identity.id,
      );
    }
  }

  const candidates = Object.freeze(
    Array.from(candidatesById.values()).sort(
      (left, right) =>
        compareCodeUnitStrings(
          left.identity.id,
          right.identity.id,
        ),
    ),
  );

  return Object.freeze({
    sourceKind: source.kind,
    sourceRef: source.sourceRef,
    sourceSha256: await source.sourceSha256(),
    conversationShardPaths: shardPaths,
    candidates,
    assetCatalog,
    diagnostics: Object.freeze(
      ingestDiagnostics.sort((left, right) =>
        compareCodeUnitStrings(
          left.code,
          right.code,
        ),
      ),
    ),
  });
}
