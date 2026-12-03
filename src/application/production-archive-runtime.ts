import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
  REQUIRED_ARCHIVE_SYSTEM_PATHS,
} from "../interop/archive-system/index.js";
import { ARCHIVE_CONTRACT_VERSION } from "../interop/archive-system/model.js";
import {
  createArchiveMutationCoordinator,
  createBrowserExclusiveLockPort,
  type AcceptedBaseSnapshot,
  type ArchiveMutationCoordinator,
} from "../archive/mutation-coordinator.js";
import {
  FileSystemAccessArchiveAdapter,
  qualifyWritableDirectory,
  selectArchiveDirectory,
  type ArchiveDirectoryHandleLike,
  type DirectoryPickerHostLike,
} from "../filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  promoteStagedReplacement,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";
import {
  readCanonicalArchiveIndexBytes,
  reconcileCanonicalArchiveIndexReplacement,
  selectCanonicalArchiveIndexOpenCandidate,
} from "../index/archive-index-file.js";
import {
  createBundledArchiveIndexWorker,
  type BundledArchiveIndexWorker,
} from "../index/bundled-worker.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../index/schema.js";
import {
  sha256Bytes,
} from "../shared/sha256.js";
import {
  validateArchivePathBudget,
  type ArchivePathBudget,
} from "../archive/path-planner.js";
import {
  archiveUuidFromRecoveryEvidence,
  collectProductionArchiveIndexRebuildSnapshot,
  preserveDamagedArchiveIndex,
} from "./production-index-recovery.js";

export const PRODUCTION_ARCHIVE_RUNTIME_VERSION =
  "production-runtime-1" as const;

export const PORTABLE_PRODUCTION_PATH_BUDGET:
  ArchivePathBudget = Object.freeze({
    archiveRootAbsoluteLength: 0,
    maxAbsolutePathLength: 220,
    maxSegmentLength: 96,
    collisionSuffixReserve: 20,
  });

export interface SelectedRootPathBudgetQualification {
  readonly qualified: boolean;
  readonly reason: string;
  readonly probeRelativePath: string;
  readonly probeRelativePathLength: number;
  readonly cleanupSucceeded: boolean;
}

function pathBudgetProbeRelativePath(
  budget: ArchivePathBudget,
  probeId: string,
): string {
  validateArchivePathBudget(budget);
  const rootPrefix =
    budget.archiveRootAbsoluteLength > 0
      ? 1
      : 0;
  const targetRelativeLength =
    budget.maxAbsolutePathLength -
    budget.archiveRootAbsoluteLength -
    rootPrefix;
  const normalizedId = probeId
    .replaceAll(/[^A-Za-z0-9._-]/g, "-")
    .slice(0, 24);
  const first =
    (".cbm-path-probe-" +
      (normalizedId || "runtime"))
      .slice(
        0,
        Math.min(
          budget.maxSegmentLength,
          Math.max(
            1,
            targetRelativeLength - 2,
          ),
        ),
      );
  if (
    targetRelativeLength <
    first.length + 2
  ) {
    throw new ProductionArchiveRuntimeError(
      "DIRECTORY_NOT_QUALIFIED",
      "configured path budget leaves no room for a reversible selected-root qualification probe",
    );
  }

  const segments = [first];
  let remaining =
    targetRelativeLength -
    first.length;
  while (
    remaining >
    budget.maxSegmentLength + 1
  ) {
    const length =
      Math.min(
        budget.maxSegmentLength,
        remaining - 2,
      );
    segments.push(
      "p".repeat(length),
    );
    remaining -=
      length + 1;
  }
  const leafLength =
    remaining - 1;
  if (
    leafLength <= 0 ||
    leafLength >
      budget.maxSegmentLength
  ) {
    throw new ProductionArchiveRuntimeError(
      "DIRECTORY_NOT_QUALIFIED",
      "configured path budget cannot produce a safe selected-root qualification leaf",
    );
  }
  segments.push(
    "x".repeat(leafLength),
  );
  return segments.join("/");
}

export async function qualifySelectedRootPathBudget(
  rootHandle: ArchiveDirectoryHandleLike,
  filesystem: FileSystemAccessArchiveAdapter,
  budget: ArchivePathBudget,
  probeId: string,
): Promise<SelectedRootPathBudgetQualification> {
  const relativePath =
    pathBudgetProbeRelativePath(
      budget,
      probeId,
    );
  const segments =
    relativePath.split("/");
  const probeRoot =
    segments[0]!;
  const parent =
    segments.slice(0, -1).join("/");
  let qualified = false;
  let cleanupSucceeded = false;
  let failure: unknown = null;
  try {
    if (parent.length > 0) {
      await filesystem.ensureDirectory(
        parent,
      );
    }
    await filesystem.writeChunks(
      relativePath,
      [new Uint8Array([0x43, 0x42, 0x4d])],
    );
    qualified =
      await filesystem.fileExists(
        relativePath,
      );
  } catch (error) {
    failure = error;
  } finally {
    try {
      await rootHandle.removeEntry(
        probeRoot,
        { recursive: true },
      );
      cleanupSucceeded = true;
    } catch {
      cleanupSucceeded = false;
    }
  }

  const reason =
    qualified && cleanupSucceeded
      ? "selected archive root sustained the configured maximum portable relative-path budget and probe cleanup"
      : qualified
        ? "selected archive root sustained the path budget, but qualification cleanup failed"
        : "selected archive root could not sustain the configured maximum portable relative-path budget" +
          (failure instanceof Error
            ? ": " + failure.message
            : "");

  return Object.freeze({
    qualified:
      qualified && cleanupSucceeded,
    reason,
    probeRelativePath:
      relativePath,
    probeRelativePathLength:
      relativePath.length,
    cleanupSucceeded,
  });
}

export class ProductionArchiveRuntimeError
  extends Error {
  readonly code:
    | "DIRECTORY_NOT_QUALIFIED"
    | "INDEX_INVALID"
    | "INDEX_MISSING"
    | "ARCHIVE_SYSTEM_INCOMPLETE"
    | "INDEX_REPLACEMENT_RECOVERY_REQUIRED"
    | "RUNTIME_QUARANTINED";

  constructor(
    code: ProductionArchiveRuntimeError["code"],
    message: string,
  ) {
    super(message);
    this.name =
      "ProductionArchiveRuntimeError";
    this.code = code;
  }
}

export interface ProductionArchiveRuntime {
  readonly version:
    typeof PRODUCTION_ARCHIVE_RUNTIME_VERSION;
  readonly filesystem:
    FileSystemAccessArchiveAdapter;
  readonly rootHandle:
    ArchiveDirectoryHandleLike;
  readonly worker:
    BundledArchiveIndexWorker;
  readonly archiveUuid: string;
  readonly ownerId: string;
  readonly pathBudget:
    ArchivePathBudget;
  currentIndexBytes(): Promise<Uint8Array>;
  currentIndexSha256(): Promise<string>;
  indexReplacementRecoveryRequired():
    Promise<boolean>;
  reconcileCanonicalIndexReplacement(
    runOrCommitId: string,
  ): Promise<void>;
  replaceCanonicalIndex(
    bytes: Uint8Array,
  ): Promise<void>;
  persistIndexMutation<T>(
    runOrCommitId: string,
    mutate: () => Promise<T>,
  ): Promise<T>;
  reloadWorkerFromCanonicalIndex():
    Promise<void>;
  createCoordinator(
    runOrCommitId: string,
    observeAcceptedBase:
      () => Promise<AcceptedBaseSnapshot>,
  ): ArchiveMutationCoordinator;
  close(): void;
}

export interface OpenProductionArchiveRuntimeInput {
  readonly filesystem?: FileSystemAccessArchiveAdapter;
  readonly rootHandle:
    ArchiveDirectoryHandleLike;
  readonly windowValue: Window;
  readonly navigatorValue: Navigator;
  readonly now: () => string;
  readonly idFactory?: () => string;
  readonly pathBudget?:
    ArchivePathBudget;
  readonly qualifyWritable?: boolean;
  /**
   * Permit filesystem-first reconstruction when the canonical index is
   * missing or corrupt. Ordinary opens remain fail-closed by default.
   */
  readonly allowFilesystemRecovery?: boolean;
}

function randomId(
  prefix: string,
  inputFactory?: () => string,
): string {
  const raw =
    inputFactory?.() ??
    crypto.randomUUID();
  const normalized = raw
    .replaceAll(
      /[^A-Za-z0-9._-]/g,
      "-",
    )
    .slice(0, 96);
  return `${prefix}-${normalized}`;
}

export async function ensureProductionRequiredRootDirectories(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<void> {
  for (const requiredPath of ARCHIVE_CONTRACT.requiredRootPaths) {
    if (!requiredPath.endsWith("/")) {
      continue;
    }
    const directory = requiredPath.slice(0, -1);
    if (directory.length > 0) {
      await filesystem.ensureDirectory(directory);
    }
  }
}

async function assertStableIndexReplaceState(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<void> {
  const inspection =
    await inspectSafeReplace(
      filesystem,
      safeReplacePaths(
        CANONICAL_ARCHIVE_INDEX_PATH,
      ),
    );
  if (
    inspection.state !== "empty" &&
    inspection.state !== "stable-target"
  ) {
    throw new ProductionArchiveRuntimeError(
      "INDEX_REPLACEMENT_RECOVERY_REQUIRED",
      `canonical Archive Index replacement residue is ${inspection.state}; Recovery must reconcile it before ordinary mutation`,
    );
  }
}

async function replaceCanonicalIndex(
  filesystem: FileSystemAccessArchiveAdapter,
  bytes: Uint8Array,
): Promise<void> {
  await assertStableIndexReplaceState(
    filesystem,
  );
  const paths = safeReplacePaths(
    CANONICAL_ARCHIVE_INDEX_PATH,
  );
  await filesystem.ensureDirectory("Index");
  await stageReplacement(
    filesystem,
    paths,
    [bytes],
  );
  await promoteStagedReplacement(
    filesystem,
    paths,
  );
  if (
    !(await filesystem.fileExists(
      CANONICAL_ARCHIVE_INDEX_PATH,
    ))
  ) {
    throw new ProductionArchiveRuntimeError(
      "INDEX_INVALID",
      "canonical Archive Index disappeared after promotion",
    );
  }
  const readback =
    await filesystem.readAllBytes(
      CANONICAL_ARCHIVE_INDEX_PATH,
      { maxBytes: 512 * 1024 * 1024 },
    );
  if (
    sha256Bytes(readback) !==
    sha256Bytes(bytes)
  ) {
    throw new ProductionArchiveRuntimeError(
      "INDEX_INVALID",
      "canonical Archive Index readback hash differs after promotion",
    );
  }
  await cleanupSafeReplaceEvidence(
    filesystem,
    paths,
    {
      removeStaged: true,
      removePrevious: true,
    },
  );
}

async function currentCanonicalIndexSha256OrNull(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<string | null> {
  const bytes =
    await readCanonicalArchiveIndexBytes(
      filesystem,
    );
  return bytes === undefined
    ? null
    : sha256Bytes(bytes);
}

async function writeArchiveSystemIfNew(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<void> {
  for (
    const artifact of
      buildArchiveSystemArtifacts()
  ) {
    if (
      await filesystem.fileExists(
        artifact.path,
      )
    ) {
      continue;
    }
    await filesystem.writeBytes(
      artifact.path,
      new TextEncoder().encode(
        artifact.content,
      ),
    );
  }
}

function contractVersionParts(value: unknown): readonly number[] | null {
  if (typeof value !== "string") {
    return null;
  }
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Archive System documents are generated by the product, not authored by the
 * user. An archive written by an older build of the same contract major
 * version gets the current documents on open, so a product update never
 * locks the owner out of an existing archive. A missing, unreadable, foreign
 * or newer contract is left untouched and the completeness check below fails
 * closed as before.
 */
async function upgradeArchiveSystemIfOlder(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<void> {
  const contractPath = "Archive System/archive-contract.json";
  if (!(await filesystem.fileExists(contractPath))) {
    return;
  }
  let existingVersion: unknown;
  try {
    const bytes = await filesystem.readAllBytes(contractPath, { maxBytes: 4 * 1024 * 1024 });
    existingVersion = (JSON.parse(new TextDecoder().decode(bytes)) as { contractVersion?: unknown }).contractVersion;
  } catch {
    return;
  }
  const existing = contractVersionParts(existingVersion);
  const current = contractVersionParts(ARCHIVE_CONTRACT_VERSION);
  if (existing === null || current === null || existing[0] !== current[0]) {
    return;
  }
  const older =
    existing[1]! < current[1]! || (existing[1] === current[1] && existing[2]! < current[2]!);
  if (!older) {
    return;
  }
  for (const artifact of buildArchiveSystemArtifacts()) {
    await filesystem.writeBytes(artifact.path, new TextEncoder().encode(artifact.content));
  }
  recordOperationalActivity({
    category: "filesystem",
    eventType: "archive.system-documents-upgraded",
    message: "Archive System documents were refreshed to the current contract version.",
    data: Object.freeze({
      fromContractVersion: String(existingVersion),
      toContractVersion: ARCHIVE_CONTRACT_VERSION,
    }),
  });
}

async function assertArchiveSystemComplete(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<void> {
  await upgradeArchiveSystemIfOlder(filesystem);
  const expectedArtifacts =
    new Map(
      buildArchiveSystemArtifacts().map(
        (artifact) => [
          artifact.path,
          new TextEncoder().encode(
            artifact.content,
          ),
        ] as const,
      ),
    );
  const missing: string[] = [];
  const invalid: string[] = [];

  for (
    const path of
      REQUIRED_ARCHIVE_SYSTEM_PATHS
  ) {
    if (!(await filesystem.fileExists(path))) {
      missing.push(path);
      continue;
    }

    const expected =
      expectedArtifacts.get(path);
    if (expected === undefined) {
      invalid.push(path);
      continue;
    }

    try {
      const actual =
        await filesystem.readAllBytes(
          path,
          {
            maxBytes:
              expected.byteLength + 1,
          },
        );
      if (
        actual.byteLength !==
          expected.byteLength ||
        sha256Bytes(actual) !==
          sha256Bytes(expected)
      ) {
        invalid.push(path);
      }
    } catch {
      invalid.push(path);
    }
  }

  if (
    missing.length > 0 ||
    invalid.length > 0
  ) {
    const details: string[] = [];
    if (missing.length > 0) {
      details.push(
        "missing: " +
          missing.join(", "),
      );
    }
    if (invalid.length > 0) {
      details.push(
        "content-invalid: " +
          invalid.join(", "),
      );
    }
    throw new ProductionArchiveRuntimeError(
      "ARCHIVE_SYSTEM_INCOMPLETE",
      "existing archive has missing or content-invalid required Archive System artifacts (" +
        details.join("; ") +
        ")",
    );
  }
}

export async function openProductionArchiveRuntime(
  input: OpenProductionArchiveRuntimeInput,
): Promise<ProductionArchiveRuntime> {
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "archive.runtime-open-started",
    message:
      "Production archive runtime open started.",
  });
  const filesystem =
    input.filesystem ?? new FileSystemAccessArchiveAdapter(
      input.rootHandle,
    );
  const pathBudget =
    input.pathBudget ??
    PORTABLE_PRODUCTION_PATH_BUDGET;
  validateArchivePathBudget(
    pathBudget,
  );
  if (input.qualifyWritable !== false) {
    const qualification =
      await qualifyWritableDirectory(
        filesystem,
        randomId(
          "probe",
          input.idFactory,
        ).slice(0, 64),
      );
    recordOperationalActivity({
      category: "filesystem",
      eventType:
        "archive.directory-qualified",
      severity:
        qualification.qualified
          ? "info"
          : "error",
      message:
        qualification.reason,
      data: Object.freeze({
        qualified:
          qualification.qualified,
        cleanupSucceeded:
          qualification.cleanupSucceeded,
      }),
    });
    if (!qualification.qualified) {
      throw new ProductionArchiveRuntimeError(
        "DIRECTORY_NOT_QUALIFIED",
        qualification.reason,
      );
    }

    const pathQualification =
      await qualifySelectedRootPathBudget(
        input.rootHandle,
        filesystem,
        pathBudget,
        randomId(
          "path",
          input.idFactory,
        ),
      );
    recordOperationalActivity({
      category: "filesystem",
      eventType:
        "archive.path-budget-qualified",
      severity:
        pathQualification.qualified
          ? "info"
          : "error",
      message:
        pathQualification.reason,
      data: Object.freeze({
        qualified:
          pathQualification.qualified,
        cleanupSucceeded:
          pathQualification.cleanupSucceeded,
        probeRelativePathLength:
          pathQualification
            .probeRelativePathLength,
        maxAbsolutePathLength:
          pathBudget.maxAbsolutePathLength,
        archiveRootAbsoluteLengthDeclared:
          pathBudget.archiveRootAbsoluteLength,
        selectedRootCapabilityProven:
          pathQualification.qualified,
      }),
    });
    if (!pathQualification.qualified) {
      throw new ProductionArchiveRuntimeError(
        "DIRECTORY_NOT_QUALIFIED",
        pathQualification.reason,
      );
    }
  }

  const worker =
    createBundledArchiveIndexWorker(
      input.windowValue,
    );
  const now = input.now;
  const ownerId = randomId(
    "browser",
    input.idFactory,
  );
  let archiveUuid!: string;

  const rebuildFromFilesystem = async (
    damagedIndexBytes: Uint8Array | undefined,
    fallbackArchiveUuid: string,
  ): Promise<void> => {
    if (input.allowFilesystemRecovery !== true) {
      throw new ProductionArchiveRuntimeError(
        damagedIndexBytes === undefined
          ? "INDEX_MISSING"
          : "INDEX_INVALID",
        damagedIndexBytes === undefined
          ? "selected archive root contains existing files but no valid canonical Archive Index; explicit Recovery is required before mutation"
          : "selected archive contains an invalid or uninitialized canonical Archive Index",
      );
    }
    await assertArchiveSystemComplete(
      filesystem,
    );
    const evidenceArchiveUuid =
      await archiveUuidFromRecoveryEvidence(
        filesystem,
      );
    archiveUuid =
      evidenceArchiveUuid ??
      fallbackArchiveUuid;
    const baseIndexSha256 =
      damagedIndexBytes === undefined
        ? null
        : sha256Bytes(damagedIndexBytes);
    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid,
        ownerKind: "browser",
        ownerId,
        runOrCommitId:
          randomId(
            "filesystem-recovery",
            input.idFactory,
          ),
        lockPort:
          createBrowserExclusiveLockPort(
            input.navigatorValue,
          ),
        observeAcceptedBase: async () => ({
          baseRevision: null,
          baseRawSha256: null,
          baseIndexSha256:
            await currentCanonicalIndexSha256OrNull(
              filesystem,
            ),
        }),
        now,
      });
    await coordinator.runExclusive(
      {
        baseRevision: null,
        baseRawSha256: null,
        baseIndexSha256,
      },
      async (context) => {
        await context.assertHeld();
        if (damagedIndexBytes !== undefined) {
          await preserveDamagedArchiveIndex(
            filesystem,
            damagedIndexBytes,
          );
        }
        await worker.client.initialize(
          archiveUuid,
          now(),
        );
        const recovery =
          await collectProductionArchiveIndexRebuildSnapshot({
            filesystem,
            archiveUuid,
            now: now(),
          });
        await worker.client.rebuild(
          recovery.snapshot,
        );
        await replaceCanonicalIndex(
          filesystem,
          await worker.client.exportDatabase(),
        );
        await context.assertHeld();
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "archive.index-rebuilt-from-filesystem",
          severity: "warn",
          message:
            "Filesystem-first Recovery reconstructed and published the canonical Archive Index.",
          data: Object.freeze({
            archiveUuid,
            recoveredConversationCount:
              recovery.recoveredConversationIds.length,
            skippedConversationRootCount:
              recovery.skippedConversationRoots.length,
          }),
        });
      },
    );
  };

  // Round 4 (AUD-005): bytes that SQLite cannot open at all (for example
  // SQLITE_NOTADB after header damage) are an invalid canonical index, not an
  // unexpected crash. They route to the same preserve-and-rebuild Recovery
  // prompt as a structurally invalid index and stay fail-closed until the
  // operator authorizes Recovery.
  const inspectIndexBytesFailClosed = async (
    bytes: Uint8Array,
  ): Promise<Awaited<
    ReturnType<typeof worker.client.inspect>
  > | null> => {
    try {
      return await worker.client.inspect(bytes);
    } catch (error) {
      recordOperationalActivity({
        category: "catalog",
        eventType:
          "archive.index-unreadable",
        severity: "error",
        message:
          "Canonical Archive Index bytes could not be opened by SQLite; treating the index as invalid (fail-closed, Recovery required).",
        data: Object.freeze({
          byteSize: bytes.byteLength,
          errorName:
            error instanceof Error
              ? error.name
              : "UnknownError",
          errorMessage:
            error instanceof Error
              ? error.message.slice(0, 200)
              : String(error).slice(0, 200),
        }),
      });
      return null;
    }
  };

  try {
    const initializeArchive = async () => {
        const openCandidate =
          await selectCanonicalArchiveIndexOpenCandidate(
            filesystem,
            async (bytes) => {
              const inspected =
                await inspectIndexBytesFailClosed(
                  bytes,
                );
              return (
                inspected !== null &&
                inspected.validation.valid &&
                inspected.state !== null
              );
            },
          );
    const existing =
      openCandidate.bytes;
        if (openCandidate.recoveryRequired) {
          recordOperationalActivity({
            category: "catalog",
            eventType:
              "archive.index-recovery-candidate-opened",
            severity: "warn",
            message:
              "Archive Index replacement residue was opened read-only from a verified recovery candidate; explicit Recovery is required before ordinary mutation.",
            data: Object.freeze({
              source:
                openCandidate.source,
            }),
          });
        }
        if (existing === undefined) {
      const rootEntries =
        await filesystem.listDirectory("");
      if (rootEntries.length > 0) {
        await rebuildFromFilesystem(
          undefined,
          randomId(
            "archive-recovered",
            input.idFactory,
          ),
        );
      } else {
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "archive.new-index-initialization",
          message:
            "No canonical Archive Index was present; initializing a new archive index.",
        });
        archiveUuid = randomId(
          "archive",
          input.idFactory,
        );
        await ensureProductionRequiredRootDirectories(
          filesystem,
        );
        await worker.client.initialize(
          archiveUuid,
          now(),
        );
        await writeArchiveSystemIfNew(
          filesystem,
        );
        await replaceCanonicalIndex(
          filesystem,
          await worker.client.exportDatabase(),
        );
      }
        } else {
      recordOperationalActivity({
        category: "catalog",
        eventType:
          "archive.existing-index-opened",
        message:
          "Existing canonical Archive Index found and is being inspected.",
        data: Object.freeze({
          byteSize:
            existing.byteLength,
        }),
      });
      const inspected =
        await inspectIndexBytesFailClosed(
          existing,
        );
      if (
        inspected === null ||
        !inspected.validation.valid ||
        inspected.state === null
      ) {
        await rebuildFromFilesystem(
          existing,
          randomId(
            "archive-recovered",
            input.idFactory,
          ),
        );
      } else {
        archiveUuid =
          inspected.state.archiveUuid;
        await assertArchiveSystemComplete(
          filesystem,
        );
        await ensureProductionRequiredRootDirectories(
          filesystem,
        );
        await worker.client.initialize(
          archiveUuid,
          now(),
          existing,
        );
      }
        }
    };
    if (input.navigatorValue.locks === undefined) {
      await initializeArchive();
    } else {
      const initializationLock =
        createBrowserExclusiveLockPort(
          input.navigatorValue,
        );
      await initializationLock.runExclusive(
        "chatgpt-backup-manager:archive-initialization:v1",
        initializeArchive,
      );
    }
  } catch (error) {
    worker.dispose();
    throw error;
  }

  let closed = false;
  let mutationQuarantine:
    Error | null = null;

  function assertMutationAvailable():
    void {
    if (mutationQuarantine === null) {
      return;
    }
    throw new ProductionArchiveRuntimeError(
      "RUNTIME_QUARANTINED",
      "production archive runtime is quarantined after worker recovery failed; close and freshly reopen the archive before any further mutation. Recovery failure: " +
        mutationQuarantine.message,
    );
  }

  function quarantineRuntime(
    recoveryFailure: unknown,
  ): void {
    mutationQuarantine =
      recoveryFailure instanceof Error
        ? recoveryFailure
        : new Error(
            String(recoveryFailure),
          );
    recordOperationalActivity({
      category: "error",
      eventType:
        "archive.runtime-quarantined",
      severity: "error",
      message:
        "Production archive runtime was quarantined because canonical worker recovery failed. A fresh archive reopen is required before further mutation.",
      data: Object.freeze({
        recoveryErrorName:
          mutationQuarantine.name,
        recoveryErrorMessage:
          mutationQuarantine.message,
      }),
    });
    try {
      worker.dispose();
    } catch {
      // Quarantine remains authoritative if worker disposal itself fails.
    }
  }

  const assertCanonicalArchiveUuid =
    async (): Promise<string> => {
      const bytes =
        await readCanonicalArchiveIndexBytes(
          filesystem,
        );
      if (bytes === undefined) {
        throw new ProductionArchiveRuntimeError(
          "INDEX_MISSING",
          "canonical Archive Index is missing",
        );
      }
      const inspected =
        await worker.client.inspect(bytes);
      if (
        !inspected.validation.valid ||
        inspected.state === null ||
        inspected.state.archiveUuid !== archiveUuid
      ) {
        throw new ProductionArchiveRuntimeError(
          "INDEX_INVALID",
          "canonical Archive Index archive UUID does not match this runtime",
        );
      }
      return sha256Bytes(bytes);
    };

  // Round 4: SHA-256 of the canonical index bytes this worker view was loaded
  // from or last published. Another tab/process publishing a newer index makes
  // this view stale; a mutation must never export a stale view over it.
  let workerBaseIndexSha256: string | null = null;

  const runtime:
    ProductionArchiveRuntime =
    Object.freeze({
      version:
        PRODUCTION_ARCHIVE_RUNTIME_VERSION,
      filesystem,
      rootHandle:
        input.rootHandle,
      worker,
      archiveUuid,
      ownerId,
      pathBudget,

      async currentIndexBytes():
        Promise<Uint8Array> {
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.index-read-started",
          message:
            "Reading the canonical Archive Index.",
        });
        const bytes =
          await readCanonicalArchiveIndexBytes(
            filesystem,
          );
        if (bytes === undefined) {
          throw new ProductionArchiveRuntimeError(
            "INDEX_MISSING",
            "canonical Archive Index is missing",
          );
        }
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.index-read-complete",
          message:
            "Canonical Archive Index read completed.",
          data: Object.freeze({
            byteSize:
              bytes.byteLength,
          }),
        });
        return bytes;
      },

      async currentIndexSha256():
        Promise<string> {
        return sha256Bytes(
          await runtime.currentIndexBytes(),
        );
      },

      async indexReplacementRecoveryRequired():
        Promise<boolean> {
        const inspection =
          await inspectSafeReplace(
            filesystem,
            safeReplacePaths(
              CANONICAL_ARCHIVE_INDEX_PATH,
            ),
          );
        return (
          inspection.state !== "empty" &&
          inspection.state !== "stable-target"
        );
      },

      async reconcileCanonicalIndexReplacement(
        runOrCommitId: string,
      ): Promise<void> {
        assertMutationAvailable();
        if (
          !(await runtime
            .indexReplacementRecoveryRequired())
        ) {
          return;
        }

        const expectedIndexSha256 =
          await currentCanonicalIndexSha256OrNull(
            filesystem,
          );
        const coordinator =
          runtime.createCoordinator(
            runOrCommitId,
            async () => ({
              baseRevision: null,
              baseRawSha256: null,
              baseIndexSha256:
                await currentCanonicalIndexSha256OrNull(
                  filesystem,
                ),
            }),
          );

        await coordinator.runExclusive(
          {
            baseRevision: null,
            baseRawSha256: null,
            baseIndexSha256:
              expectedIndexSha256,
          },
          async (context) => {
            await context.assertHeld();
            await reconcileCanonicalArchiveIndexReplacement(
              filesystem,
              async (bytes) => {
                const inspected =
                  await worker.client.inspect(
                    bytes,
                  );
                return (
                  inspected.validation.valid &&
                  inspected.state !== null &&
                  inspected.state.archiveUuid ===
                    archiveUuid
                );
              },
              async () => {
                await context.assertHeld();
              },
            );
            await context.assertHeld();
          },
        );
        await runtime
          .reloadWorkerFromCanonicalIndex();
      },

      async replaceCanonicalIndex(
        bytes: Uint8Array,
      ): Promise<void> {
        assertMutationAvailable();
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.index-replacement-started",
          message:
            "Canonical Archive Index safe replacement started.",
          data: Object.freeze({
            byteSize:
              bytes.byteLength,
          }),
        });
        await replaceCanonicalIndex(
          filesystem,
          bytes,
        );
        workerBaseIndexSha256 =
          sha256Bytes(bytes);
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.index-replacement-complete",
          message:
            "Canonical Archive Index safe replacement completed and readback verified.",
          data: Object.freeze({
            byteSize:
              bytes.byteLength,
            sha256:
              sha256Bytes(bytes),
          }),
        });
      },

      async persistIndexMutation<T>(
        runOrCommitId: string,
        mutate: () => Promise<T>,
      ): Promise<T> {
        assertMutationAvailable();
        const mutationStartedAt =
          Date.now();
        recordOperationalActivity({
          category: "catalog",
          eventType:
            "archive.index-mutation-started",
          message:
            "Canonical Archive Index mutation started under the writer coordinator.",
          data: Object.freeze({
            runOrCommitId,
          }),
        });
        const expectedIndexSha256 =
          await runtime
            .currentIndexSha256();
        await assertCanonicalArchiveUuid();
        const coordinator =
          runtime.createCoordinator(
            runOrCommitId,
            async () => ({
              baseRevision: null,
              baseRawSha256: null,
              baseIndexSha256:
                await runtime
                  .currentIndexSha256(),
            }),
          );
        try {
          const result =
            await coordinator
            .runExclusive(
              {
                baseRevision: null,
                baseRawSha256: null,
                baseIndexSha256:
                  expectedIndexSha256,
              },
              async (context) => {
                await context.assertHeld();
                await assertCanonicalArchiveUuid();
                const canonicalBeforeMutation =
                  await runtime.currentIndexSha256();
                if (
                  workerBaseIndexSha256 !== null &&
                  canonicalBeforeMutation !==
                    workerBaseIndexSha256
                ) {
                  // Another writer published since this view was loaded.
                  // Rebase on the canonical index under the held lease so its
                  // rows (runs, run_items, revisions) are never overwritten.
                  recordOperationalActivity({
                    category: "catalog",
                    eventType:
                      "archive.index-view-rebased",
                    severity: "warn",
                    message:
                      "Archive Index view was stale (another writer published); reloaded from the canonical index before mutating.",
                    data: Object.freeze({
                      runOrCommitId,
                    }),
                  });
                  await runtime
                    .reloadWorkerFromCanonicalIndex();
                }
                const result =
                  await mutate();
                const bytes =
                  await worker.client
                    .exportDatabase();
                await context.assertHeld();
                await replaceCanonicalIndex(
                  filesystem,
                  bytes,
                );
                workerBaseIndexSha256 =
                  sha256Bytes(bytes);
                await context.assertHeld();
                return result;
              },
            );
          recordOperationalActivity({
            category: "catalog",
            eventType:
              "archive.index-mutation-complete",
            message:
              "Canonical Archive Index mutation completed.",
            data: Object.freeze({
              runOrCommitId,
              durationMs:
                Math.max(
                  0,
                  Date.now() -
                    mutationStartedAt,
                ),
            }),
          });
          return result;
        } catch (error) {
          recordOperationalActivity({
            category: "error",
            eventType:
              "archive.index-mutation-failed",
            severity: "error",
            message:
              "Canonical Archive Index mutation failed; worker recovery will be attempted.",
            data: Object.freeze({
              runOrCommitId,
              durationMs:
                Math.max(
                  0,
                  Date.now() -
                    mutationStartedAt,
                ),
              errorName:
                error instanceof Error
                  ? error.name
                  : "UnknownError",
              errorMessage:
                error instanceof Error
                  ? error.message
                  : String(error),
            }),
          });
          try {
            await runtime
              .reloadWorkerFromCanonicalIndex();
          } catch {
            // reloadWorkerFromCanonicalIndex() quarantines the runtime on
            // recovery failure. Preserve the primary mutation failure here.
          }
          throw error;
        }
      },

      async reloadWorkerFromCanonicalIndex():
        Promise<void> {
        assertMutationAvailable();
        try {
          const bytes =
            await runtime.currentIndexBytes();
          const inspected =
            await worker.client.inspect(
              bytes,
            );
          if (
            !inspected.validation.valid ||
            inspected.state === null ||
            inspected.state.archiveUuid !==
              archiveUuid
          ) {
            throw new ProductionArchiveRuntimeError(
              "INDEX_INVALID",
              "canonical Archive Index cannot reinitialize the production worker",
            );
          }
          await worker.client.initialize(
            archiveUuid,
            now(),
            bytes,
          );
          workerBaseIndexSha256 =
            sha256Bytes(bytes);
        } catch (error) {
          quarantineRuntime(error);
          throw error;
        }
      },

      createCoordinator(
        runOrCommitId: string,
        observeAcceptedBase:
          () => Promise<AcceptedBaseSnapshot>,
      ): ArchiveMutationCoordinator {
        assertMutationAvailable();
        return createArchiveMutationCoordinator({
          filesystem,
          archiveUuid,
          ownerKind: "browser",
          ownerId,
          runOrCommitId,
          lockPort:
            createBrowserExclusiveLockPort(
              input.navigatorValue,
            ),
          observeAcceptedBase,
          now,
        });
      },

      close(): void {
        if (closed) {
          return;
        }
        closed = true;
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "archive.runtime-closed",
          message:
            "Production archive runtime closed.",
          data: Object.freeze({
            archiveUuid,
          }),
        });
        worker.dispose();
      },
    });

  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "archive.runtime-open-complete",
    message:
      "Production archive runtime opened successfully.",
    data: Object.freeze({
      archiveUuid,
      ownerId,
      runtimeVersion:
        PRODUCTION_ARCHIVE_RUNTIME_VERSION,
    }),
  });
  try {
    workerBaseIndexSha256 =
      await runtime.currentIndexSha256();
  } catch {
    workerBaseIndexSha256 = null;
  }
  return runtime;
}

export async function selectAndOpenProductionArchiveRuntime(
  input: Omit<
    OpenProductionArchiveRuntimeInput,
    "rootHandle"
  > & {
    readonly pickerHost:
      DirectoryPickerHostLike;
  },
): Promise<ProductionArchiveRuntime> {
  const rootHandle =
    await selectArchiveDirectory(
      input.pickerHost,
    );
  return openProductionArchiveRuntime({
    rootHandle,
    windowValue: input.windowValue,
    navigatorValue:
      input.navigatorValue,
    now: input.now,
    ...(input.idFactory === undefined
      ? {}
      : {
          idFactory: input.idFactory,
        }),
    ...(input.pathBudget === undefined
      ? {}
      : {
          pathBudget: input.pathBudget,
        }),
    ...(input.qualifyWritable === undefined
      ? {}
      : {
          qualifyWritable:
            input.qualifyWritable,
        }),
    ...(input.allowFilesystemRecovery === undefined
      ? {}
      : {
          allowFilesystemRecovery:
            input.allowFilesystemRecovery,
        }),
  });
}
