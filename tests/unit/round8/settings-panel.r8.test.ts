import { describe, expect, it, vi } from "vitest";
import { formatMillisecondHint, mountSettingsPanel } from "../../../src/ui/settings-panel.js";

class El {
  children: El[] = []; className = ""; textContent = ""; value = ""; checked = false; type = ""; disabled = false;
  min = ""; max = ""; step = ""; dataset: Record<string, string> = {}; attrs: Record<string, string> = {};
  styleProps: Record<string, string> = {}; style = { setProperty: (k: string, v: string) => { this.styleProps[k] = v; } };
  listeners: Record<string, (() => void)[]> = {};
  constructor(public tagName: string, public ownerDocument?: unknown) {}
  append(...c: El[]) { this.children.push(...c); }
  replaceChildren(...c: El[]) { this.children = c; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(t: string, f: () => void) { (this.listeners[t] ??= []).push(f); }
  fire(t: string) { for (const f of this.listeners[t] ?? []) f(); }
  all(p: (e: El) => boolean): El[] { return this.children.flatMap((c) => [...(p(c) ? [c] : []), ...c.all(p)]); }
}
const doc = { createElement: (t: string) => new El(t) };
function setup(opts: { storage?: Record<string, string>; throwStorage?: boolean; busy?: boolean; noSlot?: boolean } = {}) {
  const section = new El("section");
  const host = new El("div", doc) as El & { shadowRoot: unknown };
  host.shadowRoot = { querySelector: (sel: string) => (opts.noSlot ? null : sel === '[data-cbm-section="settings-controls"]' ? section : null) };
  const store = opts.storage ?? {};
  const ls = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  const windowValue = opts.throwStorage ? { get localStorage(): never { throw new Error("fake denied"); } } : { localStorage: ls };
  let busy = opts.busy ?? false;
  const onChange = vi.fn();
  const ctl = mountSettingsPanel({ manager: { host } as never, windowValue: windowValue as never, isBusy: () => busy, onRuntimeSettingsChange: onChange });
  return { ctl, host, section, store, onChange, setBusy: (b: boolean) => { busy = b; } };
}
const flush = () => new Promise((r) => setTimeout(r, 0));
const status = (s: El) => s.all((e) => e.className === "settings-status")[0]!.textContent;
const control = (s: El, id: string) => s.all((e) => e.dataset.settingId === id)[0]!;
const KEY = "chatgpt-backup-manager.settings";

describe("r8 settings panel", () => {
  it("mounts durable defaults into the slot and host dataset", async () => {
    const { ctl, host, section, onChange } = setup();
    await ctl.ready;
    expect(ctl.version).toBe("ps-polish-1");
    expect([host.dataset.cbmDensity, host.dataset.cbmAutoScroll, host.dataset.cbmSettingsPersistence, host.styleProps["--cbm-log-pane-percent"], host.styleProps["--cbm-log-pane-height"]])
      .toEqual(["comfortable", "true", "durable", "35%", "35vh"]);
    expect(section.all((e) => e.className === "settings-group").map((g) => g.children[0]!.children[0]!.textContent)).toEqual([
      "Source, pacing & resilience", "Processing & selection", "Canonical outputs", "Archive integrity", "Activity & diagnostics", "Interface"]);
    expect(status(section)).toBe("Preferences are ready.");
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it("changing and resetting density persists, re-renders and notifies", async () => {
    const { ctl, host, section, store, onChange } = setup();
    await ctl.ready;
    const sel = control(section, "ui.density").all((e) => e.tagName === "select")[0]!;
    sel.value = "compact"; sel.fire("change"); await flush(); await flush();
    expect([ctl.runtimeSettings().ui.density, host.dataset.cbmDensity, status(section)]).toEqual(["compact", "compact", "Density updated."]);
    expect(JSON.parse(store[KEY]!)).toEqual({ schemaVersion: 1, overrides: { "ui.density": "compact" } });
    expect(onChange).toHaveBeenCalledTimes(2);
    const reset = control(section, "ui.density").all((e) => e.tagName === "button")[0]!;
    reset.fire("click"); await flush(); await flush();
    expect([ctl.runtimeSettings().ui.density, status(section)]).toEqual(["comfortable", "Density reset."]);
    expect(control(section, "ui.density").all((e) => e.tagName === "button")).toEqual([]);
  });
  it("rejects out-of-range numbers without changing runtime", async () => {
    const { ctl, section } = setup();
    await ctl.ready;
    const num = control(section, "ui.logPanePercent").all((e) => e.tagName === "input")[0]!;
    expect([num.min, num.max, num.step, num.value]).toEqual(["20", "70", "5", "35"]);
    num.value = "75"; num.fire("change"); await flush(); await flush();
    expect(ctl.runtimeSettings().ui.logPanePercent).toBe(35);
    expect(status(section)).not.toBe("Log pane size updated.");
    num.value = "70"; num.fire("change"); await flush(); await flush();
    expect([ctl.runtimeSettings().ui.logPanePercent, status(section)]).toEqual([70, "Log pane size updated."]);
  });
  it("busy run blocks changes and disables reset-all", async () => {
    const { ctl, section, store } = setup({ busy: true });
    await ctl.ready;
    expect(section.all((e) => e.textContent === "Reset active settings")[0]!.disabled).toBe(true);
    const sel = control(section, "ui.density").all((e) => e.tagName === "select")[0]!;
    sel.value = "compact"; sel.fire("change"); await flush();
    expect([ctl.runtimeSettings().ui.density, status(section), store[KEY]]).toEqual(["comfortable", "Finish the active run before changing runtime settings.", undefined]);
  });
  it("unavailable localStorage falls back to session-only with the exact reason", async () => {
    const { ctl, host, section } = setup({ throwStorage: true });
    await ctl.ready;
    expect(host.dataset.cbmSettingsPersistence).toBe("session-only");
    expect(status(section)).toBe("Preferences are ready. Settings are currently session-only because durable browser storage is unavailable: localStorage is unavailable: fake denied");
  });
  it("corrupt stored settings recover defaults without overwriting the evidence", async () => {
    const { ctl, host, section, store } = setup({ storage: { [KEY]: "{not json" } });
    await ctl.ready;
    expect(host.dataset.cbmSettingsPersistence).toBe("recovered-defaults");
    expect(store[KEY]).toBe("{not json");
    expect(status(section)).toBe("Preferences are ready. Persisted settings were invalid or unreadable, so safe defaults were recovered without overwriting the original stored evidence.");
  });
  it("missing slot throws; destroy stops rendering", async () => {
    expect(() => setup({ noSlot: true })).toThrow("settings control surface slot is missing");
    const { ctl, section } = setup();
    ctl.destroy(); await ctl.ready;
    expect(section.children).toEqual([]);
  });
  it("formats millisecond hints, shows fixed invariants as text and links hints to inputs", async () => {
    expect([0, 250, 1000, 1500, 59_999, 60_000, 90_000, 180_000, 3_600_000, 3_900_000].map(formatMillisecondHint)).toEqual([
      "= 0 ms", "= 250 ms", "= 1 s", "= 1.5 s", "= 1 min", "= 1 min", "= 1 min 30 s", "= 3 min", "= 1 h", "= 1 h 5 min"]);
    expect([formatMillisecondHint(-1), formatMillisecondHint(Number.NaN)]).toEqual(["", ""]);
    const { ctl, section } = setup();
    await ctl.ready;
    const ms = section.all((e) => e.dataset.settingId !== undefined && e.dataset.settingId.endsWith("Ms"))[0]!;
    const input = ms.all((e) => e.tagName === "input")[0]!;
    const hint = ms.all((e) => e.className === "setting-hint")[0]!;
    expect(input.attrs["aria-describedby"]).toBe(hint.attrs["id"]);
    expect(hint.textContent).toMatch(/^= /);
    const fixed = section.all((e) => e.className === "setting-value setting-fixed").map((e) => e.textContent);
    expect(fixed.length).toBeGreaterThan(0);
    expect(fixed.every((text) => text === "Required" || text.startsWith("Fixed: "))).toBe(true);
  });
});
