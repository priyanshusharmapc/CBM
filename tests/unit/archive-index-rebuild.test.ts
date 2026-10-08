import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  buildArchiveIndexProjections,
  readArchiveHierarchy,
} from "../../src/index/projections.js";
import {
  ArchiveIndexRebuildError,
  rebuildDeterministicArchiveIndex,
  type ArchiveIndexRebuildSnapshot,
} from "../../src/index/rebuild.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  return openTransientSqliteDatabase(sqlite);
}

function snapshot(): ArchiveIndexRebuildSnapshot {
  return {
    archiveState: {
      archive_uuid: "archive-rebuild-test",
      current_index_generation: 2,
      current_index_sha256: null,
      last_commit_id: "commit-2",
      updated_at: "2026-10-03T00:02:00.000Z",
    },
    rows: {
      projects: [
        {
          project_id: "project-1",
          display_name: "Project One",
          canonical_relpath: "Projects/Project One/",
          source_scope: "projects",
          source_fingerprint: "project-fingerprint",
          first_seen_at: "2026-10-03T00:00:00.000Z",
          last_seen_at: "2026-10-03T00:02:00.000Z",
          status: "ACTIVE",
        },
      ],
      conversations: [
        {
          conversation_id: "conversation-general",
          project_id: null,
          display_title: "General Chat",
          canonical_relpath: "General/General Chat/",
          source_scope: "general",
          current_revision: 1,
          current_raw_sha256: "raw-general",
          current_normalized_sha256: "normalized-general",
          completeness_state: "COMPLETE",
          status: "ACCEPTED",
          first_archived_at: "2026-10-03T00:00:00.000Z",
          last_checked_at: "2026-10-03T00:02:00.000Z",
          last_accepted_at: "2026-10-03T00:02:00.000Z",
          sync_check_count: 1,
          increment_count: 1,
          repair_count: 0,
          rejected_candidate_count: 0,
        },
        {
          conversation_id: "conversation-project",
          project_id: "project-1",
          display_title: "Project Chat",
          canonical_relpath:
            "Projects/Project One/Conversations/Project Chat/",
          source_scope: "project",
          current_revision: 1,
          current_raw_sha256: "raw-project",
          current_normalized_sha256: "normalized-project",
          completeness_state: "COMPLETE",
          status: "ACCEPTED",
          first_archived_at: "2026-10-03T00:00:00.000Z",
          last_checked_at: "2026-10-03T00:02:00.000Z",
          last_accepted_at: "2026-10-03T00:02:00.000Z",
          sync_check_count: 1,
          increment_count: 1,
          repair_count: 0,
          rejected_candidate_count: 0,
        },
      ],
      conversation_revisions: [
        {
          conversation_id: "conversation-general",
          revision_no: 1,
          accepted_at: "2026-10-03T00:02:00.000Z",
          source_observed_at: "2026-10-03T00:01:00.000Z",
          raw_relpath:
            "General/General Chat/Raw Conversation.json",
          raw_sha256: "raw-general",
          source_fingerprint: "source-general",
          source_class: "STRUCTURED_COMPLETE",
          completeness_state: "COMPLETE",
          message_count: 4,
          exchange_count: 2,
          asset_count: 0,
          previous_raw_sha256: null,
          acceptance_class: "strict-continuation",
          acceptance_reason: "initial accepted snapshot",
          run_id: null,
          is_current: 1,
        },
        {
          conversation_id: "conversation-project",
          revision_no: 1,
          accepted_at: "2026-10-03T00:02:00.000Z",
          source_observed_at: "2026-10-03T00:01:00.000Z",
          raw_relpath:
            "Projects/Project One/Conversations/Project Chat/Raw Conversation.json",
          raw_sha256: "raw-project",
          source_fingerprint: "source-project",
          source_class: "STRUCTURED_COMPLETE",
          completeness_state: "COMPLETE",
          message_count: 2,
          exchange_count: 1,
          asset_count: 0,
          previous_raw_sha256: null,
          acceptance_class: "strict-continuation",
          acceptance_reason: "initial accepted snapshot",
          run_id: null,
          is_current: 1,
        },
      ],
      project_sources: [
        {
          source_id: "source-1",
          project_id: "project-1",
          provider_id: "provider-source-1",
          display_name: "Spec.pdf",
          mime_type: "application/pdf",
          byte_size: 123,
          sha256: "source-sha",
          relpath:
            "Projects/Project One/Project Sources/Spec.pdf",
          first_seen_at: "2026-10-03T00:00:00.000Z",
          integrity_state: "VERIFIED",
        },
      ],
      transactions: [
        {
          commit_id: "commit-2",
          conversation_id: "conversation-general",
          run_id: null,
          base_revision: null,
          candidate_revision: 1,
          state: "COMMITTED",
          stage_relpath: "_transactions/commit-2/",
          base_raw_sha256: null,
          candidate_raw_sha256: "raw-general",
          base_index_sha256: null,
          candidate_index_sha256: null,
          started_at: "2026-10-03T00:01:00.000Z",
          committed_at: "2026-10-03T00:02:00.000Z",
          recovered_at: null,
          recovery_action: null,
        },
      ],
    },
  };
}

describe("T011 deterministic rebuild and projections", () => {
  it("rebuilds deterministic index rows and exposes filesystem-ordered hierarchy projections", async () => {
    const db = await database();
    try {
      initializeArchiveIndex(db, {
        archiveUuid: "archive-rebuild-test",
        now: "2026-10-03T00:00:00.000Z",
      });

      rebuildDeterministicArchiveIndex(
        db,
        snapshot(),
      );

      expect(
        queryRows<{ count: number }>(
          db,
          "SELECT COUNT(*) AS count FROM conversations",
        )[0]?.count,
      ).toBe(2);
      expect(
        queryRows<{
          conversation_id: string;
          revision_no: number;
          state: string;
        }>(
          db,
          `SELECT conversation_id, revision_no, state
           FROM semantic_work_queue
           ORDER BY conversation_id, revision_no`,
        ),
      ).toEqual([
        {
          conversation_id: "conversation-general",
          revision_no: 1,
          state: "MISSING",
        },
        {
          conversation_id: "conversation-project",
          revision_no: 1,
          state: "MISSING",
        },
      ]);

      expect(() =>
        rebuildDeterministicArchiveIndex(db, snapshot()),
      ).not.toThrow();
      expect(
        queryRows<{ count: number }>(
          db,
          "SELECT COUNT(*) AS count FROM semantic_work_queue",
        )[0]?.count,
      ).toBe(2);

      const hierarchy = readArchiveHierarchy(db);
      expect(hierarchy.map((row) => row.node_key)).toEqual([
        "root:general",
        "conversation:conversation-general",
        "root:projects",
        "project:project-1",
        "conversation:conversation-project",
        "project-source:source-1",
      ]);

      const projections =
        buildArchiveIndexProjections(db);
      expect(projections.authority).toBe(
        "read-only-reproducible-projection",
      );
      expect(projections.jsonl).toContain(
        '"conversation:conversation-general"',
      );
      expect(projections.tsv).toContain(
        "canonical_relpath",
      );
      expect(projections.markdown).toContain(
        "SQLite index and accepted archive files remain canonical",
      );
      expect(projections.markdown).not.toContain(
        "initial accepted snapshot",
      );
    } finally {
      db.close();
    }
  });

  it("refuses deterministic rebuild when semantic history is present", async () => {
    const db = await database();
    try {
      initializeArchiveIndex(db, {
        archiveUuid: "archive-rebuild-test",
        now: "2026-10-03T00:00:00.000Z",
      });
      rebuildDeterministicArchiveIndex(
        db,
        snapshot(),
      );

      db.exec(
        `INSERT INTO semantic_records(
          conversation_id,
          revision_no,
          semantic_revision,
          state,
          r0,
          source_raw_sha256,
          source_fingerprint,
          methodology_id,
          generated_at
        ) VALUES(
          'conversation-general',
          1,
          1,
          'CURRENT',
          'General Chat',
          'raw-general',
          'source-general',
          'methodology-1',
          '2026-10-03T00:03:00.000Z'
        )`,
      );

      expect(() =>
        rebuildDeterministicArchiveIndex(
          db,
          snapshot(),
        ),
      ).toThrowError(ArchiveIndexRebuildError);
    } finally {
      db.close();
    }
  });
});
