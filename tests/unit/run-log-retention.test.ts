import { describe, expect, it } from "vitest";

import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  applyRunLogRetention,
  planRunLogRetention,
  runLogRetentionLimit,
  runLogRetentionPolicy,
  type RunLogRetentionRun,
} from "../../src/logging/run-log-retention.js";
import {
  renderRecentRunLogsSection,
  type RecentRunLogRow,
} from "../../src/bootstrap/entrypoint-archive-outputs.js";
import {
  defaultSettingsValues,
  settingDefinition,
} from "../../src/settings/settings-schema.js";
import {
  buildRuntimeSettings,
  resumeCompatibilitySettings,
  runtimeValueForSetting,
  type RuntimeSettings,
} from "../../src/settings/settings-runtime.js";
import {
  legacyRuntimeSettingsFingerprint,
} from "../../src/bootstrap/production-entrypoint.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

const encoder = new TextEncoder();

function run(
  runId: string,
  startedAt: string,
  overrides: Partial<RunLogRetentionRun> = {},
): RunLogRetentionRun {
  return {
    runId,
    startedAt,
    endedAt: "2026-12-15T10:00:00.000Z",
    status: "COMPLETED",
    summaryRelpath: `_logs/${runId}/Run Summary.md`,
    forensicManifestRelpath:
      `_logs/${runId}/run-manifest.json`,
    ...overrides,
  };
}

async function seedRunLog(
  filesystem: FileSystemAccessArchiveAdapter,
  runId: string,
): Promise<void> {
  await filesystem.writeBytes(
    `_logs/${runId}/Run Summary.md`,
    encoder.encode("run status: COMPLETED\n"),
  );
  await filesystem.writeBytes(
    `_logs/${runId}/run-manifest.json`,
    encoder.encode("{}\n"),
  );
}

describe("run log retention", () => {
  it("defaults to keep-all, exposes labels, and stays out of Resume compatibility", () => {
    const definition = settingDefinition(
      "logging.runLogRetention",
    );
    expect(definition.defaultValue).toBe("keep-all");
    expect(definition.constraints).toMatchObject({
      kind: "enum",
      options: [
        "keep-all",
        "newest-100",
        "newest-30",
        "newest-7",
      ],
    });
    expect(definition.optionLabels).toEqual({
      "keep-all": "Keep all run logs",
      "newest-100": "Keep newest 100",
      "newest-30": "Keep newest 30",
      "newest-7": "Keep newest 7",
    });
    expect(
      runtimeValueForSetting(
        buildRuntimeSettings({
          schemaVersion: 1,
          values: defaultSettingsValues(),
        }),
        "logging.runLogRetention",
      ),
    ).toBe("keep-all");

    const defaults = defaultSettingsValues();
    const keepAll = buildRuntimeSettings({
      schemaVersion: 1,
      values: defaults,
    });
    const bounded = buildRuntimeSettings({
      schemaVersion: 1,
      values: {
        ...defaults,
        "logging.runLogRetention": "newest-7",
      },
    });
    expect(
      resumeCompatibilitySettings(keepAll),
    ).toEqual(
      resumeCompatibilitySettings(bounded),
    );
    expect(
      JSON.stringify(
        resumeCompatibilitySettings(bounded),
      ),
    ).not.toContain("runLogRetention");
    const legacyLogging = {
      forensicBaseline:
        bounded.logging.forensicBaseline,
      verbosity: bounded.logging.verbosity,
      liveFilters: bounded.logging.liveFilters,
      privacyDiagnostics:
        bounded.logging.privacyDiagnostics,
    };
    const preUpgrade = {
      ...bounded,
      logging: legacyLogging,
    } as unknown as RuntimeSettings;
    expect(
      legacyRuntimeSettingsFingerprint(preUpgrade),
    ).toBe(
      legacyRuntimeSettingsFingerprint(bounded),
    );
    expect(runLogRetentionLimit("newest-7")).toBe(7);
    expect(
      runLogRetentionPolicy("keep-all"),
    ).toBe(
      "retain-all-no-automatic-pruning-with-seven-run-ui-floor",
    );
    expect(
      runLogRetentionPolicy("newest-7"),
    ).toBe(
      "retain-newest-7-finished-with-seven-run-floor",
    );
  });

  it("never removes anything for keep-all", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    await seedRunLog(filesystem, "run-old");
    const result = await applyRunLogRetention({
      filesystem,
      retention: "keep-all",
      currentRunId: "run-current",
      runs: [
        run("run-old", "2026-01-01T00:00:00.000Z"),
      ],
    });
    expect(result.removedRunIds).toEqual([]);
    expect(result.warning).toBeNull();
    await expect(
      filesystem.directoryExists("_logs/run-old"),
    ).resolves.toBe(true);
  });

  it("enforces the seven-run floor and excludes failed, problem, unhealthy, resumable, and current runs", async () => {
    const memory = new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    const runs: RunLogRetentionRun[] = [];
    for (let index = 0; index < 14; index += 1) {
      const id =
        "run-" + String(index).padStart(2, "0");
      runs.push(
        run(
          id,
          `2026-01-${String(14 - index).padStart(2, "0")}T00:00:00.000Z`,
        ),
      );
      await seedRunLog(filesystem, id);
    }
    runs[8] = run(
      "run-08",
      runs[8]!.startedAt,
      { status: "FAILED" },
    );
    runs[10] = run(
      "run-10",
      runs[10]!.startedAt,
      { status: "FAILED" },
    );
    const result = await applyRunLogRetention({
      filesystem,
      retention: "newest-7",
      currentRunId: "run-13",
      protectedRunIds: ["run-11"],
      runs,
      loadEvidence: async (candidate) => ({
        loggerHealth:
          candidate.runId === "run-09"
            ? "DEGRADED"
            : "HEALTHY",
        hasUnresolvedProblems:
          candidate.runId === "run-12",
      }),
    });
    expect(result.removedRunIds).toEqual([
      "run-07",
    ]);
    expect(result.warning).toBeNull();
    await expect(
      filesystem.directoryExists("_logs/run-07"),
    ).resolves.toBe(false);
    for (const retained of [
      "run-00",
      "run-01",
      "run-02",
      "run-03",
      "run-04",
      "run-05",
      "run-06",
      "run-08",
      "run-09",
      "run-10",
      "run-11",
      "run-12",
      "run-13",
    ]) {
      await expect(
        filesystem.directoryExists(
          `_logs/${retained}`,
        ),
      ).resolves.toBe(true);
    }
  });

  it("plans newest-100 with the seven-run floor and records cleanup failures without throwing", async () => {
    const runs = [
      run("run-a", "2026-01-01T00:00:00.000Z"),
      run("run-b", "2026-01-02T00:00:00.000Z"),
    ];
    const plan = planRunLogRetention({
      retention: "newest-100",
      currentRunId: "run-current",
      runs,
    });
    expect(plan.removeCandidates).toEqual([]);
    expect(plan.protectedRunIds).toEqual(
      expect.arrayContaining(["run-a", "run-b"]),
    );

    const memory = new MemoryFileSystemAccess();
    const base =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );
    await seedRunLog(base, "run-a");
    const failing = new Proxy(base, {
      get(target, property, receiver) {
        if (property === "removeEmptyDirectory") {
          return async () => {
            throw new Error("simulated cleanup failure");
          };
        }
        const value =
          Reflect.get(target, property, receiver);
        return typeof value === "function"
          ? value.bind(target)
          : value;
      },
    });
    const result = await applyRunLogRetention({
      filesystem: failing,
      retention: "newest-7",
      currentRunId: "run-current",
      runs: [
        run("run-a", "2026-01-01T00:00:00.000Z"),
        run("run-b", "2026-01-02T00:00:00.000Z"),
        run("run-c", "2026-01-03T00:00:00.000Z"),
        run("run-d", "2026-01-04T00:00:00.000Z"),
        run("run-e", "2026-01-05T00:00:00.000Z"),
        run("run-f", "2026-01-06T00:00:00.000Z"),
        run("run-g", "2026-01-07T00:00:00.000Z"),
        run("run-h", "2026-01-08T00:00:00.000Z"),
      ],
      loadEvidence: async () => ({
        loggerHealth: "HEALTHY",
        hasUnresolvedProblems: false,
      }),
    });
    expect(result.removedRunIds).toEqual([]);
    expect(result.failedRunIds).toEqual(["run-a"]);
    expect(result.warning).toContain(
      "did not finish",
    );
    await expect(
      base.directoryExists("_logs/run-a"),
    ).resolves.toBe(true);
  });
});

interface FakeElement {
  className: string;
  textContent: string;
  dataset: Record<string, string>;
  tabIndex: number;
  children: FakeElement[];
  append: (...nodes: FakeElement[]) => void;
  replaceChildren: (...nodes: FakeElement[]) => void;
}

function fakeElement(): FakeElement {
  return {
    className: "",
    textContent: "",
    dataset: {},
    tabIndex: 0,
    children: [],
    append(...nodes: FakeElement[]): void {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes: FakeElement[]): void {
      this.children = [...nodes];
    },
  };
}

function fakeDocument(): Document {
  return {
    createElement: () => fakeElement(),
  } as unknown as Document;
}

function findByClass(
  node: FakeElement,
  className: string,
): FakeElement[] {
  return [
    ...(node.className === className ? [node] : []),
    ...node.children.flatMap((child) =>
      findByClass(child, className),
    ),
  ];
}

function recentRun(
  overrides: Partial<RecentRunLogRow> = {},
): RecentRunLogRow {
  return {
    runId: "run-full-7b92c1d0-e29b-41d4-a716-446655440000",
    mode: "full-export",
    startedAt: "2026-12-15T10:00:00.000Z",
    endedAt: "2026-12-15T10:05:00.000Z",
    status: "COMPLETED",
    summaryRelpath:
      "_logs/run-full-7b92c1d0-e29b-41d4-a716-446655440000/Run Summary.md",
    forensicManifestRelpath:
      "_logs/run-full-7b92c1d0-e29b-41d4-a716-446655440000/run-manifest.json",
    ...overrides,
  };
}

async function renderRecentRunDetail(input: {
  readonly runs: readonly RecentRunLogRow[];
  readonly retention: "keep-all" | "newest-100" | "newest-30" | "newest-7";
  readonly retentionOutcome?: {
    readonly runId: string;
    readonly policy: string;
    readonly removedRunIds: readonly string[];
    readonly warning: string | null;
  } | null;
  readonly summaryFileExists?: boolean;
  readonly checkedPaths?: string[];
}): Promise<string> {
  const section = fakeElement();
  await renderRecentRunLogsSection({
    doc: fakeDocument(),
    section: section as unknown as HTMLElement,
    runs: input.runs,
    retention: input.retention,
    retentionOutcome: input.retentionOutcome ?? null,
    summaryFileExists: async (summaryRelpath) => {
      input.checkedPaths?.push(summaryRelpath);
      return input.summaryFileExists ?? false;
    },
  });
  const details = findByClass(section, "problem-meta");
  expect(details).toHaveLength(input.runs.length);
  return details
    .map((detail) => detail.textContent)
    .join("\n");
}

describe("recent run log attribution", () => {
  it("keeps timestamps and reports a missing local file under keep-all", async () => {
    const checkedPaths: string[] = [];
    const entry = recentRun();
    const detail = await renderRecentRunDetail({
      runs: [entry],
      retention: "keep-all",
      checkedPaths,
    });

    expect(checkedPaths).toEqual([entry.summaryRelpath]);
    expect(detail).toContain("started ");
    expect(detail).toContain("ended ");
    expect(detail).toContain(
      "local log file not found in _logs",
    );
    expect(detail).not.toContain(
      "log removed by retention setting",
    );
    expect(detail.split(" · ").slice(-1)[0]).toBe(
      "local log file not found in _logs",
    );
  });

  it("treats an unbound summary as a missing local log rather than a retention removal", async () => {
    const detail = await renderRecentRunDetail({
      runs: [
        recentRun({
          summaryRelpath: null,
          forensicManifestRelpath: null,
        }),
      ],
      retention: "newest-7",
    });

    expect(detail).toContain("started ");
    expect(detail).toContain("ended ");
    expect(detail).toContain(
      "local log file not found in _logs",
    );
    expect(detail).not.toContain(
      "log removed by retention setting",
    );
  });

  it("never blames retention for protected run states under bounded retention", async () => {
    for (const status of [
      "FAILED",
      "INTERRUPTED",
      "PARTIAL",
    ]) {
      const detail = await renderRecentRunDetail({
        runs: [recentRun({ status })],
        retention: "newest-7",
      });
      expect(detail).toContain("started ");
      expect(detail).toContain("ended ");
      expect(detail).toContain(
        "local log file not found in _logs",
      );
      expect(detail).not.toContain(
        "log removed by retention setting",
      );
    }
  });

  it("keeps timestamps and identifies logs explicitly removed by the last retention pass", async () => {
    const entry = recentRun();
    const detail = await renderRecentRunDetail({
      runs: [entry],
      retention: "newest-7",
      retentionOutcome: {
        runId: "run-full-current",
        policy: "retain-newest-7-finished-with-seven-run-floor",
        removedRunIds: [entry.runId],
        warning: null,
      },
    });

    expect(detail).toContain("started ");
    expect(detail).toContain("ended ");
    expect(detail).toContain(
      "log removed by retention setting",
    );
    expect(detail).not.toContain(
      "local log file not found in _logs",
    );
  });

  it("attributes a missing summary to bounded retention only for an eligible finalized completed run", async () => {
    const detail = await renderRecentRunDetail({
      runs: [recentRun()],
      retention: "newest-7",
    });

    expect(detail).toContain("started ");
    expect(detail).toContain("ended ");
    expect(detail).toContain(
      "log removed by retention setting",
    );
    expect(detail).not.toContain(
      "local log file not found in _logs",
    );
  });
});
