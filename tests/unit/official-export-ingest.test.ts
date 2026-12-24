import { createHash } from "node:crypto";

import {
  BlobWriter,
  TextReader,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { describe, expect, it, vi } from "vitest";

import {
  createCanonicalIngestionCandidate,
  sourceNeutralCandidateProjection,
  verifyCanonicalIngestionCandidate,
} from "../../src/ingest/canonical-candidate.js";
import {
  createOfficialExportFileMapSource,
  createOfficialExportZipSource,
  ingestOfficialOpenAiExport,
  normalizeProviderConversationRecord,
  OfficialExportIngestError,
} from "../../src/ingest/official-export.js";
import {
  IncrementalSha256,
  sha256Bytes,
  sha256Text,
} from "../../src/shared/sha256.js";

function conversationFixture(input: {
  readonly id: string;
  readonly title: string;
  readonly userText: string;
  readonly assistantText: string;
  readonly assetPointer?: string;
}) {
  const userNode = input.id + "-user";
  const assistantNode = input.id + "-assistant";
  const imageNode = input.id + "-image";

  const mapping: Record<string, unknown> = {
    root: {
      id: "root",
      message: null,
      parent: null,
      children: [userNode],
    },
    [userNode]: {
      id: userNode,
      message: {
        id: "msg-" + userNode,
        author: {
          role: "user",
          name: null,
          metadata: {
            ignoredPrivateShape: "raw-only",
          },
        },
        create_time: 1_700_000_000,
        update_time: null,
        content: {
          content_type: "text",
          parts: [input.userText],
        },
        recipient: "all",
        end_turn: null,
      },
      parent: "root",
      children: input.assetPointer
        ? [assistantNode, imageNode]
        : [assistantNode],
    },
    [assistantNode]: {
      id: assistantNode,
      message: {
        id: "msg-" + assistantNode,
        author: {
          role: "assistant",
          name: null,
          metadata: {},
        },
        create_time: 1_700_000_010,
        content: {
          content_type: "text",
          parts: [input.assistantText],
        },
        recipient: "all",
        end_turn: true,
      },
      parent: userNode,
      children: [],
    },
  };

  if (input.assetPointer) {
    mapping[imageNode] = {
      id: imageNode,
      message: {
        id: "msg-" + imageNode,
        author: {
          role: "assistant",
          name: null,
          metadata: {},
        },
        create_time: 1_700_000_011,
        content: {
          content_type: "multimodal_text",
          parts: [
            {
              content_type: "image_asset_pointer",
              asset_pointer: input.assetPointer,
              filename: "plot.png",
              mime_type: "image/png",
            },
            {
              content_type: "future_provider_part",
              opaque: {
                preserved: true,
              },
            },
          ],
        },
      },
      parent: userNode,
      children: [],
    };
  }

  return {
    id: input.id,
    conversation_id: input.id,
    title: input.title,
    create_time: 1_700_000_000,
    update_time: 1_700_000_020,
    current_node: assistantNode,
    mapping,
    is_archived: false,
    future_top_level_field: {
      preserved: ["exactly"],
    },
  };
}

describe("T016 bounded SHA-256", () => {
  it("matches standard SHA-256 vectors and chunk boundaries", () => {
    expect(sha256Text("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Text("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );

    const bytes = new TextEncoder().encode(
      "abc".repeat(10_000),
    );
    const oneShot = sha256Bytes(bytes);
    const incremental = new IncrementalSha256();
    for (let offset = 0; offset < bytes.length; offset += 37) {
      incremental.update(
        bytes.subarray(offset, offset + 37),
      );
    }
    expect(incremental.digestHex()).toBe(oneShot);
  });

  it("matches node crypto across large direct-block and split-buffer inputs", () => {
    const bytes = new Uint8Array(2 * 1024 * 1024 + 17);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = (index * 31 + 7) & 0xff;
    }
    const expected = createHash("sha256").update(bytes).digest("hex");
    expect(sha256Bytes(bytes)).toBe(expected);

    for (const chunkSize of [63, 64, 65, 4_093, 65_536, bytes.length]) {
      const incremental = new IncrementalSha256();
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        incremental.update(bytes.subarray(offset, offset + chunkSize));
      }
      expect(incremental.digestHex()).toBe(expected);
    }

    const short = bytes.subarray(0, 257);
    const shortExpected = createHash("sha256").update(short).digest("hex");
    for (const chunkSize of [1, 7, 31, 127, 256]) {
      const incremental = new IncrementalSha256();
      for (let offset = 0; offset < short.length; offset += chunkSize) {
        incremental.update(short.subarray(offset, offset + chunkSize));
      }
      expect(incremental.digestHex()).toBe(shortExpected);
    }
  });
});

describe("T016 official OpenAI export ingestion", () => {
  it("uses locale-neutral ordering for source manifests and mapping roots", async () => {
    const node = (
      id: string,
      text: string,
    ) => ({
      id,
      message: {
        id: "m-" + id,
        author: {
          role: "assistant",
        },
        content: {
          content_type: "text",
          parts: [text],
        },
      },
      parent: null,
      children: [] as string[],
    });
    const firstConversation = {
      id: "locale-order",
      conversation_id: "locale-order",
      title: "Locale Order",
      current_node: "z",
      mapping: {
        "ä": node("ä", "umlaut"),
        z: node("z", "zee"),
      },
    };
    const secondConversation = {
      ...firstConversation,
      mapping: {
        z: node("z", "zee"),
        "ä": node("ä", "umlaut"),
      },
    };
    const stableConversationText =
      JSON.stringify([firstConversation]);

    const manifestA =
      createOfficialExportFileMapSource(
        {
          "conversations.json":
            stableConversationText,
          "ä.bin": new Uint8Array([1]),
          "z.bin": new Uint8Array([2]),
        },
        {
          kind: "extracted-folder",
          sourceRef: "manifest-a",
        },
      );
    const manifestB =
      createOfficialExportFileMapSource(
        {
          "z.bin": new Uint8Array([2]),
          "ä.bin": new Uint8Array([1]),
          "conversations.json":
            stableConversationText,
        },
        {
          kind: "extracted-folder",
          sourceRef: "manifest-b",
        },
      );
    expect(
      await manifestA.sourceSha256(),
    ).toBe(
      await manifestB.sourceSha256(),
    );
    await manifestA.close();
    await manifestB.close();

    const sourceA =
      createOfficialExportFileMapSource({
        "conversations.json":
          JSON.stringify([
            firstConversation,
          ]),
      });
    const sourceB =
      createOfficialExportFileMapSource({
        "conversations.json":
          JSON.stringify([
            secondConversation,
          ]),
      });
    const resultA =
      await ingestOfficialOpenAiExport(
        sourceA,
      );
    const resultB =
      await ingestOfficialOpenAiExport(
        sourceB,
      );
    expect(
      resultA.candidates[0]
        ?.normalizedSha256,
    ).toBe(
      resultB.candidates[0]
        ?.normalizedSha256,
    );
    expect(
      resultA.candidates[0]
        ?.normalized.messages.map(
          (message) =>
            message.messageId,
        ),
    ).toEqual(["m-z", "m-ä"]);
    await sourceA.close();
    await sourceB.close();
  });

  it("parses conversations.json, preserves branches/unknown evidence, and resolves related assets", async () => {
    const conversation = conversationFixture({
      id: "conversation-1",
      title: "Exported Conversation",
      userText: "Hello from export",
      assistantText: "Hello from assistant",
      assetPointer: "file-service://file-asset-1",
    });

    const source = createOfficialExportFileMapSource(
      {
        "conversations.json": JSON.stringify([
          conversation,
        ]),
        "file-asset-1.dat": new Uint8Array([
          1, 2, 3, 4,
        ]),
        "user.json": JSON.stringify({
          email: "redacted@example.invalid",
        }),
      },
      {
        kind: "extracted-folder",
        sourceRef: "fixture-export-folder",
      },
    );

    const result = await ingestOfficialOpenAiExport(
      source,
    );
    expect(result.conversationShardPaths).toEqual([
      "conversations.json",
    ]);
    expect(result.candidates).toHaveLength(1);
    expect(result.assetCatalog).toEqual([
      {
        path: "file-asset-1.dat",
        uncompressedSize: 4,
        compressedSize: null,
      },
    ]);

    const candidate = result.candidates[0];
    expect(candidate?.identity.id).toBe(
      "conversation-1",
    );
    expect(candidate?.displayTitle).toBe(
      "Exported Conversation",
    );
    expect(candidate?.normalized.messages).toHaveLength(
      3,
    );
    expect(
      candidate?.normalized.messages.map(
        (message) => message.role.role,
      ),
    ).toEqual(["user", "assistant", "assistant"]);

    const branchMessage =
      candidate?.normalized.messages[2];
    expect(
      branchMessage?.sourceExtras,
    ).toMatchObject({
      sourceNodeId: "conversation-1-image",
      parentNodeId: "conversation-1-user",
    });
    expect(
      branchMessage?.content.map((block) => block.kind),
    ).toEqual(["image", "unknown"]);

    expect(candidate?.assetReferences).toEqual([
      {
        sourcePointer: "file-service://file-asset-1",
        providerId: "file-asset-1",
        sourceEntryPath: "file-asset-1.dat",
        displayName: "plot.png",
        mimeType: "image/png",
      },
    ]);

    expect(
      candidate?.normalized.sourceExtras,
    ).toMatchObject({
      sourceFormat: "openai-official-export",
      shardPath: "conversations.json",
      currentNodeId: "conversation-1-assistant",
      mappingNodeCount: 4,
      topLevelExtras: {
        is_archived: false,
        future_top_level_field: {
          preserved: ["exactly"],
        },
      },
    });

    expect(
      verifyCanonicalIngestionCandidate(candidate!),
    ).toMatchObject({
      valid: true,
      identityValid: true,
      rawHashValid: true,
      normalizedHashValid: true,
      normalizedReadbackValid: true,
      errorCodes: [],
    });

    await source.close();
  });

  it("omits unsummarized thoughts payloads instead of preserving private reasoning as unknown content", async () => {
    const conversation = conversationFixture({
      id: "conversation-private-thoughts",
      title: "Private Thoughts",
      userText: "question",
      assistantText: "placeholder",
    });
    const assistantNode =
      conversation.mapping["conversation-private-thoughts-assistant"] as {
        message: {
          content: unknown;
        };
      };
    assistantNode.message.content = {
      content_type: "thoughts",
      thoughts: [
        {
          summary: "Provider-visible reasoning summary",
          hidden_detail: "must-not-be-preserved",
        },
        {
          hidden_detail: "private-chain-of-thought-secret",
        },
      ],
    };

    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([conversation]),
    });
    const result = await ingestOfficialOpenAiExport(source);
    const candidate = result.candidates[0];
    expect(candidate).toBeDefined();

    const assistant =
      candidate!.normalized.messages.find(
        (message) =>
          message.messageId ===
          "msg-conversation-private-thoughts-assistant",
      );
    expect(
      assistant?.content.map((block) => block.kind),
    ).toEqual(["reasoning-summary"]);
    expect(assistant?.content[0]).toMatchObject({
      kind: "reasoning-summary",
      summary: "Provider-visible reasoning summary",
    });

    const normalizedJson = JSON.stringify(
      candidate!.normalized,
    );
    expect(normalizedJson).not.toContain(
      "private-chain-of-thought-secret",
    );
    expect(normalizedJson).not.toContain(
      "must-not-be-preserved",
    );
    expect(candidate!.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PRIVATE_REASONING_OMITTED",
        severity: "warning",
      }),
    );

    await source.close();
  });

  it("omits malformed non-array thoughts instead of leaking them as unknown content", async () => {
    const secret = "private-malformed-thoughts-secret";
    const conversation = conversationFixture({
      id: "conversation-malformed-thoughts",
      title: "Malformed Thoughts",
      userText: "question",
      assistantText: "placeholder",
    });
    const assistantNode =
      conversation.mapping["conversation-malformed-thoughts-assistant"] as {
        message: {
          content: unknown;
        };
      };
    assistantNode.message.content = {
      content_type: "thoughts",
      thoughts: {
        content: secret,
        summary: "not-an-array-summary",
      },
    };

    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([conversation]),
    });
    const result = await ingestOfficialOpenAiExport(source);
    const candidate = result.candidates[0];
    expect(candidate).toBeDefined();

    const assistant = candidate!.normalized.messages.find(
      (message) => message.messageId === "msg-conversation-malformed-thoughts-assistant",
    );
    expect(assistant?.content.map((block) => block.kind)).toEqual([]);
    expect(assistant?.content.some((block) => block.kind === "unknown")).toBe(false);
    expect(JSON.stringify(candidate!.normalized)).not.toContain(secret);
    expect(JSON.stringify(candidate!.normalized)).not.toContain("not-an-array-summary");
    expect(candidate!.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PRIVATE_REASONING_OMITTED",
        severity: "warning",
      }),
    );

    await source.close();
  });

  it("omits malformed reasoning_recap without a summary string and keeps a summary string", async () => {
    const secret = "private-malformed-recap-secret";
    const visible = "Provider-visible recap summary";
    const malformed = conversationFixture({
      id: "conversation-malformed-recap",
      title: "Malformed Recap",
      userText: "question",
      assistantText: "placeholder",
    });
    const malformedNode =
      malformed.mapping["conversation-malformed-recap-assistant"] as {
        message: { content: unknown };
      };
    malformedNode.message.content = {
      content_type: "reasoning_recap",
      content: { text: secret },
    };
    const summarized = conversationFixture({
      id: "conversation-recap-summary",
      title: "Recap Summary",
      userText: "question",
      assistantText: "placeholder",
    });
    const summarizedNode =
      summarized.mapping["conversation-recap-summary-assistant"] as {
        message: { content: unknown };
      };
    summarizedNode.message.content = {
      content_type: "reasoning_recap",
      content: visible,
      hidden_detail: secret,
    };

    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([malformed, summarized]),
    });
    const result = await ingestOfficialOpenAiExport(source);
    const malformedCandidate = result.candidates.find((item) => item.identity.id === "conversation-malformed-recap");
    const summarizedCandidate = result.candidates.find((item) => item.identity.id === "conversation-recap-summary");
    expect(malformedCandidate).toBeDefined();
    expect(summarizedCandidate).toBeDefined();

    const omitted = malformedCandidate!.normalized.messages.find(
      (message) => message.messageId === "msg-conversation-malformed-recap-assistant",
    );
    expect(omitted?.content.map((block) => block.kind)).toEqual([]);
    expect(omitted?.content.some((block) => block.kind === "unknown")).toBe(false);
    expect(JSON.stringify(malformedCandidate!.normalized)).not.toContain(secret);
    expect(malformedCandidate!.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PRIVATE_REASONING_OMITTED",
        severity: "warning",
      }),
    );

    const kept = summarizedCandidate!.normalized.messages.find(
      (message) => message.messageId === "msg-conversation-recap-summary-assistant",
    );
    expect(kept?.content.map((block) => block.kind)).toEqual(["reasoning-summary"]);
    expect(kept?.content[0]).toMatchObject({
      kind: "reasoning-summary",
      summary: visible,
    });
    expect(JSON.stringify(summarizedCandidate!.normalized)).toContain(visible);
    expect(JSON.stringify(summarizedCandidate!.normalized)).not.toContain(secret);

    await source.close();
  });

  it("supports numbered conversation shards and deduplicates identical canonical records", async () => {
    const first = conversationFixture({
      id: "conversation-a",
      title: "A",
      userText: "A1",
      assistantText: "A2",
    });
    const second = conversationFixture({
      id: "conversation-b",
      title: "B",
      userText: "B1",
      assistantText: "B2",
    });

    const source = createOfficialExportFileMapSource({
      "conversations-002.json": JSON.stringify([
        second,
      ]),
      "conversations-001.json": JSON.stringify([
        first,
        first,
      ]),
    });

    const result = await ingestOfficialOpenAiExport(
      source,
    );
    expect(result.conversationShardPaths).toEqual([
      "conversations-001.json",
      "conversations-002.json",
    ]);
    expect(
      result.candidates.map(
        (candidate) => candidate.identity.id,
      ),
    ).toEqual(["conversation-a", "conversation-b"]);
    expect(result.diagnostics).toEqual([
      {
        code: "DUPLICATE_IDENTICAL_CONVERSATION",
        severity: "info",
        detail:
          "identical canonical conversation appeared in multiple export shards: conversation-a",
        sourcePath: "conversations-001.json",
      },
    ]);

    await source.close();
  });

  it("fails closed for divergent duplicate canonical conversation IDs", async () => {
    const first = conversationFixture({
      id: "conversation-duplicate",
      title: "Original",
      userText: "one",
      assistantText: "two",
    });
    const divergent = conversationFixture({
      id: "conversation-duplicate",
      title: "Divergent",
      userText: "changed",
      assistantText: "two",
    });

    const source = createOfficialExportFileMapSource({
      "conversations-001.json": JSON.stringify([
        first,
      ]),
      "conversations-002.json": JSON.stringify([
        divergent,
      ]),
    });

    await expect(
      ingestOfficialOpenAiExport(source),
    ).rejects.toMatchObject({
      code: "DUPLICATE_CONVERSATION_ID",
    });
    await source.close();
  });

  it("enforces configured entry and JSON byte bounds", async () => {
    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([
        conversationFixture({
          id: "conversation-limit",
          title: "Limit",
          userText: "a".repeat(1024),
          assistantText: "b",
        }),
      ]),
    });

    await expect(
      ingestOfficialOpenAiExport(source, {
        maxConversationJsonBytes: 64,
      }),
    ).rejects.toMatchObject({
      code: "ENTRY_TOO_LARGE",
    });
    await source.close();
  });

  it("rejects a candidate whose rawSource disagrees with its asserted rawJson/rawSha256", () => {
    const candidate = createCanonicalIngestionCandidate({
      conversationId: "conversation-raw-binding",
      displayTitle: "Raw Binding",
      rawSource: {
        source: "A",
        value: 1,
      },
      normalized: {
        conversationId: "conversation-raw-binding",
        messages: [],
        nonMessageObjects: [],
        sourceExtras: null,
      },
      producerType: "fixture",
      producerId: "fixture-producer",
      sourceRef: "fixture://raw-binding",
    });

    const malformed = Object.freeze({
      ...candidate,
      rawSource: {
        source: "B",
        value: 2,
      },
    });

    const verification =
      verifyCanonicalIngestionCandidate(malformed);
    expect(verification.valid).toBe(false);
    expect(verification.errorCodes).toContain(
      "RAW_SOURCE_BINDING_MISMATCH",
    );
  });

  it("proves official-export and equivalent native producers converge at the source-neutral candidate boundary", async () => {
    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([
        conversationFixture({
          id: "conversation-converge",
          title: "Converge",
          userText: "same user content",
          assistantText: "same assistant content",
        }),
      ]),
    });
    const official =
      (await ingestOfficialOpenAiExport(source))
        .candidates[0];
    expect(official).toBeDefined();

    const native = createCanonicalIngestionCandidate({
      conversationId: official!.identity.id,
      displayTitle: official!.displayTitle,
      rawSource: {
        source: "native-fixture",
      },
      normalized: official!.normalized,
      producerType: "native-fixture",
      producerId: "native-fixture-producer",
      sourceRef: "native://conversation-converge",
      assetReferences: official!.assetReferences,
    });

    expect(
      verifyCanonicalIngestionCandidate(native).valid,
    ).toBe(true);
    expect(
      sourceNeutralCandidateProjection(native),
    ).toEqual(
      sourceNeutralCandidateProjection(official!),
    );
    expect(native.rawSha256).not.toBe(
      official!.rawSha256,
    );
    expect(native.producer.producerType).not.toBe(
      official!.producer.producerType,
    );

    await source.close();
  });

  it("reads a real user-supplied ZIP without provider network access", async () => {
    const blobWriter = new BlobWriter(
      "application/zip",
    );
    const writer = new ZipWriter(blobWriter);
    await writer.add(
      "conversations.json",
      new TextReader(
        JSON.stringify([
          conversationFixture({
            id: "conversation-zip",
            title: "ZIP",
            userText: "from zip",
            assistantText: "parsed",
            assetPointer:
              "file-service://file-zip-asset",
          }),
        ]),
      ),
    );
    await writer.add(
      "file-zip-asset.dat",
      new TextReader("asset bytes"),
    );
    await writer.close();
    const blob = await blobWriter.getData();

    const source =
      await createOfficialExportZipSource(
        blob,
        "fixture.zip",
      );
    const result = await ingestOfficialOpenAiExport(
      source,
    );

    expect(result.sourceKind).toBe("zip");
    expect(result.sourceSha256).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(result.candidates).toHaveLength(1);
    expect(
      result.candidates[0]?.assetReferences[0]
        ?.sourceEntryPath,
    ).toBe("file-zip-asset.dat");

    await source.close();
    await expect(
      source.listEntries(),
    ).rejects.toMatchObject({
      code: "SOURCE_CLOSED",
    });
  });

  it("enforces ZIP byte limits during decompression when entry metadata understates output", async () => {
    let arrayBufferCalled = false;
    let attemptedThirdChunk = false;
    const getEntriesSpy = vi
      .spyOn(ZipReader.prototype, "getEntries")
      .mockResolvedValue([
        {
          filename: "conversations.json",
          directory: false,
          uncompressedSize: 1,
          compressedSize: 1,
          async arrayBuffer() {
            arrayBufferCalled = true;
            return new Uint8Array([
              1, 2, 3, 4, 5, 6,
            ]).buffer;
          },
          async getData(
            writer:
              | WritableStream<Uint8Array>
              | {
                  readonly writable:
                    WritableStream<Uint8Array>;
                },
          ) {
            const writable =
              writer instanceof WritableStream
                ? writer
                : writer.writable;
            const output = writable.getWriter();
            try {
              await output.write(
                new Uint8Array([1, 2, 3]),
              );
              await output.write(
                new Uint8Array([4, 5, 6]),
              );
              attemptedThirdChunk = true;
              await output.write(
                new Uint8Array([7, 8, 9]),
              );
              await output.close();
            } finally {
              output.releaseLock();
            }
          },
        },
      ] as never);
    const closeSpy = vi
      .spyOn(ZipReader.prototype, "close")
      .mockResolvedValue();

    try {
      const source =
        await createOfficialExportZipSource(
          new Blob(["synthetic-zip"]),
          "bounded.zip",
        );
      await expect(
        source.readEntryBytes(
          "conversations.json",
          4,
        ),
      ).rejects.toMatchObject({
        code: "ENTRY_TOO_LARGE",
      });
      expect(arrayBufferCalled).toBe(false);
      expect(attemptedThirdChunk).toBe(false);
      await source.close();
    } finally {
      getEntriesSpy.mockRestore();
      closeSpy.mockRestore();
    }
  });

  it("fails cleanly when no conversation JSON is present", async () => {
    const source = createOfficialExportFileMapSource({
      "user.json": "{}",
    });

    await expect(
      ingestOfficialOpenAiExport(source),
    ).rejects.toBeInstanceOf(
      OfficialExportIngestError,
    );
    try {
      await ingestOfficialOpenAiExport(source);
    } catch (error) {
      expect(error).toMatchObject({
        code: "CONVERSATIONS_JSON_NOT_FOUND",
      });
    }

    await source.close();
  });

  it("preserves reserved unknown top-level export keys in normalized source extras", async () => {
    const conversation = conversationFixture({
      id: "conversation-reserved-extra",
      title: "Reserved Extra",
      userText: "user",
      assistantText: "assistant",
    });
    Object.defineProperty(
      conversation,
      "__proto__",
      {
        value: {
          providerReserved: "kept",
        },
        enumerable: true,
        configurable: true,
      },
    );

    const source = createOfficialExportFileMapSource({
      "conversations.json": JSON.stringify([
        conversation,
      ]),
    });
    const result = await ingestOfficialOpenAiExport(
      source,
    );
    const candidate = result.candidates[0];
    expect(candidate).toBeDefined();

    const sourceExtras =
      candidate?.normalized.sourceExtras as Readonly<
        Record<string, unknown>
      >;
    const topLevelExtras =
      sourceExtras.topLevelExtras as Readonly<
        Record<string, unknown>
      >;

    expect(
      Object.prototype.hasOwnProperty.call(
        topLevelExtras,
        "__proto__",
      ),
    ).toBe(true);
    expect(topLevelExtras["__proto__"]).toEqual({
      providerReserved: "kept",
    });
    expect(
      Object.getPrototypeOf(topLevelExtras),
    ).not.toMatchObject({
      providerReserved: "kept",
    });

    await source.close();
  });

});

describe("AP-002 sandbox provider identity", () => {
  function sandboxConversation(
    id: string,
    pointers: readonly {
      readonly messageId: string;
      readonly pointer: string;
    }[],
  ): Record<string, unknown> {
    const mapping: Record<string, unknown> = {};
    for (const file of pointers) {
      mapping[file.messageId] = {
        id: file.messageId,
        parent: null,
        children: [],
        message: {
          id: file.messageId,
          author: { role: "assistant" },
          content: {
            content_type: "multimodal_text",
            parts: [
              {
                content_type: "computer_file",
                asset_pointer: file.pointer,
                name: "generated.csv",
              },
            ],
          },
        },
      };
    }
    return {
      id,
      conversation_id: id,
      title: "Sandbox " + id,
      current_node: pointers[0]?.messageId ?? "missing",
      mapping,
    };
  }

  function normalizeSandbox(
    id: string,
    pointers: readonly {
      readonly messageId: string;
      readonly pointer: string;
    }[],
  ) {
    return normalizeProviderConversationRecord(
      sandboxConversation(id, pointers),
      {
        sourcePath: "conversation/" + id,
        sourceRef: "chatgpt-web",
        sourceFormat: "chatgpt-live-web",
        producerType: "chatgpt-live-web",
        producerId: "ap-002",
        unresolvedAssetSource: "provider-id",
      },
    );
  }

  it("keeps distinct sandbox paths and conversations from collapsing to the filename leaf", () => {
    const firstPath = "sandbox:/mnt/data/a/generated.csv";
    const secondPath = "sandbox:/mnt/data/b/generated.csv";
    const first = normalizeSandbox("conv-sandbox", [
      { messageId: "m1", pointer: firstPath },
      { messageId: "m2", pointer: secondPath },
    ]);
    const second = normalizeSandbox("conv-sandbox-b", [
      { messageId: "m3", pointer: firstPath },
    ]);
    const fileService = normalizeProviderConversationRecord(
      {
        id: "conv-file",
        conversation_id: "conv-file",
        title: "File",
        current_node: "m-file",
        mapping: {
          "m-file": {
            id: "m-file",
            parent: null,
            children: [],
            message: {
              id: "m-file",
              author: { role: "user" },
              content: {
                content_type: "multimodal_text",
                parts: [
                  {
                    content_type: "file",
                    asset_pointer: "file-service://file-asset-1",
                    name: "generated.csv",
                  },
                ],
              },
            },
          },
        },
      },
      {
        sourcePath: "conversation/conv-file",
        sourceRef: "chatgpt-web",
        sourceFormat: "chatgpt-live-web",
        producerType: "chatgpt-live-web",
        producerId: "ap-002",
        unresolvedAssetSource: "provider-id",
      },
    );

    const ids = first.assetReferences.map(
      (reference) => reference.providerId,
    );
    expect(ids).toEqual([
      "sandbox:conv-sandbox:" + firstPath,
      "sandbox:conv-sandbox:" + secondPath,
    ]);
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain("generated.csv");
    expect(
      first.assetReferences.map(
        (reference) => reference.sourceEntryPath,
      ),
    ).toEqual([firstPath, secondPath]);
    expect(second.assetReferences[0]?.providerId).toBe(
      "sandbox:conv-sandbox-b:" + firstPath,
    );
    expect(second.assetReferences[0]?.providerId).not.toBe(
      first.assetReferences[0]?.providerId,
    );
    expect(fileService.assetReferences[0]?.providerId).toBe(
      "file-asset-1",
    );
    expect(fileService.assetReferences[0]?.sourceEntryPath).toBe(
      "file-asset-1",
    );
  });
});
