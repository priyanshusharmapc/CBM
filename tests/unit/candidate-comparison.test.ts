import { describe, expect, it } from "vitest";

import {
  normalizeProviderExposedConversation,
  type NormalizedJsonValue,
  type ProviderExposedContentBlock,
  type ProviderExposedNonMessageObjectInput,
} from "../../src/domain/normalized-content.js";
import {
  compareCanonicalCandidates,
  remoteDisappearanceDecision,
  type AcceptedSourceComparisonState,
} from "../../src/ingest/candidate-comparison.js";
import {
  createCanonicalIngestionCandidate,
  serializeCanonicalJson,
  type CanonicalIngestionAssetReference,
  type CanonicalIngestionCandidate,
} from "../../src/ingest/canonical-candidate.js";
import {
  assessStructuredSource,
  type SourceTrustAssessment,
} from "../../src/ingest/source-trust.js";

interface TestMessage {
  readonly id: string;
  readonly role: string;
  readonly content: readonly ProviderExposedContentBlock[];
}

function makeCandidate(input: {
  readonly conversationId?: string;
  readonly title?: string;
  readonly messages: readonly TestMessage[];
  readonly assets?: readonly CanonicalIngestionAssetReference[];
  readonly sourceExtras?: Readonly<
    Record<string, NormalizedJsonValue>
  > | null;
  readonly nonMessageObjects?:
    readonly ProviderExposedNonMessageObjectInput[];
  readonly rawMarker?: string;
}): CanonicalIngestionCandidate {
  const conversationId =
    input.conversationId ?? "conversation-1";
  const normalized = normalizeProviderExposedConversation({
    conversationId,
    messages: input.messages.map((message) => ({
      messageId: message.id,
      sourceRole: message.role,
      content: message.content,
    })),
    ...(input.nonMessageObjects === undefined
      ? {}
      : {
          nonMessageObjects:
            input.nonMessageObjects,
        }),
    ...(input.sourceExtras === undefined
      ? {}
      : { sourceExtras: input.sourceExtras }),
  });

  const rawSource = JSON.parse(
    JSON.stringify({
      conversation_id: conversationId,
      title: input.title ?? "Comparison Fixture",
      raw_marker: input.rawMarker ?? "baseline",
      messages: input.messages.map((message) => ({
        id: message.id,
        role: message.role,
        content: message.content,
      })),
    }),
  ) as NormalizedJsonValue;

  return createCanonicalIngestionCandidate({
    conversationId,
    displayTitle: input.title ?? "Comparison Fixture",
    rawSource,
    normalized,
    producerType: "synthetic-test",
    producerId: "t018",
    sourceRef: "fixture://" + conversationId,
    ...(input.assets === undefined
      ? {}
      : { assetReferences: input.assets }),
  });
}

function completeSource(
  candidate: CanonicalIngestionCandidate,
  evidenceId = "verify-complete",
): SourceTrustAssessment {
  return assessStructuredSource({
    parserTerminationProven: true,
    mappingComplete: true,
    requiredReferencesAccountedFor: true,
    unsupportedMaterialPresent: false,
    candidates: [candidate],
    independentVerification: {
      passed: true,
      evidenceIds: [evidenceId],
    },
  });
}

function partialSource(
  candidate: CanonicalIngestionCandidate,
): SourceTrustAssessment {
  return assessStructuredSource({
    parserTerminationProven: true,
    mappingComplete: false,
    requiredReferencesAccountedFor: true,
    unsupportedMaterialPresent: false,
    candidates: [candidate],
    independentVerification: {
      passed: true,
      evidenceIds: ["verify-partial"],
    },
  });
}

function unknownSource(
  candidate: CanonicalIngestionCandidate,
): SourceTrustAssessment {
  return assessStructuredSource({
    parserTerminationProven: false,
    mappingComplete: false,
    requiredReferencesAccountedFor: false,
    unsupportedMaterialPresent: true,
    candidates: [candidate],
    independentVerification: {
      passed: true,
      evidenceIds: ["verify-unknown"],
    },
  });
}

const acceptedComplete: AcceptedSourceComparisonState =
  Object.freeze({
    trustClass: "structured-complete",
    completenessState: "COMPLETE",
  });

const acceptedPartial: AcceptedSourceComparisonState =
  Object.freeze({
    trustClass: "structured-partial",
    completenessState: "PARTIAL",
  });

const baseMessages: readonly TestMessage[] = [
  {
    id: "u1",
    role: "user",
    content: [
      {
        type: "text",
        text: "first prompt",
      },
    ],
  },
  {
    id: "a1",
    role: "assistant",
    content: [
      {
        type: "text",
        text: "first answer",
      },
    ],
  },
];

describe("T018 deterministic candidate comparison", () => {
  it("uses locale-neutral code-unit ordering for canonical Raw JSON keys", () => {
    expect(
      serializeCanonicalJson({
        "ä": 1,
        z: 2,
      } as NormalizedJsonValue),
    ).toBe('{"z":2,"ä":1}');
  });

  it("classifies exact deterministic identity/hash/fingerprint equivalence as identical and skips without a revision", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      messages: baseMessages,
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
      discovery: {
        acceptedObservedAt:
          "2026-10-04T10:00:00.000Z",
        candidateObservedAt:
          "2026-10-03T10:00:00.000Z",
        cursorOrTimestampHint:
          "older-looking-but-deterministically-identical",
        paginationComplete: false,
      },
    });

    expect(comparison).toMatchObject({
      classification: "identical",
      disposition: "SKIP_IDENTICAL",
      safeForReplacement: false,
      createsAcceptedRevision: false,
      ledgerKind: null,
      acceptedStatePreservedOnReject: true,
      remoteDeletionAllowed: false,
      evidence: {
        timestampOrCursorHintPresent: true,
        timestampOrCursorHintUsedAsSafetyProof: false,
        deterministicEvidenceOnly: true,
        llmJudgmentUsed: false,
      },
    });
  });

  it("treats transport-only asset source-path resolution as identical when Raw and logical asset evidence are unchanged", () => {
    const unresolved: CanonicalIngestionAssetReference = {
      sourcePointer: "file-service://asset-1",
      providerId: "asset-1",
      sourceEntryPath: null,
      displayName: "note.txt",
      mimeType: "text/plain",
    };
    const resolved: CanonicalIngestionAssetReference = {
      ...unresolved,
      sourceEntryPath: "files/asset-1.txt",
    };
    const accepted = makeCandidate({
      messages: baseMessages,
      assets: [unresolved],
    });
    const candidate = makeCandidate({
      messages: baseMessages,
      assets: [resolved],
    });

    expect(accepted.rawSha256).toBe(
      candidate.rawSha256,
    );
    expect(accepted.normalizedSha256).toBe(
      candidate.normalizedSha256,
    );

    const comparison =
      compareCanonicalCandidates({
        accepted,
        acceptedSource:
          acceptedComplete,
        candidate,
        candidateSource:
          completeSource(candidate),
        discovery: {
          inventoryComplete: true,
          paginationComplete: true,
          detailTerminationProven:
            true,
        },
      });

    expect(comparison).toMatchObject({
      classification: "identical",
      disposition:
        "SKIP_IDENTICAL",
      safeForReplacement: false,
      createsAcceptedRevision:
        false,
      ledgerKind: null,
      evidence: {
        acceptedRawSha256:
          candidate.rawSha256,
        candidateRawSha256:
          candidate.rawSha256,
        addedAssetKeys: [],
        missingAcceptedAssetKeys:
          [],
        conflictingAssetKeys:
          [],
      },
    });
  });

  it("classifies a strict message-preserving continuation as an accepted increment candidate", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      messages: [
        ...baseMessages,
        {
          id: "u2",
          role: "user",
          content: [
            {
              type: "text",
              text: "later prompt",
            },
          ],
        },
        {
          id: "a2",
          role: "assistant",
          content: [
            {
              type: "text",
              text: "later answer",
            },
          ],
        },
      ],
      rawMarker: "continuation",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
      discovery: {
        inventoryComplete: true,
        paginationComplete: true,
        detailTerminationProven: true,
      },
    });

    expect(comparison).toMatchObject({
      classification: "strict-continuation",
      disposition: "PROCEED_INCREMENT",
      safeForReplacement: true,
      createsAcceptedRevision: true,
      ledgerKind: "increment",
    });
    expect(
      comparison.evidence.addedMessageIds,
    ).toEqual(["u2", "a2"]);
  });

  it("classifies monotonic metadata/content enrichment with no accepted loss as safe enrichment", () => {
    const accepted = makeCandidate({
      messages: [
        {
          id: "u1",
          role: "user",
          content: [
            {
              type: "text",
              text: "prompt",
            },
          ],
        },
      ],
      sourceExtras: {
        source: "baseline",
      },
    });
    const candidate = makeCandidate({
      messages: [
        {
          id: "u1",
          role: "user",
          content: [
            {
              type: "text",
              text: "prompt",
            },
            {
              type: "artifact",
              artifactKind: "text-doc",
              sourceType: "provider_textdoc",
              sourceId: "doc-1",
              title: "Added document",
              rawPayload: {
                text: "enrichment",
              },
            },
          ],
        },
      ],
      sourceExtras: {
        source: "baseline",
        richerMetadata: true,
      },
      rawMarker: "enriched",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "safe-enrichment",
      disposition: "PROCEED_INCREMENT",
      safeForReplacement: true,
      ledgerKind: "increment",
      evidence: {
        fullAcceptedNormalizedEvidencePreserved: true,
        sourceQualityDowngrade: false,
      },
    });
  });

  it("permits bounded volatile conversation metadata changes during safe title and Project enrichment", () => {
    const messages = [
      {
        id: "u1",
        role: "user",
        content: [
          {
            type: "text" as const,
            text: "prompt",
          },
        ],
      },
    ];
    const accepted = makeCandidate({
      title: "Original title",
      messages,
      sourceExtras: {
        sourceFormat: "openai-official-export",
        sourcePath: "conversations.json",
        shardPath: "conversations.json",
        currentNodeId: "u1",
        createTime: 10,
        updateTime: 20,
        mappingNodeCount: 1,
        topLevelExtras: {
          project_id: "project-1",
          project_name: "Project One",
          is_archived: false,
          is_starred: false,
          stable_provider_fact: "preserve-me",
        },
      },
    });
    const candidate = makeCandidate({
      title: "Renamed title",
      messages,
      sourceExtras: {
        sourceFormat: "openai-official-export",
        sourcePath: "conversations.json",
        shardPath: "conversations.json",
        currentNodeId: "u1-later",
        createTime: 10,
        updateTime: 30,
        mappingNodeCount: 2,
        topLevelExtras: {
          project_id: "project-2",
          project_name: "Project Two",
          is_archived: true,
          is_starred: true,
          stable_provider_fact: "preserve-me",
        },
      },
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
      discovery: {
        inventoryComplete: true,
        paginationComplete: true,
        detailTerminationProven: true,
      },
    });

    expect(comparison).toMatchObject({
      classification: "safe-enrichment",
      disposition: "PROCEED_INCREMENT",
      safeForReplacement: true,
      ledgerKind: "increment",
      evidence: {
        fullAcceptedNormalizedEvidencePreserved: true,
      },
    });
  });

  it("still rejects non-volatile conversation source metadata changes", () => {
    const messages = [
      {
        id: "u1",
        role: "user",
        content: [
          {
            type: "text" as const,
            text: "prompt",
          },
        ],
      },
    ];
    const accepted = makeCandidate({
      title: "Original title",
      messages,
      sourceExtras: {
        sourceFormat: "openai-official-export",
        sourcePath: "conversations.json",
        updateTime: 20,
        mappingNodeCount: 1,
        topLevelExtras: {
          stable_provider_fact: "accepted",
        },
      },
    });
    const candidate = makeCandidate({
      title: "Renamed title",
      messages,
      sourceExtras: {
        sourceFormat: "openai-official-export",
        sourcePath: "conversations.json",
        updateTime: 30,
        mappingNodeCount: 1,
        topLevelExtras: {
          stable_provider_fact: "changed",
        },
      },
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
      discovery: {
        inventoryComplete: true,
        paginationComplete: true,
        detailTerminationProven: true,
      },
    });

    expect(comparison).toMatchObject({
      classification: "uncertain",
      disposition: "HOLD_UNCERTAIN",
      safeForReplacement: false,
    });
  });

  it("classifies a deterministic partial-to-complete unknown-content repair as valid repair", () => {
    const accepted = makeCandidate({
      messages: [
        {
          id: "u1",
          role: "user",
          content: [
            {
              type: "text",
              text: "known prompt",
            },
          ],
        },
        {
          id: "a1",
          role: "assistant",
          content: [
            {
              type: "unknown",
              sourceType: "future_provider_block",
              raw: {
                preserved: "opaque answer",
              },
            },
          ],
        },
      ],
    });
    const candidate = makeCandidate({
      messages: [
        {
          id: "u1",
          role: "user",
          content: [
            {
              type: "text",
              text: "known prompt",
            },
          ],
        },
        {
          id: "a1",
          role: "assistant",
          content: [
            {
              type: "text",
              text: "recovered typed answer",
            },
          ],
        },
      ],
      rawMarker: "repaired",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedPartial,
      candidate,
      candidateSource: completeSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "valid-repair",
      disposition: "PROCEED_REPAIR",
      safeForReplacement: true,
      createsAcceptedRevision: true,
      ledgerKind: "repair",
      evidence: {
        knownAcceptedNormalizedEvidencePreserved: true,
        sourceQualityImproved: true,
      },
    });
  });

  it("rejects a candidate missing accepted messages as stale/truncated even if it looks newer", () => {
    const accepted = makeCandidate({
      messages: [
        ...baseMessages,
        {
          id: "u2",
          role: "user",
          content: [
            {
              type: "text",
              text: "accepted later prompt",
            },
          ],
        },
      ],
    });
    const candidate = makeCandidate({
      messages: baseMessages,
      rawMarker: "newer-looking-truncated",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
      discovery: {
        acceptedObservedAt:
          "2026-10-03T10:00:00.000Z",
        candidateObservedAt:
          "2026-10-04T10:00:00.000Z",
        cursorOrTimestampHint: "newer-timestamp",
      },
    });

    expect(comparison).toMatchObject({
      classification: "stale-truncated",
      disposition: "REJECT_PRESERVE_ACCEPTED",
      safeForReplacement: false,
      createsAcceptedRevision: false,
      reasonCodes: [
        "ACCEPTED_INFORMATION_MISSING",
      ],
      evidence: {
        timestampOrCursorHintPresent: true,
        timestampOrCursorHintUsedAsSafetyProof: false,
      },
    });
    expect(
      comparison.evidence.missingAcceptedMessageIds,
    ).toEqual(["u2"]);
  });

  it("rejects a lower-trust continuation as stale/truncated rather than letting new content erase a stronger accepted source", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      messages: [
        ...baseMessages,
        {
          id: "u2",
          role: "user",
          content: [
            {
              type: "text",
              text: "partial source continuation",
            },
          ],
        },
      ],
      rawMarker: "partial-continuation",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: partialSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "stale-truncated",
      disposition: "REJECT_PRESERVE_ACCEPTED",
      reasonCodes: ["SOURCE_QUALITY_DOWNGRADE"],
      evidence: {
        sourceQualityDowngrade: true,
      },
    });
  });

  it("rejects a different canonical identity before considering timestamps or content", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      conversationId: "conversation-other",
      messages: baseMessages,
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "wrong-identity",
      disposition: "REJECT_PRESERVE_ACCEPTED",
      safeForReplacement: false,
      reasonCodes: ["CANONICAL_IDENTITY_MISMATCH"],
    });
  });

  it("rejects changed accepted known content as divergent", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      messages: [
        baseMessages[0]!,
        {
          id: "a1",
          role: "assistant",
          content: [
            {
              type: "text",
              text: "different historical answer",
            },
          ],
        },
      ],
      rawMarker: "divergent",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "divergent",
      disposition: "REJECT_PRESERVE_ACCEPTED",
      reasonCodes: ["ACCEPTED_CONTENT_CHANGED"],
    });
    expect(
      comparison.evidence.changedAcceptedMessageIds,
    ).toEqual(["a1"]);
  });

  it("holds a structurally safe-looking candidate as uncertain when source discovery is incomplete", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      messages: [
        ...baseMessages,
        {
          id: "u2",
          role: "user",
          content: [
            {
              type: "text",
              text: "not enough pagination evidence",
            },
          ],
        },
      ],
      rawMarker: "pagination-incomplete",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: completeSource(candidate),
      discovery: {
        inventoryComplete: true,
        paginationComplete: false,
        detailTerminationProven: true,
      },
    });

    expect(comparison).toMatchObject({
      classification: "uncertain",
      disposition: "HOLD_UNCERTAIN",
      safeForReplacement: false,
      reasonCodes: ["SOURCE_DISCOVERY_INCOMPLETE"],
      evidence: {
        discoveryIncomplete: true,
      },
    });
  });

  it("rejects an unknown source as a source-quality downgrade even when its normalized candidate is structurally monotonic", () => {
    const accepted = makeCandidate({
      messages: baseMessages,
    });
    const candidate = makeCandidate({
      messages: [
        ...baseMessages,
        {
          id: "u2",
          role: "user",
          content: [
            {
              type: "text",
              text: "unknown source addition",
            },
          ],
        },
      ],
      rawMarker: "unknown-source",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: unknownSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "stale-truncated",
      disposition: "REJECT_PRESERVE_ACCEPTED",
      reasonCodes: ["SOURCE_QUALITY_DOWNGRADE"],
      evidence: {
        sourceQualityDowngrade: true,
      },
    });
  });

  it("treats deterministic asset resolution as valid repair for a partial accepted source", () => {
    const unresolved: CanonicalIngestionAssetReference = {
      sourcePointer: "file-service://asset-1",
      providerId: "asset-1",
      sourceEntryPath: null,
      displayName: "image.png",
      mimeType: "image/png",
    };
    const resolved: CanonicalIngestionAssetReference = {
      ...unresolved,
      sourceEntryPath: "assets/image.png",
    };
    const accepted = makeCandidate({
      messages: baseMessages,
      assets: [unresolved],
    });
    const candidate = makeCandidate({
      messages: baseMessages,
      assets: [resolved],
      rawMarker: "asset-repaired",
    });

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedPartial,
      candidate,
      candidateSource: completeSource(candidate),
    });

    expect(comparison).toMatchObject({
      classification: "valid-repair",
      disposition: "PROCEED_REPAIR",
      ledgerKind: "repair",
    });
  });

  it("never converts remote disappearance into accepted local deletion", () => {
    expect(
      remoteDisappearanceDecision("conversation-1"),
    ).toEqual({
      classification: "remote-missing",
      conversationId: "conversation-1",
      preserveAcceptedLocalState: true,
      deleteAcceptedLocalState: false,
      createsAcceptedRevision: false,
      reasonCode:
        "REMOTE_DISAPPEARANCE_IS_NOT_DELETION",
    });
  });
});

describe("R8 candidate comparison mutation gaps", () => {
  const withFp = (fp: string | null, extra: Record<string, unknown> = {}) => {
    const base = makeCandidate({ messages: baseMessages, ...extra });
    return createCanonicalIngestionCandidate({
      conversationId: base.identity.id, displayTitle: base.displayTitle, rawSource: base.rawSource, normalized: base.normalized,
      producerType: "synthetic-test", producerId: "t018", sourceRef: "fixture://r8", ...(fp === null ? {} : { sourceFingerprint: fp }),
    });
  };
  const cmp = (accepted: CanonicalIngestionCandidate, candidate: CanonicalIngestionCandidate) => compareCanonicalCandidates({
    accepted, acceptedSource: acceptedComplete, candidate, candidateSource: completeSource(candidate),
    discovery: { inventoryComplete: true, paginationComplete: true, detailTerminationProven: true },
  });
  it("equal explicit source fingerprints with identical content are identical", () => {
    expect(cmp(withFp("1".repeat(64)), withFp("1".repeat(64))).classification).toBe("identical");
  });
  it("different explicit source fingerprints with identical content are not identical", () => {
    expect(cmp(withFp("1".repeat(64)), withFp("2".repeat(64))).classification).not.toBe("identical");
  });
  it("a known non-message object that loses payload is not treated as preserved", () => {
    const obj = (body: Record<string, unknown>) => [{ objectKind: "canvas", sourceType: "provider_canvas", sourceId: "canvas-r8", rawPayload: body }];
    const accepted = makeCandidate({ messages: baseMessages, nonMessageObjects: obj({ body: "fake canvas", extra: "keep" }) as never });
    const same = makeCandidate({ messages: baseMessages, nonMessageObjects: obj({ body: "fake canvas", extra: "keep" }) as never });
    const lossy = makeCandidate({ messages: baseMessages, nonMessageObjects: obj({ body: "fake canvas" }) as never });
    expect(cmp(accepted, same).classification).toBe("identical");
    const r = cmp(accepted, lossy);
    expect([r.classification, r.safeForReplacement]).toEqual([r.classification, false]);
    expect(r.classification).not.toBe("identical");
    expect([r.evidence.fullAcceptedNormalizedEvidencePreserved, r.evidence.knownAcceptedNormalizedEvidencePreserved]).toEqual([false, false]);
    expect(cmp(accepted, same).evidence.knownAcceptedNormalizedEvidencePreserved).toBe(true);
  });
});
