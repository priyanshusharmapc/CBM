import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const g = globalThis as Record<string, unknown>;
afterEach(() => { delete g.onmessage; delete g.postMessage; delete g.__CBM_SQLITE_WASM_BASE64__; vi.resetModules(); });

function capture(): Array<{ msg: Record<string, unknown>; transfer: unknown }> {
  const out: Array<{ msg: Record<string, unknown>; transfer: unknown }> = [];
  g.postMessage = (msg: Record<string, unknown>, transfer: unknown) => out.push({ msg, transfer });
  return out;
}
async function until(f: () => boolean): Promise<void> { for (let i = 0; i < 400 && !f(); i += 1) await new Promise((r) => setTimeout(r, 10)); }

describe("R8 worker entry points (verified output)", () => {
  it("local-processing entry hashes fake bytes and reports protocol errors", async () => {
    const out = capture();
    await import("../../../src/workers/local-processing-worker-entry.js");
    const bytes = new TextEncoder().encode("fake payload").buffer;
    (g.onmessage as (e: unknown) => void)({ data: { protocolVersion: 1, id: "job-1", type: "run", task: { operation: "sha256", workClass: "hashing", bytes } } });
    (g.onmessage as (e: unknown) => void)({ data: { protocolVersion: 99, id: "job-2", type: "run", task: { operation: "sha256", workClass: "hashing", bytes } } });
    await until(() => out.length === 2);
    const byId = Object.fromEntries(out.map((o) => [o.msg.id, o]));
    const { createHash } = await import("node:crypto");
    expect(byId["job-1"]!.msg).toEqual({ protocolVersion: 1, id: "job-1", ok: true, type: "run", result: { operation: "sha256", sha256: createHash("sha256").update("fake payload").digest("hex"), byteLength: 12 } });
    expect(byId["job-1"]!.transfer).toEqual([]);
    expect(byId["job-2"]!.msg).toEqual({ protocolVersion: 1, id: "job-2", ok: false, type: "run", error: { name: "Error", message: "Unsupported local processing worker protocol version" } });
  });
  it("sqlite entry decodes the embedded wasm and initializes an archive index", async () => {
    g.__CBM_SQLITE_WASM_BASE64__ = readFileSync("node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm").toString("base64");
    const out = capture();
    await import("../../../src/index/sqlite-worker-entry.js");
    (g.onmessage as (e: unknown) => void)({ data: { id: "init-1", type: "initialize", archiveUuid: "archive-fake-r8", now: "2026-10-14T00:00:00.000Z" } });
    await until(() => out.length === 1);
    const m = out[0]!.msg;
    expect(m).toEqual({ id: "init-1", ok: true, type: "initialize", result: { valid: true, quickCheck: "ok", foreignKeyIssueCount: 0, foreignKeysEnabled: true, schemaVersion: 3, archiveStateCount: 1, archiveContractVersion: "1.0.0", archiveStateSchemaVersion: 3, archiveStateContractVersion: "1.0.0", lineageIssueCount: 0, logicalCurrentRevisionIssueCount: 0 } });
  }, 20_000);
  it("sqlite entry with a corrupt embedded wasm answers ok:false for the same request id", async () => {
    const real = readFileSync("node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm");
    const broken = Buffer.from(real); broken.writeUInt8(broken.readUInt8(broken.length - 1) ^ 0xff, broken.length - 1); broken.writeUInt8(broken.readUInt8(8) ^ 0xff, 8);
    g.__CBM_SQLITE_WASM_BASE64__ = broken.subarray(0, broken.length - 1000).toString("base64");
    const out = capture();
    await import("../../../src/index/sqlite-worker-entry.js");
    (g.onmessage as (e: unknown) => void)({ data: { id: "init-bad", type: "initialize", archiveUuid: "archive-fake-r8", now: "2026-10-14T00:00:00.000Z" } });
    await until(() => out.length === 1);
    expect(out[0]!.msg).toEqual({
      id: "init-bad",
      ok: false,
      type: "initialize",
      error: {
        name: "RuntimeError",
        message: expect.stringMatching(/^Aborted\(CompileError: WebAssembly\.instantiate\(\): unknown section code #0xfe @\+11\)\. Build with -sASSERTIONS for more info\.$/),
      },
    });
    expect(out[0]!.transfer).toEqual([]);
    expect(out).toHaveLength(1);
  }, 20_000);

  it("sqlite entry: export after initialize posts the exact SQLite image and transfers its buffer", async () => {
    g.__CBM_SQLITE_WASM_BASE64__ = readFileSync("node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm").toString("base64");
    const out = capture();
    await import("../../../src/index/sqlite-worker-entry.js");
    const send = (data: unknown) => (g.onmessage as (e: unknown) => void)({ data });
    send({ id: "init-2", type: "initialize", archiveUuid: "archive-fake-r8j", now: "2026-10-15T00:00:00.000Z" });
    await until(() => out.length === 1);
    send({ id: "export-1", type: "export" });
    await until(() => out.length === 2);
    const exported = out[1]!;
    const msg = exported.msg as { id: string; ok: boolean; type: string; result: { databaseBytes: ArrayBuffer } };
    expect([msg.id, msg.ok, msg.type, Object.keys(msg), Object.keys(msg.result)]).toEqual(["export-1", true, "export", ["id", "ok", "type", "result"], ["databaseBytes"]]);
    const bytes = new Uint8Array(msg.result.databaseBytes);
    expect(new TextDecoder().decode(bytes.subarray(0, 16))).toBe("SQLite format 3\u0000");
    expect(bytes.byteLength % 4096).toBe(0);
    expect(exported.transfer).toEqual([msg.result.databaseBytes]);
    expect((exported.transfer as ArrayBuffer[])[0]).toBe(msg.result.databaseBytes);
  }, 20_000);
  it("local-processing entry: responses keep request ids under concurrency and every reply carries an empty transfer list", async () => {
    const out = capture();
    await import("../../../src/workers/local-processing-worker-entry.js");
    const { createHash } = await import("node:crypto");
    const payloads = ["a", "bb", "ccc"];
    payloads.forEach((p, i) => (g.onmessage as (e: unknown) => void)({ data: { protocolVersion: 1, id: "job-" + String(i), type: "run", task: { operation: "sha256", workClass: "hashing", bytes: new TextEncoder().encode(p).buffer } } }));
    await until(() => out.length === 3);
    expect(out.map((o) => o.msg).sort((a, b) => String(a.id).localeCompare(String(b.id)))).toEqual(
      payloads.map((p, i) => ({ protocolVersion: 1, id: "job-" + String(i), ok: true, type: "run", result: { operation: "sha256", sha256: createHash("sha256").update(p).digest("hex"), byteLength: p.length } })),
    );
    expect(out.map((o) => o.transfer)).toEqual([[], [], []]);
  });
});
