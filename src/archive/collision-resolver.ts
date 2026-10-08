import type { CanonicalIdentity } from "../domain/identity.js";
import { sameCanonicalIdentity } from "../domain/identity.js";
import {
  archivePathEquivalenceKey,
  assertArchiveRelativePathFits,
  pathHasCollisionSuffixHeadroom,
  type ArchivePathBudget,
  type PlannedCanonicalPathOwner,
} from "./path-planner.js";

export const COLLISION_DECISION_WINDOW_MS = 10_000 as const;
export const DEFAULT_COLLISION_CHOICE_COUNT = 3 as const;

export type CollisionPathDisposition =
  | "available"
  | "same-identity-update"
  | "true-collision";

export interface CollisionPathClassification {
  readonly disposition: CollisionPathDisposition;
  readonly requestedPath: string;
  readonly incomingIdentity: CanonicalIdentity;
  readonly occupyingIdentities: readonly CanonicalIdentity[];
}

export interface VersionedPathChoice {
  readonly versionNumber: number;
  readonly relativePath: string;
}

export interface CollisionDecisionWindow {
  readonly requestedPath: string;
  readonly incomingIdentity: CanonicalIdentity;
  readonly occupyingIdentities: readonly CanonicalIdentity[];
  readonly openedAtMs: number;
  readonly expiresAtMs: number;
  readonly decisionWindowMs: typeof COLLISION_DECISION_WINDOW_MS;
  readonly safeChoices: readonly VersionedPathChoice[];
}

export type CollisionDecisionSource = "manual" | "timeout";

export interface CollisionResolutionRecord {
  readonly requestedPath: string;
  readonly resultingPath: string;
  readonly versionNumber: number;
  readonly incomingIdentity: CanonicalIdentity;
  readonly occupyingIdentities: readonly CanonicalIdentity[];
  readonly decisionSource: CollisionDecisionSource;
  readonly openedAtMs: number;
  readonly expiresAtMs: number;
  readonly decidedAtMs: number;
  readonly decisionWindowMs: typeof COLLISION_DECISION_WINDOW_MS;
  readonly nonOverwriting: true;
  readonly persistenceRequired: true;
  readonly finalResultsRequired: true;
}

export interface CollisionResolutionSummary {
  readonly collisionCount: number;
  readonly manuallyResolvedCount: number;
  readonly automaticallyVersionedCount: number;
  readonly exactResultingPaths: readonly string[];
  readonly outcomes: readonly CollisionResolutionRecord[];
}

export class CollisionResolutionError extends Error {
  readonly code:
    | "INVALID_TIME"
    | "INVALID_VERSION"
    | "INVALID_CHOICE_LIMIT"
    | "NOT_TRUE_COLLISION"
    | "WINDOW_EXPIRED"
    | "WINDOW_OPEN"
    | "PATH_ALREADY_OCCUPIED"
    | "NO_SAFE_VERSION_PATH";

  constructor(code: CollisionResolutionError["code"], message: string) {
    super(message);
    this.name = "CollisionResolutionError";
    this.code = code;
  }
}

function identityKey(identity: CanonicalIdentity): string {
  return identity.kind + "\u0000" + identity.id;
}

function uniqueIdentities(
  identities: readonly CanonicalIdentity[],
): readonly CanonicalIdentity[] {
  const byKey = new Map<string, CanonicalIdentity>();
  for (const identity of identities) {
    byKey.set(identityKey(identity), identity);
  }
  return Object.freeze([...byKey.values()]);
}

function assertFiniteTime(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new CollisionResolutionError(
      "INVALID_TIME",
      label + " must be a finite non-negative millisecond value",
    );
  }
}

function assertPositiveVersion(versionNumber: number): void {
  if (!Number.isInteger(versionNumber) || versionNumber < 1) {
    throw new CollisionResolutionError(
      "INVALID_VERSION",
      "versionNumber must be a positive integer",
    );
  }
}

function versionSuffix(versionNumber: number): string {
  assertPositiveVersion(versionNumber);
  return " (Version " + versionNumber + ")";
}

function appendSuffixToLeaf(relativePath: string, suffix: string): string {
  const segments = relativePath.split("/");
  const leaf = segments.at(-1);
  if (!leaf) {
    throw new CollisionResolutionError(
      "NO_SAFE_VERSION_PATH",
      "requested path does not contain a versionable leaf segment",
    );
  }

  segments[segments.length - 1] = leaf + suffix;
  return segments.join("/");
}

export function classifyCollisionRequest(input: {
  readonly requestedPath: string;
  readonly incomingIdentity: CanonicalIdentity;
  readonly occupiedCanonicalPaths: readonly PlannedCanonicalPathOwner[];
}): CollisionPathClassification {
  const requestedKey =
    archivePathEquivalenceKey(input.requestedPath);
  const occupants = input.occupiedCanonicalPaths.filter(
    (owner) =>
      archivePathEquivalenceKey(owner.relativePath) ===
      requestedKey,
  );

  const unrelated = uniqueIdentities(
    occupants
      .filter(
        (owner) =>
          !sameCanonicalIdentity(owner.identity, input.incomingIdentity),
      )
      .map((owner) => owner.identity),
  );

  if (unrelated.length > 0) {
    return Object.freeze({
      disposition: "true-collision",
      requestedPath: input.requestedPath,
      incomingIdentity: input.incomingIdentity,
      occupyingIdentities: unrelated,
    });
  }

  const sameIdentityPresent = occupants.some((owner) =>
    sameCanonicalIdentity(owner.identity, input.incomingIdentity),
  );

  return Object.freeze({
    disposition: sameIdentityPresent
      ? "same-identity-update"
      : "available",
    requestedPath: input.requestedPath,
    incomingIdentity: input.incomingIdentity,
    occupyingIdentities: Object.freeze([]),
  });
}

export function versionedCollisionPath(
  requestedPath: string,
  versionNumber: number,
  budget: ArchivePathBudget,
): VersionedPathChoice {
  const suffix = versionSuffix(versionNumber);

  if (!pathHasCollisionSuffixHeadroom(requestedPath, suffix, budget)) {
    throw new CollisionResolutionError(
      "NO_SAFE_VERSION_PATH",
      "Version " +
        versionNumber +
        " does not fit the reserved collision suffix/path budget",
    );
  }

  const relativePath = appendSuffixToLeaf(requestedPath, suffix);
  assertArchiveRelativePathFits(relativePath, budget);

  return Object.freeze({
    versionNumber,
    relativePath,
  });
}

export function allocateNextSafeVersionPath(input: {
  readonly requestedPath: string;
  readonly occupiedPaths: readonly string[];
  readonly budget: ArchivePathBudget;
}): VersionedPathChoice {
  const occupied = new Set(
    input.occupiedPaths.map(archivePathEquivalenceKey),
  );
  const maxAttempts = occupied.size + 1;

  for (
    let versionNumber = 1;
    versionNumber <= maxAttempts;
    versionNumber += 1
  ) {
    let candidate: VersionedPathChoice;
    try {
      candidate = versionedCollisionPath(
        input.requestedPath,
        versionNumber,
        input.budget,
      );
    } catch (error) {
      if (
        error instanceof CollisionResolutionError &&
        error.code === "NO_SAFE_VERSION_PATH"
      ) {
        break;
      }
      throw error;
    }

    if (
      !occupied.has(
        archivePathEquivalenceKey(candidate.relativePath),
      )
    ) {
      return candidate;
    }
  }

  throw new CollisionResolutionError(
    "NO_SAFE_VERSION_PATH",
    "no non-overwriting Version N path fits the collision/path budget",
  );
}

export function listSafeVersionChoices(input: {
  readonly requestedPath: string;
  readonly occupiedPaths: readonly string[];
  readonly budget: ArchivePathBudget;
  readonly limit?: number;
}): readonly VersionedPathChoice[] {
  const limit = input.limit ?? DEFAULT_COLLISION_CHOICE_COUNT;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new CollisionResolutionError(
      "INVALID_CHOICE_LIMIT",
      "collision choice limit must be an integer between 1 and 20",
    );
  }

  const occupied = new Set(
    input.occupiedPaths.map(archivePathEquivalenceKey),
  );
  const choices: VersionedPathChoice[] = [];
  const maxAttempts = occupied.size + limit;

  for (
    let versionNumber = 1;
    versionNumber <= maxAttempts && choices.length < limit;
    versionNumber += 1
  ) {
    let candidate: VersionedPathChoice;
    try {
      candidate = versionedCollisionPath(
        input.requestedPath,
        versionNumber,
        input.budget,
      );
    } catch (error) {
      if (
        error instanceof CollisionResolutionError &&
        error.code === "NO_SAFE_VERSION_PATH"
      ) {
        break;
      }
      throw error;
    }

    if (
      !occupied.has(
        archivePathEquivalenceKey(candidate.relativePath),
      )
    ) {
      choices.push(candidate);
    }
  }

  if (choices.length === 0) {
    throw new CollisionResolutionError(
      "NO_SAFE_VERSION_PATH",
      "no safe Version N collision choice fits the path budget",
    );
  }

  return Object.freeze(choices);
}

export function openCollisionDecisionWindow(input: {
  readonly requestedPath: string;
  readonly incomingIdentity: CanonicalIdentity;
  readonly occupiedCanonicalPaths: readonly PlannedCanonicalPathOwner[];
  readonly occupiedPaths: readonly string[];
  readonly budget: ArchivePathBudget;
  readonly openedAtMs: number;
  readonly choiceLimit?: number;
}): CollisionDecisionWindow {
  assertFiniteTime(input.openedAtMs, "openedAtMs");

  const classification = classifyCollisionRequest({
    requestedPath: input.requestedPath,
    incomingIdentity: input.incomingIdentity,
    occupiedCanonicalPaths: input.occupiedCanonicalPaths,
  });

  if (classification.disposition !== "true-collision") {
    throw new CollisionResolutionError(
      "NOT_TRUE_COLLISION",
      "decision windows are opened only for unrelated true collisions",
    );
  }

  const safeChoices =
    input.choiceLimit === undefined
      ? listSafeVersionChoices({
          requestedPath: input.requestedPath,
          occupiedPaths: input.occupiedPaths,
          budget: input.budget,
        })
      : listSafeVersionChoices({
          requestedPath: input.requestedPath,
          occupiedPaths: input.occupiedPaths,
          budget: input.budget,
          limit: input.choiceLimit,
        });

  return Object.freeze({
    requestedPath: input.requestedPath,
    incomingIdentity: input.incomingIdentity,
    occupyingIdentities: classification.occupyingIdentities,
    openedAtMs: input.openedAtMs,
    expiresAtMs:
      input.openedAtMs + COLLISION_DECISION_WINDOW_MS,
    decisionWindowMs: COLLISION_DECISION_WINDOW_MS,
    safeChoices,
  });
}

export function collisionDecisionRemainingMs(
  window: CollisionDecisionWindow,
  nowMs: number,
): number {
  assertFiniteTime(nowMs, "nowMs");
  return Math.max(0, window.expiresAtMs - nowMs);
}

function resolutionRecord(
  window: CollisionDecisionWindow,
  choice: VersionedPathChoice,
  decisionSource: CollisionDecisionSource,
  decidedAtMs: number,
): CollisionResolutionRecord {
  return Object.freeze({
    requestedPath: window.requestedPath,
    resultingPath: choice.relativePath,
    versionNumber: choice.versionNumber,
    incomingIdentity: window.incomingIdentity,
    occupyingIdentities: window.occupyingIdentities,
    decisionSource,
    openedAtMs: window.openedAtMs,
    expiresAtMs: window.expiresAtMs,
    decidedAtMs,
    decisionWindowMs: COLLISION_DECISION_WINDOW_MS,
    nonOverwriting: true,
    persistenceRequired: true,
    finalResultsRequired: true,
  });
}

export function resolveCollisionManually(input: {
  readonly window: CollisionDecisionWindow;
  readonly versionNumber: number;
  readonly nowMs: number;
  readonly occupiedPaths: readonly string[];
  readonly budget: ArchivePathBudget;
}): CollisionResolutionRecord {
  assertFiniteTime(input.nowMs, "nowMs");
  assertPositiveVersion(input.versionNumber);

  if (input.nowMs < input.window.openedAtMs) {
    throw new CollisionResolutionError(
      "INVALID_TIME",
      "manual collision decision cannot occur before the window opens",
    );
  }

  if (input.nowMs >= input.window.expiresAtMs) {
    throw new CollisionResolutionError(
      "WINDOW_EXPIRED",
      "manual collision decision arrived after the ten-second window",
    );
  }

  const choice = versionedCollisionPath(
    input.window.requestedPath,
    input.versionNumber,
    input.budget,
  );

  if (
    new Set(
      input.occupiedPaths.map(archivePathEquivalenceKey),
    ).has(archivePathEquivalenceKey(choice.relativePath))
  ) {
    throw new CollisionResolutionError(
      "PATH_ALREADY_OCCUPIED",
      "manual Version N path is already occupied and cannot overwrite",
    );
  }

  return resolutionRecord(
    input.window,
    choice,
    "manual",
    input.nowMs,
  );
}

export function resolveCollisionAfterTimeout(input: {
  readonly window: CollisionDecisionWindow;
  readonly nowMs: number;
  readonly occupiedPaths: readonly string[];
  readonly budget: ArchivePathBudget;
}): CollisionResolutionRecord {
  assertFiniteTime(input.nowMs, "nowMs");

  if (input.nowMs < input.window.expiresAtMs) {
    throw new CollisionResolutionError(
      "WINDOW_OPEN",
      "automatic collision resolution cannot run before the ten-second window expires",
    );
  }

  const choice = allocateNextSafeVersionPath({
    requestedPath: input.window.requestedPath,
    occupiedPaths: input.occupiedPaths,
    budget: input.budget,
  });

  return resolutionRecord(
    input.window,
    choice,
    "timeout",
    input.nowMs,
  );
}

export function summarizeCollisionResolutions(
  records: readonly CollisionResolutionRecord[],
): CollisionResolutionSummary {
  const outcomes = Object.freeze([...records]);
  return Object.freeze({
    collisionCount: outcomes.length,
    manuallyResolvedCount: outcomes.filter(
      (record) => record.decisionSource === "manual",
    ).length,
    automaticallyVersionedCount: outcomes.filter(
      (record) => record.decisionSource === "timeout",
    ).length,
    exactResultingPaths: Object.freeze(
      outcomes.map((record) => record.resultingPath),
    ),
    outcomes,
  });
}
