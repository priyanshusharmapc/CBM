import {
  assertArchiveIndexValid,
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "./archive-index.js";
import {
  ARCHIVE_INDEX_CONTRACT_VERSION,
  ARCHIVE_INDEX_SCHEMA_VERSION,
} from "./schema.js";

export type ArchiveIndexScalar =
  | string
  | number
  | bigint
  | null;

export type ArchiveIndexRow =
  Readonly<Record<string, ArchiveIndexScalar>>;

export const DETERMINISTIC_REBUILD_TABLES = [
  "projects",
  "conversations",
  "runs",
  "conversation_revisions",
  "assets",
  "project_sources",
  "ingest_sources",
  "transactions",
  "conversation_outputs",
  "conversation_assets",
  "run_items",
  "problems",
  "collisions",
  "change_ledger",
  "verification_results",
  "methodology_snapshots",
] as const;

export type DeterministicRebuildTable =
  (typeof DETERMINISTIC_REBUILD_TABLES)[number];

export interface ArchiveIndexRebuildSnapshot {
  readonly archiveState: ArchiveIndexRow;
  readonly rows: Partial<
    Readonly<Record<DeterministicRebuildTable, readonly ArchiveIndexRow[]>>
  >;
}

export class ArchiveIndexRebuildError extends Error {
  readonly code:
    | "SEMANTIC_STATE_PRESENT"
    | "INVALID_TABLE_COLUMN"
    | "EMPTY_ROW";

  constructor(
    code: ArchiveIndexRebuildError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ArchiveIndexRebuildError";
    this.code = code;
  }
}

const TABLE_COLUMNS = {
  projects: [
    "project_id",
    "display_name",
    "canonical_relpath",
    "source_scope",
    "source_fingerprint",
    "first_seen_at",
    "last_seen_at",
    "status",
  ],
  conversations: [
    "conversation_id",
    "project_id",
    "display_title",
    "canonical_relpath",
    "source_scope",
    "current_revision",
    "current_raw_sha256",
    "current_normalized_sha256",
    "completeness_state",
    "status",
    "is_starred",
    "is_archived",
    "is_pinned",
    "first_archived_at",
    "last_checked_at",
    "last_accepted_at",
    "sync_check_count",
    "increment_count",
    "repair_count",
    "rejected_candidate_count",
    "output_format_version",
  ],
  conversation_revisions: [
    "conversation_id",
    "revision_no",
    "accepted_at",
    "source_observed_at",
    "raw_relpath",
    "raw_sha256",
    "source_fingerprint",
    "source_class",
    "completeness_state",
    "message_count",
    "exchange_count",
    "asset_count",
    "previous_raw_sha256",
    "acceptance_class",
    "acceptance_reason",
    "run_id",
    "is_current",
    "output_format_version",
  ],
  assets: [
    "asset_id",
    "provider_id",
    "fallback_identity",
    "display_name",
    "mime_type",
    "byte_size",
    "sha256",
    "relpath",
    "first_seen_at",
    "integrity_state",
  ],
  project_sources: [
    "source_id",
    "project_id",
    "provider_id",
    "display_name",
    "mime_type",
    "byte_size",
    "sha256",
    "relpath",
    "first_seen_at",
    "integrity_state",
  ],
  ingest_sources: [
    "ingest_id",
    "run_id",
    "source_type",
    "source_ref",
    "trust_class",
    "completeness_state",
    "source_sha256",
    "metadata_json",
    "created_at",
  ],
  runs: [
    "run_id",
    "mode",
    "started_at",
    "ended_at",
    "status",
    "scope_json",
    "settings_fingerprint",
    "archive_base_generation",
    "archive_final_generation",
    "summary_relpath",
    "forensic_manifest_relpath",
  ],
  conversation_outputs: [
    "conversation_id",
    "revision_no",
    "output_kind",
    "relpath",
    "sha256",
    "byte_size",
    "verifier_state",
    "verified_at",
  ],
  conversation_assets: [
    "conversation_id",
    "revision_no",
    "asset_id",
    "role",
    "source_message_id",
    "source_event_path",
    "occurrence_ordinal",
  ],
  run_items: [
    "run_id",
    "conversation_id",
    "status",
    "candidate_class",
    "attempt_count",
    "error_code",
    "commit_id",
  ],
  problems: [
    "problem_id",
    "run_id",
    "conversation_id",
    "category",
    "severity",
    "state",
    "first_seen_at",
    "last_seen_at",
    "occurrence_count",
    "retry_eligible",
    "detail_json",
  ],
  collisions: [
    "collision_id",
    "run_id",
    "requested_relpath",
    "resolved_relpath",
    "decision",
    "user_response",
    "wait_ms",
    "created_at",
  ],
  transactions: [
    "commit_id",
    "conversation_id",
    "run_id",
    "base_revision",
    "candidate_revision",
    "state",
    "stage_relpath",
    "base_raw_sha256",
    "candidate_raw_sha256",
    "base_index_sha256",
    "candidate_index_sha256",
    "started_at",
    "committed_at",
    "recovered_at",
    "recovery_action",
  ],
  change_ledger: [
    "change_id",
    "commit_id",
    "entity_type",
    "entity_id",
    "change_type",
    "old_hash",
    "new_hash",
    "old_relpath",
    "new_relpath",
    "details_json",
    "created_at",
  ],
  verification_results: [
    "verification_id",
    "run_id",
    "conversation_id",
    "revision_no",
    "verifier",
    "scope",
    "state",
    "checks_json",
    "evidence_relpath",
    "created_at",
  ],
  methodology_snapshots: [
    "methodology_id",
    "name",
    "source_ref",
    "source_revision",
    "sha256",
    "relpath",
    "captured_at",
  ],
} as const satisfies Readonly<
  Record<DeterministicRebuildTable, readonly string[]>
>;

const DELETE_ORDER: readonly DeterministicRebuildTable[] = [
  "change_ledger",
  "verification_results",
  "run_items",
  "conversation_assets",
  "conversation_outputs",
  "collisions",
  "problems",
  "transactions",
  "project_sources",
  "conversation_revisions",
  "conversations",
  "assets",
  "ingest_sources",
  "runs",
  "methodology_snapshots",
  "projects",
];

const SEMANTIC_HISTORY_TABLES = [
  "semantic_provenance",
  "semantic_records",
] as const;

function rowCount(
  database: SqliteDatabasePort,
  table: string,
): number {
  const row = queryRows<{ count: number | bigint }>(
    database,
    `SELECT COUNT(*) AS count FROM "${table}"`,
  )[0];
  const value = row?.count ?? 0;
  return typeof value === "bigint" ? Number(value) : value;
}

function assertSemanticStateRebuildSafe(
  database: SqliteDatabasePort,
): void {
  for (const table of SEMANTIC_HISTORY_TABLES) {
    if (rowCount(database, table) !== 0) {
      throw new ArchiveIndexRebuildError(
        "SEMANTIC_STATE_PRESENT",
        "deterministic rebuild refuses to erase revision-bound semantic history",
      );
    }
  }

  const unsafeQueue = queryRows<{ count: number | bigint }>(
    database,
    `SELECT COUNT(*) AS count
     FROM semantic_work_queue
     WHERE state NOT IN ('MISSING', 'PENDING')`,
  )[0];
  const unsafeCount =
    typeof unsafeQueue?.count === "bigint"
      ? Number(unsafeQueue.count)
      : (unsafeQueue?.count ?? 0);
  if (unsafeCount !== 0) {
    throw new ArchiveIndexRebuildError(
      "SEMANTIC_STATE_PRESENT",
      "deterministic rebuild refuses to erase claimed/current/failed semantic work state",
    );
  }
}

function insertRow(
  database: SqliteDatabasePort,
  table: DeterministicRebuildTable | "archive_state",
  allowedColumns: readonly string[],
  row: ArchiveIndexRow,
): void {
  const columns = Object.keys(row);
  if (columns.length === 0) {
    throw new ArchiveIndexRebuildError(
      "EMPTY_ROW",
      `cannot insert an empty row into ${table}`,
    );
  }

  for (const column of columns) {
    if (!allowedColumns.includes(column)) {
      throw new ArchiveIndexRebuildError(
        "INVALID_TABLE_COLUMN",
        `column ${column} is not allowed in deterministic rebuild table ${table}`,
      );
    }
  }

  const quotedColumns = columns
    .map((column) => `"${column}"`)
    .join(", ");
  const placeholders = columns
    .map((_, index) => `?${index + 1}`)
    .join(", ");
  const values = columns.map((column) => row[column] ?? null);

  execute(
    database,
    `INSERT INTO "${table}"(${quotedColumns}) VALUES(${placeholders})`,
    values,
  );
}

export function rebuildDeterministicArchiveIndex(
  database: SqliteDatabasePort,
  snapshot: ArchiveIndexRebuildSnapshot,
): void {
  assertSemanticStateRebuildSafe(database);

  execute(database, "BEGIN IMMEDIATE");
  try {
    for (const table of DELETE_ORDER) {
      execute(database, `DELETE FROM "${table}"`);
    }
    execute(database, "DELETE FROM archive_state");

    const requestedLastCommitId =
      snapshot.archiveState.last_commit_id ?? null;

    insertRow(
      database,
      "archive_state",
      [
        "id",
        "archive_uuid",
        "schema_version",
        "archive_contract_version",
        "current_index_generation",
        "current_index_sha256",
        "last_commit_id",
        "updated_at",
      ],
      {
        ...snapshot.archiveState,
        id: 1,
        schema_version: ARCHIVE_INDEX_SCHEMA_VERSION,
        archive_contract_version: ARCHIVE_INDEX_CONTRACT_VERSION,
        last_commit_id: null,
      },
    );

    for (const table of DETERMINISTIC_REBUILD_TABLES) {
      for (const row of snapshot.rows[table] ?? []) {
        insertRow(database, table, TABLE_COLUMNS[table], row);
      }
    }

    if (requestedLastCommitId !== null) {
      execute(
        database,
        "UPDATE archive_state SET last_commit_id = ?1 WHERE id = 1",
        [requestedLastCommitId],
      );
    }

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
         conversation_id,
         revision_no,
         'MISSING',
         0,
         'accepted revision has no R0-R4 derivation',
         accepted_at
       FROM conversation_revisions`,
    );

    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // The original rebuild failure remains authoritative.
    }
    throw error;
  }

  assertArchiveIndexValid(database);
}
