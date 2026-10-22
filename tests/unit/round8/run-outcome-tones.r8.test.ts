import { describe, expect, it } from "vitest";

import { renderWorkflowRunState } from "../../../src/ui/operational-state.js";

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

function render(counts: Record<string, number>) {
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
  renderWorkflowRunState(controller, { runId: "run-r8j", mode: "incremental-sync", phase: "partial", detail: "fake", ...counts });
  return state
    .all((e) => e.className === "run-outcome")
    .map((chip) => [chip.textContent, chip.dataset.tone ?? null]);
}

describe("R8J gap: run outcome chip tones (exact output)", () => {
  it("all-zero counts: attention-class chips are neutral at exactly 0, good-class chips have no tone", () => {
    expect(render({ cancelled: 0 })).toEqual([
      ["Committed 0", null],
      ["Unchanged 0", null],
      ["Rejected 0", "neutral"],
      ["Unavailable 0", "neutral"],
      ["Failed 0", "neutral"],
      ["Skipped 0", "neutral"],
      ["Cancelled 0", "neutral"],
      ["Retry waiting 0", "neutral"],
      ["Blocked 0", "neutral"],
    ]);
  });

  it("count 1: problems are attention, successes are good; Cancelled is never good (BUG-R8-16)", () => {
    expect(render({ committed: 1, unchanged: 1, rejected: 1, unavailable: 1, failed: 1, skipped: 1, cancelled: 1, retryWaiting: 1, blocked: 1 })).toEqual([
      ["Committed 1", "good"],
      ["Unchanged 1", "good"],
      ["Rejected 1", "attention"],
      ["Unavailable 1", "attention"],
      ["Failed 1", "attention"],
      ["Skipped 1", "attention"],
      ["Cancelled 1", "attention"],
      ["Retry waiting 1", "attention"],
      ["Blocked 1", "attention"],
    ]);
  });

  it("Cancelled chip is omitted when the count is not reported", () => {
    expect(render({ blocked: 2 }).map(([label]) => label)).toEqual([
      "Committed 0", "Unchanged 0", "Rejected 0", "Unavailable 0", "Failed 0", "Skipped 0", "Retry waiting 0", "Blocked 2",
    ]);
  });
});
