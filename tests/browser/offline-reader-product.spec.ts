import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import {
  hostHtml,
  installMockArchiveFileSystem,
} from "../helpers/production-entrypoint-harness.js";

/*
 * Spec 05 section 43.10 through the built product, in the synthetic
 * production-entrypoint harness: signed-out prepared-fallback path, in-memory
 * archive, no provider network.
 */

const FIXTURE =
  "tests/fixtures/official-export/wf4-official-export-fixture.json";
const HOST = "#chatgpt-backup-manager-ui";
const READER_INDEX = "Derived/Offline Reader/index.html";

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
    if (url.pathname === "/api/auth/session") {
      await routed.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "signed out (synthetic)" }),
      });
      return;
    }
    await routed.fulfill({
      status: url.pathname === "/backend-api/conversations" ? 503 : 404,
      contentType: "application/json",
      body: "{}",
    });
  });
}

async function openManager(page: Page) {
  await page.goto("https://chatgpt.com/");
  await installMockArchiveFileSystem(page);
  await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
  const launcher = page.getByRole("button", {
    name: "Open ChatGPT Backup Manager",
  });
  await launcher.click();
  await page.getByRole("menuitem", { name: "Open Backup Manager" }).click();
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
  await dialog
    .locator('button[data-cbm-action="attach-archive"]')
    .first()
    .click();
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText(
    "Attached",
  );
  return dialog;
}

async function importAndRun(
  page: Page,
  dialog: ReturnType<Page["getByRole"]>,
): Promise<void> {
  await dialog.getByRole("tab", { name: "Scan & Select" }).click();
  const selection = dialog.locator('[data-cbm-section="selection-import"]');
  await selection
    .getByText("Advanced source / recovery import", { exact: true })
    .click();
  await selection
    .getByLabel("Choose official ChatGPT export ZIP or conversations JSON")
    .setInputFiles({
      name: "conversations.json",
      mimeType: "application/json",
      buffer: readFileSync(FIXTURE),
    });
  await selection.getByRole("button", { name: "Assess selected export" }).click();
  await expect(selection.locator(".source-diagnostics strong")).toContainText(
    "candidates 3",
  );
  await selection.getByRole("button", { name: "Select all", exact: true }).click();
  const runSelected = dialog
    .locator('button[data-cbm-action="run-selected-sync"]')
    .first();
  await expect(runSelected).toBeEnabled();
  await runSelected.click();
  await page.locator("[data-cbm-preflight-confirm]").click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(
    "committed 3",
    { timeout: 90_000 },
  );
}

async function archiveFiles(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [
      ...(
        window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }
      ).__cbmMockFiles.keys(),
    ].sort(),
  );
}

/**
 * SHA-256 of every canonical archive file: everything outside Derived/,
 * _logs/ and the lease files under Archive System/locks/ (coordination
 * state that every governed write rewrites).
 */
async function canonicalDigest(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    const files = (
      window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }
    ).__cbmMockFiles;
    const result: Record<string, string> = {};
    for (const [path, bytes] of files) {
      if (
        path.startsWith("Derived/") ||
        path.startsWith("_logs/") ||
        path.startsWith("Archive System/locks/")
      ) {
        continue;
      }
      const hash = await crypto.subtle.digest(
        "SHA-256",
        bytes.slice().buffer as ArrayBuffer,
      );
      result[path] = Array.from(new Uint8Array(hash))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
    return result;
  });
}

test("a run that changes the archive builds the Offline Reader by default, and the Archive tab regenerates it", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await route(page);
  const dialog = await openManager(page);
  expect(await archiveFiles(page)).not.toContain(READER_INDEX);

  await importAndRun(page, dialog);

  // Default on: the reader appears without any further action.
  await expect(page.locator(HOST)).toHaveAttribute(
    "data-cbm-offline-reader",
    "verified",
    { timeout: 120_000 },
  );
  // Still the operator-visible run summary, not overwritten by the reader.
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(
    "committed 3",
  );
  const first = await archiveFiles(page);
  expect(first).toContain(READER_INDEX);
  const dataFiles = first.filter((path) =>
    /^Derived\/Offline Reader\/data\/c-[0-9a-f]+\.js$/u.test(path),
  );
  expect(dataFiles).toHaveLength(3);
  // Automatic generation is reader-only: no share copies are produced.
  expect(first.some((path) => path.startsWith("Derived/Redacted Share Copy"))).toBe(
    false,
  );

  // The product-built reader opens from local disk with no network.
  const exported = await page.evaluate(async () => {
    const files = (
      window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }
    ).__cbmMockFiles;
    const out: [string, string][] = [];
    for (const [path, bytes] of files) {
      if (
        path.startsWith("Derived/Offline Reader/") ||
        path.includes("/Attachments/")
      ) {
        let binary = "";
        for (const byte of bytes) {
          binary += String.fromCharCode(byte);
        }
        out.push([path, btoa(binary)]);
      }
    }
    return out;
  });
  const root = mkdtempSync(join(tmpdir(), "cbm-reader-product-"));
  try {
    for (const [path, base64] of exported) {
      const target = join(root, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, Buffer.from(base64, "base64"));
    }
    const context = await browser.newContext();
    const reader = await context.newPage();
    const outside: string[] = [];
    reader.on("request", (request) => {
      const url = request.url();
      if (!url.startsWith("file:") && !url.startsWith("data:")) {
        outside.push(url);
      }
    });
    await reader.goto(pathToFileURL(join(root, READER_INDEX)).href);
    await expect(reader.locator("#projects button")).toHaveCount(3);
    await expect(reader.locator("#view")).not.toBeEmpty();
    expect(outside).toEqual([]);
    await context.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  // The Archive-tab action regenerates it: delete one data file, press the
  // button, and exactly that file comes back. Canonical files are untouched.
  const canonicalBefore = await canonicalDigest(page);
  await page.evaluate((path) => {
    (
      window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }
    ).__cbmMockFiles.delete(path);
  }, dataFiles[0] ?? "");
  expect(await archiveFiles(page)).not.toContain(dataFiles[0]);
  await dialog.getByRole("tab", { name: "Archive & Verify" }).click();
  const regenerate = dialog.locator(
    'button[data-cbm-action="regenerate-reader"]',
  );
  await expect(regenerate).toHaveText("Regenerate Offline Reader");
  await expect(regenerate).toBeEnabled();
  await regenerate.click();
  await expect(dialog.locator("[data-cbm-workflow-status]")).toContainText(
    "Offline Reader regenerated and independently verified (3 conversation(s); 1 file(s) rewritten",
    { timeout: 120_000 },
  );
  expect(await archiveFiles(page)).toContain(dataFiles[0]);
  expect(await canonicalDigest(page)).toEqual(canonicalBefore);
});

test("with automatic generation off, Generate All verifies both outputs and Regenerate still works", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await route(page);
  const dialog = await openManager(page);

  await dialog.getByRole("tab", { name: "Settings" }).click();
  const toggle = dialog.getByLabel("Offline Reader", { exact: false }).first();
  await expect(toggle).toBeChecked();
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();

  await importAndRun(page, dialog);
  // Give an (incorrect) automatic generation time to start and finish.
  await page.waitForTimeout(3_000);
  await expect(page.locator(HOST)).not.toHaveAttribute(
    "data-cbm-offline-reader",
    /.+/u,
  );
  expect(
    (await archiveFiles(page)).some((path) =>
      path.startsWith("Derived/Offline Reader/"),
    ),
  ).toBe(false);

  await dialog.getByRole("tab", { name: "Archive & Verify" }).click();
  const host = page.locator(HOST);
  const status = dialog.locator("[data-cbm-workflow-status]");
  const canonicalBefore = await canonicalDigest(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));

  const generateAll = dialog.getByRole("button", {
    name: "Generate & verify derived outputs",
    exact: true,
  });
  await expect(generateAll).toBeEnabled();
  await generateAll.click();
  await expect(status).toContainText(
    "Optional derived outputs generated and independently verified",
    { timeout: 120_000 },
  );
  await expect(host).toHaveAttribute("data-cbm-derived-outputs", "verified");
  await expect(host).toHaveAttribute("data-cbm-derived-verification", /^(pass|warn)$/u);
  await expect(host).toHaveAttribute("data-cbm-offline-reader", "verified");
  const generated = await archiveFiles(page);
  expect(generated).toContain(READER_INDEX);
  expect(
    generated.filter((path) =>
      /^Derived\/Redacted Share Copy\/[^/]+\/Redacted Share Copy\.md$/u.test(path),
    ),
  ).toHaveLength(3);
  expect(await canonicalDigest(page)).toEqual(canonicalBefore);
  expect(requests).toEqual([]);

  // Delete the index so the separate Regenerate action must write it again.
  await page.evaluate((path) => {
    (
      window as unknown as { __cbmMockFiles: Map<string, Uint8Array> }
    ).__cbmMockFiles.delete(path);
  }, READER_INDEX);
  expect(await archiveFiles(page)).not.toContain(READER_INDEX);
  await dialog.locator('button[data-cbm-action="regenerate-reader"]').click();
  await expect(status).toContainText(
    "Offline Reader regenerated and independently verified",
    { timeout: 120_000 },
  );
  await expect(host).toHaveAttribute(
    "data-cbm-offline-reader",
    "verified",
    { timeout: 120_000 },
  );
  expect(await archiveFiles(page)).toContain(READER_INDEX);
});
