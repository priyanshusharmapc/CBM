import { describe, expect, it } from "vitest";

import {
  ARCHIVE_MUTATION_LEASE_PATH,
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
      ownerId: "writer-a",
      lockPort,
      observeAcceptedBase: async () => base,
      now: () => now,
      leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-a",
    });
    const second = createArchiveMutationCoordinator({
      filesystem,
      archiveUuid: "archive-t052",
      ownerId: "writer-b",
      lockPort,
      observeAcceptedBase: async () => base,
      now: () => now,
      leaseDurationMs: 60_000,
      leaseIdFactory: () => "lease-b",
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
      ownerId: "writer-a",
      leaseId: "lease-a",
      state: "RELEASED",
    });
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
            ownerId: "external-writer",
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

    const coordinator =
      createArchiveMutationCoordinator({
        filesystem,
        archiveUuid: "archive-t052",
        ownerId: "takeover-writer",
        lockPort,
        observeAcceptedBase:
          async () => OLD_BASE,
        now: () => now,
        leaseDurationMs: 60_000,
        leaseIdFactory: () =>
          "takeover-lease",
      });

    await expect(
      coordinator.runExclusive(
        OLD_BASE,
        async () => "blocked",
      ),
    ).rejects.toMatchObject({
      code: "LEASE_HELD",
    });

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
      ownerId: "takeover-writer",
      leaseId: "takeover-lease",
      state: "RELEASED",
      releasedAt:
        "2026-10-04T17:02:00.000Z",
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
        ownerId: "writer-a",
        lockPort,
        observeAcceptedBase:
          async () => OLD_BASE,
        now: () => now,
        leaseDurationMs: 60_000,
        leaseIdFactory: () => "lease-a",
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
                  ownerId: "writer-b",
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
});
