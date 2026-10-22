import { afterEach, describe, expect, it, vi } from "vitest";
import { createProductionCollisionDecisionUi, PRODUCTION_COLLISION_UI_VERSION } from "../../../src/ui/production-collision-decision.js";
import { FakeEl, fakeTimers } from "../../helpers/fake-dom.js";

function setup() {
  const shadow = new FakeEl("shadow");
  const doc = { createElement: (t: string) => new FakeEl(t) };
  const manager = { host: { shadowRoot: shadow, ownerDocument: doc } } as never;
  const t = fakeTimers();
  const ui = createProductionCollisionDecisionUi(manager, t.win as never);
  return { shadow, t, ui };
}
const req = (now: number) => ({ objectKind: "conversation", displayName: "Fake Duplicate Title", window: { requestedPath: "General/Fake Duplicate Title",
  safeChoices: [ { versionNumber: 2, relativePath: "General/Fake Duplicate Title (Version 2)" }, { versionNumber: 3, relativePath: "General/Fake Duplicate Title (Version 3)" } ], openedAtMs: now, expiresAtMs: now + 10_000 } }) as never;

afterEach(() => vi.useRealTimers());
describe("R8 production-collision-decision UI (verified output)", () => {
  it("renders exact dialog text/buttons and resolves the clicked version", async () => {
    vi.useFakeTimers(); vi.setSystemTime(1_000_000);
    const { shadow, t, ui } = setup();
    expect(ui.version).toBe(PRODUCTION_COLLISION_UI_VERSION);
    expect(shadow.all((n) => n.tagName === "style").length).toBe(1);
    const p = ui.port.decide(req(1_000_000));
    const dialog = shadow.find((n) => n.className === "cbm-collision-dialog")!;
    expect([...dialog.attributes]).toEqual([["role", "alertdialog"], ["aria-modal", "true"], ["aria-label", "Archive path collision"]]);
    expect(dialog.children.map((c) => c.textContent)).toEqual([
      "Archive path collision",
      "A different conversation already owns the requested path for “Fake Duplicate Title”. Choose a safe Version N path, or the smallest safe version will be selected automatically after ten seconds.",
      "General/Fake Duplicate Title", "Automatic safe version in 10 second(s).", null,
    ]);
    const buttons = shadow.all((n) => n.tagName === "button");
    expect(buttons.map((b) => [b.textContent, b.dataset.cbmCollisionVersion, b.focused])).toEqual([
      ["Use Version 2: General/Fake Duplicate Title (Version 2)", "2", true], ["Use Version 3: General/Fake Duplicate Title (Version 3)", "3", false]]);
    expect([...t.timeouts.values()].map((x) => x.ms)).toEqual([10_000]);
    expect([...t.intervals.values()].map((x) => x.ms)).toEqual([250]);
    await expect(ui.port.decide(req(1_000_000))).rejects.toThrow("a collision decision window is already active");
    vi.setSystemTime(1_000_000 + 8_001); [...t.intervals.values()][0]!.fn();
    expect(dialog.children[3]!.textContent).toBe("Automatic safe version in 2 second(s).");
    buttons[1]!.click();
    await expect(p).resolves.toBe(3);
    expect(shadow.find((n) => n.className === "cbm-collision-overlay")!.removed).toBe(true);
    expect([t.timeouts.size, t.intervals.size]).toEqual([0, 0]);
  });
  it("times out to null (automatic smallest version) and shows the final countdown text", async () => {
    vi.useFakeTimers(); vi.setSystemTime(5_000);
    const { shadow, t, ui } = setup();
    const p = ui.port.decide(req(-5_000));
    expect(shadow.find((n) => n.className === "cbm-collision-countdown")!.textContent).toBe("Automatic safe version is being selected.");
    expect([...t.timeouts.values()][0]!.ms).toBe(0);
    [...t.timeouts.values()][0]!.fn();
    await expect(p).resolves.toBe(null);
    const p2 = ui.port.decide(req(5_000)); // a new window is allowed after settling
    ui.destroy(); ui.destroy();
    await expect(p2).rejects.toThrow("collision decision cancelled because the decision UI was destroyed");
  });
  it("requires a ShadowRoot", () => {
    expect(() => createProductionCollisionDecisionUi({ host: { shadowRoot: null, ownerDocument: {} } } as never, {} as never)).toThrow("production collision UI requires the manager ShadowRoot");
  });
});
