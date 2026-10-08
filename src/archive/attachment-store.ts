import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import { assertSafeArchiveRelativePath } from "../filesystem/path-safety.js";
import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "../index/archive-index.js";
import {
  attachmentLogicalIdentity,
  type AttachmentLogicalIdentity,
} from "../domain/attachment-identity.js";
import { IncrementalSha256 } from "../shared/sha256.js";

export const CONTENT_ADDRESSED_ASSET_STORE_ROOT =
  "Asset Store/SHA-256" as const;

export type AttachmentStoreDisposition =
  | "stored-new-logical-and-physical"
  | "stored-new-logical-reused-physical"
  | "reused-logical"
  | "reused-logical-without-retrieval";

export interface StoreAcceptedAttachmentInput {
  readonly conversationId: string;
  readonly revisionNumber: number;
  readonly providerId?: string | null;
  readonly originalFilename: string;
  readonly mimeType: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly logicalRelpath: string;
  readonly stagedPath?: string | null;
  readonly physicalDeduplication: boolean;
  readonly firstSeenAt: string;
  readonly role?: string | null;
  readonly sourceMessageId?: string | null;
  readonly sourceEventPath?: string | null;
  readonly occurrenceOrdinal: number;
}

export interface AcceptedAttachmentRecord {
  readonly assetId: string;
  readonly providerId: string | null;
  readonly fallbackIdentity: string | null;
  readonly displayName: string;
  readonly mimeType: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly relpath: string;
  readonly firstSeenAt: string;
  readonly integrityState: string;
}

export interface StoreAcceptedAttachmentResult {
  readonly disposition: AttachmentStoreDisposition;
  readonly attachment: AcceptedAttachmentRecord;
  readonly logicalIdentity: AttachmentLogicalIdentity;
  readonly physicalBytesCreated: boolean;
  readonly relationCreated: boolean;
}

export interface AcceptedAttachmentIndexBindingInput {
  readonly conversationId: string;
  readonly revisionNumber: number;
  readonly providerId?: string | null;
  readonly originalFilename: string;
  readonly mimeType: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly relpath: string;
  readonly firstSeenAt: string;
  readonly role?: string | null;
  readonly sourceMessageId?: string | null;
  readonly sourceEventPath?: string | null;
  readonly occurrenceOrdinal: number;
}

export interface AcceptedAttachmentIndexBinding
  extends AcceptedAttachmentIndexBindingInput {
  readonly logicalIdentity: AttachmentLogicalIdentity;
}

export interface AppliedAttachmentIndexBinding {
  readonly attachment: AcceptedAttachmentRecord;
  readonly logicalIdentity: AttachmentLogicalIdentity;
  readonly assetCreated: boolean;
  readonly relationCreated: boolean;
}

interface AssetRow {
  readonly asset_id: string;
  readonly provider_id: string | null;
  readonly fallback_identity: string | null;
  readonly display_name: string | null;
  readonly mime_type: string | null;
  readonly byte_size: number | bigint | null;
  readonly sha256: string;
  readonly relpath: string;
  readonly first_seen_at: string | null;
  readonly integrity_state: string;
}

export class AttachmentStoreError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "REVISION_NOT_FOUND"
    | "NEW_ATTACHMENT_BYTES_MISSING"
    | "ACCEPTED_BYTES_MISSING"
    | "HASH_DRIFT"
    | "BYTE_SIZE_MISMATCH"
    | "STAGED_BYTES_MISMATCH"
    | "PHYSICAL_PATH_CONFLICT";

  constructor(
    code: AttachmentStoreError["code"],
    message: string,
  ) {
    super(message);
    this.name = "AttachmentStoreError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function validSha256(value: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(normalized)) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "sha256 must be lowercase SHA-256 hex",
    );
  }
  return normalized;
}

function toNumber(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function contentAddressedRelpath(sha256: string): string {
  return (
    CONTENT_ADDRESSED_ASSET_STORE_ROOT +
    "/" +
    sha256.slice(0, 2) +
    "/" +
    sha256 +
    ".blob"
  );
}

export function physicalAttachmentRelpath(input: {
  readonly sha256: string;
  readonly logicalRelpath: string;
  readonly physicalDeduplication: boolean;
}): string {
  const sha256 = validSha256(input.sha256);
  assertSafeArchiveRelativePath(input.logicalRelpath);
  return input.physicalDeduplication
    ? contentAddressedRelpath(sha256)
    : input.logicalRelpath;
}

function assertInput(
  input: StoreAcceptedAttachmentInput,
): void {
  nonEmpty(input.conversationId, "conversationId");
  nonEmpty(input.originalFilename, "originalFilename");
  nonEmpty(input.mimeType, "mimeType");
  nonEmpty(input.firstSeenAt, "firstSeenAt");
  validSha256(input.sha256);
  assertSafeArchiveRelativePath(input.logicalRelpath);
  if (
    input.stagedPath !== undefined &&
    input.stagedPath !== null
  ) {
    assertSafeArchiveRelativePath(input.stagedPath);
  }
  if (
    !Number.isSafeInteger(input.revisionNumber) ||
    input.revisionNumber < 1
  ) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "revisionNumber must be a positive safe integer",
    );
  }
  if (
    !Number.isSafeInteger(input.byteSize) ||
    input.byteSize < 0
  ) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "byteSize must be a non-negative safe integer",
    );
  }
  if (
    !Number.isSafeInteger(input.occurrenceOrdinal) ||
    input.occurrenceOrdinal < 0
  ) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "occurrenceOrdinal must be a non-negative safe integer",
    );
  }
}

function requireRevision(
  database: SqliteDatabasePort,
  conversationId: string,
  revisionNumber: number,
): void {
  const row = queryRows<{ present: number | bigint }>(
    database,
    `SELECT 1 AS present
     FROM conversation_revisions
     WHERE conversation_id = ?1
       AND revision_no = ?2`,
    [conversationId, revisionNumber],
  )[0];
  if (row === undefined) {
    throw new AttachmentStoreError(
      "REVISION_NOT_FOUND",
      "accepted conversation revision does not exist",
    );
  }
}

function readAsset(
  database: SqliteDatabasePort,
  assetId: string,
): AssetRow | undefined {
  return queryRows<AssetRow>(
    database,
    `SELECT
       asset_id,
       provider_id,
       fallback_identity,
       display_name,
       mime_type,
       byte_size,
       sha256,
       relpath,
       first_seen_at,
       integrity_state
     FROM assets
     WHERE asset_id = ?1`,
    [assetId],
  )[0];
}

function asAcceptedAttachment(
  row: AssetRow,
): AcceptedAttachmentRecord {
  if (
    row.display_name === null ||
    row.mime_type === null ||
    row.byte_size === null ||
    row.first_seen_at === null
  ) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "accepted attachment row is missing required T009 metadata",
    );
  }
  return Object.freeze({
    assetId: row.asset_id,
    providerId: row.provider_id,
    fallbackIdentity: row.fallback_identity,
    displayName: row.display_name,
    mimeType: row.mime_type,
    byteSize: toNumber(row.byte_size),
    sha256: row.sha256,
    relpath: row.relpath,
    firstSeenAt: row.first_seen_at,
    integrityState: row.integrity_state,
  });
}

async function measureAndHashFile(
  filesystem: ArchiveFileSystem,
  path: string,
): Promise<{
  readonly byteSize: number;
  readonly sha256: string;
}> {
  let total = 0;
  const hasher = new IncrementalSha256();
  for await (const chunk of filesystem.readChunks(path)) {
    total += chunk.byteLength;
    if (!Number.isSafeInteger(total)) {
      throw new AttachmentStoreError(
        "BYTE_SIZE_MISMATCH",
        "attachment byte length exceeds safe integer range",
      );
    }
    hasher.update(chunk);
  }
  return Object.freeze({
    byteSize: total,
    sha256: hasher.digestHex(),
  });
}

function relationExists(
  database: SqliteDatabasePort,
  input: StoreAcceptedAttachmentInput,
  assetId: string,
): boolean {
  return (
    queryRows<{ present: number | bigint }>(
      database,
      `SELECT 1 AS present
       FROM conversation_assets
       WHERE conversation_id = ?1
         AND revision_no = ?2
         AND asset_id = ?3
         AND occurrence_ordinal = ?4`,
      [
        input.conversationId,
        input.revisionNumber,
        assetId,
        input.occurrenceOrdinal,
      ],
    )[0] !== undefined
  );
}

function insertRelation(
  database: SqliteDatabasePort,
  input: StoreAcceptedAttachmentInput,
  assetId: string,
): boolean {
  if (relationExists(database, input, assetId)) {
    return false;
  }

  execute(
    database,
    `INSERT INTO conversation_assets(
       conversation_id,
       revision_no,
       asset_id,
       role,
       source_message_id,
       source_event_path,
       occurrence_ordinal
     ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    [
      input.conversationId,
      input.revisionNumber,
      assetId,
      input.role ?? null,
      input.sourceMessageId ?? null,
      input.sourceEventPath ?? null,
      input.occurrenceOrdinal,
    ],
  );
  return true;
}

function bumpArchiveGeneration(
  database: SqliteDatabasePort,
  now: string,
): void {
  execute(
    database,
    `UPDATE archive_state
     SET current_index_generation = current_index_generation + 1,
         updated_at = ?1
     WHERE id = 1`,
    [now],
  );
}

function markIntegrityState(
  database: SqliteDatabasePort,
  assetId: string,
  state: string,
  now: string,
): void {
  execute(database, "BEGIN IMMEDIATE");
  try {
    execute(
      database,
      `UPDATE assets
       SET integrity_state = ?1
       WHERE asset_id = ?2`,
      [state, assetId],
    );
    bumpArchiveGeneration(database, now);
    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve original failure.
    }
    throw error;
  }
}

function addRelationAndBump(
  database: SqliteDatabasePort,
  input: StoreAcceptedAttachmentInput,
  assetId: string,
): boolean {
  execute(database, "BEGIN IMMEDIATE");
  try {
    const relationCreated = insertRelation(
      database,
      input,
      assetId,
    );
    if (relationCreated) {
      bumpArchiveGeneration(database, input.firstSeenAt);
    }
    execute(database, "COMMIT");
    return relationCreated;
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve original failure.
    }
    throw error;
  }
}

async function resolveLogicalIdentity(
  input: StoreAcceptedAttachmentInput,
): Promise<AttachmentLogicalIdentity> {
  return attachmentLogicalIdentity({
    providerId: input.providerId ?? null,
    fallback: {
      conversationId: input.conversationId,
      sourceMessageId: input.sourceMessageId ?? null,
      sourceEventPath: input.sourceEventPath ?? null,
      occurrenceOrdinal: input.occurrenceOrdinal,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      byteSize: input.byteSize,
      contentSha256: input.sha256,
    },
  });
}

async function verifyStagedBytes(
  filesystem: ArchiveFileSystem,
  stagedPath: string,
  expectedByteSize: number,
  expectedSha256: string,
): Promise<void> {
  if (!(await filesystem.fileExists(stagedPath))) {
    throw new AttachmentStoreError(
      "NEW_ATTACHMENT_BYTES_MISSING",
      "staged attachment bytes are missing",
    );
  }
  const measured = await measureAndHashFile(
    filesystem,
    stagedPath,
  );
  if (measured.byteSize !== expectedByteSize) {
    throw new AttachmentStoreError(
      "BYTE_SIZE_MISMATCH",
      "staged attachment byte size does not match accepted metadata",
    );
  }
  if (measured.sha256 !== expectedSha256) {
    throw new AttachmentStoreError(
      "STAGED_BYTES_MISMATCH",
      "staged attachment SHA-256 does not match accepted metadata",
    );
  }
}

function indexBindingAsStoreInput(
  binding: AcceptedAttachmentIndexBinding,
): StoreAcceptedAttachmentInput {
  return {
    conversationId: binding.conversationId,
    revisionNumber: binding.revisionNumber,
    providerId:
      binding.providerId ?? null,
    originalFilename:
      binding.originalFilename,
    mimeType: binding.mimeType,
    byteSize: binding.byteSize,
    sha256: binding.sha256,
    logicalRelpath: binding.relpath,
    stagedPath: null,
    physicalDeduplication: false,
    firstSeenAt: binding.firstSeenAt,
    role: binding.role ?? null,
    sourceMessageId:
      binding.sourceMessageId ?? null,
    sourceEventPath:
      binding.sourceEventPath ?? null,
    occurrenceOrdinal:
      binding.occurrenceOrdinal,
  };
}

export async function createAcceptedAttachmentIndexBinding(
  input: AcceptedAttachmentIndexBindingInput,
): Promise<AcceptedAttachmentIndexBinding> {
  const storeInput: StoreAcceptedAttachmentInput = {
    conversationId: input.conversationId,
    revisionNumber: input.revisionNumber,
    providerId: input.providerId ?? null,
    originalFilename: input.originalFilename,
    mimeType: input.mimeType,
    byteSize: input.byteSize,
    sha256: input.sha256,
    logicalRelpath: input.relpath,
    stagedPath: null,
    physicalDeduplication: false,
    firstSeenAt: input.firstSeenAt,
    role: input.role ?? null,
    sourceMessageId:
      input.sourceMessageId ?? null,
    sourceEventPath:
      input.sourceEventPath ?? null,
    occurrenceOrdinal:
      input.occurrenceOrdinal,
  };
  assertInput(storeInput);
  const logicalIdentity =
    await resolveLogicalIdentity(
      storeInput,
    );
  return Object.freeze({
    ...input,
    logicalIdentity,
  });
}

/**
 * Candidate-index-only T009 mutation.
 *
 * Physical bytes are deliberately not copied here. The caller must bind the
 * same relpath/hash/size as a T006 transaction artifact so filesystem bytes
 * and this candidate index become authoritative only in the same promotion.
 */
export function applyAcceptedAttachmentIndexBinding(
  database: SqliteDatabasePort,
  binding: AcceptedAttachmentIndexBinding,
): AppliedAttachmentIndexBinding {
  const input =
    indexBindingAsStoreInput(
      binding,
    );
  assertInput(input);
  requireRevision(
    database,
    input.conversationId,
    input.revisionNumber,
  );

  const existing =
    readAsset(
      database,
      binding.logicalIdentity.assetId,
    );
  if (existing !== undefined) {
    if (existing.sha256 !== binding.sha256) {
      throw new AttachmentStoreError(
        "HASH_DRIFT",
        "stable logical attachment identity produced different bytes in candidate index binding",
      );
    }
    if (existing.relpath !== binding.relpath) {
      throw new AttachmentStoreError(
        "PHYSICAL_PATH_CONFLICT",
        "stable logical attachment identity must retain its accepted archive path",
      );
    }
    const relationCreated =
      addRelationAndBump(
        database,
        input,
        existing.asset_id,
      );
    return Object.freeze({
      attachment:
        asAcceptedAttachment(
          readAsset(
            database,
            existing.asset_id,
          ) ?? existing,
        ),
      logicalIdentity:
        binding.logicalIdentity,
      assetCreated: false,
      relationCreated,
    });
  }

  execute(
    database,
    "BEGIN IMMEDIATE",
  );
  let relationCreated = false;
  try {
    execute(
      database,
      `INSERT INTO assets(
         asset_id,
         provider_id,
         fallback_identity,
         display_name,
         mime_type,
         byte_size,
         sha256,
         relpath,
         first_seen_at,
         integrity_state
       ) VALUES(
         ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'VERIFIED'
       )`,
      [
        binding.logicalIdentity.assetId,
        binding.logicalIdentity.providerId,
        binding.logicalIdentity.fallbackIdentity,
        binding.originalFilename,
        binding.mimeType,
        binding.byteSize,
        binding.sha256,
        binding.relpath,
        binding.firstSeenAt,
      ],
    );
    relationCreated =
      insertRelation(
        database,
        input,
        binding.logicalIdentity.assetId,
      );
    bumpArchiveGeneration(
      database,
      binding.firstSeenAt,
    );
    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(
        database,
        "ROLLBACK",
      );
    } catch {
      // Preserve the original candidate-index mutation failure.
    }
    throw error;
  }

  const stored =
    readAsset(
      database,
      binding.logicalIdentity.assetId,
    );
  if (stored === undefined) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "candidate attachment row was not readable after index mutation",
    );
  }
  return Object.freeze({
    attachment:
      asAcceptedAttachment(stored),
    logicalIdentity:
      binding.logicalIdentity,
    assetCreated: true,
    relationCreated,
  });
}

export async function storeAcceptedAttachment(
  database: SqliteDatabasePort,
  filesystem: ArchiveFileSystem,
  input: StoreAcceptedAttachmentInput,
): Promise<StoreAcceptedAttachmentResult> {
  assertInput(input);
  requireRevision(
    database,
    input.conversationId,
    input.revisionNumber,
  );

  const identity = await resolveLogicalIdentity(input);
  const acceptedSha256 = validSha256(input.sha256);
  const existing = readAsset(database, identity.assetId);

  if (existing !== undefined) {
    if (existing.sha256 !== acceptedSha256) {
      markIntegrityState(
        database,
        existing.asset_id,
        "HASH_DRIFT",
        input.firstSeenAt,
      );
      throw new AttachmentStoreError(
        "HASH_DRIFT",
        "stable logical attachment identity produced different bytes; accepted bytes were not overwritten",
      );
    }

    if (!(await filesystem.fileExists(existing.relpath))) {
      markIntegrityState(
        database,
        existing.asset_id,
        "MISSING",
        input.firstSeenAt,
      );
      throw new AttachmentStoreError(
        "ACCEPTED_BYTES_MISSING",
        "accepted attachment bytes are missing from the archive",
      );
    }

    const stagedPath = input.stagedPath ?? null;
    if (stagedPath !== null) {
      await verifyStagedBytes(
        filesystem,
        stagedPath,
        input.byteSize,
        acceptedSha256,
      );
      if (
        !(await filesystem.filesEqual(
          stagedPath,
          existing.relpath,
        ))
      ) {
        markIntegrityState(
          database,
          existing.asset_id,
          "HASH_DRIFT",
          input.firstSeenAt,
        );
        throw new AttachmentStoreError(
          "STAGED_BYTES_MISMATCH",
          "re-observed bytes for an existing logical attachment differ from accepted bytes",
        );
      }
    }

    const relationCreated = addRelationAndBump(
      database,
      input,
      existing.asset_id,
    );
    return Object.freeze({
      disposition:
        stagedPath === null
          ? "reused-logical-without-retrieval"
          : "reused-logical",
      attachment: asAcceptedAttachment(
        readAsset(database, existing.asset_id) ?? existing,
      ),
      logicalIdentity: identity,
      physicalBytesCreated: false,
      relationCreated,
    });
  }

  const stagedPath = input.stagedPath ?? null;
  if (stagedPath === null) {
    throw new AttachmentStoreError(
      "NEW_ATTACHMENT_BYTES_MISSING",
      "new logical attachment cannot be accepted without staged bytes",
    );
  }
  await verifyStagedBytes(
    filesystem,
    stagedPath,
    input.byteSize,
    acceptedSha256,
  );

  const physicalRelpath = physicalAttachmentRelpath({
    sha256: acceptedSha256,
    logicalRelpath: input.logicalRelpath,
    physicalDeduplication: input.physicalDeduplication,
  });

  let physicalBytesCreated = false;
  if (await filesystem.fileExists(physicalRelpath)) {
    if (!input.physicalDeduplication) {
      throw new AttachmentStoreError(
        "PHYSICAL_PATH_CONFLICT",
        "logical attachment path is already occupied and must be collision-resolved before acceptance",
      );
    }
    if (
      !(await filesystem.filesEqual(
        stagedPath,
        physicalRelpath,
      ))
    ) {
      throw new AttachmentStoreError(
        "PHYSICAL_PATH_CONFLICT",
        "content-addressed path exists with different bytes",
      );
    }
  } else {
    await filesystem.copyFile(
      stagedPath,
      physicalRelpath,
      { overwrite: false },
    );
    physicalBytesCreated = true;
    if (
      !(await filesystem.filesEqual(
        stagedPath,
        physicalRelpath,
      ))
    ) {
      throw new AttachmentStoreError(
        "STAGED_BYTES_MISMATCH",
        "accepted physical attachment copy failed readback verification",
      );
    }
  }

  execute(database, "BEGIN IMMEDIATE");
  let relationCreated = false;
  try {
    execute(
      database,
      `INSERT INTO assets(
       asset_id,
       provider_id,
       fallback_identity,
       display_name,
       mime_type,
       byte_size,
       sha256,
       relpath,
       first_seen_at,
       integrity_state
     ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'VERIFIED')`,
      [
        identity.assetId,
        identity.providerId,
        identity.fallbackIdentity,
        input.originalFilename,
        input.mimeType,
        input.byteSize,
        acceptedSha256,
        physicalRelpath,
        input.firstSeenAt,
      ],
    );
    relationCreated = insertRelation(
      database,
      input,
      identity.assetId,
    );
    bumpArchiveGeneration(database, input.firstSeenAt);
    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve original failure. Extra unreferenced physical bytes are safer
      // than deleting a potentially reusable content-addressed object.
    }
    throw error;
  }

  const stored = readAsset(database, identity.assetId);
  if (stored === undefined) {
    throw new AttachmentStoreError(
      "INVALID_INPUT",
      "accepted attachment row was not readable after commit",
    );
  }

  return Object.freeze({
    disposition: physicalBytesCreated
      ? "stored-new-logical-and-physical"
      : "stored-new-logical-reused-physical",
    attachment: asAcceptedAttachment(stored),
    logicalIdentity: identity,
    physicalBytesCreated,
    relationCreated,
  });
}

export function readAcceptedAttachment(
  database: SqliteDatabasePort,
  assetId: string,
): AcceptedAttachmentRecord | null {
  const row = readAsset(
    database,
    nonEmpty(assetId, "assetId"),
  );
  return row === undefined ? null : asAcceptedAttachment(row);
}
