import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const workerHarness = vi.hoisted(() => ({
  inspect: vi.fn(),
  initialize: vi.fn(),
  rebuild: vi.fn(),
  exportDatabase: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock(
  "../../src/index/bundled-worker.js",
  () => ({
    BUNDLED_SQLITE_WORKER_VERSION:
      "bundled-sqlite-worker-1",
    createBundledArchiveIndexWorker:
      () => ({
        version:
          "bundled-sqlite-worker-1",
        client: {
          inspect:
            workerHarness.inspect,
          initialize:
            workerHarness.initialize,
          rebuild:
            workerHarness.rebuild,
          exportDatabase:
            workerHarness.exportDatabase,
        },
        dispose:
          workerHarness.dispose,
      }),
  }),
);

import {
  openProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  buildArchiveSystemArtifacts,
  REQUIRED_ARCHIVE_SYSTEM_PATHS,
} from "../../src/interop/archive-system/index.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";
import {
  normalizeProviderExposedConversation,
} from "../../src/domain/normalized-content.js";
import {
  buildRawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";
import { subscribeOperationalActivity } from "../../src/logging/operational-activity.js";

const encoder = new TextEncoder();
const contractPath = "Archive System/archive-contract.json";

function openArchive(memory: MemoryFileSystemAccess) {
  return openProductionArchiveRuntime({
    rootHandle: memory.root,
    windowValue: {} as Window,
    navigatorValue: {} as Navigator,
    now: () => "2026-10-10T00:20:00.000Z",
    idFactory: () => "contract-validation",
    qualifyWritable: false,
  });
}

describe(
  "production Archive System contract validation",
  () => {
    beforeEach(() => {
      workerHarness.inspect
        .mockReset()
        .mockResolvedValue({
          validation: {
            valid: true,
          },
          state: {
            archiveUuid:
              "archive-contract-validation",
          },
        });
      workerHarness.initialize
        .mockReset()
        .mockResolvedValue({});
      workerHarness.rebuild
        .mockReset()
        .mockResolvedValue({});
      workerHarness.exportDatabase
        .mockReset()
        .mockResolvedValue(
          new Uint8Array([9, 9, 9]),
        );
      workerHarness.dispose
        .mockReset();
    });

    it("upgrades authentic 1.1.0 generated documents on open and leaves accepted files byte-exact", async () => {
      // Unmodified generated documents, index and conversation files from the
      // synthetic v1 release seed produced by source commit 6c0036aa.
      const fixture = await JSZip.loadAsync(await readFile(
        new URL("../fixtures/archive-contract-1.1.0.zip", import.meta.url),
      ));
      const memory = new MemoryFileSystemAccess();
      for (const file of Object.values(fixture.files)) {
        memory.setFile(file.name, await file.async("uint8array"));
      }
      const before = new Map(memory.files);
      expect(JSON.parse(new TextDecoder().decode(before.get(contractPath))))
        .toMatchObject({ contractVersion: "1.1.0" });
      const generated = new Map(buildArchiveSystemArtifacts().map(
        ({ path, content }) => [path, encoder.encode(content)] as const,
      ));
      const writes = vi.spyOn(memory.files, "set");
      const upgrades: unknown[] = [];
      const unsubscribe = subscribeOperationalActivity(event => {
        if (event.eventType === "archive.system-documents-upgraded") {
          upgrades.push(event.data);
        }
      });
      try {
        const runtime = await openArchive(memory);
        runtime.close();

        expect(writes.mock.calls.map(([path]) => path).sort())
          .toEqual([...generated.keys()].sort());
        expect(memory.files).toEqual(new Map([...before, ...generated]));
        expect(memory.getFile(contractPath)).not.toEqual(before.get(contractPath));
        expect(upgrades).toEqual([{
          fromContractVersion: "1.1.0",
          toContractVersion: "1.2.0",
        }]);

        writes.mockClear();
        const reopened = await openArchive(memory);
        reopened.close();
        expect(writes).not.toHaveBeenCalled();
        expect(memory.files).toEqual(new Map([...before, ...generated]));
        expect(upgrades).toHaveLength(1);
      } finally {
        unsubscribe();
        writes.mockRestore();
      }
    });

    it.each([undefined, "{", '{"contractVersion":"2.0.0"}'])(
      "refuses an existing archive whose contract is %s",
      async content => {
        const memory = new MemoryFileSystemAccess();
        for (const artifact of buildArchiveSystemArtifacts()) {
          memory.setFile(artifact.path, encoder.encode(artifact.content));
        }
        memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, new Uint8Array([1, 2, 3]));
        if (content === undefined) {
          memory.files.delete(contractPath);
        } else {
          memory.setFile(contractPath, encoder.encode(content));
        }
        const before = new Map(memory.files);
        await expect(openArchive(memory)).rejects.toMatchObject({
          code: "ARCHIVE_SYSTEM_INCOMPLETE",
        });
        expect(memory.files).toEqual(before);
        expect(workerHarness.initialize).not.toHaveBeenCalled();
      },
    );

    it(
      "rejects a present but content-tampered required Archive System artifact before worker initialization",
      async () => {
        const memory =
          new MemoryFileSystemAccess();
        const artifacts =
          buildArchiveSystemArtifacts();
        for (const artifact of artifacts) {
          memory.setFile(
            artifact.path,
            encoder.encode(
              artifact.content,
            ),
          );
        }
        memory.setFile(
          CANONICAL_ARCHIVE_INDEX_PATH,
          new Uint8Array([1, 2, 3]),
        );

        const required =
          artifacts.find(
            (artifact) =>
              REQUIRED_ARCHIVE_SYSTEM_PATHS
                .includes(
                  artifact.path as
                    (typeof REQUIRED_ARCHIVE_SYSTEM_PATHS)[number],
                ),
          );
        expect(required).toBeDefined();
        if (required === undefined) {
          return;
        }
        memory.setFile(
          required.path,
          encoder.encode(
            required.content +
              "\nTAMPERED\n",
          ),
        );

        let runtime:
          Awaited<
            ReturnType<
              typeof openProductionArchiveRuntime
            >
          > | null = null;
        let failure:
          unknown = null;
        try {
          runtime =
            await openProductionArchiveRuntime(
              {
                rootHandle:
                  memory.root,
                windowValue:
                  {} as Window,
                navigatorValue:
                  {} as Navigator,
                now: () =>
                  "2026-10-10T00:20:00.000Z",
                idFactory: () =>
                  "contract-validation",
                qualifyWritable:
                  false,
              },
            );
        } catch (error) {
          failure = error;
        } finally {
          runtime?.close();
        }

        expect(failure).toMatchObject({
          code:
            "ARCHIVE_SYSTEM_INCOMPLETE",
        });
        expect(
          workerHarness.initialize,
        ).not.toHaveBeenCalled();
        expect(
          workerHarness.dispose,
        ).toHaveBeenCalledTimes(1);
      },
    );

    it("rebuilds a missing index from validated filesystem records under explicit Recovery", async () => {
      const memory =
        new MemoryFileSystemAccess();
      for (const artifact of buildArchiveSystemArtifacts()) {
        memory.setFile(
          artifact.path,
          encoder.encode(artifact.content),
        );
      }
      const normalized =
        normalizeProviderExposedConversation({
          conversationId: "runtime-recovery-conv",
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
            value: {
              id: "runtime-recovery-conv",
              conversation_id:
                "runtime-recovery-conv",
              title: "Runtime Recovery",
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
                    content: {
                      parts: ["Prompt"],
                    },
                  },
                },
                assistant: {
                  id: "assistant",
                  parent: "user",
                  children: [],
                  message: {
                    id: "m-assistant",
                    author: {
                      role: "assistant",
                    },
                    content: {
                      parts: ["Answer"],
                    },
                  },
                },
              },
            },
          },
          normalized,
        });
      for (const artifact of baseline.artifacts) {
        memory.setFile(
          "General/Runtime Recovery/" +
            artifact.relativePath,
          artifact.bytes,
        );
      }

      const locks = {
        async request(
          _name: string,
          _options: Readonly<Record<string, unknown>>,
          callback: () => Promise<unknown>,
        ) {
          return callback();
        },
      };
      const runtime =
        await openProductionArchiveRuntime({
          rootHandle: memory.root,
          windowValue: {} as Window,
          navigatorValue: { locks } as unknown as Navigator,
          now: () =>
            "2026-10-12T00:00:00.000Z",
          idFactory: () =>
            "runtime-recovery",
          qualifyWritable: false,
          allowFilesystemRecovery: true,
        });

      expect(
        workerHarness.rebuild,
      ).toHaveBeenCalledTimes(1);
      expect(
        workerHarness.rebuild.mock.calls[0]?.[0]
          .rows.conversations,
      ).toEqual([
        expect.objectContaining({
          conversation_id:
            "runtime-recovery-conv",
          status: "RECOVERY_REQUIRED",
        }),
      ]);
      expect(
        memory.getFile(
          CANONICAL_ARCHIVE_INDEX_PATH,
        ),
      ).toEqual(new Uint8Array([9, 9, 9]));
      runtime.close();
    });
  },
);
