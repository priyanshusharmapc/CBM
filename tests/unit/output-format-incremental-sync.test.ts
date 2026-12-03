import { describe, expect, it } from "vitest";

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
  type OfficialExportIngestionResult,
} from "../../src/ingest/official-export.js";
import { assessOfficialExportIngestion } from "../../src/ingest/source-trust.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import { FULL_FIDELITY_DOCX_FILENAME } from "../../src/render/structural-docx.js";
import { OUTPUT_FORMAT_VERSION } from "../../src/domain/output-format-version.js";
import { refreshArchiveOutputFormats } from "../../src/application/output-format-refresh.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const CONVERSATION_ID = "conv-format-sync";
const ROOT = "General/Format sync";
const PROJECT_ID = "g-p-format-project";
const PROJECT_TITLE = "Stored Project Title";

describe("incremental sync output format refresh", () => {
  async function sync(
    formatVersion: number | null,
    options: {
      readonly servedBytes?: boolean;
      readonly legacyCanonicalBytes?: boolean;
      readonly project?: boolean;
      readonly explicitRefresh?: boolean;
      /** The user prompt carries one provider attachment (file-1, notes.txt). */
      readonly attachmentRows?: readonly Record<string, unknown>[];
    } = {},
  ) {
    const record = {
      id: CONVERSATION_ID,
      conversation_id: CONVERSATION_ID,
      title: "Format sync",
      ...(options.project === true ? { project_id: PROJECT_ID } : {}),
      create_time: 1_700_000_000,
      update_time: 1_700_000_010,
      current_node: "assistant",
      mapping: {
        root: { id: "root", parent: null, message: null, children: ["user"] },
        user: {
          id: "user",
          parent: "root",
          children: ["assistant"],
          message: {
            id: "message-user",
            author: { role: "user" },
            create_time: 1_700_000_001,
            content: { content_type: "text", parts: ["Keep this prompt."] },
            ...(options.attachmentRows === undefined
              ? {}
              : {
                  metadata: {
                    attachments: [{ id: "file-1", name: "notes.txt", mime_type: "text/plain", size: 4 }],
                  },
                }),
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
            content: { content_type: "text", parts: ["Keep this answer."] },
          },
        },
      },
    };
    const candidate = normalizeProviderConversationRecord(record, {
      sourcePath: "conversations.json",
      sourceRef: "format-sync",
      sourceFormat: "format-sync",
      producerType: "fixture",
      producerId: "format-sync",
    });
    // With servedBytes the ACCEPTED Raw is the original served bytes
    // (pretty-printed here); the candidate detail is the same record
    // formatted differently (canonical JSON), so its Raw hash differs.
    const servedRawBytes = new TextEncoder().encode(
      JSON.stringify(record, null, 2) + "\n",
    );
    const baseline = await buildRawNormalizedBaseline({
      raw:
        options.servedBytes === true
          ? { authority: "original-bytes", bytes: servedRawBytes }
          : options.legacyCanonicalBytes === true
            ? { authority: "canonical-object-stored-bytes", bytes: servedRawBytes }
            : { authority: "canonical-object", value: candidate.rawSource },
      normalized: candidate.normalized,
    });
    const raw = baseline.artifacts.find((item) => item.role === "raw");
    const normalized = baseline.artifacts.find((item) => item.role === "normalized");
    if (options.servedBytes === true || options.legacyCanonicalBytes === true) {
      expect(raw?.sha256).not.toBe(candidate.rawSha256);
    } else {
      expect(raw?.sha256).toBe(candidate.rawSha256);
    }
    const memory = new MemoryFileSystemAccess();
    for (const artifact of baseline.artifacts) {
      memory.setFile(ROOT + "/" + artifact.relativePath, artifact.bytes);
    }
    memory.setFile(
      ROOT + "/Conversation.md",
      new TextEncoder().encode("STALE LEGACY MARKDOWN\n"),
    );
    memory.setFile(
      ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME,
      new TextEncoder().encode("legacy docx"),
    );
    memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, new Uint8Array([1, 2, 3, 4]));

    let detailReads = 0;
    let changed = 0;
    let bindings = 0;
    const result: OfficialExportIngestionResult = Object.freeze({
      sourceKind: "conversations-json",
      sourceRef: "format-sync",
      sourceSha256: candidate.rawSha256,
      conversationShardPaths: Object.freeze(["conversations.json"]),
      candidates: Object.freeze([candidate]),
      assetCatalog: Object.freeze([]),
      diagnostics: Object.freeze([]),
    });
    const source: ProductionCanonicalSource = Object.freeze({
      result,
      assessment: assessOfficialExportIngestion(result),
      discovery: Object.freeze({
        inventoryComplete: true,
        paginationComplete: true,
        detailTerminationProven: true,
        detailCompleteConversationIds: Object.freeze([CONVERSATION_ID]),
        paginationRequired: false,
        paginationProofs: Object.freeze([]),
      }),
      async readEntryBytes() {
        detailReads += 1;
        throw new Error("detail re-download is not part of format refresh");
      },
    });
    const runtime = {
      version: "production-runtime-1",
      filesystem: new FileSystemAccessArchiveAdapter(memory.root),
      rootHandle: memory.root,
      archiveUuid: "archive-format-sync",
      ownerId: "owner-format-sync",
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
              projectId: options.project === true ? PROJECT_ID : null,
              displayTitle: candidate.displayTitle,
              canonicalRelpath: ROOT + "/",
              sourceScope: "general",
              currentRevision: 1,
              currentRawSha256: raw?.sha256 ?? candidate.rawSha256,
              currentNormalizedSha256: normalized?.sha256 ?? null,
              outputFormatVersion: formatVersion,
              completenessState: "COMPLETE",
              status: "ACCEPTED",
              sourceFingerprint: candidate.sourceFingerprint,
              sourceClass: "structured-complete",
              sourceObservedAt: candidate.observedAt,
              rawRelpath: ROOT + "/Raw Conversation.json",
              messageCount: 2,
              exchangeCount: 1,
              assetCount: 0,
              metrics: {
                syncCheckCount: 1,
                acceptedRevisionNumber: 1,
                incrementCount: 0,
                repairCount: 0,
                rejectedCandidateCount: 0,
              },
            };
          },
          async hierarchy() {
            return [
              ...(options.project === true
                ? [
                    {
                      node_type: "project",
                      canonical_id: PROJECT_ID,
                      canonical_relpath: "Projects/" + PROJECT_TITLE + "/",
                      display_name: PROJECT_TITLE,
                    },
                  ]
                : []),
              {
                node_type: "conversation",
                canonical_id: CONVERSATION_ID,
                canonical_relpath: ROOT + "/",
                display_name: candidate.displayTitle,
              },
            ];
          },
          async productionConversationAttachments() {
            return options.attachmentRows ?? [];
          },
          async productionAttachmentState() {
            return null;
          },
          async applyChangedProductionAcceptance() {
            changed += 1;
            throw new Error("format refresh must not create a revision");
          },
          async applyCurrentOutputBindings(binding: {
            readonly candidateRevision: number;
          }) {
            bindings += 1;
            expect(binding.candidateRevision).toBe(1);
          },
          async applyUnchangedProductionCheck() {
            return { acceptedRevisionNumber: 1, syncCheckCount: 2 };
          },
          async exportDatabase() {
            return new Uint8Array([9, 8, 7, 6]);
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
      async reloadWorkerFromCanonicalIndex() {},
      createCoordinator(
        _id: string,
        observeAcceptedBase: () => Promise<Record<string, unknown>>,
      ) {
        return {
          async runExclusive<T>(
            _expected: unknown,
            action: (context: {
              guard: unknown;
              assertHeld: () => Promise<void>;
            }) => Promise<T>,
          ) {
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
            });
          },
        };
      },
      close() {},
    } as unknown as ProductionArchiveRuntime;

    if (options.explicitRefresh === true) {
      const report = await refreshArchiveOutputFormats({
        runtime,
        operationId: "op-format-explicit",
        now: () => "2026-12-01T12:00:00.000Z",
      });
      expect(report).toMatchObject({ refreshed: 1, failed: 0 });
    } else {
      const inventory = await buildProductionImportInventory(source.result);
      const engine = createProductionCanonicalEngine({
        runtime,
        source,
        now: () => "2026-12-01T12:00:00.000Z",
        nowMs: () => 0,
        sleep: async () => {},
      });
      const report = await runIncrementalSync(
        {
          runId: "run-format-sync",
          inventory,
          selectedConversationIds: [CONVERSATION_ID],
        },
        engine,
      );
    const execution = report.objectExecutions[0];
      expect(
        execution?.kind === "engine-failure"
          ? execution.errorName + ": " + execution.errorMessage
          : execution?.kind,
      ).toBe("engine-result");
      expect(report.summary.unchanged).toBe(1);
      expect(report.summary.committed).toBe(0);
      expect(report.summary.failed).toBe(0);

    }
    expect(memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(raw?.bytes);
    return { bindings, detailReads, changed, memory, rawBytes: raw?.bytes };
  }

  it("regenerates an unchanged conversation locally without a new revision or a detail re-download", async () => {
    const result = await sync(1);
    expect(result.bindings).toBe(1);
    expect(result.detailReads).toBe(0);
    expect(result.changed).toBe(0);
    expect(
      new TextDecoder().decode(result.memory.getFile(ROOT + "/Conversation.md")),
    ).not.toBe("STALE LEGACY MARKDOWN\n");
    expect(result.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME)).toBeUndefined();
  });

  it("regenerates from the accepted served Raw when the candidate detail is formatted differently", async () => {
    const result = await sync(null, { servedBytes: true });
    expect(result.bindings).toBe(1);
    expect(result.detailReads).toBe(0);
    expect(result.changed).toBe(0);
    expect(
      new TextDecoder().decode(result.memory.getFile(ROOT + "/Conversation.md")),
    ).not.toBe("STALE LEGACY MARKDOWN\n");
    expect(result.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME)).toBeUndefined();
  });

  for (const explicitRefresh of [false, true]) {
    it(
      "refreshes legacy pretty-printed canonical-object Raw byte-for-byte without a revision (" +
        (explicitRefresh ? "explicit Refresh" : "unchanged Sync") +
        ")",
      async () => {
        const result = await sync(null, {
          legacyCanonicalBytes: true,
          explicitRefresh,
        });
        expect(result.bindings).toBe(1);
        expect(result.detailReads).toBe(0);
        expect(result.changed).toBe(0);
        expect(result.rawBytes).toBeDefined();
        expect(
          result.memory.getFile(ROOT + "/Raw Conversation.json"),
        ).toEqual(result.rawBytes);
        const record = JSON.parse(
          new TextDecoder().decode(result.memory.getFile(ROOT + "/_record.json")),
        ) as { raw: Record<string, unknown> };
        const normalized = JSON.parse(
          new TextDecoder().decode(
            result.memory.getFile(ROOT + "/Normalized Conversation.json"),
          ),
        ) as { conversation: { source: Record<string, unknown> } };
        const storedHash = sha256Bytes(result.rawBytes!);
        expect(record.raw.byteAuthority).toBe("canonical-object");
        expect(record.raw.originalByteSha256).toBeNull();
        expect(record.raw.sha256).toBe(storedHash);
        expect(record.raw.canonicalObjectSha256).toBe(storedHash);
        expect(normalized.conversation.source.byteAuthority).toBe(
          "canonical-object",
        );
        expect(normalized.conversation.source.rawSha256).toBe(storedHash);
        expect(
          new TextDecoder().decode(
            result.memory.getFile(ROOT + "/Conversation.md"),
          ),
        ).not.toBe("STALE LEGACY MARKDOWN\n");
        expect(
          result.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME),
        ).toBeUndefined();
      },
    );
  }

  const attachmentRow = (relpath: string, integrityState: string) => ({
    providerId: "file-1",
    relpath: ROOT + "/" + relpath,
    displayName: "notes.txt",
    mimeType: "text/plain",
    byteSize: 4,
    sha256: "ab".repeat(32),
    integrityState,
  });

  it("explicit Refresh links an attachment to its accepted stored file", async () => {
    const result = await sync(null, {
      explicitRefresh: true,
      attachmentRows: [attachmentRow("Attachments/notes.txt", "VERIFIED")],
    });
    expect(result.bindings).toBe(1);
    expect(
      new TextDecoder().decode(result.memory.getFile(ROOT + "/Conversation.md")),
    ).toContain("](Attachments/notes.txt)");
  });

  it("explicit Refresh renders the VERIFIED attachment row even when an unverified row for the same provider id comes first", async () => {
    const result = await sync(null, {
      explicitRefresh: true,
      attachmentRows: [
        attachmentRow("Attachments/stale.txt", "QUARANTINED"),
        attachmentRow("Attachments/notes.txt", "VERIFIED"),
      ],
    });
    const markdown = new TextDecoder().decode(result.memory.getFile(ROOT + "/Conversation.md"));
    expect(markdown).toContain("](Attachments/notes.txt)");
    expect(markdown).not.toContain("stale.txt");
  });

  // Spec 05 43.3: a refresh keeps the accepted Raw byte authority, through
  // explicit Refresh and through the unchanged-Sync regeneration alike.
  for (const explicitRefresh of [false, true]) {
    for (const servedBytes of [false, true]) {
      it(
        "keeps the accepted Raw byte authority " +
          (servedBytes ? "original-bytes" : "canonical-object") +
          " (" + (explicitRefresh ? "explicit Refresh" : "unchanged Sync") + ")",
        async () => {
          const result = await sync(null, { servedBytes, explicitRefresh });
          const text = (name: string) =>
            JSON.parse(new TextDecoder().decode(result.memory.getFile(ROOT + "/" + name))) as Record<string, any>;
          const expected = servedBytes ? "original-bytes" : "canonical-object";
          expect(text("_record.json").raw.byteAuthority).toBe(expected);
          expect(text("Normalized Conversation.json").conversation.source.byteAuthority).toBe(expected);
          expect(text("_record.json").raw.originalByteSha256 === null).toBe(!servedBytes);
        },
      );
    }
  }

  for (const explicitRefresh of [false, true]) {
    it(
      "keeps the stored Project display name when Raw has project_id but no project_name (" +
        (explicitRefresh ? "explicit Refresh" : "unchanged Sync") +
        ")",
      async () => {
        const result = await sync(null, { project: true, explicitRefresh });
        expect(result.bindings).toBe(1);
        expect(result.detailReads).toBe(0);
        expect(result.changed).toBe(0);
        const normalized = new TextDecoder().decode(
          result.memory.getFile(ROOT + "/Normalized Conversation.json"),
        );
        expect(normalized).toContain(PROJECT_TITLE);
        for (const name of ["Conversation.md", "Conversation - Full Fidelity.md"]) {
          expect(
            new TextDecoder().decode(result.memory.getFile(ROOT + "/" + name)),
          ).toContain("Project: " + PROJECT_TITLE);
        }
      },
    );
  }

  it("leaves a current-format conversation's bytes untouched", async () => {
    const result = await sync(OUTPUT_FORMAT_VERSION);
    expect(result.bindings).toBe(0);
    expect(result.detailReads).toBe(0);
    expect(result.changed).toBe(0);
    expect(
      new TextDecoder().decode(result.memory.getFile(ROOT + "/Conversation.md")),
    ).toBe("STALE LEGACY MARKDOWN\n");
    expect(result.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME)).toEqual(
      new TextEncoder().encode("legacy docx"),
    );
  });
});
