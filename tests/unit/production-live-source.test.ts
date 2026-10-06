import { describe, expect, it } from "vitest";

import type {
  ChatGptLiveClient,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  prepareProductionLiveSource,
} from "../../src/application/production-live-source.js";
import {
  RETRY_POLICY_VERSION,
} from "../../src/scheduler/retry-policy.js";

describe("production live-source failure provenance", () => {
  it("preserves 5xx status, retry attempts, error identity, and last failure detail", async () => {
    const failure =
      Object.assign(
        new Error(
          "synthetic upstream service unavailable",
        ),
        {
          status: 503,
          retryAfter: null,
          code: "HTTP_ERROR",
        },
      );
    const client = {
      async fetchCandidate() {
        throw failure;
      },
      async downloadFile() {
        return new Uint8Array();
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory: null,
        conversationIds:
          Object.freeze([
            "conversation-503",
          ]),
        retryPolicy:
          Object.freeze({
            version:
              RETRY_POLICY_VERSION,
            immediateRetryCount: 0,
            lateRetryRounds: 0,
            default429CooldownMs: 1,
            lateRetryDelayMs: 1,
          }),
      });

    expect(source.result.candidates).toHaveLength(0);
    expect(source.result.diagnostics).toEqual([
      expect.objectContaining({
        code:
          "LIVE_CONVERSATION_DEFERRED",
        sourcePath:
          "conversation-503",
        attemptNumber: 1,
        httpStatus: 503,
        errorCode: "HTTP_ERROR",
        retryState:
          "deferred-after-bounded-retries",
        retryEligible: true,
        detail:
          expect.stringContaining(
            "synthetic upstream service unavailable",
          ),
      }),
    ]);
  });
});
