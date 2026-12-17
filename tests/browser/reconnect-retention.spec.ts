import { expect, test, type Page } from "@playwright/test";

import { hostHtml } from "../helpers/production-entrypoint-harness.js";

const HOST = "#chatgpt-backup-manager-ui";

async function route(page: Page): Promise<void> {
  await page.route("https://chatgpt.com/**", async (routed) => {
    const url = new URL(routed.request().url());
    if (routed.request().resourceType() === "document") {
      await routed.fulfill({
        status: 200,
        contentType: "text/html",
        body: hostHtml(),
      });
      return;
    }
    await routed.fulfill({
      status: 404,
      contentType: "application/json",
      body: "{}",
    });
  });
}

async function openManager(
  page: Page,
  options: {
    readonly permission: "granted" | "prompt" | "denied";
    readonly requestResult?: "granted" | "prompt" | "denied";
    readonly withRecord?: boolean;
  },
): Promise<ReturnType<Page["getByRole"]>> {
  await route(page);
  await page.addInitScript(
    ({ permission, requestResult, withRecord }) => {
      const record = withRecord
        ? {
            schema: 1,
            handle: {
              kind: "directory",
              name: "Remembered Archive",
              queryPermission: async () => permission,
              requestPermission: async () =>
                requestResult ?? permission,
            },
            archiveUuid: "archive-uuid-1",
            folderName: "Remembered Archive",
            savedAt: "2026-12-14T00:00:00.000Z",
          }
        : null;
      Object.defineProperty(
        window,
        "__CBM_INDEXEDDB_HANDLE_CACHE__",
        {
          configurable: true,
          value: {
            record,
            readPrimary() {
              return Promise.resolve(this.record);
            },
            savePrimary(next: unknown) {
              this.record = next;
              return Promise.resolve(true);
            },
            clearPrimary() {
              this.record = null;
              return Promise.resolve(true);
            },
          },
        },
      );
    },
    options,
  );
  await page.goto("https://chatgpt.com/");
  await page.addScriptTag({
    path: "dist/chatgpt-backup-manager.user.js",
  });
  const launcher = page.getByRole("button", {
    name: "Open ChatGPT Backup Manager",
  });
  await launcher.click();
  return page.getByRole("dialog", {
    name: "ChatGPT Backup Manager",
  });
}

test("reconnect stays read-only until an explicit click and dismisses safely", async ({
  page,
}) => {
  const dialog = await openManager(page, {
    permission: "prompt",
    requestResult: "prompt",
    withRecord: true,
  });
  const host = page.locator(HOST);
  await expect(host).toHaveAttribute(
    "data-cbm-archive-reconnect",
    "prompt",
  );
  await expect(host).not.toHaveAttribute(
    "data-cbm-archive-attached",
    "true",
  );
  const reconnect = dialog
    .locator(
      'button[data-cbm-action="reconnect-archive"]',
    )
    .first();
  await expect(reconnect).toBeVisible();
  await reconnect.click();
  await expect(host).toHaveAttribute(
    "data-cbm-archive-reconnect",
    "prompt",
  );
  await expect(
    dialog.locator("[data-cbm-workflow-status]"),
  ).toContainText("was not allowed");
});

test("denied reconnect blocks access without opening and Forget clears only the browser record", async ({
  page,
}) => {
  const dialog = await openManager(page, {
    permission: "denied",
    withRecord: true,
  });
  const host = page.locator(HOST);
  await expect(host).toHaveAttribute(
    "data-cbm-archive-reconnect",
    "denied",
  );
  await expect(
    dialog.locator("[data-cbm-destination-state]"),
  ).toContainText("Access blocked");
  await dialog
    .getByRole("tab", { name: "Settings", exact: true })
    .click();
  const forget = dialog.locator(
    '[data-cbm-action="forget-archive-folder"]',
  );
  await expect(forget).toBeVisible();
  await forget.click();
  await expect(host).toHaveAttribute(
    "data-cbm-archive-reconnect",
    "none",
  );
  const remembered = await page.evaluate(
    () =>
      (
        window as unknown as {
          __CBM_INDEXEDDB_HANDLE_CACHE__?: {
            record: unknown;
          };
        }
      ).__CBM_INDEXEDDB_HANDLE_CACHE__?.record,
  );
  expect(remembered).toBeNull();
});

test("Run log retention exposes labels and persists the selected bound", async ({
  page,
}) => {
  const dialog = await openManager(page, {
    permission: "denied",
    withRecord: false,
  });
  await dialog
    .getByRole("tab", { name: "Settings", exact: true })
    .click();
  const row = dialog.locator(
    '[data-setting-id="logging.runLogRetention"]',
  );
  await expect(row).toBeVisible();
  await expect(
    row.locator("option", { hasText: "Keep all run logs" }),
  ).toHaveCount(1);
  await expect(
    row.locator("option", { hasText: "Keep newest 7" }),
  ).toHaveCount(1);
  await row.locator("select").selectOption("newest-30");
  await expect(
    page.locator(HOST),
  ).toHaveAttribute(
    "data-cbm-log-retention",
    "newest-30",
  );
  const stored = await page.evaluate(() => {
    const raw =
      localStorage.getItem(
        "chatgpt-backup-manager.settings",
      );
    return raw === null
      ? null
      : (
          JSON.parse(raw) as {
            overrides?: Record<string, unknown>;
          }
        ).overrides?.["logging.runLogRetention"];
  });
  expect(stored).toBe("newest-30");
});
