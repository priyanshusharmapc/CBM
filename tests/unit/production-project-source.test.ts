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
});
