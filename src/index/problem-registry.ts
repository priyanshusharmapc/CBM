import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "./archive-index.js";
import { REJECTED_CANDIDATE_PROBLEM_CATEGORY } from "./revision-ledger.js";

export const PROBLEM_REGISTRY_SCHEMA_VERSION = 1 as const;

export const PROBLEM_CATEGORIES = [
  "conversation-http-5xx",
  "conversation-source-failure",
  "attachment-failure",
  "project-source-failure",
  "protected-rejected-candidate",
  "filesystem-issue",
  "integrity-failure",
  "conversion-verification-failure",
  "archive-verification-failure",
  "externally-added-unverified-content",
] as const;

export type ProblemCategory =
  (typeof PROBLEM_CATEGORIES)[number];

export type ProblemSeverity =
  | "INFO"
  | "WARNING"
  | "ERROR"
  | "CRITICAL";

export type ProblemCurrentState =
  | "OPEN"
  | "RETRY_WAIT"
  | "DEFERRED"
  | "BLOCKED"
  | "RECOVERED"
  | "USER_REVIEWED";

export type ActiveProblemState = Exclude<
  ProblemCurrentState,
  "RECOVERED" | "USER_REVIEWED"
>;

export interface ProblemConversationContext {
  readonly conversationId: string;
  readonly conversationTitle: string;
  readonly scope: "general" | "project" | null;
  readonly projectId: string | null;
  readonly projectName: string | null;
  readonly archiveRelpath: string | null;
}

export interface ProblemOccurrence {
  readonly occurredAt: string;
  readonly runId: string | null;
  readonly attemptNumber: number;
  readonly httpStatus: number | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly retryState: string | null;
  readonly evidenceIds: readonly string[];
  readonly context: ProblemConversationContext;
}

export interface ProblemRecoveryEvent {
  readonly recoveredAt: string;
  readonly runId: string | null;
  readonly method:
    | "native-structured"
    | "official-export"
    | "manual-recovery"
    | "dom-recovery"
    | "other";
  readonly sourceType: string;
  readonly sourceRef: string | null;
  readonly evidenceIds: readonly string[];
  readonly archiveRelpath: string | null;
  readonly notes: string | null;
}

export interface ProblemEmpiricalHypothesis {
  readonly kind:
    "official-mobile-app-message-recovery-observation";
  readonly observedAt: string;
  readonly detail: string;
  readonly sourceRef: string | null;
  readonly authority: "empirical-hypothesis-only";
  readonly mobileSpoofingAllowed: false;
  readonly privateProtocolEmulationAllowed: false;
  readonly sourceCompletenessUpgradeAllowed: false;
}

export interface ProblemDetail {
  readonly schemaVersion:
    typeof PROBLEM_REGISTRY_SCHEMA_VERSION;
  readonly context: ProblemConversationContext;
  readonly occurrences: readonly ProblemOccurrence[];
  readonly recoveries: readonly ProblemRecoveryEvent[];
  readonly runsAffected: readonly string[];
  readonly cumulativeAttempts: number;
  readonly lastHttpStatus: number | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorMessage: string | null;
  readonly currentRetryState: string | null;
  readonly empiricalHypotheses:
    readonly ProblemEmpiricalHypothesis[];
}

export interface ProblemRecord {
  readonly problemId: string;
  readonly category: ProblemCategory;
  readonly severity: ProblemSeverity;
  readonly state: ProblemCurrentState;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly occurrenceCount: number;
  readonly retryEligible: boolean;
  readonly linkedRunId: string | null;
  readonly linkedConversationId: string | null;
  readonly detail: ProblemDetail;
}

export interface ProblemOccurrenceInput {
  readonly category: ProblemCategory;
  readonly severity: ProblemSeverity;
  readonly state?: ActiveProblemState;
  readonly retryEligible: boolean;
  readonly occurredAt: string;
  readonly runId?: string | null;
  readonly attemptNumber: number;
  readonly httpStatus?: number | null;
  readonly errorCode?: string | null;
  readonly errorMessage?: string | null;
  readonly retryState?: string | null;
  readonly evidenceIds?: readonly string[];
  readonly context: ProblemConversationContext;
}

export interface Http5xxProblemOccurrenceInput
  extends Omit<
    ProblemOccurrenceInput,
    "category" | "httpStatus"
  > {
  readonly httpStatus: number;
}

export interface ProblemRecoveryInput {
  readonly category: ProblemCategory;
  readonly conversationId: string;
  readonly recoveredAt: string;
  readonly runId?: string | null;
  readonly method: ProblemRecoveryEvent["method"];
  readonly sourceType: string;
  readonly sourceRef?: string | null;
  readonly evidenceIds?: readonly string[];
  readonly archiveRelpath?: string | null;
  readonly notes?: string | null;
}

export interface MobileRecoveryHypothesisInput {
  readonly conversationId: string;
  readonly observedAt: string;
  readonly detail: string;
  readonly sourceRef?: string | null;
}

interface ProblemRow {
  readonly problem_id: string;
  readonly run_id: string | null;
  readonly conversation_id: string | null;
  readonly category: string;
  readonly severity: string;
  readonly state: string;
  readonly first_seen_at: string;
  readonly last_seen_at: string;
  readonly occurrence_count: number | bigint;
  readonly retry_eligible: number | bigint;
  readonly detail_json: string;
}

export class ProblemRegistryError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "INVALID_HTTP_STATUS"
    | "PROBLEM_NOT_FOUND"
    | "CORRUPT_PROBLEM"
    | "UNSUPPORTED_CATEGORY";

  constructor(
    code: ProblemRegistryError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ProblemRegistryError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new ProblemRegistryError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function nullableNonEmpty(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value == null) {
    return null;
  }
  return nonEmpty(value, label);
}

function normalizedTimestamp(
  value: string,
  label: string,
): string {
  const normalized = nonEmpty(value, label);
  if (!Number.isFinite(Date.parse(normalized))) {
    throw new ProblemRegistryError(
      "INVALID_INPUT",
      label + " must be a parseable timestamp",
    );
  }
  return normalized;
}

function positiveAttempt(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ProblemRegistryError(
      "INVALID_INPUT",
      "attemptNumber must be a positive safe integer",
    );
  }
  return value;
}

function normalizedEvidenceIds(
  values: readonly string[] | undefined,
): readonly string[] {
  return Object.freeze(
    Array.from(
      new Set(
        (values ?? []).map((value) =>
          nonEmpty(value, "evidenceId"),
        ),
      ),
    ).sort((left, right) =>
      left.localeCompare(right),
    ),
  );
}

function validateCategory(
  category: ProblemCategory,
): ProblemCategory {
  if (
    !(PROBLEM_CATEGORIES as readonly string[]).includes(
      category,
    )
  ) {
    throw new ProblemRegistryError(
      "UNSUPPORTED_CATEGORY",
      "unsupported problem category",
    );
  }
  return category;
}

function validateHttpStatus(
  category: ProblemCategory,
  value: number | null | undefined,
): number | null {
  if (value == null) {
    if (category === "conversation-http-5xx") {
      throw new ProblemRegistryError(
        "INVALID_HTTP_STATUS",
        "conversation-http-5xx requires HTTP status 500-599",
      );
    }
    return null;
  }
  if (
    !Number.isSafeInteger(value) ||
    value < 100 ||
    value > 599
  ) {
    throw new ProblemRegistryError(
      "INVALID_HTTP_STATUS",
      "httpStatus must be an integer from 100 through 599",
    );
  }
  if (
    category === "conversation-http-5xx" &&
    (value < 500 || value > 599)
  ) {
    throw new ProblemRegistryError(
      "INVALID_HTTP_STATUS",
      "conversation-http-5xx requires HTTP status 500-599",
    );
  }
  return value;
}

function normalizeContext(
  value: ProblemConversationContext,
): ProblemConversationContext {
  const projectId = nullableNonEmpty(
    value.projectId,
    "projectId",
  );
  const projectName = nullableNonEmpty(
    value.projectName,
    "projectName",
  );

  if (
    value.scope === "project" &&
    (projectId === null || projectName === null)
  ) {
    throw new ProblemRegistryError(
      "INVALID_INPUT",
      "project scope requires projectId and projectName",
    );
  }
  if (
    value.scope === "general" &&
    (projectId !== null || projectName !== null)
  ) {
    throw new ProblemRegistryError(
      "INVALID_INPUT",
      "general scope cannot claim Project context",
    );
  }

  return Object.freeze({
    conversationId: nonEmpty(
      value.conversationId,
      "conversationId",
    ),
    conversationTitle: nonEmpty(
      value.conversationTitle,
      "conversationTitle",
    ),
    scope: value.scope,
    projectId,
    projectName,
    archiveRelpath: nullableNonEmpty(
      value.archiveRelpath,
      "archiveRelpath",
    ),
  });
}

function mergeProblemContext(
  previous: ProblemConversationContext,
  observed: ProblemConversationContext,
): ProblemConversationContext {
  if (
    previous.conversationId !==
    observed.conversationId
  ) {
    throw new ProblemRegistryError(
      "INVALID_INPUT",
      "problem recurrence context cannot change canonical conversation identity",
    );
  }

  const previousTitleIsPlaceholder =
    previous.conversationTitle ===
    previous.conversationId;
  const observedTitleIsPlaceholder =
    observed.conversationTitle ===
    observed.conversationId;
  const conversationTitle =
    observedTitleIsPlaceholder &&
    !previousTitleIsPlaceholder
      ? previous.conversationTitle
      : observed.conversationTitle;

  const hasExplicitScope =
    observed.scope !== null;
  const scopeChanged =
    hasExplicitScope &&
    observed.scope !== previous.scope;

  return Object.freeze({
    conversationId:
      observed.conversationId,
    conversationTitle,
    scope: hasExplicitScope
      ? observed.scope
      : previous.scope,
    projectId: hasExplicitScope
      ? observed.projectId
      : previous.projectId,
    projectName: hasExplicitScope
      ? observed.projectName
      : previous.projectName,
    archiveRelpath:
      observed.archiveRelpath ??
      (scopeChanged
        ? null
        : previous.archiveRelpath),
  });
}

function deterministicProblemId(
  category: ProblemCategory,
  conversationId: string,
): string {
  return (
    "problem:" +
    category +
    ":" +
    encodeURIComponent(conversationId)
  );
}

export function http5xxProblemId(
  conversationId: string,
): string {
  return deterministicProblemId(
    "conversation-http-5xx",
    nonEmpty(conversationId, "conversationId"),
  );
}

function countValue(
  value: number | bigint,
): number {
  return typeof value === "bigint"
    ? Number(value)
    : value;
}

function earlierTimestamp(
  left: string,
  right: string,
): string {
  return Date.parse(left) <= Date.parse(right)
    ? left
    : right;
}

function laterTimestamp(
  left: string,
  right: string,
): string {
  return Date.parse(left) >= Date.parse(right)
    ? left
    : right;
}

function existingConversationId(
  database: SqliteDatabasePort,
  conversationId: string,
): string | null {
  const row = queryRows<{ conversation_id: string }>(
    database,
    "SELECT conversation_id FROM conversations WHERE conversation_id = ?1",
    [conversationId],
  )[0];
  return row?.conversation_id ?? null;
}

function existingRunId(
  database: SqliteDatabasePort,
  runId: string | null,
): string | null {
  if (runId === null) {
    return null;
  }
  const row = queryRows<{ run_id: string }>(
    database,
    "SELECT run_id FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  return row?.run_id ?? null;
}

function stableRuns(
  occurrences: readonly ProblemOccurrence[],
): readonly string[] {
  return Object.freeze(
    Array.from(
      new Set(
        occurrences
          .map((occurrence) => occurrence.runId)
          .filter(
            (runId): runId is string =>
              runId !== null,
          ),
      ),
    ).sort((left, right) =>
      left.localeCompare(right),
    ),
  );
}

function parseDetail(
  row: ProblemRow,
): ProblemDetail {
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.detail_json);
  } catch {
    throw new ProblemRegistryError(
      "CORRUPT_PROBLEM",
      "problem detail_json is invalid JSON",
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new ProblemRegistryError(
      "CORRUPT_PROBLEM",
      "problem detail_json must be an object",
    );
  }

  const detail = parsed as Partial<ProblemDetail>;
  if (
    detail.schemaVersion !==
      PROBLEM_REGISTRY_SCHEMA_VERSION ||
    typeof detail.context !== "object" ||
    detail.context === null ||
    !Array.isArray(detail.occurrences) ||
    !Array.isArray(detail.recoveries) ||
    !Array.isArray(detail.runsAffected) ||
    !Number.isSafeInteger(detail.cumulativeAttempts) ||
    !Array.isArray(detail.empiricalHypotheses)
  ) {
    throw new ProblemRegistryError(
      "CORRUPT_PROBLEM",
      "problem detail_json does not satisfy registry schema version 1",
    );
  }

  return detail as ProblemDetail;
}

function toRecord(row: ProblemRow): ProblemRecord {
  if (
    !(PROBLEM_CATEGORIES as readonly string[]).includes(
      row.category,
    ) ||
    ![
      "INFO",
      "WARNING",
      "ERROR",
      "CRITICAL",
    ].includes(row.severity) ||
    ![
      "OPEN",
      "RETRY_WAIT",
      "DEFERRED",
      "BLOCKED",
      "RECOVERED",
      "USER_REVIEWED",
    ].includes(row.state)
  ) {
    throw new ProblemRegistryError(
      "CORRUPT_PROBLEM",
      "persisted problem classification is invalid",
    );
  }

  return Object.freeze({
    problemId: row.problem_id,
    category: row.category as ProblemCategory,
    severity: row.severity as ProblemSeverity,
    state: row.state as ProblemCurrentState,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    occurrenceCount: countValue(
      row.occurrence_count,
    ),
    retryEligible:
      countValue(row.retry_eligible) === 1,
    linkedRunId: row.run_id,
    linkedConversationId: row.conversation_id,
    detail: parseDetail(row),
  });
}

function readProblemRow(
  database: SqliteDatabasePort,
  id: string,
): ProblemRow | undefined {
  return queryRows<ProblemRow>(
    database,
    "SELECT problem_id, run_id, conversation_id, category, severity, state, " +
      "first_seen_at, last_seen_at, occurrence_count, retry_eligible, detail_json " +
      // T007 rejection ledger history shares this table but is not a T020 record.
      "FROM problems WHERE problem_id = ?1 AND category <> ?2",
    [id, REJECTED_CANDIDATE_PROBLEM_CATEGORY],
  )[0];
}

function withSavepoint<T>(
  database: SqliteDatabasePort,
  operation: () => T,
): T {
  execute(
    database,
    "SAVEPOINT t020_problem_registry",
  );
  try {
    const result = operation();
    execute(
      database,
      "RELEASE SAVEPOINT t020_problem_registry",
    );
    return result;
  } catch (error) {
    try {
      execute(
        database,
        "ROLLBACK TO SAVEPOINT t020_problem_registry",
      );
      execute(
        database,
        "RELEASE SAVEPOINT t020_problem_registry",
      );
    } catch {
      // Preserve original failure.
    }
    throw error;
  }
}

function detailJson(detail: ProblemDetail): string {
  return JSON.stringify(detail);
}

export function recordProblemOccurrence(
  database: SqliteDatabasePort,
  input: ProblemOccurrenceInput,
): ProblemRecord {
  const category = validateCategory(input.category);
  const context = normalizeContext(input.context);
  const occurredAt = normalizedTimestamp(
    input.occurredAt,
    "occurredAt",
  );
  const runId = nullableNonEmpty(
    input.runId,
    "runId",
  );
  const httpStatus = validateHttpStatus(
    category,
    input.httpStatus,
  );
  const occurrence: ProblemOccurrence =
    Object.freeze({
      occurredAt,
      runId,
      attemptNumber: positiveAttempt(
        input.attemptNumber,
      ),
      httpStatus,
      errorCode: nullableNonEmpty(
        input.errorCode,
        "errorCode",
      ),
      errorMessage: nullableNonEmpty(
        input.errorMessage,
        "errorMessage",
      ),
      retryState: nullableNonEmpty(
        input.retryState,
        "retryState",
      ),
      evidenceIds: normalizedEvidenceIds(
        input.evidenceIds,
      ),
      context,
    });
  const id = deterministicProblemId(
    category,
    context.conversationId,
  );
  const nextState = input.state ?? "OPEN";

  return withSavepoint(database, () => {
    const existing = readProblemRow(database, id);

    if (existing === undefined) {
      const detail: ProblemDetail = Object.freeze({
        schemaVersion:
          PROBLEM_REGISTRY_SCHEMA_VERSION,
        context,
        occurrences: Object.freeze([occurrence]),
        recoveries: Object.freeze([]),
        runsAffected: stableRuns([occurrence]),
        cumulativeAttempts: 1,
        lastHttpStatus: httpStatus,
        lastErrorCode: occurrence.errorCode,
        lastErrorMessage: occurrence.errorMessage,
        currentRetryState: occurrence.retryState,
        empiricalHypotheses: Object.freeze([]),
      });

      execute(
        database,
        "INSERT INTO problems(" +
          "problem_id, run_id, conversation_id, category, severity, state, " +
          "first_seen_at, last_seen_at, occurrence_count, retry_eligible, detail_json" +
          ") VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10)",
        [
          id,
          existingRunId(database, runId),
          existingConversationId(
            database,
            context.conversationId,
          ),
          category,
          input.severity,
          nextState,
          occurredAt,
          occurredAt,
          input.retryEligible ? 1 : 0,
          detailJson(detail),
        ],
      );
    } else {
      const previous = toRecord(existing);
      const durableContext =
        mergeProblemContext(
          previous.detail.context,
          context,
        );
      const occurrences = Object.freeze([
        ...previous.detail.occurrences,
        occurrence,
      ]);
      const detail: ProblemDetail = Object.freeze({
        schemaVersion:
          PROBLEM_REGISTRY_SCHEMA_VERSION,
        context: durableContext,
        occurrences,
        recoveries: previous.detail.recoveries,
        runsAffected: stableRuns(occurrences),
        cumulativeAttempts:
          previous.detail.cumulativeAttempts + 1,
        lastHttpStatus: httpStatus,
        lastErrorCode: occurrence.errorCode,
        lastErrorMessage: occurrence.errorMessage,
        currentRetryState: occurrence.retryState,
        empiricalHypotheses:
          previous.detail.empiricalHypotheses,
      });

      execute(
        database,
        "UPDATE problems SET run_id = ?1, conversation_id = ?2, severity = ?3, " +
          "state = ?4, first_seen_at = ?5, last_seen_at = ?6, " +
          "occurrence_count = occurrence_count + 1, retry_eligible = ?7, detail_json = ?8 " +
          "WHERE problem_id = ?9",
        [
          existingRunId(database, runId),
          existingConversationId(
            database,
            context.conversationId,
          ),
          input.severity,
          nextState,
          earlierTimestamp(
            existing.first_seen_at,
            occurredAt,
          ),
          laterTimestamp(
            existing.last_seen_at,
            occurredAt,
          ),
          input.retryEligible ? 1 : 0,
          detailJson(detail),
          id,
        ],
      );
    }

    return readProblem(database, id);
  });
}

export function recordHttp5xxProblemOccurrence(
  database: SqliteDatabasePort,
  input: Http5xxProblemOccurrenceInput,
): ProblemRecord {
  const { httpStatus, ...rest } = input;
  return recordProblemOccurrence(database, {
    ...rest,
    category: "conversation-http-5xx",
    httpStatus,
  });
}

export function recordProblemRecovery(
  database: SqliteDatabasePort,
  input: ProblemRecoveryInput,
): ProblemRecord {
  const category = validateCategory(input.category);
  const conversationId = nonEmpty(
    input.conversationId,
    "conversationId",
  );
  const id = deterministicProblemId(
    category,
    conversationId,
  );
  const recoveredAt = normalizedTimestamp(
    input.recoveredAt,
    "recoveredAt",
  );
  const runId = nullableNonEmpty(
    input.runId,
    "runId",
  );
  const sourceType = nonEmpty(
    input.sourceType,
    "sourceType",
  );

  return withSavepoint(database, () => {
    const existing = readProblemRow(database, id);
    if (existing === undefined) {
      throw new ProblemRegistryError(
        "PROBLEM_NOT_FOUND",
        "cannot recover a problem that has no durable history",
      );
    }

    const previous = toRecord(existing);
    const archiveRelpath = nullableNonEmpty(
      input.archiveRelpath,
      "archiveRelpath",
    );
    const recovery: ProblemRecoveryEvent =
      Object.freeze({
        recoveredAt,
        runId,
        method: input.method,
        sourceType,
        sourceRef: nullableNonEmpty(
          input.sourceRef,
          "sourceRef",
        ),
        evidenceIds: normalizedEvidenceIds(
          input.evidenceIds,
        ),
        archiveRelpath,
        notes: nullableNonEmpty(
          input.notes,
          "notes",
        ),
      });

    const context = Object.freeze({
      ...previous.detail.context,
      archiveRelpath:
        archiveRelpath ??
        previous.detail.context.archiveRelpath,
    });

    const detail: ProblemDetail = Object.freeze({
      ...previous.detail,
      context,
      recoveries: Object.freeze([
        ...previous.detail.recoveries,
        recovery,
      ]),
      currentRetryState: null,
    });

    execute(
      database,
      "UPDATE problems SET run_id = ?1, conversation_id = ?2, " +
        "state = 'RECOVERED', retry_eligible = 0, detail_json = ?3 " +
        "WHERE problem_id = ?4",
      [
        existingRunId(database, runId),
        existingConversationId(
          database,
          conversationId,
        ),
        detailJson(detail),
        id,
      ],
    );

    return readProblem(database, id);
  });
}

export function setProblemOperatorState(
  database: SqliteDatabasePort,
  problemId: string,
  state: "DEFERRED" | "USER_REVIEWED",
): ProblemRecord {
  const id = nonEmpty(problemId, "problemId");
  return withSavepoint(database, () => {
    const existing = readProblemRow(database, id);
    if (existing === undefined) {
      throw new ProblemRegistryError(
        "PROBLEM_NOT_FOUND",
        "cannot update a problem that has no durable history",
      );
    }
    execute(
      database,
      "UPDATE problems SET state = ?1, retry_eligible = ?2 WHERE problem_id = ?3",
      [
        state,
        state === "USER_REVIEWED"
          ? 0
          : Number(existing.retry_eligible),
        id,
      ],
    );
    return readProblem(database, id);
  });
}

export function recordMobileRecoveryHypothesis(
  database: SqliteDatabasePort,
  input: MobileRecoveryHypothesisInput,
): ProblemRecord {
  const conversationId = nonEmpty(
    input.conversationId,
    "conversationId",
  );
  const id = http5xxProblemId(conversationId);
  const observedAt = normalizedTimestamp(
    input.observedAt,
    "observedAt",
  );
  const note = nonEmpty(
    input.detail,
    "hypothesis detail",
  );

  return withSavepoint(database, () => {
    const existing = readProblemRow(database, id);
    if (existing === undefined) {
      throw new ProblemRegistryError(
        "PROBLEM_NOT_FOUND",
        "mobile recovery observation requires an existing durable HTTP-5xx problem",
      );
    }

    const previous = toRecord(existing);
    const hypothesis:
      ProblemEmpiricalHypothesis = Object.freeze({
        kind:
          "official-mobile-app-message-recovery-observation",
        observedAt,
        detail: note,
        sourceRef: nullableNonEmpty(
          input.sourceRef,
          "sourceRef",
        ),
        authority:
          "empirical-hypothesis-only",
        mobileSpoofingAllowed: false,
        privateProtocolEmulationAllowed: false,
        sourceCompletenessUpgradeAllowed: false,
      });

    const updated: ProblemDetail = Object.freeze({
      ...previous.detail,
      empiricalHypotheses: Object.freeze([
        ...previous.detail.empiricalHypotheses,
        hypothesis,
      ]),
    });

    execute(
      database,
      "UPDATE problems SET detail_json = ?1 WHERE problem_id = ?2",
      [detailJson(updated), id],
    );

    return readProblem(database, id);
  });
}

export function readProblem(
  database: SqliteDatabasePort,
  id: string,
): ProblemRecord {
  const normalizedId = nonEmpty(id, "problemId");
  const row = readProblemRow(
    database,
    normalizedId,
  );
  if (row === undefined) {
    throw new ProblemRegistryError(
      "PROBLEM_NOT_FOUND",
      "problem registry entry was not found",
    );
  }
  return toRecord(row);
}

export function readConversationProblem(
  database: SqliteDatabasePort,
  category: ProblemCategory,
  conversationId: string,
): ProblemRecord {
  return readProblem(
    database,
    deterministicProblemId(
      validateCategory(category),
      nonEmpty(conversationId, "conversationId"),
    ),
  );
}

export function listProblems(
  database: SqliteDatabasePort,
  state?: ProblemCurrentState,
): readonly ProblemRecord[] {
  const select =
    "SELECT problem_id, run_id, conversation_id, category, severity, state, " +
    "first_seen_at, last_seen_at, occurrence_count, retry_eligible, detail_json " +
    "FROM problems ";

  const rows =
    state === undefined
      ? queryRows<ProblemRow>(
          database,
          select +
            "WHERE category <> ?1 ORDER BY last_seen_at DESC, problem_id",
          [REJECTED_CANDIDATE_PROBLEM_CATEGORY],
        )
      : queryRows<ProblemRow>(
          database,
          select +
            "WHERE category <> ?1 AND state = ?2 ORDER BY last_seen_at DESC, problem_id",
          [REJECTED_CANDIDATE_PROBLEM_CATEGORY, state],
        );

  return Object.freeze(rows.map(toRecord));
}

const UNRESOLVED_PROBLEM_STATES = [
  "OPEN",
  "RETRY_WAIT",
  "DEFERRED",
  "BLOCKED",
  "USER_REVIEWED",
] as const;

export interface ProblemCompletionHttp5xx {
  readonly problemId: string;
  readonly state: ProblemCurrentState;
  readonly conversationId: string | null;
  readonly conversationTitle: string;
  readonly lastHttpStatus: number | null;
  readonly retryEligible: boolean;
}

export interface ProblemCompletionProjection {
  readonly owner: "T020";
  readonly unresolvedCount: number;
  readonly retryWaitCount: number;
  readonly unresolvedHttp5xxCount: number;
  readonly http5xx: readonly ProblemCompletionHttp5xx[];
  readonly errorBearing: boolean;
  readonly blocksCleanComplete: boolean;
}

export function projectProblemCompletionAxis(
  records: readonly ProblemRecord[],
): ProblemCompletionProjection {
  const seen = new Set<string>();
  for (const record of records) {
    if (seen.has(record.problemId)) {
      throw new ProblemRegistryError(
        "INVALID_INPUT",
        "duplicate problemId in completion projection",
      );
    }
    seen.add(record.problemId);
  }

  const http5xx = records
    .filter((record) => record.category === "conversation-http-5xx")
    .map((record) => Object.freeze({
      problemId: record.problemId,
      state: record.state,
      conversationId: record.linkedConversationId,
      conversationTitle: record.detail.context.conversationTitle,
      lastHttpStatus: record.detail.lastHttpStatus,
      retryEligible: record.retryEligible,
    }))
    .sort((left, right) => left.problemId.localeCompare(right.problemId));
  const unresolved = records.filter((record) =>
    (UNRESOLVED_PROBLEM_STATES as readonly string[]).includes(record.state),
  );
  const unresolvedHttp5xxCount = http5xx.filter((record) =>
    record.state !== "RECOVERED",
  ).length;

  return Object.freeze({
    owner: "T020" as const,
    unresolvedCount: unresolved.length,
    retryWaitCount: records.filter((record) =>
      record.state === "RETRY_WAIT"
    ).length,
    unresolvedHttp5xxCount,
    http5xx: Object.freeze(http5xx),
    errorBearing: unresolvedHttp5xxCount > 0,
    blocksCleanComplete: unresolved.length > 0,
  });
}

/**
 * Round 7: problems eligible for automatic recovery after objects settled
 * successfully in this run. A problem recorded before its conversation row
 * existed (first-archive offline deferral) has no FK link, so the identity in
 * its detail context is used.
 */
export function selectRecoverableProblems(
  problems: readonly ProblemRecord[],
  input: {
    readonly runId: string;
    readonly successfulConversationIds: ReadonlySet<string>;
    readonly allObjectsSuccessful: boolean;
  },
): readonly ProblemRecord[] {
  return problems.filter((problem) => {
    const settled =
      input.successfulConversationIds.has(
        problem.linkedConversationId ??
          problem.detail.context.conversationId,
      );
    // BUG-R8-13: a conversation-scoped problem is resolved once that same
    // conversation is later accepted (COMMITTED or UNCHANGED), even when it
    // was not retry-eligible (e.g. a BLOCKED protected-rejected-candidate
    // recorded before the conversation row existed).
    if (
      settled &&
      CONVERSATION_SCOPED_PROBLEM_CATEGORIES.has(
        problem.category,
      )
    ) {
      return true;
    }
    return (
      problem.retryEligible &&
      (settled ||
        (input.allObjectsSuccessful &&
          problem.detail.context.conversationId ===
            "run:" + input.runId))
    );
  });
}

const CONVERSATION_SCOPED_PROBLEM_CATEGORIES:
  ReadonlySet<string> = new Set([
    "conversation-http-5xx",
    "conversation-source-failure",
    "attachment-failure",
    "protected-rejected-candidate",
    "integrity-failure",
    "conversion-verification-failure",
  ]);
