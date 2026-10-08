import { SEMANTIC_SCHEMA_VERSION } from "../interop/archive-system/model.js";
import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "./archive-index.js";

export type SemanticQueueState =
  | "MISSING"
  | "PENDING"
  | "CLAIMED"
  | "CURRENT"
  | "STALE"
  | "FAILED"
  | "BLOCKED";

export type SemanticWorkDisplayState =
  | SemanticQueueState
  | "LAGGING";

export interface SemanticLevels {
  readonly R0: string | null;
  readonly R1: string | null;
  readonly R2: string | null;
  readonly R3: string | null;
  readonly R4: string | null;
}

export interface SemanticWriteProvenance {
  readonly methodologyId: string;
  readonly sourceType: string;
  readonly sourceId: string;
  readonly sourceRevision: string | null;
  readonly modelId: string | null;
  readonly generatedAt: string;
  readonly verifiedAt: string;
  readonly details: Readonly<Record<string, unknown>>;
}

export interface SemanticWriteEnvelope {
  readonly schemaVersion: typeof SEMANTIC_SCHEMA_VERSION;
  readonly conversationId: string;
  readonly acceptedRevision: number;
  readonly sourceFingerprint: string;
  readonly producer: string;
  readonly provenance: SemanticWriteProvenance;
  readonly levels: SemanticLevels;
}

export interface SemanticRecordView {
  readonly conversationId: string;
  readonly acceptedRevision: number;
  readonly semanticRevision: number;
  readonly state: "CURRENT" | "STALE";
  readonly levels: SemanticLevels;
  readonly sourceRawSha256: string;
  readonly sourceFingerprint: string;
  readonly methodologyId: string;
  readonly modelId: string | null;
  readonly generatedAt: string;
  readonly verifiedAt: string | null;
}

export interface SemanticWorkStatus {
  readonly conversationId: string;
  readonly currentAcceptedRevision: number;
  readonly currentSourceFingerprint: string;
  readonly currentRawSha256: string;
  readonly latestDerivedAcceptedRevision: number | null;
  readonly latestSemanticRevision: number | null;
  readonly semanticLagIncrements: number;
  readonly workState: SemanticWorkDisplayState;
  readonly queueState: SemanticQueueState;
  readonly failureCode: string | null;
  readonly claimedBy: string | null;
  readonly leaseExpiresAt: string | null;
  readonly currentSemantic: SemanticRecordView | null;
}

export interface EnsureSemanticWorkSlotInput {
  readonly conversationId: string;
  readonly acceptedRevision: number;
  readonly detectedAt: string;
  readonly state?: "MISSING" | "PENDING";
  readonly reason?: string;
  readonly priority?: number;
  readonly sourceFingerprint?: string;
}

export interface RegisterAcceptedSemanticRevisionInput {
  readonly conversationId: string;
  readonly acceptedRevision: number;
  readonly sourceFingerprint: string;
  readonly detectedAt: string;
  readonly reason?: string;
}

export interface ClaimSemanticWorkInput {
  readonly conversationId: string;
  readonly acceptedRevision: number;
  readonly sourceFingerprint: string;
  readonly claimedBy: string;
  readonly claimedAt: string;
  readonly leaseExpiresAt: string;
}

export interface MarkSemanticWorkFailureInput {
  readonly conversationId: string;
  readonly acceptedRevision: number;
  readonly sourceFingerprint: string;
  readonly state: "FAILED" | "BLOCKED";
  readonly occurredAt: string;
  readonly failureCode: string;
  readonly reason: string;
}

interface RevisionBindingRow {
  readonly conversation_id: string;
  readonly revision_no: number | bigint;
  readonly raw_sha256: string;
  readonly source_fingerprint: string;
  readonly current_revision: number | bigint;
}

interface QueueRow {
  readonly state: SemanticQueueState;
  readonly failure_code: string | null;
  readonly last_attempt_at: string | null;
  readonly claimed_by: string | null;
  readonly lease_expires_at: string | null;
}

interface SemanticRecordRow {
  readonly conversation_id: string;
  readonly revision_no: number | bigint;
  readonly semantic_revision: number | bigint;
  readonly state: string;
  readonly r0: string | null;
  readonly r1: string | null;
  readonly r2: string | null;
  readonly r3: string | null;
  readonly r4: string | null;
  readonly source_raw_sha256: string;
  readonly source_fingerprint: string;
  readonly methodology_id: string;
  readonly model_id: string | null;
  readonly generated_at: string;
  readonly verified_at: string | null;
}

export class SemanticWorkError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "UNSUPPORTED_SCHEMA"
    | "REVISION_NOT_FOUND"
    | "SOURCE_FINGERPRINT_MISMATCH"
    | "PROVENANCE_REQUIRED"
    | "DETERMINISTIC_FIELD_MUTATION"
    | "INVALID_STATE"
    | "CLAIM_REQUIRED"
    | "CLAIM_OWNER_MISMATCH"
    | "CLAIM_EXPIRED"
    | "POST_WRITE_VALIDATION_FAILED";

  constructor(
    code: SemanticWorkError["code"],
    message: string,
  ) {
    super(message);
    this.name = "SemanticWorkError";
    this.code = code;
  }
}

const SEMANTIC_TOP_LEVEL_FIELDS = new Set([
  "schemaVersion",
  "conversationId",
  "acceptedRevision",
  "sourceFingerprint",
  "producer",
  "provenance",
  "levels",
]);

const SEMANTIC_LEVEL_FIELDS = new Set([
  "R0",
  "R1",
  "R2",
  "R3",
  "R4",
]);

const SEMANTIC_PROVENANCE_FIELDS = new Set([
  "methodologyId",
  "sourceType",
  "sourceId",
  "sourceRevision",
  "modelId",
  "generatedAt",
  "verifiedAt",
  "details",
]);

const DETERMINISTIC_WRITE_FIELDS = new Set([
  "revision",
  "revisionNo",
  "rawSha256",
  "rawPath",
  "normalizedSha256",
  "canonicalPath",
  "conversationPath",
  "completenessState",
  "verificationState",
  "runId",
  "commitId",
  "acceptedAt",
  "sourceClass",
  "acceptanceClass",
  "acceptanceReason",
]);

function numberValue(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function assertNonEmpty(value: string, label: string): void {
  if (value.trim().length === 0) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
}

function timestampMs(
  value: string,
  label: string,
): number {
  assertNonEmpty(value, label);
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      label + " must be a valid ISO-compatible timestamp",
    );
  }
  return parsed;
}

function assertPositiveRevision(
  value: number,
  label = "acceptedRevision",
): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      label + " must be a positive safe integer",
    );
  }
}

function assertPriority(value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "priority must be a safe integer",
    );
  }
}

function assertExactKeys(
  value: object,
  allowed: ReadonlySet<string>,
  label: string,
): void {
  for (const key of Object.keys(value)) {
    if (allowed.has(key)) {
      continue;
    }
    if (DETERMINISTIC_WRITE_FIELDS.has(key)) {
      throw new SemanticWorkError(
        "DETERMINISTIC_FIELD_MUTATION",
        "semantic writes cannot include deterministic field " + key,
      );
    }
    throw new SemanticWorkError(
      "INVALID_INPUT",
      label + " contains unsupported field " + key,
    );
  }
}

function assertLevels(levels: SemanticLevels): void {
  if (
    typeof levels !== "object" ||
    levels === null
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "levels must be an object",
    );
  }
  assertExactKeys(levels, SEMANTIC_LEVEL_FIELDS, "levels");

  for (const level of SEMANTIC_LEVEL_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(levels, level)) {
      throw new SemanticWorkError(
        "INVALID_INPUT",
        "levels must include " + level,
      );
    }
    const value = levels[level as keyof SemanticLevels];
    if (value !== null && typeof value !== "string") {
      throw new SemanticWorkError(
        "INVALID_INPUT",
        level + " must be string or null",
      );
    }
  }

  if (
    Array.from(SEMANTIC_LEVEL_FIELDS).every(
      (level) =>
        levels[level as keyof SemanticLevels] === null,
    )
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "a completed semantic write must contain at least one R0-R4 value",
    );
  }
}

function assertProvenance(
  provenance: SemanticWriteProvenance,
): void {
  if (
    typeof provenance !== "object" ||
    provenance === null
  ) {
    throw new SemanticWorkError(
      "PROVENANCE_REQUIRED",
      "semantic provenance is required",
    );
  }
  assertExactKeys(
    provenance,
    SEMANTIC_PROVENANCE_FIELDS,
    "provenance",
  );
  assertNonEmpty(provenance.methodologyId, "methodologyId");
  assertNonEmpty(provenance.sourceType, "sourceType");
  assertNonEmpty(provenance.sourceId, "sourceId");
  assertNonEmpty(provenance.generatedAt, "generatedAt");
  assertNonEmpty(provenance.verifiedAt, "verifiedAt");

  if (
    provenance.sourceRevision !== null &&
    typeof provenance.sourceRevision !== "string"
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "sourceRevision must be string or null",
    );
  }
  if (
    provenance.modelId !== null &&
    typeof provenance.modelId !== "string"
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "modelId must be string or null",
    );
  }
  if (
    typeof provenance.details !== "object" ||
    provenance.details === null ||
    Array.isArray(provenance.details)
  ) {
    throw new SemanticWorkError(
      "PROVENANCE_REQUIRED",
      "provenance.details must be an object",
    );
  }
}

function jsonDetails(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "provenance details must be JSON-serializable",
    );
  }
}

function revisionBinding(
  database: SqliteDatabasePort,
  conversationId: string,
  acceptedRevision: number,
): RevisionBindingRow {
  const row = queryRows<RevisionBindingRow>(
    database,
    `SELECT
       r.conversation_id,
       r.revision_no,
       r.raw_sha256,
       r.source_fingerprint,
       c.current_revision
     FROM conversation_revisions AS r
     JOIN conversations AS c
       ON c.conversation_id = r.conversation_id
     WHERE r.conversation_id = ?1
       AND r.revision_no = ?2`,
    [conversationId, acceptedRevision],
  )[0];

  if (row === undefined) {
    throw new SemanticWorkError(
      "REVISION_NOT_FOUND",
      "accepted conversation revision does not exist",
    );
  }
  return row;
}

function requireBinding(
  database: SqliteDatabasePort,
  conversationId: string,
  acceptedRevision: number,
  sourceFingerprint: string,
): RevisionBindingRow {
  assertNonEmpty(conversationId, "conversationId");
  assertPositiveRevision(acceptedRevision);
  assertNonEmpty(sourceFingerprint, "sourceFingerprint");
  const binding = revisionBinding(
    database,
    conversationId,
    acceptedRevision,
  );
  if (binding.source_fingerprint !== sourceFingerprint) {
    throw new SemanticWorkError(
      "SOURCE_FINGERPRINT_MISMATCH",
      "semantic source fingerprint does not match the accepted revision",
    );
  }
  return binding;
}

function queueRow(
  database: SqliteDatabasePort,
  conversationId: string,
  revisionNo: number,
): QueueRow | undefined {
  return queryRows<QueueRow>(
    database,
    `SELECT state, failure_code, last_attempt_at, claimed_by, lease_expires_at
     FROM semantic_work_queue
     WHERE conversation_id = ?1
       AND revision_no = ?2`,
    [conversationId, revisionNo],
  )[0];
}

function semanticRecordView(
  row: SemanticRecordRow,
): SemanticRecordView {
  const state =
    row.state === "CURRENT" ? "CURRENT" : "STALE";
  return Object.freeze({
    conversationId: row.conversation_id,
    acceptedRevision: numberValue(row.revision_no),
    semanticRevision: numberValue(row.semantic_revision),
    state,
    levels: Object.freeze({
      R0: row.r0,
      R1: row.r1,
      R2: row.r2,
      R3: row.r3,
      R4: row.r4,
    }),
    sourceRawSha256: row.source_raw_sha256,
    sourceFingerprint: row.source_fingerprint,
    methodologyId: row.methodology_id,
    modelId: row.model_id,
    generatedAt: row.generated_at,
    verifiedAt: row.verified_at,
  });
}

function latestSemanticForRevision(
  database: SqliteDatabasePort,
  conversationId: string,
  revisionNo: number,
): SemanticRecordView | null {
  const row = queryRows<SemanticRecordRow>(
    database,
    `SELECT *
     FROM semantic_records
     WHERE conversation_id = ?1
       AND revision_no = ?2
     ORDER BY semantic_revision DESC
     LIMIT 1`,
    [conversationId, revisionNo],
  )[0];
  return row === undefined ? null : semanticRecordView(row);
}

export function ensureSemanticWorkSlot(
  database: SqliteDatabasePort,
  input: EnsureSemanticWorkSlotInput,
): SemanticQueueState {
  assertNonEmpty(input.conversationId, "conversationId");
  assertPositiveRevision(input.acceptedRevision);
  assertNonEmpty(input.detectedAt, "detectedAt");
  const state = input.state ?? "MISSING";
  const reason =
    input.reason ??
    (state === "PENDING"
      ? "accepted revision queued for R0-R4 derivation"
      : "accepted revision has no R0-R4 derivation");
  const priority = input.priority ?? 0;
  assertPriority(priority);
  assertNonEmpty(reason, "reason");

  const binding = revisionBinding(
    database,
    input.conversationId,
    input.acceptedRevision,
  );
  if (
    input.sourceFingerprint !== undefined &&
    binding.source_fingerprint !== input.sourceFingerprint
  ) {
    throw new SemanticWorkError(
      "SOURCE_FINGERPRINT_MISMATCH",
      "semantic work slot source fingerprint does not match accepted revision",
    );
  }

  execute(
    database,
    `INSERT INTO semantic_work_queue(
       conversation_id,
       revision_no,
       state,
       priority,
       reason,
       detected_at,
       last_attempt_at,
       failure_code,
       claimed_by,
       lease_expires_at
     ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, NULL, NULL)
     ON CONFLICT(conversation_id, revision_no) DO NOTHING`,
    [
      input.conversationId,
      input.acceptedRevision,
      state,
      priority,
      reason,
      input.detectedAt,
    ],
  );

  return (
    queueRow(
      database,
      input.conversationId,
      input.acceptedRevision,
    )?.state ?? state
  );
}

export function synchronizeMissingSemanticWorkSlots(
  database: SqliteDatabasePort,
  detectedAt: string,
): number {
  assertNonEmpty(detectedAt, "detectedAt");

  const before = queryRows<{ count: number | bigint }>(
    database,
    "SELECT COUNT(*) AS count FROM semantic_work_queue",
  )[0];
  const beforeCount = numberValue(before?.count ?? 0);

  execute(
    database,
    `INSERT OR IGNORE INTO semantic_work_queue(
       conversation_id,
       revision_no,
       state,
       priority,
       reason,
       detected_at
     )
     SELECT
       r.conversation_id,
       r.revision_no,
       'MISSING',
       0,
       'accepted revision has no R0-R4 derivation',
       ?1
     FROM conversation_revisions AS r`,
    [detectedAt],
  );

  const after = queryRows<{ count: number | bigint }>(
    database,
    "SELECT COUNT(*) AS count FROM semantic_work_queue",
  )[0];
  return numberValue(after?.count ?? 0) - beforeCount;
}

export function registerAcceptedSemanticRevision(
  database: SqliteDatabasePort,
  input: RegisterAcceptedSemanticRevisionInput,
): void {
  requireBinding(
    database,
    input.conversationId,
    input.acceptedRevision,
    input.sourceFingerprint,
  );
  assertNonEmpty(input.detectedAt, "detectedAt");
  const reason =
    input.reason ??
    "new accepted revision requires R0-R4 derivation";
  assertNonEmpty(reason, "reason");

  execute(
    database,
    `UPDATE semantic_records
     SET state = 'STALE'
     WHERE conversation_id = ?1
       AND revision_no < ?2
       AND state = 'CURRENT'`,
    [input.conversationId, input.acceptedRevision],
  );
  execute(
    database,
    `UPDATE semantic_work_queue
     SET state = 'STALE',
         reason = 'historical semantics retained for superseded accepted revision',
         claimed_by = NULL,
         lease_expires_at = NULL
     WHERE conversation_id = ?1
       AND revision_no < ?2
       AND state = 'CURRENT'`,
    [input.conversationId, input.acceptedRevision],
  );

  execute(
    database,
    `INSERT INTO semantic_work_queue(
       conversation_id,
       revision_no,
       state,
       priority,
       reason,
       detected_at,
       last_attempt_at,
       failure_code,
       claimed_by,
       lease_expires_at
     ) VALUES(?1, ?2, 'PENDING', 0, ?3, ?4, NULL, NULL, NULL, NULL)
     ON CONFLICT(conversation_id, revision_no) DO UPDATE SET
       state = CASE
         WHEN semantic_work_queue.state IN ('MISSING', 'PENDING', 'STALE')
           THEN 'PENDING'
         ELSE semantic_work_queue.state
       END,
       reason = excluded.reason,
       detected_at = excluded.detected_at,
       failure_code = CASE
         WHEN semantic_work_queue.state IN ('MISSING', 'PENDING', 'STALE')
           THEN NULL
         ELSE semantic_work_queue.failure_code
       END`,
    [
      input.conversationId,
      input.acceptedRevision,
      reason,
      input.detectedAt,
    ],
  );
}

export function claimSemanticWork(
  database: SqliteDatabasePort,
  input: ClaimSemanticWorkInput,
  claimObservedAt: string,
): void {
  requireBinding(
    database,
    input.conversationId,
    input.acceptedRevision,
    input.sourceFingerprint,
  );
  assertNonEmpty(input.claimedBy, "claimedBy");
  const claimedAtMs = timestampMs(
    input.claimedAt,
    "claimedAt",
  );
  const claimObservedAtMs = timestampMs(
    claimObservedAt,
    "claimObservedAt",
  );
  const leaseExpiresAtMs = timestampMs(
    input.leaseExpiresAt,
    "leaseExpiresAt",
  );
  if (
    claimedAtMs > claimObservedAtMs ||
    leaseExpiresAtMs <= claimObservedAtMs
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "claim timestamps must satisfy claimedAt <= claimObservedAt < leaseExpiresAt",
    );
  }

  ensureSemanticWorkSlot(database, {
    conversationId: input.conversationId,
    acceptedRevision: input.acceptedRevision,
    sourceFingerprint: input.sourceFingerprint,
    detectedAt: input.claimedAt,
    state: "PENDING",
  });

  const existing = queueRow(
    database,
    input.conversationId,
    input.acceptedRevision,
  );
  if (existing?.state === "CLAIMED") {
    if (
      existing.lease_expires_at === null ||
      timestampMs(
        existing.lease_expires_at,
        "existing leaseExpiresAt",
      ) > claimObservedAtMs
    ) {
      throw new SemanticWorkError(
        "INVALID_STATE",
        "semantic work is already claimed by an unexpired producer lease",
      );
    }
  }

  execute(
    database,
    `UPDATE semantic_work_queue
     SET state = 'CLAIMED',
         reason = 'authorized semantic producer claimed work',
         last_attempt_at = ?1,
         failure_code = NULL,
         claimed_by = ?2,
         lease_expires_at = ?3
     WHERE conversation_id = ?4
       AND revision_no = ?5`,
    [
      claimObservedAt,
      input.claimedBy,
      input.leaseExpiresAt,
      input.conversationId,
      input.acceptedRevision,
    ],
  );
}

export function markSemanticWorkFailure(
  database: SqliteDatabasePort,
  input: MarkSemanticWorkFailureInput,
): void {
  requireBinding(
    database,
    input.conversationId,
    input.acceptedRevision,
    input.sourceFingerprint,
  );
  assertNonEmpty(input.occurredAt, "occurredAt");
  assertNonEmpty(input.failureCode, "failureCode");
  assertNonEmpty(input.reason, "reason");

  ensureSemanticWorkSlot(database, {
    conversationId: input.conversationId,
    acceptedRevision: input.acceptedRevision,
    sourceFingerprint: input.sourceFingerprint,
    detectedAt: input.occurredAt,
    state: "PENDING",
  });

  execute(
    database,
    `UPDATE semantic_work_queue
     SET state = ?1,
         reason = ?2,
         last_attempt_at = ?3,
         failure_code = ?4,
         claimed_by = NULL,
         lease_expires_at = NULL
     WHERE conversation_id = ?5
       AND revision_no = ?6`,
    [
      input.state,
      input.reason,
      input.occurredAt,
      input.failureCode,
      input.conversationId,
      input.acceptedRevision,
    ],
  );
}

function validateSemanticWriteEnvelope(
  input: SemanticWriteEnvelope,
): void {
  if (
    typeof input !== "object" ||
    input === null
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "semantic write envelope must be an object",
    );
  }
  assertExactKeys(
    input,
    SEMANTIC_TOP_LEVEL_FIELDS,
    "semantic write envelope",
  );
  if (input.schemaVersion !== SEMANTIC_SCHEMA_VERSION) {
    throw new SemanticWorkError(
      "UNSUPPORTED_SCHEMA",
      "unsupported semantic schema version",
    );
  }
  assertNonEmpty(input.conversationId, "conversationId");
  assertPositiveRevision(input.acceptedRevision);
  assertNonEmpty(input.sourceFingerprint, "sourceFingerprint");
  assertNonEmpty(input.producer, "producer");
  assertProvenance(input.provenance);
  assertLevels(input.levels);
}

function withImmediateTransaction<T>(
  database: SqliteDatabasePort,
  operation: () => T,
): T {
  execute(database, "BEGIN IMMEDIATE");
  try {
    const result = operation();
    execute(database, "COMMIT");
    return result;
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve the original failure.
    }
    throw error;
  }
}

function assertAuthorizedSemanticClaim(
  database: SqliteDatabasePort,
  input: SemanticWriteEnvelope,
  writeObservedAt: string,
): void {
  const claim = queueRow(
    database,
    input.conversationId,
    input.acceptedRevision,
  );
  if (
    claim?.state !== "CLAIMED" ||
    claim.claimed_by === null ||
    claim.last_attempt_at === null ||
    claim.lease_expires_at === null
  ) {
    throw new SemanticWorkError(
      "CLAIM_REQUIRED",
      "semantic write requires an active claimed work slot",
    );
  }
  if (claim.claimed_by !== input.producer) {
    throw new SemanticWorkError(
      "CLAIM_OWNER_MISMATCH",
      "semantic write producer does not match the active claim owner",
    );
  }

  const claimedAtMs = timestampMs(
    claim.last_attempt_at,
    "claim lastAttemptAt",
  );
  const leaseExpiresAtMs = timestampMs(
    claim.lease_expires_at,
    "claim leaseExpiresAt",
  );
  const generatedAtMs = timestampMs(
    input.provenance.generatedAt,
    "generatedAt",
  );
  const verifiedAtMs = timestampMs(
    input.provenance.verifiedAt,
    "verifiedAt",
  );
  const writeObservedAtMs = timestampMs(
    writeObservedAt,
    "writeObservedAt",
  );

  if (leaseExpiresAtMs <= claimedAtMs) {
    throw new SemanticWorkError(
      "INVALID_STATE",
      "semantic work claim has an invalid lease interval",
    );
  }
  if (
    generatedAtMs < claimedAtMs ||
    verifiedAtMs < generatedAtMs ||
    writeObservedAtMs < verifiedAtMs
  ) {
    throw new SemanticWorkError(
      "INVALID_INPUT",
      "semantic generated/verified/write timestamps must fall after claim acquisition in chronological order",
    );
  }
  if (writeObservedAtMs >= leaseExpiresAtMs) {
    throw new SemanticWorkError(
      "CLAIM_EXPIRED",
      "semantic work claim expired before the host-observed write time",
    );
  }
}

export function writeSemanticRecord(
  database: SqliteDatabasePort,
  input: SemanticWriteEnvelope,
  writeObservedAt: string,
): SemanticRecordView {
  validateSemanticWriteEnvelope(input);
  const binding = requireBinding(
    database,
    input.conversationId,
    input.acceptedRevision,
    input.sourceFingerprint,
  );
  const currentAcceptedRevision = numberValue(
    binding.current_revision,
  );
  const isCurrentTarget =
    currentAcceptedRevision === input.acceptedRevision;

  const recordState = isCurrentTarget
    ? ("CURRENT" as const)
    : ("STALE" as const);

  return withImmediateTransaction(database, () => {
    assertAuthorizedSemanticClaim(
      database,
      input,
      writeObservedAt,
    );
    const maxRow = queryRows<{
      max_revision: number | bigint | null;
    }>(
      database,
      `SELECT MAX(semantic_revision) AS max_revision
       FROM semantic_records
       WHERE conversation_id = ?1
         AND revision_no = ?2`,
      [input.conversationId, input.acceptedRevision],
    )[0];
    const nextSemanticRevision =
      numberValue(maxRow?.max_revision ?? 0) + 1;

    if (isCurrentTarget) {
      execute(
        database,
        `UPDATE semantic_records
         SET state = 'STALE'
         WHERE conversation_id = ?1
           AND state = 'CURRENT'`,
        [input.conversationId],
      );
      execute(
        database,
        `UPDATE semantic_work_queue
         SET state = 'STALE',
             reason = 'historical semantics retained for superseded semantic write'
         WHERE conversation_id = ?1
           AND revision_no <> ?2
           AND state = 'CURRENT'`,
        [input.conversationId, input.acceptedRevision],
      );
    }

    execute(
      database,
      `INSERT INTO semantic_records(
       conversation_id,
       revision_no,
       semantic_revision,
       state,
       r0,
       r1,
       r2,
       r3,
       r4,
       source_raw_sha256,
       source_fingerprint,
       methodology_id,
       model_id,
       generated_at,
       verified_at
     ) VALUES(
       ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
       ?10, ?11, ?12, ?13, ?14, ?15
     )`,
      [
        input.conversationId,
        input.acceptedRevision,
        nextSemanticRevision,
        recordState,
        input.levels.R0,
        input.levels.R1,
        input.levels.R2,
        input.levels.R3,
        input.levels.R4,
        binding.raw_sha256,
        input.sourceFingerprint,
        input.provenance.methodologyId,
        input.provenance.modelId,
        input.provenance.generatedAt,
        input.provenance.verifiedAt,
      ],
    );

    execute(
      database,
      `INSERT INTO semantic_provenance(
       conversation_id,
       revision_no,
       semantic_revision,
       source_type,
       source_id,
       source_revision,
       source_fingerprint,
       details_json
     ) VALUES(?1, ?2, ?3, 'producer', ?4, NULL, ?5, ?6)`,
      [
        input.conversationId,
        input.acceptedRevision,
        nextSemanticRevision,
        input.producer,
        input.sourceFingerprint,
        jsonDetails({
          role: "semantic-producer",
          producer: input.producer,
        }),
      ],
    );

    execute(
      database,
      `INSERT INTO semantic_provenance(
       conversation_id,
       revision_no,
       semantic_revision,
       source_type,
       source_id,
       source_revision,
       source_fingerprint,
       details_json
     ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
      [
        input.conversationId,
        input.acceptedRevision,
        nextSemanticRevision,
        input.provenance.sourceType,
        input.provenance.sourceId,
        input.provenance.sourceRevision,
        input.sourceFingerprint,
        jsonDetails({
          ...input.provenance.details,
          producer: input.producer,
          methodologyId: input.provenance.methodologyId,
          modelId: input.provenance.modelId,
          generatedAt: input.provenance.generatedAt,
          verifiedAt: input.provenance.verifiedAt,
        }),
      ],
    );

    execute(
      database,
      `INSERT INTO semantic_work_queue(
       conversation_id,
       revision_no,
       state,
       priority,
       reason,
       detected_at,
       last_attempt_at,
       failure_code,
       claimed_by,
       lease_expires_at
     ) VALUES(
       ?1, ?2, ?3, 0, ?4, ?5, ?6, NULL, NULL, NULL
     )
     ON CONFLICT(conversation_id, revision_no) DO UPDATE SET
       state = excluded.state,
       reason = excluded.reason,
       last_attempt_at = excluded.last_attempt_at,
       failure_code = NULL,
       claimed_by = NULL,
       lease_expires_at = NULL`,
      [
        input.conversationId,
        input.acceptedRevision,
        recordState,
        isCurrentTarget
          ? "R0-R4 semantic projection is current for accepted source binding"
          : "R0-R4 semantic projection retained as historical revision semantics",
        input.provenance.generatedAt,
        input.provenance.verifiedAt,
      ],
    );

    const stored = latestSemanticForRevision(
      database,
      input.conversationId,
      input.acceptedRevision,
    );
    if (
      stored === null ||
      stored.semanticRevision !== nextSemanticRevision ||
      stored.sourceRawSha256 !== binding.raw_sha256 ||
      stored.sourceFingerprint !== input.sourceFingerprint ||
      stored.state !== recordState
    ) {
      throw new SemanticWorkError(
        "POST_WRITE_VALIDATION_FAILED",
        "semantic post-write readback did not match the accepted source binding",
      );
    }
    return stored;
  });
}

export function readSemanticWorkStatus(
  database: SqliteDatabasePort,
  conversationId: string,
): SemanticWorkStatus {
  assertNonEmpty(conversationId, "conversationId");

  const current = queryRows<{
    current_revision: number | bigint;
    raw_sha256: string;
    source_fingerprint: string;
  }>(
    database,
    `SELECT
       c.current_revision,
       r.raw_sha256,
       r.source_fingerprint
     FROM conversations AS c
     JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = c.current_revision
     WHERE c.conversation_id = ?1`,
    [conversationId],
  )[0];
  if (current === undefined) {
    throw new SemanticWorkError(
      "REVISION_NOT_FOUND",
      "conversation has no current accepted revision",
    );
  }

  const currentRevision = numberValue(
    current.current_revision,
  );
  const currentSemantic = latestSemanticForRevision(
    database,
    conversationId,
    currentRevision,
  );
  const latest = queryRows<{
    revision_no: number | bigint;
    semantic_revision: number | bigint;
  }>(
    database,
    `SELECT revision_no, semantic_revision
     FROM semantic_records
     WHERE conversation_id = ?1
     ORDER BY revision_no DESC, semantic_revision DESC
     LIMIT 1`,
    [conversationId],
  )[0];
  const latestDerivedAcceptedRevision =
    latest === undefined
      ? null
      : numberValue(latest.revision_no);
  const latestSemanticRevision =
    latest === undefined
      ? null
      : numberValue(latest.semantic_revision);
  const lag =
    latestDerivedAcceptedRevision === null
      ? currentRevision
      : Math.max(
          0,
          currentRevision - latestDerivedAcceptedRevision,
        );

  const queue =
    queueRow(database, conversationId, currentRevision) ??
    Object.freeze({
      state: "MISSING" as const,
      failure_code: null,
      last_attempt_at: null,
      claimed_by: null,
      lease_expires_at: null,
    });

  let workState: SemanticWorkDisplayState;
  if (
    queue.state === "FAILED" ||
    queue.state === "BLOCKED" ||
    queue.state === "CLAIMED"
  ) {
    workState = queue.state;
  } else if (
    currentSemantic?.state === "CURRENT" &&
    currentSemantic.sourceFingerprint ===
      current.source_fingerprint
  ) {
    workState = "CURRENT";
  } else if (lag > 0 && latestDerivedAcceptedRevision !== null) {
    workState = "LAGGING";
  } else if (
    queue.state === "PENDING" ||
    queue.state === "MISSING"
  ) {
    workState = queue.state;
  } else {
    workState = "MISSING";
  }

  return Object.freeze({
    conversationId,
    currentAcceptedRevision: currentRevision,
    currentSourceFingerprint: current.source_fingerprint,
    currentRawSha256: current.raw_sha256,
    latestDerivedAcceptedRevision,
    latestSemanticRevision,
    semanticLagIncrements: lag,
    workState,
    queueState: queue.state,
    failureCode: queue.failure_code,
    claimedBy: queue.claimed_by,
    leaseExpiresAt: queue.lease_expires_at,
    currentSemantic:
      currentSemantic?.state === "CURRENT"
        ? currentSemantic
        : null,
  });
}

export function listSemanticHistory(
  database: SqliteDatabasePort,
  conversationId: string,
): readonly SemanticRecordView[] {
  assertNonEmpty(conversationId, "conversationId");
  return Object.freeze(
    queryRows<SemanticRecordRow>(
      database,
      `SELECT *
       FROM semantic_records
       WHERE conversation_id = ?1
       ORDER BY revision_no ASC, semantic_revision ASC`,
      [conversationId],
    ).map(semanticRecordView),
  );
}
