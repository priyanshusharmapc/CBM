import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import {
  archiveRelativePathSegments,
  assertSafeArchiveRelativePath,
} from "./path-safety.js";

export const DEFAULT_ARCHIVE_IO_CHUNK_SIZE = 1024 * 1024;
export const MAX_ARCHIVE_IO_CHUNK_SIZE = 8 * 1024 * 1024;

export interface ArchiveBlobLike {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  slice(start?: number, end?: number): ArchiveBlobLike;
}

export interface ArchiveWritableFileStreamLike {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
}

export interface ArchiveFileHandleLike {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<ArchiveBlobLike>;
  createWritable(options?: {
    readonly keepExistingData?: boolean;
    readonly mode?: "exclusive" | "siloed";
  }): Promise<ArchiveWritableFileStreamLike>;
}

export type ArchiveDirectoryEntryHandle =
  | ArchiveFileHandleLike
  | ArchiveDirectoryHandleLike;

export interface ArchiveDirectoryHandleLike {
  readonly kind: "directory";
  readonly name: string;
  // Remote providers can resolve a safe relative path in one round trip.
  // Native browser handles keep the ordinary segment-by-segment behavior.
  resolveDirectoryHandle?(
    relativePath: string,
    options: { readonly create: boolean },
  ): Promise<ArchiveDirectoryHandleLike>;
  resolveFileHandle?(
    relativePath: string,
    options: { readonly create: boolean },
  ): Promise<ArchiveFileHandleLike>;
  getDirectoryHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<ArchiveDirectoryHandleLike>;
  getFileHandle(
    name: string,
    options?: { readonly create?: boolean },
  ): Promise<ArchiveFileHandleLike>;
  removeEntry(
    name: string,
    options?: { readonly recursive?: boolean },
  ): Promise<void>;
  entries?(): AsyncIterableIterator<
    readonly [string, ArchiveDirectoryEntryHandle]
  >;
  [Symbol.asyncIterator]?(): AsyncIterableIterator<
    readonly [string, ArchiveDirectoryEntryHandle]
  >;
}

export interface ArchiveDirectoryEntry {
  readonly name: string;
  readonly kind: "file" | "directory";
}

export interface ArchiveFileSystem {
  readonly authority: "selected-local-archive-root";
  readonly browserPrivateStateAuthoritative: false;
  readonly cachedHandleAuthoritative: false;
  fileExists(relativePath: string): Promise<boolean>;
  directoryExists(relativePath: string): Promise<boolean>;
  listDirectory(
    relativePath: string,
  ): Promise<readonly ArchiveDirectoryEntry[]>;
  ensureDirectory(relativePath: string): Promise<void>;
  readChunks(
    relativePath: string,
    options?: { readonly chunkSize?: number },
  ): AsyncIterable<Uint8Array>;
  writeChunks(
    relativePath: string,
    chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
    options?: { readonly chunkSize?: number },
  ): Promise<void>;
  /**
   * Atomically replaces a file only when its current bytes still match the
   * caller's previously observed snapshot. Implementations must serialize
   * competing writers for the target for the duration of compare + commit.
   * A null expected value means the caller observed the file as absent.
   */
  compareAndSwapBytes?(
    relativePath: string,
    expected: Uint8Array | null,
    replacement: Uint8Array,
    options?: { readonly chunkSize?: number },
  ): Promise<boolean>;
  createWritableStream(
    relativePath: string,
    options?: { readonly chunkSize?: number },
  ): Promise<WritableStream<Uint8Array>>;
  removeFile(relativePath: string): Promise<boolean>;
  /**
   * BUG-R9-16: removes a directory only when it is empty (never recursive).
   * Returns false when it is missing or not empty.
   */
  removeEmptyDirectory?(relativePath: string): Promise<boolean>;
  copyFile(
    sourcePath: string,
    destinationPath: string,
    options?: {
      readonly overwrite?: boolean;
      readonly chunkSize?: number;
    },
  ): Promise<void>;
  filesEqual(
    leftPath: string,
    rightPath: string,
    options?: { readonly chunkSize?: number },
  ): Promise<boolean>;
}

export interface FileSystemAccessCapability {
  readonly pickerAvailable: boolean;
  readonly fullDirectoryModeEligible: boolean;
  readonly reason: string;
  readonly browserPrivateStateAuthoritative: false;
  readonly cachedHandleAuthoritative: false;
}

export interface WritableDirectoryQualification {
  readonly qualified: boolean;
  readonly fullDirectoryModeSupported: boolean;
  readonly probePath: string;
  readonly reason: string;
  readonly cleanupSucceeded: boolean;
}

export interface DirectoryPickerHostLike {
  readonly showDirectoryPicker?: (
    options?: Readonly<Record<string, unknown>>,
  ) => Promise<ArchiveDirectoryHandleLike>;
}

export interface DirectoryHandleCache {
  readonly authoritative: false;
  get(key: string): Promise<ArchiveDirectoryHandleLike | undefined>;
  set(key: string, handle: ArchiveDirectoryHandleLike): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

export class VolatileDirectoryHandleCache
  implements DirectoryHandleCache
{
  readonly authoritative = false as const;
  readonly #handles = new Map<string, ArchiveDirectoryHandleLike>();

  async get(
    key: string,
  ): Promise<ArchiveDirectoryHandleLike | undefined> {
    return this.#handles.get(key);
  }

  async set(
    key: string,
    handle: ArchiveDirectoryHandleLike,
  ): Promise<void> {
    this.#handles.set(key, handle);
  }

  async delete(key: string): Promise<void> {
    this.#handles.delete(key);
  }

  async clear(): Promise<void> {
    this.#handles.clear();
  }
}

export class ArchiveFileSystemError extends Error {
  readonly code:
    | "NOT_FOUND"
    | "DESTINATION_EXISTS"
    | "INVALID_CHUNK_SIZE"
    | "QUALIFICATION_FAILED"
    | "PICKER_CANCELLED";

  constructor(code: ArchiveFileSystemError["code"], message: string) {
    super(message);
    this.name = "ArchiveFileSystemError";
    this.code = code;
  }
}

function isNamedError(error: unknown, name: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { readonly name?: unknown }).name === name
  );
}

function assertChunkSize(chunkSize: number): void {
  if (
    !Number.isSafeInteger(chunkSize) ||
    chunkSize < 1 ||
    chunkSize > MAX_ARCHIVE_IO_CHUNK_SIZE
  ) {
    throw new ArchiveFileSystemError(
      "INVALID_CHUNK_SIZE",
      "chunkSize must be an integer between 1 byte and 8 MiB",
    );
  }
}

const FORENSIC_LOG_STORAGE_PREFIX =
  "_logs/" as const;

function traceArchivePath(
  relativePath: string,
): boolean {
  // Logging the logger's own storage through the same journal would create a
  // persistence feedback loop: writing a T028 event would emit a filesystem
  // event, which would write another T028 event, and so on. Higher-level
  // logger events cover forensic persistence itself, so all _logs/ I/O is
  // deliberately excluded from this low-level filesystem boundary.
  return !relativePath.startsWith(
    FORENSIC_LOG_STORAGE_PREFIX,
  );
}

function traceFilesystem(
  eventType: string,
  relativePath: string,
  data: Readonly<Record<string, import("../logging/forensic-logger.js").ForensicJsonValue>> = Object.freeze({}),
  severity: "debug" | "info" | "warn" | "error" = "debug",
): void {
  if (!traceArchivePath(relativePath)) {
    return;
  }
  recordOperationalActivity({
    category: "filesystem",
    eventType,
    severity,
    message:
      "Archive filesystem operation.",
    data: Object.freeze({
      relativePath,
      ...data,
    }),
  });
}

function concatChunks(
  chunks: readonly Uint8Array[],
  totalLength: number,
): Uint8Array {
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function bytesEqual(
  left: Uint8Array,
  right: Uint8Array,
): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

export function detectFileSystemAccessCapability(
  host: DirectoryPickerHostLike,
): FileSystemAccessCapability {
  const pickerAvailable =
    typeof host.showDirectoryPicker === "function";

  return Object.freeze({
    pickerAvailable,
    fullDirectoryModeEligible: pickerAvailable,
    reason: pickerAvailable
      ? "directory picker is available; writable semantics still require qualification"
      : "directory picker is unavailable; full directory mode must not be claimed",
    browserPrivateStateAuthoritative: false,
    cachedHandleAuthoritative: false,
  });
}

export function isArchiveDirectoryPickerCancellation(
  error: unknown,
): boolean {
  return (
    error instanceof ArchiveFileSystemError &&
    error.code === "PICKER_CANCELLED"
  );
}

export function archiveAttachmentFailureStatus(
  error: unknown,
): string | null {
  if (isArchiveDirectoryPickerCancellation(error)) {
    return null;
  }
  const message =
    error instanceof Error ? error.message : String(error);
  return `Archive attachment failed: ${message}`;
}

export async function selectArchiveDirectory(
  host: DirectoryPickerHostLike,
  options: Readonly<Record<string, unknown>> = {},
): Promise<ArchiveDirectoryHandleLike> {
  if (typeof host.showDirectoryPicker !== "function") {
    throw new ArchiveFileSystemError(
      "QUALIFICATION_FAILED",
      "showDirectoryPicker is unavailable",
    );
  }

  try {
    return await host.showDirectoryPicker({
      ...options,
      mode: "readwrite",
    });
  } catch (error) {
    if (isNamedError(error, "AbortError")) {
      throw new ArchiveFileSystemError(
        "PICKER_CANCELLED",
        "The directory picker was cancelled before an archive was selected.",
      );
    }
    throw error;
  }
}

export class FileSystemAccessArchiveAdapter
  implements ArchiveFileSystem
{
  readonly authority = "selected-local-archive-root" as const;
  readonly browserPrivateStateAuthoritative = false as const;
  readonly cachedHandleAuthoritative = false as const;
  readonly #root: ArchiveDirectoryHandleLike;

  constructor(root: ArchiveDirectoryHandleLike) {
    if (root.kind !== "directory") {
      throw new TypeError(
        "archive filesystem root must be a directory handle",
      );
    }
    this.#root = root;
  }

  get rootHandle(): ArchiveDirectoryHandleLike {
    return this.#root;
  }

  async #directory(
    segments: readonly string[],
    create: boolean,
  ): Promise<ArchiveDirectoryHandleLike> {
    if (this.#root.resolveDirectoryHandle !== undefined) {
      return this.#root.resolveDirectoryHandle(segments.join("/"), { create });
    }
    let current = this.#root;
    for (const segment of segments) {
      current = await current.getDirectoryHandle(segment, {
        create,
      });
    }
    return current;
  }

  async #fileHandle(
    relativePath: string,
    create: boolean,
  ): Promise<ArchiveFileHandleLike> {
    const segments = archiveRelativePathSegments(relativePath);
    const filename = segments.at(-1);
    if (filename === undefined) {
      throw new ArchiveFileSystemError(
        "NOT_FOUND",
        "file path does not contain a filename",
      );
    }

    if (this.#root.resolveFileHandle !== undefined) {
      return this.#root.resolveFileHandle(relativePath, { create });
    }

    const parent = await this.#directory(
      segments.slice(0, -1),
      create,
    );
    return parent.getFileHandle(filename, { create });
  }

  async fileExists(relativePath: string): Promise<boolean> {
    assertSafeArchiveRelativePath(relativePath);
    traceFilesystem(
      "filesystem.file-exists-started",
      relativePath,
    );
    try {
      await this.#fileHandle(relativePath, false);
      traceFilesystem(
        "filesystem.file-exists-complete",
        relativePath,
        Object.freeze({ exists: true }),
      );
      return true;
    } catch (error) {
      if (isNamedError(error, "NotFoundError")) {
        traceFilesystem(
          "filesystem.file-exists-complete",
          relativePath,
          Object.freeze({ exists: false }),
        );
        return false;
      }
      traceFilesystem(
        "filesystem.file-exists-failed",
        relativePath,
        Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async directoryExists(relativePath: string): Promise<boolean> {
    const segments = archiveRelativePathSegments(relativePath, {
      allowEmpty: true,
    });
    traceFilesystem(
      "filesystem.directory-exists-started",
      relativePath,
    );
    if (segments.length === 0) {
      traceFilesystem(
        "filesystem.directory-exists-complete",
        relativePath,
        Object.freeze({ exists: true }),
      );
      return true;
    }

    try {
      await this.#directory(segments, false);
      traceFilesystem(
        "filesystem.directory-exists-complete",
        relativePath,
        Object.freeze({ exists: true }),
      );
      return true;
    } catch (error) {
      if (isNamedError(error, "NotFoundError")) {
        traceFilesystem(
          "filesystem.directory-exists-complete",
          relativePath,
          Object.freeze({ exists: false }),
        );
        return false;
      }
      traceFilesystem(
        "filesystem.directory-exists-failed",
        relativePath,
        Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async listDirectory(
    relativePath: string,
  ): Promise<readonly ArchiveDirectoryEntry[]> {
    const segments = archiveRelativePathSegments(
      relativePath,
      { allowEmpty: true },
    );
    traceFilesystem(
      "filesystem.list-directory-started",
      relativePath,
    );
    try {
      const directory =
        await this.#directory(
          segments,
          false,
        );
      const iterator =
        typeof directory.entries ===
          "function"
          ? directory.entries()
          : directory[
              Symbol.asyncIterator
            ]?.();
      if (iterator === undefined) {
        throw new ArchiveFileSystemError(
          "QUALIFICATION_FAILED",
          "directory enumeration is unavailable for the selected archive handle",
        );
      }

      const entries: ArchiveDirectoryEntry[] =
        [];
      for await (
        const [name, handle] of iterator
      ) {
        if (
          name.trim().length === 0 ||
          name.includes("/") ||
          name.includes("\\")
        ) {
          throw new ArchiveFileSystemError(
            "QUALIFICATION_FAILED",
            "directory enumeration returned an unsafe entry name",
          );
        }
        entries.push(
          Object.freeze({
            name,
            kind: handle.kind,
          }),
        );
      }
      entries.sort((left, right) =>
        left.name < right.name
          ? -1
          : left.name > right.name
            ? 1
            : 0,
      );
      traceFilesystem(
        "filesystem.list-directory-complete",
        relativePath,
        Object.freeze({
          entryCount: entries.length,
        }),
      );
      return Object.freeze(entries);
    } catch (error) {
      traceFilesystem(
        "filesystem.list-directory-failed",
        relativePath,
        Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async ensureDirectory(relativePath: string): Promise<void> {
    const segments = archiveRelativePathSegments(relativePath, {
      allowEmpty: true,
    });
    traceFilesystem(
      "filesystem.ensure-directory-started",
      relativePath,
    );
    try {
      await this.#directory(segments, true);
      traceFilesystem(
        "filesystem.ensure-directory-complete",
        relativePath,
      );
    } catch (error) {
      traceFilesystem(
        "filesystem.ensure-directory-failed",
        relativePath,
        Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async *readChunks(
    relativePath: string,
    options: { readonly chunkSize?: number } = {},
  ): AsyncIterable<Uint8Array> {
    assertSafeArchiveRelativePath(relativePath);
    const chunkSize =
      options.chunkSize ?? DEFAULT_ARCHIVE_IO_CHUNK_SIZE;
    assertChunkSize(chunkSize);
    traceFilesystem(
      "filesystem.read-started",
      relativePath,
      Object.freeze({ chunkSize }),
    );

    let file: ArchiveBlobLike;
    try {
      file = await (
        await this.#fileHandle(relativePath, false)
      ).getFile();
    } catch (error) {
      const failure =
        isNamedError(error, "NotFoundError")
          ? new ArchiveFileSystemError(
              "NOT_FOUND",
              "archive file does not exist: " + relativePath,
            )
          : error;
      traceFilesystem(
        "filesystem.read-failed",
        relativePath,
        Object.freeze({
          errorName:
            failure instanceof Error
              ? failure.name
              : "UnknownError",
          errorMessage:
            failure instanceof Error
              ? failure.message
              : String(failure),
        }),
        "error",
      );
      throw failure;
    }

    let bytesRead = 0;
    let chunksRead = 0;
    let completed = false;
    try {
      for (
        let offset = 0;
        offset < file.size;
        offset += chunkSize
      ) {
        const end = Math.min(file.size, offset + chunkSize);
        const buffer = await file.slice(offset, end).arrayBuffer();
        const bytes =
          new Uint8Array(buffer);
        bytesRead += bytes.byteLength;
        chunksRead += 1;
        yield bytes;
      }
      completed = true;
    } finally {
      traceFilesystem(
        completed
          ? "filesystem.read-complete"
          : "filesystem.read-ended-early",
        relativePath,
        Object.freeze({
          fileSize: file.size,
          bytesRead,
          chunksRead,
          chunkSize,
        }),
        completed ? "debug" : "warn",
      );
    }
  }

  async readAllBytes(
    relativePath: string,
    options: {
      readonly chunkSize?: number;
      readonly maxBytes?: number;
    } = {},
  ): Promise<Uint8Array> {
    const maxBytes = options.maxBytes ?? 16 * 1024 * 1024;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
      throw new RangeError(
        "maxBytes must be a non-negative safe integer",
      );
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of this.readChunks(relativePath, {
      ...(options.chunkSize === undefined
        ? {}
        : { chunkSize: options.chunkSize }),
    })) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        throw new RangeError(
          "file exceeds readAllBytes maxBytes guard",
        );
      }
      chunks.push(chunk);
    }

    return concatChunks(chunks, total);
  }

  async writeChunks(
    relativePath: string,
    chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
    options: { readonly chunkSize?: number } = {},
  ): Promise<void> {
    assertSafeArchiveRelativePath(relativePath);
    const chunkSize =
      options.chunkSize ?? DEFAULT_ARCHIVE_IO_CHUNK_SIZE;
    assertChunkSize(chunkSize);
    traceFilesystem(
      "filesystem.write-started",
      relativePath,
      Object.freeze({ chunkSize }),
    );
    const handle = await this.#fileHandle(relativePath, true);
    const writable = await handle.createWritable({
      keepExistingData: false,
    });

    let closed = false;
    let bytesWritten = 0;
    let sourceChunks = 0;
    let physicalWrites = 0;
    try {
      for await (const chunk of chunks) {
        if (!(chunk instanceof Uint8Array)) {
          throw new TypeError(
            "archive writes accept Uint8Array chunks only",
          );
        }
        sourceChunks += 1;
        bytesWritten +=
          chunk.byteLength;
        for (
          let offset = 0;
          offset < chunk.byteLength;
          offset += chunkSize
        ) {
          await writable.write(
            chunk.slice(
              offset,
              Math.min(offset + chunkSize, chunk.byteLength),
            ),
          );
          physicalWrites += 1;
        }
      }
      await writable.close();
      closed = true;
      traceFilesystem(
        "filesystem.write-complete",
        relativePath,
        Object.freeze({
          bytesWritten,
          sourceChunks,
          physicalWrites,
          chunkSize,
        }),
      );
    } catch (error) {
      if (!closed && typeof writable.abort === "function") {
        try {
          await writable.abort(error);
        } catch {
          // The original write failure remains authoritative.
        }
      }
      traceFilesystem(
        "filesystem.write-failed",
        relativePath,
        Object.freeze({
          bytesWritten,
          sourceChunks,
          physicalWrites,
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async compareAndSwapBytes(
    relativePath: string,
    expected: Uint8Array | null,
    replacement: Uint8Array,
    options: { readonly chunkSize?: number } = {},
  ): Promise<boolean> {
    assertSafeArchiveRelativePath(relativePath);
    if (!(replacement instanceof Uint8Array)) {
      throw new TypeError(
        "compareAndSwapBytes replacement must be a Uint8Array",
      );
    }
    const chunkSize =
      options.chunkSize ?? DEFAULT_ARCHIVE_IO_CHUNK_SIZE;
    assertChunkSize(chunkSize);

    let handle: ArchiveFileHandleLike;
    let existedBeforeExclusiveOpen = true;
    try {
      handle = await this.#fileHandle(relativePath, false);
    } catch (error) {
      if (!isNamedError(error, "NotFoundError")) {
        throw error;
      }
      existedBeforeExclusiveOpen = false;
      handle = await this.#fileHandle(relativePath, true);
    }

    let writable: ArchiveWritableFileStreamLike;
    try {
      writable = await handle.createWritable({
        keepExistingData: false,
        mode: "exclusive",
      });
    } catch (error) {
      if (isNamedError(error, "NoModificationAllowedError")) {
        traceFilesystem(
          "filesystem.compare-and-swap-conflict",
          relativePath,
          Object.freeze({ reason: "exclusive-writer-unavailable" }),
          "warn",
        );
        return false;
      }
      throw error;
    }

    let closed = false;
    try {
      const current = await handle.getFile();
      let matches = false;
      if (expected === null) {
        matches =
          !existedBeforeExclusiveOpen &&
          current.size === 0;
      } else if (current.size === expected.byteLength) {
        const actual = new Uint8Array(await current.arrayBuffer());
        matches = bytesEqual(actual, expected);
      }

      if (!matches) {
        if (typeof writable.abort === "function") {
          await writable.abort(
            new Error("compare-and-swap precondition changed"),
          );
        }
        traceFilesystem(
          "filesystem.compare-and-swap-conflict",
          relativePath,
          Object.freeze({ reason: "snapshot-mismatch" }),
          "warn",
        );
        return false;
      }

      for (
        let offset = 0;
        offset < replacement.byteLength;
        offset += chunkSize
      ) {
        await writable.write(
          replacement.slice(
            offset,
            Math.min(
              offset + chunkSize,
              replacement.byteLength,
            ),
          ),
        );
      }
      await writable.close();
      closed = true;
      traceFilesystem(
        "filesystem.compare-and-swap-complete",
        relativePath,
        Object.freeze({
          byteSize: replacement.byteLength,
        }),
      );
      return true;
    } catch (error) {
      if (!closed && typeof writable.abort === "function") {
        try {
          await writable.abort(error);
        } catch {
          // The original compare-and-swap failure remains authoritative.
        }
      }
      traceFilesystem(
        "filesystem.compare-and-swap-failed",
        relativePath,
        Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async createWritableStream(
    relativePath: string,
    options: { readonly chunkSize?: number } = {},
  ): Promise<WritableStream<Uint8Array>> {
    assertSafeArchiveRelativePath(relativePath);
    const chunkSize =
      options.chunkSize ?? DEFAULT_ARCHIVE_IO_CHUNK_SIZE;
    assertChunkSize(chunkSize);
    traceFilesystem(
      "filesystem.stream-write-opened",
      relativePath,
      Object.freeze({ chunkSize }),
    );
    const handle = await this.#fileHandle(relativePath, true);
    const writable = await handle.createWritable({
      keepExistingData: false,
    });
    let closed = false;
    let bytesWritten = 0;
    let sourceChunks = 0;
    let physicalWrites = 0;

    return new WritableStream<Uint8Array>({
      async write(chunk) {
        if (!(chunk instanceof Uint8Array)) {
          throw new TypeError(
            "archive writes accept Uint8Array chunks only",
          );
        }
        sourceChunks += 1;
        bytesWritten +=
          chunk.byteLength;
        for (
          let offset = 0;
          offset < chunk.byteLength;
          offset += chunkSize
        ) {
          await writable.write(
            chunk.slice(
              offset,
              Math.min(offset + chunkSize, chunk.byteLength),
            ),
          );
          physicalWrites += 1;
        }
      },
      async close() {
        await writable.close();
        closed = true;
        traceFilesystem(
          "filesystem.stream-write-complete",
          relativePath,
          Object.freeze({
            bytesWritten,
            sourceChunks,
            physicalWrites,
            chunkSize,
          }),
        );
      },
      async abort(reason) {
        if (!closed && typeof writable.abort === "function") {
          await writable.abort(reason);
        }
        traceFilesystem(
          "filesystem.stream-write-aborted",
          relativePath,
          Object.freeze({
            bytesWritten,
            sourceChunks,
            physicalWrites,
            reason:
              reason instanceof Error
                ? reason.message
                : reason === undefined
                  ? null
                  : String(reason),
          }),
          "warn",
        );
      },
    });
  }

  async writeBytes(
    relativePath: string,
    bytes: Uint8Array,
  ): Promise<void> {
    await this.writeChunks(relativePath, [bytes]);
  }

  async removeEmptyDirectory(relativePath: string): Promise<boolean> {
    const segments = archiveRelativePathSegments(relativePath);
    const name = segments.at(-1);
    if (name === undefined) {
      return false;
    }
    let parent: ArchiveDirectoryHandleLike;
    try {
      parent = await this.#directory(segments.slice(0, -1), false);
      const directory = await parent.getDirectoryHandle(name, { create: false });
      if (directory.entries !== undefined) {
        for await (const _entry of directory.entries()) {
          return false;
        }
      }
    } catch (error) {
      if (isNamedError(error, "NotFoundError") || isNamedError(error, "TypeMismatchError")) {
        return false;
      }
      throw error;
    }
    try {
      // Non-recursive: the platform refuses a directory that is not empty.
      await parent.removeEntry(name);
    } catch (error) {
      if (isNamedError(error, "NotFoundError") || isNamedError(error, "InvalidModificationError")) {
        return false;
      }
      throw error;
    }
    traceFilesystem(
      "filesystem.remove-empty-directory-complete",
      relativePath,
      Object.freeze({ removed: true }),
    );
    return true;
  }

  async removeFile(relativePath: string): Promise<boolean> {
    const segments = archiveRelativePathSegments(relativePath);
    const filename = segments.at(-1);
    traceFilesystem(
      "filesystem.remove-started",
      relativePath,
    );
    if (filename === undefined) {
      traceFilesystem(
        "filesystem.remove-complete",
        relativePath,
        Object.freeze({ removed: false }),
      );
      return false;
    }

    const parent = await this.#directory(
      segments.slice(0, -1),
      false,
    );

    try {
      await parent.removeEntry(filename);
      traceFilesystem(
        "filesystem.remove-complete",
        relativePath,
        Object.freeze({ removed: true }),
      );
      return true;
    } catch (error) {
      if (isNamedError(error, "NotFoundError")) {
        traceFilesystem(
          "filesystem.remove-complete",
          relativePath,
          Object.freeze({ removed: false }),
        );
        return false;
      }
      traceFilesystem(
        "filesystem.remove-failed",
        relativePath,
        Object.freeze({
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message
              : String(error),
        }),
        "error",
      );
      throw error;
    }
  }

  async copyFile(
    sourcePath: string,
    destinationPath: string,
    options: {
      readonly overwrite?: boolean;
      readonly chunkSize?: number;
    } = {},
  ): Promise<void> {
    assertSafeArchiveRelativePath(sourcePath);
    assertSafeArchiveRelativePath(destinationPath);
    if (
      traceArchivePath(sourcePath) ||
      traceArchivePath(destinationPath)
    ) {
      recordOperationalActivity({
        category: "filesystem",
        eventType:
          "filesystem.copy-started",
        severity: "debug",
        message:
          "Archive filesystem copy operation.",
        data: Object.freeze({
          sourcePath,
          destinationPath,
          overwrite:
            options.overwrite === true,
        }),
      });
    }

    if (
      options.overwrite !== true &&
      (await this.fileExists(destinationPath))
    ) {
      throw new ArchiveFileSystemError(
        "DESTINATION_EXISTS",
        "destination already exists: " + destinationPath,
      );
    }

    const chunkSize =
      options.chunkSize ?? DEFAULT_ARCHIVE_IO_CHUNK_SIZE;
    assertChunkSize(chunkSize);
    await this.writeChunks(
      destinationPath,
      this.readChunks(sourcePath, { chunkSize }),
      { chunkSize },
    );
    if (
      traceArchivePath(sourcePath) ||
      traceArchivePath(destinationPath)
    ) {
      recordOperationalActivity({
        category: "filesystem",
        eventType:
          "filesystem.copy-complete",
        severity: "debug",
        message:
          "Archive filesystem copy completed.",
        data: Object.freeze({
          sourcePath,
          destinationPath,
          chunkSize,
        }),
      });
    }
  }

  async filesEqual(
    leftPath: string,
    rightPath: string,
    options: { readonly chunkSize?: number } = {},
  ): Promise<boolean> {
    assertSafeArchiveRelativePath(leftPath);
    assertSafeArchiveRelativePath(rightPath);
    if (
      traceArchivePath(leftPath) ||
      traceArchivePath(rightPath)
    ) {
      recordOperationalActivity({
        category: "filesystem",
        eventType:
          "filesystem.compare-started",
        severity: "debug",
        message:
          "Archive filesystem equality comparison started.",
        data: Object.freeze({
          leftPath,
          rightPath,
        }),
      });
    }
    const chunkSize =
      options.chunkSize ?? DEFAULT_ARCHIVE_IO_CHUNK_SIZE;
    assertChunkSize(chunkSize);

    const left = await (
      await this.#fileHandle(leftPath, false)
    ).getFile();
    const right = await (
      await this.#fileHandle(rightPath, false)
    ).getFile();

    if (left.size !== right.size) {
      if (
        traceArchivePath(leftPath) ||
        traceArchivePath(rightPath)
      ) {
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "filesystem.compare-complete",
          severity: "debug",
          message:
            "Archive filesystem equality comparison completed.",
          data: Object.freeze({
            leftPath,
            rightPath,
            equal: false,
            reason:
              "size-mismatch",
            leftSize:
              left.size,
            rightSize:
              right.size,
          }),
        });
      }
      return false;
    }

    for (
      let offset = 0;
      offset < left.size;
      offset += chunkSize
    ) {
      const end = Math.min(left.size, offset + chunkSize);
      const leftBytes = new Uint8Array(
        await left.slice(offset, end).arrayBuffer(),
      );
      const rightBytes = new Uint8Array(
        await right.slice(offset, end).arrayBuffer(),
      );

      for (let index = 0; index < leftBytes.byteLength; index += 1) {
        if (leftBytes[index] !== rightBytes[index]) {
          if (
            traceArchivePath(leftPath) ||
            traceArchivePath(rightPath)
          ) {
            recordOperationalActivity({
              category: "filesystem",
              eventType:
                "filesystem.compare-complete",
              severity: "debug",
              message:
                "Archive filesystem equality comparison completed.",
              data: Object.freeze({
                leftPath,
                rightPath,
                equal: false,
                reason:
                  "byte-mismatch",
                offset:
                  offset +
                  index,
              }),
            });
          }
          return false;
        }
      }
    }

    if (
      traceArchivePath(leftPath) ||
      traceArchivePath(rightPath)
    ) {
      recordOperationalActivity({
        category: "filesystem",
        eventType:
          "filesystem.compare-complete",
        severity: "debug",
        message:
          "Archive filesystem equality comparison completed.",
        data: Object.freeze({
          leftPath,
          rightPath,
          equal: true,
          byteSize:
            left.size,
        }),
      });
    }
    return true;
  }
}

function qualificationTokenIsSafe(token: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(token);
}

export async function qualifyWritableDirectory(
  adapter: FileSystemAccessArchiveAdapter,
  token: string,
): Promise<WritableDirectoryQualification> {
  if (!qualificationTokenIsSafe(token)) {
    throw new ArchiveFileSystemError(
      "QUALIFICATION_FAILED",
      "qualification token must match [A-Za-z0-9_-]{1,64}",
    );
  }

  const probePath =
    ".chatgpt-backup-manager-capability-" + token + ".bin";
  const expected = new Uint8Array([0x43, 0x42, 0x4d, 0x01]);
  let createdProbe = false;
  let byteSemanticsQualified = false;
  let reason = "writable-directory qualification did not run";

  try {
    if (await adapter.fileExists(probePath)) {
      reason =
        "capability probe path already exists and will not be overwritten";
    } else {
      createdProbe = true;
      await adapter.writeBytes(probePath, expected);
      const actual = await adapter.readAllBytes(probePath, {
        maxBytes: 1024,
      });

      byteSemanticsQualified =
        actual.byteLength === expected.byteLength &&
        actual.every(
          (value, index) => value === expected[index],
        );

      reason = byteSemanticsQualified
        ? "create/write/close/readback semantics qualified"
        : "writable-directory readback did not match the probe bytes";
    }
  } catch (error) {
    reason =
      error instanceof Error
        ? error.name + ": " + error.message
        : "unknown writable-directory qualification failure";
  }

  let cleanupSucceeded = true;
  if (createdProbe) {
    try {
      await adapter.removeFile(probePath);
      cleanupSucceeded = !(await adapter.fileExists(probePath));
    } catch {
      cleanupSucceeded = false;
    }
  }

  const qualified =
    byteSemanticsQualified && cleanupSucceeded;

  if (byteSemanticsQualified && !cleanupSucceeded) {
    reason =
      "create/write/readback passed but remove cleanup failed";
  } else if (qualified) {
    reason =
      "create/write/close/readback/remove semantics qualified";
  }

  return Object.freeze({
    qualified,
    fullDirectoryModeSupported: qualified,
    probePath,
    reason,
    cleanupSucceeded,
  });
}
