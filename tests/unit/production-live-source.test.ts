import { describe, expect, it } from "vitest";

import type {
  ChatGptLiveClient,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  prepareProductionLiveSource,
} from "../../src/application/production-live-source.js";
import {
  normalizeProviderExposedConversation,
} from "../../src/domain/normalized-content.js";
import {
  createCanonicalIngestionCandidate,
} from "../../src/ingest/canonical-candidate.js";
import {
  RETRY_POLICY_VERSION,
} from "../../src/scheduler/retry-policy.js";

function liveCandidate(id: string) {
  const normalized =
    normalizeProviderExposedConversation({
      conversationId: id,
      messages: [
        {
          messageId: id + "-user",
          sourceRole: "user",
          content: [
            {
              type: "text",
              text: "hello",
            },
          ],
        },
        {
          messageId: id + "-assistant",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "world",
            },
          ],
        },
      ],
    });
  return createCanonicalIngestionCandidate({
    conversationId: id,
    displayTitle: "Live " + id,
    rawSource: {
      id,
      conversation_id: id,
      title: "Live " + id,
      mapping: {},
      current_node: "terminal",
    },
    normalized,
    producerType: "chatgpt-live-web",
    producerId: "live-regression",
    sourceRef: "chatgpt-web://" + id,
  });
}

describe("production live-source failure provenance", () => {
  it("downgrades mixed live success/failure instead of claiming structured-complete", async () => {
    const failure =
      Object.assign(
        new Error("synthetic deferred detail"),
        {
          status: 503,
          retryAfter: null,
          code: "HTTP_ERROR",
        },
      );
    const client = {
      async fetchCandidate(id: string) {
        if (id === "conversation-ok") {
          return liveCandidate(id);
        }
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
        conversationIds: Object.freeze([
          "conversation-ok",
          "conversation-fail",
        ]),
        retryPolicy: Object.freeze({
          version: RETRY_POLICY_VERSION,
          immediateRetryCount: 0,
          lateRetryRounds: 0,
          default429CooldownMs: 1,
          lateRetryDelayMs: 1,
        }),
      });

    expect(source.result.candidates).toHaveLength(1);
    expect(source.assessment).toMatchObject({
      sourceCompleteClaimAllowed: false,
      verifiedCompleteClaimAllowed: false,
    });
    expect(source.assessment.trustClass).not.toBe(
      "structured-complete",
    );
    expect(source.assessment.completenessState).not.toBe(
      "COMPLETE",
    );
  });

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
