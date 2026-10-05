import {
  execute,
  queryRows,
  readArchiveIndexState,
  type ArchiveIndexState,
  type SqliteDatabasePort,
} from "./archive-index.js";
import {
  readAcceptedAttachment,
  type AcceptedAttachmentRecord,
} from "../archive/attachment-store.js";
import {
  readConversationLedgerMetrics,
  recordAcceptedRevisionLedger,
  recordInitialAcceptedRevisionLedger,
  recordRejectedCandidate,
  recordUnchangedConversationCheck,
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

export interface ProductionArchiveRunFinish {
  readonly runId: string;
  readonly endedAt: string;
  readonly status:
    | "COMPLETED"
    | "PARTIAL"
    | "FAILED"
    | "CANCELLED";
}

export type ProductionAttachmentIndexState =
  AcceptedAttachmentRecord;

export interface ProductionConversationIndexState {
  readonly conversationId: string;
  readonly projectId: string | null;
  readonly displayTitle: string;
  readonly canonicalRelpath: string;
  readonly sourceScope: string;
  readonly currentRevision: number;
  readonly currentRawSha256: string | null;
  readonly currentNormalizedSha256: string | null;
  readonly completenessState: string;
  readonly status: string;
  readonly sourceFingerprint: string | null;
  readonly sourceClass: string | null;
  readonly sourceObservedAt: string | null;
  readonly rawRelpath: string | null;
  readonly messageCount: number;
  readonly exchangeCount: number;
  readonly assetCount: number;
  readonly metrics: ConversationLedgerMetrics;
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

  const result = queryRows<{ count: number | bigint }>(
    database,
    "SELECT COUNT(*) AS count FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  if (
    result === undefined ||
    countValue(result.count) !== 1
  ) {
    throw new Error(
      "cannot finish an unknown archive run",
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
    completeness_state: string;
    status: string;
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
       c.completeness_state,
       c.status,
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
    completenessState:
      row.completeness_state,
    status: row.status,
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
