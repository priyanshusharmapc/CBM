import {
  SplitDataReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
} from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";

import {
  buildArchivePackage,
  verifyArchivePackage,
  type ArchivePackageManifest,
} from "../../src/render/archive-packaging.js";
import {
  StreamingSha256,
  sha256ArchiveFile,
} from "../../src/security/sha256.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

function bytes(length: number, seed = 17): Uint8Array {
  const result = new Uint8Array(length);
  let value = seed >>> 0;
  for (let index = 0; index < length; index += 1) {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    result[index] = value & 0xff;
  }
  return result;
}

async function openPackage(
  memory: MemoryFileSystemAccess,
  manifest: ArchivePackageManifest,
) {
  const readers = manifest.volumes
    .slice()
    .sort((a, b) => a.partNumber - b.partNumber)
    .map((volume) => {
      const data = memory.getFile(volume.path);
      if (data === undefined) {
        throw new Error("missing volume in test: " + volume.path);
      }
      return new Uint8ArrayReader(data);
    });
  const reader = new ZipReader(
    new SplitDataReader(readers),
    { useWebWorkers: false },
  );
  return reader;
}

describe("T010 bounded streaming package output", () => {
  it("keeps packaging off by default and does not touch archive files", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("General/Test/Raw Conversation.json", bytes(64));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    const result = await buildArchivePackage(filesystem, {
      packageId: "disabled-package",
      archiveGeneration: 4,
      createdAt: "2026-10-04T00:00:00.000Z",
      entries: [
        {
          sourcePath: "General/Test/Raw Conversation.json",
          packagePath: "General/Test/Raw Conversation.json",
        },
      ],
    });

    expect(result).toEqual({
      state: "DISABLED",
      canonicalArchiveAuthority: false,
    });
    expect(
      [...memory.files.keys()].some((path) =>
        path.startsWith("Packages/"),
      ),
    ).toBe(false);
  });

  it("creates and verifies a single-volume Zip64-capable derived package without changing source bytes", async () => {
    const memory = new MemoryFileSystemAccess();
    const raw = bytes(512, 9);
    const markdown = new TextEncoder().encode("# Hello\n");
    memory.setFile("General/Test/Raw Conversation.json", raw);
    memory.setFile("General/Test/Conversation.md", markdown);
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    const result = await buildArchivePackage(filesystem, {
      enabled: true,
      packageId: "small-package",
      archiveGeneration: 7,
      createdAt: "2026-10-04T00:01:00.000Z",
      maxVolumeBytes: 16 * 1024,
      entries: [
        {
          sourcePath: "General/Test/Raw Conversation.json",
          packagePath: "General/Test/Raw Conversation.json",
        },
        {
          sourcePath: "General/Test/Conversation.md",
          packagePath: "General/Test/Conversation.md",
        },
      ],
    });
    expect(result.state).toBe("COMPLETE");
    if (result.state !== "COMPLETE") return;

    expect(result.manifest.canonicalArchiveAuthority).toBe(false);
    expect(result.manifest.zip64Capable).toBe(true);
    expect(result.manifest.volumes).toHaveLength(1);
    expect(result.manifest.volumes[0]?.byteSize).toBeGreaterThan(0);
    expect(result.manifest.indexPath).toBe(
      "Packages/small-package/package-manifest.json",
    );
    expect(
      await verifyArchivePackage(filesystem, result.manifest),
    ).toMatchObject({
      complete: true,
      partCount: 1,
    });
    expect(memory.getFile("General/Test/Raw Conversation.json")).toEqual(raw);
    expect(memory.getFile("General/Test/Conversation.md")).toEqual(markdown);

    const reader = await openPackage(memory, result.manifest);
    try {
      const entries = await reader.getEntries();
      expect(entries.map((entry) => entry.filename).sort()).toEqual([
        "General/Test/Conversation.md",
        "General/Test/Raw Conversation.json",
      ]);
      const rawEntry = entries.find(
        (entry) =>
          entry.filename ===
          "General/Test/Raw Conversation.json",
      );
      expect(rawEntry).toBeDefined();
      if (rawEntry === undefined || rawEntry.directory) {
        throw new Error("expected Raw package entry to be a file");
      }
      expect(
        await rawEntry.getData(new Uint8ArrayWriter()),
      ).toEqual(raw);
    } finally {
      await reader.close();
    }
  });

  it("creates a split package whose ordered parts verify and re-open through SplitDataReader", async () => {
    const memory = new MemoryFileSystemAccess();
    const one = bytes(1500, 31);
    const two = bytes(1700, 47);
    memory.setFile("General/A/one.bin", one);
    memory.setFile("General/A/two.bin", two);
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    const result = await buildArchivePackage(filesystem, {
      enabled: true,
      packageId: "split-package",
      archiveGeneration: 9,
      createdAt: "2026-10-04T00:02:00.000Z",
      maxVolumeBytes: 768,
      entries: [
        {
          sourcePath: "General/A/one.bin",
          packagePath: "General/A/one.bin",
        },
        {
          sourcePath: "General/A/two.bin",
          packagePath: "General/A/two.bin",
        },
      ],
    });
    expect(result.state).toBe("COMPLETE");
    if (result.state !== "COMPLETE") return;

    expect(result.manifest.volumes.length).toBeGreaterThan(1);
    expect(
      result.manifest.volumes.every(
        (volume) => volume.byteSize <= 768,
      ),
    ).toBe(true);
    expect(
      result.manifest.volumes.map(
        (volume) => volume.partNumber,
      ),
    ).toEqual(
      Array.from(
        { length: result.manifest.volumes.length },
        (_, index) => index + 1,
      ),
    );

    const verification = await verifyArchivePackage(
      filesystem,
      result.manifest,
    );
    expect(verification.partCount).toBe(
      result.manifest.volumes.length,
    );

    const reader = await openPackage(memory, result.manifest);
    try {
      const entries = await reader.getEntries();
      expect(entries).toHaveLength(2);
      const first = entries.find(
        (entry) => entry.filename === "General/A/one.bin",
      );
      const second = entries.find(
        (entry) => entry.filename === "General/A/two.bin",
      );
      if (
        first === undefined ||
        first.directory ||
        second === undefined ||
        second.directory
      ) {
        throw new Error("expected split package entries to be files");
      }
      expect(
        await first.getData(new Uint8ArrayWriter()),
      ).toEqual(one);
      expect(
        await second.getData(new Uint8ArrayWriter()),
      ).toEqual(two);
    } finally {
      await reader.close();
    }

    expect(memory.maxObservedWriteChunkBytes).toBeLessThanOrEqual(
      1024 * 1024,
    );
  });

  it("fails visibly when a required part is missing or changed", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("General/A/data.bin", bytes(2200, 71));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    const result = await buildArchivePackage(filesystem, {
      enabled: true,
      packageId: "verify-package",
      archiveGeneration: 10,
      createdAt: "2026-10-04T00:03:00.000Z",
      maxVolumeBytes: 700,
      entries: [
        {
          sourcePath: "General/A/data.bin",
          packagePath: "General/A/data.bin",
        },
      ],
    });
    expect(result.state).toBe("COMPLETE");
    if (result.state !== "COMPLETE") return;

    const first = result.manifest.volumes[0];
    expect(first).toBeDefined();
    if (first === undefined) return;

    await filesystem.removeFile(first.path);
    await expect(
      verifyArchivePackage(filesystem, result.manifest),
    ).rejects.toMatchObject({ code: "VOLUME_MISSING" });

    memory.setFile(first.path, bytes(first.byteSize, 99));
    await expect(
      verifyArchivePackage(filesystem, result.manifest),
    ).rejects.toMatchObject({ code: "VOLUME_HASH_MISMATCH" });
  });

  it("rejects self-consistent non-ZIP volume bytes and manifest entry drift", async () => {
    const memory = new MemoryFileSystemAccess();
    const source = bytes(512, 101);
    memory.setFile("General/A/data.bin", source);
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    const result = await buildArchivePackage(filesystem, {
      enabled: true,
      packageId: "verify-structure",
      archiveGeneration: 12,
      createdAt: "2026-10-09T00:00:00.000Z",
      maxVolumeBytes: 16 * 1024,
      entries: [
        {
          sourcePath: "General/A/data.bin",
          packagePath: "General/A/data.bin",
        },
      ],
    });
    expect(result.state).toBe("COMPLETE");
    if (result.state !== "COMPLETE") return;

    const onlyVolume = result.manifest.volumes[0];
    expect(onlyVolume).toBeDefined();
    if (onlyVolume === undefined) return;
    const originalVolume = memory.getFile(onlyVolume.path);
    expect(originalVolume).toBeDefined();
    if (originalVolume === undefined) return;

    const arbitrary = bytes(onlyVolume.byteSize, 131);
    memory.setFile(onlyVolume.path, arbitrary);
    const arbitraryHasher = new StreamingSha256();
    arbitraryHasher.update(arbitrary);
    const arbitraryManifest = Object.freeze({
      ...result.manifest,
      volumes: Object.freeze([
        Object.freeze({
          ...onlyVolume,
          byteSize: arbitrary.byteLength,
          sha256: arbitraryHasher.digestHex(),
        }),
      ]),
      reassembly: Object.freeze({
        ...result.manifest.reassembly,
        orderedVolumePaths: Object.freeze([
          onlyVolume.path,
        ]),
      }),
    }) as ArchivePackageManifest;

    await expect(
      verifyArchivePackage(filesystem, arbitraryManifest),
    ).rejects.toMatchObject({
      code: "PACKAGE_ZIP_INVALID",
    });

    memory.setFile(onlyVolume.path, originalVolume);
    const entryDriftManifest = Object.freeze({
      ...result.manifest,
      entries: Object.freeze([
        Object.freeze({
          ...result.manifest.entries[0]!,
          packagePath: "General/A/other.bin",
        }),
      ]),
    }) as ArchivePackageManifest;

    await expect(
      verifyArchivePackage(filesystem, entryDriftManifest),
    ).rejects.toMatchObject({
      code: "PACKAGE_ENTRY_MISMATCH",
    });
  });

  it("leaves canonical sources intact and records partial derived-package evidence after interruption", async () => {
    const memory = new MemoryFileSystemAccess();
    const source = bytes(2400, 83);
    memory.setFile("General/A/source.bin", source);
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);

    memory.setFaults({
      failWriteFor: new Set([
        "Packages/interrupted/volume-0002.zip.part",
      ]),
    });

    await expect(
      buildArchivePackage(filesystem, {
        enabled: true,
        packageId: "interrupted",
        archiveGeneration: 11,
        createdAt: "2026-10-04T00:04:00.000Z",
        maxVolumeBytes: 640,
        entries: [
          {
            sourcePath: "General/A/source.bin",
            packagePath: "General/A/source.bin",
          },
        ],
      }),
    ).rejects.toMatchObject({
      code: "PACKAGE_FAILED",
      partialManifest: {
        state: "PARTIAL",
        canonicalArchiveAuthority: false,
      },
    });

    expect(memory.getFile("General/A/source.bin")).toEqual(source);
    expect(
      memory.getFile(
        "Packages/interrupted/package-manifest.partial.json",
      ),
    ).toBeDefined();
    expect(
      memory.getFile(
        "Packages/interrupted/package-manifest.json",
      ),
    ).toBeUndefined();
  });

  it("uses an incremental SHA-256 implementation for package-volume evidence", async () => {
    const encoder = new TextEncoder();
    const hasher = new StreamingSha256();
    hasher.update(encoder.encode("a"));
    hasher.update(encoder.encode("bc"));
    expect(hasher.digestHex()).toBe(
      "ba7816bf8f01cfea414140de5dae2223" +
        "b00361a396177a9cb410ff61f20015ad",
    );

    const memory = new MemoryFileSystemAccess();
    memory.setFile("hash/input.bin", encoder.encode("abc"));
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    await expect(
      sha256ArchiveFile(filesystem, "hash/input.bin"),
    ).resolves.toEqual({
      sha256:
        "ba7816bf8f01cfea414140de5dae2223" +
        "b00361a396177a9cb410ff61f20015ad",
      byteSize: 3,
    });
  });
});

describe("R8 package input validation (mutation gap)", () => {
  const input = (archiveGeneration: number) => ({ enabled: true, maxVolumeBytes: 16 * 1024, packageId: "r8-package", archiveGeneration, createdAt: "2026-10-14T00:00:00.000Z",
    entries: [{ sourcePath: "General/Fake/Raw Conversation.json", packagePath: "General/Fake/Raw Conversation.json" }] });
  const run = async (g: number) => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("General/Fake/Raw Conversation.json", bytes(8));
    try { return (await buildArchivePackage(new FileSystemAccessArchiveAdapter(memory.root), input(g))).state; }
    catch (e) { return (e as { code?: string }).code ?? String(e); }
  };
  it.each([[0, "COMPLETE"], [-1, "INVALID_INPUT"], [1.5, "INVALID_INPUT"], [Number.MAX_SAFE_INTEGER + 1, "INVALID_INPUT"]])("archiveGeneration %s -> %s", async (g, expected) => {
    expect(await run(g)).toBe(expected);
  });
});
