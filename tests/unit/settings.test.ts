import { describe, expect, it } from "vitest";

import {
  PROVIDER_REQUEST_CONCURRENCY,
} from "../../src/scheduler/request-scheduler.js";
import {
  SETTING_DEFINITIONS,
  SETTING_IDS,
  SettingsValidationError,
  settingDefinition,
  type SettingDefinition,
  type SettingId,
  type SettingValue,
} from "../../src/settings/settings-schema.js";
import {
  SettingsControlSurface,
  SettingsStore,
  WebStorageSettingsPersistence,
  type SettingsPersistencePort,
  type WebStorageLike,
} from "../../src/settings/settings-store.js";
import {
  attachmentSelectedBySettings,
  buildRuntimeSettings,
  liveLogCategoryVisible,
  localProcessingPoolOptionsFromSettings,
  projectSourceSelectedBySettings,
  resumeCompatibilitySettings,
  retryPolicyFromSettings,
  runtimeValueForSetting,
} from "../../src/settings/settings-runtime.js";

class MemorySettingsPersistence
  implements SettingsPersistencePort
{
  value: string | null = null;
  writes = 0;
  removes = 0;

  async read(): Promise<string | null> {
    return this.value;
  }

  async write(serialized: string): Promise<void> {
    this.value = serialized;
    this.writes += 1;
  }

  async remove(): Promise<void> {
    this.value = null;
    this.removes += 1;
  }
}


class FailingSettingsPersistence
  extends MemorySettingsPersistence
{
  failWrites = false;
  failRemoves = false;

  override async write(
    serialized: string,
  ): Promise<void> {
    if (this.failWrites) {
      throw new Error(
        "synthetic settings write failure",
      );
    }
    await super.write(serialized);
  }

  override async remove(): Promise<void> {
    if (this.failRemoves) {
      throw new Error(
        "synthetic settings remove failure",
      );
    }
    await super.remove();
  }
}

class MemoryWebStorage implements WebStorageLike {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

function alternateValue(
  definition: SettingDefinition,
): SettingValue {
  const constraints = definition.constraints;
  switch (constraints.kind) {
    case "boolean":
      return !definition.defaultValue;

    case "number": {
      if (typeof definition.defaultValue !== "number") {
        throw new Error("number setting has non-number default");
      }
      const upward =
        definition.defaultValue + constraints.step;
      if (upward <= constraints.maximum) {
        return upward;
      }
      const downward =
        definition.defaultValue - constraints.step;
      if (downward >= constraints.minimum) {
        return downward;
      }
      throw new Error(
        "mutable number setting has no alternate value: " +
          definition.id,
      );
    }

    case "enum": {
      const alternate = constraints.options.find(
        (option) => option !== definition.defaultValue,
      );
      if (alternate === undefined) {
        throw new Error(
          "mutable enum setting has no alternate value: " +
            definition.id,
        );
      }
      return alternate;
    }

    case "multi-select": {
      const defaultValue =
        definition.defaultValue;
      if (!Array.isArray(defaultValue)) {
        throw new Error(
          "multi-select setting has non-array default",
        );
      }
      if (
        defaultValue.length >
        constraints.minimumItems
      ) {
        return Object.freeze(
          defaultValue.slice(
            0,
            defaultValue.length - 1,
          ),
        );
      }
      const alternate = constraints.options.find(
        (option) =>
          !defaultValue.includes(option),
      );
      if (alternate === undefined) {
        throw new Error(
          "mutable multi-select setting has no alternate value: " +
            definition.id,
        );
      }
      return Object.freeze([
        ...defaultValue,
        alternate,
      ]);
    }
  }
}

describe("T027 settings schema, persistence, migration, and runtime binding", () => {
  it("defines every exposed setting exactly once with visible control, persistence, reset, and runtime consumer", async () => {
    expect(SETTING_DEFINITIONS).toHaveLength(
      SETTING_IDS.length,
    );
    expect(
      new Set(
        SETTING_DEFINITIONS.map(
          (definition) => definition.id,
        ),
      ).size,
    ).toBe(SETTING_IDS.length);

    const persistence =
      new MemorySettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();
    const controls = store.controls();

    expect(controls).toHaveLength(
      SETTING_IDS.length,
    );
    expect(
      controls.map((control) => control.id),
    ).toEqual([...SETTING_IDS]);

    for (const control of controls) {
      expect(control.visible).toBe(true);
      expect(control.persisted).toBe(true);
      expect(control.restoreOnReload).toBe(true);
      expect(control.resetBehavior).toBe(
        "restore-default",
      );
      expect(
        control.runtimeConsumer.trim().length,
      ).toBeGreaterThan(0);
      expect(control.currentValue).toEqual(
        control.defaultValue,
      );

      if (!control.mutable) {
        expect(control.control).toBe("read-only");
      }
    }
  });

  it("qualifies every mutable setting through control change -> persistence -> reload -> restored control -> runtime consumer", async () => {
    for (const definition of SETTING_DEFINITIONS) {
      if (!definition.mutable) {
        continue;
      }

      const persistence =
        new MemorySettingsPersistence();
      const first = new SettingsStore(persistence);
      await first.load();
      const surface =
        new SettingsControlSurface(first);
      const alternate =
        alternateValue(definition);

      const changed = await surface.change(
        definition.id,
        alternate,
      );
      expect(changed.currentValue).toEqual(
        alternate,
      );
      expect(persistence.writes).toBe(1);

      const reloaded =
        new SettingsStore(persistence);
      const loadResult = await reloaded.load();
      expect(["LOADED", "MIGRATED"]).toContain(
        loadResult.status,
      );
      const restored = reloaded
        .controls()
        .find(
          (control) =>
            control.id === definition.id,
        );
      expect(restored?.currentValue).toEqual(
        alternate,
      );

      const runtime = buildRuntimeSettings(
        reloaded.snapshot(),
      );
      expect(
        runtimeValueForSetting(
          runtime,
          definition.id,
        ),
      ).toEqual(alternate);

      const resetSurface =
        new SettingsControlSurface(reloaded);
      const reset = await resetSurface.reset(
        definition.id,
      );
      expect(reset.currentValue).toEqual(
        definition.defaultValue,
      );

      const afterReset =
        new SettingsStore(persistence);
      await afterReset.load();
      expect(
        afterReset
          .controls()
          .find(
            (control) =>
              control.id === definition.id,
          )?.currentValue,
      ).toEqual(definition.defaultValue);
    }
  });

  it("limits Resume compatibility to semantic settings and normalizes scan-scope ordering", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store =
      new SettingsStore(persistence);
    await store.load();

    const runtime =
      buildRuntimeSettings(
        store.snapshot(),
      );
    const baseline =
      resumeCompatibilitySettings(
        runtime,
      );

    const reversedRuntime = {
      ...runtime,
      acquisition: {
        ...runtime.acquisition,
        scanScopes: Object.freeze([
          ...runtime.acquisition.scanScopes,
        ].reverse()),
      },
    };
    expect(
      resumeCompatibilitySettings(
        reversedRuntime,
      ),
    ).toEqual(baseline);

    await store.set(
      "ui.density",
      "compact",
    );
    await store.set(
      "logging.verbosity",
      "verbose",
    );
    await store.set(
      "acquisition.requestSpacingMs",
      2_100,
    );
    await store.set(
      "processing.workerConcurrency",
      4,
    );
    expect(
      resumeCompatibilitySettings(
        buildRuntimeSettings(
          store.snapshot(),
        ),
      ),
    ).toEqual(baseline);

    await store.set(
      "processing.attachmentsInheritParent",
      false,
    );
    expect(
      resumeCompatibilitySettings(
        buildRuntimeSettings(
          store.snapshot(),
        ),
      ),
    ).not.toEqual(baseline);

    await store.set(
      "processing.attachmentsInheritParent",
      true,
    );
    await store.set(
      "archive.verifyAfterRun",
      false,
    );
    expect(
      resumeCompatibilitySettings(
        buildRuntimeSettings(
          store.snapshot(),
        ),
      ),
    ).not.toEqual(baseline);
  });

  it("keeps mandatory/fixed settings read-only and aligned with implemented runtime invariants", async () => {  it("keeps mandatory/fixed settings read-only and aligned with implemented runtime invariants", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();
    const surface =
      new SettingsControlSurface(store);

    for (const id of [
      "acquisition.requestConcurrency",
      "outputs.rawJson",
      "outputs.normalizedJson",
      "outputs.markdown",
      "outputs.docx",
      "archive.pathProfile",
      "archive.rejectedCandidateRetention",
      "archive.integrityLevel",
      "logging.forensicBaseline",
      "logging.privacyDiagnostics",
    ] as const) {
      await expect(
        surface.change(id, "invalid"),
      ).rejects.toMatchObject({
        code: "IMMUTABLE_SETTING",
      });
    }

    const runtime = buildRuntimeSettings(
      store.snapshot(),
    );
    expect(
      runtime.acquisition.requestConcurrency,
    ).toBe(PROVIDER_REQUEST_CONCURRENCY);
    expect(runtime.outputs).toEqual({
      rawJson: true,
      normalizedJson: true,
      markdown: true,
      docx: true,
    });
    expect(runtime.archive.integrityLevel).toBe(
      "sha256",
    );
    expect(runtime.logging.forensicBaseline).toBe(
      true,
    );
  });

  it("binds settings to concrete implemented selection, local-worker, and log behavior", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();

    await store.set(
      "processing.workerConcurrency",
      4,
    );
    await store.set(
      "processing.bufferItems",
      7,
    );
    await store.set(
      "processing.bufferBytes",
      8 * 1024 * 1024,
    );
    await store.set(
      "processing.attachmentsInheritParent",
      false,
    );
    await store.set(
      "processing.projectSourcesSelectedOnly",
      false,
    );
    await store.set(
      "logging.liveFilters",
      ["verification", "completion"],
    );

    const runtime = buildRuntimeSettings(
      store.snapshot(),
    );

    expect(
      localProcessingPoolOptionsFromSettings(
        runtime,
      ),
    ).toEqual({
      concurrency: 4,
      bufferItems: 7,
      bufferBytes:
        8 * 1024 * 1024,
    });

    expect(
      attachmentSelectedBySettings(
        runtime,
        true,
        false,
      ),
    ).toBe(false);
    expect(
      attachmentSelectedBySettings(
        runtime,
        false,
        true,
      ),
    ).toBe(true);

    expect(
      projectSourceSelectedBySettings(
        runtime,
        true,
        false,
      ),
    ).toBe(true);

    expect(
      liveLogCategoryVisible(
        runtime,
        "verification",
      ),
    ).toBe(true);
    expect(
      liveLogCategoryVisible(
        runtime,
        "acquisition",
      ),
    ).toBe(false);
  });

  it("binds persisted retry budgets into the production retry policy without changing fixed cooldown semantics", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store =
      new SettingsStore(persistence);
    await store.load();
    await store.set(
      "acquisition.immediateRetryCount",
      4,
    );
    await store.set(
      "acquisition.lateRetryRounds",
      3,
    );

    const policy =
      retryPolicyFromSettings(
        buildRuntimeSettings(
          store.snapshot(),
        ),
      );

    expect(policy).toMatchObject({
      version: 1,
      immediateRetryCount: 4,
      lateRetryRounds: 3,
    });
    expect(
      policy.default429CooldownMs,
    ).toBeGreaterThan(0);
    expect(
      policy.lateRetryDelayMs,
    ).toBeGreaterThan(0);
  });

  it("migrates v0 settings, drops dead/unknown keys, and rewrites one clean v1 envelope", async () => {
    const persistence =
      new MemorySettingsPersistence();
    persistence.value = JSON.stringify({
      schemaVersion: 0,
      values: {
        "ui.density": "compact",
        "processing.workerConcurrency": 3,
        "dead.oldSetting": true,
      },
    });

    const store = new SettingsStore(persistence);
    const result = await store.load();

    expect(result.status).toBe("MIGRATED");
    expect(result.droppedKeys).toEqual([
      "dead.oldSetting",
    ]);
    expect(
      result.snapshot.values["ui.density"],
    ).toBe("compact");
    expect(
      result.snapshot.values[
        "processing.workerConcurrency"
      ],
    ).toBe(3);
    expect(persistence.writes).toBe(1);

    const rewritten = JSON.parse(
      persistence.value ?? "{}",
    ) as {
      schemaVersion?: number;
      overrides?: Record<string, unknown>;
    };
    expect(rewritten.schemaVersion).toBe(1);
    expect(rewritten.overrides).toEqual({
      "processing.workerConcurrency": 3,
      "ui.density": "compact",
    });
  });

  it("recovers defaults from corrupt or future persisted settings without overwriting the evidence", async () => {
    for (const raw of [
      "{not-json",
      JSON.stringify({
        schemaVersion: 99,
        overrides: {},
      }),
    ]) {
      const persistence =
        new MemorySettingsPersistence();
      persistence.value = raw;
      const store =
        new SettingsStore(persistence);

      const result = await store.load();

      expect(result.status).toBe(
        "RECOVERED_DEFAULTS",
      );
      expect(
        result.recoveryError?.length,
      ).toBeGreaterThan(0);
      expect(persistence.value).toBe(raw);
      expect(persistence.writes).toBe(0);
      expect(store.controls().every(
        (control) =>
          JSON.stringify(control.currentValue) ===
          JSON.stringify(control.defaultValue),
      )).toBe(true);
    }
  });

  it("resets all user overrides by removing the persistence record", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();
    await store.set("ui.density", "compact");
    await store.set(
      "acquisition.requestSpacingMs",
      2_500,
    );

    expect(persistence.value).not.toBeNull();

    const reset = await store.resetAll();

    expect(persistence.value).toBeNull();
    expect(persistence.removes).toBe(1);
    expect(reset.values["ui.density"]).toBe(
      settingDefinition(
        "ui.density",
      ).defaultValue,
    );
    expect(
      reset.values[
        "acquisition.requestSpacingMs"
      ],
    ).toBe(
      settingDefinition(
        "acquisition.requestSpacingMs",
      ).defaultValue,
    );
  });

  it("persists through the production Web Storage adapter across store reconstruction", async () => {
    const storage = new MemoryWebStorage();

    const first = new SettingsStore(
      new WebStorageSettingsPersistence(storage),
    );
    await first.load();
    await first.set("ui.autoScroll", false);
    await first.set("logging.verbosity", "verbose");

    const second = new SettingsStore(
      new WebStorageSettingsPersistence(storage),
    );
    const loaded = await second.load();

    expect(loaded.status).toBe("LOADED");
    expect(
      loaded.snapshot.values["ui.autoScroll"],
    ).toBe(false);
    expect(
      loaded.snapshot.values[
        "logging.verbosity"
      ],
    ).toBe("verbose");
  });

  it("rejects out-of-range, unknown-option, and empty required multi-select values", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();

    await expect(
      store.set(
        "processing.workerConcurrency",
        5,
      ),
    ).rejects.toBeInstanceOf(
      SettingsValidationError,
    );
    await expect(
      store.set(
        "ui.density",
        "microscopic",
      ),
    ).rejects.toBeInstanceOf(
      SettingsValidationError,
    );
    await expect(
      store.set(
        "acquisition.scanScopes",
        [],
      ),
    ).rejects.toBeInstanceOf(
      SettingsValidationError,
    );
  });

  it("has one schema definition and one runtime binding for every SettingId", async () => {
    const persistence =
      new MemorySettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();
    const runtime = buildRuntimeSettings(
      store.snapshot(),
    );

    for (const id of SETTING_IDS) {
      const definition = settingDefinition(id);
      expect(definition.id).toBe(id);
      expect(
        runtimeValueForSetting(runtime, id),
      ).toEqual(store.snapshot().values[id]);
    }
  });
  it("keeps in-memory state unchanged when a required migration rewrite fails", async () => {
    const persistence =
      new FailingSettingsPersistence();
    persistence.value = JSON.stringify({
      schemaVersion: 0,
      values: {
        "ui.density": "compact",
      },
    });
    persistence.failWrites = true;

    const store = new SettingsStore(persistence);
    const before = store.snapshot();

    await expect(
      store.load(),
    ).rejects.toThrow(
      "synthetic settings write failure",
    );

    expect(store.snapshot()).toEqual(before);
    expect(store.loadStatus).toBe("DEFAULTS");
    expect(store.recoveryError).toBeNull();
    expect(persistence.value).toContain(
      '"schemaVersion":0',
    );
  });

  it("keeps runtime settings and durable settings aligned when set/reset/resetAll persistence fails", async () => {
    const persistence =
      new FailingSettingsPersistence();
    const store = new SettingsStore(persistence);
    await store.load();

    const initial = store.snapshot();
    persistence.failWrites = true;
    await expect(
      store.set("ui.density", "compact"),
    ).rejects.toThrow(
      "synthetic settings write failure",
    );
    expect(store.snapshot()).toEqual(initial);

    persistence.failWrites = false;
    await store.set("ui.density", "compact");
    const changed = store.snapshot();

    persistence.failWrites = true;
    await expect(
      store.reset("ui.density"),
    ).rejects.toThrow(
      "synthetic settings write failure",
    );
    expect(store.snapshot()).toEqual(changed);

    persistence.failWrites = false;
    persistence.failRemoves = true;
    await expect(
      store.resetAll(),
    ).rejects.toThrow(
      "synthetic settings remove failure",
    );
    expect(store.snapshot()).toEqual(changed);
  });

});
