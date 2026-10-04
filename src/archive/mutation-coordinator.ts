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

export const ARCHIVE_MUTATION_LEASE_PATH =
  "_coordination/archive-mutation-lease.json" as const;
export const ARCHIVE_MUTATION_COORDINATOR_VERSION =
  "t052-1" as const;
export const DEFAULT_MUTATION_LEASE_DURATION_MS =
  120_000 as const;

export interface AcceptedBaseSnapshot {
  readonly baseRevision: number | null;
  readonly baseRawSha256: string | null;
  readonly baseIndexSha256: string | null;
}

export interface ArchiveMutationLease {
  readonly schemaVersion: 1;
  readonly coordinatorVersion:
    typeof ARCHIVE_MUTATION_COORDINATOR_VERSION;
  readonly archiveUuid: string;
  readonly leaseId: string;
  readonly ownerId: string;
  readonly state: "ACTIVE" | "RELEASED";
  readonly acquiredAt: string;
  readonly renewedAt: string;
  readonly expiresAt: string;
  readonly releasedAt: string | null;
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
  readonly ownerId: string;
  readonly lockPort: ArchiveExclusiveLockPort;
  readonly observeAcceptedBase:
    () => Promise<AcceptedBaseSnapshot>;
  readonly now: () => string;
  readonly leaseDurationMs?: number;
  readonly leaseIdFactory?: () => string;
}

export class ArchiveMutationCoordinationError extends Error {
  readonly code:
    | "INVALID_ARCHIVE_UUID"
    | "INVALID_OWNER_ID"
    | "INVALID_TIMESTAMP"
    | "INVALID_LEASE_DURATION"
    | "STALE_BASE"
    | "LEASE_HELD"
    | "LEASE_LOST"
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
    | "INVALID_OWNER_ID",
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
    typeof record.ownerId !== "string" ||
    (record.state !== "ACTIVE" &&
      record.state !== "RELEASED") ||
    typeof record.acquiredAt !== "string" ||
    typeof record.renewedAt !== "string" ||
    typeof record.expiresAt !== "string" ||
    !(
      record.releasedAt === null ||
      typeof record.releasedAt === "string"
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

  return Object.freeze({
    schemaVersion: 1 as const,
    coordinatorVersion:
      ARCHIVE_MUTATION_COORDINATOR_VERSION,
    archiveUuid: record.archiveUuid,
    leaseId: record.leaseId,
    ownerId: record.ownerId,
    state: record.state,
    acquiredAt: record.acquiredAt,
    renewedAt: record.renewedAt,
    expiresAt: record.expiresAt,
    releasedAt: record.releasedAt,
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
      ownerId: lease.ownerId,
      state: lease.state,
      acquiredAt: lease.acquiredAt,
      renewedAt: lease.renewedAt,
      expiresAt: lease.expiresAt,
      releasedAt: lease.releasedAt,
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

async function readLease(
  filesystem: ArchiveFileSystem,
): Promise<ArchiveMutationLease | null> {
  if (
    !(await filesystem.fileExists(
      ARCHIVE_MUTATION_LEASE_PATH,
    ))
  ) {
    return null;
  }
  const bytes = await readAllBytes(
    filesystem,
    ARCHIVE_MUTATION_LEASE_PATH,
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

async function persistLease(
  filesystem: ArchiveFileSystem,
  lease: ArchiveMutationLease,
): Promise<void> {
  await filesystem.ensureDirectory("_coordination");
  await filesystem.writeChunks(
    ARCHIVE_MUTATION_LEASE_PATH,
    [serializeLease(lease)],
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
  const ownerId = assertId(
    options.ownerId,
    "INVALID_OWNER_ID",
    "ownerId",
  );
  const durationMs = normalizedDuration(
    options.leaseDurationMs,
  );
  let sequence = 0;

  const nextLeaseId = (): string => {
    if (options.leaseIdFactory !== undefined) {
      return assertId(
        options.leaseIdFactory(),
        "INVALID_OWNER_ID",
        "leaseId",
      );
    }
    sequence += 1;
    return `${ownerId}:${String(sequence)}`;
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
          const prior = await readLease(
            options.filesystem,
          );
          if (
            prior !== null &&
            prior.archiveUuid === archiveUuid &&
            prior.state === "ACTIVE" &&
            timestampMs(prior.expiresAt) >
              acquiredMs &&
            prior.ownerId !== ownerId
          ) {
            throw new ArchiveMutationCoordinationError(
              "LEASE_HELD",
              `archive mutation lease is held by ${prior.ownerId} until ${prior.expiresAt}`,
            );
          }

          let lease: ArchiveMutationLease =
            Object.freeze({
              schemaVersion: 1 as const,
              coordinatorVersion:
                ARCHIVE_MUTATION_COORDINATOR_VERSION,
              archiveUuid,
              leaseId: nextLeaseId(),
              ownerId,
              state: "ACTIVE" as const,
              acquiredAt,
              renewedAt: acquiredAt,
              expiresAt: isoAfter(
                acquiredAt,
                durationMs,
              ),
              releasedAt: null,
              expectedBase:
                Object.freeze({
                  ...expectedBase,
                }),
            });
          await persistLease(
            options.filesystem,
            lease,
          );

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
                current.ownerId !== ownerId ||
                current.leaseId !== lease.leaseId
              ) {
                throw new ArchiveMutationCoordinationError(
                  "LEASE_LOST",
                  "archive-visible mutation lease is no longer owned by this writer",
                );
              }
            };

          const renew =
            async (): Promise<ArchiveMutationLease> => {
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
              return lease;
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

          try {
            const result = await action(context);
            await assertHeld();
            return result;
          } finally {
            const current = await readLease(
              options.filesystem,
            );
            if (
              current !== null &&
              current.archiveUuid ===
                archiveUuid &&
              current.state === "ACTIVE" &&
              current.ownerId === ownerId &&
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
