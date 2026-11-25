import type {
  ArchiveBlobLike,
  ArchiveDirectoryHandleLike,
  ArchiveDirectoryEntryHandle,
  ArchiveFileHandleLike,
} from "./file-system-access.js";
import { assertSafeArchiveRelativePath } from "./path-safety.js";
import { ArchiveFileSystemError, FileSystemAccessArchiveAdapter } from "./file-system-access.js";

const RPC_CHUNK_SIZE = 1024 * 1024;

function chunkSize(value = RPC_CHUNK_SIZE): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 8 * 1024 * 1024) {
    throw new ArchiveFileSystemError("INVALID_CHUNK_SIZE", "invalid archive chunk size");
  }
  return Math.min(value, RPC_CHUNK_SIZE);
}

function encodeBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  }
  return btoa(binary);
}

class LocalQaArchiveAdapter extends FileSystemAccessArchiveAdapter {
  constructor(root: ArchiveDirectoryHandleLike, private readonly request: <T>(op: string, values: Record<string, unknown>) => Promise<T>) {
    super(root);
  }

  override async *readChunks(relativePath: string, options: { readonly chunkSize?: number } = {}): AsyncIterable<Uint8Array> {
    assertSafeArchiveRelativePath(relativePath);
    const length = chunkSize(options.chunkSize);
    let size: number | undefined;
    for (let offset = 0; size === undefined || offset < size; offset += length) {
      const result = await this.request<{ bytes: string; size: number }>("read-range", { path: relativePath, offset, length });
      if (size !== undefined && size !== result.size) throw new Error("local QA file changed during read");
      size = result.size;
      const binary = atob(result.bytes);
      if (binary.length !== Math.min(length, size - offset)) throw new Error("short local QA read");
      if (binary.length > 0) yield Uint8Array.from(binary, (character) => character.charCodeAt(0));
    }
  }

  override async writeChunks(relativePath: string, chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array>, options: { readonly chunkSize?: number } = {}): Promise<void> {
    assertSafeArchiveRelativePath(relativePath);
    const length = chunkSize(options.chunkSize);
    // One-chunk control/index files dominate transaction I/O. Peek at most two
    // chunks; larger streams retain the existing bounded streaming behavior.
    const iterator = (async function* () { yield* chunks; })();
    try {
      const first = await iterator.next();
      if (first.done) {
        await this.request("put", { path: relativePath, bytes: "" });
        return;
      }
      if (first.value.length <= length) {
        const second = await iterator.next();
        if (second.done) {
          await this.request("put", { path: relativePath, bytes: encodeBytes(first.value) });
          return;
        }
        await super.writeChunks(relativePath, (async function* () {
          yield first.value;
          yield second.value;
          yield* iterator;
        })(), options);
      } else {
        await super.writeChunks(relativePath, (async function* () { yield first.value; yield* iterator; })(), options);
      }
    } finally { await iterator.return(undefined); }
  }

  override async copyFile(sourcePath: string, destinationPath: string, options: { readonly overwrite?: boolean; readonly chunkSize?: number } = {}): Promise<void> {
    assertSafeArchiveRelativePath(sourcePath);
    assertSafeArchiveRelativePath(destinationPath);
    chunkSize(options.chunkSize);
    try {
      await this.request("copy", { path: sourcePath, destination: destinationPath, overwrite: options.overwrite === true });
    } catch (error) {
      if (error instanceof DOMException && error.name === "InvalidModificationError" && options.overwrite !== true) {
        throw new ArchiveFileSystemError("DESTINATION_EXISTS", "copy destination already exists: " + destinationPath);
      }
      throw error;
    }
  }

  override async filesEqual(leftPath: string, rightPath: string, options: { readonly chunkSize?: number } = {}): Promise<boolean> {
    assertSafeArchiveRelativePath(leftPath);
    assertSafeArchiveRelativePath(rightPath);
    chunkSize(options.chunkSize);
    return this.request<boolean>("equal", { path: leftPath, destination: rightPath });
  }
}

export const LOCAL_QA_ARCHIVE_URL = "http://127.0.0.1:8130/cbm-qa";
export const LOCAL_QA_ARCHIVE_ROOT =
  "Z:\\ChatGPT_Workspace\\TempWork\\Latest_ChatGPT_Backup_Manager_Development\\runtime\\qa-archive";

export type LocalQaXmlHttpRequest = (options: {
  readonly method: "POST";
  readonly url: string;
  readonly data: string;
  readonly headers: Record<string, string>;
  readonly anonymous: true;
  readonly timeout: number;
  readonly onload: (response: { status: number; responseText: string; finalUrl?: string }) => void;
  readonly onerror: () => void;
  readonly ontimeout: () => void;
  readonly onabort: () => void;
}) => { abort(): void };

// ChatGPT's connect-src policy excludes loopback. The manager-owned transport
// is used only for the fixed QA endpoint, never for provider/API acquisition.
export function createLocalQaFetch(fetchValue: typeof fetch, privileged?: LocalQaXmlHttpRequest): typeof fetch {
  if (privileged === undefined) return fetchValue;
  return async (input, init) => {
    if (input !== LOCAL_QA_ARCHIVE_URL || init?.method !== "POST" || typeof init.body !== "string") {
      throw new TypeError("Privileged QA transport accepts only the fixed archive endpoint");
    }
    const data = init.body;
    const signal = init.signal;
    if (signal?.aborted) throw signal.reason;
    let handle: { abort(): void } | undefined;
    let rejectOperation: (reason: unknown) => void = () => undefined;
    const abort = () => {
      handle?.abort();
      rejectOperation(signal?.reason ?? new DOMException("Local QA request aborted", "AbortError"));
    };
    const operation = new Promise<Response>((resolve, reject) => {
      rejectOperation = reject;
      signal?.addEventListener("abort", abort, { once: true });
      handle = privileged({
        method: "POST", url: LOCAL_QA_ARCHIVE_URL, data,
        anonymous: true, timeout: 30_000,
        headers: { "Content-Type": "application/json", "X-CBM-QA": "local-development" },
        onload(response) {
          if (response.finalUrl !== undefined && response.finalUrl !== LOCAL_QA_ARCHIVE_URL) {
            reject(new TypeError("Local QA request redirected outside its fixed endpoint"));
            return;
          }
          try {
            resolve(new Response(response.responseText, { status: response.status, headers: { "Content-Type": "application/json" } }));
          } catch { reject(new TypeError("Invalid local QA response")); }
        },
        onerror() { reject(new TypeError("Local QA userscript-manager request failed")); },
        ontimeout() { reject(new DOMException("Local QA request timed out", "TimeoutError")); },
        onabort() { reject(signal?.reason ?? new DOMException("Local QA request aborted", "AbortError")); },
      });
    });
    return operation.finally(() => signal?.removeEventListener("abort", abort));
  };
}

// Only a transport adapter: the existing ArchiveFileSystem, qualification,
// safe-replace and transaction code still own all archive semantics.
export async function connectLocalQaArchive(
  area = "scratch/current",
  fetchValue: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<ArchiveDirectoryHandleLike & { readonly filesystem: FileSystemAccessArchiveAdapter; readonly rootPath: string }> {
  if (!/^(certification\/[a-zA-Z0-9_-]{1,80}|scratch\/(?:[a-zA-Z0-9_-]{1,80}|runs\/[a-zA-Z0-9_-]{1,80}))$/.test(area)) {
    throw new Error("invalid local QA archive area");
  }
  async function request<T>(op: string, values: Record<string, unknown> = {}): Promise<T> {
    const response = await fetchValue(LOCAL_QA_ARCHIVE_URL, {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json", "X-CBM-QA": "local-development" },
      body: JSON.stringify({ op, area, ...values }),
      signal: AbortSignal.timeout(30_000),
    });
    const result = await response.json() as { value?: T; error?: string };
    if (!response.ok || result.error !== undefined) {
      throw new DOMException("Local QA archive operation failed", result.error ?? "OperationError");
    }
    return result.value as T;
  }
  function childPath(parent: string, name: string): string {
    if (name.includes("/") || name.length === 0) {
      throw new Error("archive handle names must be single path segments");
    }
    const relative = parent ? parent + "/" + name : name;
    assertSafeArchiveRelativePath(relative);
    return relative;
  }
  function blob(relative: string, start: number, size: number): ArchiveBlobLike {
    return {
      size,
      slice(from = 0, to = size) {
        const offset = from < 0 ? Math.max(size + from, 0) : Math.min(from, size);
        const end = to < 0 ? Math.max(size + to, 0) : Math.min(to, size);
        return blob(relative, start + offset, Math.max(0, end - offset));
      },
      async arrayBuffer() {
        const bytes = new Uint8Array(size);
        for (let offset = 0; offset < size; offset += 1024 * 1024) {
          const encoded = await request<string>("read", {
            path: relative, offset: start + offset, length: Math.min(1024 * 1024, size - offset),
          });
          const binary = atob(encoded);
          if (binary.length !== Math.min(1024 * 1024, size - offset)) {
            throw new Error("local QA file changed during read");
          }
          for (let index = 0; index < binary.length; index += 1) bytes[offset + index] = binary.charCodeAt(index);
        }
        return bytes.buffer;
      },
    };
  }
  function file(relative: string): ArchiveFileHandleLike {
    return {
      kind: "file", name: relative.split("/").at(-1)!,
      async getFile() {
        const size = await request<number>("size", { path: relative });
        return blob(relative, 0, size);
      },
      async createWritable(options = {}) {
        const id = await request<string>("open", { path: relative, keepExistingData: options.keepExistingData === true });
        let ended = false;
        return {
          async write(bytes) {
            if (ended) throw new Error("local QA stream is closed");
            for (let offset = 0; offset < bytes.length; offset += 1024 * 1024) {
              const chunk = bytes.subarray(offset, offset + 1024 * 1024);
              let binary = "";
              for (let index = 0; index < chunk.length; index += 8192) {
                binary += String.fromCharCode(...chunk.subarray(index, index + 8192));
              }
              await request("write", { id, bytes: btoa(binary) });
            }
          },
          async close() {
            if (ended) throw new Error("local QA stream is closed");
            await request("close", { id });
            ended = true;
          },
          async abort() {
            if (!ended) await request("abort", { id });
            ended = true;
          },
        };
      },
    };
  }
  function directory(relative: string): ArchiveDirectoryHandleLike {
    return {
      kind: "directory", name: relative.split("/").at(-1) || "Local QA archive",
      async getDirectoryHandle(name, options = {}) {
        const path = childPath(relative, name);
        await request("directory", { path, create: options.create === true });
        return directory(path);
      },
      async getFileHandle(name, options = {}) {
        const path = childPath(relative, name);
        await request("file", { path, create: options.create === true });
        return file(path);
      },
      async removeEntry(name, options = {}) {
        await request("remove", { path: childPath(relative, name), recursive: options.recursive === true });
      },
      async *entries(): AsyncIterableIterator<readonly [string, ArchiveDirectoryEntryHandle]> {
        const entries = await request<{ name: string; kind: "file" | "directory" }[]>("list", { path: relative });
        for (const entry of entries) {
          const path = childPath(relative, entry.name);
          yield [entry.name, entry.kind === "directory" ? directory(path) : file(path)] as const;
        }
      },
    };
  }
  const connected = await request<{ root?: unknown }>("connect");
  const reportedRoot = typeof connected.root === "string" ? connected.root.trim() : "";
  const rootPath = reportedRoot.length > 0 ? reportedRoot : LOCAL_QA_ARCHIVE_ROOT;
  const root = directory("");
  const resolvedRoot: ArchiveDirectoryHandleLike = {
    ...root,
    async resolveDirectoryHandle(relativePath, options) {
      assertSafeArchiveRelativePath(relativePath, { allowEmpty: true });
      if (relativePath === "") return root;
      await request("directory", { path: relativePath, create: options.create });
      return directory(relativePath);
    },
    async resolveFileHandle(relativePath, options) {
      assertSafeArchiveRelativePath(relativePath);
      await request("file", { path: relativePath, create: options.create, createParents: options.create });
      return file(relativePath);
    },
  };
  return Object.assign(resolvedRoot, { filesystem: new LocalQaArchiveAdapter(resolvedRoot, request), rootPath });
}
