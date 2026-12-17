import { readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "../../src/index/archive-index.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  forensicRunSummaryPath,
  openForensicLogger,
} from "../../src/logging/forensic-logger.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("cbm-debug", "diagnostics");
    window.history.replaceState(null, "", url.href);
  });
});

async function confirmReview(
  page: Page,
): Promise<void> {
  await page
    .locator("[data-cbm-preflight-confirm]")
    .click();
}

async function openForegroundManager(
  page: Page,
): Promise<void> {
  const launcher = page.getByRole("button", {
    name: /^(Open|Minimize) ChatGPT Backup Manager$/,
  });
  if (
    (await launcher.getAttribute("aria-expanded")) !==
    "true"
  ) {
    await launcher.click();
  }
}

async function expectWorkflowStatusWithDiagnostics(
  page: Page,
  status:
    ReturnType<Page["locator"]>,
  expected: string,
  timeout = 30_000,
): Promise<void> {
  try {
    await expect(status)
      .toContainText(
        expected,
        { timeout },
      );
  } catch (error) {
    const diagnostics =
      await page.evaluate(
        () => {
          const api =
            (
              window as Window & {
                __CBM_DIAGNOSTICS__?: {
                  readonly snapshot: () =>
                    readonly unknown[];
                  readonly stats: () =>
                    unknown;
                };
              }
            )
              .__CBM_DIAGNOSTICS__;
          return {
            stats:
              api?.stats() ??
              null,
            recent:
              api?.snapshot()
                .slice(-120) ??
              [],
          };
        },
      );
    throw new Error(
      (error instanceof Error
        ? error.message
        : String(error)) +
        "\nOperational diagnostics:\n" +
        JSON.stringify(
          diagnostics,
          null,
          2,
        ),
    );
  }
}

function hostHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Production entrypoint qualification</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; min-height: 100%; }
  body { font-family: system-ui, sans-serif; }
  [data-testid="sidebar"] {
    border-right: 1px solid #aaa;
    bottom: 0;
    left: 0;
    position: fixed;
    top: 0;
    width: 260px;
  }
  #profile {
    bottom: 12px;
    left: 8px;
    position: absolute;
    right: 8px;
  }
  [data-testid="sidebar-profile-section"] {
    min-height: 38px;
    width: 100%;
  }
  main { margin-left: 260px; padding: 24px; }
</style>
</head>
<body>
<aside data-testid="sidebar" aria-label="Chat history">
  <strong>Production-entrypoint synthetic ChatGPT</strong>
  <div id="profile">
    <button data-testid="sidebar-profile-section" type="button">Account</button>
  </div>
</aside>
<main>
  <h1>Isolated production entrypoint target</h1>
  <p>No personal ChatGPT account is used.</p>
</main>
</body>
</html>`;
}

function officialExportFixture(): string {
  return JSON.stringify([
    {
      id: "entrypoint-conv",
      conversation_id: "entrypoint-conv",
      title: "Production entrypoint import",
      create_time: 1_700_000_000,
      update_time: 1_700_000_010,
      current_node: "assistant",
      mapping: {
        root: {
          id: "root",
          message: null,
          parent: null,
          children: ["user"],
        },
        user: {
          id: "user",
          parent: "root",
          children: ["assistant"],
          message: {
            id: "msg-user",
            author: { role: "user", metadata: {} },
            create_time: 1_700_000_000,
            content: {
              content_type: "multimodal_text",
              parts: [
                "Hello",
                {
                  content_type: "file_attachment",
                  asset_pointer: "file-service://asset-1",
                  name: "note.txt",
                  mime_type: "text/plain",
                },
              ],
            },
          },
        },
        assistant: {
          id: "assistant",
          parent: "user",
          children: [],
          message: {
            id: "msg-assistant",
            author: { role: "assistant", metadata: {} },
            create_time: 1_700_000_010,
            content: {
              content_type: "text",
              parts: ["Hi"],
            },
          },
        },
      },
    },
  ]);
}

function collisionExportFixture(
  conversationId: string,
  assistantText: string,
): string {
  return JSON.stringify([
    {
      id: conversationId,
      conversation_id:
        conversationId,
      title:
        "Production entrypoint import",
      create_time:
        1_700_001_000,
      update_time:
        1_700_001_010,
      current_node:
        conversationId +
        "-assistant",
      mapping: {
        [conversationId +
        "-root"]: {
          id:
            conversationId +
            "-root",
          message: null,
          parent: null,
          children: [
            conversationId +
              "-user",
          ],
        },
        [conversationId +
        "-user"]: {
          id:
            conversationId +
            "-user",
          parent:
            conversationId +
            "-root",
          children: [
            conversationId +
              "-assistant",
          ],
          message: {
            id:
              conversationId +
              "-msg-user",
            author: {
              role: "user",
              metadata: {},
            },
            create_time:
              1_700_001_000,
            content: {
              content_type:
                "text",
              parts: [
                "Collision fixture",
              ],
            },
          },
        },
        [conversationId +
        "-assistant"]: {
          id:
            conversationId +
            "-assistant",
          parent:
            conversationId +
            "-user",
          children: [],
          message: {
            id:
              conversationId +
              "-msg-assistant",
            author: {
              role: "assistant",
              metadata: {},
            },
            create_time:
              1_700_001_010,
            content: {
              content_type:
                "text",
              parts: [
                assistantText,
              ],
            },
          },
        },
      },
    },
  ]);
}

function crc32(
  bytes: Buffer,
): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (
      let bit = 0;
      bit < 8;
      bit += 1
    ) {
      crc =
        (crc >>> 1) ^
        ((crc & 1) === 0
          ? 0
          : 0xedb88320);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function storedZip(
  entries: readonly {
    readonly name: string;
    readonly bytes: Buffer;
  }[],
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const name =
      Buffer.from(
        entry.name,
        "utf8",
      );
    const checksum =
      crc32(entry.bytes);

    const local =
      Buffer.alloc(30);
    local.writeUInt32LE(
      0x04034b50,
      0,
    );
    local.writeUInt16LE(
      20,
      4,
    );
    local.writeUInt16LE(
      0,
      6,
    );
    local.writeUInt16LE(
      0,
      8,
    );
    local.writeUInt16LE(
      0,
      10,
    );
    local.writeUInt16LE(
      0,
      12,
    );
    local.writeUInt32LE(
      checksum,
      14,
    );
    local.writeUInt32LE(
      entry.bytes.length,
      18,
    );
    local.writeUInt32LE(
      entry.bytes.length,
      22,
    );
    local.writeUInt16LE(
      name.length,
      26,
    );
    local.writeUInt16LE(
      0,
      28,
    );
    localParts.push(
      local,
      name,
      entry.bytes,
    );

    const central =
      Buffer.alloc(46);
    central.writeUInt32LE(
      0x02014b50,
      0,
    );
    central.writeUInt16LE(
      20,
      4,
    );
    central.writeUInt16LE(
      20,
      6,
    );
    central.writeUInt16LE(
      0,
      8,
    );
    central.writeUInt16LE(
      0,
      10,
    );
    central.writeUInt16LE(
      0,
      12,
    );
    central.writeUInt16LE(
      0,
      14,
    );
    central.writeUInt32LE(
      checksum,
      16,
    );
    central.writeUInt32LE(
      entry.bytes.length,
      20,
    );
    central.writeUInt32LE(
      entry.bytes.length,
      24,
    );
    central.writeUInt16LE(
      name.length,
      28,
    );
    central.writeUInt16LE(
      0,
      30,
    );
    central.writeUInt16LE(
      0,
      32,
    );
    central.writeUInt16LE(
      0,
      34,
    );
    central.writeUInt16LE(
      0,
      36,
    );
    central.writeUInt32LE(
      0,
      38,
    );
    central.writeUInt32LE(
      localOffset,
      42,
    );
    centralParts.push(
      central,
      name,
    );

    localOffset +=
      local.length +
      name.length +
      entry.bytes.length;
  }

  const centralDirectory =
    Buffer.concat(
      centralParts,
    );
  const end =
    Buffer.alloc(22);
  end.writeUInt32LE(
    0x06054b50,
    0,
  );
  end.writeUInt16LE(
    0,
    4,
  );
  end.writeUInt16LE(
    0,
    6,
  );
  end.writeUInt16LE(
    entries.length,
    8,
  );
  end.writeUInt16LE(
    entries.length,
    10,
  );
  end.writeUInt32LE(
    centralDirectory.length,
    12,
  );
  end.writeUInt32LE(
    localOffset,
    16,
  );
  end.writeUInt16LE(
    0,
    20,
  );

  return Buffer.concat([
    ...localParts,
    centralDirectory,
    end,
  ]);
}

function officialExportZipFixture():
  Buffer {
  return storedZip([
    {
      name:
        "conversations.json",
      bytes:
        Buffer.from(
          officialExportFixture(),
          "utf8",
        ),
    },
    {
      name:
        "files/asset-1.txt",
      bytes:
        Buffer.from(
          "attachment payload",
          "utf8",
        ),
    },
  ]);
}

async function installMockArchiveFileSystem(
  page: Page,
): Promise<void> {
  await page.evaluate(() => {
    const files =
      new Map<string, Uint8Array>();
    const directories =
      new Set<string>([""]);
    const failWriteSuffixes =
      new Set<string>();
    let failPathProbeRemovals = 0;
    const pickerQueue: string[] = [];
    const pickerState = {
      count: 0,
    };

    const normalize = (
      prefix: string,
      name: string,
    ): string =>
      prefix.length === 0
        ? name
        : prefix + "/" + name;

    const notFound = (
      pathValue: string,
    ): Error => {
      const error =
        new Error(
          "not found: " + pathValue,
        );
      error.name = "NotFoundError";
      return error;
    };

    class MockBlob {
      readonly bytes: Uint8Array;

      constructor(bytes: Uint8Array) {
        this.bytes = bytes.slice();
      }

      get size(): number {
        return this.bytes.byteLength;
      }

      async arrayBuffer():
        Promise<ArrayBuffer> {
        return this.bytes.slice().buffer;
      }

      slice(
        start = 0,
        end = this.size,
      ): MockBlob {
        return new MockBlob(
          this.bytes.slice(
            start,
            end,
          ),
        );
      }
    }

    class MockWritable {
      readonly path: string;
      readonly chunks:
        Uint8Array[] = [];
      aborted = false;

      constructor(pathValue: string) {
        this.path = pathValue;
      }

      async write(
        value: Uint8Array,
      ): Promise<void> {
        if (this.aborted) {
          throw new Error(
            "write after abort",
          );
        }
        if (
          Array.from(
            failWriteSuffixes,
          ).some((suffix) =>
            this.path.endsWith(
              suffix,
            ),
          )
        ) {
          throw new Error(
            "injected write failure: " +
              this.path,
          );
        }
        this.chunks.push(
          new Uint8Array(value).slice(),
        );
      }

      async close(): Promise<void> {
        const length =
          this.chunks.reduce(
            (sum, chunk) =>
              sum +
              chunk.byteLength,
            0,
          );
        const merged =
          new Uint8Array(length);
        let offset = 0;
        for (const chunk of this.chunks) {
          merged.set(
            chunk,
            offset,
          );
          offset +=
            chunk.byteLength;
        }
        files.set(
          this.path,
          merged,
        );
      }

      async abort(): Promise<void> {
        this.aborted = true;
      }
    }

    class MockFileHandle {
      readonly kind = "file" as const;
      readonly path: string;

      constructor(pathValue: string) {
        this.path = pathValue;
      }

      get name(): string {
        return (
          this.path
            .split("/")
            .at(-1) ?? ""
        );
      }

      async getFile():
        Promise<MockBlob> {
        const bytes =
          files.get(this.path);
        if (bytes === undefined) {
          throw notFound(
            this.path,
          );
        }
        return new MockBlob(
          bytes,
        );
      }

      async createWritable():
        Promise<MockWritable> {
        return new MockWritable(
          this.path,
        );
      }
    }

    class MockDirectoryHandle {
      readonly kind =
        "directory" as const;
      readonly prefix: string;

      constructor(
        prefix: string,
      ) {
        this.prefix = prefix;
      }

      get name(): string {
        return (
          this.prefix
            .split("/")
            .at(-1) ??
          "mock-archive"
        );
      }

      async *entries(): AsyncIterableIterator<
        readonly [
          string,
          MockFileHandle | MockDirectoryHandle,
        ]
      > {
        const pathPrefix =
          this.prefix.length === 0
            ? ""
            : this.prefix + "/";
        const children =
          new Map<
            string,
            MockFileHandle | MockDirectoryHandle
          >();

        for (const pathValue of directories) {
          if (!pathValue.startsWith(pathPrefix)) {
            continue;
          }
          const remainder =
            pathValue.slice(
              pathPrefix.length,
            );
          if (
            remainder.length === 0 ||
            remainder.includes("/")
          ) {
            continue;
          }
          children.set(
            remainder,
            new MockDirectoryHandle(
              pathValue,
            ),
          );
        }

        for (const pathValue of files.keys()) {
          if (!pathValue.startsWith(pathPrefix)) {
            continue;
          }
          const remainder =
            pathValue.slice(
              pathPrefix.length,
            );
          if (
            remainder.length === 0 ||
            remainder.includes("/")
          ) {
            continue;
          }
          children.set(
            remainder,
            new MockFileHandle(
              pathValue,
            ),
          );
        }

        for (
          const [name, handle] of
          [...children.entries()].sort(
            (left, right) =>
              left[0] < right[0]
                ? -1
                : left[0] > right[0]
                  ? 1
                  : 0,
          )
        ) {
          yield [
            name,
            handle,
          ] as const;
        }
      }

      async getDirectoryHandle(
        name: string,
        options: {
          readonly create?: boolean;
        } = {},
      ): Promise<MockDirectoryHandle> {
        const pathValue =
          normalize(
            this.prefix,
            name,
          );
        if (
          !directories.has(
            pathValue,
          )
        ) {
          if (
            options.create !==
            true
          ) {
            throw notFound(
              pathValue,
            );
          }
          directories.add(
            pathValue,
          );
        }
        return new MockDirectoryHandle(
          pathValue,
        );
      }

      async getFileHandle(
        name: string,
        options: {
          readonly create?: boolean;
        } = {},
      ): Promise<MockFileHandle> {
        const pathValue =
          normalize(
            this.prefix,
            name,
          );
        if (
          !files.has(pathValue)
        ) {
          if (
            options.create !==
            true
          ) {
            throw notFound(
              pathValue,
            );
          }
          files.set(
            pathValue,
            new Uint8Array(),
          );
        }
        return new MockFileHandle(
          pathValue,
        );
      }

      async removeEntry(
        name: string,
      ): Promise<void> {
        const pathValue =
          normalize(
            this.prefix,
            name,
          );
        if (
          failPathProbeRemovals > 0 &&
          pathValue.includes(
            ".cbm-path-probe-",
          )
        ) {
          failPathProbeRemovals -= 1;
          const error = new Error(
            "injected path-probe remove failure: " +
              pathValue,
          );
          error.name = "OperationError";
          throw error;
        }
        if (
          files.delete(
            pathValue,
          )
        ) {
          return;
        }
        if (
          directories.delete(
            pathValue,
          )
        ) {
          return;
        }
        throw notFound(
          pathValue,
        );
      }
    }

    const root =
      new MockDirectoryHandle("");

    Object.defineProperty(
      window,
      "showDirectoryPicker",
      {
        configurable: true,
        value: async () => {
          pickerState.count += 1;
          const prefix =
            pickerQueue.shift() ?? "";
          if (
            prefix.length === 0
          ) {
            return root;
          }
          directories.add(prefix);
          return new MockDirectoryHandle(
            prefix,
          );
        },
      },
    );

    if (
      !(
        "locks" in
        navigator
      )
    ) {
      Object.defineProperty(
        navigator,
        "locks",
        {
          configurable: true,
          value: {
            async request(
              _name: string,
              callback:
                () => unknown,
            ): Promise<unknown> {
              return callback();
            },
          },
        },
      );
    }

    (
      window as unknown as {
        __cbmMockFiles:
          Map<
            string,
            Uint8Array
          >;
        __cbmMockDirectories:
          Set<string>;
        __cbmMockFailWriteSuffixes:
          Set<string>;
      }
    ).__cbmMockFiles =
      files;
    (
      window as unknown as {
        __cbmMockDirectories:
          Set<string>;
      }
    ).__cbmMockDirectories =
      directories;
    (
      window as unknown as {
        __cbmMockFailWriteSuffixes:
          Set<string>;
      }
    ).__cbmMockFailWriteSuffixes =
      failWriteSuffixes;
    Object.defineProperty(
      window,
      "__cbmMockFailPathProbeRemovals",
      {
        configurable: true,
        get: () =>
          failPathProbeRemovals,
        set: (value: number) => {
          failPathProbeRemovals = value;
        },
      },
    );
    (
      window as unknown as {
        __cbmMockPickerQueue:
          string[];
      }
    ).__cbmMockPickerQueue =
      pickerQueue;
    (
      window as unknown as {
        __cbmMockPickerState: {
          count: number;
        };
      }
    ).__cbmMockPickerState =
      pickerState;
  });
}

// Mock archive bytes cross the page boundary as base64 text. A JSON array of
// numbers is about four times larger, and its synchronous (de)serialization
// (plus the retained trace copy) blocked the single test worker for seconds
// per transfer, which made archive-heavy tests sensitive to host contention.
async function readMockArchiveFile(
  page: Page,
  filePath: string,
): Promise<Uint8Array> {
  const encoded = await page.evaluate((key) => {
    const bytes = (
      window as unknown as {
        __cbmMockFiles: Map<string, Uint8Array>;
      }
    ).__cbmMockFiles.get(key);
    if (bytes === undefined) {
      return "";
    }
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    return btoa(binary);
  }, filePath);
  return new Uint8Array(Buffer.from(encoded, "base64"));
}

async function writeMockArchiveFile(
  page: Page,
  filePath: string,
  bytes: Uint8Array,
): Promise<void> {
  await page.evaluate(([key, encoded]) => {
    const binary = atob(encoded);
    const decoded = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      decoded[index] = binary.charCodeAt(index);
    }
    (
      window as unknown as {
        __cbmMockFiles: Map<string, Uint8Array>;
      }
    ).__cbmMockFiles.set(key, decoded);
  }, [filePath, Buffer.from(bytes).toString("base64")] as const);
}

/** Whole mock archive (every file and directory) as base64 text, for reload tests. */
async function snapshotMockArchive(page: Page): Promise<{
  readonly files: readonly (readonly [string, string])[];
  readonly directories: readonly string[];
}> {
  return page.evaluate(() => {
    const host = window as unknown as {
      __cbmMockFiles: Map<string, Uint8Array>;
      __cbmMockDirectories: Set<string>;
    };
    const encode = (bytes: Uint8Array): string => {
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      }
      return btoa(binary);
    };
    return {
      files: Array.from(host.__cbmMockFiles.entries(), ([filePath, bytes]) => [filePath, encode(bytes)] as const),
      directories: Array.from(host.__cbmMockDirectories),
    };
  });
}

/** Replaces the mock archive with a snapshot from snapshotMockArchive (byte-identical). */
async function restoreMockArchive(
  page: Page,
  snapshot: Awaited<ReturnType<typeof snapshotMockArchive>>,
  replace = true,
): Promise<void> {
  await page.evaluate(([archiveSnapshot, clear]) => {
    const host = window as unknown as {
      __cbmMockFiles: Map<string, Uint8Array>;
      __cbmMockDirectories: Set<string>;
    };
    const decode = (encoded: string): Uint8Array => {
      const binary = atob(encoded);
      const decoded = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        decoded[index] = binary.charCodeAt(index);
      }
      return decoded;
    };
    if (clear) {
      host.__cbmMockFiles.clear();
      host.__cbmMockDirectories.clear();
    }
    for (const [filePath, encoded] of archiveSnapshot.files) {
      host.__cbmMockFiles.set(filePath, decode(encoded));
    }
    for (const directory of archiveSnapshot.directories) {
      host.__cbmMockDirectories.add(directory);
    }
  }, [snapshot, replace] as const);
}

async function mutateMockArchiveIndex(
  page: Page,
  mutate: (
    database: SqliteDatabasePort,
  ) => void,
): Promise<void> {
  const bytes = await readMockArchiveFile(
    page,
    "Index/Archive Index.sqlite",
  );
  const sqlite =
    (await sqlite3InitModule()) as unknown as
      SqliteRuntimePort;
  const database =
    openTransientSqliteDatabase(
      sqlite,
      Uint8Array.from(bytes),
    );
  let exported:
    Uint8Array;
  try {
    mutate(database);
    exported =
      exportSqliteDatabase(
        sqlite,
        database,
      );
  } finally {
    database.close();
  }
  await writeMockArchiveFile(
    page,
    "Index/Archive Index.sqlite",
    exported,
  );
}

async function inspectMockArchiveIndex(
  page: Page,
): Promise<{
  readonly runs: readonly {
    readonly run_id: string;
    readonly status: string;
    readonly ended_at: string | null;
    readonly scope_json: string;
  }[];
  readonly runItems: readonly {
    readonly run_id: string;
    readonly conversation_id: string;
    readonly status: string;
    readonly attempt_count: number | bigint;
    readonly commit_id: string | null;
  }[];
  readonly problems: readonly {
    readonly run_id: string | null;
    readonly category: string;
    readonly severity: string;
    readonly state: string;
    readonly detail_json: string;
  }[];
  readonly outputs: readonly {
    readonly conversation_id: string;
    readonly revision_no: number | bigint;
    readonly output_kind: string;
    readonly relpath: string;
    readonly sha256: string;
    readonly byte_size: number | bigint;
    readonly verifier_state: string;
    readonly verified_at: string | null;
  }[];
  readonly verifications: readonly {
    readonly verification_id: string;
    readonly run_id: string | null;
    readonly verifier: string;
    readonly scope: string;
    readonly state: string;
    readonly checks_json: string;
    readonly evidence_relpath: string | null;
    readonly created_at: string;
  }[];
}> {
  const bytes = await readMockArchiveFile(
    page,
    "Index/Archive Index.sqlite",
  );
  const sqlite =
    (await sqlite3InitModule()) as unknown as
      SqliteRuntimePort;
  const database =
    openTransientSqliteDatabase(
      sqlite,
      Uint8Array.from(bytes),
    );
  try {
    return {
      runs: queryRows(
        database,
        "SELECT run_id, status, ended_at, scope_json FROM runs ORDER BY started_at DESC",
      ),
      runItems: queryRows(
        database,
        "SELECT run_id, conversation_id, status, attempt_count, commit_id FROM run_items ORDER BY run_id, conversation_id",
      ),
      problems: queryRows(
        database,
        "SELECT run_id, category, severity, state, detail_json FROM problems ORDER BY rowid DESC",
      ),
      outputs: queryRows(
        database,
        "SELECT conversation_id, revision_no, output_kind, relpath, sha256, byte_size, verifier_state, verified_at FROM conversation_outputs ORDER BY conversation_id, revision_no, output_kind",
      ),
      verifications: queryRows(
        database,
        "SELECT verification_id, run_id, verifier, scope, state, checks_json, evidence_relpath, created_at FROM verification_results ORDER BY created_at, verifier",
      ),
    };
  } finally {
    database.close();
  }
}

test("same-document userscript reinjection reuses exactly one production controller", async ({
  page,
}) => {
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType:
          "application/json",
        body: JSON.stringify({
          error:
            "provider network is not expected during reinjection qualification",
        }),
      });
    },
  );

  await page.goto(
    "https://chatgpt.com/",
  );
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  const first =
    await page.evaluate(() => {
      const key = Symbol.for(
        "chatgpt-backup-manager.production-entrypoint-controller",
      );
      const registry =
        window as unknown as Record<
          PropertyKey,
          unknown
        >;
      (
        window as unknown as {
          __cbmFirstProductionController?:
            unknown;
        }
      ).__cbmFirstProductionController =
        registry[key];
      return {
        controllerPresent:
          registry[key] !==
          undefined,
        hostCount:
          document.querySelectorAll(
            "#chatgpt-backup-manager-ui",
          ).length,
      };
    });
  expect(first).toEqual({
    controllerPresent: true,
    hostCount: 1,
  });

  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });

  const second =
    await page.evaluate(() => {
      const key = Symbol.for(
        "chatgpt-backup-manager.production-entrypoint-controller",
      );
      const registry =
        window as unknown as Record<
          PropertyKey,
          unknown
        >;
      const current =
        registry[key] as
          | {
              readonly version?: string;
            }
          | undefined;
      return {
        sameController:
          current ===
          (
            window as unknown as {
              __cbmFirstProductionController?:
                unknown;
            }
          ).__cbmFirstProductionController,
        hostCount:
          document.querySelectorAll(
            "#chatgpt-backup-manager-ui",
          ).length,
        version:
          current?.version ??
          null,
      };
    });

  expect(second).toEqual({
    sameController: true,
    hostCount: 1,
    version:
      "production-entrypoint-1",
  });

  await openForegroundManager(page);
  await expect(
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    ),
  ).toBeVisible();
});

test("fresh Full Export persists its resumable run lineage before provider detail acquisition completes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });

  let detailRequested = false;
  let releaseDetail!: () => void;
  const detailGate =
    new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });

  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      const requestUrl =
        new URL(
          route.request().url(),
        );
      const pathValue =
        requestUrl.pathname;

      if (
        pathValue ===
        "/api/auth/session"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            accessToken:
              "mock-pre-acquisition-session",
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversations"
      ) {
        const archived =
          requestUrl.searchParams
            .get("is_archived") ===
          "true";
        const starred =
          requestUrl.searchParams
            .get("is_starred") ===
          "true";
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            total:
              archived ||
              starred
                ? 0
                : 1,
            items:
              archived ||
              starred
                ? []
                : [
                    {
                      id:
                        "pre-acquisition-conv",
                      title:
                        "Pre-acquisition lineage",
                      create_time:
                        1_700_004_000,
                      update_time:
                        1_700_004_010,
                    },
                  ],
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/gizmos/snorlax/sidebar"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            items: [],
            cursor: null,
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversation/pre-acquisition-conv"
      ) {
        detailRequested = true;
        await detailGate;
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body:
            collisionExportFixture(
              "pre-acquisition-conv",
              "Provider detail released after durable-run inspection.",
            ).slice(1, -1),
        });
        return;
      }
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType:
          "application/json",
        body: JSON.stringify({
          error:
            "unexpected pre-acquisition endpoint",
          path: pathValue,
        }),
      });
    },
  );

  await page.goto(
    "https://chatgpt.com/c/pre-acquisition-conv",
  );
  await installMockArchiveFileSystem(
    page,
  );
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await openForegroundManager(page);
  const dialog =
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    );
  await dialog
    .getByRole(
      "button",
      {
        name: "Choose archive",
        exact: true,
      },
    )
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __cbmMockPickerState: {
                count: number;
              };
            }
          ).__cbmMockPickerState.count,
      ),
    )
    .toBe(1);
  await expect(
    dialog.locator(
      "[data-cbm-destination-state]",
    ),
  ).toContainText(
    "Attached",
  );

  await dialog
    .getByRole(
      "button",
      {
        name: "Full Export",
      },
    )
    .click();
  await confirmReview(page);

  await expect
    .poll(
      () => detailRequested,
      {
        // Sequential paced inventory traversal can exceed 30s under load.
        timeout: 75_000,
      },
    )
    .toBe(true);

  const duringAcquisition =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    duringAcquisition.runs,
  ).toHaveLength(1);
  expect(
    duringAcquisition.runs[0],
  ).toMatchObject({
    status: "RUNNING",
    ended_at: null,
  });
  // Lane E (REQ-OUT-034): Refresh outputs is a mutation and stays disabled
  // while a run is active; no local archive mutation may interleave with it.
  await expect(
    dialog.locator(
      'button[data-cbm-action="refresh-outputs"]',
    ),
  ).toBeDisabled();
  const acquisitionScope =
    JSON.parse(
      duringAcquisition.runs[0]!
        .scope_json,
    ) as {
      readonly selectedConversationIds?:
        readonly string[];
      readonly scopeResolution?:
        string;
      readonly sourceMode?:
        string;
    };
  expect(
    acquisitionScope,
  ).toMatchObject({
    selectedConversationIds: [
      "pre-acquisition-conv",
    ],
    scopeResolution:
      "resolved",
    sourceMode: "live",
  });
  expect(
    duringAcquisition.runItems,
  ).toHaveLength(1);
  expect(
    duringAcquisition.runItems[0],
  ).toMatchObject({
    conversation_id:
      "pre-acquisition-conv",
    status: "RUNNING",
    attempt_count: 1,
  });

  // Round 4 (REQ-INT-007): the active run holds an archive-wide run lease —
  // a Web Lock visible to every same-origin tab plus a durable lease file.
  const runLeaseFile = await page.evaluate(() => {
    const bytes = (window as unknown as {
      __cbmMockFiles: Map<string, Uint8Array>;
    }).__cbmMockFiles.get("Archive System/locks/archive-run.lock.json");
    return bytes === undefined ? null : JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  });
  expect(runLeaseFile).toMatchObject({ state: "ACTIVE", operation: "full-export" });
  const runLockName = "chatgpt-backup-manager:run:" + String(runLeaseFile?.archiveUuid);
  const secondTab = await page.context().newPage();
  await secondTab.route("https://chatgpt.com/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
  });
  await secondTab.goto("https://chatgpt.com/");
  const secondTabRefused = await secondTab.evaluate(
    async (name) => navigator.locks.request(name, { ifAvailable: true }, async (lock) => lock === null),
    runLockName,
  );
  expect(secondTabRefused).toBe(true);

  releaseDetail();

  await expect(
    dialog.locator(
      "[data-cbm-workflow-status]",
    ),
  ).toContainText(
    "full-export settled: committed 1",
    {
      timeout: 60_000,
    },
  );
  // Idle again: the same action is enabled once the run has settled.
  await expect(
    dialog.locator(
      'button[data-cbm-action="refresh-outputs"]',
    ),
  ).toBeEnabled({ timeout: 30_000 });
  const settled =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    settled.runs,
  ).toHaveLength(1);
  expect(
    settled.runs[0],
  ).toMatchObject({
    run_id:
      duringAcquisition.runs[0]!
        .run_id,
    status: "COMPLETED",
  });
  const settledScope =
    JSON.parse(
      settled.runs[0]!
        .scope_json,
    ) as {
      readonly selectedConversationIds?:
        readonly string[];
      readonly scopeResolution?:
        string;
      readonly sourceMode?:
        string;
    };
  expect(settledScope).toMatchObject({
    selectedConversationIds: [
      "pre-acquisition-conv",
    ],
    scopeResolution: "resolved",
    sourceMode: "live",
  });

  // The lease is released at settlement ...
  const releasedLease = await page.evaluate(() => JSON.parse(new TextDecoder().decode(
    (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles
      .get("Archive System/locks/archive-run.lock.json")!,
  )) as Record<string, unknown>);
  expect(releasedLease).toMatchObject({ state: "RELEASED" });
  // ... and while another tab holds it, a new run is refused, not interleaved.
  await secondTab.evaluate((name) => {
    void navigator.locks.request(name, async () => {
      await new Promise<void>((resolve) => {
        (window as unknown as { __releaseRunLock: () => void }).__releaseRunLock = resolve;
      });
    });
  }, runLockName);
  await expect.poll(() => secondTab.evaluate(async () =>
    (await navigator.locks.query()).held?.length ?? 0)).toBeGreaterThan(0);
  await page.bringToFront();
  await dialog.getByRole("tab", { name: "Dashboard" }).click();
  await dialog.getByRole("button", { name: "Full Export" }).click();
  await confirmReview(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(
    "Another tab or window is already running",
    { timeout: 30_000 },
  );
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(1);
  await secondTab.evaluate(() => (window as unknown as { __releaseRunLock: () => void }).__releaseRunLock());
  await secondTab.close();
});


test("operator Stop cancels an active run and terminalizes the same lineage as CANCELLED", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });

  let detailRequested = false;
  let releaseDetail!: () => void;
  const detailGate =
    new Promise<void>((resolve) => {
      releaseDetail = resolve;
    });

  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      const requestUrl =
        new URL(route.request().url());
      const pathValue =
        requestUrl.pathname;

      if (pathValue === "/api/auth/session") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            accessToken:
              "mock-operator-stop-session",
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversations"
      ) {
        const archived =
          requestUrl.searchParams
            .get("is_archived") ===
          "true";
        const starred =
          requestUrl.searchParams
            .get("is_starred") ===
          "true";
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            total:
              archived || starred
                ? 0
                : 1,
            items:
              archived || starred
                ? []
                : [
                    {
                      id:
                        "operator-stop-conv",
                      title:
                        "Operator stop fixture",
                      create_time:
                        1_700_004_100,
                      update_time:
                        1_700_004_110,
                    },
                  ],
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/gizmos/snorlax/sidebar"
      ) {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: [],
            cursor: null,
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversation/operator-stop-conv"
      ) {
        detailRequested = true;
        await detailGate;
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body:
            collisionExportFixture(
              "operator-stop-conv",
              "Provider detail released after operator stop.",
            ).slice(1, -1),
        });
        return;
      }
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error:
            "unexpected operator-stop endpoint",
          path: pathValue,
        }),
      });
    },
  );

  await page.goto(
    "https://chatgpt.com/c/operator-stop-conv",
  );
  await installMockArchiveFileSystem(
    page,
  );
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await openForegroundManager(page);
  const dialog =
    page.getByRole("dialog", {
      name:
        "ChatGPT Backup Manager",
    });
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-destination-state]",
    ),
  ).toContainText("Attached");

  await dialog
    .getByRole("button", {
      name: "Full Export",
    })
    .click();
  await confirmReview(page);

  await expect
    .poll(
      () => detailRequested,
      {
        timeout: 30_000,
      },
    )
    .toBe(true);

  const beforeStop =
    await inspectMockArchiveIndex(
      page,
    );
  expect(beforeStop.runs).toHaveLength(
    1,
  );
  expect(beforeStop.runs[0]).toMatchObject({
    status: "RUNNING",
    ended_at: null,
  });

  const stopButton =
    dialog.locator(
      'button[data-cbm-action="stop-run"]',
    );
  await expect(stopButton).toBeEnabled();
  // U5-C: a run keeps the existing Stop name and dialog, and names the run mode.
  await expect(stopButton).toHaveText("Stop active run");
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Backup run in progress · Full Export");
  await expect(dialog.locator('button[data-cbm-action="skip-current"]')).toBeEnabled();
  await expect(dialog.locator("[data-cbm-skip-note]")).toBeVisible();
  await expect(dialog.locator("[data-cbm-skip-note]")).toContainText("next unstarted conversation");
  await expect(dialog.locator("[data-cbm-skip-note]")).toContainText("not the one being saved now");
  await expect(dialog.locator("[data-cbm-skip-note]")).not.toContainText("not to this scan");
  await stopButton.click();
  await expect(page.locator("[data-cbm-preflight-title]")).toHaveText("Stop the active run");
  await confirmReview(page);
  await expect(
    dialog.locator(
      "[data-cbm-workflow-status]",
    ),
  ).toContainText(
    /Stopping the active backup safely|Backup stopped by you before it finished/,
  );

  releaseDetail();

  await expect(
    dialog.locator(
      "[data-cbm-operational-phase]",
    ),
  ).toHaveAttribute(
    "data-cbm-operational-phase",
    "cancelled",
    {
      timeout: 60_000,
    },
  ).catch(async () => {
    await expect(
      dialog.locator(
        "[data-cbm-workflow-status]",
      ),
    ).toContainText(
      "Backup stopped by you before it finished",
      {
        timeout: 60_000,
      },
    );
  });

  const settledStatus =
    await dialog
      .locator("[data-cbm-workflow-status]")
      .textContent();
  expect(settledStatus ?? "").not.toContain(
    "Source acquisition has not settled yet",
  );
  expect(settledStatus ?? "").not.toContain(
    "Requests —",
  );
  const resumeAfterStop = dialog.locator(
    'button[data-cbm-action="resume-run"]',
  );
  await expect(resumeAfterStop).toBeDisabled();

  const afterStop =
    await inspectMockArchiveIndex(
      page,
    );
  expect(afterStop.runs).toHaveLength(1);
  expect(afterStop.runs[0]).toMatchObject({
    run_id:
      beforeStop.runs[0]!.run_id,
    status: "CANCELLED",
  });
  expect(
    afterStop.runs[0]!.ended_at,
  ).not.toBeNull();
  expect(
    afterStop.runItems,
  ).toHaveLength(1);
  expect(
    afterStop.runItems[0],
  ).toMatchObject({
    conversation_id:
      "operator-stop-conv",
    status: "CANCELLED",
    attempt_count: 1,
    commit_id: null,
  });
  await expect(
    dialog.locator(
      'button[data-cbm-action="stop-run"]',
    ),
  ).toBeDisabled();
  await expect(dialog).toBeVisible();
  // Round 4: after Stop, archive projections are refreshed from the durable
  // index (Last run result, not "none recorded") and a cancellation summary
  // with the run accounting is written next to the forensic run log.
  await expect(
    dialog.locator("[data-cbm-dashboard-body]"),
  ).toContainText("Last run result: CANCELLED · full-export", { timeout: 30_000 });
  const cancellationSummary = await page.evaluate((runId) => {
    const bytes = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> })
      .__cbmMockFiles.get("_logs/" + runId + "/cancellation-summary.json");
    return bytes === undefined ? null : JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  }, beforeStop.runs[0]!.run_id);
  expect(cancellationSummary).toMatchObject({ status: "CANCELLED", mode: "full-export" });
  // Round 5: stopped items are cancelled / not attempted, never failed, and
  // Review shows the cancelled run's terminal accounting.
  const counters = cancellationSummary!.counters as { failed: number; cancelled: number; selected: number };
  expect(counters.failed).toBe(0);
  expect(counters.cancelled).toBeGreaterThanOrEqual(1);
  expect(typeof cancellationSummary!.startedAt).toBe("string");
  const review = dialog.locator('[data-cbm-section="review"]');
  await expect(review).toHaveAttribute("data-cbm-review-state", "cancelled");
  await expect(review).toContainText("Backup cancelled");
  await expect(review).toContainText("Cancelled / not attempted");
  await expect(review).not.toContainText("No completed run yet. Results appear here after a backup run.");
});

test("archive attachment is single-flight and explicit reattach switches destinations cleanly", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType:
          "application/json",
        body: JSON.stringify({
          error:
            "provider network is not expected during archive attachment",
        }),
      });
    },
  );

  await page.goto(
    "https://chatgpt.com/",
  );
  await installMockArchiveFileSystem(
    page,
  );
  await page.evaluate(() => {
    (
      window as unknown as {
        __cbmMockPickerQueue:
          string[];
      }
    ).__cbmMockPickerQueue.push(
      "archive-a",
      "archive-b",
    );
  });
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });

  await openForegroundManager(page);
  const dialog =
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    );
  const attachButton =
    dialog.locator(
      'button[data-cbm-action="attach-archive"]',
    ).first();

  await attachButton.evaluate(
    (button) => {
      (
        button as HTMLButtonElement
      ).click();
      (
        button as HTMLButtonElement
      ).click();
    },
  );
  await expect(
    dialog.locator(
      "[data-cbm-destination-state]",
    ),
  ).toContainText(
    "Attached",
  );
  await expect.poll(
    () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __cbmMockPickerState: {
                count: number;
              };
            }
          ).__cbmMockPickerState
            .count,
      ),
  ).toBe(1);

  const readSession = async (
    prefix: string,
  ): Promise<{
    readonly archiveUuid: string;
    readonly path: string;
  }> =>
    page.evaluate((prefixValue) => {
      const files =
        (
          window as unknown as {
            __cbmMockFiles:
              Map<
                string,
                Uint8Array
              >;
          }
        ).__cbmMockFiles;
      const entry =
        [...files.entries()].find(
          ([pathValue]) =>
            pathValue.startsWith(
              prefixValue +
                "/_logs/_activity/",
            ) &&
            pathValue.endsWith(
              "/session.json",
            ),
        );
      if (entry === undefined) {
        throw new Error(
          "missing activity session for " +
            prefixValue,
        );
      }
      const parsed =
        JSON.parse(
          new TextDecoder().decode(
            entry[1],
          ),
        ) as {
          archiveUuid: string;
        };
      return {
        archiveUuid:
          parsed.archiveUuid,
        path: entry[0],
      };
    }, prefix);

  const firstSession =
    await readSession(
      "archive-a",
    );
  const archiveSection =
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    );
  await expect(archiveSection)
    .toContainText(
      firstSession.archiveUuid,
    );

  await attachButton.click();
  await expect.poll(
    () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __cbmMockPickerState: {
                count: number;
              };
            }
          ).__cbmMockPickerState
            .count,
      ),
  ).toBe(2);
  await expect.poll(
    () =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles.has(
            "archive-b/Index/Archive Index.sqlite",
          ),
      ),
  ).toBe(true);

  const secondSession =
    await readSession(
      "archive-b",
    );
  expect(
    secondSession.archiveUuid,
  ).not.toBe(
    firstSession.archiveUuid,
  );
  await expect(archiveSection)
    .toContainText(
      secondSession.archiveUuid,
    );

  const firstArchiveActivity =
    await page.evaluate(() =>
      [...(
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
        }
      ).__cbmMockFiles.entries()]
        .filter(([pathValue]) =>
          pathValue.startsWith(
            "archive-a/_logs/_activity/",
          ),
        )
        .map(
          ([pathValue, bytes]) => [
            pathValue,
            Array.from(bytes),
          ] as const,
        )
        .sort((left, right) =>
          left[0].localeCompare(
            right[0],
          ),
        ),
    );

  const maxActivitySequence = async (
    prefix: string,
  ): Promise<number> =>
    page.evaluate((prefixValue) => {
      let maximum = 0;
      for (
        const pathValue of
        (
          window as unknown as {
            __cbmMockFiles:
              Map<
                string,
                Uint8Array
              >;
          }
        ).__cbmMockFiles.keys()
      ) {
        if (
          !pathValue.startsWith(
            prefixValue +
              "/_logs/_activity/",
          )
        ) {
          continue;
        }
        const match =
          /events-\d+-(\d+)\.ndjson$/.exec(
            pathValue,
          );
        if (match !== null) {
          maximum = Math.max(
            maximum,
            Number(match[1]),
          );
        }
      }
      return maximum;
    }, prefix);

  const secondArchiveBefore =
    await maxActivitySequence(
      "archive-b",
    );
  await dialog
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Refresh health",
      },
    )
    .click();
  await expect.poll(
    () =>
      maxActivitySequence(
        "archive-b",
      ),
    {
      timeout: 30_000,
    },
  ).toBeGreaterThan(
    secondArchiveBefore,
  );

  const firstArchiveAfter =
    await page.evaluate(() =>
      [...(
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
        }
      ).__cbmMockFiles.entries()]
        .filter(([pathValue]) =>
          pathValue.startsWith(
            "archive-a/_logs/_activity/",
          ),
        )
        .map(
          ([pathValue, bytes]) => [
            pathValue,
            Array.from(bytes),
          ] as const,
        )
        .sort((left, right) =>
          left[0].localeCompare(
            right[0],
          ),
        ),
    );
  expect(
    firstArchiveAfter,
  ).toEqual(
    firstArchiveActivity,
  );
});

test("built userscript executes all four canonical local/manual workflow modes without provider network access", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });
  let liveSourceAvailable = true;
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      const requestUrl =
        new URL(
          route.request().url(),
        );
      const pathValue =
        requestUrl.pathname;
      if (
        pathValue ===
        "/api/auth/session"
      ) {
        if (!liveSourceAvailable) {
          await route.fulfill({
            status: 401,
            contentType:
              "application/json",
            body: JSON.stringify({
              error:
                "synthetic signed-in source disabled for prepared-fallback qualification",
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            accessToken:
              "mock-live-session-token",
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversations"
      ) {
        if (!liveSourceAvailable) {
          await route.fulfill({
            status: 503,
            contentType:
              "application/json",
            body: JSON.stringify({
              error:
                "synthetic live inventory unavailable for prepared-fallback qualification",
            }),
          });
          return;
        }
        const archived =
          requestUrl.searchParams
            .get("is_archived") ===
          "true";
        const starred =
          requestUrl.searchParams
            .get("is_starred") ===
          "true";
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            total:
              archived ||
              starred
                ? 0
                : 1,
            items:
              archived ||
              starred
                ? []
                : [
                    {
                      id:
                        "entrypoint-conv",
                      title:
                        "Production entrypoint import",
                      create_time:
                        1_700_000_000,
                      update_time:
                        1_700_000_010,
                    },
                  ],
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/gizmos/snorlax/sidebar"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            items: [],
            cursor: null,
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversation/entrypoint-conv"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body:
            officialExportFixture()
              .slice(1, -1),
        });
        return;
      }
      if (
        pathValue ===
          "/backend-api/files/download/asset-1" ||
        pathValue ===
          "/backend-api/files/asset-1/download"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "text/plain",
          body:
            "attachment payload",
        });
        return;
      }
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType:
          "application/json",
        body: JSON.stringify({
          error:
            "unexpected mocked endpoint",
          path: pathValue,
        }),
      });
    },
  );
  await page.goto(
    "https://chatgpt.com/c/entrypoint-conv",
  );
  await installMockArchiveFileSystem(
    page,
  );

  const expectedLiveNetwork:
    string[] = [];
  const unexpectedNetwork:
    string[] = [];
  page.on(
    "request",
    (request) => {
      const url =
        request.url();
      if (
        !url.startsWith(
          "https://",
        )
      ) {
        return;
      }
      const parsed =
        new URL(url);
      const expected =
        parsed.origin ===
          "https://chatgpt.com" &&
        (
          parsed.pathname ===
            "/api/auth/session" ||
          parsed.pathname ===
            "/backend-api/conversations" ||
          parsed.pathname ===
            "/backend-api/gizmos/snorlax/sidebar" ||
          parsed.pathname.startsWith(
            "/backend-api/gizmos/",
          ) ||
          parsed.pathname.startsWith(
            "/backend-api/conversation/",
          ) ||
          parsed.pathname.startsWith(
            "/backend-api/files/",
          )
        );
      if (expected) {
        expectedLiveNetwork.push(
          url,
        );
      } else {
        unexpectedNetwork.push(
          url,
        );
      }
    },
  );

  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });

  await page.waitForFunction(
    () => {
      const host =
        document.getElementById(
          "chatgpt-backup-manager-ui",
        );
      return (
        host?.dataset
          .cbmProductionComposition ===
        "production-entrypoint-1"
      );
    },
  );

  const launcher =
    page.getByRole(
      "button",
      {
        name:
          /^(Open|Minimize) ChatGPT Backup Manager$/,
      },
    );
  await expect(launcher).toHaveAccessibleName(
    "Open ChatGPT Backup Manager",
  );
  await launcher.click();

  const dialog =
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    );
  await expect(dialog)
    .toBeVisible();

  await expect(launcher)
    .toHaveAttribute(
      "aria-expanded",
      "true",
    );
  await expect(launcher).toHaveAccessibleName(
    "Minimize ChatGPT Backup Manager",
  );
  await launcher.click();
  await expect(dialog)
    .toBeHidden();
  await expect(launcher)
    .toHaveAttribute(
      "aria-expanded",
      "false",
    );
  await expect(launcher).toHaveAccessibleName(
    "Open ChatGPT Backup Manager",
  );
  await launcher.click();
  await expect(dialog)
    .toBeVisible();
  await page.getByRole("button", { name: "Open backup menu", exact: true }).click();
  const backupMenu = page.getByRole("menu", { name: "Backup actions" });
  await expect(backupMenu).toBeVisible();
  await expect(backupMenu.getByText("Attach a local archive before starting a backup.")).toBeVisible();
  await expect(backupMenu.getByRole("menuitem", { name: "Full Export", exact: true })).toHaveAttribute("aria-describedby", "cbm-launcher-disabled-reason");

  await expect(
    dialog.locator(
      ".statusbar .status-pill",
    ),
  ).toHaveCount(3);
  // U3.5: the guarantee pills live in a collapsed "Guarantees" disclosure.
  const guarantees = dialog.locator("details[data-cbm-guarantees]");
  await expect(guarantees).not.toHaveAttribute("open", /.*/);
  await guarantees.locator("summary").click();
  await expect(
    dialog.getByText(
      "Signed-in ChatGPT primary",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    dialog.getByText(
      "Local canonical authority",
      { exact: true },
    ),
  ).toBeVisible();
  await guarantees.locator("summary").click();
  const shellLayout =
    await dialog.evaluate(
      (element) => ({
        clientWidth:
          element.clientWidth,
        scrollWidth:
          element.scrollWidth,
        clientHeight:
          element.clientHeight,
      }),
    );
  expect(
    shellLayout.scrollWidth,
  ).toBeLessThanOrEqual(
    shellLayout.clientWidth,
  );
  expect(
    shellLayout.clientHeight,
  ).toBeGreaterThan(500);

  const modeButtons =
    dialog.locator(
      "button[data-cbm-mode]",
    );
  await expect(modeButtons)
    .toHaveCount(4);
  for (const name of [
    "Full Export",
    "Incremental Sync",
    "Current Thread",
    "Recovery",
  ]) {
    await expect(
      dialog.getByRole(
        "button",
        { name },
      ),
    ).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  }
  const runSelected =
    dialog.locator(
      'button[data-cbm-action="run-selected-sync"]',
    );
  await expect(runSelected)
    .toBeDisabled();
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-workflow-actionable",
    "false",
  );

  await dialog
    .locator(
      'button.mode-card[data-cbm-mode="incremental-sync"]',
    )
    .evaluate((element) => {
      element.dispatchEvent(
        new MouseEvent(
          "click",
          {
            bubbles: true,
          },
        ),
      );
    });
  await expect(
    dialog.locator(
      "[data-cbm-workflow-status]",
    ),
  ).toContainText(
    "Choose or reconnect the canonical local archive",
  );
  const preflightEvidence =
    await page.evaluate(() => {
      const diagnostics =
        (
          window as Window & {
            __CBM_DIAGNOSTICS__?: {
              readonly snapshot: () =>
                readonly {
                  readonly eventType:
                    string;
                  readonly data?:
                    Readonly<
                      Record<
                        string,
                        unknown
                      >
                    >;
                }[];
            };
          }
        ).__CBM_DIAGNOSTICS__;
      return diagnostics
        ?.snapshot()
        .filter(
          (event) =>
            event.eventType ===
            "run.preflight-blocked",
        )
        .map(
          (event) =>
            event.data?.reason ??
            null,
        ) ??
        [];
    });
  expect(
    preflightEvidence,
  ).toContain(
    "archive-not-attached",
  );

  const operational =
    dialog.locator(
      '[data-cbm-section="operational-state"]',
    );
  await expect(
    operational,
  ).toHaveAttribute(
    "data-cbm-runtime-status",
    "no-active-run",
  );

  const selection =
    dialog.locator(
      '[data-cbm-section="selection-import"]',
    );

  await dialog
    .getByRole(
      "button",
      {
        name: "Scan ChatGPT",
      },
    )
    .click();
  await expect(selection)
    .toContainText(
      "1/1 conversations visible",
      { timeout: 30_000 },
    );
  await expect(selection)
    .toContainText(
      "2023-11-14T22:13:30.000Z",
    );
  await expect(selection)
    .not.toContainText(
      "date unavailable",
    );
  const scanDateEvidence =
    await page.evaluate(() => {
      const diagnostics =
        (
          window as Window & {
            __CBM_DIAGNOSTICS__?: {
              readonly snapshot: () =>
                readonly {
                  readonly eventType:
                    string;
                  readonly data?:
                    Readonly<
                      Record<
                        string,
                        unknown
                      >
                    >;
                }[];
            };
          }
        ).__CBM_DIAGNOSTICS__;
      return diagnostics
        ?.snapshot()
        .find(
          (event) =>
            event.eventType ===
            "scan.inventory-complete",
        )
        ?.data
        ?.dateMetadataUnavailableCount ??
        null;
    });
  expect(scanDateEvidence).toBe(0);
  await expect(runSelected)
    .toBeDisabled();
  const liveConversation =
    selection.locator(
      'input[data-conversation-id="entrypoint-conv"]',
    );
  const footer = dialog.locator(
    "[data-cbm-selection-footer]",
  );
  await expect(footer).toHaveCount(1);
  await expect(
    dialog.locator(
      'button[data-cbm-action="run-selected-sync"]',
    ),
  ).toHaveCount(1);
  await expect(
    footer.locator(
      'button[data-cbm-action="run-selected-sync"]',
    ),
  ).toBeVisible();
  await liveConversation.check();
  await expect(
    selection,
  ).toContainText(
    "1 selected",
  );
  await expect(
    footer.locator(
      "[data-cbm-selection-footer-count]",
    ),
  ).toHaveText("1 conversation selected");
  // U3: the Selection list re-renders on change; keyboard focus returns
  // to the same stable conversation control.
  await expect(
    selection.locator(
      'input[data-conversation-id="entrypoint-conv"]',
    ),
  ).toBeFocused();
  await expect(runSelected)
    .toBeDisabled();
  // U3: toolbar invocation keeps focus on the invoking toolbar control.
  const clearAllButton = selection.getByRole(
    "button",
    {
      name: "Clear all",
    },
  );
  await clearAllButton.focus();
  await clearAllButton.press("Enter");
  await expect(
    footer.locator(
      "[data-cbm-selection-footer-count]",
    ),
  ).toHaveText("0 conversations selected");
  await expect(
    selection.getByRole("button", {
      name: "Clear all",
    }),
  ).toBeFocused();
  await expect(runSelected)
    .toBeDisabled();
  // U3: footer and filter access at representative panel widths.
  for (const size of [
    { width: 1024, height: 768 },
    { width: 1600, height: 900 },
  ]) {
    await page.setViewportSize(size);
    const filtersToggle = selection.locator(
      ".selection-filters > summary",
    );
    if (await filtersToggle.isVisible()) {
      await filtersToggle.click();
    }
    await expect(
      selection.getByRole("searchbox", {
        name: "Search conversations",
      }),
    ).toBeVisible();
    await expect(
      selection.getByLabel("From date"),
    ).toBeVisible();
    const runBox = await runSelected.boundingBox();
    const footerBox = await footer.boundingBox();
    const dialogBox = await dialog.boundingBox();
    expect(runBox).not.toBeNull();
    expect(footerBox).not.toBeNull();
    expect(dialogBox).not.toBeNull();
    expect(runBox!.y).toBeGreaterThanOrEqual(
      footerBox!.y - 1,
    );
    expect(
      runBox!.y + runBox!.height,
    ).toBeLessThanOrEqual(
      footerBox!.y + footerBox!.height + 1,
    );
    expect(
      footerBox!.x + footerBox!.width,
    ).toBeLessThanOrEqual(
      dialogBox!.x + dialogBox!.width + 1,
    );
    expect(
      footerBox!.y + footerBox!.height,
    ).toBeLessThanOrEqual(
      dialogBox!.y + dialogBox!.height + 1,
    );
  }

  await dialog
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();
  await selection
    .getByText(
      "Advanced source / recovery import",
      { exact: true },
    )
    .click();
  await selection
    .getByLabel(
      "Choose official ChatGPT export ZIP or conversations JSON",
    )
    .setInputFiles({
      name:
        "chatgpt-export.zip",
      mimeType:
        "application/zip",
      buffer:
        officialExportZipFixture(),
    });
  await selection
    .getByRole(
      "button",
      {
        name:
          "Assess selected export",
      },
    )
    .click();
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "trust structured-complete",
  );
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "completeness COMPLETE",
  );
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "assets 1",
  );
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-prepared-source",
    "true",
  );
  await expect(selection)
    .toContainText(
      "2023-11-14T22:13:30.000Z",
    );
  await expect(selection)
    .not.toContainText(
      "date unavailable",
    );

  const status =
    dialog.locator(
      "[data-cbm-workflow-status]",
    );

  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-destination-state]",
    ),
  ).toContainText(
    "Attached",
  );
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-workflow-actionable",
    "true",
  );
  for (const name of [
    "Full Export",
    "Incremental Sync",
    "Current Thread",
  ]) {
    await expect(
      dialog.getByRole(
        "button",
        { name },
      ),
    ).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  }
  const recoveryButton =
    dialog.getByRole(
      "button",
      { name: "Recovery" },
    );
  await expect(recoveryButton)
    .toHaveAttribute(
      "aria-disabled",
      "true",
    );
  await expect(recoveryButton)
    .toBeDisabled();
  await expect(runSelected)
    .toBeDisabled();

  await dialog
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();
  const preparedConversation =
    selection.locator(
      'input[data-conversation-id="entrypoint-conv"]',
    );
  await preparedConversation.check();
  await expect(runSelected)
    .toBeEnabled();
  await selection
    .getByRole(
      "button",
      {
        name: "Clear all",
      },
    )
    .click();
  await expect(runSelected)
    .toBeDisabled();
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();

  await dialog
    .getByRole(
      "button",
      {
        name: "Full Export",
      },
    )
    .click();
  await confirmReview(page);
  await expectWorkflowStatusWithDiagnostics(
    page,
    status,
    "full-export settled: committed 1",
    30_000,
  );
  const fullExportScopeIndex =
    await inspectMockArchiveIndex(
      page,
    );
  expect(fullExportScopeIndex.runs).toHaveLength(1);
  expect(fullExportScopeIndex.runs[0]).toMatchObject({
    status: "COMPLETED",
    ended_at: expect.any(String),
  });
  await expect(
    operational,
  ).toHaveAttribute(
    "data-cbm-runtime-status",
    "projected",
  );
  await expect(
    operational,
  ).toContainText(
    "Retry / cooldown",
  );
  await expect(
    operational,
  ).toContainText(
    "SQLite / Archive Index",
  );
  await expect(
    operational,
  ).toContainText(
    "Semantic work",
  );
  await expect(
    operational,
  ).toContainText(
    "Completion",
  );
  const fullExportScope =
    JSON.parse(
      fullExportScopeIndex.runs[0]!
        .scope_json,
    ) as {
      readonly selectedConversationIds?:
        readonly string[];
      readonly backupCompletePrecondition?: {
        readonly valid: boolean;
        readonly priorCompletedRunId:
          string | null;
        readonly issueCodes:
          readonly string[];
      };
    };
  expect(
    fullExportScope
      .selectedConversationIds,
  ).toEqual([
    "entrypoint-conv",
  ]);
  expect(
    fullExportScope
      .backupCompletePrecondition,
  ).toEqual({
    valid: true,
    priorCompletedRunId: null,
    issueCodes: [],
  });

  const canonicalHashesBeforeDerived =
    await page.evaluate(
      async () => {
        const files =
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles;
        const digest = async (
          relativePath: string,
        ) => {
          const bytes =
            files.get(relativePath);
          if (bytes === undefined) {
            throw new Error(
              "missing canonical file before derived generation: " +
                relativePath,
            );
          }
          const hash =
            await crypto.subtle.digest(
              "SHA-256",
              bytes.slice().buffer as ArrayBuffer,
            );
          return Array.from(
            new Uint8Array(hash),
          )
            .map((byte) =>
              byte
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
        };
        return {
          index:
            await digest(
              "Index/Archive Index.sqlite",
            ),
          markdown:
            await digest(
              "General/Production entrypoint import/Conversation.md",
            ),
        };
      },
    );

  await dialog
    .getByRole("tab", {
      name: "Archive & Verify",
    })
    .click();
  const generateDerived =
    dialog.locator(
      'button[data-cbm-action="generate-derived"]',
    );
  await expect(generateDerived)
    .toBeEnabled();
  // U2/S4d: derived-output generation must never raise the active-operation state.
  await page.evaluate(() => {
    const host = document.getElementById("chatgpt-backup-manager-ui")!;
    const seen: string[] = [];
    (window as unknown as { __cbmU2BusySeen: string[] }).__cbmU2BusySeen = seen;
    new MutationObserver(() => seen.push(host.dataset.cbmWorkflowBusy ?? "")).observe(host, { attributes: true, attributeFilter: ["data-cbm-workflow-busy"] });
  });
  await generateDerived.click();
  await expect(status)
    .toContainText(
      "Optional derived outputs generated and independently verified",
      { timeout: 60_000 },
    );
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-derived-outputs",
    "verified",
  );
  expect(await page.evaluate(() => (window as unknown as { __cbmU2BusySeen: string[] }).__cbmU2BusySeen)).not.toContain("true");
  await expect(dialog.locator("[data-cbm-active-operation-bar]")).toBeHidden();
  for (const action of ["pause-acquisition", "skip-current", "stop-run"]) {
    await expect(dialog.locator('button[data-cbm-action="' + action + '"]')).toBeDisabled();
  }
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).not.toHaveAttribute(
    "data-cbm-derived-verification",
    "fail",
  );

  const archiveVisibility =
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    );
  await expect(
    archiveVisibility,
  ).toContainText(
    "Offline Reader",
  );
  await archiveVisibility
    .getByText(
      "Offline Reader",
      { exact: true },
    )
    .click();
  await expect(
    archiveVisibility,
  ).toContainText(
    "enabled · read-only · derived",
  );
  await archiveVisibility
    .getByText(
      "Derived Redacted Share Copy",
      { exact: true },
    )
    .click();
  await expect(
    archiveVisibility,
  ).toContainText(
    "1 derived copy set(s) · review required · never canonical",
  );

  // Round 3: Verify archive integrity is reachable from the Archive tab,
  // renders its result there, and re-hashes indexed outputs (REQ-OUT-008).
  const integrityCard =
    dialog.locator(
      '[data-cbm-section="archive-verification"]',
    );
  const verifyIntegrity =
    dialog.locator(
      '[data-cbm-tab-panel="archive"] button[data-cbm-action="verify-archive"]',
    );
  await verifyIntegrity.click();
  await expect(integrityCard).toContainText(
    "indexed output hash(es)",
    { timeout: 60_000 },
  );
  await expect(integrityCard).toContainText(" 0 mismatched");
  const tamperedPath =
    "General/Production entrypoint import/Conversation.md";
  await page.evaluate((relativePath) => {
    const files = (window as unknown as {
      __cbmMockFiles: Map<string, Uint8Array>;
    }).__cbmMockFiles;
    const bytes = files.get(relativePath);
    if (bytes === undefined) {
      throw new Error("missing markdown for tamper check");
    }
    const copy = bytes.slice();
    // Same-size substitution of an ordinary letter keeps the file parseable.
    const at = copy.findIndex((byte) => byte === 0x65);
    copy[at] = 0x45;
    (window as unknown as { __cbmTamperOriginal: Uint8Array }).__cbmTamperOriginal = bytes;
    files.set(relativePath, copy);
  }, tamperedPath);
  await verifyIntegrity.click();
  await expect(integrityCard).toContainText(
    /[1-9][0-9]* mismatched/,
    { timeout: 60_000 },
  );
  await expect(integrityCard).not.toContainText("Result: pass");
  await page.evaluate((relativePath) => {
    const scope = window as unknown as {
      __cbmMockFiles: Map<string, Uint8Array>;
      __cbmTamperOriginal: Uint8Array;
    };
    scope.__cbmMockFiles.set(relativePath, scope.__cbmTamperOriginal);
  }, tamperedPath);
  await verifyIntegrity.click();
  await expect(integrityCard).toContainText(" 0 mismatched", { timeout: 60_000 });

  const derivedEvidence =
    await page.evaluate(
      async () => {
        const files =
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles;
        const required = [
          "Derived/Offline Reader/index.html",
          "Derived/Offline Reader/reader-data.json",
          "Derived/Offline Reader/reader-manifest.json",
          "Derived/Redacted Share Copy/entrypoint-conv/Redacted Share Copy.md",
          "Derived/Redacted Share Copy/entrypoint-conv/redacted-share-copy-manifest.json",
          "Derived/OPTIONAL_DERIVED_VERIFICATION.json",
        ];
        const digest = async (
          relativePath: string,
        ) => {
          const bytes =
            files.get(relativePath);
          if (bytes === undefined) {
            throw new Error(
              "missing file after derived generation: " +
                relativePath,
            );
          }
          const hash =
            await crypto.subtle.digest(
              "SHA-256",
              bytes.slice().buffer as ArrayBuffer,
            );
          return Array.from(
            new Uint8Array(hash),
          )
            .map((byte) =>
              byte
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
        };
        return {
          missing:
            required.filter(
              (relativePath) =>
                !files.has(
                  relativePath,
                ),
            ),
          index:
            await digest(
              "Index/Archive Index.sqlite",
            ),
          markdown:
            await digest(
              "General/Production entrypoint import/Conversation.md",
            ),
        };
      },
    );
  expect(
    derivedEvidence.missing,
  ).toEqual([]);
  expect(
    derivedEvidence.index,
  ).toBe(
    canonicalHashesBeforeDerived
      .index,
  );
  expect(
    derivedEvidence.markdown,
  ).toBe(
    canonicalHashesBeforeDerived
      .markdown,
  );

  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name:
          "Incremental Sync",
      },
    )
    .click();
  await confirmReview(page);
  await expect(status)
    .toContainText(
      "incremental-sync settled: committed 0, unchanged 1",
      { timeout: 30_000 },
    );
  const incrementalScopeIndex =
    await inspectMockArchiveIndex(
      page,
    );
  const incrementalScope =
    JSON.parse(
      incrementalScopeIndex.runs[0]!
        .scope_json,
    ) as {
      readonly backupCompletePrecondition?: {
        readonly valid: boolean;
        readonly priorCompletedRunId:
          string | null;
        readonly issueCodes:
          readonly string[];
      };
    };
  expect(
    incrementalScope
      .backupCompletePrecondition,
  ).toEqual({
    valid: true,
    priorCompletedRunId:
      fullExportScopeIndex.runs[0]!
        .run_id,
    issueCodes: [],
  });

  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name:
          "Current Thread",
      },
    )
    .click();
  await confirmReview(page);
  await expect(status)
    .toContainText(
      "current-thread settled: committed 0, unchanged 1",
      { timeout: 30_000 },
    );
  await dialog
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();
  await expect(selection)
    .toContainText(
      "2023-11-14T22:13:30.000Z",
    );
  await expect(selection)
    .not.toContainText(
      "date unavailable",
    );

  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await expect(recoveryButton)
    .toBeDisabled();

  const recoveryRecordPath =
    "General/Production entrypoint import/_record.json";
  const recoveryRecordBytes =
    await page.evaluate(
      (pathValue) => {
        const files =
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles;
        const bytesValue =
          files.get(pathValue);
        if (bytesValue === undefined) {
          throw new Error(
            "expected canonical recovery record before damage",
          );
        }
        files.delete(pathValue);
        return Array.from(bytesValue);
      },
      recoveryRecordPath,
    );

  await dialog
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Refresh health",
      },
    )
    .click();
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await expect(recoveryButton)
    .toBeEnabled();

  await recoveryButton.click();
  await expect(status)
    .toContainText(
      "recovery settled: committed 0, unchanged 0, rejected 0, unavailable 1, skipped 0, failed 0",
      { timeout: 30_000 },
    );

  await page.evaluate(
    ({ pathValue, bytesValue }) => {
      (
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
        }
      ).__cbmMockFiles.set(
        pathValue,
        new Uint8Array(bytesValue),
      );
    },
    {
      pathValue:
        recoveryRecordPath,
      bytesValue:
        recoveryRecordBytes,
    },
  );
  await dialog
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Refresh health",
      },
    )
    .click();
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await expect(recoveryButton)
    .toBeDisabled();

  await page.evaluate(() => {
    const files =
      (
        window as unknown as {
          __cbmMockFiles:
            Map<string, Uint8Array>;
        }
      ).__cbmMockFiles;
    const target =
      files.get(
        "Index/Archive Index.sqlite",
      );
    if (target === undefined) {
      throw new Error(
        "expected canonical Archive Index before residue injection",
      );
    }
    files.set(
      "Index/Archive Index.sqlite.next",
      target.slice(),
    );
  });
  await dialog
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Refresh health",
      },
    )
    .click();
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await expect(recoveryButton)
    .toBeEnabled();
  for (const name of [
    "Full Export",
    "Incremental Sync",
    "Current Thread",
  ]) {
    await expect(
      dialog.getByRole(
        "button",
        { name },
      ),
    ).toBeDisabled();
  }

  // Round 4 (defect C): the recovery-required state is announced
  // consistently, and Recovery completes the replacement locally.
  await expect(status)
    .toContainText(
      "Recovery required before ordinary runs",
    );
  await expect(
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    ),
  ).toHaveAttribute(
    "data-cbm-archive-recovery",
    "required",
  );
  const providerRequestsBeforeRecovery =
    await page.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .filter((entry) =>
            entry.name.includes("/backend-api/"),
          ).length,
    );
  await recoveryButton.click();
  await expect(status)
    .toContainText(
      "Recovery completed the interrupted canonical Archive Index replacement",
      { timeout: 30_000 },
    );
  expect(
    await page.evaluate(
      () =>
        performance
          .getEntriesByType("resource")
          .filter((entry) =>
            entry.name.includes("/backend-api/"),
          ).length,
    ),
  ).toBe(providerRequestsBeforeRecovery);
  expect(
    await page.evaluate(() =>
      (
        window as unknown as {
          __cbmMockFiles:
            Map<string, Uint8Array>;
        }
      ).__cbmMockFiles.has(
        "Index/Archive Index.sqlite.next",
      ),
    ),
  ).toBe(false);
  await expect(
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    ),
  ).toHaveAttribute(
    "data-cbm-archive-recovery",
    "stable",
  );
  await expect(dialog)
    .not.toContainText(
      "replacement recovery is required",
    );
  await expect(recoveryButton)
    .toBeDisabled();
  for (const name of [
    "Full Export",
    "Incremental Sync",
    "Current Thread",
  ]) {
    await expect(
      dialog.getByRole(
        "button",
        { name },
      ),
    ).toBeEnabled();
  }

  const archive =
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    );
  await expect(archive)
    .toHaveAttribute(
      "data-cbm-archive-status",
      "projected",
    );
  await expect(archive)
    .toContainText(
      "Conversations",
    );
  await expect(archive)
    .toContainText(
      "Revision / increment state",
    );
  await expect(archive)
    .toContainText(
      "Semantic work",
    );
  await expect(archive)
    .toContainText(
      "Offline Reader",
    );
  await expect(archive)
    .toContainText(
      "Derived Redacted Share Copy",
    );
  await expect(archive)
    .toContainText(
      "Durable run reports",
    );

  const archivePaths =
    await page.evaluate(
      () =>
        Array.from(
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles.keys(),
        ).sort(),
    );
  expect(archivePaths).toEqual(
    expect.arrayContaining([
      "Index/Archive Index.sqlite",
      "General/Production entrypoint import/Raw Conversation.json",
      "General/Production entrypoint import/Normalized Conversation.json",
      "General/Production entrypoint import/Conversation.md",
      "General/Production entrypoint import/Conversation.docx",
      "General/Production entrypoint import/Conversation - Full Fidelity.md",
      "General/Production entrypoint import/_verification.json",
      "General/Production entrypoint import/Attachments/note.txt",
    ]),
  );
  // Output Set v2 (spec 05 43.1): the retired Full Fidelity DOCX is never produced.
  expect(archivePaths).not.toContain(
    "General/Production entrypoint import/Conversation - Full Fidelity.docx",
  );

  const finalAuthorityEvidence =
    await page.evaluate(() => {
      const files =
        (
          window as unknown as {
            __cbmMockFiles:
              Map<
                string,
                Uint8Array
              >;
          }
        ).__cbmMockFiles;
      const decoder =
        new TextDecoder();
      const reportEntries =
        Array.from(
          files.entries(),
        ).filter(
          ([path]) =>
            path.endsWith(
              "/execution-report.json",
            ),
        );
      const manifestEntries =
        Array.from(
          files.entries(),
        ).filter(
          ([path]) =>
            path.endsWith(
              "/run-manifest.json",
            ),
        );
      const summaryPaths =
        Array.from(
          files.keys(),
        ).filter(
          (path) =>
            path.endsWith(
              "/Run Summary.md",
            ),
        );
      return {
        reports:
          reportEntries.map(
            ([path, bytes]) => {
              const parsed =
                JSON.parse(
                  decoder.decode(
                    bytes,
                  ),
                ) as {
                  authority: string;
                  persisted: boolean;
                  headline: string;
                  mode: string;
                  cleanComplete: boolean;
                  blockingReasons:
                    readonly string[];
                };
              return {
                path,
                ...parsed,
              };
            },
          ),
        manifests:
          manifestEntries.map(
            ([path, bytes]) => {
              const parsed =
                JSON.parse(
                  decoder.decode(
                    bytes,
                  ),
                ) as {
                  state: string;
                  loggerHealth: string;
                  loss: {
                    total: number;
                  };
                  finalFlush:
                    | {
                        sequenceReconciled:
                          boolean;
                        durableCountReconciled:
                          boolean;
                        indexCountReconciled:
                          boolean;
                        integrityContinuityReconciled:
                          boolean;
                      }
                    | null;
                };
              return {
                path,
                ...parsed,
              };
            },
          ),
        summaryPaths,
      };
    });

  expect(
    finalAuthorityEvidence.reports,
  ).toHaveLength(4);
  expect(
    new Set(
      finalAuthorityEvidence.reports.map(
        (report) =>
          report.mode,
      ),
    ),
  ).toEqual(
    new Set([
      "full-export",
      "incremental-sync",
      "current-thread",
      "recovery",
    ]),
  );
  const recoveryReport =
    finalAuthorityEvidence.reports.find(
      (report) =>
        report.mode === "recovery",
    );
  expect(recoveryReport).toMatchObject({
    authority: "T030",
    persisted: true,
    headline: "failed",
    cleanComplete: false,
  });
  expect(
    recoveryReport?.blockingReasons,
  ).toEqual(
    expect.arrayContaining([
      "completion-evidence:verification-artifact-verifier-mismatch",
      "filesystem-unhealthy",
      "missing-content",
      "terminal-not-complete",
      "unresolved-problem",
      "verifier-failed",
    ]),
  );
  for (
    const report of
      finalAuthorityEvidence.reports.filter(
        (entry) =>
          entry.mode !== "recovery",
      )
  ) {
    expect(report).toMatchObject({
      authority: "T030",
      persisted: true,
      headline:
        "clean-complete",
      cleanComplete: true,
      blockingReasons: [],
    });
  }
  expect(
    finalAuthorityEvidence.manifests,
  ).toHaveLength(4);
  for (
    const manifest of
      finalAuthorityEvidence.manifests
  ) {
    expect(manifest).toMatchObject({
      state: "FINALIZED",
      loggerHealth: "HEALTHY",
      loss: { total: 0 },
    });
    expect(
      manifest.finalFlush,
    ).toMatchObject({
      sequenceReconciled: true,
      durableCountReconciled: true,
      indexCountReconciled: true,
      integrityContinuityReconciled: true,
    });
  }
  expect(
    finalAuthorityEvidence.summaryPaths,
  ).toHaveLength(4);

  await page.evaluate(() => {
    (
      window as unknown as {
        __cbmMockFailWriteSuffixes:
          Set<string>;
      }
    ).__cbmMockFailWriteSuffixes.add(
      "/Run Summary.md.next",
    );
  });
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Incremental Sync",
      },
    )
    .click();
  await confirmReview(page);
  await expectWorkflowStatusWithDiagnostics(
    page,
    status,
    "did not complete",
    30_000,
  );
  await expect(
    operational,
  ).toHaveAttribute(
    "data-cbm-runtime-status",
    "failed",
  );
  await expect(
    dialog.getByRole("heading", {
      name: "Backup failed",
    }),
  ).toBeVisible();
  await expect(status)
    .toContainText(
      "durable problem record was saved",
    );
  await expect(status)
    .toContainText(
      "Review Problems",
    );
  await expect(status).toContainText("Technical details are on the Run tab.");
  // Failed Results: plain reason first, a direct route to Problems, and the failure code only under Technical details.
  const failedReview = dialog.locator('[data-cbm-section="review"]');
  await expect(failedReview.getByRole("button", { name: "Open Problems", exact: true })).toBeVisible();
  await expect(failedReview.locator("p.projection-note").first()).not.toContainText("FINAL_FLUSH_FAILED");
  await expect(failedReview.locator("details.disclosure > summary")).toHaveText("Technical details");
  await expect(failedReview.locator("[data-cbm-technical-detail]")).toContainText("FINAL_FLUSH_FAILED");
  await page.evaluate(() => {
    (
      window as unknown as {
        __cbmMockFailWriteSuffixes:
          Set<string>;
      }
    ).__cbmMockFailWriteSuffixes.clear();
  });
  const finalizationFailureIndex =
    await inspectMockArchiveIndex(page);
  const finalizationFailureRun =
    finalizationFailureIndex.runs[0];
  expect(finalizationFailureRun).toMatchObject({
    status: "FAILED",
  });
  expect(
    finalizationFailureRun?.ended_at,
  ).not.toBeNull();
  const durableFinalizationProblem =
    finalizationFailureIndex.problems.find(
      (problem) =>
        problem.run_id ===
          finalizationFailureRun?.run_id &&
        problem.category ===
          "integrity-failure" &&
        problem.state ===
          "BLOCKED" &&
        problem.detail_json.includes(
          "FINAL_FLUSH_FAILED",
        ),
    );
  expect(
    durableFinalizationProblem,
  ).toBeDefined();
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-workflow-actionable",
    "true",
  );

  liveSourceAvailable = false;
  await dialog
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();

  const importInput =
    selection.getByLabel(
      "Choose official ChatGPT export ZIP or conversations JSON",
    );
  const assessImport =
    selection.getByRole(
      "button",
      {
        name:
          "Assess selected export",
      },
    );

  await importInput.setInputFiles({
    name:
      "collision-manual.json",
    mimeType:
      "application/json",
    buffer:
      Buffer.from(
        collisionExportFixture(
          "entrypoint-collision-manual",
          "Manual collision choice",
        ),
        "utf8",
      ),
  });
  await assessImport.click();
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "collision-manual.json",
  );
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "trust structured-complete",
  );

  // The automatic Offline Reader pass that follows a changed run ends with
  // an Archive refresh that re-renders the Selection panel (replacing the
  // native file input). Count its terminal writes so the second import is
  // only selected after that pass has finished.
  await page.evaluate(() => {
    const host = document.querySelector(
      "#chatgpt-backup-manager-ui",
    ) as HTMLElement;
    const counted = window as unknown as {
      __cbmReaderPassesDone: number;
    };
    counted.__cbmReaderPassesDone = 0;
    new MutationObserver(() => {
      if (
        host.dataset.cbmOfflineReader !==
        "generating"
      ) {
        counted.__cbmReaderPassesDone += 1;
      }
    }).observe(host, {
      attributes: true,
      attributeFilter: [
        "data-cbm-offline-reader",
      ],
    });
  });
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Full Export",
      },
    )
    .click();
  await confirmReview(page);
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-run-source",
    "prepared-fallback",
    { timeout: 10_000 },
  );

  const collisionDialog =
    page.getByRole(
      "alertdialog",
      {
        name:
          "Archive path collision",
      },
    );
  await expect(
    collisionDialog,
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    collisionDialog.locator(
      ".cbm-collision-countdown",
    ),
  ).toContainText(
    "Automatic safe version in",
  );
  await collisionDialog
    .getByRole(
      "button",
      {
        name:
          /Use Version 1:/,
      },
    )
    .click();
  await expect(status)
    .toContainText(
      "full-export settled: committed 1",
      { timeout: 30_000 },
    );
  await expect(status)
    .toContainText(
      "Complete",
    );
  await expect(
    collisionDialog,
  ).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __cbmReaderPassesDone: number;
            }
          ).__cbmReaderPassesDone,
      ),
    )
    .toBeGreaterThan(0);
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-workflow-actionable",
    "true",
  );

  await dialog
    .getByRole("tab", {
      name: "Scan & Select",
    })
    .click();
  await importInput.setInputFiles({
    name:
      "collision-timeout.json",
    mimeType:
      "application/json",
    buffer:
      Buffer.from(
        collisionExportFixture(
          "entrypoint-collision-timeout",
          "Automatic collision choice",
        ),
        "utf8",
      ),
  });
  await assessImport.click();
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "collision-timeout.json",
  );
  await expect(
    selection.locator(
      ".source-diagnostics strong",
    ),
  ).toContainText(
    "trust structured-complete",
  );

  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Full Export",
      },
    )
    .click();
  await confirmReview(page);
  await expect(
    collisionDialog,
  ).toBeVisible({
    timeout: 30_000,
  });
  const automaticStartedAt =
    Date.now();
  await expect(
    collisionDialog.locator(
      ".cbm-collision-countdown",
    ),
  ).toContainText(
    "Automatic safe version in",
  );
  await expect(status)
    .toContainText(
      "full-export settled: committed 1",
      { timeout: 35_000 },
    );
  const automaticElapsedMs =
    Date.now() -
    automaticStartedAt;
  expect(
    automaticElapsedMs,
  ).toBeGreaterThanOrEqual(
    9_000,
  );
  await expect(status)
    .toContainText(
      "Complete",
    );
  await expect(
    collisionDialog,
  ).toBeHidden();

  await expect(archive)
    .toContainText("3");

  const collisionEvidence =
    await page.evaluate(() => {
      const files =
        (
          window as unknown as {
            __cbmMockFiles:
              Map<
                string,
                Uint8Array
              >;
          }
        ).__cbmMockFiles;
      const decoder =
        new TextDecoder();
      const reports =
        Array.from(
          files.entries(),
        )
          .filter(
            ([path]) =>
              path.endsWith(
                "/execution-report.json",
              ),
          )
          .map(
            ([path, bytes]) => ({
              path,
              report:
                JSON.parse(
                  decoder.decode(
                    bytes,
                  ),
                ) as {
                  authority: string;
                  persisted: boolean;
                  headline: string;
                  mode: string;
                  cleanComplete: boolean;
                  blockingReasons:
                    readonly string[];
                  collisions: {
                    unresolvedCollisionCount:
                      number;
                    collisionCount:
                      number | null;
                    manuallyResolvedCount:
                      number | null;
                    automaticallyVersionedCount:
                      number | null;
                    exactResultingPaths:
                      readonly string[] | null;
                  };
                },
            }),
          )
          .filter(
            (item) =>
              item.report
                .collisions
                .collisionCount ===
              1,
          );
      return {
        reports,
        archivePaths:
          Array.from(
            files.keys(),
          ).sort(),
      };
    });

  expect(
    collisionEvidence.reports,
  ).toHaveLength(2);
  const manualCollision =
    collisionEvidence.reports.find(
      (item) =>
        item.report.collisions
          .manuallyResolvedCount ===
        1,
    );
  const automaticCollision =
    collisionEvidence.reports.find(
      (item) =>
        item.report.collisions
          .automaticallyVersionedCount ===
        1,
    );
  expect(
    manualCollision?.report,
  ).toMatchObject({
    authority: "T030",
    persisted: true,
    headline: "clean-complete",
    mode: "full-export",
    cleanComplete: true,
    blockingReasons: [],
    collisions: {
      unresolvedCollisionCount: 0,
      collisionCount: 1,
      manuallyResolvedCount: 1,
      automaticallyVersionedCount: 0,
      exactResultingPaths: [
        "General/Production entrypoint import (Version 1)",
      ],
    },
  });
  expect(
    automaticCollision?.report,
  ).toMatchObject({
    authority: "T030",
    persisted: true,
    headline: "clean-complete",
    mode: "full-export",
    cleanComplete: true,
    blockingReasons: [],
    collisions: {
      unresolvedCollisionCount: 0,
      collisionCount: 1,
      manuallyResolvedCount: 0,
      automaticallyVersionedCount: 1,
      exactResultingPaths: [
        "General/Production entrypoint import (Version 2)",
      ],
    },
  });
  expect(
    collisionEvidence.archivePaths,
  ).toEqual(
    expect.arrayContaining([
      "General/Production entrypoint import (Version 1)/Raw Conversation.json",
      "General/Production entrypoint import (Version 2)/Raw Conversation.json",
    ]),
  );

  const host =
    page.locator(
      "#chatgpt-backup-manager-ui",
    );
  await expect(host)
    .toHaveAttribute(
      "data-cbm-live-acquisition",
      "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    );
  await expect(host)
    .toHaveAttribute(
      "data-cbm-workflow-actionable",
      "true",
    );
  expect(
    unexpectedNetwork,
  ).toEqual([]);

  const candidatePath =
    path.join(
      process.cwd(),
      "dist/chatgpt-backup-manager.user.js",
    );
  const candidateBytes =
    await readFile(
      candidatePath,
    );
  const userscriptSha256 =
    createHash("sha256")
      .update(candidateBytes)
      .digest("hex");
  const evidenceDirectory =
    path.join(
      process.cwd(),
      "test-results/production-entrypoint",
    );
  await mkdir(
    evidenceDirectory,
    {
      recursive: true,
    },
  );
  await writeFile(
    path.join(
      evidenceDirectory,
      "production-entrypoint-qualification.json",
    ),
    JSON.stringify(
      {
        schemaVersion: 1,
        gate:
          "PRODUCTION_ENTRYPOINT",
        status: "pass",
        candidateUserscript:
          "dist/chatgpt-backup-manager.user.js",
        userscriptSha256,
        productionComposition:
          "production-entrypoint-1",
        liveAcquisitionStatus:
          "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
        expectedLiveNetworkRequestCount:
          expectedLiveNetwork.length,
        expectedLiveNetworkRequestClasses:
          Array.from(
            new Set(
              expectedLiveNetwork.map(
                (url) => {
                  const parsed =
                    new URL(url);
                  if (
                    parsed.pathname ===
                    "/api/auth/session"
                  ) {
                    return "session";
                  }
                  if (
                    parsed.pathname ===
                    "/backend-api/conversations"
                  ) {
                    return "inventory";
                  }
                  if (
                    parsed.pathname.includes(
                      "/files/",
                    )
                  ) {
                    return "attachment";
                  }
                  return "conversation-or-project";
                },
              ),
            ),
          ).sort(),
        runtimeInitialState:
          "no-active-run",
        archiveInitialState:
          "no-archive-selected",
        manualImportAssessment: {
          trustClass:
            "structured-complete",
          completenessState:
            "COMPLETE",
        },
        workflowModesInitiallyDisabled:
          [],
        workflowModesActionable:
          true,
        workflowExecution: {
          fullExport:
            "committed-1",
          incrementalSync:
            "unchanged-1",
          currentThread:
            "unchanged-1",
          recovery:
            "unavailable-1",
        },
        canonicalArchiveEvidence: {
          index:
            "Index/Archive Index.sqlite",
          raw:
            "General/Production entrypoint import/Raw Conversation.json",
          verification:
            "General/Production entrypoint import/_verification.json",
          attachment:
            "General/Production entrypoint import/Attachments/note.txt",
        },
        collisionQualification: {
          gate:
            "T005_PRODUCTION_COLLISION",
          decisionWindowMs:
            10_000,
          uiDecisionWindowObserved:
            true,
          manual: {
            decisionSource:
              "manual",
            resultingPath:
              manualCollision
                ?.report
                .collisions
                .exactResultingPaths
                ?.[0] ??
              null,
            t030Headline:
              manualCollision
                ?.report
                .headline ??
              null,
          },
          timeout: {
            decisionSource:
              "timeout",
            minimumObservedWaitMs:
              automaticElapsedMs,
            resultingPath:
              automaticCollision
                ?.report
                .collisions
                .exactResultingPaths
                ?.[0] ??
              null,
            t030Headline:
              automaticCollision
                ?.report
                .headline ??
              null,
          },
        },
        finalAuthorityEvidence: {
          t030ExecutionReportCount:
            finalAuthorityEvidence
              .reports.length,
          t030CleanCompleteModes:
            finalAuthorityEvidence
              .reports
              .filter(
                (report) =>
                  report.authority ===
                    "T030" &&
                  report.persisted ===
                    true &&
                  report.cleanComplete ===
                    true &&
                  report.headline ===
                    "clean-complete" &&
                  report.blockingReasons
                    .length === 0,
              )
              .map(
                (report) =>
                  report.mode,
              )
              .sort(),
          forensicManifestCount:
            finalAuthorityEvidence
              .manifests.length,
          forensicHealthyFinalizedCount:
            finalAuthorityEvidence
              .manifests
              .filter(
                (manifest) =>
                  manifest.state ===
                    "FINALIZED" &&
                  manifest.loggerHealth ===
                    "HEALTHY" &&
                  manifest.loss.total ===
                    0 &&
                  manifest.finalFlush
                    ?.sequenceReconciled ===
                    true &&
                  manifest.finalFlush
                    ?.durableCountReconciled ===
                    true &&
                  manifest.finalFlush
                    ?.indexCountReconciled ===
                    true &&
                  manifest.finalFlush
                    ?.integrityContinuityReconciled ===
                    true,
              ).length,
          runSummaryCount:
            finalAuthorityEvidence
              .summaryPaths.length,
        },
        unexpectedNetworkRequestCount:
          unexpectedNetwork.length,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
});


test("Manual Resume exposes every open lineage through an exact run selector", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType:
          "application/json",
        body: JSON.stringify({
          error:
            "no provider request expected in run-selector regression",
        }),
      });
    },
  );

  await page.goto(
    "https://chatgpt.com/",
  );
  await installMockArchiveFileSystem(
    page,
  );
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await openForegroundManager(page);
  let dialog =
    page.getByRole("dialog", {
      name:
        "ChatGPT Backup Manager",
    });
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-destination-state]",
    ),
  ).toContainText("Attached");
  await page.waitForFunction(
    () =>
      (
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
        }
      ).__cbmMockFiles.has(
        "Index/Archive Index.sqlite",
      ),
  );

  const newerRunId =
    "run-resume-newer";
  const olderRunId =
    "run-resume-older";
  await mutateMockArchiveIndex(
    page,
    (database) => {
      for (
        const [
          runIdValue,
          startedAt,
          status,
        ] of [
          [
            newerRunId,
            "2026-10-09T06:10:00.000Z",
            "RUNNING",
          ],
          [
            olderRunId,
            "2026-10-09T06:00:00.000Z",
            "INTERRUPTED",
          ],
        ] as const
      ) {
        execute(
          database,
          `INSERT INTO runs(
             run_id,
             mode,
             started_at,
             ended_at,
             status,
             scope_json,
             settings_fingerprint,
             archive_base_generation,
             archive_final_generation,
             summary_relpath,
             forensic_manifest_relpath
           ) VALUES(
             ?1,
             'incremental-sync',
             ?2,
             NULL,
             ?3,
             ?4,
             ?5,
             0,
             NULL,
             NULL,
             NULL
           )`,
          [
            runIdValue,
            startedAt,
            status,
            JSON.stringify({
              destination:
                "Archive Root",
              selectedConversationIds:
                [],
            }),
            "settings-" +
              runIdValue,
          ],
        );
      }
    },
  );

  const snapshot =
    await page.evaluate(() => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      return {
        files: Array.from(
          host.__cbmMockFiles
            .entries(),
          ([filePath, bytes]) => [
            filePath,
            Array.from(bytes),
          ] as const,
        ),
        directories:
          Array.from(
            host
              .__cbmMockDirectories,
          ),
      };
    });

  await page.reload();
  await installMockArchiveFileSystem(
    page,
  );
  await page.evaluate(
    (archiveSnapshot) => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      host.__cbmMockFiles.clear();
      for (
        const [
          filePath,
          bytes,
        ] of archiveSnapshot.files
      ) {
        host.__cbmMockFiles.set(
          filePath,
          Uint8Array.from(bytes),
        );
      }
      host
        .__cbmMockDirectories
        .clear();
      for (
        const directory of
          archiveSnapshot.directories
      ) {
        host
          .__cbmMockDirectories
          .add(directory);
      }
    },
    snapshot,
  );
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await openForegroundManager(page);
  dialog =
    page.getByRole("dialog", {
      name:
        "ChatGPT Backup Manager",
    });
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();

  const runSelector =
    dialog.locator(
      "select[data-cbm-resume-run-select]",
    );
  await expect(
    runSelector,
  ).toHaveCount(1);
  await expect(
    runSelector.locator("option"),
  ).toHaveCount(2);
  await expect(
    runSelector,
  ).toHaveValue(newerRunId);
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-resumable-run-id",
    newerRunId,
  );

  const resumeButton =
    dialog.getByRole("button", {
      name:
        "Resume interrupted run",
    });
  await expect(
    resumeButton,
  ).toBeEnabled();

  await runSelector.selectOption(
    olderRunId,
  );
  await expect(
    runSelector,
  ).toHaveValue(olderRunId);
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-resumable-run-id",
    olderRunId,
  );
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(olderRunId);
  await expect(
    resumeButton,
  ).toBeEnabled();

  await runSelector.selectOption(
    newerRunId,
  );
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-resumable-run-id",
    newerRunId,
  );
});

test("Manual Resume survives reload, preserves run lineage, and does not replay completed promotion", async ({
  page,
}) => {
  test.setTimeout(360_000);
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });

  let providerRequestCount = 0;
  let resumeSourceFailure = false;
  let completedResumeAVisible = true;
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      const requestUrl =
        new URL(
          route.request().url(),
        );
      const pathValue =
        requestUrl.pathname;
      if (
        pathValue.startsWith(
          "/api/",
        ) ||
        pathValue.startsWith(
          "/backend-api/",
        )
      ) {
        providerRequestCount += 1;
      }

      if (
        pathValue ===
        "/api/auth/session"
      ) {
        if (resumeSourceFailure) {
          await route.fulfill({
            status: 503,
            contentType:
              "application/json",
            body: JSON.stringify({
              error:
                "synthetic transient Resume source failure",
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            accessToken:
              "mock-resume-session-token",
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/conversations"
      ) {
        const archived =
          requestUrl.searchParams
            .get("is_archived") ===
          "true";
        const starred =
          requestUrl.searchParams
            .get("is_starred") ===
          "true";
        const visibleItems =
          completedResumeAVisible
            ? [
                {
                  id:
                    "resume-a",
                  title:
                    "Production entrypoint import",
                  create_time:
                    1_700_002_000,
                  update_time:
                    1_700_002_010,
                },
                {
                  id:
                    "resume-b",
                  title:
                    "Production entrypoint import",
                  create_time:
                    1_700_003_000,
                  update_time:
                    1_700_003_010,
                },
              ]
            : [
                {
                  id:
                    "resume-b",
                  title:
                    "Production entrypoint import",
                  create_time:
                    1_700_003_000,
                  update_time:
                    1_700_003_010,
                },
              ];
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            total:
              archived ||
              starred
                ? 0
                : visibleItems.length,
            items:
              archived ||
              starred
                ? []
                : visibleItems,
          }),
        });
        return;
      }
      if (
        pathValue ===
        "/backend-api/gizmos/snorlax/sidebar"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body: JSON.stringify({
            items: [],
            cursor: null,
          }),
        });
        return;
      }
      if (
        pathValue ===
          "/backend-api/conversation/resume-a" ||
        pathValue ===
          "/backend-api/conversation/resume-b"
      ) {
        const id =
          pathValue.endsWith(
            "resume-a",
          )
            ? "resume-a"
            : "resume-b";
        await route.fulfill({
          status: 200,
          contentType:
            "application/json",
          body:
            collisionExportFixture(
              id,
              "Resume body " + id,
            ).slice(1, -1),
        });
        return;
      }
      if (
        route.request()
          .resourceType() ===
        "document"
      ) {
        await route.fulfill({
          status: 200,
          contentType:
            "text/html",
          body: hostHtml(),
        });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType:
          "application/json",
        body: JSON.stringify({
          error:
            "unexpected resume endpoint",
          path: pathValue,
        }),
      });
    },
  );

  await page.goto(
    "https://chatgpt.com/c/resume-a",
  );
  await installMockArchiveFileSystem(
    page,
  );
  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await openForegroundManager(page);
  let dialog =
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    );
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Scan ChatGPT",
      },
    )
    .click();

  const selection =
    dialog.locator(
      '[data-cbm-section="selection-import"]',
    );
  await expect(selection)
    .toContainText(
      "2/2 conversations visible",
      {
        timeout: 30_000,
      },
    );
  await selection
    .locator(
      'input[data-conversation-id="resume-a"]',
    )
    .check();
  await selection
    .locator(
      'input[data-conversation-id="resume-b"]',
    )
    .check();
  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Full Export",
      },
    )
    .click();
  await confirmReview(page);

  let collisionDialog =
    page.getByRole(
      "alertdialog",
      {
        name:
          "Archive path collision",
      },
    );
  await expect(
    collisionDialog,
  ).toBeVisible({
    timeout: 30_000,
  });

  // Freeze the synthetic page at the crash checkpoint. Snapshotting the WASM
  // index can outlast the chooser's ten-second fallback on a loaded machine.
  await page.evaluate(() => {
    const latest = window.setTimeout(() => undefined, 0);
    window.clearTimeout(latest);
    for (let id = Number(latest); id >= 0; id -= 1) window.clearTimeout(id);
  });

  const interrupted =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    interrupted.runs,
  ).toHaveLength(1);
  const interruptedRun =
    interrupted.runs[0]!;
  expect(
    interruptedRun,
  ).toMatchObject({
    status: "RUNNING",
    ended_at: null,
  });
  expect(
    JSON.parse(
      interruptedRun.scope_json,
    ).selectedConversationIds,
  ).toEqual([
    "resume-a",
    "resume-b",
  ]);
  const interruptedItems =
    interrupted.runItems.filter(
      (item) =>
        item.run_id ===
        interruptedRun.run_id,
    );
  expect(
    interruptedItems,
  ).toHaveLength(2);
  expect(
    interruptedItems.find(
      (item) =>
        item.conversation_id ===
        "resume-a",
    ),
  ).toMatchObject({
    conversation_id:
      "resume-a",
    status:
      "ACCEPTED_NEW",
    attempt_count: 1,
  });
  expect(
    interruptedItems.find(
      (item) =>
        item.conversation_id ===
        "resume-b",
    ),
  ).toMatchObject({
    conversation_id:
      "resume-b",
    status:
      "RUNNING",
    attempt_count: 1,
  });

  const archiveSnapshot =
    await page.evaluate(() => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      return {
        files: Array.from(
          host.__cbmMockFiles
            .entries(),
          ([filePath, bytes]) => [
            filePath,
            Array.from(bytes),
          ] as const,
        ),
        directories:
          Array.from(
            host
              .__cbmMockDirectories,
          ),
      };
    });
  const requestsBeforeReload =
    providerRequestCount;

  await page.reload();
  await installMockArchiveFileSystem(
    page,
  );
  await page.evaluate(
    (snapshot) => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      host.__cbmMockFiles.clear();
      for (
        const [
          filePath,
          bytes,
        ] of snapshot.files
      ) {
        host.__cbmMockFiles.set(
          filePath,
          Uint8Array.from(
            bytes,
          ),
        );
      }
      host
        .__cbmMockDirectories
        .clear();
      for (
        const directory of
          snapshot.directories
      ) {
        host
          .__cbmMockDirectories
          .add(directory);
      }
    },
    archiveSnapshot,
  );

  // Build the all-terminal interrupted fixture only after reload, before the
  // userscript is reinstalled. The original collision chooser has a bounded
  // auto-decision timer, so mutating the live pre-reload page can race the
  // workflow to terminal completion and produce a false KBUG-044 fixture.
  await mutateMockArchiveIndex(
    page,
    (database) => {
      const row =
        queryRows<{
          scope_json: string;
        }>(
          database,
          "SELECT scope_json FROM runs WHERE run_id = ?1",
          [interruptedRun.run_id],
        )[0];
      if (row === undefined) {
        throw new Error(
          "expected interrupted run while preparing all-terminal Resume snapshot",
        );
      }
      const scope =
        JSON.parse(
          row.scope_json,
        ) as Record<string, unknown>;
      scope.selectedConversationIds =
        ["resume-a"];
      execute(
        database,
        "UPDATE runs SET scope_json = ?1 WHERE run_id = ?2",
        [
          JSON.stringify(scope),
          interruptedRun.run_id,
        ],
      );
      execute(
        database,
        "DELETE FROM run_items WHERE run_id = ?1 AND conversation_id = ?2",
        [
          interruptedRun.run_id,
          "resume-b",
        ],
      );
    },
  );
  const allTerminalBeforeRestore =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    allTerminalBeforeRestore.runs,
  ).toHaveLength(1);
  expect(
    allTerminalBeforeRestore.runs[0],
  ).toMatchObject({
    run_id:
      interruptedRun.run_id,
    status: "RUNNING",
    ended_at: null,
  });
  expect(
    allTerminalBeforeRestore
      .runItems.filter(
        (item) =>
          item.run_id ===
          interruptedRun.run_id,
      ),
  ).toHaveLength(1);
  const allTerminalArchiveSnapshot =
    await page.evaluate(() => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      return {
        files: Array.from(
          host.__cbmMockFiles
            .entries(),
          ([filePath, bytes]) => [
            filePath,
            Array.from(bytes),
          ] as const,
        ),
        directories:
          Array.from(
            host
              .__cbmMockDirectories,
          ),
      };
    });
  await page.evaluate(
    (snapshot) => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      host.__cbmMockFiles.clear();
      for (
        const [
          filePath,
          bytes,
        ] of snapshot.files
      ) {
        host.__cbmMockFiles.set(
          filePath,
          Uint8Array.from(
            bytes,
          ),
        );
      }
      host
        .__cbmMockDirectories
        .clear();
      for (
        const directory of
          snapshot.directories
      ) {
        host
          .__cbmMockDirectories
          .add(directory);
      }
    },
    archiveSnapshot,
  );

  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await expect(
    page.getByRole("button", {
      name: "Open ChatGPT Backup Manager",
    }),
  ).toBeVisible();
  await openForegroundManager(page);
  dialog =
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    );
  await expect(dialog)
    .toBeVisible();
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  const resumeButton =
    dialog.getByRole(
      "button",
      {
        name:
          "Resume interrupted run",
      },
    );
  await expect(
    resumeButton,
  ).toBeDisabled();
  expect(
    providerRequestCount,
  ).toBe(
    requestsBeforeReload,
  );

  await dialog
    .getByRole("tab", {
      name: "Dashboard",
    })
    .click();
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(
    interruptedRun.run_id,
    {
      timeout: 30_000,
    },
  );
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(
    "Completed 1, failed 0, pending 1",
  );
  await expect(
    resumeButton,
  ).toBeEnabled();
  // Lane E (REQ-OUT-034): a Resume-pending lineage also blocks Refresh
  // outputs; the interrupted run must finish before any local mutation.
  await expect(
    dialog.locator(
      'button[data-cbm-action="refresh-outputs"]',
    ),
  ).toBeDisabled();
  for (const mode of [
    "full-export",
    "incremental-sync",
    "current-thread",
  ]) {
    await expect(
      dialog.locator(
        'button[data-cbm-mode="' +
          mode +
          '"]',
      ),
    ).toBeDisabled();
  }
  expect(
    providerRequestCount,
  ).toBe(
    requestsBeforeReload,
  );

  const resumeRecoveryRecordPath =
    "General/Production entrypoint import/_record.json";
  const resumeRecoveryRecordBytes =
    await page.evaluate(
      (pathValue) => {
        const files =
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles;
        const bytesValue =
          files.get(pathValue);
        if (bytesValue === undefined) {
          throw new Error(
            "expected accepted _record.json before Resume health regression",
          );
        }
        files.delete(pathValue);
        return Array.from(bytesValue);
      },
      resumeRecoveryRecordPath,
    );
  const requestsBeforeBlockedResume =
    providerRequestCount;

  await resumeButton.click();
  await expect(
    dialog.locator(
      "[data-cbm-workflow-status]",
    ),
  ).toContainText(
    "local Recovery is required",
    {
      timeout: 10_000,
    },
  );
  expect(
    providerRequestCount,
  ).toBe(
    requestsBeforeBlockedResume,
  );
  await expect(resumeButton)
    .toBeDisabled();

  await page.evaluate(
    ({ pathValue, bytesValue }) => {
      (
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
        }
      ).__cbmMockFiles.set(
        pathValue,
        Uint8Array.from(
          bytesValue,
        ),
      );
    },
    {
      pathValue:
        resumeRecoveryRecordPath,
      bytesValue:
        resumeRecoveryRecordBytes,
    },
  );
  await dialog
    .getByRole("tab", {
      name: "Settings",
    })
    .click();
  await dialog
    .getByRole(
      "button",
      {
        name: "Refresh health",
      },
    )
    .click();
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  await expect(resumeButton)
    .toBeEnabled();

  resumeSourceFailure = true;
  const requestsBeforeTransientResume =
    providerRequestCount;
  await resumeButton.click();
  await expect(
    dialog.locator(
      "[data-cbm-workflow-status]",
    ),
  ).toContainText(
    "original interrupted run remains open and resumable",
    {
      timeout: 30_000,
    },
  );
  expect(
    providerRequestCount,
  ).toBeGreaterThan(
    requestsBeforeTransientResume,
  );
  const afterTransientResumeFailure =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    afterTransientResumeFailure
      .runs,
  ).toHaveLength(1);
  expect(
    afterTransientResumeFailure
      .runs[0],
  ).toMatchObject({
    run_id:
      interruptedRun.run_id,
    status: "RUNNING",
    ended_at: null,
  });
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(
    interruptedRun.run_id,
  );
  await expect(resumeButton)
    .toBeEnabled();

  resumeSourceFailure = false;
  completedResumeAVisible = false;
  await resumeButton.click();
  await expect(
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-run-source",
    "live",
    {
      timeout: 30_000,
    },
  );
  expect(
    providerRequestCount,
  ).toBeGreaterThan(
    requestsBeforeBlockedResume,
  );

  collisionDialog =
    page.getByRole(
      "alertdialog",
      {
        name:
          "Archive path collision",
      },
    );
  await expect(
    collisionDialog,
  ).toBeVisible({
    timeout: 30_000,
  });
  await collisionDialog
    .getByRole(
      "button",
      {
        name:
          /Use Version 1:/,
      },
    )
    .click();

  const status =
    dialog.locator(
      "[data-cbm-workflow-status]",
    );
  await expectWorkflowStatusWithDiagnostics(
    page,
    status,
    "full-export settled: committed 2",
    30_000,
  );
  // Lane E: once the resumed run settles the archive is idle again.
  await expect(
    dialog.locator(
      'button[data-cbm-action="refresh-outputs"]',
    ),
  ).toBeEnabled({ timeout: 30_000 });
  const resumedCompletion =
    await page.evaluate(
      (runIdValue) => {
        const bytes =
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles.get(
            "_logs/" +
              runIdValue +
              "/execution-report.json",
          );
        if (bytes === undefined) {
          return null;
        }
        return JSON.parse(
          new TextDecoder().decode(
            bytes,
          ),
        ) as {
          readonly headline: string;
          readonly blockingReasons:
            readonly string[];
        };
      },
      interruptedRun.run_id,
    );
  const resumedIndex =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    resumedIndex.problems.filter(
      (problem) =>
        problem.state !== "RECOVERED" &&
        problem.state !==
          "USER_REVIEWED",
    ),
  ).toEqual([]);
  expect(
    resumedCompletion?.blockingReasons,
  ).toEqual([]);
  await expectWorkflowStatusWithDiagnostics(
    page,
    status,
    "Complete",
    10_000,
  );

  const completed =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    completed.runs,
  ).toHaveLength(1);
  expect(
    completed.runs[0],
  ).toMatchObject({
    run_id:
      interruptedRun.run_id,
    status: "COMPLETED",
  });
  expect(
    completed.runs[0]
      ?.ended_at,
  ).not.toBeNull();

  const completedItems =
    completed.runItems.filter(
      (item) =>
        item.run_id ===
        interruptedRun.run_id,
    );
  expect(
    completedItems,
  ).toHaveLength(2);
  const firstItem =
    completedItems.find(
      (item) =>
        item.conversation_id ===
        "resume-a",
    );
  const secondItem =
    completedItems.find(
      (item) =>
        item.conversation_id ===
        "resume-b",
    );
  expect(firstItem)
    .toMatchObject({
      status:
        "ACCEPTED_NEW",
      attempt_count: 1,
      commit_id:
        interruptedItems[0]
          ?.commit_id,
    });
  expect(secondItem)
    .toMatchObject({
      status:
        "ACCEPTED_NEW",
      attempt_count: 2,
    });

  const forensicManifest =
    await page.evaluate(
      (runIdValue) => {
        const bytes =
          (
            window as unknown as {
              __cbmMockFiles:
                Map<
                  string,
                  Uint8Array
                >;
            }
          ).__cbmMockFiles.get(
            "_logs/" +
              runIdValue +
              "/run-manifest.json",
          );
        if (
          bytes === undefined
        ) {
          return null;
        }
        return JSON.parse(
          new TextDecoder()
            .decode(bytes),
        ) as {
          state: string;
          attempts: readonly {
            attemptNumber: number;
            reason: string;
          }[];
          finalFlush:
            | {
                sequenceReconciled:
                  boolean;
                durableCountReconciled:
                  boolean;
                indexCountReconciled:
                  boolean;
                integrityContinuityReconciled:
                  boolean;
              }
            | null;
        };
      },
      interruptedRun.run_id,
    );

  expect(
    forensicManifest,
  ).not.toBeNull();
  expect(
    forensicManifest?.state,
  ).toBe(
    "FINALIZED",
  );
  expect(
    forensicManifest
      ?.attempts,
  ).toHaveLength(3);
  expect(
    forensicManifest
      ?.attempts[0],
  ).toMatchObject({
    attemptNumber: 1,
    reason: "full-export",
  });
  expect(
    forensicManifest
      ?.attempts[1],
  ).toMatchObject({
    attemptNumber: 2,
    reason:
      "manual-resume:full-export",
  });
  expect(
    forensicManifest
      ?.attempts[2],
  ).toMatchObject({
    attemptNumber: 3,
    reason:
      "manual-resume:full-export",
  });
  expect(
    forensicManifest
      ?.finalFlush,
  ).toMatchObject({
    sequenceReconciled: true,
    durableCountReconciled:
      true,
    indexCountReconciled:
      true,
    integrityContinuityReconciled:
      true,
  });

  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(
    "No resumable interrupted run is currently detected.",
  );
  await expect(
    resumeButton,
  ).toBeDisabled();

  const archivePaths =
    await page.evaluate(() =>
      Array.from(
        (
          window as unknown as {
            __cbmMockFiles:
              Map<
                string,
                Uint8Array
              >;
          }
        ).__cbmMockFiles.keys(),
      ).sort(),
    );
  expect(
    archivePaths,
  ).toEqual(
    expect.arrayContaining([
      "General/Production entrypoint import/Raw Conversation.json",
      "General/Production entrypoint import (Version 1)/Raw Conversation.json",
    ]),
  );

  await page.goto(
    "https://chatgpt.com/c/resume-a",
  );
  await installMockArchiveFileSystem(
    page,
  );
  await page.evaluate(
    (snapshot) => {
      const host =
        window as unknown as {
          __cbmMockFiles:
            Map<
              string,
              Uint8Array
            >;
          __cbmMockDirectories:
            Set<string>;
        };
      host.__cbmMockFiles.clear();
      for (
        const [
          filePath,
          bytes,
        ] of snapshot.files
      ) {
        host.__cbmMockFiles.set(
          filePath,
          Uint8Array.from(
            bytes,
          ),
        );
      }
      host
        .__cbmMockDirectories
        .clear();
      for (
        const directory of
          snapshot.directories
      ) {
        host
          .__cbmMockDirectories
          .add(directory);
      }
    },
    allTerminalArchiveSnapshot,
  );
  const allTerminalAfterRestore =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    allTerminalAfterRestore.runs,
  ).toHaveLength(1);
  expect(
    allTerminalAfterRestore.runs[0],
  ).toMatchObject({
    run_id:
      interruptedRun.run_id,
    status: "RUNNING",
    ended_at: null,
  });
  expect(
    allTerminalAfterRestore
      .runItems.filter(
        (item) =>
          item.run_id ===
          interruptedRun.run_id,
      ),
  ).toHaveLength(1);

  await page.addScriptTag({
    path:
      "dist/chatgpt-backup-manager.user.js",
  });
  await page.waitForFunction(
    () =>
      document
        .getElementById(
          "chatgpt-backup-manager-ui",
        )
        ?.dataset
        .cbmProductionComposition ===
      "production-entrypoint-1",
  );

  await openForegroundManager(page);
  dialog =
    page.getByRole(
      "dialog",
      {
        name:
          "ChatGPT Backup Manager",
      },
    );
  await dialog
    .locator(
      'button[data-cbm-action="attach-archive"]',
    )
    .first()
    .click();
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  const terminalResumeButton =
    dialog.getByRole(
      "button",
      {
        name:
          "Resume interrupted run",
      },
    );
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(
    "Completed 1, failed 0, pending 0",
    {
      timeout: 30_000,
    },
  );
  await expect(
    terminalResumeButton,
  ).toBeEnabled();

  const requestsBeforeLocalFinalization =
    providerRequestCount;
  await terminalResumeButton.click();
  const terminalStatus =
    dialog.locator(
      "[data-cbm-workflow-status]",
    );
  await expectWorkflowStatusWithDiagnostics(
    page,
    terminalStatus,
    "full-export settled: committed 1",
    30_000,
  );
  await expect(
    terminalStatus,
  ).toContainText(
    "Complete",
  );
  expect(
    providerRequestCount,
  ).toBe(
    requestsBeforeLocalFinalization,
  );

  const locallyFinalized =
    await inspectMockArchiveIndex(
      page,
    );
  expect(
    locallyFinalized.runs,
  ).toHaveLength(1);
  expect(
    locallyFinalized.runs[0],
  ).toMatchObject({
    run_id:
      interruptedRun.run_id,
    status: "COMPLETED",
  });
  expect(
    locallyFinalized.runs[0]
      ?.ended_at,
  ).not.toBeNull();
  await dialog
    .getByRole("tab", {
      name: "Run",
    })
    .click();
  await expect(
    dialog.locator(
      "[data-cbm-resume-state]",
    ),
  ).toContainText(
    "No resumable interrupted run is currently detected.",
  );
  await expect(
    terminalResumeButton,
  ).toBeDisabled();
});

test("round 4 AUD-005: a header-damaged (NOTADB) Archive Index routes to the Rebuild Archive Index prompt and stays fail-closed until authorized", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      if (route.request().resourceType() === "document") {
        await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
        return;
      }
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({ error: "provider network is not expected during index recovery" }),
      });
    },
  );
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.evaluate(() => {
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push(
      "archive-d",
      "archive-d",
      "archive-d",
    );
  });
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const attachButton = dialog.locator('button[data-cbm-action="attach-archive"]').first();
  await attachButton.click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  // Round 4: Activity explains how many retained events the list shows and why.
  await dialog.getByRole("tab", { name: "Logs" }).click();
  const shown = dialog.locator("[data-cbm-activity-shown]");
  await expect(shown).toContainText("Showing ");
  await expect(shown).toContainText("newest-");

  // Round 4 (SF-4): content-free troubleshooting bundle export.
  await dialog.getByRole("tab", { name: "Problems" }).click();
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export troubleshooting bundle" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^troubleshooting-bundle-.*\.json$/);
  // Round 5: feedback is visible next to the button in Problems > Diagnostics.
  await expect(dialog.locator("[data-cbm-troubleshooting-status]")).toContainText("Troubleshooting bundle written to _logs/troubleshooting/");
  await expect(dialog.locator("[data-cbm-troubleshooting-status]")).toContainText("browser download");
  await expect(dialog.locator("[data-cbm-troubleshooting-status]")).toBeVisible();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Troubleshooting bundle written to _logs/troubleshooting/");
  const bundle = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const key = [...files.keys()].find((k) => k.startsWith("archive-d/_logs/troubleshooting/troubleshooting-bundle-"));
    const record = files.get("archive-d/Archive System/locks/archive-run.lock.json");
    return {
      text: key === undefined ? null : new TextDecoder().decode(files.get(key)),
      archiveUuid: record === undefined ? null : (JSON.parse(new TextDecoder().decode(record)) as { archiveUuid: string }).archiveUuid,
    };
  });
  expect(bundle.text).not.toBeNull();
  expect(JSON.parse(bundle.text!)).toMatchObject({ reviewRequiredBeforeSharing: true, privacy: { contentFreeByDefault: true } });
  if (bundle.archiveUuid !== null) {
    expect(bundle.text).not.toContain(bundle.archiveUuid);
  }
  await dialog.getByRole("tab", { name: "Dashboard" }).click();

  const damaged = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const key = "archive-d/Index/Archive Index.sqlite";
    const bytes = files.get(key);
    if (bytes === undefined) throw new Error("expected canonical index");
    const copy = bytes.slice();
    for (let index = 0; index < 64; index += 1) copy[index] = 0x5a;
    files.set(key, copy);
    return Array.from(copy);
  });

  await attachButton.click();
  const confirm = page.locator("[data-cbm-preflight-confirm]");
  await expect(confirm).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  // Round 5: the rebuild prompt's buttons keep a normal size.
  const confirmBox = await confirm.boundingBox();
  expect(confirmBox).not.toBeNull();
  expect(confirmBox!.height).toBeLessThan(64);
  expect(confirmBox!.width).toBeLessThan(420);
  // Fail-closed: nothing has been rewritten before the operator authorizes.
  const beforeAuthorization = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    return {
      index: Array.from(files.get("archive-d/Index/Archive Index.sqlite") ?? []),
      evidence: [...files.keys()].filter((key) => key.startsWith("archive-d/Index/Recovery Evidence/")),
    };
  });
  expect(beforeAuthorization.index).toEqual(damaged);
  expect(beforeAuthorization.evidence).toEqual([]);

  await confirm.click();
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
          return [...files.keys()].filter((key) =>
            key.startsWith("archive-d/Index/Recovery Evidence/Archive Index.invalid."),
          ).length;
        }),
      { timeout: 30_000 },
    )
    .toBe(1);
  const after = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const evidenceKey = [...files.keys()].find((key) =>
      key.startsWith("archive-d/Index/Recovery Evidence/Archive Index.invalid."),
    ) as string;
    const index = files.get("archive-d/Index/Archive Index.sqlite") ?? new Uint8Array();
    return {
      evidence: Array.from(files.get(evidenceKey) ?? []),
      header: new TextDecoder().decode(index.slice(0, 15)),
    };
  });
  expect(after.evidence).toEqual(damaged);
  // This synthetic archive has no conversation records, so the authorized
  // rebuild must refuse rather than publish an empty index: the damaged
  // canonical bytes stay in place (fail-closed) and are also preserved as
  // Recovery evidence.
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(
    "Archive Recovery failed: filesystem Recovery found no validated conversation records",
    { timeout: 30_000 },
  );
  expect(
    await page.evaluate(() =>
      Array.from(
        (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(
          "archive-d/Index/Archive Index.sqlite",
        ) ?? [],
      ),
    ),
  ).toEqual(damaged);
  void after.header;
});

test("round 5 R9: a throttled Scan surfaces HTTP 429 / Retry-After instead of waiting silently, and Stop ends it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  let inventoryRequests = 0;
  await page.route("https://chatgpt.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    if (url.pathname === "/api/auth/session") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-throttled-session" }) });
      return;
    }
    if (url.pathname === "/backend-api/conversations") {
      inventoryRequests += 1;
      await route.fulfill({
        status: 429,
        contentType: "application/json",
        headers: { "retry-after": "45" },
        body: JSON.stringify({ detail: "rate limited" }),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await dialog.getByRole("button", { name: "Scan ChatGPT" }).click();
  const status = dialog.locator("[data-cbm-workflow-status]");
  await expect(status).toContainText("rate-limiting requests (HTTP 429)", { timeout: 30_000 });
  await expect(status).toContainText(/retrying in \d+ s/);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-scan-rate-limited", "true");
  expect(inventoryRequests).toBeGreaterThanOrEqual(1);
  // Stop always terminates the scan and it can be retried.
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  if (await page.locator("[data-cbm-preflight-confirm]").isVisible()) {
    await confirmReview(page);
  }
  await expect(status).not.toContainText("rate-limiting requests", { timeout: 30_000 });
  await dialog.getByRole("tab", { name: "Dashboard" }).click();
  await expect(dialog.getByRole("button", { name: "Scan ChatGPT" })).toBeEnabled({ timeout: 30_000 });
});

test("round 7: Full Export source resolution under HTTP 429 shows the rate-limit status and a ticking elapsed timer", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.route("https://chatgpt.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    if (url.pathname === "/api/auth/session") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-r7-throttled" }) });
      return;
    }
    if (url.pathname === "/backend-api/conversations") {
      await route.fulfill({ status: 429, contentType: "application/json", headers: { "retry-after": "45" }, body: JSON.stringify({ detail: "rate limited" }) });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.getByRole("button", { name: "Full Export" }).click();
  await confirmReview(page);
  const status = dialog.locator("[data-cbm-workflow-status]");
  await expect(status).toContainText("rate-limiting requests (HTTP 429)", { timeout: 30_000 });
  await expect(status).toContainText(/retrying in \d+ s/);
  // U5-A1: the 1 Hz inventory ticker is a progress write with a structured phase and rate-limit flag.
  await expect(status).toHaveAttribute("data-cbm-status-kind", "progress");
  await expect(status).toHaveAttribute("data-cbm-status-rate-limited", "true");
  const elapsed = async () => Number(/(\d+) s elapsed/u.exec((await status.textContent()) ?? "")?.[1] ?? -1);
  const first = await elapsed();
  await expect.poll(elapsed, { timeout: 10_000 }).toBeGreaterThan(first);
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  if (await page.locator("[data-cbm-preflight-confirm]").isVisible()) {
    await confirmReview(page);
  }
  await expect(status).not.toContainText("rate-limiting requests", { timeout: 30_000 });
});

const WF4_FIXTURE = "tests/fixtures/official-export/wf4-official-export-fixture.json";

async function wf4Route(page: Page, liveAvailable: () => boolean): Promise<void> {
  await page.route("https://chatgpt.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    if (url.pathname === "/api/auth/session") {
      if (!liveAvailable()) {
        await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "signed out (synthetic)" }) });
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-wf4-session" }) });
      return;
    }
    if (url.pathname === "/backend-api/conversations") {
      if (!liveAvailable()) {
        await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
        return;
      }
      const filtered = url.searchParams.get("is_archived") === "true" || url.searchParams.get("is_starred") === "true";
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        total: filtered ? 0 : 1,
        items: filtered ? [] : [{ id: "wf4-live-only-conv", title: "Live only", create_time: 1_700_000_000, update_time: 1_700_000_100 }],
      }) });
      return;
    }
    if (url.pathname === "/backend-api/gizmos/snorlax/sidebar") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], cursor: null }) });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
}

async function wf4Open(page: Page) {
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  return dialog;
}

async function wf4ImportAndSelectAll(page: Page, dialog: ReturnType<Page["getByRole"]>) {
  await dialog.getByRole("tab", { name: "Scan & Select" }).click();
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  await selection.getByText("Advanced source / recovery import", { exact: true }).click();
  await selection.getByLabel("Choose official ChatGPT export ZIP or conversations JSON").setInputFiles({
    name: "conversations.json", mimeType: "application/json", buffer: readFileSync(WF4_FIXTURE),
  });
  await selection.getByRole("button", { name: "Assess selected export" }).click();
  await expect(selection.locator(".source-diagnostics strong")).toContainText("trust structured-complete");
  await expect(selection.locator(".source-diagnostics strong")).toContainText("candidates 3");
  await expect(selection.locator(".source-diagnostics strong")).toContainText("fallback source");
  await selection.getByRole("button", { name: "Select all", exact: true }).click();
}

test("round 7 WF-4: signed in, import-only conversations cannot be Run selected and the UI explains why", async ({ page }) => {
  test.setTimeout(120_000);
  await wf4Route(page, () => true);
  const dialog = await wf4Open(page);
  await dialog.getByRole("button", { name: "Scan ChatGPT" }).click();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-live-session", "inventory-ready", { timeout: 30_000 });
  await wf4ImportAndSelectAll(page, dialog);
  const runSelected = dialog.locator('button[data-cbm-action="run-selected-sync"]').first();
  await expect(runSelected).toBeDisabled();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-import-only-selection", "true");
  await expect(dialog.locator("[data-cbm-run-selected-reason]").first()).toContainText("exist only in the prepared import");
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(0);
});

test("round 7 WF-4: signed out, Run selected archives the 3 import conversations (incl. branching) through the prepared-fallback path", async ({ page }) => {
  test.setTimeout(180_000);
  await wf4Route(page, () => false);
  const dialog = await wf4Open(page);
  await wf4ImportAndSelectAll(page, dialog);
  const runSelected = dialog.locator('button[data-cbm-action="run-selected-sync"]').first();
  await expect(runSelected).toBeEnabled();
  await runSelected.click();
  await confirmReview(page);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-run-source", "prepared-fallback", { timeout: 30_000 });
  const status = dialog.locator("[data-cbm-workflow-status]");
  await expect(status).toContainText("committed 3", { timeout: 90_000 });
  const index = await inspectMockArchiveIndex(page);
  expect(index.runs.at(-1)).toMatchObject({ status: "COMPLETED" });
});

test("successful archive reconnect replaces a stale path-probe cleanup error with the connected state", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.route("https://chatgpt.com/**", async (route) => {
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "provider network is not expected during reconnect status regression" }),
    });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const attach = dialog.locator('button[data-cbm-action="attach-archive"]').first();
  const status = dialog.locator("[data-cbm-workflow-status]");
  await attach.click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await page.waitForFunction(() =>
    (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.has(
      "Index/Archive Index.sqlite",
    ));
  const indexBefore = await page.evaluate(() =>
    Array.from(
      (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(
        "Index/Archive Index.sqlite",
      ) ?? [],
    ));
  expect(indexBefore.length).toBeGreaterThan(0);

  await page.evaluate(() => {
    (window as unknown as { __cbmMockFailPathProbeRemovals: number }).__cbmMockFailPathProbeRemovals = 1;
  });
  await attach.click();
  await expect(status).toContainText(
    "Archive attachment failed: selected archive root sustained the path budget, but qualification cleanup failed",
    { timeout: 30_000 },
  );
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  expect(await page.evaluate(() =>
    (window as unknown as { __cbmMockFailPathProbeRemovals: number }).__cbmMockFailPathProbeRemovals,
  )).toBe(0);
  expect(await page.evaluate(() =>
    Array.from(
      (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(
        "Index/Archive Index.sqlite",
      ) ?? [],
    ))).toEqual(indexBefore);

  await attach.click();
  await expect.poll(() => page.evaluate(() => {
    const events = (window as unknown as {
      __CBM_DIAGNOSTICS__?: { snapshot: () => readonly { eventType?: string }[] };
    }).__CBM_DIAGNOSTICS__?.snapshot() ?? [];
    return events.filter((event) => event.eventType === "archive.destination-switched").length;
  })).toBe(1);
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await expect(status).toContainText("qualified", { timeout: 30_000 });
  await expect(status).not.toContainText("cleanup failed");
  await expect(status).not.toContainText("Archive attachment failed");
  expect(await page.evaluate(() =>
    Array.from(
      (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(
        "Index/Archive Index.sqlite",
      ) ?? [],
    ))).toEqual(indexBefore);
});

async function incrementalRunDirectories(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const ids = new Set<string>();
    for (const key of files.keys()) {
      const match = /_logs\/(run-incremental-sync-[^/]+)\//.exec(key);
      if (match?.[1] !== undefined) ids.add(match[1]);
    }
    return [...ids].sort();
  });
}

test("a second Incremental Sync still creates a run when its visible review is confirmed", async ({ page }) => {
  test.setTimeout(180_000);
  await page.route("https://chatgpt.com/**", async (route) => {
    const requestUrl = new URL(route.request().url());
    const pathValue = requestUrl.pathname;
    const fulfill = (body: unknown) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
    if (pathValue === "/api/auth/session") {
      await fulfill({ accessToken: "mock-second-sync-token" });
      return;
    }
    if (pathValue === "/backend-api/conversations") {
      const empty = requestUrl.searchParams.get("is_archived") === "true" || requestUrl.searchParams.get("is_starred") === "true";
      await fulfill({
        total: empty ? 0 : 1,
        items: empty ? [] : [{
          id: "entrypoint-conv",
          title: "Production entrypoint import",
          create_time: 1_700_000_000,
          update_time: 1_700_000_010,
        }],
      });
      return;
    }
    if (pathValue === "/backend-api/gizmos/snorlax/sidebar") {
      await fulfill({ items: [], cursor: null });
      return;
    }
    if (pathValue === "/backend-api/conversation/entrypoint-conv") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: officialExportFixture().slice(1, -1),
      });
      return;
    }
    if (pathValue === "/backend-api/files/download/asset-1" || pathValue === "/backend-api/files/asset-1/download") {
      await route.fulfill({ status: 200, contentType: "text/plain", body: "attachment payload" });
      return;
    }
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "unexpected", path: pathValue }) });
  });
  await page.goto("https://chatgpt.com/c/entrypoint-conv");
  await installMockArchiveFileSystem(page);
  await page.evaluate(() => {
    localStorage.setItem("chatgpt-backup-manager.settings", JSON.stringify({
      schemaVersion: 1,
      overrides: { "acquisition.requestSpacingMs": 0, "acquisition.jitterMaxMs": 0 },
    }));
  });
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const status = dialog.locator("[data-cbm-workflow-status]");
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).click();
  await expect(dialog.locator('[data-cbm-section="selection-import"]')).toContainText("1/1 conversations visible", { timeout: 30_000 });
  await dialog.getByRole("tab", { name: "Scan & Select", exact: true }).click();
  await dialog.locator('input[data-conversation-id="entrypoint-conv"]').check();

  const confirm = page.locator("[data-cbm-preflight-confirm]");
  async function startLauncherIncrementalSync(): Promise<void> {
    await dialog.getByRole("button", { name: "Minimize", exact: true }).click();
    await page.getByRole("button", { name: "Open backup menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Incremental Sync" }).click();
  }

  await startLauncherIncrementalSync();
  await expect(confirm).toBeVisible();
  await expect(confirm).toHaveText("Start backup");
  await confirm.click();
  await expect(status).toContainText("incremental-sync settled:", { timeout: 90_000 });
  await expect(status).toContainText("failed 0");
  expect(await incrementalRunDirectories(page)).toHaveLength(1);

  // The first run is terminal, but the automatic Offline Reader rebuild may still own the
  // launcher: its mode items stay disabled until the post-run refresh marks the workflow
  // actionable. Wait for that observable idle state before the second launch.
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "false");
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-actionable", "true");
  await expect(page.locator("#chatgpt-backup-manager-ui")).not.toHaveAttribute("data-cbm-offline-reader", "generating");

  // The signed-in journal's second attempt activated a null-attribute button
  // 9ms after Incremental Sync and before the hierarchy read returned. That is
  // the still-mounted preflight confirm, whose listeners are not attached yet.
  const premature = await page.evaluate(() => {
    const root = document.querySelector("#chatgpt-backup-manager-ui")?.shadowRoot;
    const item = root?.querySelector<HTMLButtonElement>('button.launcher-quick[data-cbm-mode="incremental-sync"]');
    const confirmButton = root?.querySelector<HTMLButtonElement>("[data-cbm-preflight-confirm]");
    if (item === undefined || item === null || confirmButton === undefined || confirmButton === null) {
      return { ok: false, reason: "missing controls" };
    }
    item.click();
    confirmButton.click();
    return {
      ok: true,
      confirmHidden: confirmButton.closest("[data-cbm-preflight]")?.hasAttribute("hidden") ?? false,
      confirmLabel: confirmButton.textContent,
    };
  });
  expect(premature).toEqual({ ok: true, confirmHidden: true, confirmLabel: "Start backup" });
  await expect(confirm).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => incrementalRunDirectories(page), { timeout: 1_000 }).toHaveLength(1);
  await confirm.click();
  await expect(status).toContainText(/incremental-sync settled: committed 0, unchanged 1/, { timeout: 90_000 });
  expect(await incrementalRunDirectories(page)).toHaveLength(2);
});

test("refresh and Resume do not treat a rewritten terminal summary as a successful run", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("https://chatgpt.com/**", async (route) => {
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: "no provider request expected for terminal summary refresh" }),
    });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await page.waitForFunction(() =>
    (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.has(
      "Index/Archive Index.sqlite",
    ));

  const runId = "run-terminal-summary-tamper";
  await mutateMockArchiveIndex(page, (database) => {
    execute(
      database,
      `INSERT INTO runs(
         run_id, mode, started_at, ended_at, status, scope_json,
         settings_fingerprint, archive_base_generation, archive_final_generation,
         summary_relpath, forensic_manifest_relpath
       ) VALUES(?1, 'incremental-sync', ?2, NULL, 'RUNNING', ?3, ?4, 0, NULL, NULL, NULL)`,
      [
        runId,
        "2026-11-23T04:59:36.636Z",
        JSON.stringify({ destination: "Archive Root", selectedConversationIds: [] }),
        "settings-" + runId,
      ],
    );
  });
  const snapshot = await snapshotMockArchive(page);
  await page.reload();
  await installMockArchiveFileSystem(page);
  await restoreMockArchive(page, snapshot);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const reloaded = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await reloaded.locator('button[data-cbm-action="attach-archive"]').first().click();
  await reloaded.getByRole("tab", { name: "Run" }).click();
  const resumeButton = reloaded.getByRole("button", { name: "Resume interrupted run" });
  await expect(reloaded.locator("[data-cbm-resume-state]")).toContainText(runId, { timeout: 30_000 });
  await expect(resumeButton).toBeEnabled();

  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  const logger = await openForensicLogger(filesystem, {
    runId,
    attemptId: "attempt-1",
    attemptReason: "incremental-sync",
    startedAt: "2026-11-23T04:59:36.636Z",
  });
  await logger.finalize({
    finalizedAt: "2026-11-23T05:01:48.122Z",
    runStatus: "FAILED",
  });
  const summaryPath = forensicRunSummaryPath(runId);
  const tampered = new TextDecoder()
    .decode(memory.getFile(summaryPath)!)
    .replace("Run status: FAILED", "Run status: COMPLETED");
  memory.setFile(summaryPath, new TextEncoder().encode(tampered));
  await page.evaluate((payload) => {
    const host = window as unknown as {
      __cbmMockFiles: Map<string, Uint8Array>;
      __cbmMockDirectories: Set<string>;
    };
    for (const directory of payload.directories) {
      host.__cbmMockDirectories.add(directory);
    }
    for (const file of payload.files) {
      host.__cbmMockFiles.set(file.path, Uint8Array.from(file.bytes));
    }
  }, {
    directories: [...memory.directories],
    files: [...memory.files.entries()].map(([filePath, bytes]) => ({
      path: filePath,
      bytes: Array.from(bytes),
    })),
  });

  await resumeButton.click();
  await expect(reloaded.locator("[data-cbm-workflow-status]")).toContainText(
    "was not resumed",
    { timeout: 30_000 },
  );
  await expect(reloaded.locator("[data-cbm-workflow-status]")).toContainText(
    "already terminal",
  );
  const afterResume = await inspectMockArchiveIndex(page);
  expect(afterResume.runs.find((run) => run.run_id === runId)).toMatchObject({
    status: "FAILED",
  });

  await reloaded.getByRole("tab", { name: "Settings" }).click();
  await reloaded.getByRole("button", { name: "Refresh health" }).click();
  await reloaded.getByRole("tab", { name: "Run" }).click();
  await expect(reloaded.locator("[data-cbm-resume-state]")).toContainText(
    "No resumable interrupted run is currently detected.",
    { timeout: 30_000 },
  );
  await expect(resumeButton).toBeDisabled();
});

// ---- Current Thread durable target, Project routes, and selection isolation ----
// Regression coverage for the 2026-11-28 integration review findings F1-F3.

const CT_HOST = "chatgpt-backup-manager-ui";

async function ctSnapshotFiles(page: Page) {
  return snapshotMockArchive(page);
}

async function ctRestoreFiles(page: Page, snapshot: Awaited<ReturnType<typeof ctSnapshotFiles>>) {
  await restoreMockArchive(page, snapshot);
}

async function ctRoutes(page: Page, detailRequests: string[], gate: { hold: boolean }, projectHeaders?: Array<string | null>, failDetailIds: readonly string[] = []) {
  await page.route("https://chatgpt.com/**", async (route) => {
    const requestUrl = new URL(route.request().url());
    const pathValue = requestUrl.pathname;
    if (pathValue === "/api/auth/session") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-ct-session" }) });
      return;
    }
    if (pathValue === "/backend-api/conversations") {
      const extra = requestUrl.searchParams.get("is_archived") === "true" || requestUrl.searchParams.get("is_starred") === "true";
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        total: extra ? 0 : 2,
        items: extra ? [] : [
          { id: "ct-current", title: "Current thread fixture", create_time: 1_700_004_000, update_time: 1_700_004_010 },
          { id: "ct-other", title: "Other selected fixture", create_time: 1_700_004_100, update_time: 1_700_004_110 },
        ],
      }) });
      return;
    }
    if (pathValue === "/backend-api/gizmos/snorlax/sidebar") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], cursor: null }) });
      return;
    }
    const detail = /^\/backend-api\/conversation\/([^/]+)$/.exec(pathValue);
    if (detail !== null) {
      const id = detail[1]!;
      detailRequests.push(id);
      projectHeaders?.push(route.request().headers()["chatgpt-project-id"] ?? null);
      if (failDetailIds.includes(id)) {
        await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "synthetic provider failure" }) });
        return;
      }
      if (gate.hold) {
        // A provider delay that outlasts the page.
        await new Promise<void>(() => undefined);
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json",
        body: collisionExportFixture(id, "Fixture body " + id).slice(1, -1) });
      return;
    }
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "unexpected", path: pathValue }) });
  });
}

async function ctInject(page: Page) {
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await page.waitForFunction((hostId) => document.getElementById(hostId)?.dataset.cbmProductionComposition === "production-entrypoint-1", CT_HOST);
  await openForegroundManager(page);
  return page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
}

async function ctBoot(page: Page, url: string) {
  await page.goto(url);
  await installMockArchiveFileSystem(page);
  return ctInject(page);
}

async function ctScanAndSelect(page: Page, conversationId: string) {
  await page.evaluate((hostId) => {
    (document.getElementById(hostId)!.shadowRoot!.querySelector('button[data-cbm-action="scan-live"]') as HTMLButtonElement).click();
  }, CT_HOST);
  await expect.poll(() => page.evaluate(([hostId, id]) =>
    document.getElementById(hostId)!.shadowRoot!.querySelectorAll('input[data-conversation-id="' + id + '"]').length, [CT_HOST, conversationId] as const),
  { timeout: 30_000 }).toBeGreaterThan(0);
  await page.evaluate(([hostId, id]) => {
    (document.getElementById(hostId)!.shadowRoot!.querySelector('input[data-conversation-id="' + id + '"]') as HTMLInputElement).click();
  }, [CT_HOST, conversationId] as const);
}

async function ctSelectionState(page: Page) {
  return page.evaluate((hostId) => Array.from(document.getElementById(hostId)!.shadowRoot!
    .querySelectorAll<HTMLInputElement>("input[data-conversation-id]"), (box) => String(box.dataset.conversationId) + ":" + String(box.checked)).sort(), CT_HOST);
}

async function ctManagerText(page: Page) {
  return page.evaluate((hostId) => document.getElementById(hostId)!.shadowRoot!.textContent ?? "", CT_HOST);
}

async function ctInterruptCurrentThread(page: Page, preselectOther: boolean) {
  const detailRequests: string[] = [];
  const gate = { hold: true };
  await ctRoutes(page, detailRequests, gate);
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  if (preselectOther) {
    await ctScanAndSelect(page, "ct-other");
  }
  await dialog.getByRole("tab", { name: "Dashboard" }).click().catch(() => undefined);
  await dialog.locator('button[data-cbm-mode="current-thread"]').first().click();
  await expect.poll(() => ctManagerText(page)).toContain("Conversation id: ct-current");
  await confirmReview(page);
  await expect.poll(() => detailRequests.length, { timeout: 30_000 }).toBeGreaterThan(0);
  const during = await inspectMockArchiveIndex(page);
  const runId = during.runs[0]!.run_id;
  const duringScope = JSON.parse(during.runs[0]!.scope_json) as Record<string, unknown>;

  await page.evaluate(() => { const latest = window.setTimeout(() => undefined, 0); for (let id = Number(latest); id >= 0; id -= 1) window.clearTimeout(id); });
  const snapshot = await ctSnapshotFiles(page);
  gate.hold = false;
  await page.reload();
  await installMockArchiveFileSystem(page);
  await ctRestoreFiles(page, snapshot);
  const reopen = async () => {
    const reopened = await ctInject(page);
    await reopened.getByRole("tab", { name: "Dashboard" }).click();
    await reopened.locator('button[data-cbm-action="attach-archive"]').first().click();
    await reopened.getByRole("tab", { name: "Run" }).click();
    await expect(reopened.locator("[data-cbm-resume-state]")).toContainText(runId, { timeout: 30_000 });
    return reopened;
  };
  return { detailRequests, during, duringScope, runId, reopen };
}

for (const preselectOther of [false, true]) {
  test("Current Thread interrupted before scope resolution resumes the reviewed conversation (preselected other=" + String(preselectOther) + ")", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const interrupted = await ctInterruptCurrentThread(page, preselectOther);
    expect(interrupted.duringScope).toMatchObject({
      selectedConversationIds: ["ct-current"],
      currentThreadConversationId: "ct-current",
      scopeResolution: "pending-provider-inventory",
    });
    expect(interrupted.during.runItems).toHaveLength(0);
    const dialog = await interrupted.reopen();
    const before = interrupted.detailRequests.length;
    await dialog.getByRole("button", { name: "Resume interrupted run" }).click();
    await expect(dialog.locator("[data-cbm-workflow-status]").first()).toContainText("current-thread settled", { timeout: 60_000 });
    expect(interrupted.detailRequests.slice(before)).toEqual(["ct-current"]);
    const after = await inspectMockArchiveIndex(page);
    const run = after.runs.find((candidate) => candidate.run_id === interrupted.runId)!;
    expect(run.status).toBe("COMPLETED");
    expect(after.runItems.filter((item) => item.run_id === interrupted.runId).map((item) => item.conversation_id)).toEqual(["ct-current"]);
  });
}

test("legacy Current Thread run without a durable target is closed safely instead of resuming the wrong conversation", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const interrupted = await ctInterruptCurrentThread(page, false);
  // Rewrite the durable scope into the shape the 3.0.0 candidate persisted:
  // no reviewed target, and an unrelated Select-tab selection.
  await mutateMockArchiveIndex(page, (database) => {
    execute(database,
      "UPDATE runs SET scope_json = json_set(json_remove(scope_json, '$.currentThreadConversationId'), '$.selectedConversationIds', json(?)) WHERE run_id = ?",
      [JSON.stringify(["ct-other"]), interrupted.runId]);
  });
  const dialog = await interrupted.reopen();
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-dashboard-body]")).toContainText("interrupted, waiting for Resume");
  await expect(dialog.locator("[data-cbm-dashboard-body]")).not.toContainText("Last run result: RUNNING");
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  await page.evaluate((hostId) => {
    const section = document.getElementById(hostId)!.shadowRoot!.querySelector('[data-cbm-section="problems"]')!;
    const card = document.createElement("article");
    card.className = "problem";
    card.dataset.cbmSeededProblem = "prior";
    const title = document.createElement("strong");
    title.className = "problem-title";
    title.textContent = "Earlier durable problem";
    card.append(title);
    section.append(card);
  }, CT_HOST);
  const before = interrupted.detailRequests.length;
  await dialog.getByRole("button", { name: "Resume interrupted run" }).click();
  await expect(dialog.locator("[data-cbm-workflow-status]").first()).toContainText("cannot be resumed safely", { timeout: 60_000 });
  // The refusal names the reason and the next step, and never suggests a retry of this run.
  await expect(dialog.locator("[data-cbm-workflow-status]").first()).toContainText("Open the conversation and start Current Thread again.");
  await expect(dialog.locator("[data-cbm-workflow-status]").first()).not.toContainText("retry");
  const review = dialog.locator('[data-cbm-section="review"]');
  await expect(review.getByRole("heading", { name: "Backup failed" })).toBeVisible();
  await expect(review.locator("p.projection-note").first()).toContainText("did not record which conversation was reviewed");
  await expect(review.locator("p.projection-note").first()).not.toContainText("CURRENT_THREAD_TARGET_UNRECOVERABLE");
  await expect(review.getByRole("button", { name: "Open Problems", exact: true })).toBeVisible();
  const focusedText = () => page.evaluate((hostId) => {
    const active = document.getElementById(hostId)!.shadowRoot!.activeElement as HTMLElement | null;
    return (active?.textContent ?? "").replace(/\s+/g, " ").trim();
  }, CT_HOST);
  await expect.poll(focusedText).toBe("Results");
  await review.getByRole("button", { name: "Open Problems", exact: true }).click();
  await expect.poll(focusedText).toBe("Problems");
  await dialog.getByRole("tab", { name: "Results", exact: true }).click();
  await review.getByRole("button", { name: "Inspect archive", exact: true }).click();
  await expect.poll(focusedText).toBe("Archive & Verify");
  await dialog.getByRole("tab", { name: "Results", exact: true }).click();
  await review.locator("details.disclosure > summary").click();
  await expect(review.locator("[data-cbm-technical-detail]")).toContainText("CURRENT_THREAD_TARGET_UNRECOVERABLE");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const problem = dialog.locator('[data-cbm-section="problems"] article.problem').filter({ hasText: "Current Thread could not be resumed" });
  await expect(problem.locator(".problem-title")).toHaveText("Current Thread could not be resumed");
  await expect(problem.locator(".problem-badge")).toHaveText("BLOCKED · ERROR");
  await expect(problem.locator(".problem-meta").first()).toContainText("cannot be resumed safely");
  await expect(problem.locator(".problem-meta").first()).not.toContainText("CURRENT_THREAD_TARGET_UNRECOVERABLE");
  await expect(problem.getByRole("button", { name: "Copy explanation", exact: true })).toBeVisible();
  await expect(dialog.locator('[data-cbm-seeded-problem="prior"]')).toHaveCount(1);
  await expect(dialog.locator('[data-cbm-section="problems"] article.problem')).toHaveCount(2);
  await expect(problem.locator("[data-cbm-technical-detail]")).toContainText("CURRENT_THREAD_TARGET_UNRECOVERABLE");
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  const failedRun = dialog.locator('[data-cbm-section="operational-state"]');
  await expect(failedRun).toContainText("Run failed");
  await expect(failedRun).toContainText("Run did not finish");
  await expect(failedRun).not.toContainText("Canonical run settled");
  await expect(failedRun).toContainText("Not finished");
  await expect(failedRun).not.toContainText("Preparing");
  expect(interrupted.detailRequests.slice(before)).toEqual([]);
  const after = await inspectMockArchiveIndex(page);
  const run = after.runs.find((candidate) => candidate.run_id === interrupted.runId)!;
  expect(run.status).toBe("FAILED");
  expect(after.runItems.filter((item) => item.run_id === interrupted.runId)).toHaveLength(0);
  const savedProblem = after.problems.find((candidate) => candidate.run_id === interrupted.runId);
  expect(savedProblem?.detail_json).toContain("CURRENT_THREAD_TARGET_UNRECOVERABLE");
  // The archive has a way forward: ordinary modes are available again.
  await dialog.getByRole("tab", { name: "Dashboard" }).click().catch(() => undefined);
  for (const mode of ["full-export", "incremental-sync", "current-thread"]) {
    await expect(dialog.locator('button[data-cbm-mode="' + mode + '"]').first()).toBeEnabled({ timeout: 15_000 });
  }
});

for (const [label, pathValue, contextText, expectedProjectId] of [
  ["Project", "/g/g-p-6789abcdef0123456789abcdef012345-fixture-project/c/ct-current", "Project context: ChatGPT Project (g-p-6789abcdef0123456789abcdef012345-fixture-project)", "g-p-6789abcdef0123456789abcdef012345"],
  ["custom GPT", "/g/g-fixturegpt01-helper/c/ct-current", "Project context: custom GPT (g-fixturegpt01-helper)", null],
] as const) {
  test("Current Thread works on a " + label + " chat route", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const detailRequests: string[] = [];
    const projectHeaders: Array<string | null> = [];
    await ctRoutes(page, detailRequests, { hold: false }, projectHeaders);
    const dialog = await ctBoot(page, "https://chatgpt.com" + pathValue);
    await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
    await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
    await dialog.locator('button[data-cbm-mode="current-thread"]').first().click();
    await expect.poll(() => ctManagerText(page)).toContain("Conversation id: ct-current");
    expect(await ctManagerText(page)).toContain(contextText);
    await expect(page.locator("[data-cbm-preflight-confirm]")).toBeEnabled();
    await confirmReview(page);
    await expect(dialog.locator("[data-cbm-workflow-status]").first()).toContainText("current-thread settled", { timeout: 60_000 });
    expect(detailRequests).toEqual(["ct-current"]);
    expect(projectHeaders).toEqual([expectedProjectId]);
  });
}

test("Current Thread leaves the Select-tab inventory and selection for the next Full Export", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const detailRequests: string[] = [];
  await ctRoutes(page, detailRequests, { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await ctScanAndSelect(page, "ct-other");
  const selectionBefore = await ctSelectionState(page);
  expect(selectionBefore).toEqual(["ct-current:false", "ct-other:true"]);
  await dialog.getByRole("tab", { name: "Dashboard" }).click().catch(() => undefined);
  await dialog.locator('button[data-cbm-mode="current-thread"]').first().click();
  await expect.poll(() => ctManagerText(page)).toContain("Your Select-tab selection is not changed by this run.");
  await confirmReview(page);
  await expect(dialog.locator("[data-cbm-workflow-status]").first()).toContainText("current-thread settled", { timeout: 60_000 });
  expect(detailRequests).toEqual(["ct-current"]);
  expect(await ctSelectionState(page)).toEqual(selectionBefore);

  await dialog.getByRole("tab", { name: "Dashboard" }).click().catch(() => undefined);
  await dialog.locator('button[data-cbm-mode="full-export"]').first().click();
  await expect.poll(() => ctManagerText(page)).toContain("1 selected conversation(s) will enter this run.");
  const before = detailRequests.length;
  await confirmReview(page);
  await expect(dialog.locator("[data-cbm-workflow-status]").first()).toContainText("full-export settled", { timeout: 60_000 });
  expect(detailRequests.slice(before)).toEqual(["ct-other"]);
});


// UI/UX U0 + U1 (REQ-UI): contract wiring, persistent workflow status, and
// fail-closed confirmation. Behavior-only; no pixel checks.
const U0_ACTION_IDS = [
  "attach-archive", "copy-activity-log", "export-activity-log", "export-troubleshooting",
  "generate-derived", "pause-acquisition", "pause-log", "refresh-archive", "refresh-outputs",
  "regenerate-reader", "resume-run", "run-recovery", "run-selected-sync", "scan-live",
  "skip-current", "stop-run", "verify-archive",
] as const;
const U0_TABS = ["overview", "selection", "run", "review", "archive", "problems", "settings", "activity"] as const;
const U0_MODES = ["full-export", "incremental-sync", "current-thread", "recovery"] as const;
// Stable launcher/menu/stage contract IDs (attribute -> values).
const U0_SHELL_IDS = {
  "data-cbm-menu": ["open-manager", "problems"],
  "data-cbm-quick": ["archive", "current-thread"],
  "data-cbm-stage": ["destination", "scan", "select", "run", "review"],
} as const;
const CONFIRMATION_UNAVAILABLE = "Confirmation dialog is unavailable. The operation was not started.";

function shadowClick(page: Page, selector: string): Promise<boolean> {
  return page.evaluate(([hostId, sel]) => {
    const node = document.getElementById(hostId as string)?.shadowRoot?.querySelector<HTMLElement>(sel as string);
    node?.click();
    return node !== null && node !== undefined;
  }, [CT_HOST, selector] as const);
}

test("U0 contract: invariant tabs, action IDs, mode cards, one status slot and one confirmation template", async ({ page }) => {
  test.setTimeout(120_000);
  await ctRoutes(page, [], { hold: false });
  await ctBoot(page, "https://chatgpt.com/c/ct-current");
  const contract = await page.evaluate(([hostId, tabs, actions, shellIds]) => {
    const root = document.getElementById(hostId as string)!.shadowRoot!;
    const count = (sel: string) => root.querySelectorAll(sel).length;
    return {
      missingTabs: (tabs as readonly string[]).filter((id) => count('[data-cbm-tab="' + id + '"]') !== 1),
      missingActions: (actions as readonly string[]).filter((id) => count('[data-cbm-action="' + id + '"]') < 1),
      modeCards: Array.from(root.querySelectorAll<HTMLElement>(".mode-card[data-cbm-mode]"), (n) => String(n.dataset.cbmMode)),
      missingShellIds: Object.entries(shellIds as Record<string, readonly string[]>).flatMap(([attr, ids]) =>
        ids.filter((id) => count("[" + attr + '="' + id + '"]') < 1).map((id) => attr + "=" + id)),
      statusSlots: count("[data-cbm-workflow-status]"),
      template: ["", "-title", "-body", "-confirm", "-cancel"].map((s) => count("[data-cbm-preflight" + s + "]")),
    };
  }, [CT_HOST, U0_TABS, U0_ACTION_IDS, U0_SHELL_IDS] as const);
  expect(contract.missingTabs).toEqual([]);
  expect(contract.missingActions).toEqual([]);
  expect(contract.missingShellIds).toEqual([]);
  // Membership and uniqueness, not DOM order.
  expect([...contract.modeCards].sort()).toEqual([...U0_MODES].sort());
  expect(new Set(contract.modeCards).size).toBe(contract.modeCards.length);
  expect(contract.statusSlots).toBe(1);
  expect(contract.template).toEqual([1, 1, 1, 1, 1]);
});

test("U1: the single workflow status lives in the persistent shell and stays visible on every tab", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const detailRequests: string[] = [];
  await ctRoutes(page, detailRequests, { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  const status = dialog.locator("[data-cbm-workflow-status]");
  await expect(status).toHaveCount(1);
  // U5-A1: the visible slot is a ticker; the single hidden announcer is the polite channel.
  await expect(status).not.toHaveAttribute("role", /.+/);
  await expect(status).toHaveAttribute("aria-live", "off");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveCount(1);
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveAttribute("role", "status");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveAttribute("aria-live", "polite");
  expect(await status.evaluate((node) => node.closest("[data-cbm-tab-panel]"))).toBeNull();
  await dialog.locator('button[data-cbm-mode="current-thread"]').first().click();
  await confirmReview(page);
  await expect(status).toContainText("current-thread settled", { timeout: 60_000 });
  expect(detailRequests).toEqual(["ct-current"]);
  for (const tab of ["Run", "Settings", "Logs", "Archive & Verify"]) {
    await dialog.getByRole("tab", { name: tab, exact: true }).click();
    await expect(status).toBeVisible();
    await expect(status).toContainText("current-thread settled");
  }
});

test("U1: Cancel on the confirmation starts nothing for every action mode", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  await ctRoutes(page, detailRequests, { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  for (const mode of ["current-thread", "full-export", "incremental-sync"]) {
    await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
    await dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]').click();
    await expect(page.locator("[data-cbm-preflight-confirm]")).toBeVisible({ timeout: 30_000 });
    await page.locator("[data-cbm-preflight-cancel]").click();
    await expect(page.locator("[data-cbm-preflight-confirm]")).toBeHidden();
    await expect(dialog.locator("[data-cbm-workflow-status]")).toHaveText("The run was not started.");
  }
  expect(detailRequests).toEqual([]);
});

test("U1: a confirmation slot missing after initialization fails closed for Run and Stop", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const gate = { hold: true };
  await ctRoutes(page, detailRequests, gate);
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  const status = dialog.locator("[data-cbm-workflow-status]");

  // Run: remove a required slot, then try the mode card and launcher paths.
  await page.evaluate((hostId) => {
    document.getElementById(hostId)!.shadowRoot!.querySelector("[data-cbm-preflight-body]")!.remove();
  }, CT_HOST);
  await dialog.locator('button.mode-card[data-cbm-mode="current-thread"]').click();
  // The specific diagnostic must survive; the generic Cancel text must not replace it.
  await expect(status).toHaveText(CONFIRMATION_UNAVAILABLE);
  // Reset the status, then settle the launcher path on its own observable result.
  await page.evaluate((hostId) => {
    document.getElementById(hostId)!.shadowRoot!.querySelector("[data-cbm-workflow-status]")!.textContent = "launcher attempt pending";
  }, CT_HOST);
  expect(await shadowClick(page, 'button.launcher-quick[data-cbm-mode="current-thread"]')).toBe(true);
  await expect(status).toHaveText(CONFIRMATION_UNAVAILABLE);
  expect(detailRequests).toEqual([]);
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(0);

  // Stop: restore the slot, start a held run, remove another slot, then Stop.
  await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const body = root.ownerDocument.createElement("div");
    body.setAttribute("data-cbm-preflight-body", "");
    root.querySelector("[data-cbm-preflight]")!.append(body);
  }, CT_HOST);
  await openForegroundManager(page);
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="current-thread"]').click();
  await confirmReview(page);
  await expect.poll(() => detailRequests.length, { timeout: 30_000 }).toBeGreaterThan(0);
  await page.evaluate((hostId) => {
    document.getElementById(hostId)!.shadowRoot!.querySelector("[data-cbm-preflight-cancel]")!.remove();
  }, CT_HOST);
  await page.evaluate((hostId) => {
    document.getElementById(hostId)!.shadowRoot!.querySelector("[data-cbm-workflow-status]")!.textContent = "stop attempt pending";
  }, CT_HOST);
  expect(await shadowClick(page, 'button[data-cbm-action="stop-run"]')).toBe(true);
  await expect(status).toHaveText(CONFIRMATION_UNAVAILABLE);
  const runs = (await inspectMockArchiveIndex(page)).runs;
  expect(runs).toHaveLength(1);
  expect(runs[0]!.status).not.toBe("CANCELLED");
});

test("U1: a confirmation slot missing after initialization does not rebuild a damaged Archive Index", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("https://chatgpt.com/**", async (route) => {
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.evaluate(() => {
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-d", "archive-d", "archive-d");
  });
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const attachButton = dialog.locator('button[data-cbm-action="attach-archive"]').first();
  await attachButton.click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  const damaged = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const copy = files.get("archive-d/Index/Archive Index.sqlite")!.slice();
    for (let index = 0; index < 64; index += 1) copy[index] = 0x5a;
    files.set("archive-d/Index/Archive Index.sqlite", copy);
    return Array.from(copy);
  });
  await page.evaluate((hostId) => {
    document.getElementById(hostId)!.shadowRoot!.querySelector("[data-cbm-preflight-confirm]")!.remove();
  }, CT_HOST);
  await attachButton.click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toHaveText(CONFIRMATION_UNAVAILABLE, { timeout: 30_000 });
  const after = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    return {
      index: Array.from(files.get("archive-d/Index/Archive Index.sqlite") ?? []),
      evidence: [...files.keys()].filter((key) => key.startsWith("archive-d/Index/Recovery Evidence/")),
    };
  });
  expect(after.index).toEqual(damaged);
  expect(after.evidence).toEqual([]);
});

// ---- U2: shared active-operation bar ----
const U2_ACTIONS = ["pause-acquisition", "skip-current", "stop-run"] as const;

async function u2Boot(page: Page): Promise<{ requests: () => number }> {
  let inventoryRequests = 0;
  await page.route("https://chatgpt.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    if (url.pathname === "/api/auth/session") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-u2-session" }) });
      return;
    }
    if (url.pathname === "/backend-api/conversations") {
      inventoryRequests += 1;
      await route.fulfill({ status: 429, contentType: "application/json", headers: { "retry-after": "45" }, body: JSON.stringify({ detail: "rate limited" }) });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  return { requests: () => inventoryRequests };
}

test("U2: the active-operation bar is hidden and its controls unavailable when idle, one instance each", async ({ page }) => {
  test.setTimeout(120_000);
  await u2Boot(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const bar = dialog.locator("[data-cbm-active-operation-bar]");
  await expect(bar).toBeHidden();
  for (const action of U2_ACTIONS) {
    const control = dialog.locator('button[data-cbm-action="' + action + '"]');
    await expect(control).toHaveCount(1);
    await expect(control).toBeHidden();
    await expect(control).toBeDisabled();
  }
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  for (const action of U2_ACTIONS) {
    await expect(dialog.locator('[data-cbm-tab-panel="run"] button[data-cbm-action="' + action + '"]')).toHaveCount(0);
  }
  await expect(dialog.locator('button[data-cbm-action="resume-run"]')).toHaveCount(1);
});

test("U2: during a scan the bar is reachable from non-Run tabs; Pause, Skip and Stop keep their behavior", async ({ page }) => {
  test.setTimeout(120_000);
  const boot = await u2Boot(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const bar = dialog.locator("[data-cbm-active-operation-bar]");
  const status = dialog.locator("[data-cbm-workflow-status]");
  const pause = dialog.locator('button[data-cbm-action="pause-acquisition"]');
  const skip = dialog.locator('button[data-cbm-action="skip-current"]');
  const stop = dialog.locator('button[data-cbm-action="stop-run"]');
  await dialog.getByRole("button", { name: "Scan ChatGPT" }).click();
  await expect(status).toContainText("rate-limiting requests (HTTP 429)", { timeout: 30_000 });
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "true");

  for (const tab of ["Dashboard", "Scan & Select", "Archive & Verify"]) {
    await dialog.getByRole("tab", { name: tab, exact: true }).click();
    await expect(bar).toBeVisible();
    for (const control of [pause, skip, stop]) {
      await expect(control).toHaveCount(1);
      await expect(control).toBeVisible();
    }
    // U5-C: Pause and Stop are enabled during a scan; Skip has nothing to skip
    // in a scan, so it is disabled with visible explanatory text.
    await expect(pause).toBeEnabled();
    await expect(stop).toBeEnabled();
    await expect(skip).toBeDisabled();
    // Semantic reachability: labels fit and the bar stays inside the dialog.
    const geometry = await page.evaluate((hostId) => {
      const root = document.getElementById(hostId)!.shadowRoot!;
      const outer = root.querySelector<HTMLElement>('[role="dialog"], .dialog, .panel, main')?.getBoundingClientRect();
      const bounds = (root.querySelector("[data-cbm-active-operation-bar]") as HTMLElement).getBoundingClientRect();
      const clipped = Array.from(root.querySelectorAll<HTMLElement>("[data-cbm-active-operation-bar] button")).some((b) => b.scrollWidth > b.clientWidth + 1);
      return { clipped, width: bounds.width, left: bounds.left, right: bounds.right, outerRight: outer?.right ?? window.innerWidth, viewport: window.innerWidth };
    }, "chatgpt-backup-manager-ui");
    expect(geometry.clipped).toBe(false);
    expect(geometry.left).toBeGreaterThanOrEqual(-1);
    expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
  }
  await expect(dialog.getByRole("button", { name: "Pause acquisition" })).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Skip next conversation" })).toHaveCount(1);
  // U5-C: the scan names its own Stop and bar heading.
  await expect(dialog.getByRole("button", { name: "Stop scan", exact: true })).toHaveCount(1);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "scan");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Scan in progress");
  await expect(dialog.locator("[data-cbm-skip-note]")).toContainText("Skip applies to backup runs, not to this scan");
  await expect(dialog.locator("[data-cbm-skip-note]")).not.toContainText("has not started");
  await expect(dialog.locator("[data-cbm-skip-note]")).toBeVisible();

  // Pause toggles once and toggles back.
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  const pausedText = dialog.locator("[data-cbm-pause-state]");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await expect(pause).toHaveAccessibleName("Pause acquisition");
  await expect(pausedText).toBeVisible();
  await expect(pausedText).toHaveText("Acquisition paused. Local processing of in-flight work continues.");
  // The shared status slot is rewritten every second by the inventory watch, so the
  // immediate Pause message is transient. The stable paused signals are the
  // pressed control, the dedicated paused text and the pause-aware 429 status, which
  // must not promise a retry that the scheduler will not admit until Resume.
  await expect(status).toContainText("Paused. No new requests are sent until you resume.");
  await expect(status).toContainText("rate-limiting requests (HTTP 429)");
  await expect(status).not.toContainText("retrying in");
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await expect(pausedText).toBeHidden();
  // After Resume the normal rate-limit status returns on the next tick.
  await expect(status).not.toContainText("Paused. No new requests");
  await expect(status).toContainText("rate-limiting requests (HTTP 429)");

  // Skip keeps its bounded behavior and starts no run: during a scan it is
  // disabled (U5-C), so a click cannot change the operation.
  const requestsBeforeSkip = boot.requests();
  await skip.click({ force: true }).catch(() => undefined);
  await expect(skip).toBeDisabled();
  await expect(bar).toBeVisible();
  expect(boot.requests()).toBe(requestsBeforeSkip);

  // Stop: Cancel keeps the operation, Confirm ends it once.
  await stop.click();
  const confirm = page.locator("[data-cbm-preflight-confirm]");
  await expect(confirm).toBeVisible();
  await expect(page.locator("[data-cbm-preflight-title]")).toHaveText("Stop the inventory scan");
  await expect(confirm).toHaveText("Stop scan");
  for (const line of ["The scan stops and no backup run starts.", "You can scan again at any time.", "Nothing restarts by itself."]) {
    await expect(page.locator("[data-cbm-preflight-body]")).toContainText(line);
  }
  await page.locator("[data-cbm-preflight-cancel]").click();
  await expect(confirm).toBeHidden();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "true");
  await expect(bar).toBeVisible();
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await stop.click();
  await expect(confirm).toBeVisible();
  await confirm.click();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 30_000 });
  await expect(page.locator("#chatgpt-backup-manager-ui")).not.toHaveAttribute("data-cbm-active-operation", /.+/);
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Operation in progress");
  await expect(stop).toHaveText("Stop active run");
  await expect(bar).toBeHidden();
  await expect(confirm).toBeHidden();
  // After the operation settles, the paused scheduler was replaced and Pause is not pressed.
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByRole("button", { name: "Scan ChatGPT" })).toBeEnabled({ timeout: 30_000 });
});

test("U2: the bar fits representative widths without clipping while an operation is active", async ({ page }) => {
  test.setTimeout(120_000);
  await u2Boot(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const status = dialog.locator("[data-cbm-workflow-status]");
  await dialog.getByRole("button", { name: "Scan ChatGPT" }).click();
  await expect(status).toContainText("rate-limiting requests (HTTP 429)", { timeout: 30_000 });
  for (const width of [1280, 768, 390]) {
    await page.setViewportSize({ width, height: 800 });
    for (const action of U2_ACTIONS) {
      const control = dialog.locator('button[data-cbm-action="' + action + '"]');
      await expect(control).toBeVisible();
      await control.scrollIntoViewIfNeeded();
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(-1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    }
  }
  await dialog.locator('button[data-cbm-action="stop-run"]').click();
  await page.locator("[data-cbm-preflight-confirm]").click();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 30_000 });
});

// UI/UX U3 follow-up (Opus Addendum A, F1-F7). Behavior and semantic bounds only.
const U3_TOLERANCE_PX = 6;

async function u3Routes(page: Page, total: number) {
  await page.route("https://chatgpt.com/**", async (route) => {
    const requestUrl = new URL(route.request().url());
    const pathValue = requestUrl.pathname;
    if (pathValue === "/api/auth/session") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-u3-session" }) });
      return;
    }
    if (pathValue === "/backend-api/conversations") {
      const extra = requestUrl.searchParams.get("is_archived") === "true" || requestUrl.searchParams.get("is_starred") === "true";
      const offset = Number(requestUrl.searchParams.get("offset") ?? "0");
      const limit = Number(requestUrl.searchParams.get("limit") ?? "100");
      const all = extra ? [] : Array.from({ length: total }, (_, index) => ({
        id: "u3-conv-" + String(index).padStart(4, "0"),
        title: "U3 fixture " + String(index).padStart(4, "0"),
        create_time: 1_700_005_000 + index,
        update_time: 1_700_005_010 + index,
      }));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: all.length, items: all.slice(offset, offset + limit) }) });
      return;
    }
    if (pathValue === "/backend-api/gizmos/snorlax/sidebar") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], cursor: null }) });
      return;
    }
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: "unexpected", path: pathValue }) });
  });
}

async function u3OpenSelection(page: Page, total: number, scan: boolean) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await u3Routes(page, total);
  const dialog = await ctBoot(page, "https://chatgpt.com/");
  if (scan) {
    await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).click();
    await dialog.getByRole("tab", { name: "Scan & Select", exact: true }).click();
    await expect(dialog.locator('[data-cbm-section="selection-import"]')).toContainText(
      String(total) + "/" + String(total) + " conversations visible", { timeout: 60_000 });
  } else {
    await dialog.getByRole("tab", { name: "Scan & Select", exact: true }).click();
  }
  return dialog;
}

test("U3 F1/F5/F6: one footer live region, grouped filters, single empty-state note", async ({ page }) => {
  test.setTimeout(120_000);
  const dialog = await u3OpenSelection(page, 0, false);
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  const count = dialog.locator("[data-cbm-selection-footer-count]");
  await expect(count).toHaveText("0 conversations selected");
  await expect(dialog.locator('[data-cbm-section="selection-import"]').getByRole("heading", { name: "Projects", exact: true })).toHaveCount(0);
  await expect(count).not.toHaveAttribute("role", /.+/);
  await expect(count).not.toHaveAttribute("aria-live", /.+/);
  const footer = dialog.locator("[data-cbm-selection-footer]");
  await expect(footer.locator('[role="status"], [aria-live]')).toHaveCount(1);
  await expect(footer.locator("[data-cbm-run-selected-reason]")).toHaveAttribute("role", "status");
  // F6: one note, no empty bordered list container.
  const note = "No conversations listed yet. Use Scan ChatGPT on this page to list your signed-in conversations.";
  await expect(selection.getByText(note, { exact: true })).toHaveCount(1);
  const scanOnThisTab = dialog.locator('[data-cbm-tab-panel="selection"] button[data-cbm-action="scan-live"]');
  await expect(scanOnThisTab).toHaveCount(1);
  await expect(scanOnThisTab).toHaveText("Scan ChatGPT");
  await expect(selection.locator("button[data-cbm-action]:not([data-cbm-action='scan-live'])")).toHaveCount(0);
  await expect(selection.getByText("No conversations in this view.")).toHaveCount(0);
  await expect(selection.locator(".selection-list")).toHaveCount(0);
  await scanOnThisTab.click();
  await expect(dialog.locator("[data-cbm-scan-state]").first()).toHaveText("0 found", { timeout: 60_000 });
  await expect(dialog.locator('[data-cbm-tab="selection"]')).toHaveAttribute("aria-selected", "true");
  // F5: grouped filters keep every control.
  for (const [legend, labels] of [
    ["Location", ["General", "Projects"]],
    ["Status", ["Active", "Starred", "Archived"]],
    ["Search", []],
    ["Date range", []],
  ] as const) {
    const group = selection.getByRole("group", { name: legend, exact: true });
    await expect(group).toHaveCount(1);
    for (const label of labels) {
      await expect(group.getByRole("checkbox", { name: new RegExp("^" + label) })).toHaveCount(1);
    }
  }
  await expect(selection.getByRole("group", { name: "Search", exact: true }).getByRole("searchbox", { name: "Search conversations" })).toHaveCount(1);
  const dates = selection.getByRole("group", { name: "Date range", exact: true });
  await expect(dates.getByLabel("From date")).toHaveCount(1);
  await expect(dates.getByLabel("To date")).toHaveCount(1);
});

test("U3 F2/F4: layout state follows the measured content width with hysteresis", async ({ page }) => {
  test.setTimeout(120_000);
  const dialog = await u3OpenSelection(page, 3, true);
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  const setContentWidth = (px: number) => selection.evaluate((node, width) => {
    const el = node as HTMLElement;
    el.style.boxSizing = "content-box";
    el.style.width = String(width) + "px";
  }, px);
  const state = () => selection.evaluate((node) => {
    const el = node as HTMLElement;
    const style = getComputedStyle(el);
    const content = el.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
    const tracks = (selector: string) => {
      const target = el.querySelector<HTMLElement>(selector);
      return target === null ? 0 : getComputedStyle(target).gridTemplateColumns.split(" ").filter((t) => t.length > 0).length;
    };
    const summary = el.querySelector<HTMLElement>(".selection-filters > summary");
    return {
      layout: el.dataset.cbmSelectionLayout ?? "",
      width: Number(el.dataset.cbmSelectionWidth),
      content,
      layoutTracks: tracks(".selection-layout"),
      filterTracks: tracks(".selection-filters > .selection-grid"),
      summaryVisible: summary !== null && getComputedStyle(summary).display !== "none",
    };
  });
  const settle = async (px: number, layout: "wide" | "narrow") => {
    await setContentWidth(px);
    // A resize can keep the same layout. Wait for ResizeObserver to report the new width too.
    await expect.poll(async () => {
      const current = await state();
      return current.layout === layout && Math.abs(current.width - current.content) <= U3_TOLERANCE_PX;
    }).toBe(true);
    const measured = await state();
    // The attribute is the single measurement; it agrees with the real content box.
    expect(Math.abs(measured.width - measured.content)).toBeLessThanOrEqual(U3_TOLERANCE_PX);
    return measured;
  };
  // At least 80 px from each threshold (640 / 616).
  const wide = await settle(760, "wide");
  expect(wide.layoutTracks).toBe(2);
  expect(wide.filterTracks).toBe(1);
  expect(wide.summaryVisible).toBe(false);
  const narrow = await settle(520, "narrow");
  expect(narrow.layoutTracks).toBe(1);
  expect(narrow.summaryVisible).toBe(true);
  const details = selection.locator(".selection-filters");
  if (!(await details.evaluate((node) => (node as HTMLDetailsElement).open))) {
    await selection.locator(".selection-filters > summary").click();
  }
  await expect.poll(async () => (await state()).filterTracks).toBeGreaterThan(1);
  // Hysteresis: a width between 616 and 640 keeps the previous state.
  await settle(628, "narrow");
  await settle(760, "wide");
  await settle(628, "wide");
  await settle(520, "narrow");
});

test("U3 F3/F7: focus returns to the same control, key, or sibling pager", async ({ page }) => {
  test.setTimeout(180_000);
  const dialog = await u3OpenSelection(page, 205, true);
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  const focusKey = () => page.evaluate((hostId) => {
    const active = document.getElementById(hostId)!.shadowRoot!.activeElement;
    return active?.getAttribute("data-cbm-focus-key") ?? null;
  }, CT_HOST);
  // Failure toggle (its label changes on every render).
  const failureToggle = selection.locator('[data-cbm-focus-key="toolbar:failure-toggle"]');
  await failureToggle.focus();
  await failureToggle.press("Enter");
  await expect(selection.locator('[data-cbm-focus-key="toolbar:failure-toggle"]')).toContainText("Showing problem and previous-run failures");
  await expect.poll(focusKey).toBe("toolbar:failure-toggle");
  await selection.locator('[data-cbm-focus-key="toolbar:failure-toggle"]').press("Enter");
  await expect.poll(focusKey).toBe("toolbar:failure-toggle");
  // Status filter checkbox (no item ID).
  const starred = selection.locator('[data-cbm-focus-key="filter:status:starred"]');
  await starred.focus();
  const before = await starred.isChecked();
  await starred.press("Space");
  await expect(selection.locator('[data-cbm-focus-key="filter:status:starred"]')).toBeChecked({ checked: !before });
  await expect.poll(focusKey).toBe("filter:status:starred");
  // Restore the filter so the full 205-row list is visible for the pager case.
  await selection.locator('[data-cbm-focus-key="filter:status:starred"]').press("Space");
  await expect(selection.locator('[data-cbm-focus-key="filter:status:starred"]')).toBeChecked({ checked: before });
  await expect.poll(focusKey).toBe("filter:status:starred");
  await expect(selection).toContainText("Showing 1–100 of 205");
  // Pager: Next to the last page, where Next is disabled, returns focus to Previous.
  const next = () => selection.locator('[data-cbm-focus-key="pager:conversations:next"]');
  await next().focus();
  await next().press("Enter");
  await expect(selection).toContainText("Showing 101–200 of 205");
  await expect.poll(focusKey).toBe("pager:conversations:next");
  await next().press("Enter");
  await expect(selection).toContainText("Showing 201–205 of 205");
  await expect(next()).toBeDisabled();
  await expect.poll(focusKey).toBe("pager:conversations:previous");
  // Focus outside the Selection section is never pulled in.
  const overviewTab = dialog.getByRole("tab", { name: "Dashboard", exact: true });
  await overviewTab.focus();
  await expect(overviewTab).toBeFocused();
  await selection.evaluate((node) => (node.querySelector('[data-cbm-focus-key="toolbar:select-all"]') as HTMLElement).click());
  await expect(dialog.locator("[data-cbm-selection-footer-count]")).toHaveText("205 conversations selected");
  await expect(overviewTab).toBeFocused();
  // Project Source / attachment rows: the mocked fixture has none (the scan
  // returns conversations only), so no source or attachment checkbox exists
  // to focus. The same item-ID and key code path is covered above.
  await expect(selection.locator("input[data-source-id], input[data-attachment-id]")).toHaveCount(0);
});

test("U3 B.2: populated inventory without Projects keeps the Projects heading and a styled empty note", async ({ page }) => {
  test.setTimeout(120_000);
  const dialog = await u3OpenSelection(page, 205, true);
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  await expect(selection.getByRole("heading", { name: "Projects", exact: true })).toHaveCount(1);
  const note = selection.getByText("No Projects in the scanned inventory.", { exact: true });
  await expect(note).toHaveCount(1);
  await expect(note).toHaveClass(/projection-note/);
  await expect(selection.locator('[data-cbm-focus-key="filter:location:projects"]')).toHaveCount(1);
  await expect(selection.getByRole("checkbox", { name: "Projects (0)" })).toHaveCount(1);
});
test("U3 F7: the sticky Run selected footer stays inside the dialog after scrolling Selection to the bottom", async ({ page }) => {
  test.setTimeout(120_000);
  const dialog = await u3OpenSelection(page, 205, true);
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  await selection.evaluate((node) => {
    let current: HTMLElement | null = node as HTMLElement;
    while (current !== null) {
      const overflow = getComputedStyle(current).overflowY;
      if ((overflow === "auto" || overflow === "scroll") && current.scrollHeight > current.clientHeight) {
        current.scrollTop = current.scrollHeight;
      }
      current = current.parentElement ?? ((current.getRootNode() as ShadowRoot).host as HTMLElement | undefined) ?? null;
    }
  });
  const footer = dialog.locator("[data-cbm-selection-footer]");
  const run = dialog.locator('button[data-cbm-action="run-selected-sync"]');
  await expect(run).toBeVisible();
  await expect.poll(async () => {
    const footerBox = await footer.boundingBox();
    const dialogBox = await dialog.boundingBox();
    if (footerBox === null || dialogBox === null) return false;
    return footerBox.y >= dialogBox.y - U3_TOLERANCE_PX
      && footerBox.y + footerBox.height <= dialogBox.y + dialogBox.height + U3_TOLERANCE_PX
      && footerBox.x >= dialogBox.x - U3_TOLERANCE_PX
      && footerBox.x + footerBox.width <= dialogBox.x + dialogBox.width + U3_TOLERANCE_PX;
  }).toBe(true);
});

test("U5-B: a Pause left on when a scan settles is reset, visible and never restarts work", async ({ page }) => {
  test.setTimeout(180_000);
  const requests: string[] = [];
  const release = { hold: true, resolve: null as (() => void) | null };
  const heldGate = new Promise<void>((resolve) => { release.resolve = resolve; });
  await page.route("https://chatgpt.com/**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", body: hostHtml() });
      return;
    }
    if (url.pathname === "/api/auth/session") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "mock-u5b-session" }) });
      return;
    }
    if (url.pathname === "/backend-api/conversations") {
      requests.push(url.pathname + url.search);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ total: 0, items: [] }) });
      return;
    }
    if (url.pathname === "/backend-api/gizmos/snorlax/sidebar") {
      requests.push(url.pathname);
      // The Projects listing is the final inventory request; hold it so Pause
      // can be clicked while the scan is in flight with nothing left queued.
      if (release.hold) await heldGate;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], cursor: null }) });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await openForegroundManager(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const host = page.locator("#chatgpt-backup-manager-ui");
  const status = dialog.locator("[data-cbm-workflow-status]");
  const pause = dialog.locator('button[data-cbm-action="pause-acquisition"]');
  const pausedText = dialog.locator("[data-cbm-pause-state]");

  await dialog.getByRole("button", { name: "Scan ChatGPT" }).click();
  await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  await expect.poll(() => requests.includes("/backend-api/gizmos/snorlax/sidebar"), { timeout: 30_000 }).toBe(true);
  await pause.click();
  await expect(pause).toHaveAttribute("aria-pressed", "true");
  await expect(pause).toHaveAccessibleName("Pause acquisition");
  await expect(pausedText).toBeVisible();
  await expect(pausedText).toHaveText("Acquisition paused. Local processing of in-flight work continues.");

  release.hold = false;
  release.resolve?.();
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 30_000 });
  await expect(status).toContainText("Signed-in scan found");
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await expect(pausedText).toBeHidden();

  // No automatic restart: the count stays put across tab switches and no new scan was requested.
  const settledCount = requests.length;
  const scanRequestedEvents = async () => {
    await dialog.getByRole("tab", { name: "Logs", exact: true }).click();
    const text = (await dialog.locator('[data-cbm-tab-panel="activity"]').textContent()) ?? "";
    return text.split("scan.user-requested").length - 1;
  };
  const requestedBefore = await scanRequestedEvents();
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  expect(requests.length).toBe(settledCount);
  expect(await scanRequestedEvents()).toBe(requestedBefore);
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false");

  // A new scan is not invisibly paused: requests resume within 10 s.
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT" }).click();
  await expect.poll(() => requests.length, { timeout: 10_000 }).toBeGreaterThan(settledCount);
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 30_000 });
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  // A1/A2 contract is intact: one hidden polite announcer, visible ticker is not live.
  await expect(dialog.locator("[data-cbm-status-announcer][aria-live=\"polite\"]")).toHaveCount(1);
  await expect(status).toHaveAttribute("aria-live", "off");
});

async function u5dFocus(page: Page): Promise<{ id: string; mode: string; text: string; inPreflight: boolean; tab: string | null }> {
  return page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const active = root.activeElement as HTMLElement | null;
    return {
      id: active?.dataset.cbmAction ?? active?.dataset.cbmMenu ?? "",
      mode: active?.dataset.cbmMode ?? "",
      text: (active?.textContent ?? "").trim(),
      inPreflight: active?.closest("[data-cbm-preflight]") !== null && active !== null,
      tab: active?.getAttribute("role") ?? null,
    };
  }, CT_HOST);
}

async function u5dRunRequestedCount(page: Page): Promise<number> {
  return page.evaluate((hostId) => {
    const diagnostics = (window as unknown as { __CBM_DIAGNOSTICS__?: { activity?: () => readonly { eventType: string }[] } }).__CBM_DIAGNOSTICS__;
    const fromDiagnostics = diagnostics?.activity?.();
    if (fromDiagnostics !== undefined) {
      return fromDiagnostics.filter((event) => event.eventType === "run.user-requested").length;
    }
    const text = document.getElementById(hostId)!.shadowRoot!.querySelector('[data-cbm-tab-panel="activity"]')?.textContent ?? "";
    return text.split("run.user-requested").length - 1;
  }, CT_HOST);
}

test("U5-D: the confirmation dialog traps focus, Escape starts nothing and focus returns to the opener", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  await ctRoutes(page, detailRequests, { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  const preflight = page.locator("[data-cbm-preflight]");
  const runsBefore = await u5dRunRequestedCount(page);

  // From the Dashboard mode card.
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  const card = dialog.locator('button.mode-card[data-cbm-mode="full-export"]');
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(preflight).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await u5dFocus(page)).inPreflight).toBe(true);
  expect((await u5dFocus(page)).text).toBe(await page.locator("[data-cbm-preflight-confirm]").textContent());
  for (const inert of [".manager > .header", ".workflow-shell", ".workspace", "[data-cbm-active-operation-bar]"]) {
    expect(await page.evaluate(([hostId, sel]) => (document.getElementById(hostId)!.shadowRoot!.querySelector(sel) as HTMLElement).inert, [CT_HOST, inert] as const)).toBe(true);
  }
  for (let press = 0; press < 5; press += 1) {
    await page.keyboard.press("Tab");
    expect((await u5dFocus(page)).inPreflight, "Tab " + String(press)).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect((await u5dFocus(page)).inPreflight).toBe(true);
  await page.keyboard.press("Escape");
  await expect(preflight).toBeHidden();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toHaveText("The run was not started.");
  await expect.poll(async () => (await u5dFocus(page)).mode).toBe("full-export");
  for (const inert of [".manager > .header", ".workflow-shell", ".workspace"]) {
    expect(await page.evaluate(([hostId, sel]) => (document.getElementById(hostId)!.shadowRoot!.querySelector(sel) as HTMLElement).inert, [CT_HOST, inert] as const)).toBe(false);
  }

  // From the launcher menu: focus returns to the launcher, or to the active
  // tab when the menu item is gone.
  const launcher = page.getByRole("button", { name: /^(Open|Minimize) ChatGPT Backup Manager$/ });
  // Enter toggles the manager. ArrowDown opens the menu without opening it.
  await dialog.getByRole("button", { name: "Minimize", exact: true }).click();
  await expect(dialog).toBeHidden();
  await launcher.focus();
  await page.keyboard.press("ArrowDown");
  const item = page.getByRole("menuitem", { name: "Full Export", exact: true });
  await expect(item).toBeVisible();
  await item.focus();
  await page.keyboard.press("Enter");
  await expect(preflight).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await u5dFocus(page)).inPreflight).toBe(true);
  await page.keyboard.press("Escape");
  await expect(preflight).toBeHidden();
  // The menu item is gone (menu closed), so focus returns to the launcher.
  await expect.poll(() => page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const active = root.activeElement as HTMLElement | null;
    return active !== null && (active.classList.contains("launcher") || active.getAttribute("role") === "tab");
  }, CT_HOST)).toBe(true);
  const after = await u5dFocus(page);
  expect(after.inPreflight).toBe(false);
  expect(await u5dRunRequestedCount(page)).toBe(runsBefore);
  expect(detailRequests).toEqual([]);
});

test("U5-E: the backup confirmation groups its facts and keeps Start backup and Cancel visible at 1024x768", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  await page.setViewportSize({ width: 1024, height: 768 });
  await ctRoutes(page, detailRequests, { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  const preflight = page.locator("[data-cbm-preflight]");
  await expect(preflight).toBeVisible({ timeout: 30_000 });
  const body = page.locator("[data-cbm-preflight-body]");
  await expect(body.locator(".preflight-group > h3")).toHaveText(["Scope", "Destination", "Comparison", "Settings used", "Outputs"]);
  await expect(body.locator(".preflight-group dl")).not.toHaveCount(0);
  for (const fact of [
    "No signed-in inventory is on screen yet. Confirming starts Full Export, which acquires that inventory when the run starts and then backs up every conversation it finds.",
    "Selected conversations: none yet; the run acquires the signed-in inventory at start",
    "New to this archive: counted after the signed-in inventory is acquired at run start",
    "Project Sources selected: 0",
    "Known attachments in this scope: ",
    "Scan scopes: ",
    "Source: signed-in ChatGPT.",
    "Destination: ",
    "Permission: ",
    "New to this archive: ",
    "Already archived, comparison still required: ",
    "Remote missing: ",
    "Awaiting canonical comparison: ",
    "Scheduler spacing ms: ",
    "Timeouts inventory/conversation/file: ",
    "Retries: immediate ",
    "Verify after run: on",
    "Outputs: raw JSON, normalized JSON, Markdown, and DOCX remain mandatory.",
  ]) {
    await expect(body).toContainText(fact);
  }
  await expect(body).toContainText(/Timeouts inventory\/conversation\/file: \S.* \/ \S.* \/ \S.* \(\d+\/\d+\/\d+ ms\)/);
  const compared = body.getByText("What is compared?", { exact: true });
  await expect(compared).toBeVisible();
  await compared.click();
  await expect(body).toContainText("Unchanged, updated candidate, repair needed, remote older, protected, external modification, and verification needed are subdivisions of that comparison");
  const confirm = page.locator("[data-cbm-preflight-confirm]");
  const cancel = page.locator("[data-cbm-preflight-cancel]");
  await expect(confirm).toHaveText("Start backup");
  for (const control of [confirm, cancel]) {
    await expect(control).toBeVisible();
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(768 + 1);
  }
  await cancel.click();
  await expect(preflight).toBeHidden();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toHaveText("The run was not started.");
  expect(detailRequests).toEqual([]);
});

// ---- U6: bounded UI repair pass (Opus final review, section 7.1 items 1-6 and 7.2 item 1) ----

for (const [label, width, height] of [["rail", 1440, 900], ["strip", 1024, 768]] as const) {
  test("U6-7: tablist keyboard navigation in " + label + " layout (ArrowRight, End, Home)", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await u3Routes(page, 0);
    const dialog = await ctBoot(page, "https://chatgpt.com/");
    await expect(dialog).toHaveAttribute("data-cbm-panel-layout", label);
    const state = () => page.evaluate((hostId) => {
      const root = document.getElementById(hostId)!.shadowRoot!;
      const active = root.activeElement as HTMLElement | null;
      const selected = root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      const visible = Array.from(root.querySelectorAll<HTMLElement>("[data-cbm-tab-panel]")).filter((panel) => !panel.hidden).map((panel) => panel.dataset.cbmTabPanel);
      return { focused: active?.dataset.cbmTab ?? null, selected: selected?.dataset.cbmTab ?? null, visible };
    }, CT_HOST);
    await dialog.locator('[data-cbm-tab="overview"]').focus();
    await expect.poll(state).toEqual({ focused: "overview", selected: "overview", visible: ["overview"] });
    await page.keyboard.press("ArrowRight");
    await expect.poll(state).toEqual({ focused: "selection", selected: "selection", visible: ["selection"] });
    await page.keyboard.press("End");
    await expect.poll(state).toEqual({ focused: "activity", selected: "activity", visible: ["activity"] });
    await page.keyboard.press("Home");
    await expect.poll(state).toEqual({ focused: "overview", selected: "overview", visible: ["overview"] });
  });
}

for (const [width, height] of [[1024, 768], [1440, 900]] as const) {
  test("U6-2: Dashboard hero follows state, disabled modes show a visible associated reason, modes stay above the inventory list at " + String(width), async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await u3Routes(page, 14);
    const dialog = await ctBoot(page, "https://chatgpt.com/");
    const heroPrimary = () => page.evaluate((hostId) =>
      Array.from(document.getElementById(hostId)!.shadowRoot!.querySelectorAll<HTMLElement>('[data-cbm-tab-panel="overview"] .hero-actions > .primary'), (b) => b.dataset.cbmAction), CT_HOST);
    await expect.poll(heroPrimary).toEqual(["attach-archive"]);
    // Every disabled mode shows its own reason, visible and associated.
    for (const mode of ["full-export", "incremental-sync", "current-thread", "recovery"]) {
      const card = dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]');
      await expect(card).toBeDisabled();
      const describedBy = await card.getAttribute("aria-describedby");
      expect(describedBy).toBe("cbm-mode-reason-" + mode);
      const reason = dialog.locator("#cbm-mode-reason-" + mode);
      await expect(reason).toBeVisible();
      await expect(reason).not.toHaveText("");
      const boxes = await page.evaluate(([hostId, id, m]) => {
        const root = document.getElementById(hostId)!.shadowRoot!;
        const c = root.querySelector('button.mode-card[data-cbm-mode="' + m + '"]')!.getBoundingClientRect();
        const r = root.getElementById(id)!.getBoundingClientRect();
        return { cardBottom: c.bottom, reasonTop: r.top, cardLeft: c.left, reasonLeft: r.left };
      }, [CT_HOST, "cbm-mode-reason-" + mode, mode] as const);
      expect(Math.abs(boxes.reasonTop - boxes.cardBottom)).toBeLessThanOrEqual(12);
      expect(Math.abs(boxes.reasonLeft - boxes.cardLeft)).toBeLessThanOrEqual(2);
    }
    const fullExportEnd = () => page.evaluate((hostId) => {
      const root = document.getElementById(hostId)!.shadowRoot!;
      const card = root.querySelector('button.mode-card[data-cbm-mode="full-export"]')!.getBoundingClientRect();
      const reason = root.getElementById('cbm-mode-reason-full-export')!.getBoundingClientRect();
      return { cardBottom: card.bottom, reasonBottom: reason.bottom, viewport: window.innerHeight };
    }, CT_HOST);
    const s0 = await fullExportEnd();
    expect(s0.cardBottom).toBeLessThanOrEqual(s0.viewport);
    expect(s0.reasonBottom).toBeLessThanOrEqual(s0.viewport);
    await expect(dialog.locator("#cbm-mode-reason-recovery")).toContainText("attached archive");
    await expect(dialog.locator("#cbm-mode-reason-full-export")).toContainText("Attach a local archive");
    await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
    await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
    await expect.poll(heroPrimary).toEqual(["scan-live"]);
    for (const mode of ["full-export", "incremental-sync", "current-thread"]) {
      await expect(dialog.locator("#cbm-mode-reason-" + mode)).toBeHidden();
      await expect(dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]')).toBeEnabled();
    }
    await expect(dialog.locator("#cbm-mode-reason-recovery")).toContainText("only when an interrupted or problem state");
    await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
    await expect(dialog.locator("[data-cbm-scan-state]").first()).toHaveText("14 found", { timeout: 60_000 });
    await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
    await expect.poll(heroPrimary).toEqual([]);
    await expect(dialog.locator("[data-cbm-hero-text]")).toContainText("14 conversations found");
    // The long inventory list no longer pushes Destination, Scan and Backup modes below the fold.
    const layout = await page.evaluate((hostId) => {
      const root = document.getElementById(hostId)!.shadowRoot!;
      const rect = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      return {
        modeTop: rect('button.mode-card[data-cbm-mode="full-export"]').top,
        dashboardTop: rect('[data-cbm-section="dashboard"]').top,
        destinationTop: rect("[data-cbm-destination-state]").top,
        viewport: window.innerHeight,
      };
    }, CT_HOST);
    expect(layout.destinationTop).toBeLessThan(layout.viewport);
    expect(layout.modeTop).toBeLessThan(layout.viewport);
    expect(layout.modeTop).toBeLessThan(layout.dashboardTop);
    const attached = await fullExportEnd();
    expect(attached.cardBottom).toBeLessThanOrEqual(attached.viewport);
  });
}

test("U6-1/U6-3/U6-5: live run phase text, truthful Pause display, and cancelled Results actions", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const gate = { hold: true };
  await page.setViewportSize({ width: 1024, height: 768 });
  await ctRoutes(page, detailRequests, gate);
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
  await expect.poll(() => detailRequests.length, { timeout: 60_000 }).toBeGreaterThan(0);
  const status = dialog.locator("[data-cbm-workflow-status]");
  // U6-1: no stale inventory-phase text; the pill reads "N found".
  await expect(status).toContainText("Backing up 2 conversations \u00b7 Full Export");
  await expect(status).not.toContainText("discovered");
  await expect(dialog.locator("[data-cbm-scan-state]").first()).toHaveText("2 found");
  // U6-3: Pause updates the visible pacing tile and lane row immediately.
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  const tile = dialog.locator('[data-cbm-tile="pacing"]');
  await expect(tile).toBeVisible();
  await expect(tile.locator("strong")).not.toHaveText("Paused");
  const pause = dialog.locator('button[data-cbm-action="pause-acquisition"]');
  await pause.click();
  await expect(tile.locator("strong")).toHaveText("Paused");
  await expect(tile.locator("small")).toContainText("paused");
  const lane = dialog.locator('[data-cbm-lane="acquisition-pause"]');
  await expect(lane).toContainText("paused \u2014 local processing continues");
  // U6 pause state: the bar's pause note and the longer lane value must not push the KPIs
  // below the fold at 1024x768 while acquisition is paused. The value spans the empty
  // trailing cells of its row instead of wrapping.
  const paused = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const value = root.querySelector<HTMLElement>('[data-cbm-lane="acquisition-pause"]')!;
    const lineHeight = parseFloat(getComputedStyle(value).lineHeight);
    return {
      kpisTop: root.querySelector<HTMLElement>(".run-kpis")!.getBoundingClientRect().top,
      viewport: window.innerHeight,
      pauseLines: Math.round(value.getBoundingClientRect().height / lineHeight),
    };
  }, CT_HOST);
  expect(paused.kpisTop, JSON.stringify(paused)).toBeLessThan(paused.viewport);
  expect(paused.pauseLines, JSON.stringify(paused)).toBe(1);
  await pause.click();
  await expect(tile.locator("strong")).not.toHaveText("Paused");
  // Run details: one full-width four-column grid, no nested scroll, KPIs stay above the fold at 1024.
  const details = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const focus = root.querySelector<HTMLElement>(".run-focus")!;
    const lanes = root.querySelector<HTMLElement>(".run-lanes")!;
    const kpis = root.querySelector<HTMLElement>(".run-kpis")!;
    const columns = getComputedStyle(lanes).gridTemplateColumns.split(" ").length;
    const runId = Array.from(lanes.querySelectorAll("dt")).find((dt) => dt.textContent === "Run id")?.nextElementSibling as HTMLElement | undefined;
    return {
      focusWidth: focus.getBoundingClientRect().width,
      lanesWidth: lanes.getBoundingClientRect().width,
      columns,
      kpisTop: kpis.getBoundingClientRect().top,
      viewport: window.innerHeight,
      runIdLines: runId === undefined ? -1 : Math.round(runId.getBoundingClientRect().height / (parseFloat(getComputedStyle(runId).fontSize) * 1.4)),
    };
  }, CT_HOST);
  expect(details.lanesWidth).toBeGreaterThan(details.focusWidth * 0.85);
  expect(details.columns, JSON.stringify(details)).toBe(4);
  expect(details.kpisTop).toBeLessThan(details.viewport);
  expect(details.runIdLines).toBe(1);
  // U6 regression: CI pushed .run-kpis below the fold (811px at 768) because the lane list
  // inherited 16px body type, so three short fixture values wrapped under DejaVu Sans. The
  // lane cells keep the fixture values on one line, and the type stays at or above the
  // owner readability floor rather than shrinking to fit.
  const laneType = await page.evaluate((hostId) => {
    const lanes = document.getElementById(hostId)!.shadowRoot!.querySelector<HTMLElement>(".run-lanes")!;
    const wrapped = Array.from(lanes.querySelectorAll<HTMLElement>("dt, dd"))
      .filter((cell) => {
        const style = getComputedStyle(cell);
        // line-height: normal has no numeric computed value; approximate one line.
        const declared = parseFloat(style.lineHeight);
        const line = Number.isFinite(declared) ? declared : parseFloat(style.fontSize) * 1.25;
        return cell.getBoundingClientRect().height > line * 1.5;
      })
      .map((cell) => cell.textContent);
    return { fontSize: parseFloat(getComputedStyle(lanes).fontSize), wrapped };
  }, CT_HOST);
  expect(laneType.wrapped, JSON.stringify(laneType)).toEqual([]);
  expect(laneType.fontSize).toBeGreaterThanOrEqual(11.5);
  // The Processing-now details are not trapped in a nested scroll box.
  const nested = await page.evaluate((hostId) => {
    const el = document.getElementById(hostId)!.shadowRoot!.querySelector<HTMLElement>(".run-lanes");
    return el === null ? null : getComputedStyle(el).overflowY;
  }, CT_HOST);
  expect(nested === null || nested === "visible").toBe(true);
  // U6-5: Stop gives cancelled Results the Inspect archive and Logs actions.
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible();
  // Owner ruling: the run Stop dialog no longer promises that unfinished work stays resumable.
  const stopBody = page.locator("[data-cbm-preflight-body]");
  await expect(stopBody).toContainText("Committed archive files remain.");
  await expect(stopBody).toContainText("Unfinished work may stay resumable; if it does, Resume is offered on the Run tab.");
  await expect(stopBody).toContainText("Resume does not start by itself after Stop.");
  await expect(stopBody).not.toContainText("stays resumable or recoverable");
  gate.hold = false;
  await confirmReview(page);
  const review = dialog.locator('[data-cbm-section="review"]');
  await expect(review).toContainText("Backup cancelled", { timeout: 60_000 });
  await expect(dialog.locator('[data-cbm-tab-panel="review"] > .section-heading h2')).toHaveText("Results");
  await expect(review.getByRole("button", { name: "Inspect archive", exact: true })).toBeVisible();
  await expect(review.getByRole("button", { name: "Open activity" })).toHaveCount(0);
  await review.getByRole("button", { name: "Logs", exact: true }).click();
  await expect(dialog.locator('[data-cbm-tab="activity"]')).toHaveAttribute("aria-selected", "true");
  await expect(dialog.locator('[data-cbm-section="recent-runs"]')).toBeInViewport();
  await expect(dialog.locator('[data-cbm-section="recent-runs"] h2')).toBeFocused();
  // B1: after Stop the Run tab reports an ended run, not live placeholders or a pulsing lane.
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  const endedState = dialog.locator('[data-cbm-section="operational-state"]');
  await expect(endedState).toHaveAttribute("data-cbm-runtime-status", "cancelled");
  await expect(endedState).not.toContainText(/Resolving|not settled yet|not available yet|No request accounting yet|Not attached/);
  await expect(endedState.locator('[data-indeterminate="true"]')).toHaveCount(0);
  await expect(endedState).toContainText("Run ended");
});

test("U6-4: only the main Selection toolbar is sticky, so the failure bar cannot cover it", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  const dialog = await u3OpenSelection(page, 60, true);
  const positions = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    return Array.from(root.querySelectorAll<HTMLElement>('[data-cbm-section="selection-import"] .selection-toolbar'), (el) => ({
      inline: el.classList.contains("selection-toolbar-inline"),
      position: getComputedStyle(el).position,
    }));
  }, CT_HOST);
  expect(positions.filter((p) => !p.inline).map((p) => p.position)).toEqual(["sticky"]);
  expect(positions.filter((p) => p.inline).length).toBeGreaterThan(0);
  for (const bar of positions.filter((p) => p.inline)) expect(bar.position).toBe("static");
  // Scrolled to the bottom: the failure bar and the main toolbar never overlap.
  const overlap = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
      const oy = getComputedStyle(el).overflowY;
      if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 4) el.scrollTop = el.scrollHeight;
    }
    const main = root.querySelector<HTMLElement>('[data-cbm-section="selection-import"] .selection-toolbar:not(.selection-toolbar-inline)')!.getBoundingClientRect();
    const failure = root.querySelector<HTMLElement>('[data-cbm-section="selection-import"] .selection-toolbar-inline')!.getBoundingClientRect();
    return !(failure.bottom <= main.top || failure.top >= main.bottom);
  }, CT_HOST);
  expect(overlap).toBe(false);
  await expect(dialog.getByRole("button", { name: "Select all", exact: true })).toBeVisible();
});

async function expectBusyReasons(page: Page, dialog: ReturnType<Page["getByRole"]>, reason: string, heroTitle: string): Promise<void> {
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText(heroTitle);
  for (const mode of ["full-export", "incremental-sync", "current-thread", "recovery"]) {
    const card = dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]');
    await expect(card).toBeDisabled();
    await expect(card).toHaveAttribute("aria-describedby", "cbm-mode-reason-" + mode);
    const slot = dialog.locator("#cbm-mode-reason-" + mode);
    await expect(slot).toBeVisible();
    await expect(slot).toHaveText(reason);
  }
}

test("U6-2 busy states: held scan gives scan wording and no backup wording, with Scan available in S0", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  await u2Boot(page);
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  const scan = dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first();
  await expect(scan).toBeEnabled();
  await scan.click();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "scan");
  await expectBusyReasons(page, dialog, "A scan is in progress. Use Stop scan in the bar above.", "Scanning ChatGPT");
  const text = await dialog.locator("[data-cbm-tab-panel=\"overview\"] .hero, .mode-reason").allTextContents();
  expect(text.join(" ")).not.toMatch(/backup run|Pause/);
  // B5: the Run tab does not promise scan details that it will never show.
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  const idleRun = dialog.locator('[data-cbm-section="operational-state"]');
  await expect(idleRun).toContainText("No backup run is active. Run details appear here when a backup starts.");
  await expect(idleRun).not.toContainText(/appear here when a scan/);
  // U6c: the Selection footer reason speaks about the scan, not a backup run.
  await dialog.getByRole("tab", { name: "Scan & Select", exact: true }).click();
  const footerReason = dialog.locator("[data-cbm-run-selected-reason]");
  await expect(footerReason).toHaveText("A scan is in progress. Wait for it to finish or stop it.");
  await expect(footerReason).not.toHaveText(/backup run/);
});

for (const [width, height] of [[1024, 768], [944, 768]] as const) {
  test("U6c: a long run title keeps the percentage beside the text and above the lanes at " + String(width), async ({ page }) => {
    test.setTimeout(180_000);
    const detailRequests: string[] = [];
    await page.setViewportSize({ width, height });
    await ctRoutes(page, detailRequests, { hold: true });
    const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
    await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
    await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
    await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
    await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
    await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
    await confirmReview(page);
    await expect.poll(() => detailRequests.length, { timeout: 60_000 }).toBeGreaterThan(0);
    await dialog.getByRole("tab", { name: "Run", exact: true }).click();
    await expect(dialog.locator(".run-lanes")).toBeVisible();
    const layout = await page.evaluate((hostId) => {
      const root = document.getElementById(hostId)!.shadowRoot!;
      const title = root.querySelector<HTMLElement>(".run-focus strong:not(.run-focus-percent)")!;
      const detail = root.querySelector<HTMLElement>(".run-focus-detail")!;
      title.textContent = "T".repeat(200);
      detail.textContent = "Object 1200 of 14500 \u00b7 comparison \u2192 transaction \u2192 outputs \u2192 index \u2192 verification";
      const percent = root.querySelector<HTMLElement>(".run-focus-percent")!.getBoundingClientRect();
      const copy = title.parentElement!.getBoundingClientRect();
      const lanes = root.querySelector<HTMLElement>(".run-lanes")!.getBoundingClientRect();
      return {
        overlapsCopy: percent.top < copy.bottom && percent.bottom > copy.top,
        aboveLanes: percent.bottom <= lanes.top + 1,
        titleTruncates: title.scrollWidth > title.clientWidth,
      };
    }, CT_HOST);
    expect(layout.overlapsCopy).toBe(true);
    expect(layout.aboveLanes).toBe(true);
    expect(layout.titleTruncates).toBe(true);
  });
}

test("U6-2 busy states: held Full Export and held Current Thread keep every disabled card explained", async ({ page }) => {
  test.setTimeout(240_000);
  for (const mode of ["full-export", "current-thread"] as const) {
    const detailRequests: string[] = [];
    const gate = { hold: true };
    await page.setViewportSize({ width: 1024, height: 768 });
    await ctRoutes(page, detailRequests, gate);
    const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
    await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
    await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
    await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
    await dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]').click();
    await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
    await confirmReview(page);
    if (mode === "full-export") await expect.poll(() => detailRequests.length, { timeout: 60_000 }).toBeGreaterThan(0);
    await expectBusyReasons(page, dialog, "A backup run is in progress. Use Pause or Stop in the bar above.", "A backup is in progress");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.goto("about:blank");
  }
});

async function expectStickyAtContentTop(page: Page, barSelector: string, spacer: boolean): Promise<void> {
  const result = await page.evaluate(([hostId, selector, addSpacer]) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const content = root.querySelector<HTMLElement>(".content")!;
    if (addSpacer) {
      const filler = document.createElement("div");
      filler.style.height = "3000px";
      root.querySelector('[data-cbm-tab-panel]:not([hidden])')!.append(filler);
    }
    content.scrollTop = content.scrollHeight;
    const bar = root.querySelector<HTMLElement>(selector)!;
    const barBox = bar.getBoundingClientRect();
    const contentBox = content.getBoundingClientRect();
    const hit = root.elementFromPoint(barBox.left + 24, contentBox.top + 4);
    return {
      scrolled: content.scrollTop > 0,
      delta: barBox.top - contentBox.top,
      hitInsideBar: hit !== null && bar.contains(hit),
    };
  }, [CT_HOST, barSelector, spacer] as const);
  expect(result.scrolled).toBe(true);
  expect(Math.abs(result.delta)).toBeLessThanOrEqual(1);
  expect(result.hitInsideBar).toBe(true);
}

test("U6-6: Logs at 1440 keep DEBUG on one line and the sticky filter bar sits at the top of the scrolled content", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, detailRequests, { hold: true });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
  await expect.poll(() => detailRequests.length, { timeout: 60_000 }).toBeGreaterThan(0);
  await dialog.locator('[data-cbm-tab="activity"]').click();
  await expect(dialog).toHaveAttribute("data-cbm-panel-layout", "rail");
  const rows = dialog.locator('.operational-activity-list > li[data-severity="debug"]');
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  expect(await rows.count()).toBeGreaterThan(0);
  const metrics = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const levels = Array.from(root.querySelectorAll<HTMLElement>('.operational-activity-list > li[data-severity="debug"] .log-level'));
    const row = root.querySelector<HTMLElement>('.operational-activity-list > li[data-severity="debug"]')!;
    return {
      display: getComputedStyle(row).display,
      texts: Array.from(new Set(levels.map((el) => el.textContent))),
      wrapped: levels.filter((el) => el.getClientRects().length > 1 || el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().height > 1.6 * parseFloat(getComputedStyle(el).lineHeight || "20")).length,
    };
  }, CT_HOST);
  expect(metrics.display).toBe("grid");
  expect(metrics.texts).toEqual(["DEBUG"]);
  expect(metrics.wrapped).toBe(0);
  const bar = await page.evaluate((hostId) => {
    const style = getComputedStyle(document.getElementById(hostId)!.shadowRoot!.querySelector<HTMLElement>(".log-filters")!);
    return { position: style.position, background: style.backgroundColor };
  }, CT_HOST);
  expect(bar.position).toBe("sticky");
  expect(bar.background).not.toMatch(/rgba\(.*,\s*0(\.\d+)?\)$/);
  await expectStickyAtContentTop(page, ".log-filters", true);
});

test("U6-4: the Selection toolbar sits at the top of the scrolled content at 1024", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  const selectionDialog = await u3OpenSelection(page, 120, true);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(selectionDialog).toHaveAttribute("data-cbm-panel-layout", "strip");
  await expectStickyAtContentTop(page, '[data-cbm-section="selection-import"] .selection-toolbar:not(.selection-toolbar-inline)', false);
});

// ---- Run-lease refusal cleanup (separate from U6) ----

type LeaseMode = "pass" | "refuse" | "hold" | "throw";

async function installLeaseControl(page: Page): Promise<(mode: LeaseMode) => Promise<void>> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __cbmLeaseMode: string;
      __cbmLeaseRelease: (() => void) | null;
      __cbmLeaseGrant: (() => void) | null;
      __cbmLeaseRequests: number;
    };
    w.__cbmLeaseMode = "pass";
    w.__cbmLeaseRelease = null;
    w.__cbmLeaseGrant = null;
    w.__cbmLeaseRequests = 0;
    const original = navigator.locks.request.bind(navigator.locks) as (...args: unknown[]) => Promise<unknown>;
    (navigator.locks as unknown as { request: (...args: unknown[]) => Promise<unknown> }).request = (...args: unknown[]) => {
      const name = String(args[0]);
      const callback = args[args.length - 1] as (lock: unknown) => Promise<unknown>;
      if (!name.startsWith("chatgpt-backup-manager:run:") || w.__cbmLeaseMode === "pass") {
        return original(...args);
      }
      w.__cbmLeaseRequests += 1;
      if (w.__cbmLeaseMode === "refuse") {
        return Promise.resolve(callback(null));
      }
      if (w.__cbmLeaseMode === "throw") {
        return Promise.reject(new Error("synthetic lock failure"));
      }
      return new Promise((resolve) => {
        w.__cbmLeaseRelease = () => resolve(callback(null));
        w.__cbmLeaseGrant = () => resolve(original(...args));
      });
    };
  });
  return (mode: LeaseMode) => page.evaluate((value) => {
    (window as unknown as { __cbmLeaseMode: string }).__cbmLeaseMode = value;
  }, mode);
}

async function refusePendingLease(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { __cbmLeaseRelease: (() => void) | null }).__cbmLeaseRelease !== null)).toBe(true);
  await page.evaluate(() => {
    const w = window as unknown as { __cbmLeaseRelease: (() => void) | null };
    const release = w.__cbmLeaseRelease;
    w.__cbmLeaseRelease = null;
    release?.();
  });
}

async function grantPendingLease(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() =>
    (window as unknown as { __cbmLeaseGrant: (() => void) | null }).__cbmLeaseGrant !== null)).toBe(true);
  await page.evaluate(() => {
    const w = window as unknown as { __cbmLeaseGrant: (() => void) | null; __cbmLeaseRelease: (() => void) | null };
    const grant = w.__cbmLeaseGrant;
    w.__cbmLeaseGrant = null;
    w.__cbmLeaseRelease = null;
    grant?.();
  });
}

/** Counts provider-facing requests the page makes (route-fulfilled requests still fire request events). */
function trackBackendRequests(page: Page): { all: () => number; inventory: () => number } {
  let all = 0;
  let inventory = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/backend-api/")) {
      all += 1;
      if (url.pathname === "/backend-api/conversations") inventory += 1;
    }
  });
  return { all: () => all, inventory: () => inventory };
}

async function settleFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

async function startMode(page: Page, dialog: ReturnType<Page["getByRole"]>, mode: string): Promise<void> {
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
}

async function expectScanRefusedWhileRunOwnsIt(page: Page, dialog: ReturnType<Page["getByRole"]>, track: { all: () => number }): Promise<void> {
  const before = track.all();
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await settleFrames(page);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  // While the run only waits for its lease the bar must not claim the backup is in progress.
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText(/^(Backup waiting to start|Recovery preparation)/);
  expect(track.all()).toBe(before);
}

async function startFullExport(page: Page, dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
}

async function expectNoBusyLeak(page: Page, dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  const host = page.locator("#chatgpt-backup-manager-ui");
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false");
  await expect(host).not.toHaveAttribute("data-cbm-active-operation", /.+/);
  await expect(dialog.locator("[data-cbm-active-operation-bar]")).toBeHidden();
  for (const action of ["pause-acquisition", "skip-current", "stop-run"]) {
    await expect(dialog.locator('button[data-cbm-action="' + action + '"]')).toBeDisabled();
  }
  await expect(dialog.locator('button[data-cbm-action="pause-acquisition"]')).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeEnabled();
}

async function bootAttached(page: Page, detailRequests: string[], failDetailIds: readonly string[] = []) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, detailRequests, { hold: false }, undefined, failDetailIds);
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  const setLease = await installLeaseControl(page);
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  return { dialog, setLease };
}

async function expectScanCompletes(page: Page, dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await expect(dialog.locator("[data-cbm-scan-state]").first()).toHaveText("2 found", { timeout: 60_000 });
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("SCHEDULER_DISPOSED");
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("disposed");
}

test("lease refusal: a refused Full Export leaves no busy state and the next Full Export starts", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("refuse");
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expectNoBusyLeak(page, dialog);
  expect(detailRequests).toEqual([]);
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(0);
  await setLease("pass");
  await startFullExport(page, dialog);
  await expect.poll(() => detailRequests.length, { timeout: 60_000 }).toBeGreaterThan(0);
});

test("lease refusal: Pause and Skip are disabled with a visible reason during the pending lease, and the next scan completes", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  const pause = dialog.locator('button[data-cbm-action="pause-acquisition"]');
  const skip = dialog.locator('button[data-cbm-action="skip-current"]');
  const stop = dialog.locator('button[data-cbm-action="stop-run"]').first();
  const reason = dialog.locator("[data-cbm-lease-wait-reason]");
  await expect(pause).toBeDisabled();
  await expect(pause).toHaveAttribute("aria-disabled", "true");
  await expect(skip).toBeDisabled();
  await expect(stop).toBeEnabled();
  await expect(reason).toBeVisible();
  await expect(reason).toContainText("Pause and Skip become available when the backup starts");
  await expect(pause).toHaveAttribute("aria-describedby", "cbm-lease-wait-reason");
  // The disabled control is a real no-op: a press cannot pause the scheduler.
  await page.evaluate((hostId) => {
    const button = document.getElementById(hostId)!.shadowRoot!.querySelector<HTMLButtonElement>('button[data-cbm-action="pause-acquisition"]')!;
    button.click();
  }, CT_HOST);
  await settleFrames(page);
  await expect(pause).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.locator("[data-cbm-pause-state]")).toBeHidden();
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("scheduling is paused");
  await refusePendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expectNoBusyLeak(page, dialog);
  await expect(reason).toBeHidden();
  expect(detailRequests).toEqual([]);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

test("lease refusal: Stop during the pending lease leaves no stale bar and the next scan completes", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible();
  await confirmReview(page);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-run-stop", "requested");
  await refusePendingLease(page);
  await expectNoBusyLeak(page, dialog);
  expect(detailRequests).toEqual([]);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

test("a Scan refusal during a run clears after Stop and restores the found count", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
  await setLease("hold");
  await startFullExport(page, dialog);
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await expect(dialog.locator("[data-cbm-scan-state]").first()).toContainText("Scan not started");
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible();
  await confirmReview(page);
  await grantPendingLease(page);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 90_000 });
  await expect(dialog.locator("[data-cbm-scan-state]").first()).toHaveText("2 found");
});

test("run elapsed advances while a conversation request is still open", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const gate = { hold: true };
  await ctRoutes(page, detailRequests, gate);
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
  const elapsed = dialog.locator('[data-cbm-lane="run-elapsed"]');
  await expect(elapsed).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => (await elapsed.textContent()) ?? "", { timeout: 8_000 }).toMatch(/^[1-9]/);
  const firstElapsed = (await elapsed.textContent()) ?? "";
  await page.waitForTimeout(1200);
  const secondElapsed = (await elapsed.textContent()) ?? "";
  expect(secondElapsed).toMatch(/^[1-9]/);
  expect(secondElapsed).not.toBe(firstElapsed);
  expect(secondElapsed).not.toBe("—");
  await dialog.locator('button[data-cbm-action="pause-acquisition"]').click();
  await expect(elapsed).not.toHaveText("0s");
  await expect(elapsed).not.toHaveText("—");
  gate.hold = false;
});

test("disabled launcher actions look disabled, and Home, End and Escape stay on the enabled items", async ({ page }) => {
  test.setTimeout(120_000);
  const detailRequests: string[] = [];
  await ctRoutes(page, detailRequests, { hold: false });
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  await page.waitForFunction((hostId) => document.getElementById(hostId)?.dataset.cbmProductionComposition === "production-entrypoint-1", CT_HOST);
  const launcher = page.getByRole("button", { name: "Open ChatGPT Backup Manager" });
  const menu = page.getByRole("menu", { name: "Backup actions" });
  for (const [width, height] of [[1024, 768], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await launcher.focus();
    await launcher.press("ArrowDown");
    await expect(menu).toBeVisible();
    const fullExport = menu.getByRole("menuitem", { name: "Full Export", exact: true });
    await expect(fullExport).toBeDisabled();
    const style = await fullExport.evaluate((element) => {
      const computed = getComputedStyle(element);
      return { opacity: computed.opacity, cursor: computed.cursor };
    });
    expect(Number(style.opacity), width + "x" + height).toBeLessThan(1);
    expect(style.cursor, width + "x" + height).toBe("not-allowed");
    await expect(menu.locator("#cbm-launcher-disabled-reason")).toBeVisible();
    await expect(fullExport).toHaveAttribute("aria-describedby", "cbm-launcher-disabled-reason");
    await expect(menu.getByRole("menuitem", { name: "Open Backup Manager", exact: true })).toBeFocused();
    await page.keyboard.press("End");
    await expect(menu.getByRole("menuitem", { name: "Problems", exact: true })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(menu.getByRole("menuitem", { name: "Open Backup Manager", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  }
});

test("lease pending: a Scan is refused while a Full Export waits for its lease, and a later Scan works once the lease is refused", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  const track = trackBackendRequests(page);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Waiting for the archive run lease");
  await expectScanRefusedWhileRunOwnsIt(page, dialog, track);
  expect(track.inventory()).toBe(0);
  await refusePendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expectNoBusyLeak(page, dialog);
  expect(track.inventory()).toBe(0);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

test("lease pending: delayed grant starts exactly one run and the refused Scan never overlaps it", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  const track = trackBackendRequests(page);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expectScanRefusedWhileRunOwnsIt(page, dialog, track);
  expect(track.inventory()).toBe(0);
  await grantPendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 180_000 });
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(1);
  expect([...detailRequests].sort()).toEqual(["ct-current", "ct-other"]);
});

test("lease pending: Stop during the hold then a grant starts nothing and releases the lease", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  const track = trackBackendRequests(page);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible();
  await confirmReview(page);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-run-stop", "requested");
  // Before the lease is granted no provider or run work exists, so the status must not claim in-flight work.
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Stopping before the backup starts. No ChatGPT request has been made.");
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("In-flight work");
  const requestsAtStop = track.all();
  await grantPendingLease(page);
  // Wait for the attempt to end, then check the invariants before the status wording.
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 90_000 });
  await expect(page.locator("#chatgpt-backup-manager-ui")).not.toHaveAttribute("data-cbm-active-operation", /.+/);
  expect(track.all(), "provider requests after Stop").toBe(requestsAtStop);
  expect(detailRequests).toEqual([]);
  expect((await inspectMockArchiveIndex(page)).runs, "run rows after Stop").toHaveLength(0);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Stopped before the backup started. Nothing was changed.");
  await expectNoBusyLeak(page, dialog);
  const runFiles = await page.evaluate(() =>
    [...(window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.keys()].filter((key) => /_logs\/run-/.test(key)));
  expect(runFiles).toEqual([]);
  // The lease was released: no run lock is held, and a later Scan works.
  expect(await page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((lock) => String(lock.name).startsWith("chatgpt-backup-manager:run:")).length)).toBe(0);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

test("lease pending: a lock request that throws leaves no busy state and a later Scan works", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("throw");
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("The archive run lease could not be acquired", { timeout: 30_000 });
  await expectNoBusyLeak(page, dialog);
  expect(detailRequests).toEqual([]);
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(0);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

// One shared assertion path; only the way a run is started differs per mode.
for (const mode of ["full-export", "incremental-sync", "current-thread", "resume"] as const) {
  test("lease pending: a " + mode + " run owns the single active operation until its lease is refused", async ({ page }) => {
    test.setTimeout(300_000);
    let dialog: ReturnType<Page["getByRole"]>;
    let setLease: (value: LeaseMode) => Promise<void>;
    const detailRequests: string[] = [];
    if (mode === "resume") {
      await page.setViewportSize({ width: 1440, height: 900 });
      const interrupted = await ctInterruptCurrentThread(page, false);
      dialog = await interrupted.reopen();
      setLease = await installLeaseControl(page);
      await setLease("hold");
      const track = trackBackendRequests(page);
      await dialog.getByRole("button", { name: "Resume interrupted run" }).click();
      await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
      await expectScanRefusedWhileRunOwnsIt(page, dialog, track);
      expect(track.inventory()).toBe(0);
      await refusePendingLease(page);
      await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
      const host = page.locator("#chatgpt-backup-manager-ui");
      await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false");
      await expect(host).not.toHaveAttribute("data-cbm-active-operation", /.+/);
      await setLease("pass");
      await expectScanCompletes(page, dialog);
      return;
    }
    const attached = await bootAttached(page, detailRequests);
    dialog = attached.dialog;
    setLease = attached.setLease;
    const track = trackBackendRequests(page);
    await setLease("hold");
    await startMode(page, dialog, mode);
    await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
    await expectScanRefusedWhileRunOwnsIt(page, dialog, track);
    expect(track.inventory()).toBe(0);
    await refusePendingLease(page);
    await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
    await expectNoBusyLeak(page, dialog);
    await setLease("pass");
    await expectScanCompletes(page, dialog);
  });
}
// ---- Selection toolbar must stay reachable when the inline failure bar scrolls under it ----
for (const [width, total] of [[1024, 0], [1024, 3], [1024, 60], [944, 0], [944, 3], [944, 60]] as const) {
  test("Selection toolbar controls stay visible and hit-testable with the failure bar at " + String(width) + " with " + String(total) + " conversations", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height: 768 });
    const dialog = await u3OpenSelection(page, total, true);
    await page.setViewportSize({ width, height: 768 });
    await expect(dialog.getByRole("button", { name: "Select all", exact: true })).toBeVisible();
    const sweep = () => page.evaluate((hostId) => {
      const root = document.getElementById(hostId)!.shadowRoot!;
      const content = root.querySelector<HTMLElement>(".content")!;
      const section = root.querySelector<HTMLElement>('[data-cbm-section="selection-import"]')!;
      const failures: string[] = [];
      const scrollable = content.scrollHeight > content.clientHeight + 4;
      const max = Math.max(0, content.scrollHeight - content.clientHeight);
      const positions = scrollable ? [0, Math.round(max / 2), max] : [0];
      const names = ["Select visible", "Clear visible", "Select all", "Clear all"];
      for (const position of positions) {
        content.scrollTop = position;
        const box = content.getBoundingClientRect();
        for (const name of names) {
          const button = Array.from(section.querySelectorAll<HTMLButtonElement>(".selection-toolbar:not(.selection-toolbar-inline) > button")).find((b) => b.textContent?.trim() === name);
          if (button === undefined) { failures.push(name + " missing"); continue; }
          const r = button.getBoundingClientRect();
          if (r.top < box.top - 1 || r.bottom > box.bottom + 1) { failures.push(name + " outside the content at scroll " + String(position)); continue; }
          const hit = root.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (hit === null || !(hit === button || button.contains(hit))) {
            failures.push(name + " covered by " + String((hit as HTMLElement | null)?.className ?? "nothing") + " at scroll " + String(position));
          }
        }
      }
      content.scrollTop = 0;
      return { failures, scrollable, inlineBars: section.querySelectorAll(".selection-toolbar-inline").length };
    }, CT_HOST);
    const off = await sweep();
    expect(off.inlineBars).toBeGreaterThan(0);
    expect(off.failures).toEqual([]);
    await dialog.getByRole("button", { name: "Show problem and previous-run failures", exact: true }).click();
    await expect(dialog.getByRole("button", { name: /Showing problem and previous-run failures/ })).toBeVisible();
    const on = await sweep();
    expect(on.failures).toEqual([]);
  });
}

test("B4: a settled live scan with 0 results is reported as finished, not as not yet scanned", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const dialog = await u3OpenSelection(page, 0, true);
  const host = page.locator("#chatgpt-backup-manager-ui");
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 60_000 });
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  await expect(selection).toContainText(/signed-in scan finished and found no conversations in the selected scan scopes/);
  await expect(selection).not.toContainText(/listed yet/);
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  const hero = dialog.locator("[data-cbm-hero-text]");
  await expect(hero).toContainText("The scan found no conversations. Choose the local archive folder first");
  await expect(hero).not.toContainText(/Select some|everything below/);
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await expect(hero).toHaveText("The scan found no conversations. Check Settings \u2014 Scan scopes, then scan again.");
  await expect(dialog.locator('[data-cbm-tab-panel="overview"] .hero-actions > .primary')).toHaveAttribute("data-cbm-action", "scan-live");
});

test("B2/B3/B6: recovery-required labels are truthful and the reason is shown where Recovery lives", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, [], { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/");
  await page.evaluate(() => {
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-d", "archive-d", "archive-d");
  });
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  // Healthy archive: the new labels, no recovery reason yet.
  const rows = () => dialog.locator('[data-cbm-dashboard-body] p').allTextContents();
  const healthy = await rows();
  expect(healthy.some((row) => /^Build: 3\.1\.0\+src\./.test(row))).toBe(true);
  expect(healthy.some((row) => /^Interface version: /.test(row))).toBe(false);
  const identity = healthy.find((row) => row.startsWith("Archive identity: "));
  expect(identity).toBeTruthy();
  const identityValue = identity!.slice("Archive identity: ".length);
  expect(healthy.filter((row) => row.includes(identityValue))).toHaveLength(1);
  expect(healthy).toContain("Destination: attached local archive");
  expect(healthy).toContain("Acquisition: signed-in ChatGPT, manual Run only");
  expect(healthy).toContain("Acquisition detail: LIVE_BACKUP_RESTORATION_IN_PROGRESS");
  expect(healthy).toContain("Local recovery state: ready");
  expect(healthy.some((row) => /^Directory permission/.test(row))).toBe(false);
  await expect(dialog.locator("#cbm-recovery-reason")).toHaveText("Recovery is available when the archive reports a recoverable state.");
  await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const target = files.get("archive-d/Index/Archive Index.sqlite");
    if (target === undefined) throw new Error("expected canonical Archive Index before residue injection");
    files.set("archive-d/Index/Archive Index.sqlite.next", target.slice());
  });
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator('button.mode-card[data-cbm-mode="recovery"]')).toBeEnabled();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-recovery-prompt", "required");
  const required = await rows();
  expect(required.some((row) => /^Directory permission/.test(row))).toBe(false);
  expect(required.some((row) => /^Local recovery state: required/.test(row) && /Archive Index replacement recovery is required/.test(row))).toBe(true);
  expect(required.some((row) => /^App version/.test(row))).toBe(false);
  // The Problems page shows the actual reason beside the Recovery button.
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const reason = dialog.locator("#cbm-recovery-reason");
  await expect(reason).toContainText("Archive Index replacement recovery is required");
  await expect(reason).toContainText("makes no ChatGPT requests");
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeEnabled();
  // The Archive & Verify Index tile must not read Healthy while recovery is required.
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const indexTile = dialog.locator('[data-cbm-kpi="index"]');
  await expect(indexTile).not.toContainText("Healthy");
  await expect(indexTile).toContainText("Recovery required");
  // P1: Problems separates backup problem records from the local recovery state.
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator("[data-cbm-problems-empty]")).toHaveText("No unresolved backup problems. Local recovery is required; use Recovery above.");
  // N1: a scan held by HTTP 429 disables Recovery but must not hide why recovery is required.
  await page.route(/\/backend-api\/conversations(\?|$)/, async (route) => {
    await route.fulfill({ status: 429, contentType: "application/json", headers: { "retry-after": "45" }, body: JSON.stringify({ detail: "rate limited" }) });
  });
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("rate-limiting requests (HTTP 429)", { timeout: 30_000 });
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "scan");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(reason).toContainText("Archive Index replacement recovery is required");
  await expect(reason).toContainText("Recovery becomes available when the current operation finishes.");
  await expect(reason).not.toContainText("Recovery is available when the archive reports a recoverable state.");
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeDisabled();
  await dialog.locator('button[data-cbm-action="stop-run"]').first().click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible();
  await confirmReview(page);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 60_000 });
  await expect(reason).toContainText("Recovery uses local archive files only");
  await expect(reason).toContainText("Archive Index replacement recovery is required");
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeEnabled();
});

test("B7: Settings and Logs copy carries no stale internal task IDs or old tab names", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await u3Routes(page, 0);
  const dialog = await ctBoot(page, "https://chatgpt.com/");
  await dialog.getByRole("button", { name: "Choose archive", exact: true }).click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  const stale = /T0\d\d|later foreground manager|Live Activity/;
  for (const [id, expected] of [
    ["settings", ["Provider-facing requests run one at a time; this value is fixed.", "Diagnostics exports are content-free; this setting is fixed.", "Motion preference for this manager.", "Log filters and verbosity affect only the operator view"]],
    ["activity", ["no run log to show"]],
  ] as const) {
    await dialog.locator('[data-cbm-tab="' + id + '"]').click();
    const text = (await dialog.locator('[data-cbm-tab-panel="' + id + '"]').evaluate((panel) => panel.textContent ?? "")).replace(/\s+/g, " ");
    expect(text, id).not.toMatch(stale);
    for (const fragment of expected) expect(text, fragment).toContain(fragment);
  }
});

test("N2: a completed run's clean Problems card does not say No action required while recovery is required", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, [], { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/");
  await page.evaluate(() => {
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-d", "archive-d", "archive-d");
  });
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled: committed 2/, { timeout: 240_000 });
  const host = page.locator("#chatgpt-backup-manager-ui");
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false");
  await expect(host).toHaveAttribute("data-cbm-workflow-actionable", "true");
  await expect(host).not.toHaveAttribute("data-cbm-offline-reader", "generating");
  const cleanTitle = dialog.locator("[data-cbm-problems-clean-title]");
  const cleanDetail = dialog.locator("[data-cbm-problems-clean-detail]");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(cleanTitle).toHaveText("No action required");
  await expect(cleanDetail).toHaveText("The durable problem registry has no unresolved records for the selected conversations.");
  // The archive becomes recovery-required after the run.
  await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const target = files.get("archive-d/Index/Archive Index.sqlite");
    if (target === undefined) throw new Error("expected canonical Archive Index before residue injection");
    files.set("archive-d/Index/Archive Index.sqlite.next", target.slice());
  });
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(host).toHaveAttribute("data-cbm-recovery-prompt", "required");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeEnabled();
  await expect(cleanTitle).toHaveText("No backup problems");
  await expect(cleanDetail).toContainText("Local recovery is required; use Recovery above.");
  await expect(dialog.locator('[data-cbm-tab-panel="problems"]')).not.toContainText("No action required");
  await expect(dialog.locator("#cbm-recovery-reason")).toContainText("Recovery required:");
  // Recovery clears it and the clean card returns.
  await dialog.locator('button[data-cbm-action="run-recovery"]').click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Recovery completed the interrupted canonical Archive Index replacement", { timeout: 60_000 });
  await expect(host).not.toHaveAttribute("data-cbm-recovery-prompt", /.+/);
  await expect(cleanTitle).toHaveText("No action required");
  await expect(cleanDetail).toHaveText("The durable problem registry has no unresolved records for the selected conversations.");
});

// ---- Bug 2: attached archive index block (in memory) ----
const INDEX_BLOCKED_TEXT = "The attached archive's index on disk is missing or invalid. Rebuild it with Attach, or reattach the archive.";

async function archiveFileHashes(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const out: Record<string, string> = {};
    for (const [key, bytes] of files) {
      if (key.includes("/_logs/_activity/") || key.startsWith("_logs/_activity/")) continue;
      const digest = await crypto.subtle.digest("SHA-256", bytes.slice());
      out[key] = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    }
    return out;
  });
}

// Attach attempts leave transient scratch the archive itself does not own: the root-path-budget probe and the writer lock file.
const ATTEMPT_SCRATCH = /(^|\/)\.cbm-path-probe-|Archive System\/locks\/archive-write\.lock\.json$/;

function diffHashes(before: Record<string, string>, after: Record<string, string>) {
  return {
    added: Object.keys(after).filter((key) => !(key in before) && !ATTEMPT_SCRATCH.test(key)),
    removed: Object.keys(before).filter((key) => !(key in after)),
    changed: Object.keys(before).filter((key) => key in after && before[key] !== after[key]),
  };
}

async function damageMainIndex(page: Page): Promise<{ key: string; original: number[] }> {
  return page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const key = [...files.keys()].find((k) => /(^|\/)Index\/Archive Index\.sqlite$/.test(k));
    if (key === undefined) throw new Error("expected the canonical Archive Index");
    const original = files.get(key)!.slice();
    const damaged = original.slice();
    for (let i = 0; i < 64; i += 1) damaged[i] = 0x5a;
    files.set(key, damaged);
    return { key, original: Array.from(original) };
  });
}

async function expectIndexBlocked(page: Page, dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  for (const mode of ["full-export", "incremental-sync", "current-thread", "recovery"]) {
    await expect(dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]')).toBeDisabled();
    await expect(dialog.locator("#cbm-mode-reason-" + mode)).toHaveText(INDEX_BLOCKED_TEXT);
  }
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText("Archive index needs attention");
  await expect(dialog.locator("[data-cbm-hero-text]")).toContainText("Choose archive to rebuild it");
  await expect(dialog.locator(".hero-actions > button.primary[data-cbm-action='attach-archive']")).toHaveText("Choose archive");
  await expect(dialog.locator('button[data-cbm-action="run-selected-sync"]').first()).toBeDisabled();
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeDisabled();
}

const IDLE_BLOCKED_RECOVERY_NOTE = "Recovery is unavailable while the attached archive\u2019s index on disk is missing or invalid. Rebuild it with Attach, or reattach the archive.";

async function expectIdleBlockedRecoveryNote(dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const note = dialog.locator("#cbm-recovery-reason");
  await expect(note).toHaveText(IDLE_BLOCKED_RECOVERY_NOTE);
  await expect(note).not.toContainText("current operation finishes");
}

async function bootDamagedCandidate(page: Page, queue: number) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, [], { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/");
  await page.evaluate((count) => {
    const q = (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue;
    for (let i = 0; i < count; i += 1) q.push("archive-d");
  }, queue);
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Attached");
  return dialog;
}

/** T2: the Dashboard rows and the Archive & Verify card must not keep a ready / index-valid / Healthy claim. */
async function expectBlockedViewsTruthful(page: Page): Promise<void> {
  const facts = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const visibility = root.querySelector('[data-cbm-section="archive-visibility"]') as HTMLElement | null;
    return {
      rows: Array.from(root.querySelectorAll("[data-cbm-dashboard-body] p"), (p) => p.textContent ?? ""),
      marker: visibility?.dataset.cbmArchiveRecovery ?? null,
      archiveText: visibility?.textContent ?? "",
    };
  }, CT_HOST);
  const rows = facts.rows.join("\n");
  expect(rows).not.toContain("Local recovery state: ready");
  expect(rows).not.toContain("index valid");
  expect(rows).toContain("Local recovery state: required");
  expect(rows).toContain("Last verification: unavailable");
  expect(facts.marker).toBe("required");
  expect(facts.archiveText).not.toContain("Healthy");
  expect(facts.archiveText).toContain("Archive index needs attention");
}

test("S3b D1: a refused rebuild of a damaged main index keeps ordinary workflows blocked without changing archive bytes", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const dialog = await bootDamagedCandidate(page, 3);
  const { key, original } = await damageMainIndex(page);
  const before = await archiveFileHashes(page);
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(page.locator("[data-cbm-preflight-confirm]")).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  // Pending block while the prompt is open: the views already say so, no Refresh health needed.
  await expectBlockedViewsTruthful(page);
  await page.locator("[data-cbm-preflight-confirm]").click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Archive Recovery failed: filesystem Recovery found no validated conversation records", { timeout: 60_000 });
  await expectIndexBlocked(page, dialog);
  await expectIdleBlockedRecoveryNote(dialog);
  await expectBlockedViewsTruthful(page);
  const after = await archiveFileHashes(page);
  const diff = diffHashes(before, after);
  expect(diff.removed).toEqual([]);
  expect(diff.changed).toEqual([]);
  // The existing refusal path preserves a copy of the damaged index as Recovery evidence (pe:6425); nothing else is added.
  expect(diff.added.filter((added) => !added.includes("Index/Recovery Evidence/")), "files added other than the Recovery evidence copy").toEqual([]);
  await testInfo.attach("d1-added-files", { body: JSON.stringify(diff.added), contentType: "application/json" });
  const mainNow = await page.evaluate((k) => Array.from((window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(k) ?? []), key);
  expect(mainNow.slice(0, 64)).toEqual(Array(64).fill(0x5a));
  expect(mainNow.length).toBe(original.length);
});

test("S3b D5: Refresh health after a refused rebuild keeps the block; the UI state is recorded", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const dialog = await bootDamagedCandidate(page, 3);
  await damageMainIndex(page);
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(page.locator("[data-cbm-preflight-confirm]")).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  await page.locator("[data-cbm-preflight-confirm]").click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Archive Recovery failed", { timeout: 60_000 });
  await expectIndexBlocked(page, dialog);
  const before = await archiveFileHashes(page);
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expectIndexBlocked(page, dialog);
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const shown = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    return {
      status: root.querySelector("[data-cbm-workflow-status]")?.textContent ?? null,
      indexTile: root.querySelector('[data-cbm-kpi="index"]')?.textContent ?? null,
      healthLine: root.querySelector('[data-cbm-section="archive-visibility"] .projection-note')?.textContent ?? null,
      archiveRecovery: (root.querySelector('[data-cbm-section="archive-visibility"]') as HTMLElement | null)?.dataset.cbmArchiveRecovery ?? null,
      dashboardRows: Array.from(root.querySelectorAll("[data-cbm-dashboard-body] p"), (p) => p.textContent),
    };
  }, CT_HOST);
  await testInfo.attach("d5-ui-after-refresh-health", { body: JSON.stringify(shown, null, 2), contentType: "application/json" });
  // The Dashboard must not keep a stale ready / index-valid claim after the disk read failed.
  expect(shown.healthLine).toBe("The attached archive could not be revalidated. Ordinary workflows stay blocked. Use Attach to rebuild the archive index, or reattach the archive.");
  // W1: a complete sentence and no action that is not available in this state.
  expect(shown.status).toContain("file is not a database. Ordinary backup actions stay blocked. Use Attach to rebuild the archive index, or reattach the archive.");
  expect(shown.status).not.toContain("database Ordinary");
  expect(shown.status).not.toContain("Refresh Archive");
  expect(shown.status).not.toContain("Recovery succeeds");
  expect(shown.archiveRecovery).toBe("required");
  expect(shown.dashboardRows.filter((row) => row?.startsWith("Local recovery state:"))).toEqual([expect.stringMatching(/^Local recovery state: required \u00b7 Archive refresh failed: /)]);
  expect(shown.dashboardRows.filter((row) => row?.startsWith("Last verification:"))).toEqual(["Last verification: unavailable \u00b7 the archive index on disk could not be verified"]);
  expect(shown.dashboardRows.join("\n")).not.toContain("Local recovery state: ready");
  expect(shown.dashboardRows.join("\n")).not.toContain("index valid");
  // Only Attach (rebuild or reattach) clears this block, so the status must not promise Refresh Archive or Recovery.
  expect(shown.status).toContain("Use Attach to rebuild the archive index, or reattach the archive.");
  expect(shown.status).not.toContain("until Refresh Archive or Recovery succeeds");
  const diff = diffHashes(before, await archiveFileHashes(page));
  expect(diff).toEqual({ added: [], removed: [], changed: [] });
});

test("S3b D3: restoring the original index bytes before cancelling clears the block", async ({ page }) => {
  test.setTimeout(180_000);
  const dialog = await bootDamagedCandidate(page, 3);
  const { key, original } = await damageMainIndex(page);
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(page.locator("[data-cbm-preflight-confirm]")).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeDisabled();
  await page.evaluate(([k, bytes]) => {
    (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.set(k as string, new Uint8Array(bytes as number[]));
  }, [key, original] as const);
  await page.locator("[data-cbm-preflight-cancel]").click();
  await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeEnabled({ timeout: 30_000 });
  await expect(dialog.locator("#cbm-mode-reason-full-export")).toBeHidden();
  await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Archive index needs attention");
});

test("S3b D2: cancelling the rebuild prompt keeps a resumable run and blocks ordinary workflows without changing bytes", async ({ page }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const interrupted = await ctInterruptCurrentThread(page, false);
  const dialog = await interrupted.reopen();
  await damageMainIndex(page);
  const before = await archiveFileHashes(page);
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(page.locator("[data-cbm-preflight-confirm]")).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  await page.locator("[data-cbm-preflight-cancel]").click();
  await expect(dialog.locator("[data-cbm-preflight]")).toBeHidden();
  await expectIndexBlocked(page, dialog);
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  await expect(dialog.locator("[data-cbm-resume-state]")).toContainText(interrupted.runId);
  await expect(dialog.locator('button[data-cbm-action="resume-run"]')).toBeDisabled();
  expect(diffHashes(before, await archiveFileHashes(page))).toEqual({ added: [], removed: [], changed: [] });
});

test("S3b D4: a successful rebuild reattach clears the block", async ({ page }) => {
  test.setTimeout(420_000);
  const dialog = await bootDamagedCandidate(page, 4);
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  await confirmReview(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled: committed 2/, { timeout: 240_000 });
  const host = page.locator("#chatgpt-backup-manager-ui");
  await expect(host).toHaveAttribute("data-cbm-workflow-actionable", "true");
  await expect(host).not.toHaveAttribute("data-cbm-offline-reader", "generating");
  await damageMainIndex(page);
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(page.locator("[data-cbm-preflight-confirm]")).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeDisabled();
  await page.locator("[data-cbm-preflight-confirm]").click();
  await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Archive index needs attention", { timeout: 120_000 });
  await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeEnabled({ timeout: 60_000 });
  await expect(dialog.locator("#cbm-mode-reason-full-export")).toBeHidden();
});

test("S3b D6: a cancelled folder picker never sets the index block", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, [], { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/");
  await page.evaluate(() => {
    Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: async () => { throw new DOMException("The user aborted a request.", "AbortError"); } });
  });
  // First attach: nothing attached, picker cancelled.
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Archive directory selection was cancelled. No archive was attached.");
  await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Archive index needs attention");
  await expect(dialog.locator("#cbm-mode-reason-full-export")).toHaveText("Attach a local archive before starting a backup.");
});
test("lease wait: Refresh outputs and Generate derived say they are waiting and ignore a second click", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const refresh = dialog.locator('button[data-cbm-action="refresh-outputs"]');
  const derived = dialog.locator('button[data-cbm-action="generate-derived"]');
  const status = dialog.locator("[data-cbm-workflow-status]");
  await refresh.click();
  await expect(status).toContainText("Refresh outputs is waiting for the archive run lease.");
  await expect(status).toContainText("no ChatGPT request is made");
  await expect(refresh).toBeDisabled();
  await expect(derived).toBeDisabled();
  await expect(dialog.locator('[data-cbm-group-reason="outputs"]')).toContainText("waiting for the archive run lease");
  await expect(dialog.locator('[data-cbm-group-reason="outputs"]')).not.toContainText("Derived copies");
  const requestsAfterFirst = await page.evaluate(() => (window as unknown as { __cbmLeaseRequests: number }).__cbmLeaseRequests);
  expect(requestsAfterFirst).toBe(1);
  await refresh.click({ force: true }).catch(() => undefined);
  await derived.click({ force: true }).catch(() => undefined);
  expect(await page.evaluate(() => (window as unknown as { __cbmLeaseRequests: number }).__cbmLeaseRequests)).toBe(1);
  await expect(page.locator("#chatgpt-backup-manager-ui")).not.toHaveAttribute("data-cbm-active-operation", /.+/);
  await refusePendingLease(page);
  await expect(status).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expect(refresh).toBeEnabled();
  await expect(derived).toBeEnabled();
  await expect(dialog.locator('[data-cbm-group-reason="outputs"]')).toBeHidden();

  await setLease("hold");
  await derived.click();
  await expect(status).toContainText("Derived copies are waiting for the archive run lease.");
  await expect(status).toContainText("no ChatGPT request is made");
  await expect(derived).toBeDisabled();
  await expect(refresh).toBeDisabled();
  await expect(dialog.locator('[data-cbm-group-reason="derived"]')).toContainText("Derived copies are waiting for the archive run lease.");
  const requestsAtDerived = await page.evaluate(() => (window as unknown as { __cbmLeaseRequests: number }).__cbmLeaseRequests);
  await derived.click({ force: true }).catch(() => undefined);
  expect(await page.evaluate(() => (window as unknown as { __cbmLeaseRequests: number }).__cbmLeaseRequests)).toBe(requestsAtDerived);
  await refusePendingLease(page);
  await expect(status).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expect(derived).toBeEnabled();
  await expect(refresh).toBeEnabled();
  expect(detailRequests).toEqual([]);
});

// ---- Review conditions for the single active-operation claim (ADR-0046) ----

test("lease pending: a Refresh outputs lease granted while a run waits does not overwrite the run claim", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  const track = trackBackendRequests(page);
  const host = page.locator("#chatgpt-backup-manager-ui");
  await setLease("hold");
  // Refresh outputs starts first and waits for its lease.
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const refresh = dialog.locator('button[data-cbm-action="refresh-outputs"]');
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cbmLeaseGrant: unknown }).__cbmLeaseGrant !== null)).toBe(true);
  // Keep the first (Refresh outputs) lease request for later; the next request is the run.
  await page.evaluate(() => {
    const w = window as unknown as Record<string, (() => void) | null>;
    w.__cbmRefreshGrant = w.__cbmLeaseGrant ?? null;
    w.__cbmLeaseGrant = null;
    w.__cbmLeaseRelease = null;
  });
  await startFullExport(page, dialog);
  await expect(host).toHaveAttribute("data-cbm-active-operation", "run");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cbmLeaseRelease: unknown }).__cbmLeaseRelease !== null)).toBe(true);
  // The Refresh outputs lease is granted while the run still owns the slot.
  await page.evaluate(() => (window as unknown as Record<string, (() => void) | null>).__cbmRefreshGrant?.());
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another operation is already running, so Refresh outputs was not started.", { timeout: 30_000 });
  // The run claim must be untouched: still busy, still a run, and a Scan is still refused.
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "true");
  await expect(host).toHaveAttribute("data-cbm-active-operation", "run");
  await expectScanRefusedWhileRunOwnsIt(page, dialog, track);
  expect(track.inventory()).toBe(0);
  // The refused Refresh outputs released its lease, so no real run lock is held.
  expect(await page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((lock) => String(lock.name).startsWith("chatgpt-backup-manager:run:")).length)).toBe(0);
  // Refusing the run's lease now unwinds exactly the run; nothing is left busy.
  await refusePendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expectNoBusyLeak(page, dialog);
  expect(detailRequests).toEqual([]);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

test("lease pending: destroying the manager while a run waits for its lease starts nothing and leaves no lock", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  const track = trackBackendRequests(page);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  const requestsAtDestroy = track.all();
  await page.evaluate(() => {
    const controller = (window as unknown as Record<symbol, { destroy(): Promise<void> } | undefined>)[Symbol.for("chatgpt-backup-manager.production-entrypoint-controller")];
    (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone = false;
    void controller!.destroy().then(() => { (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone = true; });
  });
  await grantPendingLease(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone), { timeout: 60_000 }).toBe(true);
  expect(track.all(), "provider requests after destroy").toBe(requestsAtDestroy);
  expect(detailRequests).toEqual([]);
  expect(await page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((lock) => String(lock.name).startsWith("chatgpt-backup-manager:run:")).length)).toBe(0);
  const files = await page.evaluate(() => [...(window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.keys()].filter((key) => /_logs\/run-/.test(key)));
  expect(files).toEqual([]);
});

test("lease pending: a synchronous exception between the claim and the lease wait releases the claim", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button.mode-card[data-cbm-mode="full-export"]').click();
  await expect(page.locator("[data-cbm-preflight]")).toBeVisible({ timeout: 30_000 });
  // The run id is generated after the claim and before the lease wait.
  await page.evaluate(() => {
    const w = window as unknown as { __cbmRandomUuid: () => string; __cbmRunIdThrows: number };
    w.__cbmRandomUuid = crypto.randomUUID.bind(crypto);
    w.__cbmRunIdThrows = 0;
    crypto.randomUUID = () => { w.__cbmRunIdThrows += 1; throw new Error("synthetic run id failure"); };
  });
  await confirmReview(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cbmRunIdThrows: number }).__cbmRunIdThrows)).toBeGreaterThan(0);
  await page.evaluate(() => { crypto.randomUUID = (window as unknown as { __cbmRandomUuid: () => `${string}-${string}-${string}-${string}-${string}` }).__cbmRandomUuid; });
  await expectNoBusyLeak(page, dialog);
  expect(detailRequests).toEqual([]);
  expect((await inspectMockArchiveIndex(page)).runs).toHaveLength(0);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});
// ---- Bug 2 review conditions ----

test("S3b D7: opening a different damaged folder never blocks the healthy attached archive", async ({ page }) => {
  test.setTimeout(180_000);
  const dialog = await bootDamagedCandidate(page, 1);
  // A second folder that holds a copy of the archive with a damaged main index.
  await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    for (const [key, bytes] of [...files]) {
      if (!key.startsWith("archive-d/")) continue;
      const copy = bytes.slice();
      if (/\/Index\/Archive Index\.sqlite$/.test(key)) for (let i = 0; i < 64; i += 1) copy[i] = 0x5a;
      files.set("archive-e/" + key.slice("archive-d/".length), copy);
    }
    const directories = (window as unknown as { __cbmMockDirectories: Set<string> }).__cbmMockDirectories;
    for (const directory of [...directories]) {
      if (directory === "archive-d" || directory.startsWith("archive-d/")) directories.add("archive-e" + directory.slice("archive-d".length));
    }
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-e", "archive-e");
  });
  const before = await archiveFileHashes(page);
  const host = page.locator("#chatgpt-backup-manager-ui");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(page.locator("[data-cbm-preflight-confirm]")).toContainText("Rebuild Archive Index", { timeout: 30_000 });
  const expectHealthy = async () => {
    await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Archive index needs attention");
    await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeEnabled();
    await expect(dialog.locator("#cbm-mode-reason-full-export")).toBeHidden();
  };
  // While the prompt for the other folder is open, the current archive stays actionable.
  await expectHealthy();
  await expect(host).toHaveAttribute("data-cbm-workflow-actionable", "true");
  await page.locator("[data-cbm-preflight-cancel]").click();
  await expect(dialog.locator("[data-cbm-preflight]")).toBeHidden();
  await expectHealthy();
  await expect(host).toHaveAttribute("data-cbm-workflow-actionable", "true");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator("#cbm-recovery-reason")).not.toHaveText(IDLE_BLOCKED_RECOVERY_NOTE);
  const diff = diffHashes(before, await archiveFileHashes(page));
  expect(diff.removed).toEqual([]);
  expect(diff.changed).toEqual([]);
});
test("S3b D8: Refresh health fails closed when the on-disk index is openable but belongs to another archive", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const dialog = await bootDamagedCandidate(page, 1);
  // Attach a second, fresh archive so a valid index with a different archive UUID exists, then return to the first.
  await page.evaluate(() => {
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-f", "archive-d");
  });
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("destination switched and qualified", { timeout: 60_000 });
  await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("destination switched and qualified", { timeout: 60_000 });
  await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeEnabled();
  const foreignUuid = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const own = [...files.keys()].find((k) => /^archive-d\/(.*\/)?Index\/Archive Index\.sqlite$/.test(k));
    const foreign = [...files.keys()].find((k) => /^archive-f\/(.*\/)?Index\/Archive Index\.sqlite$/.test(k));
    if (own === undefined || foreign === undefined) throw new Error("expected both archive indexes");
    files.set(own, files.get(foreign)!.slice());
    return foreign;
  });
  expect(foreignUuid).toContain("archive-f/");
  const before = await archiveFileHashes(page);
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Archive refresh failed", { timeout: 60_000 });
  const host = page.locator("#chatgpt-backup-manager-ui");
  await expect(host).toHaveAttribute("data-cbm-archive-refresh", "failed");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  for (const mode of ["full-export", "incremental-sync", "current-thread"]) {
    await expect(dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]')).toBeDisabled();
  }
  await expect(dialog.locator('button[data-cbm-action="run-selected-sync"]').first()).toBeDisabled();
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const shown = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    return {
      status: root.querySelector("[data-cbm-workflow-status]")?.textContent ?? null,
      healthLine: root.querySelector('[data-cbm-section="archive-visibility"] .projection-note')?.textContent ?? null,
      archiveRecovery: (root.querySelector('[data-cbm-section="archive-visibility"]') as HTMLElement | null)?.dataset.cbmArchiveRecovery ?? null,
      dashboardRows: Array.from(root.querySelectorAll("[data-cbm-dashboard-body] p"), (p) => p.textContent),
    };
  }, CT_HOST);
  await testInfo.attach("d8-ui-after-refresh-health", { body: JSON.stringify(shown, null, 2), contentType: "application/json" });
  // A foreign main index with no valid replacement candidate sets the attached-index block.
  expect(shown.healthLine).toContain("Use Attach to rebuild the archive index, or reattach the archive.");
  expect(shown.archiveRecovery).toBe("required");
  expect(shown.dashboardRows.join("\n")).not.toContain("Local recovery state: ready");
  expect(diffHashes(before, await archiveFileHashes(page))).toEqual({ added: [], removed: [], changed: [] });
});
test("S3b D9: Refresh health fails closed when the same-archive index opens but fails validation", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const dialog = await bootDamagedCandidate(page, 1);
  const key = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const found = [...files.keys()].find((k) => /(^|\/)Index\/Archive Index\.sqlite$/.test(k));
    if (found === undefined) throw new Error("expected the canonical Archive Index");
    return found;
  });
  const originalBytes = await page.evaluate((k) => Array.from((window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(k)!), key);
  // Same archive UUID, openable, but archive_state.last_commit_id names a missing commit (foreign keys off).
  const sqlite = (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const database = openTransientSqliteDatabase(sqlite, Uint8Array.from(originalBytes));
  let mutated: Uint8Array;
  let uuidBefore: string;
  let uuidAfter: string;
  try {
    uuidBefore = String(queryRows<{ archive_uuid: string }>(database, "SELECT archive_uuid FROM archive_state WHERE id = 1")[0]?.archive_uuid);
    execute(database, "PRAGMA foreign_keys = OFF");
    execute(database, "UPDATE archive_state SET last_commit_id = 'missing-commit-d9' WHERE id = 1");
    uuidAfter = String(queryRows<{ archive_uuid: string }>(database, "SELECT archive_uuid FROM archive_state WHERE id = 1")[0]?.archive_uuid);
    mutated = exportSqliteDatabase(sqlite, database);
  } finally {
    database.close();
  }
  expect(uuidAfter).toBe(uuidBefore);
  // The mutated bytes open with the same archive UUID, so only validation can reject them.
  await page.evaluate(([k, bytes]) => {
    (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.set(k as string, Uint8Array.from(bytes as number[]));
  }, [key, Array.from(mutated)] as const);
  const before = await archiveFileHashes(page);
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Archive refresh failed", { timeout: 60_000 });
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("failed validation for the attached archive");
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("does not belong");
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-archive-refresh", "failed");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  for (const mode of ["full-export", "incremental-sync", "current-thread"]) {
    await expect(dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]')).toBeDisabled();
  }
  await expect(dialog.locator('button[data-cbm-action="run-selected-sync"]').first()).toBeDisabled();
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const shown = await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    return {
      archiveRecovery: (root.querySelector('[data-cbm-section="archive-visibility"]') as HTMLElement | null)?.dataset.cbmArchiveRecovery ?? null,
      dashboardRows: Array.from(root.querySelectorAll("[data-cbm-dashboard-body] p"), (p) => p.textContent ?? ""),
    };
  }, CT_HOST);
  await testInfo.attach("d9-ui-after-refresh-health", { body: JSON.stringify(shown, null, 2), contentType: "application/json" });
  expect(shown.archiveRecovery).toBe("required");
  const joined = shown.dashboardRows.join("\n");
  expect(joined).not.toContain("Local recovery state: ready");
  expect(joined).not.toContain("index valid");
  expect(joined).toContain("Last verification: unavailable \u00b7 the archive index on disk could not be verified");
  expect(diffHashes(before, await archiveFileHashes(page))).toEqual({ added: [], removed: [], changed: [] });
});
// ---- Recovery safety: invalid or foreign main index, replacement candidates ----

async function mainIndexKey(page: Page): Promise<string> {
  return page.evaluate(() => {
    const found = [...(window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.keys()].find((k) => /(^|\/)Index\/Archive Index\.sqlite$/.test(k));
    if (found === undefined) throw new Error("expected the canonical Archive Index");
    return found;
  });
}

async function readMockFile(page: Page, key: string): Promise<number[] | null> {
  return page.evaluate((k) => {
    const bytes = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.get(k);
    return bytes === undefined ? null : Array.from(bytes);
  }, key);
}

async function writeMockFile(page: Page, key: string, bytes: readonly number[]): Promise<void> {
  await page.evaluate(([k, b]) => {
    (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles.set(k as string, Uint8Array.from(b as number[]));
  }, [key, bytes] as const);
}

function damaged(bytes: readonly number[]): number[] {
  const copy = [...bytes];
  for (let i = 0; i < 64; i += 1) copy[i] = 0x5a;
  return copy;
}

/** A valid index that belongs to another archive; leaves the first archive attached again. */
async function obtainForeignIndexBytes(page: Page, dialog: ReturnType<Page["getByRole"]>): Promise<number[]> {
  await page.evaluate(() => {
    (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-f", "archive-d");
  });
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  for (let i = 0; i < 2; i += 1) {
    await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
    await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("destination switched and qualified", { timeout: 60_000 });
  }
  const foreign = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const key = [...files.keys()].find((k) => /^archive-f\/(.*\/)?Index\/Archive Index\.sqlite$/.test(k));
    if (key === undefined) throw new Error("expected the foreign archive index");
    return Array.from(files.get(key)!);
  });
  return foreign;
}

async function refreshHealthFails(page: Page, dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Archive refresh failed", { timeout: 60_000 });
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-archive-refresh", "failed");
}

async function expectOrdinaryModesDisabled(dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  for (const mode of ["full-export", "incremental-sync", "current-thread"]) {
    await expect(dialog.locator('button.mode-card[data-cbm-mode="' + mode + '"]')).toBeDisabled();
  }
  await expect(dialog.locator('button[data-cbm-action="run-selected-sync"]').first()).toBeDisabled();
}

async function expectNoHealthyClaim(dialog: ReturnType<Page["getByRole"]>): Promise<void> {
  const status = (await dialog.locator("[data-cbm-workflow-status]").textContent()) ?? "";
  expect(status).not.toContain("locally healthy");
  expect(status).not.toContain("already locally healthy");
  expect(status).not.toContain("Recovery is not required");
}

test("recovery safety (a): an invalid main index with no replacement keeps Recovery and ordinary modes disabled", async ({ page }) => {
  test.setTimeout(240_000);
  const dialog = await bootDamagedCandidate(page, 1);
  const key = await mainIndexKey(page);
  await writeMockFile(page, key, damaged((await readMockFile(page, key))!));
  const before = await archiveFileHashes(page);
  await refreshHealthFails(page, dialog);
  await expectNoHealthyClaim(dialog);
  await expectOrdinaryModesDisabled(dialog);
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText("Archive index needs attention");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeDisabled();
  expect(diffHashes(before, await archiveFileHashes(page))).toEqual({ added: [], removed: [], changed: [] });
});

for (const candidate of ["next", "prev"] as const) {
  test("recovery safety (" + (candidate === "next" ? "b" : "c") + "): an invalid main index with a valid same-UUID ." + candidate + " allows Recovery and re-enables ordinary modes only after success", async ({ page }) => {
    test.setTimeout(240_000);
    const dialog = await bootDamagedCandidate(page, 1);
    const key = await mainIndexKey(page);
    const original = (await readMockFile(page, key))!;
    await writeMockFile(page, key, damaged(original));
    await writeMockFile(page, key + "." + candidate, original);
    await refreshHealthFails(page, dialog);
    await expectOrdinaryModesDisabled(dialog);
    await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Archive index needs attention");
    await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
    const recovery = dialog.locator('button[data-cbm-action="run-recovery"]');
    await expect(recovery).toBeEnabled();
    await recovery.click();
    await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Recovery completed the interrupted canonical Archive Index replacement", { timeout: 60_000 });
    await expect(dialog.locator('button.mode-card[data-cbm-mode="full-export"]')).toBeEnabled({ timeout: 60_000 });
    expect(await readMockFile(page, key)).toEqual(original);
    expect(await readMockFile(page, key + "." + candidate)).toBeNull();
  });
}

test("recovery safety (d): foreign or damaged replacement candidates never enable Recovery", async ({ page }) => {
  test.setTimeout(240_000);
  const dialog = await bootDamagedCandidate(page, 1);
  const foreign = await obtainForeignIndexBytes(page, dialog);
  const key = await mainIndexKey(page);
  const archiveDKey = key.startsWith("archive-f/") ? key.replace("archive-f/", "archive-d/") : key;
  const original = (await readMockFile(page, archiveDKey))!;
  await writeMockFile(page, archiveDKey, damaged(original));
  await writeMockFile(page, archiveDKey + ".next", foreign);
  await writeMockFile(page, archiveDKey + ".prev", damaged(original));
  const before = await archiveFileHashes(page);
  await refreshHealthFails(page, dialog);
  await expectNoHealthyClaim(dialog);
  await expectOrdinaryModesDisabled(dialog);
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText("Archive index needs attention");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeDisabled();
  expect(diffHashes(before, await archiveFileHashes(page))).toEqual({ added: [], removed: [], changed: [] });
});
// ---- Recovery prelude owns the single active operation before its lease wait ----

async function bootPendingRecovery(page: Page) {
  const dialog = await bootDamagedCandidate(page, 1);
  const setLease = await installLeaseControl(page);
  const key = await mainIndexKey(page);
  const original = (await readMockFile(page, key))!;
  await writeMockFile(page, key, damaged(original));
  await writeMockFile(page, key + ".next", original);
  await refreshHealthFails(page, dialog);
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const recovery = dialog.locator('button[data-cbm-action="run-recovery"]');
  await expect(recovery).toBeEnabled();
  return { dialog, setLease, key, original, recovery };
}

test("recovery claim: a pending Recovery holds the single active operation until its lease is granted", async ({ page }) => {
  test.setTimeout(240_000);
  const { dialog, setLease, key, original, recovery } = await bootPendingRecovery(page);
  const track = trackBackendRequests(page);
  const host = page.locator("#chatgpt-backup-manager-ui");
  await setLease("hold");
  await recovery.click();
  await expect(host).toHaveAttribute("data-cbm-active-operation", "run");
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Waiting for the archive run lease before Recovery starts");
  // Preparation is local-only: the controls are disabled with a stated reason, do nothing, and become available when the run begins.
  for (const action of ["stop-run", "pause-acquisition", "skip-current"]) {
    const control = dialog.locator('button[data-cbm-action="' + action + '"]');
    await expect(control).toBeDisabled();
    await expect(control).toHaveAttribute("title", "Recovery preparation uses local files only and makes no ChatGPT requests. Controls become available when the Recovery run begins.");
  }
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Controls become available when the Recovery run begins.");
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("cannot be stopped");
  await page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    for (const action of ["stop-run", "pause-acquisition"]) (root.querySelector('button[data-cbm-action="' + action + '"]') as HTMLButtonElement).click();
  }, CT_HOST);
  await settleFrames(page);
  await expect(page.locator("[data-cbm-preflight]")).toBeHidden();
  await expect(dialog.locator('button[data-cbm-action="pause-acquisition"]')).toHaveAttribute("aria-pressed", "false");
  await expect(host).not.toHaveAttribute("data-cbm-run-stop", /.+/);
  // Scan is refused and makes no inventory request.
  await expectScanRefusedWhileRunOwnsIt(page, dialog, track);
  expect(track.inventory()).toBe(0);
  // Attach is refused and never reaches the folder picker.
  await page.evaluate(() => { (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.push("archive-d"); });
  const pickerBefore = await page.evaluate(() => (window as unknown as { __cbmMockPickerState: { count: number } }).__cbmMockPickerState.count);
  const attach = dialog.locator('button[data-cbm-action="attach-archive"]').first();
  if (await attach.isEnabled()) await attach.click();
  await settleFrames(page);
  expect(await page.evaluate(() => (window as unknown as { __cbmMockPickerState: { count: number } }).__cbmMockPickerState.count)).toBe(pickerBefore);
  expect(await page.evaluate(() => (window as unknown as { __cbmMockPickerQueue: string[] }).__cbmMockPickerQueue.length)).toBe(1);
  await expect(host).toHaveAttribute("data-cbm-active-operation", "run");
  // Nothing was reconciled while the lease is pending.
  expect(await readMockFile(page, key + ".next")).toEqual(original);
  await grantPendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Recovery completed the interrupted canonical Archive Index replacement", { timeout: 60_000 });
  await expect(host).toHaveAttribute("data-cbm-recovery-result", "index-replacement-completed");
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("Another operation is already running");
  expect(await readMockFile(page, key + ".next")).toBeNull();
  expect(await readMockFile(page, key)).toEqual(original);
  expect(track.inventory()).toBe(0);
  await expectNoBusyLeak(page, dialog);
  await setLease("pass");
  await expectScanCompletes(page, dialog);
});

test("recovery claim: destroying the manager during a pending Recovery waits for settlement and leaves nothing held", async ({ page }) => {
  test.setTimeout(240_000);
  const { dialog, setLease, key, original, recovery } = await bootPendingRecovery(page);
  const track = trackBackendRequests(page);
  await setLease("hold");
  await recovery.click();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  const requestsAtDestroy = track.all();
  const mainBefore = await readMockFile(page, key);
  await page.evaluate(() => {
    const controller = (window as unknown as Record<symbol, { destroy(): Promise<void> } | undefined>)[Symbol.for("chatgpt-backup-manager.production-entrypoint-controller")];
    (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone = false;
    void controller!.destroy().then(() => { (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone = true; });
  });
  await settleFrames(page);
  // Destroy is waiting for the pending Recovery claim.
  expect(await page.evaluate(() => (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone)).toBe(false);
  await grantPendingLease(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cbmDestroyDone: boolean }).__cbmDestroyDone), { timeout: 60_000 }).toBe(true);
  expect(track.all(), "provider requests after destroy").toBe(requestsAtDestroy);
  expect(await page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((lock) => String(lock.name).startsWith("chatgpt-backup-manager:run:")).length)).toBe(0);
  // A destroyed Recovery changes nothing: the damaged main and the candidate are untouched.
  expect(await readMockFile(page, key)).toEqual(mainBefore);
  expect(await readMockFile(page, key + ".next")).toEqual(original);
  void dialog;
});
test("recovery claim: Recovery with an unhealthy conversation hands its single claim to the run phase", async ({ page }, testInfo) => {
  test.setTimeout(420_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  const track = trackBackendRequests(page);
  const host = page.locator("#chatgpt-backup-manager-ui");
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled: committed 2/, { timeout: 240_000 });
  await expect(host).toHaveAttribute("data-cbm-workflow-actionable", "true");
  await expect(host).not.toHaveAttribute("data-cbm-offline-reader", "generating");
  const runsBefore = (await inspectMockArchiveIndex(page)).runs.length;
  const requestsBefore = detailRequests.length;
  const backendBefore = track.all();
  // One conversation loses a required local file, so Recovery has conversation-level work.
  const removed = await page.evaluate(() => {
    const files = (window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }).__cbmMockFiles;
    const key = [...files.keys()].find((k) => /\/Conversation\.md$/.test(k));
    if (key === undefined) throw new Error("expected a Conversation.md output");
    files.delete(key);
    return key;
  });
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(host).toHaveAttribute("data-cbm-recovery-prompt", "required");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const recovery = dialog.locator('button[data-cbm-action="run-recovery"]');
  await expect(recovery).toBeEnabled();
  // Hold the lease so the prelude lease and the run-phase lease can be observed separately.
  await setLease("hold");
  await recordBarHeadings(page);
  await recovery.click();
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "true");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Recovery preparation \u00b7 local files only");
  for (const action of ["stop-run", "pause-acquisition"]) {
    await expect(dialog.locator('button[data-cbm-action="' + action + '"]')).toBeDisabled();
  }
  await grantPendingLease(page);
  // The run phase has installed its real controls: Stop and Pause are enabled with no prelude-only title.
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cbmLeaseGrant: unknown }).__cbmLeaseGrant !== null)).toBe(true);
  for (const action of ["stop-run", "pause-acquisition"]) {
    const control = dialog.locator('button[data-cbm-action="' + action + '"]');
    await expect(control).toBeEnabled();
    await expect(control).toHaveAttribute("title", "");
  }
  await grantPendingLease(page);
  await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 120_000 });
  await expect(host).not.toHaveAttribute("data-cbm-active-operation", /.+/);
  const status = (await dialog.locator("[data-cbm-workflow-status]").textContent()) ?? "";
  await testInfo.attach("recovery-run-phase-status", { body: JSON.stringify({ status, removed }), contentType: "application/json" });
  expect(status).not.toContain("Another operation is already running");
  expect((await inspectMockArchiveIndex(page)).runs, "exactly one run row for the Recovery").toHaveLength(runsBefore + 1);
  expect(detailRequests.length, "Recovery makes no provider detail request").toBe(requestsBefore);
  expect(track.all(), "Recovery makes no backend request at all").toBe(backendBefore);
  const runsAfter = (await inspectMockArchiveIndex(page)).runs;
  const recoveryRuns = runsAfter.filter((run) => run.run_id.includes("run-recovery-"));
  expect(recoveryRuns, "exactly one recovery-mode run row").toHaveLength(1);
  const recoveryRun = recoveryRuns[0]!;
  await testInfo.attach("recovery-run-row", { body: JSON.stringify(recoveryRun, null, 2), contentType: "application/json" });
  expect(recoveryRun.status, "the unavailable-1 outcome is not a clean completion").not.toBe("COMPLETED");
  // The bar called it Recovery preparation first and Recovery (not a backup) in progress once the run phase began.
  const barSeen = await page.evaluate(() => (window as unknown as { __cbmBarHeadings: string[] }).__cbmBarHeadings);
  const prep = barSeen.indexOf("Recovery preparation \u00b7 local files only");
  const active = barSeen.indexOf("Recovery in progress");
  expect(prep, JSON.stringify(barSeen)).toBeGreaterThanOrEqual(0);
  expect(active, JSON.stringify(barSeen)).toBeGreaterThan(prep);
  expect(barSeen.join("|")).not.toContain("Backup run in progress");
  // Recovery is still required and the removed output stays absent.
  expect(await readMockFile(page, removed)).toBeNull();
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator("#cbm-recovery-reason")).toContainText("Recovery required:");
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeEnabled();
  expect(await page.evaluate(async () => ((await navigator.locks.query()).held ?? []).filter((lock) => String(lock.name).startsWith("chatgpt-backup-manager:run:")).length)).toBe(0);
  // The synthetic engine cannot regenerate the removed output, so the archive may still need Recovery;
  // the claim and lease must nevertheless be released at settle.
  expect(status).toContain("recovery settled");
  for (const action of ["pause-acquisition", "skip-current", "stop-run"]) {
    await expect(dialog.locator('button[data-cbm-action="' + action + '"]')).toBeDisabled();
  }
  await expect(dialog.locator('button[data-cbm-action="pause-acquisition"]')).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.locator("[data-cbm-active-operation-bar]")).toBeHidden();
});
// ---- Final score findings T1-T4 and W1 ----

async function problemsFacts(page: Page) {
  return page.evaluate((hostId) => {
    const root = document.getElementById(hostId)!.shadowRoot!;
    const section = root.querySelector('[data-cbm-section="problems"]') as HTMLElement | null;
    return {
      text: section?.textContent ?? "",
      real: section?.querySelectorAll("[data-test-real]").length ?? 0,
      menu: root.querySelector('[data-cbm-menu="problems"]')?.textContent ?? null,
      rows: Array.from(root.querySelectorAll("[data-cbm-dashboard-body] p"), (p) => p.textContent ?? ""),
    };
  }, CT_HOST);
}

for (const withReal of [true, false]) {
  test("T1/W1: after Recovery the Problems tab drops the stale refresh failure" + (withReal ? " and keeps real entries" : " and reconciles with the unresolved count"), async ({ page }) => {
    test.setTimeout(240_000);
    const dialog = await bootDamagedCandidate(page, 1);
    if (withReal) {
      await page.evaluate((hostId) => {
        const root = document.getElementById(hostId)!.shadowRoot!;
        const section = root.querySelector('[data-cbm-section="problems"]') as HTMLElement;
        for (const label of ["one", "two"]) {
          const entry = document.createElement("div");
          entry.className = "problem";
          entry.dataset.testReal = label;
          entry.textContent = "Synthetic real unresolved entry " + label;
          section.append(entry);
        }
        (root.querySelector('[data-cbm-menu="problems"]') as HTMLElement).textContent = "Problems (2)";
      }, CT_HOST);
    }
    const key = await mainIndexKey(page);
    const original = (await readMockFile(page, key))!;
    await writeMockFile(page, key, damaged(original));
    await writeMockFile(page, key + ".next", original);
    await refreshHealthFails(page, dialog);
    // The transient failure card is shown while the refresh is failing.
    const failing = await problemsFacts(page);
    expect(failing.text).toContain("SQLITE_NOTADB");
    expect(failing.menu).toBe("Problems (1)");
    // W1: a complete sentence, exact labels, and only actions that are available (Recovery is, via the .next).
    const status = (await dialog.locator("[data-cbm-workflow-status]").textContent()) ?? "";
    expect(status).toContain("file is not a database. Ordinary backup actions stay blocked. Use Recovery on the Problems tab, or use Refresh health in Settings to check again.");
    expect(status).not.toContain("Refresh Archive");
    expect(status).not.toContain("database Ordinary");
    await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
    await expect(dialog.locator('[data-cbm-section="archive-visibility"]')).toContainText("Use Recovery on the Problems tab, or Refresh health in Settings to check again.");
    await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
    await dialog.locator('button[data-cbm-action="run-recovery"]').click();
    await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Recovery completed the interrupted canonical Archive Index replacement", { timeout: 60_000 });
    const after = await problemsFacts(page);
    expect(after.text).not.toContain("SQLITE_NOTADB");
    expect(after.text).not.toContain("Error:");
    if (withReal) {
      expect(after.real).toBe(2);
      expect(after.menu).toBe("Problems (2)");
    } else {
      expect(after.menu).toBe("Problems");
      expect(after.text).toContain("No unresolved problems");
      expect(after.rows.join("\n")).toContain("Unresolved problems: 0");
    }
  });
}

test("T3/T4: while a run waits for its lease the Dashboard and Run tab say the backup has not started", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText("Waiting for the archive run lease");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Backup waiting to start \u00b7 Full Export");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).not.toContainText("in progress");
  await expect(dialog.locator("[data-cbm-hero-text]")).not.toContainText("in progress");
  await expect(dialog.locator("[data-cbm-hero-text]")).not.toContainText("Pause");
  for (const mode of ["full-export", "incremental-sync", "current-thread", "recovery"]) {
    await expect(dialog.locator("#cbm-mode-reason-" + mode)).toContainText("The backup has not started yet");
    await expect(dialog.locator("#cbm-mode-reason-" + mode)).not.toContainText("in progress");
  }
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  const runTab = dialog.locator('[data-cbm-tab-panel="run"]');
  await expect(runTab).toContainText("The backup has not started yet. It is waiting for the archive run lease");
  await expect(runTab).not.toContainText("No backup run is active");
  await refusePendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Another tab or window is already running", { timeout: 30_000 });
  await expectNoBusyLeak(page, dialog);
  await expect(runTab).toContainText("No backup run is active");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Waiting for the archive run lease");
});

test("T3/T4: during the Recovery prelude the Dashboard and Run tab describe local preparation", async ({ page }) => {
  test.setTimeout(240_000);
  const { dialog, setLease, recovery } = await bootPendingRecovery(page);
  await setLease("hold");
  await recovery.click();
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText("Recovery preparation is underway");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Recovery preparation \u00b7 local files only");
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).not.toContainText("Backup run in progress");
  await expect(dialog.locator("[data-cbm-hero-text]")).not.toContainText("in progress");
  await expect(dialog.locator("[data-cbm-hero-text]")).not.toContainText("Pause or Stop");
  await expect(dialog.locator("[data-cbm-hero-text]")).toContainText("Controls become available when the Recovery run begins.");
  await expect(dialog.locator("[data-cbm-hero-text]")).not.toContainText("cannot be stopped");
  for (const mode of ["full-export", "incremental-sync", "current-thread", "recovery"]) {
    const reason = dialog.locator("#cbm-mode-reason-" + mode);
    await expect(reason).toContainText("Recovery preparation is underway");
    await expect(reason).toContainText("Controls become available when the Recovery run begins.");
    await expect(reason).not.toContainText("cannot be stopped");
    await expect(reason).not.toContainText("A backup run is in progress");
    await expect(reason).not.toContainText("Use Pause or Stop");
    await expect(reason).not.toContainText("Stop");
    await expect(reason).not.toContainText("Pause");
    await expect(reason).not.toContainText("Skip");
  }
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  const runTab = dialog.locator('[data-cbm-tab-panel="run"]');
  await expect(runTab).toContainText("Recovery preparation is underway");
  await expect(runTab).not.toContainText("No backup run is active");
  await grantPendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Recovery completed the interrupted canonical Archive Index replacement", { timeout: 60_000 });
  // The preparation signal is cleared at settle.
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-hero-title]")).not.toHaveText("Recovery preparation is underway");
  await dialog.getByRole("tab", { name: "Run", exact: true }).click();
  await expect(runTab).not.toContainText("Recovery preparation is underway");
});
async function recordBarHeadings(page: Page): Promise<void> {
  await page.evaluate((hostId) => {
    const heading = document.getElementById(hostId)!.shadowRoot!.querySelector("[data-cbm-active-operation-heading]")!;
    const seen: string[] = [heading.textContent ?? ""];
    (window as unknown as { __cbmBarHeadings: string[] }).__cbmBarHeadings = seen;
    new MutationObserver(() => {
      const text = heading.textContent ?? "";
      if (seen[seen.length - 1] !== text) seen.push(text);
    }).observe(heading, { childList: true, characterData: true, subtree: true });
  }, CT_HOST);
}

test("T4: the bar title moves from waiting to start to a Full Export in progress once the lease is granted", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await recordBarHeadings(page);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-active-operation-heading]")).toHaveText("Backup waiting to start \u00b7 Full Export");
  await grantPendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 180_000 });
  const seen = await page.evaluate(() => (window as unknown as { __cbmBarHeadings: string[] }).__cbmBarHeadings);
  const waiting = seen.indexOf("Backup waiting to start \u00b7 Full Export");
  const running = seen.indexOf("Backup run in progress \u00b7 Full Export");
  expect(waiting, JSON.stringify(seen)).toBeGreaterThanOrEqual(0);
  expect(running, JSON.stringify(seen)).toBeGreaterThan(waiting);
});
// ---- P1 UI: problem-card feedback, Open Logs label, visible scan refusal, transient Problems note ----

test("P1 problem card: copy shows Copied or Could not copy, and the Open Logs label replaces Open Activity", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog } = await bootAttached(page, detailRequests, ["ct-other"]);
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 120_000 });
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const card = dialog.locator('[data-cbm-section="problems"] .problem').first();
  await expect(card).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Open Logs", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Open Activity", exact: true })).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.resolve() } });
  });
  await card.getByRole("button", { name: "Copy title", exact: true }).click();
  await expect(card.locator("[data-cbm-problem-feedback]")).toHaveText("Copied");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new Error("clipboard denied")) } });
  });
  await card.getByRole("button", { name: "Copy conversation ID", exact: true }).click();
  await expect(card.locator("[data-cbm-problem-feedback]")).toHaveText("Could not copy");
  await dialog.getByRole("button", { name: "Open Logs", exact: true }).click();
  await expect(dialog.locator('[data-cbm-tab-panel="activity"]')).toBeVisible();
});

test("P1 scan refusal: a scan requested while an archive operation runs shows the reason and makes no inventory or provider request", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  const track = trackBackendRequests(page);
  const statusBefore = (await dialog.locator("[data-cbm-workflow-status]").textContent()) ?? "";
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await expect(dialog.locator("[data-cbm-scan-state]").first()).toHaveText("Scan not started: another archive operation is already in progress. No ChatGPT request was made.");
  await settleFrames(page);
  expect((await dialog.locator("[data-cbm-workflow-status]").textContent()) ?? "").toBe(statusBefore);
  expect(track.inventory()).toBe(0);
  expect(track.all()).toBe(0);
  expect(detailRequests).toEqual([]);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
});

test("P1 refresh failure: real problem entries are kept, explained as temporarily unavailable, and restored after the refresh succeeds", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog } = await bootAttached(page, detailRequests, ["ct-other"]);
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 120_000 });
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const entries = dialog.locator('[data-cbm-section="problems"] .problem');
  const realCount = await entries.count();
  expect(realCount).toBeGreaterThan(0);
  const key = await mainIndexKey(page);
  const original = (await readMockFile(page, key))!;
  await writeMockFile(page, key, damaged(original));
  await writeMockFile(page, key + ".next", original);
  await refreshHealthFails(page, dialog);
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const note = dialog.locator("[data-cbm-problems-temporarily-unavailable]");
  await expect(note).toContainText("temporarily unavailable while the archive is revalidated");
  await expect(note).toContainText("They are not deleted");
  await dialog.locator('button[data-cbm-action="run-recovery"]').click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText("Recovery completed the interrupted canonical Archive Index replacement", { timeout: 60_000 });
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(note).toHaveCount(0);
  await expect(entries).toHaveCount(realCount);
});

// ---- P2: Archive & Verify reasons, Verify without an archive, and the active-scan Recovery copy ----

test("P2 Archive actions: while a run is active, Verify and derived copies are disabled with visible reasons", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const panel = dialog.locator('[data-cbm-tab-panel="archive"]');
  const verify = panel.locator('button[data-cbm-action="verify-archive"]');
  await expect(verify).toBeDisabled();
  await expect(verify).toHaveAttribute("aria-disabled", "true");
  await expect(verify).toHaveAttribute("aria-describedby", "cbm-verify-reason");
  await expect(panel.locator('[data-cbm-group-reason="verify"]')).toContainText("Verification is available when the active operation finishes.");
  for (const action of ["generate-derived", "regenerate-reader"]) {
    await expect(panel.locator('button[data-cbm-action="' + action + '"]')).toBeDisabled();
  }
  await expect(panel.locator('[data-cbm-group-reason="derived"]')).toContainText("Derived copies can be generated when the active operation finishes.");
  await expect(panel.locator('[data-cbm-group-reason="outputs"]')).toContainText("Refresh outputs can run when the active operation finishes.");
  await expect(panel.locator('[data-cbm-group-reason="outputs"]')).not.toContainText("Derived copies");
  // A press on the disabled Verify control writes nothing: the workflow status is not a refusal.
  const status = dialog.locator("[data-cbm-workflow-status]");
  const before = (await status.textContent()) ?? "";
  await page.evaluate((hostId) => {
    const button = document.getElementById(hostId)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-cbm-tab-panel="archive"] button[data-cbm-action="verify-archive"]')!;
    button.click();
  }, CT_HOST);
  await settleFrames(page);
  await expect(status).toHaveText(before);
  expect(detailRequests).toEqual([]);
  await setLease("pass");
  await grantPendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 120_000 });
  await expectScanCompletes(page, dialog);
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  await expect(verify).toBeEnabled();
  await expect(panel.locator('[data-cbm-group-reason="verify"]')).toBeHidden();
});

test("P2 Verify without an attached archive is disabled with a visible reason", async ({ page }) => {
  const detailRequests: string[] = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await ctRoutes(page, detailRequests, { hold: false });
  const dialog = await ctBoot(page, "https://chatgpt.com/c/ct-current");
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const verify = dialog.locator('[data-cbm-tab-panel="archive"] button[data-cbm-action="verify-archive"]');
  await expect(verify).toBeDisabled();
  await expect(dialog.locator('[data-cbm-group-reason="verify"]')).toContainText("Attach an archive before verification.");
  await expect(dialog.locator('[data-cbm-group-reason="outputs"]')).toContainText("Attach an archive before refreshing outputs.");
  await expect(dialog.locator('[data-cbm-group-reason="derived"]')).toContainText("Attach an archive before generating derived copies.");
  await expect(dialog.locator('[data-cbm-group-reason="outputs"]')).not.toContainText("derived copies");
  expect(detailRequests).toEqual([]);
});

test("P2 active scan: Problems says Recovery is available when the current operation finishes, not Use Recovery above", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog } = await bootAttached(page, detailRequests);
  const host = page.locator("#chatgpt-backup-manager-ui");
  const key = await mainIndexKey(page);
  const original = (await readMockFile(page, key))!;
  // A leftover Index .next with a healthy main index: Refresh health reports Recovery required and keeps the clean card.
  await writeMockFile(page, key + ".next", original);
  await dialog.locator('[data-cbm-tab="settings"]').click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(host).toHaveAttribute("data-cbm-recovery-prompt", "required");
  // Hold the signed-in conversation list so the scan stays active while Problems is inspected.
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/chatgpt\.com\/backend-api\/conversations(\?|$)/, async (route) => {
    await held;
    await route.fallback();
  });
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await expect(host).toHaveAttribute("data-cbm-active-operation", "scan");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  const detail = dialog.locator("[data-cbm-problems-empty]");
  await expect(detail).toContainText("Recovery is available when the current operation finishes.");
  await expect(detail).not.toContainText("use Recovery above");
  release();
  await expect(host).not.toHaveAttribute("data-cbm-active-operation", /.+/, { timeout: 60_000 });
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(detail).toContainText("use Recovery above");
});

// ---- Logs C2: toolbar feedback for Pause log, Copy log and Export NDJSON ----

type LogToolbarWindow = {
  __copied: string[];
  __exports: Array<{ download: string; href: string }>;
};

test("Logs C2: Pause log says whether the log view is paused, beside the control and through the single announcer", async ({ page }) => {
  test.setTimeout(120_000);
  const { dialog } = await bootAttached(page, []);
  await dialog.locator('[data-cbm-tab="activity"]').click();
  // Spec 18: an INFO row shows the stable event type and its human-readable
  // message at the default baseline verbosity. The message is not verbose-only.
  const opened = dialog.locator(".operational-activity-list .log-event", {
    hasText: "ui.manager-opened",
  });
  await expect(opened.first()).toContainText("Backup Manager opened.");
  const pause = dialog.locator('button[data-cbm-action="pause-log"]');
  const feedback = dialog.locator("[data-cbm-log-toolbar-status]");
  await expect(feedback).toBeHidden();
  await pause.click();
  await expect(feedback).toBeVisible();
  await expect(feedback).toHaveText("Log view paused. New events wait until you resume.");
  await expect(feedback).toHaveAttribute("aria-live", "off");
  await expect(pause).toHaveText("Resume log");
  await expect(pause).toHaveAttribute("aria-describedby", "cbm-log-toolbar-status");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveText("Log view paused. New events wait until you resume.");
  await pause.click();
  await expect(feedback).toHaveText("Log view resumed.");
  await expect(pause).toHaveText("Pause log");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveText("Log view resumed.");
});

test("Logs C2: Copy log reports success with the copied NDJSON payload", async ({ page }) => {
  test.setTimeout(120_000);
  const { dialog } = await bootAttached(page, []);
  await page.evaluate(() => {
    const w = window as unknown as LogToolbarWindow;
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: (text: string) => { w.__copied.push(text); return Promise.resolve(); } },
    });
  });
  await dialog.locator('[data-cbm-tab="activity"]').click();
  await dialog.locator('button[data-cbm-action="copy-activity-log"]').click();
  const feedback = dialog.locator("[data-cbm-log-toolbar-status]");
  await expect(feedback).toHaveText("Log copied to the clipboard.");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveText("Log copied to the clipboard.");
  const copied = await page.evaluate(() => (window as unknown as LogToolbarWindow).__copied);
  expect(copied).toHaveLength(1);
  expect(copied[0]!.length).toBeGreaterThan(0);
});

test("Logs C2: Copy log reports a rejected or unavailable clipboard instead of failing silently", async ({ page }) => {
  test.setTimeout(120_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const { dialog } = await bootAttached(page, []);
  await dialog.locator('[data-cbm-tab="activity"]').click();
  const copy = dialog.locator('button[data-cbm-action="copy-activity-log"]');
  const feedback = dialog.locator("[data-cbm-log-toolbar-status]");
  const failure = "Could not copy the log. Use Export NDJSON instead.";

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("clipboard denied")) },
    });
  });
  await copy.click();
  await expect(feedback).toHaveText(failure);
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveText(failure);

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => { throw new Error("synchronous clipboard failure"); } },
    });
  });
  await copy.click();
  await expect(feedback).toHaveText(failure);

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  });
  await copy.click();
  await expect(feedback).toHaveText("Clipboard is unavailable here. Use Export NDJSON instead.");
  expect(pageErrors).toEqual([]);
});

test("Logs C2: Export NDJSON reports the handed-off download and a blocked export", async ({ page }) => {
  test.setTimeout(120_000);
  const { dialog } = await bootAttached(page, []);
  await page.evaluate(() => {
    const w = window as unknown as LogToolbarWindow;
    w.__exports = [];
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      w.__exports.push({ download: this.download, href: this.href });
    };
  });
  await dialog.locator('[data-cbm-tab="activity"]').click();
  const exportButton = dialog.locator('button[data-cbm-action="export-activity-log"]');
  const feedback = dialog.locator("[data-cbm-log-toolbar-status]");

  await exportButton.click();
  const success = "Log export handed to the browser. Check your downloads for the NDJSON file.";
  await expect(feedback).toHaveText(success);
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveText(success);
  const exports = await page.evaluate(() => (window as unknown as LogToolbarWindow).__exports);
  expect(exports).toHaveLength(1);
  expect(exports[0]!.download).toMatch(/^chatgpt-backup-manager-activity-.*\.ndjson$/);

  await page.evaluate(() => {
    URL.createObjectURL = () => { throw new Error("blob creation blocked"); };
  });
  await exportButton.click();
  await expect(feedback).toHaveText("Could not export the log. Try Copy log instead.");
  await expect(dialog.locator("[data-cbm-status-announcer]")).toHaveText("Could not export the log. Try Copy log instead.");
  expect((await page.evaluate(() => (window as unknown as LogToolbarWindow).__exports))).toHaveLength(1);
});

// ---- P2R: regression coverage for the P2 disabled-reason UI ----

test("P2R (a) invalid main index with no valid replacement: Verify and derived copies are disabled with visible reasons, Refresh health stays available, and no archive is claimed healthy", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog } = await bootAttached(page, detailRequests);
  const key = await mainIndexKey(page);
  const original = (await readMockFile(page, key))!;
  await writeMockFile(page, key, damaged(original));
  await refreshHealthFails(page, dialog);
  const panel = dialog.locator('[data-cbm-tab-panel="archive"]');
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const verify = panel.locator('button[data-cbm-action="verify-archive"]');
  await expect(verify).toBeDisabled();
  await expect(panel.locator('[data-cbm-group-reason="verify"]')).toContainText("archive index");
  for (const action of ["generate-derived", "regenerate-reader"]) {
    await expect(panel.locator('button[data-cbm-action="' + action + '"]')).toBeDisabled();
  }
  await expect(panel.locator('[data-cbm-group-reason="derived"]')).toContainText("healthy archive index");
  await expect(panel.locator('button[data-cbm-action="refresh-outputs"]')).toBeDisabled();
  await expect(panel.locator('[data-cbm-group-reason="outputs"]')).toContainText("healthy archive index");
  // Each disabled derived or outputs action must point at a visible, non-empty reason, not a hidden or empty target.
  for (const [action, text] of [
    ["generate-derived", "healthy archive index"],
    ["regenerate-reader", "healthy archive index"],
    ["refresh-outputs", "healthy archive index"],
  ] as const) {
    const control = panel.locator('button[data-cbm-action="' + action + '"]');
    const describedBy = await control.getAttribute("aria-describedby");
    expect(describedBy, action + " names its reason").toBeTruthy();
    const reason = dialog.locator("#" + describedBy!);
    await expect(reason).toBeVisible();
    await expect(reason).toContainText(text);
    expect(((await reason.textContent()) ?? "").trim().length).toBeGreaterThan(0);
  }
  await expect(panel.locator('[data-cbm-group-reason="verify"]')).toBeVisible();
  const archiveText = (await panel.textContent()) ?? "";
  expect(archiveText).not.toMatch(/archive is (locally )?healthy/i);
  expect(archiveText).not.toMatch(/ready to back up/i);
  await dialog.getByRole("tab", { name: "Settings", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Refresh health" })).toBeEnabled();
  expect(detailRequests).toEqual([]);
});

test("P2R (b) active backup run: Verify is disabled with a reason, a click cannot start verification, and the control refreshes after the run settles", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog, setLease } = await bootAttached(page, detailRequests);
  await setLease("hold");
  await startFullExport(page, dialog);
  await expect(page.locator("#chatgpt-backup-manager-ui")).toHaveAttribute("data-cbm-active-operation", "run");
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  const panel = dialog.locator('[data-cbm-tab-panel="archive"]');
  const verify = panel.locator('button[data-cbm-action="verify-archive"]');
  const reason = panel.locator('[data-cbm-group-reason="verify"]');
  await expect(verify).toBeDisabled();
  await expect(reason).toBeVisible();
  await expect(reason).toContainText("Verification is available when the active operation finishes.");
  await expect(panel.locator("[data-cbm-archive-verification-body]")).toContainText("Not run in this session.");
  await page.evaluate((hostId) => {
    const button = document.getElementById(hostId)!.shadowRoot!.querySelector<HTMLButtonElement>('[data-cbm-tab-panel="archive"] button[data-cbm-action="verify-archive"]')!;
    button.click();
  }, CT_HOST);
  await settleFrames(page);
  await expect(panel.locator("[data-cbm-archive-verification-body]")).toContainText("Not run in this session.");
  await expect(dialog.locator("[data-cbm-workflow-status]")).not.toContainText("Archive verification");
  await setLease("pass");
  await grantPendingLease(page);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 120_000 });
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  await expect(verify).toBeEnabled();
  await expect(reason).toBeHidden();
  expect(detailRequests.length).toBeGreaterThan(0);
});

test("P2R (c) active scan with recovery required: Recovery is disabled and Problems says it becomes available when the current operation finishes, with no Use Recovery above pointer", async ({ page }) => {
  test.setTimeout(180_000);
  const detailRequests: string[] = [];
  const { dialog } = await bootAttached(page, detailRequests);
  const host = page.locator("#chatgpt-backup-manager-ui");
  const key = await mainIndexKey(page);
  const original = (await readMockFile(page, key))!;
  await writeMockFile(page, key + ".next", original);
  await dialog.locator('[data-cbm-tab="settings"]').click();
  await dialog.getByRole("button", { name: "Refresh health" }).click();
  await expect(host).toHaveAttribute("data-cbm-recovery-prompt", "required");
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/chatgpt\.com\/backend-api\/conversations(\?|$)/, async (route) => {
    await held;
    await route.fallback();
  });
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).first().click();
  await expect(host).toHaveAttribute("data-cbm-active-operation", "scan");
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(dialog.locator('button[data-cbm-action="run-recovery"]')).toBeDisabled();
  const copy = dialog.locator("[data-cbm-problems-empty]");
  await expect(copy).toContainText("Recovery is available when the current operation finishes.");
  await expect(dialog.locator('[data-cbm-section="problems"]')).not.toContainText("Use Recovery above");
  await expect(dialog.locator('[data-cbm-section="problems"]')).not.toContainText("use Recovery above");
  release();
  await expect(host).not.toHaveAttribute("data-cbm-active-operation", /.+/, { timeout: 60_000 });
  await dialog.getByRole("tab", { name: "Problems", exact: true }).click();
  await expect(copy).toContainText("use Recovery above");
});

// ---- P3: attention Results route to Problems, plain outcome copy, and Technical details ----

test("P3 attention Results: plain outcome, the failed conversation by title, a direct Open Problems route, and raw codes only under Technical details", async ({ page }) => {
  test.setTimeout(240_000);
  const detailRequests: string[] = [];
  const { dialog } = await bootAttached(page, detailRequests, ["ct-other"]);
  await startFullExport(page, dialog);
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(/full-export settled/, { timeout: 120_000 });
  const review = dialog.locator('[data-cbm-section="review"]');
  await expect(review.getByRole("heading", { name: "Backup completed with attention required" })).toBeVisible();
  await expect(review.locator("p.projection-note").first()).toContainText("some conversations need attention");
  await expect(review.locator("[data-cbm-results-attention]")).toHaveText("Needs attention first: Other selected fixture.");
  const openProblems = review.getByRole("button", { name: "Open Problems", exact: true });
  await expect(openProblems).toBeVisible();
  await openProblems.click();
  await expect(dialog.locator('[data-cbm-tab-panel="problems"]')).toBeVisible();
  // Raw completion and path text is kept, but only inside the Technical details disclosure.
  await dialog.getByRole("tab", { name: "Results", exact: true }).click();
  const technical = review.locator("details.disclosure");
  await expect(technical.locator("summary")).toHaveText("Technical details");
  await expect(review.locator("p.projection-note").first()).not.toContainText("durable report");
  await expect(review.locator("p.projection-note").first()).not.toContainText("T030");
  await technical.locator("summary").click();
  await expect(technical).toContainText("T030 headline partial");
  await expect(technical).toContainText("Execution report:");
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  await expect(dialog.locator("[data-cbm-hero-title]")).toHaveText("The last backup needs attention");
  await expect(dialog.locator("[data-cbm-hero-text]")).toContainText("Open Results");
  await expect(dialog.locator("[data-cbm-hero-text]")).not.toContainText("Next: scan");
});
