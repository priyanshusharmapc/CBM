import { afterEach, describe, expect, it, vi } from "vitest";

import {
  runIncrementalSync,
} from "../../../src/application/archive-workflows.js";
import {
  commitAcceptedCandidate,
  identicalRawAttachmentRoute,
  ProductionCanonicalEngineError,
  sameRawRoute,
  type SameRawRoute,
} from "../../../src/application/production-canonical-engine.js";
import type {
  CandidateComparisonDisposition,
  CandidateComparisonResult,
} from "../../../src/ingest/candidate-comparison.js";
import {
  subscribeOperationalActivity,
} from "../../../src/logging/operational-activity.js";
import {
  CONVERSATION_ID,
  ENTRY_BYTES,
  PDF,
  CSV,
  ROOT,
  sameRawScenario,
} from "../../helpers/same-raw-scenario.js";
import { sha256Bytes } from "../../../src/shared/sha256.js";

/**
 * T018 is mocked only to *force* a disposition (the QA run observed T018
 * returning PROCEED_INCREMENT for byte-identical stored Raw). Everything else
 * runs the real engine, verification, and attachment preparation.
 */
const forced = vi.hoisted(() => ({
  value: null as null | {
    disposition: string;
    classification: string;
    reasonCodes: readonly string[];
  },
}));

vi.mock("../../../src/ingest/candidate-comparison.js", async (original) => {
  const actual =
    await original<
      typeof import("../../../src/ingest/candidate-comparison.js")
    >();
  return {
    ...actual,
    compareCanonicalCandidates: (
      input: Parameters<typeof actual.compareCanonicalCandidates>[0],
    ) => {
      const real = actual.compareCanonicalCandidates(input);
      return forced.value === null
        ? real
        : Object.freeze({ ...real, ...forced.value });
    },
  };
});

afterEach(() => {
  forced.value = null;
});

const DISPOSITIONS: readonly CandidateComparisonDisposition[] = [
  "SKIP_IDENTICAL",
  "PROCEED_INCREMENT",
  "PROCEED_REPAIR",
  "REJECT_PRESERVE_ACCEPTED",
  "HOLD_UNCERTAIN",
];

function expectedRoute(
  storedRawUnchanged: boolean,
  missingAssets: boolean,
  disposition: CandidateComparisonDisposition,
): SameRawRoute {
  if (
    disposition === "REJECT_PRESERVE_ACCEPTED" ||
    disposition === "HOLD_UNCERTAIN"
  ) {
    return "preserve-accepted";
  }
  if (storedRawUnchanged || disposition === "SKIP_IDENTICAL") {
    return missingAssets
      ? "complete-attachments-current-revision"
      : "skip-unchanged";
  }
  return "commit-changed";
}

function force(
  disposition: CandidateComparisonDisposition,
  classification: CandidateComparisonResult["classification"],
  reasonCodes: readonly string[],
): void {
  forced.value = { disposition, classification, reasonCodes };
}

async function runSync(
  s: Awaited<ReturnType<typeof sameRawScenario>>,
  runId: string,
) {
  const events: Array<{
    eventType: string;
    data: Readonly<Record<string, unknown>>;
  }> = [];
  const unsubscribe = subscribeOperationalActivity((event) => {
    events.push({
      eventType: String(event.eventType),
      data: (event.data ?? {}) as Readonly<Record<string, unknown>>,
    });
  });
  try {
    const report = await runIncrementalSync(
      {
        runId,
        inventory: s.inventory,
        selectedConversationIds: [CONVERSATION_ID],
      },
      s.engine,
    );
    const execution = report.objectExecutions[0]!;
    if (execution.kind !== "engine-result") {
      throw new Error(
        "engine failure: " +
          JSON.stringify(execution),
      );
    }
    return { result: execution.result, events };
  } finally {
    unsubscribe();
  }
}

describe("same-Raw route truth table", () => {
  const cases: Array<
    [boolean, boolean, CandidateComparisonDisposition]
  > = [];
  for (const stored of [true, false]) {
    for (const missing of [true, false]) {
      for (const disposition of DISPOSITIONS) {
        cases.push([stored, missing, disposition]);
      }
    }
  }

  it("covers all 20 cases", () => {
    expect(cases).toHaveLength(20);
  });

  it.each(cases)(
    "storedRawUnchanged=%s missingAssets=%s %s",
    (stored, missing, disposition) => {
      expect(
        sameRawRoute({
          storedRawUnchanged: stored,
          newAssetIds: missing ? ["provider:" + PDF] : [],
          comparisonDisposition: disposition,
        }),
      ).toBe(expectedRoute(stored, missing, disposition));
    },
  );

  it("never routes unchanged stored Raw to a changed revision", () => {
    for (const missing of [true, false]) {
      for (const disposition of DISPOSITIONS) {
        expect(
          sameRawRoute({
            storedRawUnchanged: true,
            newAssetIds: missing ? ["provider:" + PDF] : [],
            comparisonDisposition: disposition,
          }),
        ).not.toBe("commit-changed");
      }
    }
  });

  it("T018 reject/hold always preserve, including unchanged Raw with nothing missing", () => {
    for (const stored of [true, false]) {
      for (const missing of [true, false]) {
        for (const disposition of [
          "REJECT_PRESERVE_ACCEPTED",
          "HOLD_UNCERTAIN",
        ] as const) {
          expect(
            sameRawRoute({
              storedRawUnchanged: stored,
              newAssetIds: missing ? ["provider:" + PDF] : [],
              comparisonDisposition: disposition,
            }),
          ).toBe("preserve-accepted");
        }
      }
    }
  });

  it("changed Raw with SKIP_IDENTICAL and missing assets completes in place (no fabricated increment)", () => {
    expect(
      sameRawRoute({
        storedRawUnchanged: false,
        newAssetIds: ["provider:" + PDF],
        comparisonDisposition: "SKIP_IDENTICAL",
      }),
    ).toBe("complete-attachments-current-revision");
  });

  it("legacy identicalRawAttachmentRoute now preserves reject/hold even with nothing missing", () => {
    for (const disposition of [
      "REJECT_PRESERVE_ACCEPTED",
      "HOLD_UNCERTAIN",
    ] as const) {
      expect(
        identicalRawAttachmentRoute({
          rawUnchanged: true,
          newAssetIds: [],
          comparisonDisposition: disposition,
        }),
      ).toBe("preserve-accepted");
    }
  });
});

describe("same-Raw routing in the engine", () => {
  it("QA repro: unchanged stored bytes + T018 PROCEED_INCREMENT records UNCHANGED and never calls changed acceptance", async () => {
    const s = await sameRawScenario({
      assetsAccepted: true,
      rawMode: "bytes",
    });
    expect(s.liveCandidate.rawSha256).not.toBe(s.rawArtifact.sha256);
    force("PROCEED_INCREMENT", "strict-continuation", [
      "FINGERPRINT_LABEL_DIFFERS",
    ]);
    const { result, events } = await runSync(s, "run-qa-repro");
    expect(result).toMatchObject({
      terminalDisposition: "UNCHANGED",
      outputState: "PRESERVED",
      commitId: null,
    });
    expect(s.calls.changed).toBe(0);
    expect(s.calls.completion).toHaveLength(0);
    expect(s.calls.rejected).toHaveLength(0);
    expect(s.calls.unchanged).toHaveLength(1);
    expect(s.calls.unchanged[0]).toMatchObject({
      candidateRawSha256: s.rawArtifact.sha256,
      classification: "identical",
    });
    const suppressed = events.filter(
      (event) => event.eventType === "RAW_UNCHANGED_PROCEED_SUPPRESSED",
    );
    expect(suppressed).toHaveLength(1);
    expect(suppressed[0]!.data).toMatchObject({
      comparisonDisposition: "PROCEED_INCREMENT",
      comparisonClassification: "strict-continuation",
      reasonCodes: ["FINGERPRINT_LABEL_DIFFERS"],
    });
    // Original-bytes Raw: stored hash != candidate canonical hash, so no
    // canonical-hash-match claim.
    expect(result.evidenceIds).toEqual([
      "RAW_UNCHANGED_PROCEED_SUPPRESSED",
      "FINGERPRINT_LABEL_DIFFERS",
    ]);
    expect(result.evidenceIds).not.toContain(
      "DETERMINISTIC_CANONICAL_RAW_HASH_MATCH",
    );
  });

  it("canonical-object Raw equality suppression may claim the canonical hash match", async () => {
    const s = await sameRawScenario({
      assetsAccepted: true,
      rawMode: "canonical",
    });
    expect(s.liveCandidate.rawSha256).toBe(s.rawArtifact.sha256);
    force("PROCEED_INCREMENT", "strict-continuation", [
      "FINGERPRINT_LABEL_DIFFERS",
    ]);
    const { result } = await runSync(s, "run-canonical-suppress");
    expect(result.terminalDisposition).toBe("UNCHANGED");
    expect(s.calls.changed).toBe(0);
    expect(result.evidenceIds).toEqual([
      "DETERMINISTIC_CANONICAL_RAW_HASH_MATCH",
      "RAW_UNCHANGED_PROCEED_SUPPRESSED",
      "FINGERPRINT_LABEL_DIFFERS",
    ]);
  });

  it("natural T018 on the QA shape (same served bytes, no attachments missing) never attempts changed acceptance", async () => {
    const s = await sameRawScenario({
      assetsAccepted: true,
      rawMode: "bytes",
    });
    const { result } = await runSync(s, "run-natural");
    expect(result.terminalDisposition).toBe("UNCHANGED");
    expect(s.calls.changed).toBe(0);
    expect(s.calls.unchanged).toHaveLength(1);
  });

  it("same stored Raw with missing attachments completes them on revision 1 even when T018 says PROCEED_INCREMENT", async () => {
    const s = await sameRawScenario({
      assetsAccepted: false,
      rawMode: "bytes",
    });
    force("PROCEED_INCREMENT", "safe-enrichment", [
      "IDENTICAL_RAW_MISSING_ATTACHMENT_BINARIES",
    ]);
    const { result } = await runSync(s, "run-complete");
    expect(result).toMatchObject({
      terminalDisposition: "UNCHANGED",
      transactionState: null,
    });
    expect(s.calls.changed).toBe(0);
    expect(s.calls.rejected).toHaveLength(0);
    expect(s.calls.completion).toHaveLength(1);
    const completion = s.calls.completion[0]!;
    expect(completion.input).toMatchObject({
      revisionNumber: 1,
      candidateRawSha256: s.rawArtifact.sha256,
    });
    expect(completion.attachments.map((b) => b["providerId"])).toEqual([
      PDF,
      CSV,
    ]);
    expect(s.memory.getFile(ROOT + "/Attachments/fake-invoice.pdf")).toEqual(
      ENTRY_BYTES["live/" + PDF + ".pdf"],
    );
    expect(s.memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(
      s.rawArtifact.bytes,
    );
  });

  it("same Raw from a lower-trust source is REJECTED with outputs preserved", async () => {
    const s = await sameRawScenario({
      assetsAccepted: true,
      rawMode: "bytes",
    });
    force("REJECT_PRESERVE_ACCEPTED", "stale-truncated", [
      "SOURCE_TRUST_DOWNGRADE",
    ]);
    const { result } = await runSync(s, "run-lower-trust");
    expect(result).toMatchObject({
      terminalDisposition: "REJECTED",
      comparisonDisposition: "REJECT_PRESERVE_ACCEPTED",
      outputState: "PRESERVED",
      commitId: null,
    });
    expect(s.calls.rejected).toHaveLength(1);
    expect(s.calls.rejected[0]).toMatchObject({
      rejectionReason: "SOURCE_TRUST_DOWNGRADE",
      conversationId: CONVERSATION_ID,
    });
    expect(s.calls.unchanged).toHaveLength(0);
    expect(s.calls.changed).toBe(0);
    expect(s.calls.completion).toHaveLength(0);
    expect(s.memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(
      s.rawArtifact.bytes,
    );
  });

  it("same Raw + missing assets + T018 HOLD preserves accepted state and completes nothing", async () => {
    const s = await sameRawScenario({
      assetsAccepted: false,
      rawMode: "bytes",
    });
    force("HOLD_UNCERTAIN", "uncertain", ["HOLD_FOR_EVIDENCE"]);
    const { result } = await runSync(s, "run-hold");
    expect(result).toMatchObject({
      terminalDisposition: "REJECTED",
      comparisonDisposition: "HOLD_UNCERTAIN",
      outputState: "PRESERVED",
    });
    expect(s.calls.rejected).toHaveLength(1);
    expect(s.calls.completion).toHaveLength(0);
    expect(s.calls.changed).toBe(0);
    expect(s.calls.unchanged).toHaveLength(0);
    expect(s.memory.getFile(ROOT + "/Attachments/fake-invoice.pdf")).toBeUndefined();
    expect(s.memory.getFile(ROOT + "/Attachments/fake-table.csv")).toBeUndefined();
  });

  it("Lane D formatting-only resync with a missing attachment completes in place and keeps the served Raw bytes", async () => {
    const s = await sameRawScenario({
      assetsAccepted: false,
      rawMode: "bytes",
      candidateFormatting: "reformatted",
    });
    // Different stored bytes than accepted, so the stored hash differs.
    expect(s.liveCandidate.originalRawBytes).toBeDefined();
    expect(sha256Bytes(s.liveCandidate.originalRawBytes!)).not.toBe(
      s.rawArtifact.sha256,
    );
    force("SKIP_IDENTICAL", "identical", ["DETERMINISTIC_RAW_MATCH"]);
    const { result } = await runSync(s, "run-lane-d");
    expect(result).toMatchObject({
      terminalDisposition: "UNCHANGED",
      transactionState: null,
    });
    expect(s.calls.changed).toBe(0);
    expect(s.calls.completion).toHaveLength(1);
    expect(s.calls.completion[0]!.input).toMatchObject({
      revisionNumber: 1,
      candidateRawSha256: s.rawArtifact.sha256,
    });
    expect(s.memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(
      s.rawArtifact.bytes,
    );
    expect(
      s.memory.getFile(
        ROOT + "/Revisions/Revision 0002/Raw Conversation.json",
      ),
    ).toBeUndefined();
  });

  it("guard: committing a changed revision whose stored Raw hash is unchanged fails before any staging", async () => {
    const touched: string[] = [];
    const trap = new Proxy(
      {},
      {
        get(_target, property) {
          touched.push(String(property));
          throw new Error("runtime touched: " + String(property));
        },
      },
    );
    const rawSha = "a".repeat(64);
    await expect(
      commitAcceptedCandidate({
        request: { runId: "run-guard" },
        runtime: trap,
        candidate: { identity: { id: CONVERSATION_ID } },
        location: {},
        baseline: {
          artifacts: [{ role: "raw", sha256: rawSha }],
        },
        sourceAssessment: {},
        verification: {},
        attachments: { bindings: [], artifacts: [], newAssetIds: [] },
        current: { currentRawSha256: rawSha, currentRevision: 1 },
        comparison: { disposition: "PROCEED_INCREMENT" },
        now: () => "2026-12-01T00:00:00.000Z",
      } as unknown as Parameters<typeof commitAcceptedCandidate>[0]),
    ).rejects.toMatchObject({
      name: "ProductionCanonicalEngineError",
      code: "SAME_RAW_CHANGED_REVISION",
    });
    expect(touched).toEqual([]);
    expect(
      new ProductionCanonicalEngineError("SAME_RAW_CHANGED_REVISION", "x").code,
    ).toBe("SAME_RAW_CHANGED_REVISION");
  });

  it("a real Raw change still commits revision 2 through changed acceptance", async () => {
    const s = await sameRawScenario({
      assetsAccepted: true,
      rawMode: "canonical",
      appendMessage: true,
    });
    expect(s.liveCandidate.rawSha256).not.toBe(s.rawArtifact.sha256);
    const { result } = await runSync(s, "run-real-change");
    expect(result.terminalDisposition).toBe("COMMITTED");
    expect(s.calls.changed).toBe(1);
    expect(s.calls.unchanged).toHaveLength(0);
    expect(s.calls.rejected).toHaveLength(0);
    expect(s.calls.completion).toHaveLength(0);
  });
});
