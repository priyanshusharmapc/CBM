import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { expect, test } from "@playwright/test";

import {
  buildArchiveSystemArtifacts,
  REQUIRED_ARCHIVE_SYSTEM_PATHS,
} from "../../src/interop/archive-system/index.js";
import { OUTPUT_FORMAT_VERSION } from "../../src/domain/output-format-version.js";
import {
  execute,
  initializeArchiveIndex,
  queryRows,
} from "../../src/index/archive-index.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  normalizeProviderConversationRecord,
} from "../../src/ingest/official-export.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import { FULL_FIDELITY_DOCX_FILENAME } from "../../src/render/structural-docx.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { createQaArchiveServer, qaArchiveRoot } from "../../scripts/qa-archive-server.mjs";
import type { LocalQaXmlHttpRequest } from "../../src/filesystem/local-qa-archive.js";
import { wrappedUserscriptSource } from "../helpers/userscript-sandbox.js";
import { TILE_TOKEN, TILE_URL } from "../fixtures/inline-citations.js";

const OLD_ID = "conv-refresh-old";
const CURRENT_ID = "conv-refresh-current";
const OLD_ROOT = "General/Older format";
const CURRENT_ROOT = "General/Current format";
const OLD_MARKDOWN = "STALE LEGACY MARKDOWN\n";
const SENTINEL = "CURRENT SENTINEL DO NOT REWRITE\n";

function record(id: string, answer: string) {
  return {
    id,
    conversation_id: id,
    title: id,
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: "assistant",
    mapping: {
      root: { id: "root", parent: null, message: null, children: ["user"] },
      user: {
        id: "user",
        parent: "root",
        children: ["assistant"],
        message: {
          id: id + "-user",
          author: { role: "user" },
          create_time: 1_700_000_001,
          content: { content_type: "text", parts: ["Prompt for " + id] },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: id + "-assistant",
          author: { role: "assistant" },
          create_time: 1_700_000_002,
          content: { content_type: "text", parts: [id === OLD_ID ? answer + TILE_TOKEN : answer] },
          ...(id === OLD_ID ? { metadata: { content_references: [{
            type: "grouped_webpages", matched_text: TILE_TOKEN, items: [{ title: "Tile inventory", url: TILE_URL }],
          }] } } : {}),
        },
      },
    },
  };
}

async function seedArchive(directory: string): Promise<void> {
  const sqlite = (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
  const database = openTransientSqliteDatabase(sqlite);
  initializeArchiveIndex(database, {
    archiveUuid: "archive-refresh-browser",
    now: "2026-12-01T12:00:00.000Z",
  });
  const specs = [
    {
      id: OLD_ID,
      root: OLD_ROOT,
      answer: "Older answer.",
      formatVersion: 1,
      stale: true,
      legacy: true,
    },
    {
      id: CURRENT_ID,
      root: CURRENT_ROOT,
      answer: "Current answer.",
      formatVersion: OUTPUT_FORMAT_VERSION,
      stale: false,
      legacy: false,
    },
  ] as const;
  for (const spec of specs) {
    const candidate = normalizeProviderConversationRecord(record(spec.id, spec.answer), {
      sourcePath: spec.root + "/Raw Conversation.json",
      sourceRef: spec.id,
      sourceFormat: "accepted-raw",
      producerType: "fixture",
      producerId: "refresh-outputs-browser",
    });
    const rawBytes = new TextEncoder().encode(candidate.rawJson);
    expect(sha256Bytes(rawBytes)).toBe(candidate.rawSha256);
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "original-bytes", bytes: rawBytes },
      normalized: candidate.normalized,
    });
    const raw = baseline.artifacts.find((item) => item.role === "raw");
    const normalized = baseline.artifacts.find((item) => item.role === "normalized");
    if (raw === undefined || normalized === undefined) {
      throw new Error("baseline incomplete");
    }
    execute(
      database,
      `INSERT INTO conversations(
         conversation_id, project_id, display_title, canonical_relpath,
         source_scope, current_revision, current_raw_sha256,
         current_normalized_sha256, completeness_state, status,
         first_archived_at, last_checked_at, last_accepted_at,
         sync_check_count, increment_count, repair_count,
         rejected_candidate_count, output_format_version
       ) VALUES(
         ?1, NULL, ?2, ?3, 'general', 1, ?4, ?5, 'COMPLETE', 'ACCEPTED',
         ?6, ?6, ?6, 1, 0, 0, 0, ?7
       )`,
      [
        spec.id,
        spec.id,
        spec.root + "/",
        raw.sha256,
        normalized.sha256,
        "2026-12-01T12:00:00.000Z",
        spec.formatVersion,
      ],
    );
    execute(
      database,
      `INSERT INTO conversation_revisions(
         conversation_id, revision_no, accepted_at, source_observed_at,
         raw_relpath, raw_sha256, source_fingerprint, source_class,
         completeness_state, message_count, exchange_count, asset_count,
         previous_raw_sha256, acceptance_class, acceptance_reason,
         run_id, is_current, output_format_version
       ) VALUES(
         ?1, 1, ?2, ?2, ?3, ?4, ?5, 'structured-complete',
         'COMPLETE', 2, 1, 0, NULL, 'initial', 'fixture', NULL, 1, ?6
       )`,
      [
        spec.id,
        "2026-12-01T12:00:00.000Z",
        spec.root + "/Raw Conversation.json",
        raw.sha256,
        candidate.sourceFingerprint,
        spec.formatVersion,
      ],
    );
    for (const [kind, role] of [
      ["normalized", "normalized"],
      ["standard-markdown", "standard-markdown"],
      ["standard-docx", "standard-docx"],
      ["full-fidelity-markdown", "full-fidelity-markdown"],
    ] as const) {
      const found = baseline.artifacts.find((artifact) => artifact.role === role);
      if (found === undefined) {
        throw new Error("missing " + role);
      }
      // The older conversation keeps a stand-in older-format Markdown and the
      // current one a sentinel; both are consistent with their index rows, as
      // a healthy 3.0.0 archive would be.
      const item =
        role === "standard-markdown"
          ? (() => {
              const bytes = new TextEncoder().encode(
                spec.stale ? OLD_MARKDOWN : SENTINEL,
              );
              return {
                relativePath: found.relativePath,
                bytes,
                sha256: sha256Bytes(bytes),
              };
            })()
          : found;
      execute(
        database,
        `INSERT INTO conversation_outputs(
           conversation_id, revision_no, output_kind, relpath, sha256,
           byte_size, verifier_state, verified_at
         ) VALUES(?1, 1, ?2, ?3, ?4, ?5, 'PASS', ?6)`,
        [
          spec.id,
          kind,
          item.relativePath,
          item.sha256,
          item.bytes.byteLength,
          "2026-12-01T12:00:00.000Z",
        ],
      );
    }
    for (const artifact of baseline.artifacts) {
      const folder = path.join(directory, ...spec.root.split("/"));
      const target = path.join(folder, artifact.relativePath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(
        target,
        artifact.role === "standard-markdown"
          ? new TextEncoder().encode(spec.stale ? OLD_MARKDOWN : SENTINEL)
          : artifact.bytes,
      );
    }
    await writeFile(
      path.join(directory, ...spec.root.split("/"), "_verification.json"),
      JSON.stringify({ state: "older-format verification fixture" }) + "\n",
    );
    if (spec.legacy) {
      await writeFile(
        path.join(directory, ...spec.root.split("/"), FULL_FIDELITY_DOCX_FILENAME),
        "legacy full fidelity docx",
      );
    }
  }
  const indexBytes = exportSqliteDatabase(sqlite, database);
  database.close();
  const indexPath = path.join(directory, "Index", "Archive Index.sqlite");
  await mkdir(path.dirname(indexPath), { recursive: true });
  await writeFile(indexPath, indexBytes);
  for (const artifact of buildArchiveSystemArtifacts()) {
    if (!(REQUIRED_ARCHIVE_SYSTEM_PATHS as readonly string[]).includes(artifact.path)) {
      continue;
    }
    const target = path.join(directory, ...artifact.path.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, artifact.content);
  }
}

test("Refresh outputs upgrades an older archive locally without provider requests or new revisions", async ({ page, context }) => {
  test.setTimeout(360_000);
  const area = "scratch/runs/refresh" + randomUUID().replaceAll("-", "").slice(0, 12);
  const directory = path.join(qaArchiveRoot, ...area.split("/"));
  await mkdir(directory, { recursive: true });
  await seedArchive(directory);
  const bridge = await createQaArchiveServer();
  let providerRequests = 0;
  let citationRequests = 0;
  try {
    await page.route("https://source.invalid/**", async (route) => {
      citationRequests += 1;
      await route.abort();
    });
    await page.route("https://chatgpt.com/**", async (route) => {
      const url = new URL(route.request().url());
      if (route.request().resourceType() === "document") {
        await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: "<!doctype html><html><body><h1>Synthetic</h1></body></html>",
        });
        return;
      }
      if (url.pathname.startsWith("/backend-api/") || url.pathname.startsWith("/api/")) {
        providerRequests += 1;
      }
      await route.fulfill({
        status: 404,
        contentType: "application/json",
        body: "{}",
      });
    });
    await page.exposeFunction("__cbmQaArchiveRequest", async (data: string) => {
      const response = await fetch(bridge.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CBM-QA": "local-development" },
        body: data,
      });
      return { status: response.status, responseText: await response.text() };
    });
    await page.addInitScript(() => {
      const nativeWindow = window as unknown as Window & {
        __cbmQaArchiveRequest(data: string): Promise<{ status: number; responseText: string }>;
      };
      let transport = Promise.resolve();
      const request: LocalQaXmlHttpRequest = (options) => {
        let aborted = false;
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
    await page.goto(
      "https://chatgpt.com/?cbm-archive=qa&cbm-qa-area=" + encodeURIComponent(area),
    );
    await page.addScriptTag({ content: await wrappedUserscriptSource() });
    await page.getByRole("button", { name: "Open ChatGPT Backup Manager" }).click();
    await page.getByRole("menuitem", { name: "Open Backup Manager" }).click();
    const host = page.locator("#chatgpt-backup-manager-ui");
    await expect(host).toHaveAttribute("data-cbm-archive-attached", "true", { timeout: 30_000 });
    const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
    await dialog.getByRole("tab", { name: "Archive & Verify" }).click();
    const refresh = dialog.locator('button[data-cbm-action="refresh-outputs"]');
    await expect(refresh).toHaveText("Refresh outputs");
    await expect(refresh).toBeEnabled();
    const before = providerRequests;
    // R3: observe the busy attribute, the active-operation bar and its
    // Pause/Skip/Stop controls from before the click until the refresh evidence
    // is verified. Refresh outputs is local-only and must never look like an
    // active backup operation.
    await page.evaluate(() => {
      const hostElement = document.getElementById("chatgpt-backup-manager-ui")!;
      const root = hostElement.shadowRoot!;
      const log = { busyValues: [] as (string | null)[], samples: 0, violations: [] as string[] };
      const sample = (): void => {
        log.samples += 1;
        const busy = hostElement.dataset.cbmWorkflowBusy ?? null;
        log.busyValues.push(busy);
        if (busy === "true") log.violations.push("busy=true");
        const bar = root.querySelector<HTMLElement>("[data-cbm-active-operation-bar]");
        if (bar === null || getComputedStyle(bar).display !== "none") log.violations.push("bar visible");
        for (const action of ["pause-acquisition", "skip-current", "stop-run"]) {
          const control = root.querySelector<HTMLButtonElement>(`button[data-cbm-action="${action}"]`);
          if (control === null || !control.disabled) log.violations.push(action + " enabled");
        }
      };
      sample();
      // Narrow observers only: the busy attribute on the host, and the bar and
      // its three controls themselves (a subtree observer slows local work).
      new MutationObserver(sample).observe(hostElement, {
        attributes: true,
        attributeFilter: ["data-cbm-workflow-busy"],
      });
      for (const node of root.querySelectorAll<HTMLElement>(
        "[data-cbm-active-operation-bar], [data-cbm-active-operation-bar] button[data-cbm-action]",
      )) {
        new MutationObserver(sample).observe(node, {
          attributes: true,
          attributeFilter: ["disabled", "hidden", "aria-disabled", "class", "style"],
        });
      }
      (window as unknown as { __cbmR3: { sample: () => void; log: typeof log } }).__cbmR3 = { sample, log };
    });
    await refresh.click();
    await expect(host).toHaveAttribute("data-cbm-output-refresh", "verified", { timeout: 120_000 });
    // The Offline Reader is regenerated after the refresh, and the action is idle again.
    await expect(host).toHaveAttribute("data-cbm-offline-reader", "verified", { timeout: 240_000 });
    await expect(refresh).toBeEnabled({ timeout: 120_000 });
    expect(providerRequests).toBe(before);

    // Run log and forensic history (E acceptance 5): the operation left a
    // finalized forensic run with started and completed events for the same
    // operationId. Content-free: only event types, ids, and status are read.
    const logRoot = path.join(directory, "_logs");
    const runDirs = (await readdir(logRoot)).filter((name) =>
      name.startsWith("refresh-outputs-"),
    );
    expect(runDirs).toHaveLength(1);
    const operationId = runDirs[0]!;
    const runDir = path.join(logRoot, operationId);
    const manifest = JSON.parse(
      await readFile(path.join(runDir, "run-manifest.json"), "utf8"),
    ) as {
      runId: string;
      state: string;
      attempts: { reason: string }[];
      durableEventCount: number;
      loss: { total: number };
    };
    expect(manifest.runId).toBe(operationId);
    expect(manifest.state).toBe("FINALIZED");
    expect(manifest.attempts.map((attempt) => attempt.reason)).toEqual(["refresh-outputs"]);
    expect(manifest.durableEventCount).toBeGreaterThan(0);
    expect(manifest.loss.total).toBe(0);
    const summary = await readFile(path.join(runDir, "Run Summary.md"), "utf8");
    expect(summary).toContain("Run status: SUCCEEDED");
    const eventFiles = (await readdir(runDir)).filter((name) =>
      /^events-\d+\.ndjson$/u.test(name),
    );
    expect(eventFiles.length).toBeGreaterThan(0);
    const events: { eventType?: string; data?: { operationId?: string } }[] = [];
    for (const name of eventFiles) {
      const text = await readFile(path.join(runDir, name), "utf8");
      for (const line of text.split("\n")) {
        if (line.trim().length > 0) {
          events.push(JSON.parse(line) as (typeof events)[number]);
        }
      }
    }
    const forOperation = (type: string) =>
      events.filter(
        (event) =>
          event.eventType === type && event.data?.operationId === operationId,
      );
    expect(forOperation("outputs.refresh-started")).toHaveLength(1);
    expect(forOperation("outputs.refresh-completed")).toHaveLength(1);
    expect(forOperation("outputs.refresh-failed")).toHaveLength(0);
    expect(providerRequests).toBe(before);
    // R3: after the refresh settled, take one more sample and assert nothing
    // ever looked like an active operation while the refresh ran.
    const r3 = await page.evaluate(() => {
      const state = (window as unknown as { __cbmR3: { sample: () => void; log: { busyValues: (string | null)[]; samples: number; violations: string[] } } }).__cbmR3;
      state.sample();
      return state.log;
    });
    expect(r3.samples).toBeGreaterThanOrEqual(2);
    expect(r3.busyValues).not.toContain("true");
    expect(r3.violations).toEqual([]);
    await expect(host).not.toHaveAttribute("data-cbm-workflow-busy", "true");
    await expect(dialog.locator("[data-cbm-active-operation-bar]")).toBeHidden();

    const oldMarkdown = await readFile(path.join(directory, ...OLD_ROOT.split("/"), "Conversation.md"), "utf8");
    const currentMarkdown = await readFile(path.join(directory, ...CURRENT_ROOT.split("/"), "Conversation.md"), "utf8");
    expect(oldMarkdown).not.toBe("STALE LEGACY MARKDOWN\n");
    expect(oldMarkdown).toContain("Older answer.[\\[1\\]](" + TILE_URL + ")");
    expect(oldMarkdown).toContain("*Sources*\n\n1. [Tile inventory](" + TILE_URL + ")");
    expect(citationRequests).toBe(0);
    expect(currentMarkdown).toBe(SENTINEL);
    await expect(readFile(path.join(directory, ...OLD_ROOT.split("/"), FULL_FIDELITY_DOCX_FILENAME))).rejects.toThrow();
    for (const name of [
      "Raw Conversation.json",
      "Normalized Conversation.json",
      "Conversation.md",
      "Conversation.docx",
      "Conversation - Full Fidelity.md",
    ]) {
      const bytes = await readFile(path.join(directory, ...OLD_ROOT.split("/"), name));
      expect(bytes.byteLength).toBeGreaterThan(0);
    }
    const record = JSON.parse(
      await readFile(path.join(directory, ...OLD_ROOT.split("/"), "_record.json"), "utf8"),
    ) as { outputFormatVersion: number };
    expect(record.outputFormatVersion).toBe(OUTPUT_FORMAT_VERSION);
    const index = await readFile(path.join(directory, "Index", "Archive Index.sqlite"));
    const opened = openTransientSqliteDatabase(
      (await sqlite3InitModule()) as unknown as SqliteRuntimePort,
      new Uint8Array(index),
    );
    try {
      const rows = queryRows<{
        readonly conversation_id: string;
        readonly revisions: number | bigint;
        readonly output_format_version: number | bigint | null;
      }>(
        opened,
        `SELECT c.conversation_id, c.output_format_version,
                (SELECT COUNT(*) FROM conversation_revisions AS r
                  WHERE r.conversation_id = c.conversation_id) AS revisions
         FROM conversations AS c
         ORDER BY c.conversation_id`,
      );
      expect(rows.map((row) => row.conversation_id)).toEqual([CURRENT_ID, OLD_ID]);
      for (const row of rows) {
        expect(Number(row.revisions)).toBe(1);
        expect(Number(row.output_format_version)).toBe(OUTPUT_FORMAT_VERSION);
      }
    } finally {
      opened.close();
    }
  } finally {
    await bridge.close();
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
  }
});
