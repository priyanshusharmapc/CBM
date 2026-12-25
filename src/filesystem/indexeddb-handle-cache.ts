import type {
  ArchiveDirectoryHandleLike,
  DirectoryHandleCache,
} from "./file-system-access.js";

export const ARCHIVE_HANDLE_DATABASE_NAME =
  "cbm-archive-handles" as const;
export const ARCHIVE_HANDLE_OBJECT_STORE =
  "primary" as const;
export const ARCHIVE_HANDLE_PRIMARY_KEY =
  "primary" as const;
export const INDEXEDDB_HANDLE_CACHE_OVERRIDE_KEY =
  "__CBM_INDEXEDDB_HANDLE_CACHE__" as const;

export type ArchiveReconnectState =
  | "none"
  | "checking"
  | "prompt"
  | "ready"
  | "verifying"
  | "mismatch"
  | "unavailable"
  | "denied";

export interface RememberedArchiveHandle {
  readonly schema: 1;
  readonly handle: ArchiveDirectoryHandleLike;
  readonly archiveUuid: string;
  readonly folderName: string;
  readonly savedAt: string;
}

export interface RememberedArchiveHandleStore {
  readPrimary(): Promise<RememberedArchiveHandle | null>;
  savePrimary(
    record: RememberedArchiveHandle,
  ): Promise<boolean>;
  clearPrimary(): Promise<boolean>;
}

export interface IndexedDbDirectoryHandleCacheOptions {
  readonly indexedDB?: IDBFactory;
  readonly now?: () => string;
  readonly databaseName?: string;
}

function isRecord(
  value: unknown,
): value is RememberedArchiveHandle {
  if (
    typeof value !== "object" ||
    value === null
  ) {
    return false;
  }
  const candidate =
    value as Partial<RememberedArchiveHandle>;
  return (
    candidate.schema === 1 &&
    typeof candidate.handle === "object" &&
    candidate.handle !== null &&
    typeof candidate.archiveUuid === "string" &&
    typeof candidate.folderName === "string" &&
    typeof candidate.savedAt === "string"
  );
}

function requestResult<T>(
  request: IDBRequest<T>,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(
  transaction: IDBTransaction,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(
        transaction.error ??
          new Error("IndexedDB transaction failed"),
      );
    transaction.onabort = () =>
      reject(
        transaction.error ??
          new Error("IndexedDB transaction aborted"),
      );
  });
}

export class IndexedDbDirectoryHandleCache
  implements DirectoryHandleCache, RememberedArchiveHandleStore
{
  readonly authoritative = false as const;
  readonly #factory: IDBFactory | null;
  readonly #now: () => string;
  readonly #databaseName: string;

  constructor(
    options: IndexedDbDirectoryHandleCacheOptions = {},
  ) {
    this.#factory =
      options.indexedDB ??
      (typeof globalThis.indexedDB === "undefined"
        ? null
        : globalThis.indexedDB);
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#databaseName =
      options.databaseName ??
      ARCHIVE_HANDLE_DATABASE_NAME;
  }

  get available(): boolean {
    return this.#factory !== null;
  }

  async #open(): Promise<IDBDatabase | null> {
    if (this.#factory === null) {
      return null;
    }
    return new Promise<IDBDatabase | null>(
      (resolve) => {
        let settled = false;
        const finish = (
          database: IDBDatabase | null,
        ): void => {
          if (settled) {
            return;
          }
          settled = true;
          resolve(database);
        };
        try {
          const request =
            this.#factory!.open(
              this.#databaseName,
              1,
            );
          request.onupgradeneeded = () => {
            const database = request.result;
            if (
              !database.objectStoreNames.contains(
                ARCHIVE_HANDLE_OBJECT_STORE,
              )
            ) {
              database.createObjectStore(
                ARCHIVE_HANDLE_OBJECT_STORE,
              );
            }
          };
          request.onsuccess = () =>
            finish(request.result);
          request.onerror = () => finish(null);
          request.onblocked = () => finish(null);
        } catch {
          finish(null);
        }
      },
    );
  }

  async readRecord(
    key: string,
  ): Promise<RememberedArchiveHandle | null> {
    const database = await this.#open();
    if (database === null) {
      return null;
    }
    try {
      const transaction =
        database.transaction(
          ARCHIVE_HANDLE_OBJECT_STORE,
          "readonly",
        );
      const record = await requestResult(
        transaction
          .objectStore(
            ARCHIVE_HANDLE_OBJECT_STORE,
          )
          .get(key),
      );
      return isRecord(record) ? record : null;
    } catch {
      return null;
    } finally {
      database.close();
    }
  }

  async writeRecord(
    key: string,
    record: RememberedArchiveHandle,
  ): Promise<boolean> {
    const database = await this.#open();
    if (database === null) {
      return false;
    }
    try {
      const transaction =
        database.transaction(
          ARCHIVE_HANDLE_OBJECT_STORE,
          "readwrite",
        );
      transaction
        .objectStore(ARCHIVE_HANDLE_OBJECT_STORE)
        .put(record, key);
      await transactionDone(transaction);
      return true;
    } catch {
      return false;
    } finally {
      database.close();
    }
  }

  async deleteRecord(key: string): Promise<boolean> {
    const database = await this.#open();
    if (database === null) {
      return false;
    }
    try {
      const transaction =
        database.transaction(
          ARCHIVE_HANDLE_OBJECT_STORE,
          "readwrite",
        );
      transaction
        .objectStore(ARCHIVE_HANDLE_OBJECT_STORE)
        .delete(key);
      await transactionDone(transaction);
      return true;
    } catch {
      return false;
    } finally {
      database.close();
    }
  }

  async readPrimary(): Promise<RememberedArchiveHandle | null> {
    return this.readRecord(ARCHIVE_HANDLE_PRIMARY_KEY);
  }

  async savePrimary(
    record: RememberedArchiveHandle,
  ): Promise<boolean> {
    return this.writeRecord(
      ARCHIVE_HANDLE_PRIMARY_KEY,
      record,
    );
  }

  async clearPrimary(): Promise<boolean> {
    return this.deleteRecord(
      ARCHIVE_HANDLE_PRIMARY_KEY,
    );
  }

  async get(
    key: string,
  ): Promise<ArchiveDirectoryHandleLike | undefined> {
    const record = await this.readRecord(key);
    return record?.handle;
  }

  async set(
    key: string,
    handle: ArchiveDirectoryHandleLike,
  ): Promise<void> {
    const saved = await this.writeRecord(key, {
      schema: 1,
      handle,
      archiveUuid: "",
      folderName: handle.name,
      savedAt: this.#now(),
    });
    if (!saved) {
      throw new Error(
        "IndexedDB could not store the directory handle",
      );
    }
  }

  async delete(key: string): Promise<void> {
    await this.deleteRecord(key);
  }

  async clear(): Promise<void> {
    const database = await this.#open();
    if (database === null) {
      return;
    }
    try {
      const transaction =
        database.transaction(
          ARCHIVE_HANDLE_OBJECT_STORE,
          "readwrite",
        );
      transaction
        .objectStore(ARCHIVE_HANDLE_OBJECT_STORE)
        .clear();
      await transactionDone(transaction);
    } catch {
      // Clearing a best-effort browser hint is non-fatal.
    } finally {
      database.close();
    }
  }
}

export function createIndexedDbDirectoryHandleCache(
  options: IndexedDbDirectoryHandleCacheOptions = {},
): IndexedDbDirectoryHandleCache {
  return new IndexedDbDirectoryHandleCache(options);
}
