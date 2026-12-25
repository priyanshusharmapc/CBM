export interface ToolchainFailure {
  code: string;
  message: string;
  expected: string | null;
  actual: string | null;
}

export interface ToolchainPins {
  node: string | null;
  npm: string | null;
}

export interface ToolchainActual {
  node: string;
  nodePath: string;
  npm: string | null;
  npmCli: string | null;
  npmSource: string | null;
  pathNode: string | null;
  pathNodePath: string | null;
  pathNpm: string | null;
  pathNpx: string | null;
}

export interface ToolchainInspection {
  ok: boolean;
  pins: ToolchainPins;
  actual: ToolchainActual;
  failures: ToolchainFailure[];
}

export interface ProbeResult {
  status: number | null;
  stdout: string;
  error?: unknown;
}

export interface InspectToolchainOptions {
  root?: string;
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>;
  nodeVersion?: string;
  execPath?: string;
  platform?: string;
  npmCli?: string | null;
  probe?: (file: string, args: string[], env: unknown) => ProbeResult;
}

export const NODE_PIN_FILE: string;
export const NODE_PIN_MIRROR_FILE: string;
export const GOUT_MANIFEST_FILE: string;
export class ToolchainMismatchError extends Error {
  result: ToolchainInspection;
}
export function readPins(root: string): { pins: ToolchainPins; failures: ToolchainFailure[] };
export function resolveOnPath(name: string, env?: Record<string, string | undefined>, platform?: string): string | null;
export function locateNpmPackage(launcher: string): { root: string; cli: string; npxCli: string } | null;
export function inspectToolchain(options?: InspectToolchainOptions): ToolchainInspection;
export function formatReport(result: ToolchainInspection): string;
export function assertToolchain(options?: InspectToolchainOptions): ToolchainInspection;
