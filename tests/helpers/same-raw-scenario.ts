import { expect } from "vitest";

import {
  createProductionCanonicalEngine,
  type ProductionCanonicalSource,
} from "../../src/application/production-canonical-engine.js";
import type {
  ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  buildProductionImportInventory,
} from "../../src/application/production-source.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  normalizeProviderConversationRecord,
  type OfficialExportAssetCatalogEntry,
  type OfficialExportIngestionResult,
} from "../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
} from "../../src/ingest/source-trust.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  RevisionLedgerError,
} from "../../src/index/revision-ledger.js";
import {
  buildRawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "./memory-file-system-access.js";

/**
 * Same-Raw routing scenario. Fake ids and bytes only. The worker double mirrors
 * the real T007 rule: a changed acceptance whose Raw hash equals the accepted
 * Raw hash throws ACCEPTED_HASH_UNCHANGED.
 */

export const CONVERSATION_ID = "conversation-same-raw";
export const IMG = "file_00000000111111111111111111111111";
export const PDF = "file_00000000222222222222222222222222";
export const CSV = "file_00000000333333333333333333333333";
export const ROOT = "General/Same Raw";
const encoder = new TextEncoder();

export const ENTRY_BYTES: Readonly<Record<string, Uint8Array>> =
  Object.freeze({
    ["live/" + IMG + ".png"]: new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
    ["live/" + PDF + ".pdf"]: encoder.encode("%PDF-1.4 fake invoice same-raw\n"),
    ["live/" + CSV + ".csv"]: encoder.encode("id,color\n1,red\n"),
  });

const CATALOG: readonly OfficialExportAssetCatalogEntry[] = Object.freeze(
  Object.keys(ENTRY_BYTES).map((path) =>
    Object.freeze({ path, uncompressedSize: null, compressedSize: null }),
  ),
);

function record(appendMessage = false): Record<string, unknown> {
  const value = {
    id: CONVERSATION_ID,
    conversation_id: CONVERSATION_ID,
    title: "Same Raw",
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
          metadata: {
            attachments: [
              {
                id: PDF,
                mime_type: "application/pdf",
                name: "fake-invoice.pdf",
                size: ENTRY_BYTES["live/" + PDF + ".pdf"]!.byteLength,
              },
              {
                id: CSV,
                mime_type: "text/csv",
                name: "fake-table.csv",
                size: ENTRY_BYTES["live/" + CSV + ".csv"]!.byteLength,
              },
            ],
          },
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
  } as Record<string, any>;
  if (appendMessage) {
    value["mapping"]["assistant"]["children"] = ["u3"];
    value["mapping"]["u3"] = {
      id: "u3",
      parent: "assistant",
      children: [],
      message: {
        id: "message-u3",
        author: { role: "user" },
        create_time: 1_700_000_004,
        content: { content_type: "text", parts: ["fake follow-up question"] },
      },
    };
    value["current_node"] = "u3";
    value["update_time"] = 1_700_000_020;
  }
  return value;
}

function candidateFor(value: Record<string, unknown>) {
  return normalizeProviderConversationRecord(value, {
    sourcePath: "conversations.json",
    sourceRef: "same-raw-fixture",
    sourceFormat: "same-raw-fixture",
    producerType: "fixture",
    producerId: "same-raw-route",
    catalog: CATALOG,
  });
}

type Candidate = ReturnType<typeof candidateFor>;

function productionSource(candidate: Candidate): ProductionCanonicalSource {
  const result: OfficialExportIngestionResult = Object.freeze({
    sourceKind: "conversations-json",
    sourceRef: "same-raw-fixture",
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

export interface SameRawScenarioOptions {
  /** true: accepted index already holds all three attachments. */
  readonly assetsAccepted: boolean;
  /**
   * "canonical": Raw is the canonical-JSON object (stored hash equals the
   * candidate canonical hash). "bytes": Raw is the original served bytes, so
   * the stored hash differs from candidate.rawSha256 (the QA shape).
   */
  readonly rawMode: "canonical" | "bytes";
  /**
   * bytes mode only: serve the candidate with differently formatted bytes
   * (Lane D formatting-only resync) so the stored-bytes hash differs.
   */
  readonly candidateFormatting?: "same" | "reformatted";
  /** canonical mode only: the live candidate carries one appended message. */
  readonly appendMessage?: boolean;
}

export async function sameRawScenario(options: SameRawScenarioOptions) {
  const baseCandidate = candidateFor(record());
  const prettyBytes = encoder.encode(
    JSON.stringify(baseCandidate.rawSource, null, 2) + "\n",
  );
  const compactBytes = encoder.encode(
    JSON.stringify(baseCandidate.rawSource),
  );
  const acceptedRawSource =
    options.rawMode === "bytes"
      ? ({ authority: "original-bytes", bytes: prettyBytes } as const)
      : ({
          authority: "canonical-object",
          value: baseCandidate.rawSource,
        } as const);
  const liveCandidate: Candidate =
    options.appendMessage === true
      ? candidateFor(record(true))
      : options.rawMode === "bytes"
      ? ({
          ...baseCandidate,
          originalRawBytes:
            options.candidateFormatting === "reformatted"
              ? compactBytes
              : prettyBytes,
        } as Candidate)
      : baseCandidate;

  const priorNormalizerView = candidateFor(record());
  const priorBaseline = await buildRawNormalizedBaseline({
    raw: acceptedRawSource,
    normalized: priorNormalizerView.normalized,
  });
  const rawArtifact = priorBaseline.artifacts.find((a) => a.role === "raw")!;
  const priorNormalized = priorBaseline.artifacts.find(
    (a) => a.role === "normalized",
  )!;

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

  const acceptedAsset = (
    id: string,
    name: string,
    mime: string,
    relpath: string,
    bytes: Uint8Array,
  ) =>
    Object.freeze({
      assetId: "provider:" + id,
      providerId: id,
      fallbackIdentity: null,
      displayName: name,
      mimeType: mime,
      byteSize: bytes.byteLength,
      sha256: sha256Bytes(bytes),
      relpath,
      firstSeenAt: "2026-10-14T05:00:00.000Z",
      integrityState: "VERIFIED",
    });
  const acceptedImage = acceptedAsset(
    IMG,
    IMG + ".png",
    "image/png",
    imageRelpath,
    imageBytes,
  );
  const acceptedAssets = [acceptedImage];
  if (options.assetsAccepted) {
    const pdfBytes = ENTRY_BYTES["live/" + PDF + ".pdf"]!;
    const csvBytes = ENTRY_BYTES["live/" + CSV + ".csv"]!;
    const pdfRel = ROOT + "/Attachments/fake-invoice.pdf";
    const csvRel = ROOT + "/Attachments/fake-table.csv";
    memory.setFile(pdfRel, pdfBytes);
    memory.setFile(csvRel, csvBytes);
    acceptedAssets.push(
      acceptedAsset(PDF, "fake-invoice.pdf", "application/pdf", pdfRel, pdfBytes),
      acceptedAsset(CSV, "fake-table.csv", "text/csv", csvRel, csvBytes),
    );
  }

  const calls = {
    changed: 0,
    unchanged: [] as Array<Readonly<Record<string, unknown>>>,
    rejected: [] as Array<Readonly<Record<string, unknown>>>,
    completion: [] as Array<{
      readonly input: Readonly<Record<string, unknown>>;
      readonly attachments: readonly Readonly<Record<string, unknown>>[];
    }>,
  };

  const runtime = {
    version: "production-runtime-1",
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    rootHandle: memory.root,
    archiveUuid: "archive-same-raw",
    ownerId: "owner-same-raw",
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
            assetCount: acceptedAssets.length,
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
          return acceptedAssets.map((asset) => ({
            ...asset,
            sourceMessageId: null,
            sourceEventPath:
              "sediment://" + asset.providerId,
            occurrenceOrdinal: 0,
          }));
        },
        async productionAttachmentState(assetId: string) {
          return (
            acceptedAssets.find((asset) => asset.assetId === assetId) ?? null
          );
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
        async applyUnchangedProductionCheck(
          input: Readonly<Record<string, unknown>>,
        ) {
          calls.unchanged.push(input);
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
        async applyRejectedProductionCandidate(
          input: Readonly<Record<string, unknown>>,
        ) {
          calls.rejected.push(input);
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
        archiveUuid: "archive-same-raw",
        ownerId: "owner-same-raw",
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

  if (options.appendMessage === true) {
    expect(liveCandidate.rawSha256).not.toBe(rawArtifact.sha256);
  } else if (options.rawMode === "canonical") {
    expect(liveCandidate.rawSha256).toBe(rawArtifact.sha256);
  } else {
    // The QA shape: stored bytes hash differs from the canonical-JSON hash.
    expect(liveCandidate.rawSha256).not.toBe(rawArtifact.sha256);
  }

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
    runtime,
  };
}
