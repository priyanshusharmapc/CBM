import type {
  ArchiveBlobLike,
  ArchiveDirectoryHandleLike,
  ArchiveFileHandleLike,
  ArchiveWritableFileStreamLike,
} from "../../src/filesystem/file-system-access.js";

function notFound(message: string): Error {
  const error = new Error(message);
  error.name = "NotFoundError";
  return error;
}

function normalize(prefix: string, name: string): string {
  return prefix.length === 0 ? name : prefix + "/" + name;
}

export interface MemoryFileSystemFaults {
  readonly failWriteFor?: ReadonlySet<string>;
  readonly partialWriteFailureFor?: ReadonlySet<string>;
  readonly failCloseFor?: ReadonlySet<string>;
  readonly corruptReadbackFor?: ReadonlySet<string>;
  readonly failRemoveFor?: ReadonlySet<string>;
}

class MemoryBlob implements ArchiveBlobLike {
  readonly #bytes: Uint8Array;

  constructor(bytes: Uint8Array) {
    this.#bytes = bytes.slice();
  }

  get size(): number {
    return this.#bytes.byteLength;
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return this.#bytes.slice().buffer;
  }

  slice(start = 0, end = this.size): ArchiveBlobLike {
    return new MemoryBlob(this.#bytes.slice(start, end));
  }
}

class MemoryWritable implements ArchiveWritableFileStreamLike {
  readonly #filesystem: MemoryFileSystemAccess;
  readonly #path: string;
  readonly #chunks: Uint8Array[] = [];
  readonly #releaseExclusive: (() => void) | null;
  #aborted = false;
  #finished = false;

  constructor(
    filesystem: MemoryFileSystemAccess,
    path: string,
    releaseExclusive: (() => void) | null = null,
  ) {
    this.#filesystem = filesystem;
    this.#path = path;
    this.#releaseExclusive = releaseExclusive;
  }

  #finish(): void {
    if (this.#finished) return;
    this.#finished = true;
    this.#releaseExclusive?.();
  }

  async write(data: Uint8Array): Promise<void> {
    if (this.#aborted) {
      throw new Error("write after abort");
    }

    if (this.#filesystem.faults.failWriteFor?.has(this.#path)) {
      throw new Error("injected write failure: " + this.#path);
    }

    if (
      this.#filesystem.faults.partialWriteFailureFor?.has(
        this.#path,
      )
    ) {
      const half = Math.max(1, Math.floor(data.byteLength / 2));
      this.#filesystem.files.set(
        this.#path,
        data.slice(0, half),
      );
      throw new Error(
        "injected partial write failure: " + this.#path,
      );
    }

    this.#filesystem.maxObservedWriteChunkBytes = Math.max(
      this.#filesystem.maxObservedWriteChunkBytes,
      data.byteLength,
    );
    this.#chunks.push(data.slice());
  }

  async close(): Promise<void> {
    try {
      if (this.#filesystem.faults.failCloseFor?.has(this.#path)) {
        throw new Error("injected close failure: " + this.#path);
      }

      const total = this.#chunks.reduce(
        (sum, chunk) => sum + chunk.byteLength,
        0,
      );
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of this.#chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      this.#filesystem.files.set(this.#path, bytes);
    } finally {
      this.#finish();
    }
  }

  async abort(): Promise<void> {
    this.#aborted = true;
    this.#finish();
  }
}

class MemoryFileHandle implements ArchiveFileHandleLike {
  readonly kind = "file" as const;
  readonly #filesystem: MemoryFileSystemAccess;
  readonly #path: string;

  constructor(
    filesystem: MemoryFileSystemAccess,
    path: string,
  ) {
    this.#filesystem = filesystem;
    this.#path = path;
  }

  get name(): string {
    return this.#path.split("/").at(-1) ?? "";
  }

  async getFile(): Promise<ArchiveBlobLike> {
    const bytes = this.#filesystem.files.get(this.#path);
    if (bytes === undefined) {
      throw notFound("file not found: " + this.#path);
    }

    if (
      this.#filesystem.faults.corruptReadbackFor?.has(
        this.#path,
      )
    ) {
      const corrupted = bytes.slice();
      if (corrupted.byteLength === 0) {
        return new MemoryBlob(new Uint8Array([0xff]));
      }
      corrupted[0] = (corrupted[0] ?? 0) ^ 0xff;
      return new MemoryBlob(corrupted);
    }

    return new MemoryBlob(bytes);
  }

  async createWritable(
    options: {
      readonly keepExistingData?: boolean;
      readonly mode?: "exclusive" | "siloed";
    } = {},
  ): Promise<ArchiveWritableFileStreamLike> {
    if (options.mode === "exclusive") {
      if (this.#filesystem.exclusiveWriters.has(this.#path)) {
        const error = new Error(
          "exclusive writer already exists: " + this.#path,
        );
        error.name = "NoModificationAllowedError";
        throw error;
      }
      this.#filesystem.exclusiveWriters.add(this.#path);
      return new MemoryWritable(
        this.#filesystem,
        this.#path,
        () => this.#filesystem.exclusiveWriters.delete(this.#path),
      );
    }
    return new MemoryWritable(this.#filesystem, this.#path);
  }
}

class MemoryDirectoryHandle
  implements ArchiveDirectoryHandleLike
{
  readonly kind = "directory" as const;
  readonly #filesystem: MemoryFileSystemAccess;
  readonly #prefix: string;

  constructor(
    filesystem: MemoryFileSystemAccess,
    prefix: string,
  ) {
    this.#filesystem = filesystem;
    this.#prefix = prefix;
  }

  get name(): string {
    return this.#prefix.split("/").at(-1) ?? "";
  }

  async *entries(): AsyncIterableIterator<
    readonly [
      string,
      ArchiveFileHandleLike | ArchiveDirectoryHandleLike,
    ]
  > {
    const prefix =
      this.#prefix.length === 0
        ? ""
        : this.#prefix + "/";
    const children =
      new Map<
        string,
        ArchiveFileHandleLike | ArchiveDirectoryHandleLike
      >();

    for (const path of this.#filesystem.directories) {
      if (!path.startsWith(prefix)) {
        continue;
      }
      const remainder =
        path.slice(prefix.length);
      if (
        remainder.length === 0 ||
        remainder.includes("/")
      ) {
        continue;
      }
      children.set(
        remainder,
        new MemoryDirectoryHandle(
          this.#filesystem,
          path,
        ),
      );
    }

    for (const path of this.#filesystem.files.keys()) {
      if (!path.startsWith(prefix)) {
        continue;
      }
      const remainder =
        path.slice(prefix.length);
      if (
        remainder.length === 0 ||
        remainder.includes("/")
      ) {
        continue;
      }
      children.set(
        remainder,
        new MemoryFileHandle(
          this.#filesystem,
          path,
        ),
      );
    }

    for (
      const [name, handle] of
      [...children.entries()].sort(
        (left, right) =>
          left[0] < right[0]
            ? -1
            : left[0] > right[0]
              ? 1
              : 0,
      )
    ) {
      yield [name, handle] as const;
    }
  }

  async getDirectoryHandle(
    name: string,
    options: { readonly create?: boolean } = {},
  ): Promise<ArchiveDirectoryHandleLike> {
    const path = normalize(this.#prefix, name);
    if (!this.#filesystem.directories.has(path)) {
      if (options.create !== true) {
        throw notFound("directory not found: " + path);
      }
      this.#filesystem.directories.add(path);
    }
    return new MemoryDirectoryHandle(this.#filesystem, path);
  }

  async getFileHandle(
    name: string,
    options: { readonly create?: boolean } = {},
  ): Promise<ArchiveFileHandleLike> {
    const path = normalize(this.#prefix, name);
    if (!this.#filesystem.files.has(path)) {
      if (options.create !== true) {
        throw notFound("file not found: " + path);
      }
      this.#filesystem.files.set(path, new Uint8Array());
    }
    return new MemoryFileHandle(this.#filesystem, path);
  }

  async removeEntry(
    name: string,
    options?: { readonly recursive?: boolean },
  ): Promise<void> {
    const path = normalize(this.#prefix, name);
    if (this.#filesystem.faults.failRemoveFor?.has(path)) {
      throw new Error("injected remove failure: " + path);
    }
    if (this.#filesystem.files.delete(path)) {
      return;
    }
    if (this.#filesystem.directories.has(path)) {
      // File System Access semantics: a non-empty directory is removed only
      // with { recursive: true }, and then its whole subtree goes with it.
      const childPrefix = path + "/";
      const fileChildren = [...this.#filesystem.files.keys()].filter((key) =>
        key.startsWith(childPrefix),
      );
      const directoryChildren = [...this.#filesystem.directories].filter(
        (key) => key.startsWith(childPrefix),
      );
      if (
        options?.recursive !== true &&
        fileChildren.length + directoryChildren.length > 0
      ) {
        const error = new Error("directory is not empty: " + path);
        error.name = "InvalidModificationError";
        throw error;
      }
      for (const key of fileChildren) this.#filesystem.files.delete(key);
      for (const key of directoryChildren) {
        this.#filesystem.directories.delete(key);
      }
      this.#filesystem.directories.delete(path);
      return;
    }
    throw notFound("entry not found: " + path);
  }
}

export class MemoryFileSystemAccess {
  readonly files = new Map<string, Uint8Array>();
  readonly directories = new Set<string>();
  readonly exclusiveWriters = new Set<string>();
  faults: MemoryFileSystemFaults = {};
  maxObservedWriteChunkBytes = 0;

  readonly root: ArchiveDirectoryHandleLike =
    new MemoryDirectoryHandle(this, "");

  setFaults(faults: MemoryFileSystemFaults): void {
    this.faults = faults;
  }

  clearFaults(): void {
    this.faults = {};
  }

  setFile(path: string, bytes: Uint8Array): void {
    const segments = path.split("/");
    for (let index = 1; index < segments.length; index += 1) {
      this.directories.add(
        segments.slice(0, index).join("/"),
      );
    }
    this.files.set(path, bytes.slice());
  }

  getFile(path: string): Uint8Array | undefined {
    return this.files.get(path)?.slice();
  }
}
