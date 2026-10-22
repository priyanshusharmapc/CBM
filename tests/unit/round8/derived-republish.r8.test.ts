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
  generateAndPersistOptionalDerivedOutputs,
} from "../../../src/application/optional-derived-production.js";
import type {
  ProductionArchiveRuntime,
} from "../../../src/application/production-archive-runtime.js";
import {
  FileSystemAccessArchiveAdapter,
  type ArchiveFileSystem,
} from "../../../src/filesystem/file-system-access.js";
import type {
  OfflineReaderVendors,
} from "../../../src/render/offline-reader.js";
import {
  MemoryFileSystemAccess,
} from "../../helpers/memory-file-system-access.js";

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

describe("R8J gap: optional derived republish removes stale subtrees recursively", () => {
  it("non-empty Offline Reader / Redacted Share Copy subtrees from an earlier run are removed with recursive:true and regenerated", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const stale = new TextEncoder().encode("stale-from-earlier-run\n");
    memory.setFile("Derived/OPTIONAL_DERIVED_VERIFICATION.json", stale);
    memory.setFile("Derived/Offline Reader/stale-leftover.html", stale);
    memory.setFile("Derived/Offline Reader/nested/stale-deep.json", stale);
    memory.setFile("Derived/Redacted Share Copy/General/stale-copy.md", stale);
    memory.setFile("Derived/Keep Me/unrelated.txt", stale);
    const runtime = {
      filesystem,
      rootHandle: memory.root,
      archiveUuid: "archive-derived-r8j",
      worker: { client: { async hierarchy() { return []; } } },
      async currentIndexSha256() { return "cd".repeat(32); },
      createCoordinator(_id: string, observe: () => Promise<unknown>) {
        return {
          version: "archive-mutation-coordinator-1",
          archiveUuid: "archive-derived-r8j",
          ownerId: "test-owner",
          async runExclusive(expected: unknown, action: (c: { assertHeld(): Promise<void> }) => Promise<unknown>) {
            expect(await observe()).toEqual(expected);
            return action({ async assertHeld() {} });
          },
        };
      },
    } as unknown as ProductionArchiveRuntime;

    await generateAndPersistOptionalDerivedOutputs({ runtime, operationId: "derived-r8j", vendors: vendors() });

    const files = [...memory.files.keys()].filter((k) => k.startsWith("Derived/")).sort();
    expect(files.filter((k) => k.includes("stale"))).toEqual([]);
    expect(memory.getFile("Derived/Keep Me/unrelated.txt")).toEqual(stale);
    expect(files.filter((k) => !k.includes("/vendor/fonts/"))).toEqual([
      "Derived/Keep Me/unrelated.txt",
      "Derived/OPTIONAL_DERIVED_VERIFICATION.json",
      "Derived/Offline Reader/index.html",
      "Derived/Offline Reader/reader-cache/search-index.json",
      "Derived/Offline Reader/reader-data.json",
      "Derived/Offline Reader/reader-manifest.json",
      "Derived/Offline Reader/reader.css",
      "Derived/Offline Reader/reader.js",
      "Derived/Offline Reader/vendor/katex.min.css",
      "Derived/Offline Reader/vendor/katex.min.js",
      "Derived/Offline Reader/vendor/purify.min.js",
    ]);
    expect(files.filter((k) => k.includes("/vendor/fonts/")).length).toBe(vendors().katexWoff2.length);
    expect(JSON.parse(new TextDecoder().decode(memory.getFile("Derived/OPTIONAL_DERIVED_VERIFICATION.json")))).not.toHaveProperty("stale");
    expect([...memory.directories].filter((d) => d.startsWith("Derived/Redacted Share Copy"))).toEqual([]);
    expect([...memory.directories].filter((d) => d.includes("nested"))).toEqual([]);
  });
});
