import {
  ARCHIVE_INDEX_BOOTSTRAP_SQL,
  ARCHIVE_INDEX_CONTRACT_VERSION,
  ARCHIVE_INDEX_SCHEMA_SQL,
  ARCHIVE_INDEX_SCHEMA_VERSION,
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

  const existingVersionText = scalarText(database, "schema_version");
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
  const archiveStateRow = queryRows<{ count: number | bigint }>(
    database,
    "SELECT COUNT(*) AS count FROM archive_state",
  )[0];

  const schemaVersion =
    schemaVersionText === undefined
      ? null
      : Number(schemaVersionText);
  const archiveStateCount =
    archiveStateRow === undefined
      ? 0
      : toCount(archiveStateRow.count);
  const foreignKeysEnabled =
    foreignKeysRow !== undefined &&
    toCount(foreignKeysRow.foreign_keys) === 1;

  return Object.freeze({
    valid:
      quickCheck === "ok" &&
      foreignKeyIssues.length === 0 &&
      foreignKeysEnabled &&
      schemaVersion === ARCHIVE_INDEX_SCHEMA_VERSION &&
      archiveStateCount === 1,
    quickCheck,
    foreignKeyIssueCount: foreignKeyIssues.length,
    foreignKeysEnabled,
    schemaVersion,
    archiveStateCount,
  });
}

export function assertArchiveIndexValid(
  database: SqliteDatabasePort,
): ArchiveIndexValidation {
  const result = validateArchiveIndex(database);
  if (!result.valid) {
    throw new ArchiveIndexError(
      "INDEX_VALIDATION_FAILED",
      `Archive Index validation failed: quick_check=${result.quickCheck}, foreign_key_issues=${result.foreignKeyIssueCount}, foreign_keys_enabled=${result.foreignKeysEnabled}, schema_version=${String(result.schemaVersion)}, archive_state_count=${result.archiveStateCount}`,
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
    validation.valid === true &&
    state.schemaVersion === ARCHIVE_INDEX_SCHEMA_VERSION;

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
