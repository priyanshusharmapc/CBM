import type {
  ArchiveFileSystem,
} from "../../../src/filesystem/file-system-access.js";

export type FaultInjectedOperation =
  | "fileExists"
  | "directoryExists"
  | "listDirectory"
  | "ensureDirectory"
  | "readChunks"
  | "writeChunks"
  | "createWritableStream"
  | "removeFile"
  | "copyFile"
  | "filesEqual";

export interface FaultInjectionPoint {
  readonly operation: FaultInjectedOperation;
  readonly occurrence: number;
  readonly message?: string;
}

export class SyntheticFilesystemFault extends Error {
  readonly operation: FaultInjectedOperation;
  readonly occurrence: number;

  constructor(
    operation: FaultInjectedOperation,
    occurrence: number,
    message = "synthetic filesystem fault",
  ) {
    super(`${message}: ${operation}#${String(occurrence)}`);
    this.name = "SyntheticFilesystemFault";
    this.operation = operation;
    this.occurrence = occurrence;
  }
}

export class FaultInjectedArchiveFileSystem
  implements ArchiveFileSystem
{
  readonly authority =
    "selected-local-archive-root" as const;
  readonly browserPrivateStateAuthoritative =
    false as const;
  readonly cachedHandleAuthoritative =
    false as const;

  readonly #inner: ArchiveFileSystem;
  readonly #faults: readonly FaultInjectionPoint[];
  readonly #counts = new Map<FaultInjectedOperation, number>();

  constructor(
    inner: ArchiveFileSystem,
    faults: readonly FaultInjectionPoint[],
  ) {
    this.#inner = inner;
    this.#faults = Object.freeze([...faults]);
  }

  counts(): ReadonlyMap<FaultInjectedOperation, number> {
    return new Map(this.#counts);
  }

  #hit(operation: FaultInjectedOperation): void {
    const occurrence =
      (this.#counts.get(operation) ?? 0) + 1;
    this.#counts.set(operation, occurrence);

    const fault = this.#faults.find(
      (candidate) =>
        candidate.operation === operation &&
        candidate.occurrence === occurrence,
    );
    if (fault !== undefined) {
      throw new SyntheticFilesystemFault(
        operation,
        occurrence,
        fault.message,
      );
    }
  }

  async fileExists(relativePath: string): Promise<boolean> {
    this.#hit("fileExists");
    return this.#inner.fileExists(relativePath);
  }

  async directoryExists(
    relativePath: string,
  ): Promise<boolean> {
    this.#hit("directoryExists");
    return this.#inner.directoryExists(relativePath);
  }

  async listDirectory(
    relativePath: string,
  ) {
    this.#hit("listDirectory");
    return this.#inner.listDirectory(
      relativePath,
    );
  }

  async ensureDirectory(
    relativePath: string,
  ): Promise<void> {
    this.#hit("ensureDirectory");
    await this.#inner.ensureDirectory(relativePath);
  }

  async *readChunks(
    relativePath: string,
    options?: { readonly chunkSize?: number },
  ): AsyncIterable<Uint8Array> {
    this.#hit("readChunks");
    for await (const chunk of this.#inner.readChunks(
      relativePath,
      options,
    )) {
      yield new Uint8Array(chunk);
    }
  }

  async writeChunks(
    relativePath: string,
    chunks:
      | AsyncIterable<Uint8Array>
      | Iterable<Uint8Array>,
    options?: { readonly chunkSize?: number },
  ): Promise<void> {
    this.#hit("writeChunks");
    await this.#inner.writeChunks(
      relativePath,
      chunks,
      options,
    );
  }

  async createWritableStream(
    relativePath: string,
    options?: { readonly chunkSize?: number },
  ): Promise<WritableStream<Uint8Array>> {
    this.#hit("createWritableStream");
    return this.#inner.createWritableStream(
      relativePath,
      options,
    );
  }

  async removeFile(
    relativePath: string,
  ): Promise<boolean> {
    this.#hit("removeFile");
    return this.#inner.removeFile(relativePath);
  }

  async copyFile(
    sourcePath: string,
    destinationPath: string,
    options?: {
      readonly overwrite?: boolean;
      readonly chunkSize?: number;
    },
  ): Promise<void> {
    this.#hit("copyFile");
    await this.#inner.copyFile(
      sourcePath,
      destinationPath,
      options,
    );
  }

  async filesEqual(
    leftPath: string,
    rightPath: string,
    options?: { readonly chunkSize?: number },
  ): Promise<boolean> {
    this.#hit("filesEqual");
    return this.#inner.filesEqual(
      leftPath,
      rightPath,
      options,
    );
  }
}
