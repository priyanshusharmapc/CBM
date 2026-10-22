import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  claimSemanticWork,
  ensureSemanticWorkSlot,
  listSemanticHistory,
  markSemanticWorkFailure,
  readSemanticWorkStatus,
  registerAcceptedSemanticRevision,
  SemanticWorkError,
  synchronizeMissingSemanticWorkSlots,
  writeSemanticRecord,
  type SemanticWriteEnvelope,
} from "../../src/index/semantic-work.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import { SEMANTIC_SCHEMA_VERSION } from "../../src/interop/archive-system/model.js";

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const db = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(db, {
    archiveUuid: "archive-semantic-test",
    now: "2026-10-04T00:00:00.000Z",
  });
  return db;
}

function seedRevisionOne(database: SqliteDatabasePort): void {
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
       'conversation-1',
       NULL,
       'Semantic Test',
       'General/Semantic Test/',
       'general',
       1,
       'raw-1',
       'normalized-1',
       'COMPLETE',
       'ACCEPTED',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       1, 0, 0, 0
     )`,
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
       is_current
     ) VALUES(
       'conversation-1',
       1,
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       'General/Semantic Test/Raw Conversation.json',
       'raw-1',
       'fingerprint-1',
       'STRUCTURED_COMPLETE',
       'COMPLETE',
       4,
       2,
       0,
       NULL,
       'initial',
       'initial accepted revision',
       NULL,
       1
     )`,
  );
}

function acceptRevisionTwo(database: SqliteDatabasePort): void {
  execute(
    database,
    `UPDATE conversation_revisions
     SET is_current = 0
     WHERE conversation_id = 'conversation-1'`,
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
       is_current
     ) VALUES(
       'conversation-1',
       2,
       '2026-10-04T00:10:00.000Z',
       '2026-10-04T00:09:00.000Z',
       'General/Semantic Test/Raw Conversation.json',
       'raw-2',
       'fingerprint-2',
       'STRUCTURED_COMPLETE',
       'COMPLETE',
       6,
       3,
       0,
       'raw-1',
       'strict continuation',
       'later exchange appended',
       NULL,
       1
     )`,
  );
  execute(
    database,
    `UPDATE conversations
     SET current_revision = 2,
         current_raw_sha256 = 'raw-2',
         current_normalized_sha256 = 'normalized-2',
         last_accepted_at = '2026-10-04T00:10:00.000Z'
     WHERE conversation_id = 'conversation-1'`,
  );
  registerAcceptedSemanticRevision(database, {
    conversationId: "conversation-1",
    acceptedRevision: 2,
    sourceFingerprint: "fingerprint-2",
    detectedAt: "2026-10-04T00:10:00.000Z",
  });
}

function envelope(
  overrides: Partial<SemanticWriteEnvelope> = {},
): SemanticWriteEnvelope {
  return {
    schemaVersion: SEMANTIC_SCHEMA_VERSION,
    conversationId: "conversation-1",
    acceptedRevision: 1,
    sourceFingerprint: "fingerprint-1",
    producer: "authorized-test-harness",
    provenance: {
      methodologyId: "methodology-r0-r4-v1",
      sourceType: "harness-run",
      sourceId: "semantic-run-1",
      sourceRevision: "run-revision-1",
      modelId: "model-test",
      generatedAt: "2026-10-04T00:03:00.000Z",
      verifiedAt: "2026-10-04T00:04:00.000Z",
      details: {
        harness: "unit-test",
        purpose: "T012 qualification",
      },
    },
    levels: {
      R0: "Semantic Test",
      R1: "Canonical semantic index",
      R2: "A test conversation with revision-bound semantics.",
      R3: "This paragraph describes only accepted revision one.",
      R4: "A compact mental model for accepted revision one.",
    },
    ...overrides,
  };
}

function claimForEnvelope(
  database: SqliteDatabasePort,
  semantic: SemanticWriteEnvelope,
  claimedAt: string,
  leaseExpiresAt: string,
  claimObservedAt = claimedAt,
): void {
  claimSemanticWork(
    database,
    {
      conversationId: semantic.conversationId,
      acceptedRevision: semantic.acceptedRevision,
      sourceFingerprint: semantic.sourceFingerprint,
      claimedBy: semantic.producer,
      claimedAt,
      leaseExpiresAt,
    },
    claimObservedAt,
  );
}

function writeSemanticForTest(
  database: SqliteDatabasePort,
  semantic: SemanticWriteEnvelope,
  writeObservedAt = semantic.provenance.verifiedAt,
) {
  return writeSemanticRecord(
    database,
    semantic,
    writeObservedAt,
  );
}

function expectSemanticErrorCode(
  action: () => unknown,
  code: SemanticWorkError["code"],
): void {
  try {
    action();
    throw new Error(
      "expected semantic operation to fail with " + code,
    );
  } catch (error) {
    expect(error).toMatchObject({ code });
  }
}

describe("T012 revision-bound semantic work state", () => {
  it("exposes accepted revisions as missing semantic work without inventing R0-R4", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);
      expect(
        synchronizeMissingSemanticWorkSlots(
          db,
          "2026-10-04T00:01:00.000Z",
        ),
      ).toBe(1);

      const status = readSemanticWorkStatus(
        db,
        "conversation-1",
      );
      expect(status).toMatchObject({
        currentAcceptedRevision: 1,
        latestDerivedAcceptedRevision: null,
        semanticLagIncrements: 1,
        workState: "MISSING",
        queueState: "MISSING",
        currentSemantic: null,
      });
      expect(
        queryRows<{ count: number }>(
          db,
          "SELECT COUNT(*) AS count FROM semantic_records",
        )[0]?.count,
      ).toBe(0);
    } finally {
      db.close();
    }
  });

  it("claims and accepts an exact-fingerprint semantic write with durable provenance and readback", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);
      ensureSemanticWorkSlot(db, {
        conversationId: "conversation-1",
        acceptedRevision: 1,
        sourceFingerprint: "fingerprint-1",
        detectedAt: "2026-10-04T00:01:00.000Z",
        state: "PENDING",
      });
      claimSemanticWork(
        db,
        {
          conversationId: "conversation-1",
          acceptedRevision: 1,
          sourceFingerprint: "fingerprint-1",
          claimedBy: "authorized-test-harness",
          claimedAt: "2026-10-04T00:02:00.000Z",
          leaseExpiresAt: "2026-10-04T00:07:00.000Z",
        },
        "2026-10-04T00:02:00.000Z",
      );

      expect(
        readSemanticWorkStatus(db, "conversation-1"),
      ).toMatchObject({
        workState: "CLAIMED",
        claimedBy: "authorized-test-harness",
      });

      const stored = writeSemanticForTest(db, envelope());
      expect(stored).toMatchObject({
        acceptedRevision: 1,
        semanticRevision: 1,
        state: "CURRENT",
        sourceRawSha256: "raw-1",
        sourceFingerprint: "fingerprint-1",
        methodologyId: "methodology-r0-r4-v1",
      });

      const status = readSemanticWorkStatus(
        db,
        "conversation-1",
      );
      expect(status).toMatchObject({
        currentAcceptedRevision: 1,
        latestDerivedAcceptedRevision: 1,
        latestSemanticRevision: 1,
        semanticLagIncrements: 0,
        workState: "CURRENT",
        queueState: "CURRENT",
        failureCode: null,
        claimedBy: null,
      });
      expect(status.currentSemantic?.levels.R0).toBe(
        "Semantic Test",
      );
      expect(
        queryRows<{ count: number }>(
          db,
          `SELECT COUNT(*) AS count
           FROM semantic_provenance
           WHERE conversation_id = 'conversation-1'
             AND revision_no = 1
             AND semantic_revision = 1`,
        )[0]?.count,
      ).toBe(2);
    } finally {
      db.close();
    }
  });

  it("reclaims expired claims while requiring a matching unexpired claim for writes", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);

      expectSemanticErrorCode(
        () => writeSemanticForTest(db, envelope()),
        "CLAIM_REQUIRED",
      );

      claimSemanticWork(
        db,
        {
          conversationId: "conversation-1",
          acceptedRevision: 1,
          sourceFingerprint: "fingerprint-1",
          claimedBy: "other-producer",
          claimedAt: "2026-10-04T00:02:00.000Z",
          leaseExpiresAt: "2026-10-04T00:05:00.000Z",
        },
        "2026-10-04T00:02:00.000Z",
      );

      expectSemanticErrorCode(
        () => writeSemanticForTest(db, envelope()),
        "CLAIM_OWNER_MISMATCH",
      );

      expectSemanticErrorCode(
        () =>
          claimForEnvelope(
            db,
            envelope(),
            "2026-10-04T00:04:00.000Z",
            "2026-10-04T00:06:00.000Z",
          ),
        "INVALID_STATE",
      );

      claimForEnvelope(
        db,
        envelope(),
        "2026-10-04T00:05:00.000Z",
        "2026-10-04T00:07:00.000Z",
      );
      expect(
        readSemanticWorkStatus(db, "conversation-1"),
      ).toMatchObject({
        queueState: "CLAIMED",
        claimedBy: "authorized-test-harness",
        leaseExpiresAt: "2026-10-04T00:07:00.000Z",
      });

      const expiredWrite = envelope({
        provenance: {
          ...envelope().provenance,
          generatedAt: "2026-10-04T00:05:30.000Z",
          verifiedAt: "2026-10-04T00:07:00.000Z",
        },
      });
      expectSemanticErrorCode(
        () => writeSemanticForTest(db, expiredWrite),
        "CLAIM_EXPIRED",
      );

      const acceptedWrite = envelope({
        provenance: {
          ...envelope().provenance,
          generatedAt: "2026-10-04T00:08:00.000Z",
          verifiedAt: "2026-10-04T00:09:00.000Z",
        },
      });
      claimForEnvelope(
        db,
        acceptedWrite,
        "2026-10-04T00:07:00.000Z",
        "2026-10-04T00:10:00.000Z",
      );
      expect(
        writeSemanticForTest(db, acceptedWrite),
      ).toMatchObject({
        semanticRevision: 1,
        state: "CURRENT",
      });
    } finally {
      db.close();
    }
  });

  it("rejects stale source fingerprints before any semantic row is written", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);

      expect(() =>
        writeSemanticForTest(
          db,
          envelope({
            sourceFingerprint: "stale-fingerprint",
          }),
        ),
      ).toThrowError(SemanticWorkError);

      try {
        writeSemanticForTest(
          db,
          envelope({
            sourceFingerprint: "stale-fingerprint",
          }),
        );
      } catch (error) {
        expect(error).toMatchObject({
          code: "SOURCE_FINGERPRINT_MISMATCH",
        });
      }

      expect(
        queryRows<{ count: number }>(
          db,
          "SELECT COUNT(*) AS count FROM semantic_records",
        )[0]?.count,
      ).toBe(0);
    } finally {
      db.close();
    }
  });

  it("rejects deterministic-field mutation attempts in a semantic write envelope", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);
      const unsafe = {
        ...envelope(),
        rawSha256: "attacker-controlled",
      } as unknown as SemanticWriteEnvelope;

      expect(() =>
        writeSemanticForTest(db, unsafe),
      ).toThrowError(SemanticWorkError);

      try {
        writeSemanticForTest(db, unsafe);
      } catch (error) {
        expect(error).toMatchObject({
          code: "DETERMINISTIC_FIELD_MUTATION",
        });
      }

      expect(
        queryRows<{ raw_sha256: string }>(
          db,
          `SELECT raw_sha256
           FROM conversation_revisions
           WHERE conversation_id = 'conversation-1'
             AND revision_no = 1`,
        )[0]?.raw_sha256,
      ).toBe("raw-1");
    } finally {
      db.close();
    }
  });

  it("preserves older semantics as historical and exposes measurable lag until the newest revision is derived", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);
      const firstSemantic = envelope();
      claimForEnvelope(
        db,
        firstSemantic,
        "2026-10-04T00:02:00.000Z",
        "2026-10-04T00:07:00.000Z",
      );
      writeSemanticForTest(db, firstSemantic);
      acceptRevisionTwo(db);

      const lagging = readSemanticWorkStatus(
        db,
        "conversation-1",
      );
      expect(lagging).toMatchObject({
        currentAcceptedRevision: 2,
        latestDerivedAcceptedRevision: 1,
        semanticLagIncrements: 1,
        workState: "LAGGING",
        queueState: "PENDING",
        currentSemantic: null,
      });

      const historyBefore = listSemanticHistory(
        db,
        "conversation-1",
      );
      expect(historyBefore).toHaveLength(1);
      expect(historyBefore[0]).toMatchObject({
        acceptedRevision: 1,
        state: "STALE",
        sourceFingerprint: "fingerprint-1",
      });

      const secondSemantic = envelope({
        acceptedRevision: 2,
        sourceFingerprint: "fingerprint-2",
        provenance: {
          ...envelope().provenance,
          sourceId: "semantic-run-2",
          sourceRevision: "run-revision-2",
          generatedAt: "2026-10-04T00:13:00.000Z",
          verifiedAt: "2026-10-04T00:14:00.000Z",
        },
        levels: {
          R0: "Semantic Test Updated",
          R1: "Updated canonical semantic index",
          R2: "The accepted second revision has fresh semantics.",
          R3: "This paragraph describes accepted revision two.",
          R4: "A mental model for accepted revision two.",
        },
      });
      claimForEnvelope(
        db,
        secondSemantic,
        "2026-10-04T00:12:00.000Z",
        "2026-10-04T00:20:00.000Z",
      );
      writeSemanticForTest(
        db,
        secondSemantic,
      );

      expect(
        readSemanticWorkStatus(db, "conversation-1"),
      ).toMatchObject({
        currentAcceptedRevision: 2,
        latestDerivedAcceptedRevision: 2,
        semanticLagIncrements: 0,
        workState: "CURRENT",
        queueState: "CURRENT",
      });

      const history = listSemanticHistory(
        db,
        "conversation-1",
      );
      expect(history).toHaveLength(2);
      expect(history.map((row) => row.state)).toEqual([
        "STALE",
        "CURRENT",
      ]);
      expect(history.map((row) => row.acceptedRevision)).toEqual([
        1, 2,
      ]);
    } finally {
      db.close();
    }
  });

  it("retains failed and blocked semantic work state without invalidating accepted archive state", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);

      markSemanticWorkFailure(db, {
        conversationId: "conversation-1",
        acceptedRevision: 1,
        sourceFingerprint: "fingerprint-1",
        state: "FAILED",
        occurredAt: "2026-10-04T00:05:00.000Z",
        failureCode: "MODEL_FAILURE",
        reason: "semantic producer failed",
      });
      expect(
        readSemanticWorkStatus(db, "conversation-1"),
      ).toMatchObject({
        workState: "FAILED",
        queueState: "FAILED",
        failureCode: "MODEL_FAILURE",
      });
      expect(
        queryRows<{ status: string }>(
          db,
          `SELECT status
           FROM conversations
           WHERE conversation_id = 'conversation-1'`,
        )[0]?.status,
      ).toBe("ACCEPTED");

      markSemanticWorkFailure(db, {
        conversationId: "conversation-1",
        acceptedRevision: 1,
        sourceFingerprint: "fingerprint-1",
        state: "BLOCKED",
        occurredAt: "2026-10-04T00:06:00.000Z",
        failureCode: "METHODOLOGY_UNAVAILABLE",
        reason: "required methodology is unavailable",
      });
      expect(
        readSemanticWorkStatus(db, "conversation-1"),
      ).toMatchObject({
        workState: "BLOCKED",
        queueState: "BLOCKED",
        failureCode: "METHODOLOGY_UNAVAILABLE",
      });
    } finally {
      db.close();
    }
  });

  it("creates a new semantic revision while retaining the earlier semantic derivation for the same accepted revision", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);
      const firstSemantic = envelope();
      claimForEnvelope(
        db,
        firstSemantic,
        "2026-10-04T00:02:00.000Z",
        "2026-10-04T00:04:30.000Z",
      );
      writeSemanticForTest(db, firstSemantic);

      const revisedSemantic = envelope({
        provenance: {
          ...envelope().provenance,
          sourceId: "semantic-run-1b",
          generatedAt: "2026-10-04T00:05:00.000Z",
          verifiedAt: "2026-10-04T00:06:00.000Z",
        },
        levels: {
          ...envelope().levels,
          R3: "A revised verified semantic paragraph.",
        },
      });
      claimForEnvelope(
        db,
        revisedSemantic,
        "2026-10-04T00:04:30.000Z",
        "2026-10-04T00:07:00.000Z",
      );
      expect(
        readSemanticWorkStatus(db, "conversation-1"),
      ).toMatchObject({
        workState: "CLAIMED",
        queueState: "CLAIMED",
        claimedBy: "authorized-test-harness",
        currentSemantic: {
          acceptedRevision: 1,
          semanticRevision: 1,
          state: "CURRENT",
        },
      });
      writeSemanticForTest(
        db,
        revisedSemantic,
      );

      const history = listSemanticHistory(
        db,
        "conversation-1",
      );
      expect(history).toHaveLength(2);
      expect(history.map((row) => row.semanticRevision)).toEqual([
        1, 2,
      ]);
      expect(history.map((row) => row.state)).toEqual([
        "STALE",
        "CURRENT",
      ]);
    } finally {
      db.close();
    }
  });
});

describe("R8 semantic slot fingerprint binding (mutation gap)", () => {
  it("a slot with the bound fingerprint is accepted; a different fingerprint is SOURCE_FINGERPRINT_MISMATCH", async () => {
    const db = await database();
    try {
      seedRevisionOne(db);
      const ok = ensureSemanticWorkSlot(db, { conversationId: "conversation-1", acceptedRevision: 1, sourceFingerprint: "fingerprint-1", detectedAt: "2026-10-04T00:01:00.000Z" });
      expect(ok).toBe("MISSING");
      let code = "none";
      try {
        ensureSemanticWorkSlot(db, { conversationId: "conversation-1", acceptedRevision: 1, sourceFingerprint: "fingerprint-other", detectedAt: "2026-10-04T00:02:00.000Z" });
      } catch (e) { code = (e as SemanticWorkError).code; }
      expect(code).toBe("SOURCE_FINGERPRINT_MISMATCH");
    } finally {
      db.close();
    }
  });
});
