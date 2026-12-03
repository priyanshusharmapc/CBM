import {
  execute,
  queryRows,
  readArchiveIndexState,
  type ArchiveIndexState,
  type SqliteDatabasePort,
} from "./archive-index.js";
import {
  applyAcceptedAttachmentIndexBinding,
  readAcceptedAttachment,
  type AcceptedAttachmentIndexBinding,
  type AcceptedAttachmentRecord,
} from "../archive/attachment-store.js";
import type {
  ConversationTransactionState,
} from "../archive/conversation-transaction.js";
import type {
  CollisionResolutionRecord,
} from "../archive/collision-resolver.js";
import {
  listProblems,
  type ProblemRecord,
} from "./problem-registry.js";
import {
  readSemanticWorkStatus,
  type SemanticWorkStatus,
} from "./semantic-work.js";
import {
  bindRunForensicLogArtifacts,
  type RunForensicLogBinding,
} from "../logging/run-log-index.js";
import {
  readConversationLedgerMetrics,
  recordAcceptedRevisionLedger,
  recordInitialAcceptedRevisionLedger,
  recordRejectedCandidate,
  recordUnchangedConversationCheck,
  RevisionLedgerError,
  type ConversationLedgerMetrics,
  type RecordAcceptedRevisionLedgerInput,
  type RecordInitialAcceptedRevisionInput,
  type RecordRejectedCandidateInput,
  type RecordUnchangedConversationCheckInput,
} from "./revision-ledger.js";

export const PRODUCTION_INDEX_OPERATIONS_VERSION =
  "production-index-1" as const;

export interface ProductionArchiveRunStart {
  readonly runId: string;
  readonly mode: string;
  readonly startedAt: string;
  readonly scopeJson: string;
  readonly settingsFingerprint: string;
}

export interface ProductionArchiveRunScopeUpdate {
  readonly runId: string;
  readonly scopeJson: string;
}

export interface ProductionArchiveRunFinish {
  readonly runId: string;
  readonly endedAt: string;
  readonly status:
    | "COMPLETED"
    | "PARTIAL"
    | "FAILED"
    | "CANCELLED";
}

export interface ProductionRunItemAttemptStart {
  readonly runId: string;
  readonly conversationId: string;
}

export interface ProductionRunItemAttemptSettlement {
  readonly runId: string;
  readonly conversationId: string;
  readonly status:
    | "REJECTED"
    | "UNAVAILABLE"
    | "FAILED"
    | "CANCELLED";
  readonly candidateClass: string | null;
  readonly errorCode: string | null;
}

export interface ProductionRunItemAttemptState {
  readonly runId: string;
  readonly conversationId: string;
  readonly status: string;
  readonly candidateClass: string | null;
  readonly attemptCount: number;
  readonly errorCode: string | null;
  readonly commitId: string | null;
}

export interface ProductionRunHistoryEntry {
  readonly runId: string;
  readonly mode: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly status: string;
  readonly summaryRelpath: string | null;
  readonly forensicManifestRelpath: string | null;
  /** Round 5: durable run_items count per status (ACCEPTED_NEW, CANCELLED, ...). */
  readonly itemStatusCounts: Readonly<Record<string, number>>;
}


export type ProductionAttachmentIndexState =
  AcceptedAttachmentRecord;

export interface ProductionProjectSourceIndexInput {
  readonly sourceId: string;
  readonly projectId: string;
  readonly providerId: string | null;
  readonly projectDisplayName: string;
  readonly projectCanonicalRelpath: string;
  readonly displayName: string;
  readonly mimeType: string | null;
  readonly byteSize: number;
  readonly sha256: string;
  readonly relpath: string;
  readonly observedAt: string;
  readonly integrityState: "VERIFIED";
}

export interface ProductionProjectSourceIndexState {
  readonly sourceId: string;
  readonly projectId: string;
  readonly providerId: string | null;
  readonly displayName: string;
  readonly mimeType: string | null;
  readonly byteSize: number | null;
  readonly sha256: string | null;
  readonly relpath: string;
  readonly firstSeenAt: string | null;
  readonly integrityState: string;
}

export interface ProductionConversationAttachmentEvidence
  extends AcceptedAttachmentRecord {
  readonly sourceMessageId: string | null;
  readonly sourceEventPath: string | null;
  readonly occurrenceOrdinal: number;
}

export interface PersistProductionCollisionResolutionInput {
  readonly collisionId: string;
  readonly runId: string;
  readonly record:
    CollisionResolutionRecord;
  readonly createdAt: string;
}


export interface ProductionConversationIndexState {
  readonly conversationId: string;
  readonly projectId: string | null;
  readonly displayTitle: string;
  readonly canonicalRelpath: string;
  readonly sourceScope: string;
  readonly currentRevision: number;
  readonly currentRawSha256: string | null;
  readonly currentNormalizedSha256: string | null;
  /**
   * Null when the accepted set predates output format recording (3.0.0).
   * Absent only on callers that did not project the column.
   */
  readonly outputFormatVersion?: number | null;
  readonly completenessState: string;
  readonly status: string;
  readonly isStarred: boolean | null;
  readonly isArchived: boolean | null;
  readonly isPinned: boolean | null;
  readonly sourceFingerprint: string | null;
  readonly sourceClass: string | null;
  readonly sourceObservedAt: string | null;
  readonly rawRelpath: string | null;
  readonly messageCount: number;
  readonly exchangeCount: number;
  readonly assetCount: number;
  readonly metrics: ConversationLedgerMetrics;
}

export interface ProductionCompletionIndexOutput {
  readonly outputKind: string;
  readonly relpath: string;
  readonly sha256: string;
  readonly byteSize: number;
  readonly verifierState: string;
  readonly verifiedAt: string | null;
}

export interface ProductionCompletionIndexVerification {
  readonly verificationId: string;
  readonly runId: string | null;
  readonly verifier: string;
  readonly scope: string;
  readonly state: string;
  readonly checksJson: string;
  readonly evidenceRelpath: string | null;
  readonly createdAt: string;
}

export interface ProductionCompletionIndexEvidence {
  readonly conversationId: string;
  readonly currentRevision: number | null;
  readonly transaction: {
    readonly commitId: string;
    readonly state: ConversationTransactionState;
    readonly candidateRevision: number | null;
    readonly startedAt: string;
  } | null;
  readonly outputs: readonly ProductionCompletionIndexOutput[];
  readonly verifications: readonly ProductionCompletionIndexVerification[];
}

function countValue(
  value: number | bigint,
): number {
  return typeof value === "bigint"
    ? Number(value)
    : value;
}

function nonEmpty(
  value: string,
  label: string,
): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new TypeError(
      `${label} must be non-empty`,
    );
  }
  return normalized;
}

function incrementArchiveGeneration(
  database: SqliteDatabasePort,
  updatedAt: string,
): void {
  execute(
    database,
    `UPDATE archive_state
     SET current_index_generation =
           current_index_generation + 1,
         updated_at = ?1
     WHERE id = 1`,
    [updatedAt],
  );
}

function currentGeneration(
  database: SqliteDatabasePort,
): number {
  const state = readArchiveIndexState(database);
  if (state === undefined) {
    throw new Error(
      "Archive Index state is missing",
    );
  }
  return state.currentIndexGeneration;
}

export function startProductionArchiveRun(
  database: SqliteDatabasePort,
  input: ProductionArchiveRunStart,
): ArchiveIndexState {
  const runId = nonEmpty(input.runId, "runId");
  const mode = nonEmpty(input.mode, "mode");
  const startedAt = nonEmpty(
    input.startedAt,
    "startedAt",
  );
  nonEmpty(
    input.settingsFingerprint,
    "settingsFingerprint",
  );
  JSON.parse(input.scopeJson);

  if (mode !== "recovery") {
    const unfinishedRun = queryRows<{
      readonly run_id: string;
    }>(
      database,
      `SELECT run_id
       FROM runs
       WHERE ended_at IS NULL
       ORDER BY started_at DESC, run_id
       LIMIT 1`,
    )[0];
    if (unfinishedRun !== undefined) {
      throw new Error(
        "cannot start a new production run while unfinished resumable run " +
          unfinishedRun.run_id +
          " remains open",
      );
    }
  }

  execute(
    database,
    `INSERT INTO runs(
       run_id,
       mode,
       started_at,
       ended_at,
       status,
       scope_json,
       settings_fingerprint,
       archive_base_generation,
       archive_final_generation,
       summary_relpath,
       forensic_manifest_relpath
     ) VALUES(
       ?1, ?2, ?3, NULL, 'RUNNING',
       ?4, ?5, ?6, NULL, NULL, NULL
     )`,
    [
      runId,
      mode,
      startedAt,
      input.scopeJson,
      input.settingsFingerprint,
      currentGeneration(database),
    ],
  );

  const state = readArchiveIndexState(database);
  if (state === undefined) {
    throw new Error(
      "Archive Index state disappeared after run start",
    );
  }
  return state;
}

export function updateProductionArchiveRunScope(
  database: SqliteDatabasePort,
  input: ProductionArchiveRunScopeUpdate,
): ArchiveIndexState {
  const runId = nonEmpty(
    input.runId,
    "runId",
  );
  JSON.parse(input.scopeJson);

  const run = queryRows<{
    readonly ended_at: string | null;
    readonly status: string;
  }>(
    database,
    "SELECT ended_at, status FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  if (run === undefined) {
    throw new Error(
      "cannot update scope for an unknown archive run",
    );
  }
  if (
    run.ended_at !== null ||
    run.status !== "RUNNING"
  ) {
    throw new Error(
      "cannot update scope for a terminal archive run; run must remain open and RUNNING",
    );
  }

  execute(
    database,
    `UPDATE runs
     SET scope_json = ?2
     WHERE run_id = ?1`,
    [runId, input.scopeJson],
  );

  const state =
    readArchiveIndexState(
      database,
    );
  if (state === undefined) {
    throw new Error(
      "Archive Index state disappeared after run scope update",
    );
  }
  return state;
}

export function readRecentProductionRuns(
  database: SqliteDatabasePort,
  limit = 7,
): readonly ProductionRunHistoryEntry[] {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new TypeError(
      "recent production run limit must be an integer from 1 to 100",
    );
  }
  const rows = queryRows<{
    run_id: string;
    mode: string;
    started_at: string;
    ended_at: string | null;
    status: string;
    summary_relpath: string | null;
    forensic_manifest_relpath: string | null;
  }>(
    database,
    `SELECT
       run_id,
       mode,
       started_at,
       ended_at,
       status,
       summary_relpath,
       forensic_manifest_relpath
     FROM runs
     ORDER BY started_at DESC, run_id DESC
     LIMIT ?1`,
    [limit],
  );
  const counts = new Map<string, Record<string, number>>();
  for (const row of rows) {
    const record: Record<string, number> = {};
    for (const item of queryRows<{ status: string; n: number }>(
      database,
      "SELECT status, COUNT(*) AS n FROM run_items WHERE run_id = ?1 GROUP BY status",
      [row.run_id],
    )) {
      record[item.status] = Number(item.n);
    }
    counts.set(row.run_id, record);
  }
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        itemStatusCounts: Object.freeze(counts.get(row.run_id) ?? {}),
        runId: row.run_id,
        mode: row.mode,
        startedAt: row.started_at,
        endedAt: row.ended_at,
        status: row.status,
        summaryRelpath:
          row.summary_relpath,
        forensicManifestRelpath:
          row.forensic_manifest_relpath,
      }),
    ),
  );
}

export function readProductionRunFailureConversationIds(
  database: SqliteDatabasePort,
  runId: string,
): readonly string[] {
  const id = nonEmpty(runId, "runId");
  const rows = queryRows<{
    conversation_id: string;
  }>(
    database,
    `SELECT conversation_id
     FROM run_items
     WHERE run_id = ?1
       AND status IN ('FAILED', 'UNAVAILABLE', 'REJECTED')
     ORDER BY conversation_id`,
    [id],
  );
  return Object.freeze(
    rows.map((row) => row.conversation_id),
  );
}

export function bindProductionRunForensicArtifacts(
  database: SqliteDatabasePort,
  runId: string,
): RunForensicLogBinding {
  return bindRunForensicLogArtifacts(
    database,
    nonEmpty(runId, "runId"),
  );
}

export function finishProductionArchiveRun(
  database: SqliteDatabasePort,
  input: ProductionArchiveRunFinish,
): ArchiveIndexState {
  const runId = nonEmpty(input.runId, "runId");
  const endedAt = nonEmpty(
    input.endedAt,
    "endedAt",
  );
  const allowed = new Set([
    "COMPLETED",
    "PARTIAL",
    "FAILED",
    "CANCELLED",
  ]);
  if (!allowed.has(input.status)) {
    throw new TypeError(
      "unsupported run finish status",
    );
  }

  const run = queryRows<{
    readonly started_at: string;
    readonly ended_at: string | null;
    readonly status: string;
  }>(
    database,
    "SELECT started_at, ended_at, status FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  if (run === undefined) {
    throw new Error(
      "cannot finish an unknown archive run",
    );
  }
  if (
    run.ended_at !== null ||
    run.status !== "RUNNING"
  ) {
    throw new Error(
      "cannot rewrite a terminal archive run",
    );
  }
  const startedAtMs =
    Date.parse(run.started_at);
  const endedAtMs =
    Date.parse(endedAt);
  if (
    !Number.isFinite(startedAtMs) ||
    !Number.isFinite(endedAtMs) ||
    endedAtMs < startedAtMs
  ) {
    throw new TypeError(
      "run endedAt must be a valid timestamp at or after startedAt",
    );
  }

  const generation = currentGeneration(database);
  execute(
    database,
    `UPDATE runs
     SET ended_at = ?1,
         status = ?2,
         archive_final_generation = ?3
     WHERE run_id = ?4`,
    [
      endedAt,
      input.status,
      generation,
      runId,
    ],
  );

  const state = readArchiveIndexState(database);
  if (state === undefined) {
    throw new Error(
      "Archive Index state disappeared after run finish",
    );
  }
  return state;
}

function requireOpenProductionRun(
  database: SqliteDatabasePort,
  runId: string,
): void {
  const run = queryRows<{
    readonly status: string;
    readonly ended_at: string | null;
  }>(
    database,
    "SELECT status, ended_at FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  if (run === undefined) {
    throw new Error(
      "run item attempt requires an existing production run",
    );
  }
  if (
    run.status !== "RUNNING" ||
    run.ended_at !== null
  ) {
    throw new Error(
      "run item attempt cannot mutate a terminal production run",
    );
  }
}

function readProductionRunItemAttemptState(
  database: SqliteDatabasePort,
  runId: string,
  conversationId: string,
): ProductionRunItemAttemptState | null {
  const row = queryRows<{
    readonly run_id: string;
    readonly conversation_id: string;
    readonly status: string;
    readonly candidate_class: string | null;
    readonly attempt_count: number | bigint;
    readonly error_code: string | null;
    readonly commit_id: string | null;
  }>(
    database,
    `SELECT
       run_id,
       conversation_id,
       status,
       candidate_class,
       attempt_count,
       error_code,
       commit_id
     FROM run_items
     WHERE run_id = ?1
       AND conversation_id = ?2`,
    [runId, conversationId],
  )[0];
  if (row === undefined) {
    return null;
  }
  return Object.freeze({
    runId: row.run_id,
    conversationId: row.conversation_id,
    status: row.status,
    candidateClass: row.candidate_class,
    attemptCount: countValue(
      row.attempt_count,
    ),
    errorCode: row.error_code,
    commitId: row.commit_id,
  });
}

export function startProductionRunItemAttempt(
  database: SqliteDatabasePort,
  input: ProductionRunItemAttemptStart,
): ProductionRunItemAttemptState {
  const runId = nonEmpty(input.runId, "runId");
  const conversationId = nonEmpty(
    input.conversationId,
    "conversationId",
  );
  requireOpenProductionRun(database, runId);

  execute(
    database,
    `INSERT INTO run_items(
       run_id,
       conversation_id,
       status,
       candidate_class,
       attempt_count,
       error_code,
       commit_id
     ) VALUES(?1, ?2, 'RUNNING', NULL, 1, NULL, NULL)
     ON CONFLICT(run_id, conversation_id) DO UPDATE SET
       status = 'RUNNING',
       candidate_class = NULL,
       attempt_count = run_items.attempt_count + 1,
       error_code = NULL,
       commit_id = NULL`,
    [runId, conversationId],
  );

  const state =
    readProductionRunItemAttemptState(
      database,
      runId,
      conversationId,
    );
  if (state === null) {
    throw new Error(
      "run item attempt disappeared after start",
    );
  }
  return state;
}

export function settleProductionRunItemAttempt(
  database: SqliteDatabasePort,
  input: ProductionRunItemAttemptSettlement,
): ProductionRunItemAttemptState {
  const runId = nonEmpty(input.runId, "runId");
  const conversationId = nonEmpty(
    input.conversationId,
    "conversationId",
  );
  requireOpenProductionRun(database, runId);
  if (
    input.candidateClass !== null
  ) {
    nonEmpty(
      input.candidateClass,
      "candidateClass",
    );
  }
  if (input.errorCode !== null) {
    nonEmpty(input.errorCode, "errorCode");
  }

  const existing =
    readProductionRunItemAttemptState(
      database,
      runId,
      conversationId,
    );
  if (existing === null) {
    throw new Error(
      "run item attempt must be started before settlement",
    );
  }
  if (existing.attemptCount < 1) {
    throw new Error(
      "run item attempt count is invalid",
    );
  }

  execute(
    database,
    `UPDATE run_items
     SET status = ?1,
         candidate_class =
           COALESCE(candidate_class, ?2),
         error_code =
           COALESCE(error_code, ?3)
     WHERE run_id = ?4
       AND conversation_id = ?5`,
    [
      input.status,
      input.candidateClass,
      input.errorCode,
      runId,
      conversationId,
    ],
  );

  const state =
    readProductionRunItemAttemptState(
      database,
      runId,
      conversationId,
    );
  if (state === null) {
    throw new Error(
      "run item attempt disappeared after settlement",
    );
  }
  return state;
}

export function readProductionCompletionIndexEvidence(
  database: SqliteDatabasePort,
  runId: string,
  conversationId: string,
): ProductionCompletionIndexEvidence {
  const normalizedRunId = nonEmpty(runId, "runId");
  const normalizedConversationId = nonEmpty(
    conversationId,
    "conversationId",
  );
  const conversation = queryRows<{
    readonly current_revision: number | bigint;
  }>(
    database,
    "SELECT current_revision FROM conversations WHERE conversation_id = ?1",
    [normalizedConversationId],
  )[0];
  const currentRevision =
    conversation === undefined
      ? null
      : countValue(conversation.current_revision);

  const transactionRow = queryRows<{
    readonly commit_id: string;
    readonly state: string;
    readonly candidate_revision: number | bigint | null;
    readonly started_at: string;
  }>(
    database,
    `SELECT commit_id, state, candidate_revision, started_at
     FROM transactions
     WHERE run_id = ?1
       AND conversation_id = ?2
     ORDER BY started_at DESC, commit_id DESC
     LIMIT 1`,
    [normalizedRunId, normalizedConversationId],
  )[0];
  const transactionStates = new Set<ConversationTransactionState>([
    "PREPARED",
    "STAGED",
    "VERIFIED",
    "INDEX_STAGED",
    "PROMOTING",
    "COMMITTED",
    "ABORTED",
    "RECOVERY_REQUIRED",
  ]);
  if (
    transactionRow !== undefined &&
    !transactionStates.has(
      transactionRow.state as ConversationTransactionState,
    )
  ) {
    throw new Error(
      "production completion evidence contains an invalid transaction state",
    );
  }
  const transaction =
    transactionRow === undefined
      ? null
      : Object.freeze({
          commitId: transactionRow.commit_id,
          state:
            transactionRow.state as ConversationTransactionState,
          candidateRevision:
            transactionRow.candidate_revision === null
              ? null
              : countValue(transactionRow.candidate_revision),
          startedAt: transactionRow.started_at,
        });

  if (currentRevision === null) {
    return Object.freeze({
      conversationId: normalizedConversationId,
      currentRevision,
      transaction,
      outputs: Object.freeze([]),
      verifications: Object.freeze([]),
    });
  }

  const outputs = queryRows<{
    readonly output_kind: string;
    readonly relpath: string;
    readonly sha256: string;
    readonly byte_size: number | bigint;
    readonly verifier_state: string;
    readonly verified_at: string | null;
  }>(
    database,
    `SELECT
       output_kind, relpath, sha256, byte_size,
       verifier_state, verified_at
     FROM conversation_outputs
     WHERE conversation_id = ?1
       AND revision_no = ?2
     ORDER BY output_kind`,
    [normalizedConversationId, currentRevision],
  ).map((row) =>
    Object.freeze({
      outputKind: row.output_kind,
      relpath: row.relpath,
      sha256: row.sha256,
      byteSize: countValue(row.byte_size),
      verifierState: row.verifier_state,
      verifiedAt: row.verified_at,
    }),
  );

  const verifications = queryRows<{
    readonly verification_id: string;
    readonly run_id: string | null;
    readonly verifier: string;
    readonly scope: string;
    readonly state: string;
    readonly checks_json: string;
    readonly evidence_relpath: string | null;
    readonly created_at: string;
  }>(
    database,
    `SELECT
       verification_id, run_id, verifier, scope, state,
       checks_json, evidence_relpath, created_at
     FROM verification_results
     WHERE conversation_id = ?1
       AND revision_no = ?2
       AND verifier IN ('T038', 'T039', 'T040')
     ORDER BY verifier`,
    [normalizedConversationId, currentRevision],
  ).map((row) =>
    Object.freeze({
      verificationId: row.verification_id,
      runId: row.run_id,
      verifier: row.verifier,
      scope: row.scope,
      state: row.state,
      checksJson: row.checks_json,
      evidenceRelpath: row.evidence_relpath,
      createdAt: row.created_at,
    }),
  );

  return Object.freeze({
    conversationId: normalizedConversationId,
    currentRevision,
    transaction,
    outputs: Object.freeze(outputs),
    verifications: Object.freeze(verifications),
  });
}

export function recordProductionCollisionResolution(
  database: SqliteDatabasePort,
  input:
    PersistProductionCollisionResolutionInput,
): void {
  const collisionId =
    nonEmpty(
      input.collisionId,
      "collisionId",
    );
  const runId =
    nonEmpty(
      input.runId,
      "runId",
    );
  const createdAt =
    nonEmpty(
      input.createdAt,
      "createdAt",
    );
  const run =
    queryRows<{ run_id: string }>(
      database,
      "SELECT run_id FROM runs WHERE run_id = ?1",
      [runId],
    )[0];
  if (run === undefined) {
    throw new Error(
      "collision resolution requires an existing run",
    );
  }
  const record =
    input.record;
  if (
    record.persistenceRequired !==
      true ||
    record.nonOverwriting !==
      true ||
    record.finalResultsRequired !==
      true ||
    (
      record.decisionSource !==
        "manual" &&
      record.decisionSource !==
        "timeout"
    )
  ) {
    throw new TypeError(
      "production collision resolution violates the T005 durable non-overwriting contract",
    );
  }
  execute(
    database,
    `INSERT INTO collisions(
       collision_id,
       run_id,
       requested_relpath,
       resolved_relpath,
       decision,
       user_response,
       wait_ms,
       created_at
     ) VALUES(
       ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
     )`,
    [
      collisionId,
      runId,
      record.requestedPath,
      record.resultingPath,
      record.decisionSource,
      JSON.stringify({
        schemaVersion: 1,
        record,
      }),
      Math.max(
        0,
        record.decidedAtMs -
          record.openedAtMs,
      ),
      createdAt,
    ],
  );
  incrementArchiveGeneration(
    database,
    createdAt,
  );
}

export function readProductionCollisionResolutions(
  database: SqliteDatabasePort,
  runId: string,
): readonly CollisionResolutionRecord[] {
  const id =
    nonEmpty(
      runId,
      "runId",
    );
  const rows =
    queryRows<{
      requested_relpath: string;
      resolved_relpath: string | null;
      decision: string;
      user_response: string | null;
    }>(
      database,
      `SELECT
         requested_relpath,
         resolved_relpath,
         decision,
         user_response
       FROM collisions
       WHERE run_id = ?1
       ORDER BY created_at ASC, collision_id ASC`,
      [id],
    );
  return Object.freeze(
    rows.map((row) => {
      if (
        row.resolved_relpath ===
          null ||
        row.user_response ===
          null
      ) {
        throw new Error(
          "production collision evidence is incomplete",
        );
      }
      const parsed =
        JSON.parse(
          row.user_response,
        ) as {
          readonly schemaVersion?: unknown;
          readonly record?: unknown;
        };
      if (
        parsed.schemaVersion !== 1 ||
        typeof parsed.record !==
          "object" ||
        parsed.record === null
      ) {
        throw new Error(
          "production collision evidence is corrupt",
        );
      }
      const record =
        parsed.record as
          CollisionResolutionRecord;
      if (
        record.requestedPath !==
          row.requested_relpath ||
        record.resultingPath !==
          row.resolved_relpath ||
        record.decisionSource !==
          row.decision ||
        record.nonOverwriting !==
          true ||
        record.persistenceRequired !==
          true ||
        record.finalResultsRequired !==
          true
      ) {
        throw new Error(
          "production collision evidence does not match its indexed row",
        );
      }
      return Object.freeze(
        record,
      );
    }),
  );
}

export function readProductionConversationIndexState(
  database: SqliteDatabasePort,
  conversationId: string,
): ProductionConversationIndexState | null {
  const id = nonEmpty(
    conversationId,
    "conversationId",
  );
  const row = queryRows<{
    conversation_id: string;
    project_id: string | null;
    display_title: string;
    canonical_relpath: string;
    source_scope: string;
    current_revision: number | bigint;
    current_raw_sha256: string | null;
    current_normalized_sha256: string | null;
    output_format_version: number | bigint | null;
    completeness_state: string;
    status: string;
    is_starred: number | bigint | null;
    is_archived: number | bigint | null;
    is_pinned: number | bigint | null;
    source_fingerprint: string | null;
    source_class: string | null;
    source_observed_at: string | null;
    raw_relpath: string | null;
    message_count: number | bigint | null;
    exchange_count: number | bigint | null;
    asset_count: number | bigint | null;
  }>(
    database,
    `SELECT
       c.conversation_id,
       c.project_id,
       c.display_title,
       c.canonical_relpath,
       c.source_scope,
       c.current_revision,
       c.current_raw_sha256,
       c.current_normalized_sha256,
       c.output_format_version,
       c.completeness_state,
       c.status,
       c.is_starred,
       c.is_archived,
       c.is_pinned,
       r.source_fingerprint,
       r.source_class,
       r.source_observed_at,
       r.raw_relpath,
       r.message_count,
       r.exchange_count,
       r.asset_count
     FROM conversations AS c
     LEFT JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = c.current_revision
     WHERE c.conversation_id = ?1`,
    [id],
  )[0];

  if (row === undefined) {
    return null;
  }

  return Object.freeze({
    conversationId: row.conversation_id,
    projectId: row.project_id,
    displayTitle: row.display_title,
    canonicalRelpath: row.canonical_relpath,
    sourceScope: row.source_scope,
    currentRevision:
      countValue(row.current_revision),
    currentRawSha256:
      row.current_raw_sha256,
    currentNormalizedSha256:
      row.current_normalized_sha256,
    outputFormatVersion:
      row.output_format_version === null
        ? null
        : countValue(row.output_format_version),
    completenessState:
      row.completeness_state,
    status: row.status,
    isStarred:
      row.is_starred === null
        ? null
        : countValue(row.is_starred) !== 0,
    isArchived:
      row.is_archived === null
        ? null
        : countValue(row.is_archived) !== 0,
    isPinned:
      row.is_pinned === null
        ? null
        : countValue(row.is_pinned) !== 0,
    sourceFingerprint:
      row.source_fingerprint,
    sourceClass: row.source_class,
    sourceObservedAt:
      row.source_observed_at,
    rawRelpath: row.raw_relpath,
    messageCount:
      row.message_count === null
        ? 0
        : countValue(row.message_count),
    exchangeCount:
      row.exchange_count === null
        ? 0
        : countValue(row.exchange_count),
    assetCount:
      row.asset_count === null
        ? 0
        : countValue(row.asset_count),
    metrics:
      readConversationLedgerMetrics(
        database,
        id,
      ),
  });
}

export function readProductionConversationAttachments(
  database: SqliteDatabasePort,
  conversationId: string,
): readonly ProductionConversationAttachmentEvidence[] {
  const id = nonEmpty(
    conversationId,
    "conversationId",
  );
  const rows = queryRows<{
    asset_id: string;
    provider_id: string | null;
    fallback_identity: string | null;
    display_name: string | null;
    mime_type: string | null;
    byte_size: number | bigint | null;
    sha256: string;
    relpath: string;
    first_seen_at: string | null;
    integrity_state: string;
    source_message_id: string | null;
    source_event_path: string | null;
    occurrence_ordinal: number | bigint;
  }>(
    database,
    `SELECT
       a.asset_id,
       a.provider_id,
       a.fallback_identity,
       a.display_name,
       a.mime_type,
       a.byte_size,
       a.sha256,
       a.relpath,
       a.first_seen_at,
       a.integrity_state,
       MIN(ca.source_message_id) AS source_message_id,
       MIN(ca.source_event_path) AS source_event_path,
       MIN(ca.occurrence_ordinal) AS occurrence_ordinal
     FROM conversation_assets AS ca
     JOIN conversations AS c
       ON c.conversation_id = ca.conversation_id
      AND c.current_revision = ca.revision_no
     JOIN assets AS a
       ON a.asset_id = ca.asset_id
     WHERE ca.conversation_id = ?1
     GROUP BY
       a.asset_id,
       a.provider_id,
       a.fallback_identity,
       a.display_name,
       a.mime_type,
       a.byte_size,
       a.sha256,
       a.relpath,
       a.first_seen_at,
       a.integrity_state
     ORDER BY a.asset_id`,
    [id],
  );
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        assetId: row.asset_id,
        providerId: row.provider_id,
        fallbackIdentity:
          row.fallback_identity,
        displayName:
          row.display_name ??
          row.asset_id,
        mimeType:
          row.mime_type ??
          "application/octet-stream",
        byteSize:
          row.byte_size === null
            ? 0
            : countValue(row.byte_size),
        sha256: row.sha256,
        relpath: row.relpath,
        firstSeenAt:
          row.first_seen_at ?? "",
        integrityState:
          row.integrity_state,
        sourceMessageId:
          row.source_message_id,
        sourceEventPath:
          row.source_event_path,
        occurrenceOrdinal:
          countValue(
            row.occurrence_ordinal,
          ),
      }),
    ),
  );
}

export function readProductionProblems(
  database: SqliteDatabasePort,
  input: {
    readonly runId: string;
    readonly conversationIds:
      readonly string[];
  },
): readonly ProblemRecord[] {
  const runId = nonEmpty(
    input.runId,
    "runId",
  );
  const ids =
    new Set(
      input.conversationIds.map(
        (id) =>
          nonEmpty(
            id,
            "conversationId",
          ),
      ),
    );
  return Object.freeze(
    listProblems(database).filter(
      (problem) =>
        problem.state !==
          "RECOVERED" &&
        (
          problem.linkedRunId ===
            runId ||
          // Round 7: a problem recorded before the conversation row existed
          // (first-archive offline deferral) has no FK link yet; fall back
          // to the conversation identity carried in its detail context.
          ids.has(
            problem.linkedConversationId ??
              problem.detail.context
                .conversationId,
          )
        ),
    ),
  );
}

export function readProductionSemanticStatuses(
  database: SqliteDatabasePort,
  conversationIds:
    readonly string[],
): readonly SemanticWorkStatus[] {
  const unique =
    Array.from(
      new Set(
        conversationIds.map(
          (id) =>
            nonEmpty(
              id,
              "conversationId",
            ),
        ),
      ),
    ).sort(
      (left, right) =>
        left.localeCompare(right),
    );
  return Object.freeze(
    unique.flatMap(
      (conversationId) => {
        const state =
          readProductionConversationIndexState(
            database,
            conversationId,
          );
        if (
          state === null ||
          state.currentRevision < 1 ||
          state.currentRawSha256 ===
            null ||
          state.sourceFingerprint ===
            null
        ) {
          return [];
        }
        return [
          readSemanticWorkStatus(
            database,
            conversationId,
          ),
        ];
      },
    ),
  );
}

export function readProductionProjectSourceIndexState(
  database: SqliteDatabasePort,
  sourceId: string,
): ProductionProjectSourceIndexState | null {
  const row = queryRows<{
    source_id: string;
    project_id: string;
    provider_id: string | null;
    display_name: string | null;
    mime_type: string | null;
    byte_size: number | bigint | null;
    sha256: string | null;
    relpath: string;
    first_seen_at: string | null;
    integrity_state: string;
  }>(
    database,
    `SELECT
       source_id,
       project_id,
       provider_id,
       display_name,
       mime_type,
       byte_size,
       sha256,
       relpath,
       first_seen_at,
       integrity_state
     FROM project_sources
     WHERE source_id = ?1`,
    [
      nonEmpty(
        sourceId,
        "sourceId",
      ),
    ],
  )[0];
  if (row === undefined) {
    return null;
  }
  return Object.freeze({
    sourceId: row.source_id,
    projectId: row.project_id,
    providerId: row.provider_id,
    displayName:
      row.display_name ??
      row.source_id,
    mimeType: row.mime_type,
    byteSize:
      row.byte_size === null
        ? null
        : countValue(
            row.byte_size,
          ),
    sha256: row.sha256,
    relpath: row.relpath,
    firstSeenAt:
      row.first_seen_at,
    integrityState:
      row.integrity_state,
  });
}

export function upsertProductionProjectSource(
  database: SqliteDatabasePort,
  input: ProductionProjectSourceIndexInput,
): ProductionProjectSourceIndexState {
  const sourceId =
    nonEmpty(
      input.sourceId,
      "sourceId",
    );
  const projectId =
    nonEmpty(
      input.projectId,
      "projectId",
    );
  const observedAt =
    nonEmpty(
      input.observedAt,
      "observedAt",
    );
  const sha256 =
    nonEmpty(
      input.sha256,
      "sha256",
    ).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    throw new TypeError(
      "sha256 must be lowercase SHA-256 hex",
    );
  }
  if (
    !Number.isSafeInteger(
      input.byteSize,
    ) ||
    input.byteSize < 0
  ) {
    throw new TypeError(
      "byteSize must be a non-negative safe integer",
    );
  }
  if (
    !Number.isFinite(
      Date.parse(observedAt),
    )
  ) {
    throw new TypeError(
      "observedAt must be a valid timestamp",
    );
  }

  execute(
    database,
    `INSERT INTO projects(
       project_id,
       display_name,
       canonical_relpath,
       source_scope,
       source_fingerprint,
       first_seen_at,
       last_seen_at,
       status
     ) VALUES(
       ?1, ?2, ?3, 'projects',
       NULL, ?4, ?4, 'ACTIVE'
     )
     ON CONFLICT(project_id)
     DO UPDATE SET
       display_name = excluded.display_name,
       canonical_relpath = projects.canonical_relpath,
       last_seen_at = excluded.last_seen_at,
       status = 'ACTIVE'`,
    [
      projectId,
      nonEmpty(
        input.projectDisplayName,
        "projectDisplayName",
      ),
      nonEmpty(
        input.projectCanonicalRelpath,
        "projectCanonicalRelpath",
      ),
      observedAt,
    ],
  );

  execute(
    database,
    `INSERT INTO project_sources(
       source_id,
       project_id,
       provider_id,
       display_name,
       mime_type,
       byte_size,
       sha256,
       relpath,
       first_seen_at,
       integrity_state
     ) VALUES(
       ?1, ?2, ?3, ?4, ?5,
       ?6, ?7, ?8, ?9, ?10
     )
     ON CONFLICT(source_id)
     DO UPDATE SET
       project_id = excluded.project_id,
       provider_id = excluded.provider_id,
       display_name = excluded.display_name,
       mime_type = excluded.mime_type,
       byte_size = excluded.byte_size,
       sha256 = excluded.sha256,
       relpath = excluded.relpath,
       integrity_state = excluded.integrity_state`,
    [
      sourceId,
      projectId,
      input.providerId,
      nonEmpty(
        input.displayName,
        "displayName",
      ),
      input.mimeType,
      input.byteSize,
      sha256,
      nonEmpty(
        input.relpath,
        "relpath",
      ),
      observedAt,
      input.integrityState,
    ],
  );
  incrementArchiveGeneration(
    database,
    observedAt,
  );
  const state =
    readProductionProjectSourceIndexState(
      database,
      sourceId,
    );
  if (state === null) {
    throw new Error(
      "project source index row disappeared after upsert",
    );
  }
  return state;
}

export function readProductionAttachmentIndexState(
  database: SqliteDatabasePort,
  assetId: string,
): ProductionAttachmentIndexState | null {
  return readAcceptedAttachment(
    database,
    nonEmpty(assetId, "assetId"),
  );
}

export function applyInitialProductionAcceptance(
  database: SqliteDatabasePort,
  input: RecordInitialAcceptedRevisionInput,
): ReturnType<
  typeof recordInitialAcceptedRevisionLedger
> {
  return recordInitialAcceptedRevisionLedger(
    database,
    input,
  );
}

export function applyChangedProductionAcceptance(
  database: SqliteDatabasePort,
  input: RecordAcceptedRevisionLedgerInput,
): ReturnType<
  typeof recordAcceptedRevisionLedger
> {
  return recordAcceptedRevisionLedger(
    database,
    input,
  );
}

export function applyUnchangedProductionCheck(
  database: SqliteDatabasePort,
  input: RecordUnchangedConversationCheckInput,
): ConversationLedgerMetrics {
  return recordUnchangedConversationCheck(
    database,
    input,
  );
}

/**
 * BUG-R8-11: identical Raw whose accepted attachment index is missing
 * attachment identities (incomplete prior harvest) is completed against the
 * EXISTING current revision. This is not a T007 changed revision: the Raw
 * hash does not change, so no revision/change-ledger/transaction row is
 * written. Missing attachments are bound to the current revision and the
 * check is recorded as an unchanged sync check (run item UNCHANGED).
 */
export interface IdenticalRawAttachmentCompletionInput {
  readonly conversationId: string;
  readonly runId: string;
  readonly checkedAt: string;
  readonly candidateRawSha256: string;
  readonly revisionNumber: number;
  readonly classification: string;
  readonly isStarred?: boolean | null;
  readonly isArchived?: boolean | null;
  readonly isPinned?: boolean | null;
}

export interface IdenticalRawAttachmentCompletionResult {
  readonly revisionNumber: number;
  readonly rawSha256: string;
  readonly assetsCreated: number;
  readonly relationsCreated: number;
  readonly syncCheckCount: number;
}

export function applyIdenticalRawAttachmentCompletion(
  database: SqliteDatabasePort,
  input: IdenticalRawAttachmentCompletionInput,
  attachments: readonly AcceptedAttachmentIndexBinding[],
): IdenticalRawAttachmentCompletionResult {
  const conversationId = nonEmpty(
    input.conversationId,
    "conversationId",
  );
  if (attachments.length === 0) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      "identical Raw attachment completion requires at least one attachment binding",
    );
  }
  const state = queryRows<{
    readonly current_revision: number | bigint;
    readonly current_raw_sha256: string | null;
  }>(
    database,
    `SELECT current_revision, current_raw_sha256
     FROM conversations
     WHERE conversation_id = ?1`,
    [conversationId],
  )[0];
  if (state === undefined) {
    throw new RevisionLedgerError(
      "CONVERSATION_NOT_FOUND",
      "identical Raw attachment completion requires an accepted conversation",
    );
  }
  if (
    state.current_raw_sha256 === null ||
    state.current_raw_sha256 !==
      input.candidateRawSha256
  ) {
    throw new RevisionLedgerError(
      "UNCHANGED_HASH_MISMATCH",
      "identical Raw attachment completion must match the accepted Raw hash",
    );
  }
  const currentRevision = countValue(
    state.current_revision,
  );
  if (
    currentRevision < 1 ||
    input.revisionNumber !== currentRevision
  ) {
    throw new RevisionLedgerError(
      "BASE_STATE_MISMATCH",
      "identical Raw attachment completion must bind to the current accepted revision",
    );
  }
  for (const attachment of attachments) {
    if (
      attachment.conversationId !==
        conversationId ||
      attachment.revisionNumber !==
        currentRevision
    ) {
      throw new RevisionLedgerError(
        "INVALID_INPUT",
        "identical Raw attachment completion bindings must target the current revision of the same conversation",
      );
    }
  }

  let assetsCreated = 0;
  let relationsCreated = 0;
  for (const attachment of attachments) {
    const applied =
      applyAcceptedAttachmentIndexBinding(
        database,
        attachment,
      );
    if (applied.assetCreated) {
      assetsCreated += 1;
    }
    if (applied.relationCreated) {
      relationsCreated += 1;
    }
  }
  const metrics =
    recordUnchangedConversationCheck(
      database,
      {
        conversationId,
        runId: input.runId,
        checkedAt: input.checkedAt,
        classification:
          input.classification,
        candidateRawSha256:
          input.candidateRawSha256,
        ...(input.isStarred === undefined
          ? {}
          : { isStarred: input.isStarred }),
        ...(input.isArchived === undefined
          ? {}
          : { isArchived: input.isArchived }),
        ...(input.isPinned === undefined
          ? {}
          : { isPinned: input.isPinned }),
      },
    );
  return Object.freeze({
    revisionNumber: currentRevision,
    rawSha256: input.candidateRawSha256,
    assetsCreated,
    relationsCreated,
    syncCheckCount:
      metrics.syncCheckCount,
  });
}

export function applyRejectedProductionCandidate(
  database: SqliteDatabasePort,
  input: RecordRejectedCandidateInput,
): ReturnType<
  typeof recordRejectedCandidate
> {
  return recordRejectedCandidate(
    database,
    input,
  );
}
