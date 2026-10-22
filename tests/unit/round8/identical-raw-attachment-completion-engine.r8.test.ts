import { describe, expect, it } from "vitest";

import {
  runIncrementalSync,
} from "../../../src/application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
  identicalRawAttachmentRoute,
  type ProductionCanonicalSource,
} from "../../../src/application/production-canonical-engine.js";
import type {
  ProductionArchiveRuntime,
} from "../../../src/application/production-archive-runtime.js";
import {
  buildProductionImportInventory,
} from "../../../src/application/production-source.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../../src/filesystem/file-system-access.js";
import {
  normalizeProviderConversationRecord,
  type OfficialExportAssetCatalogEntry,
  type OfficialExportIngestionResult,
} from "../../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
} from "../../../src/ingest/source-trust.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../../src/index/schema.js";
import {
  RevisionLedgerError,
} from "../../../src/index/revision-ledger.js";
import {
  buildRawNormalizedBaseline,
} from "../../../src/render/raw-normalized-baseline.js";
import {
  sha256Bytes,
} from "../../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../../helpers/memory-file-system-access.js";

/**
 * BUG-R8-11 (live archive 83, 2026-10-14): after BUG-R8-10 let identical Raw
 * with missing attachment index entries fall through to T018, the comparison
 * classified the gap as safe-enrichment / PROCEED_INCREMENT and the engine
 * tried to accept a *changed revision* whose Raw hash equals the accepted Raw
 * hash. The revision ledger correctly refuses that:
 *   RevisionLedgerError: accepted changed revision must change the Raw hash
 * Correct behaviour: complete the missing attachment binaries against the
 * existing current revision (no new revision, no Raw hash change).
 *
 * Fake ids / bytes only. The worker double mirrors the real ledger rule for
 * changed acceptance (same Raw hash → ACCEPTED_HASH_UNCHANGED); the real
 * ledger rule is exercised against SQLite in the companion ledger test.
 */

const CONVERSATION_ID = "conversation-r8-11";
const IMG = "file_00000000111111111111111111111111";
const PDF = "file_00000000222222222222222222222222";
const CSV = "file_00000000333333333333333333333333";
const ROOT = "General/Attach Completion";
const encoder = new TextEncoder();

const ENTRY_BYTES: Readonly<Record<string, Uint8Array>> = Object.freeze({
  ["live/" + IMG + ".png"]: new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
  ["live/" + PDF + ".pdf"]: encoder.encode("%PDF-1.4 fake invoice r8-11\n"),
  ["live/" + CSV + ".csv"]: encoder.encode("id,color\n1,red\n"),
});

const CATALOG: readonly OfficialExportAssetCatalogEntry[] = Object.freeze(
  Object.keys(ENTRY_BYTES).map((path) =>
    Object.freeze({ path, uncompressedSize: null, compressedSize: null }),
  ),
);

function record(withMetadataAttachments: boolean): Record<string, unknown> {
  return {
    id: CONVERSATION_ID,
    conversation_id: CONVERSATION_ID,
    title: "Attach Completion",
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: "assistant",
    mapping: {
      root: { id: "root", parent: null, children: ["u1"], message: null },
      u1: {
        id: "u1",
        parent: "root",
        children: ["u2"],
        message: {
          id: "message-u1",
          author: { role: "user" },
          create_time: 1_700_000_001,
          content: {
            content_type: "multimodal_text",
            parts: [
              {
                content_type: "image_asset_pointer",
                asset_pointer: "sediment://" + IMG,
                size_bytes: 7,
                width: 2,
                height: 2,
              },
              "fake diagram prompt",
            ],
          },
        },
      },
      u2: {
        id: "u2",
        parent: "u1",
        children: ["assistant"],
        message: {
          id: "message-u2",
          author: { role: "user" },
          create_time: 1_700_000_002,
          content: {
            content_type: "text",
            parts: ["fake prompt with pdf and csv uploads"],
          },
          metadata: withMetadataAttachments
            ? {
                attachments: [
                  {
                    id: PDF,
                    mime_type: "application/pdf",
                    name: "fake-invoice.pdf",
                    size: 28,
                  },
                  {
                    id: CSV,
                    mime_type: "text/csv",
                    name: "fake-table.csv",
                    size: 15,
                  },
                ],
              }
            : {},
        },
      },
      assistant: {
        id: "assistant",
        parent: "u2",
        children: [],
        message: {
          id: "message-assistant",
          author: { role: "assistant" },
          create_time: 1_700_000_003,
          content: { content_type: "text", parts: ["fake answer"] },
        },
      },
    },
  };
}

function candidateFor(value: Record<string, unknown>) {
  return normalizeProviderConversationRecord(value, {
    sourcePath: "conversations.json",
    sourceRef: "r8-11-fixture",
    sourceFormat: "r8-11-fixture",
    producerType: "fixture",
    producerId: "r8-11-identical-raw-attachment-completion",
    catalog: CATALOG,
  });
}

function productionSource(
  candidate: ReturnType<typeof candidateFor>,
): ProductionCanonicalSource {
  const result: OfficialExportIngestionResult = Object.freeze({
    sourceKind: "conversations-json",
    sourceRef: "r8-11-fixture",
    sourceSha256: candidate.rawSha256,
    conversationShardPaths: Object.freeze(["conversations.json"]),
    candidates: Object.freeze([candidate]),
    assetCatalog: CATALOG,
    diagnostics: Object.freeze([]),
  });
  return Object.freeze({
    result,
    assessment: assessOfficialExportIngestion(result),
    discovery: Object.freeze({
      inventoryComplete: true,
      paginationComplete: true,
      detailTerminationProven: true,
      detailCompleteConversationIds: Object.freeze([
        String(candidate.identity.id),
      ]),
      paginationRequired: false,
      paginationProofs: Object.freeze([]),
    }),
    async readEntryBytes(path: string) {
      const value = ENTRY_BYTES[path];
      if (value === undefined) {
        throw new Error("fixture entry missing: " + path);
      }
      return value.slice();
    },
  });
}

async function scenario() {
  // Live shape after round 8d: Raw already contains metadata.attachments, but
  // 8d's normalizer ignored them, so the accepted Normalized and the accepted
  // attachment index only know the content-part image.
  const liveCandidate = candidateFor(record(true));
  const priorNormalizerView = candidateFor(record(false));
  const rawBaseline = await buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: liveCandidate.rawSource },
    normalized: liveCandidate.normalized,
  });
  const priorBaseline = await buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: liveCandidate.rawSource },
    normalized: priorNormalizerView.normalized,
  });
  const rawArtifact = rawBaseline.artifacts.find((a) => a.role === "raw")!;
  const priorNormalized = priorBaseline.artifacts.find(
    (a) => a.role === "normalized",
  )!;
  expect(rawArtifact.sha256).toBe(liveCandidate.rawSha256);

  const memory = new MemoryFileSystemAccess();
  for (const artifact of priorBaseline.artifacts) {
    memory.setFile(ROOT + "/" + artifact.relativePath, artifact.bytes);
  }
  const imageBytes = ENTRY_BYTES["live/" + IMG + ".png"]!;
  const imageRelpath = ROOT + "/Attachments/attachment_" + IMG + ".png";
  memory.setFile(imageRelpath, imageBytes);
  const indexBefore = new Uint8Array([1, 2, 3]);
  const exportedIndex = new Uint8Array([9, 8, 7, 6]);
  memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, indexBefore);

  const acceptedImage = Object.freeze({
    assetId: "provider:" + IMG,
    providerId: IMG,
    fallbackIdentity: null,
    displayName: IMG + ".png",
    mimeType: "image/png",
    byteSize: imageBytes.byteLength,
    sha256: sha256Bytes(imageBytes),
    relpath: imageRelpath,
    firstSeenAt: "2026-10-14T05:00:00.000Z",
    integrityState: "VERIFIED",
  });

  const calls = {
    changed: 0,
    unchanged: 0,
    completion: [] as Array<{
      readonly input: Readonly<Record<string, unknown>>;
      readonly attachments: readonly Readonly<Record<string, unknown>>[];
    }>,
  };

  const runtime = {
    version: "production-runtime-1",
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    rootHandle: memory.root,
    archiveUuid: "archive-r8-11",
    ownerId: "owner-r8-11",
    pathBudget: {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 240,
      maxSegmentLength: 96,
      collisionSuffixReserve: 20,
    },
    worker: {
      client: {
        async productionConversationState() {
          return {
            conversationId: CONVERSATION_ID,
            projectId: null,
            displayTitle: liveCandidate.displayTitle,
            canonicalRelpath: ROOT + "/",
            sourceScope: "general",
            currentRevision: 1,
            currentRawSha256: rawArtifact.sha256,
            currentNormalizedSha256: priorNormalized.sha256,
            completenessState: "COMPLETE",
            status: "ACCEPTED",
            sourceFingerprint: liveCandidate.sourceFingerprint,
            sourceClass: "structured-complete",
            sourceObservedAt: liveCandidate.observedAt,
            rawRelpath: ROOT + "/Raw Conversation.json",
            messageCount: 3,
            exchangeCount: 1,
            assetCount: 1,
            metrics: {
              syncCheckCount: 1,
              acceptedRevisionNumber: 1,
              incrementCount: 0,
              repairCount: 0,
              rejectedCandidateCount: 0,
            },
          };
        },
        async productionConversationAttachments() {
          return [
            {
              ...acceptedImage,
              sourceMessageId: null,
              sourceEventPath: "sediment://" + IMG,
              occurrenceOrdinal: 0,
            },
          ];
        },
        async productionAttachmentState(assetId: string) {
          return assetId === acceptedImage.assetId ? acceptedImage : null;
        },
        async hierarchy() {
          return [
            {
              node_type: "conversation",
              canonical_id: CONVERSATION_ID,
              canonical_relpath: ROOT + "/",
            },
          ];
        },
        async applyChangedProductionAcceptance(
          value: { readonly currentRawSha256: string },
        ) {
          calls.changed += 1;
          // Mirrors recordAcceptedRevisionLedger's T007 rule.
          if (value.currentRawSha256 === rawArtifact.sha256) {
            throw new RevisionLedgerError(
              "ACCEPTED_HASH_UNCHANGED",
              "accepted changed revision must change the Raw hash",
            );
          }
          return { revisionNumber: 2, transactionState: "COMMITTED" };
        },
        async applyUnchangedProductionCheck() {
          calls.unchanged += 1;
          return { acceptedRevisionNumber: 1, syncCheckCount: 2 };
        },
        async applyIdenticalRawAttachmentCompletion(
          input: Readonly<Record<string, unknown>>,
          attachments: readonly Readonly<Record<string, unknown>>[],
        ) {
          calls.completion.push({ input, attachments });
          return {
            revisionNumber: 1,
            rawSha256: rawArtifact.sha256,
            assetsCreated: attachments.length,
            relationsCreated: attachments.length,
            syncCheckCount: 2,
          };
        },
        async applyRejectedProductionCandidate() {
          return {};
        },
        async exportDatabase() {
          return exportedIndex.slice();
        },
      },
    },
    async currentIndexBytes() {
      return memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array();
    },
    async currentIndexSha256() {
      return sha256Bytes(
        memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array(),
      );
    },
    async replaceCanonicalIndex(value: Uint8Array) {
      memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, value);
    },
    async persistIndexMutation<T>(_id: string, mutate: () => Promise<T>) {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(
      _id: string,
      observeAcceptedBase: () => Promise<Record<string, unknown>>,
    ) {
      return {
        version: "test-coordinator",
        archiveUuid: "archive-r8-11",
        ownerId: "owner-r8-11",
        async runExclusive<T>(
          _expected: unknown,
          action: (context: unknown) => Promise<T>,
        ): Promise<T> {
          const guard = {
            async observeAcceptedBase() {
              return {
                writerCoordinationValidated: true as const,
                ...(await observeAcceptedBase()),
              };
            },
            async assertWriterLeaseHeld() {},
          };
          return action({
            guard,
            async assertHeld() {},
            async renew() {
              return {};
            },
          });
        },
      };
    },
    close() {},
  } as unknown as ProductionArchiveRuntime;

  const source = productionSource(liveCandidate);
  const inventory = await buildProductionImportInventory(source.result);
  const engine = createProductionCanonicalEngine({
    runtime,
    source,
    now: (() => {
      let tick = 0;
      return () =>
        new Date(Date.UTC(2026, 9, 14, 6, 12, tick++)).toISOString();
    })(),
    nowMs: (() => {
      let tick = 0;
      return () => tick++;
    })(),
    sleep: async () => {},
  });

  return {
    memory,
    calls,
    engine,
    inventory,
    liveCandidate,
    rawArtifact,
    priorBaseline,
    exportedIndex,
    imageRelpath,
  };
}

describe("BUG-R8-11 identical Raw attachment completion (engine)", () => {
  it("policy: identical Raw + missing attachments completes on the current revision; reject/hold preserve; changed Raw is not this path", () => {
    const route = (
      rawUnchanged: boolean,
      newAssetIds: readonly string[],
      comparisonDisposition: Parameters<
        typeof identicalRawAttachmentRoute
      >[0]["comparisonDisposition"],
    ) =>
      identicalRawAttachmentRoute({
        rawUnchanged,
        newAssetIds,
        comparisonDisposition,
      });
    expect([
      route(true, [], "SKIP_IDENTICAL"),
      route(true, ["provider:" + PDF], "PROCEED_INCREMENT"),
      route(true, ["provider:" + PDF], "PROCEED_REPAIR"),
      route(true, ["provider:" + PDF], "SKIP_IDENTICAL"),
      route(true, ["provider:" + PDF], "HOLD_UNCERTAIN"),
      route(true, ["provider:" + PDF], "REJECT_PRESERVE_ACCEPTED"),
      route(false, ["provider:" + PDF], "PROCEED_INCREMENT"),
      route(false, [], "SKIP_IDENTICAL"),
    ]).toEqual([
      "skip-unchanged",
      "complete-attachments-current-revision",
      "complete-attachments-current-revision",
      "complete-attachments-current-revision",
      "preserve-accepted",
      "preserve-accepted",
      "not-identical-raw",
      "not-identical-raw",
    ]);
  });

  it("Incremental Sync completes missing attachment binaries on the current revision without a Raw hash change", async () => {
    const s = await scenario();
    // Precondition: the candidate Raw really is byte-identical to accepted Raw.
    expect(s.liveCandidate.rawSha256).toBe(s.rawArtifact.sha256);
    expect(s.liveCandidate.assetReferences.map((r) => r.providerId)).toEqual([
      PDF,
      CSV,
      IMG,
    ]);

    const report = await runIncrementalSync(
      {
        runId: "run-r8-11",
        inventory: s.inventory,
        selectedConversationIds: [CONVERSATION_ID],
      },
      s.engine,
    );

    const execution = report.objectExecutions[0]!;
    expect(
      execution.kind === "engine-failure"
        ? execution.errorName + ": " + execution.errorMessage
        : "engine-result",
    ).toBe("engine-result");
    expect(report.summary).toEqual({
      selected: 1,
      engineResults: 1,
      engineFailures: 0,
      committed: 0,
      unchanged: 1,
      rejected: 0,
      unavailable: 0,
      skipped: 0,
      failed: 0,
    });
    expect(execution).toMatchObject({
      kind: "engine-result",
      result: {
        terminalDisposition: "UNCHANGED",
        comparisonDisposition: "SKIP_IDENTICAL",
        transactionState: null,
        outputState: "PRESERVED",
        indexState: "UPDATED",
        verificationState: "PASS",
        commitId: null,
      },
    });
    if (execution.kind !== "engine-result") {
      throw new Error("unreachable");
    }
    expect(execution.result.evidenceIds).toEqual([
      "IDENTICAL_RAW_ATTACHMENT_COMPLETION",
      "DETERMINISTIC_CANONICAL_RAW_HASH_MATCH",
      "ATTACHMENTS_COMPLETED:2",
    ]);

    // No changed revision was attempted; the ledger rule was never hit.
    expect(s.calls.changed).toBe(0);
    expect(s.calls.unchanged).toBe(0);
    expect(s.calls.completion).toHaveLength(1);
    const completion = s.calls.completion[0]!;
    expect(completion.input).toMatchObject({
      conversationId: CONVERSATION_ID,
      runId: "run-r8-11",
      candidateRawSha256: s.rawArtifact.sha256,
      revisionNumber: 1,
      classification: "identical-raw-attachment-completion",
    });
    expect(
      completion.attachments.map((b) => [
        b["providerId"],
        b["revisionNumber"],
        b["relpath"],
        b["byteSize"],
        b["sha256"],
      ]),
    ).toEqual([
      [
        PDF,
        1,
        ROOT + "/Attachments/attachment_fake-invoice.pdf",
        ENTRY_BYTES["live/" + PDF + ".pdf"]!.byteLength,
        sha256Bytes(ENTRY_BYTES["live/" + PDF + ".pdf"]!),
      ],
      [
        CSV,
        1,
        ROOT + "/Attachments/attachment_fake-table.csv",
        ENTRY_BYTES["live/" + CSV + ".csv"]!.byteLength,
        sha256Bytes(ENTRY_BYTES["live/" + CSV + ".csv"]!),
      ],
    ]);

    // Binaries are on disk with exact bytes; existing image untouched.
    expect(
      s.memory.getFile(ROOT + "/Attachments/attachment_fake-invoice.pdf"),
    ).toEqual(ENTRY_BYTES["live/" + PDF + ".pdf"]);
    expect(
      s.memory.getFile(ROOT + "/Attachments/attachment_fake-table.csv"),
    ).toEqual(ENTRY_BYTES["live/" + CSV + ".csv"]);
    expect(s.memory.getFile(s.imageRelpath)).toEqual(
      ENTRY_BYTES["live/" + IMG + ".png"],
    );

    // Same accepted Raw/Normalized; no retained revision, no transaction.
    for (const artifact of s.priorBaseline.artifacts) {
      expect(
        s.memory.getFile(ROOT + "/" + artifact.relativePath),
      ).toEqual(artifact.bytes);
    }
    expect(
      s.memory.getFile(
        ROOT + "/Revisions/Revision 0001/Raw Conversation.json",
      ),
    ).toBeUndefined();
    expect(s.memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(
      s.exportedIndex,
    );
  });
});
