import {
  Reader,
  SplitDataReader,
  SplitDataWriter,
  ZipReader,
  ZipWriter,
  type WritableWriter,
} from "@zip.js/zip.js";

import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import { assertSafeArchiveRelativePath } from "../filesystem/path-safety.js";
import {
  cleanupSafeReplaceEvidence,
  promoteStagedReplacement,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";
import { sha256ArchiveFile } from "../security/sha256.js";

export const ARCHIVE_PACKAGE_MANIFEST_VERSION = 1 as const;
export const ARCHIVE_PACKAGE_ROOT = "Packages" as const;
export const DEFAULT_PACKAGE_VOLUME_BYTES =
  2 * 1024 * 1024 * 1024;
export const ZIP_LIBRARY_VERSION = "2.23.0" as const;
const MAX_PACKAGE_VOLUMES = 10_000;

export interface ArchivePackageEntry {
  readonly sourcePath: string;
  readonly packagePath: string;
}

export interface ArchivePackageVolume {
  readonly partNumber: number;
  readonly path: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface ArchivePackageManifest {
  readonly manifestVersion:
    typeof ARCHIVE_PACKAGE_MANIFEST_VERSION;
  readonly packageId: string;
  readonly state: "COMPLETE" | "PARTIAL";
  readonly archiveGeneration: number;
  readonly createdAt: string;
  readonly canonicalArchiveAuthority: false;
  readonly zipLibrary: "@zip.js/zip.js";
  readonly zipLibraryVersion: typeof ZIP_LIBRARY_VERSION;
  readonly zip64Capable: true;
  readonly maxVolumeBytes: number;
  readonly entryCount: number;
  readonly entries: readonly {
    readonly sourcePath: string;
    readonly packagePath: string;
  }[];
  readonly volumes: readonly ArchivePackageVolume[];
  readonly indexPath: string;
  readonly reassembly: {
    readonly strategy: "zip.js SplitDataReader";
    readonly orderedVolumePaths: readonly string[];
    readonly instruction: string;
  };
  readonly failure?: {
    readonly code: string;
    readonly message: string;
  };
}

export interface BuildArchivePackageInput {
  readonly enabled?: boolean;
  readonly packageId: string;
  readonly archiveGeneration: number;
  readonly createdAt: string;
  readonly entries: readonly ArchivePackageEntry[];
  readonly maxVolumeBytes?: number;
}

export type BuildArchivePackageResult =
  | {
      readonly state: "DISABLED";
      readonly canonicalArchiveAuthority: false;
    }
  | {
      readonly state: "COMPLETE";
      readonly manifest: ArchivePackageManifest;
    };

export interface ArchivePackageVerification {
  readonly complete: true;
  readonly partCount: number;
  readonly totalBytes: number;
  readonly orderedVolumePaths: readonly string[];
}

interface VolumeSink {
  readonly partNumber: number;
  readonly path: string;
}

export class ArchivePackageError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "SOURCE_MISSING"
    | "OUTPUT_EXISTS"
    | "TOO_MANY_VOLUMES"
    | "PACKAGE_FAILED"
    | "MANIFEST_NOT_COMPLETE"
    | "VOLUME_SET_CONFLICT"
    | "VOLUME_MISSING"
    | "VOLUME_SIZE_MISMATCH"
    | "VOLUME_HASH_MISMATCH"
    | "PACKAGE_ZIP_INVALID"
    | "PACKAGE_ENTRY_MISMATCH";
  readonly partialManifest: ArchivePackageManifest | null;

  constructor(
    code: ArchivePackageError["code"],
    message: string,
    partialManifest: ArchivePackageManifest | null = null,
  ) {
    super(message);
    this.name = "ArchivePackageError";
    this.code = code;
    this.partialManifest = partialManifest;
  }
}

function assertPackageId(packageId: string): void {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(packageId)) {
    throw new ArchivePackageError(
      "INVALID_INPUT",
      "packageId must match [A-Za-z0-9._-]{1,128}",
    );
  }
}

function assertBuildInput(
  input: BuildArchivePackageInput,
): number {
  assertPackageId(input.packageId);
  if (
    !Number.isSafeInteger(input.archiveGeneration) ||
    input.archiveGeneration < 0
  ) {
    throw new ArchivePackageError(
      "INVALID_INPUT",
      "archiveGeneration must be a non-negative safe integer",
    );
  }
  if (input.createdAt.trim().length === 0) {
    throw new ArchivePackageError(
      "INVALID_INPUT",
      "createdAt must be non-empty",
    );
  }
  if (input.entries.length === 0) {
    throw new ArchivePackageError(
      "INVALID_INPUT",
      "at least one package entry is required",
    );
  }

  const packagePaths = new Set<string>();
  for (const entry of input.entries) {
    assertSafeArchiveRelativePath(entry.sourcePath);
    assertSafeArchiveRelativePath(entry.packagePath);
    if (packagePaths.has(entry.packagePath)) {
      throw new ArchivePackageError(
        "INVALID_INPUT",
        "package entry paths must be unique",
      );
    }
    packagePaths.add(entry.packagePath);
  }

  const maxVolumeBytes =
    input.maxVolumeBytes ?? DEFAULT_PACKAGE_VOLUME_BYTES;
  if (
    !Number.isSafeInteger(maxVolumeBytes) ||
    maxVolumeBytes < 256
  ) {
    throw new ArchivePackageError(
      "INVALID_INPUT",
      "maxVolumeBytes must be a safe integer of at least 256 bytes",
    );
  }
  return maxVolumeBytes;
}

function packageDirectory(packageId: string): string {
  return ARCHIVE_PACKAGE_ROOT + "/" + packageId;
}

function completeManifestPath(packageId: string): string {
  return packageDirectory(packageId) + "/package-manifest.json";
}

function partialManifestPath(packageId: string): string {
  return (
    packageDirectory(packageId) +
    "/package-manifest.partial.json"
  );
}

function volumePath(
  packageId: string,
  partNumber: number,
): string {
  return (
    packageDirectory(packageId) +
    "/volume-" +
    String(partNumber).padStart(4, "0") +
    ".zip.part"
  );
}

function archiveFileReadableStream(
  filesystem: ArchiveFileSystem,
  path: string,
): ReadableStream<Uint8Array> {
  const iterator = filesystem
    .readChunks(path)
    [Symbol.asyncIterator]();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done) {
        controller.close();
        return;
      }
      controller.enqueue(next.value);
    },
    async cancel() {
      await iterator.return?.();
    },
  });
}

class ArchivePackageVolumeReader extends Reader<null> {
  readonly #filesystem: ArchiveFileSystem;
  readonly #path: string;

  constructor(
    filesystem: ArchiveFileSystem,
    path: string,
    size: number,
  ) {
    super(null);
    this.#filesystem = filesystem;
    this.#path = path;
    this.size = size;
  }

  override async readUint8Array(
    index: number,
    length: number,
  ): Promise<Uint8Array> {
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      !Number.isSafeInteger(length) ||
      length < 0
    ) {
      throw new ArchivePackageError(
        "PACKAGE_ZIP_INVALID",
        "package ZIP reader received an invalid byte range",
      );
    }
    if (index >= this.size || length === 0) {
      return new Uint8Array();
    }

    const expectedLength = Math.min(
      length,
      this.size - index,
    );
    const output = new Uint8Array(expectedLength);
    let sourceOffset = 0;
    let outputOffset = 0;

    for await (
      const chunk of this.#filesystem.readChunks(
        this.#path,
      )
    ) {
      const chunkStart = sourceOffset;
      const chunkEnd =
        chunkStart + chunk.byteLength;
      sourceOffset = chunkEnd;
      if (chunkEnd <= index) {
        continue;
      }

      const startInChunk = Math.max(
        0,
        index - chunkStart,
      );
      const take = Math.min(
        chunk.byteLength - startInChunk,
        expectedLength - outputOffset,
      );
      if (take > 0) {
        output.set(
          chunk.subarray(
            startInChunk,
            startInChunk + take,
          ),
          outputOffset,
        );
        outputOffset += take;
      }
      if (outputOffset === expectedLength) {
        break;
      }
    }

    if (outputOffset !== expectedLength) {
      throw new ArchivePackageError(
        "PACKAGE_ZIP_INVALID",
        "package volume ended before the requested ZIP byte range: " +
          this.#path,
      );
    }
    return output;
  }
}

function comparePackagePaths(
  left: string,
  right: string,
): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function expectedPackageEntryPaths(
  manifest: ArchivePackageManifest,
): readonly string[] {
  if (
    manifest.entryCount !== manifest.entries.length
  ) {
    throw new ArchivePackageError(
      "PACKAGE_ENTRY_MISMATCH",
      "package manifest entryCount does not match entries",
    );
  }

  const packagePaths = new Set<string>();
  for (const entry of manifest.entries) {
    try {
      assertSafeArchiveRelativePath(
        entry.sourcePath,
      );
      assertSafeArchiveRelativePath(
        entry.packagePath,
      );
    } catch (error) {
      throw new ArchivePackageError(
        "PACKAGE_ENTRY_MISMATCH",
        "package manifest contains an unsafe entry path: " +
          String(error),
      );
    }
    if (
      entry.packagePath.endsWith("/") ||
      packagePaths.has(entry.packagePath)
    ) {
      throw new ArchivePackageError(
        "PACKAGE_ENTRY_MISMATCH",
        "package manifest entry paths must be unique file paths",
      );
    }
    packagePaths.add(entry.packagePath);
  }

  return Object.freeze(
    [...packagePaths].sort(comparePackagePaths),
  );
}

async function verifyPackageZipEntries(
  filesystem: ArchiveFileSystem,
  manifest: ArchivePackageManifest,
  orderedVolumes:
    readonly ArchivePackageVolume[],
): Promise<void> {
  const expectedPaths =
    expectedPackageEntryPaths(manifest);
  const splitReader = new SplitDataReader(
    orderedVolumes.map(
      (volume) =>
        new ArchivePackageVolumeReader(
          filesystem,
          volume.path,
          volume.byteSize,
        ),
    ),
  );
  const zipReader = new ZipReader(splitReader, {
    useWebWorkers: false,
    checkAmbiguity: true,
    filenameValidation: "strict",
    strictness: "strict",
  });

  try {
    const entries =
      await zipReader.getEntries({
        checkAmbiguity: true,
        filenameValidation: "strict",
        strictness: "strict",
      });
    const actualPaths: string[] = [];
    const seen = new Set<string>();

    for (const entry of entries) {
      if (entry.directory) {
        continue;
      }
      const path = entry.filename.replace(
        /\\/g,
        "/",
      );
      try {
        assertSafeArchiveRelativePath(path);
      } catch (error) {
        throw new ArchivePackageError(
          "PACKAGE_ENTRY_MISMATCH",
          "package ZIP contains an unsafe entry path: " +
            String(error),
        );
      }
      if (
        path.endsWith("/") ||
        seen.has(path)
      ) {
        throw new ArchivePackageError(
          "PACKAGE_ENTRY_MISMATCH",
          "package ZIP contains duplicate or invalid file entries",
        );
      }
      seen.add(path);
      actualPaths.push(path);
    }

    actualPaths.sort(comparePackagePaths);
    if (
      actualPaths.length !== expectedPaths.length ||
      actualPaths.some(
        (path, index) =>
          path !== expectedPaths[index],
      )
    ) {
      throw new ArchivePackageError(
        "PACKAGE_ENTRY_MISMATCH",
        "package ZIP entries do not match the manifest entry mapping",
      );
    }
  } catch (error) {
    if (error instanceof ArchivePackageError) {
      throw error;
    }
    throw new ArchivePackageError(
      "PACKAGE_ZIP_INVALID",
      "package volumes do not form a valid strict ZIP archive: " +
        String(error),
    );
  } finally {
    await zipReader.close().catch(
      () => undefined,
    );
  }
}

async function writeJsonSafely(
  filesystem: ArchiveFileSystem,
  path: string,
  value: unknown,
): Promise<void> {
  const bytes = new TextEncoder().encode(
    JSON.stringify(value, null, 2) + "\n",
  );
  const paths = safeReplacePaths(path);
  await stageReplacement(filesystem, paths, [bytes]);
  await promoteStagedReplacement(filesystem, paths);
  await cleanupSafeReplaceEvidence(filesystem, paths, {
    removeStaged: true,
    removePrevious: true,
  });
}

async function collectVolumeEvidence(
  filesystem: ArchiveFileSystem,
  sinks: readonly VolumeSink[],
): Promise<ArchivePackageVolume[]> {
  const volumes: ArchivePackageVolume[] = [];
  for (const sink of sinks) {
    if (!(await filesystem.fileExists(sink.path))) {
      continue;
    }
    const evidence = await sha256ArchiveFile(
      filesystem,
      sink.path,
    );
    if (evidence.byteSize === 0) {
      continue;
    }
    volumes.push(
      Object.freeze({
        partNumber: sink.partNumber,
        path: sink.path,
        byteSize: evidence.byteSize,
        sha256: evidence.sha256,
      }),
    );
  }
  return volumes;
}

function makeManifest(
  input: BuildArchivePackageInput,
  state: "COMPLETE" | "PARTIAL",
  maxVolumeBytes: number,
  volumes: readonly ArchivePackageVolume[],
  failure?: { readonly code: string; readonly message: string },
): ArchivePackageManifest {
  const indexPath =
    state === "COMPLETE"
      ? completeManifestPath(input.packageId)
      : partialManifestPath(input.packageId);
  return Object.freeze({
    manifestVersion: ARCHIVE_PACKAGE_MANIFEST_VERSION,
    packageId: input.packageId,
    state,
    archiveGeneration: input.archiveGeneration,
    createdAt: input.createdAt,
    canonicalArchiveAuthority: false as const,
    zipLibrary: "@zip.js/zip.js" as const,
    zipLibraryVersion: ZIP_LIBRARY_VERSION,
    zip64Capable: true as const,
    maxVolumeBytes,
    entryCount: input.entries.length,
    entries: Object.freeze(
      input.entries.map((entry) =>
        Object.freeze({
          sourcePath: entry.sourcePath,
          packagePath: entry.packagePath,
        }),
      ),
    ),
    volumes: Object.freeze([...volumes]),
    indexPath,
    reassembly: Object.freeze({
      strategy: "zip.js SplitDataReader" as const,
      orderedVolumePaths: Object.freeze(
        volumes
          .slice()
          .sort((a, b) => a.partNumber - b.partNumber)
          .map((volume) => volume.path),
      ),
      instruction:
        "Verify every listed part by size and SHA-256, preserve ascending part order, then open the ordered parts through zip.js SplitDataReader/ZipReader. Parts are derived output and are not archive authority.",
    }),
    ...(failure === undefined
      ? {}
      : {
          failure: Object.freeze({
            code: failure.code,
            message: failure.message,
          }),
        }),
  });
}

async function preflightOutputPaths(
  filesystem: ArchiveFileSystem,
  input: BuildArchivePackageInput,
): Promise<void> {
  const complete = completeManifestPath(input.packageId);
  const partial = partialManifestPath(input.packageId);
  if (
    (await filesystem.fileExists(complete)) ||
    (await filesystem.fileExists(partial))
  ) {
    throw new ArchivePackageError(
      "OUTPUT_EXISTS",
      "package manifest already exists; package IDs are non-overwriting",
    );
  }
  for (const entry of input.entries) {
    if (!(await filesystem.fileExists(entry.sourcePath))) {
      throw new ArchivePackageError(
        "SOURCE_MISSING",
        "package source does not exist: " + entry.sourcePath,
      );
    }
  }
}

export async function buildArchivePackage(
  filesystem: ArchiveFileSystem,
  input: BuildArchivePackageInput,
): Promise<BuildArchivePackageResult> {
  if (input.enabled !== true) {
    return Object.freeze({
      state: "DISABLED" as const,
      canonicalArchiveAuthority: false as const,
    });
  }

  const maxVolumeBytes = assertBuildInput(input);
  await preflightOutputPaths(filesystem, input);
  await filesystem.ensureDirectory(
    packageDirectory(input.packageId),
  );

  const sinks: VolumeSink[] = [];

  async function* volumeWriters(): AsyncGenerator<
    WritableWriter,
    boolean,
    unknown
  > {
    for (
      let partNumber = 1;
      partNumber <= MAX_PACKAGE_VOLUMES;
      partNumber += 1
    ) {
      const path = volumePath(
        input.packageId,
        partNumber,
      );
      if (await filesystem.fileExists(path)) {
        throw new ArchivePackageError(
          "OUTPUT_EXISTS",
          "package volume already exists: " + path,
        );
      }
      const writable =
        await filesystem.createWritableStream(path);
      sinks.push(
        Object.freeze({
          partNumber,
          path,
        }),
      );
      yield {
        writable,
        size: 0,
        maxSize: maxVolumeBytes,
      };
    }
    throw new ArchivePackageError(
      "TOO_MANY_VOLUMES",
      "package exceeded maximum supported volume count",
    );
  }

  const splitWriter = new SplitDataWriter(
    volumeWriters(),
    maxVolumeBytes,
  );
  const zipWriter = new ZipWriter(splitWriter, {
    useWebWorkers: false,
    level: 0,
  });

  try {
    for (const entry of input.entries) {
      await zipWriter.add(
        entry.packagePath,
        archiveFileReadableStream(
          filesystem,
          entry.sourcePath,
        ),
      );
    }
    await zipWriter.close();

    const volumes = await collectVolumeEvidence(
      filesystem,
      sinks,
    );
    if (volumes.length === 0) {
      throw new ArchivePackageError(
        "PACKAGE_FAILED",
        "zip writer produced no package volumes",
      );
    }

    const manifest = makeManifest(
      input,
      "COMPLETE",
      maxVolumeBytes,
      volumes,
    );
    await writeJsonSafely(
      filesystem,
      completeManifestPath(input.packageId),
      manifest,
    );

    return Object.freeze({
      state: "COMPLETE" as const,
      manifest,
    });
  } catch (error) {
    let volumes: ArchivePackageVolume[] = [];
    try {
      volumes = await collectVolumeEvidence(
        filesystem,
        sinks,
      );
    } catch {
      // Failure evidence remains best-effort and never alters canonical state.
    }
    const message =
      error instanceof Error
        ? error.name + ": " + error.message
        : "unknown package-generation failure";
    const partial = makeManifest(
      input,
      "PARTIAL",
      maxVolumeBytes,
      volumes,
      {
        code:
          error instanceof ArchivePackageError
            ? error.code
            : "PACKAGE_FAILED",
        message,
      },
    );
    try {
      if (
        !(await filesystem.fileExists(
          partialManifestPath(input.packageId),
        ))
      ) {
        await writeJsonSafely(
          filesystem,
          partialManifestPath(input.packageId),
          partial,
        );
      }
    } catch {
      // Preserve original packaging error and any already-written volume evidence.
    }
    if (error instanceof ArchivePackageError) {
      throw new ArchivePackageError(
        error.code,
        error.message,
        partial,
      );
    }
    throw new ArchivePackageError(
      "PACKAGE_FAILED",
      message,
      partial,
    );
  }
}

export async function verifyArchivePackage(
  filesystem: ArchiveFileSystem,
  manifest: ArchivePackageManifest,
): Promise<ArchivePackageVerification> {
  if (manifest.state !== "COMPLETE") {
    throw new ArchivePackageError(
      "MANIFEST_NOT_COMPLETE",
      "only COMPLETE package manifests can be verified",
    );
  }
  if (manifest.volumes.length === 0) {
    throw new ArchivePackageError(
      "VOLUME_SET_CONFLICT",
      "complete package must contain at least one volume",
    );
  }
  try {
    assertPackageId(manifest.packageId);
  } catch (error) {
    throw new ArchivePackageError(
      "VOLUME_SET_CONFLICT",
      "complete package has an invalid packageId: " +
        String(error),
    );
  }
  if (
    manifest.indexPath !==
      completeManifestPath(
        manifest.packageId,
      ) ||
    manifest.reassembly.strategy !==
      "zip.js SplitDataReader"
  ) {
    throw new ArchivePackageError(
      "VOLUME_SET_CONFLICT",
      "package manifest paths or reassembly strategy are not bound to the packageId",
    );
  }

  const ordered = manifest.volumes
    .slice()
    .sort((a, b) => a.partNumber - b.partNumber);
  const seenPaths = new Set<string>();
  let totalBytes = 0;

  for (let index = 0; index < ordered.length; index += 1) {
    const volume = ordered[index];
    if (volume === undefined) {
      throw new ArchivePackageError(
        "VOLUME_SET_CONFLICT",
        "volume ordering contains a gap",
      );
    }
    const expectedPart = index + 1;
    if (
      volume.partNumber !== expectedPart ||
      volume.path !==
        volumePath(
          manifest.packageId,
          expectedPart,
        ) ||
      seenPaths.has(volume.path)
    ) {
      throw new ArchivePackageError(
        "VOLUME_SET_CONFLICT",
        "volume parts must be unique and contiguous from part 1",
      );
    }
    seenPaths.add(volume.path);

    if (!(await filesystem.fileExists(volume.path))) {
      throw new ArchivePackageError(
        "VOLUME_MISSING",
        "package volume is missing: " + volume.path,
      );
    }
    const actual = await sha256ArchiveFile(
      filesystem,
      volume.path,
    );
    if (actual.byteSize !== volume.byteSize) {
      throw new ArchivePackageError(
        "VOLUME_SIZE_MISMATCH",
        "package volume size mismatch: " + volume.path,
      );
    }
    if (actual.sha256 !== volume.sha256) {
      throw new ArchivePackageError(
        "VOLUME_HASH_MISMATCH",
        "package volume hash mismatch: " + volume.path,
      );
    }
    if (volume.byteSize > manifest.maxVolumeBytes) {
      throw new ArchivePackageError(
        "VOLUME_SET_CONFLICT",
        "package volume exceeds declared maximum size",
      );
    }
    totalBytes += volume.byteSize;
    if (!Number.isSafeInteger(totalBytes)) {
      throw new ArchivePackageError(
        "VOLUME_SET_CONFLICT",
        "package total byte size exceeds safe integer range",
      );
    }
  }

  const manifestPaths =
    manifest.reassembly.orderedVolumePaths;
  if (
    manifestPaths.length !== ordered.length ||
    manifestPaths.some(
      (path, index) => path !== ordered[index]?.path,
    )
  ) {
    throw new ArchivePackageError(
      "VOLUME_SET_CONFLICT",
      "reassembly order does not match volume metadata",
    );
  }

  await verifyPackageZipEntries(
    filesystem,
    manifest,
    ordered,
  );

  return Object.freeze({
    complete: true as const,
    partCount: ordered.length,
    totalBytes,
    orderedVolumePaths: Object.freeze(
      ordered.map((volume) => volume.path),
    ),
  });
}
