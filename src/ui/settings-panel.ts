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
import type {
  SettingId,
  SettingValue,
} from "../settings/settings-schema.js";
import type {
  OperationalManagerController,
} from "./operational-manager.js";

export const SETTINGS_PANEL_UI_VERSION =
  "ps-polish-1" as const;

const ACTIVE_SETTING_IDS = Object.freeze([
  "acquisition.scanScopes",
  "acquisition.requestSpacingMs",
  "acquisition.jitterMaxMs",
  "acquisition.requestConcurrency",
  "acquisition.immediateRetryCount",
  "acquisition.lateRetryRounds",
  "acquisition.inventoryTimeoutMs",
  "acquisition.conversationTimeoutMs",
  "acquisition.fileTimeoutMs",
  "ui.density",
  "ui.logPanePercent",
  "ui.autoScroll",
  "ui.reducedMotion",
] as const satisfies readonly SettingId[]);

const GROUP_LABELS = Object.freeze({
  acquisition: "Source, pacing & resilience",
  ui: "Interface",
} as const);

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

function resilientStorage(
  windowValue: Window,
): WebStorageLike {
  const memory =
    new Map<string, string>();
  let storage: Storage | null = null;
  try {
    storage =
      windowValue.localStorage;
  } catch {
    storage = null;
  }
  return {
    getItem(key) {
      try {
        const value =
          storage?.getItem(key) ??
          null;
        return value ??
          memory.get(key) ??
          null;
      } catch {
        return memory.get(key) ?? null;
      }
    },
    setItem(key, value) {
      memory.set(key, value);
      try {
        storage?.setItem(key, value);
      } catch {
        // The in-memory copy remains authoritative for this session.
      }
    },
    removeItem(key) {
      memory.delete(key);
      try {
        storage?.removeItem(key);
      } catch {
        // The in-memory copy remains authoritative for this session.
      }
    },
  };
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
      "setting-value";
    output.textContent =
      Array.isArray(
        descriptor.currentValue,
      )
        ? descriptor.currentValue.join(", ")
        : String(descriptor.currentValue);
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
  const store =
    new SettingsStore(
      new WebStorageSettingsPersistence(
        resilientStorage(
          input.windowValue,
        ),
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
      surface.model().filter(
        (descriptor) =>
          (
            ACTIVE_SETTING_IDS as
              readonly string[]
          ).includes(
            descriptor.id,
          ),
      );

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
            const id of
              ACTIVE_SETTING_IDS
          ) {
            await store.reset(id);
          }
          commitRuntime();
          render(
            "Active settings restored to defaults.",
          );
        })();
      },
    );
    header.append(
      headerCopy,
      resetAll,
    );

    const groups =
      documentValue.createElement("div");
    groups.className =
      "settings-groups";

    for (const group of [
      "acquisition",
      "ui",
    ] as const) {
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
        group === "acquisition"
          ? "Choose which signed-in scopes are scanned, then tune bounded pacing and retry budgets. Provider concurrency remains fixed at one."
          : "Display preferences affect this manager without changing archive semantics.";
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
    status.textContent =
      message ??
      "Preferences are ready.";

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
    },
  });
}
