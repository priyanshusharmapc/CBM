export type CanonicalIdentityKind =
  | "project"
  | "conversation"
  | "project-source";

type CanonicalId<Brand extends string> = string & {
  readonly __canonicalIdBrand: Brand;
};

export type ProjectId = CanonicalId<"ProjectId">;
export type ConversationId = CanonicalId<"ConversationId">;
export type ProjectSourceId = CanonicalId<"ProjectSourceId">;

export interface ProjectIdentity {
  readonly kind: "project";
  readonly id: ProjectId;
}

export interface ConversationIdentity {
  readonly kind: "conversation";
  readonly id: ConversationId;
}

export interface ProjectSourceIdentity {
  readonly kind: "project-source";
  readonly id: ProjectSourceId;
}

export type CanonicalIdentity =
  | ProjectIdentity
  | ConversationIdentity
  | ProjectSourceIdentity;

/**
 * Producer information is audit/provenance only. It is deliberately separate
 * from canonical identity and must not create a stronger or weaker accepted
 * authority class after contract-conforming acceptance.
 */
export interface ProducerProvenance {
  readonly producerType: string;
  readonly producerId: string;
  readonly sourceRef?: string | null;
  readonly sourceFingerprint?: string | null;
}

/**
 * Browser-private values may help an operator resume or navigate but are never
 * inputs to canonical identity.
 */
export interface BrowserLocalHints {
  readonly cachedRelativePath?: string | null;
  readonly directoryHandleKey?: string | null;
  readonly localCacheKey?: string | null;
}

export interface CanonicalObjectObservation<
  Identity extends CanonicalIdentity = CanonicalIdentity,
> {
  readonly identity: Identity;
  readonly relativePath: string | null;
  readonly producer: ProducerProvenance;
  readonly browserLocalHints?: BrowserLocalHints | null;
}

export type IdentityBackedLocationDisposition =
  | "same-object-same-location"
  | "same-object-reorganized"
  | "different-object";

function canonicalId<Brand extends string>(
  value: string,
  label: string,
): CanonicalId<Brand> {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${label} must be a non-empty source/canonical ID`);
  }

  return value as CanonicalId<Brand>;
}

function nonEmptyAuditValue(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${label} must be non-empty`);
  }

  return value;
}

export function projectIdentity(sourceCanonicalId: string): ProjectIdentity {
  return Object.freeze({
    kind: "project",
    id: canonicalId<"ProjectId">(sourceCanonicalId, "project_id"),
  });
}

export function conversationIdentity(
  sourceCanonicalId: string,
): ConversationIdentity {
  return Object.freeze({
    kind: "conversation",
    id: canonicalId<"ConversationId">(sourceCanonicalId, "conversation_id"),
  });
}

export function projectSourceIdentity(
  sourceCanonicalId: string,
): ProjectSourceIdentity {
  return Object.freeze({
    kind: "project-source",
    id: canonicalId<"ProjectSourceId">(sourceCanonicalId, "source_id"),
  });
}

export function producerProvenance(
  producerType: string,
  producerId: string,
  options: {
    readonly sourceRef?: string | null;
    readonly sourceFingerprint?: string | null;
  } = {},
): ProducerProvenance {
  return Object.freeze({
    producerType: nonEmptyAuditValue(producerType, "producerType"),
    producerId: nonEmptyAuditValue(producerId, "producerId"),
    sourceRef: options.sourceRef ?? null,
    sourceFingerprint: options.sourceFingerprint ?? null,
  });
}

export function observeCanonicalObject<
  Identity extends CanonicalIdentity,
>(input: {
  readonly identity: Identity;
  readonly relativePath?: string | null;
  readonly producer: ProducerProvenance;
  readonly browserLocalHints?: BrowserLocalHints | null;
}): CanonicalObjectObservation<Identity> {
  return Object.freeze({
    identity: input.identity,
    relativePath: input.relativePath ?? null,
    producer: input.producer,
    browserLocalHints: input.browserLocalHints ?? null,
  });
}

export function sameCanonicalIdentity(
  left: CanonicalIdentity,
  right: CanonicalIdentity,
): boolean {
  return left.kind === right.kind && left.id === right.id;
}

/**
 * Canonical accepted authority is identity-backed. Filesystem path, producer,
 * and browser-private hints are intentionally excluded.
 *
 * The caller must still prove contract conformance and verification before an
 * observation becomes accepted state. This function does not perform
 * transaction acceptance.
 */
export function sameAcceptedAuthorityObject(
  left: CanonicalObjectObservation,
  right: CanonicalObjectObservation,
): boolean {
  return sameCanonicalIdentity(left.identity, right.identity);
}

export function acceptedAuthorityIdentity<
  Identity extends CanonicalIdentity,
>(
  observation: CanonicalObjectObservation<Identity>,
): Identity {
  return observation.identity;
}

export function classifyIdentityBackedLocation(
  previous: CanonicalObjectObservation,
  observed: CanonicalObjectObservation,
): IdentityBackedLocationDisposition {
  if (!sameCanonicalIdentity(previous.identity, observed.identity)) {
    return "different-object";
  }

  if (previous.relativePath !== observed.relativePath) {
    return "same-object-reorganized";
  }

  return "same-object-same-location";
}

/**
 * Dropping browser-private state cannot change canonical identity or accepted
 * authority. This helper exists to make that invariant explicit and testable.
 */
export function withoutBrowserLocalHints<
  Identity extends CanonicalIdentity,
>(
  observation: CanonicalObjectObservation<Identity>,
): CanonicalObjectObservation<Identity> {
  return Object.freeze({
    identity: observation.identity,
    relativePath: observation.relativePath,
    producer: observation.producer,
    browserLocalHints: null,
  });
}
