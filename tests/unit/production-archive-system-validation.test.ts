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

const encoder = new TextEncoder();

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
      workerHarness.exportDatabase
        .mockReset()
        .mockResolvedValue(
          new Uint8Array([9, 9, 9]),
        );
      workerHarness.dispose
        .mockReset();
    });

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
  },
);
