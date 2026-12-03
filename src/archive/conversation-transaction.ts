import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import { assertSafeArchiveRelativePath } from "../filesystem/path-safety.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  prepareSafeReplaceRecoveryEvidence,
  promotePreparedReplacement,
  promoteStagedReplacement,
  recoverSafeReplace,
  safeReplacePaths,
  stageReplacement,
  type SafeReplacePaths,
} from "../filesystem/safe-replace.js";
import { stageCanonicalArchiveIndexBytes } from "../index/archive-index-file.js";
import {
  cleanupCommittedReplacementEvidence,
  retainPriorAcceptedRawRevision,
} from "./revision-retention.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../index/schema.js";
import {
  IncrementalSha256,
  sha256Bytes,
} from "../shared/sha256.js";
import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";

export const TRANSACTION_SCHEMA_VERSION = 1 as const;
export const TRANSACTION_ROOT = "_transactions" as const;

export const REQUIRED_TRANSACTION_ARTIFACT_ROLES = [
  "raw",
  "normalized",
  "standard-markdown",
  "standard-docx",
  "full-fidelity-markdown",
] as const;

/**
 * Output Set v2 retired Conversation - Full Fidelity.docx. Transactions
 * journalled by earlier builds may still carry that role, so recovery keeps
 * accepting it; new transactions never require or produce it.
 */
export const LEGACY_TRANSACTION_ARTIFACT_ROLES = [
  "full-fidelity-docx",
] as const;

export type RequiredTransactionArtifactRole =
  (typeof REQUIRED_TRANSACTION_ARTIFACT_ROLES)[number];

export type TransactionArtifactRole =
  | RequiredTransactionArtifactRole
  | "other";

export type ConversationTransactionState =
  | "PREPARED"
  | "STAGED"
  | "VERIFIED"
  | "INDEX_STAGED"
  | "PROMOTING"
  | "COMMITTED"
  | "ABORTED"
  | "RECOVERY_REQUIRED";

export interface ConversationTransactionArtifactPlan {
  readonly role: TransactionArtifactRole;
  readonly targetPath: string;
  readonly stagedPath: string;
  readonly previousPath: string;
  readonly candidateSha256: string;
  readonly expectedByteLength: number;
  readonly targetExistedAtPrepare: boolean;
}

export interface ConversationTransactionVerificationGate {
  readonly deterministicComparisonPassed: boolean;
  readonly normalizationPassed: boolean;
  readonly requiredOutputsGenerated: boolean;
  readonly independentVerificationPassed: boolean;
  readonly completenessPassed: boolean;
  readonly evidenceIds: readonly string[];
}

export interface ConversationTransactionManifest {
  readonly schemaVersion: typeof TRANSACTION_SCHEMA_VERSION;
  readonly commitId: string;
  readonly conversationId: string;
  readonly runId?: string;
  readonly state: ConversationTransactionState;
  readonly startedAt: string;
  readonly updatedAt: string;
  readonly baseRevision: number | null;
  readonly candidateRevision: number;
  /** When true, candidateRevision equals baseRevision and Raw bytes are unchanged. */
  readonly preservesAcceptedRevision?: boolean;
  readonly baseRawSha256: string | null;
  /** Optional relocation-aware source for the previously accepted Raw bytes. */
  readonly baseRawSourcePath?: string;
  readonly candidateRawSha256: string;
  readonly baseIndexSha256: string | null;
  readonly candidateIndexSha256: string;
  readonly indexExistedAtPrepare: boolean;
  readonly artifacts: readonly ConversationTransactionArtifactPlan[];
  /** Current accepted artifact paths that become obsolete only after COMMITTED. */
  readonly obsoleteAcceptedPaths?: readonly string[];
  readonly recoveryPreparedTargets: readonly string[];
  readonly promotedTargets: readonly string[];
  readonly indexRecoveryEvidencePrepared: boolean;
  readonly indexPromoted: boolean;
  readonly verification?: ConversationTransactionVerificationGate;
  readonly committedAt?: string;
  readonly recoveredAt?: string;
  readonly recoveryAction?: string;
}

export interface ConversationTransactionPreparation {
  readonly commitId: string;
  readonly conversationId: string;
  readonly runId?: string;
  readonly startedAt: string;
  readonly baseRevision: number | null;
  readonly candidateRevision: number;
  /** When true, candidateRevision equals baseRevision and Raw bytes are unchanged. */
  readonly preservesAcceptedRevision?: boolean;
  readonly baseRawSha256: string | null;
  readonly baseRawSourcePath?: string;
  readonly candidateRawSha256: string;
  readonly baseIndexSha256: string | null;
  readonly candidateIndexSha256: string;
  readonly artifacts: readonly {
    readonly role: TransactionArtifactRole;
    readonly targetPath: string;
    readonly candidateSha256: string;
    readonly expectedByteLength: number;
  }[];
  readonly obsoleteAcceptedPaths?: readonly string[];
}

export interface TransactionArtifactSource {
  readonly targetPath: string;
  readonly chunks:
    | Iterable<Uint8Array>
    | AsyncIterable<Uint8Array>;
}

export interface PromotionBaseObservation {
  readonly writerCoordinationValidated: boolean;
  readonly baseRevision: number | null;
  readonly baseRawSha256: string | null;
  readonly baseIndexSha256: string | null;
}

export interface ConversationTransactionPreparationGuard {
  observeAcceptedBase(
    input: ConversationTransactionPreparation,
  ): Promise<PromotionBaseObservation>;
}

export interface ConversationTransactionPromotionGuard {
  observeAcceptedBase(
    manifest: ConversationTransactionManifest,
  ): Promise<PromotionBaseObservation>;
  assertWriterLeaseHeld(): Promise<void>;
}

export interface ConversationTransactionPromotionResult {
  readonly manifest: ConversationTransactionManifest;
  readonly cleanupPendingPaths: readonly string[];
}

export class ConversationTransactionError extends Error {
  readonly code:
    | "INVALID_COMMIT_ID"
    | "INVALID_CONVERSATION_ID"
    | "INVALID_REVISION"
    | "INVALID_SHA256"
    | "INVALID_ARTIFACT_SET"
    | "TRANSACTION_ALREADY_EXISTS"
    | "TRANSACTION_NOT_FOUND"
    | "INVALID_STATE"
    | "STAGE_SIZE_MISMATCH"
    | "STAGE_HASH_MISMATCH"
    | "VERIFICATION_GATE_FAILED"
    | "WRITER_COORDINATION_REQUIRED"
    | "CONCURRENT_BASE_CHANGED"
    | "PROMOTION_FAILED"
    | "RECOVERY_FAILED"
    | "DURABLE_MANIFEST_CORRUPT";

  constructor(
    code: ConversationTransactionError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ConversationTransactionError";
    this.code = code;
  }
}

function assertCommitId(commitId: string): void {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(commitId)) {
    throw new ConversationTransactionError(
      "INVALID_COMMIT_ID",
      "commitId must match [A-Za-z0-9._-]{1,128}",
    );
  }
}

function assertConversationId(conversationId: string): void {
  if (conversationId.trim().length === 0) {
    throw new ConversationTransactionError(
      "INVALID_CONVERSATION_ID",
      "conversationId must be non-empty",
    );
  }
}

function assertSha256(
  value: string | null,
  label: string,
): void {
  if (value !== null && !/^[0-9a-f]{64}$/.test(value)) {
    throw new ConversationTransactionError(
      "INVALID_SHA256",
      `${label} must be null or lowercase SHA-256 hex`,
    );
  }
}

function assertRevisionPair(
  baseRevision: number | null,
  candidateRevision: number,
  preservesAcceptedRevision = false,
): void {
  if (
    baseRevision !== null &&
    (!Number.isSafeInteger(baseRevision) || baseRevision < 1)
  ) {
    throw new ConversationTransactionError(
      "INVALID_REVISION",
      "baseRevision must be null or a positive safe integer",
    );
  }
  if (preservesAcceptedRevision) {
    if (
      baseRevision === null ||
      !Number.isSafeInteger(candidateRevision) ||
      candidateRevision !== baseRevision
    ) {
      throw new ConversationTransactionError(
        "INVALID_REVISION",
        "in-place output refresh must keep the accepted revision number",
      );
    }
    return;
  }
  const expected = (baseRevision ?? 0) + 1;
  if (
    !Number.isSafeInteger(candidateRevision) ||
    candidateRevision !== expected
  ) {
    throw new ConversationTransactionError(
      "INVALID_REVISION",
      `candidateRevision must equal ${expected}`,
    );
  }
}

function transactionDirectory(commitId: string): string {
  assertCommitId(commitId);
  return `${TRANSACTION_ROOT}/${commitId}`;
}

export function transactionManifestPath(commitId: string): string {
  return `${transactionDirectory(commitId)}/transaction.json`;
}

export function transactionCommitEvidencePath(
  commitId: string,
): string {
  return `${transactionDirectory(commitId)}/commit-evidence.json`;
}

export function transactionArtifactStagePath(
  commitId: string,
  targetPath: string,
): string {
  return `${transactionDirectory(commitId)}/stage/${targetPath}`;
}

function artifactReplacePaths(
  artifact: ConversationTransactionArtifactPlan,
): SafeReplacePaths {
  return safeReplacePaths(artifact.targetPath, {
    stagedPath: artifact.stagedPath,
    previousPath: artifact.previousPath,
  });
}

async function readAllBytes(
  filesystem: ArchiveFileSystem,
  relativePath: string,
  maxBytes = 2 * 1024 * 1024,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of filesystem.readChunks(relativePath)) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new ConversationTransactionError(
        "DURABLE_MANIFEST_CORRUPT",
        "transaction control JSON exceeds bounded read limit",
      );
    }
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function removeIfExists(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<void> {
  if (await filesystem.fileExists(relativePath)) {
    await filesystem.removeFile(relativePath);
  }
}

function transactionCommitIdFromControlPath(
  relativePath: string,
): string | null {
  const prefix = `${TRANSACTION_ROOT}/`;
  const suffix = "/transaction.json";
  if (
    !relativePath.startsWith(prefix) ||
    !relativePath.endsWith(suffix)
  ) {
    return null;
  }
  const commitId = relativePath.slice(
    prefix.length,
    -suffix.length,
  );
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(commitId)) {
    return null;
  }
  return commitId;
}

type ControlCandidate =
  | { readonly status: "absent" }
  | { readonly status: "unreadable" }
  | { readonly status: "invalid-json" }
  | { readonly status: "schema-invalid" }
  | {
      readonly status: "manifest";
      readonly manifest: ConversationTransactionManifest;
    };

async function classifyControlCandidate(
  filesystem: ArchiveFileSystem,
  relativePath: string,
  commitId: string,
): Promise<ControlCandidate> {
  if (!(await filesystem.fileExists(relativePath))) {
    return { status: "absent" };
  }
  let bytes: Uint8Array;
  try {
    bytes = await readAllBytes(filesystem, relativePath);
  } catch (error) {
    if (error instanceof ConversationTransactionError) {
      return { status: "unreadable" };
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { status: "invalid-json" };
  }
  try {
    assertManifest(parsed, commitId);
  } catch (error) {
    if (
      error instanceof ConversationTransactionError &&
      error.code === "DURABLE_MANIFEST_CORRUPT"
    ) {
      return { status: "schema-invalid" };
    }
    throw error;
  }
  return {
    status: "manifest",
    manifest: parsed,
  };
}

function canonicalControlValue(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalControlValue(item)).join(",")}]`;
  }
  if (isJsonRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalControlValue(value[key])}`,
      )
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function manifestIdentityRecord(
  manifest: ConversationTransactionManifest,
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    ...manifest,
  };
  delete record.state;
  delete record.updatedAt;
  return record;
}

function sameManifestIdentity(
  left: ConversationTransactionManifest,
  right: ConversationTransactionManifest,
): boolean {
  return (
    canonicalControlValue(manifestIdentityRecord(left)) ===
    canonicalControlValue(manifestIdentityRecord(right))
  );
}

function changedControlFields(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
): ReadonlySet<string> {
  const left = previous as unknown as Record<string, unknown>;
  const right = target as unknown as Record<string, unknown>;
  const leftKeys = new Set(Object.keys(left));
  const rightKeys = new Set(Object.keys(right));
  const changed = new Set<string>();
  for (const key of new Set([...leftKeys, ...rightKeys])) {
    const leftPresent = leftKeys.has(key);
    const rightPresent = rightKeys.has(key);
    if (
      leftPresent !== rightPresent ||
      canonicalControlValue(left[key]) !==
        canonicalControlValue(right[key])
    ) {
      changed.add(key);
    }
  }
  return changed;
}

function semanticControlDiff(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
): ReadonlySet<string> {
  const diff = new Set(changedControlFields(previous, target));
  // updatedAt may accompany a writer edge. It is never ordered or used as a selector.
  diff.delete("updatedAt");
  return diff;
}

function diffIs(
  diff: ReadonlySet<string>,
  fields: readonly string[],
): boolean {
  return (
    diff.size === fields.length &&
    fields.every((field) => diff.has(field))
  );
}

function diffWithin(
  diff: ReadonlySet<string>,
  allowed: readonly string[],
  required: readonly string[],
): boolean {
  for (const field of diff) {
    if (!allowed.includes(field)) {
      return false;
    }
  }
  return required.every((field) => diff.has(field));
}

function appendedTarget(
  previous: readonly string[],
  target: readonly string[],
): string | undefined {
  if (target.length !== previous.length + 1) {
    return undefined;
  }
  for (let index = 0; index < previous.length; index += 1) {
    if (previous[index] !== target[index]) {
      return undefined;
    }
  }
  const added = target[previous.length];
  if (added === undefined || previous.includes(added)) {
    return undefined;
  }
  return added;
}

function promotionProgressIsClear(
  manifest: ConversationTransactionManifest,
): boolean {
  return (
    manifest.recoveryPreparedTargets.length === 0 &&
    manifest.promotedTargets.length === 0 &&
    manifest.indexRecoveryEvidencePrepared === false &&
    manifest.indexPromoted === false
  );
}

function recoveryProvenanceAbsent(
  manifest: ConversationTransactionManifest,
): boolean {
  return (
    manifest.recoveredAt === undefined &&
    manifest.recoveryAction === undefined
  );
}

function isPrePromotionState(
  state: ConversationTransactionState,
): boolean {
  return (
    state === "PREPARED" ||
    state === "STAGED" ||
    state === "VERIFIED" ||
    state === "INDEX_STAGED"
  );
}

function isOnePromotionProgressEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  if (diff.size !== 1) {
    return false;
  }
  if (diff.has("recoveryPreparedTargets")) {
    return (
      appendedTarget(
        previous.recoveryPreparedTargets,
        target.recoveryPreparedTargets,
      ) !== undefined
    );
  }
  if (diff.has("promotedTargets")) {
    const added = appendedTarget(
      previous.promotedTargets,
      target.promotedTargets,
    );
    return (
      added !== undefined &&
      previous.recoveryPreparedTargets.includes(added)
    );
  }
  if (diff.has("indexRecoveryEvidencePrepared")) {
    return (
      previous.indexRecoveryEvidencePrepared === false &&
      target.indexRecoveryEvidencePrepared === true
    );
  }
  if (diff.has("indexPromoted")) {
    return (
      previous.indexPromoted === false &&
      target.indexPromoted === true &&
      previous.indexRecoveryEvidencePrepared === true &&
      target.indexRecoveryEvidencePrepared === true
    );
  }
  return false;
}

function isClosedVerificationEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  return (
    previous.verification === undefined &&
    target.verification !== undefined &&
    verificationGatePasses(target.verification) &&
    diffIs(diff, ["state", "verification"])
  );
}

function isPromotingRecoveryRequiredEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  if (!recoveryProvenanceAbsent(previous)) {
    return false;
  }
  if (
    target.recoveryAction === "promotion-interrupted" &&
    target.recoveredAt === undefined &&
    diffIs(diff, ["state", "recoveryAction"])
  ) {
    return true;
  }
  return (
    target.recoveryAction ===
      "reconciling-interrupted-promotion" &&
    target.recoveredAt !== undefined &&
    diffIs(diff, [
      "state",
      "recoveredAt",
      "recoveryAction",
    ])
  );
}

function isPrePromotionAbortEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  return (
    recoveryProvenanceAbsent(previous) &&
    target.recoveredAt !== undefined &&
    (
      target.recoveryAction === "explicit-abort" ||
      target.recoveryAction === "discarded-uncommitted-stage"
    ) &&
    diffIs(diff, [
      "state",
      "recoveredAt",
      "recoveryAction",
    ])
  );
}

function isFinishedVerifiedPromotionEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  return (
    target.recoveryAction === "finished-verified-promotion" &&
    previous.committedAt === undefined &&
    target.committedAt !== undefined &&
    target.recoveredAt !== undefined &&
    diffWithin(
      diff,
      [
        "state",
        "committedAt",
        "recoveredAt",
        "recoveryAction",
      ],
      ["state", "committedAt"],
    )
  );
}

function isRestoredPriorAcceptedStateEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  return (
    target.recoveryAction === "restored-prior-accepted-state" &&
    previous.committedAt === undefined &&
    target.committedAt === undefined &&
    target.recoveredAt !== undefined &&
    diffWithin(
      diff,
      ["state", "recoveredAt", "recoveryAction"],
      ["state"],
    )
  );
}

function isRecoveryFailedEdge(
  target: ConversationTransactionManifest,
  diff: ReadonlySet<string>,
): boolean {
  return (
    target.recoveryAction === "recovery-failed" &&
    target.recoveredAt !== undefined &&
    diffWithin(
      diff,
      ["recoveredAt", "recoveryAction"],
      [],
    ) &&
    (
      diff.has("recoveredAt") ||
      diff.has("recoveryAction")
    )
  );
}

// Exact persistManifest field diffs only. State names are not ranked.
function isLegalManifestEdge(
  previous: ConversationTransactionManifest,
  target: ConversationTransactionManifest,
): boolean {
  const diff = semanticControlDiff(previous, target);
  if (diff.size === 0) {
    return false;
  }
  if (
    previous.state === "PREPARED" &&
    target.state === "STAGED"
  ) {
    return diffIs(diff, ["state"]);
  }
  if (
    previous.state === "STAGED" &&
    target.state === "VERIFIED"
  ) {
    return isClosedVerificationEdge(previous, target, diff);
  }
  if (
    previous.state === "VERIFIED" &&
    target.state === "INDEX_STAGED"
  ) {
    return diffIs(diff, ["state"]);
  }
  if (
    previous.state === "INDEX_STAGED" &&
    target.state === "PROMOTING"
  ) {
    return (
      diffIs(diff, ["state"]) &&
      promotionProgressIsClear(previous) &&
      promotionProgressIsClear(target)
    );
  }
  if (
    previous.state === "PROMOTING" &&
    target.state === "PROMOTING"
  ) {
    return isOnePromotionProgressEdge(previous, target, diff);
  }
  if (
    previous.state === "PROMOTING" &&
    target.state === "COMMITTED"
  ) {
    return (
      recoveryProvenanceAbsent(previous) &&
      recoveryProvenanceAbsent(target) &&
      previous.committedAt === undefined &&
      target.committedAt !== undefined &&
      diffIs(diff, ["state", "committedAt"])
    );
  }
  if (
    previous.state === "PROMOTING" &&
    target.state === "RECOVERY_REQUIRED"
  ) {
    return isPromotingRecoveryRequiredEdge(
      previous,
      target,
      diff,
    );
  }
  if (
    isPrePromotionState(previous.state) &&
    target.state === "ABORTED"
  ) {
    return isPrePromotionAbortEdge(previous, target, diff);
  }
  if (
    previous.state === "RECOVERY_REQUIRED" &&
    target.state === "COMMITTED"
  ) {
    return isFinishedVerifiedPromotionEdge(
      previous,
      target,
      diff,
    );
  }
  if (
    previous.state === "RECOVERY_REQUIRED" &&
    target.state === "ABORTED"
  ) {
    return isRestoredPriorAcceptedStateEdge(
      previous,
      target,
      diff,
    );
  }
  if (
    previous.state === "RECOVERY_REQUIRED" &&
    target.state === "RECOVERY_REQUIRED"
  ) {
    return isRecoveryFailedEdge(target, diff);
  }
  return false;
}

type ValidatedControlFinish =
  | "none"
  | "remove-previous"
  | "remove-next"
  | "remove-both-suffixes"
  | "reapply-next"
  | "restore-previous";

interface ValidatedManifestSelection {
  readonly manifest: ConversationTransactionManifest;
  readonly finish: ValidatedControlFinish;
}

async function selectValidatedLogicalManifest(
  filesystem: ArchiveFileSystem,
  commitId: string,
): Promise<ValidatedManifestSelection> {
  const relativePath = transactionManifestPath(commitId);
  const paths = safeReplacePaths(relativePath);
  const inspection = await inspectSafeReplace(filesystem, paths);
  if (!inspection.targetExists) {
    durableManifestCorrupt(
      "transaction directory is missing transaction.json: " +
        commitId,
    );
  }
  const [target, next, previous] = await Promise.all([
    classifyControlCandidate(
      filesystem,
      paths.targetPath,
      commitId,
    ),
    classifyControlCandidate(
      filesystem,
      paths.stagedPath,
      commitId,
    ),
    classifyControlCandidate(
      filesystem,
      paths.previousPath,
      commitId,
    ),
  ]);

  if (inspection.state === "stable-target") {
    if (target.status === "manifest") {
      return { manifest: target.manifest, finish: "none" };
    }
    durableManifestCorrupt(
      `transaction control JSON is invalid: ${relativePath}`,
    );
  }

  if (inspection.state === "ambiguous-residue") {
    if (
      target.status === "manifest" &&
      previous.status === "manifest" &&
      next.status === "absent" &&
      isLegalManifestEdge(
        previous.manifest,
        target.manifest,
      )
    ) {
      return {
        manifest: target.manifest,
        finish: "remove-previous",
      };
    }
    durableManifestCorrupt(
      `ambiguous safe-replace residue for ${relativePath}`,
    );
  }

  if (inspection.state === "staged-existing-target") {
    if (
      target.status !== "manifest" &&
      next.status === "manifest" &&
      previous.status === "absent"
    ) {
      return {
        manifest: next.manifest,
        finish: "reapply-next",
      };
    }
    if (
      target.status === "manifest" &&
      next.status === "manifest" &&
      previous.status === "absent" &&
      sameManifestIdentity(target.manifest, next.manifest)
    ) {
      return {
        manifest: target.manifest,
        finish: "remove-next",
      };
    }
    if (
      target.status === "manifest" &&
      next.status !== "manifest" &&
      previous.status === "absent"
    ) {
      return {
        manifest: target.manifest,
        finish: "remove-next",
      };
    }
    durableManifestCorrupt(
      `ambiguous safe-replace residue for ${relativePath}`,
    );
  }

  if (inspection.state === "recoverable-promotion") {
    if (
      target.status === "manifest" &&
      previous.status === "invalid-json"
    ) {
      // Partial .prev creation never made the target eligible for
      // overwrite. Keep that manifest and do not adopt .next.
      return {
        manifest: target.manifest,
        finish: "remove-both-suffixes",
      };
    }
    if (
      target.status === "manifest" &&
      (
        await filesystem.filesEqual(
          paths.targetPath,
          paths.stagedPath,
        ) ||
        await filesystem.filesEqual(
          paths.targetPath,
          paths.previousPath,
        )
      )
    ) {
      return {
        manifest: target.manifest,
        finish: "remove-both-suffixes",
      };
    }
    if (
      target.status === "invalid-json" &&
      previous.status === "manifest"
    ) {
      return {
        manifest: previous.manifest,
        finish: "restore-previous",
      };
    }
    durableManifestCorrupt(
      `transaction control safe-replace residue is ambiguous for ${relativePath}`,
    );
  }

  durableManifestCorrupt(
    `ambiguous safe-replace residue for ${relativePath}`,
  );
}

async function applyValidatedControlFinish(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
  finish: ValidatedControlFinish,
): Promise<void> {
  if (finish === "none") {
    return;
  }
  if (finish === "remove-previous") {
    await removeIfExists(filesystem, paths.previousPath);
    return;
  }
  if (finish === "remove-next") {
    await removeIfExists(filesystem, paths.stagedPath);
    return;
  }
  if (finish === "remove-both-suffixes") {
    await removeIfExists(filesystem, paths.stagedPath);
    await removeIfExists(filesystem, paths.previousPath);
    return;
  }
  if (finish === "reapply-next") {
    await recoverSafeReplace(
      filesystem,
      paths,
      "reapply-staged",
    );
    if (
      !(await filesystem.filesEqual(
        paths.targetPath,
        paths.stagedPath,
      ))
    ) {
      durableManifestCorrupt(
        "reapplied transaction manifest did not verify",
      );
    }
    await removeIfExists(filesystem, paths.stagedPath);
    return;
  }
  await recoverSafeReplace(
    filesystem,
    paths,
    "restore-previous",
  );
  if (
    !(await filesystem.filesEqual(
      paths.targetPath,
      paths.previousPath,
    ))
  ) {
    durableManifestCorrupt(
      "restored transaction manifest did not verify",
    );
  }
  await removeIfExists(filesystem, paths.stagedPath);
  await removeIfExists(filesystem, paths.previousPath);
}

async function reconcileDurableJsonResidue(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<void> {
  const commitId = transactionCommitIdFromControlPath(
    relativePath,
  );
  if (commitId === null) {
    await reconcileLegacyDurableJsonResidue(
      filesystem,
      relativePath,
    );
    return;
  }
  const paths = safeReplacePaths(relativePath);
  const inspection = await inspectSafeReplace(
    filesystem,
    paths,
  );
  if (!inspection.targetExists) {
    await reconcileLegacyDurableJsonResidue(
      filesystem,
      relativePath,
    );
    return;
  }
  const selection = await selectValidatedLogicalManifest(
    filesystem,
    commitId,
  );
  await applyValidatedControlFinish(
    filesystem,
    paths,
    selection.finish,
  );
}

async function reconcileLegacyDurableJsonResidue(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<void> {
  const paths = safeReplacePaths(relativePath);
  const inspection = await inspectSafeReplace(filesystem, paths);

  switch (inspection.state) {
    case "empty":
    case "stable-target":
      return;
    case "staged-new-target":
      await recoverSafeReplace(filesystem, paths, "reapply-staged");
      await cleanupSafeReplaceEvidence(filesystem, paths, {
        removeStaged: true,
        removePrevious: true,
      });
      return;
    case "staged-existing-target":
      await removeIfExists(filesystem, paths.stagedPath);
      return;
    case "recoverable-promotion": {
      if (
        await filesystem.filesEqual(
          paths.targetPath,
          paths.stagedPath,
        )
      ) {
        await cleanupSafeReplaceEvidence(filesystem, paths, {
          removeStaged: true,
          removePrevious: true,
        });
        return;
      }

      if (
        await filesystem.filesEqual(
          paths.targetPath,
          paths.previousPath,
        )
      ) {
        await cleanupSafeReplaceEvidence(filesystem, paths, {
          removeStaged: true,
          removePrevious: true,
        });
        return;
      }

      const jsonIsValid = async (
        path: string,
      ): Promise<boolean> => {
        try {
          JSON.parse(
            new TextDecoder().decode(
              await readAllBytes(filesystem, path),
            ),
          );
          return true;
        } catch {
          return false;
        }
      };
      const [targetValid, previousValid] =
        await Promise.all([
          jsonIsValid(paths.targetPath),
          jsonIsValid(paths.previousPath),
        ]);

      if (targetValid && !previousValid) {
        // Crash while preparing .prev: target was never eligible for
        // destructive overwrite and remains the accepted control file.
        await cleanupSafeReplaceEvidence(filesystem, paths, {
          removeStaged: true,
          removePrevious: true,
        });
        return;
      }

      if (!targetValid && previousValid) {
        await recoverSafeReplace(
          filesystem,
          paths,
          "restore-previous",
        );
        await cleanupSafeReplaceEvidence(filesystem, paths, {
          removeStaged: true,
          removePrevious: true,
        });
        return;
      }

      throw new ConversationTransactionError(
        "DURABLE_MANIFEST_CORRUPT",
        `transaction control safe-replace residue is ambiguous for ${relativePath}`,
      );
    }
    case "previous-only-recovery":
      await recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      );
      await cleanupSafeReplaceEvidence(filesystem, paths, {
        removeStaged: false,
        removePrevious: true,
      });
      return;
    case "ambiguous-residue":
      throw new ConversationTransactionError(
        "DURABLE_MANIFEST_CORRUPT",
        `ambiguous safe-replace residue for ${relativePath}`,
      );
  }
}

async function writeDurableJson(
  filesystem: ArchiveFileSystem,
  relativePath: string,
  value: unknown,
): Promise<void> {
  const parts = relativePath.split("/");
  await filesystem.ensureDirectory(parts.slice(0, -1).join("/"));
  await reconcileDurableJsonResidue(filesystem, relativePath);

  const bytes = new TextEncoder().encode(
    `${JSON.stringify(value, null, 2)}\n`,
  );
  const paths = safeReplacePaths(relativePath);
  await stageReplacement(filesystem, paths, [bytes]);
  await promoteStagedReplacement(filesystem, paths);
  await cleanupSafeReplaceEvidence(filesystem, paths, {
    removeStaged: true,
    removePrevious: true,
  });
}

async function readDurableJson<T>(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<T> {
  await reconcileDurableJsonResidue(filesystem, relativePath);
  if (!(await filesystem.fileExists(relativePath))) {
    throw new ConversationTransactionError(
      "TRANSACTION_NOT_FOUND",
      `transaction control file does not exist: ${relativePath}`,
    );
  }

  const text = new TextDecoder().decode(
    await readAllBytes(filesystem, relativePath),
  );
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ConversationTransactionError(
      "DURABLE_MANIFEST_CORRUPT",
      `transaction control JSON is invalid: ${relativePath}`,
    );
  }
}

const TRANSACTION_STATES =
  new Set<string>([
    "PREPARED",
    "STAGED",
    "VERIFIED",
    "INDEX_STAGED",
    "PROMOTING",
    "COMMITTED",
    "ABORTED",
    "RECOVERY_REQUIRED",
  ]);

const TRANSACTION_ARTIFACT_ROLES =
  new Set<string>([
    ...REQUIRED_TRANSACTION_ARTIFACT_ROLES,
    ...LEGACY_TRANSACTION_ARTIFACT_ROLES,
    "other",
  ]);

function durableManifestCorrupt(
  detail: string,
): never {
  throw new ConversationTransactionError(
    "DURABLE_MANIFEST_CORRUPT",
    detail,
  );
}

function isJsonRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0
  );
}

function isSha256OrNull(
  value: unknown,
): value is string | null {
  return (
    value === null ||
    (
      typeof value === "string" &&
      /^[0-9a-f]{64}$/.test(value)
    )
  );
}

function isTimestamp(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

function validateManifestTargetList(
  value: unknown,
  label: string,
  allowedTargets: ReadonlySet<string>,
): readonly string[] {
  if (!Array.isArray(value)) {
    durableManifestCorrupt(
      label + " must be an array",
    );
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (
      !isNonEmptyString(item) ||
      !allowedTargets.has(item) ||
      seen.has(item)
    ) {
      durableManifestCorrupt(
        label +
          " must contain unique planned artifact targets only",
      );
    }
    seen.add(item);
    result.push(item);
  }
  return result;
}

function validateManifestVerification(
  value: unknown,
): ConversationTransactionVerificationGate {
  if (!isJsonRecord(value)) {
    durableManifestCorrupt(
      "transaction verification gate is malformed",
    );
  }
  for (const key of [
    "deterministicComparisonPassed",
    "normalizationPassed",
    "requiredOutputsGenerated",
    "independentVerificationPassed",
    "completenessPassed",
  ] as const) {
    if (typeof value[key] !== "boolean") {
      durableManifestCorrupt(
        "transaction verification gate boolean fields are malformed",
      );
    }
  }
  if (
    !Array.isArray(value.evidenceIds) ||
    value.evidenceIds.length === 0 ||
    value.evidenceIds.some(
      (item) =>
        !isNonEmptyString(item),
    )
  ) {
    durableManifestCorrupt(
      "transaction verification evidenceIds are malformed",
    );
  }
  const gate =
    value as unknown as ConversationTransactionVerificationGate;
  if (!verificationGatePasses(gate)) {
    durableManifestCorrupt(
      "persisted transaction verification gate is not closed",
    );
  }
  return gate;
}

function assertManifest(
  manifest: unknown,
  commitId: string,
): asserts manifest is ConversationTransactionManifest {
  if (!isJsonRecord(manifest)) {
    durableManifestCorrupt(
      "transaction manifest must be a JSON object",
    );
  }
  if (
    manifest.schemaVersion !==
      TRANSACTION_SCHEMA_VERSION ||
    manifest.commitId !== commitId
  ) {
    durableManifestCorrupt(
      "transaction manifest identity/version mismatch",
    );
  }
  if (
    !isNonEmptyString(
      manifest.conversationId,
    ) ||
    (
      manifest.runId !== undefined &&
      !isNonEmptyString(manifest.runId)
    )
  ) {
    durableManifestCorrupt(
      "transaction manifest conversation/run identity is malformed",
    );
  }
  if (
    typeof manifest.state !== "string" ||
    !TRANSACTION_STATES.has(
      manifest.state,
    )
  ) {
    durableManifestCorrupt(
      "transaction manifest state is invalid",
    );
  }
  if (
    !isTimestamp(manifest.startedAt) ||
    !isTimestamp(manifest.updatedAt)
  ) {
    durableManifestCorrupt(
      "transaction manifest timestamps are invalid",
    );
  }

  const baseRevision =
    manifest.baseRevision;
  const candidateRevision =
    manifest.candidateRevision;
  if (
    !(
      baseRevision === null ||
      (
        typeof baseRevision === "number" &&
        Number.isSafeInteger(
          baseRevision,
        ) &&
        baseRevision >= 1
      )
    ) ||
    typeof candidateRevision !==
      "number" ||
    !Number.isSafeInteger(
      candidateRevision,
    ) ||
    (
      manifest.preservesAcceptedRevision === true
        ? baseRevision === null ||
          candidateRevision !== baseRevision ||
          manifest.baseRawSha256 !==
            manifest.candidateRawSha256
        : manifest.preservesAcceptedRevision !== undefined &&
            manifest.preservesAcceptedRevision !== false
          ? true
          : candidateRevision !==
            (baseRevision ?? 0) + 1
    )
  ) {
    durableManifestCorrupt(
      "transaction revision lineage is invalid",
    );
  }
  if (
    !isSha256OrNull(
      manifest.baseRawSha256,
    ) ||
    typeof manifest.candidateRawSha256 !==
      "string" ||
    !/^[0-9a-f]{64}$/.test(
      manifest.candidateRawSha256,
    ) ||
    !isSha256OrNull(
      manifest.baseIndexSha256,
    ) ||
    typeof manifest.candidateIndexSha256 !==
      "string" ||
    !/^[0-9a-f]{64}$/.test(
      manifest.candidateIndexSha256,
    )
  ) {
    durableManifestCorrupt(
      "transaction manifest SHA-256 fields are invalid",
    );
  }
  if (
    baseRevision === null
      ? manifest.baseRawSha256 !== null
      : manifest.baseRawSha256 === null
  ) {
    durableManifestCorrupt(
      "transaction base revision/Raw hash lineage is inconsistent",
    );
  }
  if (manifest.baseRawSourcePath !== undefined) {
    if (
      baseRevision === null ||
      !isNonEmptyString(manifest.baseRawSourcePath) ||
      !manifest.baseRawSourcePath.endsWith("/Raw Conversation.json") ||
      !(
        manifest.baseRawSourcePath.startsWith("General/") ||
        manifest.baseRawSourcePath.startsWith("Projects/")
      )
    ) {
      durableManifestCorrupt(
        "transaction base Raw source path is malformed",
      );
    }
    try {
      assertSafeArchiveRelativePath(manifest.baseRawSourcePath);
    } catch {
      durableManifestCorrupt(
        "transaction base Raw source path is unsafe",
      );
    }
  }
  if (
    typeof manifest.indexExistedAtPrepare !==
      "boolean" ||
    typeof manifest.indexRecoveryEvidencePrepared !==
      "boolean" ||
    typeof manifest.indexPromoted !==
      "boolean"
  ) {
    durableManifestCorrupt(
      "transaction index state flags are malformed",
    );
  }

  if (!Array.isArray(manifest.artifacts)) {
    durableManifestCorrupt(
      "transaction artifacts must be an array",
    );
  }
  const requiredRoles =
    new Set<RequiredTransactionArtifactRole>();
  const targetPaths =
    new Set<string>();
  let rawCandidateSha256:
    string | null = null;

  for (
    let index = 0;
    index < manifest.artifacts.length;
    index += 1
  ) {
    const artifact =
      manifest.artifacts[index];
    if (!isJsonRecord(artifact)) {
      durableManifestCorrupt(
        "transaction artifact plan is malformed",
      );
    }
    if (
      typeof artifact.role !== "string" ||
      !TRANSACTION_ARTIFACT_ROLES.has(
        artifact.role,
      ) ||
      !isNonEmptyString(
        artifact.targetPath,
      ) ||
      !isNonEmptyString(
        artifact.stagedPath,
      ) ||
      !isNonEmptyString(
        artifact.previousPath,
      ) ||
      typeof artifact.candidateSha256 !==
        "string" ||
      !/^[0-9a-f]{64}$/.test(
        artifact.candidateSha256,
      ) ||
      typeof artifact.expectedByteLength !==
        "number" ||
      !Number.isSafeInteger(
        artifact.expectedByteLength,
      ) ||
      artifact.expectedByteLength < 0 ||
      typeof artifact.targetExistedAtPrepare !==
        "boolean"
    ) {
      durableManifestCorrupt(
        "transaction artifact fields are malformed",
      );
    }

    if (
      targetPaths.has(
        artifact.targetPath,
      )
    ) {
      durableManifestCorrupt(
        "transaction artifact targets must be unique",
      );
    }
    targetPaths.add(
      artifact.targetPath,
    );

    let expectedPaths:
      SafeReplacePaths;
    try {
      expectedPaths =
        safeReplacePaths(
          artifact.targetPath,
          {
            stagedPath:
              transactionArtifactStagePath(
                commitId,
                artifact.targetPath,
              ),
            previousPath:
              artifact.targetPath +
              ".prev",
          },
        );
    } catch {
      durableManifestCorrupt(
        "transaction artifact paths are unsafe",
      );
    }
    if (
      artifact.stagedPath !==
        expectedPaths.stagedPath ||
      artifact.previousPath !==
        expectedPaths.previousPath
    ) {
      durableManifestCorrupt(
        "transaction artifact recovery paths do not match the planned target",
      );
    }

    if (
      REQUIRED_TRANSACTION_ARTIFACT_ROLES.includes(
        artifact.role as
          RequiredTransactionArtifactRole,
      )
    ) {
      const role =
        artifact.role as
          RequiredTransactionArtifactRole;
      if (requiredRoles.has(role)) {
        durableManifestCorrupt(
          "transaction required artifact roles must be unique",
        );
      }
      requiredRoles.add(role);
    }
    if (artifact.role === "raw") {
      rawCandidateSha256 =
        artifact.candidateSha256;
    }
  }

  for (
    const role of
      REQUIRED_TRANSACTION_ARTIFACT_ROLES
  ) {
    if (!requiredRoles.has(role)) {
      durableManifestCorrupt(
        "transaction manifest is missing required artifact role " +
          role,
      );
    }
  }
  if (
    rawCandidateSha256 !==
    manifest.candidateRawSha256
  ) {
    durableManifestCorrupt(
      "transaction Raw artifact hash does not match candidateRawSha256",
    );
  }

  if (
    manifest.obsoleteAcceptedPaths !== undefined
  ) {
    if (!Array.isArray(manifest.obsoleteAcceptedPaths)) {
      durableManifestCorrupt(
        "transaction obsoleteAcceptedPaths must be an array",
      );
    }
    const seenObsolete = new Set<string>();
    for (const path of manifest.obsoleteAcceptedPaths) {
      if (
        !isNonEmptyString(path) ||
        !(
          path.startsWith("General/") ||
          path.startsWith("Projects/")
        ) ||
        targetPaths.has(path) ||
        path === CANONICAL_ARCHIVE_INDEX_PATH ||
        seenObsolete.has(path)
      ) {
        durableManifestCorrupt(
          "transaction obsolete accepted paths are malformed or overlap promoted targets",
        );
      }
      try {
        assertSafeArchiveRelativePath(path);
      } catch {
        durableManifestCorrupt(
          "transaction obsolete accepted path is unsafe",
        );
      }
      seenObsolete.add(path);
    }
  }

  const recoveryPreparedTargets =
    validateManifestTargetList(
      manifest.recoveryPreparedTargets,
      "recoveryPreparedTargets",
      targetPaths,
    );
  const promotedTargets =
    validateManifestTargetList(
      manifest.promotedTargets,
      "promotedTargets",
      targetPaths,
    );
  const recoveryPreparedSet =
    new Set(
      recoveryPreparedTargets,
    );
  if (
    promotedTargets.some(
      (target) =>
        !recoveryPreparedSet.has(target),
    )
  ) {
    durableManifestCorrupt(
      "promotedTargets must be backed by persisted recovery evidence",
    );
  }
  if (
    manifest.indexPromoted &&
    !manifest.indexRecoveryEvidencePrepared
  ) {
    durableManifestCorrupt(
      "index promotion requires persisted recovery evidence",
    );
  }

  const state =
    manifest.state as
      ConversationTransactionState;
  const prePromotionState =
    state === "PREPARED" ||
    state === "STAGED" ||
    state === "VERIFIED" ||
    state === "INDEX_STAGED";
  if (
    prePromotionState &&
    (
      recoveryPreparedTargets.length >
        0 ||
      promotedTargets.length > 0 ||
      manifest.indexRecoveryEvidencePrepared ||
      manifest.indexPromoted
    )
  ) {
    durableManifestCorrupt(
      "pre-promotion transaction contains impossible promotion progress markers",
    );
  }

  const verification =
    manifest.verification;
  if (verification !== undefined) {
    validateManifestVerification(
      verification,
    );
  }
  const verificationRequired =
    state === "VERIFIED" ||
    state === "INDEX_STAGED" ||
    state === "PROMOTING" ||
    state === "RECOVERY_REQUIRED" ||
    state === "COMMITTED";
  if (
    verificationRequired &&
    verification === undefined
  ) {
    durableManifestCorrupt(
      "transaction state requires a closed verification gate",
    );
  }
  if (
    (
      state === "PREPARED" ||
      state === "STAGED"
    ) &&
    verification !== undefined
  ) {
    durableManifestCorrupt(
      "pre-verification transaction cannot contain a verification gate",
    );
  }

  if (
    manifest.committedAt !== undefined &&
    !isTimestamp(
      manifest.committedAt,
    )
  ) {
    durableManifestCorrupt(
      "transaction committedAt is invalid",
    );
  }
  if (
    state === "COMMITTED"
      ? manifest.committedAt ===
        undefined
      : manifest.committedAt !==
        undefined
  ) {
    durableManifestCorrupt(
      "transaction committedAt does not match terminal state",
    );
  }
  if (
    manifest.recoveredAt !== undefined &&
    !isTimestamp(
      manifest.recoveredAt,
    )
  ) {
    durableManifestCorrupt(
      "transaction recoveredAt is invalid",
    );
  }
  if (
    manifest.recoveryAction !==
      undefined &&
    !isNonEmptyString(
      manifest.recoveryAction,
    )
  ) {
    durableManifestCorrupt(
      "transaction recoveryAction is invalid",
    );
  }

  if (state === "ABORTED") {
    if (
      manifest.recoveredAt ===
        undefined ||
      manifest.recoveryAction ===
        undefined
    ) {
      durableManifestCorrupt(
        "ABORTED transaction requires recovery provenance",
      );
    }
  } else if (
    state === "RECOVERY_REQUIRED"
  ) {
    if (
      manifest.recoveryAction ===
      undefined
    ) {
      durableManifestCorrupt(
        "RECOVERY_REQUIRED transaction requires recoveryAction",
      );
    }
  } else if (
    state === "COMMITTED"
  ) {
    const hasRecoveredAt =
      manifest.recoveredAt !==
      undefined;
    const hasRecoveryAction =
      manifest.recoveryAction !==
      undefined;
    if (
      hasRecoveredAt !==
      hasRecoveryAction
    ) {
      durableManifestCorrupt(
        "recovered COMMITTED transaction requires paired recovery provenance",
      );
    }
  } else if (
    manifest.recoveredAt !== undefined ||
    manifest.recoveryAction !==
      undefined
  ) {
    durableManifestCorrupt(
      "non-recovery transaction state contains recovery provenance",
    );
  }
}

async function persistManifest(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<void> {
  assertManifest(
    manifest,
    manifest.commitId,
  );
  await writeDurableJson(
    filesystem,
    transactionManifestPath(manifest.commitId),
    manifest,
  );
}

export async function readConversationTransactionManifest(
  filesystem: ArchiveFileSystem,
  commitId: string,
): Promise<ConversationTransactionManifest> {
  assertCommitId(commitId);
  const manifest =
    await readDurableJson<unknown>(
      filesystem,
      transactionManifestPath(commitId),
    );
  assertManifest(manifest, commitId);
  return manifest;
}

export interface ConversationTransactionRecoveryHealth {
  readonly ready: boolean;
  readonly transactionCount: number;
  readonly pendingCommitIds: readonly string[];
  readonly cleanupCommitIds: readonly string[];
}

async function committedCleanupPending(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<boolean> {
  for (const path of manifest.obsoleteAcceptedPaths ?? []) {
    if (await filesystem.fileExists(path)) {
      return true;
    }
  }
  for (const artifact of manifest.artifacts) {
    if (
      await filesystem.fileExists(
        artifact.stagedPath,
      ) ||
      await filesystem.fileExists(
        artifact.previousPath,
      )
    ) {
      return true;
    }
  }
  const indexPaths =
    safeReplacePaths(
      CANONICAL_ARCHIVE_INDEX_PATH,
    );
  return (
    await filesystem.fileExists(
      indexPaths.stagedPath,
    ) ||
    await filesystem.fileExists(
      indexPaths.previousPath,
    )
  );
}

export async function inspectConversationTransactionRecoveryHealth(
  filesystem: ArchiveFileSystem,
): Promise<ConversationTransactionRecoveryHealth> {
  if (
    !(await filesystem.directoryExists(
      TRANSACTION_ROOT,
    ))
  ) {
    return Object.freeze({
      ready: true,
      transactionCount: 0,
      pendingCommitIds:
        Object.freeze([]),
      cleanupCommitIds:
        Object.freeze([]),
    });
  }

  const entries =
    await filesystem.listDirectory(
      TRANSACTION_ROOT,
    );
  const commitIds =
    entries
      .filter(
        (entry) =>
          entry.kind === "directory",
      )
      .map((entry) => entry.name)
      .sort((left, right) =>
        left < right
          ? -1
          : left > right
            ? 1
            : 0,
      );
  const pending: string[] = [];
  const cleanup: string[] = [];

  for (const commitId of commitIds) {
    assertCommitId(commitId);
    if (
      !(await filesystem.fileExists(
        transactionManifestPath(
          commitId,
        ),
      ))
    ) {
      throw new ConversationTransactionError(
        "DURABLE_MANIFEST_CORRUPT",
        "transaction directory is missing transaction.json: " +
          commitId,
      );
    }
    const manifest = (
      await selectValidatedLogicalManifest(
        filesystem,
        commitId,
      )
    ).manifest;
    if (
      manifest.state !== "COMMITTED" &&
      manifest.state !== "ABORTED"
    ) {
      pending.push(commitId);
      continue;
    }
    if (
      manifest.state === "COMMITTED" &&
      await committedCleanupPending(
        filesystem,
        manifest,
      )
    ) {
      cleanup.push(commitId);
    }
  }

  return Object.freeze({
    ready:
      pending.length === 0 &&
      cleanup.length === 0,
    transactionCount:
      commitIds.length,
    pendingCommitIds:
      Object.freeze(pending),
    cleanupCommitIds:
      Object.freeze(cleanup),
  });
}

export async function reconcileConversationTransactionRecovery(
  filesystem: ArchiveFileSystem,
  now: string,
): Promise<ConversationTransactionRecoveryHealth> {
  const before =
    await inspectConversationTransactionRecoveryHealth(
      filesystem,
    );
  const targets =
    Array.from(
      new Set([
        ...before.pendingCommitIds,
        ...before.cleanupCommitIds,
      ]),
    );

  for (const commitId of targets) {
    await recoverConversationTransaction(
      filesystem,
      commitId,
      now,
    );
  }

  const after =
    await inspectConversationTransactionRecoveryHealth(
      filesystem,
    );
  if (!after.ready) {
    throw new ConversationTransactionError(
      "RECOVERY_FAILED",
      "conversation transaction recovery did not converge to a stable local state",
    );
  }
  return after;
}

function assertState(
  manifest: ConversationTransactionManifest,
  expected: ConversationTransactionState,
): void {
  if (manifest.state !== expected) {
    throw new ConversationTransactionError(
      "INVALID_STATE",
      `transaction ${manifest.commitId} is ${manifest.state}; expected ${expected}`,
    );
  }
}

function verificationGatePasses(
  gate: ConversationTransactionVerificationGate,
): boolean {
  return (
    gate.deterministicComparisonPassed &&
    gate.normalizationPassed &&
    gate.requiredOutputsGenerated &&
    gate.independentVerificationPassed &&
    gate.completenessPassed &&
    gate.evidenceIds.length > 0
  );
}

function freezeGate(
  gate: ConversationTransactionVerificationGate,
): ConversationTransactionVerificationGate {
  return Object.freeze({
    ...gate,
    evidenceIds: Object.freeze([...gate.evidenceIds]),
  });
}

function manifestWith(
  manifest: ConversationTransactionManifest,
  update: Partial<ConversationTransactionManifest>,
): ConversationTransactionManifest {
  return Object.freeze({
    ...manifest,
    ...update,
  });
}

export async function prepareConversationTransaction(
  filesystem: ArchiveFileSystem,
  input: ConversationTransactionPreparation,
  guard: ConversationTransactionPreparationGuard,
): Promise<ConversationTransactionManifest> {
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "transaction.prepare-started",
    message:
      "Conversation transaction preparation started.",
    data: Object.freeze({
      commitId:
        input.commitId,
      conversationId:
        input.conversationId,
      runId:
        input.runId ?? null,
      baseRevision:
        input.baseRevision,
      candidateRevision:
        input.candidateRevision,
      artifactCount:
        input.artifacts.length,
    }),
  });
  assertCommitId(input.commitId);
  assertConversationId(input.conversationId);
  assertRevisionPair(
    input.baseRevision,
    input.candidateRevision,
    input.preservesAcceptedRevision === true,
  );
  assertSha256(input.baseRawSha256, "baseRawSha256");
  assertSha256(input.candidateRawSha256, "candidateRawSha256");
  if (
    input.preservesAcceptedRevision === true &&
    input.candidateRawSha256 !== input.baseRawSha256
  ) {
    throw new ConversationTransactionError(
      "INVALID_ARTIFACT_SET",
      "in-place output refresh cannot change the accepted Raw hash",
    );
  }
  assertSha256(input.baseIndexSha256, "baseIndexSha256");
  assertSha256(input.candidateIndexSha256, "candidateIndexSha256");
  if (input.baseRawSourcePath !== undefined) {
    if (input.baseRevision === null) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        "initial transaction cannot declare a base Raw source path",
      );
    }
    try {
      assertSafeArchiveRelativePath(input.baseRawSourcePath);
    } catch {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        "base Raw source path is unsafe",
      );
    }
    if (
      !input.baseRawSourcePath.endsWith("/Raw Conversation.json") ||
      !(
        input.baseRawSourcePath.startsWith("General/") ||
        input.baseRawSourcePath.startsWith("Projects/")
      )
    ) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        "base Raw source path must be a canonical conversation Raw path",
      );
    }
  }

  const requiredRoles = new Set<RequiredTransactionArtifactRole>();
  const targetPaths = new Set<string>();
  let rawCandidateSha256: string | undefined;

  for (const artifact of input.artifacts) {
    assertSha256(artifact.candidateSha256, "artifact candidateSha256");
    if (
      !Number.isSafeInteger(artifact.expectedByteLength) ||
      artifact.expectedByteLength < 0
    ) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        "artifact expectedByteLength must be a non-negative safe integer",
      );
    }
    if (targetPaths.has(artifact.targetPath)) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        `duplicate transaction target: ${artifact.targetPath}`,
      );
    }
    targetPaths.add(artifact.targetPath);
    safeReplacePaths(artifact.targetPath);

    if (
      REQUIRED_TRANSACTION_ARTIFACT_ROLES.includes(
        artifact.role as RequiredTransactionArtifactRole,
      )
    ) {
      const role = artifact.role as RequiredTransactionArtifactRole;
      if (requiredRoles.has(role)) {
        throw new ConversationTransactionError(
          "INVALID_ARTIFACT_SET",
          `duplicate required artifact role: ${role}`,
        );
      }
      requiredRoles.add(role);
    }
    if (artifact.role === "raw") {
      rawCandidateSha256 = artifact.candidateSha256;
    }
  }

  const obsoleteAcceptedPaths = Object.freeze([
    ...(input.obsoleteAcceptedPaths ?? []),
  ]);
  const obsoleteKeys = new Set<string>();
  for (const path of obsoleteAcceptedPaths) {
    try {
      assertSafeArchiveRelativePath(path);
    } catch {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        "obsolete accepted artifact path is unsafe",
      );
    }
    if (
      !(
        path.startsWith("General/") ||
        path.startsWith("Projects/")
      ) ||
      targetPaths.has(path) ||
      path === CANONICAL_ARCHIVE_INDEX_PATH ||
      obsoleteKeys.has(path)
    ) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        "obsolete accepted paths must be unique old conversation artifacts and cannot overlap transaction targets",
      );
    }
    obsoleteKeys.add(path);
  }

  for (const role of REQUIRED_TRANSACTION_ARTIFACT_ROLES) {
    if (!requiredRoles.has(role)) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        `missing required artifact role: ${role}`,
      );
    }
  }
  if (rawCandidateSha256 !== input.candidateRawSha256) {
    throw new ConversationTransactionError(
      "INVALID_ARTIFACT_SET",
      "raw artifact SHA-256 must match candidateRawSha256",
    );
  }

  const observation = await guard.observeAcceptedBase(input);
  if (!observation.writerCoordinationValidated) {
    throw new ConversationTransactionError(
      "WRITER_COORDINATION_REQUIRED",
      "writer coordination must be positively validated before transaction preparation",
    );
  }
  if (
    observation.baseRevision !== input.baseRevision ||
    observation.baseRawSha256 !== input.baseRawSha256 ||
    observation.baseIndexSha256 !== input.baseIndexSha256
  ) {
    throw new ConversationTransactionError(
      "CONCURRENT_BASE_CHANGED",
      "accepted revision/Raw/Index base differs from the requested transaction base at preparation",
    );
  }

  await filesystem.ensureDirectory(transactionDirectory(input.commitId));
  await reconcileDurableJsonResidue(
    filesystem,
    transactionManifestPath(input.commitId),
  );
  if (
    await filesystem.fileExists(
      transactionManifestPath(input.commitId),
    )
  ) {
    throw new ConversationTransactionError(
      "TRANSACTION_ALREADY_EXISTS",
      `transaction already exists: ${input.commitId}`,
    );
  }

  const artifacts: ConversationTransactionArtifactPlan[] = [];
  for (const artifact of input.artifacts) {
    const stagedPath = transactionArtifactStagePath(
      input.commitId,
      artifact.targetPath,
    );
    const replacePaths = safeReplacePaths(artifact.targetPath, {
      stagedPath,
      previousPath: `${artifact.targetPath}.prev`,
    });
    artifacts.push(
      Object.freeze({
        ...artifact,
        stagedPath: replacePaths.stagedPath,
        previousPath: replacePaths.previousPath,
        targetExistedAtPrepare:
          await filesystem.fileExists(artifact.targetPath),
      }),
    );
  }

  const manifest: ConversationTransactionManifest = Object.freeze({
    schemaVersion: TRANSACTION_SCHEMA_VERSION,
    commitId: input.commitId,
    conversationId: input.conversationId,
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    state: "PREPARED",
    startedAt: input.startedAt,
    updatedAt: input.startedAt,
    baseRevision: input.baseRevision,
    candidateRevision: input.candidateRevision,
    ...(input.preservesAcceptedRevision === true
      ? { preservesAcceptedRevision: true as const }
      : {}),
    baseRawSha256: input.baseRawSha256,
    ...(input.baseRawSourcePath === undefined
      ? {}
      : { baseRawSourcePath: input.baseRawSourcePath }),
    candidateRawSha256: input.candidateRawSha256,
    baseIndexSha256: input.baseIndexSha256,
    candidateIndexSha256: input.candidateIndexSha256,
    indexExistedAtPrepare:
      await filesystem.fileExists(CANONICAL_ARCHIVE_INDEX_PATH),
    artifacts: Object.freeze(artifacts),
    ...(obsoleteAcceptedPaths.length === 0
      ? {}
      : { obsoleteAcceptedPaths }),
    recoveryPreparedTargets: Object.freeze([]),
    promotedTargets: Object.freeze([]),
    indexRecoveryEvidencePrepared: false,
    indexPromoted: false,
  });

  await persistManifest(filesystem, manifest);
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "transaction.prepared",
    message:
      "Conversation transaction manifest prepared durably.",
    data: Object.freeze({
      commitId:
        manifest.commitId,
      conversationId:
        manifest.conversationId,
      artifactCount:
        manifest.artifacts.length,
      state:
        manifest.state,
    }),
  });
  return manifest;
}

async function* countedChunks(
  source: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  counter: { total: number },
  hasher: IncrementalSha256,
): AsyncIterable<Uint8Array> {
  for await (const chunk of source) {
    if (!(chunk instanceof Uint8Array)) {
      throw new TypeError("transaction artifact chunks must be Uint8Array");
    }
    counter.total += chunk.byteLength;
    hasher.update(chunk);
    yield chunk;
  }
}

export async function stageConversationTransactionArtifacts(
  filesystem: ArchiveFileSystem,
  commitId: string,
  sources: readonly TransactionArtifactSource[],
  now: string,
): Promise<ConversationTransactionManifest> {
  const manifest = await readConversationTransactionManifest(
    filesystem,
    commitId,
  );
  assertState(manifest, "PREPARED");
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "transaction.artifact-staging-started",
    message:
      "Conversation transaction artifact staging started.",
    data: Object.freeze({
      commitId,
      conversationId:
        manifest.conversationId,
      artifactCount:
        manifest.artifacts.length,
    }),
  });

  const byTarget = new Map(
    sources.map((source) => [source.targetPath, source] as const),
  );
  if (
    byTarget.size !== sources.length ||
    byTarget.size !== manifest.artifacts.length
  ) {
    throw new ConversationTransactionError(
      "INVALID_ARTIFACT_SET",
      "staged source set must exactly match planned transaction targets",
    );
  }

  for (const artifact of manifest.artifacts) {
    const source = byTarget.get(artifact.targetPath);
    if (source === undefined) {
      throw new ConversationTransactionError(
        "INVALID_ARTIFACT_SET",
        `missing staged source for ${artifact.targetPath}`,
      );
    }
    const counter = { total: 0 };
    const hasher = new IncrementalSha256();
    await stageReplacement(
      filesystem,
      artifactReplacePaths(artifact),
      countedChunks(source.chunks, counter, hasher),
    );
    recordOperationalActivity({
      category: "filesystem",
      eventType:
        "transaction.artifact-staged",
      message:
        "Conversation transaction artifact staged.",
      data: Object.freeze({
        commitId,
        conversationId:
          manifest.conversationId,
        role:
          artifact.role,
        expectedByteLength:
          artifact.expectedByteLength,
        stagedByteLength:
          counter.total,
        candidateSha256:
          artifact.candidateSha256,
      }),
    });
    if (counter.total !== artifact.expectedByteLength) {
      await removeIfExists(filesystem, artifact.stagedPath);
      throw new ConversationTransactionError(
        "STAGE_SIZE_MISMATCH",
        `staged byte length mismatch for ${artifact.targetPath}`,
      );
    }
    const stagedSha256 = hasher.digestHex();
    if (stagedSha256 !== artifact.candidateSha256) {
      await removeIfExists(filesystem, artifact.stagedPath);
      throw new ConversationTransactionError(
        "STAGE_HASH_MISMATCH",
        `staged SHA-256 mismatch for ${artifact.targetPath}`,
      );
    }
  }

  const next = manifestWith(manifest, {
    state: "STAGED",
    updatedAt: now,
  });
  await persistManifest(filesystem, next);
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "transaction.artifact-staging-complete",
    message:
      "Conversation transaction artifact staging completed.",
    data: Object.freeze({
      commitId,
      conversationId:
        manifest.conversationId,
      state:
        next.state,
    }),
  });
  return next;
}

export async function markConversationTransactionVerified(
  filesystem: ArchiveFileSystem,
  commitId: string,
  gate: ConversationTransactionVerificationGate,
  now: string,
): Promise<ConversationTransactionManifest> {
  const manifest = await readConversationTransactionManifest(
    filesystem,
    commitId,
  );
  assertState(manifest, "STAGED");

  if (!verificationGatePasses(gate)) {
    throw new ConversationTransactionError(
      "VERIFICATION_GATE_FAILED",
      "transaction cannot advance until every deterministic/normalization/output/verification/completeness gate passes with evidence",
    );
  }

  for (const artifact of manifest.artifacts) {
    if (!(await filesystem.fileExists(artifact.stagedPath))) {
      throw new ConversationTransactionError(
        "VERIFICATION_GATE_FAILED",
        `staged artifact disappeared before verification closure: ${artifact.stagedPath}`,
      );
    }
  }

  const next = manifestWith(manifest, {
    state: "VERIFIED",
    updatedAt: now,
    verification: freezeGate(gate),
  });
  await persistManifest(filesystem, next);
  recordOperationalActivity({
    category: "verification",
    eventType:
      "transaction.verification-gate-closed",
    message:
      "Conversation transaction verification gate closed.",
    data: Object.freeze({
      commitId,
      conversationId:
        manifest.conversationId,
      state:
        next.state,
      evidenceCount:
        gate.evidenceIds.length,
      deterministicComparisonPassed:
        gate.deterministicComparisonPassed,
      normalizationPassed:
        gate.normalizationPassed,
      requiredOutputsGenerated:
        gate.requiredOutputsGenerated,
      independentVerificationPassed:
        gate.independentVerificationPassed,
      completenessPassed:
        gate.completenessPassed,
    }),
  });
  return next;
}

export async function stageConversationTransactionIndex(
  filesystem: ArchiveFileSystem,
  commitId: string,
  databaseBytes: Uint8Array,
  now: string,
): Promise<ConversationTransactionManifest> {
  const manifest = await readConversationTransactionManifest(
    filesystem,
    commitId,
  );
  assertState(manifest, "VERIFIED");
  if (databaseBytes.byteLength === 0) {
    throw new ConversationTransactionError(
      "VERIFICATION_GATE_FAILED",
      "candidate Archive Index image must be non-empty",
    );
  }
  if (
    sha256Bytes(databaseBytes) !==
    manifest.candidateIndexSha256
  ) {
    throw new ConversationTransactionError(
      "STAGE_HASH_MISMATCH",
      "candidate Archive Index SHA-256 does not match the prepared manifest",
    );
  }

  await stageCanonicalArchiveIndexBytes(filesystem, databaseBytes);
  const next = manifestWith(manifest, {
    state: "INDEX_STAGED",
    updatedAt: now,
  });
  await persistManifest(filesystem, next);
  recordOperationalActivity({
    category: "catalog",
    eventType:
      "transaction.index-staged",
    message:
      "Candidate Archive Index image staged for transaction promotion.",
    data: Object.freeze({
      commitId,
      conversationId:
        manifest.conversationId,
      state:
        next.state,
      byteSize:
        databaseBytes.byteLength,
    }),
  });
  return next;
}

function basesMatch(
  manifest: ConversationTransactionManifest,
  observation: PromotionBaseObservation,
): boolean {
  return (
    observation.baseRevision === manifest.baseRevision &&
    observation.baseRawSha256 === manifest.baseRawSha256 &&
    observation.baseIndexSha256 === manifest.baseIndexSha256
  );
}

async function writeCommitEvidence(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
  committedAt: string,
): Promise<void> {
  await writeDurableJson(
    filesystem,
    transactionCommitEvidencePath(manifest.commitId),
    {
      schemaVersion: 1,
      commitId: manifest.commitId,
      conversationId: manifest.conversationId,
      candidateRevision: manifest.candidateRevision,
      candidateRawSha256: manifest.candidateRawSha256,
      candidateIndexSha256: manifest.candidateIndexSha256,
      artifactTargets: manifest.artifacts.map(
        (artifact) => artifact.targetPath,
      ),
      verificationEvidenceIds:
        manifest.verification?.evidenceIds ?? [],
      committedAt,
    },
  );
}

/**
 * BUG-R9-16: after the staged files are cleaned up, the now-empty
 * `stage/` directory tree of the transaction is removed (deepest first,
 * empty directories only), so committed transactions do not leave empty
 * folder trees behind.
 */
async function removeEmptyStageDirectories(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<void> {
  if (filesystem.removeEmptyDirectory === undefined) {
    return;
  }
  const stageRoot = `${transactionDirectory(manifest.commitId)}/stage`;
  const directories = new Set<string>([stageRoot]);
  for (const artifact of manifest.artifacts) {
    if (!artifact.stagedPath.startsWith(`${stageRoot}/`)) {
      continue;
    }
    let directory = artifact.stagedPath.slice(0, artifact.stagedPath.lastIndexOf("/"));
    while (directory.length > stageRoot.length) {
      directories.add(directory);
      directory = directory.slice(0, directory.lastIndexOf("/"));
    }
  }
  const ordered = [...directories].sort(
    (left, right) => right.split("/").length - left.split("/").length || right.localeCompare(left),
  );
  for (const directory of ordered) {
    try {
      await filesystem.removeEmptyDirectory(directory);
    } catch {
      // Best effort: a leftover empty directory is cosmetic.
    }
  }
}

async function cleanupCommittedStages(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<readonly string[]> {
  const pending: string[] = [];

  for (const artifact of manifest.artifacts) {
    try {
      await cleanupSafeReplaceEvidence(
        filesystem,
        artifactReplacePaths(artifact),
        { removeStaged: true, removePrevious: false },
      );
    } catch {
      pending.push(artifact.stagedPath);
    }
  }

  const indexPaths = safeReplacePaths(CANONICAL_ARCHIVE_INDEX_PATH);
  try {
    await cleanupSafeReplaceEvidence(filesystem, indexPaths, {
      removeStaged: true,
      removePrevious: false,
    });
  } catch {
    pending.push(indexPaths.stagedPath);
  }

  if (pending.length === 0) {
    await removeEmptyStageDirectories(filesystem, manifest);
  }
  return Object.freeze(pending);
}

async function cleanupCommittedObsoleteAcceptedPaths(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<readonly string[]> {
  const pending: string[] = [];
  for (const path of manifest.obsoleteAcceptedPaths ?? []) {
    try {
      await filesystem.removeFile(path);
    } catch {
      pending.push(path);
    }
  }
  return Object.freeze(pending);
}

export async function promoteConversationTransaction(
  filesystem: ArchiveFileSystem,
  commitId: string,
  guard: ConversationTransactionPromotionGuard,
  now: string,
): Promise<ConversationTransactionPromotionResult> {
  const manifest = await readConversationTransactionManifest(
    filesystem,
    commitId,
  );
  assertState(manifest, "INDEX_STAGED");
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "transaction.promotion-started",
    message:
      "Conversation transaction promotion started.",
    data: Object.freeze({
      commitId,
      conversationId:
        manifest.conversationId,
      artifactCount:
        manifest.artifacts.length,
      baseRevision:
        manifest.baseRevision,
      candidateRevision:
        manifest.candidateRevision,
    }),
  });

  const observation = await guard.observeAcceptedBase(manifest);
  if (!observation.writerCoordinationValidated) {
    throw new ConversationTransactionError(
      "WRITER_COORDINATION_REQUIRED",
      "writer coordination must be positively validated before promotion",
    );
  }
  if (!basesMatch(manifest, observation)) {
    throw new ConversationTransactionError(
      "CONCURRENT_BASE_CHANGED",
      "accepted revision/Raw/Index base changed after transaction preparation",
    );
  }

  let promoting = manifestWith(manifest, {
    state: "PROMOTING",
    updatedAt: now,
  });
  await persistManifest(filesystem, promoting);

  try {
    await retainPriorAcceptedRawRevision(
      filesystem,
      promoting,
      now,
    );
    recordOperationalActivity({
      category: "filesystem",
      eventType:
        "transaction.prior-raw-retention-complete",
      message:
        "Prior accepted Raw revision retention step completed.",
      data: Object.freeze({
        commitId,
        conversationId:
          promoting.conversationId,
        baseRevision:
          promoting.baseRevision,
      }),
    });

    for (const artifact of promoting.artifacts) {
      const targetPath = artifact.targetPath;
      const replacement =
        await prepareSafeReplaceRecoveryEvidence(
          filesystem,
          artifactReplacePaths(artifact),
        );
      promoting = manifestWith(promoting, {
        updatedAt: now,
        recoveryPreparedTargets: Object.freeze([
          ...promoting.recoveryPreparedTargets,
          targetPath,
        ]),
      });
      await persistManifest(filesystem, promoting);

      await guard.assertWriterLeaseHeld();
      await promotePreparedReplacement(
        filesystem,
        replacement,
      );
      recordOperationalActivity({
        category: "filesystem",
        eventType:
          "transaction.artifact-promoted",
        message:
          "Staged transaction artifact promoted to its canonical target.",
        data: Object.freeze({
          commitId,
          conversationId:
            promoting.conversationId,
          role:
            artifact.role,
          candidateSha256:
            artifact.candidateSha256,
        }),
      });
      promoting = manifestWith(promoting, {
        updatedAt: now,
        promotedTargets: Object.freeze([
          ...promoting.promotedTargets,
          targetPath,
        ]),
      });
      await persistManifest(filesystem, promoting);
    }

    const indexPaths = safeReplacePaths(
      CANONICAL_ARCHIVE_INDEX_PATH,
    );
    const indexReplacement =
      await prepareSafeReplaceRecoveryEvidence(
        filesystem,
        indexPaths,
      );
    promoting = manifestWith(promoting, {
      updatedAt: now,
      indexRecoveryEvidencePrepared: true,
    });
    await persistManifest(filesystem, promoting);

    await guard.assertWriterLeaseHeld();
    await promotePreparedReplacement(
      filesystem,
      indexReplacement,
    );
    recordOperationalActivity({
      category: "catalog",
      eventType:
        "transaction.index-promoted",
      message:
        "Candidate Archive Index promoted to canonical authority.",
      data: Object.freeze({
        commitId,
        conversationId:
          promoting.conversationId,
        candidateIndexSha256:
          promoting.candidateIndexSha256,
      }),
    });
    promoting = manifestWith(promoting, {
      updatedAt: now,
      indexPromoted: true,
    });
    await persistManifest(filesystem, promoting);

    for (const artifact of promoting.artifacts) {
      if (
        !(await filesystem.filesEqual(
          artifact.targetPath,
          artifact.stagedPath,
        ))
      ) {
        throw new Error(
          `promoted artifact failed readback verification: ${artifact.targetPath}`,
        );
      }
    }
    if (
      !(await filesystem.filesEqual(
        indexPaths.targetPath,
        indexPaths.stagedPath,
      ))
    ) {
      throw new Error(
        "promoted Archive Index failed readback verification",
      );
    }

    await writeCommitEvidence(filesystem, promoting, now);
    const committed = manifestWith(promoting, {
      state: "COMMITTED",
      updatedAt: now,
      committedAt: now,
    });
    await persistManifest(filesystem, committed);
    const stageCleanupPendingPaths =
      await cleanupCommittedStages(filesystem, committed);
    const replacementCleanupPendingPaths =
      await cleanupCommittedReplacementEvidence(
        filesystem,
        committed,
      );
    const obsoleteCleanupPendingPaths =
      await cleanupCommittedObsoleteAcceptedPaths(
        filesystem,
        committed,
      );
    const cleanupPendingPaths =
      Object.freeze([
        ...stageCleanupPendingPaths,
        ...replacementCleanupPendingPaths,
        ...obsoleteCleanupPendingPaths,
      ]);
    recordOperationalActivity({
      category: "filesystem",
      eventType:
        "transaction.committed",
      message:
        "Conversation transaction committed and canonical readback verified.",
      data: Object.freeze({
        commitId,
        conversationId:
          committed.conversationId,
        candidateRevision:
          committed.candidateRevision,
        artifactCount:
          committed.artifacts.length,
        cleanupPendingCount:
          cleanupPendingPaths.length,
      }),
    });
    return Object.freeze({
      manifest: committed,
      cleanupPendingPaths,
    });
  } catch (error) {
    recordOperationalActivity({
      category: "error",
      eventType:
        "transaction.promotion-failed",
      severity: "error",
      message:
        "Conversation transaction promotion failed and recovery-required state is being persisted.",
      data: Object.freeze({
        commitId,
        conversationId:
          promoting.conversationId,
        state:
          promoting.state,
        errorName:
          error instanceof Error
            ? error.name
            : "UnknownError",
        errorMessage:
          error instanceof Error
            ? error.message
            : String(error),
      }),
    });
    const recoveryRequired = manifestWith(promoting, {
      state: "RECOVERY_REQUIRED",
      updatedAt: now,
      recoveryAction: "promotion-interrupted",
    });
    try {
      await persistManifest(filesystem, recoveryRequired);
    } catch {
      // A durable PROMOTING manifest is already sufficient to trigger recovery.
    }
    throw new ConversationTransactionError(
      "PROMOTION_FAILED",
      error instanceof Error
        ? error.message
        : "conversation transaction promotion failed",
    );
  }
}

async function removeUncommittedStages(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<void> {
  for (const artifact of manifest.artifacts) {
    await removeIfExists(filesystem, artifact.stagedPath);
  }
  const indexPaths = safeReplacePaths(CANONICAL_ARCHIVE_INDEX_PATH);
  await removeIfExists(filesystem, indexPaths.stagedPath);
}

export async function abortConversationTransaction(
  filesystem: ArchiveFileSystem,
  commitId: string,
  now: string,
): Promise<ConversationTransactionManifest> {
  const manifest = await readConversationTransactionManifest(
    filesystem,
    commitId,
  );
  if (
    !["PREPARED", "STAGED", "VERIFIED", "INDEX_STAGED"].includes(
      manifest.state,
    )
  ) {
    throw new ConversationTransactionError(
      "INVALID_STATE",
      "only a pre-promotion transaction may be explicitly aborted",
    );
  }

  await removeUncommittedStages(filesystem, manifest);
  const aborted = manifestWith(manifest, {
    state: "ABORTED",
    updatedAt: now,
    recoveredAt: now,
    recoveryAction: "explicit-abort",
  });
  await persistManifest(filesystem, aborted);
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "transaction.aborted",
    severity: "warn",
    message:
      "Pre-promotion conversation transaction was explicitly aborted.",
    data: Object.freeze({
      commitId,
      conversationId:
        aborted.conversationId,
      priorState:
        manifest.state,
      state:
        aborted.state,
    }),
  });
  return aborted;
}

async function targetMatchesStage(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
): Promise<boolean> {
  if (
    !(await filesystem.fileExists(paths.targetPath)) ||
    !(await filesystem.fileExists(paths.stagedPath))
  ) {
    return false;
  }
  return filesystem.filesEqual(paths.targetPath, paths.stagedPath);
}

async function restorePriorTarget(
  filesystem: ArchiveFileSystem,
  paths: SafeReplacePaths,
  targetExistedAtPrepare: boolean,
  recoveryEvidencePrepared: boolean,
): Promise<void> {
  const inspection = await inspectSafeReplace(filesystem, paths);

  if (!targetExistedAtPrepare) {
    if (inspection.targetExists) {
      await filesystem.removeFile(paths.targetPath);
    }
    await removeIfExists(filesystem, paths.previousPath);
    await removeIfExists(filesystem, paths.stagedPath);
    return;
  }

  if (recoveryEvidencePrepared) {
    if (!inspection.previousExists) {
      throw new ConversationTransactionError(
        "RECOVERY_FAILED",
        `verified prior recovery evidence is missing for ${paths.targetPath}`,
      );
    }
    await recoverSafeReplace(
      filesystem,
      paths,
      "restore-previous",
    );
  } else {
    // The transaction persists recoveryEvidencePrepared before it begins
    // destructive target overwrite. Without that durable milestone the
    // accepted target is still authoritative; any .prev residue can only be
    // an incomplete pre-overwrite snapshot and must not replace the target.
    await removeIfExists(filesystem, paths.previousPath);
  }

  await removeIfExists(filesystem, paths.stagedPath);
}

export async function recoverConversationTransaction(
  filesystem: ArchiveFileSystem,
  commitId: string,
  now: string,
): Promise<ConversationTransactionManifest> {
  let manifest = await readConversationTransactionManifest(
    filesystem,
    commitId,
  );

  if (manifest.state === "COMMITTED") {
    await cleanupCommittedStages(filesystem, manifest);
    await cleanupCommittedReplacementEvidence(
      filesystem,
      manifest,
    );
    await cleanupCommittedObsoleteAcceptedPaths(
      filesystem,
      manifest,
    );
    return manifest;
  }
  if (manifest.state === "ABORTED") {
    return manifest;
  }

  if (
    ["PREPARED", "STAGED", "VERIFIED", "INDEX_STAGED"].includes(
      manifest.state,
    )
  ) {
    await removeUncommittedStages(filesystem, manifest);
    const aborted = manifestWith(manifest, {
      state: "ABORTED",
      updatedAt: now,
      recoveredAt: now,
      recoveryAction: "discarded-uncommitted-stage",
    });
    await persistManifest(filesystem, aborted);
    return aborted;
  }

  if (manifest.state === "PROMOTING") {
    manifest = manifestWith(manifest, {
      state: "RECOVERY_REQUIRED",
      updatedAt: now,
      recoveredAt: now,
      recoveryAction: "reconciling-interrupted-promotion",
    });
    await persistManifest(filesystem, manifest);
  }

  if (manifest.state !== "RECOVERY_REQUIRED") {
    throw new ConversationTransactionError(
      "INVALID_STATE",
      `cannot recover transaction in state ${manifest.state}`,
    );
  }

  const indexPaths = safeReplacePaths(
    CANONICAL_ARCHIVE_INDEX_PATH,
  );
  const artifactPromotionStates = await Promise.all(
    manifest.artifacts.map((artifact) =>
      targetMatchesStage(
        filesystem,
        artifactReplacePaths(artifact),
      ),
    ),
  );
  const indexPromoted = await targetMatchesStage(
    filesystem,
    indexPaths,
  );
  const fullyPromoted =
    artifactPromotionStates.every(Boolean) && indexPromoted;

  try {
    if (fullyPromoted) {
      await writeCommitEvidence(filesystem, manifest, now);
      const committed = manifestWith(manifest, {
        state: "COMMITTED",
        updatedAt: now,
        committedAt: now,
        recoveredAt: now,
        recoveryAction: "finished-verified-promotion",
      });
      await persistManifest(filesystem, committed);
      await cleanupCommittedStages(filesystem, committed);
      await cleanupCommittedReplacementEvidence(
        filesystem,
        committed,
      );
      await cleanupCommittedObsoleteAcceptedPaths(
        filesystem,
        committed,
      );
      return committed;
    }

    for (const artifact of manifest.artifacts) {
      await restorePriorTarget(
        filesystem,
        artifactReplacePaths(artifact),
        artifact.targetExistedAtPrepare,
        manifest.recoveryPreparedTargets.includes(
          artifact.targetPath,
        ),
      );
    }
    await restorePriorTarget(
      filesystem,
      indexPaths,
      manifest.indexExistedAtPrepare,
      manifest.indexRecoveryEvidencePrepared,
    );
    const aborted = manifestWith(manifest, {
      state: "ABORTED",
      updatedAt: now,
      recoveredAt: now,
      recoveryAction: "restored-prior-accepted-state",
    });
    await persistManifest(filesystem, aborted);
    return aborted;
  } catch (error) {
    const stillRequired = manifestWith(manifest, {
      state: "RECOVERY_REQUIRED",
      updatedAt: now,
      recoveredAt: now,
      recoveryAction: "recovery-failed",
    });
    try {
      await persistManifest(filesystem, stillRequired);
    } catch {
      // Preserve the prior RECOVERY_REQUIRED/PROMOTING evidence if persistence fails.
    }
    throw new ConversationTransactionError(
      "RECOVERY_FAILED",
      error instanceof Error
        ? error.message
        : "transaction recovery failed",
    );
  }
}

const OPEN_TRANSACTION_STATES = [
  "PREPARED",
  "STAGED",
  "VERIFIED",
  "INDEX_STAGED",
  "PROMOTING",
] as const;

export type TransactionCompletionState =
  | ConversationTransactionState
  | "NOT_APPLICABLE"
  | "MISSING";

export interface TransactionCompletionItem {
  readonly objectId: string;
  readonly state: TransactionCompletionState;
}

export interface TransactionCompletionProjection {
  readonly owner: "T006";
  readonly items: readonly TransactionCompletionItem[];
  readonly committedCount: number;
  readonly openCount: number;
  readonly recoveryRequiredCount: number;
  readonly abortedCount: number;
  readonly missingCount: number;
  readonly blocksCleanComplete: boolean;
}

export function projectTransactionCompletionAxis(
  items: readonly TransactionCompletionItem[],
  committedObjectIds: readonly string[],
): TransactionCompletionProjection {
  const byId = new Map<string, TransactionCompletionItem>();
  for (const item of items) {
    if (byId.has(item.objectId)) {
      throw new ConversationTransactionError(
        "INVALID_COMMIT_ID",
        "duplicate transaction completion object",
      );
    }
    byId.set(item.objectId, item);
  }

  const openStates = new Set<string>(OPEN_TRANSACTION_STATES);
  let missingCount = 0;
  for (const objectId of committedObjectIds) {
    const item = byId.get(objectId);
    if (item === undefined || item.state !== "COMMITTED") {
      missingCount += 1;
    }
  }

  const openCount = items.filter((item) =>
    openStates.has(item.state)
  ).length;
  const recoveryRequiredCount = items.filter((item) =>
    item.state === "RECOVERY_REQUIRED"
  ).length;
  const abortedCount = items.filter((item) =>
    item.state === "ABORTED"
  ).length;
  const explicitMissing = items.filter((item) =>
    item.state === "MISSING"
  ).length;

  return Object.freeze({
    owner: "T006" as const,
    items: Object.freeze(items.map((item) => Object.freeze({ ...item }))),
    committedCount: items.filter((item) => item.state === "COMMITTED").length,
    openCount,
    recoveryRequiredCount,
    abortedCount,
    missingCount: explicitMissing + missingCount,
    blocksCleanComplete:
      openCount > 0 ||
      recoveryRequiredCount > 0 ||
      abortedCount > 0 ||
      explicitMissing > 0 ||
      missingCount > 0,
  });
}
