import type {
  ConversationTransactionPreparation,
  ConversationTransactionManifest,
  ConversationTransactionPreparationGuard,
  ConversationTransactionPromotionGuard,
  PromotionBaseObservation,
} from "./conversation-transaction.js";
import type {
  ArchiveFileSystem,
} from "../filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  promoteStagedReplacement,
  recoverSafeReplace,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";

export const ARCHIVE_MUTATION_LEASE_DIRECTORY =
  "Archive System/locks" as const;
export const ARCHIVE_MUTATION_LEASE_PATH =
  "Archive System/locks/archive-write.lock.json" as const;
export const ARCHIVE_MUTATION_COORDINATOR_VERSION =
  "t052-1" as const;
export const DEFAULT_MUTATION_LEASE_DURATION_MS =
  120_000 as const;
export const DEFAULT_MUTATION_LEASE_RENEW_INTERVAL_MS =
  30_000 as const;

export interface AcceptedBaseSnapshot {
  readonly baseRevision: number | null;
  readonly baseRawSha256: string | null;
  readonly baseIndexSha256: string | null;
}

export type ArchiveMutationOwnerKind =
  | "browser"
  | "external-harness";

export interface ArchiveMutationLease {
  readonly schemaVersion: 1;
  readonly coordinatorVersion:
    typeof ARCHIVE_MUTATION_COORDINATOR_VERSION;
  readonly archiveUuid: string;
  readonly leaseId: string;
  readonly nonce: string;
  readonly ownerKind: ArchiveMutationOwnerKind;
  readonly ownerId: string;
  readonly runOrCommitId: string;
  readonly state: "ACTIVE" | "RELEASED";
  readonly acquiredAt: string;
  readonly renewedAt: string;
  readonly expiresAt: string;
  readonly releasedAt: string | null;
  readonly staleTakeoverAt: string | null;
  readonly previousLeaseId: string | null;
  readonly previousOwnerId: string | null;
  readonly expectedBase: AcceptedBaseSnapshot;
}

export interface ArchiveExclusiveLockPort {
  runExclusive<T>(
    name: string,
    action: () => Promise<T>,
  ): Promise<T>;
}

export interface ArchiveMutationLeaseContext {
  readonly lease: ArchiveMutationLease;
  readonly guard:
    ConversationTransactionPreparationGuard &
    ConversationTransactionPromotionGuard;
  renew(): Promise<ArchiveMutationLease>;
  assertHeld(): Promise<void>;
}

export interface ArchiveMutationCoordinator {
  readonly version:
    typeof ARCHIVE_MUTATION_COORDINATOR_VERSION;
  readonly archiveUuid: string;
  readonly ownerId: string;
  runExclusive<T>(
    expectedBase: AcceptedBaseSnapshot,
    action: (
      context: ArchiveMutationLeaseContext,
    ) => Promise<T>,
  ): Promise<T>;
}

export interface ArchiveMutationCoordinatorOptions {
  readonly filesystem: ArchiveFileSystem;
  readonly archiveUuid: string;
  readonly ownerKind: ArchiveMutationOwnerKind;
  readonly ownerId: string;
  readonly runOrCommitId: string;
  readonly lockPort: ArchiveExclusiveLockPort;
  readonly observeAcceptedBase:
    () => Promise<AcceptedBaseSnapshot>;
  readonly now: () => string;
  readonly leaseDurationMs?: number;
  readonly renewIntervalMs?: number;
  readonly leaseIdFactory?: () => string;
  readonly nonceFactory?: () => string;
}

export class ArchiveMutationCoordinationError extends Error {
  readonly code:
    | "INVALID_ARCHIVE_UUID"
    | "INVALID_OWNER_ID"
    | "INVALID_OWNER_KIND"
    | "INVALID_RUN_OR_COMMIT_ID"
    | "INVALID_NONCE"
    | "INVALID_TIMESTAMP"
    | "INVALID_LEASE_DURATION"
    | "STALE_BASE"
    | "LEASE_HELD"
    | "LEASE_LOST"
    | "LEASE_CHANGED"
    | "LEASE_EXPIRED"
    | "CORRUPT_LEASE"
    | "LOCKS_UNAVAILABLE";

  constructor(
    code: ArchiveMutationCoordinationError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ArchiveMutationCoordinationError";
    this.code = code;
  }
}

function assertId(
  value: string,
  code:
    | "INVALID_ARCHIVE_UUID"
    | "INVALID_OWNER_ID"
    | "INVALID_RUN_OR_COMMIT_ID"
    | "INVALID_NONCE",
  label: string,
): string {
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > 256 ||
    /[\u0000-\u001f]/.test(trimmed)
  ) {
    throw new ArchiveMutationCoordinationError(
      code,
      `${label} must be a non-empty bounded printable string`,
    );
  }
  return trimmed;
}


function assertOwnerKind(
  value: ArchiveMutationOwnerKind,
): ArchiveMutationOwnerKind {
  if (
    value !== "browser" &&
    value !== "external-harness"
  ) {
    throw new ArchiveMutationCoordinationError(
      "INVALID_OWNER_KIND",
      "ownerKind must be browser or external-harness",
    );
  }
  return value;
}

function defaultNonce(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(
    bytes,
    (value) => value.toString(16).padStart(2, "0"),
  ).join("");
}

function timestampMs(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new ArchiveMutationCoordinationError(
      "INVALID_TIMESTAMP",
      "lease clock must return a valid ISO-compatible timestamp",
    );
  }
  return parsed;
}

function normalizedDuration(
  value: number | undefined,
): number {
  const duration =
    value ?? DEFAULT_MUTATION_LEASE_DURATION_MS;
  if (
    !Number.isSafeInteger(duration) ||
    duration < 1_000 ||
    duration > 3_600_000
  ) {
    throw new ArchiveMutationCoordinationError(
      "INVALID_LEASE_DURATION",
      "lease duration must be an integer from 1 second through 1 hour",
    );
  }
  return duration;
}

function normalizedRenewInterval(
  value: number | undefined,
  leaseDurationMs: number,
): number {
  const interval =
    value ??
    DEFAULT_MUTATION_LEASE_RENEW_INTERVAL_MS;
  if (
    !Number.isSafeInteger(interval) ||
    interval < 1_000 ||
    interval >= leaseDurationMs
  ) {
    throw new ArchiveMutationCoordinationError(
      "INVALID_LEASE_DURATION",
      "renew interval must be an integer from 1 second to less than the lease duration",
    );
  }
  return interval;
}

function isoAfter(
  value: string,
  durationMs: number,
): string {
  return new Date(
    timestampMs(value) + durationMs,
  ).toISOString();
}

function basesEqual(
  left: AcceptedBaseSnapshot,
  right: AcceptedBaseSnapshot,
): boolean {
  return (
    left.baseRevision === right.baseRevision &&
    left.baseRawSha256 === right.baseRawSha256 &&
    left.baseIndexSha256 === right.baseIndexSha256
  );
}

async function readAllBytes(
  filesystem: ArchiveFileSystem,
  path: string,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of filesystem.readChunks(path)) {
    const copy = new Uint8Array(chunk);
    chunks.push(copy);
    length += copy.byteLength;
    if (length > 1_048_576) {
      throw new ArchiveMutationCoordinationError(
        "CORRUPT_LEASE",
        "archive mutation lease exceeds the 1 MiB safety bound",
      );
    }
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function parseBase(
  value: unknown,
): AcceptedBaseSnapshot {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new ArchiveMutationCoordinationError(
      "CORRUPT_LEASE",
      "lease expectedBase is malformed",
    );
  }
  const record = value as Record<string, unknown>;
  const revision = record.baseRevision;
  const raw = record.baseRawSha256;
  const index = record.baseIndexSha256;
  if (
    !(
      revision === null ||
      (typeof revision === "number" &&
        Number.isSafeInteger(revision) &&
        revision >= 0)
    ) ||
    !(raw === null || typeof raw === "string") ||
    !(index === null || typeof index === "string")
  ) {
    throw new ArchiveMutationCoordinationError(
      "CORRUPT_LEASE",
      "lease expectedBase fields are malformed",
    );
  }
  return Object.freeze({
    baseRevision: revision,
    baseRawSha256: raw,
    baseIndexSha256: index,
  });
}

function parseLease(
  value: unknown,
): ArchiveMutationLease {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new ArchiveMutationCoordinationError(
      "CORRUPT_LEASE",
      "archive mutation lease is not an object",
    );
  }
  const record = value as Record<string, unknown>;
  if (
    record.schemaVersion !== 1 ||
    record.coordinatorVersion !==
      ARCHIVE_MUTATION_COORDINATOR_VERSION ||
    typeof record.archiveUuid !== "string" ||
    typeof record.leaseId !== "string" ||
    typeof record.nonce !== "string" ||
    (record.ownerKind !== "browser" &&
      record.ownerKind !== "external-harness") ||
    typeof record.ownerId !== "string" ||
    typeof record.runOrCommitId !== "string" ||
    (record.state !== "ACTIVE" &&
      record.state !== "RELEASED") ||
    typeof record.acquiredAt !== "string" ||
    typeof record.renewedAt !== "string" ||
    typeof record.expiresAt !== "string" ||
    !(
      record.releasedAt === null ||
      typeof record.releasedAt === "string"
    ) ||
    !(
      record.staleTakeoverAt === undefined ||
      record.staleTakeoverAt === null ||
      typeof record.staleTakeoverAt === "string"
    ) ||
    !(
      record.previousLeaseId === undefined ||
      record.previousLeaseId === null ||
      typeof record.previousLeaseId === "string"
    ) ||
    !(
      record.previousOwnerId === undefined ||
      record.previousOwnerId === null ||
      typeof record.previousOwnerId === "string"
    )
  ) {
    throw new ArchiveMutationCoordinationError(
      "CORRUPT_LEASE",
      "archive mutation lease fields are malformed",
    );
  }

  timestampMs(record.acquiredAt);
  timestampMs(record.renewedAt);
  timestampMs(record.expiresAt);
  if (record.releasedAt !== null) {
    timestampMs(record.releasedAt);
  }
  if (
    typeof record.staleTakeoverAt === "string"
  ) {
    timestampMs(record.staleTakeoverAt);
  }

  return Object.freeze({
    schemaVersion: 1 as const,
    coordinatorVersion:
      ARCHIVE_MUTATION_COORDINATOR_VERSION,
    archiveUuid: record.archiveUuid,
    leaseId: record.leaseId,
    nonce: record.nonce,
    ownerKind: record.ownerKind,
    ownerId: record.ownerId,
    runOrCommitId: record.runOrCommitId,
    state: record.state,
    acquiredAt: record.acquiredAt,
    renewedAt: record.renewedAt,
    expiresAt: record.expiresAt,
    releasedAt: record.releasedAt,
    staleTakeoverAt:
      typeof record.staleTakeoverAt === "string"
        ? record.staleTakeoverAt
        : null,
    previousLeaseId:
      typeof record.previousLeaseId === "string"
        ? record.previousLeaseId
        : null,
    previousOwnerId:
      typeof record.previousOwnerId === "string"
        ? record.previousOwnerId
        : null,
    expectedBase: parseBase(record.expectedBase),
  });
}

function serializeLease(
  lease: ArchiveMutationLease,
): Uint8Array {
  const text =
    JSON.stringify({
      schemaVersion: lease.schemaVersion,
      coordinatorVersion:
        lease.coordinatorVersion,
      archiveUuid: lease.archiveUuid,
      leaseId: lease.leaseId,
      nonce: lease.nonce,
      ownerKind: lease.ownerKind,
      ownerId: lease.ownerId,
      runOrCommitId: lease.runOrCommitId,
      state: lease.state,
      acquiredAt: lease.acquiredAt,
      renewedAt: lease.renewedAt,
      expiresAt: lease.expiresAt,
      releasedAt: lease.releasedAt,
      staleTakeoverAt: lease.staleTakeoverAt,
      previousLeaseId: lease.previousLeaseId,
      previousOwnerId: lease.previousOwnerId,
      expectedBase: {
        baseRevision:
          lease.expectedBase.baseRevision,
        baseRawSha256:
          lease.expectedBase.baseRawSha256,
        baseIndexSha256:
          lease.expectedBase.baseIndexSha256,
      },
    }) + "\n";
  return new TextEncoder().encode(text);
}

async function readLeaseFile(
  filesystem: ArchiveFileSystem,
  path: string,
): Promise<ArchiveMutationLease | null> {
  if (!(await filesystem.fileExists(path))) {
    return null;
  }
  const bytes = await readAllBytes(
    filesystem,
    path,
  );
  try {
    return parseLease(
      JSON.parse(
        new TextDecoder("utf-8", {
          fatal: true,
        }).decode(bytes),
      ) as unknown,
    );
  } catch (error) {
    if (
      error instanceof
      ArchiveMutationCoordinationError
    ) {
      throw error;
    }
    throw new ArchiveMutationCoordinationError(
      "CORRUPT_LEASE",
      error instanceof Error
        ? `archive mutation lease is invalid JSON: ${error.message}`
        : "archive mutation lease is invalid JSON",
    );
  }
}

async function tryReadLeaseFile(
  filesystem: ArchiveFileSystem,
  path: string,
): Promise<ArchiveMutationLease | null> {
  try {
    return await readLeaseFile(
      filesystem,
      path,
    );
  } catch (error) {
    if (
      error instanceof
        ArchiveMutationCoordinationError &&
      error.code === "CORRUPT_LEASE"
    ) {
      return null;
    }
    throw error;
  }
}

async function reconcileLeasePersistence(
  filesystem: ArchiveFileSystem,
  options: {
    readonly cleanupValidTargetResidue: boolean;
  },
): Promise<void> {
  const paths = safeReplacePaths(
    ARCHIVE_MUTATION_LEASE_PATH,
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

  const [target, previous, staged] =
    await Promise.all([
      inspection.targetExists
        ? tryReadLeaseFile(
            filesystem,
            paths.targetPath,
          )
        : Promise.resolve(null),
      inspection.previousExists
        ? tryReadLeaseFile(
            filesystem,
            paths.previousPath,
          )
        : Promise.resolve(null),
      inspection.stagedExists
        ? tryReadLeaseFile(
            filesystem,
            paths.stagedPath,
          )
        : Promise.resolve(null),
    ]);

  if (target !== null) {
    if (
      options.cleanupValidTargetResidue
    ) {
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
    }
    return;
  }

  if (staged !== null) {
    await recoverSafeReplace(
      filesystem,
      paths,
      "reapply-staged",
    );
    if (
      (await readLeaseFile(
        filesystem,
        paths.targetPath,
      )) === null
    ) {
      throw new ArchiveMutationCoordinationError(
        "CORRUPT_LEASE",
        "reapplied archive mutation lease disappeared during recovery",
      );
    }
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

  if (previous !== null) {
    await recoverSafeReplace(
      filesystem,
      paths,
      "restore-previous",
    );
    if (
      (await readLeaseFile(
        filesystem,
        paths.targetPath,
      )) === null
    ) {
      throw new ArchiveMutationCoordinationError(
        "CORRUPT_LEASE",
        "restored archive mutation lease disappeared during recovery",
      );
    }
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

  if (
    !inspection.targetExists &&
    !inspection.previousExists
  ) {
    if (inspection.stagedExists) {
      await filesystem.removeFile(
        paths.stagedPath,
      );
    }
    return;
  }

  throw new ArchiveMutationCoordinationError(
    "CORRUPT_LEASE",
    "archive mutation lease recovery evidence contains no valid control record",
  );
}

async function readLease(
  filesystem: ArchiveFileSystem,
): Promise<ArchiveMutationLease | null> {
  await reconcileLeasePersistence(
    filesystem,
    {
      cleanupValidTargetResidue: false,
    },
  );
  return readLeaseFile(
    filesystem,
    ARCHIVE_MUTATION_LEASE_PATH,
  );
}

async function persistLease(
  filesystem: ArchiveFileSystem,
  lease: ArchiveMutationLease,
): Promise<void> {
  await filesystem.ensureDirectory(
    ARCHIVE_MUTATION_LEASE_DIRECTORY,
  );
  await reconcileLeasePersistence(
    filesystem,
    {
      cleanupValidTargetResidue: true,
    },
  );
  const paths = safeReplacePaths(
    ARCHIVE_MUTATION_LEASE_PATH,
  );
  await stageReplacement(
    filesystem,
    paths,
    [serializeLease(lease)],
  );
  await promoteStagedReplacement(
    filesystem,
    paths,
  );
  const readback = await readLeaseFile(
    filesystem,
    paths.targetPath,
  );
  if (
    readback === null ||
    !leasesMatch(lease, readback)
  ) {
    throw new ArchiveMutationCoordinationError(
      "CORRUPT_LEASE",
      "archive mutation lease safe replacement did not read back exactly",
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

function leasesMatch(
  left: ArchiveMutationLease,
  right: ArchiveMutationLease,
): boolean {
  return (
    left.archiveUuid === right.archiveUuid &&
    left.leaseId === right.leaseId &&
    left.nonce === right.nonce &&
    left.ownerKind === right.ownerKind &&
    left.ownerId === right.ownerId &&
    left.runOrCommitId === right.runOrCommitId &&
    left.state === right.state &&
    left.acquiredAt === right.acquiredAt &&
    left.renewedAt === right.renewedAt &&
    left.expiresAt === right.expiresAt &&
    left.releasedAt === right.releasedAt &&
    left.staleTakeoverAt ===
      right.staleTakeoverAt &&
    left.previousLeaseId ===
      right.previousLeaseId &&
    left.previousOwnerId ===
      right.previousOwnerId &&
    basesEqual(
      left.expectedBase,
      right.expectedBase,
    )
  );
}

function releasedLease(
  lease: ArchiveMutationLease,
  now: string,
): ArchiveMutationLease {
  return Object.freeze({
    ...lease,
    state: "RELEASED" as const,
    renewedAt: now,
    expiresAt: now,
    releasedAt: now,
  });
}

export function createArchiveMutationCoordinator(
  options: ArchiveMutationCoordinatorOptions,
): ArchiveMutationCoordinator {
  const archiveUuid = assertId(
    options.archiveUuid,
    "INVALID_ARCHIVE_UUID",
    "archiveUuid",
  );
  const ownerKind = assertOwnerKind(
    options.ownerKind,
  );
  const ownerId = assertId(
    options.ownerId,
    "INVALID_OWNER_ID",
    "ownerId",
  );
  const runOrCommitId = assertId(
    options.runOrCommitId,
    "INVALID_RUN_OR_COMMIT_ID",
    "runOrCommitId",
  );
  const durationMs = normalizedDuration(
    options.leaseDurationMs,
  );
  const renewIntervalMs = normalizedRenewInterval(
    options.renewIntervalMs,
    durationMs,
  );
  let sequence = 0;

  const nextNonce = (): string =>
    assertId(
      options.nonceFactory?.() ?? defaultNonce(),
      "INVALID_NONCE",
      "nonce",
    );

  const nextLeaseId = (nonce: string): string => {
    if (options.leaseIdFactory !== undefined) {
      return assertId(
        options.leaseIdFactory(),
        "INVALID_OWNER_ID",
        "leaseId",
      );
    }
    sequence += 1;
    return `${ownerKind}:${ownerId}:${runOrCommitId}:${String(sequence)}:${nonce}`;
  };

  return Object.freeze({
    version: ARCHIVE_MUTATION_COORDINATOR_VERSION,
    archiveUuid,
    ownerId,

    async runExclusive<T>(
      expectedBase: AcceptedBaseSnapshot,
      action: (
        context: ArchiveMutationLeaseContext,
      ) => Promise<T>,
    ): Promise<T> {
      const lockName =
        `chatgpt-backup-manager:${archiveUuid}`;

      return options.lockPort.runExclusive(
        lockName,
        async () => {
          const observedAtEntry =
            await options.observeAcceptedBase();
          if (
            !basesEqual(
              observedAtEntry,
              expectedBase,
            )
          ) {
            throw new ArchiveMutationCoordinationError(
              "STALE_BASE",
              "accepted revision/Raw/Index base changed before mutation lease acquisition",
            );
          }

          const acquiredAt = options.now();
          const acquiredMs =
            timestampMs(acquiredAt);
          let prior = await readLease(
            options.filesystem,
          );
          let staleTakeoverAt: string | null = null;
          let previousLeaseId: string | null = null;
          let previousOwnerId: string | null = null;

          if (
            prior !== null &&
            prior.archiveUuid === archiveUuid &&
            prior.state === "ACTIVE"
          ) {
            if (
              timestampMs(prior.expiresAt) >
              acquiredMs
            ) {
              throw new ArchiveMutationCoordinationError(
                "LEASE_HELD",
                `archive mutation lease is held by ${prior.ownerKind}:${prior.ownerId} for ${prior.runOrCommitId} until ${prior.expiresAt}`,
              );
            }

            if (
              timestampMs(prior.expiresAt) <=
              acquiredMs
            ) {
              const reread = await readLease(
                options.filesystem,
              );
              if (
                reread === null ||
                !leasesMatch(prior, reread)
              ) {
                throw new ArchiveMutationCoordinationError(
                  "LEASE_CHANGED",
                  "expired archive mutation lease changed during mandatory stale-takeover reread",
                );
              }
              if (
                timestampMs(reread.expiresAt) >
                acquiredMs
              ) {
                throw new ArchiveMutationCoordinationError(
                  "LEASE_HELD",
                  "archive mutation lease was renewed during stale-takeover reread",
                );
              }
              prior = reread;
              staleTakeoverAt = acquiredAt;
              previousLeaseId = reread.leaseId;
              previousOwnerId = reread.ownerId;
            }
          }

          const nonce = nextNonce();
          let lease: ArchiveMutationLease =
            Object.freeze({
              schemaVersion: 1 as const,
              coordinatorVersion:
                ARCHIVE_MUTATION_COORDINATOR_VERSION,
              archiveUuid,
              leaseId: nextLeaseId(nonce),
              nonce,
              ownerKind,
              ownerId,
              runOrCommitId,
              state: "ACTIVE" as const,
              acquiredAt,
              renewedAt: acquiredAt,
              expiresAt: isoAfter(
                acquiredAt,
                durationMs,
              ),
              releasedAt: null,
              staleTakeoverAt,
              previousLeaseId,
              previousOwnerId,
              expectedBase:
                Object.freeze({
                  ...expectedBase,
                }),
            });
          await persistLease(
            options.filesystem,
            lease,
          );
          const acquiredReadback = await readLease(
            options.filesystem,
          );
          if (
            acquiredReadback === null ||
            !leasesMatch(lease, acquiredReadback)
          ) {
            throw new ArchiveMutationCoordinationError(
              "LEASE_LOST",
              "archive-visible mutation lease ownership was lost during acquisition readback",
            );
          }

          const observedAfterLease =
            await options.observeAcceptedBase();
          if (
            !basesEqual(
              observedAfterLease,
              expectedBase,
            )
          ) {
            const releasedAt = options.now();
            timestampMs(releasedAt);
            lease = releasedLease(
              lease,
              releasedAt,
            );
            await persistLease(
              options.filesystem,
              lease,
            );
            throw new ArchiveMutationCoordinationError(
              "STALE_BASE",
              "accepted revision/Raw/Index base changed after mutation lease acquisition",
            );
          }

          const assertHeld =
            async (): Promise<void> => {
              const current = await readLease(
                options.filesystem,
              );
              if (
                current === null ||
                current.archiveUuid !==
                  archiveUuid ||
                current.state !== "ACTIVE" ||
                current.ownerKind !== ownerKind ||
                current.ownerId !== ownerId ||
                current.runOrCommitId !== runOrCommitId ||
                current.nonce !== lease.nonce ||
                current.leaseId !== lease.leaseId
              ) {
                throw new ArchiveMutationCoordinationError(
                  "LEASE_LOST",
                  "archive-visible mutation lease is no longer owned by this writer",
                );
              }
              if (
                timestampMs(current.expiresAt) <=
                timestampMs(options.now())
              ) {
                throw new ArchiveMutationCoordinationError(
                  "LEASE_EXPIRED",
                  "archive-visible mutation lease expired before mutation completed",
                );
              }
            };

          let renewalTail: Promise<void> =
            Promise.resolve();

          const renew =
            async (): Promise<ArchiveMutationLease> => {
              let renewedLease:
                ArchiveMutationLease | null = null;
              const operation = renewalTail.then(
                async () => {
                  await assertHeld();
                  const renewedAt = options.now();
                  timestampMs(renewedAt);
                  lease = Object.freeze({
                    ...lease,
                    renewedAt,
                    expiresAt: isoAfter(
                      renewedAt,
                      durationMs,
                    ),
                  });
                  await persistLease(
                    options.filesystem,
                    lease,
                  );
                  await assertHeld();
                  renewedLease = lease;
                },
              );
              renewalTail = operation.then(
                () => undefined,
                () => undefined,
              );
              await operation;
              if (renewedLease === null) {
                throw new ArchiveMutationCoordinationError(
                  "LEASE_LOST",
                  "archive mutation lease renewal completed without a lease result",
                );
              }
              return renewedLease;
            };

          const observe =
            async (
              _input:
                | ConversationTransactionPreparation
                | ConversationTransactionManifest,
            ): Promise<PromotionBaseObservation> => {
              await renew();
              const current =
                await options.observeAcceptedBase();
              return Object.freeze({
                writerCoordinationValidated: true,
                baseRevision:
                  current.baseRevision,
                baseRawSha256:
                  current.baseRawSha256,
                baseIndexSha256:
                  current.baseIndexSha256,
              });
            };

          const guard =
            Object.freeze({
              observeAcceptedBase: observe,
              assertWriterLeaseHeld:
                async (): Promise<void> => {
                  await assertHeld();
                },
            });

          const context:
            ArchiveMutationLeaseContext =
            Object.freeze({
              get lease() {
                return lease;
              },
              guard,
              renew,
              assertHeld,
            });

          let heartbeatError: unknown = null;
          let heartbeatTimer:
            ReturnType<typeof setTimeout> | null =
            null;
          let heartbeatStopped = false;
          let heartbeatInFlight:
            Promise<void> | null = null;

          const scheduleHeartbeat = (): void => {
            if (heartbeatStopped) {
              return;
            }
            heartbeatTimer = setTimeout(() => {
              const heartbeat = renew()
                .then(() => undefined)
                .catch((error: unknown) => {
                  heartbeatError = error;
                  heartbeatStopped = true;
                })
                .finally(() => {
                  if (heartbeatInFlight === heartbeat) {
                    heartbeatInFlight = null;
                  }
                  if (
                    heartbeatError === null &&
                    !heartbeatStopped
                  ) {
                    scheduleHeartbeat();
                  }
                });
              heartbeatInFlight = heartbeat;
            }, renewIntervalMs);
          };

          const stopHeartbeat =
            async (): Promise<void> => {
              heartbeatStopped = true;
              if (heartbeatTimer !== null) {
                clearTimeout(heartbeatTimer);
                heartbeatTimer = null;
              }
              const pending = heartbeatInFlight;
              if (pending !== null) {
                await pending;
              }
              await renewalTail;
            };

          let primaryFailure:
            unknown = undefined;
          let hasPrimaryFailure = false;
          try {
            scheduleHeartbeat();
            const result = await action(context);
            await stopHeartbeat();
            if (heartbeatError !== null) {
              throw heartbeatError;
            }
            await assertHeld();
            return result;
          } catch (error) {
            hasPrimaryFailure = true;
            primaryFailure = error;
            throw error;
          } finally {
            try {
              await stopHeartbeat();
              const current = await readLease(
                options.filesystem,
              );
              if (
                current !== null &&
                current.archiveUuid ===
                  archiveUuid &&
                current.state === "ACTIVE" &&
                current.ownerKind === ownerKind &&
                current.ownerId === ownerId &&
                current.runOrCommitId ===
                  runOrCommitId &&
                current.nonce === lease.nonce &&
                current.leaseId === lease.leaseId
              ) {
                const releasedAt =
                  options.now();
                timestampMs(releasedAt);
                lease = releasedLease(
                  lease,
                  releasedAt,
                );
                await persistLease(
                  options.filesystem,
                  lease,
                );
              }
            } catch (cleanupFailure) {
              if (!hasPrimaryFailure) {
                throw cleanupFailure;
              }
              if (
                (
                  typeof primaryFailure ===
                    "object" &&
                  primaryFailure !== null
                ) ||
                typeof primaryFailure ===
                  "function"
              ) {
                try {
                  Object.defineProperty(
                    primaryFailure,
                    "archiveMutationCleanupFailure",
                    {
                      value:
                        cleanupFailure,
                      configurable: true,
                      enumerable: false,
                      writable: false,
                    },
                  );
                } catch {
                  // Preserve the primary mutation failure even when
                  // the thrown value cannot accept secondary evidence.
                }
              }
            }
          }
        },
      );
    },
  });
}

export function createBrowserExclusiveLockPort(
  navigatorValue: Navigator,
): ArchiveExclusiveLockPort {
  const manager = navigatorValue.locks;
  if (manager === undefined) {
    throw new ArchiveMutationCoordinationError(
      "LOCKS_UNAVAILABLE",
      "Web Locks API is required for cross-tab/process archive mutation coordination",
    );
  }

  return Object.freeze({
    async runExclusive<T>(
      name: string,
      action: () => Promise<T>,
    ): Promise<T> {
      return manager.request(
        name,
        { mode: "exclusive" },
        async () => action(),
      );
    },
  });
}
