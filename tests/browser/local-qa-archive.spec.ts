import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { extractRawText } from "mammoth";
import { createQaArchiveServer, qaArchiveRoot } from "../../scripts/qa-archive-server.mjs";
import type { LocalQaXmlHttpRequest } from "../../src/filesystem/local-qa-archive.js";
import { wrappedUserscriptSource } from "../helpers/userscript-sandbox.js";

let bridge: Awaited<ReturnType<typeof createQaArchiveServer>>;
let archive = "";
let passed = false;
test.beforeAll(async () => { bridge = await createQaArchiveServer(); });
test.afterAll(async () => {
  await bridge.close();
  const scratch = path.join(qaArchiveRoot, "scratch");
  if (passed && archive.startsWith(scratch + path.sep)) {
    try { await rm(archive, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EBUSY") throw error;
      console.log(`Harness will clean the completed disposable archive after Chromium exits: ${archive}`);
    }
  }
});
test.afterEach(async ({ context }, testInfo) => {
  passed = testInfo.status === "passed";
  if (passed) await context.close();
});

test("fixed-root archive runs Full Export, repeated Sync, Current Thread and generates reading copies without a picker", async ({ page, context }, testInfo) => {
  test.setTimeout(1_080_000);
  const area = process.env.CBM_QA_E2E_ARCHIVE_AREA ?? "scratch/runs/browser-" + randomUUID();
  archive = path.join(qaArchiveRoot, area);
  await testInfo.attach("archive-location", { body: archive, contentType: "text/plain" });
  const conversation = {
    id: "qa-thread", conversation_id: "qa-thread", title: "QA reading copy",
    project_id: "qa-project",
    create_time: 1_700_000_000, update_time: 1_700_000_010, current_node: "assistant",
    mapping: {
      root: { id: "root", parent: null, message: null, children: ["user"] },
      user: { id: "user", parent: "root", children: ["assistant"], message: {
        id: "qa-user-message", author: { role: "user", metadata: {} }, create_time: 1_700_000_000,
        content: { content_type: "text", parts: ["Explain this code and table. Cafe, Unicode: \u03b1 \u4e2d\u6587."] },
      } },
      assistant: { id: "assistant", parent: "user", children: [], message: {
        id: "qa-assistant-message", author: { role: "assistant", metadata: {} }, create_time: 1_700_000_010,
        metadata: { model_slug: "gpt-5" },
        content: { content_type: "text", parts: [
          "## Example\n\n```typescript\nconst answer = 42;\nconsole.log(answer);\n```\n\n| Name | Value |\n| --- | --- |\n| answer | 42 |\n\n- First item\n- Second item\n\nAn equation: $x^2 + y^2 = z^2$.\n\n[Reference](https://example.com/reference)\n\nFinal output sentinel.",
        ] },
      } },
    },
  };
  let detailRequests = 0;
  let descriptorRequests = 0;
  let privilegedArchiveRequests = 0;
  const unexpected: string[] = [];
  const requestLog: string[] = [];
  await page.exposeFunction("__cbmQaArchiveRequest", async (data: string) => {
    privilegedArchiveRequests += 1;
    const response = await fetch(bridge.url, {
      method: "POST", credentials: "omit",
      headers: { "Content-Type": "application/json", "X-CBM-QA": "local-development" },
      body: data, signal: AbortSignal.timeout(30_000),
    });
    return { status: response.status, responseText: await response.text() };
  });
  await page.addInitScript(() => {
    const nativeWindow = window as unknown as Window & {
      __cbmQaArchiveRequest(data: string): Promise<{ status: number; responseText: string }>;
    };
    let transport = Promise.resolve();
    const request: LocalQaXmlHttpRequest = (options) => {
      if (options.url !== "http://127.0.0.1:8130/cbm-qa" || options.method !== "POST" || !options.anonymous) {
        throw new Error("synthetic privileged request escaped QA transport");
      }
      let aborted = false;
      // The page binding is not a real userscript socket. Overlapping calls,
      // such as the staged/previous index probes, stalled that binding and
      // surfaced as a generic transport failure after the archive commit.
      const queued = transport.then(async () => {
        if (aborted) return;
        try {
          const response = await nativeWindow.__cbmQaArchiveRequest(options.data);
          if (!aborted) options.onload(response);
        } catch {
          if (!aborted) options.onerror();
        }
      });
      transport = queued.then(() => undefined, () => undefined);
      return { abort() { aborted = true; options.onabort(); } };
    };
    Object.defineProperty(window, "GM_xmlhttpRequest", { configurable: true, value: request });
  });
  await context.grantPermissions(["local-network-access"], { origin: "https://chatgpt.com" });
  page.on("response", (response) => {
    const request = response.request();
    const url = new URL(response.url());
    if (url.hostname === "chatgpt.com" || url.hostname === "127.0.0.1") {
      requestLog.push(`${response.status()} ${request.method()} ${url.origin}${url.pathname}`);
    }
  });
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    if (url.hostname === "chatgpt.com" || url.hostname === "127.0.0.1") {
      requestLog.push(`FAILED ${request.method()} ${url.origin}${url.pathname} ${request.failure()?.errorText ?? "unknown"}`);
    }
  });
  page.on("pageerror", (error) => requestLog.push(`PAGE ERROR ${error.name}: ${error.message}`));
  await page.route((url) => url.origin !== "http://127.0.0.1:8130", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:8130") { await route.continue(); return; }
    const fulfill = (body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.origin !== "https://chatgpt.com") {
      unexpected.push(url.origin + url.pathname);
      await route.abort(); return;
    }
    if (route.request().resourceType() === "document") {
      await route.fulfill({ status: 200, contentType: "text/html", headers: { "Content-Security-Policy": "connect-src 'self'" }, body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Synthetic ChatGPT QA</title></head><body><aside><button data-testid="sidebar-profile-section">Account</button></aside><main><h1>Synthetic ChatGPT</h1></main></body></html>' });
    } else if (url.pathname === "/api/auth/session") await fulfill({ accessToken: "synthetic-not-a-real-token" });
    else if (url.pathname === "/backend-api/conversations") {
      const empty = url.searchParams.get("is_archived") === "true" || url.searchParams.get("is_starred") === "true";
      await fulfill({ total: empty ? 0 : 1, items: empty ? [] : [conversation] });
    } else if (url.pathname === "/backend-api/gizmos/snorlax/sidebar") await fulfill({ items: [
      { id: "qa-project", name: "QA Project", files: [
        { file_id: "qa-project-file", name: "project-note.txt", mime_type: "text/plain", size: 32 },
      ] },
    ], cursor: null });
    else if (url.pathname === "/backend-api/gizmos/qa-project/conversations") await fulfill({ items: [conversation], cursor: null });
    else if (url.pathname === "/backend-api/conversation/qa-thread") { detailRequests += 1; await fulfill(conversation); }
    else if (url.pathname.startsWith("/backend-api/files/download/qa-project-file") || url.pathname === "/backend-api/files/qa-project-file/download") {
      descriptorRequests += 1;
      await fulfill({
        status: "success",
        download_url: "https://chatgpt.com/backend-api/estuary/content?id=qa-project-file&gizmo_id=qa-project&sig=synthetic-" + descriptorRequests,
        metadata: null, file_name: null, creation_time: null,
        no_auth_user_upload: false, mime_type: null, file_size_bytes: null,
      });
    } else if (url.pathname === "/backend-api/estuary/content" && url.searchParams.get("id") === "qa-project-file") {
      await route.fulfill({ status: 200, contentType: "text/plain", body: "Synthetic Project Source bytes.\n" });
    } else { unexpected.push(url.pathname); await route.fulfill({ status: 404, body: "unexpected synthetic request" }); }
  });
  const url = "https://chatgpt.com/c/qa-thread?cbm-debug=diagnostics&cbm-archive=qa&cbm-qa-area=" + area;
  await page.goto(url);
  expect(await page.evaluate(async () => {
    const violation = new Promise<void>((resolve) => {
      document.addEventListener("securitypolicyviolation", () => resolve(), { once: true });
    });
    try { await fetch("http://127.0.0.1:8130/cbm-qa", { method: "POST" }); return "allowed"; }
    catch { await violation; return "blocked"; }
  })).toBe("blocked");
  await page.evaluate(() => {
    // A native dialog is a test failure, never a fallback for this provider.
    Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: () => { throw new Error("native picker must not be called"); } });
    // All provider requests in this disposable context are synthetic. Use the
    // supported settings seam to remove nondeterministic network pacing here.
    localStorage.setItem("chatgpt-backup-manager.settings", JSON.stringify({
      schemaVersion: 1,
      overrides: { "acquisition.requestSpacingMs": 0, "acquisition.jitterMaxMs": 0 },
    }));
  });
  await page.addScriptTag({ content: await wrappedUserscriptSource() });
  const host = page.locator("#chatgpt-backup-manager-ui");
  await expect(host).toHaveAttribute("data-cbm-build-id", /^3\.1\.0\+src\.[a-f0-9]{12}$/);
  await expect(host).toHaveAttribute("data-cbm-archive-provider", "local-qa");
  async function openManager() {
    await page.getByRole("button", { name: "Open ChatGPT Backup Manager" }).click();
  }
  await openManager();
  const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager", exact: true });
  await expect(host).toHaveAttribute("data-cbm-archive-attached", "true", { timeout: 30_000 });
  expect(privilegedArchiveRequests).toBeGreaterThan(0);
  const buildId = await host.getAttribute("data-cbm-build-id");
  await expect(dialog.locator("[data-cbm-build-marker]")).toHaveText(`Build ${buildId}`);
  await expect(dialog.locator("[data-cbm-destination-state]")).toContainText("Local QA archive connected");
  await dialog.getByRole("button", { name: "Scan ChatGPT", exact: true }).click();
  await expect(dialog.locator('[data-cbm-section="selection-import"]')).toContainText("1/1 conversations visible", { timeout: 30_000 });
  await dialog.locator('input[data-conversation-id="qa-thread"]').check();
  const projectSources = dialog.locator('input[data-source-id]');
  await expect(projectSources).toHaveCount(1);
  await projectSources.first().check();
  await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
  const status = dialog.locator("[data-cbm-workflow-status]");
  for (const label of ["Full Export", "Incremental Sync", "Incremental Sync", "Current Thread"] as const) {
    const started = Date.now();
    await dialog.getByRole("tab", { name: "Dashboard", exact: true }).click();
    const workflow = dialog.getByRole("button", { name: label });
    try {
      // Automatic Offline Reader regeneration and independent verification
      // over the serialized QA HTTP bridge can exceed 15s after a run.
      await expect(workflow).toBeEnabled({ timeout: 120_000 });
      await workflow.click();
      await page.locator("[data-cbm-preflight-confirm]").click();
      await expect(host).toHaveAttribute("data-cbm-workflow-busy", "true");
      const mode = label === "Full Export" ? "full-export" : label === "Incremental Sync" ? "incremental-sync" : "current-thread";
      await expect(host).toHaveAttribute("data-cbm-workflow-busy", "false", { timeout: 240_000 });
      await expect(status).toContainText(mode + " settled:");
      await expect(status).toContainText("failed 0");
      await expect(status).toContainText("unavailable 0");
      await expect(dialog.locator('[data-state-key="sources"]')).toContainText(
        label === "Current Thread" ? /selected 0.*complete 0/ : /selected 1.*complete 1/,
      );
      await expect(dialog.locator('[data-state-key="sources"]')).toContainText("partial 0");
      console.log(`${label} settled in ${Math.round((Date.now() - started) / 1000)}s: ${await status.textContent()}`);
    } catch (error) {
      await testInfo.attach("synthetic-run-debug", {
        body: JSON.stringify({ label, status: await status.textContent(), runPanel: await dialog.locator('[data-cbm-tab-panel="run"]').textContent(), requestLog, unexpected }, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
  }
  const rawFiles = (await readdir(archive, { recursive: true })).filter((file) =>
    /Raw Conversation\.json$/.test(file) && !/[\\/]Revisions[\\/]/.test(file));
  expect(rawFiles).toHaveLength(1);
  const conversationDirectory = path.dirname(path.join(archive, rawFiles[0]!));
  const markdown = await readFile(path.join(conversationDirectory, "Conversation.md"), "utf8");
  const fidelity = await readFile(path.join(conversationDirectory, "Conversation - Full Fidelity.md"), "utf8");
  expect(markdown).toContain("Final output sentinel.");
  expect(markdown).toContain("const answer = 42;");
  expect(markdown).toContain("| Name | Value |");
  expect(markdown).not.toContain("qa-user-message");
  expect(markdown).not.toContain("Prompt Index");
  expect(fidelity).toContain("qa-user-message");
  expect(fidelity).toContain("Prompt Index");
  const raw = JSON.parse(await readFile(path.join(conversationDirectory, "Raw Conversation.json"), "utf8"));
  expect(JSON.stringify(raw)).toContain("qa-assistant-message");
  // Output Set v2 (spec 05 43.1): Conversation - Full Fidelity.docx is retired and never produced.
  expect((await readdir(conversationDirectory)).filter((file) => /Full Fidelity.docx$/u.test(file))).toEqual([]);
  {
    const bytes = await readFile(path.join(conversationDirectory, "Conversation.docx"));
    const zip = await JSZip.loadAsync(bytes);
    const document = await zip.file("word/document.xml")!.async("string");
    const text = (await extractRawText({ buffer: bytes })).value;
    expect(text).toContain("Final output sentinel.");
    expect(document).toContain("<w:tbl>");
    expect(text).toContain("const answer = 42;");
    expect(text).not.toContain("qa-user-message");
    expect(text).not.toContain("Prompt Index");
  }
  await dialog.getByRole("tab", { name: "Archive & Verify", exact: true }).click();
  await dialog.locator('[data-cbm-action="generate-derived"]').click();
  await expect(status).toContainText("Optional derived outputs generated and independently verified", { timeout: 60_000 });
  await expect(host).toHaveAttribute("data-cbm-derived-outputs", "verified");
  const files = await readdir(archive, { recursive: true });
  expect(files.some((file) => file.endsWith("index.html") && file.includes("Reader"))).toBe(true);
  expect(files.filter((file) => /Raw Conversation\.json$/.test(file) && !/[\\/]Revisions[\\/]/.test(file))).toHaveLength(1);
  expect(files.some((file) => file.includes("project-note.txt"))).toBe(true);
  expect(files.filter((file) => file.endsWith("project-note.txt"))).toHaveLength(1);
  const projectSourcePath = files.find((file) => file.includes("project-note.txt"))!;
  expect(await readFile(path.join(archive, projectSourcePath), "utf8")).toBe("Synthetic Project Source bytes.\n");
  // Activity segment flushes can still be renaming a bridge temp after the
  // workflow status has settled. Replacement residue must not remain.
  await expect.poll(async () =>
    (await readdir(archive, { recursive: true })).filter((file) => /(?:\.next|\.prev|\.tmp)$/.test(file)),
    { timeout: 20_000 },
  ).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("fixed-root-archive.png"), fullPage: true });
  // The fixed QA archive reconnects, but no acquisition resumes automatically.
  const beforeReload = detailRequests;
  await page.reload();
  await page.addScriptTag({ content: await wrappedUserscriptSource() });
  await openManager();
  await expect(host).toHaveAttribute("data-cbm-archive-attached", "true", { timeout: 30_000 });
  expect(detailRequests).toBe(beforeReload);
  expect(unexpected).toEqual([]);
});
