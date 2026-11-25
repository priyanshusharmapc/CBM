import { describe, expect, it } from "vitest";

import {
  ARCHIVE_RUN_LEASE_PATH,
  acquireArchiveRunLease,
  archiveRunLockName,
  type ArchiveRunLeaseFileSystem,
  type ArchiveRunLeaseLocks,
} from "../../src/archive/run-lease.js";

function fakeLocks(): ArchiveRunLeaseLocks & { held: Set<string> } {
  const held = new Set<string>();
  return {
    held,
    async request(name, _options, callback) {
      if (held.has(name)) {
        return callback(null);
      }
      held.add(name);
      try {
        return await callback({ name });
      } finally {
        held.delete(name);
      }
    },
  };
}

function sameBytes(
  left: Uint8Array | undefined,
  right: Uint8Array | null,
): boolean {
  if (right === null) return left === undefined;
  if (left === undefined || left.byteLength !== right.byteLength) {
    return false;
  }
  return left.every(
    (value, index) => value === right[index],
  );
}

function fakeFs(): ArchiveRunLeaseFileSystem & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async fileExists(path) { return files.has(path); },
    async ensureDirectory() { /* flat map */ },
    async *readChunks(path) { const bytes = files.get(path); if (bytes) yield bytes; },
    async writeChunks(path, chunks) {
      const parts: Uint8Array[] = [];
      for await (const chunk of chunks as AsyncIterable<Uint8Array>) parts.push(chunk);
      files.set(path, parts[0] ?? new Uint8Array());
    },
    async compareAndSwapBytes(path, expected, replacement) {
      if (!sameBytes(files.get(path), expected)) {
        return false;
      }
      files.set(path, replacement);
      return true;
    },
  };
}

const read = (fs: { files: Map<string, Uint8Array> }) =>
  JSON.parse(new TextDecoder().decode(fs.files.get(ARCHIVE_RUN_LEASE_PATH))) as Record<string, unknown>;

function manualTimers() {
  const callbacks = new Map<number, () => void>();
  let next = 1;
  return {
    callbacks,
    set(callback: () => void) { const id = next++; callbacks.set(id, callback); return id; },
    clear(handle: unknown) { callbacks.delete(handle as number); },
    tick() { for (const callback of callbacks.values()) callback(); },
  };
}

function delayingRenewalWriteFs(): ArchiveRunLeaseFileSystem & {
  files: Map<string, Uint8Array>;
  renewalWriteStarted: Promise<void>;
  allowRenewalWrite: () => void;
} {
  const files = new Map<string, Uint8Array>();
  let started!: () => void;
  const renewalWriteStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  let allow!: () => void;
  const gate = new Promise<void>((resolve) => {
    allow = resolve;
  });
  return {
    files,
    renewalWriteStarted,
    allowRenewalWrite() { allow(); },
    async fileExists(path) { return files.has(path); },
    async ensureDirectory() { /* flat map */ },
    async *readChunks(path) { const bytes = files.get(path); if (bytes) yield bytes; },
    async writeChunks(path, chunks) {
      const parts: Uint8Array[] = [];
      for await (const chunk of chunks as AsyncIterable<Uint8Array>) parts.push(chunk);
      files.set(path, parts[0] ?? new Uint8Array());
    },
    async compareAndSwapBytes(path, expected, replacement) {
      let renewal = false;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(replacement)) as {
          state?: string;
          acquiredAt?: string;
          renewedAt?: string;
        };
        renewal =
          parsed.state === "ACTIVE" &&
          parsed.acquiredAt !== parsed.renewedAt;
      } catch {
        renewal = false;
      }
      if (renewal) {
        started();
        await gate;
      }
      if (!sameBytes(files.get(path), expected)) {
        return false;
      }
      files.set(path, replacement);
      return true;
    },
  };
}

describe("archive run lease (single active run per archive)", () => {
  it("refuses a second tab while a run holds the Web Lock, then admits it after release", async () => {
    const locks = fakeLocks();
    const fs = fakeFs();
    const timers = manualTimers();
    const first = await acquireArchiveRunLease({ locks, filesystem: fs, archiveUuid: "a1", ownerId: "tab-A", operation: "full-export", timers });
    expect(first.acquired).toBe(true);
    expect(locks.held.has(archiveRunLockName("a1"))).toBe(true);
    expect(read(fs)).toMatchObject({ state: "ACTIVE", ownerId: "tab-A", operation: "full-export" });

    const second = await acquireArchiveRunLease({ locks, filesystem: fs, archiveUuid: "a1", ownerId: "tab-B", operation: "incremental-sync", timers });
    expect(second).toMatchObject({ acquired: false, reason: "HELD_IN_BROWSER" });
    if (!second.acquired) {
      expect(second.holder?.operation).toBe("full-export");
    }
    // A different archive is independent.
    const other = await acquireArchiveRunLease({ locks, filesystem: fakeFs(), archiveUuid: "a2", ownerId: "tab-B", operation: "x", timers });
    expect(other.acquired).toBe(true);

    if (first.acquired) await first.handle.release();
    await Promise.resolve();
    expect(read(fs)).toMatchObject({ state: "RELEASED" });
    expect(locks.held.has(archiveRunLockName("a1"))).toBe(false);
    const third = await acquireArchiveRunLease({ locks, filesystem: fs, archiveUuid: "a1", ownerId: "tab-B", operation: "incremental-sync", timers });
    expect(third.acquired).toBe(true);
    expect(third.acquired && third.handle.lease.staleTakeoverOf).toBeNull();
  });

  it("honours an unexpired durable lease held elsewhere and takes over an expired one", async () => {
    let clock = Date.parse("2026-10-14T00:00:00.000Z");
    const now = () => clock;
    const fs = fakeFs();
    const timers = manualTimers();
    const holder = await acquireArchiveRunLease({ locks: fakeLocks(), filesystem: fs, archiveUuid: "a1", ownerId: "profile-1", operation: "full-export", now, timers, durationMs: 60_000 });
    expect(holder.acquired).toBe(true);
    // Another browser profile: its own Web Lock namespace is free.
    const refused = await acquireArchiveRunLease({ locks: fakeLocks(), filesystem: fs, archiveUuid: "a1", ownerId: "profile-2", operation: "full-export", now, timers });
    expect(refused).toMatchObject({ acquired: false, reason: "HELD_DURABLE" });

    clock += 30_000;
    timers.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Date.parse(String(read(fs).expiresAt))).toBe(clock + 60_000);
    clock += 30_000;
    timers.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(Date.parse(String(read(fs).expiresAt))).toBe(clock + 60_000);

    clock += 61_000; // holder died without renewing
    const takeover = await acquireArchiveRunLease({ locks: fakeLocks(), filesystem: fs, archiveUuid: "a1", ownerId: "profile-2", operation: "recovery", now, timers: manualTimers() });
    expect(takeover.acquired).toBe(true);
    if (takeover.acquired && holder.acquired) {
      expect(takeover.handle.lease.staleTakeoverOf).toBe(holder.handle.lease.leaseId);
    }
    expect(read(fs)).toMatchObject({ ownerId: "profile-2", operation: "recovery", state: "ACTIVE" });
  });

  it("fails closed without Web Locks and treats a corrupt lease file as absent", async () => {
    const fs = fakeFs();
    expect(await acquireArchiveRunLease({ locks: undefined, filesystem: fs, archiveUuid: "a1", ownerId: "o", operation: "x" }))
      .toMatchObject({ acquired: false, reason: "LOCKS_UNAVAILABLE" });
    fs.files.set(ARCHIVE_RUN_LEASE_PATH, new TextEncoder().encode("{not json"));
    const result = await acquireArchiveRunLease({ locks: fakeLocks(), filesystem: fs, archiveUuid: "a1", ownerId: "o", operation: "x", timers: manualTimers() });
    expect(result.acquired).toBe(true);
    if (result.acquired) await result.handle.release();
  });
  it("fails closed when the filesystem cannot provide durable compare-and-swap", async () => {
    const fs = fakeFs();
    const filesystemWithoutCas: ArchiveRunLeaseFileSystem = {
      fileExists: fs.fileExists.bind(fs),
      readChunks: fs.readChunks.bind(fs),
      writeChunks: fs.writeChunks.bind(fs),
      ensureDirectory: fs.ensureDirectory.bind(fs),
    };
    const result = await acquireArchiveRunLease({
      locks: fakeLocks(),
      filesystem: filesystemWithoutCas,
      archiveUuid: "a1",
      ownerId: "owner-A",
      operation: "full-export",
      timers: manualTimers(),
    });
    expect(result).toMatchObject({
      acquired: false,
      reason: "DURABLE_CAS_UNAVAILABLE",
    });
    expect(fs.files.has(ARCHIVE_RUN_LEASE_PATH)).toBe(false);
  });

  it("refuses acquisition when the durable snapshot changes before compare-and-swap", async () => {
    const fs = fakeFs();
    const originalCas =
      fs.compareAndSwapBytes!.bind(fs);
    let injected = false;
    fs.compareAndSwapBytes = async (
      path,
      expected,
      replacement,
    ) => {
      if (!injected) {
        injected = true;
        fs.files.set(
          path,
          new TextEncoder().encode(
            JSON.stringify(
              {
                schemaVersion: 1,
                archiveUuid: "a1",
                leaseId: "run-lease-winner",
                ownerId: "owner-B",
                operation: "recovery",
                state: "ACTIVE",
                acquiredAt: "2026-10-14T00:00:01.000Z",
                renewedAt: "2026-10-14T00:00:01.000Z",
                expiresAt: "2026-10-14T00:02:01.000Z",
                releasedAt: null,
                staleTakeoverOf: null,
                profileId: "profile-B",
              },
              null,
              2,
            ) + "\n",
          ),
        );
      }
      return originalCas(path, expected, replacement);
    };

    const result = await acquireArchiveRunLease({
      locks: fakeLocks(),
      filesystem: fs,
      archiveUuid: "a1",
      ownerId: "owner-A",
      operation: "full-export",
      profileId: "profile-A",
      timers: manualTimers(),
      idFactory: () => "lease-A",
    });

    expect(result).toMatchObject({
      acquired: false,
      reason: "HELD_DURABLE",
      holder: {
        ownerId: "owner-B",
        leaseId: "run-lease-winner",
      },
    });
    expect(read(fs)).toMatchObject({
      ownerId: "owner-B",
      leaseId: "run-lease-winner",
      state: "ACTIVE",
    });
  });

  it("takes over a same-profile orphaned ACTIVE lease immediately (reload/crash), but not another profile's", async () => {
    const fs = fakeFs();
    const orphan = {
      schemaVersion: 1,
      archiveUuid: "archive-x",
      leaseId: "run-lease-orphan",
      ownerId: "browser-before-reload",
      operation: "full-export",
      state: "ACTIVE",
      acquiredAt: "2026-10-14T00:00:00.000Z",
      renewedAt: "2026-10-14T00:00:00.000Z",
      expiresAt: "2026-10-14T00:02:00.000Z",
      releasedAt: null,
      staleTakeoverOf: null,
      profileId: "profile-P",
    };
    fs.files.set(ARCHIVE_RUN_LEASE_PATH, new TextEncoder().encode(JSON.stringify(orphan)));
    const at = () => Date.parse("2026-10-14T00:00:30.000Z");
    const other = await acquireArchiveRunLease({
      locks: fakeLocks(), filesystem: fs, archiveUuid: "archive-x", ownerId: "browser-q",
      operation: "recovery", profileId: "profile-Q", now: at, timers: manualTimers(),
    });
    expect(other.acquired).toBe(false);
    if (!other.acquired) expect(other.reason).toBe("HELD_DURABLE");
    const same = await acquireArchiveRunLease({
      locks: fakeLocks(), filesystem: fs, archiveUuid: "archive-x", ownerId: "browser-after-reload",
      operation: "manual-resume", profileId: "profile-P", now: at, timers: manualTimers(),
    });
    expect(same.acquired).toBe(true);
    expect(read(fs)).toMatchObject({ state: "ACTIVE", staleTakeoverOf: "run-lease-orphan", profileId: "profile-P" });
    if (same.acquired) await same.handle.release();
  });

  it("does not let a delayed renewal replace a newer cross-profile lease", async () => {
    let clock = Date.parse("2026-10-14T00:00:00.000Z");
    const now = () => clock;
    const locksA = fakeLocks();
    const fs = delayingRenewalWriteFs();
    const timers = manualTimers();
    const first = await acquireArchiveRunLease({
      locks: locksA,
      filesystem: fs,
      archiveUuid: "archive-1",
      ownerId: "owner-A",
      operation: "full-export",
      profileId: "profile-A",
      now,
      timers,
      durationMs: 60_000,
      idFactory: () => "lease-A",
    });
    expect(first.acquired).toBe(true);
    if (!first.acquired) return;

    clock += 30_000;
    timers.tick();
    await fs.renewalWriteStarted;

    const newerLease = {
      schemaVersion: 1,
      archiveUuid: "archive-1",
      leaseId: "run-lease-lease-B",
      ownerId: "owner-B",
      operation: "recovery",
      state: "ACTIVE",
      acquiredAt: "2026-10-14T00:00:31.000Z",
      renewedAt: "2026-10-14T00:00:31.000Z",
      expiresAt: "2026-10-14T00:02:31.000Z",
      releasedAt: null,
      staleTakeoverOf: "run-lease-lease-A",
      profileId: "profile-B",
    };
    fs.files.set(
      ARCHIVE_RUN_LEASE_PATH,
      new TextEncoder().encode(
        JSON.stringify(newerLease, null, 2) + "\n",
      ),
    );

    const releasePromise = first.handle.release();
    const releaseSettled = releasePromise.then(
      () => "settled",
      () => "settled",
    );
    await expect(Promise.race([
      releaseSettled,
      new Promise((resolve) =>
        setTimeout(() => resolve("pending"), 0),
      ),
    ])).resolves.toBe("pending");

    fs.allowRenewalWrite();
    await releasePromise;
    await Promise.resolve();

    expect(read(fs)).toMatchObject({
      state: "ACTIVE",
      ownerId: "owner-B",
      leaseId: "run-lease-lease-B",
      profileId: "profile-B",
    });
    expect(
      locksA.held.has(archiveRunLockName("archive-1")),
    ).toBe(false);
  });

  it("skips a renewal and release write when a newer lease id is already durable", async () => {
    const fs = fakeFs();
    const timers = manualTimers();
    const locks = fakeLocks();
    let clock = Date.parse("2026-10-14T00:00:00.000Z");
    const first = await acquireArchiveRunLease({
      locks,
      filesystem: fs,
      archiveUuid: "archive-1",
      ownerId: "owner-A",
      operation: "full-export",
      profileId: "profile-A",
      now: () => clock,
      timers,
      durationMs: 60_000,
      idFactory: () => "lease-A",
    });
    expect(first.acquired).toBe(true);
    fs.files.set(ARCHIVE_RUN_LEASE_PATH, new TextEncoder().encode(JSON.stringify({
      schemaVersion: 1,
      archiveUuid: "archive-1",
      leaseId: "run-lease-lease-B",
      ownerId: "owner-B",
      operation: "full-export",
      state: "ACTIVE",
      acquiredAt: "2026-10-14T00:00:10.000Z",
      renewedAt: "2026-10-14T00:00:10.000Z",
      expiresAt: "2026-10-14T00:02:10.000Z",
      releasedAt: null,
      staleTakeoverOf: null,
      profileId: "profile-B",
    })));
    clock += 30_000;
    timers.tick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(read(fs)).toMatchObject({
      state: "ACTIVE",
      ownerId: "owner-B",
      leaseId: "run-lease-lease-B",
    });
    if (first.acquired) await first.handle.release();
    await Promise.resolve();
    expect(read(fs)).toMatchObject({
      state: "ACTIVE",
      ownerId: "owner-B",
      leaseId: "run-lease-lease-B",
    });
    expect(locks.held.has(archiveRunLockName("archive-1"))).toBe(false);
  });
});
