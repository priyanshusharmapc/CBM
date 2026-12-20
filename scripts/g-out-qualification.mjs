// Run via npm from the package root. On priyanshusharmapc/CBM that is the
// repository root. The JSON receipt is content-free.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { inspectToolchain } from "./toolchain-preflight.mjs";
const cwd = fileURLToPath(new URL("../", import.meta.url));
const manifestPath = path.join(cwd, "qualification/g-out-manifest.json");
const manifestBytes = readFileSync(manifestPath);
const manifest = JSON.parse(manifestBytes);
const args = process.argv.slice(2);
const [mode, expectedCommitArg, expectedBuildIdArg] = args;
const finalCandidate = mode === "--final-candidate";
if (args.length > 3 || (args.length !== 0 && !finalCandidate) ||
    (args.length >= 2 && !/^[0-9a-f]{40}$/u.test(expectedCommitArg ?? "")) ||
    (args.length === 3 && !expectedBuildIdArg)) {
  console.error("Usage: npm run qualification:g-out -- [--final-candidate <commit> [build-id]]\n       npm run qualification:g-out:final");
  process.exit(1);
}
let expectedCommit = expectedCommitArg ?? null;
let expectedBuildId = expectedBuildIdArg ?? null;

function computeProductBuildId() {
  const packageJson = JSON.parse(readFileSync(path.join(cwd, "package.json"), "utf8"));
  const sourceRoot = path.join(cwd, "src") + path.sep;
  const entries = readdirSync(sourceRoot, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${entry.parentPath ?? entry.path}/${entry.name}`.slice(sourceRoot.length).replaceAll("\\", "/"))
    .sort();
  const hash = createHash("sha256");
  for (const relative of entries) {
    hash.update(relative);
    hash.update("\0");
    hash.update(readFileSync(path.join(sourceRoot, relative)));
    hash.update("\0");
  }
  return `${packageJson.version}+src.${hash.digest("hex").slice(0, 12)}`;
}
const statusArgs = ["status", "--porcelain", ...(finalCandidate ? ["--untracked-files=all", "--ignore-submodules=none"] : [])];
const checkout = path.resolve(cwd);
const sampleRootOverridden = process.env.CBM_G_OUT_SAMPLES !== undefined;
// The default sample root is repository-bound. An explicit CBM_G_OUT_SAMPLES
// override may instead name any caller-supplied alternate sample root.
const samples = path.resolve(checkout, process.env.CBM_G_OUT_SAMPLES ??
  manifest.sampleRoot ?? "tests/fixtures/g-out-synthetic");
const receiptPath = path.join(cwd, "test-results/g-out", finalCandidate ? "final-candidate-receipt.json" : "receipt.json");
const workspace = mkdtempSync(path.join(tmpdir(), "cbm-g-out-"));
const env = {
  ...process.env,
  TZ: "Asia/Calcutta",
  R8_WRITE_GOLDEN: "0",
  CBM_G_OUT_WORKSPACE: workspace,
  CBM_G_OUT_SAMPLES: samples,
  CBM_QA_ARCHIVE: path.join(workspace, "accepted-raw"),
  CBM_QA_OUT: path.join(workspace, "qa-rerender"),
  CBM_QA_CONTENT_FREE: "1",
};
const digest = (bytes) => ({
  bytes: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});
const isInside = (root, target) => {
  const relative = path.relative(root, target);
  return relative === "" || (relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
};
const realPath = (target, failure) => {
  try {
    return realpathSync(target);
  } catch {
    throw new Error(failure);
  }
};
let checkoutReal = checkout;
const receipt = {
  schemaVersion: 1,
  status: "INCOMPLETE",
  evidenceClass: manifest.evidenceClass,
  finalCandidateRerunRequired: true,
  ...(finalCandidate && { expectedCandidate: { commit: expectedCommit, buildId: expectedBuildId } }),
  manifest: { path: manifestPath, ...digest(manifestBytes) },
  contract: manifest.contract,
  toolchain: { node: process.versions.node, npm: null },
  inputs: [],
  commands: [],
};

function command(scope, executable, args) {
  const result = spawnSync(executable, args, {
    cwd, env, encoding: "utf8", timeout: 900_000, windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  receipt.commands.push({
    scope, executable, args, exitCode: result.status, signal: result.signal,
    errorCode: result.error?.code ?? null,
  });
  // Vitest and browser errors may contain product output. Only retain statuses.
  return result;
}

function identify(input, root) {
  const source = path.resolve(root, input.path);
  if (!isInside(root, source)) {
    throw new Error("FIXTURE_PATH_OUTSIDE_SAMPLE_ROOT");
  }
  const actualSource = realPath(source, "FIXTURE_UNAVAILABLE");
  if (!isInside(root, actualSource)) {
    throw new Error("FIXTURE_PATH_OUTSIDE_SAMPLE_ROOT");
  }
  const entry = { path: actualSource, ...digest(readFileSync(actualSource)) };
  receipt.inputs.push(entry);
  if (entry.bytes !== input.bytes || entry.sha256 !== input.sha256) {
    throw new Error("INPUT_IDENTITY_MISMATCH");
  }
}

try {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error("RUN_VIA_NPM");
  // Shared exact check: pins from .nvmrc/packageManager, engines, lock, this
  // manifest as an independent cross-check, and node/npm/npx on the child PATH.
  const toolchain = inspectToolchain({ root: cwd, env: process.env });
  receipt.toolchain.npm = toolchain.actual.npm;
  receipt.toolchain.expected = toolchain.pins;
  if (receipt.toolchain.node !== manifest.toolchain.node || receipt.toolchain.npm !== manifest.toolchain.npm || !toolchain.ok) {
    receipt.toolchain.failures = toolchain.failures.map(({ code, expected, actual }) => ({ code, expected, actual }));
    throw new Error("TOOLCHAIN_MISMATCH");
  }
  if (finalCandidate) {
    const computedBuildId = computeProductBuildId();
    if (expectedBuildId === null) expectedBuildId = computedBuildId;
    else if (expectedBuildId !== computedBuildId) throw new Error("CANDIDATE_BUILD_MISMATCH");
    receipt.expectedCandidate = { commit: expectedCommit, buildId: expectedBuildId };
  }
  receipt.commit = command("commit", "git", ["rev-parse", "HEAD"]).stdout?.trim();
  const status = command("worktree", "git", statusArgs);
  if (!/^[0-9a-f]{40}$/u.test(receipt.commit ?? "") || status.status !== 0) {
    throw new Error("GIT_IDENTITY_UNAVAILABLE");
  }
  receipt.worktreeDirty = status.stdout.trim().length !== 0;
  if (finalCandidate) {
    if (expectedCommit === null) expectedCommit = receipt.commit;
    receipt.expectedCandidate = { commit: expectedCommit, buildId: expectedBuildId };
    if (receipt.worktreeDirty || receipt.commit !== expectedCommit) throw new Error("CANDIDATE_WORKTREE_MISMATCH");
    const sourceTree = command("source-tree", "git", ["rev-parse", "HEAD:./"]);
    receipt.sourceTree = sourceTree.stdout?.trim();
    if (sourceTree.status !== 0 || !/^[0-9a-f]{40}$/u.test(receipt.sourceTree ?? "")) {
      throw new Error("GIT_IDENTITY_UNAVAILABLE");
    }
  }
  checkoutReal = realPath(checkout, "CHECKOUT_UNAVAILABLE");
  const sampleRoot = realPath(samples, "SAMPLE_ROOT_UNAVAILABLE");
  if (!sampleRootOverridden && (!isInside(checkoutReal, samples) || !isInside(checkoutReal, sampleRoot))) {
    throw new Error("SAMPLE_ROOT_OUTSIDE_CHECKOUT");
  }
  const sampleIds = manifest.samples.map((input) => input.id);
  if (new Set(sampleIds).size !== sampleIds.length) throw new Error("INPUT_SET_INVALID");
  if (Array.isArray(manifest.r8.gOutIds)) {
    const inputIds = [...sampleIds, ...manifest.r8.gOutIds];
    if (inputIds.length !== 8 || new Set(inputIds).size !== 8) throw new Error("INPUT_SET_INVALID");
  }
  for (const input of manifest.samples) identify(input, sampleRoot);
  identify(manifest.r8, checkoutReal);
  identify(manifest.r9, checkoutReal);

  const build = command("build", process.execPath, [npm, "run", "build"]);
  const vitest = [path.join(cwd, "node_modules/vitest/vitest.mjs"), "run", "--reporter=dot"];
  if (build.status === 0) {
    receipt.build = ["chatgpt-backup-manager.user.js", "local-processing-worker.js",
      "sqlite-index-worker.js", "sqlite3.wasm"].map((name) => {
      const bytes = readFileSync(path.join(cwd, "dist", name));
      if (name.endsWith(".user.js")) {
        receipt.buildId = /\bPRODUCT_BUILD_ID\s*=\s*(?:true\s*\?\s*)?["']([^"']+)["']/u.exec(bytes.toString())?.[1];
      }
      return { path: "dist/" + name, ...digest(bytes) };
    });
    if (finalCandidate && receipt.buildId !== expectedBuildId) throw new Error("CANDIDATE_BUILD_MISMATCH");
    command("G-OUT eight approved records", process.execPath,
      [...vitest, "tests/release/g-out-qualification.test.ts"]);
    try {
      receipt.qualification = JSON.parse(readFileSync(path.join(workspace, "evidence.json"), "utf8"));
    } catch {
      receipt.qualification = null;
    }
  }
  if (receipt.qualification?.inputs?.length === 8) {
    mkdirSync(env.CBM_QA_OUT);
    command("Round 11 QA rerender cross-check of the eight approved Raw records", process.execPath,
      [...vitest, "tests/unit/round11/qa-archive-rerender.test.ts"]);
    try {
      receipt.qaRerender = JSON.parse(readFileSync(path.join(env.CBM_QA_OUT, "verification.json"), "utf8"));
    } catch {
      receipt.qaRerender = null;
    }
  }
  command("R8 complete fake-account fixture", process.execPath, [...vitest, manifest.r8.suite]);
  command("R9 separate golden corpus", process.execPath, [...vitest, manifest.r9.suite]);
  receipt.inputsUnchanged = receipt.inputs.every((input) => {
    const observed = digest(readFileSync(input.path));
    return observed.sha256 === input.sha256 && observed.bytes === input.bytes;
  });
  if (receipt.inputsUnchanged && receipt.buildId && receipt.qaRerender?.length === 8 && receipt.qualification?.phase === "complete" && receipt.qualification.conversations.length === 8 &&
      receipt.commands.every((item) => item.exitCode === 0)) {
    if (finalCandidate) {
      const endCommit = command("final-commit", "git", ["rev-parse", "HEAD"]);
      const endStatus = command("final-worktree", "git", statusArgs);
      if (endCommit.status !== 0 || endCommit.stdout?.trim() !== expectedCommit ||
          endStatus.status !== 0 || endStatus.stdout?.trim() !== "") {
        throw new Error("CANDIDATE_WORKTREE_MISMATCH");
      }
    }
    receipt.status = finalCandidate ? "FINAL_CANDIDATE_VERIFIED" : "CHECKPOINT_VERIFIED";
  }
} catch (error) {
  const known = ["RUN_VIA_NPM", "INPUT_IDENTITY_MISMATCH", "TOOLCHAIN_MISMATCH", "GIT_IDENTITY_UNAVAILABLE",
    "SAMPLE_ROOT_OUTSIDE_CHECKOUT", "SAMPLE_ROOT_UNAVAILABLE", "CHECKOUT_UNAVAILABLE",
    "FIXTURE_PATH_OUTSIDE_SAMPLE_ROOT", "FIXTURE_UNAVAILABLE", "INPUT_SET_INVALID",
    "CANDIDATE_WORKTREE_MISMATCH", "CANDIDATE_BUILD_MISMATCH"];
  receipt.failure = known.includes(error.message) ? error.message : (error.code ?? "EXECUTION_ERROR");
} finally {
  try {
    // This is the exact directory created by mkdtemp above.
    rmSync(workspace, { recursive: true, force: true, maxRetries: 3 });
    receipt.disposableArchiveRemoved = true;
  } catch {
    receipt.disposableArchiveRemoved = false;
    receipt.status = "INCOMPLETE";
  }
  if (receipt.status === "FINAL_CANDIDATE_VERIFIED") {
    receipt.evidenceClass = "final-candidate";
    receipt.finalCandidateRerunRequired = false;
  }
  mkdirSync(path.dirname(receiptPath), { recursive: true });
  writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + "\n");
  console.log(`G-OUT ${receipt.status}. Receipt written to ${receiptPath}`);
}
process.exitCode = receipt.status === "INCOMPLETE" ? 1 : 0;
