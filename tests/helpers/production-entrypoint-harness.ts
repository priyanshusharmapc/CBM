import { Buffer } from "node:buffer";

import type { Page } from "@playwright/test";

/*
 * Synthetic production-entrypoint harness, extracted verbatim from
 * tests/browser/production-entrypoint.spec.ts so a separate spec can drive
 * the built userscript with an in-memory archive and a mocked provider.
 * Synthetic data only: no real ChatGPT account or network is involved.
 */

export function hostHtml(): string {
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

export function officialExportFixture(): string {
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


export function crc32(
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

export function storedZip(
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

export function officialExportZipFixture():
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

export async function installMockArchiveFileSystem(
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
