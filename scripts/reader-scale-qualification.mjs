// Run with npm run qualification:g-reader-scale on a quiet desktop Chrome host.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

import { inspectToolchain } from "./toolchain-preflight.mjs";

const repositoryRoot = fileURLToPath(new URL("../", import.meta.url));
const directory = "Derived/Offline Reader";
const diagnosticProfile = process.env.CBM_READER_SCALE_PROFILE === "1";
const receipt = {
  schemaVersion: 1,
  gate: "G-READER-SCALE",
  status: "NO-GO",
  evidenceClass: diagnosticProfile ? "diagnostic" : "acceptance",
  toolchain: { node: process.versions.node, npm: null, chrome: null },
  thresholdMs: 1_000,
  input: null,
  generation: null,
  reader: null,
  generationErrors: { pageErrors: 0, crashes: 0 },
  failures: [],
  sourceTree: null,
  buildId: null,
  userscriptSha256: null,
};
let workspace;
let generationContext;
let browser;
let server;
let phase = "toolchain";
const output = "test-results/g-reader-scale/receipt.json";

class ScaleFailure extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

async function bounded(work, timeoutMs) {
  const timer = new AbortController();
  try {
    return await Promise.race([
      work,
      delay(timeoutMs, undefined, { signal: timer.signal }).then(() => {
        throw new ScaleFailure("PHASE_TIMEOUT");
      }),
    ]);
  } finally {
    timer.abort();
  }
}

async function bundle() {
  const katex = "node_modules/katex/dist";
  const fonts = (await readdir(katex + "/fonts")).filter((name) => name.endsWith(".woff2")).sort();
  const fontRecords = await Promise.all(fonts.map(async (filename) => ({
    filename,
    base64: (await readFile(katex + "/fonts/" + filename)).toString("base64"),
  })));
  const result = await build({
    entryPoints: ["tests/browser/reader-scale-entry.ts"],
    bundle: true, format: "esm", platform: "browser", write: false, logLevel: "silent",
    define: {
      __CBM_DOMPURIFY_JS__: JSON.stringify(await readFile("node_modules/dompurify/dist/purify.min.js", "utf8")),
      __CBM_KATEX_JS__: JSON.stringify(await readFile(katex + "/katex.min.js", "utf8")),
      __CBM_KATEX_CSS__: JSON.stringify(await readFile(katex + "/katex.min.css", "utf8")),
      __CBM_KATEX_FONTS_BASE64__: JSON.stringify(JSON.stringify(fontRecords)),
    },
  });
  return result.outputFiles[0].contents;
}

async function serve(script) {
  server = createServer(async (request, response) => {
    try {
      if (request.method === "GET" && request.url === "/") {
        response.writeHead(200, { "Content-Type": "text/html" });
        response.end('<!doctype html><meta charset="utf-8"><script type="module" src="/entry.js"></script>');
      } else if (request.method === "GET" && request.url === "/entry.js") {
        response.writeHead(200, { "Content-Type": "text/javascript" });
        response.end(script);
      } else if (request.method === "PUT" && request.url?.startsWith("/archive/")) {
        const relative = decodeURIComponent(request.url.slice("/archive/".length));
        if (!/^Derived\/Offline Reader\/(?:[a-z0-9-]+\/)*[A-Za-z0-9_.-]+$/u.test(relative) ||
            relative.split("/").some((part) => part === "." || part === "..")) {
          response.writeHead(400).end();
          return;
        }
        const destination = path.join(workspace, relative);
        await mkdir(path.dirname(destination), { recursive: true });
        await pipeline(request, createWriteStream(destination, { flags: "wx" }));
        response.writeHead(201).end();
      } else {
        response.writeHead(404).end();
      }
    } catch {
      response.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return "http://127.0.0.1:" + server.address().port;
}

const protocol = (url) => new URL(url).protocol;

function attributeTasks(profile, tasks, startedAt) {
  // Keep only known product functions and aggregate counts. Raw stacks and
  // source URLs are discarded.
  const tracked = new Set([
    "generateAndPersistOptionalDerivedOutputs",
    "offlineReaderWork",
    "finishOfflineReader",
    "verifyOptionalDerivedOutputs",
    "verifyReader",
    "verifyReaderConversationFiles",
    "verifyReaderOfflineSafety",
    "verifyListedFiles",
    "parseJson",
    "sha256Bytes",
    "sha256Text",
    "(garbage collector)",
  ]);
  const parent = new Map();
  const names = new Map();
  for (const node of profile.nodes) {
    const { functionName } = node.callFrame;
    if (tracked.has(functionName)) names.set(node.id, functionName);
    for (const child of node.children ?? []) parent.set(child, node.id);
  }
  const summaries = tasks.map((task) => ({
    startMs: (task.ts - startedAt) / 1_000,
    durationMs: task.dur / 1_000,
    samples: 0,
    samplesByFunction: {},
  }));
  let timestamp = profile.startTime;
  for (const [index, sample] of (profile.samples ?? []).entries()) {
    timestamp += profile.timeDeltas[index];
    const taskIndex = tasks.findIndex((task) => timestamp >= task.ts && timestamp < task.ts + task.dur);
    if (taskIndex < 0) continue;
    const summary = summaries[taskIndex];
    summary.samples++;
    const frames = new Set();
    for (let node = sample; node !== undefined; node = parent.get(node)) {
      if (names.has(node)) frames.add(names.get(node));
    }
    for (const frame of frames) {
      summary.samplesByFunction[frame] = (summary.samplesByFunction[frame] ?? 0) + 1;
    }
  }
  return summaries;
}

async function measureGeneration(context, page) {
  const cdp = await context.newCDPSession(page);
  const events = [];
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const event of value) {
      const { name, ts, pid, tid, dur, args } = event;
      const heap = args?.usedHeapSizeBefore ?? args?.data?.jsHeapSizeUsed;
      if (name.startsWith("cbm-scale-generation-") || typeof heap === "number" ||
          (name === "RunTask" && typeof dur === "number")) {
        events.push({ name, ts, pid, tid, dur, heap });
      }
    }
  });
  const finished = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.start", {
    categories: "devtools.timeline,disabled-by-default-devtools.timeline,v8,blink.user_timing",
    transferMode: "ReportEvents",
  });
  let profile;
  if (diagnosticProfile) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 10_000 });
    await cdp.send("Profiler.start");
  }
  try {
    receipt.generation = await bounded(page.evaluate(() => globalThis.readerScale.measure()), 900_000);
  } finally {
    if (diagnosticProfile) ({ profile } = await cdp.send("Profiler.stop"));
    await cdp.send("Tracing.end");
    await bounded(finished, 30_000);
    await cdp.detach();
  }
  const start = events.find((event) => event.name === "cbm-scale-generation-start");
  const end = events.find((event) => event.name === "cbm-scale-generation-end");
  if (!start || !end) throw new ScaleFailure("TRACE_MARKERS_UNAVAILABLE");
  let tracedPeakJsHeapBytes = 0;
  let tracedLongestTaskMs = 0;
  let traceHeapSamples = 0;
  const overBudget = [];
  for (const event of events) {
    if (event.pid !== start.pid || event.tid !== start.tid ||
        event.ts > end.ts || event.ts + (event.dur ?? 0) < start.ts) continue;
    if (typeof event.heap === "number") {
      tracedPeakJsHeapBytes = Math.max(tracedPeakJsHeapBytes, event.heap);
      traceHeapSamples++;
    }
    if (event.name === "RunTask") {
      const ms = event.dur / 1_000;
      tracedLongestTaskMs = Math.max(tracedLongestTaskMs, ms);
      if (ms > receipt.thresholdMs) overBudget.push(event);
    }
  }
  const generation = receipt.generation;
  Object.assign(generation, {
    tracedLongestTaskMs,
    traceHeapSamples,
    peakObservedJsHeapBytes: Math.max(tracedPeakJsHeapBytes, generation.peakSampledJsHeapBytes),
  });
  if (profile) generation.profiledTasks = attributeTasks(profile, overBudget, start.ts);
}

async function measureReader(query) {
  const context = await browser.newContext();
  const metrics = receipt.reader = {
    timeToVisibleRowMs: null, initialVisibleRows: null, initialRows: null,
    queryLatencyMs: null, queryMatches: null, expectedMatch: false, openedResult: false,
    requestsByProtocol: {}, externalRequests: 0, requestFailures: [],
    pageErrors: 0, crashes: 0, resourceErrors: 0, cspViolations: 0,
  };
  try {
    const reader = await context.newPage();
    const allowed = new Set(["file:", "data:", "blob:"]);
    reader.on("request", (request) => {
      const scheme = protocol(request.url());
      metrics.requestsByProtocol[scheme] = (metrics.requestsByProtocol[scheme] ?? 0) + 1;
      if (!allowed.has(scheme)) metrics.externalRequests++;
    });
    reader.on("requestfailed", (request) => metrics.requestFailures.push({
      scheme: protocol(request.url()), error: request.failure()?.errorText ?? "unknown",
    }));
    reader.on("pageerror", () => metrics.pageErrors++);
    reader.on("crash", () => metrics.crashes++);
    await context.route(/^(?!file:|data:|blob:)/u, (route) => route.abort());
    await reader.addInitScript(() => {
      const state = globalThis.scaleReaderTiming = { resourceErrors: 0, cspViolations: 0 };
      window.addEventListener("error", (event) => {
        if (!(event instanceof ErrorEvent)) state.resourceErrors++;
      }, true);
      window.addEventListener("securitypolicyviolation", () => state.cspViolations++);
      const rows = () => [...document.querySelectorAll("#projects button")];
      const visible = (row) => {
        const rect = row.getBoundingClientRect();
        return row.checkVisibility({ visibilityProperty: true }) && rect.height > 0 &&
          rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth;
      };
      const first = () => {
        const buttons = rows();
        if (!buttons.some(visible)) {
          requestAnimationFrame(first);
          return;
        }
        // A second frame gives Chrome a paint opportunity after the visible DOM check.
        requestAnimationFrame(() => {
          state.firstRow = { ms: performance.now(), total: buttons.length, visible: buttons.filter(visible).length };
        });
      };
      requestAnimationFrame(first);
    });
    const file = pathToFileURL(path.join(workspace, directory, "index.html")).href;
    await reader.goto(file, { waitUntil: "load", timeout: 120_000 });
    await reader.waitForFunction(() => globalThis.scaleReaderTiming.firstRow, { timeout: 120_000 });
    const first = await reader.evaluate(() => globalThis.scaleReaderTiming.firstRow);
    metrics.timeToVisibleRowMs = first.ms;
    metrics.initialVisibleRows = first.visible;
    metrics.initialRows = first.total;
    const result = await reader.evaluate(async ({ searchToken, target }) => {
      const search = document.querySelector("#search");
      const started = performance.now();
      search.value = searchToken;
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const matches = [...document.querySelectorAll("#projects button")];
      return {
        ms: performance.now() - started, count: matches.length,
        expected: matches[0]?.textContent === target && matches[0].checkVisibility(),
      };
    }, query);
    metrics.queryLatencyMs = result.ms;
    metrics.queryMatches = result.count;
    metrics.expectedMatch = result.expected;
    if (result.expected && result.count === 1) {
      await reader.locator("#projects button").click();
      await reader.waitForFunction((token) => document.querySelector("#view")?.textContent.includes(token), query.searchToken, { timeout: 30_000 });
      metrics.openedResult = true;
    }
    const errors = await reader.evaluate(() => ({
      resourceErrors: globalThis.scaleReaderTiming.resourceErrors,
      cspViolations: globalThis.scaleReaderTiming.cspViolations,
    }));
    Object.assign(metrics, errors);
  } finally {
    await context.close();
  }
}

try {
  const toolchain = inspectToolchain({ root: repositoryRoot, env: process.env });
  receipt.toolchain.npm = toolchain.actual.npm;
  receipt.toolchain.expected = toolchain.pins;
  if (!toolchain.ok) {
    receipt.toolchain.failures = toolchain.failures.map(({ code, expected, actual }) => ({ code, expected, actual }));
    throw new ScaleFailure("TOOLCHAIN_MISMATCH");
  }
  const executablePath = process.env.CBM_PLAYWRIGHT_EXECUTABLE_PATH;
  workspace = await mkdtemp(path.join(await realpath(tmpdir()), "cbm-reader-scale-"));
  phase = "launch";
  const origin = await serve(await bundle());
  const launchOptions = {
    ...(executablePath ? { executablePath } : { channel: "chrome" }),
    headless: process.env.CBM_READER_SCALE_HEADED !== "1",
    args: ["--enable-precise-memory-info", "--disable-background-networking", "--disable-sync", "--no-first-run"],
  };
  // Incognito OPFS can exhaust its ephemeral quota at this archive size.
  // Use a fresh on-disk profile inside the workspace and remove it on exit.
  const context = generationContext = await chromium.launchPersistentContext(
    path.join(workspace, "chrome-profile"), launchOptions,
  );
  receipt.commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  receipt.worktreeDirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() !== "";
  receipt.sourceTree = execFileSync("git", ["rev-parse", "HEAD:./"], { encoding: "utf8" }).trim();
  try {
    const userscript = await readFile("dist/chatgpt-backup-manager.user.js");
    receipt.userscriptSha256 = createHash("sha256").update(userscript).digest("hex");
    receipt.buildId = /\bPRODUCT_BUILD_ID\s*=\s*(?:true\s*\?\s*)?["']([^"']+)["']/u
      .exec(userscript.toString())?.[1] ?? null;
  } catch {
    receipt.userscriptSha256 = null;
    receipt.buildId = null;
  }
  receipt.headed = process.env.CBM_READER_SCALE_HEADED === "1";
  await context.route(/.*/u, (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const chrome = await cdp.send("Browser.getVersion");
  receipt.toolchain.chrome = chrome.product.split("/").at(-1);
  await cdp.detach();
  page.on("pageerror", () => receipt.generationErrors.pageErrors++);
  page.on("crash", () => receipt.generationErrors.crashes++);
  phase = "seed";
  await page.goto(origin);
  await page.waitForFunction(() => globalThis.readerScale);
  const query = await page.evaluate(() => ({
    searchToken: globalThis.readerScale.searchToken,
    target: globalThis.readerScale.target,
  }));
  receipt.input = await bounded(page.evaluate(() => globalThis.readerScale.seed()), 300_000);
  const inputs = [receipt.input.standardCopy, receipt.input.fullFidelityCopy];
  if (receipt.input.conversations !== 2_000 ||
      inputs.some((copy) => copy.count !== 2_000 || copy.min < 20_000 || copy.max > 60_000)) {
    throw new ScaleFailure("FIXTURE_COUNT_OR_SIZE_OUT_OF_RANGE");
  }
  phase = "generation";
  await measureGeneration(context, page);
  const generation = receipt.generation;
  if (Math.max(generation.longestTaskMs, generation.tracedLongestTaskMs) > receipt.thresholdMs) {
    receipt.failures.push("MAIN_THREAD_THRESHOLD_EXCEEDED");
  }
  if (generation.failure !== null || generation.verification !== "pass" ||
      generation.publishedConversations !== 2_000 || generation.dataFiles !== 2_000 ||
      generation.indexBytes === 0 || generation.cacheBytes === 0 || generation.peakObservedJsHeapBytes <= 0 ||
      generation.traceHeapSamples === 0) {
    receipt.failures.push("GENERATION_INCOMPLETE");
  }
  if (receipt.generationErrors.pageErrors || receipt.generationErrors.crashes) receipt.failures.push("GENERATION_PAGE_ERROR");
  if (generation.indexBytes && generation.cacheBytes) {
    phase = "export";
    await bounded(page.evaluate(() => globalThis.readerScale.exportReader()), 300_000);
    await context.close();
    generationContext = undefined;
    phase = "reader";
    browser = await chromium.launch(launchOptions);
    await measureReader(query);
    const reader = receipt.reader;
    if (reader.initialRows !== 2_000 || reader.initialVisibleRows < 1 || reader.queryMatches !== 1 ||
        !reader.expectedMatch || !reader.openedResult) receipt.failures.push("READER_NOT_USABLE");
    if (reader.externalRequests || reader.requestFailures.length || reader.pageErrors ||
        reader.crashes || reader.resourceErrors || reader.cspViolations) receipt.failures.push("READER_REQUEST_OR_PAGE_ERROR");
  }
} catch (error) {
  receipt.failures.push({
    phase,
    code: error instanceof ScaleFailure ? error.code : "UNEXPECTED_PHASE_FAILURE",
    kind: error instanceof Error ? error.constructor.name : "UnknownError",
  });
} finally {
  try {
    await generationContext?.close();
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (workspace && path.dirname(await realpath(workspace)) === await realpath(tmpdir()) &&
        path.basename(workspace).startsWith("cbm-reader-scale-")) {
      await rm(workspace, { recursive: true, maxRetries: 3 });
    }
  } catch {
    receipt.failures.push("CLEANUP_FAILED");
  }
  receipt.status = diagnosticProfile ? "DIAGNOSTIC" : receipt.failures.length === 0 ? "GO" : "NO-GO";
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(receipt, null, 2) + "\n");
  process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
  if (receipt.status !== "GO") process.exitCode = 1;
}
