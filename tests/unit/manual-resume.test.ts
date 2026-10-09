import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  assertManualResumeAuthorization,
  authorizeManualResume,
  detectResumableRuns,
  findResumableRun,
  MANUAL_RESUME_AUTHORIZATION_MAX_AGE_MS,
  MANUAL_RESUME_AUTHORIZATION_MAX_FUTURE_SKEW_MS,
  ManualResumeError,
  REMOTE_RESUME_AUTHORIZED_POLICY,
  REMOTE_RESUME_STARTUP_POLICY,
  type ManualResumeAuthorization,
} from "../../src/application/manual-resume.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const db = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(db, {
    archiveUuid: "archive-manual-resume-test",
    now: "2026-10-04T00:00:00.000Z",
  });
  return db;
}

function seedConversation(
  database: SqliteDatabasePort,
  id: string,
  path: string,
): void {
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
       first_archived_at,
       last_checked_at,
       last_accepted_at,
       sync_check_count,
       increment_count,
       repair_count,
       rejected_candidate_count
     ) VALUES(
       ?1,
       NULL,
       ?1,
       ?2,
       'general',
       0,
       NULL,
       NULL,
       'UNKNOWN',
       'DISCOVERED',
       NULL,
       NULL,
       NULL,
       0, 0, 0, 0
     )`,
    [id, path],
  );
}

function seedRuns(database: SqliteDatabasePort): void {
  for (const [id, mode, startedAt, endedAt, status] of [
    [
      "run-open",
      "full-export",
      "2026-10-04T00:00:00.000Z",
      null,
      "INTERRUPTED",
    ],
    [
      "run-complete",
      "incremental-sync",
      "2026-10-03T23:00:00.000Z",
      "2026-10-03T23:30:00.000Z",
      "COMPLETED",
    ],
    [
      "run-external",
      "external-harness",
      "2026-10-04T00:01:00.000Z",
      null,
      "RUNNING",
    ],
  ] as const) {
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
         ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, NULL, NULL, NULL
       )`,
      [
        id,
        mode,
        startedAt,
        endedAt,
        status,
        id === "run-open"
          ? '{"destination":"Archive Root","selection":"all"}'
          : "{}",
        id === "run-open"
          ? "settings-open"
          : "settings-other",
        id === "run-open" ? 7 : 1,
      ],
    );
  }

  seedConversation(
    database,
    "conversation-completed",
    "General/Completed",
  );
  seedConversation(
    database,
    "conversation-failed",
    "General/Failed",
  );
  seedConversation(
    database,
    "conversation-pending",
    "General/Pending",
  );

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
     ) VALUES
       ('run-open', 'conversation-completed', 'COMMITTED', 'strict-continuation', 1, NULL, NULL),
       ('run-open', 'conversation-failed', 'FAILED', 'uncertain', 2, 'HTTP_500', NULL),
       ('run-open', 'conversation-pending', 'PENDING', NULL, 0, NULL, NULL)`,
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
       'commit-1',
       'conversation-completed',
       'run-open',
       NULL,
       1,
       'COMMITTED',
       '_transactions/commit-1/',
       NULL,
       'raw-1',
       NULL,
       'index-1',
       '2026-10-04T00:04:00.000Z',
       '2026-10-04T00:05:00.000Z',
       NULL,
       NULL
     )`,
  );

  execute(
    database,
    `UPDATE run_items
     SET commit_id = 'commit-1'
     WHERE run_id = 'run-open'
       AND conversation_id = 'conversation-completed'`,
  );

  execute(
    database,
    `INSERT INTO verification_results(
       verification_id,
       run_id,
       conversation_id,
       revision_no,
       verifier,
       scope,
       state,
       checks_json,
       evidence_relpath,
       created_at
     ) VALUES(
       'verify-open',
       'run-open',
       NULL,
       NULL,
       'test-verifier',
       'run',
       'PASS',
       '{}',
       NULL,
       '2026-10-04T00:08:00.000Z'
     )`,
  );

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
       'problem-open',
       'run-open',
       'conversation-failed',
       'HTTP_5XX',
       'error',
       'OPEN',
       '2026-10-04T00:07:00.000Z',
       '2026-10-04T00:09:00.000Z',
       1,
       1,
       '{}'
     )`,
  );
}

describe("T022 manual Resume and startup remote gate", () => {
  it("detects resumable T021 runs read-only and exposes no startup remote admission", async () => {
    const db = await database();
    try {
      seedRuns(db);
      const beforeRuns = queryRows<{
        run_id: string;
        status: string;
        ended_at: string | null;
      }>(
        db,
        "SELECT run_id, status, ended_at FROM runs ORDER BY run_id",
      );
      const beforeItems = queryRows<{
        conversation_id: string;
        status: string;
        attempt_count: number;
        error_code: string | null;
        commit_id: string | null;
      }>(
        db,
        `SELECT
           conversation_id,
           status,
           attempt_count,
           error_code,
           commit_id
         FROM run_items
         WHERE run_id = 'run-open'
         ORDER BY conversation_id`,
      );

      const detected = detectResumableRuns(db);

      expect(detected).toHaveLength(1);
      expect(detected[0]).toMatchObject({
        runId: "run-open",
        mode: "full-export",
        runStatus: "INTERRUPTED",
        startedAt: "2026-10-04T00:00:00.000Z",
        lastActivityAt: "2026-10-04T00:09:00.000Z",
        destination: "Archive Root",
        settingsFingerprint: "settings-open",
        archiveBaseGeneration: 7,
        archiveFinalGeneration: null,
        counts: {
          total: 3,
          completed: 1,
          failed: 1,
          pending: 1,
        },
        archiveHealth: {
          valid: true,
          quickCheck: "ok",
        },
        remoteAdmission:
          REMOTE_RESUME_STARTUP_POLICY,
        localSafeStatePreserved: true,
      });
      expect(
        detected[0]?.items.map((item) => [
          item.conversationId,
          item.classification,
        ]),
      ).toEqual([
        ["conversation-completed", "completed"],
        ["conversation-failed", "failed"],
        ["conversation-pending", "pending"],
      ]);

      expect(
        queryRows(
          db,
          "SELECT run_id, status, ended_at FROM runs ORDER BY run_id",
        ),
      ).toEqual(beforeRuns);
      expect(
        queryRows(
          db,
          `SELECT
             conversation_id,
             status,
             attempt_count,
             error_code,
             commit_id
           FROM run_items
           WHERE run_id = 'run-open'
           ORDER BY conversation_id`,
        ),
      ).toEqual(beforeItems);

      expect(findResumableRun(db, "run-complete")).toBeNull();
      expect(findResumableRun(db, "run-external")).toBeNull();
    } finally {
      db.close();
    }
  });

  it("rejects terminal run statuses even when ended_at is corruptly left null", async () => {
    const db = await database();
    try {
      seedRuns(db);
      for (const [id, status] of [
        ["run-terminal-completed", "COMPLETED"],
        ["run-terminal-partial", "PARTIAL"],
        ["run-terminal-failed", "FAILED"],
        ["run-terminal-cancelled", "CANCELLED"],
      ] as const) {
        execute(
          db,
          `INSERT INTO runs(
             run_id, mode, started_at,
             ended_at, status, scope_json,
             settings_fingerprint,
             archive_base_generation,
             archive_final_generation,
             summary_relpath,
             forensic_manifest_relpath
           ) VALUES(
             ?1,
             'incremental-sync',
             '2026-10-09T01:00:00.000Z',
             NULL,
             ?2,
             '{}',
             'settings-terminal',
             1,
             NULL,
             NULL,
             NULL
           )`,
          [id, status],
        );
      }

      const detected = detectResumableRuns(db);
      expect(
        detected.map((run) => run.runId),
      ).toEqual(["run-open"]);
      expect(
        findResumableRun(
          db,
          "run-terminal-completed",
        ),
      ).toBeNull();

      const valid = findResumableRun(db, "run-open");
      if (valid === null) {
        throw new Error("expected resumable run");
      }
      expect(() =>
        authorizeManualResume(
          {
            ...valid,
            runStatus: "COMPLETED",
          },
          {
            action: "resume",
            origin: "foreground-user",
            runId: valid.runId,
            interactionId: "terminal-forgery",
            issuedAt: "2026-10-09T01:05:00.000Z",
          },
        ),
      ).toThrowError(
        expect.objectContaining({
          code: "RUN_NOT_RESUMABLE",
        }),
      );
    } finally {
      db.close();
    }
  });

  it("treats real accepted ledger statuses as completed and reconstructs missing scoped items as pending", async () => {
    const db = await database();
    try {
      for (
        const id of [
          "accepted-new",
          "rejected-terminal",
          "missing-pending",
        ]
      ) {
        seedConversation(
          db,
          id,
          "General/" + id,
        );
      }
      execute(
        db,
        `INSERT INTO runs(
           run_id, mode, started_at,
           ended_at, status, scope_json,
           settings_fingerprint,
           archive_base_generation,
           archive_final_generation,
           summary_relpath,
           forensic_manifest_relpath
         ) VALUES(
           'run-real-statuses',
           'incremental-sync',
           '2026-10-07T05:20:00.000Z',
           NULL,
           'RUNNING',
           ?1,
           'settings-real-statuses',
           3,
           NULL,
           NULL,
           NULL
         )`,
        [
          JSON.stringify({
            selectedConversationIds: [
              "accepted-new",
              "rejected-terminal",
              "missing-pending",
            ],
          }),
        ],
      );
      execute(
        db,
        `INSERT INTO run_items(
           run_id, conversation_id,
           status, candidate_class,
           attempt_count, error_code,
           commit_id
         ) VALUES
           (
             'run-real-statuses',
             'accepted-new',
             'ACCEPTED_NEW',
             'NEW_OBJECT',
             1,
             NULL,
             NULL
           ),
           (
             'run-real-statuses',
             'rejected-terminal',
             'REJECTED',
             'stale-truncated',
             1,
             'rejected-candidate',
             NULL
           )`,
      );

      const run =
        findResumableRun(
          db,
          "run-real-statuses",
        );
      expect(run).not.toBeNull();
      expect(run?.counts).toEqual({
        total: 3,
        completed: 2,
        failed: 0,
        pending: 1,
      });
      expect(
        run?.items.map(
          (item) => [
            item.conversationId,
            item.status,
            item.classification,
          ],
        ),
      ).toEqual([
        [
          "accepted-new",
          "ACCEPTED_NEW",
          "completed",
        ],
        [
          "missing-pending",
          "PENDING",
          "pending",
        ],
        [
          "rejected-terminal",
          "REJECTED",
          "completed",
        ],
      ]);
    } finally {
      db.close();
    }
  });

  it("mints authorization only from an explicit foreground-user Resume command and preserves the same run lineage", async () => {
    const db = await database();
    try {
      seedRuns(db);
      const run = findResumableRun(db, "run-open");
      if (run === null) {
        throw new Error("expected resumable run");
      }

      const authorization = authorizeManualResume(run, {
        action: "resume",
        origin: "foreground-user",
        runId: "run-open",
        interactionId: "interaction-42",
        issuedAt: "2026-10-04T00:10:00.000Z",
      });

      expect(authorization).toMatchObject({
        authorizationKind: "manual-resume",
        runId: "run-open",
        lineageRunId: "run-open",
        mode: "full-export",
        interactionId: "interaction-42",
        settingsFingerprint: "settings-open",
        scopeJson:
          '{"destination":"Archive Root","selection":"all"}',
        localSafeStatePreserved: true,
        scheduled: false,
        automatic: false,
        remoteAdmission:
          REMOTE_RESUME_AUTHORIZED_POLICY,
      });
      expect(() =>
        assertManualResumeAuthorization(
          authorization,
          "run-open",
          "2026-10-04T00:10:30.000Z",
        ),
      ).not.toThrow();
    } finally {
      db.close();
    }
  });

  it("rejects malformed and temporally invalid Resume authorization", async () => {
    const db = await database();
    try {
      seedRuns(db);
      const run = findResumableRun(db, "run-open");
      if (run === null) {
        throw new Error("expected resumable run");
      }

      expect(() =>
        authorizeManualResume(run, {
          action: "resume",
          origin: "foreground-user",
          runId: "run-open",
          interactionId: "malformed-time",
          issuedAt: "not-a-timestamp",
        }),
      ).toThrowError(
        expect.objectContaining({
          code: "INVALID_ISSUED_AT",
        }),
      );

      const issuedAt =
        "2026-10-04T00:10:00.000Z";
      const authorization =
        authorizeManualResume(run, {
          action: "resume",
          origin: "foreground-user",
          runId: "run-open",
          interactionId: "bounded-time",
          issuedAt,
        });

      const staleAt = new Date(
        Date.parse(issuedAt) +
          MANUAL_RESUME_AUTHORIZATION_MAX_AGE_MS +
          1,
      ).toISOString();
      expect(() =>
        assertManualResumeAuthorization(
          authorization,
          "run-open",
          staleAt,
        ),
      ).toThrowError(
        expect.objectContaining({
          code: "INVALID_ISSUED_AT",
        }),
      );

      const futureIssuedAt = new Date(
        Date.parse(issuedAt) +
          MANUAL_RESUME_AUTHORIZATION_MAX_FUTURE_SKEW_MS +
          1,
      ).toISOString();
      const futureAuthorization =
        authorizeManualResume(run, {
          action: "resume",
          origin: "foreground-user",
          runId: "run-open",
          interactionId: "future-time",
          issuedAt: futureIssuedAt,
        });
      expect(() =>
        assertManualResumeAuthorization(
          futureAuthorization,
          "run-open",
          issuedAt,
        ),
      ).toThrowError(
        expect.objectContaining({
          code: "INVALID_ISSUED_AT",
        }),
      );

      // Reusing the same branded authorization after its bounded lifetime
      // is equivalent to stale bearer reuse and must fail closed.
      expect(() =>
        assertManualResumeAuthorization(
          authorization,
          "run-open",
          staleAt,
        ),
      ).toThrowError(ManualResumeError);
    } finally {
      db.close();
    }
  });

  it.each([
    "startup",
    "reload",
    "automatic",
    "scheduled",
    "background",
  ])(
    "rejects %s origin as remote Resume admission",
    async (origin) => {
      const db = await database();
      try {
        seedRuns(db);
        const run = findResumableRun(db, "run-open");
        if (run === null) {
          throw new Error("expected resumable run");
        }

        expect(() =>
          authorizeManualResume(run, {
            action: "resume",
            origin,
            runId: "run-open",
            interactionId: "not-human",
            issuedAt: "2026-10-04T00:10:00.000Z",
          }),
        ).toThrowError(ManualResumeError);

        try {
          authorizeManualResume(run, {
            action: "resume",
            origin,
            runId: "run-open",
            interactionId: "not-human",
            issuedAt: "2026-10-04T00:10:00.000Z",
          });
        } catch (error) {
          expect(error).toMatchObject({
            code: "EXPLICIT_USER_ACTION_REQUIRED",
          });
        }
      } finally {
        db.close();
      }
    },
  );

  it("fails closed for a forged plain object even when field names imitate a manual authorization", () => {
    const forged = {
      schemaVersion: 1,
      authorizationKind: "manual-resume",
      runId: "run-open",
      lineageRunId: "run-open",
      mode: "full-export",
      interactionId: "forged",
      issuedAt: "2026-10-04T00:10:00.000Z",
      settingsFingerprint: "settings-open",
      scopeJson: "{}",
      localSafeStatePreserved: true,
      scheduled: false,
      automatic: false,
      remoteAdmission:
        REMOTE_RESUME_AUTHORIZED_POLICY,
    } as unknown as ManualResumeAuthorization;

    expect(() =>
      assertManualResumeAuthorization(
        forged,
        "run-open",
        "2026-10-04T00:10:30.000Z",
      ),
    ).toThrowError(ManualResumeError);
  });

  it("rejects mismatched run lineage and unhealthy archive state", async () => {
    const db = await database();
    try {
      seedRuns(db);
      const run = findResumableRun(db, "run-open");
      if (run === null) {
        throw new Error("expected resumable run");
      }

      expect(() =>
        authorizeManualResume(run, {
          action: "resume",
          origin: "foreground-user",
          runId: "other-run",
          interactionId: "interaction",
          issuedAt: "2026-10-04T00:10:00.000Z",
        }),
      ).toThrowError(ManualResumeError);

      const unhealthy = {
        ...run,
        archiveHealth: {
          ...run.archiveHealth,
          valid: false,
        },
      };

      expect(() =>
        authorizeManualResume(unhealthy, {
          action: "resume",
          origin: "foreground-user",
          runId: "run-open",
          interactionId: "interaction",
          issuedAt: "2026-10-04T00:10:00.000Z",
        }),
      ).toThrowError(ManualResumeError);
    } finally {
      db.close();
    }
  });

  it("blocks explicit Resume when local transaction recovery is still required", async () => {
    const db = await database();
    try {
      seedRuns(db);
      const run = findResumableRun(db, "run-open");
      if (run === null) {
        throw new Error("expected resumable run");
      }
      const authorizeWithLocalHealth =
        authorizeManualResume as unknown as (
          runValue: typeof run,
          command: {
            readonly action: "resume";
            readonly origin: string;
            readonly runId: string;
            readonly interactionId: string;
            readonly issuedAt: string;
          },
          localHealth: {
            readonly ready: boolean;
            readonly reason: string;
          },
        ) => ManualResumeAuthorization;

      expect(() =>
        authorizeWithLocalHealth(
          run,
          {
            action: "resume",
            origin: "foreground-user",
            runId: "run-open",
            interactionId: "interaction-local-recovery",
            issuedAt: "2026-10-08T00:10:00.000Z",
          },
          {
            ready: false,
            reason:
              "filesystem transaction recovery is required",
          },
        ),
      ).toThrowError(ManualResumeError);
    } finally {
      db.close();
    }
  });

  it("detects the same resumable lineage after SQLite export/reload without browser cache", async () => {
    const sqlite =
      (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
    const db = openTransientSqliteDatabase(sqlite);
    initializeArchiveIndex(db, {
      archiveUuid: "archive-resume-reload",
      now: "2026-10-04T00:00:00.000Z",
    });
    seedRuns(db);

    const exported = sqlite.capi.sqlite3_js_db_export(
      db.pointer,
    ).slice();
    db.close();

    const reloaded = openTransientSqliteDatabase(
      sqlite,
      exported,
    );
    try {
      const detected = detectResumableRuns(reloaded);
      expect(detected).toHaveLength(1);
      expect(detected[0]).toMatchObject({
        runId: "run-open",
        settingsFingerprint: "settings-open",
        counts: {
          completed: 1,
          failed: 1,
          pending: 1,
        },
        remoteAdmission:
          REMOTE_RESUME_STARTUP_POLICY,
      });
    } finally {
      reloaded.close();
    }
  });
});
