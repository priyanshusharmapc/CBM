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
});
