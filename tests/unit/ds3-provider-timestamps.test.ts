import { describe, expect, it } from "vitest";

import {
  ChatGptLiveClient,
  optionalProviderTimestamp,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  CentralRequestScheduler,
  createLiveChatGptRemoteRequestPermission,
} from "../../src/scheduler/request-scheduler.js";
import {
  REQUEST_TIMING_POLICY_VERSION,
  type RequestTimingPolicy,
} from "../../src/scheduler/request-timing.js";

const POLICY: RequestTimingPolicy = Object.freeze({
  version: REQUEST_TIMING_POLICY_VERSION,
  minimumStartSpacingMs: 0,
  jitterMaxMs: 0,
  phaseTimeouts: Object.freeze({ inventoryMs: 60_000, conversationMs: 60_000, fileMs: 60_000 }),
  adaptiveSlowdownMaxLevel: 0,
  slowRequestFraction: 1,
});

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("DS-3 provider list timestamps", () => {
  it("normalizes epoch seconds, numeric strings and ISO strings to epoch seconds", () => {
    expect(optionalProviderTimestamp(1_700_000_000)).toBe(1_700_000_000);
    expect(optionalProviderTimestamp(1_700_000_000.25)).toBe(1_700_000_000.25);
    expect(optionalProviderTimestamp("1700000000")).toBe(1_700_000_000);
    expect(optionalProviderTimestamp("2026-10-12T09:30:00.000000Z")).toBe(
      Date.parse("2026-10-12T09:30:00.000Z") / 1000,
    );
    expect(optionalProviderTimestamp("")).toBeNull();
    expect(optionalProviderTimestamp("not a date")).toBeNull();
    expect(optionalProviderTimestamp(null)).toBeNull();
    expect(optionalProviderTimestamp(Number.NaN)).toBeNull();
  });

  it("keeps ISO-string update/create times from the signed-in conversation list", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url === "/api/auth/session") {
        return json({ accessToken: "header.payload.signature" });
      }
      if (url.startsWith("/backend-api/conversations?")) {
        const p = new URL("https://chatgpt.test" + url).searchParams;
        if (p.get("is_archived") === "true" || p.get("is_starred") === "true") {
          return json({ total: 0, items: [] });
        }
        return json({
          total: 2,
          items: [
            { id: "iso-1", title: "Iso", create_time: "2026-10-01T10:00:00.000000Z", update_time: "2026-10-12T09:30:00.000000Z" },
            { id: "num-1", title: "Num", create_time: 1_700_000_000, update_time: 1_700_000_010 },
          ],
        });
      }
      if (url.startsWith("/backend-api/gizmos/snorlax/sidebar?")) {
        return json({ items: [], cursor: null });
      }
      throw new Error("unexpected URL " + url);
    };
    const client = new ChatGptLiveClient({
      scheduler: new CentralRequestScheduler({ timingPolicy: POLICY, random: () => 0 }),
      permission: createLiveChatGptRemoteRequestPermission({ runId: "run-ds3", origin: "foreground-user" }),
      fetchImpl,
      pageSize: 50,
    });
    await client.session();
    const inventory = await client.inventory();
    const iso = inventory.general.find((item) => item.id === "iso-1");
    const num = inventory.general.find((item) => item.id === "num-1");
    expect(iso?.updateTime).toBe(Date.parse("2026-10-12T09:30:00.000Z") / 1000);
    expect(iso?.createTime).toBe(Date.parse("2026-10-01T10:00:00.000Z") / 1000);
    expect(num?.updateTime).toBe(1_700_000_010);
  });
});
