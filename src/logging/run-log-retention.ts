import type {
  ArchiveFileSystem,
} from "../filesystem/file-system-access.js";
import {
  FORENSIC_RUN_RETENTION_POLICY,
  MIN_RETAINED_FORENSIC_RUNS,
  readForensicRunManifest,
} from "./forensic-logger.js";

export const RUN_LOG_RETENTION_OPTIONS = Object.freeze([
  "keep-all",
  "newest-100",
  "newest-30",
  "newest-7",
] as const);

export type RunLogRetention =
  (typeof RUN_LOG_RETENTION_OPTIONS)[number];

const SHORT_DISPLAY_ID_PREFIXES = Object.freeze([
  "archive-recovered-",
  "archive-",
  "run-full-export-",
  "run-full-",
  "run-incremental-sync-",
  "run-incremental-",
  "run-incr-",
  "run-current-thread-",
  "run-current-",
  "run-recovery-",
  "run-manual-",
  "run-",
] as const);

/**
 * Keep generated IDs identifiable in compact UI labels. The prefixes are
 * metadata, not the part a user can use to tell two runs or archives apart.
 */
export function formatShortDisplayId(id: string): string {
  const trimmed = id.trim();
  for (const prefix of SHORT_DISPLAY_ID_PREFIXES) {
    if (!trimmed.startsWith(prefix)) {
      continue;
    }
    const remainder = trimmed.slice(prefix.length);
    return (remainder.length === 0 ? trimmed : remainder).slice(
      0,
      8,
    );
  }
  return trimmed.slice(0, 8);
}

export interface RunLogRetentionRun {
  readonly runId: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly status: string;
  readonly summaryRelpath: string | null;
  readonly forensicManifestRelpath: string | null;
}

export interface RunLogRetentionEvidence {
  readonly loggerHealth:
    | "HEALTHY"
    | "DEGRADED"
    | "FAILED"
    | null;
  readonly hasUnresolvedProblems: boolean;
}

export interface RunLogRetentionResult {
  readonly policy: string;
  readonly removedRunIds: readonly string[];
  readonly failedRunIds: readonly string[];
  readonly retainedRunIds: readonly string[];
  readonly warning: string | null;
}

export interface RunLogRetentionOutcome {
  readonly runId: string;
  readonly policy: string;
  readonly removedRunIds: readonly string[];
  readonly warning: string | null;
}

export interface RunLogRetentionPlan {
  readonly policy: string;
  readonly removeCandidates: readonly string[];
  readonly protectedRunIds: readonly string[];
}

export function isRunLogRetention(
  value: unknown,
): value is RunLogRetention {
  return (
    typeof value === "string" &&
    (RUN_LOG_RETENTION_OPTIONS as readonly string[]).includes(
      value,
    )
  );
}

export function runLogRetentionLimit(
  retention: RunLogRetention,
): number | null {
  switch (retention) {
    case "keep-all":
      return null;
    case "newest-100":
      return 100;
    case "newest-30":
      return 30;
    case "newest-7":
      return 7;
  }
}

export function runLogRetentionPolicy(
  retention: RunLogRetention,
): string {
  const limit = runLogRetentionLimit(retention);
  return limit === null
    ? FORENSIC_RUN_RETENTION_POLICY
    : `retain-newest-${String(limit)}-finished-with-seven-run-floor`;
}

function safeRunDirectoryName(runId: string): boolean {
  return (
    runId !== "_activity" &&
    !runId.startsWith("_") &&
    /^[A-Za-z0-9._-]{1,128}$/.test(runId)
  );
}

function newestFirst(
  runs: readonly RunLogRetentionRun[],
): readonly RunLogRetentionRun[] {
  return [...runs].sort(
    (left, right) =>
      right.startedAt.localeCompare(left.startedAt) ||
      right.runId.localeCompare(left.runId),
  );
}

export function planRunLogRetention(input: {
  readonly retention: RunLogRetention;
  readonly runs: readonly RunLogRetentionRun[];
  readonly currentRunId: string;
  readonly protectedRunIds?: readonly string[];
}): RunLogRetentionPlan {
  const policy = runLogRetentionPolicy(input.retention);
  const protectedRunIds = new Set(
    input.protectedRunIds ?? [],
  );
  protectedRunIds.add(input.currentRunId);
  const limit = runLogRetentionLimit(input.retention);
  if (limit === null) {
    return Object.freeze({
      policy,
      removeCandidates: Object.freeze([]),
      protectedRunIds: Object.freeze(
        [...protectedRunIds],
      ),
    });
  }
  const keepCount = Math.max(
    MIN_RETAINED_FORENSIC_RUNS,
    limit,
  );
  const removeCandidates: string[] = [];
  const retained: string[] = [];
  for (
    const [index, run] of newestFirst(
      input.runs,
    ).entries()
  ) {
    const protectedByFloor = index < keepCount;
    const protectedByState =
      protectedRunIds.has(run.runId) ||
      run.endedAt === null ||
      run.status !== "COMPLETED" ||
      run.summaryRelpath === null ||
      run.forensicManifestRelpath === null;
    if (protectedByFloor || protectedByState) {
      retained.push(run.runId);
      continue;
    }
    removeCandidates.push(run.runId);
    retained.push(run.runId);
  }
  return Object.freeze({
    policy,
    removeCandidates: Object.freeze(
      removeCandidates,
    ),
    protectedRunIds: Object.freeze(
      retained,
    ),
  });
}

async function removeRunLogDirectory(
  filesystem: ArchiveFileSystem,
  runId: string,
): Promise<boolean> {
  if (!safeRunDirectoryName(runId)) {
    throw new Error("unsafe run log directory name");
  }
  const root = `_logs/${runId}`;
  if (!(await filesystem.directoryExists(root))) {
    return false;
  }
  if (filesystem.removeEmptyDirectory === undefined) {
    throw new Error(
      "filesystem cannot remove run log directories",
    );
  }
  const removeContents = async (
    directory: string,
  ): Promise<void> => {
    const entries =
      await filesystem.listDirectory(directory);
    for (const entry of entries) {
      const child = `${directory}/${entry.name}`;
      if (entry.kind === "directory") {
        await removeContents(child);
      } else {
        const removed =
          await filesystem.removeFile(child);
        if (!removed) {
          throw new Error(
            "could not remove " + child,
          );
        }
      }
    }
    const removed =
      await filesystem.removeEmptyDirectory!(
        directory,
      );
    if (!removed) {
      throw new Error(
        "could not remove " + directory,
      );
    }
  };
  await removeContents(root);
  return true;
}

export async function applyRunLogRetention(input: {
  readonly filesystem: ArchiveFileSystem;
  readonly retention: RunLogRetention;
  readonly currentRunId: string;
  readonly runs: readonly RunLogRetentionRun[];
  readonly protectedRunIds?: readonly string[];
  readonly loadEvidence?: (
    run: RunLogRetentionRun,
  ) => Promise<RunLogRetentionEvidence>;
}): Promise<RunLogRetentionResult> {
  const plan = planRunLogRetention({
    retention: input.retention,
    runs: input.runs,
    currentRunId: input.currentRunId,
    ...(input.protectedRunIds === undefined
      ? {}
      : { protectedRunIds: input.protectedRunIds }),
  });
  if (plan.removeCandidates.length === 0) {
    return Object.freeze({
      policy: plan.policy,
      removedRunIds: Object.freeze([]),
      failedRunIds: Object.freeze([]),
      retainedRunIds: plan.protectedRunIds,
      warning: null,
    });
  }
  const removed: string[] = [];
  const failed: string[] = [];
  const runById = new Map(
    input.runs.map((run) => [run.runId, run]),
  );
  for (const runId of plan.removeCandidates) {
    const run = runById.get(runId);
    if (run === undefined) {
      continue;
    }
    try {
      const evidence = input.loadEvidence
        ? await input.loadEvidence(run)
        : await (async (): Promise<RunLogRetentionEvidence> => {
            try {
              const manifest =
                await readForensicRunManifest(
                  input.filesystem,
                  runId,
                );
              return {
                loggerHealth:
                  manifest?.loggerHealth ?? null,
                hasUnresolvedProblems: false,
              };
            } catch {
              return {
                loggerHealth: null,
                hasUnresolvedProblems: false,
              };
            }
          })();
      if (
        evidence.loggerHealth !== "HEALTHY" ||
        evidence.hasUnresolvedProblems
      ) {
        continue;
      }
      const removedNow =
        await removeRunLogDirectory(
          input.filesystem,
          runId,
        );
      if (removedNow) {
        removed.push(runId);
      }
    } catch (error) {
      failed.push(runId);
      return Object.freeze({
        policy: plan.policy,
        removedRunIds: Object.freeze(removed),
        failedRunIds: Object.freeze(failed),
        retainedRunIds: Object.freeze(
          input.runs
            .map((candidate) => candidate.runId)
            .filter(
              (candidate) =>
                !removed.includes(candidate),
            ),
        ),
        warning:
          "Cleanup after run " +
          formatShortDisplayId(input.currentRunId) +
          " did not finish: " +
          (error instanceof Error
            ? error.message
            : String(error)) +
          ". Nothing else was removed.",
      });
    }
  }
  return Object.freeze({
    policy: plan.policy,
    removedRunIds: Object.freeze(removed),
    failedRunIds: Object.freeze(failed),
    retainedRunIds: Object.freeze(
      input.runs
        .map((candidate) => candidate.runId)
        .filter(
          (candidate) =>
            !removed.includes(candidate),
        ),
    ),
    warning: null,
  });
}

export async function readRunLogRetentionEvidence(
  filesystem: ArchiveFileSystem,
  runId: string,
): Promise<RunLogRetentionEvidence> {
  try {
    const manifest =
      await readForensicRunManifest(
        filesystem,
        runId,
      );
    return {
      loggerHealth:
        manifest?.state === "FINALIZED"
          ? manifest.loggerHealth
          : null,
      hasUnresolvedProblems: false,
    };
  } catch {
    return {
      loggerHealth: null,
      hasUnresolvedProblems: false,
    };
  }
}

export async function writeRunLogRetentionReceipt(
  filesystem: ArchiveFileSystem,
  input: {
    readonly runId: string;
    readonly policy: string;
    readonly removedRunIds: readonly string[];
    readonly warning: string | null;
    readonly recordedAt: string;
  },
): Promise<void> {
  if (!safeRunDirectoryName(input.runId)) {
    throw new Error("unsafe run log receipt run id");
  }
  await filesystem.writeChunks(
    `_logs/_retention/${input.runId}.json`,
    [
      new TextEncoder().encode(
        JSON.stringify(
          {
            schemaVersion: 1,
            ...input,
          },
          null,
          2,
        ) + "\n",
      ),
    ],
  );
}
