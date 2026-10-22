import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  normalizeProviderExposedConversation,
  type NormalizedJsonValue,
} from "../../../src/domain/normalized-content.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../../src/filesystem/file-system-access.js";
import {
  initializeArchiveIndex,
  type SqliteDatabasePort,
} from "../../../src/index/archive-index.js";
import {
  rebuildDeterministicArchiveIndex,
} from "../../../src/index/rebuild.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../../src/index/sqlite-runtime.js";
import {
  buildRawNormalizedBaseline,
} from "../../../src/render/raw-normalized-baseline.js";
import {
  collectProductionArchiveIndexRebuildSnapshot,
  preserveDamagedArchiveIndex,
} from "../../../src/application/production-index-recovery.js";
import {
  MemoryFileSystemAccess,
} from "../../helpers/memory-file-system-access.js";

function rawFixture(): NormalizedJsonValue {
  return {
    id: "recovery-conv",
    conversation_id: "recovery-conv",
    title: "Filesystem Recovery Fixture",
    project_id: null,
    project_name: null,
    create_time: 1,
    update_time: 2,
    current_node: "assistant",
    mapping: {
      user: {
        id: "user",
        parent: null,
        children: ["assistant"],
        message: {
          id: "m-user",
          author: { role: "user" },
          content: { parts: ["Prompt"] },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: "m-assistant",
          author: { role: "assistant" },
          content: { parts: ["Answer"] },
        },
      },
    },
  };
}

async function seedConversation(
  memory: MemoryFileSystemAccess, root = "General/Filesystem Recovery/",
): Promise<void> {
  const normalized =
    normalizeProviderExposedConversation({
      conversationId: "recovery-conv",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [
            { type: "text", text: "Prompt" },
          ],
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "Answer" },
          ],
        },
      ],
    });
  const baseline =
    await buildRawNormalizedBaseline({
      raw: {
        authority: "canonical-object",
        value: rawFixture(),
      },
      normalized,
    });
  for (const artifact of baseline.artifacts) {
    memory.setFile(
      root + artifact.relativePath,
      artifact.bytes,
    );
  }
}

async function database(): Promise<SqliteDatabasePort> {
  const sqlite =
    (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  return openTransientSqliteDatabase(sqlite);
}

import { readCanonicalArchiveIndexBytes, reconcileCanonicalArchiveIndexReplacement } from "../../../src/index/archive-index-file.js";
import { safeReplacePaths } from "../../../src/filesystem/safe-replace.js";
import { allocateNextSafeVersionPath } from "../../../src/archive/collision-resolver.js";

describe("R8 mutation gaps 3", () => {
  it("index recovery keeps project context for Projects/<name>/Conversations/<chat>", async () => {
    const memory = new MemoryFileSystemAccess();
    await seedConversation(memory, "Projects/Fake Project/Conversations/Filesystem Recovery/");
    const report = await collectProductionArchiveIndexRebuildSnapshot({ filesystem: new FileSystemAccessArchiveAdapter(memory.root), archiveUuid: "a", now: "2026-10-12T00:00:00.000Z" });
    expect(report.snapshot.rows.conversations!.map((r) => [r.project_id, r.source_scope, r.canonical_relpath])).toEqual([["recovered-project-000c73e806dc059ed51b8008", "project", "Projects/Fake Project/Conversations/Filesystem Recovery/"]]);
    expect((report.snapshot.rows as unknown as { projects: { display_name: string; canonical_relpath: string; status: string }[] }).projects.map((r) => [r.display_name, r.canonical_relpath, r.status])).toEqual([["Fake Project", "Projects/Fake Project/", "RECOVERED"]]);
  });
  it("bounded index read: limit 0 reads an empty index; negative limit is rejected", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("Index/Archive Index.sqlite", new Uint8Array(0));
    const fs = new FileSystemAccessArchiveAdapter(memory.root);
    expect(await readCanonicalArchiveIndexBytes(fs, { maxBytes: 0 })).toEqual(new Uint8Array(0));
    await expect(readCanonicalArchiveIndexBytes(fs, { maxBytes: -1 })).rejects.toThrow("maxBytes must be a non-negative safe integer");
  });
  it("a missing promoted target is never treated as valid: previous is restored", async () => {
    const memory = new MemoryFileSystemAccess();
    const fs = new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths("Index/Archive Index.sqlite");
    memory.setFile(paths.previousPath, new Uint8Array([1]));
    await reconcileCanonicalArchiveIndexReplacement(fs, async (c) => c.length === 1 && c[0] === 1);
    expect(memory.getFile(paths.targetPath)).toEqual(new Uint8Array([1]));
    expect(memory.getFile(paths.previousPath)).toBeUndefined();
  });
  it("collision allocation that runs out of suffix headroom reports the allocator-level error", () => {
    const budget = { archiveRootAbsoluteLength: 30, maxAbsolutePathLength: 220, maxSegmentLength: 96, collisionSuffixReserve: 0 };
    const requested = "General/" + "A".repeat(96);
    expect(() => allocateNextSafeVersionPath({ requestedPath: requested, occupiedPaths: [requested], budget })).toThrow("no non-overwriting Version N path fits the collision/path budget");
  });
});

import { createHash } from "node:crypto";
import { sanitizeForensicJson } from "../../../src/security/privacy-redaction.js";
import { reconcileArchiveInventory } from "../../../src/domain/archive-inventory.js";
import { projectIdentity } from "../../../src/domain/identity.js";

describe("R8 mutation gaps 3b", () => {
  it("content summaries hash a key-sorted serialization, and null content is summarized as 'null'", () => {
    const sha = (s: string) => createHash("sha256").update(s).digest("hex");
    const a = sanitizeForensicJson({ content: { b: 1, a: [2, null] } }).value as { content: { sha256: string; byteSize: number } };
    expect(a.content).toEqual({ redacted: true, kind: "content-summary", byteSize: 20, sha256: sha('{"a":[2,null],"b":1}') });
    const n = sanitizeForensicJson({ body: null }).value as { body: { sha256: string; byteSize: number } };
    expect(n.body).toEqual({ redacted: true, kind: "content-summary", byteSize: 4, sha256: sha("null") });
  });
  it("project metadata with null and nested values is kept exactly and deep-frozen", () => {
    const inv = reconcileArchiveInventory([{ kind: "project", identity: projectIdentity("p-1"), displayName: "Fake Project", metadata: { note: null, nested: { k: "v" } } } as never]);
    const snap = inv.projects[0]!.metadataSnapshots[0] as unknown as Record<string, unknown>;
    expect(snap).toEqual({ note: null, nested: { k: "v" } });
    expect([Object.isFrozen(snap), Object.isFrozen(snap.nested)]).toEqual([true, true]);
  });
});
