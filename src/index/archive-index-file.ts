import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  recoverSafeReplace,
  safeReplacePaths,
  stageReplacement,
  type SafeReplacePaths,
} from "../filesystem/safe-replace.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "./schema.js";

export const DEFAULT_ARCHIVE_INDEX_MAX_BYTES =
  512 * 1024 * 1024;

async function readArchiveIndexPathBytes(
  filesystem: ArchiveFileSystem,
  path: string,
  maxBytes = DEFAULT_ARCHIVE_INDEX_MAX_BYTES,
): Promise<Uint8Array | undefined> {
  if (!(await filesystem.fileExists(path))) {
    return undefined;
  }
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError(
      "maxBytes must be a non-negative safe integer",
    );
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of filesystem.readChunks(path)) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new RangeError(
        "Archive Index exceeds the configured bounded read limit",
      );
    }
    chunks.push(new Uint8Array(chunk));
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export interface CanonicalArchiveIndexOpenCandidate {
  readonly bytes: Uint8Array | undefined;
  readonly recoveryRequired: boolean;
  readonly source:
    | "target"
    | "previous"
    | "staged"
    | null;
}

export async function selectCanonicalArchiveIndexOpenCandidate(
  filesystem: ArchiveFileSystem,
  validateCandidate: (
    bytes: Uint8Array,
  ) => Promise<boolean>,
): Promise<CanonicalArchiveIndexOpenCandidate> {
  const paths = safeReplacePaths(
    CANONICAL_ARCHIVE_INDEX_PATH,
  );
  const inspection =
    await inspectSafeReplace(
      filesystem,
      paths,
    );

  if (inspection.state === "empty") {
    return Object.freeze({
      bytes: undefined,
      recoveryRequired: false,
      source: null,
    });
  }

  if (inspection.state === "stable-target") {
    const bytes =
      await readArchiveIndexPathBytes(
        filesystem,
        paths.targetPath,
      );
    if (bytes === undefined) {
      throw new Error(
        "canonical Archive Index disappeared during open inspection",
      );
    }
    return Object.freeze({
      bytes,
      recoveryRequired: false,
      source: "target" as const,
    });
  }

  const candidates = [
    Object.freeze({
      source: "target" as const,
      path: paths.targetPath,
      exists: inspection.targetExists,
    }),
    Object.freeze({
      source: "previous" as const,
      path: paths.previousPath,
      exists: inspection.previousExists,
    }),
    Object.freeze({
      source: "staged" as const,
      path: paths.stagedPath,
      exists: inspection.stagedExists,
    }),
  ] as const;

  for (const candidate of candidates) {
    if (!candidate.exists) {
      continue;
    }
    const bytes =
      await readArchiveIndexPathBytes(
        filesystem,
        candidate.path,
      );
    if (bytes === undefined) {
      continue;
    }
    try {
      if (await validateCandidate(bytes)) {
        return Object.freeze({
          bytes,
          recoveryRequired: true,
          source: candidate.source,
        });
      }
    } catch {
      // Opening from recovery residue is read-only. A candidate that cannot
      // be independently inspected is skipped rather than mutated.
    }
  }

  throw new Error(
    "canonical Archive Index replacement residue has no valid target, previous, or staged SQLite image",
  );
}

export async function reconcileCanonicalArchiveIndexReplacement(
  filesystem: ArchiveFileSystem,
  validateCandidate: (
    bytes: Uint8Array,
  ) => Promise<boolean>,
  assertWriterLeaseHeld:
    () => Promise<void> = async () => {},
): Promise<void> {
  const paths = safeReplacePaths(
    CANONICAL_ARCHIVE_INDEX_PATH,
  );
  const inspection =
    await inspectSafeReplace(
      filesystem,
      paths,
    );
  if (
    inspection.state === "empty" ||
    inspection.state === "stable-target"
  ) {
    return;
  }

  const validAt = async (
    path: string,
    exists: boolean,
  ): Promise<boolean> => {
    if (!exists) {
      return false;
    }
    const bytes =
      await readArchiveIndexPathBytes(
        filesystem,
        path,
      );
    if (bytes === undefined) {
      return false;
    }
    try {
      return await validateCandidate(bytes);
    } catch {
      return false;
    }
  };

  const targetValid = await validAt(
    paths.targetPath,
    inspection.targetExists,
  );
  const previousValid = await validAt(
    paths.previousPath,
    inspection.previousExists,
  );
  const stagedValid = await validAt(
    paths.stagedPath,
    inspection.stagedExists,
  );

  if (targetValid) {
    await assertWriterLeaseHeld();
    await cleanupSafeReplaceEvidence(
      filesystem,
      paths,
      {
        removeStaged:
          inspection.stagedExists,
        removePrevious:
          inspection.previousExists,
      },
    );
    return;
  }

  if (previousValid) {
    await assertWriterLeaseHeld();
    await recoverSafeReplace(
      filesystem,
      paths,
      "restore-previous",
    );
    await cleanupSafeReplaceEvidence(
      filesystem,
      paths,
      {
        removeStaged:
          inspection.stagedExists,
        removePrevious: true,
      },
    );
    return;
  }

  if (stagedValid) {
    await assertWriterLeaseHeld();
    await recoverSafeReplace(
      filesystem,
      paths,
      "reapply-staged",
    );
    await cleanupSafeReplaceEvidence(
      filesystem,
      paths,
      {
        removeStaged: true,
        removePrevious:
          inspection.previousExists,
      },
    );
    return;
  }

  throw new Error(
    "canonical Archive Index replacement residue has no valid target, previous, or staged SQLite image",
  );
}

export async function readCanonicalArchiveIndexBytes(
  filesystem: ArchiveFileSystem,
  options: {
    readonly maxBytes?: number;
  } = {},
): Promise<Uint8Array | undefined> {
  return readArchiveIndexPathBytes(
    filesystem,
    CANONICAL_ARCHIVE_INDEX_PATH,
    options.maxBytes ??
      DEFAULT_ARCHIVE_INDEX_MAX_BYTES,
  );
}

export async function stageCanonicalArchiveIndexBytes(
  filesystem: ArchiveFileSystem,
  bytes: Uint8Array,
): Promise<SafeReplacePaths> {
  await filesystem.ensureDirectory("Index");
  const paths = safeReplacePaths(CANONICAL_ARCHIVE_INDEX_PATH);
  await stageReplacement(filesystem, paths, [bytes]);
  return paths;
}
