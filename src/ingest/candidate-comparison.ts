import {
  NORMALIZED_SCHEMA2_ENVELOPE_KEYS,
  type NormalizedContentBlock,
  NormalizedConversation,
  NormalizedMessage,
  NormalizedNonMessageObject,
} from "../domain/normalized-content.js";
import {
  verifyCanonicalIngestionCandidate,
  type CanonicalIngestionAssetReference,
  type CanonicalIngestionCandidate,
} from "./canonical-candidate.js";
import {
  compareCodeUnitStrings,
  stringifyDeterministicJson,
} from "../shared/deterministic-json.js";
import type {
  SourceCompletenessState,
  SourceTrustAssessment,
  SourceTrustClass,
} from "./source-trust.js";

export const CANDIDATE_COMPARISON_SCHEMA_VERSION = 1 as const;

export const CANDIDATE_COMPARISON_CLASSES = [
  "identical",
  "strict-continuation",
  "safe-enrichment",
  "valid-repair",
  "stale-truncated",
  "wrong-identity",
  "divergent",
  "uncertain",
] as const;

export type CandidateComparisonClass =
  (typeof CANDIDATE_COMPARISON_CLASSES)[number];

export type CandidateComparisonDisposition =
  | "SKIP_IDENTICAL"
  | "PROCEED_INCREMENT"
  | "PROCEED_REPAIR"
  | "REJECT_PRESERVE_ACCEPTED"
  | "HOLD_UNCERTAIN";

export interface AcceptedSourceComparisonState {
  readonly trustClass: SourceTrustClass;
  readonly completenessState: SourceCompletenessState;
}

export interface CandidateDiscoveryEvidence {
  readonly inventoryComplete?: boolean | null;
  readonly paginationComplete?: boolean | null;
  readonly detailTerminationProven?: boolean | null;
  readonly acceptedObservedAt?: string | null;
  readonly candidateObservedAt?: string | null;
  readonly cursorOrTimestampHint?: string | null;
}

export interface CandidateStructuralCounts {
  readonly messageCount: number;
  readonly contentBlockCount: number;
  readonly unknownContentBlockCount: number;
  readonly nonMessageObjectCount: number;
  readonly unknownNonMessageObjectCount: number;
  readonly assetReferenceCount: number;
  readonly unresolvedAssetReferenceCount: number;
}

export interface CandidateComparisonEvidence {
  readonly acceptedRawSha256: string;
  readonly candidateRawSha256: string;
  readonly acceptedNormalizedSha256: string;
  readonly candidateNormalizedSha256: string;
  readonly acceptedSourceFingerprint: string;
  readonly candidateSourceFingerprint: string;
  readonly acceptedCounts: CandidateStructuralCounts;
  readonly candidateCounts: CandidateStructuralCounts;
  readonly acceptedMessageIds: readonly string[];
  readonly candidateMessageIds: readonly string[];
  readonly addedMessageIds: readonly string[];
  readonly missingAcceptedMessageIds: readonly string[];
  readonly changedAcceptedMessageIds: readonly string[];
  readonly acceptedAssetKeys: readonly string[];
  readonly candidateAssetKeys: readonly string[];
  readonly addedAssetKeys: readonly string[];
  readonly missingAcceptedAssetKeys: readonly string[];
  readonly conflictingAssetKeys: readonly string[];
  readonly fullAcceptedNormalizedEvidencePreserved: boolean;
  readonly knownAcceptedNormalizedEvidencePreserved: boolean;
  readonly rawSourceMonotonicExtension: boolean;
  readonly sourceQualityDowngrade: boolean;
  readonly sourceQualityImproved: boolean;
  readonly discoveryIncomplete: boolean;
  readonly timestampOrCursorHintPresent: boolean;
  readonly timestampOrCursorHintUsedAsSafetyProof: false;
  readonly deterministicEvidenceOnly: true;
  readonly llmJudgmentUsed: false;
}

export interface CandidateComparisonResult {
  readonly schemaVersion:
    typeof CANDIDATE_COMPARISON_SCHEMA_VERSION;
  readonly classification: CandidateComparisonClass;
  readonly disposition: CandidateComparisonDisposition;
  readonly safeForReplacement: boolean;
  readonly createsAcceptedRevision: boolean;
  readonly ledgerKind: "increment" | "repair" | null;
  readonly acceptedStatePreservedOnReject: true;
  readonly remoteDeletionAllowed: false;
  readonly reasonCodes: readonly string[];
  readonly evidence: CandidateComparisonEvidence;
}

export interface CompareCandidateInput {
  readonly accepted: CanonicalIngestionCandidate;
  readonly acceptedSource: AcceptedSourceComparisonState;
  readonly candidate: CanonicalIngestionCandidate;
  readonly candidateSource: SourceTrustAssessment;
  readonly discovery?: CandidateDiscoveryEvidence;
}

export interface RemoteDisappearanceDecision {
  readonly classification: "remote-missing";
  readonly conversationId: string;
  readonly preserveAcceptedLocalState: true;
  readonly deleteAcceptedLocalState: false;
  readonly createsAcceptedRevision: false;
  readonly reasonCode: "REMOTE_DISAPPEARANCE_IS_NOT_DELETION";
}

export class CandidateComparisonError extends Error {
  readonly code:
    | "INVALID_ACCEPTED_EVIDENCE"
    | "DUPLICATE_MESSAGE_ID"
    | "DUPLICATE_ASSET_IDENTITY"
    | "UNSUPPORTED_EVIDENCE";

  constructor(
    code: CandidateComparisonError["code"],
    message: string,
  ) {
    super(message);
    this.name = "CandidateComparisonError";
    this.code = code;
  }
}

function stableJson(value: unknown): string {
  try {
    return stringifyDeterministicJson(
      value,
    );
  } catch (error) {
    throw new CandidateComparisonError(
      "UNSUPPORTED_EVIDENCE",
      error instanceof Error
        ? error.message
        : "comparison evidence must be JSON-compatible",
    );
  }
}

function jsonEquivalent(
  left: unknown,
  right: unknown,
): boolean {
  return stableJson(left) === stableJson(right);
}

/**
 * True when candidate preserves every accepted JSON fact and may only
 * add object keys or append array entries. Scalars must remain equal.
 */
function jsonMonotonicContains(
  accepted: unknown,
  candidate: unknown,
): boolean {
  if (
    accepted === null ||
    typeof accepted === "string" ||
    typeof accepted === "boolean" ||
    typeof accepted === "number"
  ) {
    return jsonEquivalent(accepted, candidate);
  }

  if (Array.isArray(accepted)) {
    if (
      !Array.isArray(candidate) ||
      candidate.length < accepted.length
    ) {
      return false;
    }
    return accepted.every((entry, index) =>
      jsonMonotonicContains(entry, candidate[index]),
    );
  }

  if (
    typeof accepted !== "object" ||
    accepted === null ||
    typeof candidate !== "object" ||
    candidate === null ||
    Array.isArray(candidate)
  ) {
    return false;
  }

  const acceptedObject = accepted as Readonly<
    Record<string, unknown>
  >;
  const candidateObject = candidate as Readonly<
    Record<string, unknown>
  >;
  return Object.keys(acceptedObject).every((key) => {
    const acceptedEntry = acceptedObject[key];
    const candidateEntry = candidateObject[key];
    return (
      acceptedEntry !== undefined &&
      candidateEntry !== undefined &&
      jsonMonotonicContains(
        acceptedEntry,
        candidateEntry,
      )
    );
  });
}

const NON_COMPARABLE_CONVERSATION_SOURCE_KEYS =
  new Set([
    // Provider observations that legitimately evolve between revisions.
    "currentNodeId",
    "updateTime",
    "mappingNodeCount",
    // T031-derived output/integrity evidence that exists only in the
    // persisted Normalized baseline and is independently verified.
    "outputBaseline",
    "rawIntegrity",
    "branchTree",
  ]);

const VOLATILE_PROVIDER_TOP_LEVEL_KEYS =
  new Set([
    "project_id",
    "project_name",
    "is_archived",
    "is_starred",
    "is_pinned",
    "pinned_time",
    "gizmo_id",
  ]);

function jsonRecord(
  value: unknown,
): Readonly<Record<string, unknown>> | null {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  )
    ? value as Readonly<Record<string, unknown>>
    : null;
}

function withoutKeys(
  value: Readonly<Record<string, unknown>>,
  ignored: ReadonlySet<string>,
): Readonly<Record<string, unknown>> {
  const output: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    if (!ignored.has(key)) {
      output[key] = value[key];
    }
  }
  return output;
}

function normalizedProviderTopLevelExtras(
  value: unknown,
): unknown {
  if (value === null || value === undefined) {
    return {};
  }
  const record = jsonRecord(value);
  if (record === null) {
    return value;
  }
  return withoutKeys(
    record,
    VOLATILE_PROVIDER_TOP_LEVEL_KEYS,
  );
}

function monotonicOptionalNumber(
  accepted: unknown,
  candidate: unknown,
): boolean {
  if (accepted === null || accepted === undefined) {
    return (
      candidate === null ||
      candidate === undefined ||
      (
        typeof candidate === "number" &&
        Number.isFinite(candidate)
      )
    );
  }
  return (
    typeof accepted === "number" &&
    Number.isFinite(accepted) &&
    typeof candidate === "number" &&
    Number.isFinite(candidate) &&
    candidate >= accepted
  );
}

/**
 * Conversation-level source metadata contains a small set of provider facts
 * that legitimately evolve while canonical message/content evidence remains
 * unchanged. Those volatile facts must not turn a safe title/Project move
 * into a false downgrade, but all other source extras remain monotonic.
 */
function conversationSourceExtrasPreserved(
  accepted: unknown,
  candidate: unknown,
): boolean {
  if (accepted === null || accepted === undefined) {
    return candidate === null ||
      candidate === undefined ||
      jsonRecord(candidate) !== null;
  }

  const acceptedRecord = jsonRecord(accepted);
  const candidateRecord = jsonRecord(candidate);
  if (
    acceptedRecord === null ||
    candidateRecord === null
  ) {
    return false;
  }

  if (
    !monotonicOptionalNumber(
      acceptedRecord["updateTime"],
      candidateRecord["updateTime"],
    ) ||
    !monotonicOptionalNumber(
      acceptedRecord["mappingNodeCount"],
      candidateRecord["mappingNodeCount"],
    )
  ) {
    return false;
  }

  const acceptedStable = {
    ...withoutKeys(
      acceptedRecord,
      NON_COMPARABLE_CONVERSATION_SOURCE_KEYS,
    ),
    topLevelExtras:
      normalizedProviderTopLevelExtras(
        acceptedRecord["topLevelExtras"],
      ),
  };
  const candidateStable = {
    ...withoutKeys(
      candidateRecord,
      NON_COMPARABLE_CONVERSATION_SOURCE_KEYS,
    ),
    topLevelExtras:
      normalizedProviderTopLevelExtras(
        candidateRecord["topLevelExtras"],
      ),
  };

  return jsonMonotonicContains(
    acceptedStable,
    candidateStable,
  );
}

function blockFullPreserved(
  accepted: NormalizedContentBlock,
  candidate: NormalizedContentBlock,
): boolean {
  return (
    accepted.kind === candidate.kind &&
    jsonMonotonicContains(accepted, candidate)
  );
}

function blockKnownPreserved(
  accepted: NormalizedContentBlock,
  candidate: NormalizedContentBlock,
): boolean {
  if (accepted.kind === "unknown") {
    return true;
  }
  return blockFullPreserved(accepted, candidate);
}

function sequencePreserved<TAccepted, TCandidate>(
  accepted: readonly TAccepted[],
  candidate: readonly TCandidate[],
  matches: (
    acceptedValue: TAccepted,
    candidateValue: TCandidate,
  ) => boolean,
): boolean {
  let candidateIndex = 0;
  for (const acceptedValue of accepted) {
    let found = false;
    while (candidateIndex < candidate.length) {
      const candidateValue = candidate[candidateIndex];
      candidateIndex += 1;
      if (
        candidateValue !== undefined &&
        matches(acceptedValue, candidateValue)
      ) {
        found = true;
        break;
      }
    }
    if (!found) {
      return false;
    }
  }
  return true;
}

function messageFullPreserved(
  accepted: NormalizedMessage,
  candidate: NormalizedMessage,
): boolean {
  return (
    jsonMonotonicContains(
      accepted.role,
      candidate.role,
    ) &&
    jsonMonotonicContains(
      accepted.sourceExtras,
      candidate.sourceExtras,
    ) &&
    sequencePreserved(
      accepted.content,
      candidate.content,
      blockFullPreserved,
    )
  );
}

function messageKnownPreserved(
  accepted: NormalizedMessage,
  candidate: NormalizedMessage,
): boolean {
  const acceptedKnown = accepted.content.filter(
    (block) => block.kind !== "unknown",
  );
  return (
    jsonMonotonicContains(
      accepted.role,
      candidate.role,
    ) &&
    jsonMonotonicContains(
      accepted.sourceExtras,
      candidate.sourceExtras,
    ) &&
    sequencePreserved(
      acceptedKnown,
      candidate.content,
      blockKnownPreserved,
    )
  );
}

function nonMessageKnownPreserved(
  accepted: NormalizedNonMessageObject,
  candidate: NormalizedNonMessageObject,
): boolean {
  if (accepted.objectKind === "unknown") {
    return true;
  }
  return jsonMonotonicContains(accepted, candidate);
}

function messageMap(
  conversation: NormalizedConversation,
  label: string,
): ReadonlyMap<string, NormalizedMessage> {
  const map = new Map<string, NormalizedMessage>();
  for (const message of conversation.messages) {
    if (map.has(message.messageId)) {
      throw new CandidateComparisonError(
        "DUPLICATE_MESSAGE_ID",
        label +
          " normalized conversation contains duplicate messageId " +
          message.messageId,
      );
    }
    map.set(message.messageId, message);
  }
  return map;
}

function normalizedEvidence(
  accepted: NormalizedConversation,
  candidate: NormalizedConversation,
): {
  readonly fullPreserved: boolean;
  readonly knownPreserved: boolean;
  readonly acceptedMessageIds: readonly string[];
  readonly candidateMessageIds: readonly string[];
  readonly addedMessageIds: readonly string[];
  readonly missingAcceptedMessageIds: readonly string[];
  readonly changedAcceptedMessageIds: readonly string[];
} {
  const acceptedMap = messageMap(accepted, "accepted");
  const candidateMap = messageMap(candidate, "candidate");

  const acceptedMessageIds = Object.freeze(
    Array.from(acceptedMap.keys()),
  );
  const candidateMessageIds = Object.freeze(
    Array.from(candidateMap.keys()),
  );

  const missing: string[] = [];
  const changed: string[] = [];
  let allKnownPreserved = true;
  let allFullPreserved = true;

  for (const [
    messageId,
    acceptedMessage,
  ] of acceptedMap.entries()) {
    const candidateMessage =
      candidateMap.get(messageId);
    if (candidateMessage === undefined) {
      missing.push(messageId);
      allKnownPreserved = false;
      allFullPreserved = false;
      continue;
    }
    if (
      !messageKnownPreserved(
        acceptedMessage,
        candidateMessage,
      )
    ) {
      changed.push(messageId);
      allKnownPreserved = false;
      allFullPreserved = false;
      continue;
    }
    if (
      !messageFullPreserved(
        acceptedMessage,
        candidateMessage,
      )
    ) {
      allFullPreserved = false;
    }
  }

  const acceptedNonMessageKnown =
    accepted.nonMessageObjects.filter(
      (object) => object.objectKind !== "unknown",
    );
  const fullNonMessagePreserved =
    sequencePreserved(
      accepted.nonMessageObjects,
      candidate.nonMessageObjects,
      (left, right) =>
        jsonMonotonicContains(left, right),
    );
  const knownNonMessagePreserved =
    sequencePreserved(
      acceptedNonMessageKnown,
      candidate.nonMessageObjects,
      nonMessageKnownPreserved,
    );

  const fullSourceExtrasPreserved =
    conversationSourceExtrasPreserved(
      accepted.sourceExtras,
      candidate.sourceExtras,
    );

  const added = candidateMessageIds.filter(
    (messageId) => !acceptedMap.has(messageId),
  );

  return Object.freeze({
    fullPreserved:
      allFullPreserved &&
      fullNonMessagePreserved &&
      fullSourceExtrasPreserved,
    knownPreserved:
      allKnownPreserved &&
      knownNonMessagePreserved,
    acceptedMessageIds,
    candidateMessageIds,
    addedMessageIds: Object.freeze(added),
    missingAcceptedMessageIds:
      Object.freeze(missing),
    changedAcceptedMessageIds:
      Object.freeze(changed),
  });
}

function assetKey(
  reference: CanonicalIngestionAssetReference,
): string {
  return reference.providerId === null
    ? "pointer:" + reference.sourcePointer
    : "provider:" + reference.providerId;
}

function assetMap(
  references:
    readonly CanonicalIngestionAssetReference[],
  label: string,
): ReadonlyMap<
  string,
  CanonicalIngestionAssetReference
> {
  const map = new Map<
    string,
    CanonicalIngestionAssetReference
  >();
  for (const reference of references) {
    const key = assetKey(reference);
    if (map.has(key)) {
      throw new CandidateComparisonError(
        "DUPLICATE_ASSET_IDENTITY",
        label +
          " candidate contains duplicate logical asset key " +
          key,
      );
    }
    map.set(key, reference);
  }
  return map;
}

function assetConflict(
  accepted: CanonicalIngestionAssetReference,
  candidate: CanonicalIngestionAssetReference,
): boolean {
  if (
    accepted.providerId !== null &&
    candidate.providerId !== accepted.providerId
  ) {
    return true;
  }
  if (
    accepted.displayName !== null &&
    candidate.displayName !== null &&
    candidate.displayName !== accepted.displayName
  ) {
    return true;
  }
  if (
    accepted.mimeType !== null &&
    candidate.mimeType !== null &&
    candidate.mimeType !== accepted.mimeType
  ) {
    return true;
  }
  return false;
}

function assetEvidence(
  accepted:
    readonly CanonicalIngestionAssetReference[],
  candidate:
    readonly CanonicalIngestionAssetReference[],
): {
  readonly acceptedKeys: readonly string[];
  readonly candidateKeys: readonly string[];
  readonly addedKeys: readonly string[];
  readonly missingKeys: readonly string[];
  readonly conflictingKeys: readonly string[];
  readonly unresolvedAccepted: number;
  readonly unresolvedCandidate: number;
  readonly enrichmentPresent: boolean;
} {
  const acceptedMap = assetMap(
    accepted,
    "accepted",
  );
  const candidateMap = assetMap(
    candidate,
    "candidate",
  );
  const acceptedKeys = Array.from(
    acceptedMap.keys(),
  ).sort(compareCodeUnitStrings);
  const candidateKeys = Array.from(
    candidateMap.keys(),
  ).sort(compareCodeUnitStrings);

  const missing: string[] = [];
  const conflicting: string[] = [];
  let enrichmentPresent = false;

  for (const [key, acceptedRef] of acceptedMap) {
    const candidateRef = candidateMap.get(key);
    if (candidateRef === undefined) {
      missing.push(key);
      continue;
    }
    if (assetConflict(acceptedRef, candidateRef)) {
      conflicting.push(key);
    }
    if (
      acceptedRef.sourceEntryPath === null &&
      candidateRef.sourceEntryPath !== null
    ) {
      enrichmentPresent = true;
    }
    if (
      acceptedRef.sourceEntryPath !== null &&
      candidateRef.sourceEntryPath === null
    ) {
      missing.push(key);
    }
  }

  const added = candidateKeys.filter(
    (key) => !acceptedMap.has(key),
  );
  if (added.length > 0) {
    enrichmentPresent = true;
  }

  return Object.freeze({
    acceptedKeys: Object.freeze(acceptedKeys),
    candidateKeys: Object.freeze(candidateKeys),
    addedKeys: Object.freeze(added),
    missingKeys: Object.freeze(
      Array.from(new Set(missing)).sort(
        compareCodeUnitStrings,
      ),
    ),
    conflictingKeys: Object.freeze(
      conflicting.sort(
        compareCodeUnitStrings,
      ),
    ),
    unresolvedAccepted: accepted.filter(
      (reference) =>
        reference.sourceEntryPath === null,
    ).length,
    unresolvedCandidate: candidate.filter(
      (reference) =>
        reference.sourceEntryPath === null,
    ).length,
    enrichmentPresent,
  });
}

function contentCounts(
  candidate: CanonicalIngestionCandidate,
): CandidateStructuralCounts {
  let contentBlockCount = 0;
  let unknownContentBlockCount = 0;
  for (const message of candidate.normalized.messages) {
    contentBlockCount += message.content.length;
    unknownContentBlockCount +=
      message.content.filter(
        (block) => block.kind === "unknown",
      ).length;
  }
  const unknownNonMessageObjectCount =
    candidate.normalized.nonMessageObjects.filter(
      (object) => object.objectKind === "unknown",
    ).length;
  return Object.freeze({
    messageCount:
      candidate.normalized.messages.length,
    contentBlockCount,
    unknownContentBlockCount,
    nonMessageObjectCount:
      candidate.normalized.nonMessageObjects.length,
    unknownNonMessageObjectCount,
    assetReferenceCount:
      candidate.assetReferences.length,
    unresolvedAssetReferenceCount:
      candidate.assetReferences.filter(
        (reference) =>
          reference.sourceEntryPath === null,
      ).length,
  });
}

function completenessRank(
  state: SourceCompletenessState,
): number {
  switch (state) {
    case "UNKNOWN":
      return 0;
    case "PARTIAL":
      return 1;
    case "COMPLETE":
      return 2;
  }
}

function trustRank(
  trustClass: SourceTrustClass,
): number {
  switch (trustClass) {
    case "unknown":
      return 0;
    case "dom-fallback":
    case "manual-recovery":
      return 1;
    case "structured-partial":
      return 2;
    case "structured-complete":
      return 3;
  }
}

function sourceQualityDowngrade(
  accepted: AcceptedSourceComparisonState,
  candidate: SourceTrustAssessment,
): boolean {
  return (
    completenessRank(candidate.completenessState) <
      completenessRank(accepted.completenessState) ||
    trustRank(candidate.trustClass) <
      trustRank(accepted.trustClass)
  );
}

function sourceQualityImproved(
  accepted: AcceptedSourceComparisonState,
  candidate: SourceTrustAssessment,
): boolean {
  return (
    completenessRank(candidate.completenessState) >
      completenessRank(accepted.completenessState) ||
    trustRank(candidate.trustClass) >
      trustRank(accepted.trustClass)
  );
}

function discoveryIncomplete(
  discovery: CandidateDiscoveryEvidence | undefined,
): boolean {
  if (discovery === undefined) {
    return false;
  }
  return (
    discovery.inventoryComplete === false ||
    discovery.paginationComplete === false ||
    discovery.detailTerminationProven === false
  );
}

function timestampOrCursorHintPresent(
  discovery: CandidateDiscoveryEvidence | undefined,
): boolean {
  if (discovery === undefined) {
    return false;
  }
  return (
    discovery.acceptedObservedAt != null ||
    discovery.candidateObservedAt != null ||
    discovery.cursorOrTimestampHint != null
  );
}

function sourceFingerprintEquivalent(
  accepted: CanonicalIngestionCandidate,
  candidate: CanonicalIngestionCandidate,
  rawEquivalent: boolean,
): boolean {
  if (
    accepted.sourceFingerprint ===
    candidate.sourceFingerprint
  ) {
    return true;
  }
  return (
    rawEquivalent &&
    accepted.sourceFingerprint ===
      accepted.rawSha256 &&
    candidate.sourceFingerprint ===
      candidate.rawSha256
  );
}

const PRODUCT_STAMP_KEYS = new Set([
  "project_id",
  "project_name",
]);

/**
 * Structural raw equality. A product stamp (project id or name) that is
 * present on only one side is not a provider change: live Raw stores the
 * exact response, which does not include that stamp.
 */
function rawStructurallyEqual(
  accepted: unknown,
  candidate: unknown,
): boolean {
  if (jsonEquivalent(accepted, candidate)) {
    return true;
  }
  const left = jsonRecord(accepted);
  const right = jsonRecord(candidate);
  if (left === null || right === null) {
    return false;
  }
  const strip = new Set<string>();
  for (const key of PRODUCT_STAMP_KEYS) {
    const inLeft = Object.prototype.hasOwnProperty.call(
      left,
      key,
    );
    const inRight = Object.prototype.hasOwnProperty.call(
      right,
      key,
    );
    if (inLeft !== inRight) {
      strip.add(key);
    }
  }
  if (strip.size === 0) {
    return false;
  }
  return jsonEquivalent(
    withoutKeys(left, strip),
    withoutKeys(right, strip),
  );
}

const PERSISTED_BASELINE_EXTRA_KEYS = new Set([
  "outputBaseline",
  "rawIntegrity",
  "branchTree",
]);

const SCHEMA2_ENVELOPE_KEYS: ReadonlySet<string> = new Set(
  NORMALIZED_SCHEMA2_ENVELOPE_KEYS,
);

/**
 * Ingress (schema-1) view of a Normalized conversation. The schema-2
 * envelope and the baseline extras are deterministic derivations of Raw
 * bytes, messages and stored assets, which are compared independently.
 * Unknown keys are retained so they fail closed to "not identical".
 */
function ingressNormalizedProjection(
  value: CanonicalIngestionCandidate["normalized"],
): Readonly<Record<string, unknown>> {
  const top = withoutKeys(
    value as unknown as Readonly<Record<string, unknown>>,
    SCHEMA2_ENVELOPE_KEYS,
  );
  if (value.sourceExtras === null) {
    return top;
  }
  return {
    ...top,
    sourceExtras: withoutKeys(
      value.sourceExtras,
      PERSISTED_BASELINE_EXTRA_KEYS,
    ),
  };
}

function normalizedStructurallyEqual(
  accepted: CanonicalIngestionCandidate["normalized"],
  candidate: CanonicalIngestionCandidate["normalized"],
): boolean {
  return jsonEquivalent(
    ingressNormalizedProjection(accepted),
    ingressNormalizedProjection(candidate),
  );
}

function candidateFullyEquivalent(
  accepted: CanonicalIngestionCandidate,
  candidate: CanonicalIngestionCandidate,
  assets: ReturnType<typeof assetEvidence>,
): boolean {
  const rawEquivalent =
    rawStructurallyEqual(
      accepted.rawSource,
      candidate.rawSource,
    );
  const normalizedEquivalent =
    normalizedStructurallyEqual(
      accepted.normalized,
      candidate.normalized,
    );
  return (
    accepted.identity.id === candidate.identity.id &&
    rawEquivalent &&
    sourceFingerprintEquivalent(
      accepted,
      candidate,
      rawEquivalent,
    ) &&
    normalizedEquivalent &&
    accepted.displayTitle === candidate.displayTitle &&
    assets.addedKeys.length === 0 &&
    assets.missingKeys.length === 0 &&
    assets.conflictingKeys.length === 0
  );
}

function result(
  classification: CandidateComparisonClass,
  disposition: CandidateComparisonDisposition,
  evidence: CandidateComparisonEvidence,
  reasonCodes: readonly string[],
): CandidateComparisonResult {
  const safeForReplacement =
    classification === "strict-continuation" ||
    classification === "safe-enrichment" ||
    classification === "valid-repair";
  const ledgerKind =
    classification === "valid-repair"
      ? ("repair" as const)
      : safeForReplacement
        ? ("increment" as const)
        : null;
  return Object.freeze({
    schemaVersion:
      CANDIDATE_COMPARISON_SCHEMA_VERSION,
    classification,
    disposition,
    safeForReplacement,
    createsAcceptedRevision: safeForReplacement,
    ledgerKind,
    acceptedStatePreservedOnReject: true as const,
    remoteDeletionAllowed: false as const,
    reasonCodes: Object.freeze([...reasonCodes]),
    evidence,
  });
}

export function compareCanonicalCandidates(
  input: CompareCandidateInput,
): CandidateComparisonResult {
  const acceptedVerification =
    verifyCanonicalIngestionCandidate(input.accepted);
  if (!acceptedVerification.valid) {
    throw new CandidateComparisonError(
      "INVALID_ACCEPTED_EVIDENCE",
      "accepted candidate evidence failed canonical validation",
    );
  }

  const candidateVerification =
    verifyCanonicalIngestionCandidate(input.candidate);

  const normalized = normalizedEvidence(
    input.accepted.normalized,
    input.candidate.normalized,
  );
  const assets = assetEvidence(
    input.accepted.assetReferences,
    input.candidate.assetReferences,
  );
  const acceptedCounts = contentCounts(input.accepted);
  const candidateCounts = contentCounts(input.candidate);
  const qualityDowngrade = sourceQualityDowngrade(
    input.acceptedSource,
    input.candidateSource,
  );
  const qualityImproved = sourceQualityImproved(
    input.acceptedSource,
    input.candidateSource,
  );
  const incompleteDiscovery =
    discoveryIncomplete(input.discovery);
  const evidence: CandidateComparisonEvidence =
    Object.freeze({
      acceptedRawSha256:
        input.accepted.rawSha256,
      candidateRawSha256:
        input.candidate.rawSha256,
      acceptedNormalizedSha256:
        input.accepted.normalizedSha256,
      candidateNormalizedSha256:
        input.candidate.normalizedSha256,
      acceptedSourceFingerprint:
        input.accepted.sourceFingerprint,
      candidateSourceFingerprint:
        input.candidate.sourceFingerprint,
      acceptedCounts,
      candidateCounts,
      acceptedMessageIds:
        normalized.acceptedMessageIds,
      candidateMessageIds:
        normalized.candidateMessageIds,
      addedMessageIds: normalized.addedMessageIds,
      missingAcceptedMessageIds:
        normalized.missingAcceptedMessageIds,
      changedAcceptedMessageIds:
        normalized.changedAcceptedMessageIds,
      acceptedAssetKeys: assets.acceptedKeys,
      candidateAssetKeys: assets.candidateKeys,
      addedAssetKeys: assets.addedKeys,
      missingAcceptedAssetKeys: assets.missingKeys,
      conflictingAssetKeys:
        assets.conflictingKeys,
      fullAcceptedNormalizedEvidencePreserved:
        normalized.fullPreserved,
      knownAcceptedNormalizedEvidencePreserved:
        normalized.knownPreserved,
      rawSourceMonotonicExtension:
        jsonMonotonicContains(
          input.accepted.rawSource,
          input.candidate.rawSource,
        ),
      sourceQualityDowngrade: qualityDowngrade,
      sourceQualityImproved: qualityImproved,
      discoveryIncomplete: incompleteDiscovery,
      timestampOrCursorHintPresent:
        timestampOrCursorHintPresent(
          input.discovery,
        ),
      timestampOrCursorHintUsedAsSafetyProof:
        false as const,
      deterministicEvidenceOnly: true as const,
      llmJudgmentUsed: false as const,
    });

  if (
    input.accepted.identity.id !==
      input.candidate.identity.id
  ) {
    return result(
      "wrong-identity",
      "REJECT_PRESERVE_ACCEPTED",
      evidence,
      ["CANONICAL_IDENTITY_MISMATCH"],
    );
  }

  if (
    candidateFullyEquivalent(
      input.accepted,
      input.candidate,
      assets,
    )
  ) {
    return result(
      "identical",
      "SKIP_IDENTICAL",
      evidence,
      ["DETERMINISTIC_IDENTITY_HASH_FINGERPRINT_MATCH"],
    );
  }

  if (!candidateVerification.valid) {
    return result(
      "uncertain",
      "HOLD_UNCERTAIN",
      evidence,
      [
        "CANONICAL_CANDIDATE_VALIDATION_FAILED",
        ...candidateVerification.errorCodes,
      ],
    );
  }

  const missingAcceptedInformation =
    normalized.missingAcceptedMessageIds.length > 0 ||
    assets.missingKeys.length > 0 ||
    candidateCounts.messageCount <
      acceptedCounts.messageCount ||
    candidateCounts.contentBlockCount <
      acceptedCounts.contentBlockCount ||
    candidateCounts.nonMessageObjectCount <
      acceptedCounts.nonMessageObjectCount;

  if (
    missingAcceptedInformation ||
    qualityDowngrade
  ) {
    return result(
      "stale-truncated",
      "REJECT_PRESERVE_ACCEPTED",
      evidence,
      [
        ...(missingAcceptedInformation
          ? ["ACCEPTED_INFORMATION_MISSING"]
          : []),
        ...(qualityDowngrade
          ? ["SOURCE_QUALITY_DOWNGRADE"]
          : []),
      ],
    );
  }

  if (
    normalized.changedAcceptedMessageIds.length > 0 ||
    assets.conflictingKeys.length > 0
  ) {
    return result(
      "divergent",
      "REJECT_PRESERVE_ACCEPTED",
      evidence,
      [
        ...(normalized.changedAcceptedMessageIds.length > 0
          ? ["ACCEPTED_CONTENT_CHANGED"]
          : []),
        ...(assets.conflictingKeys.length > 0
          ? ["ACCEPTED_ASSET_METADATA_CONFLICT"]
          : []),
      ],
    );
  }

  if (
    incompleteDiscovery ||
    !input.candidateSource
      .eligibleForOrdinaryAcceptance
  ) {
    return result(
      "uncertain",
      "HOLD_UNCERTAIN",
      evidence,
      [
        ...(incompleteDiscovery
          ? ["SOURCE_DISCOVERY_INCOMPLETE"]
          : []),
        ...(!input.candidateSource
          .eligibleForOrdinaryAcceptance
          ? ["SOURCE_NOT_ACCEPTANCE_ELIGIBLE"]
          : []),
      ],
    );
  }

  const acceptedGapCount =
    acceptedCounts.unknownContentBlockCount +
    acceptedCounts.unknownNonMessageObjectCount +
    acceptedCounts.unresolvedAssetReferenceCount;
  const candidateGapCount =
    candidateCounts.unknownContentBlockCount +
    candidateCounts.unknownNonMessageObjectCount +
    candidateCounts.unresolvedAssetReferenceCount;
  const repairImprovement =
    qualityImproved ||
    candidateGapCount < acceptedGapCount ||
    assets.unresolvedCandidate <
      assets.unresolvedAccepted;

  if (
    normalized.knownPreserved &&
    repairImprovement &&
    (input.acceptedSource.completenessState !==
      "COMPLETE" ||
      acceptedGapCount > 0)
  ) {
    return result(
      "valid-repair",
      "PROCEED_REPAIR",
      evidence,
      ["KNOWN_ACCEPTED_EVIDENCE_PRESERVED", "DETERMINISTIC_REPAIR_IMPROVEMENT"],
    );
  }

  if (
    normalized.fullPreserved &&
    normalized.addedMessageIds.length > 0
  ) {
    return result(
      "strict-continuation",
      "PROCEED_INCREMENT",
      evidence,
      ["ALL_ACCEPTED_MESSAGES_PRESERVED", "NEW_MESSAGE_IDENTITIES_APPENDED"],
    );
  }

  const metadataOrAssetEnrichment =
    normalized.fullPreserved &&
    (
      assets.enrichmentPresent ||
      input.accepted.displayTitle !==
        input.candidate.displayTitle ||
      input.accepted.normalizedSha256 !==
        input.candidate.normalizedSha256 ||
      evidence.rawSourceMonotonicExtension
    );

  if (metadataOrAssetEnrichment) {
    return result(
      "safe-enrichment",
      "PROCEED_INCREMENT",
      evidence,
      ["ALL_ACCEPTED_NORMALIZED_EVIDENCE_PRESERVED", "DETERMINISTIC_ENRICHMENT_PRESENT"],
    );
  }

  return result(
    "uncertain",
    "HOLD_UNCERTAIN",
    evidence,
    [
      "NO_DETERMINISTIC_SAFE_REPLACEMENT_PROOF",
    ],
  );
}

export function remoteDisappearanceDecision(
  conversationId: string,
): RemoteDisappearanceDecision {
  if (conversationId.trim().length === 0) {
    throw new CandidateComparisonError(
      "UNSUPPORTED_EVIDENCE",
      "conversationId must be non-empty",
    );
  }
  return Object.freeze({
    classification: "remote-missing" as const,
    conversationId,
    preserveAcceptedLocalState: true as const,
    deleteAcceptedLocalState: false as const,
    createsAcceptedRevision: false as const,
    reasonCode:
      "REMOTE_DISAPPEARANCE_IS_NOT_DELETION" as const,
  });
}
