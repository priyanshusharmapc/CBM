import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import {
  safeReplacePaths,
  stageReplacement,
  type SafeReplacePaths,
} from "../filesystem/safe-replace.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "./schema.js";

export const DEFAULT_ARCHIVE_INDEX_MAX_BYTES =
  512 * 1024 * 1024;

export async function readCanonicalArchiveIndexBytes(
  filesystem: ArchiveFileSystem,
  options: {
    readonly maxBytes?: number;
  } = {},
): Promise<Uint8Array | undefined> {
  if (!(await filesystem.fileExists(CANONICAL_ARCHIVE_INDEX_PATH))) {
    return undefined;
  }

  const maxBytes =
    options.maxBytes ?? DEFAULT_ARCHIVE_INDEX_MAX_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new RangeError(
      "maxBytes must be a non-negative safe integer",
    );
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of filesystem.readChunks(
    CANONICAL_ARCHIVE_INDEX_PATH,
  )) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new RangeError(
        "Archive Index exceeds the configured bounded read limit",
      );
    }
    chunks.push(chunk);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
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
