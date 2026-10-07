import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  normalizeProviderExposedConversation,
} from "../../src/domain/normalized-content.js";
import {
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  createCanonicalIngestionCandidate,
  type CanonicalIngestionCandidate,
} from "../../src/ingest/canonical-candidate.js";
import {
  createOfficialExportFileMapSource,
  ingestOfficialOpenAiExport,
} from "../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
  assessRecoverySource,
  assessStructuredSource,
  assertRecoveryEligibleForOrdinaryAcceptance,
  persistSourceTrustAssessment,
  readPersistedSourceTrustAssessment,
  recoveryAdmission,
  SourceTrustError,
} from "../../src/ingest/source-trust.js";

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const db = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(db, {
    archiveUuid: "source-trust-test",
    now: "2026-10-04T00:00:00.000Z",
  });
  return db;
}

function candidate(
  id = "conversation-recovery",
): CanonicalIngestionCandidate {
  const normalized = normalizeProviderExposedConversation({
    conversationId: id,
    messages: [
      {
        messageId: id + "-user",
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: "Recovered user content",
          },
        ],
      },
      {
        messageId: id + "-assistant",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text: "Recovered assistant content",
          },
        ],
      },
    ],
  });

  return createCanonicalIngestionCandidate({
    conversationId: id,
    displayTitle: "Recovered Conversation",
    rawSource: {
      id,
      source: "synthetic-recovery",
    },
    normalized,
    producerType: "manual-recovery-fixture",
    producerId: "manual-recovery-test",
    sourceRef: "manual://fixture/" + id,
  });
}

function exportConversation(input: {
  readonly id: string;
  readonly contentPart: unknown;
}) {
  const userNode = input.id + "-user";
  return {
    id: input.id,
    conversation_id: input.id,
    title: "Official Export",
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: userNode,
    mapping: {
      root: {
        id: "root",
        message: null,
        parent: null,
        children: [userNode],
      },
      [userNode]: {
        id: userNode,
        message: {
          id: "msg-" + userNode,
          author: {
            role: "user",
            metadata: {},
          },
          content: {
            content_type: "multimodal_text",
            parts: [input.contentPart],
          },
          create_time: 1_700_000_000,
        },
        parent: "root",
        children: [],
      },
    },
  };
}

describe("T017 source trust classification", () => {
  it("classifies a fully accounted official export as structured-complete without confusing source completeness with accepted state", async () => {
    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([
        exportConversation({
          id: "conversation-complete",
          contentPart: "complete text",
        }),
      ]),
    });

    const result = await ingestOfficialOpenAiExport(source);
    const beforeIndependentVerification =
      assessOfficialExportIngestion(result);

    expect(beforeIndependentVerification).toMatchObject({
      trustClass: "structured-complete",
      completenessState: "COMPLETE",
      authorityClass: "structured-source",
      sourceCompleteClaimAllowed: true,
      canonicalCandidatesValid: true,
      independentVerificationPassed: false,
      verifiedCompleteClaimAllowed: false,
      eligibleForOrdinaryAcceptance: false,
      requiresCanonicalAcceptancePath: true,
    });

    const verified = assessOfficialExportIngestion(result, {
      passed: true,
      evidenceIds: ["verify-official-1"],
    });
    expect(verified).toMatchObject({
      trustClass: "structured-complete",
      completenessState: "COMPLETE",
      verifiedCompleteClaimAllowed: true,
      eligibleForOrdinaryAcceptance: true,
    });

    await source.close();
  });

  it("treats provider-visible reasoning summaries as supported structured material without normalizing private thought content", async () => {
    const conversationId =
      "conversation-provider-reasoning";
    const userNode = conversationId + "-user";
    const thoughtsNode =
      conversationId + "-thoughts";
    const recapNode =
      conversationId + "-recap";
    const assistantNode =
      conversationId + "-assistant";
    const source =
      createOfficialExportFileMapSource({
        "conversations.json": JSON.stringify([
          {
            id: conversationId,
            conversation_id:
              conversationId,
            title:
              "Provider reasoning summary",
            current_node:
              assistantNode,
            mapping: {
              root: {
                id: "root",
                message: null,
                parent: null,
                children: [userNode],
              },
              [userNode]: {
                id: userNode,
                parent: "root",
                children: [thoughtsNode],
                message: {
                  id: "msg-" + userNode,
                  author: {
                    role: "user",
                  },
                  content: {
                    content_type: "text",
                    parts: ["hello"],
                  },
                },
              },
              [thoughtsNode]: {
                id: thoughtsNode,
                parent: userNode,
                children: [recapNode],
                message: {
                  id:
                    "msg-" + thoughtsNode,
                  author: {
                    role: "assistant",
                  },
                  content: {
                    content_type: "thoughts",
                    thoughts: [
                      {
                        summary:
                          "Provider-visible summary",
                        content:
                          "PRIVATE-DETAIL-SHOULD-NOT-NORMALIZE",
                      },
                    ],
                  },
                },
              },
              [recapNode]: {
                id: recapNode,
                parent: thoughtsNode,
                children: [assistantNode],
                message: {
                  id:
                    "msg-" + recapNode,
                  author: {
                    role: "assistant",
                  },
                  content: {
                    content_type:
                      "reasoning_recap",
                    content:
                      "Provider-visible recap",
                  },
                },
              },
              [assistantNode]: {
                id: assistantNode,
                parent: recapNode,
                children: [],
                message: {
                  id:
                    "msg-" + assistantNode,
                  author: {
                    role: "assistant",
                  },
                  content: {
                    content_type: "text",
                    parts: ["answer"],
                  },
                },
              },
            },
          },
        ]),
      });

    const result =
      await ingestOfficialOpenAiExport(
        source,
      );
    const assessment =
      assessOfficialExportIngestion(
        result,
        {
          passed: true,
          evidenceIds: [
            "verify-provider-reasoning",
          ],
        },
      );

    expect(assessment).toMatchObject({
      trustClass:
        "structured-complete",
      completenessState:
        "COMPLETE",
      sourceCompleteClaimAllowed:
        true,
      verifiedCompleteClaimAllowed:
        true,
    });
    const normalized =
      result.candidates[0]
        ?.normalized;
    expect(
      normalized?.messages.flatMap(
        (message) =>
          message.content
            .filter(
              (block) =>
                block.kind ===
                "reasoning-summary",
            )
            .map((block) =>
              block.kind ===
              "reasoning-summary"
                ? block.summary
                : "",
            ),
      ),
    ).toEqual([
      "Provider-visible summary",
      "Provider-visible recap",
    ]);
    expect(
      JSON.stringify(normalized),
    ).not.toContain(
      "PRIVATE-DETAIL-SHOULD-NOT-NORMALIZE",
    );

    await source.close();
  });

  it("downgrades structured input to partial when required assets are unresolved even after independent verification", async () => {
    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([
        exportConversation({
          id: "conversation-missing-asset",
          contentPart: {
            content_type: "image_asset_pointer",
            asset_pointer: "file-service://file-missing",
            filename: "missing.png",
            mime_type: "image/png",
          },
        }),
      ]),
    });

    const result = await ingestOfficialOpenAiExport(source);
    const assessment = assessOfficialExportIngestion(
      result,
      {
        passed: true,
        evidenceIds: ["verify-partial-1"],
      },
    );

    expect(assessment).toMatchObject({
      trustClass: "structured-partial",
      completenessState: "PARTIAL",
      sourceCompleteClaimAllowed: false,
      canonicalCandidatesValid: true,
      independentVerificationPassed: true,
      verifiedCompleteClaimAllowed: false,
      eligibleForOrdinaryAcceptance: true,
    });
    expect(
      assessment.diagnostics.map(
        (diagnostic) => diagnostic.code,
      ),
    ).toContain("REQUIRED_REFERENCE_UNACCOUNTED");

    await source.close();
  });

  it("treats preserved unsupported provider material as structured-partial rather than silently complete", async () => {
    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([
        exportConversation({
          id: "conversation-future",
          contentPart: {
            content_type: "future_provider_part_v9",
            opaque: {
              preserved: true,
            },
          },
        }),
      ]),
    });

    const result = await ingestOfficialOpenAiExport(source);
    const assessment = assessOfficialExportIngestion(result, {
      passed: true,
      evidenceIds: ["verify-future-1"],
    });

    expect(assessment).toMatchObject({
      trustClass: "structured-partial",
      completenessState: "PARTIAL",
      sourceCompleteClaimAllowed: false,
      verifiedCompleteClaimAllowed: false,
    });
    expect(
      assessment.diagnostics.map(
        (diagnostic) => diagnostic.code,
      ),
    ).toContain("UNSUPPORTED_MATERIAL_PRESERVED");

    await source.close();
  });

  it("classifies unproven structured parsing as unknown rather than guessing completeness", () => {
    const assessment = assessStructuredSource({
      parserTerminationProven: false,
      mappingComplete: false,
      requiredReferencesAccountedFor: false,
      unsupportedMaterialPresent: true,
      candidates: [candidate("conversation-unproven")],
      independentVerification: {
        passed: true,
        evidenceIds: ["verify-unproven-1"],
      },
    });

    expect(assessment).toMatchObject({
      trustClass: "unknown",
      completenessState: "UNKNOWN",
      authorityClass: "unknown-input",
      sourceCompleteClaimAllowed: false,
      verifiedCompleteClaimAllowed: false,
      eligibleForOrdinaryAcceptance: false,
    });
  });
});

describe("T017 manual/DOM recovery admission", () => {
  it("does not let manual recovery become authority merely because a canonical candidate exists", () => {
    const assessment = assessRecoverySource({
      trustClass: "manual-recovery",
      candidates: [candidate()],
    });

    expect(assessment).toMatchObject({
      trustClass: "manual-recovery",
      completenessState: "PARTIAL",
      authorityClass: "recovery-input",
      canonicalCandidatesValid: true,
      independentVerificationPassed: false,
      sourceCompleteClaimAllowed: false,
      verifiedCompleteClaimAllowed: false,
      eligibleForOrdinaryAcceptance: false,
    });

    expect(recoveryAdmission(assessment)).toMatchObject({
      eligible: false,
      nextAuthority: "REJECT_OR_REMEDIATE",
      rejectionReasons: [
        "INDEPENDENT_VERIFICATION_REQUIRED",
        "VERIFICATION_EVIDENCE_REQUIRED",
      ],
    });

    expect(() =>
      assertRecoveryEligibleForOrdinaryAcceptance(
        assessment,
      ),
    ).toThrowError(SourceTrustError);
  });

  it("allows independently verified manual recovery to enter the ordinary T018 path while remaining visibly partial", () => {
    const assessment = assessRecoverySource({
      trustClass: "manual-recovery",
      candidates: [candidate("conversation-manual")],
      independentVerification: {
        passed: true,
        evidenceIds: [
          "verify-manual-2",
          "verify-manual-1",
          "verify-manual-1",
        ],
      },
    });

    expect(assessment).toMatchObject({
      trustClass: "manual-recovery",
      completenessState: "PARTIAL",
      sourceCompleteClaimAllowed: false,
      verifiedCompleteClaimAllowed: false,
      eligibleForOrdinaryAcceptance: true,
      evidenceIds: [
        "verify-manual-1",
        "verify-manual-2",
      ],
    });

    expect(
      assertRecoveryEligibleForOrdinaryAcceptance(
        assessment,
      ),
    ).toEqual({
      eligible: true,
      sourceClass: "manual-recovery",
      completenessState: "PARTIAL",
      evidenceIds: [
        "verify-manual-1",
        "verify-manual-2",
      ],
      rejectionReasons: [],
      nextAuthority:
        "T018_DETERMINISTIC_ACCEPTANCE",
    });
  });

  it("uses the same canonical validation requirement for DOM fallback and rejects tampered normalized evidence", () => {
    const good = candidate("conversation-dom");
    const tampered = {
      ...good,
      normalizedSha256:
        "0".repeat(64),
    } as CanonicalIngestionCandidate;

    const assessment = assessRecoverySource({
      trustClass: "dom-fallback",
      candidates: [tampered],
      independentVerification: {
        passed: true,
        evidenceIds: ["verify-dom-1"],
      },
    });

    expect(assessment).toMatchObject({
      trustClass: "dom-fallback",
      completenessState: "PARTIAL",
      canonicalCandidatesValid: false,
      independentVerificationPassed: true,
      eligibleForOrdinaryAcceptance: false,
      verifiedCompleteClaimAllowed: false,
    });
    expect(recoveryAdmission(assessment)).toMatchObject({
      eligible: false,
      rejectionReasons: [
        "CANONICAL_CANDIDATE_INVALID",
      ],
      nextAuthority: "REJECT_OR_REMEDIATE",
    });
  });

  it("never treats unknown source input as recovery authority even when its candidate and verifier pass", () => {
    const assessment = assessRecoverySource({
      trustClass: "unknown",
      candidates: [candidate("conversation-unknown")],
      independentVerification: {
        passed: true,
        evidenceIds: ["verify-unknown-1"],
      },
    });

    expect(assessment).toMatchObject({
      trustClass: "unknown",
      completenessState: "UNKNOWN",
      authorityClass: "unknown-input",
      eligibleForOrdinaryAcceptance: false,
      verifiedCompleteClaimAllowed: false,
    });
    expect(recoveryAdmission(assessment)).toMatchObject({
      eligible: false,
      rejectionReasons: [
        "SOURCE_IS_NOT_RECOVERY_INPUT",
      ],
    });
  });
});

describe("T017 source trust persistence", () => {
  it("persists trust/completeness and evidence in ingest_sources without creating accepted conversation state", async () => {
    const db = await database();
    try {
      const assessment = assessRecoverySource({
        trustClass: "manual-recovery",
        candidates: [candidate("conversation-persist")],
        independentVerification: {
          passed: true,
          evidenceIds: ["verify-persist-1"],
        },
      });

      persistSourceTrustAssessment(db, {
        ingestId: "ingest-manual-1",
        sourceType: "manual-recovery",
        sourceRef: "manual://capture/1",
        sourceSha256:
          "a".repeat(64),
        assessment,
        createdAt: "2026-10-04T01:00:00.000Z",
        metadata: {
          operatorVisibleLabel:
            "Manual recovery",
        },
      });

      expect(
        readPersistedSourceTrustAssessment(
          db,
          "ingest-manual-1",
        ),
      ).toMatchObject({
        ingestId: "ingest-manual-1",
        sourceType: "manual-recovery",
        sourceRef: "manual://capture/1",
        trustClass: "manual-recovery",
        completenessState: "PARTIAL",
        sourceSha256:
          "a".repeat(64),
        createdAt: "2026-10-04T01:00:00.000Z",
        metadata: {
          authorityClass: "recovery-input",
          sourceCompleteClaimAllowed: false,
          canonicalCandidatesValid: true,
          independentVerificationPassed: true,
          verifiedCompleteClaimAllowed: false,
          eligibleForOrdinaryAcceptance: true,
          requiresCanonicalAcceptancePath: true,
        },
      });

      expect(
        queryRows<{ count: number }>(
          db,
          "SELECT COUNT(*) AS count FROM conversations",
        )[0]?.count,
      ).toBe(0);
      expect(
        queryRows<{
          trust_class: string;
          completeness_state: string;
        }>(
          db,
          `SELECT trust_class, completeness_state
           FROM ingest_sources
           WHERE ingest_id = 'ingest-manual-1'`,
        ),
      ).toEqual([
        {
          trust_class: "manual-recovery",
          completeness_state: "PARTIAL",
        },
      ]);
    } finally {
      db.close();
    }
  });
});
