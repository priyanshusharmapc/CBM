import { describe, expect, it } from "vitest";

import {
  NormalizedContentError,
  cloneNormalizedJson,
  normalizeAssetCategory,
  normalizeProviderExposedConversation,
  normalizeProviderExposedMessage,
  normalizeProviderRole,
  parseNormalizedConversation,
  parseNormalizedMessage,
  serializeNormalizedConversation,
  serializeNormalizedMessage,
  type ProviderExposedContentBlock,
} from "../../src/domain/normalized-content.js";

const SHA_A = "a".repeat(64);

function allSupportedBlocks(): readonly ProviderExposedContentBlock[] {
  return [
    {
      type: "text",
      text: "Exact provider text",
      sourceExtras: { futureTextFlag: true },
    },
    {
      type: "code",
      code: "const value = 'unchanged';",
      language: "typescript",
    },
    {
      type: "execution-output",
      output: "done\n",
      stream: "stdout",
      exitCode: 0,
    },
    {
      type: "file-attachment",
      asset: {
        providerId: "file-1",
        originalName: "report.pdf",
        mimeType: "application/pdf",
        byteSize: 1234,
        sha256: SHA_A,
        sourceCategory: "file",
      },
    },
    {
      type: "image",
      asset: {
        sourceId: "image-source-1",
        originalName: "plot.png",
        mimeType: "image/png",
        byteSize: 456,
        sha256: SHA_A,
        sourceCategory: "image",
        sourceExtras: {
          futureAssetField: { preserved: true },
        },
      },
      altText: "Provider alt",
      caption: "Provider caption",
    },
    {
      type: "audio-transcription",
      asset: {
        sourceId: "audio-1",
        originalName: "clip.wav",
        mimeType: "audio/wav",
        byteSize: 789,
        sha256: SHA_A,
        sourceCategory: "audio",
      },
      transcript: "Provider transcript",
      durationMs: 1234.5,
    },
    {
      type: "video-realtime-media-reference",
      asset: {
        sourceId: "video-1",
        mimeType: "video/mp4",
        byteSize: 999,
        sha256: SHA_A,
        sourceCategory: "video",
      },
      description: "Provider video reference",
    },
    {
      type: "citation-reference",
      reference: {
        title: "Source title",
        url: "https://example.com/source",
        sourceId: "citation-1",
        sourceExtras: {
          providerRank: 1,
        },
      },
    },
    {
      type: "search-source-group",
      query: "source query",
      sources: [
        {
          title: "Resolved source",
          url: "https://example.com/resolved",
          sourceId: "resolved-1",
        },
        {
          title: "Unresolved source",
          diagnostic: "provider reference had no destination",
        },
      ],
    },
    {
      type: "tool-call",
      toolName: "calculator",
      callId: "call-1",
      arguments: {
        operation: "add",
        values: [1, 2],
      },
    },
    {
      type: "tool-result",
      toolName: "calculator",
      callId: "call-1",
      result: {
        value: 3,
        providerFutureField: {
          exact: "preserved",
        },
      },
    },
    {
      type: "artifact",
      artifactKind: "canvas",
      sourceType: "provider_canvas",
      sourceId: "canvas-1",
      title: "Canvas title",
      rawPayload: {
        version: 7,
        nodes: [
          { id: "node-1", body: "raw provider object" },
        ],
      },
    },
    {
      type: "artifact",
      artifactKind: "text-doc",
      sourceType: "provider_textdoc",
      sourceId: "doc-1",
      title: "Text Doc",
      rawPayload: {
        document: "Provider-exposed non-message object",
      },
    },
    {
      type: "deep-research",
      title: "Research",
      content: "Provider-exposed research body",
      sources: [
        {
          title: "Research source",
          url: "https://example.com/research",
        },
      ],
      rawPayload: {
        futureResearchField: ["kept"],
      },
    },
    {
      type: "reasoning-summary",
      exposure: "provider-exposed",
      summary: "Provider-exposed reasoning summary only",
      metadata: {
        summaryKind: "provider-visible",
      },
    },
    {
      type: "unknown",
      sourceType: "future_provider_block_v99",
      raw: {
        arbitrary: {
          nested: ["raw", "not", "reinterpreted"],
        },
      },
      sourceExtras: {
        futureEnvelopeField: 42,
      },
    },
  ];
}

describe("T015 typed normalized rich-content model", () => {
  it("normalizes every supported content family and round-trips exact normalized JSON", () => {
    const normalized = normalizeProviderExposedMessage({
      messageId: "message-1",
      sourceRole: "assistant",
      sourceExtras: {
        futureMessageField: "preserved",
      },
      content: allSupportedBlocks(),
    });

    expect(normalized.role).toEqual({
      role: "assistant",
      sourceRole: "assistant",
    });
    expect(normalized.content.map((block) => block.kind)).toEqual([
      "text",
      "code",
      "execution-output",
      "file-attachment",
      "image",
      "audio-transcription",
      "video-realtime-media-reference",
      "citation-reference",
      "search-source-group",
      "tool-call",
      "tool-result",
      "artifact",
      "artifact",
      "deep-research",
      "reasoning-summary",
      "unknown",
    ]);

    const parsed = parseNormalizedMessage(
      serializeNormalizedMessage(normalized),
    );
    expect(parsed).toEqual(normalized);

    const unknown = parsed.content.at(-1);
    expect(unknown).toEqual({
      kind: "unknown",
      sourceType: "future_provider_block_v99",
      raw: {
        arbitrary: {
          nested: ["raw", "not", "reinterpreted"],
        },
      },
      diagnostic: "UNKNOWN_PROVIDER_CONTENT",
      sourceExtras: {
        futureEnvelopeField: 42,
      },
    });
  });

  it("preserves unknown roles and asset categories as explicit other plus exact source value", () => {
    expect(normalizeProviderRole("future_agent_role")).toEqual({
      role: "other",
      sourceRole: "future_agent_role",
    });

    expect(
      normalizeAssetCategory("holographic_model"),
    ).toEqual({
      kind: "other",
      sourceCategory: "holographic_model",
    });

    const message = normalizeProviderExposedMessage({
      messageId: "message-unknown-role",
      sourceRole: "future_agent_role",
      content: [
        {
          type: "file-attachment",
          asset: {
            sourceId: "future-asset",
            sourceCategory: "holographic_model",
          },
        },
      ],
    });
    expect(message.role.role).toBe("other");
    expect(
      message.content[0]?.kind === "file-attachment"
        ? message.content[0].asset.category
        : null,
    ).toEqual({
      kind: "other",
      sourceCategory: "holographic_model",
    });
  });

  it("retains unresolved-reference diagnostics and never fabricates citation destinations", () => {
    const message = normalizeProviderExposedMessage({
      messageId: "message-citation",
      sourceRole: "assistant",
      content: [
        {
          type: "citation-reference",
          reference: {
            title: "Provider title only",
            diagnostic:
              "provider emitted a reference without URL/source ID",
          },
        },
      ],
    });

    const citation = message.content[0];
    expect(citation?.kind).toBe("citation-reference");
    if (citation?.kind !== "citation-reference") {
      throw new Error("citation block missing");
    }
    expect(citation.reference).toEqual({
      title: "Provider title only",
      url: null,
      sourceId: null,
      diagnostic:
        "provider emitted a reference without URL/source ID",
      sourceExtras: null,
    });

    expect(() =>
      normalizeProviderExposedMessage({
        messageId: "message-bad-citation",
        sourceRole: "assistant",
        content: [
          {
            type: "citation-reference",
            reference: {
              title: "No destination and no diagnostic",
            },
          },
        ],
      }),
    ).toThrowError(NormalizedContentError);

    try {
      normalizeProviderExposedMessage({
        messageId: "message-bad-citation-2",
        sourceRole: "assistant",
        content: [
          {
            type: "citation-reference",
            reference: {},
          },
        ],
      });
    } catch (error) {
      expect(error).toMatchObject({
        code: "UNRESOLVED_REFERENCE_DIAGNOSTIC_REQUIRED",
      });
    }
  });

  it("keeps Canvas/Text Docs/artifacts explicit instead of flattening them into text", () => {
    const message = normalizeProviderExposedMessage({
      messageId: "message-artifacts",
      sourceRole: "assistant",
      content: [
        {
          type: "artifact",
          artifactKind: "canvas",
          sourceType: "canvas_document",
          sourceId: "canvas-1",
          title: "Canvas",
          rawPayload: {
            blocks: [{ kind: "drawing-node", value: 1 }],
          },
        },
        {
          type: "artifact",
          artifactKind: "other-provider-object",
          sourceType: "future_object",
          rawPayload: {
            opaque: true,
          },
        },
      ],
    });

    expect(message.content).toEqual([
      {
        kind: "artifact",
        artifactKind: "canvas",
        sourceType: "canvas_document",
        sourceId: "canvas-1",
        title: "Canvas",
        rawPayload: {
          blocks: [{ kind: "drawing-node", value: 1 }],
        },
        sourceExtras: null,
      },
      {
        kind: "artifact",
        artifactKind: "other-provider-object",
        sourceType: "future_object",
        sourceId: null,
        title: null,
        rawPayload: {
          opaque: true,
        },
        sourceExtras: null,
      },
    ]);
  });

  it("rejects hidden/private chain-of-thought while accepting provider-exposed summaries", () => {
    expect(() =>
      normalizeProviderExposedMessage({
        messageId: "private-reasoning",
        sourceRole: "assistant",
        content: [
          {
            type: "chain-of-thought",
            raw: {
              private: "must not become normalized archive content",
            },
          },
        ],
      }),
    ).toThrowError(NormalizedContentError);

    try {
      normalizeProviderExposedMessage({
        messageId: "private-reasoning-2",
        sourceRole: "assistant",
        content: [
          {
            type: "private-reasoning",
          },
        ],
      });
    } catch (error) {
      expect(error).toMatchObject({
        code: "PRIVATE_REASONING_FORBIDDEN",
      });
    }

    const visible = normalizeProviderExposedMessage({
      messageId: "visible-summary",
      sourceRole: "assistant",
      content: [
        {
          type: "reasoning-summary",
          exposure: "provider-exposed",
          summary: "Visible summary supplied by provider",
        },
      ],
    });
    expect(visible.content[0]).toEqual({
      kind: "reasoning-summary",
      exposure: "provider-exposed-summary",
      summary: "Visible summary supplied by provider",
      metadata: null,
      sourceExtras: null,
    });
  });

  it("rejects duplicate normalized message IDs at creation and parse boundaries", () => {
    expect(() =>
      normalizeProviderExposedConversation({
        conversationId: "conversation-duplicates",
        messages: [
          {
            messageId: "duplicate-message",
            sourceRole: "user",
            content: [{ type: "text", text: "first" }],
          },
          {
            messageId: "duplicate-message",
            sourceRole: "assistant",
            content: [{ type: "text", text: "second" }],
          },
        ],
      }),
    ).toThrowError(NormalizedContentError);

    const malformed = JSON.stringify({
      conversationId: "conversation-duplicates",
      messages: [
        {
          messageId: "duplicate-message",
          role: { role: "user", sourceRole: "user" },
          content: [
            {
              kind: "text",
              text: "first",
              sourceExtras: null,
            },
          ],
          sourceExtras: null,
        },
        {
          messageId: "duplicate-message",
          role: { role: "assistant", sourceRole: "assistant" },
          content: [
            {
              kind: "text",
              text: "second",
              sourceExtras: null,
            },
          ],
          sourceExtras: null,
        },
      ],
      nonMessageObjects: [],
      sourceExtras: null,
    });

    expect(() =>
      parseNormalizedConversation(malformed),
    ).toThrowError(NormalizedContentError);
  });

  it("fails conservatively for non-JSON future evidence rather than recursively treating it as understood content", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;

    expect(() =>
      normalizeProviderExposedMessage({
        messageId: "future-cycle",
        sourceRole: "future-role",
        content: [
          {
            type: "unknown",
            sourceType: "future",
            raw: cyclic as never,
          },
        ],
      }),
    ).toThrowError(NormalizedContentError);

    const withUndefined = {
      known: "value",
      future: undefined,
    };
    expect(() =>
      normalizeProviderExposedMessage({
        messageId: "future-undefined",
        sourceRole: "future-role",
        content: [
          {
            type: "unknown",
            sourceType: "future",
            raw: withUndefined as never,
          },
        ],
      }),
    ).toThrowError(NormalizedContentError);
  });

  it("represents provider-exposed non-message objects explicitly at conversation level", () => {
    const normalized = normalizeProviderExposedConversation({
      conversationId: "conversation-rich",
      messages: [
        {
          messageId: "message-1",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "Message content remains a message.",
            },
          ],
        },
      ],
      nonMessageObjects: [
        {
          objectKind: "canvas",
          sourceType: "provider_canvas_document",
          sourceId: "canvas-1",
          title: "Canvas One",
          rawPayload: {
            nodes: [{ id: "n1", body: "provider object" }],
          },
        },
        {
          objectKind: "unknown",
          sourceType: "future_provider_object_v9",
          rawPayload: {
            opaque: true,
            future: ["preserved"],
          },
          sourceExtras: {
            envelopeVersion: 9,
          },
        },
      ],
      sourceExtras: {
        providerConversationField: "preserved",
      },
    });

    expect(normalized.nonMessageObjects).toEqual([
      {
        kind: "non-message-object",
        objectKind: "canvas",
        sourceType: "provider_canvas_document",
        sourceId: "canvas-1",
        title: "Canvas One",
        rawPayload: {
          nodes: [{ id: "n1", body: "provider object" }],
        },
        diagnostic: null,
        sourceExtras: null,
      },
      {
        kind: "non-message-object",
        objectKind: "unknown",
        sourceType: "future_provider_object_v9",
        sourceId: null,
        title: null,
        rawPayload: {
          opaque: true,
          future: ["preserved"],
        },
        diagnostic: "UNKNOWN_PROVIDER_OBJECT",
        sourceExtras: {
          envelopeVersion: 9,
        },
      },
    ]);

    expect(
      parseNormalizedConversation(
        serializeNormalizedConversation(normalized),
      ),
    ).toEqual(normalized);
  });

  it("serializes semantically identical sourceExtras independently of insertion order", () => {
    const firstExtras: Record<string, number> = {};
    firstExtras["ä"] = 1;
    firstExtras.z = 2;
    const secondExtras: Record<string, number> = {};
    secondExtras.z = 2;
    secondExtras["ä"] = 1;

    const first = normalizeProviderExposedConversation({
      conversationId: "deterministic-normalized",
      messages: [
        {
          messageId: "m1",
          sourceRole: "user",
          content: [{ type: "text", text: "same" }],
        },
      ],
      sourceExtras: firstExtras,
    });
    const second = normalizeProviderExposedConversation({
      conversationId: "deterministic-normalized",
      messages: [
        {
          messageId: "m1",
          sourceRole: "user",
          content: [{ type: "text", text: "same" }],
        },
      ],
      sourceExtras: secondExtras,
    });

    const firstSerialized =
      serializeNormalizedConversation(first);
    const secondSerialized =
      serializeNormalizedConversation(second);

    expect(firstSerialized).toBe(secondSerialized);
    expect(firstSerialized.indexOf('"z"')).toBeLessThan(
      firstSerialized.indexOf('"ä"'),
    );
  });

  it("fails conservatively for an unknown source block type presented at runtime", () => {
    expect(() =>
      normalizeProviderExposedMessage({
        messageId: "runtime-future-block",
        sourceRole: "assistant",
        content: [
          {
            type: "provider_block_v999",
            raw: { exact: true },
          } as never,
        ],
      }),
    ).toThrowError(NormalizedContentError);

    try {
      normalizeProviderExposedMessage({
        messageId: "runtime-future-block-2",
        sourceRole: "assistant",
        content: [
          {
            type: "provider_block_v999",
            raw: { exact: true },
          } as never,
        ],
      });
    } catch (error) {
      expect(error).toMatchObject({
        code: "UNSUPPORTED_SOURCE_BLOCK",
      });
    }
  });

  it("rejects malformed known normalized blocks on readback, not only unknown kinds", () => {
    expect(() =>
      parseNormalizedMessage(
        JSON.stringify({
          messageId: "message-malformed-known",
          role: {
            role: "assistant",
            sourceRole: "assistant",
          },
          content: [
            {
              kind: "text",
              text: 42,
              sourceExtras: null,
            },
          ],
          sourceExtras: null,
        }),
      ),
    ).toThrowError(NormalizedContentError);

    expect(() =>
      parseNormalizedConversation(
        JSON.stringify({
          conversationId: "conversation-malformed",
          messages: [],
          nonMessageObjects: [
            {
              kind: "non-message-object",
              objectKind: "unknown",
              sourceType: "future",
              sourceId: null,
              title: null,
              rawPayload: { ok: true },
              diagnostic: null,
              sourceExtras: null,
            },
          ],
          sourceExtras: null,
        }),
      ),
    ).toThrowError(NormalizedContentError);
  });

  it("rejects malformed normalized JSON on readback instead of accepting unknown semantics", () => {
    expect(() =>
      parseNormalizedMessage(
        JSON.stringify({
          messageId: "message-malformed",
          role: {
            role: "assistant",
            sourceRole: "assistant",
          },
          content: [
            {
              kind: "future-normalized-kind",
              raw: { value: 1 },
            },
          ],
          sourceExtras: null,
        }),
      ),
    ).toThrowError(NormalizedContentError);
  });

  it("preserves reserved provider JSON keys as inert normalized data", () => {
    const source = JSON.parse(
      '{"__proto__":{"provider":"kept"},"constructor":"literal","nested":{"__proto__":{"deep":true}}}',
    );
    const cloned = cloneNormalizedJson(source) as Readonly<
      Record<string, unknown>
    >;

    expect(
      Object.prototype.hasOwnProperty.call(
        cloned,
        "__proto__",
      ),
    ).toBe(true);
    expect(cloned["__proto__"]).toEqual({
      provider: "kept",
    });
    expect(
      Object.getPrototypeOf(cloned),
    ).not.toMatchObject({
      provider: "kept",
    });

    const nested = cloned.nested as Readonly<
      Record<string, unknown>
    >;
    expect(
      Object.prototype.hasOwnProperty.call(
        nested,
        "__proto__",
      ),
    ).toBe(true);
    expect(JSON.stringify(cloned)).toContain(
      '"__proto__":{"provider":"kept"}',
    );
  });

});
