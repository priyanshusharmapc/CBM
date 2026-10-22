import { describe, expect, it } from "vitest";
import { ChatGptLiveClient } from "../../../src/acquisition/chatgpt-live-client.js";
import { CentralRequestScheduler, createLiveChatGptRemoteRequestPermission } from "../../../src/scheduler/request-scheduler.js";
import { REQUEST_TIMING_POLICY_VERSION, type RequestTimingPolicy } from "../../../src/scheduler/request-timing.js";

const POLICY: RequestTimingPolicy = Object.freeze({ version: REQUEST_TIMING_POLICY_VERSION, minimumStartSpacingMs: 0, jitterMaxMs: 0,
  phaseTimeouts: Object.freeze({ inventoryMs: 60_000, conversationMs: 60_000, fileMs: 60_000 }), adaptiveSlowdownMaxLevel: 0, slowRequestFraction: 1 });
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });

describe("r8 live client session caching (fake session endpoint, no real credentials)", () => {
  it("first call loads the session once; later calls reuse the cached session with identical shape", async () => {
    let sessionCalls = 0;
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/auth/session") { sessionCalls += 1; return json({ accessToken: "fake.header.sig", account: { id: "fake-account-1" } }); }
      throw new Error("unexpected URL " + url);
    };
    const client = new ChatGptLiveClient({ scheduler: new CentralRequestScheduler({ timingPolicy: POLICY, random: () => 0 }),
      permission: createLiveChatGptRemoteRequestPermission({ runId: "run-r8-session", origin: "foreground-user" }), fetchImpl, pageSize: 10 });
    const first = await client.session();
    const second = await client.session();
    const third = await client.session();
    expect(sessionCalls).toBe(1);
    expect(second).toEqual(first);
    expect(third.authenticated).toBe(true);
    expect(Object.isFrozen(third)).toBe(true);
  });
});
