/**
 * Archive-wide single-active-run lease (round 4, REQ-INT-007).
 *
 * Per-write mutation leases (mutation-coordinator.ts) serialize individual
 * commits, but two tabs can still interleave whole runs: each tab holds its
 * own Archive Index worker copy, so run/run_item rows written by one tab are
 * dropped when the other tab republishes the index. A run, Recovery, or
 * derived-output generation therefore first takes this run-level lease:
 *
 *  - a Web Lock `chatgpt-backup-manager:run:<archiveUuid>` requested with
 *    ifAvailable, so a second tab/window is refused instead of interleaving;
 *    the browser releases it automatically when the holder tab dies;
 *  - a durable lease file in the archive (other browser profiles, external
 *    harness) with expiry, periodic renewal and stale takeover.
 */
import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";

export const ARCHIVE_RUN_LEASE_PATH =
  "Archive System/locks/archive-run.lock.json" as const;
export const ARCHIVE_RUN_LEASE_DIRECTORY = "Archive System/locks" as const;
export const DEFAULT_RUN_LEASE_DURATION_MS = 120_000;
export const DEFAULT_RUN_LEASE_RENEW_INTERVAL_MS = 30_000;

export interface ArchiveRunLeaseRecord {
  readonly schemaVersion: 1;
  readonly archiveUuid: string;
  readonly leaseId: string;
  readonly ownerId: string;
  readonly operation: string;
  readonly state: "ACTIVE" | "RELEASED";
  readonly acquiredAt: string;
  readonly renewedAt: string;
  readonly expiresAt: string;
  readonly releasedAt: string | null;
  readonly staleTakeoverOf: string | null;
  /**
   * Browser-profile identity of the holder. Web Locks are scoped to one
   * browser profile, so when this tab obtains the Web Lock and the durable
   * ACTIVE record names the same profile, its holder can no longer be alive
   * (for example the tab was reloaded or crashed mid-run) and the record is
   * taken over immediately instead of after expiry.
   */
  readonly profileId?: string | null;
}

export interface ArchiveRunLeaseLocks {
  request(
    name: string,
    options: { readonly mode: "exclusive"; readonly ifAvailable: true },
    callback: (lock: unknown) => Promise<unknown>,
  ): Promise<unknown>;
}

export type ArchiveRunLeaseFileSystem = Pick<
  ArchiveFileSystem,
  | "fileExists"
  | "readChunks"
  | "writeChunks"
  | "ensureDirectory"
  | "compareAndSwapBytes"
>;

export interface ArchiveRunLeaseHandle {
  readonly lease: ArchiveRunLeaseRecord;
  release(): Promise<void>;
}

export type ArchiveRunLeaseResult =
  | { readonly acquired: true; readonly handle: ArchiveRunLeaseHandle }
  | {
      readonly acquired: false;
      readonly reason:
        | "HELD_IN_BROWSER"
        | "HELD_DURABLE"
        | "LOCKS_UNAVAILABLE"
        | "DURABLE_CAS_UNAVAILABLE";
      readonly holder: ArchiveRunLeaseRecord | null;
      readonly message: string;
    };

export interface AcquireArchiveRunLeaseInput {
  readonly locks: ArchiveRunLeaseLocks | undefined;
  readonly filesystem: ArchiveRunLeaseFileSystem;
  readonly archiveUuid: string;
  readonly ownerId: string;
  readonly operation: string;
  readonly profileId?: string | null;
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly durationMs?: number;
  readonly renewIntervalMs?: number;
  readonly timers?: {
    set(callback: () => void, ms: number): unknown;
    clear(handle: unknown): void;
  };
}

export function archiveRunLockName(archiveUuid: string): string {
  return `chatgpt-backup-manager:run:${archiveUuid}`;
}

interface ArchiveRunLeaseSnapshot {
  readonly bytes: Uint8Array | null;
  readonly record: ArchiveRunLeaseRecord | null;
}

function parseLease(
  bytes: Uint8Array,
): ArchiveRunLeaseRecord | null {
  try {
    const parsed = JSON.parse(
      new TextDecoder().decode(bytes),
    ) as Partial<ArchiveRunLeaseRecord>;
    if (
      parsed.schemaVersion !== 1 ||
      typeof parsed.ownerId !== "string" ||
      typeof parsed.leaseId !== "string" ||
      typeof parsed.expiresAt !== "string" ||
      (parsed.state !== "ACTIVE" && parsed.state !== "RELEASED")
    ) {
      return null;
    }
    return parsed as ArchiveRunLeaseRecord;
  } catch {
    return null;
  }
}

async function readLeaseSnapshot(
  filesystem: ArchiveRunLeaseFileSystem,
): Promise<ArchiveRunLeaseSnapshot> {
  if (!(await filesystem.fileExists(ARCHIVE_RUN_LEASE_PATH))) {
    return Object.freeze({
      bytes: null,
      record: null,
    });
  }
  const parts: Uint8Array[] = [];
  for await (
    const chunk of filesystem.readChunks(ARCHIVE_RUN_LEASE_PATH)
  ) {
    parts.push(chunk);
  }
  const total = parts.reduce(
    (sum, part) => sum + part.byteLength,
    0,
  );
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return Object.freeze({
    bytes,
    record: parseLease(bytes),
  });
}

function leaseBytes(
  record: ArchiveRunLeaseRecord,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify(record, null, 2) + "\n",
  );
}

async function compareAndSwapLease(
  filesystem: ArchiveRunLeaseFileSystem,
  expected: ArchiveRunLeaseSnapshot,
  replacement: ArchiveRunLeaseRecord,
): Promise<boolean> {
  const compareAndSwapBytes =
    filesystem.compareAndSwapBytes;
  if (typeof compareAndSwapBytes !== "function") {
    return false;
  }
  await filesystem.ensureDirectory(
    ARCHIVE_RUN_LEASE_DIRECTORY,
  );
  return compareAndSwapBytes.call(
    filesystem,
    ARCHIVE_RUN_LEASE_PATH,
    expected.bytes,
    leaseBytes(replacement),
  );
}

export async function acquireArchiveRunLease(
  input: AcquireArchiveRunLeaseInput,
): Promise<ArchiveRunLeaseResult> {
  if (input.locks === undefined) {
    return {
      acquired: false,
      reason: "LOCKS_UNAVAILABLE",
      holder: null,
      message:
        "Web Locks are unavailable, so single-active-run coordination cannot be guaranteed. The run was not started.",
    };
  }
  if (
    typeof input.filesystem.compareAndSwapBytes !==
    "function"
  ) {
    return {
      acquired: false,
      reason: "DURABLE_CAS_UNAVAILABLE",
      holder: null,
      message:
        "The selected archive filesystem cannot provide an exclusive compare-and-swap lease write, so cross-context run ownership cannot be guaranteed. The run was not started.",
    };
  }
  const now = input.now ?? (() => Date.now());
  const durationMs = input.durationMs ?? DEFAULT_RUN_LEASE_DURATION_MS;
  const renewMs = input.renewIntervalMs ?? DEFAULT_RUN_LEASE_RENEW_INTERVAL_MS;
  const timers = input.timers ?? {
    set: (callback: () => void, ms: number) => setInterval(callback, ms),
    clear: (handle: unknown) => clearInterval(handle as ReturnType<typeof setInterval>),
  };
  const idFactory =
    input.idFactory ??
    (() => (typeof crypto?.randomUUID === "function" ? crypto.randomUUID() : String(now()) + Math.random()));
  const iso = (ms: number): string => new Date(ms).toISOString();

  return new Promise<ArchiveRunLeaseResult>((resolveOuter, rejectOuter) => {
    let settled = false;
    const settle = (result: ArchiveRunLeaseResult): void => {
      if (!settled) {
        settled = true;
        resolveOuter(result);
      }
    };
    input.locks!
      .request(
        archiveRunLockName(input.archiveUuid),
        { mode: "exclusive", ifAvailable: true },
        async (lock) => {
          if (lock === null || lock === undefined) {
            settle({
              acquired: false,
              reason: "HELD_IN_BROWSER",
              holder: (
                await readLeaseSnapshot(input.filesystem).catch(
                  () =>
                    Object.freeze({
                      bytes: null,
                      record: null,
                    }),
                )
              ).record,
              message:
                "Another tab or window is already running a backup, Recovery, or derived generation on this archive. Wait for it to finish, then try again.",
            });
            return;
          }
          const priorSnapshot =
            await readLeaseSnapshot(input.filesystem);
          const prior = priorSnapshot.record;
          const at = now();
          if (
            prior !== null &&
            prior.state === "ACTIVE" &&
            prior.ownerId !== input.ownerId &&
            Date.parse(prior.expiresAt) > at &&
            !(
              typeof input.profileId === "string" &&
              input.profileId.length > 0 &&
              prior.profileId === input.profileId
            )
          ) {
            settle({
              acquired: false,
              reason: "HELD_DURABLE",
              holder: prior,
              message:
                "The archive records an active run lease held elsewhere (until " +
                prior.expiresAt +
                "). The run was not started. If that holder has stopped, the lease is taken over automatically after it expires.",
            });
            return;
          }
          let record: ArchiveRunLeaseRecord = Object.freeze({
            schemaVersion: 1,
            archiveUuid: input.archiveUuid,
            leaseId: "run-lease-" + idFactory(),
            ownerId: input.ownerId,
            operation: input.operation,
            state: "ACTIVE",
            acquiredAt: iso(at),
            renewedAt: iso(at),
            expiresAt: iso(at + durationMs),
            releasedAt: null,
            staleTakeoverOf:
              prior !== null && prior.state === "ACTIVE" && prior.ownerId !== input.ownerId
                ? prior.leaseId
                : null,
            profileId: input.profileId ?? null,
          });
          const acquiredDurably =
            await compareAndSwapLease(
              input.filesystem,
              priorSnapshot,
              record,
            );
          if (!acquiredDurably) {
            const changed =
              await readLeaseSnapshot(input.filesystem).catch(
                () =>
                  Object.freeze({
                    bytes: null,
                    record: null,
                  }),
              );
            settle({
              acquired: false,
              reason: "HELD_DURABLE",
              holder: changed.record,
              message:
                changed.record?.state === "ACTIVE"
                  ? "The durable archive lease changed while this run was acquiring ownership. Another holder won the lease, so this run was not started."
                  : "The durable archive lease changed concurrently while ownership was being acquired. The run was not started; retry after the archive state settles.",
            });
            return;
          }
          let releaseHold: () => void = () => undefined;
          const hold = new Promise<void>((resolve) => {
            releaseHold = resolve;
          });
          let stopped = false;
          let renewalInFlight: Promise<void> | null = null;
          const heldLeaseId = record.leaseId;
          const timer = timers.set(() => {
            if (stopped || renewalInFlight !== null) return;
            const renewal = (async (): Promise<void> => {
              if (stopped) return;
              const renewedAt = now();
              const next = Object.freeze({
                ...record,
                renewedAt: iso(renewedAt),
                expiresAt: iso(renewedAt + durationMs),
              });
              const durableSnapshot =
                await readLeaseSnapshot(input.filesystem);
              const durable = durableSnapshot.record;
              if (
                stopped ||
                durable === null ||
                durable.state !== "ACTIVE" ||
                durable.leaseId !== heldLeaseId
              ) {
                return;
              }
              const renewed =
                await compareAndSwapLease(
                  input.filesystem,
                  durableSnapshot,
                  next,
                );
              if (!renewed || stopped) {
                return;
              }
              record = next;
            })().then(
              () => undefined,
              () => undefined,
            );
            renewalInFlight = renewal;
            void renewal.finally(() => {
              if (renewalInFlight === renewal) renewalInFlight = null;
            });
          }, renewMs);
          let released = false;
          settle({
            acquired: true,
            handle: {
              get lease() {
                return record;
              },
              async release(): Promise<void> {
                if (released) return;
                released = true;
                stopped = true;
                timers.clear(timer);
                const pending = renewalInFlight;
                if (pending !== null) await pending;
                try {
                  const durableSnapshot =
                    await readLeaseSnapshot(input.filesystem);
                  const durable = durableSnapshot.record;
                  if (
                    durable === null ||
                    durable.leaseId !== heldLeaseId
                  ) {
                    return;
                  }
                  const releasedRecord = Object.freeze({
                    ...record,
                    state: "RELEASED" as const,
                    releasedAt: iso(now()),
                  });
                  const releasedDurably =
                    await compareAndSwapLease(
                      input.filesystem,
                      durableSnapshot,
                      releasedRecord,
                    );
                  if (releasedDurably) {
                    record = releasedRecord;
                  }
                } finally {
                  releaseHold();
                }
              },
            },
          });
          await hold;
        },
      )
      .catch((error: unknown) => {
        if (!settled) {
          settled = true;
          rejectOuter(error);
        }
      });
  });
}
