import { describe, expect, it } from "vitest";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

import {
  finalizeProductionCompletion,
  invalidateBackupCompleteMarker,
  persistBackupCompleteMarker,
  reconcileProductionCompletionEvidence,
  resolveProductionAttemptTransactionState,
  verifyBackupCompletePrecondition,
  verifyProductionIntegrityArtifacts,
} from "../../src/application/production-completion.js";
import {
  ARCHIVE_WORKFLOW_SCHEMA_VERSION,
  CANONICAL_ARCHIVE_AUTHORITY,
  CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
  runIncrementalSync,
} from "../../src/application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
  type ProductionCanonicalSource,
} from "../../src/application/production-canonical-engine.js";
import {
  buildProductionImportInventory,
} from "../../src/application/production-source.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";
import {
  normalizeProviderConversationRecord,
  type OfficialExportAssetCatalogEntry,
  type OfficialExportIngestionResult,
} from "../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
} from "../../src/ingest/source-trust.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  execute,
  initializeArchiveIndex,
  readArchiveIndexState,
  validateArchiveIndex,
} from "../../src/index/archive-index.js";
import {
  applyInitialProductionAcceptance,
  readProductionCompletionIndexEvidence,
  readProductionConversationIndexState,
  readProductionProjectSourceIndexState,
  startProductionArchiveRun,
  upsertProductionProjectSource,
} from "../../src/index/production-operations.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  FORENSIC_LOG_MANIFEST_VERSION,
  type ForensicRunManifest,
  type ForensicVerificationResult,
} from "../../src/logging/forensic-logger.js";
import {
  ensureProductionRequiredRootDirectories,
  type ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import type {
  ProductionCompletionIndexEvidence,
  ProductionConversationIndexState,
} from "../../src/index/production-operations.js";

const encoder = new TextEncoder();
const ROOT = "General/Completion Evidence";
const CONVERSATION_ID = "conversation-completion-evidence";

function bytes(text: string): Uint8Array {
  return encoder.encode(text);
}

const files = Object.freeze([
  { relativePath: "Raw Conversation.json", bytes: bytes('{"raw":true}\n') },
  { relativePath: "Normalized Conversation.json", bytes: bytes('{"normalized":true}\n') },
  { relativePath: "Conversation.md", bytes: bytes("standard markdown\n") },
  { relativePath: "Conversation.docx", bytes: bytes("standard docx") },
  { relativePath: "Conversation - Full Fidelity.md", bytes: bytes("full markdown\n") },
]);

const roleByPath = new Map([
  ["Raw Conversation.json", "raw"],
  ["Normalized Conversation.json", "normalized"],
  ["Conversation.md", "standard-markdown"],
  ["Conversation.docx", "standard-docx"],
  ["Conversation - Full Fidelity.md", "full-fidelity-markdown"],
]);

const outputKindByRole = new Map([
  ["normalized", "normalized"],
  ["standard-markdown", "standard-markdown"],
  ["standard-docx", "standard-docx"],
  ["full-fidelity-markdown", "full-fidelity-markdown"],
]);

const checks = {
  T038: [{ id: "core", disposition: "pass", detail: "ok" }],
  T039: [{ id: "markdown", disposition: "pass", detail: "ok" }],
  T040: [{ id: "docx", disposition: "pass", detail: "ok" }],
} as const;

const G01_ARCHIVE_UUID = "archive-g01-report-persistence";
const G01_OWNER_ID = "owner-g01-report-persistence";
const G01_NOW = "2026-10-26T12:40:00.000Z";
const G01_RUN_ID = "g01-kbug144-refused-sources";
const G01_CONVERSATION_ID = "g01-synthetic-committed";
const G01_RETAINED_SOURCE_ID = "g01-source-retained";
const G01_MISSING_SOURCE_ID = "g01-source-missing";
const G01_UNKNOWN_SOURCE_ID = "g01-source-unknown-state";

function g01RawConversation(
  conversationId: string,
): Record<string, unknown> {
  return {
    id: conversationId,
    conversation_id: conversationId,
    title: "Synthetic committed conversation",
    create_time: 1_729_950_000,
    update_time: 1_729_950_010,
    current_node: "assistant",
    mapping: {
      root: { id: "root", parent: null, children: ["user"], message: null },
      user: {
        id: "user",
        parent: "root",
        children: ["assistant"],
        message: {
          id: `${conversationId}-user-message`,
          author: { role: "user" },
          create_time: 1_729_950_001,
          content: { content_type: "text", parts: ["synthetic prompt"] },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: `${conversationId}-assistant-message`,
          author: { role: "assistant" },
          create_time: 1_729_950_002,
          content: { content_type: "text", parts: ["synthetic answer"] },
        },
      },
    },
  };
}

function g01ProductionSource(): ProductionCanonicalSource {
  const catalog: readonly OfficialExportAssetCatalogEntry[] = Object.freeze([]);
  const candidate = normalizeProviderConversationRecord(
    g01RawConversation(G01_CONVERSATION_ID),
    {
      sourcePath: "conversations.json",
      sourceRef: "g01-synthetic-official-export",
      sourceFormat: "g01-test-fixture",
      producerType: "test-fixture",
      producerId: "g01-report-persistence",
      catalog,
    },
  );
  const result: OfficialExportIngestionResult = Object.freeze({
    sourceKind: "conversations-json",
    sourceRef: "g01-synthetic-official-export",
    sourceSha256: candidate.rawSha256,
    conversationShardPaths: Object.freeze(["conversations.json"]),
    candidates: Object.freeze([candidate]),
    assetCatalog: catalog,
    diagnostics: Object.freeze([]),
  });
  return Object.freeze({
    result,
    assessment: assessOfficialExportIngestion(result),
    discovery: Object.freeze({
      inventoryComplete: true,
      paginationComplete: true,
      detailTerminationProven: true,
      detailCompleteConversationIds: Object.freeze([G01_CONVERSATION_ID]),
      paginationRequired: false,
      paginationProofs: Object.freeze([]),
    }),
    async readEntryBytes(entryPath: string) {
      throw new Error(
        `Unexpected external asset read in text-only fixture: ${entryPath}`,
      );
    },
  });
}

function g01ForensicEvidence(runId: string): {
  readonly manifest: ForensicRunManifest;
  readonly verification: ForensicVerificationResult;
} {
  const manifest: ForensicRunManifest = Object.freeze({
    manifestVersion: FORENSIC_LOG_MANIFEST_VERSION,
    runId,
    state: "FINALIZED",
    loggerHealth: "HEALTHY",
    summaryPath: `_logs/${runId}/summary.json`,
    manifestPath: `_logs/${runId}/manifest.json`,
    segmentMaxBytes: 1024,
    eventMaxBytes: 1024,
    attempts: Object.freeze([]),
    segments: Object.freeze([]),
    lastAssignedSequence: 0,
    durableEventCount: 0,
    indexedEventCount: 0,
    integrityContinuitySha256: "0".repeat(64),
    loss: Object.freeze({
      preInit: 0,
      truncated: 0,
      persistence: 0,
      index: 0,
      flush: 0,
      total: 0,
    }),
    finalFlush: null,
    updatedAt: G01_NOW,
  });
  return {
    manifest,
    verification: Object.freeze({
      valid: true,
      issues: Object.freeze([]),
      manifest,
      scan: Object.freeze({
        segments: Object.freeze([]),
        durableEventCount: 0,
        maxSequence: 0,
        integrityContinuitySha256: "0".repeat(64),
        sequenceStrictlyIncreasing: true,
      }),
    }),
  };
}

async function createG01CompletionRuntime(): Promise<{
  readonly sqlite: SqliteRuntimePort;
  readonly database: ReturnType<typeof openTransientSqliteDatabase>;
  readonly memory: MemoryFileSystemAccess;
  readonly filesystem: FileSystemAccessArchiveAdapter;
  readonly runtime: ProductionArchiveRuntime;
  close(): void;
}> {
  const sqlite = (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const database = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(database, {
    archiveUuid: G01_ARCHIVE_UUID,
    now: G01_NOW,
  });
  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  await ensureProductionRequiredRootDirectories(filesystem);
  for (const artifact of buildArchiveSystemArtifacts()) {
    memory.setFile(artifact.path, encoder.encode(artifact.content));
  }
  memory.setFile(
    CANONICAL_ARCHIVE_INDEX_PATH,
    exportSqliteDatabase(sqlite, database),
  );
  const client = {
    async productionConversationState(conversationId: string) {
      return readProductionConversationIndexState(database, conversationId);
    },
    async productionConversationAttachments() {
      return [];
    },
    async productionAttachmentState() {
      return null;
    },
    async productionProjectSourceState(sourceId: string) {
      return readProductionProjectSourceIndexState(database, sourceId);
    },
    async productionCompletionEvidence(runId: string, conversationId: string) {
      return readProductionCompletionIndexEvidence(
        database,
        runId,
        conversationId,
      );
    },
    async productionRecentRuns() {
      return [];
    },
    async productionProblems() {
      return [];
    },
    async productionSemanticStatuses() {
      return [];
    },
    async productionCollisions() {
      return [];
    },
    async hierarchy() {
      return [];
    },
    async validate() {
      return validateArchiveIndex(database);
    },
    async inspect() {
      return { state: readArchiveIndexState(database) ?? null };
    },
    async applyInitialProductionAcceptance(
      acceptanceInput: Parameters<typeof applyInitialProductionAcceptance>[1],
    ) {
      return applyInitialProductionAcceptance(database, acceptanceInput);
    },
    async applyRejectedProductionCandidate() {
      return {};
    },
    async exportDatabase() {
      return exportSqliteDatabase(sqlite, database);
    },
  };
  const runtime = {
    version: "production-runtime-1",
    filesystem,
    rootHandle: memory.root,
    archiveUuid: G01_ARCHIVE_UUID,
    ownerId: G01_OWNER_ID,
    pathBudget: {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 240,
      maxSegmentLength: 96,
      collisionSuffixReserve: 20,
    },
    worker: { client },
    async currentIndexBytes() {
      return memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array();
    },
    async currentIndexSha256() {
      return sha256Bytes(
        memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array(),
      );
    },
    async indexReplacementRecoveryRequired() {
      return false;
    },
    async reconcileCanonicalIndexReplacement() {},
    async replaceCanonicalIndex(indexBytes: Uint8Array) {
      memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, indexBytes);
    },
    async persistIndexMutation<T>(_id: string, mutate: () => Promise<T>) {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(_id: string, observeAcceptedBase: () => Promise<unknown>) {
      return {
        version: "test-coordinator",
        archiveUuid: G01_ARCHIVE_UUID,
        ownerId: G01_OWNER_ID,
        async runExclusive<T>(_expected: unknown, action: (context: unknown) => Promise<T>) {
          const guard = {
            async observeAcceptedBase() {
              return {
                writerCoordinationValidated: true as const,
                ...(await observeAcceptedBase() as object),
              };
            },
            async assertWriterLeaseHeld() {},
          };
          return action({
            guard,
            async assertHeld() {},
            async renew() { return {}; },
          });
        },
      };
    },
  } as unknown as ProductionArchiveRuntime;
  return {
    sqlite,
    database,
    memory,
    filesystem,
    runtime,
    close() {
      database.close();
    },
  };
}

function g01SyncIndex(
  sqlite: SqliteRuntimePort,
  database: ReturnType<typeof openTransientSqliteDatabase>,
  memory: MemoryFileSystemAccess,
): void {
  memory.setFile(
    CANONICAL_ARCHIVE_INDEX_PATH,
    exportSqliteDatabase(sqlite, database),
  );
}

function verificationValue() {
  const byPath = new Map(files.map((entry) => [entry.relativePath, entry]));
  const raw = byPath.get("Raw Conversation.json")!;
  const normalized = byPath.get("Normalized Conversation.json")!;
  return {
    schemaVersion: 1,
    task: "T037",
    conversationId: CONVERSATION_ID,
    revision: 1,
    runId: "run-accepted-evidence",
    sourceRawSha256: sha256Bytes(raw.bytes),
    normalizedSha256: sha256Bytes(normalized.bytes),
    verifiedAt: "2026-10-08T02:00:00.000Z",
    currentDerivativesRegeneratedFromScratch: true,
    producerSuccessIsVerifierSuccess: false,
    outputs: files.map((entry) => ({
      role: roleByPath.get(entry.relativePath)!,
      relativePath: entry.relativePath,
      sha256: sha256Bytes(entry.bytes),
      byteLength: entry.bytes.byteLength,
    })),
    verifiers: {
      T038: {
        disposition: "pass",
        verifierVersion: "core-test",
        evidenceIds: ["core-evidence"],
        checks: checks.T038,
      },
      T039: {
        disposition: "pass",
        verifierVersion: "markdown-test",
        checks: checks.T039,
      },
      T040: {
        disposition: "pass",
        verifierVersion: "docx-test",
        checks: checks.T040,
      },
    },
  };
}

function state(): ProductionConversationIndexState {
  const value = verificationValue();
  return {
    conversationId: CONVERSATION_ID,
    projectId: null,
    displayTitle: "Completion Evidence",
    canonicalRelpath: ROOT + "/",
    sourceScope: "general",
    currentRevision: 1,
    currentRawSha256: value.sourceRawSha256,
    currentNormalizedSha256: value.normalizedSha256,
    completenessState: "COMPLETE",
    status: "ACCEPTED",
    isStarred: false,
    isArchived: false,
    isPinned: false,
    sourceFingerprint: "fingerprint",
    sourceClass: "structured-complete",
    sourceObservedAt: "2026-10-08T02:00:00.000Z",
    rawRelpath: ROOT + "/Raw Conversation.json",
    messageCount: 1,
    exchangeCount: 1,
    assetCount: 0,
    metrics: {
      acceptedRevisionNumber: 1,
      syncCheckCount: 1,
      incrementCount: 0,
      repairCount: 0,
      rejectedCandidateCount: 0,
    },
  };
}

function indexEvidence(): ProductionCompletionIndexEvidence {
  const value = verificationValue();
  const outputByRole = new Map(
    value.outputs.map((entry) => [entry.role, entry]),
  );
  return {
    conversationId: CONVERSATION_ID,
    currentRevision: 1,
    transaction: null,
    outputs: [...outputKindByRole.entries()].map(([role, outputKind]) => {
      const expected = outputByRole.get(role)!;
      return {
        outputKind,
        relpath: expected.relativePath,
        sha256: expected.sha256,
        byteSize: expected.byteLength,
        verifierState: "PASS",
        verifiedAt: value.verifiedAt,
      };
    }).sort((left, right) =>
      left.outputKind < right.outputKind ? -1 :
      left.outputKind > right.outputKind ? 1 : 0
    ),
    verifications: (["T038", "T039", "T040"] as const).map((verifier) => ({
      verificationId: "verification-" + verifier,
      runId: value.runId,
      verifier,
      scope:
        verifier === "T038"
          ? "core-source-output"
          : verifier === "T039"
            ? "markdown-fidelity"
            : "docx-package-fidelity",
      state: "PASS",
      checksJson: JSON.stringify(checks[verifier]),
      evidenceRelpath: ROOT + "/_verification.json",
      createdAt: value.verifiedAt,
    })),
  };
}

function artifactBytes(
  value: unknown = verificationValue(),
): Uint8Array {
  return encoder.encode(JSON.stringify(value) + "\n");
}

describe("production completion canonical integrity evidence", () => {
  function integrityHarness() {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    return { memory, filesystem };
  }

  function backupPreconditionRuntime(
    filesystem: FileSystemAccessArchiveAdapter,
    runs: readonly {
      readonly runId: string;
      readonly status: string;
      readonly endedAt: string | null;
    }[],
  ): ProductionArchiveRuntime {
    return {
      archiveUuid: "archive-integrity",
      filesystem,
      worker: {
        client: {
          productionRecentRuns:
            async () => runs,
        },
      },
    } as unknown as ProductionArchiveRuntime;
  }

  function integrityWriterRuntime(
    filesystem: FileSystemAccessArchiveAdapter,
  ): ProductionArchiveRuntime {
    return {
      archiveUuid: "archive-integrity",
      filesystem,
      currentIndexSha256: async () => {
        const indexBytes =
          await filesystem.readAllBytes(
            CANONICAL_ARCHIVE_INDEX_PATH,
            { maxBytes: 1024 * 1024 },
          );
        return sha256Bytes(indexBytes);
      },
      createCoordinator: () => ({
        runExclusive: async (
          _expected: unknown,
          action: (context: unknown) => Promise<unknown>,
        ) =>
          action({
            assertHeld: async () => undefined,
          }),
      }),
    } as unknown as ProductionArchiveRuntime;
  }

  function seedIntegrityTargets(
    memory: MemoryFileSystemAccess,
  ): void {
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      encoder.encode("sqlite-integrity-fixture"),
    );
    for (
      const artifact of
        buildArchiveSystemArtifacts()
    ) {
      memory.setFile(
        artifact.path,
        encoder.encode(artifact.content),
      );
    }
  }

  function seedBoundIntegrity(
    memory: MemoryFileSystemAccess,
    options: {
      readonly omitIndex?: boolean;
    } = {},
  ): void {
    const entries: Array<{
      path: string;
      byteLength: number;
      sha256: string;
    }> = [];

    const add = (
      path: string,
      data: Uint8Array,
      persist = true,
    ): void => {
      if (persist) {
        memory.setFile(path, data);
      }
      entries.push({
        path,
        byteLength: data.byteLength,
        sha256: sha256Bytes(data),
      });
    };

    add(
      CANONICAL_ARCHIVE_INDEX_PATH,
      encoder.encode("sqlite-integrity-fixture"),
      options.omitIndex !== true,
    );
    for (
      const artifact of
        buildArchiveSystemArtifacts()
    ) {
      add(
        artifact.path,
        encoder.encode(
          artifact.content,
        ),
      );
    }
    entries.sort((left, right) =>
      left.path < right.path
        ? -1
        : left.path > right.path
          ? 1
          : 0,
    );

    memory.setFile(
      "_integrity/archive-manifest.json",
      encoder.encode(
        JSON.stringify(
          {
            schemaVersion: 1,
            archiveUuid:
              "archive-integrity",
            runId: "run-integrity",
            generatedAt:
              "2026-10-09T00:00:00.000Z",
            files: entries.map(
              (entry) => entry.path,
            ),
            requiredRootPaths:
              ARCHIVE_CONTRACT
                .requiredRootPaths,
          },
          null,
          2,
        ) + "\n",
      ),
    );
    memory.setFile(
      "_integrity/hash-ledger.ndjson",
      encoder.encode(
        entries
          .map(
            (entry) =>
              JSON.stringify(
                entry,
              ),
          )
          .join("\n") +
          "\n",
      ),
    );
  }

  it("accepts hash-bound canonical integrity evidence", async () => {
    const { memory, filesystem } = integrityHarness();
    seedBoundIntegrity(memory);

    await expect(
      verifyProductionIntegrityArtifacts(
        filesystem,
        "archive-integrity",
      ),
    ).resolves.toEqual({
      valid: true,
      issueCodes: [],
    });
  });

  it("fails closed when either canonical integrity artifact is missing", async () => {
    const { memory, filesystem } = integrityHarness();
    memory.setFile(
      "_integrity/archive-manifest.json",
      encoder.encode('{"schemaVersion":1}\n'),
    );

    const result =
      await verifyProductionIntegrityArtifacts(filesystem);
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "integrity-hash-ledger-missing",
    );
  });

  it("fails closed when canonical integrity evidence is malformed", async () => {
    const { memory, filesystem } = integrityHarness();
    memory.setFile(
      "_integrity/archive-manifest.json",
      encoder.encode("[]\n"),
    );
    memory.setFile(
      "_integrity/hash-ledger.ndjson",
      encoder.encode("not-json\n"),
    );

    const result =
      await verifyProductionIntegrityArtifacts(filesystem);
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toEqual([
      "integrity-hash-ledger-malformed",
      "integrity-manifest-malformed",
    ]);
  });

  it("does not accept hash-bound integrity metadata when its declared canonical file is absent", async () => {
    const { memory, filesystem } = integrityHarness();
    seedBoundIntegrity(memory, {
      omitIndex: true,
    });

    const result =
      await verifyProductionIntegrityArtifacts(
        filesystem,
        "archive-integrity",
      );
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "integrity-ledger-file-missing",
    );
  });

  it("rejects canonical file drift against the marker-bound integrity ledger", async () => {
    const { memory, filesystem } = integrityHarness();
    seedBoundIntegrity(memory);
    memory.setFile(
      CANONICAL_ARCHIVE_INDEX_PATH,
      encoder.encode("sqlite-integrity-fixture-tampered"),
    );

    const result =
      await verifyProductionIntegrityArtifacts(
        filesystem,
        "archive-integrity",
      );
    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "integrity-ledger-file-mismatch",
    );
  });

  it("materializes every canonical required root and invalidates BACKUP_COMPLETE after a non-clean run", async () => {
    const { memory, filesystem } = integrityHarness();
    await ensureProductionRequiredRootDirectories(
      filesystem,
    );
    seedIntegrityTargets(memory);
    const runtime =
      integrityWriterRuntime(filesystem);
    const reportPath =
      "_logs/run-clean/execution-report.json";
    memory.setFile(
      reportPath,
      encoder.encode("{\"clean\":true}\n"),
    );

    await persistBackupCompleteMarker(
      runtime,
      {
        report: {
          cleanComplete: true,
          headline: "clean-complete",
          runId: "run-clean",
        },
        artifact: {
          path: reportPath,
        },
      } as never,
      "2026-10-09T00:05:00.000Z",
    );

    await expect(
      filesystem.fileExists(
        "_integrity/archive-manifest.json",
      ),
    ).resolves.toBe(true);
    await expect(
      filesystem.fileExists(
        "_integrity/hash-ledger.ndjson",
      ),
    ).resolves.toBe(true);
    await expect(
      filesystem.fileExists(
        "BACKUP_COMPLETE.json",
      ),
    ).resolves.toBe(true);

    for (
      const requiredPath of
        ARCHIVE_CONTRACT.requiredRootPaths
    ) {
      if (requiredPath.endsWith("/")) {
        await expect(
          filesystem.directoryExists(
            requiredPath.slice(0, -1),
          ),
        ).resolves.toBe(true);
      } else {
        await expect(
          filesystem.fileExists(
            requiredPath,
          ),
        ).resolves.toBe(true);
      }
    }

    await invalidateBackupCompleteMarker(
      runtime,
      "run-partial",
    );
    await expect(
      filesystem.fileExists(
        "BACKUP_COMPLETE.json",
      ),
    ).resolves.toBe(false);
  });

  it("allows first-clean bootstrap without a prior BACKUP_COMPLETE marker", async () => {
    const { filesystem } = integrityHarness();
    const runtime =
      backupPreconditionRuntime(
        filesystem,
        [
          {
            runId: "run-current",
            status: "RUNNING",
            endedAt: null,
          },
        ],
      );

    await expect(
      verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      ),
    ).resolves.toEqual({
      valid: true,
      priorCompletedRunId: null,
      issueCodes: [],
    });
  });

  it("blocks later clean completion when the prior BACKUP_COMPLETE marker is missing or malformed", async () => {
    const { memory, filesystem } = integrityHarness();
    const runtime =
      backupPreconditionRuntime(
        filesystem,
        [
          {
            runId: "run-current",
            status: "RUNNING",
            endedAt: null,
          },
          {
            runId: "run-prior",
            status: "COMPLETED",
            endedAt:
              "2026-10-08T23:59:00.000Z",
          },
        ],
      );

    const missing =
      await verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      );
    expect(missing.valid).toBe(false);
    expect(missing.issueCodes).toContain(
      "backup-complete-missing",
    );

    memory.setFile(
      "BACKUP_COMPLETE.json",
      encoder.encode("{}\n"),
    );
    const malformed =
      await verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      );
    expect(malformed.valid).toBe(false);
    expect(malformed.issueCodes).toContain(
      "backup-complete-malformed",
    );
  });

  it("allows a later recovery run to re-establish completeness after a non-clean terminal run", async () => {
    const { filesystem } = integrityHarness();
    const runtime =
      backupPreconditionRuntime(
        filesystem,
        [
          {
            runId: "run-current",
            status: "RUNNING",
            endedAt: null,
          },
          {
            runId: "run-partial",
            status: "PARTIAL",
            endedAt:
              "2026-10-09T00:01:00.000Z",
          },
          {
            runId: "run-clean-before-partial",
            status: "COMPLETED",
            endedAt:
              "2026-10-08T23:59:00.000Z",
          },
        ],
      );

    await expect(
      verifyBackupCompletePrecondition(
        runtime,
        "run-current",
      ),
    ).resolves.toEqual({
      valid: true,
      priorCompletedRunId: null,
      issueCodes: [],
    });
  });
});

describe("production completion durable evidence reconciliation", () => {
  it("accepts a persisted verification artifact and SQLite bindings that match reopened bytes", () => {
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: files,
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issueCodes).toEqual([]);
  });

  it("requires exactly the five current roles and does not require, list or verify the retired Full Fidelity DOCX (spec 05 s43.1)", () => {
    expect(files.map((f) => f.relativePath)).toHaveLength(5);
    const value = verificationValue();
    expect(value.outputs.map((o) => o.relativePath)).not.toContain(
      "Conversation - Full Fidelity.docx",
    );
    // A completion that lacks one of the five current outputs is rejected.
    const missing = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: files.filter(
        (f) => f.relativePath !== "Conversation - Full Fidelity.md",
      ),
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });
    expect(missing.valid).toBe(false);
  });

  it("accepts canonical record evidence in addition to the five required completion roles", () => {
    const record = {
      relativePath: "_record.json",
      bytes: bytes('{"record":true}\n'),
    };
    const value = verificationValue();
    value.outputs.push({
      role: "other",
      relativePath: record.relativePath,
      sha256: sha256Bytes(record.bytes),
      byteLength: record.bytes.byteLength,
    });
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: [...files, record],
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issueCodes).toEqual([]);
  });

  it("reconciles T038 local replay when only pagination-proof detail is non-reopenable", () => {
    const durableCoreChecks = [
      {
        id: "source-completeness",
        disposition: "pass",
        detail:
          "structured-complete source has explicit pagination termination",
      },
      ...checks.T038,
    ];
    const freshCoreChecks = [
      {
        id: "source-completeness",
        disposition: "pass",
        detail:
          "structured-complete source is explicitly non-paginated",
      },
      ...checks.T038,
    ];
    const baseValue = verificationValue();
    const value = {
      ...baseValue,
      verifiers: {
        ...baseValue.verifiers,
        T038: {
          ...baseValue.verifiers.T038,
          checks: durableCoreChecks,
        },
      },
    };
    const evidence = indexEvidence();
    const reboundEvidence: ProductionCompletionIndexEvidence = {
      ...evidence,
      verifications: evidence.verifications.map((verification) =>
        verification.verifier === "T038"
          ? {
              ...verification,
              checksJson:
                JSON.stringify(durableCoreChecks),
            }
          : verification
      ),
    };
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: reboundEvidence,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        core: {
          disposition: "pass",
          checks: freshCoreChecks,
        },
        markdown: {
          disposition: "pass",
          checks: checks.T039,
        },
        docx: {
          disposition: "pass",
          checks: checks.T040,
        },
      },
    });

    expect(result.valid).toBe(true);
    expect(result.issueCodes).toEqual([]);
  });

  it("reconciles completion-time attachment evidence without ignoring a failed disposition", () => {
    const persistedCoreChecks = [
      {
        id: "normalized:attachment-evidence",
        disposition: "pass",
        detail: "no accepted stored attachment evidence was supplied; nothing was compared",
      },
      ...checks.T038,
    ];
    const freshCoreChecks = [
      {
        id: "normalized:attachment-evidence",
        disposition: "pass",
        detail: "Normalized attachment size and hash match the VERIFIED index row",
      },
      ...checks.T038,
    ];
    const baseValue = verificationValue();
    const value = {
      ...baseValue,
      verifiers: {
        ...baseValue.verifiers,
        T038: {
          ...baseValue.verifiers.T038,
          checks: persistedCoreChecks,
        },
      },
    };
    const evidence = indexEvidence();
    const reboundEvidence: ProductionCompletionIndexEvidence = {
      ...evidence,
      verifications: evidence.verifications.map((verification) =>
        verification.verifier === "T038"
          ? {
              ...verification,
              checksJson: JSON.stringify(persistedCoreChecks),
            }
          : verification,
      ),
    };
    const baseInput = {
      state: state(),
      indexEvidence: reboundEvidence,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        markdown: { disposition: "pass" as const, checks: checks.T039 },
        docx: { disposition: "pass" as const, checks: checks.T040 },
      },
    };
    const accepted = reconcileProductionCompletionEvidence({
      ...baseInput,
      freshVerification: {
        ...baseInput.freshVerification,
        core: { disposition: "pass", checks: freshCoreChecks },
      },
    });
    expect(accepted.valid).toBe(true);
    expect(accepted.issueCodes).toEqual([]);

    const failedEvidence = freshCoreChecks.map((check) =>
      check.id === "normalized:attachment-evidence"
        ? { ...check, disposition: "fail" }
        : check,
    );
    const rejected = reconcileProductionCompletionEvidence({
      ...baseInput,
      freshVerification: {
        ...baseInput.freshVerification,
        core: { disposition: "fail", checks: failedEvidence },
      },
    });
    expect(rejected.valid).toBe(false);
    expect(rejected.issueCodes).toContain(
      "verification-artifact-verifier-mismatch",
    );
  });

  it("fails closed when persisted _verification.json is tampered", () => {
    const value = verificationValue();
    value.normalizedSha256 = "f".repeat(64);
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: indexEvidence(),
      artifacts: files,
      verificationArtifactBytes: artifactBytes(value),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "verification-artifact-normalized-hash-mismatch",
    );
  });

  it("fails closed when a current output binding disagrees with reopened bytes", () => {
    const evidence = indexEvidence();
    const tampered: ProductionCompletionIndexEvidence = {
      ...evidence,
      outputs: evidence.outputs.map((output, index) =>
        index === 0
          ? { ...output, sha256: "e".repeat(64) }
          : output
      ),
    };
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: tampered,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain("index-output-binding-mismatch");
  });

  it("fails closed when verification_results points at different evidence", () => {
    const evidence = indexEvidence();
    const tampered: ProductionCompletionIndexEvidence = {
      ...evidence,
      verifications: evidence.verifications.map((verification, index) =>
        index === 0
          ? { ...verification, evidenceRelpath: ROOT + "/wrong.json" }
          : verification
      ),
    };
    const result = reconcileProductionCompletionEvidence({
      state: state(),
      indexEvidence: tampered,
      artifacts: files,
      verificationArtifactBytes: artifactBytes(),
      freshVerification: {
        core: { disposition: "pass", checks: checks.T038 },
        markdown: { disposition: "pass", checks: checks.T039 },
        docx: { disposition: "pass", checks: checks.T040 },
      },
    });

    expect(result.valid).toBe(false);
    expect(result.issueCodes).toContain(
      "index-verification-binding-mismatch",
    );
  });
});

describe("production completion current-attempt transaction truth", () => {
  it("uses the durable current-run transaction when the engine attempt failed", () => {
    const evidence = indexEvidence();
    const state = resolveProductionAttemptTransactionState(
      {
        kind: "engine-failure",
      },
      {
        ...evidence,
        transaction: {
          commitId: "commit-recovery",
          state: "RECOVERY_REQUIRED",
          candidateRevision: 2,
          startedAt: "2026-10-08T02:10:00.000Z",
        },
      },
    );
    expect(state).toBe("RECOVERY_REQUIRED");
  });

  it("treats unchanged/rejected attempts with no transaction as not applicable", () => {
    const evidence = indexEvidence();
    expect(
      resolveProductionAttemptTransactionState(
        {
          kind: "engine-result",
          terminalDisposition: "UNCHANGED",
          transactionState: null,
          commitId: null,
        },
        evidence,
      ),
    ).toBe("NOT_APPLICABLE");
    expect(
      resolveProductionAttemptTransactionState(
        {
          kind: "engine-result",
          terminalDisposition: "REJECTED",
          transactionState: null,
          commitId: null,
        },
        evidence,
      ),
    ).toBe("NOT_APPLICABLE");
  });

  it("does not infer COMMITTED from accepted state when the current transaction is missing", () => {
    const evidence = indexEvidence();
    expect(
      resolveProductionAttemptTransactionState(
        { kind: "engine-failure" },
        evidence,
      ),
    ).toBe("MISSING");
    expect(
      resolveProductionAttemptTransactionState(
        {
          kind: "engine-result",
          terminalDisposition: "COMMITTED",
          transactionState: "COMMITTED",
          commitId: "missing-current-commit",
        },
        evidence,
      ),
    ).toBe("MISSING");
  });
});

describe("G01 KBUG-144 persisted refused Project Source review notes", () => {
  it("persists refusal notes while keeping missing and unknown sources unavailable", async () => {
    const fixture = await createG01CompletionRuntime();
    const {
      sqlite,
      database,
      memory,
      filesystem,
      runtime,
    } = fixture;

    try {
      startProductionArchiveRun(database, {
        runId: G01_RUN_ID,
        mode: "incremental-sync",
        startedAt: G01_NOW,
        settingsFingerprint: "synthetic-settings-fingerprint",
        scopeJson: JSON.stringify({
          conversationIds: [G01_CONVERSATION_ID],
        }),
      });
      g01SyncIndex(sqlite, database, memory);

      const source = g01ProductionSource();
      const inventory = await buildProductionImportInventory(source.result);
      let tick = 0;
      const engine = createProductionCanonicalEngine({
        runtime,
        source,
        now: () =>
          new Date(Date.UTC(2026, 9, 26, 12, 40, tick++)).toISOString(),
        nowMs: () => tick++,
        sleep: async () => {},
      });
      const workflow = await runIncrementalSync(
        {
          runId: G01_RUN_ID,
          inventory,
          selectedConversationIds: [G01_CONVERSATION_ID],
        },
        engine,
      );
      g01SyncIndex(sqlite, database, memory);

      expect(workflow.schemaVersion).toBe(ARCHIVE_WORKFLOW_SCHEMA_VERSION);
      expect(workflow.archiveAuthority).toBe(CANONICAL_ARCHIVE_AUTHORITY);
      expect(workflow.pipeline).toBe(CANONICAL_ARCHIVE_WORKFLOW_PIPELINE);
      expect(workflow.summary).toMatchObject({ selected: 1, committed: 1 });

      const retainedBytes = encoder.encode(
        "synthetic-retained-project-source-bytes",
      );
      const retainedRelpath =
        "Projects/Synthetic Project/Project Sources/g01-source-retained.bin";
      const retainedState = upsertProductionProjectSource(database, {
        sourceId: G01_RETAINED_SOURCE_ID,
        projectId: "g01-synthetic-project",
        providerId: null,
        projectDisplayName: "Synthetic Project",
        projectCanonicalRelpath: "Projects/Synthetic Project",
        displayName: "Synthetic retained source.bin",
        mimeType: "application/octet-stream",
        byteSize: retainedBytes.byteLength,
        sha256: sha256Bytes(retainedBytes),
        relpath: retainedRelpath,
        observedAt: G01_NOW,
        integrityState: "VERIFIED",
      });
      memory.setFile(retainedRelpath, retainedBytes);

      const unknownBytes = encoder.encode(
        "synthetic-unknown-state-project-source-bytes",
      );
      const unknownRelpath =
        "Projects/Synthetic Project/Project Sources/g01-source-unknown.bin";
      upsertProductionProjectSource(database, {
        sourceId: G01_UNKNOWN_SOURCE_ID,
        projectId: "g01-synthetic-project",
        providerId: null,
        projectDisplayName: "Synthetic Project",
        projectCanonicalRelpath: "Projects/Synthetic Project",
        displayName: "Synthetic unknown source.bin",
        mimeType: "application/octet-stream",
        byteSize: unknownBytes.byteLength,
        sha256: sha256Bytes(unknownBytes),
        relpath: unknownRelpath,
        observedAt: G01_NOW,
        integrityState: "VERIFIED",
      });
      memory.setFile(unknownRelpath, unknownBytes);
      execute(
        database,
        "UPDATE project_sources SET integrity_state = ?1 WHERE source_id = ?2",
        ["UNKNOWN", G01_UNKNOWN_SOURCE_ID],
      );
      g01SyncIndex(sqlite, database, memory);

      expect(
        readProductionProjectSourceIndexState(
          database,
          G01_RETAINED_SOURCE_ID,
        )?.sha256,
      ).toBe(retainedState.sha256);
      expect(
        readProductionProjectSourceIndexState(
          database,
          G01_MISSING_SOURCE_ID,
        ),
      ).toBeNull();
      expect(
        readProductionProjectSourceIndexState(
          database,
          G01_UNKNOWN_SOURCE_ID,
        )?.integrityState,
      ).toBe("UNKNOWN");

      const completionEvidence = readProductionCompletionIndexEvidence(
        database,
        G01_RUN_ID,
        G01_CONVERSATION_ID,
      );
      expect(completionEvidence).not.toBeNull();
      expect(completionEvidence?.transaction).not.toBeNull();
      const forensic = g01ForensicEvidence(G01_RUN_ID);
      const backupCompletePrecondition =
        await verifyBackupCompletePrecondition(runtime, G01_RUN_ID);

      await expect(
        finalizeProductionCompletion({
          runtime,
          workflow,
          startedAt: G01_NOW,
          endedAt: G01_NOW,
          sourceFallback: null,
          forensicManifest: forensic.manifest,
          forensicVerification: forensic.verification,
          projectSources: [
            {
              sourceId: " \t",
              verified: false,
              providerRead: "refused",
            },
          ],
          backupCompletePrecondition,
        }),
      ).rejects.toThrow("project source completion identity must be non-empty");
      await expect(
        filesystem.fileExists(
          `_logs/${G01_RUN_ID}/execution-report.json`,
        ),
      ).resolves.toBe(false);

      const result = await finalizeProductionCompletion({
        runtime,
        workflow,
        startedAt: G01_NOW,
        endedAt: G01_NOW,
        sourceFallback: null,
        forensicManifest: forensic.manifest,
        forensicVerification: forensic.verification,
        projectSources: Object.freeze([
          {
            sourceId: G01_RETAINED_SOURCE_ID,
            verified: false,
            providerRead: "refused",
            displayName: "Synthetic retained source.bin",
          },
          {
            sourceId: G01_MISSING_SOURCE_ID,
            verified: true,
            providerRead: "refused",
            displayName: "Synthetic missing source.bin",
          },
          {
            sourceId: G01_UNKNOWN_SOURCE_ID,
            verified: true,
            providerRead: "refused",
            displayName: "Synthetic unknown source.bin",
          },
        ]),
        backupCompletePrecondition,
      });

      const persistedBytes = memory.getFile(result.artifact.path);
      expect(persistedBytes).toBeDefined();
      const persisted = JSON.parse(
        new TextDecoder().decode(persistedBytes),
      ) as typeof result.report;
      const rereadBytes = await filesystem.readAllBytes(result.artifact.path, {
        maxBytes: 2_000_000,
      });
      const reread = JSON.parse(
        new TextDecoder().decode(rereadBytes),
      ) as typeof result.report;
      const expectedReviewNotes = [
        'Project Source "Synthetic missing source.bin" was refused in the current run and no retained verified copy was available.',
        'Project Source "Synthetic retained source.bin" was refused in the current run; it was verified in an earlier run and the retained local bytes were reverified.',
        'Project Source "Synthetic unknown source.bin" was refused in the current run and no retained verified copy was available.',
      ].sort();

      expect(persisted.reviewNotes).toEqual(expectedReviewNotes);
      expect(reread.reviewNotes).toEqual(expectedReviewNotes);
      expect(result.report.reviewNotes).toEqual(expectedReviewNotes);
      expect(result.artifact.sha256).toBe(sha256Bytes(persistedBytes!));
      expect(persisted.scope.conversationIds).toEqual([
        G01_CONVERSATION_ID,
      ]);
      expect(persisted.scope.projectSourceIds).toEqual([
        G01_MISSING_SOURCE_ID,
        G01_RETAINED_SOURCE_ID,
        G01_UNKNOWN_SOURCE_ID,
      ]);
      expect(persisted.blockingReasons).toContain(
        "completion-evidence:project-source-unverified",
      );
      expect(
        persisted.terminalPartition.objects.find(
          (entry) => entry.objectId === G01_RETAINED_SOURCE_ID,
        ),
      ).toMatchObject({
        kind: "project-source",
        observedState: "complete",
        terminalClass: "complete",
      });
      for (const sourceId of [
        G01_MISSING_SOURCE_ID,
        G01_UNKNOWN_SOURCE_ID,
      ]) {
        expect(
          persisted.terminalPartition.objects.find(
            (entry) => entry.objectId === sourceId,
          ),
        ).toMatchObject({
          kind: "project-source",
          observedState: "unavailable",
          terminalClass: "unavailable",
        });
      }
      expect(persisted.cleanComplete).toBe(false);
      expect(persisted.headline).not.toBe("clean-complete");
    } finally {
      fixture.close();
    }
  }, 180_000);
});
