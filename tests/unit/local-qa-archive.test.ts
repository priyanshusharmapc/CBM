import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { createQaArchiveServer, qaArchiveRoot } from "../../scripts/qa-archive-server.mjs";
import { connectLocalQaArchive, createLocalQaFetch, LOCAL_QA_ARCHIVE_URL, type LocalQaXmlHttpRequest } from "../../src/filesystem/local-qa-archive.js";
import { FileSystemAccessArchiveAdapter, qualifyWritableDirectory } from "../../src/filesystem/file-system-access.js";

describe("fixed-root local QA archive", () => {
  const area = "scratch/unit-" + randomUUID();
  let server: Awaited<ReturnType<typeof createQaArchiveServer>>;
  const request: typeof fetch = (_input, init) => fetch(server.url, {
    ...init, headers: { ...init?.headers, Origin: "https://chatgpt.com" },
  });
  const rpc = (input: Record<string, unknown>, origin = "https://chatgpt.com") => fetch(server.url, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json", "X-CBM-QA": "local-development" },
    body: JSON.stringify({ area, ...input }),
  });
  beforeAll(async () => { server = await createQaArchiveServer({ port: 0 }); });
  afterAll(async () => {
    await server.close();
    await rm(path.join(qaArchiveRoot, area), { recursive: true, force: true });
  });

  it("qualifies the existing adapter and persists real bytes without a picker", async () => {
    const root = await connectLocalQaArchive(area, request);
    expect(path.resolve(root.rootPath)).toBe(path.resolve(qaArchiveRoot));
    const filesystem = root.filesystem;
    expect((await qualifyWritableDirectory(filesystem, "harness")).qualified).toBe(true);
    const bytes = new TextEncoder().encode("QA archive: cafe, code, tables\n");
    await filesystem.writeChunks("General/Test/Conversation.md", [bytes], { chunkSize: 7 });
    expect(await readFile(path.join(qaArchiveRoot, area, "General/Test/Conversation.md"))).toEqual(Buffer.from(bytes));
    expect(await filesystem.readAllBytes("General/Test/Conversation.md")).toEqual(bytes);
    await filesystem.copyFile("General/Test/Conversation.md", "General/Test/Copy.md");
    expect(await filesystem.filesEqual("General/Test/Conversation.md", "General/Test/Copy.md")).toBe(true);
    expect(await filesystem.listDirectory("General/Test")).toEqual([
      { kind: "file", name: "Conversation.md" }, { kind: "file", name: "Copy.md" },
    ]);
    expect(await filesystem.removeEmptyDirectory("General/Test")).toBe(false);
    await filesystem.removeFile("General/Test/Copy.md");
  });

  it("uses anonymous privileged requests under CSP without allowing form or unapproved-origin access", async () => {
    const pageFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("blocked by connect-src"));
    const privileged = vi.fn<LocalQaXmlHttpRequest>((options) => {
      expect(options.url).toBe(LOCAL_QA_ARCHIVE_URL);
      expect(options.anonymous).toBe(true);
      expect(options.headers).toEqual({ "Content-Type": "application/json", "X-CBM-QA": "local-development" });
      const controller = new AbortController();
      void fetch(server.url, {
        method: options.method, headers: options.headers, body: options.data,
        credentials: "omit", signal: controller.signal,
      }).then(async (response) => options.onload({ status: response.status, responseText: await response.text(), finalUrl: options.url }))
        .catch(() => options.onerror());
      return { abort() { controller.abort(); options.onabort(); } };
    });
    const filesystem = (await connectLocalQaArchive(area, createLocalQaFetch(pageFetch, privileged))).filesystem;
    await filesystem.writeBytes("privileged.bin", new Uint8Array([11, 12]));
    expect(await filesystem.readAllBytes("privileged.bin")).toEqual(new Uint8Array([11, 12]));
    expect(privileged).toHaveBeenCalled();
    expect(pageFetch).not.toHaveBeenCalled();
    expect((await fetch(server.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "connect", area }) })).status).toBe(403);
    expect((await fetch(server.url, { method: "OPTIONS" })).status).toBe(403);
    expect((await rpc({ op: "connect" }, "null")).status).toBe(403);
    expect((await rpc({ op: "connect" }, "https://example.com")).status).toBe(403);
  });

  it("copies and compares index-sized files in one request while preserving overwrite and path boundaries", async () => {
    let calls = 0;
    const counted: typeof fetch = (input, init) => { calls += 1; return request(input, init); };
    const filesystem = (await connectLocalQaArchive(area, counted)).filesystem;
    const bytes = new Uint8Array(2 * 1024 * 1024 + 31).fill(73);
    await filesystem.writeBytes("bulk/source.bin", bytes);
    calls = 0;
    await filesystem.copyFile("bulk/source.bin", "bulk/copy.bin");
    expect(calls).toBe(1);
    calls = 0;
    expect(await filesystem.filesEqual("bulk/source.bin", "bulk/copy.bin")).toBe(true);
    expect(calls).toBe(1);
    await expect(filesystem.copyFile("bulk/source.bin", "bulk/copy.bin")).rejects.toMatchObject({ code: "DESTINATION_EXISTS" });
    await filesystem.writeBytes("bulk/source.bin", new Uint8Array([3]));
    expect(await filesystem.filesEqual("bulk/source.bin", "bulk/copy.bin")).toBe(false);
    await filesystem.copyFile("bulk/source.bin", "bulk/copy.bin", { overwrite: true });
    expect(await readFile(path.join(qaArchiveRoot, area, "bulk/copy.bin"))).toEqual(Buffer.from([3]));
    expect(await filesystem.filesEqual("bulk/source.bin", "bulk/missing.bin")).toBe(false);
    for (const destination of ["../outside", "Z:/outside", "sub\\outside"]) {
      expect((await rpc({ op: "copy", path: "bulk/source.bin", destination, overwrite: true })).status).toBe(400);
      expect((await rpc({ op: "equal", path: "bulk/source.bin", destination })).status).toBe(400);
    }
    expect((await filesystem.listDirectory("bulk")).some((entry) => entry.name.startsWith(".cbm-bridge-"))).toBe(false);
  });

  it("bounds direct reads and writes without losing multi-chunk streaming or maxBytes guards", async () => {
    let calls = 0;
    const counted: typeof fetch = (input, init) => { calls += 1; return request(input, init); };
    const filesystem = (await connectLocalQaArchive(area, counted)).filesystem;
    const bytes = new Uint8Array(614400).fill(17);
    calls = 0;
    await filesystem.writeBytes("direct/index.bin", bytes);
    expect(calls).toBe(1);
    calls = 0;
    expect(await filesystem.readAllBytes("direct/index.bin")).toEqual(bytes);
    expect(calls).toBe(1);
    await expect(filesystem.readAllBytes("direct/index.bin", { maxBytes: 10 })).rejects.toThrow("maxBytes");
    await filesystem.writeChunks("direct/stream.bin", [new Uint8Array([1]), new Uint8Array([2, 3])]);
    expect(await filesystem.readAllBytes("direct/stream.bin", { chunkSize: 1 })).toEqual(new Uint8Array([1, 2, 3]));
    await filesystem.writeChunks("direct/empty.bin", []);
    expect(await filesystem.readAllBytes("direct/empty.bin")).toHaveLength(0);
    await expect(filesystem.readAllBytes("direct/index.bin", { chunkSize: 0 })).rejects.toThrow();
    await expect(filesystem.writeChunks("direct/no.bin", [], { chunkSize: 0 })).rejects.toThrow();
    for (const relative of ["../outside", "Z:/outside"]) {
      expect((await rpc({ op: "put", path: relative, bytes: "AQ==" })).status).toBe(400);
      expect((await rpc({ op: "read-range", path: relative, offset: 0, length: 1 })).status).toBe(400);
    }
  });

  it("resolves deep paths in one request without caching stale directory existence", async () => {
    let calls = 0;
    const counted: typeof fetch = (input, init) => { calls += 1; return request(input, init); };
    const filesystem = new FileSystemAccessArchiveAdapter(await connectLocalQaArchive(area, counted));
    await filesystem.writeBytes("deep/one/two/file.bin", new Uint8Array([7]));
    calls = 0;
    expect(await filesystem.fileExists("deep/one/two/file.bin")).toBe(true);
    expect(calls).toBe(1);
    await rpc({ op: "remove", path: "deep", recursive: true });
    expect(await filesystem.fileExists("deep/one/two/file.bin")).toBe(false);
    expect(await filesystem.directoryExists("deep/one/two")).toBe(false);
  });

  it("serializes competing CAS writers and abort leaves accepted bytes unchanged", async () => {
    const root = await connectLocalQaArchive(area, request);
    const first = new FileSystemAccessArchiveAdapter(root);
    const second = new FileSystemAccessArchiveAdapter(await connectLocalQaArchive(area, request));
    const bytes = new Uint8Array([1, 2, 3]);
    await first.writeBytes("cas.bin", bytes);
    const results = await Promise.all([
      first.compareAndSwapBytes("cas.bin", bytes, new Uint8Array([4])),
      second.compareAndSwapBytes("cas.bin", bytes, new Uint8Array([5])),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const prior = await first.readAllBytes("cas.bin");
    const handle = await root.getFileHandle("cas.bin");
    const stream = await handle.createWritable();
    await stream.write(new Uint8Array([99]));
    await stream.abort?.();
    expect(await first.readAllBytes("cas.bin")).toEqual(prior);
    expect((await first.listDirectory("")).some((entry) => entry.name.startsWith(".cbm-bridge-"))).toBe(false);
  });

  it("expires an abandoned stream after reload without changing accepted bytes or blocking recovery", async () => {
    // The server timer starts at "open" and every accepted "write" restarts it.
    // It must comfortably exceed the open->first-write latency (observed up to
    // ~280 ms on a loaded machine) so the first write lands on a live stream;
    // expiry is then awaited explicitly by the poll below.
    const streamTimeoutMs = 2000;
    const expiring = await createQaArchiveServer({ port: 0, streamTimeoutMs });
    try {
      const transport: typeof fetch = (_input, init) => fetch(expiring.url, {
        ...init, headers: { ...init?.headers, Origin: "https://chatgpt.com" },
      });
      const root = await connectLocalQaArchive(area, transport);
      await root.filesystem.writeBytes("expiry.bin", new Uint8Array([17]));
      const file = await root.getFileHandle("expiry.bin");
      const abandoned = await file.createWritable();
      const abandonedAt = Date.now();
      await abandoned.write(new Uint8Array([99]));
      expect(Date.now() - abandonedAt).toBeLessThan(streamTimeoutMs);
      await expect.poll(async () => {
        try {
          const next = await file.createWritable();
          await next.abort?.();
          return true;
        } catch { return false; }
      }, { interval: 50, timeout: streamTimeoutMs + 8000 }).toBe(true);
      expect(await root.filesystem.readAllBytes("expiry.bin")).toEqual(new Uint8Array([17]));
      await expect(abandoned.close()).rejects.toThrow();
    } finally { await expiring.close(); }
  });

  it("never lets an idle keep-alive socket go stale: the server outlives every client reuse window", async () => {
    const post = ["POST /cbm-qa HTTP/1.1", "Host: HOST", "Content-Type: application/json", "X-CBM-QA: local-development",
      "Origin: https://chatgpt.com", "Content-Length: BODY_LENGTH", "", "BODY"].join("\r\n");
    const send = (server: { url: string }, body: string) => post
      .replace("HOST", new URL(server.url).host).replace("BODY_LENGTH", String(body.length)).replace("BODY", body);
    // Drives one keep-alive connection by hand. The client stops reading while
    // idle, so it cannot observe a server-side close before its next write:
    // exactly the stale-socket window a real client has between its idle
    // check and its write.
    async function staleReuse(server: { url: string }): Promise<{ firstOk: boolean; hint: string; serverClosedWhileIdle: boolean; secondOutcome: string }> {
      const body = JSON.stringify({ op: "connect", area });
      const socket = net.connect({ host: "127.0.0.1", port: Number(new URL(server.url).port) });
      socket.on("error", () => undefined);
      await new Promise((resolve) => socket.once("connect", resolve));
      let received = "";
      socket.on("data", (chunk) => { received += chunk.toString(); });
      socket.write(send(server, body));
      await expect.poll(() => received.includes('"value"')).toBe(true);
      const hint = /keep-alive: (timeout=\d+)/i.exec(received)?.[1] ?? "";
      const firstOk = received.startsWith("HTTP/1.1 200");
      received = "";
      socket.pause();
      let closedByServer = false;
      socket.once("end", () => { closedByServer = true; });
      // Idle past the server's keep-alive window (plus Node's 1 s buffer).
      await new Promise((resolve) => setTimeout(resolve, 1500));
      socket.write(send(server, body));
      socket.resume();
      // Either a complete 200 answer arrives, or the connection dies (reset /
      // end of stream) with no answer: a failed RPC.
      const deadline = Date.now() + 2000;
      while (!received.includes('"value"') && !socket.destroyed && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      const outcome = received.includes('"value"') ? "ok" : "dead";
      socket.destroy();
      return { firstOk, hint, serverClosedWhileIdle: closedByServer, secondOutcome: outcome };
    }
    // The shipped default advertises and honours a window above any client reuse.
    const stable = await createQaArchiveServer({ port: 0 });
    try {
      const result = await staleReuse(stable);
      expect(result.firstOk).toBe(true);
      // Advertised idle window (Node's default is timeout=5); >= Chrome's 5 min reuse.
      expect(Number(/\d+/.exec(result.hint)?.[0])).toBeGreaterThanOrEqual(600);
      expect(result.secondOutcome).toBe("ok");
    } finally { await stable.close(); }
    // Reproduction of the failure mode: a server that closes idle sockets
    // (what Node's 5 s default does) turns the next RPC into a reset.
    const shortLived = await createQaArchiveServer({ port: 0, keepAliveTimeoutMs: 100 });
    try {
      const result = await staleReuse(shortLived);
      expect(result.firstOk).toBe(true);
      expect(result.secondOutcome).toBe("dead");
    } finally { await shortLived.close(); }
  });

  it("rejects traversal, absolute/UNC paths, Windows aliases and unapproved origins", async () => {
    for (const relative of ["../outside", "/tmp/file", "Z:/outside", "\\\\server\\share", "sub/../file", "sub\\file", "x:stream", "NUL", "file.", "file "]) {
      const response = await rpc({ op: "file", path: relative, create: true });
      expect(response.status, relative).toBe(400);
      expect(await response.json()).toEqual({ error: "SecurityError" });
    }
    expect((await rpc({ op: "connect" }, "https://example.com")).status).toBe(403);
    expect((await rpc({ op: "connect", area: "../certification" })).status).toBe(400);
    expect((await rpc({ op: "connect", area: "certification" })).status).toBe(400);
    expect((await rpc({ op: "connect", area: "certification/../escape" })).status).toBe(400);
    await expect(connectLocalQaArchive("certification/../escape", request)).rejects.toThrow();
    expect((await rpc({ op: "remove", path: "", recursive: true })).status).toBe(400);
  });

  it("refuses a junction rather than reading, writing or removing its target", async () => {
    const target = path.join(qaArchiveRoot, area, "target");
    const link = path.join(qaArchiveRoot, area, "link");
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, "sentinel"), "keep");
    await symlink(target, link, process.platform === "win32" ? "junction" : "dir");
    try {
      for (const op of ["file", "read", "read-range", "put", "remove"]) {
        expect((await rpc({ op, path: "link/sentinel", create: true, bytes: "AQ==", offset: 0, length: 4 })).status).toBe(400);
      }
      expect((await rpc({ op: "remove", path: "link", recursive: true })).status).toBe(400);
      expect(await readFile(path.join(target, "sentinel"), "utf8")).toBe("keep");
    } finally { await rm(link); }
  });
});

describe("privileged QA transport boundary", () => {
  it("rejects provider requests, other methods and redirects rather than broadening privileged access", async () => {
    const pageFetch = vi.fn<typeof fetch>();
    const privileged = vi.fn<LocalQaXmlHttpRequest>((options) => {
      queueMicrotask(() => options.onload({ status: 200, responseText: "{}", finalUrl: "https://example.com/" }));
      return { abort() {} };
    });
    const transport = createLocalQaFetch(pageFetch, privileged);
    await expect(transport("https://chatgpt.com/backend-api/conversations", { method: "POST", body: "{}" })).rejects.toThrow("fixed archive endpoint");
    await expect(transport(LOCAL_QA_ARCHIVE_URL, { method: "GET" })).rejects.toThrow("fixed archive endpoint");
    expect(privileged).not.toHaveBeenCalled();
    await expect(transport(LOCAL_QA_ARCHIVE_URL, { method: "POST", body: "{}" })).rejects.toThrow("redirected");
    expect(pageFetch).not.toHaveBeenCalled();
    expect(createLocalQaFetch(pageFetch)).toBe(pageFetch);
  });

  it("aborts the manager request and never starts an already-aborted request", async () => {
    const abort = vi.fn();
    const privileged = vi.fn<LocalQaXmlHttpRequest>(() => ({ abort }));
    const transport = createLocalQaFetch(vi.fn<typeof fetch>(), privileged);
    const controller = new AbortController();
    const operation = transport(LOCAL_QA_ARCHIVE_URL, { method: "POST", body: "{}", signal: controller.signal });
    const rejected = expect(operation).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await rejected;
    expect(abort).toHaveBeenCalledOnce();
    privileged.mockClear();
    await expect(transport(LOCAL_QA_ARCHIVE_URL, { method: "POST", body: "{}", signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(privileged).not.toHaveBeenCalled();
  });
});
