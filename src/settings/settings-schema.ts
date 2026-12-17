import {
  SUPPORTED_ARCHIVE_SCAN_SCOPES,
  type SupportedArchiveScanScope,
} from "../domain/archive-inventory.js";
import {
  LOCAL_PROCESSING_DEFAULT_CONCURRENCY,
  LOCAL_PROCESSING_MAX_CONCURRENCY,
} from "../workers/local-processing-protocol.js";
import {
  PROVIDER_REQUEST_CONCURRENCY,
} from "../scheduler/request-scheduler.js";

export const SETTINGS_SCHEMA_VERSION = 1 as const;

export const SETTINGS_GROUPS = Object.freeze([
  "acquisition",
  "processing",
  "outputs",
  "archive",
  "logging",
  "ui",
] as const);

export type SettingsGroup =
  (typeof SETTINGS_GROUPS)[number];

export const SETTING_IDS = Object.freeze([
  "acquisition.scanScopes",
  "acquisition.requestSpacingMs",
  "acquisition.jitterMaxMs",
  "acquisition.requestConcurrency",
  "acquisition.immediateRetryCount",
  "acquisition.lateRetryRounds",
  "acquisition.inventoryTimeoutMs",
  "acquisition.conversationTimeoutMs",
  "acquisition.fileTimeoutMs",
  "processing.workerConcurrency",
  "processing.bufferItems",
  "processing.bufferBytes",
  "processing.attachmentsInheritParent",
  "processing.projectSourcesSelectedOnly",
  "outputs.rawJson",
  "outputs.normalizedJson",
  "outputs.markdown",
  "outputs.docx",
  "outputs.offlineReader",
  "archive.pathProfile",
  "archive.rejectedCandidateRetention",
  "archive.verifyAfterRun",
  "archive.integrityLevel",
  "logging.forensicBaseline",
  "logging.verbosity",
  "logging.liveFilters",
  "logging.privacyDiagnostics",
  "logging.runLogRetention",
  "ui.density",
  "ui.logPanePercent",
  "ui.autoScroll",
  "ui.reducedMotion",
] as const);

export type SettingId =
  (typeof SETTING_IDS)[number];

export type SettingScalar =
  | boolean
  | number
  | string;

export type SettingValue =
  | SettingScalar
  | readonly string[];

export type SettingControlKind =
  | "checkbox"
  | "number"
  | "select"
  | "multi-select"
  | "read-only";

export interface NumberSettingConstraints {
  readonly kind: "number";
  readonly minimum: number;
  readonly maximum: number;
  readonly step: number;
  readonly integer: boolean;
}

export interface EnumSettingConstraints {
  readonly kind: "enum";
  readonly options: readonly string[];
}

export interface MultiSelectSettingConstraints {
  readonly kind: "multi-select";
  readonly options: readonly string[];
  readonly minimumItems: number;
}

export interface BooleanSettingConstraints {
  readonly kind: "boolean";
}

export type SettingConstraints =
  | NumberSettingConstraints
  | EnumSettingConstraints
  | MultiSelectSettingConstraints
  | BooleanSettingConstraints;

export interface SettingDefinition {
  readonly id: SettingId;
  readonly group: SettingsGroup;
  readonly label: string;
  readonly description: string;
  readonly control: SettingControlKind;
  readonly mutable: boolean;
  readonly defaultValue: SettingValue;
  readonly constraints: SettingConstraints;
  readonly runtimeConsumer: string;
  readonly persistence: "userscript-settings";
  readonly restoreOnReload: true;
  readonly resetBehavior: "restore-default";
  readonly optionLabels?: Readonly<Record<string, string>>;
}

export interface SettingsValues {
  readonly [key: string]: SettingValue;
}

export interface SettingsSnapshot {
  readonly schemaVersion:
    typeof SETTINGS_SCHEMA_VERSION;
  readonly values: Readonly<
    Record<SettingId, SettingValue>
  >;
}

const LOG_FILTER_OPTIONS = Object.freeze([
  "acquisition",
  "processing",
  "waiting",
  "retry",
  "cooldown",
  "filesystem",
  "transaction",
  "verification",
  "index",
  "collision",
  "semantic",
  "problem",
  "completion",
] as const);

function boolDefinition(
  input: Omit<
    SettingDefinition,
    "constraints" | "persistence" | "restoreOnReload" | "resetBehavior"
  >,
): SettingDefinition {
  return Object.freeze({
    ...input,
    constraints: Object.freeze({
      kind: "boolean" as const,
    }),
    persistence: "userscript-settings" as const,
    restoreOnReload: true as const,
    resetBehavior: "restore-default" as const,
  });
}

function numberDefinition(
  input: Omit<
    SettingDefinition,
    "constraints" | "persistence" | "restoreOnReload" | "resetBehavior"
  > & {
    readonly minimum: number;
    readonly maximum: number;
    readonly step: number;
    readonly integer?: boolean;
  },
): SettingDefinition {
  const {
    minimum,
    maximum,
    step,
    integer = true,
    ...definition
  } = input;
  return Object.freeze({
    ...definition,
    constraints: Object.freeze({
      kind: "number" as const,
      minimum,
      maximum,
      step,
      integer,
    }),
    persistence: "userscript-settings" as const,
    restoreOnReload: true as const,
    resetBehavior: "restore-default" as const,
  });
}

function enumDefinition(
  input: Omit<
    SettingDefinition,
    "constraints" | "persistence" | "restoreOnReload" | "resetBehavior"
  > & {
    readonly options: readonly string[];
  },
): SettingDefinition {
  const { options, ...definition } = input;
  return Object.freeze({
    ...definition,
    constraints: Object.freeze({
      kind: "enum" as const,
      options: Object.freeze([...options]),
    }),
    persistence: "userscript-settings" as const,
    restoreOnReload: true as const,
    resetBehavior: "restore-default" as const,
  });
}

function multiSelectDefinition(
  input: Omit<
    SettingDefinition,
    "constraints" | "persistence" | "restoreOnReload" | "resetBehavior"
  > & {
    readonly options: readonly string[];
    readonly minimumItems: number;
  },
): SettingDefinition {
  const {
    options,
    minimumItems,
    ...definition
  } = input;
  return Object.freeze({
    ...definition,
    constraints: Object.freeze({
      kind: "multi-select" as const,
      options: Object.freeze([...options]),
      minimumItems,
    }),
    persistence: "userscript-settings" as const,
    restoreOnReload: true as const,
    resetBehavior: "restore-default" as const,
  });
}

export const SETTING_DEFINITIONS: readonly SettingDefinition[] =
  Object.freeze([
    multiSelectDefinition({
      id: "acquisition.scanScopes",
      group: "acquisition",
      label: "Scan scopes",
      description:
        "Supported conversation scopes scanned by default.",
      control: "multi-select",
      mutable: true,
      defaultValue: Object.freeze([
        ...SUPPORTED_ARCHIVE_SCAN_SCOPES,
      ]),
      options: SUPPORTED_ARCHIVE_SCAN_SCOPES,
      minimumItems: 1,
      runtimeConsumer: "inventory.default-scan-scopes",
    }),
    numberDefinition({
      id: "acquisition.requestSpacingMs",
      group: "acquisition",
      label: "Minimum request spacing",
      description:
        "Minimum spacing between ordinary provider request starts.",
      control: "number",
      mutable: true,
      defaultValue: 2_000,
      minimum: 0,
      maximum: 60_000,
      step: 100,
      runtimeConsumer: "scheduler.minimum-start-spacing",
    }),
    numberDefinition({
      id: "acquisition.jitterMaxMs",
      group: "acquisition",
      label: "Jitter range",
      description:
        "Uniform extra delay in the inclusive range 0..value.",
      control: "number",
      mutable: true,
      defaultValue: 1_000,
      minimum: 0,
      maximum: 30_000,
      step: 100,
      runtimeConsumer: "scheduler.jitter",
    }),
    numberDefinition({
      id: "acquisition.requestConcurrency",
      group: "acquisition",
      label: "Request concurrency",
      description:
        "Provider-facing requests run one at a time; this value is fixed.",
      control: "read-only",
      mutable: false,
      defaultValue: PROVIDER_REQUEST_CONCURRENCY,
      minimum: PROVIDER_REQUEST_CONCURRENCY,
      maximum: PROVIDER_REQUEST_CONCURRENCY,
      step: 1,
      runtimeConsumer: "scheduler.provider-concurrency",
    }),
    numberDefinition({
      id: "acquisition.immediateRetryCount",
      group: "acquisition",
      label: "Immediate retry count",
      description:
        "Bounded immediate retries for recoverable request failures.",
      control: "number",
      mutable: true,
      defaultValue: 2,
      minimum: 0,
      maximum: 5,
      step: 1,
      runtimeConsumer: "retry.immediate-budget",
    }),
    numberDefinition({
      id: "acquisition.lateRetryRounds",
      group: "acquisition",
      label: "Late retry rounds",
      description:
        "Late-run retry rounds after immediate retry exhaustion.",
      control: "number",
      mutable: true,
      defaultValue: 1,
      minimum: 0,
      maximum: 5,
      step: 1,
      runtimeConsumer: "retry.late-rounds",
    }),
    numberDefinition({
      id: "acquisition.inventoryTimeoutMs",
      group: "acquisition",
      label: "Inventory timeout",
      description:
        "Finite timeout for inventory/request phases.",
      control: "number",
      mutable: true,
      defaultValue: 90_000,
      minimum: 5_000,
      maximum: 900_000,
      step: 1_000,
      runtimeConsumer: "scheduler.timeout.inventory",
    }),
    numberDefinition({
      id: "acquisition.conversationTimeoutMs",
      group: "acquisition",
      label: "Conversation timeout",
      description:
        "Finite timeout for conversation payload phases.",
      control: "number",
      mutable: true,
      defaultValue: 180_000,
      minimum: 5_000,
      maximum: 1_800_000,
      step: 1_000,
      runtimeConsumer: "scheduler.timeout.conversation",
    }),
    numberDefinition({
      id: "acquisition.fileTimeoutMs",
      group: "acquisition",
      label: "Attachment/source timeout",
      description:
        "Finite timeout for attachment and Project Source phases.",
      control: "number",
      mutable: true,
      defaultValue: 300_000,
      minimum: 5_000,
      maximum: 3_600_000,
      step: 1_000,
      runtimeConsumer: "scheduler.timeout.file",
    }),
    numberDefinition({
      id: "processing.workerConcurrency",
      group: "processing",
      label: "Processing concurrency",
      description:
        "Bounded local deterministic Worker concurrency.",
      control: "number",
      mutable: true,
      defaultValue: LOCAL_PROCESSING_DEFAULT_CONCURRENCY,
      minimum: 1,
      maximum: LOCAL_PROCESSING_MAX_CONCURRENCY,
      step: 1,
      runtimeConsumer: "local-processing.worker-concurrency",
    }),
    numberDefinition({
      id: "processing.bufferItems",
      group: "processing",
      label: "Buffer items",
      description:
        "Maximum queued local items retained in the bounded processing buffer.",
      control: "number",
      mutable: true,
      defaultValue: 16,
      minimum: 1,
      maximum: 256,
      step: 1,
      runtimeConsumer: "local-processing.buffer-items",
    }),
    numberDefinition({
      id: "processing.bufferBytes",
      group: "processing",
      label: "Buffer bytes",
      description:
        "Maximum bytes retained in the bounded local processing buffer.",
      control: "number",
      mutable: true,
      defaultValue: 64 * 1024 * 1024,
      minimum: 1 * 1024 * 1024,
      maximum: 512 * 1024 * 1024,
      step: 1 * 1024 * 1024,
      runtimeConsumer: "local-processing.buffer-bytes",
    }),
    boolDefinition({
      id: "processing.attachmentsInheritParent",
      group: "processing",
      label: "Attachment handling",
      description:
        "Attachments inherit parent-conversation selection by default.",
      control: "checkbox",
      mutable: true,
      defaultValue: true,
      runtimeConsumer: "selection.attachment-inheritance",
    }),
    boolDefinition({
      id: "processing.projectSourcesSelectedOnly",
      group: "processing",
      label: "Project Source handling",
      description:
        "Only explicitly selected Project Sources are included.",
      control: "checkbox",
      mutable: true,
      defaultValue: true,
      runtimeConsumer: "selection.project-source-policy",
    }),
    boolDefinition({
      id: "outputs.rawJson",
      group: "outputs",
      label: "Raw JSON",
      description:
        "Raw Conversation.json is mandatory archive evidence.",
      control: "read-only",
      mutable: false,
      defaultValue: true,
      runtimeConsumer: "outputs.raw-json",
    }),
    boolDefinition({
      id: "outputs.normalizedJson",
      group: "outputs",
      label: "Normalized JSON",
      description:
        "Normalized Conversation.json is part of the current required baseline.",
      control: "read-only",
      mutable: false,
      defaultValue: true,
      runtimeConsumer: "outputs.normalized-json",
    }),
    boolDefinition({
      id: "outputs.markdown",
      group: "outputs",
      label: "Markdown",
      description:
        "Standard and Full Fidelity Markdown are part of the current required baseline.",
      control: "read-only",
      mutable: false,
      defaultValue: true,
      runtimeConsumer: "outputs.markdown",
    }),
    boolDefinition({
      id: "outputs.docx",
      group: "outputs",
      label: "DOCX",
      description:
        "Standard and Full Fidelity DOCX are part of the current required baseline.",
      control: "read-only",
      mutable: false,
      defaultValue: true,
      runtimeConsumer: "outputs.docx",
    }),
    boolDefinition({
      id: "outputs.offlineReader",
      group: "outputs",
      label: "Offline Reader",
      description:
        "Generate the derived archive-level Offline Reader (Derived/Offline Reader/index.html) after each run that changed the archive. Switching it off stops generation; it never affects canonical outputs.",
      control: "checkbox",
      mutable: true,
      defaultValue: true,
      runtimeConsumer: "outputs.offline-reader",
    }),
    enumDefinition({
      id: "archive.pathProfile",
      group: "archive",
      label: "Path budget profile",
      description:
        "Effective path budget remains capability-derived and portable.",
      control: "read-only",
      mutable: false,
      defaultValue: "capability-derived-portable",
      options: ["capability-derived-portable"],
      runtimeConsumer: "archive.path-budget-profile",
    }),
    enumDefinition({
      id: "archive.rejectedCandidateRetention",
      group: "archive",
      label: "Rejected candidate retention",
      description:
        "Rejected candidate evidence remains preserved in the current safety baseline.",
      control: "read-only",
      mutable: false,
      defaultValue: "preserve",
      options: ["preserve"],
      runtimeConsumer: "archive.rejected-candidate-retention",
    }),
    boolDefinition({
      id: "archive.verifyAfterRun",
      group: "archive",
      label: "Verify after run",
      description:
        "Run the archive-level post-run verification pass in addition to mandatory per-object verification.",
      control: "checkbox",
      mutable: true,
      defaultValue: true,
      runtimeConsumer: "verification.post-run",
    }),
    enumDefinition({
      id: "archive.integrityLevel",
      group: "archive",
      label: "Hashing/integrity level",
      description:
        "SHA-256 is the current archive integrity baseline.",
      control: "read-only",
      mutable: false,
      defaultValue: "sha256",
      options: ["sha256"],
      runtimeConsumer: "archive.integrity-level",
    }),
    boolDefinition({
      id: "logging.forensicBaseline",
      group: "logging",
      label: "Required forensic logging baseline",
      description:
        "Required forensic logging cannot be disabled.",
      control: "read-only",
      mutable: false,
      defaultValue: true,
      runtimeConsumer: "logging.forensic-baseline",
    }),
    enumDefinition({
      id: "logging.verbosity",
      group: "logging",
      label: "Verbosity above baseline",
      description:
        "Additional human/operator detail above the required forensic baseline.",
      control: "select",
      mutable: true,
      defaultValue: "baseline",
      options: ["baseline", "verbose"],
      runtimeConsumer: "logging.verbosity",
    }),
    multiSelectDefinition({
      id: "logging.liveFilters",
      group: "logging",
      label: "Live-log filters",
      description:
        "Visible operational categories in the live log projection.",
      control: "multi-select",
      mutable: true,
      defaultValue: Object.freeze([
        ...LOG_FILTER_OPTIONS,
      ]),
      options: LOG_FILTER_OPTIONS,
      minimumItems: 1,
      runtimeConsumer: "logging.live-filters",
    }),
    enumDefinition({
      id: "logging.privacyDiagnostics",
      group: "logging",
      label: "Privacy-safe diagnostics",
      description:
        "Diagnostics exports are content-free; this setting is fixed.",
      control: "read-only",
      mutable: false,
      defaultValue: "content-free",
      options: ["content-free"],
      runtimeConsumer: "diagnostics.privacy-mode",
    }),
    enumDefinition({
      id: "logging.runLogRetention",
      group: "logging",
      label: "Run log retention",
      description:
        "Finished run logs to keep in this archive’s _logs folder. Logs for active, interrupted, failed or problem runs are always kept, and so are the 7 newest runs.",
      control: "select",
      mutable: true,
      defaultValue: "keep-all",
      options: ["keep-all", "newest-100", "newest-30", "newest-7"],
      optionLabels: {
        "keep-all": "Keep all run logs",
        "newest-100": "Keep newest 100",
        "newest-30": "Keep newest 30",
        "newest-7": "Keep newest 7",
      },
      runtimeConsumer: "logging.run-log-retention",
    }),
    enumDefinition({
      id: "ui.density",
      group: "ui",
      label: "Density",
      description:
        "Operator information density preference.",
      control: "select",
      mutable: true,
      defaultValue: "comfortable",
      options: ["comfortable", "compact"],
      runtimeConsumer: "ui.density",
    }),
    numberDefinition({
      id: "ui.logPanePercent",
      group: "ui",
      label: "Log pane size",
      description:
        "Preferred live-log pane share of the manager viewport.",
      control: "number",
      mutable: true,
      defaultValue: 35,
      minimum: 20,
      maximum: 70,
      step: 5,
      runtimeConsumer: "ui.log-pane-percent",
    }),
    boolDefinition({
      id: "ui.autoScroll",
      group: "ui",
      label: "Auto-scroll",
      description:
        "Automatically follow newly appended live-log events.",
      control: "checkbox",
      mutable: true,
      defaultValue: true,
      runtimeConsumer: "ui.auto-scroll",
    }),
    enumDefinition({
      id: "ui.reducedMotion",
      group: "ui",
      label: "Reduced motion",
      description:
        "Motion preference for this manager.",
      control: "select",
      mutable: true,
      defaultValue: "system",
      options: ["system", "reduce", "no-preference"],
      runtimeConsumer: "ui.reduced-motion",
    }),
  ]);

const DEFINITION_BY_ID = new Map(
  SETTING_DEFINITIONS.map((definition) => [
    definition.id,
    definition,
  ]),
);

if (
  DEFINITION_BY_ID.size !== SETTING_IDS.length ||
  SETTING_DEFINITIONS.length !== SETTING_IDS.length
) {
  throw new Error(
    "settings schema must define every SettingId exactly once",
  );
}

export class SettingsValidationError extends Error {
  readonly code:
    | "UNKNOWN_SETTING"
    | "IMMUTABLE_SETTING"
    | "INVALID_VALUE"
    | "UNSUPPORTED_SCHEMA_VERSION";

  constructor(
    code: SettingsValidationError["code"],
    message: string,
  ) {
    super(message);
    this.name = "SettingsValidationError";
    this.code = code;
  }
}

export function isSettingId(
  value: string,
): value is SettingId {
  return (SETTING_IDS as readonly string[]).includes(value);
}

export function settingDefinition(
  id: SettingId,
): SettingDefinition {
  const definition = DEFINITION_BY_ID.get(id);
  if (definition === undefined) {
    throw new SettingsValidationError(
      "UNKNOWN_SETTING",
      "setting is not defined: " + id,
    );
  }
  return definition;
}

function orderedMultiSelectValues(
  value: readonly string[],
  options: readonly string[],
): readonly string[] {
  const selected = new Set(value);
  return Object.freeze(
    options.filter((option) => selected.has(option)),
  );
}

export function validateSettingValue(
  definition: SettingDefinition,
  value: unknown,
): SettingValue {
  const constraints = definition.constraints;
  switch (constraints.kind) {
    case "boolean":
      if (typeof value !== "boolean") {
        break;
      }
      return value;

    case "number":
      if (
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < constraints.minimum ||
        value > constraints.maximum ||
        (constraints.integer && !Number.isSafeInteger(value)) ||
        Math.abs(
          (value - constraints.minimum) / constraints.step -
            Math.round(
              (value - constraints.minimum) / constraints.step,
            ),
        ) >
          1e-9
      ) {
        break;
      }
      return value;

    case "enum":
      if (
        typeof value !== "string" ||
        !constraints.options.includes(value)
      ) {
        break;
      }
      return value;

    case "multi-select":
      if (
        !Array.isArray(value) ||
        !value.every(
          (entry) =>
            typeof entry === "string" &&
            constraints.options.includes(entry),
        )
      ) {
        break;
      }
      {
        const normalized = orderedMultiSelectValues(
          value,
          constraints.options,
        );
        if (normalized.length < constraints.minimumItems) {
          break;
        }
        return normalized;
      }
  }

  throw new SettingsValidationError(
    "INVALID_VALUE",
    "invalid value for setting " + definition.id,
  );
}

export function assertMutableSetting(
  definition: SettingDefinition,
): void {
  if (!definition.mutable) {
    throw new SettingsValidationError(
      "IMMUTABLE_SETTING",
      "setting is read-only in the current product contract: " +
        definition.id,
    );
  }
}

export function defaultSettingsValues(): Readonly<
  Record<SettingId, SettingValue>
> {
  const values = {} as Record<SettingId, SettingValue>;
  for (const definition of SETTING_DEFINITIONS) {
    values[definition.id] = validateSettingValue(
      definition,
      definition.defaultValue,
    );
  }
  return Object.freeze(values);
}

export function normalizeSettingsValues(
  overrides: Readonly<Record<string, unknown>>,
): {
  readonly values: Readonly<
    Record<SettingId, SettingValue>
  >;
  readonly acceptedOverrides: Readonly<
    Partial<Record<SettingId, SettingValue>>
  >;
  readonly droppedKeys: readonly string[];
} {
  const values = {
    ...defaultSettingsValues(),
  } as Record<SettingId, SettingValue>;
  const acceptedOverrides: Partial<
    Record<SettingId, SettingValue>
  > = {};
  const droppedKeys: string[] = [];

  for (const [key, rawValue] of Object.entries(overrides)) {
    if (!isSettingId(key)) {
      droppedKeys.push(key);
      continue;
    }
    const definition = settingDefinition(key);
    const normalized = validateSettingValue(
      definition,
      rawValue,
    );

    if (!definition.mutable) {
      if (
        JSON.stringify(normalized) !==
        JSON.stringify(definition.defaultValue)
      ) {
        throw new SettingsValidationError(
          "IMMUTABLE_SETTING",
          "persisted override contradicts read-only setting " +
            key,
        );
      }
      continue;
    }

    values[key] = normalized;
    if (
      JSON.stringify(normalized) !==
      JSON.stringify(definition.defaultValue)
    ) {
      acceptedOverrides[key] = normalized;
    }
  }

  droppedKeys.sort((left, right) =>
    left.localeCompare(right),
  );

  return Object.freeze({
    values: Object.freeze(values),
    acceptedOverrides: Object.freeze(acceptedOverrides),
    droppedKeys: Object.freeze(droppedKeys),
  });
}

export function defaultSupportedScanScopes():
  readonly SupportedArchiveScanScope[] {
  return Object.freeze([
    ...SUPPORTED_ARCHIVE_SCAN_SCOPES,
  ]);
}
