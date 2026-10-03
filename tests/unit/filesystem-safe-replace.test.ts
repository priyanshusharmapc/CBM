import { describe, expect, it } from "vitest";

import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  prepareSafeReplaceRecoveryEvidence,
  promotePreparedReplacement,
  promoteStagedReplacement,
  recoverSafeReplace,
  safeReplacePaths,
  stageReplacement,
} from "../../src/filesystem/safe-replace.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const bytes = (...values: number[]): Uint8Array =>
  new Uint8Array(values);

describe("T056 safe replace and recovery", () => {
  it("stages without mutating the accepted target", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("Index/Archive Index.sqlite", bytes(1, 2, 3));

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const paths = safeReplacePaths(
      "Index/Archive Index.sqlite",
    );

    await stageReplacement(filesystem, paths, [
      bytes(4, 5),
      bytes(6),
    ]);

    expect(memory.getFile(paths.targetPath)).toEqual(
      bytes(1, 2, 3),
    );
    expect(memory.getFile(paths.stagedPath)).toEqual(
      bytes(4, 5, 6),
    );
    expect(memory.getFile(paths.previousPath)).toBeUndefined();

    expect(await inspectSafeReplace(filesystem, paths)).toMatchObject({
      state: "staged-existing-target",
      targetExists: true,
      stagedExists: true,
      previousExists: false,
    });
  });

  it("preserves the prior accepted file before promoting staged bytes", async () => {
    const memory = new MemoryFileSystemAccess();
    memory.setFile("General/C/Raw Conversation.json", bytes(1, 2, 3));

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const paths = safeReplacePaths(
      "General/C/Raw Conversation.json",
    );

    await stageReplacement(filesystem, paths, [
      bytes(7, 8, 9),
    ]);
    const result = await promoteStagedReplacement(
      filesystem,
      paths,
    );

    expect(result).toMatchObject({
      hadPreviousTarget: true,
      recoveryEvidenceRetained: true,
      callerMustVerifyBeforeCleanup: true,
    });
    expect(memory.getFile(paths.targetPath)).toEqual(
      bytes(7, 8, 9),
    );
    expect(memory.getFile(paths.previousPath)).toEqual(
      bytes(1, 2, 3),
    );
    expect(memory.getFile(paths.stagedPath)).toEqual(
      bytes(7, 8, 9),
    );
    expect(await inspectSafeReplace(filesystem, paths)).toMatchObject({
      state: "recoverable-promotion",
    });
  });

  it("verifies the prior accepted snapshot before destructive target overwrite", async () => {
    const memory = new MemoryFileSystemAccess();
    const target = "General/C/Raw Conversation.json";
    const paths = safeReplacePaths(target);
    memory.setFile(target, bytes(1, 2, 3));
    memory.setFile(paths.stagedPath, bytes(7, 8, 9));
    memory.setFaults({
      corruptReadbackFor: new Set([paths.previousPath]),
    });

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    await expect(
      promoteStagedReplacement(filesystem, paths),
    ).rejects.toMatchObject({
      code: "RECOVERY_COPY_VERIFY_FAILED",
    });

    expect(memory.getFile(target)).toEqual(bytes(1, 2, 3));
    expect(memory.getFile(paths.stagedPath)).toEqual(
      bytes(7, 8, 9),
    );
  });

  it("retains deterministic recovery evidence when target promotion is interrupted", async () => {
    const memory = new MemoryFileSystemAccess();
    const target = "General/C/Raw Conversation.json";
    memory.setFile(target, bytes(1, 2, 3, 4));

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const paths = safeReplacePaths(target);
    await stageReplacement(filesystem, paths, [
      bytes(9, 8, 7, 6),
    ]);

    memory.setFaults({
      partialWriteFailureFor: new Set([target]),
    });

    await expect(
      promoteStagedReplacement(filesystem, paths),
    ).rejects.toThrow("injected partial write failure");

    expect(memory.getFile(paths.previousPath)).toEqual(
      bytes(1, 2, 3, 4),
    );
    expect(memory.getFile(paths.stagedPath)).toEqual(
      bytes(9, 8, 7, 6),
    );
    expect(memory.getFile(paths.targetPath)).not.toEqual(
      bytes(9, 8, 7, 6),
    );

    memory.clearFaults();
    await recoverSafeReplace(
      filesystem,
      paths,
      "restore-previous",
    );

    expect(memory.getFile(paths.targetPath)).toEqual(
      bytes(1, 2, 3, 4),
    );
  });

  it("verifies restored recovery bytes before reporting recovery success", async () => {
    const memory = new MemoryFileSystemAccess();
    const target = "General/C/Raw Conversation.json";
    const paths = safeReplacePaths(target);
    memory.setFile(paths.previousPath, bytes(1, 2, 3));
    memory.setFile(paths.stagedPath, bytes(9, 9, 9));
    memory.setFile(target, bytes(0));
    memory.setFaults({
      corruptReadbackFor: new Set([target]),
    });

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    await expect(
      recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      ),
    ).rejects.toMatchObject({
      code: "RECOVERY_VERIFY_FAILED",
    });
  });

  it("can deterministically finish a promotion from retained staged evidence", async () => {
    const memory = new MemoryFileSystemAccess();
    const target = "Index/Archive Index.sqlite";
    memory.setFile(target, bytes(1));

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const paths = safeReplacePaths(target);
    await stageReplacement(filesystem, paths, [bytes(2, 3)]);
    await promoteStagedReplacement(filesystem, paths);

    memory.setFile(target, bytes(0));

    await recoverSafeReplace(
      filesystem,
      paths,
      "reapply-staged",
    );

    expect(memory.getFile(target)).toEqual(bytes(2, 3));
    expect(memory.getFile(paths.previousPath)).toEqual(bytes(1));
  });

  it("requires explicit verified cleanup and never prunes evidence automatically", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    const paths = safeReplacePaths(
      "General/C/Normalized Conversation.json",
    );

    await stageReplacement(filesystem, paths, [bytes(5)]);
    await promoteStagedReplacement(filesystem, paths);

    expect(await filesystem.fileExists(paths.stagedPath)).toBe(true);
    expect(await filesystem.fileExists(paths.previousPath)).toBe(false);

    await cleanupSafeReplaceEvidence(filesystem, paths, {
      removeStaged: true,
      removePrevious: false,
    });

    expect(await filesystem.fileExists(paths.stagedPath)).toBe(false);
    expect(await filesystem.fileExists(paths.targetPath)).toBe(true);
  });

  it("fails closed when stale previous evidence already exists", async () => {
    const memory = new MemoryFileSystemAccess();
    const target = "General/C/Conversation.md";
    const paths = safeReplacePaths(target);

    memory.setFile(target, bytes(1));
    memory.setFile(paths.stagedPath, bytes(2));
    memory.setFile(paths.previousPath, bytes(0));

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );

    await expect(
      promoteStagedReplacement(filesystem, paths),
    ).rejects.toMatchObject({
      code: "RECOVERY_EVIDENCE_EXISTS",
    });

    expect(memory.getFile(target)).toEqual(bytes(1));
    expect(memory.getFile(paths.previousPath)).toEqual(bytes(0));
  });
  it("separates verified prior snapshot preparation from destructive promotion", async () => {
    const memory = new MemoryFileSystemAccess();
    const target = "General/C/Conversation.md";
    const paths = safeReplacePaths(target);
    memory.setFile(target, bytes(1, 2, 3));

    const filesystem = new FileSystemAccessArchiveAdapter(
      memory.root,
    );
    await stageReplacement(filesystem, paths, [bytes(9, 8, 7)]);

    const preparation =
      await prepareSafeReplaceRecoveryEvidence(
        filesystem,
        paths,
      );

    expect(preparation).toMatchObject({
      hadPreviousTarget: true,
      recoveryEvidencePrepared: true,
    });
    expect(memory.getFile(target)).toEqual(bytes(1, 2, 3));
    expect(memory.getFile(paths.previousPath)).toEqual(
      bytes(1, 2, 3),
    );

    memory.setFaults({
      partialWriteFailureFor: new Set([target]),
    });
    await expect(
      promotePreparedReplacement(filesystem, preparation),
    ).rejects.toThrow("injected partial write failure");

    expect(memory.getFile(paths.previousPath)).toEqual(
      bytes(1, 2, 3),
    );
    expect(memory.getFile(target)).not.toEqual(bytes(9, 8, 7));
  });


});
