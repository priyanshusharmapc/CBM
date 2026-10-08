import {
  parseNormalizedConversation,
  serializeNormalizedConversation,
  type NormalizedConversation,
  type NormalizedJsonValue,
} from "../domain/normalized-content.js";
import {
  conversationIdentity,
  producerProvenance,
  type ConversationIdentity,
  type ProducerProvenance,
} from "../domain/identity.js";
import {
  sha256Text,
} from "../shared/sha256.js";

export interface CanonicalIngestionDiagnostic {
  readonly code: string;
  readonly severity: "info" | "warning" | "error";
  readonly detail: string;
  readonly sourcePath?: string | null;
  readonly attemptNumber?: number | null;
  readonly httpStatus?: number | null;
  readonly errorCode?: string | null;
  readonly retryState?: string | null;
  readonly retryEligible?: boolean | null;
}

export interface CanonicalIngestionAssetReference {
  readonly sourcePointer: string;
  readonly providerId: string | null;
  readonly sourceEntryPath: string | null;
  readonly displayName: string | null;
  readonly mimeType: string | null;
}

export interface CanonicalIngestionCandidate {
  readonly identity: ConversationIdentity;
  readonly displayTitle: string;
  readonly rawSource: NormalizedJsonValue;
  readonly rawJson: string;
  readonly rawSha256: string;
  readonly sourceFingerprint: string;
  readonly normalized: NormalizedConversation;
  readonly normalizedJson: string;
  readonly normalizedSha256: string;
  readonly producer: ProducerProvenance;
  readonly sourceRef: string;
  readonly observedAt: string | null;
  readonly assetReferences:
    readonly CanonicalIngestionAssetReference[];
  readonly diagnostics:
    readonly CanonicalIngestionDiagnostic[];
}

export interface CanonicalIngestionVerification {
  readonly valid: boolean;
  readonly identityValid: boolean;
  readonly rawHashValid: boolean;
  readonly rawSourceBindingValid: boolean;
  readonly normalizedHashValid: boolean;
  readonly normalizedReadbackValid: boolean;
  readonly errorCodes: readonly string[];
}

export interface SourceNeutralCandidateProjection {
  readonly conversationId: string;
  readonly displayTitle: string;
  readonly normalizedJson: string;
  readonly normalizedSha256: string;
  readonly assetReferences:
    readonly CanonicalIngestionAssetReference[];
}

export function serializeCanonicalJson(
  value: NormalizedJsonValue,
): string {
  return stableJson(value);
}

function stableJson(value: NormalizedJsonValue): string {
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return (
      "[" +
      value.map((entry) => stableJson(entry)).join(",") +
      "]"
    );
  }

  const objectValue =
    value as Readonly<Record<string, NormalizedJsonValue>>;
  return (
    "{" +
    Object.keys(objectValue)
      .sort((left, right) => left.localeCompare(right))
      .map((key) => {
        const entry = objectValue[key];
        if (entry === undefined) {
          throw new TypeError(
            "stable JSON source cannot contain undefined",
          );
        }
        return JSON.stringify(key) + ":" + stableJson(entry);
      })
      .join(",") +
    "}"
  );
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new TypeError(label + " must be non-empty");
  }
  return value;
}

function sortedAssetReferences(
  references: readonly CanonicalIngestionAssetReference[],
): readonly CanonicalIngestionAssetReference[] {
  return Object.freeze(
    [...references].sort((left, right) => {
      const pointerOrder =
        left.sourcePointer.localeCompare(right.sourcePointer);
      if (pointerOrder !== 0) {
        return pointerOrder;
      }
      return String(left.sourceEntryPath).localeCompare(
        String(right.sourceEntryPath),
      );
    }),
  );
}

function sortedDiagnostics(
  diagnostics: readonly CanonicalIngestionDiagnostic[],
): readonly CanonicalIngestionDiagnostic[] {
  return Object.freeze(
    [...diagnostics].sort((left, right) => {
      const codeOrder = left.code.localeCompare(right.code);
      if (codeOrder !== 0) {
        return codeOrder;
      }
      const pathOrder = String(left.sourcePath).localeCompare(
        String(right.sourcePath),
      );
      if (pathOrder !== 0) {
        return pathOrder;
      }
      return left.detail.localeCompare(right.detail);
    }),
  );
}

export function createCanonicalIngestionCandidate(input: {
  readonly conversationId: string;
  readonly displayTitle: string;
  readonly rawSource: NormalizedJsonValue;
  readonly normalized: NormalizedConversation;
  readonly producerType: string;
  readonly producerId: string;
  readonly sourceRef: string;
  readonly observedAt?: string | null;
  readonly sourceFingerprint?: string | null;
  readonly assetReferences?:
    readonly CanonicalIngestionAssetReference[];
  readonly diagnostics?:
    readonly CanonicalIngestionDiagnostic[];
}): CanonicalIngestionCandidate {
  const identity = conversationIdentity(
    nonEmpty(input.conversationId, "conversationId"),
  );
  const displayTitle = nonEmpty(
    input.displayTitle,
    "displayTitle",
  );
  const sourceRef = nonEmpty(
    input.sourceRef,
    "sourceRef",
  );

  if (
    input.normalized.conversationId !==
    identity.id
  ) {
    throw new TypeError(
      "normalized conversationId must equal canonical conversation identity",
    );
  }

  const rawJson = serializeCanonicalJson(input.rawSource) + "\n";
  const rawSha256 = sha256Text(rawJson);
  const normalizedJson =
    serializeNormalizedConversation(input.normalized) + "\n";
  const normalizedSha256 = sha256Text(normalizedJson);
  const sourceFingerprint =
    input.sourceFingerprint ?? rawSha256;

  if (!/^[0-9a-f]{64}$/.test(sourceFingerprint)) {
    throw new TypeError(
      "sourceFingerprint must be lowercase SHA-256 hex",
    );
  }

  return Object.freeze({
    identity,
    displayTitle,
    rawSource: input.rawSource,
    rawJson,
    rawSha256,
    sourceFingerprint,
    normalized: input.normalized,
    normalizedJson,
    normalizedSha256,
    producer: producerProvenance(
      input.producerType,
      input.producerId,
      {
        sourceRef,
        sourceFingerprint,
      },
    ),
    sourceRef,
    observedAt: input.observedAt ?? null,
    assetReferences: sortedAssetReferences(
      input.assetReferences ?? [],
    ),
    diagnostics: sortedDiagnostics(
      input.diagnostics ?? [],
    ),
  });
}

export function verifyCanonicalIngestionCandidate(
  candidate: CanonicalIngestionCandidate,
): CanonicalIngestionVerification {
  const errors: string[] = [];

  const identityValid =
    candidate.identity.kind === "conversation" &&
    candidate.identity.id ===
      candidate.normalized.conversationId &&
    candidate.identity.id.trim().length > 0;
  if (!identityValid) {
    errors.push("IDENTITY_MISMATCH");
  }

  const rawHashValid =
    sha256Text(candidate.rawJson) ===
    candidate.rawSha256;
  if (!rawHashValid) {
    errors.push("RAW_HASH_MISMATCH");
  }

  let rawSourceBindingValid = false;
  try {
    rawSourceBindingValid =
      serializeCanonicalJson(
        candidate.rawSource,
      ) +
        "\n" ===
      candidate.rawJson;
  } catch {
    rawSourceBindingValid = false;
  }
  if (!rawSourceBindingValid) {
    errors.push(
      "RAW_SOURCE_BINDING_MISMATCH",
    );
  }

  const normalizedHashValid =
    sha256Text(candidate.normalizedJson) ===
    candidate.normalizedSha256;
  if (!normalizedHashValid) {
    errors.push("NORMALIZED_HASH_MISMATCH");
  }

  let normalizedReadbackValid = false;
  try {
    const parsed = parseNormalizedConversation(
      candidate.normalizedJson,
    );
    normalizedReadbackValid =
      serializeNormalizedConversation(parsed) ===
      serializeNormalizedConversation(
        candidate.normalized,
      );
  } catch {
    normalizedReadbackValid = false;
  }
  if (!normalizedReadbackValid) {
    errors.push("NORMALIZED_READBACK_FAILED");
  }

  return Object.freeze({
    valid:
      identityValid &&
      rawHashValid &&
      rawSourceBindingValid &&
      normalizedHashValid &&
      normalizedReadbackValid,
    identityValid,
    rawHashValid,
    rawSourceBindingValid,
    normalizedHashValid,
    normalizedReadbackValid,
    errorCodes: Object.freeze(errors),
  });
}

/**
 * Source-neutral projection used by REQ-TEST-012 convergence tests.
 *
 * Raw provider evidence and producer provenance intentionally remain outside
 * this projection because different accepted producers may expose different
 * source envelopes. Identity, normalized deterministic output and resolved
 * asset relationships must converge.
 */
export function sourceNeutralCandidateProjection(
  candidate: CanonicalIngestionCandidate,
): SourceNeutralCandidateProjection {
  return Object.freeze({
    conversationId: candidate.identity.id,
    displayTitle: candidate.displayTitle,
    normalizedJson: candidate.normalizedJson,
    normalizedSha256: candidate.normalizedSha256,
    assetReferences: candidate.assetReferences,
  });
}
