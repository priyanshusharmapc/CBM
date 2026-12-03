import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  http5xxProblemId,
  listProblems,
  ProblemRegistryError,
  readConversationProblem,
  readProblem,
  recordHttp5xxProblemOccurrence,
  recordMobileRecoveryHypothesis,
  recordProblemOccurrence,
  recordProblemRecovery,
  setProblemOperatorState,
} from "../../src/index/problem-registry.js";
import {
  startProductionArchiveRun,
} from "../../src/index/production-operations.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";

async function runtime(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function open(
  sqlite: SqliteRuntimePort,
  bytes?: Uint8Array,
): SqliteDatabasePort {
  const db = openTransientSqliteDatabase(sqlite, bytes);
  initializeArchiveIndex(db, {
    archiveUuid: "problem-registry-test",
    now: "2026-10-04T00:00:00.000Z",
  });
  return db;
}

function projectContext(archiveRelpath: string | null = null) {
  return {
    conversationId: "conversation-http500",
    conversationTitle: "Problematic Conversation",
    scope: "project" as const,
    projectId: "project-500",
    projectName: "Project Five Hundred",
    archiveRelpath,
  };
}

function seedCanonicalContext(
  database: SqliteDatabasePort,
  runId: string,
): void {
  execute(
    database,
    "INSERT OR IGNORE INTO projects(" +
      "project_id, display_name, canonical_relpath, source_scope, " +
      "source_fingerprint, first_seen_at, last_seen_at, status" +
      ") VALUES(" +
      "'project-500', 'Project Five Hundred', 'Projects/Project Five Hundred/', " +
      "'projects', 'project-fingerprint', '2026-10-04T00:00:00.000Z', " +
      "'2026-10-04T00:00:00.000Z', 'ACTIVE')",
  );

  execute(
    database,
    "INSERT OR IGNORE INTO conversations(" +
      "conversation_id, project_id, display_title, canonical_relpath, source_scope, " +
      "current_revision, current_raw_sha256, current_normalized_sha256, " +
      "completeness_state, status, first_archived_at, last_checked_at, last_accepted_at, " +
      "sync_check_count, increment_count, repair_count, rejected_candidate_count" +
      ") VALUES(" +
      "'conversation-http500', 'project-500', 'Problematic Conversation', " +
      "'Projects/Project Five Hundred/Conversations/Problematic Conversation/', " +
      "'projects', 0, NULL, NULL, 'UNKNOWN', 'PROBLEM', NULL, " +
      "'2026-10-04T00:00:00.000Z', NULL, 0, 0, 0, 0)",
  );

  execute(
    database,
    "INSERT OR IGNORE INTO runs(" +
      "run_id, mode, started_at, ended_at, status, scope_json, settings_fingerprint, " +
      "archive_base_generation, archive_final_generation, summary_relpath, forensic_manifest_relpath" +
      ") VALUES(?1, 'recovery', '2026-10-04T00:00:00.000Z', NULL, " +
      "'RUNNING', '{}', 'settings-test', 0, NULL, NULL, NULL)",
    [runId],
  );
}

describe("T020 durable HTTP-500 problem registry", () => {
  it("links a pre-acceptance source failure to the durable run while preserving conversation provenance without inventing a conversation row", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      startProductionArchiveRun(db, {
        runId: "run-source-before-acceptance",
        mode: "full-export",
        startedAt:
          "2026-10-09T00:00:00.000Z",
        scopeJson:
          JSON.stringify({
            selectedConversationIds: [],
            scopeResolution:
              "pending-provider-inventory",
          }),
        settingsFingerprint:
          "settings-source-before-acceptance",
      });

      const problem =
        recordHttp5xxProblemOccurrence(
          db,
          {
            severity: "ERROR",
            retryEligible: true,
            occurredAt:
              "2026-10-09T00:00:01.000Z",
            runId:
              "run-source-before-acceptance",
            attemptNumber: 1,
            httpStatus: 503,
            errorCode: "HTTP_503",
            errorMessage:
              "Synthetic source fetch failure",
            retryState:
              "retry-exhausted",
            context: {
              conversationId:
                "conversation-not-yet-accepted",
              conversationTitle:
                "conversation-not-yet-accepted",
              scope: null,
              projectId: null,
              projectName: null,
              archiveRelpath: null,
            },
          },
        );

      expect(problem).toMatchObject({
        state: "OPEN",
        linkedRunId:
          "run-source-before-acceptance",
        linkedConversationId: null,
        detail: {
          context: {
            conversationId:
              "conversation-not-yet-accepted",
          },
          runsAffected: [
            "run-source-before-acceptance",
          ],
        },
      });
      expect(
        queryRows<{ count: number }>(
          db,
          "SELECT COUNT(*) AS count FROM conversations WHERE conversation_id = 'conversation-not-yet-accepted'",
        )[0]?.count,
      ).toBe(0);
    } finally {
      db.close();
    }
  });

  it("survives SQLite export/reload across runs with complete occurrence, attempt, Project, and archive context history", async () => {
    const sqlite = await runtime();
    let db = open(sqlite);
    try {
      recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        retryEligible: true,
        occurredAt: "2026-10-04T01:00:00.000Z",
        runId: "run-missing-1",
        attemptNumber: 1,
        httpStatus: 500,
        errorCode: "HTTP_500",
        errorMessage: "Internal server error",
        retryState: "late-retry",
        evidenceIds: ["evidence-b", "evidence-a", "evidence-a"],
        context: projectContext(),
      });

      recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        state: "RETRY_WAIT",
        retryEligible: true,
        occurredAt: "2026-10-04T02:00:00.000Z",
        runId: "run-missing-2",
        attemptNumber: 3,
        httpStatus: 503,
        errorCode: "HTTP_503",
        errorMessage: "Service unavailable",
        retryState: "cooldown",
        evidenceIds: ["evidence-c"],
        context: projectContext(
          "Projects/Project Five Hundred/Conversations/Problematic Conversation/",
        ),
      });

      const bytes = exportSqliteDatabase(sqlite, db);
      db.close();
      db = open(sqlite, bytes);

      const record = readProblem(
        db,
        http5xxProblemId("conversation-http500"),
      );

      expect(record).toMatchObject({
        category: "conversation-http-5xx",
        state: "RETRY_WAIT",
        firstSeenAt: "2026-10-04T01:00:00.000Z",
        lastSeenAt: "2026-10-04T02:00:00.000Z",
        occurrenceCount: 2,
        retryEligible: true,
        linkedRunId: null,
        linkedConversationId: null,
        detail: {
          cumulativeAttempts: 2,
          lastHttpStatus: 503,
          lastErrorCode: "HTTP_503",
          lastErrorMessage: "Service unavailable",
          currentRetryState: "cooldown",
          runsAffected: [
            "run-missing-1",
            "run-missing-2",
          ],
          context: {
            conversationId: "conversation-http500",
            conversationTitle: "Problematic Conversation",
            scope: "project",
            projectId: "project-500",
            projectName: "Project Five Hundred",
            archiveRelpath:
              "Projects/Project Five Hundred/Conversations/Problematic Conversation/",
          },
        },
      });

      expect(record.detail.occurrences).toHaveLength(2);
      expect(record.detail.occurrences[0]).toMatchObject({
        attemptNumber: 1,
        httpStatus: 500,
        evidenceIds: ["evidence-a", "evidence-b"],
      });
      expect(record.detail.occurrences[1]).toMatchObject({
        attemptNumber: 3,
        httpStatus: 503,
      });

      expect(
        readConversationProblem(
          db,
          "conversation-http-5xx",
          "conversation-http500",
        ),
      ).toEqual(record);
    } finally {
      db.close();
    }
  });

  it("preserves richer durable recovery context when a later recurrence is sparse", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      const richPath =
        "Projects/Project Five Hundred/Conversations/Problematic Conversation/";

      recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        retryEligible: true,
        occurredAt: "2026-10-04T01:00:00.000Z",
        attemptNumber: 1,
        httpStatus: 500,
        errorCode: "HTTP_500",
        errorMessage: "Internal server error",
        retryState: "deferred",
        evidenceIds: ["rich-context"],
        context: projectContext(richPath),
      });

      const sparseContext = {
        conversationId: "conversation-http500",
        conversationTitle: "conversation-http500",
        scope: null,
        projectId: null,
        projectName: null,
        archiveRelpath: null,
      } as const;

      const repeated = recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        state: "RETRY_WAIT",
        retryEligible: true,
        occurredAt: "2026-10-04T02:00:00.000Z",
        attemptNumber: 2,
        httpStatus: 503,
        errorCode: "HTTP_503",
        errorMessage: "Service unavailable",
        retryState: "cooldown",
        evidenceIds: ["sparse-recurrence"],
        context: sparseContext,
      });

      expect(repeated.detail.context).toEqual(
        projectContext(richPath),
      );
      expect(repeated.detail.occurrences).toHaveLength(2);
      expect(
        repeated.detail.occurrences[1]?.context,
      ).toEqual(sparseContext);
      expect(
        repeated.detail.occurrences[1]?.evidenceIds,
      ).toEqual(["sparse-recurrence"]);
      expect(repeated.detail.currentRetryState).toBe(
        "cooldown",
      );
      expect(repeated.detail.lastHttpStatus).toBe(503);
    } finally {
      db.close();
    }
  });

  it("marks recovery current without erasing HTTP-500 history, then reopens on a later 5xx while retaining recovery provenance", async () => {
    const sqlite = await runtime();
    let db = open(sqlite);
    try {
      recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        retryEligible: true,
        occurredAt: "2026-10-04T01:00:00.000Z",
        runId: "run-before-canonical",
        attemptNumber: 1,
        httpStatus: 500,
        errorCode: "HTTP_500",
        errorMessage: "Internal server error",
        retryState: "deferred",
        context: projectContext(),
      });

      const firstBytes = exportSqliteDatabase(sqlite, db);
      db.close();
      db = open(sqlite, firstBytes);

      seedCanonicalContext(db, "run-recovery");

      const recovered = recordProblemRecovery(db, {
        category: "conversation-http-5xx",
        conversationId: "conversation-http500",
        recoveredAt: "2026-10-04T03:00:00.000Z",
        runId: "run-recovery",
        method: "official-export",
        sourceType: "official-openai-export",
        sourceRef: "export://fixture-1",
        evidenceIds: ["verify-recovery-1"],
        archiveRelpath:
          "Projects/Project Five Hundred/Conversations/Problematic Conversation/",
        notes: "Recovered through ordinary canonical validation path.",
      });

      expect(recovered).toMatchObject({
        state: "RECOVERED",
        occurrenceCount: 1,
        retryEligible: false,
        linkedRunId: "run-recovery",
        linkedConversationId: "conversation-http500",
        firstSeenAt: "2026-10-04T01:00:00.000Z",
        lastSeenAt: "2026-10-04T01:00:00.000Z",
      });
      expect(recovered.detail.occurrences).toHaveLength(1);
      expect(recovered.detail.recoveries).toHaveLength(1);
      expect(recovered.detail.recoveries[0]).toMatchObject({
        method: "official-export",
        sourceType: "official-openai-export",
        sourceRef: "export://fixture-1",
        evidenceIds: ["verify-recovery-1"],
      });

      const recoveredBytes =
        exportSqliteDatabase(sqlite, db);
      db.close();
      db = open(sqlite, recoveredBytes);

      expect(
        readConversationProblem(
          db,
          "conversation-http-5xx",
          "conversation-http500",
        ),
      ).toMatchObject({
        state: "RECOVERED",
        occurrenceCount: 1,
        detail: {
          recoveries: [
            {
              method: "official-export",
            },
          ],
        },
      });

      seedCanonicalContext(db, "run-later-500");

      const reopened = recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        retryEligible: true,
        occurredAt: "2026-10-04T04:00:00.000Z",
        runId: "run-later-500",
        attemptNumber: 1,
        httpStatus: 502,
        errorCode: "HTTP_502",
        errorMessage: "Bad gateway",
        retryState: "retry-wait",
        context: projectContext(
          "Projects/Project Five Hundred/Conversations/Problematic Conversation/",
        ),
      });

      expect(reopened).toMatchObject({
        state: "OPEN",
        occurrenceCount: 2,
        retryEligible: true,
        linkedRunId: "run-later-500",
        linkedConversationId: "conversation-http500",
        firstSeenAt: "2026-10-04T01:00:00.000Z",
        lastSeenAt: "2026-10-04T04:00:00.000Z",
      });
      expect(reopened.detail.occurrences).toHaveLength(2);
      expect(reopened.detail.recoveries).toHaveLength(1);
      expect(reopened.detail.runsAffected).toEqual([
        "run-before-canonical",
        "run-later-500",
      ]);
    } finally {
      db.close();
    }
  });

  it("stores the official-mobile-app recovery observation only as a non-authoritative hypothesis", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        state: "BLOCKED",
        retryEligible: false,
        occurredAt: "2026-10-04T01:00:00.000Z",
        attemptNumber: 1,
        httpStatus: 500,
        errorCode: "HTTP_500",
        context: projectContext(),
      });

      const before = readConversationProblem(
        db,
        "conversation-http-5xx",
        "conversation-http500",
      );

      const after = recordMobileRecoveryHypothesis(db, {
        conversationId: "conversation-http500",
        observedAt: "2026-10-04T02:00:00.000Z",
        detail:
          "An official mobile app interaction was observed to make a later message readable.",
        sourceRef: "operator-observation://mobile",
      });

      expect(after.state).toBe(before.state);
      expect(after.occurrenceCount).toBe(
        before.occurrenceCount,
      );
      expect(after.detail.empiricalHypotheses).toEqual([
        {
          kind:
            "official-mobile-app-message-recovery-observation",
          observedAt: "2026-10-04T02:00:00.000Z",
          detail:
            "An official mobile app interaction was observed to make a later message readable.",
          sourceRef: "operator-observation://mobile",
          authority: "empirical-hypothesis-only",
          mobileSpoofingAllowed: false,
          privateProtocolEmulationAllowed: false,
          sourceCompletenessUpgradeAllowed: false,
        },
      ]);

      expect(
        queryRows<{
          state: string;
          occurrence_count: number;
        }>(
          db,
          "SELECT state, occurrence_count FROM problems WHERE problem_id = ?1",
          [http5xxProblemId("conversation-http500")],
        ),
      ).toEqual([
        {
          state: "BLOCKED",
          occurrence_count: 1,
        },
      ]);
    } finally {
      db.close();
    }
  });

  it("links canonical run/conversation rows when available while keeping detail history independently durable", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      seedCanonicalContext(db, "run-linked");

      const record = recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        retryEligible: true,
        occurredAt: "2026-10-04T01:00:00.000Z",
        runId: "run-linked",
        attemptNumber: 2,
        httpStatus: 504,
        errorCode: "HTTP_504",
        context: projectContext(
          "Projects/Project Five Hundred/Conversations/Problematic Conversation/",
        ),
      });

      expect(record).toMatchObject({
        linkedRunId: "run-linked",
        linkedConversationId: "conversation-http500",
      });

      execute(
        db,
        "DELETE FROM runs WHERE run_id = 'run-linked'",
      );
      expect(
        readConversationProblem(
          db,
          "conversation-http-5xx",
          "conversation-http500",
        ),
      ).toMatchObject({
        linkedRunId: null,
        linkedConversationId: "conversation-http500",
        detail: {
          runsAffected: ["run-linked"],
          occurrences: [
            {
              runId: "run-linked",
            },
          ],
        },
      });
    } finally {
      db.close();
    }
  });

  it("validates the HTTP-5xx category and supports current-state filtering", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      expect(() =>
        recordHttp5xxProblemOccurrence(db, {
          severity: "ERROR",
          retryEligible: true,
          occurredAt: "2026-10-04T01:00:00.000Z",
          attemptNumber: 1,
          httpStatus: 429,
          context: projectContext(),
        }),
      ).toThrowError(ProblemRegistryError);

      recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR",
        retryEligible: true,
        occurredAt: "2026-10-04T01:00:00.000Z",
        attemptNumber: 1,
        httpStatus: 500,
        context: projectContext(),
      });

      expect(listProblems(db, "OPEN")).toHaveLength(1);
      expect(listProblems(db, "RECOVERED")).toEqual([]);

      expect(() =>
        recordProblemRecovery(db, {
          category: "conversation-http-5xx",
          conversationId: "missing-conversation",
          recoveredAt: "2026-10-04T02:00:00.000Z",
          method: "manual-recovery",
          sourceType: "manual-recovery",
        }),
      ).toThrowError(ProblemRegistryError);
    } finally {
      db.close();
    }
  });
});

describe("T020 listing coexisting with T007 rejection ledger history", () => {
  const t007Id = "rejection-t007-1";
  const t007Detail = JSON.stringify({
    schemaVersion: 1,
    classification: "SUSPECT_REGRESSION",
    reason: "synthetic rejection",
    candidate: { rawSha256: "a".repeat(64) },
  });

  function insertRaw(
    db: SqliteDatabasePort,
    id: string,
    category: string,
    severity: string,
    state: string,
    detailJson: string,
  ): void {
    execute(
      db,
      "INSERT INTO problems(problem_id, run_id, conversation_id, category, severity, state, " +
        "first_seen_at, last_seen_at, occurrence_count, retry_eligible, detail_json) " +
        "VALUES(?1, NULL, NULL, ?2, ?3, ?4, '2026-10-04T00:00:00.000Z', '2026-10-04T00:00:00.000Z', 1, 0, ?5)",
      [id, category, severity, state, detailJson],
    );
  }

  function seed(db: SqliteDatabasePort): void {
    insertRaw(db, t007Id, "REJECTED_CANDIDATE", "INFO", "RESOLVED", t007Detail);
    for (const [category, severity] of [
      ["protected-rejected-candidate", "WARNING"],
      ["integrity-failure", "ERROR"],
    ] as const) {
      recordProblemOccurrence(db, {
        category,
        severity,
        state: "BLOCKED",
        retryEligible: false,
        occurredAt: "2026-10-04T01:00:00.000Z",
        attemptNumber: 1,
        context: {
          conversationId: "conversation-" + category,
          conversationTitle: "Conversation " + category,
          scope: null,
          projectId: null,
          projectName: null,
          archiveRelpath: null,
        },
      });
    }
  }

  it("lists only T020 rows, keeps blocked T020 rows visible, and leaves T007 history untouched", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      seed(db);
      const listed = listProblems(db);
      expect(listed.map((p) => p.category).sort()).toEqual([
        "integrity-failure",
        "protected-rejected-candidate",
      ]);
      expect(listed.every((p) => p.state === "BLOCKED")).toBe(true);
      expect(listProblems(db, "BLOCKED")).toHaveLength(2);
      expect(listProblems(db, "RESOLVED" as never)).toEqual([]);

      // Direct T020 reads do not surface or mutate the T007 row.
      expect(() => readProblem(db, t007Id)).toThrowError(
        expect.objectContaining({ code: "PROBLEM_NOT_FOUND" }),
      );
      expect(() =>
        setProblemOperatorState(db, t007Id, "USER_REVIEWED"),
      ).toThrowError(expect.objectContaining({ code: "PROBLEM_NOT_FOUND" }));

      expect(
        queryRows<Record<string, unknown>>(
          db,
          "SELECT category, severity, state, retry_eligible, detail_json FROM problems WHERE problem_id = ?1",
          [t007Id],
        ),
      ).toEqual([
        {
          category: "REJECTED_CANDIDATE",
          severity: "INFO",
          state: "RESOLVED",
          retry_eligible: 0,
          detail_json: t007Detail,
        },
      ]);
    } finally {
      db.close();
    }
  });

  it("still fails closed on malformed T020 rows and unknown categories while T007 rows exist", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      seed(db);
      expect(listProblems(db)).toHaveLength(2);

      insertRaw(db, "bad-detail", "integrity-failure", "ERROR", "BLOCKED", "{}");
      expect(() => listProblems(db)).toThrowError(
        expect.objectContaining({ code: "CORRUPT_PROBLEM" }),
      );
      execute(db, "DELETE FROM problems WHERE problem_id = 'bad-detail'");
      expect(listProblems(db)).toHaveLength(2);

      insertRaw(db, "unknown-cat", "REJECTED_CANDIDATE_X", "INFO", "RESOLVED", t007Detail);
      expect(() => listProblems(db)).toThrowError(
        expect.objectContaining({ code: "CORRUPT_PROBLEM" }),
      );
      expect(() => readProblem(db, "unknown-cat")).toThrowError(
        expect.objectContaining({ code: "CORRUPT_PROBLEM" }),
      );
    } finally {
      db.close();
    }
  });
});

describe("R8 recurrence context merge (mutation gap)", () => {
  it("same explicit scope keeps the prior archive path; a missing scope keeps the prior context", async () => {
    const sqlite = await runtime();
    const db = open(sqlite);
    try {
      seedCanonicalContext(db, "run-r8-merge");
      const occur = (n: number, context: Record<string, unknown>) => recordHttp5xxProblemOccurrence(db, {
        severity: "ERROR", retryEligible: true, occurredAt: `2026-10-09T00:00:0${n}.000Z`, runId: "run-r8-merge", attemptNumber: n,
        httpStatus: 500, errorCode: "HTTP_500", errorMessage: "Synthetic failure", retryState: "retry-exhausted", context: context as never,
      });
      const rel = "Projects/Project Five Hundred/Conversations/Problematic Conversation/";
      occur(1, projectContext(rel));
      const second = occur(2, projectContext(null));
      expect(second.detail.context.archiveRelpath).toBe(rel);
      expect(second.detail.context.scope).toBe("project");
      const third = occur(3, { ...projectContext(null), scope: null, projectId: null, projectName: null });
      expect([third.detail.context.scope, third.detail.context.archiveRelpath]).toEqual(["project", rel]);
    } finally {
      db.close();
    }
  });
});
