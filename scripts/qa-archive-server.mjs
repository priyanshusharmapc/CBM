import { createServer } from "node:http";
import { copyFile, lstat, mkdir, open, readdir, realpath, rename, rm, rmdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const workspace = fileURLToPath(new URL("../../", import.meta.url));
export const qaArchiveRoot = path.join(workspace, "runtime", "qa-archive");
const extensionManifest = JSON.parse(readFileSync(new URL("../orca-extension/manifest.json", import.meta.url), "utf8"));
const extensionId = createHash("sha256").update(Buffer.from(extensionManifest.key, "base64")).digest("hex")
  .slice(0, 32).replace(/[0-9a-f]/g, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)));
const orcaExtensionOrigin = `chrome-extension://${extensionId}`;

function fail(name) {
  const error = new Error(name);
  error.name = name;
  throw error;
}

function segments(value, allowEmpty = false) {
  if (typeof value !== "string" || (!allowEmpty && value.length === 0)) fail("SecurityError");
  if (allowEmpty && value === "") return [];
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." ||
    /[\x00-\x1f<>:"\\|?*]/.test(part) || /[. ]$/.test(part) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))) fail("SecurityError");
  return parts;
}

// Check every existing component, including the QA root. A link/junction is
// never an archive directory, even when its target currently lies inside QA.
async function checkedPath(area, relative = "") {
  if (typeof area !== "string" || !/^(certification\/[a-zA-Z0-9_-]{1,80}|scratch\/(?:[a-zA-Z0-9_-]{1,80}|runs\/[a-zA-Z0-9_-]{1,80}))$/.test(area)) fail("SecurityError");
  const parts = ["runtime", "qa-archive", ...segments(area), ...segments(relative, true)];
  let current = workspace;
  for (const part of parts) {
    current = path.join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) fail("SecurityError");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return current;
}

// A client may reuse a keep-alive socket after any idle gap (Chrome keeps used
// idle sockets for about five minutes; undici honours the Keep-Alive hint up to
// ten). Node's 5 s default closes idle sockets first, so a client that has not
// yet observed the close sends the next RPC into a reset connection
// (`fetch failed`, ECONNRESET). Stay above every client reuse window.
export const QA_KEEP_ALIVE_TIMEOUT_MS = 15 * 60_000;

export async function createQaArchiveServer({ port = 8130, streamTimeoutMs = 60_000, keepAliveTimeoutMs = QA_KEEP_ALIVE_TIMEOUT_MS } = {}) {
  if (!Number.isSafeInteger(streamTimeoutMs) || streamTimeoutMs < 10 || streamTimeoutMs > 300_000) fail("DataError");
  if (!Number.isSafeInteger(keepAliveTimeoutMs) || keepAliveTimeoutMs < 10 || keepAliveTimeoutMs > 3_600_000) fail("DataError");
  if (path.resolve(await realpath(workspace)) !== path.resolve(workspace)) fail("SecurityError");
  await checkedPath("scratch/current");
  await mkdir(qaArchiveRoot, { recursive: true });
  const streams = new Map();
  const locked = new Set();
  function decodeBytes(value) {
    if (typeof value !== "string" || value.length > 1_400_000 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) fail("DataError");
    return Buffer.from(value, "base64");
  }
  async function replaceFile(area, relative, writeTemporary, overwrite = true) {
    const destination = await checkedPath(area, relative);
    if (!relative) fail("SecurityError");
    if (locked.has(destination.toLowerCase())) fail("NoModificationAllowedError");
    locked.add(destination.toLowerCase());
    const temporary = path.join(path.dirname(destination), `.cbm-bridge-${randomUUID()}.tmp`);
    try {
      await mkdir(path.dirname(destination), { recursive: true });
      if (!overwrite) {
        try { await lstat(destination); fail("InvalidModificationError"); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
      }
      await writeTemporary(temporary);
      const handle = await open(temporary, "r+");
      try { await handle.sync(); } finally { await handle.close(); }
      await checkedPath(area, relative);
      await rename(temporary, destination);
    } finally {
      await rm(temporary, { force: true });
      locked.delete(destination.toLowerCase());
    }
  }
  async function finish(id, commit) {
    const stream = streams.get(id);
    if (!stream) fail("InvalidStateError");
    streams.delete(id);
    clearTimeout(stream.timer);
    try {
      await stream.handle.sync();
      await stream.handle.close();
      await checkedPath(stream.area, stream.relative);
      if (commit) await rename(stream.temporary, stream.destination);
    } finally {
      try {
        await stream.handle.close().catch(() => undefined);
        await rm(stream.temporary, { force: true });
      } finally { locked.delete(stream.destination.toLowerCase()); }
    }
  }
  function refreshStream(id, stream) {
    clearTimeout(stream.timer);
    stream.timer = setTimeout(() => { void finish(id, false).catch(() => undefined); }, streamTimeoutMs);
    stream.timer.unref();
  }
  async function dispatch(input) {
    const { op, area } = input;
    const root = await checkedPath(area);
    if (op === "connect") {
      await mkdir(root, { recursive: true });
      return { root: qaArchiveRoot, area };
    }
    if (["write", "close", "abort"].includes(op)) {
      const stream = streams.get(input.id);
      if (!stream || stream.area !== area) fail("InvalidStateError");
      await checkedPath(area, stream.relative);
      if (op === "write") {
        const bytes = decodeBytes(input.bytes);
        clearTimeout(stream.timer);
        try { await stream.handle.writeFile(bytes); }
        finally { if (streams.get(input.id) === stream) refreshStream(input.id, stream); }
        return null;
      }
      await finish(input.id, op === "close");
      return null;
    }
    if (typeof input.path !== "string") fail("SecurityError");
    const target = await checkedPath(area, input.path);
    if (op === "equal" || op === "copy") {
      if (typeof input.destination !== "string" || !input.destination) fail("SecurityError");
      const destination = await checkedPath(area, input.destination);
      if (op === "equal") {
        let left;
        let right;
        try {
          left = await open(target, "r");
          right = await open(destination, "r");
          const a = await left.stat();
          const b = await right.stat();
          if (!a.isFile() || !b.isFile()) fail("TypeMismatchError");
          if (a.size !== b.size) return false;
          const first = Buffer.alloc(1024 * 1024);
          const second = Buffer.alloc(1024 * 1024);
          for (let offset = 0; offset < a.size; offset += first.length) {
            const length = Math.min(first.length, a.size - offset);
            const [l, r] = await Promise.all([left.read(first, 0, length, offset), right.read(second, 0, length, offset)]);
            if (l.bytesRead !== length || r.bytesRead !== length || !first.subarray(0, length).equals(second.subarray(0, length))) return false;
          }
          return true;
        } catch (error) {
          if (error.code === "ENOENT") return false;
          throw error;
        } finally { await left?.close(); await right?.close(); }
      }
      if (target.toLowerCase() === destination.toLowerCase()) fail("InvalidModificationError");
      await replaceFile(area, input.destination, (temporary) => copyFile(target, temporary), input.overwrite === true);
    } else if (op === "put") {
      const bytes = decodeBytes(input.bytes);
      await replaceFile(area, input.path, async (temporary) => {
        const handle = await open(temporary, "wx");
        try { await handle.writeFile(bytes); } finally { await handle.close(); }
      });
    } else if (op === "directory") {
      if (input.create) await mkdir(target, { recursive: true });
      if (!(await lstat(target)).isDirectory()) fail("TypeMismatchError");
    } else if (op === "file") {
      if (input.create) {
        if (input.createParents) await mkdir(path.dirname(target), { recursive: true });
        const handle = await open(target, "ax").catch((error) => {
          if (error.code !== "EEXIST") throw error;
        });
        await handle?.close();
      }
      if (!(await lstat(target)).isFile()) fail("TypeMismatchError");
    } else if (op === "list") {
      const entries = await readdir(target, { withFileTypes: true });
      if (entries.some((entry) => entry.isSymbolicLink())) fail("SecurityError");
      return entries.filter((entry) => !entry.name.startsWith(".cbm-bridge-")).map((entry) => ({
        name: entry.name, kind: entry.isDirectory() ? "directory" : "file",
      })).sort((a, b) => a.name.localeCompare(b.name));
    } else if (op === "size") {
      const stat = await lstat(target);
      if (!stat.isFile()) fail("TypeMismatchError");
      return stat.size;
    } else if (op === "read" || op === "read-range") {
      if (!Number.isSafeInteger(input.offset) || input.offset < 0 ||
          !Number.isSafeInteger(input.length) || input.length < 0 || input.length > 1024 * 1024) fail("DataError");
      const handle = await open(target, "r");
      try {
        const stat = await handle.stat();
        if (!stat.isFile()) fail("TypeMismatchError");
        const bytes = Buffer.alloc(input.length);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, input.offset);
        const encoded = bytes.subarray(0, bytesRead).toString("base64");
        return op === "read" ? encoded : { bytes: encoded, size: stat.size };
      } finally { await handle.close(); }
    } else if (op === "open") {
      if (!input.path || locked.has(target.toLowerCase())) fail("NoModificationAllowedError");
      const id = randomUUID();
      const temporary = path.join(path.dirname(target), `.cbm-bridge-${id}.tmp`);
      locked.add(target.toLowerCase());
      try {
        if (input.keepExistingData) await copyFile(target, temporary);
        const handle = await open(temporary, input.keepExistingData ? "r+" : "wx");
        const stream = { handle, temporary, destination: target, area, relative: input.path, timer: undefined };
        streams.set(id, stream);
        refreshStream(id, stream);
        return id;
      } catch (error) {
        locked.delete(target.toLowerCase());
        throw error;
      }
    } else if (op === "remove") {
      if (!input.path) fail("SecurityError");
      if ([...locked].some((lockedPath) => lockedPath === target.toLowerCase() ||
          lockedPath.startsWith(target.toLowerCase() + path.sep))) fail("NoModificationAllowedError");
      const stat = await lstat(target);
      if (stat.isDirectory()) {
        if (input.recursive) {
          // Verify descendants before recursive removal; never follow a junction.
          const inspect = async (directory) => {
            for (const entry of await readdir(directory, { withFileTypes: true })) {
              if (entry.isSymbolicLink()) fail("SecurityError");
              if (entry.isDirectory()) await inspect(path.join(directory, entry.name));
            }
          };
          await inspect(target);
          await rm(target, { recursive: true });
        } else await rmdir(target);
      } else await rm(target);
    } else fail("NotSupportedError");
    return null;
  }
  const server = createServer(async (request, response) => {
    const origin = request.headers.origin;
    const address = server.address();
    const expectedHost = `127.0.0.1:${address.port}`;
    const approvedOrigin = origin === "https://chatgpt.com" || origin === `http://${expectedHost}` ||
      origin === "chrome-extension://jinjaccalgkegednnccohejagnlnfdag" || origin === orcaExtensionOrigin;
    // Privileged extension requests may have no Origin. They still need the
    // custom header and JSON content type below; unapproved web preflights and
    // null/sandbox origins remain denied, so forms cannot call this endpoint.
    if (request.headers.host !== expectedHost ||
        (origin !== undefined && !approvedOrigin) || (origin === undefined && request.method === "OPTIONS")) {
      response.writeHead(403).end();
      return;
    }
    if (origin !== undefined) response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CBM-QA");
    response.setHeader("Access-Control-Allow-Private-Network", "true");
    response.setHeader("Cache-Control", "no-store");
    if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
    if (request.method !== "POST" || request.url !== "/cbm-qa" ||
        request.headers["x-cbm-qa"] !== "local-development" ||
        request.headers["content-type"] !== "application/json") {
      response.writeHead(403).end(); return;
    }
    try {
      let body = "";
      for await (const bytes of request) {
        body += bytes;
        if (Buffer.byteLength(body) > 1_500_000) fail("QuotaExceededError");
      }
      const input = JSON.parse(body);
      if (typeof input !== "object" || input === null || Array.isArray(input)) fail("DataError");
      const value = await dispatch(input);
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ value }));
    } catch (error) {
      const name = ({ ENOENT: "NotFoundError", ENOTDIR: "TypeMismatchError", EISDIR: "TypeMismatchError",
        ENOTEMPTY: "InvalidModificationError" })[error.code] ??
        (["SecurityError", "DataError", "NotSupportedError", "NoModificationAllowedError", "InvalidModificationError", "InvalidStateError", "TypeMismatchError", "QuotaExceededError"].includes(error.name) ? error.name : "OperationError");
      response.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ error: name }));
    }
  });
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = keepAliveTimeoutMs;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/cbm-qa`,
    keepAliveTimeoutMs,
    async close() {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
      for (const id of streams.keys()) await finish(id, false);
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await createQaArchiveServer();
  console.log(`Local QA archive bridge ready: ${server.url} -> ${qaArchiveRoot}`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void server.close(); });
}
