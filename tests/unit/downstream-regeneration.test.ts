import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  prepareDownstreamRegeneration,
  promoteDownstreamRegeneration,
  storedAssetPathsFromAttachments,
  verifyCandidateDerivatives,
  type PrepareDownstreamRegenerationInput,
} from "../../src/application/downstream-regeneration.js";
import type {
  ConversationTransactionPreparationGuard,
  ConversationTransactionPromotionGuard,
} from "../../src/archive/conversation-transaction.js";
import {
  normalizeProviderExposedConversation,
  type NormalizedJsonValue,
} from "../../src/domain/normalized-content.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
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
import { sha256Bytes } from "../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const ROOT = "General/Regeneration fixture";
const RUN_ID = "run-t037";
const COMMIT_ID = "commit-t037";
const T0 = "2026-10-04T13:30:00.000Z";
const T1 = "2026-10-04T13:31:00.000Z";
const T2 = "2026-10-04T13:32:00.000Z";
const T3 = "2026-10-04T13:33:00.000Z";
const T4 = "2026-10-04T13:34:00.000Z";

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function rawFixture(answer: string): NormalizedJsonValue {
  return {
    id: "conv-t037",
    conversation_id: "conv-t037",
    title: "Regeneration fixture",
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

function normalizedFixture(answer: string) {
  return normalizeProviderExposedConversation({
    conversationId: "conv-t037",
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
  });
}

async function baseline(
  answer: string,
): Promise<RawNormalizedBaseline> {
  return buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: rawFixture(answer) },
    normalized: normalizedFixture(answer),
  });
}

function artifact(
  baselineValue: RawNormalizedBaseline,
  role: string,
) {
  const item = baselineValue.artifacts.find(
    (candidate) => candidate.role === role,
  );
  if (item === undefined) {
    throw new Error("missing baseline artifact " + role);
  }
  return item;
}

function seedRun(database: SqliteDatabasePort): void {
  execute(
    database,
    `INSERT INTO runs(
       run_id, mode, started_at, ended_at, status,
       scope_json, settings_fingerprint,
       archive_base_generation, archive_final_generation,
       summary_relpath, forensic_manifest_relpath
     ) VALUES(
       ?1, 'incremental-sync', ?2, NULL, 'RUNNING',
       '{}', 'settings-t037', 0, NULL, NULL, NULL
     )`,
    [RUN_ID, T0],
  );
}

function seedRevision(
  database: SqliteDatabasePort,
  baselineValue: RawNormalizedBaseline,
  revision: number,
  current: boolean,
  previousRaw: string | null,
): void {
  const raw = artifact(baselineValue, "raw");
  execute(
    database,
    `INSERT INTO conversation_revisions(
       conversation_id, revision_no, accepted_at, source_observed_at,
       raw_relpath, raw_sha256, source_fingerprint, source_class,
       completeness_state, message_count, exchange_count, asset_count,
       previous_raw_sha256, acceptance_class, acceptance_reason,
       run_id, is_current
     ) VALUES(
       'conv-t037', ?1, ?2, ?2,
       ?3, ?4, ?5, 'STRUCTURED_COMPLETE',
       'COMPLETE', 2, 1, 0,
       ?6, 'accepted', 'fixture', ?7, ?8
     )`,
    [
      revision,
      T0,
      ROOT + "/Raw Conversation.json",
      raw.sha256,
      "fingerprint-" + String(revision),
      previousRaw,
      RUN_ID,
      current ? 1 : 0,
    ],
  );
}

function seedOutputs(
  database: SqliteDatabasePort,
  baselineValue: RawNormalizedBaseline,
  revision: number,
): void {
  const bindings = [
    ["normalized", "normalized"],
    ["standard-markdown", "standard-markdown"],
    ["standard-docx", "standard-docx"],
    ["full-fidelity-markdown", "full-fidelity-markdown"],
  ] as const;
  for (const [outputKind, role] of bindings) {
    const item = artifact(baselineValue, role);
    execute(
      database,
      `INSERT INTO conversation_outputs(
         conversation_id, revision_no, output_kind, relpath,
         sha256, byte_size, verifier_state, verified_at
       ) VALUES(
         'conv-t037', ?1, ?2, ?3, ?4, ?5, 'PASS', ?6
       )`,
      [
        revision,
        outputKind,
        item.relativePath,
        item.sha256,
        item.bytes.byteLength,
        T0,
      ],
    );
  }
}

async function indexPair(
  runtime: SqliteRuntimePort,
  oldBaseline: RawNormalizedBaseline,
  newBaseline: RawNormalizedBaseline,
): Promise<{
  readonly base: Uint8Array;
  readonly candidateBeforeDerivatives: Uint8Array;
}> {
  const database = openTransientSqliteDatabase(runtime);
  initializeArchiveIndex(database, {
    archiveUuid: "archive-t037",
    now: T0,
  });
  seedRun(database);
  const oldRaw = artifact(oldBaseline, "raw");
  const oldNormalized = artifact(oldBaseline, "normalized");
  execute(
    database,
    `INSERT INTO conversations(
       conversation_id, project_id, display_title, canonical_relpath,
       source_scope, current_revision, current_raw_sha256,
       current_normalized_sha256, completeness_state, status,
       first_archived_at, last_checked_at, last_accepted_at,
       sync_check_count, increment_count, repair_count,
       rejected_candidate_count
     ) VALUES(
       'conv-t037', NULL, 'Regeneration fixture', ?1,
       'general', 1, ?2, ?3, 'COMPLETE', 'ACCEPTED',
       ?4, ?4, ?4, 0, 0, 0, 0
     )`,
    [ROOT + "/", oldRaw.sha256, oldNormalized.sha256, T0],
  );
  seedRevision(database, oldBaseline, 1, true, null);
  seedOutputs(database, oldBaseline, 1);
  const base = exportSqliteDatabase(runtime, database);

  const newRaw = artifact(newBaseline, "raw");
  execute(
    database,
    "UPDATE conversation_revisions SET is_current = 0 WHERE conversation_id = 'conv-t037'",
  );
  seedRevision(database, newBaseline, 2, true, oldRaw.sha256);
  execute(
    database,
    `UPDATE conversations
     SET current_revision = 2,
         current_raw_sha256 = ?1,
         current_normalized_sha256 = ?2,
         last_accepted_at = ?3
     WHERE conversation_id = 'conv-t037'`,
    [newRaw.sha256, oldNormalized.sha256, T1],
  );

  // Deliberately seed revision 2 with stale derivative bindings. T037 must
  // replace these rather than patching or trusting them.
  seedOutputs(database, oldBaseline, 2);
  execute(
    database,
    `INSERT INTO verification_results(
       verification_id, run_id, conversation_id, revision_no,
       verifier, scope, state, checks_json, evidence_relpath, created_at
     ) VALUES(
       'stale-t038', ?1, 'conv-t037', 2,
       'T038', 'core-source-output', 'PASS', '[]',
       ?2, ?3
     )`,
    [RUN_ID, ROOT + "/old-verification.json", T1],
  );
  const candidateBeforeDerivatives = exportSqliteDatabase(
    runtime,
    database,
  );
  database.close();
  return { base, candidateBeforeDerivatives };
}

function guard(
  baseRevision: number,
  baseRawSha256: string,
  baseIndexSha256: string,
): ConversationTransactionPreparationGuard &
  ConversationTransactionPromotionGuard {
  return {
    async observeAcceptedBase() {
      return {
        writerCoordinationValidated: true,
        baseRevision,
        baseRawSha256,
        baseIndexSha256,
      };
    },
    async assertWriterLeaseHeld() {},
  };
}

function request(input: {
  readonly memory: MemoryFileSystemAccess;
  readonly runtime: SqliteRuntimePort;
  readonly oldBaseline: RawNormalizedBaseline;
  readonly newBaseline: RawNormalizedBaseline;
  readonly candidateIndex: Uint8Array;
  readonly completeness?: "COMPLETE" | "PARTIAL";
}): PrepareDownstreamRegenerationInput {
  const filesystem = new FileSystemAccessArchiveAdapter(
    input.memory.root,
  );
  const oldRaw = artifact(input.oldBaseline, "raw");
  const baseIndex = input.memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH);
  if (baseIndex === undefined) {
    throw new Error("base index missing");
  }
  const comparisonGuard = guard(
    1,
    oldRaw.sha256,
    sha256Bytes(baseIndex),
  );
  const answer = "New accepted answer 🚀 bound to revision two.";
  return {
    filesystem,
    sqlite: input.runtime,
    raw: {
      authority: "canonical-object",
      value: rawFixture(answer),
    },
    normalizeRaw(raw) {
      expect(raw).toEqual({
        authority: "canonical-object",
        value: rawFixture(answer),
      });
      return normalizedFixture(answer);
    },
    sourceCompleteness:
      input.completeness === "PARTIAL"
        ? {
            completenessState: "PARTIAL",
            trustClass: "dom-fallback",
            paginationProof: null,
          }
        : {
            completenessState: "COMPLETE",
            trustClass: "structured-complete",
            paginationProof: null,
          },
    deterministicComparisonPassed: true,
    conversationRoot: ROOT,
    commitId: COMMIT_ID,
    runId: RUN_ID,
    baseRevision: 1,
    baseRawSha256: oldRaw.sha256,
    baseIndexSha256: sha256Bytes(baseIndex),
    candidateIndexBytesBeforeDerivatives: input.candidateIndex,
    timestamps: {
      startedAt: T0,
      stagedAt: T1,
      verifiedAt: T2,
      indexStagedAt: T3,
    },
    guard: comparisonGuard,
  };
}

function seedFilesystem(
  oldBaseline: RawNormalizedBaseline,
  oldIndex: Uint8Array,
): MemoryFileSystemAccess {
  const memory = new MemoryFileSystemAccess();
  for (const item of oldBaseline.artifacts) {
    memory.setFile(ROOT + "/" + item.relativePath, item.bytes);
  }
  memory.setFile(
    ROOT + "/_verification.json",
    new TextEncoder().encode("old verification\n"),
  );
  memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, oldIndex);
  return memory;
}

describe("T037 downstream regeneration", () => {
  it("keeps the previous readable set authoritative until verified replacement promotion closes", async () => {
    const runtime = await sqlite();
    const oldBaseline = await baseline("Old accepted answer.");
    const newBaseline = await baseline(
      "New accepted answer 🚀 bound to revision two.",
    );
    const indexes = await indexPair(runtime, oldBaseline, newBaseline);
    const memory = seedFilesystem(oldBaseline, indexes.base);
    const input = request({
      memory,
      runtime,
      oldBaseline,
      newBaseline,
      candidateIndex: indexes.candidateBeforeDerivatives,
    });

    const prepared = await prepareDownstreamRegeneration(input);
    expect(prepared.transaction.state).toBe("INDEX_STAGED");
    expect(prepared.candidateRevision).toBe(2);
    expect(prepared.candidateRawSha256).not.toBe(
      artifact(oldBaseline, "raw").sha256,
    );
    expect(prepared.coreVerification.disposition).toBe("pass");
    expect(prepared.markdownVerification.disposition).toBe("pass");
    expect(prepared.docxVerification.disposition).toBe("pass");

    // Staged replacement is not current authority.
    for (const old of oldBaseline.artifacts) {
      expect(
        Array.from(memory.getFile(ROOT + "/" + old.relativePath) ?? []),
      ).toEqual(Array.from(old.bytes));
    }
    expect(
      new TextDecoder().decode(
        memory.getFile(ROOT + "/_verification.json"),
      ),
    ).toBe("old verification\n");
    expect(
      Array.from(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? []),
    ).toEqual(Array.from(indexes.base));

    const promotion = await promoteDownstreamRegeneration(
      input.filesystem,
      prepared,
      input.guard as ConversationTransactionPromotionGuard,
      T4,
    );
    expect(promotion.manifest.state).toBe("COMMITTED");

    for (const current of prepared.baseline.artifacts) {
      expect(
        Array.from(
          memory.getFile(ROOT + "/" + current.relativePath) ?? [],
        ),
      ).toEqual(Array.from(current.bytes));
    }
    expect(
      Array.from(
        memory.getFile(ROOT + "/_verification.json") ?? [],
      ),
    ).toEqual(Array.from(prepared.verificationArtifact.bytes));
    expect(
      Array.from(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? []),
    ).toEqual(Array.from(prepared.candidateIndexBytes));

    const retainedRaw = memory.getFile(
      ROOT + "/Revisions/Revision 0001/Raw Conversation.json",
    );
    expect(retainedRaw).toBeDefined();
    expect(
      memory.getFile(
        ROOT + "/Revisions/Revision 0001/Conversation.md",
      ),
    ).toBeUndefined();

    const database = openTransientSqliteDatabase(
      runtime,
      memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH),
    );
    const conversation = queryRows<{
      current_revision: number | bigint;
      current_raw_sha256: string;
      current_normalized_sha256: string;
    }>(
      database,
      `SELECT current_revision, current_raw_sha256,
              current_normalized_sha256
       FROM conversations
       WHERE conversation_id = 'conv-t037'`,
    )[0];
    expect(Number(conversation?.current_revision)).toBe(2);
    expect(conversation?.current_raw_sha256).toBe(
      artifact(prepared.baseline, "raw").sha256,
    );
    expect(conversation?.current_normalized_sha256).toBe(
      artifact(prepared.baseline, "normalized").sha256,
    );

    const outputs = queryRows<{
      output_kind: string;
      sha256: string;
      revision_no: number | bigint;
      verifier_state: string;
    }>(
      database,
      `SELECT output_kind, sha256, revision_no, verifier_state
       FROM conversation_outputs
       WHERE conversation_id = 'conv-t037'
         AND revision_no = 2
       ORDER BY output_kind`,
    );
    expect(outputs).toHaveLength(4);
    expect(outputs.every((row) => Number(row.revision_no) === 2)).toBe(true);
    expect(outputs.every((row) => row.verifier_state === "PASS")).toBe(true);
    expect(
      outputs.some(
        (row) =>
          row.sha256 === artifact(oldBaseline, "normalized").sha256,
      ),
    ).toBe(false);

    const verification = queryRows<{
      verifier: string;
      state: string;
      evidence_relpath: string;
    }>(
      database,
      `SELECT verifier, state, evidence_relpath
       FROM verification_results
       WHERE conversation_id = 'conv-t037'
         AND revision_no = 2
       ORDER BY verifier`,
    );
    expect(verification.map((row) => row.verifier)).toEqual([
      "T038",
      "T039",
      "T040",
    ]);
    expect(verification.every((row) => row.state === "PASS")).toBe(true);
    expect(
      verification.every(
        (row) => row.evidence_relpath === ROOT + "/_verification.json",
      ),
    ).toBe(true);
    database.close();
  });

  it("refuses a candidate index that still binds current state to the prior Raw revision", async () => {
    const runtime = await sqlite();
    const oldBaseline = await baseline("Old accepted answer.");
    const newBaseline = await baseline(
      "New accepted answer 🚀 bound to revision two.",
    );
    const indexes = await indexPair(runtime, oldBaseline, newBaseline);
    const memory = seedFilesystem(oldBaseline, indexes.base);
    const input = request({
      memory,
      runtime,
      oldBaseline,
      newBaseline,
      candidateIndex: indexes.base,
    });

    await expect(
      prepareDownstreamRegeneration(input),
    ).rejects.toMatchObject({
      code: "CANDIDATE_INDEX_BINDING_MISMATCH",
    });
    expect(
      Array.from(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? []),
    ).toEqual(Array.from(indexes.base));
    expect(
      Array.from(
        memory.getFile(ROOT + "/Raw Conversation.json") ?? [],
      ),
    ).toEqual(Array.from(artifact(oldBaseline, "raw").bytes));
  });

  it("does not stage or replace current derivatives when required independent verification cannot close", async () => {
    const runtime = await sqlite();
    const oldBaseline = await baseline("Old accepted answer.");
    const newBaseline = await baseline(
      "New accepted answer 🚀 bound to revision two.",
    );
    const indexes = await indexPair(runtime, oldBaseline, newBaseline);
    const memory = seedFilesystem(oldBaseline, indexes.base);
    const input = request({
      memory,
      runtime,
      oldBaseline,
      newBaseline,
      candidateIndex: indexes.candidateBeforeDerivatives,
      completeness: "PARTIAL",
    });

    await expect(
      prepareDownstreamRegeneration(input),
    ).rejects.toMatchObject({
      code: "VERIFICATION_FAILED",
    });
    expect(
      Array.from(
        memory.getFile(ROOT + "/Conversation.md") ?? [],
      ),
    ).toEqual(
      Array.from(artifact(oldBaseline, "standard-markdown").bytes),
    );
    expect(
      Array.from(memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? []),
    ).toEqual(Array.from(indexes.base));
    expect(
      [...memory.files.keys()].some((path) =>
        path.startsWith("_transactions/" + COMMIT_ID),
      ),
    ).toBe(false);
  });
});

// Lane F follow-up: the independent verifiers must be given the accepted
// stored path of each attachment, so a rendered link to the wrong file fails.
describe("stored attachment link evidence for derivative verification", () => {
  const accepted = [
    { providerId: "file-1", relpath: `${ROOT}/Attachments/notes.txt`, integrityState: "VERIFIED" },
    { providerId: "file-2", relpath: `${ROOT}/Attachments/other.txt`, integrityState: "QUARANTINED" },
    { providerId: null, relpath: `${ROOT}/Attachments/anon.txt`, integrityState: "VERIFIED" },
  ];

  it("builds conversation-relative paths from VERIFIED accepted rows only", () => {
    const map = storedAssetPathsFromAttachments(`${ROOT}/`, accepted);
    expect([...map]).toEqual([["file-1", "Attachments/notes.txt"]]);
    expect(storedAssetPathsFromAttachments(ROOT, []).size).toBe(0);
  });

  async function baselineWithLink(relpath: string): Promise<RawNormalizedBaseline> {
    const normalized = normalizeProviderExposedConversation({
      conversationId: "conv-links",
      messages: [
        {
          messageId: "m-u",
          sourceRole: "user",
          sourceExtras: { sourceNodeId: "u", parentNodeId: null, childNodeIds: ["a"] },
          content: [
            { type: "text", text: "Read the notes" },
            {
              type: "file-attachment",
              asset: { sourceId: "file-1", providerId: "file-1", originalName: "notes.txt", mimeType: "text/plain", byteSize: 4, sha256: "ab".repeat(32), sourceCategory: "file" },
            },
          ],
        },
        { messageId: "m-a", sourceRole: "assistant", sourceExtras: { sourceNodeId: "a", parentNodeId: "u", childNodeIds: [] }, content: [{ type: "text", text: "Read." }] },
      ],
    });
    return buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: { id: "conv-links", conversation_id: "conv-links", title: "Links", current_node: "a", mapping: { u: { id: "u", parent: null, children: ["a"], message: { id: "m-u", author: { role: "user" }, content: { parts: ["Read the notes"] } } }, a: { id: "a", parent: "u", children: [], message: { id: "m-a", author: { role: "assistant" }, content: { parts: ["Read."] } } } } } as NormalizedJsonValue },
      normalized,
      presentation: {
        assets: new Map([
          ["file-1", { relpath, originalName: "notes.txt", mimeType: "text/plain", byteSize: 4, sha256: "ab".repeat(32) }],
        ]),
      },
    });
  }
  const COMPLETE = { completenessState: "COMPLETE", trustClass: "structured-complete", paginationProof: null } as const;
  const linkFailed = (bundle: Awaited<ReturnType<typeof verifyCandidateDerivatives>>) =>
    bundle.markdown.checks.some((c) => c.id === "assets:standard" && c.disposition === "fail") ||
    bundle.docx.checks.some((c) => c.id === "assets:standard" && c.disposition === "fail");

  it("passes when the rendered link is the accepted path, fails when it points elsewhere", async () => {
    const map = storedAssetPathsFromAttachments(ROOT, accepted);
    const right = await baselineWithLink("Attachments/notes.txt");
    const wrong = await baselineWithLink("Attachments/forged.txt");
    expect(Buffer.from(artifactBytes(right, "Conversation.md")).equals(Buffer.from(artifactBytes(wrong, "Conversation.md")))).toBe(false);
    expect(linkFailed(await verifyCandidateDerivatives(right, COMPLETE, map))).toBe(false);
    expect(linkFailed(await verifyCandidateDerivatives(wrong, COMPLETE, map))).toBe(true);
    // Pass-with-no-assets: no accepted stored path, no link is demanded.
    expect(linkFailed(await verifyCandidateDerivatives(wrong, COMPLETE, new Map()))).toBe(false);
    expect(linkFailed(await verifyCandidateDerivatives(wrong, COMPLETE))).toBe(false);
  });
});

function artifactBytes(baseline: RawNormalizedBaseline, path: string): Uint8Array {
  const found = baseline.artifacts.find((artifact) => artifact.relativePath === path);
  if (found === undefined) {
    throw new Error(`${path} missing`);
  }
  return found.bytes;
}
