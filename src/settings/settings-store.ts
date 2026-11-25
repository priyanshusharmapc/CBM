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

const mutationTails =
  new WeakMap<object, Promise<void>>();
const storageKeyScopes =
  new Map<string, object>();
const portMutationScopes =
  new WeakMap<SettingsPersistencePort, object>();
const portLockNames =
  new WeakMap<SettingsPersistencePort, string>();

function scopeForStorageKey(
  key: string,
): object {
  const existing =
    storageKeyScopes.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const created = Object.freeze({});
  storageKeyScopes.set(key, created);
  return created;
}

function bindPersistenceScope(
  port: SettingsPersistencePort,
  key: string,
): void {
  portMutationScopes.set(
    port,
    scopeForStorageKey(key),
  );
  portLockNames.set(port, key);
}

function mutationScopeFor(
  port: SettingsPersistencePort,
): object {
  return (
    portMutationScopes.get(port) ?? port
  );
}

function lockNameFor(
  port: SettingsPersistencePort,
): string | null {
  return portLockNames.get(port) ?? null;
}

interface DurableLockManager {
  request<T>(
    name: string,
    callback: () => Promise<T>,
  ): Promise<T>;
}

function durableLockManager():
  DurableLockManager | null {
  const candidate: unknown =
    globalThis.navigator;
  if (
    typeof candidate !== "object" ||
    candidate === null ||
    !("locks" in candidate)
  ) {
    return null;
  }
  const locks: unknown = candidate.locks;
  if (
    typeof locks !== "object" ||
    locks === null ||
    !("request" in locks) ||
    typeof locks.request !== "function"
  ) {
    return null;
  }
  return locks as DurableLockManager;
}

function withDurableLock<T>(
  name: string | null,
  mutation: () => Promise<T>,
): Promise<T> {
  if (name === null) {
    return mutation();
  }
  const locks = durableLockManager();
  if (locks === null) {
    return mutation();
  }
  return locks.request(name, mutation);
}

function enqueueSharedMutation<T>(
  port: SettingsPersistencePort,
  mutation: () => Promise<T>,
): Promise<T> {
  const scope = mutationScopeFor(port);
  const tail =
    mutationTails.get(scope) ??
    Promise.resolve();
  const result = tail.then(() =>
    withDurableLock(
      lockNameFor(port),
      mutation,
    ),
  );
  mutationTails.set(
    scope,
    result.then(
      () => undefined,
      () => undefined,
    ),
  );
  return result;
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
    bindPersistenceScope(this, key);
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

type SettingsMergeBase =
  | { readonly kind: "empty" }
  | { readonly kind: "invalid" }
  | {
      readonly kind: "overrides";
      readonly overrides: Partial<
        Record<SettingId, SettingValue>
      >;
    };

function copyOverrides(
  overrides: Partial<
    Record<SettingId, SettingValue>
  >,
): Partial<Record<SettingId, SettingValue>> {
  const copy: Partial<
    Record<SettingId, SettingValue>
  > = {};
  for (const id of SETTING_IDS) {
    const value = overrides[id];
    if (value !== undefined) {
      copy[id] = cloneSettingValue(value);
    }
  }
  return copy;
}

async function readMergeBase(
  port: SettingsPersistencePort,
): Promise<SettingsMergeBase> {
  const serialized = await port.read();
  if (serialized === null) {
    return { kind: "empty" };
  }
  try {
    const envelope = parseEnvelope(serialized);
    const normalized =
      envelope.schemaVersion === 0
        ? normalizeLegacyValues(envelope.values)
        : normalizeSettingsValues(
            envelope.overrides,
          );
    return {
      kind: "overrides",
      overrides: copyOverrides(
        normalized.acceptedOverrides,
      ),
    };
  } catch {
    return { kind: "invalid" };
  }
}

function mergeUntouchedOverrides(
  latest: Partial<
    Record<SettingId, SettingValue>
  >,
  touched: ReadonlySet<SettingId>,
  intended: Partial<
    Record<SettingId, SettingValue>
  >,
): Partial<Record<SettingId, SettingValue>> {
  const merged = copyOverrides(latest);
  for (const id of SETTING_IDS) {
    if (!touched.has(id)) {
      continue;
    }
    const value = intended[id];
    if (value === undefined) {
      delete merged[id];
    } else {
      merged[id] = cloneSettingValue(value);
    }
  }
  return merged;
}

export class SettingsStore {
  readonly #persistence: SettingsPersistencePort;
  #values: Readonly<
    Record<SettingId, SettingValue>
  > = defaultSettingsValues();
  #loadStatus: SettingsLoadStatus = "DEFAULTS";
  #recoveryError: string | null = null;

  constructor(persistence: SettingsPersistencePort) {
    this.#persistence = persistence;
  }

  #enqueueMutation<T>(
    mutation: () => Promise<T>,
  ): Promise<T> {
    return enqueueSharedMutation(
      this.#persistence,
      mutation,
    );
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
    return this.#enqueueMutation(() =>
      this.#loadFromPort(),
    );
  }

  async #loadFromPort(): Promise<SettingsLoadResult> {
    const serialized =
      await this.#persistence.read();
    if (serialized === null) {
      this.#values = defaultSettingsValues();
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
      return this.#recoverDefaults(error);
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
      return this.#recoverDefaults(error);
    }

    const serializedNormalized =
      serializeEnvelope(
        normalized.acceptedOverrides,
      );
    const needsRewrite =
      envelope.schemaVersion === 0 ||
      normalized.droppedKeys.length > 0 ||
      serializedNormalized !== serialized;
    const droppedKeys =
      normalized.droppedKeys;

    if (needsRewrite) {
      const latest = await readMergeBase(
        this.#persistence,
      );
      if (latest.kind === "invalid") {
        return this.#recoverDefaults(
          new SettingsPersistenceError(
            "INVALID_ENVELOPE",
            "persisted settings envelope is invalid",
          ),
        );
      }
      const touched = new Set<SettingId>(
        SETTING_IDS.filter(
          (id) =>
            normalized.acceptedOverrides[id] !==
            undefined,
        ),
      );
      const merged =
        mergeUntouchedOverrides(
          latest.kind === "overrides"
            ? latest.overrides
            : {},
          touched,
          normalized.acceptedOverrides,
        );
      normalized = normalizeSettingsValues(
        merged,
      );
      await this.#persistence.write(
        serializeEnvelope(
          normalized.acceptedOverrides,
        ),
      );
    }

    this.#values = normalized.values;
    this.#recoveryError = null;
    this.#loadStatus =
      needsRewrite ? "MIGRATED" : "LOADED";

    return Object.freeze({
      status: this.#loadStatus,
      snapshot: this.snapshot(),
      droppedKeys,
      recoveryError: null,
    });
  }

  #recoverDefaults(
    error: unknown,
  ): SettingsLoadResult {
    const failure =
      error instanceof Error
        ? error
        : new Error(String(error));
    this.#values = defaultSettingsValues();
    this.#loadStatus = "RECOVERED_DEFAULTS";
    this.#recoveryError = failure.message;
    return Object.freeze({
      status: this.#loadStatus,
      snapshot: this.snapshot(),
      droppedKeys: Object.freeze([]),
      recoveryError: failure.message,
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
        const latest = await readMergeBase(
          this.#persistence,
        );
        const base =
          latest.kind === "overrides"
            ? latest.overrides
            : {};
        const intended: Partial<
          Record<SettingId, SettingValue>
        > = {};
        if (
          JSON.stringify(value) !==
          JSON.stringify(definition.defaultValue)
        ) {
          intended[id] = value;
        }
        const normalized =
          normalizeSettingsValues(
            mergeUntouchedOverrides(
              base,
              new Set<SettingId>([id]),
              intended,
            ),
          );
        await this.#persistence.write(
          serializeEnvelope(
            normalized.acceptedOverrides,
          ),
        );
        this.#values = normalized.values;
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
        const latest = await readMergeBase(
          this.#persistence,
        );
        const base =
          latest.kind === "overrides"
            ? latest.overrides
            : {};
        const normalized =
          normalizeSettingsValues(
            mergeUntouchedOverrides(
              base,
              new Set<SettingId>([id]),
              {},
            ),
          );
        await this.#persistence.write(
          serializeEnvelope(
            normalized.acceptedOverrides,
          ),
        );
        this.#values = normalized.values;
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
