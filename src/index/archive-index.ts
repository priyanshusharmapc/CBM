import {
  ARCHIVE_INDEX_BOOTSTRAP_SQL,
  ARCHIVE_INDEX_CONTRACT_VERSION,
  ARCHIVE_INDEX_PREVIOUS_SCHEMA_VERSION,
  ARCHIVE_INDEX_SCHEMA_SQL,
  ARCHIVE_INDEX_SCHEMA_VERSION,
  ARCHIVE_INDEX_SCHEMA_VERSION_V2,
} from "./schema.js";

export type SqliteBindValue =
  | string
  | number
  | bigint
  | null
  | Uint8Array;

export type SqliteBindParameters =
  | readonly SqliteBindValue[]
  | Readonly<Record<string, SqliteBindValue>>;

export interface SqliteExecOptions {
  readonly sql: string;
  readonly bind?: SqliteBindParameters;
  readonly rowMode?: "object" | "array";
  readonly callback?: (row: unknown) => boolean | void;
}

export interface SqliteDatabasePort {
  readonly pointer: unknown;
  exec(sqlOrOptions: string | SqliteExecOptions): unknown;
  close(): void;
}

export interface ArchiveIndexInitialization {
  readonly archiveUuid: string;
  readonly now: string;
}

export interface ArchiveIndexState {
  readonly archiveUuid: string;
  readonly schemaVersion: number;
  readonly archiveContractVersion: string;
  readonly currentIndexGeneration: number;
  readonly currentIndexSha256: string | null;
  readonly lastCommitId: string | null;
  readonly updatedAt: string;
}

export interface ArchiveIndexValidation {
  readonly valid: boolean;
  readonly quickCheck: string;
  readonly foreignKeyIssueCount: number;
  readonly foreignKeysEnabled: boolean;
  readonly schemaVersion: number | null;
  readonly archiveStateCount: number;
  readonly archiveContractVersion?: string | null;
  readonly archiveStateSchemaVersion?: number | null;
  readonly archiveStateContractVersion?: string | null;
  readonly lineageIssueCount?: number;
  readonly logicalCurrentRevisionIssueCount?: number;
}

export class ArchiveIndexError extends Error {
  readonly code:
    | "INVALID_ARCHIVE_UUID"
    | "UNSUPPORTED_SCHEMA_VERSION"
    | "CONTRACT_VERSION_MISMATCH"
    | "ARCHIVE_UUID_MISMATCH"
    | "INDEX_VALIDATION_FAILED";

  constructor(code: ArchiveIndexError["code"], message: string) {
    super(message);
    this.name = "ArchiveIndexError";
    this.code = code;
  }
}

export function queryRows<T extends object>(
  database: SqliteDatabasePort,
  sql: string,
  bind?: SqliteBindParameters,
): T[] {
  const rows: T[] = [];
  database.exec({
    sql,
    ...(bind === undefined ? {} : { bind }),
    rowMode: "object",
    callback: (row) => {
      if (row !== undefined && row !== null) {
        rows.push(row as T);
      }
    },
  });
  return rows;
}

export function execute(
  database: SqliteDatabasePort,
  sql: string,
  bind?: SqliteBindParameters,
): void {
  if (bind === undefined) {
    database.exec(sql);
    return;
  }
  database.exec({ sql, bind });
}

function scalarText(
  database: SqliteDatabasePort,
  key: string,
): string | undefined {
  const row = queryRows<{ value: string }>(
    database,
    "SELECT value FROM schema_meta WHERE key = ?1",
    [key],
  )[0];
  return row?.value;
}

function toCount(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function tableExists(
  database: SqliteDatabasePort,
  table: string,
): boolean {
  return (
    queryRows<{ readonly name: string }>(
      database,
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1",
      [table],
    ).length > 0
  );
}

function addColumnIfMissing(
  database: SqliteDatabasePort,
  table: string,
  column: string,
  definition: string,
): void {
  if (!tableExists(database, table)) {
    return;
  }
  const columns = new Set(
    queryRows<{ readonly name: string }>(
      database,
      `PRAGMA table_info(${table})`,
    ).map((row) => row.name),
  );
  if (columns.has(column)) {
    return;
  }
  execute(
    database,
    `ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`,
  );
}

function migrateArchiveIndexV1ToV2(
  database: SqliteDatabasePort,
): void {
  const columns = new Set(
    queryRows<{ readonly name: string }>(
      database,
      "PRAGMA table_info(conversations)",
    ).map((row) => row.name),
  );
  execute(database, "BEGIN IMMEDIATE");
  try {
    for (const column of [
      "is_starred",
      "is_archived",
      "is_pinned",
    ] as const) {
      if (columns.has(column)) {
        continue;
      }
      execute(
        database,
        `ALTER TABLE conversations ADD COLUMN ${column} INTEGER CHECK (${column} IS NULL OR ${column} IN (0, 1))`,
      );
    }
    execute(
      database,
      "UPDATE schema_meta SET value = ?1 WHERE key = 'schema_version'",
      [String(ARCHIVE_INDEX_SCHEMA_VERSION_V2)],
    );
    execute(
      database,
      "UPDATE archive_state SET schema_version = ?1 WHERE id = 1",
      [ARCHIVE_INDEX_SCHEMA_VERSION_V2],
    );
    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve the migration failure.
    }
    throw error;
  }
}

function migrateArchiveIndexV2ToV3(
  database: SqliteDatabasePort,
): void {
  execute(database, "BEGIN IMMEDIATE");
  try {
    const definition =
      "INTEGER CHECK (output_format_version IS NULL OR output_format_version >= 1)";
    addColumnIfMissing(
      database,
      "conversations",
      "output_format_version",
      definition,
    );
    addColumnIfMissing(
      database,
      "conversation_revisions",
      "output_format_version",
      definition,
    );
    execute(
      database,
      "UPDATE schema_meta SET value = ?1 WHERE key = 'schema_version'",
      [String(ARCHIVE_INDEX_SCHEMA_VERSION)],
    );
    execute(
      database,
      "UPDATE archive_state SET schema_version = ?1 WHERE id = 1",
      [ARCHIVE_INDEX_SCHEMA_VERSION],
    );
    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve the migration failure.
    }
    throw error;
  }
}

export function readArchiveIndexState(
  database: SqliteDatabasePort,
): ArchiveIndexState | undefined {
  const row = queryRows<{
    archive_uuid: string;
    schema_version: number;
    archive_contract_version: string;
    current_index_generation: number | bigint;
    current_index_sha256: string | null;
    last_commit_id: string | null;
    updated_at: string;
  }>(
    database,
    `SELECT
       archive_uuid,
       schema_version,
       archive_contract_version,
       current_index_generation,
       current_index_sha256,
       last_commit_id,
       updated_at
     FROM archive_state
     WHERE id = 1`,
  )[0];

  if (row === undefined) {
    return undefined;
  }

  return Object.freeze({
    archiveUuid: row.archive_uuid,
    schemaVersion: row.schema_version,
    archiveContractVersion: row.archive_contract_version,
    currentIndexGeneration: toCount(row.current_index_generation),
    currentIndexSha256: row.current_index_sha256,
    lastCommitId: row.last_commit_id,
    updatedAt: row.updated_at,
  });
}

function repairLegacyRunItemsAttemptScope(
  database: SqliteDatabasePort,
): void {
  const foreignKeys = queryRows<{
    readonly table: string;
    readonly from: string;
  }>(
    database,
    "PRAGMA foreign_key_list(run_items)",
  );
  const legacyConversationForeignKey =
    foreignKeys.some(
      (row) =>
        row.table === "conversations" &&
        row.from === "conversation_id",
    );
  if (!legacyConversationForeignKey) {
    return;
  }

  execute(database, "BEGIN IMMEDIATE");
  try {
    database.exec(
      `CREATE TABLE run_items_attempt_scope_repair (
         run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
         conversation_id TEXT NOT NULL,
         status TEXT NOT NULL,
         candidate_class TEXT,
         attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
         error_code TEXT,
         commit_id TEXT REFERENCES transactions(commit_id) ON DELETE SET NULL,
         PRIMARY KEY (run_id, conversation_id)
       );
       INSERT INTO run_items_attempt_scope_repair(
         run_id,
         conversation_id,
         status,
         candidate_class,
         attempt_count,
         error_code,
         commit_id
       )
       SELECT
         run_id,
         conversation_id,
         status,
         candidate_class,
         attempt_count,
         error_code,
         commit_id
       FROM run_items;
       DROP TABLE run_items;
       ALTER TABLE run_items_attempt_scope_repair RENAME TO run_items;
       CREATE INDEX IF NOT EXISTS idx_run_items_status
         ON run_items(run_id, status);`,
    );
    execute(database, "COMMIT");
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve the migration failure.
    }
    throw error;
  }
}

export function initializeArchiveIndex(
  database: SqliteDatabasePort,
  initialization: ArchiveIndexInitialization,
): ArchiveIndexState {
  if (initialization.archiveUuid.trim().length === 0) {
    throw new ArchiveIndexError(
      "INVALID_ARCHIVE_UUID",
      "archiveUuid must be non-empty",
    );
  }

  database.exec(ARCHIVE_INDEX_BOOTSTRAP_SQL);

  let existingVersionText = scalarText(database, "schema_version");
  if (
    existingVersionText !== undefined &&
    Number(existingVersionText) ===
      ARCHIVE_INDEX_PREVIOUS_SCHEMA_VERSION
  ) {
    migrateArchiveIndexV1ToV2(database);
    existingVersionText = scalarText(
      database,
      "schema_version",
    );
  }
  if (
    existingVersionText !== undefined &&
    Number(existingVersionText) ===
      ARCHIVE_INDEX_SCHEMA_VERSION_V2
  ) {
    migrateArchiveIndexV2ToV3(database);
    existingVersionText = scalarText(
      database,
      "schema_version",
    );
  }
  if (
    existingVersionText !== undefined &&
    Number(existingVersionText) !== ARCHIVE_INDEX_SCHEMA_VERSION
  ) {
    throw new ArchiveIndexError(
      "UNSUPPORTED_SCHEMA_VERSION",
      `Archive Index schema version ${existingVersionText} is unsupported; expected ${ARCHIVE_INDEX_SCHEMA_VERSION}`,
    );
  }

  const existingContractVersion = scalarText(
    database,
    "archive_contract_version",
  );
  if (
    existingContractVersion !== undefined &&
    existingContractVersion !== ARCHIVE_INDEX_CONTRACT_VERSION
  ) {
    throw new ArchiveIndexError(
      "CONTRACT_VERSION_MISMATCH",
      `Archive Index contract version ${existingContractVersion} does not match ${ARCHIVE_INDEX_CONTRACT_VERSION}`,
    );
  }

  database.exec(ARCHIVE_INDEX_SCHEMA_SQL);
  repairLegacyRunItemsAttemptScope(database);

  execute(
    database,
    "INSERT OR IGNORE INTO schema_meta(key, value) VALUES('schema_version', ?1)",
    [String(ARCHIVE_INDEX_SCHEMA_VERSION)],
  );
  execute(
    database,
    "INSERT OR IGNORE INTO schema_meta(key, value) VALUES('archive_contract_version', ?1)",
    [ARCHIVE_INDEX_CONTRACT_VERSION],
  );

  const existing = readArchiveIndexState(database);
  if (existing !== undefined) {
    if (
      existing.schemaVersion !==
      ARCHIVE_INDEX_SCHEMA_VERSION
    ) {
      throw new ArchiveIndexError(
        "UNSUPPORTED_SCHEMA_VERSION",
        `Archive state schema version ${String(existing.schemaVersion)} is unsupported; expected ${ARCHIVE_INDEX_SCHEMA_VERSION}`,
      );
    }
    if (
      existing.archiveContractVersion !==
      ARCHIVE_INDEX_CONTRACT_VERSION
    ) {
      throw new ArchiveIndexError(
        "CONTRACT_VERSION_MISMATCH",
        `Archive state contract version ${existing.archiveContractVersion} does not match ${ARCHIVE_INDEX_CONTRACT_VERSION}`,
      );
    }
    if (existing.archiveUuid !== initialization.archiveUuid) {
      throw new ArchiveIndexError(
        "ARCHIVE_UUID_MISMATCH",
        `Archive UUID mismatch: expected ${initialization.archiveUuid}, found ${existing.archiveUuid}`,
      );
    }
    return existing;
  }

  execute(
    database,
    `INSERT INTO archive_state(
       id,
       archive_uuid,
       schema_version,
       archive_contract_version,
       current_index_generation,
       current_index_sha256,
       last_commit_id,
       updated_at
     ) VALUES(1, ?1, ?2, ?3, 0, NULL, NULL, ?4)`,
    [
      initialization.archiveUuid,
      ARCHIVE_INDEX_SCHEMA_VERSION,
      ARCHIVE_INDEX_CONTRACT_VERSION,
      initialization.now,
    ],
  );

  const created = readArchiveIndexState(database);
  if (created === undefined) {
    throw new ArchiveIndexError(
      "INDEX_VALIDATION_FAILED",
      "Archive Index state was not created",
    );
  }
  return created;
}

export function validateArchiveIndex(
  database: SqliteDatabasePort,
): ArchiveIndexValidation {
  const quickRows = queryRows<Record<string, string>>(
    database,
    "PRAGMA quick_check",
  );
  const quickCheck =
    quickRows
      .flatMap((row) => Object.values(row))
      .filter((value) => typeof value === "string")
      .join(",") || "missing";

  const foreignKeyIssues = queryRows<Record<string, unknown>>(
    database,
    "PRAGMA foreign_key_check",
  );
  const foreignKeysRow = queryRows<{ foreign_keys: number | bigint }>(
    database,
    "PRAGMA foreign_keys",
  )[0];
  const schemaVersionText = scalarText(database, "schema_version");
  const archiveContractVersion =
    scalarText(
      database,
      "archive_contract_version",
    ) ?? null;
  const archiveStateCountRow = queryRows<{
    count: number | bigint;
  }>(
    database,
    "SELECT COUNT(*) AS count FROM archive_state",
  )[0];
  const archiveStateRow = queryRows<{
    schema_version: number | bigint;
    archive_contract_version: string;
  }>(
    database,
    `SELECT schema_version, archive_contract_version
     FROM archive_state
     WHERE id = 1`,
  )[0];
  const lineageRow = queryRows<{
    count: number | bigint;
  }>(
    database,
    `SELECT
       (
         SELECT COUNT(*)
         FROM conversation_revisions AS r
         LEFT JOIN runs AS x
           ON x.run_id = r.run_id
         WHERE r.run_id IS NOT NULL
           AND x.run_id IS NULL
       ) +
       (
         SELECT COUNT(*)
         FROM ingest_sources AS s
         LEFT JOIN runs AS x
           ON x.run_id = s.run_id
         WHERE s.run_id IS NOT NULL
           AND x.run_id IS NULL
       ) +
       (
         SELECT COUNT(*)
         FROM run_items AS i
         LEFT JOIN transactions AS t
           ON t.commit_id = i.commit_id
         WHERE i.commit_id IS NOT NULL
           AND t.commit_id IS NULL
       ) +
       (
         SELECT COUNT(*)
         FROM archive_state AS a
         LEFT JOIN transactions AS t
           ON t.commit_id = a.last_commit_id
         WHERE a.last_commit_id IS NOT NULL
           AND t.commit_id IS NULL
       ) AS count`,
  )[0];
  const logicalCurrentRevisionRow = queryRows<{
    count: number | bigint;
  }>(
    database,
    `SELECT COUNT(*) AS count
     FROM conversations AS c
     WHERE
       (
         c.status = 'ACCEPTED'
         OR c.current_revision > 0
         OR c.current_raw_sha256 IS NOT NULL
         OR EXISTS (
           SELECT 1
           FROM conversation_revisions AS claimed
           WHERE claimed.conversation_id = c.conversation_id
             AND claimed.is_current = 1
         )
       )
       AND (
         c.current_revision < 1
         OR c.current_raw_sha256 IS NULL
         OR (
           SELECT COUNT(*)
           FROM conversation_revisions AS r
           WHERE r.conversation_id = c.conversation_id
             AND r.is_current = 1
         ) <> 1
         OR NOT EXISTS (
           SELECT 1
           FROM conversation_revisions AS r
           WHERE r.conversation_id = c.conversation_id
             AND r.revision_no = c.current_revision
             AND r.is_current = 1
             AND r.raw_sha256 = c.current_raw_sha256
         )
       )`,
  )[0];

  const schemaVersion =
    schemaVersionText === undefined
      ? null
      : Number(schemaVersionText);
  const archiveStateCount =
    archiveStateCountRow === undefined
      ? 0
      : toCount(archiveStateCountRow.count);
  const archiveStateSchemaVersion =
    archiveStateRow === undefined
      ? null
      : toCount(archiveStateRow.schema_version);
  const archiveStateContractVersion =
    archiveStateRow?.archive_contract_version ?? null;
  const lineageIssueCount =
    lineageRow === undefined
      ? 0
      : toCount(lineageRow.count);
  const logicalCurrentRevisionIssueCount =
    logicalCurrentRevisionRow === undefined
      ? 0
      : toCount(
          logicalCurrentRevisionRow.count,
        );
  const foreignKeysEnabled =
    foreignKeysRow !== undefined &&
    toCount(foreignKeysRow.foreign_keys) === 1;

  return Object.freeze({
    valid:
      quickCheck === "ok" &&
      foreignKeyIssues.length === 0 &&
      foreignKeysEnabled &&
      schemaVersion === ARCHIVE_INDEX_SCHEMA_VERSION &&
      archiveContractVersion ===
        ARCHIVE_INDEX_CONTRACT_VERSION &&
      archiveStateCount === 1 &&
      archiveStateSchemaVersion ===
        ARCHIVE_INDEX_SCHEMA_VERSION &&
      archiveStateContractVersion ===
        ARCHIVE_INDEX_CONTRACT_VERSION &&
      lineageIssueCount === 0 &&
      logicalCurrentRevisionIssueCount === 0,
    quickCheck,
    foreignKeyIssueCount: foreignKeyIssues.length,
    foreignKeysEnabled,
    schemaVersion,
    archiveStateCount,
    archiveContractVersion,
    archiveStateSchemaVersion,
    archiveStateContractVersion,
    lineageIssueCount,
    logicalCurrentRevisionIssueCount,
  });
}

export function assertArchiveIndexValid(
  database: SqliteDatabasePort,
): ArchiveIndexValidation {
  const result = validateArchiveIndex(database);
  if (!result.valid) {
    throw new ArchiveIndexError(
      "INDEX_VALIDATION_FAILED",
      `Archive Index validation failed: quick_check=${result.quickCheck}, foreign_key_issues=${result.foreignKeyIssueCount}, lineage_issues=${String(result.lineageIssueCount ?? 0)}, logical_current_revision_issues=${String(result.logicalCurrentRevisionIssueCount ?? 0)}, foreign_keys_enabled=${result.foreignKeysEnabled}, schema_version=${String(result.schemaVersion)}, archive_contract_version=${String(result.archiveContractVersion ?? null)}, archive_state_schema_version=${String(result.archiveStateSchemaVersion ?? null)}, archive_state_contract_version=${String(result.archiveStateContractVersion ?? null)}, archive_state_count=${result.archiveStateCount}`,
    );
  }
  return result;
}

export interface IndexCompletionProjection {
  readonly owner: "T011";
  readonly present: boolean;
  readonly valid: boolean;
  readonly quickCheck: string | null;
  readonly foreignKeyIssueCount: number | null;
  readonly foreignKeysEnabled: boolean | null;
  readonly schemaVersion: number | null;
  readonly archiveStateCount: number | null;
  readonly currentIndexSha256: string | null;
  readonly blocksCleanComplete: boolean;
}

export function projectIndexCompletionAxis(
  validation: ArchiveIndexValidation | null,
  state: ArchiveIndexState | null,
): IndexCompletionProjection {
  const recomputed = validation !== null &&
    state !== null &&
    validation.quickCheck === "ok" &&
    validation.foreignKeyIssueCount === 0 &&
    validation.foreignKeysEnabled === true &&
    validation.schemaVersion === ARCHIVE_INDEX_SCHEMA_VERSION &&
    validation.archiveStateCount === 1 &&
    (validation.archiveContractVersion ??
      ARCHIVE_INDEX_CONTRACT_VERSION) ===
      ARCHIVE_INDEX_CONTRACT_VERSION &&
    (validation.archiveStateSchemaVersion ??
      ARCHIVE_INDEX_SCHEMA_VERSION) ===
      ARCHIVE_INDEX_SCHEMA_VERSION &&
    (validation.archiveStateContractVersion ??
      ARCHIVE_INDEX_CONTRACT_VERSION) ===
      ARCHIVE_INDEX_CONTRACT_VERSION &&
    (validation.lineageIssueCount ?? 0) === 0 &&
    (validation.logicalCurrentRevisionIssueCount ?? 0) === 0 &&
    validation.valid === true &&
    state.schemaVersion === ARCHIVE_INDEX_SCHEMA_VERSION &&
    state.archiveContractVersion ===
      ARCHIVE_INDEX_CONTRACT_VERSION;

  return Object.freeze({
    owner: "T011" as const,
    present: validation !== null && state !== null,
    valid: recomputed,
    quickCheck: validation?.quickCheck ?? null,
    foreignKeyIssueCount: validation?.foreignKeyIssueCount ?? null,
    foreignKeysEnabled: validation?.foreignKeysEnabled ?? null,
    schemaVersion: validation?.schemaVersion ?? null,
    archiveStateCount: validation?.archiveStateCount ?? null,
    currentIndexSha256: state?.currentIndexSha256 ?? null,
    blocksCleanComplete: !recomputed,
  });
}
