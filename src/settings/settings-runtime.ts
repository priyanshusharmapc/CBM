import {
  type SupportedArchiveScanScope,
} from "../domain/archive-inventory.js";
import {
  PROVIDER_REQUEST_CONCURRENCY,
} from "../scheduler/request-scheduler.js";
import {
  DEFAULT_RETRY_POLICY,
  RETRY_POLICY_VERSION,
  type RetryPolicy,
} from "../scheduler/retry-policy.js";
import {
  REQUEST_TIMING_POLICY_VERSION,
  type RequestTimingPolicy,
} from "../scheduler/request-timing.js";
import type {
  LocalProcessingPoolOptions,
} from "../workers/local-processing-pool.js";
import type {
  SettingId,
  SettingValue,
  SettingsSnapshot,
} from "./settings-schema.js";

export interface AcquisitionRuntimeSettings {
  readonly scanScopes:
    readonly SupportedArchiveScanScope[];
  readonly requestSpacingMs: number;
  readonly jitterMaxMs: number;
  readonly requestConcurrency:
    typeof PROVIDER_REQUEST_CONCURRENCY;
  readonly immediateRetryCount: number;
  readonly lateRetryRounds: number;
  readonly inventoryTimeoutMs: number;
  readonly conversationTimeoutMs: number;
  readonly fileTimeoutMs: number;
}

export interface ProcessingRuntimeSettings {
  readonly workerConcurrency: number;
  readonly bufferItems: number;
  readonly bufferBytes: number;
  readonly attachmentsInheritParent: boolean;
  readonly projectSourcesSelectedOnly: boolean;
}

export interface OutputRuntimeSettings {
  readonly rawJson: true;
  readonly normalizedJson: true;
  readonly markdown: true;
  readonly docx: true;
  readonly offlineReader: boolean;
}

export interface ArchiveRuntimeSettings {
  readonly pathProfile:
    "capability-derived-portable";
  readonly rejectedCandidateRetention: "preserve";
  readonly verifyAfterRun: boolean;
  readonly integrityLevel: "sha256";
}

export interface LoggingRuntimeSettings {
  readonly forensicBaseline: true;
  readonly verbosity: "baseline" | "verbose";
  readonly liveFilters: readonly string[];
  readonly privacyDiagnostics: "content-free";
  readonly runLogRetention:
    | "keep-all"
    | "newest-100"
    | "newest-30"
    | "newest-7";
}

export interface UiRuntimeSettings {
  readonly density: "comfortable" | "compact";
  readonly logPanePercent: number;
  readonly autoScroll: boolean;
  readonly reducedMotion:
    | "system"
    | "reduce"
    | "no-preference";
}

export interface RuntimeSettings {
  readonly acquisition: AcquisitionRuntimeSettings;
  readonly processing: ProcessingRuntimeSettings;
  readonly outputs: OutputRuntimeSettings;
  readonly archive: ArchiveRuntimeSettings;
  readonly logging: LoggingRuntimeSettings;
  readonly ui: UiRuntimeSettings;
}

export const RESUME_COMPATIBILITY_SETTINGS_VERSION =
  "resume-compatibility-settings-1" as const;

export interface ResumeCompatibilitySettings {
  readonly version:
    typeof RESUME_COMPATIBILITY_SETTINGS_VERSION;
  readonly acquisition: {
    readonly scanScopes:
      readonly SupportedArchiveScanScope[];
  };
  readonly processing: {
    readonly attachmentsInheritParent: boolean;
    readonly projectSourcesSelectedOnly: boolean;
  };
  readonly archive: {
    readonly verifyAfterRun: boolean;
  };
}

function valueFor(
  snapshot: SettingsSnapshot,
  id: SettingId,
): SettingValue {
  return snapshot.values[id];
}

function numberFor(
  snapshot: SettingsSnapshot,
  id: SettingId,
): number {
  const value = valueFor(snapshot, id);
  if (typeof value !== "number") {
    throw new Error(
      "settings runtime binding expected number for " +
        id,
    );
  }
  return value;
}

function booleanFor(
  snapshot: SettingsSnapshot,
  id: SettingId,
): boolean {
  const value = valueFor(snapshot, id);
  if (typeof value !== "boolean") {
    throw new Error(
      "settings runtime binding expected boolean for " +
        id,
    );
  }
  return value;
}

function stringFor(
  snapshot: SettingsSnapshot,
  id: SettingId,
): string {
  const value = valueFor(snapshot, id);
  if (typeof value !== "string") {
    throw new Error(
      "settings runtime binding expected string for " +
        id,
    );
  }
  return value;
}

function stringsFor(
  snapshot: SettingsSnapshot,
  id: SettingId,
): readonly string[] {
  const value = valueFor(snapshot, id);
  if (
    !Array.isArray(value) ||
    !value.every((entry) => typeof entry === "string")
  ) {
    throw new Error(
      "settings runtime binding expected string[] for " +
        id,
    );
  }
  return Object.freeze([...value]);
}

function literal<T extends string>(
  value: string,
  allowed: readonly T[],
  id: SettingId,
): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new Error(
      "settings runtime binding received unsupported value for " +
        id,
    );
  }
  return value as T;
}

export function buildRuntimeSettings(
  snapshot: SettingsSnapshot,
): RuntimeSettings {
  const requestConcurrency = numberFor(
    snapshot,
    "acquisition.requestConcurrency",
  );
  if (
    requestConcurrency !==
    PROVIDER_REQUEST_CONCURRENCY
  ) {
    throw new Error(
      "settings request concurrency contradicts T023 scheduler concurrency",
    );
  }

  const scanScopes = stringsFor(
    snapshot,
    "acquisition.scanScopes",
  ) as readonly SupportedArchiveScanScope[];

  return Object.freeze({
    acquisition: Object.freeze({
      scanScopes,
      requestSpacingMs: numberFor(
        snapshot,
        "acquisition.requestSpacingMs",
      ),
      jitterMaxMs: numberFor(
        snapshot,
        "acquisition.jitterMaxMs",
      ),
      requestConcurrency:
        PROVIDER_REQUEST_CONCURRENCY,
      immediateRetryCount: numberFor(
        snapshot,
        "acquisition.immediateRetryCount",
      ),
      lateRetryRounds: numberFor(
        snapshot,
        "acquisition.lateRetryRounds",
      ),
      inventoryTimeoutMs: numberFor(
        snapshot,
        "acquisition.inventoryTimeoutMs",
      ),
      conversationTimeoutMs: numberFor(
        snapshot,
        "acquisition.conversationTimeoutMs",
      ),
      fileTimeoutMs: numberFor(
        snapshot,
        "acquisition.fileTimeoutMs",
      ),
    }),
    processing: Object.freeze({
      workerConcurrency: numberFor(
        snapshot,
        "processing.workerConcurrency",
      ),
      bufferItems: numberFor(
        snapshot,
        "processing.bufferItems",
      ),
      bufferBytes: numberFor(
        snapshot,
        "processing.bufferBytes",
      ),
      attachmentsInheritParent: booleanFor(
        snapshot,
        "processing.attachmentsInheritParent",
      ),
      projectSourcesSelectedOnly: booleanFor(
        snapshot,
        "processing.projectSourcesSelectedOnly",
      ),
    }),
    outputs: Object.freeze({
      rawJson: booleanFor(
        snapshot,
        "outputs.rawJson",
      ) as true,
      normalizedJson: booleanFor(
        snapshot,
        "outputs.normalizedJson",
      ) as true,
      markdown: booleanFor(
        snapshot,
        "outputs.markdown",
      ) as true,
      docx: booleanFor(
        snapshot,
        "outputs.docx",
      ) as true,
      offlineReader: booleanFor(
        snapshot,
        "outputs.offlineReader",
      ),
    }),
    archive: Object.freeze({
      pathProfile: literal(
        stringFor(snapshot, "archive.pathProfile"),
        ["capability-derived-portable"],
        "archive.pathProfile",
      ),
      rejectedCandidateRetention: literal(
        stringFor(
          snapshot,
          "archive.rejectedCandidateRetention",
        ),
        ["preserve"],
        "archive.rejectedCandidateRetention",
      ),
      verifyAfterRun: booleanFor(
        snapshot,
        "archive.verifyAfterRun",
      ),
      integrityLevel: literal(
        stringFor(
          snapshot,
          "archive.integrityLevel",
        ),
        ["sha256"],
        "archive.integrityLevel",
      ),
    }),
    logging: Object.freeze({
      forensicBaseline: booleanFor(
        snapshot,
        "logging.forensicBaseline",
      ) as true,
      verbosity: literal(
        stringFor(snapshot, "logging.verbosity"),
        ["baseline", "verbose"],
        "logging.verbosity",
      ),
      liveFilters: stringsFor(
        snapshot,
        "logging.liveFilters",
      ),
      privacyDiagnostics: literal(
        stringFor(
          snapshot,
          "logging.privacyDiagnostics",
        ),
        ["content-free"],
        "logging.privacyDiagnostics",
      ),
      runLogRetention: literal(
        stringFor(
          snapshot,
          "logging.runLogRetention",
        ),
        ["keep-all", "newest-100", "newest-30", "newest-7"],
        "logging.runLogRetention",
      ),
    }),
    ui: Object.freeze({
      density: literal(
        stringFor(snapshot, "ui.density"),
        ["comfortable", "compact"],
        "ui.density",
      ),
      logPanePercent: numberFor(
        snapshot,
        "ui.logPanePercent",
      ),
      autoScroll: booleanFor(
        snapshot,
        "ui.autoScroll",
      ),
      reducedMotion: literal(
        stringFor(snapshot, "ui.reducedMotion"),
        ["system", "reduce", "no-preference"],
        "ui.reducedMotion",
      ),
    }),
  });
}

export function resumeCompatibilitySettings(
  runtime: RuntimeSettings,
): ResumeCompatibilitySettings {
  const scanScopes =
    Object.freeze(
      [...runtime.acquisition.scanScopes]
        .sort(),
    ) as readonly SupportedArchiveScanScope[];
  return Object.freeze({
    version:
      RESUME_COMPATIBILITY_SETTINGS_VERSION,
    acquisition: Object.freeze({
      scanScopes,
    }),
    processing: Object.freeze({
      attachmentsInheritParent:
        runtime.processing
          .attachmentsInheritParent,
      projectSourcesSelectedOnly:
        runtime.processing
          .projectSourcesSelectedOnly,
    }),
    archive: Object.freeze({
      verifyAfterRun:
        runtime.archive.verifyAfterRun,
    }),
  });
}

export function runtimeValueForSetting(
  runtime: RuntimeSettings,
  id: SettingId,
): SettingValue {
  switch (id) {
    case "acquisition.scanScopes":
      return runtime.acquisition.scanScopes;
    case "acquisition.requestSpacingMs":
      return runtime.acquisition.requestSpacingMs;
    case "acquisition.jitterMaxMs":
      return runtime.acquisition.jitterMaxMs;
    case "acquisition.requestConcurrency":
      return runtime.acquisition.requestConcurrency;
    case "acquisition.immediateRetryCount":
      return runtime.acquisition.immediateRetryCount;
    case "acquisition.lateRetryRounds":
      return runtime.acquisition.lateRetryRounds;
    case "acquisition.inventoryTimeoutMs":
      return runtime.acquisition.inventoryTimeoutMs;
    case "acquisition.conversationTimeoutMs":
      return runtime.acquisition.conversationTimeoutMs;
    case "acquisition.fileTimeoutMs":
      return runtime.acquisition.fileTimeoutMs;
    case "processing.workerConcurrency":
      return runtime.processing.workerConcurrency;
    case "processing.bufferItems":
      return runtime.processing.bufferItems;
    case "processing.bufferBytes":
      return runtime.processing.bufferBytes;
    case "processing.attachmentsInheritParent":
      return runtime.processing.attachmentsInheritParent;
    case "processing.projectSourcesSelectedOnly":
      return runtime.processing.projectSourcesSelectedOnly;
    case "outputs.rawJson":
      return runtime.outputs.rawJson;
    case "outputs.normalizedJson":
      return runtime.outputs.normalizedJson;
    case "outputs.markdown":
      return runtime.outputs.markdown;
    case "outputs.docx":
      return runtime.outputs.docx;
    case "outputs.offlineReader":
      return runtime.outputs.offlineReader;
    case "archive.pathProfile":
      return runtime.archive.pathProfile;
    case "archive.rejectedCandidateRetention":
      return runtime.archive.rejectedCandidateRetention;
    case "archive.verifyAfterRun":
      return runtime.archive.verifyAfterRun;
    case "archive.integrityLevel":
      return runtime.archive.integrityLevel;
    case "logging.forensicBaseline":
      return runtime.logging.forensicBaseline;
    case "logging.verbosity":
      return runtime.logging.verbosity;
    case "logging.liveFilters":
      return runtime.logging.liveFilters;
    case "logging.privacyDiagnostics":
      return runtime.logging.privacyDiagnostics;
    case "logging.runLogRetention":
      return runtime.logging.runLogRetention;
    case "ui.density":
      return runtime.ui.density;
    case "ui.logPanePercent":
      return runtime.ui.logPanePercent;
    case "ui.autoScroll":
      return runtime.ui.autoScroll;
    case "ui.reducedMotion":
      return runtime.ui.reducedMotion;
  }
}

export function retryPolicyFromSettings(
  runtime: RuntimeSettings,
): RetryPolicy {
  return Object.freeze({
    version: RETRY_POLICY_VERSION,
    immediateRetryCount:
      runtime.acquisition.immediateRetryCount,
    lateRetryRounds:
      runtime.acquisition.lateRetryRounds,
    default429CooldownMs:
      DEFAULT_RETRY_POLICY.default429CooldownMs,
    lateRetryDelayMs:
      DEFAULT_RETRY_POLICY.lateRetryDelayMs,
  });
}

export function requestTimingPolicyFromSettings(
  runtime: RuntimeSettings,
): RequestTimingPolicy {
  return Object.freeze({
    version: REQUEST_TIMING_POLICY_VERSION,
    minimumStartSpacingMs:
      runtime.acquisition.requestSpacingMs,
    jitterMaxMs:
      runtime.acquisition.jitterMaxMs,
    phaseTimeouts: Object.freeze({
      inventoryMs:
        runtime.acquisition.inventoryTimeoutMs,
      conversationMs:
        runtime.acquisition.conversationTimeoutMs,
      fileMs:
        runtime.acquisition.fileTimeoutMs,
    }),
    adaptiveSlowdownMaxLevel: 4,
    slowRequestFraction: 0.8,
  });
}

export function localProcessingPoolOptionsFromSettings(
  runtime: RuntimeSettings,
): LocalProcessingPoolOptions {
  return Object.freeze({
    concurrency: runtime.processing.workerConcurrency,
    bufferItems: runtime.processing.bufferItems,
    bufferBytes: runtime.processing.bufferBytes,
  });
}

export function attachmentSelectedBySettings(
  runtime: RuntimeSettings,
  parentConversationSelected: boolean,
  explicitlySelected: boolean,
): boolean {
  return (
    explicitlySelected ||
    (runtime.processing.attachmentsInheritParent &&
      parentConversationSelected)
  );
}

export function projectSourceSelectedBySettings(
  runtime: RuntimeSettings,
  projectSelected: boolean,
  explicitlySelected: boolean,
): boolean {
  return runtime.processing.projectSourcesSelectedOnly
    ? explicitlySelected
    : explicitlySelected || projectSelected;
}

