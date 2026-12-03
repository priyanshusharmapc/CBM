import { describe, expect, it } from "vitest";

import {
  LEGACY_CONVERSATION_ATTACHMENT_PREFIX,
  PROJECT_ATTACHMENT_PREFIX,
  archiveAbsolutePathLength,
  generatedAttachmentFilename,
  planArchiveLayout,
  planConversationAttachmentPath,
  sanitizeFilesystemSegment,
  type ArchivePathBudget,
} from "../../src/archive/path-planner.js";
import { PORTABLE_PRODUCTION_PATH_BUDGET } from "../../src/application/production-archive-runtime.js";
import { runIncrementalSync } from "../../src/application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
  type ProductionCanonicalSource,
} from "../../src/application/production-canonical-engine.js";
import type { ProductionArchiveRuntime } from "../../src/application/production-archive-runtime.js";
import { buildProductionImportInventory } from "../../src/application/production-source.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  normalizeProviderConversationRecord,
  type OfficialExportAssetCatalogEntry,
  type OfficialExportIngestionResult,
} from "../../src/ingest/official-export.js";
import { assessOfficialExportIngestion } from "../../src/ingest/source-trust.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { conversationIdentity, projectIdentity, projectSourceIdentity } from "../../src/domain/identity.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const BUDGET = PORTABLE_PRODUCTION_PATH_BUDGET;

function plannedNames(names: readonly string[], budget: ArchivePathBudget = BUDGET): readonly string[] {
  return planArchiveLayout({
    budget,
    generalConversations: [
      {
        identity: conversationIdentity("conv-names"),
        originalTitle: "Cap",
        attachmentOriginalFilenames: names,
      },
    ],
  }).generalConversations[0]!.attachments.map((item) => item.storedName);
}

describe("spec 05 section 43.8 conversation attachment names", () => {
  it("stores the original basename with no product prefix and no provider id", () => {
    expect(plannedNames(["report.pdf", "photo.png"])).toEqual(["report.pdf", "photo.png"]);
    expect(planConversationAttachmentPath({
      conversationRoot: "General/Cap",
      originalFilename: "file_00000000aaaaaaaaaaaaaaaaaaaaaaaa",
      budget: BUDGET,
    }).storedName).toBe("file_00000000aaaaaaaaaaaaaaaaaaaaaaaa");
    expect(LEGACY_CONVERSATION_ATTACHMENT_PREFIX).toBe("attachment_");
  });

  it("suffixes later distinct copies before the extension, including case-only clashes", () => {
    expect(plannedNames(["notes.txt", "notes.txt", "notes.txt"])).toEqual([
      "notes.txt",
      "notes (2).txt",
      "notes (3).txt",
    ]);
    expect(plannedNames(["A.txt", "a.txt"])).toEqual(["A.txt", "a (2).txt"]);
  });

  it("sanitizes reserved names, trailing dots and spaces, forbidden characters, and over-long stems", () => {
    expect(sanitizeFilesystemSegment("CON")).toBe("_CON");
    expect(sanitizeFilesystemSegment("aux.txt")).toBe("_aux.txt");
    expect(sanitizeFilesystemSegment("notes.txt...")).toBe("notes.txt");
    expect(sanitizeFilesystemSegment("notes.txt   ")).toBe("notes.txt");
    expect(sanitizeFilesystemSegment('a<>:"/\\|?*b.txt')).toBe("a b.txt");
    expect(sanitizeFilesystemSegment("notes\u0001.txt")).toBe("notes .txt");
    const stored = plannedNames(["B".repeat(180) + ".pdf"])[0]!;
    const max = BUDGET.maxSegmentLength - BUDGET.collisionSuffixReserve;
    expect(stored.endsWith(".pdf")).toBe(true);
    expect(stored.length).toBe(max);
  });

  it("keeps the extension when a duplicate name already fills the leaf budget", () => {
    const tight: ArchivePathBudget = {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 180,
      maxSegmentLength: 40,
      collisionSuffixReserve: 0,
    };
    const [first, second, third] = plannedNames(
      ["B".repeat(80) + ".pdf", "B".repeat(80) + ".pdf", "B".repeat(80) + ".pdf"],
      tight,
    );
    expect(first).toBe("B".repeat(36) + ".pdf");
    expect(second).toBe("B".repeat(32) + " (2).pdf");
    expect(third).toBe("B".repeat(32) + " (3).pdf");
    for (const name of [first, second, third]) {
      const relative = `General/Cap/Attachments/${name}`;
      expect(name!.length).toBeLessThanOrEqual(tight.maxSegmentLength);
      expect(archiveAbsolutePathLength(relative, tight)).toBeLessThanOrEqual(tight.maxAbsolutePathLength);
    }
    const production = plannedNames(["B".repeat(180) + ".pdf", "B".repeat(180) + ".pdf"]);
    expect(production[0]!.endsWith(".pdf")).toBe(true);
    expect(production[1]).toBe(production[0]!.slice(0, -4) + " (2).pdf");
    expect(production[1]!.length).toBeLessThanOrEqual(BUDGET.maxSegmentLength);
  });

  it("names unnamed tool output and leaves project attachment prefixes unchanged", () => {
    expect(generatedAttachmentFilename("image", 1, ".png")).toBe("Generated image 1.png");
    expect(generatedAttachmentFilename("image", 3, ".jpg")).toBe("Generated image 3.jpg");
    expect(generatedAttachmentFilename("file", 2, ".pdf")).toBe("Generated file 2.pdf");
    const project = planArchiveLayout({
      budget: BUDGET,
      projects: [
        {
          identity: projectIdentity("project-1"),
          originalTitle: "Alpha",
          projectAttachmentOriginalFilenames: ["board.png"],
          projectSources: [
            { identity: projectSourceIdentity("source-1"), originalFilename: "notes.md" },
          ],
        },
      ],
    }).projects[0]!;
    expect(project.projectAttachments[0]?.storedName).toBe(`${PROJECT_ATTACHMENT_PREFIX}board.png`);
    expect(project.projectSources[0]?.storedName).toBe("notes.md");
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const PNG_2 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 2]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 3]);
const encoder = new TextEncoder();

function catalogOf(bytes: Readonly<Record<string, Uint8Array>>): readonly OfficialExportAssetCatalogEntry[] {
  return Object.keys(bytes).map((path) => Object.freeze({ path, uncompressedSize: null, compressedSize: null }));
}

async function acceptConversation(input: {
  readonly id: string;
  readonly title: string;
  readonly parts: readonly Record<string, unknown>[];
  readonly bytes: Readonly<Record<string, Uint8Array>>;
  readonly budget: ArchivePathBudget;
  readonly existing?: {
    readonly assetId: string;
    readonly relpath: string;
    readonly bytes: Uint8Array;
    readonly displayName: string;
  };
}): Promise<{ readonly memory: MemoryFileSystemAccess; readonly relpaths: ReadonlyMap<string, string> }> {
  const record = {
    id: input.id,
    conversation_id: input.id,
    title: input.title,
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: "assistant",
    mapping: {
      root: { id: "root", parent: null, children: ["user"], message: null },
      user: {
        id: "user",
        parent: "root",
        children: ["assistant"],
        message: {
          id: "message-user",
          author: { role: "user" },
          create_time: 1_700_000_001,
          content: { content_type: "multimodal_text", parts: input.parts },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: "message-assistant",
          author: { role: "assistant" },
          create_time: 1_700_000_002,
          content: { content_type: "text", parts: ["ok"] },
        },
      },
    },
  };
  const candidate = normalizeProviderConversationRecord(record, {
    sourcePath: "conversations.json",
    sourceRef: input.id,
    sourceFormat: "fixture",
    producerType: "fixture",
    producerId: "attachment-names",
    catalog: catalogOf(input.bytes),
  });
  const result: OfficialExportIngestionResult = Object.freeze({
    sourceKind: "conversations-json",
    sourceRef: input.id,
    sourceSha256: candidate.rawSha256,
    conversationShardPaths: Object.freeze(["conversations.json"]),
    candidates: Object.freeze([candidate]),
    assetCatalog: catalogOf(input.bytes),
    diagnostics: Object.freeze([]),
  });
  const source: ProductionCanonicalSource = Object.freeze({
    result,
    assessment: assessOfficialExportIngestion(result),
    discovery: Object.freeze({
      inventoryComplete: true,
      paginationComplete: true,
      detailTerminationProven: true,
      detailCompleteConversationIds: Object.freeze([input.id]),
      paginationRequired: false,
      paginationProofs: Object.freeze([]),
    }),
    async readEntryBytes(path: string) {
      const value = input.bytes[path];
      if (value === undefined) {
        throw new Error("missing fixture bytes: " + path);
      }
      return value.slice();
    },
  });
  const memory = new MemoryFileSystemAccess();
  memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, new Uint8Array([1]));
  if (input.existing !== undefined) {
    memory.setFile(input.existing.relpath, input.existing.bytes);
  }
  const stored: Array<{ readonly providerId: string; readonly relpath: string }> = [];
  const runtime = {
    version: "production-runtime-1",
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    rootHandle: memory.root,
    archiveUuid: "archive-names",
    ownerId: "owner-names",
    pathBudget: input.budget,
    worker: {
      client: {
        async productionConversationState() {
          return null;
        },
        async productionConversationAttachments() {
          return [];
        },
        async productionAttachmentState(assetId: string) {
          if (input.existing === undefined || assetId !== input.existing.assetId) {
            return null;
          }
          return {
            assetId,
            providerId: assetId.slice("provider:".length),
            fallbackIdentity: null,
            displayName: input.existing.displayName,
            mimeType: "text/plain",
            byteSize: input.existing.bytes.byteLength,
            sha256: sha256Bytes(input.existing.bytes),
            relpath: input.existing.relpath,
            firstSeenAt: "2026-10-04T00:00:00.000Z",
            integrityState: "VERIFIED",
          };
        },
        async hierarchy() {
          return [];
        },
        async applyInitialProductionAcceptance(
          _record: Readonly<Record<string, unknown>>,
          _derivatives: unknown,
          attachments: readonly Readonly<Record<string, unknown>>[] = [],
        ) {
          for (const attachment of attachments) {
            stored.push({
              providerId: String(attachment["providerId"]),
              relpath: String(attachment["relpath"]),
            });
          }
          return { revisionNumber: 1, transactionState: "COMMITTED", assetsCreated: stored.length, relationsCreated: stored.length };
        },
        async applyRejectedProductionCandidate() {
          return {};
        },
        async exportDatabase() {
          return new Uint8Array([2]);
        },
      },
    },
    async currentIndexBytes() {
      return memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array();
    },
    async currentIndexSha256() {
      return sha256Bytes(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array());
    },
    async replaceCanonicalIndex(value: Uint8Array) {
      memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, value);
    },
    async persistIndexMutation<T>(_id: string, mutate: () => Promise<T>) {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(_id: string, observeAcceptedBase: () => Promise<Record<string, unknown>>) {
      return {
        version: "test-coordinator",
        archiveUuid: "archive-names",
        ownerId: "owner-names",
        async runExclusive<T>(_expected: unknown, action: (context: unknown) => Promise<T>): Promise<T> {
          const guard = {
            async observeAcceptedBase() {
              return { writerCoordinationValidated: true as const, ...(await observeAcceptedBase()) };
            },
            async assertWriterLeaseHeld() {},
          };
          return action({ guard, async assertHeld() {}, async renew() { return {}; } });
        },
      };
    },
    close() {},
  } as unknown as ProductionArchiveRuntime;
  const engine = createProductionCanonicalEngine({
    runtime,
    source,
    now: () => "2026-10-04T00:00:00.000Z",
    nowMs: () => 0,
    sleep: async () => {},
  });
  const inventory = await buildProductionImportInventory(source.result);
  const report = await runIncrementalSync(
    { runId: "run-names", inventory, selectedConversationIds: [input.id] },
    engine,
  );
  const execution = report.objectExecutions[0]!;
  expect(execution.kind === "engine-failure" ? execution.errorName + ": " + execution.errorMessage : "ok").toBe("ok");
  return {
    memory,
    relpaths: new Map(stored.map((item) => [item.providerId, item.relpath])),
  };
}

describe("engine stores 43.8 names and keeps allocated paths", () => {
  it("stores original names, collision suffixes, and generated image numbers", async () => {
    const bytes = {
      "live/notes-1.txt": encoder.encode("one"),
      "live/notes-2.txt": encoder.encode("one"),
      "live/notes-3.txt": encoder.encode("three"),
      "live/photo.png": PNG,
      "live/gen-1": PNG,
      "live/gen-2": PNG_2,
      "live/gen-3": JPEG,
    };
    const file = (id: string, name: string) => ({
      content_type: "file",
      asset_pointer: "sediment://" + id,
      name,
    });
    const image = (id: string) => ({
      content_type: "image_asset_pointer",
      asset_pointer: "sediment://" + id,
    });
    const { memory, relpaths } = await acceptConversation({
      id: "conversation-names",
      title: "Cap",
      budget: BUDGET,
      bytes,
      parts: [
        file("notes-1", "notes.txt"),
        file("notes-2", "notes.txt"),
        file("notes-3", "notes.txt"),
        file("photo", "photo.png"),
        image("gen-1"),
        image("gen-2"),
        image("gen-3"),
      ],
    });
    expect(relpaths.get("notes-1")).toBe("General/Cap/Attachments/notes.txt");
    expect(relpaths.get("notes-2")).toBe("General/Cap/Attachments/notes (2).txt");
    expect(relpaths.get("notes-3")).toBe("General/Cap/Attachments/notes (3).txt");
    expect(relpaths.get("photo")).toBe("General/Cap/Attachments/photo.png");
    expect(relpaths.get("gen-1")).toBe("General/Cap/Attachments/Generated image 1.png");
    expect(relpaths.get("gen-2")).toBe("General/Cap/Attachments/Generated image 2.png");
    expect(relpaths.get("gen-3")).toBe("General/Cap/Attachments/Generated image 3.jpg");
    expect(memory.getFile("General/Cap/Attachments/notes.txt")).toEqual(encoder.encode("one"));
    expect(memory.getFile("General/Cap/Attachments/notes (2).txt")).toEqual(encoder.encode("one"));
    expect(memory.getFile("General/Cap/Attachments/Generated image 1.png")).toEqual(PNG);
    expect([...relpaths.values()].some((path) => path.includes("attachment_"))).toBe(false);
  });

  it("shortens a full-budget duplicate stem and does not rename a legacy file", async () => {
    const tight: ArchivePathBudget = {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 180,
      maxSegmentLength: 40,
      collisionSuffixReserve: 0,
    };
    const longName = "B".repeat(80) + ".pdf";
    const legacyBytes = encoder.encode("legacy");
    const legacyPath = "General/Cap/Attachments/attachment_legacy.txt";
    const bytes = {
      "live/long-1.pdf": encoder.encode("%PDF-1 one"),
      "live/long-2.pdf": encoder.encode("%PDF-2 two"),
      "live/legacy.txt": legacyBytes,
      "live/photo.png": PNG,
    };
    const { memory, relpaths } = await acceptConversation({
      id: "conversation-budget",
      title: "Cap",
      budget: tight,
      bytes,
      existing: {
        assetId: "provider:legacy",
        relpath: legacyPath,
        bytes: legacyBytes,
        displayName: "legacy.txt",
      },
      parts: [
        { content_type: "file", asset_pointer: "sediment://long-1", name: longName },
        { content_type: "file", asset_pointer: "sediment://long-2", name: longName },
        { content_type: "file", asset_pointer: "sediment://legacy", name: "legacy.txt" },
        { content_type: "file", asset_pointer: "sediment://photo", name: "photo.png" },
      ],
    });
    expect(relpaths.get("long-1")).toBe("General/Cap/Attachments/" + "B".repeat(36) + ".pdf");
    expect(relpaths.get("long-2")).toBe("General/Cap/Attachments/" + "B".repeat(32) + " (2).pdf");
    expect(relpaths.get("legacy")).toBe(legacyPath);
    expect(relpaths.get("photo")).toBe("General/Cap/Attachments/photo.png");
    expect(memory.getFile(legacyPath)).toEqual(legacyBytes);
    expect(memory.getFile("General/Cap/Attachments/photo.png")).toEqual(PNG);
    expect(memory.getFile(String(relpaths.get("long-2")))).toEqual(encoder.encode("%PDF-2 two"));
  });
});
