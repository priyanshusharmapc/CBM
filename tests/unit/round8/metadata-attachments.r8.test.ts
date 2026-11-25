import { describe, expect, it } from "vitest";
import { normalizeProviderConversationRecord } from "../../../src/ingest/official-export.js";

/**
 * BUG-R8-09: Live ChatGPT (Free, 2026-10-14) puts uploaded files in
 * message.metadata.attachments as {id, name, mime_type, size, library_file_id}
 * without a content.parts asset_pointer. Generated/multimodal images still use
 * content.parts image_asset_pointer (sediment://…). The normalizer only walked
 * content.parts, so PDF/CSV uploads were dropped from assetReferences while
 * image pointers were kept. Counts and fake ids only — no titles/tokens.
 */
function liveShapedUploadChat(): Record<string, unknown> {
  const node = (
    id: string,
    parent: string | null,
    children: string[],
    message: Record<string, unknown> | null,
  ) => ({ id, parent, children, message });
  return {
    id: "fake-live-attach-conv",
    conversation_id: "fake-live-attach-conv",
    title: "Fake live attach chat",
    create_time: 1,
    update_time: 4,
    current_node: "a2",
    mapping: {
      root: node("root", null, ["u1"], null),
      u1: node("u1", "root", ["u2"], {
        id: "m-u1",
        author: { role: "user" },
        create_time: 1,
        content: {
          content_type: "text",
          parts: ["Fake: find the invoice number in the PDF."],
        },
        metadata: {
          attachments: [
            {
              id: "file_00000000aaaaaaaaaaaaaaaaaaaaaaaa",
              library_file_id: "libfile_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              mime_type: "application/pdf",
              name: "fake-invoice.pdf",
              size: 5337,
            },
          ],
        },
      }),
      u2: node("u2", "u1", ["u3"], {
        id: "m-u2",
        author: { role: "user" },
        create_time: 2,
        // Live image upload: both metadata.attachments AND multimodal pointer.
        content: {
          content_type: "multimodal_text",
          parts: [
            {
              content_type: "image_asset_pointer",
              asset_pointer:
                "sediment://file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
              size_bytes: 847,
              width: 200,
              height: 120,
            },
          ],
        },
        metadata: {
          attachments: [
            {
              id: "file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
              library_file_id: "libfile_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              mime_type: "image/png",
              name: "fake-diagram.png",
              size: 847,
              width: 200,
              height: 120,
            },
          ],
        },
      }),
      u3: node("u3", "u2", ["a1"], {
        id: "m-u3",
        author: { role: "user" },
        create_time: 3,
        content: {
          content_type: "text",
          parts: ["Fake: also use this CSV."],
        },
        metadata: {
          attachments: [
            {
              id: "file_00000000cccccccccccccccccccccccc",
              library_file_id: "libfile_cccccccccccccccccccccccccccccccc",
              mime_type: "text/csv",
              name: "fake-table.csv",
              size: 42,
            },
          ],
        },
      }),
      a1: node("a1", "u3", ["a2"], {
        id: "m-a1",
        author: { role: "assistant" },
        create_time: 3.5,
        content: {
          content_type: "text",
          parts: ["Fake reply before image."],
        },
      }),
      a2: node("a2", "a1", [], {
        id: "m-a2",
        author: { role: "assistant" },
        create_time: 4,
        content: {
          content_type: "multimodal_text",
          parts: [
            {
              content_type: "image_asset_pointer",
              asset_pointer:
                "sediment://file_00000000dddddddddddddddddddddddd",
              size_bytes: 1200,
              width: 256,
              height: 256,
            },
          ],
        },
        metadata: {
          image_gen_title: "Fake generated square",
        },
      }),
    },
  };
}

const NORMALIZE_INPUT = {
  sourcePath: "live",
  sourceRef: "r8d-attach",
  sourceFormat: "chatgpt-live-web",
  producerType: "chatgpt-live-web",
  producerId: "test",
  unresolvedAssetSource: "provider-id" as const,
  catalog: [],
};

describe("BUG-R8-09 metadata.attachments become assetReferences", () => {
  it("collects PDF and CSV from metadata.attachments and keeps image/generated pointers without duplicating the PNG", () => {
    const candidate = normalizeProviderConversationRecord(
      liveShapedUploadChat(),
      NORMALIZE_INPUT,
    );
    const providerIds = candidate.assetReferences
      .map((r) => r.providerId)
      .filter((id): id is string => id !== null)
      .sort();
    // Exact set: pdf + png + csv + generated image. PNG must appear once
    // (content pointer + metadata share the same file id).
    expect(providerIds).toEqual([
      "file_00000000aaaaaaaaaaaaaaaaaaaaaaaa",
      "file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
      "file_00000000cccccccccccccccccccccccc",
      "file_00000000dddddddddddddddddddddddd",
    ]);
    const byId = new Map(
      candidate.assetReferences
        .filter((r) => r.providerId !== null)
        .map((r) => [r.providerId!, r] as const),
    );
    expect(byId.get("file_00000000aaaaaaaaaaaaaaaaaaaaaaaa")).toMatchObject({
      displayName: "fake-invoice.pdf",
      mimeType: "application/pdf",
    });
    expect(byId.get("file_00000000cccccccccccccccccccccccc")).toMatchObject({
      displayName: "fake-table.csv",
      mimeType: "text/csv",
    });
    // Exactly one reference for the PNG file id (deduped).
    expect(
      candidate.assetReferences.filter(
        (r) => r.providerId === "file_00000000bbbbbbbbbbbbbbbbbbbbbbbb",
      ),
    ).toHaveLength(1);

    const fileAttachmentNames = candidate.normalized.messages
      .flatMap((m) => m.content)
      .filter((b) => b.kind === "file-attachment")
      .map((b) =>
        b.kind === "file-attachment" ? b.asset.originalName : null,
      )
      .sort();
    expect(fileAttachmentNames).toEqual([
      "fake-invoice.pdf",
      "fake-table.csv",
    ]);
  });
});

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

describe("BUG-R8-09 against sanitized live Raw Conversation shape (archive 83)", () => {
  it("downloads uploads and exposed images while preserving tool scratch metadata", () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const raw = JSON.parse(
      readFileSync(
        join(dir, "../../fixtures/round8/live-attach-metadata-raw.sanitized.json"),
        "utf8",
      ),
    );
    const candidate = normalizeProviderConversationRecord(raw, NORMALIZE_INPUT);
    const ids = [
      ...new Set(
        candidate.assetReferences
          .map((r) => r.providerId)
          .filter((id): id is string => id !== null),
      ),
    ].sort();
    expect(ids).toEqual([
      "file_000000001f3c81f99b48031039ae8bc1",
      "file_000000009cb081f99fadfc47889df261",
      "file_00000000abac820ea98d6f3294fb585c",
      "file_00000000f0a881f9aff7c5238a6538bb",
    ]);
    const scratchId = "file_00000000f270822fb2f2e05767c6db13";
    const execution = candidate.normalized.messages.find((message) =>
      message.sourceExtras?.providerExecutionAttachments !== undefined &&
      message.content.some((block) => block.kind === "execution-output"));
    expect(execution?.sourceExtras?.providerExecutionAttachments).toEqual([
      expect.objectContaining({ id: scratchId, mime_type: "image/png" }),
    ]);
    expect(JSON.stringify(candidate.rawSource)).toContain(scratchId);

    const imported = normalizeProviderConversationRecord(raw, {
      ...NORMALIZE_INPUT,
      sourceFormat: "official-export",
      unresolvedAssetSource: "leave-null",
    });
    expect(imported.assetReferences.some((reference) => reference.providerId === scratchId)).toBe(true);
  });
});
