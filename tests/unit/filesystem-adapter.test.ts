import { describe, expect, it } from "vitest";

import {
  DEFAULT_ARCHIVE_IO_CHUNK_SIZE,
  FileSystemAccessArchiveAdapter,
  VolatileDirectoryHandleCache,
  detectFileSystemAccessCapability,
  qualifyWritableDirectory,
  selectArchiveDirectory,
} from "../../src/filesystem/file-system-access.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);

describe("T056 File System Access adapter", () => {
  it("does not claim full-directory eligibility without a directory picker", () => {
    expect(detectFileSystemAccessCapability({})).toEqual({
      pickerAvailable: false,
      fullDirectoryModeEligible: false,
      reason:
        "directory picker is unavailable; full directory mode must not be claimed",
      browserPrivateStateAuthoritative: false,
      cachedHandleAuthoritative: false,
    });
  });

  it("selects a user-provided directory only through the supplied picker", async () => {
    const memory = new MemoryFileSystemAccess();

    expect(
      detectFileSystemAccessCapability({
        showDirectoryPicker: async () => memory.root,
      }).fullDirectoryModeEligible,
    ).toBe(true);

    await expect(
      selectArchiveDirectory({
        showDirectoryPicker: async () => memory.root,
      }),
    ).resolves.toBe(memory.root);

    await expect(selectArchiveDirectory({})).rejects.toMatchObject({
      code: "QUALIFICATION_FAILED",
    });
  });

  it("requests readwrite picker mode for the selected archive root", async () => {
    const memory = new MemoryFileSystemAccess();
    let observed: Readonly<Record<string, unknown>> | undefined;

    await selectArchiveDirectory({
      showDirectoryPicker: async (options) => {
        observed = options;
        return memory.root;
      },
    });

    expect(observed).toMatchObject({ mode: "readwrite" });
  });

  it("performs bounded chunk writes and reads under the selected root", async () => {
    const memory = new MemoryFileSystemAccess();
    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    await adapter.writeChunks(
      "General/C/Raw Conversation.json",
      [bytes(1, 2), bytes(3, 4, 5)],
    );

    expect(
      await adapter.directoryExists("General/C"),
    ).toBe(true);
    expect(
      await adapter.fileExists(
        "General/C/Raw Conversation.json",
      ),
    ).toBe(true);

    const chunks: number[][] = [];
    for await (const chunk of adapter.readChunks(
      "General/C/Raw Conversation.json",
      { chunkSize: 2 },
    )) {
      chunks.push([...chunk]);
    }

    expect(chunks).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("enumerates only immediate directory entries deterministically", async () => {
    const memory = new MemoryFileSystemAccess();
    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    await adapter.writeBytes(
      "_transactions/b/transaction.json",
      bytes(2),
    );
    await adapter.writeBytes(
      "_transactions/a/transaction.json",
      bytes(1),
    );
    await adapter.writeBytes(
      "_transactions/root.json",
      bytes(3),
    );

    await expect(
      adapter.listDirectory(
        "_transactions",
      ),
    ).resolves.toEqual([
      {
        name: "a",
        kind: "directory",
      },
      {
        name: "b",
        kind: "directory",
      },
      {
        name: "root.json",
        kind: "file",
      },
    ]);
  });

  it("splits oversized caller chunks before writing to the handle", async () => {
    const memory = new MemoryFileSystemAccess();
    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const oversized = new Uint8Array(
      DEFAULT_ARCHIVE_IO_CHUNK_SIZE * 2 + 17,
    );

    await adapter.writeBytes(
      "General/C/oversized.bin",
      oversized,
    );

    expect(memory.maxObservedWriteChunkBytes).toBeLessThanOrEqual(
      DEFAULT_ARCHIVE_IO_CHUNK_SIZE,
    );
    expect(
      memory.getFile("General/C/oversized.bin")?.byteLength,
    ).toBe(oversized.byteLength);
  });

  it("rejects traversal before the handle tree can escape the selected root", async () => {
    const memory = new MemoryFileSystemAccess();
    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    await expect(
      adapter.writeBytes("../escape.bin", bytes(1)),
    ).rejects.toThrow();

    expect(memory.files.size).toBe(0);
  });

  it("qualifies full-directory mode only after create/write/readback/remove succeeds", async () => {
    const memory = new MemoryFileSystemAccess();
    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    const result = await qualifyWritableDirectory(
      adapter,
      "success",
    );

    expect(result).toEqual({
      qualified: true,
      fullDirectoryModeSupported: true,
      probePath:
        ".chatgpt-backup-manager-capability-success.bin",
      reason:
        "create/write/close/readback/remove semantics qualified",
      cleanupSucceeded: true,
    });
    expect(memory.files.size).toBe(0);
  });

  it("does not overwrite or remove a pre-existing capability probe", async () => {
    const memory = new MemoryFileSystemAccess();
    const probePath =
      ".chatgpt-backup-manager-capability-existing.bin";
    memory.setFile(probePath, bytes(9, 9, 9));

    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const result = await qualifyWritableDirectory(
      adapter,
      "existing",
    );

    expect(result).toMatchObject({
      qualified: false,
      fullDirectoryModeSupported: false,
      probePath,
      reason:
        "capability probe path already exists and will not be overwritten",
    });
    expect(memory.getFile(probePath)).toEqual(bytes(9, 9, 9));
  });

  it("does not claim support when readback is corrupt or cleanup fails", async () => {
    const corruptMemory = new MemoryFileSystemAccess();
    const corruptProbe =
      ".chatgpt-backup-manager-capability-corrupt.bin";
    corruptMemory.setFaults({
      corruptReadbackFor: new Set([corruptProbe]),
    });

    const corrupt = await qualifyWritableDirectory(
      new FileSystemAccessArchiveAdapter(corruptMemory.root),
      "corrupt",
    );

    expect(corrupt.qualified).toBe(false);
    expect(corrupt.fullDirectoryModeSupported).toBe(false);

    const cleanupMemory = new MemoryFileSystemAccess();
    const cleanupProbe =
      ".chatgpt-backup-manager-capability-cleanup.bin";
    cleanupMemory.setFaults({
      failRemoveFor: new Set([cleanupProbe]),
    });

    const cleanup = await qualifyWritableDirectory(
      new FileSystemAccessArchiveAdapter(cleanupMemory.root),
      "cleanup",
    );

    expect(cleanup).toMatchObject({
      qualified: false,
      fullDirectoryModeSupported: false,
      cleanupSucceeded: false,
      reason:
        "create/write/readback passed but remove cleanup failed",
    });
    expect(cleanupMemory.getFile(cleanupProbe)).toEqual(
      bytes(0x43, 0x42, 0x4d, 0x01),
    );
  });

  it("treats cached handles as convenience only and archive bytes survive cache loss", async () => {
    const memory = new MemoryFileSystemAccess();
    const adapter = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const cache = new VolatileDirectoryHandleCache();

    await adapter.writeBytes(
      "General/C/Raw Conversation.json",
      bytes(1, 2, 3),
    );
    await cache.set("archive", memory.root);
    expect(await cache.get("archive")).toBe(memory.root);

    await cache.clear();

    expect(await cache.get("archive")).toBeUndefined();
    expect(
      memory.getFile("General/C/Raw Conversation.json"),
    ).toEqual(bytes(1, 2, 3));
    expect(cache.authoritative).toBe(false);
    expect(adapter.browserPrivateStateAuthoritative).toBe(false);
    expect(adapter.cachedHandleAuthoritative).toBe(false);
  });
});
