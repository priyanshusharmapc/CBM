import {
  ARCHIVE_WORKFLOW_MODES,
  type ArchiveWorkflowMode,
} from "./archive-workflows.js";
import {
  queryRows,
  validateArchiveIndex,
  type ArchiveIndexValidation,
  type SqliteDatabasePort,
} from "../index/archive-index.js";

export const MANUAL_RESUME_SCHEMA_VERSION = 1 as const;

export const REMOTE_RESUME_STARTUP_POLICY =
  "BLOCKED_UNTIL_EXPLICIT_USER_ACTION" as const;

export const REMOTE_RESUME_AUTHORIZED_POLICY =
  "EXPLICIT_FOREGROUND_USER_ACTION" as const;

export const MANUAL_RESUME_AUTHORIZATION_MAX_AGE_MS =
  5 * 60_000;
export const MANUAL_RESUME_AUTHORIZATION_MAX_FUTURE_SKEW_MS =
  30_000;

const MANUAL_RESUME_AUTHORIZATION_BRAND =
  Symbol("manual-resume-authorization");

export interface ResumableRunItemSnapshot {
  readonly conversationId: string;
  readonly status: string;
  readonly candidateClass: string | null;
  readonly attemptCount: number;
  readonly errorCode: string | null;
  readonly commitId: string | null;
  readonly classification:
    | "completed"
    | "failed"
    | "pending";
}

export interface ResumableRunCounts {
  readonly total: number;
  readonly completed: number;
  readonly failed: number;
  readonly pending: number;
}

export interface ResumableRunArchiveHealth {
  readonly valid: boolean;
  readonly quickCheck: string;
  readonly foreignKeyIssueCount: number;
  readonly foreignKeysEnabled: boolean;
  readonly schemaVersion: number | null;
  readonly archiveStateCount: number;
}

export interface ResumableRunSnapshot {
  readonly schemaVersion:
    typeof MANUAL_RESUME_SCHEMA_VERSION;
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly runStatus: string;
  readonly startedAt: string;
  readonly lastActivityAt: string;
  readonly scopeJson: string;
  readonly settingsFingerprint: string;
  readonly archiveBaseGeneration: number | null;
  readonly archiveFinalGeneration: number | null;
  readonly summaryRelpath: string | null;
  readonly forensicManifestRelpath: string | null;
  readonly destination: string | null;
  readonly counts: ResumableRunCounts;
  readonly items: readonly ResumableRunItemSnapshot[];
  readonly archiveHealth: ResumableRunArchiveHealth;
  readonly remoteAdmission:
    typeof REMOTE_RESUME_STARTUP_POLICY;
  readonly localSafeStatePreserved: true;
}

export interface ManualResumeCommand {
  readonly action: "resume";
  readonly origin: string;
  readonly runId: string;
  readonly interactionId: string;
  readonly issuedAt: string;
}

export interface ManualResumeLocalRecoveryHealth {
  readonly ready: boolean;
  readonly reason: string;
}

export interface ManualResumeAuthorization {
  readonly [MANUAL_RESUME_AUTHORIZATION_BRAND]: true;
  readonly schemaVersion:
    typeof MANUAL_RESUME_SCHEMA_VERSION;
  readonly authorizationKind: "manual-resume";
  readonly runId: string;
  readonly lineageRunId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly interactionId: string;
  readonly issuedAt: string;
  readonly settingsFingerprint: string;
  readonly scopeJson: string;
  readonly localSafeStatePreserved: true;
  readonly scheduled: false;
  readonly automatic: false;
  readonly remoteAdmission:
    typeof REMOTE_RESUME_AUTHORIZED_POLICY;
}

export class ManualResumeError extends Error {
  readonly code:
    | "RUN_NOT_RESUMABLE"
    | "EXPLICIT_USER_ACTION_REQUIRED"
    | "RUN_ID_MISMATCH"
    | "INVALID_INTERACTION_ID"
    | "INVALID_ISSUED_AT"
    | "ARCHIVE_HEALTH_INVALID";

  constructor(
    code: ManualResumeError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ManualResumeError";
    this.code = code;
  }
}

function canonicalResumeTimestamp(
  value: unknown,
  label: string,
): string {
  if (typeof value !== "string") {
    throw new ManualResumeError(
      "INVALID_ISSUED_AT",
      label + " must be a canonical ISO-8601 UTC timestamp",
    );
  }
  const normalized = value.trim();
  const parsed = Date.parse(normalized);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(
      normalized,
    ) ||
    !Number.isFinite(parsed) ||
    new Date(parsed).toISOString() !== normalized
  ) {
    throw new ManualResumeError(
      "INVALID_ISSUED_AT",
      label + " must be a canonical ISO-8601 UTC timestamp",
    );
  }
  return normalized;
}

function assertAuthorizationFresh(
  issuedAt: string,
  nowIso: string,
): void {
  const issued =
    Date.parse(
      canonicalResumeTimestamp(
        issuedAt,
        "manual Resume issuedAt",
      ),
    );
  const now =
    Date.parse(
      canonicalResumeTimestamp(
        nowIso,
        "manual Resume validation clock",
      ),
    );
  if (
    issued >
    now +
      MANUAL_RESUME_AUTHORIZATION_MAX_FUTURE_SKEW_MS
  ) {
    throw new ManualResumeError(
      "INVALID_ISSUED_AT",
      "manual Resume authorization is too far in the future",
    );
  }
  if (
    now - issued >
    MANUAL_RESUME_AUTHORIZATION_MAX_AGE_MS
  ) {
    throw new ManualResumeError(
      "INVALID_ISSUED_AT",
      "manual Resume authorization has expired",
    );
  }
}

interface OpenRunRow {
  readonly run_id: string;
  readonly mode: string;
  readonly started_at: string;
  readonly status: string;
  readonly scope_json: string;
  readonly settings_fingerprint: string;
  readonly archive_base_generation: number | bigint | null;
  readonly archive_final_generation: number | bigint | null;
  readonly summary_relpath: string | null;
  readonly forensic_manifest_relpath: string | null;
}

interface RunItemRow {
  readonly conversation_id: string;
  readonly status: string;
  readonly candidate_class: string | null;
  readonly attempt_count: number | bigint;
  readonly error_code: string | null;
  readonly commit_id: string | null;
}

interface ActivityRow {
  readonly activity_at: string | null;
}

const COMPLETED_ITEM_STATUSES = new Set([
  "COMMITTED",
  "ACCEPTED_NEW",
  "ACCEPTED",
  "REPAIRED",
  "UNCHANGED",
  "REJECTED",
  "UNAVAILABLE",
]);

function numberValue(
  value: number | bigint | null,
): number | null {
  if (value === null) {
    return null;
  }
  return typeof value === "bigint"
    ? Number(value)
    : value;
}

function countValue(value: number | bigint): number {
  return typeof value === "bigint"
    ? Number(value)
    : value;
}

function isResumableRunStatus(
  value: string,
): boolean {
  return (
    value === "RUNNING" ||
    value === "INTERRUPTED"
  );
}

function isArchiveWorkflowMode(
  value: string,
): value is ArchiveWorkflowMode {
  return (
    ARCHIVE_WORKFLOW_MODES as readonly string[]
  ).includes(value);
}

function classifyItem(
  row: RunItemRow,
): ResumableRunItemSnapshot["classification"] {
  if (
    COMPLETED_ITEM_STATUSES.has(
      row.status,
    )
  ) {
    return "completed";
  }
  if (
    row.status === "FAILED" ||
    row.error_code !== null
  ) {
    return "failed";
  }
  return "pending";
}

function parseDestination(scopeJson: string): string | null {
  try {
    const parsed = JSON.parse(scopeJson) as unknown;
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }

    const record = parsed as Record<string, unknown>;
    for (const key of [
      "destination",
      "destinationRelpath",
      "archiveRootLabel",
    ]) {
      const value = record[key];
      if (
        typeof value === "string" &&
        value.trim().length > 0
      ) {
        return value;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function archiveHealth(
  result: ArchiveIndexValidation,
): ResumableRunArchiveHealth {
  return Object.freeze({
    valid: result.valid,
    quickCheck: result.quickCheck,
    foreignKeyIssueCount:
      result.foreignKeyIssueCount,
    foreignKeysEnabled:
      result.foreignKeysEnabled,
    schemaVersion: result.schemaVersion,
    archiveStateCount: result.archiveStateCount,
  });
}

function readLastActivityAt(
  database: SqliteDatabasePort,
  runId: string,
  startedAt: string,
): string {
  const row = queryRows<ActivityRow>(
    database,
    `SELECT MAX(activity_at) AS activity_at
     FROM (
       SELECT ?2 AS activity_at
       UNION ALL
       SELECT started_at
       FROM transactions
       WHERE run_id = ?1
       UNION ALL
       SELECT committed_at
       FROM transactions
       WHERE run_id = ?1
         AND committed_at IS NOT NULL
       UNION ALL
       SELECT recovered_at
       FROM transactions
       WHERE run_id = ?1
         AND recovered_at IS NOT NULL
       UNION ALL
       SELECT created_at
       FROM verification_results
       WHERE run_id = ?1
       UNION ALL
       SELECT last_seen_at
       FROM problems
       WHERE run_id = ?1
     )`,
    [runId, startedAt],
  )[0];

  return row?.activity_at ?? startedAt;
}

function selectedConversationIds(
  scopeJson: string,
): readonly string[] {
  try {
    const parsed =
      JSON.parse(scopeJson) as {
        readonly selectedConversationIds?:
          unknown;
      };
    if (
      !Array.isArray(
        parsed.selectedConversationIds,
      )
    ) {
      return Object.freeze([]);
    }
    return Object.freeze(
      Array.from(
        new Set(
          parsed.selectedConversationIds.filter(
            (
              value,
            ): value is string =>
              typeof value ===
                "string" &&
              value.trim().length > 0,
          ),
        ),
      ).sort(
        (left, right) =>
          left.localeCompare(right),
      ),
    );
  } catch {
    return Object.freeze([]);
  }
}

function stableItems(
  database: SqliteDatabasePort,
  runId: string,
  scopeJson: string,
): readonly ResumableRunItemSnapshot[] {
  const persisted =
    queryRows<RunItemRow>(
      database,
      `SELECT
         conversation_id,
         status,
         candidate_class,
         attempt_count,
         error_code,
         commit_id
       FROM run_items
       WHERE run_id = ?1
       ORDER BY conversation_id`,
      [runId],
    );
  const byId =
    new Map(
      persisted.map((row) => [
        row.conversation_id,
        row,
      ]),
    );
  const scoped =
    selectedConversationIds(
      scopeJson,
    );
  const ids =
    Array.from(
      new Set([
        ...scoped,
        ...persisted.map(
          (row) =>
            row.conversation_id,
        ),
      ]),
    ).sort(
      (left, right) =>
        left.localeCompare(right),
    );

  return Object.freeze(
    ids.map((conversationId) => {
      const row =
        byId.get(conversationId);
      if (row === undefined) {
        return Object.freeze({
          conversationId,
          status: "PENDING",
          candidateClass: null,
          attemptCount: 0,
          errorCode: null,
          commitId: null,
          classification:
            "pending" as const,
        });
      }
      return Object.freeze({
        conversationId:
          row.conversation_id,
        status: row.status,
        candidateClass:
          row.candidate_class,
        attemptCount: countValue(
          row.attempt_count,
        ),
        errorCode:
          row.error_code,
        commitId: row.commit_id,
        classification:
          classifyItem(row),
      });
    }),
  );
}

function counts(
  items: readonly ResumableRunItemSnapshot[],
): ResumableRunCounts {
  let completed = 0;
  let failed = 0;
  let pending = 0;

  for (const item of items) {
    switch (item.classification) {
      case "completed":
        completed += 1;
        break;
      case "failed":
        failed += 1;
        break;
      case "pending":
        pending += 1;
        break;
    }
  }

  return Object.freeze({
    total: items.length,
    completed,
    failed,
    pending,
  });
}

export function detectResumableRuns(
  database: SqliteDatabasePort,
): readonly ResumableRunSnapshot[] {
  const health = archiveHealth(
    validateArchiveIndex(database),
  );

  const rows = queryRows<OpenRunRow>(
    database,
    `SELECT
       run_id,
       mode,
       started_at,
       status,
       scope_json,
       settings_fingerprint,
       archive_base_generation,
       archive_final_generation,
       summary_relpath,
       forensic_manifest_relpath
     FROM runs
     WHERE ended_at IS NULL
     ORDER BY started_at DESC, run_id`,
  );

  return Object.freeze(
    rows
      .filter((row) =>
        isArchiveWorkflowMode(row.mode) &&
        isResumableRunStatus(row.status),
      )
      .map((row) => {
        const items = stableItems(
          database,
          row.run_id,
          row.scope_json,
        );
        return Object.freeze({
          schemaVersion:
            MANUAL_RESUME_SCHEMA_VERSION,
          runId: row.run_id,
          mode: row.mode as ArchiveWorkflowMode,
          runStatus: row.status,
          startedAt: row.started_at,
          lastActivityAt: readLastActivityAt(
            database,
            row.run_id,
            row.started_at,
          ),
          scopeJson: row.scope_json,
          settingsFingerprint:
            row.settings_fingerprint,
          archiveBaseGeneration: numberValue(
            row.archive_base_generation,
          ),
          archiveFinalGeneration: numberValue(
            row.archive_final_generation,
          ),
          summaryRelpath: row.summary_relpath,
          forensicManifestRelpath:
            row.forensic_manifest_relpath,
          destination: parseDestination(
            row.scope_json,
          ),
          counts: counts(items),
          items,
          archiveHealth: health,
          remoteAdmission:
            REMOTE_RESUME_STARTUP_POLICY,
          localSafeStatePreserved: true as const,
        });
      }),
  );
}

export function findResumableRun(
  database: SqliteDatabasePort,
  runId: string,
): ResumableRunSnapshot | null {
  const normalized = runId.trim();
  if (normalized.length === 0) {
    return null;
  }
  return (
    detectResumableRuns(database).find(
      (run) => run.runId === normalized,
    ) ?? null
  );
}

export function authorizeManualResume(
  run: ResumableRunSnapshot,
  command: ManualResumeCommand,
  localRecoveryHealth:
    ManualResumeLocalRecoveryHealth =
      Object.freeze({
        ready: true,
        reason:
          "local transaction recovery state is stable",
      }),
): ManualResumeAuthorization {
  if (!isResumableRunStatus(run.runStatus)) {
    throw new ManualResumeError(
      "RUN_NOT_RESUMABLE",
      "manual Resume requires a genuinely open RUNNING/INTERRUPTED lineage",
    );
  }
  if (
    command.action !== "resume" ||
    command.origin !== "foreground-user"
  ) {
    throw new ManualResumeError(
      "EXPLICIT_USER_ACTION_REQUIRED",
      "remote resume requires an explicit foreground-user Resume command",
    );
  }
  if (command.runId !== run.runId) {
    throw new ManualResumeError(
      "RUN_ID_MISMATCH",
      "manual Resume command does not match the resumable run",
    );
  }
  if (command.interactionId.trim().length === 0) {
    throw new ManualResumeError(
      "INVALID_INTERACTION_ID",
      "manual Resume requires a non-empty interactionId",
    );
  }
  const issuedAt =
    canonicalResumeTimestamp(
      command.issuedAt,
      "manual Resume issuedAt",
    );
  if (
    !run.archiveHealth.valid ||
    !localRecoveryHealth.ready
  ) {
    throw new ManualResumeError(
      "ARCHIVE_HEALTH_INVALID",
      !run.archiveHealth.valid
        ? "manual Resume cannot authorize remote work while archive health is invalid"
        : "manual Resume cannot authorize remote work while local Recovery is required: " +
            localRecoveryHealth.reason,
    );
  }

  return Object.freeze({
    [MANUAL_RESUME_AUTHORIZATION_BRAND]:
      true as const,
    schemaVersion:
      MANUAL_RESUME_SCHEMA_VERSION,
    authorizationKind: "manual-resume" as const,
    runId: run.runId,
    lineageRunId: run.runId,
    mode: run.mode,
    interactionId: command.interactionId,
    issuedAt,
    settingsFingerprint:
      run.settingsFingerprint,
    scopeJson: run.scopeJson,
    localSafeStatePreserved: true as const,
    scheduled: false as const,
    automatic: false as const,
    remoteAdmission:
      REMOTE_RESUME_AUTHORIZED_POLICY,
  });
}

export function assertManualResumeAuthorization(
  authorization: ManualResumeAuthorization,
  runId: string,
  nowIso: string,
): void {
  if (
    authorization[MANUAL_RESUME_AUTHORIZATION_BRAND] !== true ||
    authorization.authorizationKind !==
      "manual-resume" ||
    authorization.remoteAdmission !==
      REMOTE_RESUME_AUTHORIZED_POLICY ||
    authorization.scheduled !== false ||
    authorization.automatic !== false ||
    authorization.interactionId.trim().length === 0 ||
    authorization.lineageRunId !== runId ||
    authorization.runId !== runId
  ) {
    throw new ManualResumeError(
      "RUN_NOT_RESUMABLE",
      "remote resume admission lacks a valid manual Resume authorization for this run",
    );
  }
  assertAuthorizationFresh(
    authorization.issuedAt,
    nowIso,
  );
}
