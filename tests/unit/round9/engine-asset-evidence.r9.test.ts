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
 * Round 9 copy of the R8-15 engine fixture, used for a FIRST acceptance.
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

const CONVERSATION_ID = "conversation-r9-assets";
const IMG = "file_00000000111111111111111111111111";
const PDF = "file_00000000222222222222222222222222";
const CSV = "file_00000000333333333333333333333333";
const GEN = "file_00000000444444444444444444444444";
const GENJ = "file_00000000555555555555555555555555";
const ROOT = "General/Attach Completion";
const encoder = new TextEncoder();

const ENTRY_BYTES: Readonly<Record<string, Uint8Array>> = Object.freeze({
  // A real 2x2 PNG so the DOCX can embed it.
  ["live/" + IMG + ".png"]: new Uint8Array(Buffer.from("89504e470d0a1a0a0000000d4948445200000002000000020806000000f4783dd40000000d49444154789c63f8cfc0f01f000502020055c7ba1b0000000049454e44ae426082", "hex")),
  ["live/" + PDF + ".pdf"]: encoder.encode("%PDF-1.4 fake invoice r8-11\n"),
  ["live/" + CSV + ".csv"]: encoder.encode("id,color\n1,red\n"),
  // BUG-R8-15: generated images are nameless, extensionless live entries.
  ["live/" + GEN]: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]),
  ["live/" + GENJ]: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7]),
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
                size_bytes: 70,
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
          content: {
            content_type: "multimodal_text",
            parts: [
              { content_type: "image_asset_pointer", asset_pointer: "sediment://" + GEN },
              { content_type: "image_asset_pointer", asset_pointer: "sediment://" + GENJ },
              "fake answer",
            ],
          },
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


async function firstAcceptance() {
  const candidate = candidateFor(record(true));
  const memory = new MemoryFileSystemAccess();
  memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, new Uint8Array([1, 2, 3]));
  const initial: Array<{ readonly input: Readonly<Record<string, unknown>>; readonly attachments: readonly Readonly<Record<string, unknown>>[] }> = [];
  const runtime = {
    version: "production-runtime-1",
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    rootHandle: memory.root,
    archiveUuid: "archive-r9",
    ownerId: "owner-r9",
    pathBudget: { archiveRootAbsoluteLength: 0, maxAbsolutePathLength: 240, maxSegmentLength: 96, collisionSuffixReserve: 20 },
    worker: {
      client: {
        async productionConversationState() { return null; },
        async productionConversationAttachments() { return []; },
        async productionAttachmentState() { return null; },
        async hierarchy() { return []; },
        async applyInitialProductionAcceptance(input: Readonly<Record<string, unknown>>, attachments: readonly Readonly<Record<string, unknown>>[]) {
          initial.push({ input, attachments: attachments ?? [] });
          return { revisionNumber: 1, transactionState: "COMMITTED", assetsCreated: 0, relationsCreated: 0 };
        },
        async applyRejectedProductionCandidate() { return {}; },
        async exportDatabase() { return new Uint8Array([9, 8, 7]); },
      },
    },
    async currentIndexBytes() { return memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array(); },
    async currentIndexSha256() { return sha256Bytes(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array()); },
    async replaceCanonicalIndex(value: Uint8Array) { memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, value); },
    async persistIndexMutation<T>(_id: string, mutate: () => Promise<T>) { return mutate(); },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(_id: string, observeAcceptedBase: () => Promise<Record<string, unknown>>) {
      return {
        version: "test-coordinator", archiveUuid: "archive-r9", ownerId: "owner-r9",
        async runExclusive<T>(_expected: unknown, action: (context: unknown) => Promise<T>): Promise<T> {
          const guard = {
            async observeAcceptedBase() { return { writerCoordinationValidated: true as const, ...(await observeAcceptedBase()) }; },
            async assertWriterLeaseHeld() {},
          };
          return action({ guard, async assertHeld() {}, async renew() { return {}; } });
        },
      };
    },
    close() {},
  } as unknown as ProductionArchiveRuntime;
  const source = productionSource(candidate);
  const inventory = await buildProductionImportInventory(source.result);
  let tick = 0;
  const engine = createProductionCanonicalEngine({
    runtime, source,
    now: () => new Date(Date.UTC(2026, 9, 17, 6, 0, tick++)).toISOString(),
    nowMs: () => tick++,
    sleep: async () => {},
  });
  const report = await runIncrementalSync({ runId: "run-r9-assets", inventory, selectedConversationIds: [CONVERSATION_ID] }, engine);
  return { memory, report, initial };
}

describe("BUG-R9-07/08 transcripts carry stored attachment evidence (engine, first acceptance)", () => {
  it("links, sizes, hashes and embeds the stored files", async () => {
    const { memory, report } = await firstAcceptance();
    const execution = report.objectExecutions[0]!;
    expect(execution.kind === "engine-failure" ? execution.errorName + ": " + execution.errorMessage : "engine-result").toBe("engine-result");
    const md = new TextDecoder().decode(memory.getFile(ROOT + "/Conversation - Full Fidelity.md"));
    const png = ENTRY_BYTES["live/" + IMG + ".png"]!;
    const pdf = ENTRY_BYTES["live/" + PDF + ".pdf"]!;
    for (const line of [
      "- Stored file: [Generated image 1.png](Attachments/Generated%20image%201.png)",
      "- Original name: `Generated image 1.png`",
      "- Byte size: " + String(png.byteLength),
      "- SHA-256: `" + sha256Bytes(png) + "`",
      "- Stored file: [fake-invoice.pdf](Attachments/fake-invoice.pdf)",
      "- Byte size: 28",
      "- SHA-256: `" + sha256Bytes(pdf) + "`",
      "- Product build: `dev`",
    ]) {
      expect(md, line).toContain(line);
    }
    expect(md).not.toContain("SHA-256: unavailable");
    // Output Set v2 (spec 05 43.1): the Full Fidelity DOCX is retired and never produced.
    expect(memory.getFile(ROOT + "/Conversation - Full Fidelity.docx")).toBeUndefined();
    const docx = memory.getFile(ROOT + "/Conversation.docx")!;
    const JSZip = (await import("jszip")).default;
    const zip = await JSZip.loadAsync(docx);
    const media = Object.keys(zip.files).filter((name) => name.startsWith("word/media/"));
    expect(media.length).toBeGreaterThan(0);
    const xml = await zip.file("word/document.xml")!.async("string");
    // Reading copy (43.1): attachment cards name the file and size; the forensic
    // stored-file/hash evidence lives in Conversation - Full Fidelity.md (asserted above).
    const text = xml.replace(/<[^>]+>/gu, "");
    expect(text).toContain("fake-invoice.pdf");
    expect(text).toContain("PDF · 28 bytes");
    expect(text).not.toContain("Stored file:");
    expect(text).not.toContain("SHA-256");
    expect(xml).toContain("<w:drawing>");
  });
});
