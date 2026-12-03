import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  identicalRawAttachmentGapAction,
} from "../../../src/application/production-canonical-engine.js";
import {
  compareCanonicalCandidates,
  type AcceptedSourceComparisonState,
} from "../../../src/ingest/candidate-comparison.js";
import {
  createCanonicalIngestionCandidate,
  type CanonicalIngestionAssetReference,
  type CanonicalIngestionCandidate,
} from "../../../src/ingest/canonical-candidate.js";
import {
  normalizeProviderExposedConversation,
} from "../../../src/domain/normalized-content.js";
import {
  assessStructuredSource,
} from "../../../src/ingest/source-trust.js";

/**
 * BUG-R8-10: After BUG-R8-09 harvest, Incremental Sync on an archive whose
 * prior sync wrote identical Raw but only a subset of attachment binaries
 * threw ACCEPTED_STATE_CORRUPT. Correct behaviour is to complete the missing
 * attachments (enrichment), not fail closed as corrupt.
 */

function asset(
  providerId: string,
  sourceEntryPath: string | null,
): CanonicalIngestionAssetReference {
  return Object.freeze({
    sourcePointer: "provider:" + providerId,
    providerId,
    displayName: providerId + ".bin",
    mimeType: "application/octet-stream",
    sourceEntryPath,
  });
}

function makeCandidate(input: {
  readonly assets: readonly CanonicalIngestionAssetReference[];
  readonly rawMarker?: string;
}): CanonicalIngestionCandidate {
  const conversationId = "conversation-attach-gap";
  const messages = [
    {
      messageId: "u1",
      sourceRole: "user",
      content: [
        {
          type: "text" as const,
          text: "prompt with uploads",
        },
      ],
    },
  ];
  const normalized = normalizeProviderExposedConversation({
    conversationId,
    messages,
  });
  const rawSource = JSON.parse(
    JSON.stringify({
      conversation_id: conversationId,
      title: "Attach gap fixture",
      raw_marker: input.rawMarker ?? "same-raw",
      messages: [
        {
          id: "u1",
          role: "user",
          content: [{ type: "text", text: "prompt with uploads" }],
        },
      ],
    }),
  );
  return createCanonicalIngestionCandidate({
    conversationId,
    displayTitle: "Attach gap fixture",
    rawSource,
    normalized,
    producerType: "synthetic-test",
    producerId: "r8-10",
    sourceRef: "fixture://attach-gap",
    assetReferences: input.assets,
  });
}

const acceptedComplete: AcceptedSourceComparisonState =
  Object.freeze({
    trustClass: "structured-complete",
    completenessState: "COMPLETE",
  });

describe("BUG-R8-10 identical Raw missing attachment binaries", () => {
  it("policy: empty newAssetIds skips unchanged; non-empty completes missing attachments", () => {
    expect(identicalRawAttachmentGapAction([])).toBe(
      "skip-unchanged",
    );
    expect(
      identicalRawAttachmentGapAction([
        "asset-pdf",
        "asset-csv",
      ]),
    ).toBe("complete-missing-attachments");
    expect(
      identicalRawAttachmentGapAction([
        "asset-only",
      ]),
    ).toBe("complete-missing-attachments");
  });

  it("comparison: identical Raw with added resolved asset identities is safe enrichment", () => {
    const accepted = makeCandidate({
      assets: [
        asset(
          "file_00000000aaaaaaaaaaaaaaaaaaaaaaaa",
          "Attachments/a.bin",
        ),
      ],
    });
    const candidate = makeCandidate({
      assets: [
        asset(
          "file_00000000aaaaaaaaaaaaaaaaaaaaaaaa",
          "Attachments/a.bin",
        ),
        asset(
          "file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
          "live://file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
        ),
        asset(
          "file_00000000cccccccccccccccccccccccc",
          "live://file_00000000cccccccccccccccccccccccc",
        ),
      ],
    });
    expect(candidate.rawSha256).toBe(accepted.rawSha256);

    const comparison = compareCanonicalCandidates({
      accepted,
      acceptedSource: acceptedComplete,
      candidate,
      candidateSource: assessStructuredSource({
        parserTerminationProven: true,
        mappingComplete: true,
        requiredReferencesAccountedFor: true,
        unsupportedMaterialPresent: false,
        candidates: [candidate],
        independentVerification: {
          passed: true,
          evidenceIds: ["r8-10-verify"],
        },
      }),
    });

    expect(comparison).toMatchObject({
      classification: "safe-enrichment",
      disposition: "PROCEED_INCREMENT",
      safeForReplacement: true,
      ledgerKind: "increment",
    });
    expect(comparison.evidence.addedAssetKeys).toEqual([
      "provider:file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
      "provider:file_00000000cccccccccccccccccccccccc",
    ]);
  });

  it("engine identical-Raw path must not throw ACCEPTED_STATE_CORRUPT for missing attachment index entries", () => {
    const source = readFileSync(
      new URL(
        "../../../src/application/production-canonical-engine.ts",
        import.meta.url,
      ),
      "utf8",
    );
    // The pre-comparison hash shortcut was removed (it compared the stored
    // bytes hash to the candidate canonical-JSON hash and bypassed T018).
    // Identical-Raw handling is one post-comparison route decision.
    const start = source.indexOf(
      "const comparison =\n        compareCanonicalCandidates({",
    );
    expect(start).toBeGreaterThanOrEqual(0);
    const identicalBlock = source.slice(start);
    const before = source.slice(0, start);

    expect(before).not.toContain(
      "Fall through to comparison",
    );
    expect(identicalBlock).toContain("sameRawRoute({");
    expect(identicalBlock).toContain(
      'case "skip-unchanged"',
    );
    expect(identicalBlock).toContain(
      'case "complete-attachments-current-revision"',
    );
    expect(identicalBlock).not.toContain(
      "an identical Raw conversation references attachment identities that are missing from the accepted attachment index",
    );
    // The fabricated PROCEED_INCREMENT "defense" for SKIP_IDENTICAL with
    // missing attachments was removed: that case completes in place.
    expect(source).not.toContain(
      "IDENTICAL_RAW_MISSING_ATTACHMENT_BINARIES",
    );
  });
});
