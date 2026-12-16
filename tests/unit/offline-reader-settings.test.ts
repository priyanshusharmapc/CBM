import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  SETTING_IDS,
  settingDefinition,
} from "../../src/settings/settings-schema.js";
import {
  buildRuntimeSettings,
  runtimeValueForSetting,
} from "../../src/settings/settings-runtime.js";
import {
  SettingsControlSurface,
  SettingsStore,
  type SettingsPersistencePort,
} from "../../src/settings/settings-store.js";

/** Spec 05 43.10: the Offline Reader is on by default and can be switched off. */

class MemoryPersistence implements SettingsPersistencePort {
  value: string | null = null;

  async read(): Promise<string | null> {
    return this.value;
  }

  async write(serialized: string): Promise<void> {
    this.value = serialized;
  }

  async remove(): Promise<void> {
    this.value = null;
  }
}

describe("outputs.offlineReader setting (spec 05 43.10, REQ-SET-001/002)", () => {
  it("is a mutable checkbox in the outputs group, default on, with a named runtime consumer", () => {
    expect(SETTING_IDS).toContain("outputs.offlineReader");
    const definition = settingDefinition("outputs.offlineReader");
    expect(definition.group).toBe("outputs");
    expect(definition.control).toBe("checkbox");
    expect(definition.mutable).toBe(true);
    expect(definition.defaultValue).toBe(true);
    expect(definition.constraints).toEqual({ kind: "boolean" });
    expect(definition.runtimeConsumer).toBe("outputs.offline-reader");
    expect(definition.persistence).toBe("userscript-settings");
  });

  it("is bound at runtime and defaults on with no stored settings", async () => {
    const store = new SettingsStore(new MemoryPersistence());
    const result = await store.load();
    expect(result.snapshot.values["outputs.offlineReader"]).toBe(true);
    const runtime = buildRuntimeSettings(result.snapshot);
    expect(runtime.outputs.offlineReader).toBe(true);
    expect(runtimeValueForSetting(runtime, "outputs.offlineReader")).toBe(true);
  });

  it("migrates settings that predate the key: it defaults on and other overrides survive", async () => {
    const persistence = new MemoryPersistence();
    // A schema-1 envelope written before the setting existed.
    persistence.value = JSON.stringify({
      schemaVersion: 1,
      overrides: { "ui.density": "compact", "archive.verifyAfterRun": false },
    });
    const store = new SettingsStore(persistence);
    const loaded = await store.load();
    expect(loaded.snapshot.values["outputs.offlineReader"]).toBe(true);
    expect(loaded.snapshot.values["ui.density"]).toBe("compact");
    expect(
      buildRuntimeSettings(loaded.snapshot).outputs.offlineReader,
    ).toBe(true);

    // The legacy v0 envelope migrates to the same default.
    const legacy = new MemoryPersistence();
    legacy.value = JSON.stringify({
      schemaVersion: 0,
      values: { "ui.density": "compact" },
    });
    const migrated = await new SettingsStore(legacy).load();
    expect(migrated.status).toBe("MIGRATED");
    expect(migrated.snapshot.values["outputs.offlineReader"]).toBe(true);
  });

  it("respects an explicit off, persists it, and restores it after reload", async () => {
    const persistence = new MemoryPersistence();
    const store = new SettingsStore(persistence);
    await store.load();
    const surface = new SettingsControlSurface(store);
    await surface.change("outputs.offlineReader", false);
    expect(
      buildRuntimeSettings(store.snapshot()).outputs.offlineReader,
    ).toBe(false);
    expect(
      (JSON.parse(persistence.value ?? "{}") as {
        overrides: Record<string, unknown>;
      }).overrides["outputs.offlineReader"],
    ).toBe(false);

    const reloaded = new SettingsStore(persistence);
    const result = await reloaded.load();
    expect(result.snapshot.values["outputs.offlineReader"]).toBe(false);
    expect(
      buildRuntimeSettings(result.snapshot).outputs.offlineReader,
    ).toBe(false);

    // Switching it back on removes the override (default restored).
    await new SettingsControlSurface(reloaded).change(
      "outputs.offlineReader",
      true,
    );
    expect(
      buildRuntimeSettings(reloaded.snapshot()).outputs.offlineReader,
    ).toBe(true);
  });

  it("rejects a non-boolean value instead of silently coercing it", async () => {
    const store = new SettingsStore(new MemoryPersistence());
    await store.load();
    await expect(
      new SettingsControlSurface(store).change("outputs.offlineReader", "yes"),
    ).rejects.toBeDefined();
    expect(store.snapshot().values["outputs.offlineReader"]).toBe(true);
  });

  it("gates only automatic reader generation in the production entrypoint on the setting", () => {
    const source = [
        "../../src/bootstrap/entrypoint-run-controller.ts",
        "../../src/bootstrap/entrypoint-archive-outputs.ts",
      ]
        .map((relativePath) =>
          readFileSync(
            new URL(relativePath, import.meta.url),
            "utf8",
          ),
        )
        .join("\n")
        .replace(/__ctx: EntryPoint(?:ArchiveOutputs|LiveDiscovery|RunController)Context,?\s*/gu, "")
        .replace(/__ctx\./gu, "")
        .replace(/\s+/gu, " ");
    // Automatic generation after a run that changed the archive.
    expect(source).toContain(
      "archiveChangedByRun && !destroyed && settingsPanel.runtimeSettings() .outputs.offlineReader",
    );
    expect(source).toContain('generateOptionalDerivedOutputs( "automatic-reader", )');
    // Both Archive-tab actions explicitly request the reader.
    expect(source).toContain(
      "offlineReader: !automaticReader || readerSettingOn",
    );
    // Only a run that committed something counts as changing the archive.
    expect(source).toContain("archiveChangedByRun = report.summary.committed > 0");
  });
});
