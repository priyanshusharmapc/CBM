import { describe, expect, it } from "vitest";

import {
  readCanonicalArchiveIndexBytes,
  reconcileCanonicalArchiveIndexReplacement,
  selectCanonicalArchiveIndexOpenCandidate,
  stageCanonicalArchiveIndexBytes,
} from "../../src/index/archive-index-file.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  inspectSafeReplace,
  safeReplacePaths,
} from "../../src/filesystem/safe-replace.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);

describe("T011 canonical external Archive Index file", () => {
  it("stages canonical SQLite bytes under Index without browser-private authority", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const bytes = new Uint8Array([0x53, 0x51, 0x4c, 0x01]);

    const paths =
      await stageCanonicalArchiveIndexBytes(
        filesystem,
        bytes,
      );

    expect(paths.targetPath).toBe(
      "Index/Archive Index.sqlite",
    );
    expect(
      await inspectSafeReplace(filesystem, paths),
    ).toMatchObject({
      targetExists: false,
      stagedExists: true,
      previousExists: false,
      state: "staged-new-target",
    });

    await filesystem.copyFile(
      paths.stagedPath,
      paths.targetPath,
      { overwrite: true },
    );
    expect(
      await readCanonicalArchiveIndexBytes(filesystem),
    ).toEqual(bytes);
  });

  it("opens previous-only Index residue read-only for explicit Recovery", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(
      paths.previousPath,
      bytes(1),
    );

    const candidate =
      await selectCanonicalArchiveIndexOpenCandidate(
        filesystem,
        async (value) =>
          value.length === 1 &&
          value[0] === 1,
      );

    expect(candidate).toMatchObject({
      recoveryRequired: true,
      source: "previous",
    });
    expect(candidate.bytes).toEqual(bytes(1));
    expect(
      memory.getFile(paths.targetPath),
    ).toBeUndefined();
    expect(
      memory.getFile(paths.previousPath),
    ).toEqual(bytes(1));
  });

  it("restores the verified previous Index when the promoted target is corrupt", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(paths.targetPath, bytes(9));
    memory.setFile(paths.previousPath, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === 1 &&
        (candidate[0] === 1 || candidate[0] === 2),
    );

    expect(memory.getFile(paths.targetPath)).toEqual(bytes(1));
    expect(memory.getFile(paths.stagedPath)).toBeUndefined();
    expect(memory.getFile(paths.previousPath)).toBeUndefined();
  });

  it("does not mutate generic Index residue after the writer lease fence is lost", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(paths.targetPath, bytes(2));
    memory.setFile(paths.previousPath, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));
    let fenceChecks = 0;

    await expect(
      reconcileCanonicalArchiveIndexReplacement(
        filesystem,
        async (candidate) =>
          candidate.length === 1 &&
          (candidate[0] === 1 || candidate[0] === 2),
        async () => {
          fenceChecks += 1;
          throw new Error("injected writer lease loss");
        },
      ),
    ).rejects.toThrow("injected writer lease loss");

    expect(fenceChecks).toBe(1);
    expect(memory.getFile(paths.targetPath)).toEqual(bytes(2));
    expect(memory.getFile(paths.stagedPath)).toEqual(bytes(2));
    expect(memory.getFile(paths.previousPath)).toEqual(bytes(1));
  });

  it("keeps a verified promoted Index and cleans generic safe-replace residue", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );
    memory.setFile(paths.targetPath, bytes(2));
    memory.setFile(paths.previousPath, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));

    await reconcileCanonicalArchiveIndexReplacement(
      filesystem,
      async (candidate) =>
        candidate.length === 1 &&
        (candidate[0] === 1 || candidate[0] === 2),
    );

    expect(memory.getFile(paths.targetPath)).toEqual(bytes(2));
    expect(memory.getFile(paths.stagedPath)).toBeUndefined();
    expect(memory.getFile(paths.previousPath)).toBeUndefined();
  });

  it("enforces a bounded in-memory read of the canonical SQLite image", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile(
      "Index/Archive Index.sqlite",
      new Uint8Array([1, 2, 3, 4]),
    );
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);

    await expect(
      readCanonicalArchiveIndexBytes(filesystem, {
        maxBytes: 3,
      }),
    ).rejects.toThrow(
      "Archive Index exceeds the configured bounded read limit",
    );
  });
});
