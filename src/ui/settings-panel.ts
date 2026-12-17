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
  SETTING_DEFINITIONS,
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

/**
 * Human-readable hint for a byte setting, e.g. 67108864 -> "= 64 MiB".
 * Binary units. Presentation only: the input value and unit are never changed.
 */
export function formatByteHint(
  bytes: number,
): string {
  if (
    !Number.isFinite(bytes) ||
    bytes < 0
  ) {
    return "";
  }
  const units = ["B", "KiB", "MiB", "GiB", "TiB"] as const;
  let value = bytes;
  let unit = 0;
  while (
    value >= 1024 &&
    unit < units.length - 1
  ) {
    value /= 1024;
    unit += 1;
  }
  const text =
    unit === 0
      ? String(Math.round(value))
      : String(Number(value.toFixed(1)));
  return "= " + text + " " + units[unit];
}

export type SettingOptionLabels =
  Readonly<Record<string, string>>;

function asOptionLabels(
  value: unknown,
): SettingOptionLabels | undefined {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
    ? (value as SettingOptionLabels)
    : undefined;
}

/**
 * Optional display labels for enum, multi-select and fixed values. They may
 * be declared on the setting definition, its constraints, or the control
 * descriptor. Presentation only: stored values are never changed.
 */
function optionLabelsFor(
  descriptor: SettingsControlDescriptor,
): SettingOptionLabels | undefined {
  const definition =
    SETTING_DEFINITIONS.find(
      (candidate) =>
        candidate.id === descriptor.id,
    );
  return (
    asOptionLabels(
      (descriptor as {
        readonly optionLabels?: unknown;
      }).optionLabels,
    ) ??
    asOptionLabels(
      (descriptor.constraints as {
        readonly optionLabels?: unknown;
      }).optionLabels,
    ) ??
    asOptionLabels(
      (definition as {
        readonly optionLabels?: unknown;
      } | undefined)?.optionLabels,
    )
  );
}

function labelFor(
  value: string,
  labels: SettingOptionLabels | undefined,
): string | null {
  if (
    labels === undefined ||
    !Object.prototype.hasOwnProperty.call(
      labels,
      value,
    )
  ) {
    return null;
  }
  const label = labels[value];
  return typeof label === "string" &&
    label.trim().length > 0
    ? label
    : null;
}

function optionText(
  value: string,
  labels: SettingOptionLabels | undefined,
): string {
  return (
    labelFor(value, labels) ??
    value.replaceAll("-", " ")
  );
}

export function fixedValueText(
  value: unknown,
  labels?: SettingOptionLabels,
): string {
  if (value === true) {
    return "Required";
  }
  const text = (item: unknown): string =>
    labelFor(String(item), labels) ??
    String(item);
  return (
    "Fixed: " +
    (Array.isArray(value)
      ? value.map(text).join(", ")
      : text(value))
  );
}

function hintFormatterFor(
  id: string,
): ((value: number) => string) | null {
  if (id.endsWith("Ms")) {
    return formatMillisecondHint;
  }
  if (id.endsWith("Bytes")) {
    return formatByteHint;
  }
  return null;
}

function unitFor(id: string): string | null {
  if (id.endsWith("Ms")) {
    return "ms";
  }
  if (id.endsWith("Bytes")) {
    return "bytes";
  }
  return id === "ui.logPanePercent"
    ? "%"
    : null;
}

/** Focus keys are stable across re-renders: `<setting id>:<role>`. */
type FocusRegistry = Map<string, HTMLElement>;

const RESET_ALL_FOCUS_KEY = "settings:reset-all";

function registerFocus(
  registry: FocusRegistry,
  key: string,
  element: HTMLElement,
): void {
  element.setAttribute(
    "data-cbm-focus-key",
    key,
  );
  registry.set(key, element);
}

function settingIdOfFocusKey(
  key: string,
): string {
  const separator = key.indexOf(":");
  return separator < 0
    ? key
    : key.slice(0, separator);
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
    "Log filters and verbosity affect only the operator view; the forensic baseline remains mandatory.",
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
  focusRegistry: FocusRegistry,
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

  const labels =
    optionLabelsFor(descriptor);
  const primaryKey =
    descriptor.id + ":primary";
  const registerPrimary = (
    element: HTMLElement,
  ): void => {
    if (!focusRegistry.has(primaryKey)) {
      focusRegistry.set(primaryKey, element);
    }
  };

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
  const descriptionId =
    "cbm-setting-desc-" + descriptor.id;
  description.setAttribute(
    "id",
    descriptionId,
  );
  description.textContent =
    descriptor.description;
  copy.append(title, description);

  const actions =
    documentValue.createElement("div");
  actions.className =
    "setting-control-actions";

  const unit =
    descriptor.mutable &&
    descriptor.control === "number"
      ? unitFor(descriptor.id)
      : null;
  const unitId =
    "cbm-unit-" + descriptor.id;
  const hintFormatter =
    descriptor.mutable &&
    descriptor.control === "number"
      ? hintFormatterFor(descriptor.id)
      : null;
  const hintId =
    "cbm-hint-" + descriptor.id;

  let valueHint:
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
    group.setAttribute(
      "aria-describedby",
      descriptionId,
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
      registerFocus(
        focusRegistry,
        descriptor.id + ":checkbox:" + optionValue,
        checkbox,
      );
      registerPrimary(checkbox);
      const text =
        documentValue.createElement("span");
      text.textContent =
        optionText(optionValue, labels);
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
        labels,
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
    checkbox.setAttribute(
      "aria-describedby",
      descriptionId,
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
    if (hintFormatter !== null) {
      const hint =
        documentValue.createElement("span");
      hint.className = "setting-hint";
      hint.setAttribute("id", hintId);
      hint.textContent =
        hintFormatter(
          numberValue(
            descriptor.currentValue,
          ),
        );
      number.addEventListener(
        "input",
        () => {
          hint.textContent =
            hintFormatter(
              Number(number.value),
            );
        },
      );
      valueHint = hint;
    }
    if (valueHint === null) {
      number.setAttribute(
        "aria-describedby",
        [
          unit === null ? null : unitId,
          descriptionId,
        ]
          .filter(
            (value): value is string =>
              value !== null,
          )
          .join(" "),
      );
    } else {
      // Fields with a value hint keep a single-ID aria-describedby pointing
      // at the hint (an established contract). The setting description is
      // still announced through aria-description.
      number.setAttribute(
        "aria-describedby",
        hintId,
      );
      number.setAttribute(
        "aria-description",
        descriptor.description,
      );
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
          optionText(optionValue, labels);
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
    select.setAttribute(
      "aria-describedby",
      descriptionId,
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
    registerFocus(
      focusRegistry,
      descriptor.id + ":input",
      interactive,
    );
    registerPrimary(interactive);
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
  if (unit !== null) {
    const unitLabel =
      documentValue.createElement("span");
    unitLabel.className =
      "setting-unit";
    unitLabel.setAttribute("id", unitId);
    unitLabel.textContent = unit;
    actions.append(unitLabel);
  }
  if (valueHint !== null) {
    actions.append(valueHint);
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
    // No aria-label naming the setting: it would make getByLabel(<setting
    // label>) ambiguous. The description gives screen readers the context.
    reset.setAttribute(
      "aria-describedby",
      descriptionId,
    );
    registerFocus(
      focusRegistry,
      descriptor.id + ":reset",
      reset,
    );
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

  // G1: render() replaces every control. Remember which registered control
  // had focus (by stable focus key) and move focus to its replacement, so a
  // keyboard user who changed a value or tabbed onward keeps their place.
  let focusRegistry: FocusRegistry =
    new Map();

  function focusedKey(): string | null {
    const root =
      input.manager.host.shadowRoot as
        | { readonly activeElement?: Element | null }
        | null
        | undefined;
    const active =
      root?.activeElement ?? null;
    if (active === null) {
      return null;
    }
    for (const [key, element] of focusRegistry) {
      if (
        element === active &&
        !key.endsWith(":primary")
      ) {
        return key;
      }
    }
    return null;
  }

  function restoreFocus(key: string): void {
    const target =
      focusRegistry.get(key) ??
      focusRegistry.get(
        settingIdOfFocusKey(key) + ":primary",
      );
    if (
      target !== undefined &&
      typeof target.focus === "function"
    ) {
      target.focus({ preventScroll: true });
    }
  }

  function render(
    message: string | null = null,
  ): void {
    if (destroyed) return;
    const restoreKey =
      focusedKey();
    focusRegistry = new Map();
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
    registerFocus(
      focusRegistry,
      RESET_ALL_FOCUS_KEY,
      resetAll,
    );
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
            focusRegistry,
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
    if (restoreKey !== null) {
      restoreFocus(restoreKey);
    }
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
