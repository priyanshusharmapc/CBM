import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "./archive-index.js";
import { registerAcceptedSemanticRevision } from "./semantic-work.js";
import { OUTPUT_FORMAT_VERSION } from "../domain/output-format-version.js";

export const REVISION_LEDGER_SCHEMA_VERSION = 1 as const;
export const REJECTED_CANDIDATE_PROBLEM_CATEGORY =
  "REJECTED_CANDIDATE" as const;

export type AcceptedRevisionLedgerKind = "increment" | "repair";

export interface ConversationStructuralCounts {
  readonly messageCount: number;
  readonly exchangeCount: number;
  readonly assetCount: number;
}

export interface ConversationArchiveFlags {
  readonly isStarred: boolean | null;
  readonly isArchived: boolean | null;
  readonly isPinned: boolean | null;
}

export interface ConversationLedgerMetrics {
  readonly syncCheckCount: number;
  readonly acceptedRevisionNumber: number;
  readonly incrementCount: number;
  readonly repairCount: number;
  readonly rejectedCandidateCount: number;
}

export interface AcceptedRevisionLedgerDetails {
  readonly schemaVersion: typeof REVISION_LEDGER_SCHEMA_VERSION;
  readonly outcome: "accepted-increment" | "accepted-repair";
  readonly runId: string;
  readonly classification: string;
  readonly reason: string;
  readonly acceptedAt: string;
  readonly observedAt: string | null;
  readonly completenessState: string;
  readonly previous: {
    readonly revisionNumber: number;
    readonly rawSha256: string;
    readonly rawRelpath: string;
    readonly counts: ConversationStructuralCounts;
  };
  readonly current: {
    readonly revisionNumber: number;
    readonly rawSha256: string;
    readonly rawRelpath: string;
    readonly counts: ConversationStructuralCounts;
  };
  readonly metrics: ConversationLedgerMetrics;
}

export interface RejectedCandidateLedgerDetails {
  readonly schemaVersion: typeof REVISION_LEDGER_SCHEMA_VERSION;
  readonly outcome: "rejected";
  readonly runId: string;
  readonly classification: string;
  readonly reason: string;
  readonly observedAt: string;
  readonly completenessState: string;
  readonly accepted: {
    readonly revisionNumber: number;
    readonly rawSha256: string;
    readonly counts: ConversationStructuralCounts;
  };
  readonly candidate: {
    readonly rawSha256: string;
    readonly counts: ConversationStructuralCounts;
  };
  readonly metrics: ConversationLedgerMetrics;
}

export interface AcceptedRevisionLedgerEntry {
  readonly changeId: string;
  readonly commitId: string;
  readonly conversationId: string;
  readonly changeType: "ACCEPTED_INCREMENT" | "ACCEPTED_REPAIR";
  readonly oldHash: string;
  readonly newHash: string;
  readonly createdAt: string;
  readonly transactionState: "COMMITTED";
  readonly details: AcceptedRevisionLedgerDetails;
}

export interface InitialAcceptedRevisionLedgerEntry {
  readonly changeId: string;
  readonly commitId: string;
  readonly conversationId: string;
  readonly changeType: "ACCEPTED_INITIAL";
  readonly oldHash: null;
  readonly newHash: string;
  readonly createdAt: string;
  readonly transactionState: "COMMITTED";
  readonly revisionNumber: 1;
  readonly metrics: ConversationLedgerMetrics;
}

export interface RecordInitialAcceptedRevisionInput {
  readonly changeId: string;
  readonly commitId: string;
  readonly conversationId: string;
  readonly runId: string;
  readonly displayTitle: string;
  readonly canonicalRelpath: string;
  readonly sourceScope: string;
  readonly projectId: string | null;
  readonly projectDisplayName: string | null;
  readonly projectCanonicalRelpath: string | null;
  readonly acceptedAt: string;
  readonly observedAt: string | null;
  readonly transactionStartedAt: string;
  readonly rawRelpath: string;
  readonly currentRawSha256: string;
  readonly sourceFingerprint: string;
  readonly sourceClass: string;
  readonly completenessState: string;
  readonly isStarred?: boolean | null;
  readonly isArchived?: boolean | null;
  readonly isPinned?: boolean | null;
  readonly diagnosticCodes?: readonly string[];
  readonly counts: ConversationStructuralCounts;
  readonly baseIndexSha256: string | null;
}

export interface RejectedCandidateLedgerEntry {
  readonly rejectionId: string;
  readonly conversationId: string;
  readonly runId: string;
  readonly createdAt: string;
  readonly details: RejectedCandidateLedgerDetails;
}

export interface AcceptedRevisionLocation {
  readonly displayTitle: string;
  readonly canonicalRelpath: string;
  readonly sourceScope: string;
  readonly projectId: string | null;
  readonly projectDisplayName: string | null;
  readonly projectCanonicalRelpath: string | null;
}

export interface RecordAcceptedRevisionLedgerInput {
  readonly changeId: string;
  readonly commitId: string;
  readonly conversationId: string;
  readonly runId: string;
  readonly kind: AcceptedRevisionLedgerKind;
  readonly classification: string;
  readonly acceptanceReason: string;
  readonly acceptedAt: string;
  readonly observedAt: string | null;
  readonly transactionStartedAt: string;
  readonly rawRelpath: string;
  readonly currentRawSha256: string;
  readonly sourceFingerprint: string;
  readonly sourceClass: string;
  readonly completenessState: string;
  readonly isStarred?: boolean | null;
  readonly isArchived?: boolean | null;
  readonly isPinned?: boolean | null;
  readonly diagnosticCodes?: readonly string[];
  readonly counts: ConversationStructuralCounts;
  readonly baseIndexSha256: string | null;
  readonly location?: AcceptedRevisionLocation;
}

export interface RecordUnchangedConversationCheckInput {
  readonly conversationId: string;
  readonly runId: string;
  readonly checkedAt: string;
  readonly classification: string;
  readonly candidateRawSha256: string;
  readonly isStarred?: boolean | null;
  readonly isArchived?: boolean | null;
  readonly isPinned?: boolean | null;
  /**
   * Present together only. When they differ from the current row, the
   * check updates conversations and upserts projects. It does not insert
   * a revision, change-ledger, or transaction row, and it does not change
   * current_raw_sha256 or current_revision.
   */
  readonly projectId?: string | null;
  readonly projectDisplayName?: string | null;
  readonly projectCanonicalRelpath?: string | null;
  readonly canonicalRelpath?: string;
  readonly sourceScope?: string;
  readonly displayTitle?: string;
}

export interface RecordRejectedCandidateInput {
  readonly rejectionId: string;
  readonly conversationId: string;
  readonly runId: string;
  readonly observedAt: string;
  readonly classification: string;
  readonly rejectionReason: string;
  readonly completenessState: string;
  readonly candidateRawSha256: string;
  readonly counts: ConversationStructuralCounts;
}

interface ConversationStateRow {
  readonly current_revision: number | bigint;
  readonly current_raw_sha256: string | null;
  readonly sync_check_count: number | bigint;
  readonly increment_count: number | bigint;
  readonly repair_count: number | bigint;
  readonly rejected_candidate_count: number | bigint;
}

interface CurrentRevisionRow {
  readonly revision_no: number | bigint;
  readonly raw_sha256: string;
  readonly raw_relpath: string;
  readonly message_count: number | bigint;
  readonly exchange_count: number | bigint;
  readonly asset_count: number | bigint;
}

export class RevisionLedgerError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "RUN_NOT_FOUND"
    | "CONVERSATION_NOT_FOUND"
    | "CURRENT_REVISION_MISSING"
    | "BASE_STATE_MISMATCH"
    | "UNCHANGED_HASH_MISMATCH"
    | "ACCEPTED_HASH_UNCHANGED"
    | "EVIDENCE_NOT_FOUND"
    | "EVIDENCE_CORRUPT";

  constructor(code: RevisionLedgerError["code"], message: string) {
    super(message);
    this.name = "RevisionLedgerError";
    this.code = code;
  }
}

function toNumber(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function assertNonEmpty(value: string, label: string): void {
  if (value.trim().length === 0) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
}

function assertCommitId(value: string, label: string): void {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      label + " must match [A-Za-z0-9._-]{1,128}",
    );
  }
}

function assertSha256(value: string | null, label: string): void {
  if (value !== null && !/^[0-9a-f]{64}$/.test(value)) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      label + " must be null or lowercase SHA-256 hex",
    );
  }
}

function assertCounts(counts: ConversationStructuralCounts): void {
  for (const [label, value] of [
    ["messageCount", counts.messageCount],
    ["exchangeCount", counts.exchangeCount],
    ["assetCount", counts.assetCount],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RevisionLedgerError(
        "INVALID_INPUT",
        label + " must be a non-negative safe integer",
      );
    }
  }
}

function persistedAcceptanceReason(
  reason: string,
  diagnosticCodes: readonly string[] | undefined,
): string {
  return diagnosticCodes?.includes(
    "PRIVATE_REASONING_OMITTED",
  ) === true
    ? reason + "; PRIVATE_REASONING_OMITTED"
    : reason;
}

function assertAcceptedRevisionLocation(
  location: AcceptedRevisionLocation,
): void {
  assertNonEmpty(location.displayTitle, "location.displayTitle");
  assertNonEmpty(
    location.canonicalRelpath,
    "location.canonicalRelpath",
  );
  if (
    location.sourceScope !== "general" &&
    location.sourceScope !== "projects"
  ) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      "location.sourceScope must be general or projects",
    );
  }
  if (location.projectId === null) {
    if (
      location.sourceScope !== "general" ||
      location.projectDisplayName !== null ||
      location.projectCanonicalRelpath !== null
    ) {
      throw new RevisionLedgerError(
        "INVALID_INPUT",
        "general location cannot claim Project metadata",
      );
    }
    return;
  }

  if (
    location.sourceScope !== "projects" ||
    location.projectDisplayName === null ||
    location.projectCanonicalRelpath === null
  ) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      "Project location requires project display name and canonical path",
    );
  }
  assertNonEmpty(location.projectId, "location.projectId");
  assertNonEmpty(
    location.projectDisplayName,
    "location.projectDisplayName",
  );
  assertNonEmpty(
    location.projectCanonicalRelpath,
    "location.projectCanonicalRelpath",
  );
}

function assertCommonIdentity(
  conversationId: string,
  runId: string,
  classification: string,
): void {
  assertNonEmpty(conversationId, "conversationId");
  assertNonEmpty(runId, "runId");
  assertNonEmpty(classification, "classification");
}

function requireRun(database: SqliteDatabasePort, runId: string): void {
  const row = queryRows<{ present: number | bigint }>(
    database,
    "SELECT 1 AS present FROM runs WHERE run_id = ?1",
    [runId],
  )[0];
  if (row === undefined) {
    throw new RevisionLedgerError(
      "RUN_NOT_FOUND",
      "run does not exist: " + runId,
    );
  }
}

function readConversationStateRow(
  database: SqliteDatabasePort,
  conversationId: string,
): ConversationStateRow {
  const row = queryRows<ConversationStateRow>(
    database,
    `SELECT
       current_revision,
       current_raw_sha256,
       sync_check_count,
       increment_count,
       repair_count,
       rejected_candidate_count
     FROM conversations
     WHERE conversation_id = ?1`,
    [conversationId],
  )[0];
  if (row === undefined) {
    throw new RevisionLedgerError(
      "CONVERSATION_NOT_FOUND",
      "conversation does not exist: " + conversationId,
    );
  }
  return row;
}

function readCurrentRevisionRow(
  database: SqliteDatabasePort,
  conversationId: string,
  revisionNumber: number,
): CurrentRevisionRow {
  const row = queryRows<CurrentRevisionRow>(
    database,
    `SELECT
       revision_no,
       raw_sha256,
       raw_relpath,
       message_count,
       exchange_count,
       asset_count
     FROM conversation_revisions
     WHERE conversation_id = ?1
       AND revision_no = ?2
       AND is_current = 1`,
    [conversationId, revisionNumber],
  )[0];
  if (row === undefined) {
    throw new RevisionLedgerError(
      "CURRENT_REVISION_MISSING",
      "current conversation revision row is missing",
    );
  }
  return row;
}

function countsFromRevision(
  row: CurrentRevisionRow,
): ConversationStructuralCounts {
  return Object.freeze({
    messageCount: toNumber(row.message_count),
    exchangeCount: toNumber(row.exchange_count),
    assetCount: toNumber(row.asset_count),
  });
}

function metricsFromState(
  row: ConversationStateRow,
): ConversationLedgerMetrics {
  return Object.freeze({
    syncCheckCount: toNumber(row.sync_check_count),
    acceptedRevisionNumber: toNumber(row.current_revision),
    incrementCount: toNumber(row.increment_count),
    repairCount: toNumber(row.repair_count),
    rejectedCandidateCount: toNumber(row.rejected_candidate_count),
  });
}

function metricsAfterAccepted(
  before: ConversationLedgerMetrics,
  kind: AcceptedRevisionLedgerKind,
): ConversationLedgerMetrics {
  return Object.freeze({
    syncCheckCount: before.syncCheckCount + 1,
    acceptedRevisionNumber: before.acceptedRevisionNumber + 1,
    incrementCount: before.incrementCount + 1,
    repairCount: before.repairCount + (kind === "repair" ? 1 : 0),
    rejectedCandidateCount: before.rejectedCandidateCount,
  });
}

function metricsAfterRejected(
  before: ConversationLedgerMetrics,
): ConversationLedgerMetrics {
  return Object.freeze({
    syncCheckCount: before.syncCheckCount + 1,
    acceptedRevisionNumber: before.acceptedRevisionNumber,
    incrementCount: before.incrementCount,
    repairCount: before.repairCount,
    rejectedCandidateCount: before.rejectedCandidateCount + 1,
  });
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
      // Preserve the original error.
    }
    throw error;
  }
}

function upsertRunItem(
  database: SqliteDatabasePort,
  input: {
    readonly runId: string;
    readonly conversationId: string;
    readonly status: string;
    readonly classification: string;
    readonly errorCode: string | null;
    readonly commitId: string | null;
  },
): void {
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
     ) VALUES(?1, ?2, ?3, ?4, 1, ?5, ?6)
     ON CONFLICT(run_id, conversation_id) DO UPDATE SET
       status = excluded.status,
       candidate_class = excluded.candidate_class,
       attempt_count = CASE
         WHEN run_items.status = 'RUNNING'
           THEN run_items.attempt_count
         ELSE run_items.attempt_count + 1
       END,
       error_code = excluded.error_code,
       commit_id = excluded.commit_id`,
    [
      input.runId,
      input.conversationId,
      input.status,
      input.classification,
      input.errorCode,
      input.commitId,
    ],
  );
}

function updateArchiveGeneration(
  database: SqliteDatabasePort,
  now: string,
  lastCommitId?: string,
): void {
  if (lastCommitId === undefined) {
    execute(
      database,
      `UPDATE archive_state
       SET current_index_generation = current_index_generation + 1,
           updated_at = ?1
       WHERE id = 1`,
      [now],
    );
    return;
  }

  execute(
    database,
    `UPDATE archive_state
     SET current_index_generation = current_index_generation + 1,
         last_commit_id = ?1,
         updated_at = ?2
     WHERE id = 1`,
    [lastCommitId, now],
  );
}

function parseJsonEvidence<T>(text: string, label: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new RevisionLedgerError(
      "EVIDENCE_CORRUPT",
      label + " contains invalid JSON",
    );
  }
}

export function readConversationLedgerMetrics(
  database: SqliteDatabasePort,
  conversationId: string,
): ConversationLedgerMetrics {
  assertNonEmpty(conversationId, "conversationId");
  return metricsFromState(
    readConversationStateRow(database, conversationId),
  );
}

function unchangedLocationInput(
  input: RecordUnchangedConversationCheckInput,
): AcceptedRevisionLocation | null {
  const projectId = input.projectId;
  const projectDisplayName = input.projectDisplayName;
  const projectCanonicalRelpath = input.projectCanonicalRelpath;
  const canonicalRelpath = input.canonicalRelpath;
  const sourceScope = input.sourceScope;
  const displayTitle = input.displayTitle;
  if (
    projectId === undefined &&
    projectDisplayName === undefined &&
    projectCanonicalRelpath === undefined &&
    canonicalRelpath === undefined &&
    sourceScope === undefined &&
    displayTitle === undefined
  ) {
    return null;
  }
  if (
    projectId === undefined ||
    projectDisplayName === undefined ||
    projectCanonicalRelpath === undefined ||
    canonicalRelpath === undefined ||
    sourceScope === undefined ||
    displayTitle === undefined
  ) {
    throw new RevisionLedgerError(
      "INVALID_INPUT",
      "unchanged location update requires project, path, scope, and title together",
    );
  }
  const location: AcceptedRevisionLocation = {
    displayTitle,
    canonicalRelpath,
    sourceScope,
    projectId,
    projectDisplayName,
    projectCanonicalRelpath,
  };
  assertAcceptedRevisionLocation(location);
  return location;
}

function applyUnchangedConversationLocation(
  database: SqliteDatabasePort,
  conversationId: string,
  location: AcceptedRevisionLocation,
  checkedAt: string,
): void {
  const row = queryRows<{
    project_id: string | null;
    display_title: string;
    canonical_relpath: string;
    source_scope: string;
  }>(
    database,
    `SELECT project_id, display_title, canonical_relpath, source_scope
     FROM conversations
     WHERE conversation_id = ?1`,
    [conversationId],
  )[0];
  if (row === undefined) {
    throw new RevisionLedgerError(
      "CONVERSATION_NOT_FOUND",
      "conversation does not exist: " + conversationId,
    );
  }

  const conversationDiffers =
    row.project_id !== location.projectId ||
    row.display_title !== location.displayTitle ||
    row.canonical_relpath !== location.canonicalRelpath ||
    row.source_scope !== location.sourceScope;

  let projectDiffers = false;
  if (location.projectId !== null) {
    const project = queryRows<{
      display_name: string;
      canonical_relpath: string;
    }>(
      database,
      `SELECT display_name, canonical_relpath
       FROM projects
       WHERE project_id = ?1`,
      [location.projectId],
    )[0];
    projectDiffers =
      project === undefined ||
      project.display_name !== location.projectDisplayName ||
      project.canonical_relpath !== location.projectCanonicalRelpath;
  }

  if (!conversationDiffers && !projectDiffers) {
    return;
  }

  if (location.projectId !== null) {
    const projectDisplayName = location.projectDisplayName;
    const projectCanonicalRelpath = location.projectCanonicalRelpath;
    if (
      projectDisplayName === null ||
      projectCanonicalRelpath === null
    ) {
      throw new RevisionLedgerError(
        "INVALID_INPUT",
        "projectId requires project display name and canonical path",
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
         ?1, ?2, ?3, 'projects', NULL,
         ?4, ?4, 'ACTIVE'
       )
       ON CONFLICT(project_id) DO UPDATE SET
         display_name = excluded.display_name,
         last_seen_at = excluded.last_seen_at,
         status = 'ACTIVE'`,
      [
        location.projectId,
        projectDisplayName,
        projectCanonicalRelpath,
        checkedAt,
      ],
    );
  }

  if (conversationDiffers) {
    execute(
      database,
      `UPDATE conversations
       SET project_id = ?1,
           display_title = ?2,
           canonical_relpath = ?3,
           source_scope = ?4
       WHERE conversation_id = ?5`,
      [
        location.projectId,
        location.displayTitle,
        location.canonicalRelpath,
        location.sourceScope,
        conversationId,
      ],
    );
  }
}

export function recordUnchangedConversationCheck(
  database: SqliteDatabasePort,
  input: RecordUnchangedConversationCheckInput,
): ConversationLedgerMetrics {
  assertCommonIdentity(
    input.conversationId,
    input.runId,
    input.classification,
  );
  assertNonEmpty(input.checkedAt, "checkedAt");
  assertSha256(input.candidateRawSha256, "candidateRawSha256");
  requireRun(database, input.runId);

  const state = readConversationStateRow(
    database,
    input.conversationId,
  );
  const currentRawSha256 = state.current_raw_sha256;
  if (
    currentRawSha256 === null ||
    currentRawSha256 !== input.candidateRawSha256
  ) {
    throw new RevisionLedgerError(
      "UNCHANGED_HASH_MISMATCH",
      "unchanged check must match the accepted Raw hash",
    );
  }

  const location = unchangedLocationInput(input);

  return withImmediateTransaction(database, () => {
    if (location !== null) {
      applyUnchangedConversationLocation(
        database,
        input.conversationId,
        location,
        input.checkedAt,
      );
    }
    const assignments = [
      "last_checked_at = ?1",
      "sync_check_count = sync_check_count + 1",
    ];
    const bindings: Array<string | number | null> = [
      input.checkedAt,
    ];
    for (const [column, value] of [
      ["is_starred", input.isStarred],
      ["is_archived", input.isArchived],
      ["is_pinned", input.isPinned],
    ] as const) {
      if (value === undefined || value === null) {
        continue;
      }
      assignments.push(`${column} = ?${bindings.length + 1}`);
      bindings.push(value ? 1 : 0);
    }
    assignments.push(
      `WHERE conversation_id = ?${bindings.length + 1}`,
    );
    bindings.push(input.conversationId);
    const where = assignments.pop()!;
    execute(
      database,
      `UPDATE conversations SET ${assignments.join(", ")} ${where}`,
      bindings,
    );

    upsertRunItem(database, {
      runId: input.runId,
      conversationId: input.conversationId,
      status: "UNCHANGED",
      classification: input.classification,
      errorCode: null,
      commitId: null,
    });
    updateArchiveGeneration(database, input.checkedAt);

    return readConversationLedgerMetrics(
      database,
      input.conversationId,
    );
  });
}

export function recordInitialAcceptedRevisionLedger(
  database: SqliteDatabasePort,
  input: RecordInitialAcceptedRevisionInput,
): InitialAcceptedRevisionLedgerEntry {
  assertCommitId(input.changeId, "changeId");
  assertCommitId(input.commitId, "commitId");
  assertCommonIdentity(
    input.conversationId,
    input.runId,
    "initial",
  );
  assertNonEmpty(input.displayTitle, "displayTitle");
  assertNonEmpty(
    input.canonicalRelpath,
    "canonicalRelpath",
  );
  assertNonEmpty(input.sourceScope, "sourceScope");
  if (input.projectId === null) {
    if (
      input.projectDisplayName !== null ||
      input.projectCanonicalRelpath !== null
    ) {
      throw new RevisionLedgerError(
        "INVALID_INPUT",
        "project display/path require projectId",
      );
    }
  } else {
    assertNonEmpty(input.projectId, "projectId");
    if (
      input.projectDisplayName === null ||
      input.projectCanonicalRelpath === null
    ) {
      throw new RevisionLedgerError(
        "INVALID_INPUT",
        "projectId requires project display name and canonical path",
      );
    }
    assertNonEmpty(
      input.projectDisplayName,
      "projectDisplayName",
    );
    assertNonEmpty(
      input.projectCanonicalRelpath,
      "projectCanonicalRelpath",
    );
  }
  assertNonEmpty(input.acceptedAt, "acceptedAt");
  assertNonEmpty(
    input.transactionStartedAt,
    "transactionStartedAt",
  );
  assertNonEmpty(input.rawRelpath, "rawRelpath");
  assertNonEmpty(
    input.sourceFingerprint,
    "sourceFingerprint",
  );
  assertNonEmpty(input.sourceClass, "sourceClass");
  assertNonEmpty(
    input.completenessState,
    "completenessState",
  );
  if (input.observedAt !== null) {
    assertNonEmpty(input.observedAt, "observedAt");
  }
  assertSha256(
    input.currentRawSha256,
    "currentRawSha256",
  );
  assertSha256(
    input.baseIndexSha256,
    "baseIndexSha256",
  );
  assertCounts(input.counts);
  requireRun(database, input.runId);

  const existing = queryRows<{ count: number | bigint }>(
    database,
    "SELECT COUNT(*) AS count FROM conversations WHERE conversation_id = ?1",
    [input.conversationId],
  )[0];
  if (
    existing !== undefined &&
    toNumber(existing.count) !== 0
  ) {
    throw new RevisionLedgerError(
      "BASE_STATE_MISMATCH",
      "initial acceptance requires an absent canonical conversation",
    );
  }

  const metrics: ConversationLedgerMetrics =
    Object.freeze({
      syncCheckCount: 1,
      acceptedRevisionNumber: 1,
      incrementCount: 0,
      repairCount: 0,
      rejectedCandidateCount: 0,
    });

  return withImmediateTransaction(database, () => {
    if (input.projectId !== null) {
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
           ?1, ?2, ?3, 'projects', NULL,
           ?4, ?4, 'ACTIVE'
         )
         ON CONFLICT(project_id) DO UPDATE SET
           display_name = excluded.display_name,
           last_seen_at = excluded.last_seen_at,
           status = 'ACTIVE'`,
        [
          input.projectId,
          input.projectDisplayName,
          input.projectCanonicalRelpath,
          input.acceptedAt,
        ],
      );
    }

    execute(
      database,
      `INSERT INTO conversations(
         conversation_id,
         project_id,
         display_title,
         canonical_relpath,
         source_scope,
         current_revision,
         current_raw_sha256,
         current_normalized_sha256,
         completeness_state,
         status,
         is_starred,
         is_archived,
         is_pinned,
         first_archived_at,
         last_checked_at,
         last_accepted_at,
         sync_check_count,
         increment_count,
         repair_count,
         rejected_candidate_count,
         output_format_version
       ) VALUES(
         ?1, ?2, ?3, ?4, ?5, 1, ?6, NULL, ?7,
         'ACCEPTED', ?8, ?9, ?10, ?11, ?12, ?13, 1, 0, 0, 0,
         ${String(OUTPUT_FORMAT_VERSION)}
       )`,
      [
        input.conversationId,
        input.projectId,
        input.displayTitle,
        input.canonicalRelpath,
        input.sourceScope,
        input.currentRawSha256,
        input.completenessState,
        input.isStarred === undefined || input.isStarred === null
          ? null
          : input.isStarred ? 1 : 0,
        input.isArchived === undefined || input.isArchived === null
          ? null
          : input.isArchived ? 1 : 0,
        input.isPinned === undefined || input.isPinned === null
          ? null
          : input.isPinned ? 1 : 0,
        input.acceptedAt,
        // BUG-R9-12: last_checked_at is when CBM checked the conversation,
        // not the provider's update time (that is source_observed_at).
        input.acceptedAt,
        input.acceptedAt,
      ],
    );

    execute(
      database,
      `INSERT INTO conversation_revisions(
         conversation_id,
         revision_no,
         accepted_at,
         source_observed_at,
         raw_relpath,
         raw_sha256,
         source_fingerprint,
         source_class,
         completeness_state,
         message_count,
         exchange_count,
         asset_count,
         previous_raw_sha256,
         acceptance_class,
         acceptance_reason,
         run_id,
         is_current,
         output_format_version
       ) VALUES(
         ?1, 1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
         ?9, ?10, ?11, NULL, 'initial',
         ?13, ?12, 1, ${String(OUTPUT_FORMAT_VERSION)}
       )`,
      [
        input.conversationId,
        input.acceptedAt,
        input.observedAt,
        input.rawRelpath,
        input.currentRawSha256,
        input.sourceFingerprint,
        input.sourceClass,
        input.completenessState,
        input.counts.messageCount,
        input.counts.exchangeCount,
        input.counts.assetCount,
        input.runId,
        persistedAcceptanceReason(
          "initial archive",
          input.diagnosticCodes,
        ),
      ],
    );

    execute(
      database,
      `INSERT INTO transactions(
         commit_id,
         conversation_id,
         run_id,
         base_revision,
         candidate_revision,
         state,
         stage_relpath,
         base_raw_sha256,
         candidate_raw_sha256,
         base_index_sha256,
         candidate_index_sha256,
         started_at,
         committed_at,
         recovered_at,
         recovery_action
       ) VALUES(
         ?1, ?2, ?3, NULL, 1, 'COMMITTED', ?4, NULL,
         ?5, ?6, NULL, ?7, ?8, NULL, NULL
       )`,
      [
        input.commitId,
        input.conversationId,
        input.runId,
        "_transactions/" + input.commitId + "/",
        input.currentRawSha256,
        input.baseIndexSha256,
        input.transactionStartedAt,
        input.acceptedAt,
      ],
    );

    const details = JSON.stringify({
      schemaVersion: REVISION_LEDGER_SCHEMA_VERSION,
      outcome: "accepted-initial",
      runId: input.runId,
      acceptedAt: input.acceptedAt,
      observedAt: input.observedAt,
      completenessState: input.completenessState,
      current: {
        revisionNumber: 1,
        rawSha256: input.currentRawSha256,
        rawRelpath: input.rawRelpath,
        counts: input.counts,
      },
      metrics,
    });
    execute(
      database,
      `INSERT INTO change_ledger(
         change_id,
         commit_id,
         entity_type,
         entity_id,
         change_type,
         old_hash,
         new_hash,
         old_relpath,
         new_relpath,
         details_json,
         created_at
       ) VALUES(
         ?1, ?2, 'conversation', ?3, 'ACCEPTED_INITIAL',
         NULL, ?4, NULL, ?5, ?6, ?7
       )`,
      [
        input.changeId,
        input.commitId,
        input.conversationId,
        input.currentRawSha256,
        input.rawRelpath,
        details,
        input.acceptedAt,
      ],
    );

    upsertRunItem(database, {
      runId: input.runId,
      conversationId: input.conversationId,
      status: "ACCEPTED_NEW",
      classification: "NEW_OBJECT",
      errorCode: null,
      commitId: input.commitId,
    });
    updateArchiveGeneration(
      database,
      input.acceptedAt,
      input.commitId,
    );
    registerAcceptedSemanticRevision(database, {
      conversationId: input.conversationId,
      acceptedRevision: 1,
      sourceFingerprint: input.sourceFingerprint,
      detectedAt: input.acceptedAt,
      reason:
        "initial accepted revision requires R0-R4 derivation",
    });

    return Object.freeze({
      changeId: input.changeId,
      commitId: input.commitId,
      conversationId: input.conversationId,
      changeType: "ACCEPTED_INITIAL" as const,
      oldHash: null,
      newHash: input.currentRawSha256,
      createdAt: input.acceptedAt,
      transactionState: "COMMITTED" as const,
      revisionNumber: 1 as const,
      metrics,
    });
  });
}

export function recordAcceptedRevisionLedger(
  database: SqliteDatabasePort,
  input: RecordAcceptedRevisionLedgerInput,
): AcceptedRevisionLedgerEntry {
  assertCommitId(input.changeId, "changeId");
  assertCommitId(input.commitId, "commitId");
  assertCommonIdentity(
    input.conversationId,
    input.runId,
    input.classification,
  );
  assertNonEmpty(input.acceptanceReason, "acceptanceReason");
  assertNonEmpty(input.acceptedAt, "acceptedAt");
  assertNonEmpty(input.transactionStartedAt, "transactionStartedAt");
  assertNonEmpty(input.rawRelpath, "rawRelpath");
  assertNonEmpty(input.sourceFingerprint, "sourceFingerprint");
  assertNonEmpty(input.sourceClass, "sourceClass");
  assertNonEmpty(input.completenessState, "completenessState");
  if (input.observedAt !== null) {
    assertNonEmpty(input.observedAt, "observedAt");
  }
  assertSha256(input.currentRawSha256, "currentRawSha256");
  assertSha256(input.baseIndexSha256, "baseIndexSha256");
  assertCounts(input.counts);
  if (input.location !== undefined) {
    assertAcceptedRevisionLocation(input.location);
  }
  requireRun(database, input.runId);

  const state = readConversationStateRow(
    database,
    input.conversationId,
  );
  const currentRevision = toNumber(state.current_revision);
  if (currentRevision < 1 || state.current_raw_sha256 === null) {
    throw new RevisionLedgerError(
      "BASE_STATE_MISMATCH",
      "T007 accepted revision accounting requires an existing accepted baseline revision",
    );
  }

  const acceptedBaseRawSha256: string = state.current_raw_sha256;
  const previous = readCurrentRevisionRow(
    database,
    input.conversationId,
    currentRevision,
  );
  if (
    previous.raw_sha256 !== acceptedBaseRawSha256 ||
    toNumber(previous.revision_no) !== currentRevision
  ) {
    throw new RevisionLedgerError(
      "BASE_STATE_MISMATCH",
      "conversation current state and current revision ledger disagree",
    );
  }
  if (input.currentRawSha256 === acceptedBaseRawSha256) {
    throw new RevisionLedgerError(
      "ACCEPTED_HASH_UNCHANGED",
      "accepted changed revision must change the Raw hash",
    );
  }

  const before = metricsFromState(state);
  const after = metricsAfterAccepted(before, input.kind);
  const previousCounts = countsFromRevision(previous);
  const changeType =
    input.kind === "repair"
      ? "ACCEPTED_REPAIR"
      : "ACCEPTED_INCREMENT";
  const acceptanceReason =
    persistedAcceptanceReason(
      input.acceptanceReason,
      input.diagnosticCodes,
    );
  const details: AcceptedRevisionLedgerDetails = Object.freeze({
    schemaVersion: REVISION_LEDGER_SCHEMA_VERSION,
    outcome:
      input.kind === "repair"
        ? "accepted-repair"
        : "accepted-increment",
    runId: input.runId,
    classification: input.classification,
    reason: acceptanceReason,
    acceptedAt: input.acceptedAt,
    observedAt: input.observedAt,
    completenessState: input.completenessState,
    previous: Object.freeze({
      revisionNumber: currentRevision,
      rawSha256: acceptedBaseRawSha256,
      rawRelpath: previous.raw_relpath,
      counts: previousCounts,
    }),
    current: Object.freeze({
      revisionNumber: currentRevision + 1,
      rawSha256: input.currentRawSha256,
      rawRelpath: input.rawRelpath,
      counts: Object.freeze({ ...input.counts }),
    }),
    metrics: after,
  });

  return withImmediateTransaction(database, () => {
    if (
      input.location !== undefined &&
      input.location.projectId !== null
    ) {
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
           ?1, ?2, ?3, 'projects', NULL,
           ?4, ?4, 'ACTIVE'
         )
         ON CONFLICT(project_id) DO UPDATE SET
           display_name = excluded.display_name,
           last_seen_at = excluded.last_seen_at,
           status = 'ACTIVE'`,
        [
          input.location.projectId,
          input.location.projectDisplayName,
          input.location.projectCanonicalRelpath,
          input.observedAt ?? input.acceptedAt,
        ],
      );
    }

    if (input.location !== undefined) {
      execute(
        database,
        `UPDATE conversations
         SET project_id = ?1,
             display_title = ?2,
             canonical_relpath = ?3,
             source_scope = ?4
         WHERE conversation_id = ?5`,
        [
          input.location.projectId,
          input.location.displayTitle,
          input.location.canonicalRelpath,
          input.location.sourceScope,
          input.conversationId,
        ],
      );
    }

    execute(
      database,
      `UPDATE conversation_revisions
       SET is_current = 0
       WHERE conversation_id = ?1
         AND is_current = 1`,
      [input.conversationId],
    );

    execute(
      database,
      `INSERT INTO conversation_revisions(
       conversation_id,
       revision_no,
       accepted_at,
       source_observed_at,
       raw_relpath,
       raw_sha256,
       source_fingerprint,
       source_class,
       completeness_state,
       message_count,
       exchange_count,
       asset_count,
       previous_raw_sha256,
       acceptance_class,
       acceptance_reason,
       run_id,
       is_current,
       output_format_version
     ) VALUES(
       ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9,
       ?10, ?11, ?12, ?13, ?14, ?15, ?16, 1,
       ${String(OUTPUT_FORMAT_VERSION)}
     )`,
      [
        input.conversationId,
        currentRevision + 1,
        input.acceptedAt,
        input.observedAt,
        input.rawRelpath,
        input.currentRawSha256,
        input.sourceFingerprint,
        input.sourceClass,
        input.completenessState,
        input.counts.messageCount,
        input.counts.exchangeCount,
        input.counts.assetCount,
        acceptedBaseRawSha256,
        input.classification,
        acceptanceReason,
        input.runId,
      ],
    );

    const assignments = [
      "current_revision = ?1",
      "current_raw_sha256 = ?2",
      "completeness_state = ?3",
      "last_checked_at = ?4",
      "last_accepted_at = ?5",
      "sync_check_count = sync_check_count + 1",
      "increment_count = increment_count + 1",
      "repair_count = repair_count + ?6",
      `output_format_version = ${String(OUTPUT_FORMAT_VERSION)}`,
    ];
    const bindings: Array<string | number | null> = [
      currentRevision + 1,
      input.currentRawSha256,
      input.completenessState,
      // BUG-R9-12: check time, not provider update time.
      input.acceptedAt,
      input.acceptedAt,
      input.kind === "repair" ? 1 : 0,
    ];
    for (const [column, value] of [
      ["is_starred", input.isStarred],
      ["is_archived", input.isArchived],
      ["is_pinned", input.isPinned],
    ] as const) {
      if (value === undefined || value === null) {
        continue;
      }
      assignments.push(`${column} = ?${bindings.length + 1}`);
      bindings.push(value ? 1 : 0);
    }
    assignments.push(
      `WHERE conversation_id = ?${bindings.length + 1}`,
    );
    bindings.push(input.conversationId);
    const where = assignments.pop()!;
    execute(
      database,
      `UPDATE conversations SET ${assignments.join(", ")} ${where}`,
      bindings,
    );

    execute(
      database,
      `INSERT INTO transactions(
       commit_id,
       conversation_id,
       run_id,
       base_revision,
       candidate_revision,
       state,
       stage_relpath,
       base_raw_sha256,
       candidate_raw_sha256,
       base_index_sha256,
       candidate_index_sha256,
       started_at,
       committed_at,
       recovered_at,
       recovery_action
     ) VALUES(
       ?1, ?2, ?3, ?4, ?5, 'COMMITTED', ?6, ?7, ?8, ?9,
       NULL, ?10, ?11, NULL, NULL
     )`,
      [
        input.commitId,
        input.conversationId,
        input.runId,
        currentRevision,
        currentRevision + 1,
        "_transactions/" + input.commitId + "/",
        acceptedBaseRawSha256,
        input.currentRawSha256,
        input.baseIndexSha256,
        input.transactionStartedAt,
        input.acceptedAt,
      ],
    );

    execute(
      database,
      `INSERT INTO change_ledger(
       change_id,
       commit_id,
       entity_type,
       entity_id,
       change_type,
       old_hash,
       new_hash,
       old_relpath,
       new_relpath,
       details_json,
       created_at
     ) VALUES(
       ?1, ?2, 'conversation', ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
     )`,
      [
        input.changeId,
        input.commitId,
        input.conversationId,
        changeType,
        acceptedBaseRawSha256,
        input.currentRawSha256,
        previous.raw_relpath,
        input.rawRelpath,
        JSON.stringify(details),
        input.acceptedAt,
      ],
    );

    upsertRunItem(database, {
      runId: input.runId,
      conversationId: input.conversationId,
      status: input.kind === "repair" ? "REPAIRED" : "ACCEPTED",
      classification: input.classification,
      errorCode: null,
      commitId: input.commitId,
    });
    updateArchiveGeneration(
      database,
      input.acceptedAt,
      input.commitId,
    );
    registerAcceptedSemanticRevision(database, {
      conversationId: input.conversationId,
      acceptedRevision: currentRevision + 1,
      sourceFingerprint: input.sourceFingerprint,
      detectedAt: input.acceptedAt,
      reason:
        input.kind === "repair"
          ? "accepted repair requires R0-R4 re-derivation"
          : "accepted revision requires R0-R4 derivation",
    });

    return Object.freeze({
      changeId: input.changeId,
      commitId: input.commitId,
      conversationId: input.conversationId,
      changeType,
      oldHash: acceptedBaseRawSha256,
      newHash: input.currentRawSha256,
      createdAt: input.acceptedAt,
      transactionState: "COMMITTED" as const,
      details,
    });
  });
}

export function recordRejectedCandidate(
  database: SqliteDatabasePort,
  input: RecordRejectedCandidateInput,
): RejectedCandidateLedgerEntry {
  assertCommitId(input.rejectionId, "rejectionId");
  assertCommonIdentity(
    input.conversationId,
    input.runId,
    input.classification,
  );
  assertNonEmpty(input.observedAt, "observedAt");
  assertNonEmpty(input.rejectionReason, "rejectionReason");
  assertNonEmpty(input.completenessState, "completenessState");
  assertSha256(input.candidateRawSha256, "candidateRawSha256");
  assertCounts(input.counts);
  requireRun(database, input.runId);

  const state = readConversationStateRow(
    database,
    input.conversationId,
  );
  const currentRevision = toNumber(state.current_revision);
  if (currentRevision < 1 || state.current_raw_sha256 === null) {
    throw new RevisionLedgerError(
      "BASE_STATE_MISMATCH",
      "rejection accounting requires an existing accepted baseline revision",
    );
  }

  const current = readCurrentRevisionRow(
    database,
    input.conversationId,
    currentRevision,
  );
  if (current.raw_sha256 !== state.current_raw_sha256) {
    throw new RevisionLedgerError(
      "BASE_STATE_MISMATCH",
      "conversation current state and current revision ledger disagree",
    );
  }

  const after = metricsAfterRejected(metricsFromState(state));
  const details: RejectedCandidateLedgerDetails = Object.freeze({
    schemaVersion: REVISION_LEDGER_SCHEMA_VERSION,
    outcome: "rejected",
    runId: input.runId,
    classification: input.classification,
    reason: input.rejectionReason,
    observedAt: input.observedAt,
    completenessState: input.completenessState,
    accepted: Object.freeze({
      revisionNumber: currentRevision,
      rawSha256: state.current_raw_sha256,
      counts: countsFromRevision(current),
    }),
    candidate: Object.freeze({
      rawSha256: input.candidateRawSha256,
      counts: Object.freeze({ ...input.counts }),
    }),
    metrics: after,
  });

  return withImmediateTransaction(database, () => {
    execute(
      database,
      `INSERT INTO problems(
       problem_id,
       run_id,
       conversation_id,
       category,
       severity,
       state,
       first_seen_at,
       last_seen_at,
       occurrence_count,
       retry_eligible,
       detail_json
     ) VALUES(
       ?1, ?2, ?3, ?4, 'INFO', 'RESOLVED', ?5, ?5, 1, 0, ?6
     )`,
      [
        input.rejectionId,
        input.runId,
        input.conversationId,
        REJECTED_CANDIDATE_PROBLEM_CATEGORY,
        input.observedAt,
        JSON.stringify(details),
      ],
    );

    execute(
      database,
      `UPDATE conversations
       SET last_checked_at = ?1,
           sync_check_count = sync_check_count + 1,
           rejected_candidate_count = rejected_candidate_count + 1
       WHERE conversation_id = ?2`,
      [input.observedAt, input.conversationId],
    );

    upsertRunItem(database, {
      runId: input.runId,
      conversationId: input.conversationId,
      status: "REJECTED",
      classification: input.classification,
      errorCode: REJECTED_CANDIDATE_PROBLEM_CATEGORY,
      commitId: null,
    });
    updateArchiveGeneration(database, input.observedAt);

    return Object.freeze({
      rejectionId: input.rejectionId,
      conversationId: input.conversationId,
      runId: input.runId,
      createdAt: input.observedAt,
      details,
    });
  });
}

export function readAcceptedRevisionLedgerEntry(
  database: SqliteDatabasePort,
  changeId: string,
): AcceptedRevisionLedgerEntry {
  assertCommitId(changeId, "changeId");
  const row = queryRows<{
    change_id: string;
    commit_id: string;
    entity_id: string;
    change_type: string;
    old_hash: string | null;
    new_hash: string | null;
    details_json: string;
    created_at: string;
    transaction_state: string;
  }>(
    database,
    `SELECT
       l.change_id,
       l.commit_id,
       l.entity_id,
       l.change_type,
       l.old_hash,
       l.new_hash,
       l.details_json,
       l.created_at,
       t.state AS transaction_state
     FROM change_ledger AS l
     JOIN transactions AS t ON t.commit_id = l.commit_id
     WHERE l.change_id = ?1
       AND l.entity_type = 'conversation'`,
    [changeId],
  )[0];

  if (
    row === undefined ||
    row.old_hash === null ||
    row.new_hash === null ||
    row.transaction_state !== "COMMITTED" ||
    !["ACCEPTED_INCREMENT", "ACCEPTED_REPAIR"].includes(
      row.change_type,
    )
  ) {
    throw new RevisionLedgerError(
      "EVIDENCE_NOT_FOUND",
      "accepted revision ledger evidence was not found or is not COMMITTED",
    );
  }

  return Object.freeze({
    changeId: row.change_id,
    commitId: row.commit_id,
    conversationId: row.entity_id,
    changeType: row.change_type as
      | "ACCEPTED_INCREMENT"
      | "ACCEPTED_REPAIR",
    oldHash: row.old_hash,
    newHash: row.new_hash,
    createdAt: row.created_at,
    transactionState: "COMMITTED" as const,
    details: parseJsonEvidence<AcceptedRevisionLedgerDetails>(
      row.details_json,
      "accepted revision ledger",
    ),
  });
}

export function readRejectedCandidateLedgerEntry(
  database: SqliteDatabasePort,
  rejectionId: string,
): RejectedCandidateLedgerEntry {
  assertCommitId(rejectionId, "rejectionId");
  const row = queryRows<{
    problem_id: string;
    conversation_id: string | null;
    run_id: string | null;
    first_seen_at: string;
    detail_json: string;
  }>(
    database,
    `SELECT
       problem_id,
       conversation_id,
       run_id,
       first_seen_at,
       detail_json
     FROM problems
     WHERE problem_id = ?1
       AND category = ?2`,
    [rejectionId, REJECTED_CANDIDATE_PROBLEM_CATEGORY],
  )[0];

  if (
    row === undefined ||
    row.conversation_id === null ||
    row.run_id === null
  ) {
    throw new RevisionLedgerError(
      "EVIDENCE_NOT_FOUND",
      "rejected candidate ledger evidence was not found",
    );
  }

  return Object.freeze({
    rejectionId: row.problem_id,
    conversationId: row.conversation_id,
    runId: row.run_id,
    createdAt: row.first_seen_at,
    details: parseJsonEvidence<RejectedCandidateLedgerDetails>(
      row.detail_json,
      "rejected candidate ledger",
    ),
  });
}
