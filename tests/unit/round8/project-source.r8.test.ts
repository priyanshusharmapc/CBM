import { describe, expect, it } from "vitest";
import type { ChatGptLiveClient, ChatGptLiveInventory } from "../../../src/acquisition/chatgpt-live-client.js";
import { PORTABLE_PRODUCTION_PATH_BUDGET, type ProductionArchiveRuntime } from "../../../src/application/production-archive-runtime.js";
import { persistSelectedProductionProjectSources } from "../../../src/application/production-project-source.js";
import { FileSystemAccessArchiveAdapter } from "../../../src/filesystem/file-system-access.js";
import { sha256Bytes } from "../../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../../helpers/memory-file-system-access.js";

// Fixture: a Project with a library of Sources (text note, image, sheet). Fake bytes only.
const inv = (files: Array<{ id: string; name: string; mimeType: string | null }>, extra: unknown[] = []): ChatGptLiveInventory => ({
  general: [], archived: [], starred: [], projectConversations: new Map(), paginationProofs: [],
  projects: [{ id: "g-p-fakeproj", name: "Fake Research Project", files: files.map((f) => ({ ...f, byteSize: 0 })), raw: {} }, ...extra],
}) as never;

function harness() {
  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  const indexed = new Map<string, Record<string, unknown>>();
  let payload: Record<string, Uint8Array> = {};
  const downloads: string[] = [];
  const client = { async downloadFile(i: { fileId: string; projectId: string }) { downloads.push(i.projectId + "/" + i.fileId); return payload[i.fileId]!; } } as unknown as ChatGptLiveClient;
  const worker = {
    async hierarchy() { return [...indexed.keys()].map((k) => ({ node_type: "project-source", canonical_id: k })); },
    async upsertProductionProjectSource(i: Record<string, unknown>) { indexed.set(String(i.sourceId), i); return { ...i }; },
    async productionProjectSourceState(id: string) { return indexed.get(id) ?? null; },
  };
  const runtime = { filesystem, pathBudget: PORTABLE_PRODUCTION_PATH_BUDGET, worker: { client: worker }, async persistIndexMutation(_: string, m: () => Promise<unknown>) { return m(); } } as unknown as ProductionArchiveRuntime;
  return { filesystem, indexed, downloads, client, runtime, set: (p: Record<string, Uint8Array>) => { payload = p; } };
}
const enc = (s: string) => new TextEncoder().encode(s);
const run = (h: ReturnType<typeof harness>, i: ChatGptLiveInventory, ids: string[], runId = "run-1") =>
  persistSelectedProductionProjectSources({ client: h.client, inventory: i, runtime: h.runtime, selectedProjectSourceIds: ids, runId, observedAt: "2026-10-14T00:00:00.000Z", maxBytes: 64 });

describe("R8 production-project-source (verified output)", () => {
  const files = [
    { id: "file-note", name: "fake-notes.txt", mimeType: "text/plain" },
    { id: "file-img", name: "fake-diagram.png", mimeType: "image/png" },
    { id: "file-sheet", name: "fake-data.csv", mimeType: null },
  ];
  it("persists each selected library Source with exact path, hash and index row", async () => {
    const h = harness();
    h.set({ "file-note": enc("fake note"), "file-img": new Uint8Array([137, 80, 78, 71]), "file-sheet": enc("a,b\n1,2\n") });
    const out = await run(h, inv(files), ["file-sheet", " file-note ", "file-note"]);
    expect(h.downloads).toEqual(["g-p-fakeproj/file-note", "g-p-fakeproj/file-sheet"]);
    expect(out.map((o) => [o.sourceId, o.relpath, o.byteSize, o.sha256, o.mimeType])).toEqual([
      ["file-note", out[0]!.relpath, 9, sha256Bytes(enc("fake note")), "text/plain"],
      ["file-sheet", out[1]!.relpath, 8, sha256Bytes(enc("a,b\n1,2\n")), null],
    ]);
    expect(out[0]!.relpath.endsWith("Project Sources/fake-notes.txt")).toBe(true);
    expect(out[0]!.relpath.split("/")[0]).toBe("Projects");
    expect(new TextDecoder().decode(await h.filesystem.readAllBytes(out[0]!.relpath))).toBe("fake note");
    expect(h.indexed.get("file-note")).toMatchObject({ integrityState: "VERIFIED", projectId: "g-p-fakeproj", displayName: "fake-notes.txt", byteSize: 9 });
    expect(await run(h, inv(files), [])).toEqual([]);
  });
  it("rejects unknown, oversized and ambiguous Sources with exact messages", async () => {
    const h = harness();
    h.set({ "file-note": enc("x".repeat(65)) });
    await expect(run(h, inv(files), ["file-missing"])).rejects.toThrow("selected Project Source is unavailable in the current live inventory: file-missing");
    await expect(run(h, inv(files), ["file-note"])).rejects.toThrow("Project Source exceeds configured production byte guard");
    const amb = inv(files, [{ id: "g-p-other", name: "Other", files: [{ id: "file-note", name: "n", mimeType: null, byteSize: 0 }], raw: {} }]);
    await expect(run(h, amb, ["file-img"])).rejects.toThrow("Project Source provider identity is ambiguous across Projects: file-note");
    await expect(persistSelectedProductionProjectSources({ client: h.client, inventory: inv(files), runtime: h.runtime, selectedProjectSourceIds: ["file-note"], runId: "r", observedAt: "nope", maxBytes: 1 })).rejects.toThrow("Project Source observedAt must be a valid timestamp");
    await expect(persistSelectedProductionProjectSources({ client: h.client, inventory: inv(files), runtime: h.runtime, selectedProjectSourceIds: ["file-note"], runId: "r", observedAt: "2026-10-14T00:00:00Z", maxBytes: 0 })).rejects.toThrow("Project Source maxBytes must be a positive safe integer");
  });
  it("re-persisting unchanged bytes keeps the same path (idempotent)", async () => {
    const h = harness();
    h.set({ "file-note": enc("v1") });
    const a = await run(h, inv(files), ["file-note"]);
    const b = await run(h, inv(files), ["file-note"], "run-2");
    expect(b[0]!.relpath).toBe(a[0]!.relpath);
  });
  it("BUG-R8-02 regression: a library Source updated twice remains archivable", async () => {
    const h = harness();
    h.set({ "file-note": enc("v1") });
    const a = await run(h, inv(files), ["file-note"]);
    h.set({ "file-note": enc("v2") });
    const b = await run(h, inv(files), ["file-note"], "run-2");
    h.set({ "file-note": enc("v3") });
    const c = await run(h, inv(files), ["file-note"], "run-3");
    expect(new TextDecoder().decode(await h.filesystem.readAllBytes(c[0]!.relpath))).toBe("v3");
    expect(c[0]!.sha256).toBe(sha256Bytes(enc("v3")));
    const dir = "Projects/Fake Research Project/Project Sources/";
    expect([a[0]!.relpath, b[0]!.relpath, c[0]!.relpath]).toEqual([dir + "fake-notes.txt", dir + "file-note-fake-notes.txt", dir + "file-note-" + sha256Bytes(enc("v3")).slice(0, 12) + "-fake-notes.txt"]);
    // all prior versions preserved
    expect(new TextDecoder().decode(await h.filesystem.readAllBytes(a[0]!.relpath))).toBe("v1");
    expect(new TextDecoder().decode(await h.filesystem.readAllBytes(b[0]!.relpath))).toBe("v2");
    // a fourth run with v3 again is idempotent
    const d = await run(h, inv(files), ["file-note"], "run-4");
    expect(d[0]!.relpath).toBe(c[0]!.relpath);
  });
  it("blank selections are ignored: all-blank selects nothing and touches nothing", async () => {
    const h = harness();
    h.set({ "file-note": enc("fake note") });
    expect(await run(h, inv(files), ["", "   "])).toEqual([]);
    expect(h.downloads).toEqual([]);
    const out = await run(h, inv(files), ["  ", "file-note"]);
    expect(out.map((o) => o.sourceId)).toEqual(["file-note"]);
    expect(h.downloads).toEqual(["g-p-fakeproj/file-note"]);
  });
});

import { ChatGptLiveClientError } from "../../../src/acquisition/chatgpt-live-client.js";

describe("BUG-R8-06 a forbidden Project Source is a per-item problem, not a run failure", () => {
  const files = [
    { id: "file-note", name: "fake-notes.txt", mimeType: "text/plain" },
    { id: "file-locked", name: "fake-locked.pdf", mimeType: "application/pdf" },
  ];
  it("403/404 on one Source skips it, reports it, and still persists the others", async () => {
    const h = harness();
    h.set({ "file-note": enc("fake note") });
    const unavailable: unknown[] = [];
    const client = {
      async downloadFile(i: { fileId: string }) {
        if (i.fileId === "file-locked") throw new ChatGptLiveClientError("HTTP_ERROR", "ChatGPT request failed with HTTP 403", { path: "/backend-api/files/file-locked/download", status: 403 });
        return enc("fake note");
      },
    } as unknown as ChatGptLiveClient;
    const out = await persistSelectedProductionProjectSources({
      client, inventory: inv(files), runtime: h.runtime, selectedProjectSourceIds: ["file-locked", "file-note"], runId: "r", observedAt: "2026-10-14T00:00:00.000Z", maxBytes: 64,
      onSourceUnavailable: (u) => { unavailable.push(u); },
    });
    expect(out.map((o) => o.sourceId)).toEqual(["file-note"]);
    expect(unavailable).toEqual([{ sourceId: "file-locked", projectId: "g-p-fakeproj", displayName: "fake-locked.pdf", status: 403, code: "HTTP_ERROR", message: "ChatGPT request failed with HTTP 403" }]);
    expect(h.indexed.has("file-locked")).toBe(false);
  });
  it("non-4xx failures (e.g. 500, network) still fail the run", async () => {
    const h = harness();
    const client = { async downloadFile() { throw new ChatGptLiveClientError("HTTP_ERROR", "ChatGPT request failed with HTTP 500", { path: "/x", status: 500 }); } } as unknown as ChatGptLiveClient;
    await expect(persistSelectedProductionProjectSources({ client, inventory: inv(files), runtime: h.runtime, selectedProjectSourceIds: ["file-note"], runId: "r", observedAt: "2026-10-14T00:00:00.000Z", maxBytes: 64, onSourceUnavailable: () => {} })).rejects.toThrow("HTTP 500");
  });
});
