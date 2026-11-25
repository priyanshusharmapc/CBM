import { describe, expect, it } from "vitest";

import type {
  ChatGptLiveClient,
  ChatGptLiveInventory,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  PORTABLE_PRODUCTION_PATH_BUDGET,
  type ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  persistSelectedProductionProjectSources,
} from "../../src/application/production-project-source.js";
import { archivePathEquivalenceKey } from "../../src/archive/path-planner.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

function inventory(): ChatGptLiveInventory {
  return Object.freeze({
    general: Object.freeze([]),
    archived: Object.freeze([]),
    starred: Object.freeze([]),
    projects: Object.freeze([
      Object.freeze({
        id: "project-1",
        name: "Project One",
        files: Object.freeze([
          Object.freeze({
            id: "source-1",
            name: "requirements.pdf",
            mimeType:
              "application/pdf",
            byteSize: 4,
          }),
          Object.freeze({
            id: "source-2",
            name: "requirements.pdf",
            mimeType:
              "application/pdf",
            byteSize: 4,
          }),
        ]),
        raw: {},
      }),
    ]),
    projectConversations: new Map(),
    paginationProofs: Object.freeze([]),
  });
}

describe("production Project Source persistence", () => {
  it("downloads with Project context, writes canonical bytes, verifies them, and indexes VERIFIED state", async () => {
    const memory =
      new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    const bytes =
      new Uint8Array([
        1, 2, 3, 4,
      ]);
    const downloads:
      Array<Record<string, unknown>> =
      [];
    const indexed =
      new Map<
        string,
        Record<string, unknown>
      >();
    const client = {
      async downloadFile(
        input: Record<
          string,
          unknown
        >,
      ) {
        downloads.push(input);
        return bytes;
      },
    } as unknown as ChatGptLiveClient;
    const workerClient = {
      async hierarchy() {
        return [];
      },
      async upsertProductionProjectSource(
        input: Record<
          string,
          unknown
        >,
      ) {
        indexed.set(
          String(input.sourceId),
          input,
        );
        return {
          ...input,
          firstSeenAt:
            input.observedAt,
        };
      },
      async productionProjectSourceState(
        sourceId: string,
      ) {
        const value =
          indexed.get(sourceId);
        return value === undefined
          ? null
          : {
              ...value,
              firstSeenAt:
                value.observedAt,
            };
      },
    };
    const runtime = {
      filesystem,
      pathBudget:
        PORTABLE_PRODUCTION_PATH_BUDGET,
      worker: {
        client: workerClient,
      },
      async persistIndexMutation(
        _id: string,
        mutate: () =>
          Promise<unknown>,
      ) {
        return await mutate();
      },
    } as unknown as ProductionArchiveRuntime;

    const result =
      await persistSelectedProductionProjectSources({
        client,
        inventory: inventory(),
        runtime,
        selectedProjectSourceIds: [
          "source-1",
          "source-2",
        ],
        runId: "run-source",
        observedAt:
          "2026-10-10T05:00:00.000Z",
        maxBytes: 1024,
      });

    expect(downloads).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fileId: "source-1",
          projectId: "project-1",
        }),
        expect.objectContaining({
          fileId: "source-2",
          projectId: "project-1",
        }),
      ]),
    );
    expect(result).toHaveLength(2);
    expect(result).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceId: "source-1",
          projectId: "project-1",
          byteSize: 4,
          sha256:
            sha256Bytes(bytes),
          verified: true,
        }),
        expect.objectContaining({
          sourceId: "source-2",
          projectId: "project-1",
          byteSize: 4,
          sha256:
            sha256Bytes(bytes),
          verified: true,
        }),
      ]),
    );
    expect(
      new Set(result.map((item) => item.relpath)).size,
    ).toBe(2);
    const relpath =
      result[0]!.relpath;
    expect(relpath).toContain(
      "Projects/Project One/Project Sources/requirements.pdf",
    );
    expect(
      await filesystem.readAllBytes(
        relpath,
      ),
    ).toEqual(bytes);
    expect(
      indexed.get("source-1"),
    ).toMatchObject({
      relpath,
      integrityState:
        "VERIFIED",
      sha256:
        sha256Bytes(bytes),
    });
  });

  it("REQ-ARCH-015 separates case-equivalent Project Source identities and reuses them on resync", async () => {
    const bytes = new TextEncoder().encode("Public");
    const files = new Map<string, Uint8Array>();
    const writes: string[] = [];
    const indexed = new Map<string, Record<string, unknown>>();
    const sourceInventory: ChatGptLiveInventory = {
      general: [], archived: [], starred: [],
      projects: [{
        id: "project-1", name: "Project One", raw: {},
        files: ["notes.txt", "Notes.txt"].map((name, index) => ({
          id: `source-${index + 1}`, name, mimeType: "text/plain", byteSize: bytes.length,
        })),
      }],
      projectConversations: new Map(), paginationProofs: [],
    };
    const runtime = {
      pathBudget: PORTABLE_PRODUCTION_PATH_BUDGET,
      filesystem: {
        async fileExists(relativePath: string) {
          return files.has(archivePathEquivalenceKey(relativePath));
        },
        async readAllBytes(relativePath: string) {
          const stored = files.get(archivePathEquivalenceKey(relativePath));
          if (stored === undefined) throw new Error("missing fake Project Source");
          return stored.slice();
        },
        async writeChunks(relativePath: string, chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>) {
          const content: number[] = [];
          for await (const chunk of chunks) content.push(...chunk);
          const key = archivePathEquivalenceKey(relativePath);
          files.set(key, new Uint8Array(content));
          writes.push(key);
        },
      },
      worker: { client: {
        async hierarchy() {
          return [
            { node_type: "project", canonical_id: "project-1", canonical_relpath: "Projects/Already/" },
            ...[...indexed].map(([sourceId, state]) => ({
              node_type: "project-source", canonical_id: sourceId, canonical_relpath: state.relpath,
            })),
          ];
        },
        async productionProjectSourceState(sourceId: string) {
          return indexed.get(sourceId) ?? null;
        },
        async upsertProductionProjectSource(input: Record<string, unknown>) {
          const row = { ...input, firstSeenAt: input.observedAt };
          indexed.set(String(input.sourceId), row);
          return row;
        },
      } },
      async persistIndexMutation(_id: string, mutate: () => Promise<unknown>) {
        return await mutate();
      },
    } as unknown as ProductionArchiveRuntime;
    const client = { async downloadFile() { return bytes; } } as unknown as ChatGptLiveClient;
    const run = async (runId: string) => await persistSelectedProductionProjectSources({
      client, runtime, inventory: sourceInventory, selectedProjectSourceIds: ["source-1", "source-2"],
      runId, observedAt: "2026-11-13T00:00:00.000Z", maxBytes: 1024,
    });

    const first = await run("run-case-alias");
    expect(first).toHaveLength(2);
    expect(new Set(first.map((row) => archivePathEquivalenceKey(row.relpath))).size).toBe(2);
    expect(first.map((row) => row.sourceId)).toEqual(["source-1", "source-2"]);
    expect(first.map((row) => row.displayName)).toEqual(["notes.txt", "Notes.txt"]);
    expect(first.every((row) => row.verified && row.relpath.startsWith("Projects/Already/Project Sources/"))).toBe(true);
    expect(writes.filter((key) => key === archivePathEquivalenceKey(first[0]!.relpath))).toHaveLength(1);
    expect(files.size).toBe(2);
    const second = await run("run-case-alias-repeat");
    expect(second.map((row) => row.relpath)).toEqual(first.map((row) => row.relpath));
    expect(writes).toHaveLength(2);
  });

  it("REQ-ARCH-015 does not reuse an identity-suffixed path owned by another Source", async () => {
    const bytes = new TextEncoder().encode("Public");
    const base = "Projects/Already/Project Sources/";
    const originalPath = base + "notes.txt";
    const occupiedSuffix = base + "file-b-notes.txt";
    const files = new Map([
      [archivePathEquivalenceKey(originalPath), bytes.slice()],
      [archivePathEquivalenceKey(occupiedSuffix), bytes.slice()],
    ]);
    const writes: string[] = [];
    const indexed = new Map<string, Record<string, unknown>>([
      ["file-a", { sourceId: "file-a", relpath: originalPath }],
      ["file-0", { sourceId: "file-0", relpath: occupiedSuffix }],
    ]);
    const runtime = {
      pathBudget: PORTABLE_PRODUCTION_PATH_BUDGET,
      filesystem: {
        async fileExists(relativePath: string) { return files.has(archivePathEquivalenceKey(relativePath)); },
        async readAllBytes(relativePath: string) {
          const content = files.get(archivePathEquivalenceKey(relativePath));
          if (content === undefined) throw new Error("missing fake source bytes");
          return content.slice();
        },
        async writeChunks(relativePath: string, chunks: Iterable<Uint8Array> | AsyncIterable<Uint8Array>) {
          const content: number[] = [];
          for await (const chunk of chunks) content.push(...chunk);
          const key = archivePathEquivalenceKey(relativePath);
          files.set(key, new Uint8Array(content));
          writes.push(key);
        },
      },
      worker: { client: {
        async hierarchy() {
          return [
            { node_type: "project", canonical_id: "project-1", canonical_relpath: "Projects/Already/" },
            ...[...indexed].map(([sourceId, state]) => ({
              node_type: "project-source", canonical_id: sourceId, canonical_relpath: state.relpath,
            })),
          ];
        },
        async productionProjectSourceState(sourceId: string) { return indexed.get(sourceId) ?? null; },
        async upsertProductionProjectSource(input: Record<string, unknown>) {
          const row = { ...input, firstSeenAt: input.observedAt };
          indexed.set(String(input.sourceId), row);
          return row;
        },
      } },
      async persistIndexMutation(_id: string, mutate: () => Promise<unknown>) { return await mutate(); },
    } as unknown as ProductionArchiveRuntime;
    const client = { async downloadFile() { return bytes; } } as unknown as ChatGptLiveClient;
    const result = await persistSelectedProductionProjectSources({
      client, runtime,
      inventory: {
        general: [], archived: [], starred: [], paginationProofs: [], projectConversations: new Map(),
        projects: [{ id: "project-1", name: "Project One", raw: {}, files: [{ id: "file-b", name: "Notes.txt", byteSize: bytes.length, mimeType: "text/plain" }] }],
      },
      selectedProjectSourceIds: ["file-b"], runId: "run-prior-suffix-owner", observedAt: "2026-11-13T00:00:00.000Z", maxBytes: 1024,
    });

    const expectedKey = archivePathEquivalenceKey(base + "file-b-" + sha256Bytes(bytes).slice(0, 12) + "-Notes.txt");
    expect(archivePathEquivalenceKey(result[0]!.relpath)).toBe(expectedKey);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ sourceId: "file-b", displayName: "Notes.txt", verified: true });
    expect(writes).toEqual([expectedKey]);
    expect(writes).not.toContain(archivePathEquivalenceKey(occupiedSuffix));
    expect(indexed.get("file-0")!.relpath).toBe(occupiedSuffix);
    expect([...indexed.keys()].sort()).toEqual(["file-0", "file-a", "file-b"]);
    expect(files.get(archivePathEquivalenceKey(occupiedSuffix))).toEqual(bytes);
  });
});
