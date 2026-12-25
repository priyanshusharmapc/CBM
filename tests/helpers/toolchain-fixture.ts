import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { inspectToolchain, locateNpmPackage, resolveOnPath } from "../../scripts/toolchain-preflight.mjs";

export interface FixturePins {
  node: string;
  npm: string;
}

/** The npm CLI that resolves from the current PATH, as a child process would find it. */
export function hostNpmCli(): string {
  const launcher = resolveOnPath("npm");
  const located = launcher ? locateNpmPackage(launcher) : null;
  if (!located) throw new Error("npm must resolve on PATH to run toolchain tests");
  return located.cli;
}

/**
 * The Node/npm pair this test run is actually using. Fixture roots are pinned
 * to it, so the tests prove the comparison logic on any host, including
 * before and after the repository's own pins move.
 */
export function hostPins(): FixturePins {
  const probe = inspectToolchain({ root: path.resolve("."), npmCli: hostNpmCli() });
  if (!probe.actual.npm) throw new Error("npm did not report a version");
  return { node: process.versions.node, npm: probe.actual.npm };
}

/** Same version with the patch component raised by one. */
export function bumpPatch(version: string): string {
  const [major, minor, patch] = version.split(".").map(Number);
  return `${major}.${minor}.${(patch ?? 0) + 1}`;
}

export const engineRange = (version: string): string => `>=${version} <${Number(version.split(".")[0]) + 1}`;

/**
 * Writes the static pin sources of a synthetic repository root. The optional
 * overrides let a test introduce exactly one drift.
 */
export function writePinSources(root: string, pins: FixturePins, drift: {
  nvmrc?: string;
  nodeVersionFile?: string;
  packageManager?: string;
  engines?: { node?: string; npm?: string };
  lockEngines?: { node?: string; npm?: string };
  lockVersion?: string;
  manifest?: { node?: string; npm?: string };
} = {}): void {
  const write = (relative: string, content: string) => {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const engines = { node: engineRange(pins.node), npm: engineRange(pins.npm) };
  write(".nvmrc", `${drift.nvmrc ?? pins.node}\n`);
  write(".node-version", `${drift.nodeVersionFile ?? pins.node}\n`);
  write("package.json", JSON.stringify({
    name: "synthetic-toolchain-fixture", version: "3.1.0", type: "module",
    engines: { ...engines, ...drift.engines },
    packageManager: drift.packageManager ?? `npm@${pins.npm}`,
  }, null, 2));
  write("package-lock.json", JSON.stringify({
    name: "synthetic-toolchain-fixture", version: drift.lockVersion ?? "3.1.0", lockfileVersion: 3, requires: true,
    packages: { "": { name: "synthetic-toolchain-fixture", version: drift.lockVersion ?? "3.1.0", engines: { ...engines, ...drift.lockEngines } } },
  }, null, 2));
  write("qualification/g-out-manifest.json", JSON.stringify({
    toolchain: { node: drift.manifest?.node ?? pins.node, npm: drift.manifest?.npm ?? pins.npm },
  }, null, 2));
}
