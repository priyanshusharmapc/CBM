import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  promoteStagedReplacement,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../index/schema.js";
import { IncrementalSha256 } from "../shared/sha256.js";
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
    Array.isArray(value)
  ) {
    throw new RevisionRetentionError(
      "SNAPSHOT_MANIFEST_CORRUPT",
      "revision manifest shape is invalid",
    );
  }
  const record =
    value as Record<string, unknown>;
  if (
    record.schemaVersion !==
      REVISION_RETENTION_SCHEMA_VERSION ||
    typeof record.conversationId !== "string" ||
    record.conversationId.trim().length === 0 ||
    typeof record.revisionNumber !== "number" ||
    !Number.isSafeInteger(record.revisionNumber) ||
    record.revisionNumber < 1 ||
    typeof record.rawSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(record.rawSha256) ||
    typeof record.rawPath !== "string" ||
    record.rawPath.trim().length === 0 ||
    typeof record.sourceRawPath !== "string" ||
    record.sourceRawPath.trim().length === 0 ||
    typeof record.retainedAt !== "string" ||
    record.retainedAt.trim().length === 0 ||
    typeof record.firstRetainingCommitId !== "string" ||
    record.firstRetainingCommitId.trim().length === 0
  ) {
    throw new RevisionRetentionError(
      "SNAPSHOT_MANIFEST_CORRUPT",
      "revision manifest fields are invalid",
    );
  }
  return Object.freeze({
    schemaVersion:
      REVISION_RETENTION_SCHEMA_VERSION,
    conversationId: record.conversationId,
    revisionNumber: record.revisionNumber,
    rawSha256: record.rawSha256,
    rawPath: record.rawPath,
    sourceRawPath: record.sourceRawPath,
    retainedAt: record.retainedAt,
    firstRetainingCommitId:
      record.firstRetainingCommitId,
  });
}

async function sha256ArchiveFile(
  filesystem: ArchiveFileSystem,
  path: string,
): Promise<string> {
  const hasher = new IncrementalSha256();
  for await (const chunk of filesystem.readChunks(path)) {
    hasher.update(chunk);
  }
  return hasher.digestHex();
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

async function copyRelocationRetentionWindow(
  filesystem: ArchiveFileSystem,
  manifest: ConversationTransactionManifest,
  sourceRoot: string,
  targetRoot: string,
): Promise<void> {
  if (
    manifest.baseRevision === null ||
    manifest.baseRevision <= 1
  ) {
    return;
  }

  const carriedHistoryCount =
    Math.max(
      0,
      ACCEPTED_RAW_RETENTION_WINDOW - 2,
    );
  const firstRevision =
    Math.max(
      1,
      manifest.baseRevision -
        carriedHistoryCount,
    );

  for (
    let revisionNumber = firstRevision;
    revisionNumber < manifest.baseRevision;
    revisionNumber += 1
  ) {
    const sourceRawPath =
      acceptedRevisionRawPath(
        sourceRoot,
        revisionNumber,
      );
    const sourceManifestPath =
      acceptedRevisionManifestPath(
        sourceRoot,
        revisionNumber,
      );
    if (
      !(await filesystem.fileExists(
        sourceRawPath,
      )) ||
      !(await filesystem.fileExists(
        sourceManifestPath,
      ))
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "relocation requires the existing retained Raw window and manifests to remain complete",
      );
    }

    const sourceManifest =
      parseRetainedManifest(
        await readBoundedText(
          filesystem,
          sourceManifestPath,
        ),
      );
    if (
      sourceManifest.conversationId !==
        manifest.conversationId ||
      sourceManifest.revisionNumber !==
        revisionNumber ||
      sourceManifest.rawPath !==
        sourceRawPath
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "retained history manifest does not match the relocation source",
      );
    }
    if (
      await sha256ArchiveFile(
        filesystem,
        sourceRawPath,
      ) !== sourceManifest.rawSha256
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "retained history Raw bytes do not match their manifest hash",
      );
    }

    const targetRawPath =
      acceptedRevisionRawPath(
        targetRoot,
        revisionNumber,
      );
    const targetManifestPath =
      acceptedRevisionManifestPath(
        targetRoot,
        revisionNumber,
      );
    const targetDirectory =
      targetRawPath.slice(
        0,
        targetRawPath.lastIndexOf("/"),
      );
    await filesystem.ensureDirectory(
      targetDirectory,
    );

    if (
      await filesystem.fileExists(
        targetRawPath,
      )
    ) {
      if (
        !(await filesystem.filesEqual(
          sourceRawPath,
          targetRawPath,
        ))
      ) {
        throw new RevisionRetentionError(
          "SNAPSHOT_CONFLICT",
          "existing relocated retained Raw conflicts with the source history",
        );
      }
    } else {
      await filesystem.copyFile(
        sourceRawPath,
        targetRawPath,
      );
      if (
        !(await filesystem.filesEqual(
          sourceRawPath,
          targetRawPath,
        ))
      ) {
        throw new RevisionRetentionError(
          "SNAPSHOT_CONFLICT",
          "relocated retained Raw readback does not match source history",
        );
      }
    }

    const relocatedManifest:
      RetainedRawRevisionManifest =
      Object.freeze({
        ...sourceManifest,
        rawPath: targetRawPath,
      });
    if (
      await filesystem.fileExists(
        targetManifestPath,
      )
    ) {
      const existing =
        parseRetainedManifest(
          await readBoundedText(
            filesystem,
            targetManifestPath,
          ),
        );
      assertExistingManifestMatches(
        existing,
        relocatedManifest,
      );
    } else {
      await writeNewRevisionManifest(
        filesystem,
        targetManifestPath,
        relocatedManifest,
      );
    }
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
  const baseRawSourcePath =
    manifest.baseRawSourcePath ?? raw.targetPath;
  const retainedRawPath = acceptedRevisionRawPath(
    root,
    manifest.baseRevision,
  );
  const retainedManifestPath = acceptedRevisionManifestPath(
    root,
    manifest.baseRevision,
  );

  if (!(await filesystem.fileExists(baseRawSourcePath))) {
    throw new RevisionRetentionError(
      "BASE_RAW_MISSING",
      "accepted base Raw is missing before promotion",
    );
  }
  if (manifest.baseRawSourcePath !== undefined) {
    const observedBaseRawSha256 =
      await sha256ArchiveFile(
        filesystem,
        baseRawSourcePath,
      );
    if (
      observedBaseRawSha256 !==
        manifest.baseRawSha256
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "relocation base Raw source bytes do not match the transaction base Raw SHA-256",
      );
    }
    const sourceRoot =
      conversationRootFromRawPath(
        baseRawSourcePath,
      );
    if (sourceRoot !== root) {
      await copyRelocationRetentionWindow(
        filesystem,
        manifest,
        sourceRoot,
        root,
      );
    }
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
        baseRawSourcePath,
        retainedRawPath,
      ))
    ) {
      throw new RevisionRetentionError(
        "SNAPSHOT_CONFLICT",
        "existing retained Raw bytes conflict with the accepted base Raw",
      );
    }
  } else {
    await filesystem.copyFile(
      baseRawSourcePath,
      retainedRawPath,
    );
    created = true;
    if (
      !(await filesystem.filesEqual(
        baseRawSourcePath,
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
      sourceRawPath: baseRawSourcePath,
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
