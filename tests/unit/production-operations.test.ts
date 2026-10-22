import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  finishProductionArchiveRun,
  readProductionCompletionIndexEvidence,
  readProductionConversationAttachments,
  readProductionProblems,
  readProductionProjectSourceIndexState,
  readProductionSemanticStatuses,
  readRecentProductionRuns,
  settleProductionRunItemAttempt,
  startProductionArchiveRun,
  startProductionRunItemAttempt,
  updateProductionArchiveRunScope,
  upsertProductionProjectSource,
} from "../../src/index/production-operations.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  projectProblemCompletionAxis,
  recordHttp5xxProblemOccurrence,
  recordProblemOccurrence,
  recordProblemRecovery,
} from "../../src/index/problem-registry.js";

async function database():
  Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as
      SqliteRuntimePort;
  const db =
    openTransientSqliteDatabase(
      sqlite,
    );
  initializeArchiveIndex(db, {
    archiveUuid:
      "archive-production-semantics-test",
    now:
      "2026-10-05T08:35:00.000Z",
  });
  return db;
}

function seedAcceptedConversation(
  db: SqliteDatabasePort,
): void {
  execute(
    db,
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
       'conversation-1',
       NULL,
       'Production Semantic Test',
       'General/Production Semantic Test/',
       'general',
       1,
       ?1,
       ?2,
       'COMPLETE',
       'ACCEPTED',
       '2026-10-05T08:35:00.000Z',
       '2026-10-05T08:35:00.000Z',
       '2026-10-05T08:35:00.000Z',
       1, 0, 0, 0
     )`,
    [
      "1".repeat(64),
      "2".repeat(64),
    ],
  );
  execute(
    db,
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
       is_current
     ) VALUES(
       'conversation-1',
       1,
       '2026-10-05T08:35:00.000Z',
       '2026-10-05T08:35:00.000Z',
       'General/Production Semantic Test/Raw Conversation.json',
       ?1,
       ?2,
       'structured-complete',
       'COMPLETE',
       2,
       1,
       0,
       NULL,
       'initial',
       'initial archive',
       NULL,
       1
     )`,
    [
      "1".repeat(64),
      "f".repeat(64),
    ],
  );
}

describe(
  "production Project Source index state",
  () => {
    it(
      "persists a verified Project Source with canonical project ownership and increments generation",
      async () => {
        const db =
          await database();
        try {
          const before =
            queryRows<{
              current_index_generation:
                number | bigint;
            }>(
              db,
              "SELECT current_index_generation FROM archive_state WHERE id = 1",
            )[0]!;
          const state =
            upsertProductionProjectSource(
              db,
              {
                sourceId:
                  "project-source-1",
                projectId:
                  "project-1",
                providerId:
                  "provider-file-1",
                projectDisplayName:
                  "Project One",
                projectCanonicalRelpath:
                  "Projects/Project One/",
                displayName:
                  "requirements.pdf",
                mimeType:
                  "application/pdf",
                byteSize: 1234,
                sha256:
                  "a".repeat(64),
                relpath:
                  "Projects/Project One/Project Sources/requirements.pdf",
                observedAt:
                  "2026-10-10T05:00:00.000Z",
                integrityState:
                  "VERIFIED",
              },
            );

          expect(state).toMatchObject({
            sourceId:
              "project-source-1",
            projectId:
              "project-1",
            providerId:
              "provider-file-1",
            displayName:
              "requirements.pdf",
            mimeType:
              "application/pdf",
            byteSize: 1234,
            sha256:
              "a".repeat(64),
            relpath:
              "Projects/Project One/Project Sources/requirements.pdf",
            integrityState:
              "VERIFIED",
          });
          expect(
            readProductionProjectSourceIndexState(
              db,
              "project-source-1",
            ),
          ).toEqual(state);

          const project =
            queryRows<{
              project_id: string;
              display_name: string;
              canonical_relpath: string;
            }>(
              db,
              "SELECT project_id, display_name, canonical_relpath FROM projects WHERE project_id = 'project-1'",
            )[0];
          expect(project).toEqual({
            project_id:
              "project-1",
            display_name:
              "Project One",
            canonical_relpath:
              "Projects/Project One/",
          });

          upsertProductionProjectSource(
            db,
            {
              sourceId: "project-source-1",
              projectId: "project-1",
              providerId: "provider-file-1",
              projectDisplayName: "Project Renamed",
              projectCanonicalRelpath: "Projects/Project Renamed/",
              displayName: "requirements-renamed.pdf",
              mimeType: "application/pdf",
              byteSize: 1234,
              sha256: "a".repeat(64),
              relpath:
                "Projects/Project One/Project Sources/requirements-renamed.pdf",
              observedAt: "2026-10-10T06:00:00.000Z",
              integrityState: "VERIFIED",
            },
          );
          const renamedProject =
            queryRows<{
              project_id: string;
              display_name: string;
              canonical_relpath: string;
            }>(
              db,
              "SELECT project_id, display_name, canonical_relpath FROM projects WHERE project_id = 'project-1'",
            )[0];
          expect(renamedProject).toEqual({
            project_id: "project-1",
            display_name: "Project Renamed",
            canonical_relpath: "Projects/Project One/",
          });

          const after =
            queryRows<{
              current_index_generation:
                number | bigint;
            }>(
              db,
              "SELECT current_index_generation FROM archive_state WHERE id = 1",
            )[0]!;
          expect(
            Number(
              after.current_index_generation,
            ),
          ).toBe(
            Number(
              before.current_index_generation,
            ) + 2,
          );
        } finally {
          db.close();
        }
      },
    );
  },
);

describe(
  "production problem projection",
  () => {
    it(
      "keeps USER_REVIEWED problems visible and blocking until RECOVERED",
      async () => {
        const db =
          await database();
        try {
          seedAcceptedConversation(
            db,
          );
          startProductionArchiveRun(
            db,
            {
              runId:
                "run-reviewed-problem",
              mode:
                "incremental-sync",
              startedAt:
                "2026-10-09T18:40:00.000Z",
              scopeJson:
                JSON.stringify({
                  selectedConversationIds: [
                    "conversation-1",
                  ],
                }),
              settingsFingerprint:
                "settings-reviewed-problem",
            },
          );
          const problem =
            recordHttp5xxProblemOccurrence(
              db,
              {
                severity: "ERROR",
                retryEligible: false,
                occurredAt:
                  "2026-10-09T18:40:01.000Z",
                runId:
                  "run-reviewed-problem",
                attemptNumber: 1,
                httpStatus: 503,
                errorCode:
                  "HTTP_503",
                errorMessage:
                  "reviewed but not recovered",
                retryState:
                  "user-reviewed",
                context: {
                  conversationId:
                    "conversation-1",
                  conversationTitle:
                    "Production Semantic Test",
                  scope:
                    "general",
                  projectId: null,
                  projectName: null,
                  archiveRelpath:
                    "General/Production Semantic Test/",
                },
              },
            );
          execute(
            db,
            `UPDATE problems
             SET state = 'USER_REVIEWED',
                 retry_eligible = 0
             WHERE problem_id = ?1`,
            [
              problem.problemId,
            ],
          );

          const projected =
            readProductionProblems(
              db,
              {
                runId:
                  "run-reviewed-problem",
                conversationIds: [
                  "conversation-1",
                ],
              },
            );
          expect(projected).toHaveLength(
            1,
          );
          expect(
            projected[0],
          ).toMatchObject({
            problemId:
              problem.problemId,
            state:
              "USER_REVIEWED",
          });
          expect(
            projectProblemCompletionAxis(
              projected,
            ),
          ).toMatchObject({
            unresolvedCount: 1,
            errorBearing: true,
            blocksCleanComplete:
              true,
          });
        } finally {
          db.close();
        }
      },
    );
  },
);

describe(
  "production semantic status projection",
  () => {
    it(
      "does not let a missing accepted conversation abort T030 disclosure",
      async () => {
        const db =
          await database();
        try {
          expect(
            readProductionSemanticStatuses(
              db,
              [
                "not-accepted",
              ],
            ),
          ).toEqual([]);
        } finally {
          db.close();
        }
      },
    );

    it(
      "reports missing optional semantics for a valid accepted revision",
      async () => {
        const db =
          await database();
        try {
          seedAcceptedConversation(
            db,
          );
          expect(
            readProductionSemanticStatuses(
              db,
              [
                "conversation-1",
              ],
            ),
          ).toEqual([
            expect.objectContaining({
              conversationId:
                "conversation-1",
              currentAcceptedRevision:
                1,
              workState:
                "MISSING",
              queueState:
                "MISSING",
              currentSemantic:
                null,
            }),
          ]);
        } finally {
          db.close();
        }
      },
    );

    it(
      "returns only attachments from the current accepted revision",
      async () => {
        const db =
          await database();
        try {
          seedAcceptedConversation(
            db,
          );
          execute(
            db,
            `UPDATE conversation_revisions
             SET is_current = 0
             WHERE conversation_id = 'conversation-1'
               AND revision_no = 1`,
          );
          execute(
            db,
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
               is_current
             ) VALUES(
               'conversation-1',
               2,
               '2026-10-05T08:36:00.000Z',
               '2026-10-05T08:36:00.000Z',
               'General/Production Semantic Test/Raw Conversation.json',
               ?1,
               ?2,
               'structured-complete',
               'COMPLETE',
               3,
               2,
               1,
               ?3,
               'strict continuation',
               'accepted increment',
               NULL,
               1
             )`,
            [
              "3".repeat(64),
              "e".repeat(64),
              "1".repeat(64),
            ],
          );
          execute(
            db,
            `UPDATE conversations
             SET current_revision = 2,
                 current_raw_sha256 = ?1,
                 current_normalized_sha256 = ?2
             WHERE conversation_id = 'conversation-1'`,
            [
              "3".repeat(64),
              "4".repeat(64),
            ],
          );
          for (
            const [assetId, relpath] of [
              [
                "asset-old",
                "General/Production Semantic Test/Attachments/attachment_old.bin",
              ],
              [
                "asset-current",
                "General/Production Semantic Test/Attachments/attachment_current.bin",
              ],
            ] as const
          ) {
            execute(
              db,
              `INSERT INTO assets(
                 asset_id,
                 provider_id,
                 fallback_identity,
                 display_name,
                 mime_type,
                 byte_size,
                 sha256,
                 relpath,
                 first_seen_at,
                 integrity_state
               ) VALUES(
                 ?1, ?1, NULL, ?1,
                 'application/octet-stream',
                 1, ?2, ?3,
                 '2026-10-05T08:35:00.000Z',
                 'VERIFIED'
               )`,
              [
                assetId,
                assetId === "asset-old"
                  ? "a".repeat(64)
                  : "b".repeat(64),
                relpath,
              ],
            );
          }
          execute(
            db,
            `INSERT INTO conversation_assets(
               conversation_id,
               revision_no,
               asset_id,
               role,
               source_message_id,
               source_event_path,
               occurrence_ordinal
             ) VALUES(
               'conversation-1', 1, 'asset-old',
               'attachment', 'message-old', NULL, 0
             )`,
          );
          execute(
            db,
            `INSERT INTO conversation_assets(
               conversation_id,
               revision_no,
               asset_id,
               role,
               source_message_id,
               source_event_path,
               occurrence_ordinal
             ) VALUES(
               'conversation-1', 2, 'asset-current',
               'attachment', 'message-current', NULL, 0
             )`,
          );

          expect(
            readProductionConversationAttachments(
              db,
              "conversation-1",
            ).map(
              (attachment) =>
                attachment.assetId,
            ),
          ).toEqual([
            "asset-current",
          ]);
        } finally {
          db.close();
        }
      },
    );

    it(
      "tracks run-item attempts before acceptance and preserves truthful retry counts",
      async () => {
        const db =
          await database();
        try {
          startProductionArchiveRun(
            db,
            {
              runId:
                "run-attempt-truth",
              mode:
                "incremental-sync",
              startedAt:
                "2026-10-09T00:00:00.000Z",
              scopeJson:
                "{}",
              settingsFingerprint:
                "settings-attempt-truth",
            },
          );

          expect(
            startProductionRunItemAttempt(
              db,
              {
                runId:
                  "run-attempt-truth",
                conversationId:
                  "conversation-before-acceptance",
              },
            ),
          ).toMatchObject({
            status: "RUNNING",
            attemptCount: 1,
            commitId: null,
          });

          expect(
            settleProductionRunItemAttempt(
              db,
              {
                runId:
                  "run-attempt-truth",
                conversationId:
                  "conversation-before-acceptance",
                status: "UNAVAILABLE",
                candidateClass:
                  "SOURCE_UNAVAILABLE",
                errorCode:
                  "HTTP_503",
              },
            ),
          ).toMatchObject({
            status: "UNAVAILABLE",
            attemptCount: 1,
            candidateClass:
              "SOURCE_UNAVAILABLE",
            errorCode: "HTTP_503",
          });

          expect(
            startProductionRunItemAttempt(
              db,
              {
                runId:
                  "run-attempt-truth",
                conversationId:
                  "conversation-before-acceptance",
              },
            ),
          ).toMatchObject({
            status: "RUNNING",
            attemptCount: 2,
            candidateClass: null,
            errorCode: null,
          });

          expect(
            settleProductionRunItemAttempt(
              db,
              {
                runId:
                  "run-attempt-truth",
                conversationId:
                  "conversation-before-acceptance",
                status: "CANCELLED",
                candidateClass:
                  "OPERATOR_CANCELLED",
                errorCode:
                  "OPERATOR_STOP_REQUESTED",
              },
            ),
          ).toMatchObject({
            status: "CANCELLED",
            attemptCount: 2,
            candidateClass:
              "OPERATOR_CANCELLED",
            errorCode:
              "OPERATOR_STOP_REQUESTED",
            commitId: null,
          });

          expect(
            queryRows<{
              count: number;
            }>(
              db,
              `SELECT COUNT(*) AS count
               FROM conversations
               WHERE conversation_id =
                 'conversation-before-acceptance'`,
            )[0]?.count,
          ).toBe(0);
        } finally {
          db.close();
        }
      },
    );

    it(
      "rejects a competing ordinary run while an unfinished run lineage is open",
      async () => {
        const db =
          await database();
        try {
          startProductionArchiveRun(
            db,
            {
              runId:
                "run-open-primary",
              mode:
                "full-export",
              startedAt:
                "2026-10-09T00:00:00.000Z",
              scopeJson:
                JSON.stringify({
                  selectedConversationIds: [
                    "conversation-1",
                  ],
                }),
              settingsFingerprint:
                "settings-open-primary",
            },
          );

          expect(() =>
            startProductionArchiveRun(
              db,
              {
                runId:
                  "run-open-competing",
                mode:
                  "incremental-sync",
                startedAt:
                  "2026-10-09T00:00:01.000Z",
                scopeJson:
                  JSON.stringify({
                    selectedConversationIds: [
                      "conversation-2",
                    ],
                  }),
                settingsFingerprint:
                  "settings-open-competing",
              },
            ),
          ).toThrow(
            /unfinished.*run|open.*run|resumable/i,
          );

          expect(
            queryRows<{
              run_id: string;
            }>(
              db,
              "SELECT run_id FROM runs WHERE ended_at IS NULL ORDER BY run_id",
            ),
          ).toEqual([
            {
              run_id:
                "run-open-primary",
            },
          ]);

          finishProductionArchiveRun(
            db,
            {
              runId:
                "run-open-primary",
              endedAt:
                "2026-10-09T00:01:00.000Z",
              status:
                "CANCELLED",
            },
          );

          expect(() =>
            startProductionArchiveRun(
              db,
              {
                runId:
                  "run-open-after-close",
                mode:
                  "incremental-sync",
                startedAt:
                  "2026-10-09T00:01:01.000Z",
                scopeJson:
                  JSON.stringify({
                    selectedConversationIds: [
                      "conversation-2",
                    ],
                  }),
                settingsFingerprint:
                  "settings-open-after-close",
              },
            ),
          ).not.toThrow();
        } finally {
          db.close();
        }
      },
    );

    it(
      "refines an open production run scope without changing its lineage or immutable start fields",
      async () => {
        const db = await database();
        try {
          startProductionArchiveRun(db, {
            runId: "run-scope-refine",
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
              "settings-scope-refine",
          });

          updateProductionArchiveRunScope(
            db,
            {
              runId: "run-scope-refine",
              scopeJson:
                JSON.stringify({
                  selectedConversationIds: [
                    "conversation-a",
                    "conversation-b",
                  ],
                  scopeResolution:
                    "resolved",
                  sourceMode: "live",
                }),
            },
          );

          expect(
            queryRows<{
              run_id: string;
              mode: string;
              started_at: string;
              ended_at: string | null;
              status: string;
              scope_json: string;
              settings_fingerprint: string;
            }>(
              db,
              `SELECT
                 run_id, mode, started_at, ended_at, status,
                 scope_json, settings_fingerprint
               FROM runs
               WHERE run_id = 'run-scope-refine'`,
            )[0],
          ).toEqual({
            run_id:
              "run-scope-refine",
            mode: "full-export",
            started_at:
              "2026-10-09T00:00:00.000Z",
            ended_at: null,
            status: "RUNNING",
            scope_json:
              JSON.stringify({
                selectedConversationIds: [
                  "conversation-a",
                  "conversation-b",
                ],
                scopeResolution:
                  "resolved",
                sourceMode: "live",
              }),
            settings_fingerprint:
              "settings-scope-refine",
          });

          finishProductionArchiveRun(
            db,
            {
              runId:
                "run-scope-refine",
              endedAt:
                "2026-10-09T00:01:00.000Z",
              status: "FAILED",
            },
          );

          expect(() =>
            updateProductionArchiveRunScope(
              db,
              {
                runId:
                  "run-scope-refine",
                scopeJson:
                  JSON.stringify({
                    selectedConversationIds: [
                      "late",
                    ],
                  }),
              },
            ),
          ).toThrow(
            /open|running|terminal/i,
          );
        } finally {
          db.close();
        }
      },
    );

    it(
      "keeps a terminal production run immutable after its first finish",
      async () => {
        const db =
          await database();
        try {
          startProductionArchiveRun(
            db,
            {
              runId:
                "run-terminal-immutable",
              mode:
                "incremental-sync",
              startedAt:
                "2026-10-08T00:00:00.000Z",
              scopeJson:
                "{}",
              settingsFingerprint:
                "settings-terminal-immutable",
            },
          );
          finishProductionArchiveRun(
            db,
            {
              runId:
                "run-terminal-immutable",
              endedAt:
                "2026-10-08T00:01:00.000Z",
              status:
                "COMPLETED",
            },
          );

          expect(() =>
            finishProductionArchiveRun(
              db,
              {
                runId:
                  "run-terminal-immutable",
                endedAt:
                  "2026-10-08T00:02:00.000Z",
                status:
                  "FAILED",
              },
            ),
          ).toThrow();

          expect(
            readRecentProductionRuns(
              db,
              1,
            )[0],
          ).toMatchObject({
            runId:
              "run-terminal-immutable",
            endedAt:
              "2026-10-08T00:01:00.000Z",
            status:
              "COMPLETED",
          });
        } finally {
          db.close();
        }
      },
    );

    it(
      "returns the seven most recent run-log bindings in descending start order",
      async () => {
        const db =
          await database();
        try {
          for (
            let index = 1;
            index <= 9;
            index += 1
          ) {
            const runId =
              "run-history-" +
              String(index);
            execute(
              db,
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
                 ?1,
                 'incremental-sync',
                 ?2,
                 ?3,
                 'COMPLETED',
                 '{}',
                 'settings',
                 0,
                 0,
                 ?4,
                 ?5
               )`,
              [
                runId,
                `2026-10-0${String(index)}T00:00:00.000Z`,
                `2026-10-0${String(index)}T00:01:00.000Z`,
                `_logs/${runId}/Run Summary.md`,
                `_logs/${runId}/run-manifest.json`,
              ],
            );
          }

          const recent =
            readRecentProductionRuns(
              db,
              7,
            );
          expect(recent).toHaveLength(
            7,
          );
          expect(
            recent.map(
              (run) =>
                run.runId,
            ),
          ).toEqual([
            "run-history-9",
            "run-history-8",
            "run-history-7",
            "run-history-6",
            "run-history-5",
            "run-history-4",
            "run-history-3",
          ]);
          expect(
            recent[0],
          ).toMatchObject({
            summaryRelpath:
              "_logs/run-history-9/Run Summary.md",
            forensicManifestRelpath:
              "_logs/run-history-9/run-manifest.json",
          });
        } finally {
          db.close();
        }
      },
    );
  },
);


describe("production completion evidence projection", () => {
  it("returns the current run transaction and current-revision output/verifier bindings", async () => {
    const db = await database();
    try {
      seedAcceptedConversation(db);
      startProductionArchiveRun(db, {
        runId: "run-completion-evidence",
        mode: "incremental-sync",
        startedAt: "2026-10-08T01:00:00.000Z",
        scopeJson: "{}",
        settingsFingerprint: "settings-completion-evidence",
      });
      execute(
        db,
        `INSERT INTO transactions(
           commit_id, conversation_id, run_id,
           base_revision, candidate_revision, state,
           stage_relpath, base_raw_sha256, candidate_raw_sha256,
           base_index_sha256, candidate_index_sha256,
           started_at, committed_at, recovered_at, recovery_action
         ) VALUES(
           'commit-current-attempt', 'conversation-1', 'run-completion-evidence',
           1, 2, 'RECOVERY_REQUIRED',
           '_transactions/commit-current-attempt/',
           ?1, ?2, NULL, ?3,
           '2026-10-08T01:00:01.000Z', NULL, NULL, NULL
         )`,
        ["1".repeat(64), "3".repeat(64), "4".repeat(64)],
      );
      execute(
        db,
        `INSERT INTO conversation_outputs(
           conversation_id, revision_no, output_kind, relpath,
           sha256, byte_size, verifier_state, verified_at
         ) VALUES(
           'conversation-1', 1, 'normalized',
           'General/Production Semantic Test/Normalized Conversation.json',
           ?1, 12, 'PASS', '2026-10-05T08:35:01.000Z'
         )`,
        ["2".repeat(64)],
      );
      execute(
        db,
        `INSERT INTO verification_results(
           verification_id, run_id, conversation_id, revision_no,
           verifier, scope, state, checks_json, evidence_relpath, created_at
         ) VALUES(
           'verify-current-t038', NULL, 'conversation-1', 1,
           'T038', 'core-source-output', 'PASS', '[]',
           'General/Production Semantic Test/_verification.json',
           '2026-10-05T08:35:01.000Z'
         )`,
      );

      const evidence = readProductionCompletionIndexEvidence(
        db,
        "run-completion-evidence",
        "conversation-1",
      );

      expect(evidence).toMatchObject({
        conversationId: "conversation-1",
        currentRevision: 1,
        transaction: {
          commitId: "commit-current-attempt",
          state: "RECOVERY_REQUIRED",
        },
      });
      expect(evidence.outputs).toEqual([
        expect.objectContaining({
          outputKind: "normalized",
          sha256: "2".repeat(64),
          verifierState: "PASS",
        }),
      ]);
      expect(evidence.verifications).toEqual([
        expect.objectContaining({
          verifier: "T038",
          state: "PASS",
          evidenceRelpath:
            "General/Production Semantic Test/_verification.json",
        }),
      ]);
    } finally {
      db.close();
    }
  });

  it("does not infer a current transaction from older accepted state", async () => {
    const db = await database();
    try {
      seedAcceptedConversation(db);
      startProductionArchiveRun(db, {
        runId: "run-no-current-transaction",
        mode: "incremental-sync",
        startedAt: "2026-10-08T01:10:00.000Z",
        scopeJson: "{}",
        settingsFingerprint: "settings-no-current-transaction",
      });

      const evidence = readProductionCompletionIndexEvidence(
        db,
        "run-no-current-transaction",
        "conversation-1",
      );

      expect(evidence.currentRevision).toBe(1);
      expect(evidence.transaction).toBeNull();
    } finally {
      db.close();
    }
  });
});

describe("round 7: offline deferral problem recorded before the conversation row exists", () => {
  it("is found for the conversation and resolves when that conversation commits later in the run", async () => {
    const db = await database();
    try {
      startProductionArchiveRun(db, {
        runId: "run-offline-first",
        mode: "full-export",
        startedAt: "2026-10-13T20:45:00.000Z",
        scopeJson: JSON.stringify({ selectedConversationIds: ["conversation-1"] }),
        settingsFingerprint: "settings-offline",
      });
      const problem = recordProblemOccurrence(db, {
        category: "conversation-source-failure",
        severity: "WARNING",
        retryEligible: true,
        occurredAt: "2026-10-13T20:45:48.000Z",
        runId: "run-offline-first",
        attemptNumber: 1,
        errorCode: "NETWORK_UNAVAILABLE",
        errorMessage: "Failed to fetch",
        retryState: "deferred",
        context: { conversationId: "conversation-1", conversationTitle: "conversation-1", scope: null, projectId: null, projectName: null, archiveRelpath: null },
      } as Parameters<typeof recordProblemOccurrence>[1]);
      expect(problem.linkedConversationId).toBeNull();
      // Conversation commits later in the same run.
      seedAcceptedConversation(db);
      const open = readProductionProblems(db, { runId: "some-other-run", conversationIds: ["conversation-1"] });
      expect(open.map((p) => p.problemId)).toEqual([problem.problemId]);
      recordProblemRecovery(db, {
        category: "conversation-source-failure",
        conversationId: open[0]!.linkedConversationId ?? open[0]!.detail.context.conversationId,
        recoveredAt: "2026-10-13T20:47:09.000Z",
        runId: "run-offline-first",
        method: "native-structured",
        sourceType: "production-live",
        sourceRef: null,
        evidenceIds: ["workflow.t021-settled"],
        archiveRelpath: null,
        notes: null,
      });
      const after = readProductionProblems(db, { runId: "run-offline-first", conversationIds: ["conversation-1"] });
      expect(after).toEqual([]);
      expect(projectProblemCompletionAxis(after)).toMatchObject({ unresolvedCount: 0, blocksCleanComplete: false });
    } finally {
      db.close();
    }
  });
});

import { selectRecoverableProblems } from "../../src/index/problem-registry.js";
describe("round 7: selectRecoverableProblems", () => {
  const p = (linked: string | null, ctx: string, retryEligible = true) =>
    ({ problemId: ctx, retryEligible, linkedConversationId: linked, detail: { context: { conversationId: ctx } } }) as never;
  it("recovers unlinked (pre-row) deferral problems whose conversation committed in this run", () => {
    const out = selectRecoverableProblems([p(null, "c1"), p(null, "c2"), p("c3", "c3", false), p(null, "run:r1")], {
      runId: "r1", successfulConversationIds: new Set(["c1", "c3"]), allObjectsSuccessful: true,
    });
    expect(out.map((x: { problemId: string }) => x.problemId)).toEqual(["c1", "run:r1"]);
  });
});

describe("R8 run-item settlement validation (mutation gap)", () => {
  it("null candidate class is allowed; a blank candidate class is rejected", async () => {
    const db = await database();
    try {
      startProductionArchiveRun(db, { runId: "run-r8-settle", mode: "incremental-sync", startedAt: "2026-10-09T00:00:00.000Z", scopeJson: "{}", settingsFingerprint: "settings-r8" });
      startProductionRunItemAttempt(db, { runId: "run-r8-settle", conversationId: "fake-conv-1" });
      const settled = settleProductionRunItemAttempt(db, { runId: "run-r8-settle", conversationId: "fake-conv-1", status: "UNAVAILABLE", candidateClass: null, errorCode: null } as never);
      expect([settled.status, settled.attemptCount]).toEqual(["UNAVAILABLE", 1]);
      startProductionRunItemAttempt(db, { runId: "run-r8-settle", conversationId: "fake-conv-2" });
      expect(() => settleProductionRunItemAttempt(db, { runId: "run-r8-settle", conversationId: "fake-conv-2", status: "UNAVAILABLE", candidateClass: "   ", errorCode: null } as never)).toThrow();
    } finally {
      db.close();
    }
  });
});

import { readProductionCollisionResolutions, recordProductionCollisionResolution } from "../../src/index/production-operations.js";

describe("R8 collision evidence round-trip and tamper detection (mutation gap)", () => {
  const record = {
    requestedPath: "General/Fake Chat", resultingPath: "General/Fake Chat (2)", versionNumber: 2,
    incomingIdentity: { kind: "conversation", id: "fake-conv-b" }, occupyingIdentities: [{ kind: "conversation", id: "fake-conv-a" }],
    decisionSource: "timeout", openedAtMs: 1000, expiresAtMs: 31000, decidedAtMs: 31000, decisionWindowMs: 30000,
    nonOverwriting: true, persistenceRequired: true, finalResultsRequired: true,
  };
  it("reads back exactly what was recorded and rejects evidence that no longer matches its row", async () => {
    const db = await database();
    try {
      startProductionArchiveRun(db, { runId: "run-r8-collision", mode: "full-export", startedAt: "2026-10-09T00:00:00.000Z", scopeJson: "{}", settingsFingerprint: "settings-r8" });
      recordProductionCollisionResolution(db, { collisionId: "col-r8-1", runId: "run-r8-collision", createdAt: "2026-10-09T00:00:31.000Z", record } as never);
      expect(readProductionCollisionResolutions(db, "run-r8-collision")).toEqual([record]);
      execute(db, "UPDATE collisions SET resolved_relpath = 'General/Other (3)' WHERE collision_id = 'col-r8-1'");
      expect(() => readProductionCollisionResolutions(db, "run-r8-collision")).toThrow("production collision evidence does not match its indexed row");
    } finally {
      db.close();
    }
  });
});

describe("BUG-R8-13: problems resolve when the same conversation is later accepted", () => {
  const p = (category: string, retryEligible: boolean, linked: string | null, ctx: string) =>
    ({ problemId: category + ":" + ctx, category, retryEligible, linkedConversationId: linked, detail: { context: { conversationId: ctx } } }) as never;
  const ids = (out: readonly unknown[]) => out.map((x) => (x as { problemId: string }).problemId);
  it("a pre-row protected-rejected-candidate (BLOCKED, not retry-eligible) recovers when that conversation commits", () => {
    // Live shape (archive 83, 00:17 IST run): category protected-rejected-candidate, state BLOCKED,
    // retry_eligible 0, conversation_id NULL (no accepted row yet), context.conversationId set.
    const out = selectRecoverableProblems([p("protected-rejected-candidate", false, null, "c-new")], {
      runId: "r2", successfulConversationIds: new Set(["c-new"]), allObjectsSuccessful: true,
    });
    expect(ids(out)).toEqual(["protected-rejected-candidate:c-new"]);
  });
  it("every conversation-scoped kind recovers on later acceptance; archive-wide kinds and other conversations do not", () => {
    const kinds = ["conversation-http-5xx", "conversation-source-failure", "attachment-failure", "protected-rejected-candidate", "integrity-failure", "conversion-verification-failure"];
    const problems = [
      ...kinds.map((k) => p(k, false, "c1", "c1")),
      p("filesystem-issue", false, "c1", "c1"),
      p("archive-verification-failure", false, "c1", "c1"),
      p("externally-added-unverified-content", false, "c1", "c1"),
      p("protected-rejected-candidate", false, null, "c-other"),
    ];
    const out = selectRecoverableProblems(problems, { runId: "r2", successfulConversationIds: new Set(["c1"]), allObjectsSuccessful: false });
    expect(ids(out)).toEqual(kinds.map((k) => k + ":c1"));
  });
  it("retry-eligible behaviour is unchanged (round 7 case still recovers; run-scoped needs all objects successful)", () => {
    const out = selectRecoverableProblems([p("filesystem-issue", true, null, "c1"), p("filesystem-issue", true, null, "run:r2")], {
      runId: "r2", successfulConversationIds: new Set(["c1"]), allObjectsSuccessful: false,
    });
    expect(ids(out)).toEqual(["filesystem-issue:c1"]);
  });
});

describe("BUG-R8-13: DB path — BLOCKED rejection recorded before the row exists clears after a later accepted run", () => {
  it("is selected for recovery, becomes RECOVERED, and leaves no unresolved problem", async () => {
    const db = await database();
    try {
      startProductionArchiveRun(db, { runId: "run-reject", mode: "full-export", startedAt: "2026-10-14T18:47:00.000Z", scopeJson: "{}", settingsFingerprint: "s" });
      const problem = recordProblemOccurrence(db, {
        category: "protected-rejected-candidate", severity: "ERROR", state: "BLOCKED", retryEligible: false,
        occurredAt: "2026-10-14T18:47:30.000Z", runId: "run-reject", attemptNumber: 1,
        errorCode: "ACCEPTANCE_REJECTED", errorMessage: "fixture", retryState: null,
        context: { conversationId: "conversation-1", conversationTitle: "conversation-1", scope: null, projectId: null, projectName: null, archiveRelpath: null },
      } as Parameters<typeof recordProblemOccurrence>[1]);
      expect(problem.linkedConversationId).toBeNull();
      seedAcceptedConversation(db);
      const open = readProductionProblems(db, { runId: "run-accept", conversationIds: ["conversation-1"] });
      const picked = selectRecoverableProblems(open, { runId: "run-accept", successfulConversationIds: new Set(["conversation-1"]), allObjectsSuccessful: true });
      expect(picked.map((p) => p.problemId)).toEqual([problem.problemId]);
      for (const p of picked) recordProblemRecovery(db, {
        category: p.category, conversationId: p.linkedConversationId ?? p.detail.context.conversationId,
        recoveredAt: "2026-10-14T19:21:00.000Z", runId: "run-accept", method: "native-structured", sourceType: "production-live",
        sourceRef: null, evidenceIds: [], archiveRelpath: null, notes: null,
      } as Parameters<typeof recordProblemRecovery>[1]);
      const after = readProductionProblems(db, { runId: "run-accept", conversationIds: ["conversation-1"] });
      expect(after).toEqual([]);
      expect(projectProblemCompletionAxis(after)).toMatchObject({ unresolvedCount: 0 });
    } finally { db.close(); }
  });
});
