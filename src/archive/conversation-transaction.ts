import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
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
  readonly baseRawSha256: string | null;
  readonly candidateRawSha256: string;
  readonly baseIndexSha256: string | null;
  readonly candidateIndexSha256: string;
  readonly indexExistedAtPrepare: boolean;
  readonly artifacts: readonly ConversationTransactionArtifactPlan[];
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
  readonly baseRawSha256: string | null;
  readonly candidateRawSha256: string;
  readonly baseIndexSha256: string | null;
  readonly candidateIndexSha256: string;
  readonly artifacts: readonly {
    readonly role: TransactionArtifactRole;
    readonly targetPath: string;
    readonly candidateSha256: string;
    readonly expectedByteLength: number;
  }[];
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

async function reconcileDurableJsonResidue(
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

function assertManifest(
  manifest: ConversationTransactionManifest,
  commitId: string,
): void {
  if (
    manifest.schemaVersion !== TRANSACTION_SCHEMA_VERSION ||
    manifest.commitId !== commitId
  ) {
    throw new ConversationTransactionError(
      "DURABLE_MANIFEST_CORRUPT",
      "transaction manifest identity/version mismatch",
    );
  }
}

async function persistManifest(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<void> {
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
    await readDurableJson<ConversationTransactionManifest>(
      filesystem,
      transactionManifestPath(commitId),
    );
  assertManifest(manifest, commitId);
  return manifest;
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
  assertRevisionPair(input.baseRevision, input.candidateRevision);
  assertSha256(input.baseRawSha256, "baseRawSha256");
  assertSha256(input.candidateRawSha256, "candidateRawSha256");
  assertSha256(input.baseIndexSha256, "baseIndexSha256");
  assertSha256(input.candidateIndexSha256, "candidateIndexSha256");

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
    baseRawSha256: input.baseRawSha256,
    candidateRawSha256: input.candidateRawSha256,
    baseIndexSha256: input.baseIndexSha256,
    candidateIndexSha256: input.candidateIndexSha256,
    indexExistedAtPrepare:
      await filesystem.fileExists(CANONICAL_ARCHIVE_INDEX_PATH),
    artifacts: Object.freeze(artifacts),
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
    const cleanupPendingPaths =
      Object.freeze([
        ...stageCleanupPendingPaths,
        ...replacementCleanupPendingPaths,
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
