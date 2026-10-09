import {
  SETTINGS_SCHEMA_VERSION,
  SETTING_DEFINITIONS,
  SETTING_IDS,
  assertMutableSetting,
  defaultSettingsValues,
  isSettingId,
  normalizeSettingsValues,
  settingDefinition,
  validateSettingValue,
  type SettingConstraints,
  type SettingControlKind,
  type SettingId,
  type SettingValue,
  type SettingsGroup,
  type SettingsSnapshot,
} from "./settings-schema.js";

export const SETTINGS_STORAGE_KEY =
  "chatgpt-backup-manager.settings" as const;

export interface SettingsPersistencePort {
  read(): Promise<string | null>;
  write(serialized: string): Promise<void>;
  remove(): Promise<void>;
}

export interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class WebStorageSettingsPersistence
  implements SettingsPersistencePort
{
  readonly #storage: WebStorageLike;
  readonly #key: string;

  constructor(
    storage: WebStorageLike,
    key = SETTINGS_STORAGE_KEY,
  ) {
    this.#storage = storage;
    this.#key = key;
  }

  async read(): Promise<string | null> {
    return this.#storage.getItem(this.#key);
  }

  async write(serialized: string): Promise<void> {
    this.#storage.setItem(this.#key, serialized);
  }

  async remove(): Promise<void> {
    this.#storage.removeItem(this.#key);
  }
}

export type SettingsLoadStatus =
  | "DEFAULTS"
  | "LOADED"
  | "MIGRATED"
  | "RECOVERED_DEFAULTS";

export interface SettingsLoadResult {
  readonly status: SettingsLoadStatus;
  readonly snapshot: SettingsSnapshot;
  readonly droppedKeys: readonly string[];
  readonly recoveryError: string | null;
}

export interface SettingsControlDescriptor {
  readonly id: SettingId;
  readonly group: SettingsGroup;
  readonly label: string;
  readonly description: string;
  readonly control: SettingControlKind;
  readonly visible: true;
  readonly mutable: boolean;
  readonly currentValue: SettingValue;
  readonly defaultValue: SettingValue;
  readonly constraints: SettingConstraints;
  readonly runtimeConsumer: string;
  readonly persisted: true;
  readonly restoreOnReload: true;
  readonly resetBehavior: "restore-default";
}

interface PersistedSettingsV0 {
  readonly schemaVersion: 0;
  readonly values: Readonly<Record<string, unknown>>;
}

interface PersistedSettingsV1 {
  readonly schemaVersion: typeof SETTINGS_SCHEMA_VERSION;
  readonly overrides: Readonly<Record<string, unknown>>;
}

type PersistedSettingsEnvelope =
  | PersistedSettingsV0
  | PersistedSettingsV1;

export class SettingsPersistenceError extends Error {
  readonly code:
    | "INVALID_JSON"
    | "INVALID_ENVELOPE"
    | "UNSUPPORTED_SCHEMA_VERSION";

  constructor(
    code: SettingsPersistenceError["code"],
    message: string,
  ) {
    super(message);
    this.name = "SettingsPersistenceError";
    this.code = code;
  }
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parseEnvelope(
  serialized: string,
): PersistedSettingsEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new SettingsPersistenceError(
      "INVALID_JSON",
      "persisted settings JSON could not be parsed",
    );
  }

  if (
    !isRecord(parsed) ||
    typeof parsed.schemaVersion !== "number"
  ) {
    throw new SettingsPersistenceError(
      "INVALID_ENVELOPE",
      "persisted settings envelope is invalid",
    );
  }

  if (parsed.schemaVersion === 0) {
    if (!isRecord(parsed.values)) {
      throw new SettingsPersistenceError(
        "INVALID_ENVELOPE",
        "legacy settings envelope is missing values",
      );
    }
    return {
      schemaVersion: 0,
      values: parsed.values,
    };
  }

  if (parsed.schemaVersion === SETTINGS_SCHEMA_VERSION) {
    if (!isRecord(parsed.overrides)) {
      throw new SettingsPersistenceError(
        "INVALID_ENVELOPE",
        "settings envelope is missing overrides",
      );
    }
    return {
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      overrides: parsed.overrides,
    };
  }

  throw new SettingsPersistenceError(
    "UNSUPPORTED_SCHEMA_VERSION",
    "unsupported settings schema version: " +
      String(parsed.schemaVersion),
  );
}

function cloneSettingValue(
  value: SettingValue,
): SettingValue {
  return Array.isArray(value)
    ? Object.freeze([...value])
    : value;
}

function snapshotFrom(
  values: Readonly<Record<SettingId, SettingValue>>,
): SettingsSnapshot {
  const copy = {} as Record<SettingId, SettingValue>;
  for (const id of SETTING_IDS) {
    copy[id] = cloneSettingValue(values[id]);
  }
  return Object.freeze({
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    values: Object.freeze(copy),
  });
}

function stableOverrides(
  overrides: Readonly<
    Partial<Record<SettingId, SettingValue>>
  >,
): Readonly<Record<string, SettingValue>> {
  const output: Record<string, SettingValue> = {};
  for (const id of SETTING_IDS) {
    const value = overrides[id];
    if (value !== undefined) {
      output[id] = cloneSettingValue(value);
    }
  }
  return Object.freeze(output);
}

function serializeEnvelope(
  overrides: Readonly<
    Partial<Record<SettingId, SettingValue>>
  >,
): string {
  return JSON.stringify({
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    overrides: stableOverrides(overrides),
  });
}

function normalizeLegacyValues(
  values: Readonly<Record<string, unknown>>,
): ReturnType<typeof normalizeSettingsValues> {
  const overrides: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!isSettingId(key)) {
      overrides[key] = value;
      continue;
    }
    const definition = settingDefinition(key);
    const normalized = validateSettingValue(
      definition,
      value,
    );
    if (
      JSON.stringify(normalized) !==
      JSON.stringify(definition.defaultValue)
    ) {
      overrides[key] = normalized;
    }
  }
  return normalizeSettingsValues(overrides);
}

export class SettingsStore {
  readonly #persistence: SettingsPersistencePort;
  #values: Readonly<
    Record<SettingId, SettingValue>
  > = defaultSettingsValues();
  #overrides: Readonly<
    Partial<Record<SettingId, SettingValue>>
  > = Object.freeze({});
  #loadStatus: SettingsLoadStatus = "DEFAULTS";
  #recoveryError: string | null = null;
  #mutationTail: Promise<void> =
    Promise.resolve();

  constructor(persistence: SettingsPersistencePort) {
    this.#persistence = persistence;
  }

  #enqueueMutation<T>(
    mutation: () => Promise<T>,
  ): Promise<T> {
    const result =
      this.#mutationTail.then(
        mutation,
      );
    this.#mutationTail =
      result.then(
        () => undefined,
        () => undefined,
      );
    return result;
  }

  snapshot(): SettingsSnapshot {
    return snapshotFrom(this.#values);
  }

  get loadStatus(): SettingsLoadStatus {
    return this.#loadStatus;
  }

  get recoveryError(): string | null {
    return this.#recoveryError;
  }

  async load(): Promise<SettingsLoadResult> {
    const serialized = await this.#persistence.read();
    if (serialized === null) {
      this.#values = defaultSettingsValues();
      this.#overrides = Object.freeze({});
      this.#loadStatus = "DEFAULTS";
      this.#recoveryError = null;
      return Object.freeze({
        status: this.#loadStatus,
        snapshot: this.snapshot(),
        droppedKeys: Object.freeze([]),
        recoveryError: null,
      });
    }

    let envelope: PersistedSettingsEnvelope;
    try {
      envelope = parseEnvelope(serialized);
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error(String(error));
      this.#values = defaultSettingsValues();
      this.#overrides = Object.freeze({});
      this.#loadStatus = "RECOVERED_DEFAULTS";
      this.#recoveryError = failure.message;
      return Object.freeze({
        status: this.#loadStatus,
        snapshot: this.snapshot(),
        droppedKeys: Object.freeze([]),
        recoveryError: failure.message,
      });
    }

    let normalized: ReturnType<
      typeof normalizeSettingsValues
    >;
    try {
      normalized =
        envelope.schemaVersion === 0
          ? normalizeLegacyValues(envelope.values)
          : normalizeSettingsValues(
              envelope.overrides,
            );
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error(String(error));
      this.#values = defaultSettingsValues();
      this.#overrides = Object.freeze({});
      this.#loadStatus = "RECOVERED_DEFAULTS";
      this.#recoveryError = failure.message;
      return Object.freeze({
        status: this.#loadStatus,
        snapshot: this.snapshot(),
        droppedKeys: Object.freeze([]),
        recoveryError: failure.message,
      });
    }

    const serializedNormalized =
      serializeEnvelope(
        normalized.acceptedOverrides,
      );
    const needsRewrite =
      envelope.schemaVersion === 0 ||
      normalized.droppedKeys.length > 0 ||
      serializedNormalized !== serialized;

    if (needsRewrite) {
      await this.#persistence.write(
        serializedNormalized,
      );
    }

    this.#values = normalized.values;
    this.#overrides =
      normalized.acceptedOverrides;
    this.#recoveryError = null;
    this.#loadStatus =
      needsRewrite ? "MIGRATED" : "LOADED";

    return Object.freeze({
      status: this.#loadStatus,
      snapshot: this.snapshot(),
      droppedKeys: normalized.droppedKeys,
      recoveryError: null,
    });
  }

  async set(
    id: SettingId,
    rawValue: unknown,
  ): Promise<SettingsSnapshot> {
    const definition = settingDefinition(id);
    assertMutableSetting(definition);
    const value = validateSettingValue(
      definition,
      rawValue,
    );

    return this.#enqueueMutation(
      async () => {
        const nextOverrides = {
          ...this.#overrides,
        } as Partial<Record<SettingId, SettingValue>>;

        if (
          JSON.stringify(value) ===
          JSON.stringify(definition.defaultValue)
        ) {
          delete nextOverrides[id];
        } else {
          nextOverrides[id] = value;
        }

        const normalized =
          normalizeSettingsValues(nextOverrides);
        await this.#persistence.write(
          serializeEnvelope(
            normalized.acceptedOverrides,
          ),
        );
        this.#values = normalized.values;
        this.#overrides =
          normalized.acceptedOverrides;
        this.#loadStatus = "LOADED";
        this.#recoveryError = null;
        return this.snapshot();
      },
    );
  }

  async reset(
    id: SettingId,
  ): Promise<SettingsSnapshot> {
    const definition = settingDefinition(id);
    if (!definition.mutable) {
      return this.snapshot();
    }

    return this.#enqueueMutation(
      async () => {
        const nextOverrides = {
          ...this.#overrides,
        } as Partial<Record<SettingId, SettingValue>>;
        delete nextOverrides[id];

        const normalized =
          normalizeSettingsValues(nextOverrides);
        await this.#persistence.write(
          serializeEnvelope(
            normalized.acceptedOverrides,
          ),
        );
        this.#values = normalized.values;
        this.#overrides =
          normalized.acceptedOverrides;
        this.#loadStatus = "LOADED";
        this.#recoveryError = null;
        return this.snapshot();
      },
    );
  }

  async resetAll(): Promise<SettingsSnapshot> {
    return this.#enqueueMutation(
      async () => {
        await this.#persistence.remove();
        this.#values = defaultSettingsValues();
        this.#overrides = Object.freeze({});
        this.#loadStatus = "DEFAULTS";
        this.#recoveryError = null;
        return this.snapshot();
      },
    );
  }

  controls():
    readonly SettingsControlDescriptor[] {
    return Object.freeze(
      SETTING_DEFINITIONS.map((definition) =>
        Object.freeze({
          id: definition.id,
          group: definition.group,
          label: definition.label,
          description: definition.description,
          control: definition.control,
          visible: true as const,
          mutable: definition.mutable,
          currentValue: cloneSettingValue(
            this.#values[definition.id],
          ),
          defaultValue: cloneSettingValue(
            definition.defaultValue,
          ),
          constraints: definition.constraints,
          runtimeConsumer:
            definition.runtimeConsumer,
          persisted: true as const,
          restoreOnReload: true as const,
          resetBehavior:
            definition.resetBehavior,
        }),
      ),
    );
  }
}

export class SettingsControlSurface {
  readonly #store: SettingsStore;

  constructor(store: SettingsStore) {
    this.#store = store;
  }

  model():
    readonly SettingsControlDescriptor[] {
    return this.#store.controls();
  }

  async change(
    id: SettingId,
    value: unknown,
  ): Promise<SettingsControlDescriptor> {
    await this.#store.set(id, value);
    const control = this.#store
      .controls()
      .find((candidate) => candidate.id === id);
    if (control === undefined) {
      throw new Error(
        "settings control disappeared after update: " +
          id,
      );
    }
    return control;
  }

  async reset(
    id: SettingId,
  ): Promise<SettingsControlDescriptor> {
    await this.#store.reset(id);
    const control = this.#store
      .controls()
      .find((candidate) => candidate.id === id);
    if (control === undefined) {
      throw new Error(
        "settings control disappeared after reset: " +
          id,
      );
    }
    return control;
  }
}
