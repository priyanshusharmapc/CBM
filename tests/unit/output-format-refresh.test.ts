import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import { ARCHIVE_CONTRACT } from "../../src/interop/archive-system/index.js";
import {
  executeInPlaceOutputFormatRefresh,
  regenerateCandidateIndexBindings,
  stageInPlaceOutputFormatRefresh,
  verifyCandidateDerivatives,
} from "../../src/application/downstream-regeneration.js";
import { serializeCanonicalJson } from "../../src/ingest/canonical-candidate.js";
import { verifyCoreSourceOutput } from "../../src/verify/core-source-output-verifier.js";
import { buildAcceptedOutputBaseline } from "../../src/application/output-format-refresh.js";
import { recoverConversationTransaction } from "../../src/archive/conversation-transaction.js";
import {
  OUTPUT_FORMAT_VERSION,
  outputFormatNeedsRefresh,
} from "../../src/domain/output-format-version.js";
import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import type { NormalizedJsonValue } from "../../src/domain/normalized-content.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
  validateArchiveIndex,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import {
  buildRawNormalizedBaseline,
  type RawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";
import { FULL_FIDELITY_DOCX_FILENAME } from "../../src/render/structural-docx.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const ROOT = "General/Format refresh";
const RUN_ID = "run-format-refresh";
const T0 = "2026-12-01T12:00:00.000Z";

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function rawValue(id: string, answer: string): NormalizedJsonValue {
  return {
    id,
    conversation_id: id,
    title: "Format refresh",
    project_id: null,
    project_name: null,
    create_time: 1,
    update_time: 2,
    current_node: "b",
    mapping: {
      a: {
        id: "a",
        parent: null,
        children: ["b"],
        message: {
          id: "m-user",
          author: { role: "user" },
          content: { parts: ["Prompt alpha"] },
        },
      },
      b: {
        id: "b",
        parent: "a",
        children: [],
        message: {
          id: "m-assistant",
          author: { role: "assistant" },
          content: { parts: [answer] },
        },
      },
    },
  };
}

async function baselineFor(
  id: string,
  answer: string,
): Promise<RawNormalizedBaseline> {
  return buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: rawValue(id, answer) },
    normalized: normalizeProviderExposedConversation({
      conversationId: id,
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [{ type: "text", text: "Prompt alpha" }],
          sourceExtras: { sourceNodeId: "a" },
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [{ type: "text", text: answer }],
          sourceExtras: { sourceNodeId: "b" },
        },
      ],
    }),
  });
}

function artifact(baseline: RawNormalizedBaseline, role: string) {
  const item = baseline.artifacts.find((candidate) => candidate.role === role);
  if (item === undefined) {
    throw new Error("missing " + role);
  }
  return item;
}

function seedConversation(
  database: SqliteDatabasePort,
  baseline: RawNormalizedBaseline,
  root: string,
  formatVersion: number | null,
): void {
  const raw = artifact(baseline, "raw");
  const normalized = artifact(baseline, "normalized");
  execute(
    database,
    `INSERT INTO conversations(
       conversation_id, project_id, display_title, canonical_relpath,
       source_scope, current_revision, current_raw_sha256,
       current_normalized_sha256, completeness_state, status,
       first_archived_at, last_checked_at, last_accepted_at,
       sync_check_count, increment_count, repair_count,
       rejected_candidate_count, output_format_version
     ) VALUES(
       ?1, NULL, 'Format refresh', ?2, 'general', 1, ?3, ?4,
       'COMPLETE', 'ACCEPTED', ?5, ?5, ?5, 1, 0, 0, 0, ?6
     )`,
    [
      baseline.conversationId,
      root + "/",
      raw.sha256,
      normalized.sha256,
      T0,
      formatVersion,
    ],
  );
  execute(
    database,
    `INSERT INTO conversation_revisions(
       conversation_id, revision_no, accepted_at, source_observed_at,
       raw_relpath, raw_sha256, source_fingerprint, source_class,
       completeness_state, message_count, exchange_count, asset_count,
       previous_raw_sha256, acceptance_class, acceptance_reason,
       run_id, is_current, output_format_version
     ) VALUES(
       ?1, 1, ?2, ?2, ?3, ?4, 'fingerprint', 'structured-complete',
       'COMPLETE', 2, 1, 0, NULL, 'initial', 'fixture', ?5, 1, ?6
     )`,
    [baseline.conversationId, T0, root + "/Raw Conversation.json", raw.sha256, RUN_ID, formatVersion],
  );
  for (const [kind, role] of [
    ["normalized", "normalized"],
    ["standard-markdown", "standard-markdown"],
    ["standard-docx", "standard-docx"],
    ["full-fidelity-markdown", "full-fidelity-markdown"],
  ] as const) {
    const item = artifact(baseline, role);
    execute(
      database,
      `INSERT INTO conversation_outputs(
         conversation_id, revision_no, output_kind, relpath, sha256,
         byte_size, verifier_state, verified_at
       ) VALUES(?1, 1, ?2, ?3, ?4, ?5, 'PASS', ?6)`,
      [
        baseline.conversationId,
        kind,
        item.relativePath,
        item.sha256,
        item.bytes.byteLength,
        T0,
      ],
    );
  }
}

async function archiveWith(
  runtime: SqliteRuntimePort,
  rows: readonly {
    readonly baseline: RawNormalizedBaseline;
    readonly root: string;
    readonly formatVersion: number | null;
    readonly staleMarkdown: boolean;
    readonly legacyDocx: boolean;
  }[],
): Promise<{
  readonly memory: MemoryFileSystemAccess;
  readonly filesystem: FileSystemAccessArchiveAdapter;
  readonly indexBytes: Uint8Array;
}> {
  const database = openTransientSqliteDatabase(runtime);
  initializeArchiveIndex(database, {
    archiveUuid: "archive-format-refresh",
    now: T0,
  });
  execute(
    database,
    `INSERT INTO runs(
       run_id, mode, started_at, ended_at, status, scope_json,
       settings_fingerprint, archive_base_generation, archive_final_generation,
       summary_relpath, forensic_manifest_relpath
     ) VALUES(?1, 'incremental-sync', ?2, NULL, 'RUNNING', '{}', 'settings', 0, NULL, NULL, NULL)`,
    [RUN_ID, T0],
  );
  const memory = new MemoryFileSystemAccess();
  for (const row of rows) {
    seedConversation(database, row.baseline, row.root, row.formatVersion);
    for (const item of row.baseline.artifacts) {
      memory.setFile(row.root + "/" + item.relativePath, item.bytes);
    }
    if (row.staleMarkdown) {
      memory.setFile(
        row.root + "/Conversation.md",
        new TextEncoder().encode("STALE LEGACY MARKDOWN\n"),
      );
    }
    if (row.legacyDocx) {
      memory.setFile(
        row.root + "/" + FULL_FIDELITY_DOCX_FILENAME,
        new TextEncoder().encode("legacy full fidelity docx"),
      );
    }
  }
  const indexBytes = exportSqliteDatabase(runtime, database);
  database.close();
  memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, indexBytes);
  return {
    memory,
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    indexBytes,
  };
}

function guard(baseRevision: number, baseRawSha256: string, baseIndexSha256: string) {
  return {
    async observeAcceptedBase() {
      return {
        writerCoordinationValidated: true as const,
        baseRevision,
        baseRawSha256,
        baseIndexSha256,
      };
    },
    async assertWriterLeaseHeld() {},
  };
}

describe("output format version", () => {
  it("pins the single product constant", () => {
    expect(OUTPUT_FORMAT_VERSION).toBe(2);
    expect(ARCHIVE_CONTRACT.outputBaseline.outputFormatVersion).toBe(
      OUTPUT_FORMAT_VERSION,
    );
    expect(outputFormatNeedsRefresh(null)).toBe(true);
    expect(outputFormatNeedsRefresh(undefined)).toBe(false);
    expect(outputFormatNeedsRefresh(OUTPUT_FORMAT_VERSION)).toBe(false);
    expect(outputFormatNeedsRefresh(OUTPUT_FORMAT_VERSION - 1)).toBe(true);
  });

  it("refreshes an older set in place, deletes the legacy DOCX, and leaves the revision count unchanged", async () => {
    const runtime = await sqlite();
    const baseline = await baselineFor("conv-old", "Accepted answer.");
    const seeded = await archiveWith(runtime, [
      {
        baseline,
        root: ROOT,
        formatVersion: 1,
        staleMarkdown: true,
        legacyDocx: true,
      },
    ]);
    const raw = artifact(baseline, "raw");
    const bundle = await verifyCandidateDerivatives(baseline, {
      completenessState: "COMPLETE",
      trustClass: "structured-complete",
      paginationProof: null,
      paginationRequired: false,
    });
    const candidateIndexBytes = regenerateCandidateIndexBindings({
      sqlite: runtime,
      candidateIndexBytesBeforeDerivatives: seeded.indexBytes,
      baseline,
      candidateRevision: 1,
      runId: null,
      verifiedAt: T0,
      conversationRoot: ROOT,
      bundle,
    });
    const shared = guard(1, raw.sha256, sha256Bytes(seeded.indexBytes));
    const result = await executeInPlaceOutputFormatRefresh({
      filesystem: seeded.filesystem,
      baseline,
      bundle,
      conversationRoot: ROOT,
      commitId: "commit-format-refresh",
      baseRevision: 1,
      baseRawSha256: raw.sha256,
      baseIndexSha256: sha256Bytes(seeded.indexBytes),
      candidateIndexBytes,
      timestamps: {
        startedAt: T0,
        stagedAt: T0,
        verifiedAt: T0,
        indexStagedAt: T0,
      },
      guard: shared,
      promotionGuard: shared,
      promotedAt: T0,
      obsoleteAcceptedPaths: [ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME],
    });

    expect(result.promotion.manifest.state).toBe("COMMITTED");
    expect(result.candidateRevision).toBe(1);
    expect(seeded.memory.getFile(ROOT + "/Conversation.md")).not.toEqual(
      new TextEncoder().encode("STALE LEGACY MARKDOWN\n"),
    );
    expect(
      seeded.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME),
    ).toBeUndefined();
    expect(seeded.memory.getFile(ROOT + "/Raw Conversation.json")).toEqual(raw.bytes);
    const record = JSON.parse(
      new TextDecoder().decode(
        seeded.memory.getFile(ROOT + "/_record.json") ?? new Uint8Array(),
      ),
    ) as { outputFormatVersion: number };
    expect(record.outputFormatVersion).toBe(OUTPUT_FORMAT_VERSION);

    const published = seeded.memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH);
    expect(published).toBeDefined();
    const database = openTransientSqliteDatabase(runtime, published);
    try {
      expect(validateArchiveIndex(database).quickCheck).toBe("ok");
      expect(
        queryRows<{ readonly revisions: number | bigint }>(
          database,
          "SELECT COUNT(*) AS revisions FROM conversation_revisions WHERE conversation_id = 'conv-old'",
        )[0]?.revisions,
      ).toBe(1);
      expect(
        queryRows<{
          readonly output_format_version: number | bigint | null;
        }>(
          database,
          "SELECT output_format_version FROM conversations WHERE conversation_id = 'conv-old'",
        )[0]?.output_format_version,
      ).toBe(OUTPUT_FORMAT_VERSION);
      const outputs = queryRows<{
        readonly output_kind: string;
        readonly sha256: string;
      }>(
        database,
        "SELECT output_kind, sha256 FROM conversation_outputs WHERE conversation_id = 'conv-old' ORDER BY output_kind",
      );
      expect(outputs).toHaveLength(4);
      for (const output of outputs) {
        const file = baseline.artifacts.find((item) => item.role === output.output_kind);
        expect(file?.sha256).toBe(output.sha256);
      }
    } finally {
      database.close();
    }
  });

  it("does not rewrite a conversation already at the current format version", async () => {
    const runtime = await sqlite();
    const baseline = await baselineFor("conv-current", "Current answer.");
    const seeded = await archiveWith(runtime, [
      {
        baseline,
        root: ROOT,
        formatVersion: OUTPUT_FORMAT_VERSION,
        staleMarkdown: false,
        legacyDocx: false,
      },
    ]);
    const before = seeded.memory.getFile(ROOT + "/Conversation.md");
    const indexBefore = seeded.memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH);
    expect(outputFormatNeedsRefresh(OUTPUT_FORMAT_VERSION)).toBe(false);
    expect(seeded.memory.getFile(ROOT + "/Conversation.md")).toEqual(before);
    expect(seeded.memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH)).toEqual(indexBefore);
  });

  it("keeps an interrupted refresh fully old, then a rerun finishes it", async () => {
    const runtime = await sqlite();
    const baseline = await baselineFor("conv-crash", "Crash answer.");
    const seeded = await archiveWith(runtime, [
      {
        baseline,
        root: ROOT,
        formatVersion: null,
        staleMarkdown: true,
        legacyDocx: true,
      },
    ]);
    const raw = artifact(baseline, "raw");
    const bundle = await verifyCandidateDerivatives(baseline, {
      completenessState: "COMPLETE",
      trustClass: "structured-complete",
      paginationProof: null,
      paginationRequired: false,
    });
    const candidateIndexBytes = regenerateCandidateIndexBindings({
      sqlite: runtime,
      candidateIndexBytesBeforeDerivatives: seeded.indexBytes,
      baseline,
      candidateRevision: 1,
      runId: null,
      verifiedAt: T0,
      conversationRoot: ROOT,
      bundle,
    });
    const shared = guard(1, raw.sha256, sha256Bytes(seeded.indexBytes));
    const staged = await stageInPlaceOutputFormatRefresh({
      filesystem: seeded.filesystem,
      baseline,
      bundle,
      conversationRoot: ROOT,
      commitId: "commit-format-crash",
      baseRevision: 1,
      baseRawSha256: raw.sha256,
      baseIndexSha256: sha256Bytes(seeded.indexBytes),
      candidateIndexBytes,
      timestamps: {
        startedAt: T0,
        stagedAt: T0,
        verifiedAt: T0,
        indexStagedAt: T0,
      },
      guard: shared,
      obsoleteAcceptedPaths: [ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME],
    });
    expect(staged.transaction.state).toBe("INDEX_STAGED");
    expect(new TextDecoder().decode(seeded.memory.getFile(ROOT + "/Conversation.md"))).toBe(
      "STALE LEGACY MARKDOWN\n",
    );
    expect(
      seeded.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME),
    ).toBeDefined();

    const recovered = await recoverConversationTransaction(
      seeded.filesystem,
      "commit-format-crash",
      T0,
    );
    expect(recovered.state).toBe("ABORTED");
    expect(new TextDecoder().decode(seeded.memory.getFile(ROOT + "/Conversation.md"))).toBe(
      "STALE LEGACY MARKDOWN\n",
    );

    const rerun = await executeInPlaceOutputFormatRefresh({
      filesystem: seeded.filesystem,
      baseline,
      bundle,
      conversationRoot: ROOT,
      commitId: "commit-format-rerun",
      baseRevision: 1,
      baseRawSha256: raw.sha256,
      baseIndexSha256: sha256Bytes(
        seeded.memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array(),
      ),
      candidateIndexBytes,
      timestamps: {
        startedAt: T0,
        stagedAt: T0,
        verifiedAt: T0,
        indexStagedAt: T0,
      },
      guard: shared,
      promotionGuard: shared,
      promotedAt: T0,
      obsoleteAcceptedPaths: [ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME],
    });
    expect(rerun.promotion.manifest.state).toBe("COMMITTED");
    expect(rerun.candidateRevision).toBe(1);
    expect(new TextDecoder().decode(seeded.memory.getFile(ROOT + "/Conversation.md"))).not.toBe(
      "STALE LEGACY MARKDOWN\n",
    );
    expect(
      seeded.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME),
    ).toBeUndefined();
  });

  it("refreshes when the retired DOCX is already absent", async () => {
    const runtime = await sqlite();
    const baseline = await baselineFor("conv-nolegacy", "No legacy answer.");
    const seeded = await archiveWith(runtime, [
      {
        baseline,
        root: ROOT,
        formatVersion: null,
        staleMarkdown: true,
        legacyDocx: false,
      },
    ]);
    const raw = artifact(baseline, "raw");
    const bundle = await verifyCandidateDerivatives(baseline, {
      completenessState: "COMPLETE",
      trustClass: "structured-complete",
      paginationProof: null,
      paginationRequired: false,
    });
    const candidateIndexBytes = regenerateCandidateIndexBindings({
      sqlite: runtime,
      candidateIndexBytesBeforeDerivatives: seeded.indexBytes,
      baseline,
      candidateRevision: 1,
      runId: null,
      verifiedAt: T0,
      conversationRoot: ROOT,
      bundle,
    });
    const shared = guard(1, raw.sha256, sha256Bytes(seeded.indexBytes));
    const result = await executeInPlaceOutputFormatRefresh({
      filesystem: seeded.filesystem,
      baseline,
      bundle,
      conversationRoot: ROOT,
      commitId: "commit-format-nolegacy",
      baseRevision: 1,
      baseRawSha256: raw.sha256,
      baseIndexSha256: sha256Bytes(seeded.indexBytes),
      candidateIndexBytes,
      timestamps: {
        startedAt: T0,
        stagedAt: T0,
        verifiedAt: T0,
        indexStagedAt: T0,
      },
      guard: shared,
      promotionGuard: shared,
      promotedAt: T0,
    });
    expect(result.promotion.manifest.state).toBe("COMMITTED");
    expect(seeded.memory.getFile(ROOT + "/" + FULL_FIDELITY_DOCX_FILENAME)).toBeUndefined();
    expect(new TextDecoder().decode(seeded.memory.getFile(ROOT + "/Conversation.md"))).not.toBe(
      "STALE LEGACY MARKDOWN\n",
    );
  });
});

// Lane F pre-freeze repairs. Refresh outputs rebuilds from the ACCEPTED Raw:
// it keeps the accepted Raw byte authority (spec 05 43.3: never overstated),
// renders only VERIFIED accepted attachment rows, and verifies the links
// against those same rows.
describe("Refresh outputs from the accepted Raw and accepted attachment rows", () => {
  const rawObject = {
    id: "conv-link",
    conversation_id: "conv-link",
    title: "Link refresh",
    current_node: "b",
    mapping: {
      a: {
        id: "a",
        parent: null,
        children: ["b"],
        message: {
          id: "m-user",
          author: { role: "user" },
          content: { parts: ["Read the notes"] },
          metadata: { attachments: [{ id: "file-1", name: "notes.txt", mime_type: "text/plain", size: 4 }] },
        },
      },
      b: {
        id: "b",
        parent: "a",
        children: [],
        message: { id: "m-assistant", author: { role: "assistant" }, content: { parts: ["Read."] } },
      },
    },
  };
  const enc = (text: string) => new TextEncoder().encode(text);
  // Canonical serialization (what a canonical-object Raw holds) and a pretty-printed served body.
  const canonicalBytes = enc(serializeCanonicalJson(rawObject as unknown as NormalizedJsonValue) + "\n");
  const servedBytes = enc(JSON.stringify(rawObject, null, 2) + "\n");

  const row = (relpath: string, integrityState: string) => ({
    providerId: "file-1",
    relpath: `${ROOT}/${relpath}`,
    displayName: "notes.txt",
    mimeType: "text/plain",
    byteSize: 4,
    sha256: "ab".repeat(32),
    integrityState,
  });

  interface Setup {
    readonly raw: Uint8Array;
    readonly rows?: readonly ReturnType<typeof row>[];
    /** The accepted _record.json "raw" section; null means no readable record. */
    readonly recordRaw: Record<string, unknown> | null;
  }

  async function refresh(setup: Setup) {
    const rawSha = sha256Bytes(setup.raw);
    const files = new Map<string, Uint8Array>([[`${ROOT}/Raw Conversation.json`, setup.raw]]);
    if (setup.recordRaw !== null) {
      files.set(`${ROOT}/_record.json`, enc(JSON.stringify({ raw: setup.recordRaw })));
    }
    const runtime = {
      filesystem: {
        async readAllBytes(path: string) {
          const found = files.get(path);
          if (found === undefined) {
            throw new Error(`missing ${path}`);
          }
          return found;
        },
      },
      worker: {
        client: {
          async hierarchy() { return []; },
          async productionConversationAttachments() { return setup.rows ?? []; },
        },
      },
    } as unknown as Parameters<typeof buildAcceptedOutputBaseline>[0]["runtime"];
    const state = {
      conversationId: "conv-link",
      projectId: null,
      rawRelpath: `${ROOT}/Raw Conversation.json`,
      currentRawSha256: rawSha,
      completenessState: "COMPLETE",
      sourceClass: "structured-complete",
    } as unknown as Parameters<typeof buildAcceptedOutputBaseline>[0]["state"];
    const result = await buildAcceptedOutputBaseline({ runtime, conversationId: "conv-link", state, root: ROOT });
    const text = (role: string) => new TextDecoder().decode(artifact(result.baseline, role).bytes);
    const byPath = (path: string) => {
      const found = result.baseline.artifacts.find((item) => item.relativePath === path);
      if (found === undefined) {
        throw new Error(path + " missing");
      }
      return new TextDecoder().decode(found.bytes);
    };
    return {
      ...result,
      rawSha,
      record: JSON.parse(byPath("_record.json")) as { raw: Record<string, unknown> },
      normalized: JSON.parse(byPath("Normalized Conversation.json")) as { conversation: { source: Record<string, unknown> } },
      markdown: text("standard-markdown"),
    };
  }
  const assetsFailed = (bundle: Awaited<ReturnType<typeof refresh>>["bundle"]) =>
    [bundle.markdown, bundle.docx].some((result) =>
      result.checks.some((c) => c.id === "assets:standard" && c.disposition === "fail"),
    );

  describe("Raw byte authority is preserved, never upgraded (spec 05 43.3)", () => {
    it("keeps a canonical-object Raw canonical-object in the record and the Normalized header", async () => {
      const result = await refresh({ raw: canonicalBytes, recordRaw: { byteAuthority: "canonical-object", originalByteSha256: null } });
      expect(result.record.raw.byteAuthority).toBe("canonical-object");
      expect(result.record.raw.originalByteSha256).toBeNull();
      expect(result.normalized.conversation.source.byteAuthority).toBe("canonical-object");
      expect(result.normalized.conversation.source.rawSha256).toBe(result.rawSha);
      expect(result.record.raw.sha256).toBe(result.rawSha);
      expect(artifact(result.baseline, "raw").bytes).toEqual(canonicalBytes);
    });

    it("keeps an original-bytes Raw original-bytes and the served bytes unchanged", async () => {
      const result = await refresh({
        raw: servedBytes,
        recordRaw: { byteAuthority: "original-bytes", originalByteSha256: sha256Bytes(servedBytes) },
      });
      expect(result.record.raw.byteAuthority).toBe("original-bytes");
      expect(result.record.raw.originalByteSha256).toBe(sha256Bytes(servedBytes));
      expect(result.normalized.conversation.source.byteAuthority).toBe("original-bytes");
      expect(artifact(result.baseline, "raw").bytes).toEqual(servedBytes);
    });

    it("never upgrades a Raw with no accepted label, an unreadable record, or an unproven original hash", async () => {
      for (const recordRaw of [
        {},
        null,
        { byteAuthority: "original-bytes" },
        { byteAuthority: "original-bytes", originalByteSha256: "0".repeat(64) },
      ]) {
        const result = await refresh({ raw: canonicalBytes, recordRaw });
        expect(result.record.raw.byteAuthority, JSON.stringify(recordRaw)).toBe("canonical-object");
        expect(result.record.raw.originalByteSha256).toBeNull();
        expect(result.normalized.conversation.source.byteAuthority).toBe("canonical-object");
      }
    });

    // Opus C1 option (b), spec 05 43.3: an accepted canonical-object Raw whose
    // formatting is not today's canonical serialization (a legacy pretty-printed
    // file) keeps its exact bytes and stored hash, labelled canonical-object.
    for (const [name, recordRaw] of [
      ["an accepted canonical-object record", { byteAuthority: "canonical-object", originalByteSha256: null }],
      ["a pre-feature record with no authority", {}],
      ["no readable record", null],
      ["an original-bytes claim whose hash does not match", { byteAuthority: "original-bytes", originalByteSha256: "0".repeat(64) }],
    ] as const) {
      it(`keeps pretty-printed Raw bytes and hash exactly, labelled canonical-object, with ${name}`, async () => {
        expect(servedBytes).not.toEqual(canonicalBytes);
        const result = await refresh({ raw: servedBytes, recordRaw });
        expect(artifact(result.baseline, "raw").bytes).toEqual(servedBytes);
        expect(result.rawSha).toBe(sha256Bytes(servedBytes));
        expect(result.record.raw.sha256).toBe(sha256Bytes(servedBytes));
        expect(result.record.raw.byteAuthority).toBe("canonical-object");
        expect(result.record.raw.originalByteSha256).toBeNull();
        expect(result.record.raw.canonicalObjectSha256).toBe(sha256Bytes(servedBytes));
        expect(result.normalized.conversation.source.byteAuthority).toBe("canonical-object");
        expect(result.normalized.conversation.source.rawSha256).toBe(sha256Bytes(servedBytes));
        expect(result.markdown).toContain("## You · 1");
        // The derivatives were regenerated and independently verified.
        for (const verified of [result.bundle.core, result.bundle.markdown, result.bundle.docx]) {
          expect(verified.checks.filter((c) => c.disposition === "fail")).toEqual([]);
        }
      });
    }

    it("still refuses malformed, non-object and identity-mismatched accepted Raw bytes", async () => {
      const identityMismatch = enc(JSON.stringify({ ...rawObject, id: "other", conversation_id: "other" }, null, 2) + "\n");
      for (const raw of [
        enc("{ not json"),
        enc("[1, 2, 3]\n"),
        new Uint8Array([0xef, 0xbb, 0xbf, ...servedBytes]),
        identityMismatch,
      ]) {
        await expect(
          refresh({ raw, recordRaw: { byteAuthority: "canonical-object", originalByteSha256: null } }),
        ).rejects.toThrow();
      }
    });
  });

  describe("accepted attachment rows", () => {
    const canonicalRecord = { byteAuthority: "canonical-object", originalByteSha256: null };

    it("links the accepted stored file and passes verification", async () => {
      const result = await refresh({ raw: canonicalBytes, recordRaw: canonicalRecord, rows: [row("Attachments/notes.txt", "VERIFIED")] });
      expect(result.markdown).toContain("](Attachments/notes.txt)");
      expect(assetsFailed(result.bundle)).toBe(false);
    });

    it("records the index path as the Normalized archivePath, so the core verifier agrees with the accepted row", async () => {
      const rows = [row("Attachments/notes.txt", "VERIFIED")];
      const result = await refresh({ raw: canonicalBytes, recordRaw: canonicalRecord, rows });
      const normalized = JSON.parse(
        new TextDecoder().decode(
          result.baseline.artifacts.find((item) => item.relativePath === "Normalized Conversation.json")?.bytes,
        ),
      ) as { attachments: { archivePath: string; byteSize: number; sha256: string }[] };
      expect(normalized.attachments[0]?.archivePath).toBe(`${ROOT}/Attachments/notes.txt`);
      const core = await verifyCoreSourceOutput({
        artifacts: result.baseline.artifacts.map((item) => ({ relativePath: item.relativePath, bytes: item.bytes })),
        sourceCompleteness: { completenessState: "COMPLETE", trustClass: "structured-complete", paginationProof: null },
        storedAttachments: new Map([["file-1", { byteSize: 4, sha256: "ab".repeat(32), archivePath: rows[0]!.relpath }]]),
      });
      expect(core.checks.find((item) => item.id === "normalized:attachment-evidence")?.disposition).toBe("pass");
    });

    it("renders the VERIFIED row, not an unverified one that sorts first for the same provider id", async () => {
      const result = await refresh({
        raw: canonicalBytes,
        recordRaw: canonicalRecord,
        rows: [row("Attachments/stale.txt", "QUARANTINED"), row("Attachments/notes.txt", "VERIFIED")],
      });
      expect(result.markdown).toContain("](Attachments/notes.txt)");
      expect(result.markdown).not.toContain("stale.txt");
      expect(assetsFailed(result.bundle)).toBe(false);
    });

    it("renders no link when only an unverified row exists, and demands none", async () => {
      const result = await refresh({ raw: canonicalBytes, recordRaw: canonicalRecord, rows: [row("Attachments/stale.txt", "QUARANTINED")] });
      expect(result.markdown).not.toContain("stale.txt");
      expect(assetsFailed(result.bundle)).toBe(false);
    });

    it("demands no link when the archive holds no stored attachment", async () => {
      const result = await refresh({ raw: canonicalBytes, recordRaw: canonicalRecord });
      expect(assetsFailed(result.bundle)).toBe(false);
    });
  });
});
