import { describe, expect, it } from "vitest";

import { renderWorkflowRunState } from "../../src/ui/operational-state.js";

/** Minimal element double: enough DOM surface for renderWorkflowRunState. */
class El {
  children: El[] = [];
  className = "";
  textContent = "";
  hidden = false;
  open = false;
  title = "";
  dataset: Record<string, string> = {};
  attrs: Record<string, string> = {};
  style: Record<string, string> = {};
  constructor(public tagName: string) {}
  get firstChild(): El | null { return this.children[0] ?? null; }
  append(...c: (El | string)[]) { for (const x of c) this.children.push(typeof x === "string" ? Object.assign(new El("#text"), { textContent: x }) : x); }
  appendChild(c: El) { this.children.push(c); return c; }
  removeChild(c: El) { this.children = this.children.filter((x) => x !== c); return c; }
  replaceChildren(...c: El[]) { this.children = c; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  removeAttribute(k: string) { delete this.attrs[k]; }
  addEventListener() {}
  all(p: (e: El) => boolean): El[] { return this.children.flatMap((c) => [...(p(c) ? [c] : []), ...c.all(p)]); }
}

type Phase = "starting" | "running" | "complete" | "partial" | "cancelled" | "failed";

function render(phase: Phase, extra: Record<string, unknown> = {}) {
  const state = new El("section");
  const log = new El("section");
  const doc = { createElement: (t: string) => new El(t) };
  const controller = {
    host: {
      ownerDocument: doc,
      shadowRoot: {
        querySelector: (sel: string) =>
          sel === '[data-cbm-section="operational-state"]' ? state : sel === '[data-cbm-section="live-log"]' ? log : null,
      },
    },
  } as never;
  renderWorkflowRunState(controller, { runId: "run-b1", mode: "full-export", phase, detail: "fixture", ...extra });
  const text = [state, ...state.all(() => true)].map((e) => e.textContent).join(" | ");
  const indeterminate = state.all((e) => e.dataset.indeterminate === "true").length;
  return { text, indeterminate, state };
}

const STALE = ["Resolving", "not settled yet", "not available yet", "No request accounting yet", "Not attached"];

describe("B1: terminal run telemetry is not shown as live", () => {
  for (const phase of ["complete", "partial", "cancelled", "failed"] as const) {
    it(phase + " without telemetry shows ended labels and no pulsing lane", () => {
      const { text, indeterminate, state } = render(phase);
      for (const stale of STALE) expect(text, stale).not.toContain(stale);
      expect(indeterminate).toBe(0);
      expect(text).toContain("Not recorded");
      expect(text).toContain("Run ended");
      expect(text).toContain("Ended");
      expect(state.dataset.cbmRuntimeStatus).toBe(phase);
    });
  }

  it("a known terminal source mode is still named", () => {
    const { text } = render("cancelled", { sourceMode: "live" });
    expect(text).toContain("Signed-in live");
  });

  it("running without telemetry keeps the live placeholders and the indeterminate lane", () => {
    const { text, indeterminate } = render("running");
    expect(text).toContain("Resolving");
    expect(text).toContain("Source acquisition has not settled yet");
    expect(text).toContain("Remote request scheduler state is not available yet");
    expect(text).toContain("No request accounting yet");
    expect(text).toContain("Not attached");
    expect(indeterminate).toBeGreaterThan(0);
  });
});
