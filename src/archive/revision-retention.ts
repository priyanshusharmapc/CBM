import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  promoteStagedReplacement,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../index/schema.js";
import type { ConversationTransactionManifest } from "./conversation-transaction.js";

export const ACCEPTED_RAW_RETENTION_WINDOW = 3 as const;
export const REVISION_RETENTION_SCHEMA_VERSION = 1 as const;
export const REVISION_RAW_FILENAME = "Raw Conversation.json" as const;
export const REVISION_MANIFEST_FILENAME = "revision-manifest.json" as const;

export interface RetainedRawRevisionManifest {
  readonly schemaVersion: typeof REVISION_RETENTION_SCHEMA_VERSION;
  readonly conversationId: string;
  readonly revisionNumber: number;
  readonly rawSha256: string;
  readonly rawPath: string;
  readonly sourceRawPath: string;
  readonly retainedAt: string;
  readonly firstRetainingCommitId: string;
}

export interface PriorAcceptedRawSnapshot {
  readonly revisionNumber: number;
  readonly rawPath: string;
  readonly manifestPath: string;
  readonly created: boolean;
}

export interface RevisionRetentionFinalizationAuthorization {
  readonly semanticWorkCueCommitted: boolean;
  readonly semanticWorkCueEvidenceId: string;
  readonly finalizedAt: string;
}

export interface RevisionRetentionFinalizationResult {
  readonly prunedRawRevisionNumbers: readonly number[];
  readonly alreadyAbsentRevisionNumbers: readonly number[];
  readonly cleanupPendingPaths: readonly string[];
}

export class RevisionRetentionError extends Error {
  readonly code:
    | "INVALID_TRANSACTION"
    | "INVALID_REVISION"
    | "INVALID_RAW_TARGET"
    | "BASE_RAW_MISSING"
    | "SNAPSHOT_CONFLICT"
    | "SNAPSHOT_MANIFEST_CORRUPT"
    | "TRANSACTION_NOT_COMMITTED"
    | "COMMIT_EVIDENCE_MISSING"
    | "VERIFICATION_INCOMPLETE"
    | "SEMANTIC_WORK_CUE_REQUIRED";

  constructor(
    code: RevisionRetentionError["code"],
    message: string,
  ) {
    super(message);
    this.name = "RevisionRetentionError";
    this.code = code;
  }
}

function assertPositiveRevision(revisionNumber: number): void {
  if (
    !Number.isSafeInteger(revisionNumber) ||
    revisionNumber < 1
  ) {
    throw new RevisionRetentionError(
      "INVALID_REVISION",
      "revision number must be a positive safe integer",
    );
  }
}

function revisionDirectoryName(revisionNumber: number): string {
  assertPositiveRevision(revisionNumber);
  return `Revision ${String(revisionNumber).padStart(4, "0")}`;
}

function rawArtifact(
  manifest: ConversationTransactionManifest,
) {
  const rawArtifacts = manifest.artifacts.filter(
    (artifact) => artifact.role === "raw",
  );
  if (rawArtifacts.length !== 1) {
    throw new RevisionRetentionError(
      "INVALID_TRANSACTION",
      "transaction must contain exactly one Raw artifact",
    );
  }
  const artifact = rawArtifacts[0];
  if (artifact === undefined) {
    throw new RevisionRetentionError(
      "INVALID_TRANSACTION",
      "transaction Raw artifact is missing",
    );
  }
  return artifact;
}

function conversationRootFromRawPath(rawPath: string): string {
  const suffix = "/" + REVISION_RAW_FILENAME;
  if (!rawPath.endsWith(suffix)) {
    throw new RevisionRetentionError(
      "INVALID_RAW_TARGET",
      "Raw artifact target must end with /Raw Conversation.json",
    );
  }
  const root = rawPath.slice(0, -suffix.length);
  if (root.length === 0) {
    throw new RevisionRetentionError(
      "INVALID_RAW_TARGET",
      "Raw artifact target must be inside a conversation folder",
    );
  }
  return root;
}

export function acceptedRevisionRawPath(
  conversationRoot: string,
  revisionNumber: number,
): string {
  return `${conversationRoot}/Revisions/${revisionDirectoryName(
    revisionNumber,
  )}/${REVISION_RAW_FILENAME}`;
}

export function acceptedRevisionManifestPath(
  conversationRoot: string,
  revisionNumber: number,
): string {
  return `${conversationRoot}/Revisions/${revisionDirectoryName(
    revisionNumber,
  )}/${REVISION_MANIFEST_FILENAME}`;
}

async function readBoundedText(
  filesystem: ArchiveFileSystem,
  path: string,
  maxBytes = 256 * 1024,
): Promise<string> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of filesystem.readChunks(path)) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new RevisionRetentionError(
        "SNAPSHOT_MANIFEST_CORRUPT",
        "revision manifest exceeds bounded read limit",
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
  return new TextDecoder().decode(bytes);
}

function parseRetainedManifest(
  text: string,
): RetainedRawRevisionManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RevisionRetentionError(
      "SNAPSHOT_MANIFEST_CORRUPT",
      "revision manifest is not valid JSON",
    );
  }
  if (
    typeof value !== "object" ||
    value === null ||
    !("schemaVersion" in value) ||
    !("conversationId" in value) ||
    !("revisionNumber" in value) ||
    !("rawSha256" in value) ||
    !("rawPath" in value) ||
    !("sourceRawPath" in value) ||
    !("retainedAt" in value) ||
    !("firstRetainingCommitId" in value)
  ) {
    throw new RevisionRetentionError(
      "SNAPSHOT_MANIFEST_CORRUPT",
      "revision manifest shape is invalid",
    );
  }
  return value as RetainedRawRevisionManifest;
}

async function writeNewRevisionManifest(
  filesystem: ArchiveFileSystem,
  path: string,
  value: RetainedRawRevisionManifest,
): Promise<void> {
  const bytes = new TextEncoder().encode(
    JSON.stringify(value, null, 2) + "\n",
  );
  const paths = safeReplacePaths(path);
  await stageReplacement(filesystem, paths, [bytes]);
  await promoteStagedReplacement(filesystem, paths);
  await cleanupSafeReplaceEvidence(filesystem, paths, {
    removeStaged: true,
    removePrevious: true,
  });
}

function assertExistingManifestMatches(
  existing: RetainedRawRevisionManifest,
  expected: RetainedRawRevisionManifest,
): void {
  if (
    existing.schemaVersion !== expected.schemaVersion ||
    existing.conversationId !== expected.conversationId ||
    existing.revisionNumber !== expected.revisionNumber ||
    existing.rawSha256 !== expected.rawSha256 ||
    existing.rawPath !== expected.rawPath ||
    existing.sourceRawPath !== expected.sourceRawPath
  ) {
    throw new RevisionRetentionError(
      "SNAPSHOT_CONFLICT",
      "existing retained revision manifest conflicts with the accepted base",
    );
  }
}

export async function retainPriorAcceptedRawRevision(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
  retainedAt: string,
): Promise<PriorAcceptedRawSnapshot | null> {
  if (manifest.baseRevision === null) {
    return null;
  }
  assertPositiveRevision(manifest.baseRevision);
  if (manifest.baseRawSha256 === null) {
    throw new RevisionRetentionError(
      "INVALID_TRANSACTION",
      "non-initial transaction is missing base Raw SHA-256",
    );
  }

  const raw = rawArtifact(manifest);
  const root = conversationRootFromRawPath(raw.targetPath);
  const retainedRawPath = acceptedRevisionRawPath(
    root,
    manifest.baseRevision,
  );
  const retainedManifestPath = acceptedRevisionManifestPath(
    root,
    manifest.baseRevision,
  );

  if (!(await filesystem.fileExists(raw.targetPath))) {
    throw new RevisionRetentionError(
      "BASE_RAW_MISSING",
      "accepted base Raw is missing before promotion",
    );
  }

  const revisionDirectory = retainedRawPath.slice(
    0,
    retainedRawPath.lastIndexOf("/"),
  );
  await filesystem.ensureDirectory(revisionDirectory);

  let created = false;
  if (await filesystem.fileExists(retainedRawPath)) {
    if (
      !(await filesystem.filesEqual(
        raw.targetPath,
        retainedRawPath,
      ))
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "existing retained Raw bytes conflict with the accepted base Raw",
      );
    }
  } else {
    await filesystem.copyFile(raw.targetPath, retainedRawPath);
    created = true;
    if (
      !(await filesystem.filesEqual(
        raw.targetPath,
        retainedRawPath,
      ))
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "retained Raw readback does not match the accepted base Raw",
      );
    }
  }

  const expectedManifest: RetainedRawRevisionManifest =
    Object.freeze({
      schemaVersion: REVISION_RETENTION_SCHEMA_VERSION,
      conversationId: manifest.conversationId,
      revisionNumber: manifest.baseRevision,
      rawSha256: manifest.baseRawSha256,
      rawPath: retainedRawPath,
      sourceRawPath: raw.targetPath,
      retainedAt,
      firstRetainingCommitId: manifest.commitId,
    });

  if (await filesystem.fileExists(retainedManifestPath)) {
    const existing = parseRetainedManifest(
      await readBoundedText(filesystem, retainedManifestPath),
    );
    assertExistingManifestMatches(existing, expectedManifest);
  } else {
    await writeNewRevisionManifest(
      filesystem,
      retainedManifestPath,
      expectedManifest,
    );
  }

  return Object.freeze({
    revisionNumber: manifest.baseRevision,
    rawPath: retainedRawPath,
    manifestPath: retainedManifestPath,
    created,
  });
}

async function removePreviousEvidence(
  filesystem: ArchiveFileSystem,
  path: string,
  pending: string[],
): Promise<void> {
  try {
    if (await filesystem.fileExists(path)) {
      await filesystem.removeFile(path);
    }
  } catch {
    pending.push(path);
  }
}

export async function cleanupCommittedReplacementEvidence(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
): Promise<readonly string[]> {
  if (manifest.state !== "COMMITTED") {
    throw new RevisionRetentionError(
      "TRANSACTION_NOT_COMMITTED",
      "replacement recovery evidence can be cleaned only after COMMITTED",
    );
  }

  const pending: string[] = [];
  const raw = rawArtifact(manifest);

  if (manifest.baseRevision !== null) {
    const root = conversationRootFromRawPath(raw.targetPath);
    const retainedRawPath = acceptedRevisionRawPath(
      root,
      manifest.baseRevision,
    );
    if (!(await filesystem.fileExists(retainedRawPath))) {
      pending.push(raw.previousPath);
    } else if (await filesystem.fileExists(raw.previousPath)) {
      try {
        if (
          await filesystem.filesEqual(
            retainedRawPath,
            raw.previousPath,
          )
        ) {
          await filesystem.removeFile(raw.previousPath);
        } else {
          pending.push(raw.previousPath);
        }
      } catch {
        pending.push(raw.previousPath);
      }
    }
  } else {
    await removePreviousEvidence(
      filesystem,
      raw.previousPath,
      pending,
    );
  }

  for (const artifact of manifest.artifacts) {
    if (artifact.role === "raw") {
      continue;
    }
    await removePreviousEvidence(
      filesystem,
      artifact.previousPath,
      pending,
    );
  }

  const indexPreviousPath =
    safeReplacePaths(CANONICAL_ARCHIVE_INDEX_PATH).previousPath;
  await removePreviousEvidence(
    filesystem,
    indexPreviousPath,
    pending,
  );

  return Object.freeze(pending);
}

function verificationIsClosed(
  manifest: ConversationTransactionManifest,
): boolean {
  const gate = manifest.verification;
  return (
    gate !== undefined &&
    gate.deterministicComparisonPassed &&
    gate.normalizationPassed &&
    gate.requiredOutputsGenerated &&
    gate.independentVerificationPassed &&
    gate.completenessPassed &&
    gate.evidenceIds.length > 0
  );
}

function commitEvidencePath(commitId: string): string {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(commitId)) {
    throw new RevisionRetentionError(
      "INVALID_TRANSACTION",
      "commitId is invalid",
    );
  }
  return `_transactions/${commitId}/commit-evidence.json`;
}

export async function finalizeAcceptedRawRetention(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
  authorization: RevisionRetentionFinalizationAuthorization,
): Promise<RevisionRetentionFinalizationResult> {
  if (manifest.state !== "COMMITTED") {
    throw new RevisionRetentionError(
      "TRANSACTION_NOT_COMMITTED",
      "Raw pruning is forbidden before transaction COMMITTED",
    );
  }
  if (!verificationIsClosed(manifest)) {
    throw new RevisionRetentionError(
      "VERIFICATION_INCOMPLETE",
      "Raw pruning requires closed deterministic/output/independent verification evidence",
    );
  }
  if (
    !(await filesystem.fileExists(
      commitEvidencePath(manifest.commitId),
    ))
  ) {
    throw new RevisionRetentionError(
      "COMMIT_EVIDENCE_MISSING",
      "Raw pruning requires durable transaction commit evidence",
    );
  }
  if (
    !authorization.semanticWorkCueCommitted ||
    authorization.semanticWorkCueEvidenceId.trim().length === 0
  ) {
    throw new RevisionRetentionError(
      "SEMANTIC_WORK_CUE_REQUIRED",
      "Raw pruning requires a committed semantic-work cue with evidence",
    );
  }
  if (authorization.finalizedAt.trim().length === 0) {
    throw new RevisionRetentionError(
      "INVALID_TRANSACTION",
      "finalizedAt must be non-empty",
    );
  }

  const raw = rawArtifact(manifest);
  const root = conversationRootFromRawPath(raw.targetPath);
  const oldestEligibleRevision =
    manifest.candidateRevision - ACCEPTED_RAW_RETENTION_WINDOW;
  const pruned: number[] = [];
  const alreadyAbsent: number[] = [];
  const pending: string[] = [];

  if (oldestEligibleRevision >= 1) {
    for (
      let revisionNumber = 1;
      revisionNumber <= oldestEligibleRevision;
      revisionNumber += 1
    ) {
      const path = acceptedRevisionRawPath(
        root,
        revisionNumber,
      );
      if (!(await filesystem.fileExists(path))) {
        alreadyAbsent.push(revisionNumber);
        continue;
      }
      try {
        await filesystem.removeFile(path);
        pruned.push(revisionNumber);
      } catch {
        pending.push(path);
      }
    }
  }

  return Object.freeze({
    prunedRawRevisionNumbers: Object.freeze(pruned),
    alreadyAbsentRevisionNumbers: Object.freeze(alreadyAbsent),
    cleanupPendingPaths: Object.freeze(pending),
  });
}
