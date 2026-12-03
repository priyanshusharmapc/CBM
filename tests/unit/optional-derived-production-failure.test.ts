import {
  readFileSync,
  readdirSync,
} from "node:fs";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  derivedFailureWorkflowText,
  generateAndPersistOptionalDerivedOutputs,
  OptionalDerivedVerificationError,
} from "../../src/application/optional-derived-production.js";
import type {
  ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  FileSystemAccessArchiveAdapter,
  type ArchiveFileSystem,
} from "../../src/filesystem/file-system-access.js";
import type {
  OfflineReaderVendors,
} from "../../src/render/offline-reader.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

function vendors(): OfflineReaderVendors {
  const fontDirectory =
    "node_modules/katex/dist/fonts";
  return Object.freeze({
    dompurifyJavaScript:
      readFileSync(
        "node_modules/dompurify/dist/purify.min.js",
        "utf8",
      ),
    katexJavaScript:
      readFileSync(
        "node_modules/katex/dist/katex.min.js",
        "utf8",
      ),
    katexStylesheet:
      readFileSync(
        "node_modules/katex/dist/katex.min.css",
        "utf8",
      ),
    katexWoff2:
      Object.freeze(
        readdirSync(fontDirectory)
          .filter((name) =>
            name.endsWith(".woff2"),
          )
          .sort()
          .map((filename) =>
            Object.freeze({
              filename,
              bytes:
                new Uint8Array(
                  readFileSync(
                    fontDirectory +
                      "/" +
                      filename,
                  ),
                ),
            }),
          ),
      ),
  });
}

describe(
  "optional derived production failure safety",
  () => {
    it(
      "removes stale verification evidence and does not republish it when persisted readback fails",
      async () => {
        const memory =
          new MemoryFileSystemAccess();
        const baseFilesystem =
          new FileSystemAccessArchiveAdapter(
            memory.root,
          );
        await baseFilesystem
          .ensureDirectory("Derived");
        await baseFilesystem
          .writeChunks(
            "Derived/OPTIONAL_DERIVED_VERIFICATION.json",
            [
              new TextEncoder().encode(
                '{"stale":true}\n',
              ),
            ],
          );

        const filesystem =
          new Proxy(
            baseFilesystem,
            {
              get(target, property) {
                if (
                  property ===
                  "readChunks"
                ) {
                  return async function* (
                    relativePath:
                      string,
                  ) {
                    let first = true;
                    for await (
                      const chunk of
                        target.readChunks(
                          relativePath,
                        )
                    ) {
                      if (
                        first &&
                        relativePath ===
                          "Derived/Offline Reader/reader-data.json"
                      ) {
                        first = false;
                        const corrupted =
                          chunk.slice();
                        if (
                          corrupted
                            .byteLength >
                          0
                        ) {
                          corrupted[0] =
                            corrupted[0] ===
                              0x7b
                              ? 0x5b
                              : 0x7b;
                        }
                        yield corrupted;
                        continue;
                      }
                      first = false;
                      yield chunk;
                    }
                  };
                }
                const value =
                  Reflect.get(
                    target,
                    property,
                    target,
                  );
                return typeof value ===
                  "function"
                  ? value.bind(target)
                  : value;
              },
            },
          ) as ArchiveFileSystem;

        const runtime = {
          filesystem,
          rootHandle:
            memory.root,
          archiveUuid:
            "archive-derived-failure",
          worker: {
            client: {
              async hierarchy() {
                return [];
              },
            },
          },
          async currentIndexSha256() {
            return "cd".repeat(
              32,
            );
          },
          createCoordinator(
            _operationId: string,
            observeAcceptedBase:
              () => Promise<{
                readonly baseRevision:
                  number | null;
                readonly baseRawSha256:
                  string | null;
                readonly baseIndexSha256:
                  string | null;
              }>,
          ) {
            return {
              version:
                "archive-mutation-coordinator-1",
              archiveUuid:
                "archive-derived-failure",
              ownerId:
                "test-owner",
              async runExclusive(
                expectedBase: {
                  readonly baseRevision:
                    number | null;
                  readonly baseRawSha256:
                    string | null;
                  readonly baseIndexSha256:
                    string | null;
                },
                action: (
                  context: {
                    assertHeld():
                      Promise<void>;
                  },
                ) => Promise<unknown>,
              ) {
                expect(
                  await observeAcceptedBase(),
                ).toEqual(
                  expectedBase,
                );
                return action({
                  async assertHeld() {},
                });
              },
            };
          },
        } as unknown as
          ProductionArchiveRuntime;

        await expect(
          generateAndPersistOptionalDerivedOutputs({
            runtime,
            operationId:
              "derived-failure-test",
            vendors:
              vendors(),
          }),
        ).rejects.toThrow(
          /readback verification/,
        );

        await expect(
          baseFilesystem.fileExists(
            "Derived/OPTIONAL_DERIVED_VERIFICATION.json",
          ),
        ).resolves.toBe(false);
      },
    );
  },
);

describe("T041 rejection diagnosability", () => {
  it("names at most five check ids and keeps the canonical status text", () => {
    const error = new OptionalDerivedVerificationError(
      "T041 rejected generated optional derived outputs before publication",
      [
        "reader:offline-safety",
        "reader:identity",
        "files:offline-reader",
        "reader:authority",
        "reader:cache-authority",
        "share-copy:source-binding:secret-conversation",
      ],
    );
    expect(error.failingCheckIds).toEqual([
      "reader:offline-safety",
      "reader:identity",
      "files:offline-reader",
      "reader:authority",
      "reader:cache-authority",
    ]);
    expect(error.message).toBe(
      "T041 rejected generated optional derived outputs before publication: reader:offline-safety, reader:identity, files:offline-reader, reader:authority, reader:cache-authority",
    );
    expect(error.message).not.toContain("secret-conversation");
    expect(error.message).not.toContain("https://");
    const status = derivedFailureWorkflowText(
      true,
      "Clean complete: committed 3.",
      error,
    );
    expect(status.startsWith("Clean complete: committed 3.")).toBe(true);
    expect(status).toContain("reader:offline-safety");
    expect(status).toContain("derived output only; the archive is unchanged");
    expect(status).not.toContain("https://example.com/reference");
  });
});
