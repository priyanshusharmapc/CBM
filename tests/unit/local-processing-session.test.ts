import { describe, expect, it } from "vitest";

import {
  createLocalProcessingWorkerSession,
} from "../../src/workers/local-processing-session.js";
import {
  LOCAL_PROCESSING_BOUNDARY,
  LOCAL_PROCESSING_PROTOCOL_VERSION,
} from "../../src/workers/local-processing-protocol.js";

function bytes(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  return encoded.buffer.slice(
    encoded.byteOffset,
    encoded.byteOffset + encoded.byteLength,
  ) as ArrayBuffer;
}

describe("T057 local processing worker session", () => {
  it("keeps local processing explicitly outside archive authority", () => {
    expect(LOCAL_PROCESSING_BOUNDARY).toEqual({
      offMainThreadRequired: true,
      providerRequestAllowed: false,
      remoteAcquisitionAllowed: false,
      sqliteWorkerShared: false,
      sqliteMutationAllowed: false,
      transactionCommitAllowed: false,
      indexMutationAllowed: false,
      verificationAuthorityAllowed: false,
      acceptedArchiveAuthorityAllowed: false,
      resultMustReturnToCanonicalCaller: true,
    });
  });

  it("hashes bytes locally with SHA-256", async () => {
    const session = createLocalProcessingWorkerSession();
    const dispatch = await session.handle({
      protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION,
      id: "hash-1",
      type: "run",
      task: {
        operation: "sha256",
        workClass: "hashing",
        bytes: bytes("abc"),
      },
    });

    expect(dispatch.transfer).toEqual([]);
    expect(dispatch.response).toEqual({
      protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION,
      id: "hash-1",
      ok: true,
      type: "run",
      result: {
        operation: "sha256",
        sha256:
          "ba7816bf8f01cfea414140de5dae2223" +
          "b00361a396177a9cb410ff61f20015ad",
        byteLength: 3,
      },
    });
  });

  it("normalizes provider-exposed conversations through the T015 model", async () => {
    const session = createLocalProcessingWorkerSession();
    const dispatch = await session.handle({
      protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION,
      id: "normalize-1",
      type: "run",
      task: {
        operation: "normalize-conversation",
        workClass: "normalization",
        conversation: {
          conversationId: "conversation-worker",
          messages: [
            {
              messageId: "message-1",
              sourceRole: "assistant",
              content: [
                {
                  type: "text",
                  text: "worker normalized",
                },
                {
                  type: "reasoning-summary",
                  exposure: "provider-exposed",
                  summary: "visible summary",
                },
              ],
            },
          ],
          nonMessageObjects: [
            {
              objectKind: "canvas",
              sourceType: "provider_canvas",
              sourceId: "canvas-1",
              rawPayload: { body: "canvas" },
            },
          ],
        },
      },
    });

    expect(dispatch.response.ok).toBe(true);
    if (!dispatch.response.ok) {
      throw new Error(dispatch.response.error.message);
    }
    expect(dispatch.response.result).toMatchObject({
      operation: "normalize-conversation",
      conversation: {
        conversationId: "conversation-worker",
        messages: [
          {
            messageId: "message-1",
            role: {
              role: "assistant",
              sourceRole: "assistant",
            },
          },
        ],
        nonMessageObjects: [
          {
            kind: "non-message-object",
            objectKind: "canvas",
            sourceType: "provider_canvas",
            sourceId: "canvas-1",
          },
        ],
      },
    });
  });

  it("normalizes a raw provider conversation record into a canonical candidate off the main thread", async () => {
    const session =
      createLocalProcessingWorkerSession();
    const dispatch =
      await session.handle({
        protocolVersion:
          LOCAL_PROCESSING_PROTOCOL_VERSION,
        id: "normalize-provider-record-1",
        type: "run",
        task: {
          operation:
            "normalize-provider-record",
          workClass: "normalization",
          conversation: {
            id: "conversation-raw-worker",
            title: "Worker raw record",
            current_node: "node-1",
            mapping: {
              "node-1": {
                id: "node-1",
                parent: null,
                children: [],
                message: {
                  id: "message-raw-worker",
                  author: {
                    role: "assistant",
                  },
                  create_time: 1_700_000_000,
                  content: {
                    content_type: "text",
                    parts: [
                      "raw provider record normalized",
                    ],
                  },
                  metadata: {},
                },
              },
            },
          },
          input: {
            sourcePath:
              "conversation/conversation-raw-worker",
            sourceRef:
              "chatgpt-web",
            sourceFormat:
              "chatgpt-live-web",
            producerType:
              "chatgpt-live-web",
            producerId:
              "test-worker",
            unresolvedAssetSource:
              "provider-id",
          },
        },
      });

    expect(dispatch.response.ok).toBe(
      true,
    );
    if (!dispatch.response.ok) {
      throw new Error(
        dispatch.response.error.message,
      );
    }
    expect(
      dispatch.response.result,
    ).toMatchObject({
      operation:
        "normalize-provider-record",
      candidate: {
        displayTitle:
          "Worker raw record",
        identity: {
          id:
            "conversation-raw-worker",
        },
        normalized: {
          conversationId:
            "conversation-raw-worker",
        },
      },
    });
  });

  it("returns worker failure evidence when T015 rejects private reasoning", async () => {
    const session = createLocalProcessingWorkerSession();
    const dispatch = await session.handle({
      protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION,
      id: "normalize-private",
      type: "run",
      task: {
        operation: "normalize-conversation",
        workClass: "normalization",
        conversation: {
          conversationId: "conversation-private",
          messages: [
            {
              messageId: "message-private",
              sourceRole: "assistant",
              content: [
                {
                  type: "chain-of-thought",
                  raw: { hidden: true },
                },
              ],
            },
          ],
        },
      },
    });

    expect(dispatch.response).toMatchObject({
      protocolVersion: LOCAL_PROCESSING_PROTOCOL_VERSION,
      id: "normalize-private",
      ok: false,
      type: "run",
      error: {
        name: "NormalizedContentError",
        code: "PRIVATE_REASONING_FORBIDDEN",
      },
    });
  });

  it("fails closed on an unsupported worker protocol version", async () => {
    const session = createLocalProcessingWorkerSession();
    const dispatch = await session.handle({
      protocolVersion: 99 as 1,
      id: "bad-version",
      type: "run",
      task: {
        operation: "sha256",
        workClass: "hashing",
        bytes: bytes("abc"),
      },
    });

    expect(dispatch.response).toMatchObject({
      id: "bad-version",
      ok: false,
      type: "run",
      error: {
        name: "Error",
      },
    });
  });
});
