import {
  buildRuntimeSettings,
  type RuntimeSettings,
} from "../settings/settings-runtime.js";
import {
  SettingsControlSurface,
  SettingsStore,
  WebStorageSettingsPersistence,
  type SettingsControlDescriptor,
  type WebStorageLike,
} from "../settings/settings-store.js";
import {
  SETTINGS_GROUPS,
  type SettingId,
  type SettingValue,
  type SettingsGroup,
} from "../settings/settings-schema.js";
import type {
  OperationalManagerController,
} from "./operational-manager.js";

export const SETTINGS_PANEL_UI_VERSION =
  "ps-polish-1" as const;

/**
 * Human-readable hint for a millisecond setting, e.g. 180000 -> "= 3 min".
 * Presentation only: the input value and unit are never changed.
 */
export function formatMillisecondHint(
  milliseconds: number,
): string {
  if (
    !Number.isFinite(milliseconds) ||
    milliseconds < 0
  ) {
    return "";
  }
  if (milliseconds < 1000) {
    return "= " + String(Math.round(milliseconds)) + " ms";
  }
  const rounded =
    Math.round(milliseconds / 100) * 100;
  const trim = (value: number): string =>
    String(Number(value.toFixed(1)));
  const seconds = rounded / 1000;
  if (seconds < 60) {
    return "= " + trim(seconds) + " s";
  }
  const totalMinutes = Math.floor(seconds / 60);
  if (totalMinutes < 60) {
    const rest = seconds - totalMinutes * 60;
    return rest === 0
      ? "= " + String(totalMinutes) + " min"
      : "= " + String(totalMinutes) + " min " + trim(rest) + " s";
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0
    ? "= " + String(hours) + " h"
    : "= " + String(hours) + " h " + String(minutes) + " min";
}

function fixedValueText(value: unknown): string {
  if (value === true) {
    return "Required";
  }
  return (
    "Fixed: " +
    (Array.isArray(value) ? value.join(", ") : String(value))
  );
}

const GROUP_LABELS: Readonly<
  Record<SettingsGroup, string>
> = Object.freeze({
  acquisition: "Source, pacing & resilience",
  processing: "Processing & selection",
  outputs: "Canonical outputs",
  archive: "Archive integrity",
  logging: "Activity & diagnostics",
  ui: "Interface",
});

const GROUP_NOTES: Readonly<
  Record<SettingsGroup, string>
> = Object.freeze({
  acquisition:
    "Choose signed-in scan scopes, then tune bounded pacing and retry budgets. Provider concurrency remains fixed at one.",
  processing:
    "Control local processing limits plus attachment inheritance and Project Source selection semantics.",
  outputs:
    "Required canonical output formats are shown here as fixed archive invariants. The derived Offline Reader is optional and can be switched off.",
  archive:
    "Control optional archive-level verification while fixed path and integrity policies remain visible.",
  logging:
    "Live Activity filters and verbosity affect only the operator projection; the forensic baseline remains mandatory.",
  ui:
    "Display preferences affect this manager without changing archive semantics.",
});

export interface SettingsPanelController {
  readonly version:
    typeof SETTINGS_PANEL_UI_VERSION;
  readonly ready: Promise<RuntimeSettings>;
  runtimeSettings(): RuntimeSettings;
  destroy(): void;
}

function valuesEqual(
  left: SettingValue,
  right: SettingValue,
): boolean {
  return JSON.stringify(left) ===
    JSON.stringify(right);
}

interface SettingsStorageHealth {
  readonly durable: boolean;
  readonly detail: string | null;
}

interface ResilientSettingsStorage {
  readonly storage: WebStorageLike;
  health(): SettingsStorageHealth;
}

function resilientStorage(
  windowValue: Window,
): ResilientSettingsStorage {
  const memory =
    new Map<string, string>();
  let storage: Storage | null = null;
  let durable = true;
  let detail: string | null = null;

  const degrade = (
    reason: string,
  ): void => {
    durable = false;
    detail = reason;
  };

  try {
    storage =
      windowValue.localStorage;
  } catch (error) {
    storage = null;
    degrade(
      "localStorage is unavailable: " +
        (error instanceof Error
          ? error.message
          : String(error)),
    );
  }
  if (storage === null) {
    degrade(
      detail ??
        "localStorage is unavailable.",
    );
  }

  return Object.freeze({
    storage: {
      getItem(key: string): string | null {
        try {
          const value =
            storage?.getItem(key) ??
            null;
          return value ??
            memory.get(key) ??
            null;
        } catch (error) {
          degrade(
            "localStorage read failed: " +
              (error instanceof Error
                ? error.message
                : String(error)),
          );
          return memory.get(key) ?? null;
        }
      },
      setItem(key: string, value: string): void {
        memory.set(key, value);
        if (storage === null) {
          degrade(
            detail ??
              "localStorage is unavailable.",
          );
          return;
        }
        try {
          storage.setItem(key, value);
        } catch (error) {
          degrade(
            "localStorage write failed: " +
              (error instanceof Error
                ? error.message
                : String(error)),
          );
        }
      },
      removeItem(key: string): void {
        memory.delete(key);
        if (storage === null) {
          degrade(
            detail ??
              "localStorage is unavailable.",
          );
          return;
        }
        try {
          storage.removeItem(key);
        } catch (error) {
          degrade(
            "localStorage remove failed: " +
              (error instanceof Error
                ? error.message
                : String(error)),
          );
        }
      },
    },
    health() {
      return Object.freeze({
        durable:
          storage !== null &&
          durable,
        detail,
      });
    },
  });
}

function applyUiRuntime(
  manager: OperationalManagerController,
  runtime: RuntimeSettings,
): void {
  manager.host.dataset.cbmDensity =
    runtime.ui.density;
  manager.host.dataset.cbmAutoScroll =
    String(runtime.ui.autoScroll);
  manager.host.dataset.cbmReducedMotion =
    runtime.ui.reducedMotion;
  manager.host.dataset.cbmLogVerbosity =
    runtime.logging.verbosity;
  manager.host.dataset.cbmLiveLogFilters =
    JSON.stringify(
      runtime.logging.liveFilters,
    );
  manager.host.style.setProperty(
    "--cbm-log-pane-percent",
    String(runtime.ui.logPanePercent) + "%",
  );
  manager.host.style.setProperty(
    "--cbm-log-pane-height",
    String(runtime.ui.logPanePercent) + "vh",
  );
}

function numberValue(
  value: SettingValue,
): number {
  if (typeof value !== "number") {
    throw new Error(
      "settings control expected number",
    );
  }
  return value;
}

function stringValue(
  value: SettingValue,
): string {
  if (typeof value !== "string") {
    throw new Error(
      "settings control expected string",
    );
  }
  return value;
}

function booleanValue(
  value: SettingValue,
): boolean {
  if (typeof value !== "boolean") {
    throw new Error(
      "settings control expected boolean",
    );
  }
  return value;
}

function controlValue(
  control: SettingsControlDescriptor,
  element:
    HTMLInputElement |
    HTMLSelectElement,
): unknown {
  if (
    control.constraints.kind ===
    "boolean"
  ) {
    return (
      element as HTMLInputElement
    ).checked;
  }
  if (
    control.constraints.kind ===
    "number"
  ) {
    return Number(
      (
        element as HTMLInputElement
      ).value,
    );
  }
  return element.value;
}

function createControl(
  documentValue: Document,
  descriptor: SettingsControlDescriptor,
  onChange: (
    descriptor: SettingsControlDescriptor,
    value: unknown,
  ) => void,
  onReset: (
    descriptor: SettingsControlDescriptor,
  ) => void,
): HTMLElement {
  const row =
    documentValue.createElement("div");
  row.className =
    "setting-control";
  row.dataset.settingId =
    descriptor.id;

  const copy =
    documentValue.createElement("div");
  copy.className =
    "setting-control-copy";
  const title =
    documentValue.createElement("strong");
  title.textContent =
    descriptor.label;
  const description =
    documentValue.createElement("span");
  description.textContent =
    descriptor.description;
  copy.append(title, description);

  const actions =
    documentValue.createElement("div");
  actions.className =
    "setting-control-actions";

  let millisecondHint:
    HTMLElement | null = null;
  let input:
    HTMLInputElement |
    HTMLSelectElement |
    HTMLOutputElement |
    null = null;

  if (
    descriptor.mutable &&
    descriptor.control ===
      "multi-select" &&
    descriptor.constraints.kind ===
      "multi-select"
  ) {
    const constraints =
      descriptor.constraints;
    const selected =
      new Set(
        Array.isArray(
          descriptor.currentValue,
        )
          ? descriptor.currentValue
          : [],
      );
    const group =
      documentValue.createElement("div");
    group.className =
      "setting-multi-select";
    group.setAttribute(
      "role",
      "group",
    );
    group.setAttribute(
      "aria-label",
      descriptor.label,
    );
    const checkboxes:
      HTMLInputElement[] = [];
    for (
      const optionValue of
        constraints.options
    ) {
      const label =
        documentValue.createElement("label");
      label.className =
        "setting-multi-option";
      const checkbox =
        documentValue.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = optionValue;
      checkbox.checked =
        selected.has(optionValue);
      checkboxes.push(checkbox);
      const text =
        documentValue.createElement("span");
      text.textContent =
        optionValue.replaceAll(
          "-",
          " ",
        );
      label.append(
        checkbox,
        text,
      );
      group.append(label);
      checkbox.addEventListener(
        "change",
        () => {
          const values =
            checkboxes
              .filter(
                (candidate) =>
                  candidate.checked,
              )
              .map(
                (candidate) =>
                  candidate.value,
              );
          if (
            values.length <
            constraints.minimumItems
          ) {
            checkbox.checked = true;
            return;
          }
          onChange(
            descriptor,
            values,
          );
        },
      );
    }
    actions.append(group);
  } else if (!descriptor.mutable) {
    const output =
      documentValue.createElement("output");
    output.className =
      "setting-value setting-fixed";
    output.textContent =
      fixedValueText(
        descriptor.currentValue,
      );
    input = output;
  } else if (
    descriptor.control === "checkbox"
  ) {
    const checkbox =
      documentValue.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked =
      booleanValue(
        descriptor.currentValue,
      );
    checkbox.setAttribute(
      "aria-label",
      descriptor.label,
    );
    input = checkbox;
  } else if (
    descriptor.control === "number"
  ) {
    const number =
      documentValue.createElement("input");
    number.type = "number";
    number.value =
      String(
        numberValue(
          descriptor.currentValue,
        ),
      );
    if (
      descriptor.constraints.kind ===
      "number"
    ) {
      number.min =
        String(
          descriptor.constraints.minimum,
        );
      number.max =
        String(
          descriptor.constraints.maximum,
        );
      number.step =
        String(
          descriptor.constraints.step,
        );
    }
    number.setAttribute(
      "aria-label",
      descriptor.label,
    );
    if (descriptor.id.endsWith("Ms")) {
      const hint =
        documentValue.createElement("span");
      hint.className = "setting-hint";
      const hintId =
        "cbm-hint-" + descriptor.id;
      hint.setAttribute("id", hintId);
      hint.textContent =
        formatMillisecondHint(
          numberValue(
            descriptor.currentValue,
          ),
        );
      number.setAttribute(
        "aria-describedby",
        hintId,
      );
      number.addEventListener(
        "input",
        () => {
          hint.textContent =
            formatMillisecondHint(
              Number(number.value),
            );
        },
      );
      millisecondHint = hint;
    }
    input = number;
  } else if (
    descriptor.control === "select"
  ) {
    const select =
      documentValue.createElement("select");
    if (
      descriptor.constraints.kind ===
      "enum"
    ) {
      for (
        const optionValue of
          descriptor.constraints.options
      ) {
        const option =
          documentValue.createElement(
            "option",
          );
        option.value = optionValue;
        option.textContent =
          optionValue.replaceAll(
            "-",
            " ",
          );
        select.append(option);
      }
    }
    select.value =
      stringValue(
        descriptor.currentValue,
      );
    select.setAttribute(
      "aria-label",
      descriptor.label,
    );
    input = select;
  } else {
    const output =
      documentValue.createElement("output");
    output.className =
      "setting-value";
    output.textContent =
      Array.isArray(
        descriptor.currentValue,
      )
        ? descriptor.currentValue.join(", ")
        : String(descriptor.currentValue);
    input = output;
  }

  if (
    descriptor.mutable &&
    input !== null &&
    (input instanceof Object) &&
    "value" in input
  ) {
    const interactive =
      input as
        HTMLInputElement |
        HTMLSelectElement;
    interactive.addEventListener(
      "change",
      () =>
        onChange(
          descriptor,
          controlValue(
            descriptor,
            interactive,
          ),
        ),
    );
  }

  if (input !== null) {
    actions.append(input);
  }
  const unit =
    descriptor.id.endsWith("Ms")
      ? "ms"
      : descriptor.id ===
          "ui.logPanePercent"
        ? "%"
        : null;
  if (unit !== null) {
    const unitLabel =
      documentValue.createElement("span");
    unitLabel.className =
      "setting-unit";
    unitLabel.textContent = unit;
    actions.append(unitLabel);
  }
  if (millisecondHint !== null) {
    actions.append(millisecondHint);
  }
  if (
    descriptor.mutable &&
    !valuesEqual(
      descriptor.currentValue,
      descriptor.defaultValue,
    )
  ) {
    const reset =
      documentValue.createElement("button");
    reset.type = "button";
    reset.className =
      "control setting-reset";
    reset.textContent = "Reset";
    reset.addEventListener(
      "click",
      () =>
        onReset(descriptor),
    );
    actions.append(reset);
  }

  row.append(copy, actions);
  return row;
}

export function mountSettingsPanel(
  input: {
    readonly manager:
      OperationalManagerController;
    readonly windowValue: Window;
    readonly isBusy: () => boolean;
    readonly onRuntimeSettingsChange?: (
      runtime: RuntimeSettings,
    ) => void;
  },
): SettingsPanelController {
  const storageRuntime =
    resilientStorage(
      input.windowValue,
    );
  const store =
    new SettingsStore(
      new WebStorageSettingsPersistence(
        storageRuntime.storage,
      ),
    );
  const surface =
    new SettingsControlSurface(
      store,
    );
  let runtime =
    buildRuntimeSettings(
      store.snapshot(),
    );
  let destroyed = false;

  const queriedSection =
    input.manager.host.shadowRoot
      ?.querySelector<HTMLElement>(
        '[data-cbm-section="settings-controls"]',
      );
  if (queriedSection === null ||
      queriedSection === undefined) {
    throw new Error(
      "settings control surface slot is missing",
    );
  }
  const section: HTMLElement =
    queriedSection;
  const documentValue =
    input.manager.host.ownerDocument;

  let resumeWarning: HTMLElement | null =
    null;
  // The host attribute written by the entrypoint is the only source of
  // truth; this just reflects it.
  function syncResumeWarning(): void {
    if (resumeWarning === null) {
      return;
    }
    const count = Number(
      input.manager.host.dataset
        .cbmResumableRunCount ?? "0",
    );
    resumeWarning.hidden =
      !(count > 0);
  }
  let resumeObserver:
    MutationObserver | null = null;
  try {
    const Observer =
      (input.windowValue as Window & {
        readonly MutationObserver?:
          typeof MutationObserver;
      }).MutationObserver ??
      (typeof MutationObserver === "function"
        ? MutationObserver
        : undefined);
    if (Observer !== undefined) {
      resumeObserver =
        new Observer(syncResumeWarning);
      resumeObserver.observe(
        input.manager.host,
        {
          attributeFilter: [
            "data-cbm-resumable-run-count",
          ],
          attributes: true,
        },
      );
    }
  } catch {
    resumeObserver = null;
  }

  function commitRuntime(): void {
    runtime =
      buildRuntimeSettings(
        store.snapshot(),
      );
    applyUiRuntime(
      input.manager,
      runtime,
    );
    input.onRuntimeSettingsChange?.(
      runtime,
    );
  }

  function render(
    message: string | null = null,
  ): void {
    if (destroyed) return;
    const controls =
      surface.model();

    const header =
      documentValue.createElement("div");
    header.className =
      "settings-toolbar";
    const headerCopy =
      documentValue.createElement("div");
    const title =
      documentValue.createElement("strong");
    title.textContent =
      "Persistent preferences";
    const note =
      documentValue.createElement("span");
    note.textContent =
      "These controls are persisted locally. Acquisition pacing applies to future signed-in scans/runs; interface preferences apply immediately.";
    headerCopy.append(title, note);
    const resetAll =
      documentValue.createElement("button");
    resetAll.type = "button";
    resetAll.className = "control";
    resetAll.textContent =
      "Reset active settings";
    resetAll.disabled =
      input.isBusy();
    resetAll.addEventListener(
      "click",
      () => {
        if (input.isBusy()) {
          render(
            "Finish the active run before changing runtime settings.",
          );
          return;
        }
        void (async () => {
          for (
            const control of
              controls
          ) {
            if (!control.mutable) {
              continue;
            }
            await store.reset(
              control.id,
            );
          }
          commitRuntime();
          render(
            "Active settings restored to defaults.",
          );
        })();
      },
    );
    const warning =
      documentValue.createElement("span");
    warning.className =
      "settings-resume-warning";
    warning.textContent =
      "An interrupted run exists. Resetting execution settings can block Resume until the original settings are restored.";
    resumeWarning = warning;
    syncResumeWarning();
    header.append(
      headerCopy,
      resetAll,
      warning,
    );

    const groups =
      documentValue.createElement("div");
    groups.className =
      "settings-groups";

    for (
      const group of
        SETTINGS_GROUPS
    ) {
      const groupSection =
        documentValue.createElement(
          "section",
        );
      groupSection.className =
        "settings-group";
      const groupHeader =
        documentValue.createElement(
          "div",
        );
      groupHeader.className =
        "settings-group-header";
      const groupTitle =
        documentValue.createElement(
          "strong",
        );
      groupTitle.textContent =
        GROUP_LABELS[group];
      const groupNote =
        documentValue.createElement(
          "span",
        );
      groupNote.textContent =
        GROUP_NOTES[group];
      groupHeader.append(
        groupTitle,
        groupNote,
      );
      groupSection.append(
        groupHeader,
      );

      for (
        const descriptor of
          controls.filter(
            (candidate) =>
              candidate.group === group,
          )
      ) {
        groupSection.append(
          createControl(
            documentValue,
            descriptor,
            (control, value) => {
              if (input.isBusy()) {
                render(
                  "Finish the active run before changing runtime settings.",
                );
                return;
              }
              void surface
                .change(
                  control.id,
                  value,
                )
                .then(() => {
                  commitRuntime();
                  render(
                    control.label +
                      " updated.",
                  );
                })
                .catch((error) => {
                  render(
                    error instanceof Error
                      ? error.message
                      : String(error),
                  );
                });
            },
            (control) => {
              if (input.isBusy()) {
                render(
                  "Finish the active run before resetting runtime settings.",
                );
                return;
              }
              void surface
                .reset(control.id)
                .then(() => {
                  commitRuntime();
                  render(
                    control.label +
                      " reset.",
                  );
                });
            },
          ),
        );
      }
      groups.append(groupSection);
    }

    const status =
      documentValue.createElement("p");
    status.className =
      "settings-status";
    status.setAttribute(
      "aria-live",
      "polite",
    );
    const storageHealth =
      storageRuntime.health();
    const recoveredDefaults =
      store.loadStatus ===
        "RECOVERED_DEFAULTS";
    input.manager.host.dataset
      .cbmSettingsPersistence =
      !storageHealth.durable
        ? "session-only"
        : recoveredDefaults
          ? "recovered-defaults"
          : "durable";
    const persistenceNotice =
      !storageHealth.durable
        ? "Settings are currently session-only because durable browser storage is unavailable" +
          (storageHealth.detail === null
            ? "."
            : ": " +
              storageHealth.detail)
        : recoveredDefaults
          ? "Persisted settings were invalid or unreadable, so safe defaults were recovered without overwriting the original stored evidence."
          : null;
    status.textContent = [
      message ??
        "Preferences are ready.",
      persistenceNotice,
    ]
      .filter(
        (value): value is string =>
          value !== null,
      )
      .join(" ");

    section.replaceChildren(
      header,
      groups,
      status,
    );
  }

  applyUiRuntime(
    input.manager,
    runtime,
  );

  const ready =
    store.load().then(() => {
      if (!destroyed) {
        commitRuntime();
        render();
      }
      return runtime;
    });

  return Object.freeze({
    version:
      SETTINGS_PANEL_UI_VERSION,
    ready,
    runtimeSettings: () =>
      runtime,
    destroy() {
      destroyed = true;
    resumeObserver?.disconnect();
    },
  });
}
