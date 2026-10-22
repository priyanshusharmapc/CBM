import { describe, expect, it } from "vitest";

import {
  ARCHIVE_MUTATION_LEASE_PATH,
  DEFAULT_MUTATION_LEASE_RENEW_INTERVAL_MS,
  createArchiveMutationCoordinator,
  type AcceptedBaseSnapshot,
  type ArchiveExclusiveLockPort,
} from "../../src/archive/mutation-coordinator.js";
import type {
  ConversationTransactionManifest,
  ConversationTransactionPreparation,
} from "../../src/archive/conversation-transaction.js";
import {
  FileSystemAccessArchiveAdapter,
  type ArchiveFileSystem,
} from "../../src/filesystem/file-system-access.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const OLD_BASE: AcceptedBaseSnapshot = Object.freeze({
  baseRevision: 1,
  baseRawSha256: "a".repeat(64),
  baseIndexSha256: "b".repeat(64),
});
const NEW_BASE: AcceptedBaseSnapshot = Object.freeze({
  baseRevision: 2,
  baseRawSha256: "c".repeat(64),
  baseIndexSha256: "d".repeat(64),
});

class SerialLockPort implements ArchiveExclusiveLockPort {
  #tail: Promise<void> = Promise.resolve();

  async runExclusive<T>(
    _name: string,
    action: () => Promise<T>,
  ): Promise<T> {
    const previous = this.#tail;
    let release!: () => void;
    this.#tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await action();
    } finally {
      release();
    }
  }
}


class ImmediateLockPort implements ArchiveExclusiveLockPort {
  async runExclusive<T>(
    _name: string,
    action: () => Promise<T>,
  ): Promise<T> {
    return action();
  }
}

class ReleaseFailingArchiveFileSystem
  extends FileSystemAccessArchiveAdapter {
  readonly releaseFailure =
    new Error(
      "simulated lease release persistence failure",
    );

  override async writeChunks(
    path: string,
    chunks:
      | AsyncIterable<Uint8Array>
      | Iterable<Uint8Array>,
    options?: {
      readonly chunkSize?: number;
    },
  ): Promise<void> {
    const parts: Uint8Array[] = [];
    for await (const chunk of chunks) {
      parts.push(
        new Uint8Array(chunk),
      );
    }
    const byteSize =
      parts.reduce(
        (sum, part) =>
          sum + part.byteLength,
        0,
      );
    const bytes =
      new Uint8Array(byteSize);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.byteLength;
    }

    if (
      path ===
        ARCHIVE_MUTATION_LEASE_PATH +
          ".next"
    ) {
      try {
        const lease = JSON.parse(
          new TextDecoder().decode(
            bytes,
          ),
        ) as {
          readonly state?: string;
        };
        if (
          lease.state ===
          "RELEASED"
        ) {
          throw this.releaseFailure;
        }
      } catch (error) {
        if (
          error ===
          this.releaseFailure
        ) {
          throw error;
        }
      }
    }

    await super.writeChunks(
      path,
      [bytes],
      options,
    );
  }
}

class RenewalBlockingFileSystem implements ArchiveFileSystem {
  readonly authority = "selected-local-archive-root" as const;
  readonly browserPrivateStateAuthoritative = false as const;
  readonly cachedHandleAuthoritative = false as const;

  readonly #inner: ArchiveFileSystem;
  #acquisitionSeen = false;
  #heartbeatWriteStartedResolve!: () => void;
  readonly heartbeatWriteStarted = new Promise<void>((resolve) => {
    this.#heartbeatWriteStartedResolve = resolve;
  });
  #allowHeartbeatWriteResolve!: () => void;
  readonly #allowHeartbeatWrite = new Promise<void>((resolve) => {
    this.#allowHeartbeatWriteResolve = resolve;
  });
  releasedBeforeHeartbeatFinished = false;
  heartbeatFinished = false;

  constructor(inner: ArchiveFileSystem) {
    this.#inner = inner;
  }

  allowHeartbeatWrite(): void {
    this.#allowHeartbeatWriteResolve();
  }

  fileExists(path: string): Promise<boolean> {
    return this.#inner.fileExists(path);
  }

  directoryExists(path: string): Promise<boolean> {
    return this.#inner.directoryExists(path);
  }

  listDirectory(path: string) {
    return this.#inner.listDirectory(path);
  }

  ensureDirectory(path: string): Promise<void> {
    return this.#inner.ensureDirectory(path);
  }

  readChunks(
    path: string,
    options?: { readonly chunkSize?: number },
  ): AsyncIterable<Uint8Array> {
    return this.#inner.readChunks(path, options);
  }

  async writeChunks(
    path: string,
    chunks:
      | AsyncIterable<Uint8Array>
      | Iterable<Uint8Array>,
    options?: { readonly chunkSize?: number },
  ): Promise<void> {
    if (
      path !== ARCHIVE_MUTATION_LEASE_PATH &&
      path !== ARCHIVE_MUTATION_LEASE_PATH + ".next"
    ) {
      await this.#inner.writeChunks(path, chunks, options);
      return;
    }

    const parts: Uint8Array[] = [];
    for await (const chunk of chunks) {
      parts.push(new Uint8Array(chunk));
    }
    const size = parts.reduce(
      (sum, part) => sum + part.byteLength,
      0,
    );
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
      bytes.set(part, offset);
      offset += part.byteLength;
    }
    const lease = JSON.parse(
      new TextDecoder().decode(bytes),
    ) as {
      state?: string;
      acquiredAt?: string;
      renewedAt?: string;
    };

    if (
      lease.state === "ACTIVE" &&
      lease.acquiredAt !== lease.renewedAt &&
      this.#acquisitionSeen
    ) {
      this.#heartbeatWriteStartedResolve();
      await this.#allowHeartbeatWrite;
      await this.#inner.writeChunks(path, [bytes], options);
      this.heartbeatFinished = true;
      return;
    }

    if (
      lease.state === "ACTIVE" &&
      lease.acquiredAt === lease.renewedAt
    ) {
      this.#acquisitionSeen = true;
    }

    if (lease.state === "RELEASED") {
      this.releasedBeforeHeartbeatFinished =
        !this.heartbeatFinished;
    }

    await this.#inner.writeChunks(path, [bytes], options);
  }

  createWritableStream(
    path: string,
    options?: { readonly chunkSize?: number },
  ): Promise<WritableStream<Uint8Array>> {
    return this.#inner.createWritableStream(path, options);
  }

  removeFile(path: string): Promise<boolean> {
    return this.#inner.removeFile(path);
  }

  copyFile(
    sourcePath: string,
    destinationPath: string,
    options?: {
      readonly overwrite?: boolean;
      readonly chunkSize?: number;
    },
  ): Promise<void> {
    return this.#inner.copyFile(
      sourcePath,
      destinationPath,
      options,
    );
  }

  filesEqual(
    leftPath: string,
    rightPath: string,
    options?: { readonly chunkSize?: number },
  ): Promise<boolean> {
    return this.#inner.filesEqual(
      leftPath,
      rightPath,
      options,
    );
  }
}

function fakeTransactionInput():
  | ConversationTransactionPreparation
  | ConversationTransactionManifest {
  return {} as
    | ConversationTransactionPreparation
    | ConversationTransactionManifest;
}

async function readLease(
  filesystem: FileSystemAccessArchiveAdapter,
): Promise<Record<string, unknown>> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of filesystem.readChunks(
    ARCHIVE_MUTATION_LEASE_PATH,
  )) {
    chunks.push(chunk);
  }
  const size = chunks.reduce(
    (sum, chunk) => sum + chunk.byteLength,
    0,
  );
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(
    new TextDecoder().decode(bytes),
  ) as Record<string, unknown>;
}

describe("T052 archive mutation coordination", () => {
  it("uses the canonical shared archive lock path and 30-second renewal cadence", () => {
    expect(ARCHIVE_MUTATION_LEASE_PATH).toBe(
      "Archive System/locks/archive-write.lock.json",
    );
    expect(
      DEFAULT_MUTATION_LEASE_RENEW_INTERVAL_MS,
    ).toBe(30_000);
  });
  it("records canonical owner kind, run/commit identity, and nonce in every lease", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "external-harness",
        ownerId: "harness-1",
        runOrCommitId: "commit-123",
        lockPort: new SerialLockPort(),
        observeAcceptedBase:
          async () => OLD_BASE,
        now: () =>
          "2026-10-04T19:00:00.000Z",
        nonceFactory: () =>
          "canonical-random-nonce",
        leaseIdFactory: () =>
          "lease-canonical",
      });

    await coordinator.runExclusive(
      OLD_BASE,
      async () => "ok",
    );

    const lease = await readLease(filesystem);
    expect(lease).toMatchObject({
      archiveUuid: "archive-t052",
      ownerKind: "external-harness",
      ownerId: "harness-1",
      runOrCommitId: "commit-123",
      nonce: "canonical-random-nonce",
      leaseId: "lease-canonical",
      state: "RELEASED",
      expectedBase: OLD_BASE,
    });
  });

  it("serializes contenders and rejects the queued stale writer after the winner advances the accepted base", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const lockPort = new SerialLockPort();
    let base = OLD_BASE;
    let now = "2026-10-04T16:00:00.000Z";

    const first = createArchiveMutationCoordinator({
      filesystem,
      archiveUuid: "archive-t052",
      ownerKind: "browser",
      ownerId: "writer-a",
      runOrCommitId: "run-a",
      lockPort,
      observeAcceptedBase: async () => base,
      now: () => now,
      leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-a",
      nonceFactory: () => "nonce-a",
    });
    const second = createArchiveMutationCoordinator({
      filesystem,
      archiveUuid: "archive-t052",
      ownerKind: "browser",
      ownerId: "writer-b",
      runOrCommitId: "run-b",
      lockPort,
      observeAcceptedBase: async () => base,
      now: () => now,
      leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-b",
      nonceFactory: () => "nonce-b",
    });

    let enteredFirst!: () => void;
    const firstEntered = new Promise<void>((resolve) => {
      enteredFirst = resolve;
    });
    let releaseFirst!: () => void;
    const allowFirst = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let secondActionCalled = false;

    const firstRun = first.runExclusive(
      OLD_BASE,
      async ({ guard }) => {
        const observation =
          await guard.observeAcceptedBase(
            fakeTransactionInput(),
          );
        expect(
          observation.writerCoordinationValidated,
        ).toBe(true);
        expect(observation.baseRevision).toBe(1);
        enteredFirst();
        await allowFirst;
        base = NEW_BASE;
        now = "2026-10-04T16:00:01.000Z";
        return "winner";
      },
    );

    await firstEntered;

    const secondRun = second.runExclusive(
      OLD_BASE,
      async () => {
        secondActionCalled = true;
        return "stale";
      },
    );

    releaseFirst();

    await expect(firstRun).resolves.toBe("winner");
    await expect(secondRun).rejects.toMatchObject({
      code: "STALE_BASE",
    });
    expect(secondActionCalled).toBe(false);

    const lease = await readLease(filesystem);
    expect(lease).toMatchObject({
      ownerKind: "browser",
      ownerId: "writer-a",
      runOrCommitId: "run-a",
      nonce: "nonce-a",
      leaseId: "lease-a",
      state: "RELEASED",
    });
  });

  it("revalidates the accepted base after archive-visible lease acquisition", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    let observations = 0;
    let actionCalled = false;

    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "browser",
        ownerId: "writer-post-acquire-cas",
        runOrCommitId: "run-post-acquire-cas",
        lockPort: new ImmediateLockPort(),
        observeAcceptedBase: async () => {
          observations += 1;
          return observations === 1
            ? OLD_BASE
            : NEW_BASE;
        },
        now: () =>
          "2026-10-04T16:30:00.000Z",
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "lease-post-acquire-cas",
        nonceFactory: () =>
          "nonce-post-acquire-cas",
      });

    await expect(
      coordinator.runExclusive(
        OLD_BASE,
        async () => {
          actionCalled = true;
          return "stale-action";
        },
      ),
    ).rejects.toMatchObject({
      code: "STALE_BASE",
    });

    expect(observations).toBeGreaterThanOrEqual(2);
    expect(actionCalled).toBe(false);
    expect(await readLease(filesystem)).toMatchObject({
      leaseId: "lease-post-acquire-cas",
      state: "RELEASED",
    });
  });

  it("recovers deterministically from a torn archive-visible lease write", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFaults({
      partialWriteFailureFor: new Set([
        ARCHIVE_MUTATION_LEASE_PATH,
        ARCHIVE_MUTATION_LEASE_PATH + ".next",
      ]),
    });

    const first =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "browser",
        ownerId: "writer-torn-first",
        runOrCommitId: "run-torn-first",
        lockPort: new ImmediateLockPort(),
        observeAcceptedBase: async () =>
          OLD_BASE,
        now: () =>
          "2026-10-04T16:40:00.000Z",
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "lease-torn-first",
        nonceFactory: () =>
          "nonce-torn-first",
      });

    await expect(
      first.runExclusive(
        OLD_BASE,
        async () => "should-not-run",
      ),
    ).rejects.toThrow();

    memory.clearFaults();

    const second =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "browser",
        ownerId: "writer-torn-second",
        runOrCommitId: "run-torn-second",
        lockPort: new ImmediateLockPort(),
        observeAcceptedBase: async () =>
          OLD_BASE,
        now: () =>
          "2026-10-04T16:41:00.000Z",
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "lease-torn-second",
        nonceFactory: () =>
          "nonce-torn-second",
      });

    await expect(
      second.runExclusive(
        OLD_BASE,
        async () => "recovered",
      ),
    ).resolves.toBe("recovered");

    expect(await readLease(filesystem)).toMatchObject({
      leaseId: "lease-torn-second",
      state: "RELEASED",
    });
    expect(
      await filesystem.fileExists(
        ARCHIVE_MUTATION_LEASE_PATH + ".next",
      ),
    ).toBe(false);
    expect(
      await filesystem.fileExists(
        ARCHIVE_MUTATION_LEASE_PATH + ".prev",
      ),
    ).toBe(false);
  });

  it("recovers a fully staged ACTIVE lease after a torn target promotion before allowing takeover", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    let now = "2026-10-04T16:50:00.000Z";
    memory.setFaults({
      partialWriteFailureFor: new Set([
        ARCHIVE_MUTATION_LEASE_PATH,
      ]),
    });

    const first =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "browser",
        ownerId: "writer-target-torn-first",
        runOrCommitId: "run-target-torn-first",
        lockPort: new ImmediateLockPort(),
        observeAcceptedBase: async () =>
          OLD_BASE,
        now: () => now,
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "lease-target-torn-first",
        nonceFactory: () =>
          "nonce-target-torn-first",
      });

    await expect(
      first.runExclusive(
        OLD_BASE,
        async () => "should-not-run",
      ),
    ).rejects.toThrow();

    memory.clearFaults();

    const second =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "browser",
        ownerId: "writer-target-torn-second",
        runOrCommitId: "run-target-torn-second",
        lockPort: new ImmediateLockPort(),
        observeAcceptedBase: async () =>
          OLD_BASE,
        now: () => now,
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "lease-target-torn-second",
        nonceFactory: () =>
          "nonce-target-torn-second",
      });

    await expect(
      second.runExclusive(
        OLD_BASE,
        async () => "must-not-bypass-recovered-lease",
      ),
    ).rejects.toMatchObject({
      code: "LEASE_HELD",
    });

    expect(await readLease(filesystem)).toMatchObject({
      leaseId: "lease-target-torn-first",
      ownerId: "writer-target-torn-first",
      state: "ACTIVE",
    });
    expect(
      await filesystem.fileExists(
        ARCHIVE_MUTATION_LEASE_PATH + ".next",
      ),
    ).toBe(false);

    now = "2026-10-04T16:52:00.000Z";
    await expect(
      second.runExclusive(
        OLD_BASE,
        async () => "taken-over-after-expiry",
      ),
    ).resolves.toBe("taken-over-after-expiry");
  });

  it("blocks a live archive-visible lease and permits deterministic takeover only after expiry", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const lockPort = new SerialLockPort();
    let now = "2026-10-04T17:00:00.000Z";

    await filesystem.ensureDirectory("_coordination");
    await filesystem.writeChunks(
      ARCHIVE_MUTATION_LEASE_PATH,
      [
        new TextEncoder().encode(
          JSON.stringify({
            schemaVersion: 1,
            coordinatorVersion: "t052-1",
            archiveUuid: "archive-t052",
            leaseId: "external-live",
            nonce: "nonce-external",
            ownerKind: "external-harness",
            ownerId: "external-writer",
            runOrCommitId: "commit-external",
            state: "ACTIVE",
            acquiredAt:
              "2026-10-04T16:59:00.000Z",
            renewedAt:
              "2026-10-04T16:59:30.000Z",
            expiresAt:
              "2026-10-04T17:01:00.000Z",
            releasedAt: null,
            expectedBase: OLD_BASE,
          }) + "\n",
        ),
      ],
    );

    const liveLeaseBytes =
      memory.getFile(
        ARCHIVE_MUTATION_LEASE_PATH,
      );
    if (liveLeaseBytes === undefined) {
      throw new Error("seeded live lease missing");
    }
    memory.setFile(
      ARCHIVE_MUTATION_LEASE_PATH + ".next",
      liveLeaseBytes,
    );

    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "external-harness",
        ownerId: "takeover-writer",
        runOrCommitId: "commit-takeover",
        lockPort,
        observeAcceptedBase:
          async () => OLD_BASE,
        now: () => now,
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "takeover-lease",
        nonceFactory: () =>
          "nonce-takeover",
      });

    await expect(
      coordinator.runExclusive(
        OLD_BASE,
        async () => "blocked",
      ),
    ).rejects.toMatchObject({
      code: "LEASE_HELD",
    });
    expect(
      await filesystem.fileExists(
        ARCHIVE_MUTATION_LEASE_PATH + ".next",
      ),
    ).toBe(true);

    now = "2026-10-04T17:02:00.000Z";
    await expect(
      coordinator.runExclusive(
        OLD_BASE,
        async ({ guard }) => {
          const observed =
            await guard.observeAcceptedBase(
              fakeTransactionInput(),
            );
          expect(
            observed.writerCoordinationValidated,
          ).toBe(true);
          return "taken-over";
        },
      ),
    ).resolves.toBe("taken-over");

    const lease = await readLease(filesystem);
    expect(lease).toMatchObject({
      ownerKind: "external-harness",
      ownerId: "takeover-writer",
      runOrCommitId: "commit-takeover",
      nonce: "nonce-takeover",
      leaseId: "takeover-lease",
      state: "RELEASED",
      releasedAt:
        "2026-10-04T17:02:00.000Z",
      staleTakeoverAt:
        "2026-10-04T17:02:00.000Z",
      previousLeaseId: "external-live",
      previousOwnerId: "external-writer",
    });
  });

  it("detects lease theft before a transaction guard can authorize promotion", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const lockPort = new SerialLockPort();
    let now = "2026-10-04T18:00:00.000Z";

    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "browser",
        ownerId: "writer-a",
        runOrCommitId: "run-a",
        lockPort,
        observeAcceptedBase:
          async () => OLD_BASE,
        now: () => now,
        leaseDurationMs: 60_000,
        leaseIdFactory: () => "lease-a",
        nonceFactory: () => "nonce-a",
      });

    await expect(
      coordinator.runExclusive(
        OLD_BASE,
        async ({ guard }) => {
          now =
            "2026-10-04T18:00:05.000Z";
          await filesystem.writeChunks(
            ARCHIVE_MUTATION_LEASE_PATH,
            [
              new TextEncoder().encode(
                JSON.stringify({
                  schemaVersion: 1,
                  coordinatorVersion: "t052-1",
                  archiveUuid: "archive-t052",
                  leaseId: "lease-b",
                  nonce: "nonce-b",
                  ownerKind: "browser",
                  ownerId: "writer-b",
                  runOrCommitId: "run-b",
                  state: "ACTIVE",
                  acquiredAt:
                    "2026-10-04T18:00:04.000Z",
                  renewedAt:
                    "2026-10-04T18:00:04.000Z",
                  expiresAt:
                    "2026-10-04T18:01:04.000Z",
                  releasedAt: null,
                  expectedBase: OLD_BASE,
                }) + "\n",
              ),
            ],
          );

          await guard.observeAcceptedBase(
            fakeTransactionInput(),
          );
          return "should-not-pass";
        },
      ),
    ).rejects.toMatchObject({
      code: "LEASE_LOST",
    });

    const lease = await readLease(filesystem);
    expect(lease).toMatchObject({
      ownerId: "writer-b",
      leaseId: "lease-b",
      state: "ACTIVE",
    });
  });

  it("blocks an unexpired lease from the same owner when it belongs to a different run", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    let now = "2026-10-05T00:00:00.000Z";

    const first = createArchiveMutationCoordinator({
      filesystem,
      archiveUuid: "archive-t052",
      ownerKind: "external-harness",
      ownerId: "shared-owner",
      runOrCommitId: "run-first",
      lockPort: new ImmediateLockPort(),
      observeAcceptedBase: async () => OLD_BASE,
      now: () => now,
      leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-first",
      nonceFactory: () => "nonce-first",
    });
    const second = createArchiveMutationCoordinator({
      filesystem,
      archiveUuid: "archive-t052",
      ownerKind: "external-harness",
      ownerId: "shared-owner",
      runOrCommitId: "run-second",
      lockPort: new ImmediateLockPort(),
      observeAcceptedBase: async () => OLD_BASE,
      now: () => now,
      leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-second",
      nonceFactory: () => "nonce-second",
    });

    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstEntered!: () => void;
    const entered = new Promise<void>((resolve) => {
      firstEntered = resolve;
    });

    const firstRun = first.runExclusive(
      OLD_BASE,
      async () => {
        firstEntered();
        await firstGate;
        return "first";
      },
    );
    await entered;

    let secondActionCalled = false;
    const secondOutcome = await second
      .runExclusive(
        OLD_BASE,
        async () => {
          secondActionCalled = true;
          return "second";
        },
      )
      .then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({
          ok: false as const,
          error,
        }),
      );

    releaseFirst();
    await firstRun.catch(() => undefined);

    expect(secondActionCalled).toBe(false);
    expect(secondOutcome.ok).toBe(false);
    if (secondOutcome.ok) {
      throw new Error(
        "same-owner different-run contender unexpectedly acquired the live lease",
      );
    }
    expect(secondOutcome.error).toMatchObject({
      code: "LEASE_HELD",
    });
  });

  it("serializes same-archive contenders and rejects a stale second run before its mutation action starts", async () => {
    const memory =
      new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    const sharedBrowserLock =
      new SerialLockPort();
    let acceptedBase =
      OLD_BASE;

    const first =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid:
          "archive-cross-tab",
        ownerKind: "browser",
        ownerId: "tab-a",
        runOrCommitId: "run-a",
        lockPort:
          sharedBrowserLock,
        observeAcceptedBase:
          async () =>
            acceptedBase,
        now: () =>
          "2026-10-10T01:00:00.000Z",
        leaseDurationMs: 60_000,
        leaseIdFactory:
          () => "lease-tab-a",
        nonceFactory:
          () => "nonce-tab-a",
      });
    const second =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid:
          "archive-cross-tab",
        ownerKind: "browser",
        ownerId: "tab-b",
        runOrCommitId: "run-b",
        lockPort:
          sharedBrowserLock,
        observeAcceptedBase:
          async () =>
            acceptedBase,
        now: () =>
          "2026-10-10T01:00:00.000Z",
        leaseDurationMs: 60_000,
        leaseIdFactory:
          () => "lease-tab-b",
        nonceFactory:
          () => "nonce-tab-b",
      });

    let firstEntered!: () => void;
    const firstStarted =
      new Promise<void>(
        (resolve) => {
          firstEntered = resolve;
        },
      );
    let releaseFirst!: () => void;
    const firstGate =
      new Promise<void>(
        (resolve) => {
          releaseFirst = resolve;
        },
      );

    const firstRun =
      first.runExclusive(
        OLD_BASE,
        async () => {
          firstEntered();
          await firstGate;
          acceptedBase =
            NEW_BASE;
          return "first-created";
        },
      );
    await firstStarted;

    let secondActionCalled =
      false;
    const secondRun =
      second.runExclusive(
        OLD_BASE,
        async () => {
          secondActionCalled =
            true;
          return "second-created";
        },
      );

    releaseFirst();
    await expect(
      firstRun,
    ).resolves.toBe(
      "first-created",
    );
    await expect(
      secondRun,
    ).rejects.toMatchObject({
      code: "STALE_BASE",
    });
    expect(
      secondActionCalled,
    ).toBe(false);
  });

  it("cannot let an in-flight heartbeat resurrect an ACTIVE lease after runExclusive releases", async () => {
    const memory = new MemoryFileSystemAccess();
    const baseFilesystem =
      new FileSystemAccessArchiveAdapter(memory.root);
    const filesystem =
      new RenewalBlockingFileSystem(baseFilesystem);
    let now = "2026-10-05T00:10:00.000Z";

    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerKind: "external-harness",
        ownerId: "heartbeat-owner",
        runOrCommitId: "heartbeat-run",
        lockPort: new ImmediateLockPort(),
        observeAcceptedBase: async () => OLD_BASE,
        now: () => now,
        leaseDurationMs: 5_000,
        renewIntervalMs: 1_000,
        leaseIdFactory: () => "heartbeat-lease",
        nonceFactory: () => "heartbeat-nonce",
      });

    let releaseAction!: () => void;
    const actionGate = new Promise<void>((resolve) => {
      releaseAction = resolve;
    });

    let actionEntered!: () => void;
    const actionStarted = new Promise<void>((resolve) => {
      actionEntered = resolve;
    });
    const run = coordinator.runExclusive(
      OLD_BASE,
      async () => {
        actionEntered();
        await actionGate;
        return "done";
      },
    );

    await actionStarted;
    now = "2026-10-05T00:10:01.000Z";
    await filesystem.heartbeatWriteStarted;

    releaseAction();
    await new Promise<void>((resolve) =>
      setTimeout(resolve, 25),
    );

    filesystem.allowHeartbeatWrite();
    await expect(run).resolves.toBe("done");

    const lease = await readLease(baseFilesystem);
    expect(lease).toMatchObject({
      ownerId: "heartbeat-owner",
      runOrCommitId: "heartbeat-run",
      leaseId: "heartbeat-lease",
      state: "RELEASED",
    });
    expect(
      filesystem.releasedBeforeHeartbeatFinished,
    ).toBe(false);
  });

  it("preserves the primary mutation error when lease cleanup also fails", async () => {
    const memory =
      new MemoryFileSystemAccess();
    const filesystem =
      new ReleaseFailingArchiveFileSystem(
        memory.root,
      );
    const primaryError =
      new Error(
        "primary mutation failed",
      );
    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        lockPort:
          new ImmediateLockPort(),
        archiveUuid:
          "archive-primary-error",
        ownerKind: "browser",
        ownerId:
          "owner-primary-error",
        runOrCommitId:
          "commit-primary-error",
        leaseDurationMs: 60_000,
        now: (() => {
          let tick = 0;
          return () =>
            new Date(
              Date.UTC(
                2026,
                9,
                9,
                18,
                0,
                tick++,
              ),
            ).toISOString();
        })(),
        observeAcceptedBase:
          async () => OLD_BASE,
      });

    let caught: unknown = null;
    try {
      await coordinator.runExclusive(
        OLD_BASE,
        async () => {
          throw primaryError;
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBe(
      primaryError,
    );
    expect(
      (
        caught as Error & {
          archiveMutationCleanupFailure?:
            unknown;
        }
      )
        .archiveMutationCleanupFailure,
    ).toBe(
      filesystem.releaseFailure,
    );
  });

});

describe("R8 lease field validation (mutation gap)", () => {
  const seed = (extra: Record<string, unknown>) => ({
    schemaVersion: 1, coordinatorVersion: "t052-1", archiveUuid: "archive-t052", leaseId: "external-live", nonce: "nonce-external",
    ownerKind: "external-harness", ownerId: "external-writer", runOrCommitId: "commit-external", state: "RELEASED",
    acquiredAt: "2026-10-04T16:59:00.000Z", renewedAt: "2026-10-04T16:59:30.000Z", expiresAt: "2026-10-04T17:01:00.000Z",
    releasedAt: "2026-10-04T16:59:40.000Z", expectedBase: OLD_BASE, ...extra,
  });
  async function attempt(extra: Record<string, unknown>) {
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    await filesystem.ensureDirectory("_coordination");
    await filesystem.writeChunks(ARCHIVE_MUTATION_LEASE_PATH, [new TextEncoder().encode(JSON.stringify(seed(extra)) + "\n")]);
    const coordinator = createArchiveMutationCoordinator({
      filesystem, archiveUuid: "archive-t052", ownerKind: "browser", ownerId: "w", runOrCommitId: "r", lockPort: new ImmediateLockPort(),
      observeAcceptedBase: async () => OLD_BASE, now: () => "2026-10-04T17:05:00.000Z", leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-new", nonceFactory: () => "nonce-new",
    });
    return coordinator.runExclusive(OLD_BASE, async () => "ran");
  }
  it("a released lease with well-formed optional fields can be taken; a non-string staleTakeoverAt is corrupt", async () => {
    await expect(attempt({ staleTakeoverAt: null, previousLeaseId: "p", previousOwnerId: null })).resolves.toBe("ran");
    await expect(attempt({ staleTakeoverAt: 5, previousLeaseId: "p" })).rejects.toMatchObject({ code: "CORRUPT_LEASE" });
    await expect(attempt({ previousLeaseId: 5 })).rejects.toMatchObject({ code: "CORRUPT_LEASE" });
  });
});
