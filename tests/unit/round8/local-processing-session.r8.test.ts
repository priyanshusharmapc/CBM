import { describe, expect, it } from "vitest";
import { createLocalProcessingWorkerSession } from "../../../src/workers/local-processing-session.js";
import { LOCAL_PROCESSING_PROTOCOL_VERSION } from "../../../src/workers/local-processing-protocol.js";
import { exportConversations } from "../../fixtures/round8/fake-account.js";

describe("r8 local processing session", () => {
  it("rejects a mismatched protocol version with an exact failure response", async () => {
    const d = await createLocalProcessingWorkerSession().handle({ protocolVersion: 999 as never, id: "v-1", type: "run", task: { operation: "sha256", workClass: "hashing", bytes: new ArrayBuffer(0) } } as never);
    expect(d).toEqual({ response: { protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION, id: "v-1", ok: false, type: "run", error: { name: "Error", message: "Unsupported local processing worker protocol version" } }, transfer: [] });
  });
  it("hashes an empty buffer and leaves the caller buffer intact", async () => {
    const buf = new Uint8Array([1, 2, 3]).buffer;
    const s = createLocalProcessingWorkerSession();
    const e = await s.handle({ protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION, id: "h0", type: "run", task: { operation: "sha256", workClass: "hashing", bytes: new ArrayBuffer(0) } } as never);
    expect(e.response).toMatchObject({ ok: true, result: { sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", byteLength: 0 } });
    await s.handle({ protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION, id: "h3", type: "run", task: { operation: "sha256", workClass: "hashing", bytes: buf } } as never);
    expect(buf.byteLength).toBe(3);
  });
  it("normalizes a fake provider record and surfaces a coded error for a broken one", async () => {
    const s = createLocalProcessingWorkerSession();
    const conv = exportConversations().find((c: { id?: string; conversation_id?: string }) => (c.id ?? c.conversation_id) === "fake-conv-long-0003")!;
    const ok = await s.handle({ protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION, id: "n1", type: "run", task: { operation: "normalize-provider-record", workClass: "normalization", conversation: conv, input: { sourcePath: "conversations.json", sourceRef: "r8", sourceFormat: "official-export", producerType: "test", producerId: "r8" } } } as never);
    const r = ok.response as { ok: boolean; result?: { candidate: { identity: { id: string }; normalized: { messages: unknown[] } } }; error?: unknown };
    expect([r.ok, r.result?.candidate.identity.id, r.result?.candidate.normalized.messages.length]).toEqual([true, "fake-conv-long-0003", 120]);
    const bad = await s.handle({ protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION, id: "n2", type: "run", task: { operation: "normalize-provider-record", workClass: "normalization", conversation: { mapping: 5 }, input: { sourcePath: "conversations.json", sourceRef: "r8", sourceFormat: "official-export", producerType: "test", producerId: "r8" } } } as never);
    const br = bad.response;
    expect(br).toEqual({ protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION, id: "n2", ok: false, type: "run", error: { name: "OfficialExportIngestError", message: "official export conversation id must be non-empty", code: "INVALID_CONVERSATION" } });
  });
});
