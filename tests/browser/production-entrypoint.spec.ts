import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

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
              content_type: "text",
              parts: ["Hello"],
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

async function installMockArchiveFileSystem(
  page: Parameters<typeof test>[0] extends never
    ? never
    : any,
): Promise<void> {
  await page.evaluate(() => {
    const files =
      new Map<string, Uint8Array>();
    const directories =
      new Set<string>([""]);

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
        value: async () =>
          root,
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
      }
    ).__cbmMockFiles =
      files;
  });
}

test("built userscript executes all four canonical local/manual workflow modes without provider network access", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 1440,
    height: 900,
  });
  await page.route(
    "https://chatgpt.com/**",
    async (route) => {
      await route.fulfill({
        status: 200,
        contentType:
          "text/html",
        body: hostHtml(),
      });
    },
  );
  await page.goto(
    "https://chatgpt.com/c/entrypoint-conv",
  );
  await installMockArchiveFileSystem(
    page,
  );

  const unexpectedNetwork:
    string[] = [];
  page.on(
    "request",
    (request) => {
      const url =
        request.url();
      if (
        url.startsWith(
          "http://",
        ) ||
        url.startsWith(
          "https://",
        )
      ) {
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
          "Open ChatGPT Backup Manager",
      },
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
      "false",
    );
  }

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
  await selection
    .getByLabel(
      "Pasted conversations JSON",
    )
    .fill(
      officialExportFixture(),
    );
  await selection
    .getByRole(
      "button",
      {
        name:
          "Assess pasted conversations JSON",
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
    page.locator(
      "#chatgpt-backup-manager-ui",
    ),
  ).toHaveAttribute(
    "data-cbm-prepared-source",
    "true",
  );

  const status =
    dialog.locator(
      "[data-cbm-workflow-status]",
    );

  await dialog
    .getByRole(
      "button",
      {
        name: "Full Export",
      },
    )
    .click();
  await expect(status)
    .toContainText(
      "full-export settled: committed 1",
      { timeout: 30_000 },
    );
  await expect(
    operational,
  ).toHaveAttribute(
    "data-cbm-runtime-status",
    "complete",
  );

  await dialog
    .getByRole(
      "button",
      {
        name:
          "Incremental Sync",
      },
    )
    .click();
  await expect(status)
    .toContainText(
      "incremental-sync settled: committed 0, unchanged 1",
      { timeout: 30_000 },
    );

  await dialog
    .getByRole(
      "button",
      {
        name:
          "Current Thread",
      },
    )
    .click();
  await expect(status)
    .toContainText(
      "current-thread settled: committed 0, unchanged 1",
      { timeout: 30_000 },
    );

  await dialog
    .getByRole(
      "button",
      {
        name: "Recovery",
      },
    )
    .click();
  await expect(status)
    .toContainText(
      "recovery settled: committed 0, unchanged 1",
      { timeout: 30_000 },
    );

  const archive =
    dialog.locator(
      '[data-cbm-section="archive-visibility"]',
    );
  await expect(archive)
    .toHaveAttribute(
      "data-cbm-archive-status",
      "selected-valid",
    );
  await expect(archive)
    .toContainText(
      "Indexed conversations",
    );
  await expect(archive)
    .toContainText("1");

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
      "General/Production entrypoint import/Conversation - Full Fidelity.docx",
      "General/Production entrypoint import/_verification.json",
    ]),
  );

  const host =
    page.locator(
      "#chatgpt-backup-manager-ui",
    );
  await expect(host)
    .toHaveAttribute(
      "data-cbm-live-acquisition",
      "IMPLEMENTATION_BLOCKED",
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
          "IMPLEMENTATION_BLOCKED",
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
            "unchanged-1",
        },
        canonicalArchiveEvidence: {
          index:
            "Index/Archive Index.sqlite",
          raw:
            "General/Production entrypoint import/Raw Conversation.json",
          verification:
            "General/Production entrypoint import/_verification.json",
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
