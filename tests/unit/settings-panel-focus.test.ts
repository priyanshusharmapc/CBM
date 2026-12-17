import { describe, expect, it, vi } from "vitest";

// G3: give a few definitions display labels without touching the real schema.
// The stored values stay the raw tokens; only the rendered text changes.
vi.mock("../../src/settings/settings-schema.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../src/settings/settings-schema.js")>();
  return {
    ...original,
    SETTING_DEFINITIONS: Object.freeze(
      original.SETTING_DEFINITIONS.map((definition) => {
        if (definition.id === "ui.density") {
          return Object.freeze({ ...definition, optionLabels: Object.freeze({ compact: "Compact rows" }) });
        }
        if (definition.id === "logging.privacyDiagnostics") {
          return Object.freeze({ ...definition, optionLabels: Object.freeze({ "content-free": "Content-free only" }) });
        }
        if (definition.id === "acquisition.scanScopes" && definition.constraints.kind === "multi-select") {
          const first = definition.constraints.options[0]!;
          return Object.freeze({ ...definition, optionLabels: Object.freeze({ [first]: "First scope label" }) });
        }
        return definition;
      }),
    ),
  };
});

const { fixedValueText, formatByteHint, mountSettingsPanel } = await import("../../src/ui/settings-panel.js");
const { SETTING_DEFINITIONS } = await import("../../src/settings/settings-schema.js");

interface FakeRoot {
  activeElement: El | null;
  querySelector(selector: string): El | null;
}

class El {
  children: El[] = [];
  className = "";
  textContent = "";
  value = "";
  checked = false;
  type = "";
  disabled = false;
  min = "";
  max = "";
  step = "";
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  style = { setProperty: (_key: string, _value: string) => undefined };
  listeners: Record<string, (() => void)[]> = {};
  constructor(public tagName: string, private readonly root: FakeRoot, public ownerDocument?: unknown) {}
  append(...children: El[]) { this.children.push(...children); }
  replaceChildren(...children: El[]) { this.children = children; }
  setAttribute(key: string, value: string) { this.attrs[key] = value; }
  getAttribute(key: string) { return this.attrs[key] ?? null; }
  addEventListener(type: string, listener: () => void) { (this.listeners[type] ??= []).push(listener); }
  fire(type: string) { for (const listener of this.listeners[type] ?? []) listener(); }
  focus() { this.root.activeElement = this; }
  all(predicate: (element: El) => boolean): El[] {
    return this.children.flatMap((child) => [...(predicate(child) ? [child] : []), ...child.all(predicate)]);
  }
}

function setup() {
  const root: FakeRoot = { activeElement: null, querySelector: () => null };
  const doc = { createElement: (tag: string) => new El(tag, root) };
  const section = new El("section", root);
  const host = new El("div", root, doc) as El & { shadowRoot: FakeRoot };
  root.querySelector = (selector: string) =>
    selector === '[data-cbm-section="settings-controls"]' ? section : null;
  host.shadowRoot = root;
  const store: Record<string, string> = {};
  const localStorage = {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
  };
  const ctl = mountSettingsPanel({
    manager: { host } as never,
    windowValue: { localStorage } as never,
    isBusy: () => false,
  });
  return { ctl, root, section };
}

const flush = async () => { for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };
const row = (section: El, id: string) => section.all((element) => element.dataset.settingId === id)[0]!;
const inputOf = (section: El, id: string) => row(section, id).all((element) => element.tagName === "input" || element.tagName === "select")[0]!;
const resetOf = (section: El, id: string) => row(section, id).all((element) => element.tagName === "button")[0];
const byId = (section: El, id: string) => section.all((element) => element.attrs.id === id)[0];
const statusText = (section: El) => section.all((element) => element.className === "settings-status")[0]!.textContent;

const SPACING = "acquisition.requestSpacingMs";
const JITTER = "acquisition.jitterMaxMs";

describe("settings panel focus and descriptions (G1)", () => {
  it("keeps focus on the next field after a change commits on Tab", async () => {
    const { ctl, root, section } = setup();
    await ctl.ready;
    const spacing = inputOf(section, SPACING);
    const jitterBefore = inputOf(section, JITTER);
    // Tab: focus has already moved to the next field when `change` fires on the first.
    jitterBefore.focus();
    spacing.value = String(Number(spacing.value) + Number(spacing.step));
    spacing.fire("change");
    await flush();
    expect(statusText(section)).toBe("Minimum request spacing updated.");
    const jitterAfter = inputOf(section, JITTER);
    expect(jitterAfter).not.toBe(jitterBefore);
    expect(root.activeElement).toBe(jitterAfter);
    expect(jitterAfter.attrs["data-cbm-focus-key"]).toBe(JITTER + ":input");
  });

  it("keeps focus on the same field when the change commits with Enter", async () => {
    const { ctl, root, section } = setup();
    await ctl.ready;
    const spacing = inputOf(section, SPACING);
    spacing.focus();
    spacing.value = String(Number(spacing.value) + Number(spacing.step));
    spacing.fire("change");
    await flush();
    expect(root.activeElement).toBe(inputOf(section, SPACING));
  });

  it("does not take focus when nothing in the panel was focused", async () => {
    const { ctl, root, section } = setup();
    await ctl.ready;
    const outside = new El("button", root);
    outside.focus();
    const spacing = inputOf(section, SPACING);
    spacing.value = String(Number(spacing.value) + Number(spacing.step));
    spacing.fire("change");
    await flush();
    expect(root.activeElement).toBe(outside);
  });

  it("moves focus to the input when Reset disappears after restoring the default", async () => {
    const { ctl, root, section } = setup();
    await ctl.ready;
    const density = inputOf(section, "ui.density");
    density.value = "compact";
    density.fire("change");
    await flush();
    const reset = resetOf(section, "ui.density")!;
    expect(reset.textContent).toBe("Reset");
    expect(reset.attrs["aria-label"]).toBeUndefined();
    expect(reset.attrs["aria-describedby"]).toBe("cbm-setting-desc-ui.density");
    expect(reset.attrs["data-cbm-focus-key"]).toBe("ui.density:reset");
    reset.focus();
    reset.fire("click");
    await flush();
    expect(statusText(section)).toBe("Density reset.");
    expect(resetOf(section, "ui.density")).toBeUndefined();
    expect(root.activeElement).toBe(inputOf(section, "ui.density"));
  });

  it("names no control after another setting's label, so label lookups stay unambiguous", async () => {
    const { ctl, section } = setup();
    await ctl.ready;
    // Move several settings off their defaults so every kind of Reset button renders.
    for (const id of [SPACING, "ui.density", "ui.autoScroll", "processing.bufferBytes"]) {
      const control = inputOf(section, id);
      if (control.type === "checkbox") control.checked = !control.checked;
      else if (control.tagName === "select") control.value = "compact";
      else control.value = String(Number(control.value) + Number(control.step));
      control.fire("change");
      await flush();
    }
    const resets = section.all((element) => element.className === "control setting-reset");
    expect(resets.length).toBeGreaterThanOrEqual(4);
    for (const reset of resets) {
      const id = reset.attrs["data-cbm-focus-key"]!.replace(/:reset$/, "");
      expect(reset.textContent).toBe("Reset");
      expect(reset.attrs["aria-label"]).toBeUndefined();
      expect(reset.attrs["aria-describedby"]).toBe("cbm-setting-desc-" + id);
    }
    // Mirrors Playwright getByLabel substring matching: each setting label
    // must name exactly one element through aria-label.
    for (const definition of SETTING_DEFINITIONS) {
      const labelled = section.all((element) =>
        (element.attrs["aria-label"] ?? "").toLowerCase().includes(definition.label.toLowerCase()));
      expect(labelled.length, definition.id).toBeLessThanOrEqual(1);
    }
  });

  it("keeps focus on Reset active settings after a reset of everything", async () => {
    const { ctl, root, section } = setup();
    await ctl.ready;
    const resetAll = section.all((element) => element.textContent === "Reset active settings")[0]!;
    resetAll.focus();
    resetAll.fire("click");
    await flush();
    const after = section.all((element) => element.textContent === "Reset active settings")[0]!;
    expect(after).not.toBe(resetAll);
    expect(root.activeElement).toBe(after);
  });

  it("links each control to its description, unit and value hint", async () => {
    const { ctl, section } = setup();
    await ctl.ready;
    const definition = (id: string) => SETTING_DEFINITIONS.find((candidate) => candidate.id === id)!;

    // Hinted fields keep a single-ID aria-describedby (the hint); the setting
    // description is carried by aria-description instead.
    const spacing = inputOf(section, SPACING);
    expect(spacing.attrs["aria-describedby"]).toBe("cbm-hint-" + SPACING);
    expect(spacing.attrs["aria-description"]).toBe(definition(SPACING).description);
    expect(byId(section, "cbm-hint-" + SPACING)!.textContent).toMatch(/^= /);
    expect(byId(section, "cbm-unit-" + SPACING)!.textContent).toBe("ms");
    expect(byId(section, "cbm-setting-desc-" + SPACING)!.textContent).toBe(definition(SPACING).description);

    const paneTokens = inputOf(section, "ui.logPanePercent").attrs["aria-describedby"]!.split(" ");
    expect(paneTokens).toEqual(["cbm-unit-ui.logPanePercent", "cbm-setting-desc-ui.logPanePercent"]);
    expect(byId(section, "cbm-unit-ui.logPanePercent")!.textContent).toBe("%");
    expect(inputOf(section, "ui.logPanePercent").attrs["aria-description"]).toBeUndefined();

    expect(inputOf(section, "ui.density").attrs["aria-describedby"]).toBe("cbm-setting-desc-ui.density");
    expect(inputOf(section, "ui.autoScroll").attrs["aria-describedby"]).toBe("cbm-setting-desc-ui.autoScroll");
    const scopes = row(section, "acquisition.scanScopes").all((element) => element.attrs.role === "group")[0]!;
    expect(scopes.attrs["aria-describedby"]).toBe("cbm-setting-desc-acquisition.scanScopes");

    // Every referenced id exists exactly once in the rendered panel.
    const referenced = section
      .all((element) => element.attrs["aria-describedby"] !== undefined)
      .flatMap((element) => element.attrs["aria-describedby"]!.split(" "));
    for (const id of referenced) {
      expect(section.all((element) => element.attrs.id === id), id).toHaveLength(1);
    }
  });
});

describe("settings panel labels and hints (G3)", () => {
  it("formats binary byte hints", () => {
    expect([0, 1023, 1024, 1536, 64 * 1024 * 1024, 512 * 1024 * 1024, 1024 ** 3].map(formatByteHint)).toEqual([
      "= 0 B", "= 1023 B", "= 1 KiB", "= 1.5 KiB", "= 64 MiB", "= 512 MiB", "= 1 GiB"]);
    expect([formatByteHint(-1), formatByteHint(Number.NaN)]).toEqual(["", ""]);
  });

  it("shows a byte hint and unit on byte fields and updates it while typing", async () => {
    const { ctl, section } = setup();
    await ctl.ready;
    const bytes = inputOf(section, "processing.bufferBytes");
    const hint = byId(section, "cbm-hint-processing.bufferBytes")!;
    expect(hint.className).toBe("setting-hint");
    expect(hint.textContent).toBe(formatByteHint(Number(bytes.value)));
    expect(byId(section, "cbm-unit-processing.bufferBytes")!.textContent).toBe("bytes");
    expect(bytes.attrs["aria-describedby"]).toBe("cbm-hint-processing.bufferBytes");
    expect(bytes.attrs["aria-description"]).toBe(
      SETTING_DEFINITIONS.find((candidate) => candidate.id === "processing.bufferBytes")!.description,
    );
    bytes.value = String(64 * 1024 * 1024);
    bytes.fire("input");
    expect(hint.textContent).toBe("= 64 MiB");
  });

  it("uses optional option labels for select, multi-select and fixed values", async () => {
    const { ctl, section } = setup();
    await ctl.ready;
    const density = inputOf(section, "ui.density");
    const options = density.all((element) => element.tagName === "option");
    expect(options.map((option) => [option.value, option.textContent])).toEqual([
      ["comfortable", "comfortable"],
      ["compact", "Compact rows"],
    ]);
    // Unlabelled options keep the existing hyphen-to-space presentation.
    const motion = inputOf(section, "ui.reducedMotion").all((element) => element.tagName === "option");
    expect(motion.map((option) => option.textContent)).toContain("no preference");

    const scopeLabels = row(section, "acquisition.scanScopes")
      .all((element) => element.className === "setting-multi-option")
      .map((label) => [label.children[0]!.value, label.children[1]!.textContent]);
    const scopeDefinition = SETTING_DEFINITIONS.find((candidate) => candidate.id === "acquisition.scanScopes")!;
    expect(scopeDefinition.constraints.kind).toBe("multi-select");
    expect(scopeLabels[0]).toEqual([
      scopeDefinition.constraints.kind === "multi-select" ? scopeDefinition.constraints.options[0] : "",
      "First scope label",
    ]);

    const fixed = (id: string) => row(section, id).all((element) => element.className === "setting-value setting-fixed")[0]!.textContent;
    expect(fixed("logging.privacyDiagnostics")).toBe("Fixed: Content-free only");
    expect(fixed("archive.integrityLevel")).toBe("Fixed: sha256");
    const allFixed = section.all((element) => element.className === "setting-value setting-fixed").map((element) => element.textContent);
    expect(allFixed.length).toBeGreaterThan(0);
    expect(allFixed.every((text) => text === "Required" || text.startsWith("Fixed: "))).toBe(true);
  });

  it("keeps Required and the Fixed prefix and ignores inherited label keys", () => {
    expect(fixedValueText(true)).toBe("Required");
    expect(fixedValueText(true, { true: "Yes" })).toBe("Required");
    expect(fixedValueText("sha256")).toBe("Fixed: sha256");
    expect(fixedValueText(["a", "b"], { a: "Alpha" })).toBe("Fixed: Alpha, b");
    expect(fixedValueText("constructor", {})).toBe("Fixed: constructor");
    expect(fixedValueText("x", { x: "  " })).toBe("Fixed: x");
  });
});
