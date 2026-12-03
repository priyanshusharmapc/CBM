import {
  NORMALIZED_CONVERSATION_SCHEMA_ID,
  NORMALIZED_CONVERSATION_SCHEMA_VERSION,
  NORMALIZED_PIPELINE_STATE_KEYS,
} from "../../domain/normalized-content.js";

export const NORMALIZED_CONVERSATION_SCHEMA_PATH =
  "Archive System/schemas/normalized-conversation.schema.json" as const;

const nullableString = {
  anyOf: [{ type: "string" }, { type: "null" }],
} as const;

const jsonValue = { $ref: "#/$defs/jsonValue" } as const;

const sourceExtras = {
  anyOf: [
    { type: "null" },
    {
      type: "object",
      properties: {
        contentType: nullableString,
        modelSlug: nullableString,
        visuallyHidden: {
          anyOf: [{ type: "boolean" }, { type: "null" }],
        },
      },
      additionalProperties: jsonValue,
    },
  ],
} as const;

const asset = {
  type: "object",
  additionalProperties: false,
  required: [
    "sourceId",
    "providerId",
    "originalName",
    "mimeType",
    "byteSize",
    "sha256",
    "category",
    "sourceExtras",
  ],
  properties: {
    sourceId: nullableString,
    providerId: nullableString,
    originalName: nullableString,
    mimeType: nullableString,
    byteSize: {
      anyOf: [
        { type: "integer", minimum: 0 },
        { type: "null" },
      ],
    },
    sha256: {
      anyOf: [
        { type: "string", pattern: "^[0-9a-f]{64}$" },
        { type: "null" },
      ],
    },
    category: {
      type: "object",
      additionalProperties: false,
      required: ["kind", "sourceCategory"],
      properties: {
        kind: {
          enum: [
            "file",
            "image",
            "audio",
            "video",
            "realtime",
            "other",
          ],
        },
        sourceCategory: { type: "string", minLength: 1 },
      },
    },
    sourceExtras,
  },
} as const;

const citation = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "url",
    "sourceId",
    "diagnostic",
    "sourceExtras",
  ],
  properties: {
    title: nullableString,
    url: nullableString,
    sourceId: nullableString,
    diagnostic: nullableString,
    sourceExtras,
  },
} as const;

function block(
  kind: string,
  properties: Record<string, unknown>,
  required: readonly string[],
): Record<string, unknown> {
  return {
    type: "object",
    additionalProperties: false,
    required: ["kind", "sourceExtras", ...required],
    properties: {
      kind: { const: kind },
      sourceExtras,
      ...properties,
    },
  };
}

/**
 * JSON Schema 2020-12 for Normalized Conversation.json schema 2.
 * Published at Archive System/schemas/normalized-conversation.schema.json.
 * The message model is schema 1; the envelope fields are additive.
 */
export const NORMALIZED_CONVERSATION_JSON_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "urn:chatgpt-backup-manager:normalized-conversation:2.0.0",
  title: "Normalized Conversation",
  description:
    "Schema 2 envelope over the schema 1 normalized message model (spec 05 section 43.4). Product pipeline state is excluded.",
  type: "object",
  additionalProperties: false,
  required: [
    "schema",
    "schemaVersion",
    "conversationId",
    "conversation",
    "messages",
    "attachments",
    "nonMessageObjects",
    "sourceExtras",
  ],
  properties: {
    schema: { const: NORMALIZED_CONVERSATION_SCHEMA_ID },
    schemaVersion: {
      const: NORMALIZED_CONVERSATION_SCHEMA_VERSION,
    },
    conversationId: { type: "string", minLength: 1 },
    conversation: { $ref: "#/$defs/header" },
    messages: {
      type: "array",
      items: { $ref: "#/$defs/message" },
    },
    attachments: {
      type: "array",
      items: { $ref: "#/$defs/attachment" },
    },
    nonMessageObjects: {
      type: "array",
      items: { $ref: "#/$defs/nonMessageObject" },
    },
    sourceExtras: {
      anyOf: [
        { type: "null" },
        {
          allOf: [
            { $ref: "#/$defs/openObject" },
            ...NORMALIZED_PIPELINE_STATE_KEYS.map((key) => ({
              not: { required: [key] },
            })),
          ],
        },
      ],
    },
  },
  $defs: {
    jsonValue: {
      anyOf: [
        { type: "null" },
        { type: "boolean" },
        { type: "number" },
        { type: "string" },
        {
          type: "array",
          items: jsonValue,
        },
        {
          type: "object",
          additionalProperties: jsonValue,
        },
      ],
    },
    openObject: {
      type: "object",
      additionalProperties: jsonValue,
    },
    nullableString,
    timestamp: {
      type: "object",
      additionalProperties: false,
      required: ["source", "iso"],
      properties: {
        source: jsonValue,
        iso: nullableString,
      },
    },
    header: {
      type: "object",
      additionalProperties: false,
      required: [
        "title",
        "project",
        "gizmo",
        "createdAt",
        "updatedAt",
        "flags",
        "models",
        "source",
        "currentNodeId",
        "activePath",
        "counts",
      ],
      properties: {
        title: nullableString,
        project: {
          anyOf: [
            { type: "null" },
            {
              type: "object",
              additionalProperties: false,
              required: ["id", "name"],
              properties: {
                id: nullableString,
                name: nullableString,
              },
            },
          ],
        },
        gizmo: {
          anyOf: [
            { type: "null" },
            {
              type: "object",
              additionalProperties: false,
              required: ["id", "type"],
              properties: {
                id: nullableString,
                type: nullableString,
              },
            },
          ],
        },
        createdAt: { $ref: "#/$defs/timestamp" },
        updatedAt: { $ref: "#/$defs/timestamp" },
        flags: {
          type: "object",
          additionalProperties: false,
          required: ["archived", "starred", "pinned"],
          properties: {
            archived: {
              anyOf: [{ type: "boolean" }, { type: "null" }],
            },
            starred: {
              anyOf: [{ type: "boolean" }, { type: "null" }],
            },
            pinned: {
              anyOf: [{ type: "boolean" }, { type: "null" }],
            },
          },
        },
        models: {
          type: "array",
          items: {
            type: "string",
            minLength: 1,
            not: {
              enum: [
                "auto",
                "Auto",
                "AUTO",
                "default",
                "Default",
                "unknown",
                "Unknown",
              ],
            },
          },
        },
        source: {
          type: "object",
          additionalProperties: false,
          required: [
            "kind",
            "sourceRef",
            "rawSha256",
            "byteAuthority",
          ],
          properties: {
            kind: nullableString,
            sourceRef: nullableString,
            rawSha256: {
              anyOf: [
                { type: "string", pattern: "^[0-9a-f]{64}$" },
                { type: "null" },
              ],
            },
            byteAuthority: {
              anyOf: [
                {
                  enum: ["original-bytes", "canonical-object"],
                },
                { type: "null" },
              ],
            },
          },
        },
        currentNodeId: nullableString,
        activePath: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: [
              "nodeId",
              "messageId",
              "messageNumber",
              "turnNumber",
            ],
            properties: {
              nodeId: { type: "string", minLength: 1 },
              messageId: { type: "string", minLength: 1 },
              messageNumber: { type: "integer", minimum: 1 },
              turnNumber: {
                anyOf: [
                  { type: "integer", minimum: 1 },
                  { type: "null" },
                ],
              },
            },
          },
        },
        counts: {
          type: "object",
          additionalProperties: false,
          required: [
            "treeNodes",
            "messages",
            "activePathMessages",
            "turns",
            "alternateBranches",
            "attachments",
          ],
          properties: {
            treeNodes: { type: "integer", minimum: 0 },
            messages: { type: "integer", minimum: 0 },
            activePathMessages: { type: "integer", minimum: 0 },
            turns: { type: "integer", minimum: 0 },
            alternateBranches: { type: "integer", minimum: 0 },
            attachments: { type: "integer", minimum: 0 },
          },
        },
      },
    },
    attachment: {
      type: "object",
      additionalProperties: false,
      required: [
        "providerId",
        "originalName",
        "displayName",
        "kind",
        "mimeType",
        "byteSize",
        "sha256",
        "archivePath",
        "messageIds",
      ],
      properties: {
        providerId: nullableString,
        originalName: nullableString,
        displayName: nullableString,
        kind: { enum: ["file", "image", "generated-image"] },
        mimeType: nullableString,
        byteSize: {
          anyOf: [
            { type: "integer", minimum: 0 },
            { type: "null" },
          ],
        },
        sha256: {
          anyOf: [
            { type: "string", pattern: "^[0-9a-f]{64}$" },
            { type: "null" },
          ],
        },
        archivePath: nullableString,
        messageIds: {
          type: "array",
          items: { type: "string", minLength: 1 },
        },
      },
    },
    message: {
      type: "object",
      additionalProperties: false,
      required: ["messageId", "role", "content", "sourceExtras"],
      properties: {
        messageId: { type: "string", minLength: 1 },
        role: {
          type: "object",
          additionalProperties: false,
          required: ["role", "sourceRole"],
          properties: {
            role: {
              enum: ["user", "assistant", "system", "tool", "other"],
            },
            sourceRole: { type: "string", minLength: 1 },
          },
        },
        content: {
          type: "array",
          items: { $ref: "#/$defs/block" },
        },
        sourceExtras: {
          description:
            "Schema 1 message extras. Official-export ingest records contentType, modelSlug and visuallyHidden here (REQ-OUT-028/035).",
          anyOf: [
            { type: "null" },
            {
              type: "object",
              properties: {
                contentType: nullableString,
                modelSlug: nullableString,
                visuallyHidden: {
                  anyOf: [{ type: "boolean" }, { type: "null" }],
                },
              },
              additionalProperties: jsonValue,
            },
          ],
        },
      },
    },
    block: {
      anyOf: [
        block("text", { text: { type: "string" } }, ["text"]),
        block(
          "code",
          { code: { type: "string" }, language: nullableString },
          ["code", "language"],
        ),
        block(
          "execution-output",
          {
            output: { type: "string" },
            stream: { enum: ["stdout", "stderr", "result", "other"] },
            exitCode: {
              anyOf: [{ type: "integer" }, { type: "null" }],
            },
          },
          ["output", "stream", "exitCode"],
        ),
        block("file-attachment", { asset }, ["asset"]),
        block(
          "image",
          {
            asset,
            altText: nullableString,
            caption: nullableString,
          },
          ["asset", "altText", "caption"],
        ),
        block(
          "audio-transcription",
          {
            asset: { anyOf: [asset, { type: "null" }] },
            transcript: nullableString,
            durationMs: {
              anyOf: [{ type: "number", minimum: 0 }, { type: "null" }],
            },
          },
          ["asset", "transcript", "durationMs"],
        ),
        block(
          "video-realtime-media-reference",
          { asset, description: nullableString },
          ["asset", "description"],
        ),
        block(
          "citation-reference",
          { reference: citation },
          ["reference"],
        ),
        block(
          "search-source-group",
          {
            query: nullableString,
            sources: { type: "array", items: citation },
          },
          ["query", "sources"],
        ),
        block(
          "tool-call",
          {
            toolName: { type: "string", minLength: 1 },
            callId: nullableString,
            arguments: jsonValue,
          },
          ["toolName", "callId", "arguments"],
        ),
        block(
          "tool-result",
          {
            toolName: { type: "string", minLength: 1 },
            callId: nullableString,
            result: jsonValue,
          },
          ["toolName", "callId", "result"],
        ),
        block(
          "artifact",
          {
            artifactKind: {
              enum: [
                "canvas",
                "text-doc",
                "artifact",
                "other-provider-object",
              ],
            },
            sourceType: { type: "string", minLength: 1 },
            sourceId: nullableString,
            title: nullableString,
            rawPayload: jsonValue,
          },
          [
            "artifactKind",
            "sourceType",
            "sourceId",
            "title",
            "rawPayload",
          ],
        ),
        block(
          "deep-research",
          {
            title: nullableString,
            content: nullableString,
            sources: { type: "array", items: citation },
            rawPayload: { anyOf: [jsonValue, { type: "null" }] },
          },
          ["title", "content", "sources", "rawPayload"],
        ),
        block(
          "reasoning-summary",
          {
            exposure: { const: "provider-exposed-summary" },
            summary: { type: "string" },
            metadata: { anyOf: [jsonValue, { type: "null" }] },
          },
          ["exposure", "summary", "metadata"],
        ),
        block(
          "unknown",
          {
            sourceType: { type: "string", minLength: 1 },
            raw: jsonValue,
            diagnostic: { const: "UNKNOWN_PROVIDER_CONTENT" },
          },
          ["sourceType", "raw", "diagnostic"],
        ),
      ],
    },
    nonMessageObject: {
      type: "object",
      additionalProperties: false,
      required: [
        "kind",
        "objectKind",
        "sourceType",
        "sourceId",
        "title",
        "rawPayload",
        "diagnostic",
        "sourceExtras",
      ],
      properties: {
        kind: { const: "non-message-object" },
        objectKind: {
          enum: [
            "canvas",
            "text-doc",
            "artifact",
            "other-provider-object",
            "unknown",
          ],
        },
        sourceType: { type: "string", minLength: 1 },
        sourceId: nullableString,
        title: nullableString,
        rawPayload: jsonValue,
        diagnostic: {
          anyOf: [
            { const: "UNKNOWN_PROVIDER_OBJECT" },
            { type: "null" },
          ],
        },
        sourceExtras,
      },
    },
  },
} as const;
