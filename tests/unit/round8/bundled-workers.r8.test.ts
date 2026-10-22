import { afterEach, describe, expect, it, vi } from "vitest";

const g = globalThis as Record<string, unknown>;
afterEach(() => { delete g.__CBM_SQLITE_INDEX_WORKER_SOURCE__; delete g.__CBM_LOCAL_PROCESSING_WORKER_SOURCE__; vi.resetModules(); });

function fakeWindow() {
  const log: string[] = [];
  const blobs: string[] = [];
  class FakeBlob { constructor(parts: string[], o: { type: string }) { blobs.push(parts.join("") + "|" + o.type); } }
  class FakeWorker {
    constructor(url: string, o: Record<string, string>) { log.push("new " + url + " " + JSON.stringify(o)); }
    addEventListener(t: string) { log.push("listen " + t); }
    removeEventListener(t: string) { log.push("unlisten " + t); }
    postMessage() { log.push("post"); }
    terminate() { log.push("terminate"); }
  }
  const URLx = { createObjectURL: () => { log.push("create"); return "blob:fake-1"; }, revokeObjectURL: (u: string) => log.push("revoke " + u) };
  return { win: { Worker: FakeWorker, Blob: FakeBlob, URL: URLx } as never, log, blobs };
}
const NEWLOG = ["new blob:fake-1 {\"type\":\"module\",\"name\":\"chatgpt-backup-local-processing\"}"]; // concurrency 1 => exactly one eager worker
describe("R8 bundled worker factories (verified output)", () => {
  it("archive index worker: decodes UTF-8 source, module worker, single dispose", async () => {
    g.__CBM_SQLITE_INDEX_WORKER_SOURCE__ = "self.x='é✓';";
    const m = await import("../../../src/index/bundled-worker.js");
    const w = fakeWindow();
    const h = m.createBundledArchiveIndexWorker(w.win);
    expect(h.version).toBe("bundled-sqlite-worker-1");
    expect(w.blobs).toEqual(["self.x='é✓';|text/javascript"]);
    expect(w.log.slice(0, 2)).toEqual(["create", 'new blob:fake-1 {"type":"module"}']);
    h.dispose(); h.dispose();
    expect(w.log.filter((l) => l === "terminate" || l.startsWith("revoke"))).toEqual(["terminate", "revoke blob:fake-1"]);
    expect(() => m.createBundledArchiveIndexWorker({ Worker: undefined, Blob, URL } as never)).toThrow("dedicated Worker and Blob URL support are required for the canonical Archive Index runtime");
  });
  it("local processing pool: named module workers, revoke on dispose", async () => {
    g.__CBM_LOCAL_PROCESSING_WORKER_SOURCE__ = "// fake worker";
    const m = await import("../../../src/workers/bundled-local-processing.js");
    const w = fakeWindow();
    const h = m.createBundledLocalProcessingPool(w.win, { concurrency: 1 } as never);
    expect(h.version).toBe("bundled-local-processing-1");
    expect(w.blobs).toEqual(["// fake worker|text/javascript"]);
    h.dispose(); h.dispose();
    expect(w.log.filter((l) => l.startsWith("revoke"))).toEqual(["revoke blob:fake-1"]);
    expect(w.log.filter((l) => l.startsWith("new "))).toEqual(NEWLOG);
    expect(() => m.createBundledLocalProcessingPool({ Worker: class {}, Blob: undefined, URL } as never)).toThrow("dedicated Worker and Blob URL support are required for local processing");
  });
});
