// Dependency-free toolchain preflight. It uses only Node built-ins so it can
// run before `npm ci`, and it is the single place that compares the exact
// Node/npm pins with the tools that are actually running and resolvable.
//
// Pin sources (each is one declared value):
//   Node: .nvmrc (mirrored in .node-version)
//   npm:  package.json "packageManager"
// Cross-checks: package.json engines, package-lock.json root metadata and the
// independent G-OUT manifest toolchain pins.
//
// Usage:
//   node scripts/toolchain-preflight.mjs [--npm-cli <path>] [--json]
//   node scripts/toolchain-preflight.mjs --print-npm-pin
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const EXACT_VERSION = /^(\d+)\.(\d+)\.(\d+)$/u;
const PROBE_TIMEOUT_MS = 30_000;

export const NODE_PIN_FILE = ".nvmrc";
export const NODE_PIN_MIRROR_FILE = ".node-version";
export const GOUT_MANIFEST_FILE = "qualification/g-out-manifest.json";

export class ToolchainMismatchError extends Error {
  constructor(result) {
    super(formatReport(result));
    this.name = "ToolchainMismatchError";
    this.result = result;
  }
}

function failure(code, message, expected = null, actual = null) {
  return { code, message, expected, actual };
}

function readJson(root, relative) {
  return JSON.parse(readFileSync(path.join(root, relative), "utf8"));
}

function engineRange(version) {
  const [, major] = EXACT_VERSION.exec(version);
  return `>=${version} <${Number(major) + 1}`;
}

/**
 * Reads the declared pins and verifies that every static source agrees.
 * Nothing here inspects the running tools.
 */
export function readPins(root) {
  const failures = [];
  const pins = { node: null, npm: null };
  const read = (relative, parse) => {
    try {
      return parse(readFileSync(path.join(root, relative), "utf8"));
    } catch {
      failures.push(failure("PIN_SOURCE_UNREADABLE", `${relative} cannot be read or parsed`));
      return null;
    }
  };
  const exact = (source, value, label) => {
    if (typeof value === "string" && EXACT_VERSION.test(value)) return value;
    failures.push(failure("PIN_INVALID", `${source} must declare one exact ${label} version (x.y.z)`, "x.y.z", value ?? null));
    return null;
  };

  const nvmrc = read(NODE_PIN_FILE, (text) => text.trim());
  if (nvmrc !== null) pins.node = exact(NODE_PIN_FILE, nvmrc, "Node");
  const mirror = read(NODE_PIN_MIRROR_FILE, (text) => text.trim());
  if (mirror !== null && pins.node !== null && mirror !== pins.node) {
    failures.push(failure("PIN_DRIFT", `${NODE_PIN_MIRROR_FILE} must mirror ${NODE_PIN_FILE}`, pins.node, mirror));
  }

  const packageJson = read("package.json", JSON.parse);
  if (packageJson !== null) {
    const match = /^npm@(.+)$/u.exec(typeof packageJson.packageManager === "string" ? packageJson.packageManager : "");
    if (!match) {
      failures.push(failure("PIN_INVALID", "package.json packageManager must be npm@x.y.z", "npm@x.y.z", packageJson.packageManager ?? null));
    } else {
      pins.npm = exact("package.json packageManager", match[1], "npm");
    }
    if (pins.node !== null && packageJson.engines?.node !== engineRange(pins.node)) {
      failures.push(failure("ENGINES_MISMATCH", "package.json engines.node must be the exact Node pin through the next major", engineRange(pins.node), packageJson.engines?.node ?? null));
    }
    if (pins.npm !== null && packageJson.engines?.npm !== engineRange(pins.npm)) {
      failures.push(failure("ENGINES_MISMATCH", "package.json engines.npm must be the exact npm pin through the next major", engineRange(pins.npm), packageJson.engines?.npm ?? null));
    }
  }

  const lock = read("package-lock.json", JSON.parse);
  if (lock !== null) {
    const rootEntry = lock.packages?.[""];
    if (!rootEntry || !Number.isInteger(lock.lockfileVersion)) {
      failures.push(failure("LOCK_MISMATCH", "package-lock.json has no root package entry or lockfileVersion"));
    } else if (packageJson !== null) {
      for (const field of ["name", "version"]) {
        if (rootEntry[field] !== packageJson[field]) {
          failures.push(failure("LOCK_MISMATCH", `package-lock.json root ${field} differs from package.json`, packageJson[field] ?? null, rootEntry[field] ?? null));
        }
      }
      for (const engine of ["node", "npm"]) {
        if ((rootEntry.engines?.[engine] ?? null) !== (packageJson.engines?.[engine] ?? null)) {
          failures.push(failure("LOCK_MISMATCH", `package-lock.json root engines.${engine} differs from package.json`, packageJson.engines?.[engine] ?? null, rootEntry.engines?.[engine] ?? null));
        }
      }
    }
  }

  const manifest = read(GOUT_MANIFEST_FILE, JSON.parse);
  if (manifest !== null) {
    for (const tool of ["node", "npm"]) {
      if (pins[tool] !== null && manifest.toolchain?.[tool] !== pins[tool]) {
        failures.push(failure("MANIFEST_DRIFT", `${GOUT_MANIFEST_FILE} toolchain.${tool} differs from the declared pin`, pins[tool], manifest.toolchain?.[tool] ?? null));
      }
    }
  }
  return { pins, failures };
}

/** Finds an executable the way a child process would, using the given PATH. */
export function resolveOnPath(name, env = process.env, platform = process.platform) {
  const pathKey = platform === "win32"
    ? Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH"
    : "PATH";
  const extensions = platform === "win32"
    ? [...(env.PATHEXT ?? env.PathExt ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean).map((ext) => ext.toLowerCase()), ""]
    : [""];
  for (const directory of (env[pathKey] ?? "").split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(directory, name + extension);
      if (!isPathExecutable(candidate, platform)) continue;
      return candidate;
    }
  }
  return null;
}

function isPathExecutable(candidate, platform) {
  try {
    if (!statSync(candidate).isFile()) return false;
  } catch {
    return false;
  }
  if (platform === "win32") return true;
  try {
    accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Locates the npm package behind an npm or npx launcher found on PATH. */
export function locateNpmPackage(launcher) {
  let real = launcher;
  try {
    real = realpathSync(launcher);
  } catch { /* fall through to sibling layouts */ }
  const directory = path.dirname(launcher);
  const roots = [];
  if (["npm-cli.js", "npx-cli.js"].includes(path.basename(real).toLowerCase())) {
    roots.push(path.dirname(path.dirname(real)));
  }
  roots.push(path.join(directory, "node_modules", "npm"), path.join(directory, "..", "lib", "node_modules", "npm"));
  const root = roots.find((candidate) => existsSync(path.join(candidate, "bin", "npm-cli.js")));
  return root ? { root, cli: path.join(root, "bin", "npm-cli.js"), npxCli: path.join(root, "bin", "npx-cli.js") } : null;
}

function defaultProbe(file, args, env) {
  const result = spawnSync(file, args, { encoding: "utf8", env, timeout: PROBE_TIMEOUT_MS, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  return { status: result.status, stdout: result.stdout ?? "", error: result.error };
}

function probeVersion(probe, file, args, env) {
  const result = probe(file, args, env);
  if (result.error || result.status !== 0) return null;
  const version = String(result.stdout).trim().replace(/^v/u, "");
  return EXACT_VERSION.test(version) ? version : null;
}

/**
 * Compares the pins with the running Node/npm and with what a child process
 * resolves from PATH. Never throws for a mismatch; returns every finding.
 */
export function inspectToolchain({
  root = fileURLToPath(new URL("../", import.meta.url)),
  env = process.env,
  nodeVersion = process.versions.node,
  execPath = process.execPath,
  platform = process.platform,
  npmCli = null,
  probe = defaultProbe,
} = {}) {
  const { pins, failures } = readPins(root);
  const actual = {
    node: nodeVersion, nodePath: execPath, npm: null, npmCli: null, npmSource: null,
    pathNode: null, pathNodePath: null, pathNpm: null, pathNpx: null,
  };
  if (pins.node !== null && nodeVersion !== pins.node) {
    failures.push(failure("NODE_MISMATCH", "The running Node does not match the pinned Node", pins.node, nodeVersion));
  }

  const pathNpmLauncher = resolveOnPath("npm", env, platform);
  const pathNpm = pathNpmLauncher ? locateNpmPackage(pathNpmLauncher) : null;
  const explicit = npmCli ?? null;
  const viaNpm = env.npm_execpath || null;
  const primary = explicit ? { cli: explicit, source: "explicit --npm-cli" }
    : viaNpm ? { cli: viaNpm, source: "npm_execpath" }
      : pathNpm ? { cli: pathNpm.cli, source: "PATH npm" } : null;
  if (!primary || !existsSync(primary.cli)) {
    failures.push(failure("NPM_CLI_MISSING", primary
      ? `The npm CLI ${primary.cli} (${primary.source}) does not exist`
      : "No npm CLI found: not run by npm, no --npm-cli, and no npm on PATH", pins.npm, null));
  } else {
    actual.npmCli = primary.cli;
    actual.npmSource = primary.source;
    actual.npm = probeVersion(probe, execPath, [primary.cli, "--version"], env);
    if (actual.npm === null) {
      failures.push(failure("NPM_CLI_MISSING", `The npm CLI ${primary.cli} did not report a version`, pins.npm, null));
    } else if (pins.npm !== null && actual.npm !== pins.npm) {
      failures.push(failure("NPM_MISMATCH", "The running npm does not match the pinned npm", pins.npm, actual.npm));
    }
  }

  // Scripts spawn `node`, `npm` and `npx` by name. They must resolve to the pinned pair.
  const pathNode = resolveOnPath("node", env, platform);
  actual.pathNodePath = pathNode;
  if (!pathNode) {
    failures.push(failure("PATH_NODE_MISSING", "No node executable resolves on the child PATH", pins.node, null));
  } else {
    actual.pathNode = probeVersion(probe, pathNode, ["--version"], env);
    if (pins.node !== null && actual.pathNode !== pins.node) {
      failures.push(failure("PATH_NODE_MISMATCH", `Child PATH resolves node to ${pathNode}`, pins.node, actual.pathNode));
    }
  }
  if (!pathNpm) {
    if (primary?.source !== "PATH npm") {
      failures.push(failure("PATH_NPM_MISSING", "No npm resolves on the child PATH", pins.npm, null));
    }
  } else {
    actual.pathNpm = probeVersion(probe, execPath, [pathNpm.cli, "--version"], env);
    if (pins.npm !== null && actual.pathNpm !== pins.npm) {
      failures.push(failure("PATH_NPM_MISMATCH", `Child PATH resolves npm to ${pathNpm.cli}`, pins.npm, actual.pathNpm));
    }
  }
  const pathNpxLauncher = resolveOnPath("npx", env, platform);
  const pathNpx = pathNpxLauncher ? locateNpmPackage(pathNpxLauncher) : null;
  if (!pathNpx || !existsSync(pathNpx.npxCli)) {
    failures.push(failure("PATH_NPX_MISSING", "No npx resolves on the child PATH", pins.npm, null));
  } else {
    actual.pathNpx = probeVersion(probe, execPath, [pathNpx.npxCli, "--version"], env);
    if (pins.npm !== null && actual.pathNpx !== pins.npm) {
      failures.push(failure("PATH_NPX_MISMATCH", `Child PATH resolves npx to ${pathNpx.npxCli}`, pins.npm, actual.pathNpx));
    }
  }
  return { ok: failures.length === 0, pins, actual, failures };
}

export function formatReport(result) {
  const { pins, actual, failures } = result;
  const lines = [`CBM toolchain preflight: ${result.ok ? "PASS" : "FAIL"}`,
    `  expected: node ${pins.node ?? "?"} (${NODE_PIN_FILE}), npm ${pins.npm ?? "?"} (package.json packageManager)`,
    `  actual:   node ${actual.node} at ${actual.nodePath}, npm ${actual.npm ?? "unavailable"}${actual.npmSource ? ` via ${actual.npmSource}` : ""}`,
    `  child PATH: node ${actual.pathNode ?? "unavailable"}, npm ${actual.pathNpm ?? "unavailable"}, npx ${actual.pathNpx ?? "unavailable"}`];
  for (const item of failures) {
    lines.push(`  ${item.code}: ${item.message}${item.expected !== null || item.actual !== null ? ` (expected ${item.expected ?? "n/a"}, actual ${item.actual ?? "n/a"})` : ""}`);
  }
  return lines.join("\n");
}

/** Throws ToolchainMismatchError with a full expected/actual report on any mismatch. */
export function assertToolchain(options) {
  const result = inspectToolchain(options);
  if (!result.ok) throw new ToolchainMismatchError(result);
  return result;
}

function main(argv) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  if (argv.includes("--print-npm-pin")) {
    const { pins, failures } = readPins(root);
    if (failures.length || pins.npm === null) {
      console.error(formatReport({ ok: false, pins, actual: { node: process.versions.node, nodePath: process.execPath }, failures }));
      return 1;
    }
    console.log(pins.npm);
    return 0;
  }
  let json = false;
  let npmCli = null;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === "--json") json = true;
    else if (argv[index] === "--npm-cli" && argv[index + 1]) npmCli = path.resolve(argv[++index]);
    else {
      console.error("Usage: node scripts/toolchain-preflight.mjs [--npm-cli <path>] [--json] | --print-npm-pin");
      return 2;
    }
  }
  const result = inspectToolchain({ root, npmCli });
  if (json) console.log(JSON.stringify(result, null, 2));
  else (result.ok ? console.log : console.error)(formatReport(result));
  return result.ok ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = main(process.argv.slice(2));
}
