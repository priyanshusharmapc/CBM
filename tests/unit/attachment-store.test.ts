import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { describe, expect, it } from "vitest";

import {
  CONTENT_ADDRESSED_ASSET_STORE_ROOT,
  applyAcceptedAttachmentIndexBinding,
  readAcceptedAttachment,
  storeAcceptedAttachment,
} from "../../src/archive/attachment-store.js";
import {
  attachmentLogicalIdentity,
  deriveAttachmentFallbackIdentity,
} from "../../src/domain/attachment-identity.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const BYTES_A = new Uint8Array([1, 2, 3]);
const BYTES_B = new Uint8Array([4, 5, 6]);
const HASH_A = sha256Bytes(BYTES_A);
const HASH_B = sha256Bytes(BYTES_B);
const RAW_1 = "1".repeat(64);
const RAW_2 = "2".repeat(64);

async function sqlite(): Promise<SqliteRuntimePort> {
  return (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
}

function seedRevision(
  database: SqliteDatabasePort,
  revisionNumber: number,
): void {
  if (revisionNumber === 1) {
    execute(
      database,
      `INSERT INTO conversations(
       conversation_id,
       project_id,
       display_title,
       canonical_relpath,
       source_scope,
       current_revision,
       current_raw_sha256,
       current_normalized_sha256,
       completeness_state,
       status,
       first_archived_at,
       last_checked_at,
       last_accepted_at,
       sync_check_count,
       increment_count,
       repair_count,
       rejected_candidate_count
     ) VALUES(
       'conversation-assets',
       NULL,
       'Attachment Test',
       'General/Attachment Test/',
       'general',
       2,
       ?1,
       NULL,
       'COMPLETE',
       'ACCEPTED',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       1, 1, 0, 0
     )`,
      [RAW_2],
    );
  }

  execute(
    database,
    `INSERT INTO conversation_revisions(
       conversation_id,
       revision_no,
       accepted_at,
       source_observed_at,
       raw_relpath,
       raw_sha256,
       source_fingerprint,
       source_class,
       completeness_state,
       message_count,
       exchange_count,
       asset_count,
       previous_raw_sha256,
       acceptance_class,
       acceptance_reason,
       run_id,
       is_current
     ) VALUES(
       'conversation-assets',
       ?1,
       '2026-10-04T00:00:00.000Z',
       '2026-10-04T00:00:00.000Z',
       'General/Attachment Test/Raw Conversation.json',
       ?2,
       ?3,
       'STRUCTURED_COMPLETE',
       'COMPLETE',
       2,
       1,
       1,
       ?4,
       'strict continuation',
       'attachment qualification',
       NULL,
       ?5
     )`,
    [
      revisionNumber,
      revisionNumber === 1 ? RAW_1 : RAW_2,
      "fingerprint-" + revisionNumber,
      revisionNumber === 1 ? null : RAW_1,
      revisionNumber === 2 ? 1 : 0,
    ],
  );
}

async function seededDatabase(
  runtime: SqliteRuntimePort,
): Promise<SqliteDatabasePort> {
  const database = openTransientSqliteDatabase(runtime);
  initializeArchiveIndex(database, {
    archiveUuid: "archive-t009",
    now: "2026-10-04T00:00:00.000Z",
  });
  seedRevision(database, 1);
  seedRevision(database, 2);
  return database;
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    conversationId: "conversation-assets",
    revisionNumber: 1,
    providerId: "provider-file-1",
    originalFilename: "report.pdf",
    mimeType: "application/pdf",
    byteSize: 3,
    sha256: HASH_A,
    logicalRelpath:
      "General/Attachment Test/Attachments/attachment_report.pdf",
    stagedPath: "_transactions/asset-1/report.pdf",
    physicalDeduplication: false,
    firstSeenAt: "2026-10-04T00:01:00.000Z",
    role: "attachment",
    sourceMessageId: "message-1",
    sourceEventPath: null,
    occurrenceOrdinal: 0,
    ...overrides,
  };
}

describe("T009 immutable attachment identity and physical store", () => {
  it("keeps same-name attachments with different provider IDs logically distinct", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile("_transactions/asset-1/report.pdf", new Uint8Array([1, 2, 3]));
    memory.setFile("_transactions/asset-2/report.pdf", new Uint8Array([4, 5, 6]));

    try {
      const first = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput(),
      );
      const second = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput({
          providerId: "provider-file-2",
          sha256: HASH_B,
          stagedPath: "_transactions/asset-2/report.pdf",
          logicalRelpath:
            "General/Attachment Test/Attachments/attachment_report (Version 2).pdf",
          sourceMessageId: "message-2",
        }),
      );

      expect(first.attachment.assetId).toBe(
        "provider:provider-file-1",
      );
      expect(second.attachment.assetId).toBe(
        "provider:provider-file-2",
      );
      expect(first.attachment.displayName).toBe("report.pdf");
      expect(second.attachment.displayName).toBe("report.pdf");
      expect(first.attachment.relpath).not.toBe(
        second.attachment.relpath,
      );
      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM assets",
        )[0]?.count,
      ).toBe(2);
    } finally {
      database.close();
    }
  });

  it("reuses the same immutable provider attachment across accepted revisions", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile("_transactions/asset-1/report.pdf", new Uint8Array([1, 2, 3]));
    memory.setFile("_transactions/asset-2/report.pdf", new Uint8Array([1, 2, 3]));

    try {
      const first = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput(),
      );
      const second = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput({
          revisionNumber: 2,
          stagedPath: "_transactions/asset-2/report.pdf",
          firstSeenAt: "2026-10-04T00:02:00.000Z",
        }),
      );

      expect(first.disposition).toBe(
        "stored-new-logical-and-physical",
      );
      expect(second.disposition).toBe("reused-logical");
      expect(second.physicalBytesCreated).toBe(false);
      expect(second.attachment.relpath).toBe(
        first.attachment.relpath,
      );
      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM assets",
        )[0]?.count,
      ).toBe(1);
      expect(
        queryRows<{ revision_no: number }>(
          database,
          `SELECT revision_no
           FROM conversation_assets
           WHERE asset_id = 'provider:provider-file-1'
           ORDER BY revision_no`,
        ),
      ).toEqual([{ revision_no: 1 }, { revision_no: 2 }]);
    } finally {
      database.close();
    }
  });

  it("does not delete accepted bytes when a later revision cannot retrieve the attachment again", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile("_transactions/asset-1/report.pdf", new Uint8Array([1, 2, 3]));

    try {
      const first = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput(),
      );
      const second = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput({
          revisionNumber: 2,
          stagedPath: null,
          firstSeenAt: "2026-10-04T00:03:00.000Z",
        }),
      );

      expect(second.disposition).toBe(
        "reused-logical-without-retrieval",
      );
      expect(memory.getFile(first.attachment.relpath)).toEqual(
        new Uint8Array([1, 2, 3]),
      );
      expect(
        queryRows<{ revision_no: number }>(
          database,
          `SELECT revision_no
           FROM conversation_assets
           WHERE asset_id = 'provider:provider-file-1'
           ORDER BY revision_no`,
        ),
      ).toEqual([{ revision_no: 1 }, { revision_no: 2 }]);
    } finally {
      database.close();
    }
  });

  it("rejects same-size staged bytes whose digest does not match the claimed SHA-256", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile(
      "_transactions/asset-wrong-digest/report.pdf",
      BYTES_A,
    );

    try {
      await expect(
        storeAcceptedAttachment(
          database,
          filesystem,
          baseInput({
            providerId: "provider-wrong-digest",
            sha256: HASH_B,
            stagedPath:
              "_transactions/asset-wrong-digest/report.pdf",
            logicalRelpath:
              "General/Attachment Test/Attachments/attachment_wrong.pdf",
          }),
        ),
      ).rejects.toMatchObject({
        code: "STAGED_BYTES_MISMATCH",
      });

      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM assets WHERE provider_id = 'provider-wrong-digest'",
        )[0]?.count,
      ).toBe(0);
    } finally {
      database.close();
    }
  });

  it("surfaces same-provider-ID hash drift without overwriting accepted bytes or creating a new revisioned asset", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile("_transactions/asset-1/report.pdf", new Uint8Array([1, 2, 3]));
    memory.setFile("_transactions/asset-drift/report.pdf", new Uint8Array([7, 8, 9]));

    try {
      const first = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput(),
      );

      await expect(
        storeAcceptedAttachment(
          database,
          filesystem,
          baseInput({
            revisionNumber: 2,
            sha256: HASH_B,
            stagedPath:
              "_transactions/asset-drift/report.pdf",
            firstSeenAt: "2026-10-04T00:04:00.000Z",
          }),
        ),
      ).rejects.toMatchObject({ code: "HASH_DRIFT" });

      expect(memory.getFile(first.attachment.relpath)).toEqual(
        new Uint8Array([1, 2, 3]),
      );
      expect(
        readAcceptedAttachment(
          database,
          "provider:provider-file-1",
        ),
      ).toMatchObject({
        sha256: HASH_A,
        integrityState: "HASH_DRIFT",
      });
      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM assets",
        )[0]?.count,
      ).toBe(1);
      expect(
        queryRows<{ count: number }>(
          database,
          "SELECT COUNT(*) AS count FROM conversation_assets WHERE revision_no = 2",
        )[0]?.count,
      ).toBe(0);
    } finally {
      database.close();
    }
  });

  it("optionally deduplicates physical bytes by SHA-256 while retaining distinct logical provider identities", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    memory.setFile("_transactions/asset-1/report.pdf", new Uint8Array([1, 2, 3]));
    memory.setFile("_transactions/asset-2/copy.pdf", new Uint8Array([1, 2, 3]));

    try {
      const first = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput({
          physicalDeduplication: true,
        }),
      );
      const second = await storeAcceptedAttachment(
        database,
        filesystem,
        baseInput({
          providerId: "provider-file-2",
          originalFilename: "copy.pdf",
          logicalRelpath:
            "General/Attachment Test/Attachments/attachment_copy.pdf",
          stagedPath: "_transactions/asset-2/copy.pdf",
          physicalDeduplication: true,
          sourceMessageId: "message-2",
        }),
      );

      expect(first.physicalBytesCreated).toBe(true);
      expect(second.physicalBytesCreated).toBe(false);
      expect(second.disposition).toBe(
        "stored-new-logical-reused-physical",
      );
      expect(first.attachment.assetId).not.toBe(
        second.attachment.assetId,
      );
      expect(first.attachment.relpath).toBe(
        second.attachment.relpath,
      );
      expect(first.attachment.relpath).toBe(
        CONTENT_ADDRESSED_ASSET_STORE_ROOT +
          "/" +
          HASH_A.slice(0, 2) +
          "/" +
          HASH_A +
          ".blob",
      );
    } finally {
      database.close();
    }
  });

  it("derives stable fallback identity from source context without URLs or browser-private state", async () => {
    const input = {
      conversationId: "conversation-assets",
      sourceMessageId: null,
      sourceEventPath: "mapping/node-5/content/part-2",
      occurrenceOrdinal: 1,
      originalFilename: " résumé.pdf ",
      mimeType: "Application/PDF",
      byteSize: 3,
      contentSha256: HASH_A,
    };

    const first =
      await deriveAttachmentFallbackIdentity(input);
    const second =
      await deriveAttachmentFallbackIdentity(input);
    const logical = await attachmentLogicalIdentity({
      fallback: input,
    });
    const changedContext =
      await deriveAttachmentFallbackIdentity({
        ...input,
        occurrenceOrdinal: 2,
      });

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
    expect(changedContext).not.toBe(first);
    expect(logical).toEqual({
      assetId: "fallback:" + first,
      providerId: null,
      fallbackIdentity: first,
    });
  });
});

describe("R8 applyAcceptedAttachmentIndexBinding", () => {
  it("creates a new asset row from a candidate index binding and returns it", async () => {
    const runtime = await sqlite();
    const database = await seededDatabase(runtime);
    try {
      const logicalIdentity = await attachmentLogicalIdentity({ providerId: "provider-file-9" });
      const applied = applyAcceptedAttachmentIndexBinding(database, {
        conversationId: "conversation-assets", revisionNumber: 1, providerId: "provider-file-9",
        originalFilename: "report.pdf", mimeType: "application/pdf", byteSize: 3, sha256: HASH_A,
        relpath: "General/Attachment Test/Attachments/attachment_report.pdf", firstSeenAt: "2026-10-04T00:01:00.000Z",
        role: "attachment", sourceMessageId: "message-1", occurrenceOrdinal: 0, logicalIdentity,
      });
      expect(applied.assetCreated).toBe(true);
      expect(applied.relationCreated).toBe(true);
      expect(applied.attachment.assetId).toBe("provider:provider-file-9");
      expect(applied.attachment.relpath).toBe("General/Attachment Test/Attachments/attachment_report.pdf");
      expect(queryRows<{ count: number }>(database, "SELECT COUNT(*) AS count FROM assets")[0]?.count).toBe(1);
    } finally {
      database.close();
    }
  });

  it("does not collapse same bytes under two provider ids, and does not rename a legacy path", () => {
    const runtimePromise = sqlite();
    return runtimePromise.then(async (runtime) => {
      const database = await seededDatabase(runtime);
      try {
        const firstIdentity = await attachmentLogicalIdentity({ providerId: "provider-same-bytes-1" });
        const secondIdentity = await attachmentLogicalIdentity({ providerId: "provider-same-bytes-2" });
        const legacyIdentity = await attachmentLogicalIdentity({ providerId: "provider-legacy" });
        const shared = {
          conversationId: "conversation-assets",
          revisionNumber: 1,
          mimeType: "text/plain",
          byteSize: 3,
          sha256: HASH_A,
          firstSeenAt: "2026-10-04T00:01:00.000Z",
          role: "attachment",
          sourceMessageId: null,
          sourceEventPath: null,
          occurrenceOrdinal: 0,
        } as const;
        const first = applyAcceptedAttachmentIndexBinding(database, {
          ...shared,
          providerId: "provider-same-bytes-1",
          originalFilename: "notes.txt",
          relpath: "General/Attachment Test/Attachments/notes.txt",
          logicalIdentity: firstIdentity,
        });
        const second = applyAcceptedAttachmentIndexBinding(database, {
          ...shared,
          providerId: "provider-same-bytes-2",
          originalFilename: "notes.txt",
          relpath: "General/Attachment Test/Attachments/notes (2).txt",
          sourceMessageId: "message-2",
          occurrenceOrdinal: 1,
          logicalIdentity: secondIdentity,
        });
        const legacy = applyAcceptedAttachmentIndexBinding(database, {
          ...shared,
          providerId: "provider-legacy",
          originalFilename: "notes.txt",
          relpath: "General/Attachment Test/Attachments/attachment_notes.txt",
          logicalIdentity: legacyIdentity,
        });
        const reread = applyAcceptedAttachmentIndexBinding(database, {
          ...shared,
          providerId: "provider-legacy",
          originalFilename: "notes.txt",
          relpath: "General/Attachment Test/Attachments/attachment_notes.txt",
          logicalIdentity: legacyIdentity,
        });
        expect(first.attachment.assetId).not.toBe(second.attachment.assetId);
        expect(first.attachment.sha256).toBe(second.attachment.sha256);
        expect(first.attachment.relpath).toBe("General/Attachment Test/Attachments/notes.txt");
        expect(second.attachment.relpath).toBe("General/Attachment Test/Attachments/notes (2).txt");
        expect(legacy.attachment.relpath).toBe("General/Attachment Test/Attachments/attachment_notes.txt");
        expect(reread.assetCreated).toBe(false);
        expect(reread.attachment.relpath).toBe(legacy.attachment.relpath);
        expect(queryRows<{ count: number }>(database, "SELECT COUNT(*) AS count FROM assets")[0]?.count).toBe(3);
      } finally {
        database.close();
      }
    });
  });
});
