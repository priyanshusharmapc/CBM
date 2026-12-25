import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  assertToolchain,
  formatReport,
  inspectToolchain,
  locateNpmPackage,
  readPins,
  resolveOnPath,
  ToolchainMismatchError,
} from "../../scripts/toolchain-preflight.mjs";
import { bumpPatch, hostNpmCli, hostPins, writePinSources } from "../helpers/toolchain-fixture.js";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));
const pins = hostPins();
const hostCli = hostNpmCli();
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function makeRoot(drift: Parameters<typeof writePinSources>[2] = {}, fixturePins = pins): string {
  const root = mkdtempSync(path.join(tmpdir(), "cbm-toolchain-test-"));
  roots.push(root);
  writePinSources(root, fixturePins, drift);
  return root;
}

function envWith(overrides: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(overrides)) {
    for (const existing of Object.keys(env)) if (existing.toLowerCase() === key.toLowerCase()) delete env[existing];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/** Runs the real CLI from a synthetic root that holds its own copy of the script. */
function runPreflightCli(root: string, args: string[], env: NodeJS.ProcessEnv) {
  mkdirSync(path.join(root, "scripts"), { recursive: true });
  copyFileSync(path.join(repositoryRoot, "scripts/toolchain-preflight.mjs"), path.join(root, "scripts/toolchain-preflight.mjs"));
  const result = spawnSync(process.execPath, ["scripts/toolchain-preflight.mjs", ...args], { cwd: root, env, encoding: "utf8" });
  expect(result.error).toBeUndefined();
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const codes = (result: { failures: { code: string }[] }) => result.failures.map((item) => item.code).sort();

/** A fake npm/npx pair on PATH. Only the version it reports matters. */
function fakeNpmDirectory(version: string, tools: ("npm" | "npx")[]): string {
  const directory = mkdtempSync(path.join(tmpdir(), "cbm-fake-npm-"));
  roots.push(directory);
  mkdirSync(path.join(directory, "node_modules/npm/bin"), { recursive: true });
  writeFileSync(path.join(directory, "node_modules/npm/package.json"), JSON.stringify({ name: "npm", version }));
  for (const tool of ["npm", "npx"] as const) {
    writeFileSync(path.join(directory, `node_modules/npm/bin/${tool}-cli.js`), `console.log(${JSON.stringify(version)});\n`);
  }
  for (const tool of tools) {
    for (const name of [tool, `${tool}.cmd`]) {
      const launcher = path.join(directory, name);
      writeFileSync(launcher, "");
      chmodSync(launcher, 0o755);
    }
  }
  return directory;
}

describe("repository toolchain pins", () => {
  it("declares one consistent pin set in every static source", () => {
    const result = readPins(repositoryRoot);
    expect(result.failures).toEqual([]);
    expect(result.pins.node).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(result.pins.npm).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(readFileSync(path.join(repositoryRoot, ".node-version"), "utf8")).toBe(readFileSync(path.join(repositoryRoot, ".nvmrc"), "utf8"));
  });

  it("runs the preflight first in npm run ci and before npm ci in hosted CI", () => {
    const packageJson = JSON.parse(readFileSync(path.join(repositoryRoot, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(packageJson.scripts.ci?.startsWith("node scripts/toolchain-preflight.mjs && npm run test:toolchain-preflight && npm run typecheck && npm run lint && ")).toBe(true);
    expect(packageJson.scripts["test:toolchain-preflight"]).toBe("vitest run tests/release/toolchain-preflight.test.ts");
    expect(packageJson.scripts["preflight:toolchain"]).toBe("node scripts/toolchain-preflight.mjs");
    const workflow = readFileSync(path.join(repositoryRoot, ".github/workflows/ci.yml"), "utf8");
    expect(workflow).toContain("node-version-file: .nvmrc");
    expect(workflow).not.toMatch(/npm@\d|"v\d+\.\d+\.\d+"|npm --version\)" = "\d/u);
    const install = workflow.indexOf("--print-npm-pin");
    const verify = workflow.indexOf("node scripts/toolchain-preflight.mjs\n");
    const npmCi = workflow.indexOf("run: npm ci");
    expect(install).toBeGreaterThan(-1);
    expect(verify).toBeGreaterThan(install);
    expect(npmCi).toBeGreaterThan(verify);
    // Unchanged gates: timeout, ordering and always-upload.
    expect(workflow).toContain("timeout-minutes: 90");
    expect(workflow.indexOf("run: npm run ci")).toBeGreaterThan(npmCi);
    expect(workflow).toMatch(/if: always\(\)\n\s+uses: actions\/upload-artifact@v4/u);
  });
});

describe("toolchain preflight CLI", () => {
  it("passes for the pinned pair under npm and when resolving npm from PATH", () => {
    const root = makeRoot();
    for (const env of [envWith({ npm_execpath: hostCli }), envWith({ npm_execpath: undefined })]) {
      const result = runPreflightCli(root, [], env);
      expect(result).toMatchObject({ status: 0 });
      expect(result.stdout).toContain("toolchain preflight: PASS");
      expect(result.stdout).toContain(`node ${pins.node}`);
      expect(result.stdout).toContain(`npm ${pins.npm}`);
    }
  });

  it("fails with expected and actual versions for the wrong Node", () => {
    const wrong = bumpPatch(pins.node);
    const result = runPreflightCli(makeRoot({}, { node: wrong, npm: pins.npm }), [], envWith({ npm_execpath: hostCli }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("toolchain preflight: FAIL");
    expect(result.stderr).toContain(`NODE_MISMATCH: The running Node does not match the pinned Node (expected ${wrong}, actual ${pins.node})`);
    expect(result.stderr).toContain(`expected: node ${wrong}`);
  });

  it("fails on a patch-only npm mismatch", () => {
    const wrong = bumpPatch(pins.npm);
    const result = runPreflightCli(makeRoot({}, { node: pins.node, npm: wrong }), [], envWith({ npm_execpath: hostCli }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`NPM_MISMATCH: The running npm does not match the pinned npm (expected ${wrong}, actual ${pins.npm})`);
  });

  it("fails when no npm CLI can be found or the named CLI is absent", () => {
    const root = makeRoot();
    const bare = envWith({ npm_execpath: undefined, PATH: "" });
    const missing = runPreflightCli(root, [], bare);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("NPM_CLI_MISSING: No npm CLI found");
    const absent = runPreflightCli(root, ["--npm-cli", path.join(root, "no-such-npm-cli.js")], envWith({ npm_execpath: undefined }));
    expect(absent.status).toBe(1);
    expect(absent.stderr).toContain("NPM_CLI_MISSING");
  });

  it("rejects unknown arguments", () => {
    const result = runPreflightCli(makeRoot(), ["--bogus"], envWith({ npm_execpath: hostCli }));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Usage:");
  });

  it("prints only the npm pin when requested and refuses inconsistent pins", () => {
    expect(runPreflightCli(makeRoot(), ["--print-npm-pin"], envWith({}))).toMatchObject({ status: 0, stdout: `${pins.npm}\n` });
    const drifted = runPreflightCli(makeRoot({ nvmrc: bumpPatch(pins.node) }), ["--print-npm-pin"], envWith({}));
    expect(drifted.status).toBe(1);
    expect(drifted.stderr).toContain("PIN_DRIFT");
  });
});

describe("child PATH resolution", () => {
  it("fails when npm on PATH is not the pinned npm even though npm_execpath is", () => {
    const fake = fakeNpmDirectory(bumpPatch(pins.npm), ["npm"]);
    const env = envWith({ npm_execpath: hostCli, PATH: [fake, process.env.PATH ?? process.env.Path ?? ""].join(path.delimiter) });
    const result = runPreflightCli(makeRoot(), [], env);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`PATH_NPM_MISMATCH: Child PATH resolves npm to ${path.join(fake, "node_modules/npm/bin/npm-cli.js")} (expected ${pins.npm}, actual ${bumpPatch(pins.npm)})`);
    expect(result.stderr).not.toContain("NPM_MISMATCH: The running npm");
  });

  it("fails when npx on PATH is not the pinned npm", () => {
    const fake = fakeNpmDirectory(bumpPatch(pins.npm), ["npx"]);
    const env = envWith({ npm_execpath: hostCli, PATH: [fake, process.env.PATH ?? process.env.Path ?? ""].join(path.delimiter) });
    const result = runPreflightCli(makeRoot(), [], env);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("PATH_NPX_MISMATCH");
  });

  it("fails when node on PATH reports a different version than the running node", () => {
    const root = makeRoot();
    const nodeOnPath = resolveOnPath("node");
    expect(nodeOnPath).not.toBeNull();
    const result = inspectToolchain({
      root, npmCli: hostCli,
      probe: (file, args) => {
        if (args.length === 1 && args[0] === "--version") return { status: 0, stdout: `v${bumpPatch(pins.node)}\n` };
        return { status: 0, stdout: `${pins.npm}\n` };
      },
    });
    expect(codes(result)).toEqual(["PATH_NODE_MISMATCH"]);
    expect(result.failures[0]).toMatchObject({ expected: pins.node, actual: bumpPatch(pins.node) });
  });

  it("reports a node that is missing from PATH", () => {
    const result = inspectToolchain({ root: makeRoot(), npmCli: hostCli, env: { npm_execpath: hostCli } });
    expect(codes(result)).toEqual(expect.arrayContaining(["PATH_NODE_MISSING", "PATH_NPM_MISSING", "PATH_NPX_MISSING"]));
  });

  it("locates the npm package from a launcher and ignores directories without one", () => {
    const fake = fakeNpmDirectory(pins.npm, ["npm"]);
    expect(locateNpmPackage(path.join(fake, "npm"))).toMatchObject({ root: path.join(fake, "node_modules/npm") });
    expect(locateNpmPackage(path.join(tmpdir(), "no-such-launcher"))).toBeNull();
  });

  it("locates npm from the Unix prefix bin and lib/node_modules layout", () => {
    const prefix = mkdtempSync(path.join(tmpdir(), "cbm-unix-npm-"));
    roots.push(prefix);
    const pkg = path.join(prefix, "lib", "node_modules", "npm");
    mkdirSync(path.join(pkg, "bin"), { recursive: true });
    mkdirSync(path.join(prefix, "bin"), { recursive: true });
    writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "npm", version: pins.npm }));
    writeFileSync(path.join(pkg, "bin", "npm-cli.js"), `console.log(${JSON.stringify(pins.npm)});\n`);
    writeFileSync(path.join(pkg, "bin", "npx-cli.js"), `console.log(${JSON.stringify(pins.npm)});\n`);
    const launcher = path.join(prefix, "bin", "npm");
    writeFileSync(launcher, "#!/bin/sh\n");
    expect(locateNpmPackage(launcher)).toMatchObject({
      root: pkg,
      cli: path.join(pkg, "bin", "npm-cli.js"),
      npxCli: path.join(pkg, "bin", "npx-cli.js"),
    });
  });

  it("skips a directory named npm when resolving from PATH", () => {
    const shadow = mkdtempSync(path.join(tmpdir(), "cbm-npm-dir-"));
    roots.push(shadow);
    mkdirSync(path.join(shadow, "npm"));
    expect(resolveOnPath("npm", { PATH: shadow }, "linux")).toBeNull();
    expect(resolveOnPath("npm", { PATH: shadow }, "win32")).toBeNull();
  });
});

describe("static pin drift", () => {
  const cases: [string, Parameters<typeof writePinSources>[2], string][] = [
    [".node-version differs from .nvmrc", { nodeVersionFile: bumpPatch(pins.node) }, "PIN_DRIFT"],
    [".nvmrc is not an exact version", { nvmrc: `v${pins.node}` }, "PIN_INVALID"],
    ["packageManager is not an exact npm pin", { packageManager: "npm@12" }, "PIN_INVALID"],
    ["engines.node is stale", { engines: { node: ">=24.21.0 <25" } }, "ENGINES_MISMATCH"],
    ["engines.npm is stale", { engines: { npm: ">=11 <12" } }, "ENGINES_MISMATCH"],
    ["lock root engines.node is stale", { lockEngines: { node: ">=24.21.0 <25" } }, "LOCK_MISMATCH"],
    ["lock root engines.npm is stale", { lockEngines: { npm: ">=11 <12" } }, "LOCK_MISMATCH"],
    ["lock root version differs", { lockVersion: "3.0.0" }, "LOCK_MISMATCH"],
    ["manifest Node pin is stale", { manifest: { node: "24.22.0" } }, "MANIFEST_DRIFT"],
    ["manifest npm pin is stale", { manifest: { npm: "11.19.0" } }, "MANIFEST_DRIFT"],
  ];
  it.each(cases)("detects drift when %s", (_name, drift, code) => {
    const result = readPins(makeRoot(drift));
    expect(result.failures.map((item) => item.code)).toContain(code);
  });

  it("reports an unreadable pin source", () => {
    const root = makeRoot();
    rmSync(path.join(root, "package-lock.json"));
    expect(readPins(root).failures[0]).toMatchObject({ code: "PIN_SOURCE_UNREADABLE" });
  });

  it("raises a report with expected and actual values from assertToolchain", () => {
    const wrong = bumpPatch(pins.node);
    const root = makeRoot({}, { node: wrong, npm: pins.npm });
    let thrown: unknown;
    try {
      assertToolchain({ root, npmCli: hostCli });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ToolchainMismatchError);
    expect((thrown as Error).message).toBe(formatReport((thrown as ToolchainMismatchError).result));
    expect((thrown as Error).message).toContain(`expected ${wrong}, actual ${pins.node}`);
  });
});

describe("fail-fast in the qualification and harness entry points", () => {
  const wrongNode = () => makeRoot({}, { node: bumpPatch(pins.node), npm: pins.npm });

  it("stops the reader-scale gate at the toolchain phase with a receipt", () => {
    const root = wrongNode();
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    for (const script of ["reader-scale-qualification.mjs", "toolchain-preflight.mjs"]) {
      copyFileSync(path.join(repositoryRoot, "scripts", script), path.join(root, "scripts", script));
    }
    // Stand-ins so the entry point can load; neither is reached when the toolchain check fails.
    for (const [name, source] of [["@playwright/test", "export const chromium = {};\n"], ["esbuild", "export const build = () => { throw new Error('reached'); };\n"]] as const) {
      mkdirSync(path.join(root, "node_modules", name), { recursive: true });
      writeFileSync(path.join(root, "node_modules", name, "index.mjs"), source);
      writeFileSync(path.join(root, "node_modules", name, "package.json"), JSON.stringify({ name, type: "module", exports: "./index.mjs" }));
    }
    const result = spawnSync(process.execPath, ["scripts/reader-scale-qualification.mjs"], { cwd: root, env: envWith({ npm_execpath: hostCli }), encoding: "utf8" });
    expect(result.status).toBe(1);
    const receipt = JSON.parse(readFileSync(path.join(root, "test-results/g-reader-scale/receipt.json"), "utf8")) as Record<string, any>;
    expect(receipt).toMatchObject({
      status: "NO-GO", input: null, generation: null, reader: null,
      failures: [{ phase: "toolchain", code: "TOOLCHAIN_MISMATCH" }],
      toolchain: { node: pins.node, npm: pins.npm, expected: { node: bumpPatch(pins.node), npm: pins.npm } },
    });
    expect(receipt.toolchain.failures.map((item: { code: string }) => item.code)).toContain("NODE_MISMATCH");
  });

  it("stops the test harness before any stage runs", () => {
    const root = wrongNode();
    mkdirSync(path.join(root, "scripts"), { recursive: true });
    for (const script of ["test-harness.mjs", "toolchain-preflight.mjs"]) {
      copyFileSync(path.join(repositoryRoot, "scripts", script), path.join(root, "scripts", script));
    }
    const result = spawnSync(process.execPath, ["scripts/test-harness.mjs"], { cwd: root, env: envWith({ npm_execpath: hostCli }), encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("NODE_MISMATCH");
    expect(result.stdout).not.toContain("Harness:");
  });
});
