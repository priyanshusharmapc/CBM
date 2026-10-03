export const ATTACHMENT_FALLBACK_IDENTITY_VERSION = 1 as const;

export interface AttachmentFallbackIdentityInput {
  readonly conversationId: string;
  readonly sourceMessageId?: string | null;
  readonly sourceEventPath?: string | null;
  readonly occurrenceOrdinal: number;
  readonly originalFilename: string;
  readonly mimeType: string;
  readonly byteSize: number;
  readonly contentSha256: string;
}

export interface AttachmentLogicalIdentity {
  readonly assetId: string;
  readonly providerId: string | null;
  readonly fallbackIdentity: string | null;
}

export class AttachmentIdentityError extends Error {
  readonly code:
    | "INVALID_IDENTITY_INPUT"
    | "WEB_CRYPTO_UNAVAILABLE";

  constructor(
    code: AttachmentIdentityError["code"],
    message: string,
  ) {
    super(message);
    this.name = "AttachmentIdentityError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new AttachmentIdentityError(
      "INVALID_IDENTITY_INPUT",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function sha256(value: string, label: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new AttachmentIdentityError(
      "INVALID_IDENTITY_INPUT",
      label + " must be lowercase SHA-256 hex",
    );
  }
  return normalized;
}

function normalizedFilename(value: string): string {
  return nonEmpty(value.normalize("NFC"), "originalFilename");
}

function normalizedMimeType(value: string): string {
  return nonEmpty(value, "mimeType").toLowerCase();
}

function canonicalFallbackTuple(
  input: AttachmentFallbackIdentityInput,
): string {
  if (
    !Number.isSafeInteger(input.occurrenceOrdinal) ||
    input.occurrenceOrdinal < 0
  ) {
    throw new AttachmentIdentityError(
      "INVALID_IDENTITY_INPUT",
      "occurrenceOrdinal must be a non-negative safe integer",
    );
  }
  if (
    !Number.isSafeInteger(input.byteSize) ||
    input.byteSize < 0
  ) {
    throw new AttachmentIdentityError(
      "INVALID_IDENTITY_INPUT",
      "byteSize must be a non-negative safe integer",
    );
  }

  const messageId = input.sourceMessageId?.trim() || null;
  const eventPath = input.sourceEventPath?.trim() || null;
  if (messageId === null && eventPath === null) {
    throw new AttachmentIdentityError(
      "INVALID_IDENTITY_INPUT",
      "fallback identity requires sourceMessageId or sourceEventPath",
    );
  }

  return JSON.stringify({
    version: ATTACHMENT_FALLBACK_IDENTITY_VERSION,
    conversationId: nonEmpty(
      input.conversationId,
      "conversationId",
    ),
    sourceMessageId: messageId,
    sourceEventPath: messageId === null ? eventPath : null,
    occurrenceOrdinal: input.occurrenceOrdinal,
    originalFilename: normalizedFilename(
      input.originalFilename,
    ),
    mimeType: normalizedMimeType(input.mimeType),
    byteSize: input.byteSize,
    contentSha256: sha256(
      input.contentSha256,
      "contentSha256",
    ),
  });
}

function bytesToHex(bytes: Uint8Array): string {
  let value = "";
  for (const byte of bytes) {
    value += byte.toString(16).padStart(2, "0");
  }
  return value;
}

export async function deriveAttachmentFallbackIdentity(
  input: AttachmentFallbackIdentityInput,
): Promise<string> {
  const cryptoHost = globalThis.crypto;
  if (
    cryptoHost === undefined ||
    cryptoHost.subtle === undefined
  ) {
    throw new AttachmentIdentityError(
      "WEB_CRYPTO_UNAVAILABLE",
      "Web Crypto SHA-256 is required for fallback attachment identity",
    );
  }

  const digest = await cryptoHost.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalFallbackTuple(input)),
  );
  return bytesToHex(new Uint8Array(digest));
}

export async function attachmentLogicalIdentity(input: {
  readonly providerId?: string | null;
  readonly fallback?: AttachmentFallbackIdentityInput;
}): Promise<AttachmentLogicalIdentity> {
  const providerId = input.providerId?.trim() || null;
  if (providerId !== null) {
    return Object.freeze({
      assetId: "provider:" + providerId,
      providerId,
      fallbackIdentity: null,
    });
  }

  if (input.fallback === undefined) {
    throw new AttachmentIdentityError(
      "INVALID_IDENTITY_INPUT",
      "providerId or fallback identity input is required",
    );
  }

  const fallbackIdentity =
    await deriveAttachmentFallbackIdentity(input.fallback);
  return Object.freeze({
    assetId: "fallback:" + fallbackIdentity,
    providerId: null,
    fallbackIdentity,
  });
}
