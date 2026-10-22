/** Minimal fake DOM for R8 UI unit tests (no DOM library in the toolchain). */
export class FakeEl {
  readonly dataset: Record<string, string> = {};
  readonly children: FakeEl[] = [];
  readonly attributes = new Map<string, string>();
  readonly listeners = new Map<string, Array<() => void>>();
  className = ""; textContent: string | null = null; type = ""; removed = false; focused = false;
  constructor(readonly tagName: string) {}
  setAttribute(n: string, v: string): void { this.attributes.set(n, v); }
  append(...n: FakeEl[]): void { this.children.push(...n); }
  remove(): void { this.removed = true; }
  focus(): void { this.focused = true; }
  addEventListener(t: string, l: () => void): void { this.listeners.set(t, [...(this.listeners.get(t) ?? []), l]); }
  click(): void { for (const l of this.listeners.get("click") ?? []) l(); }
  querySelector<T>(sel: string): T | null {
    const tag = sel.startsWith("style[") ? "style" : sel;
    return (this.find((n) => n.tagName === tag) as unknown as T) ?? null;
  }
  find(p: (n: FakeEl) => boolean): FakeEl | null {
    for (const c of this.children) { if (p(c)) return c; const x = c.find(p); if (x) return x; } return null;
  }
  all(p: (n: FakeEl) => boolean): FakeEl[] { const out: FakeEl[] = []; for (const c of this.children) { if (p(c)) out.push(c); out.push(...c.all(p)); } return out; }
}
export function fakeTimers() {
  const timeouts = new Map<number, { fn: () => void; ms: number }>(); const intervals = new Map<number, { fn: () => void; ms: number }>(); let id = 0;
  const win = {
    setTimeout(fn: () => void, ms: number) { id += 1; timeouts.set(id, { fn, ms }); return id; },
    clearTimeout(i: number) { timeouts.delete(i); },
    setInterval(fn: () => void, ms: number) { id += 1; intervals.set(id, { fn, ms }); return id; },
    clearInterval(i: number) { intervals.delete(i); },
  };
  return { win, timeouts, intervals };
}
