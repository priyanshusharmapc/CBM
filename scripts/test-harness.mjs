import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { assertToolchain } from "./toolchain-preflight.mjs";
async function run(script, args, env = process.env) {
  console.log(`\nHarness: ${script} ${args.join(" ")}`);
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { stdio: "inherit", env });
    child.once("error", reject);
    child.once("exit", (code, signal) => code === 0 ? resolve() : reject(new Error(`Harness stage failed (${code ?? signal})`)));
  });
}

const harnessEnv = { ...process.env };
const systemChrome = path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe");
if (process.platform === "win32" && !harnessEnv.CBM_PLAYWRIGHT_EXECUTABLE_PATH && existsSync(systemChrome)) {
  harnessEnv.CBM_PLAYWRIGHT_EXECUTABLE_PATH = systemChrome;
}

try {
  // Same exact pins as CI and the qualification gates; no separate floor here.
  assertToolchain({ root: fileURLToPath(new URL("../", import.meta.url)), env: process.env });
  console.log(`Harness runtime: ${process.version}`);
  await run("node_modules/typescript/bin/tsc", ["--noEmit"]);
  await run("node_modules/eslint/bin/eslint.js", [".", "--max-warnings=0"]);
  await run("node_modules/vitest/vitest.mjs", ["run", "tests/unit", "tests/contract", "tests/suite-a", "--maxWorkers=4", "--bail=1", "--testNamePattern=^(?!.*(?:10k sequential requests|sqlite entry decodes the embedded wasm|sqlite entry with a corrupt embedded wasm|sqlite entry: export after initialize|extracts a spaced archive through Expand-Archive|fixed-root local QA archive|privileged QA transport boundary)).*$"]);
  await run("node_modules/vitest/vitest.mjs", ["run", "tests/unit/local-qa-archive.test.ts", "--maxWorkers=1", "--reporter=dot"]);
  await run("node_modules/vitest/vitest.mjs", ["run", "tests/unit/round8/worker-entries.r8.test.ts", "--maxWorkers=1", "--testNamePattern=sqlite", "--reporter=dot"]);
  await run("esbuild.config.mjs", []);
  const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
  const qaArchiveRoot = path.resolve(workspaceRoot, "runtime", "qa-archive");
  const scratchArea = `scratch/runs/harness-${randomUUID()}`;
  harnessEnv.CBM_QA_E2E_ARCHIVE_AREA = scratchArea;
  await run("node_modules/@playwright/test/cli.js", [
    "test", "tests/browser/production-entrypoint.spec.ts", "tests/browser/local-qa-archive.spec.ts", "tests/browser/t050-visual-output.spec.ts", "tests/browser/userscript-sandbox.spec.ts",
    "--grep", "built userscript executes all four canonical local/manual workflow modes|archive attachment is single-flight|Manual Resume survives reload|operator Stop cancels|fixed-root archive|wrapped-self scheduler|T050|stale path-probe cleanup",
  ], harnessEnv);
  const completedScratch = path.resolve(qaArchiveRoot, ...scratchArea.split("/"));
  const allowedScratch = path.resolve(qaArchiveRoot, "scratch", "runs") + path.sep;
  if (!completedScratch.startsWith(allowedScratch)) throw new Error("Refusing to clean outside scratch/runs");
  await rm(completedScratch, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 });
  console.log("\nHARNESS PASS: synthetic workflows and real fixed-root archive output verified.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
