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
  "fileExists" | "readChunks" | "writeChunks" | "ensureDirectory"
>;

export interface ArchiveRunLeaseHandle {
  readonly lease: ArchiveRunLeaseRecord;
  release(): Promise<void>;
}

export type ArchiveRunLeaseResult =
  | { readonly acquired: true; readonly handle: ArchiveRunLeaseHandle }
  | {
      readonly acquired: false;
      readonly reason: "HELD_IN_BROWSER" | "HELD_DURABLE" | "LOCKS_UNAVAILABLE";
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

async function readLease(
  filesystem: ArchiveRunLeaseFileSystem,
): Promise<ArchiveRunLeaseRecord | null> {
  if (!(await filesystem.fileExists(ARCHIVE_RUN_LEASE_PATH))) {
    return null;
  }
  const parts: Uint8Array[] = [];
  for await (const chunk of filesystem.readChunks(ARCHIVE_RUN_LEASE_PATH)) {
    parts.push(chunk);
  }
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<ArchiveRunLeaseRecord>;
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
    // A corrupt lease file never blocks forever: it is treated as absent and
    // overwritten by the next holder (the Web Lock still guards this browser).
    return null;
  }
}

async function writeLease(
  filesystem: ArchiveRunLeaseFileSystem,
  record: ArchiveRunLeaseRecord,
): Promise<void> {
  await filesystem.ensureDirectory(ARCHIVE_RUN_LEASE_DIRECTORY);
  await filesystem.writeChunks(ARCHIVE_RUN_LEASE_PATH, [
    new TextEncoder().encode(JSON.stringify(record, null, 2) + "\n"),
  ]);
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
              holder: await readLease(input.filesystem).catch(() => null),
              message:
                "Another tab or window is already running a backup, Recovery, or derived generation on this archive. Wait for it to finish, then try again.",
            });
            return;
          }
          const prior = await readLease(input.filesystem);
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
          await writeLease(input.filesystem, record);
          let releaseHold: () => void = () => undefined;
          const hold = new Promise<void>((resolve) => {
            releaseHold = resolve;
          });
          const timer = timers.set(() => {
            const renewedAt = now();
            record = Object.freeze({
              ...record,
              renewedAt: iso(renewedAt),
              expiresAt: iso(renewedAt + durationMs),
            });
            void writeLease(input.filesystem, record).catch(() => undefined);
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
                timers.clear(timer);
                try {
                  record = Object.freeze({
                    ...record,
                    state: "RELEASED",
                    releasedAt: iso(now()),
                  });
                  await writeLease(input.filesystem, record);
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
