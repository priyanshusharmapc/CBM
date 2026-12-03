import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  assertArchiveIndexValid,
  initializeArchiveIndex,
  queryRows,
} from "../../src/index/archive-index.js";
import { readArchiveHierarchy } from "../../src/index/projections.js";
import { readSemanticWorkStatus } from "../../src/index/semantic-work.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  IndependentHarnessError,
  bootstrapIndependentHarness,
  createIndependentHarnessRoundTrip,
  independentPlanGeneralConversationPath,
  independentResolveCollision,
} from "../helpers/independent-external-harness.js";

describe("T013 independent external-harness interoperability", () => {
  it("bootstraps from archive-root artifacts and discovers the complete producer-neutral operation surface", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const bootstrap = bootstrapIndependentHarness(artifacts);

    expect(bootstrap.protocol.languageNeutral).toBe(true);
    expect(
      bootstrap.protocol.producerNeutrality
        .browserAndHarnessEqualParticipants,
    ).toBe(true);
    expect(
      bootstrap.protocol.producerNeutrality
        .acceptedAuthorityDependsOnProducerIdentity,
    ).toBe(false);
    expect(
      bootstrap.protocol.producerNeutrality
        .specialForeignRecordNamespaceRequired,
    ).toBe(false);
    expect(
      bootstrap.protocol.producerNeutrality
        .browserSpecialImportRequired,
    ).toBe(false);

    expect(
      bootstrap.protocol.operations.map((operation) => operation.id),
    ).toEqual([
      "validate-archive",
      "render-deterministic",
      "plan-path",
      "resolve-collision",
      "update-index",
      "update-integrity",
      "write-semantic",
      "verify-output",
    ]);

    const semantic = bootstrap.protocol.operations.find(
      (operation) => operation.id === "write-semantic",
    );
    expect(semantic).toMatchObject({
      owner: "semantic",
      mayMutateDeterministicState: false,
      mayMutateSemanticState: true,
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
    });

    const validate = bootstrap.protocol.operations.find(
      (operation) => operation.id === "validate-archive",
    );
    expect(validate).toMatchObject({
      owner: "read-only",
      mayMutateDeterministicState: false,
      mayMutateSemanticState: false,
      requiresWriterLease: false,
    });
  });

  it("independently applies contract path sanitation and non-overwriting collision allocation", () => {
    const bootstrap = bootstrapIndependentHarness(
      buildArchiveSystemArtifacts(),
    );

    const path = independentPlanGeneralConversationPath(
      bootstrap.contract,
      '  Harness:<Roundtrip>*  "One"?  ',
    );
    expect(path).toBe("General/Harness Roundtrip One");

    expect(
      independentResolveCollision(path, [
        path,
        path + " (Version 1)",
        path + " (Version 3)",
      ]),
    ).toBe(path + " (Version 2)");

    expect(
      independentPlanGeneralConversationPath(
        bootstrap.contract,
        "CON.txt",
      ),
    ).toBe("General/_CON.txt");
  });

  it("refuses mutation when a fresh harness sees an unsupported protocol version", () => {
    const artifacts = buildArchiveSystemArtifacts().map(
      (artifact) => {
        if (
          artifact.path !==
          "Archive System/external-harness-protocol.json"
        ) {
          return artifact;
        }
        const parsed = JSON.parse(artifact.content) as Record<
          string,
          unknown
        >;
        parsed.protocolVersion = "99.0.0";
        return {
          ...artifact,
          content: JSON.stringify(parsed) + "\n",
        };
      },
    );

    expect(() =>
      bootstrapIndependentHarness(artifacts),
    ).toThrowError(IndependentHarnessError);

    try {
      bootstrapIndependentHarness(artifacts);
    } catch (error) {
      expect(error).toMatchObject({
        code: "UNSUPPORTED_VERSION",
      });
    }
  });

  it("accepts an independently written ordinary SQLite round trip without a foreign-record recognition path", async () => {
    const artifacts = buildArchiveSystemArtifacts();
    const roundTrip =
      await createIndependentHarnessRoundTrip(artifacts);

    expect(roundTrip.requestedPath).toBe(
      "General/Harness Roundtrip",
    );
    expect(roundTrip.collisionPath).toBe(
      "General/Harness Roundtrip (Version 2)",
    );

    const sqlite =
      (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
    const database = openTransientSqliteDatabase(
      sqlite,
      roundTrip.sqliteBytes,
    );

    try {
      const state = initializeArchiveIndex(database, {
        archiveUuid: "external-harness-archive",
        now: "2026-10-04T00:30:00.000Z",
      });
      expect(state.currentIndexGeneration).toBe(1);
      expect(state.lastCommitId).toBe("harness-commit-1");

      expect(assertArchiveIndexValid(database).valid).toBe(true);

      const hierarchy = readArchiveHierarchy(database);
      const conversation = hierarchy.find(
        (row) =>
          row.node_key ===
          "conversation:" + roundTrip.conversationId,
      );
      expect(conversation).toMatchObject({
        node_type: "conversation",
        canonical_id: roundTrip.conversationId,
        canonical_relpath: roundTrip.conversationPath,
      });

      const semantic = readSemanticWorkStatus(
        database,
        roundTrip.conversationId,
      );
      expect(semantic).toMatchObject({
        currentAcceptedRevision: 1,
        latestDerivedAcceptedRevision: 1,
        latestSemanticRevision: 1,
        semanticLagIncrements: 0,
        workState: "CURRENT",
        queueState: "CURRENT",
        currentSourceFingerprint:
          roundTrip.sourceFingerprint,
        currentRawSha256: roundTrip.rawSha256,
      });
      expect(semantic.currentSemantic).toMatchObject({
        acceptedRevision: 1,
        semanticRevision: 1,
        state: "CURRENT",
        sourceRawSha256: roundTrip.rawSha256,
        sourceFingerprint: roundTrip.sourceFingerprint,
        methodologyId: "methodology-harness-1",
        modelId: "independent-test-model",
      });

      expect(
        queryRows<{ count: number }>(
          database,
          `SELECT COUNT(*) AS count
           FROM conversation_outputs
           WHERE conversation_id = ?1
             AND revision_no = 1
             AND verifier_state = 'VERIFIED'`,
          [roundTrip.conversationId],
        )[0]?.count,
      ).toBe(4); // Output Set v2: the four non-Raw current outputs (Raw is the revision's own row)

      expect(
        queryRows<{
          state: string;
          candidate_raw_sha256: string;
        }>(
          database,
          `SELECT state, candidate_raw_sha256
           FROM transactions
           WHERE commit_id = 'harness-commit-1'`,
        ),
      ).toEqual([
        {
          state: "COMMITTED",
          candidate_raw_sha256: roundTrip.rawSha256,
        },
      ]);

      expect(
        queryRows<{
          source_id: string;
          details_json: string;
        }>(
          database,
          `SELECT source_id, details_json
           FROM semantic_provenance
           WHERE conversation_id = ?1
             AND revision_no = 1
             AND semantic_revision = 1`,
          [roundTrip.conversationId],
        ),
      ).toEqual([
        {
          source_id: roundTrip.semanticProducer,
          details_json:
            '{"independentImplementation":true,"productionWriterImports":false}',
        },
      ]);

      const specialForeignTables = queryRows<{ name: string }>(
        database,
        `SELECT name
         FROM sqlite_master
         WHERE type = 'table'
           AND (
             lower(name) LIKE '%foreign%'
             OR lower(name) LIKE '%harness_import%'
           )`,
      );
      expect(specialForeignTables).toEqual([]);
    } finally {
      database.close();
    }
  });
});
