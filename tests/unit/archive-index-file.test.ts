import { describe, expect, it } from "vitest";

import {
  readCanonicalArchiveIndexBytes,
  stageCanonicalArchiveIndexBytes,
} from "../../src/index/archive-index-file.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  inspectSafeReplace,
} from "../../src/filesystem/safe-replace.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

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
