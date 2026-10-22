// BUG-R9-04 (uploaded image name from metadata.attachments) and BUG-R9-05
// (account user id / owner email kept out of normalized copies).
import { describe, expect, it } from "vitest";
import {
  normalizeProviderConversationRecord,
  providerFileName,
  redactAccountIdentifiers,
} from "../../../src/ingest/official-export.js";

const USER = "user-ABCDEFGHIJKLMNOP1234";

function conversation(attachmentName: string): Record<string, unknown> {
  return {
    id: "c1",
    title: "t",
    create_time: 1,
    update_time: 2,
    current_node: "m1",
    owner: { user_id: USER, user_email: "owner@example.invalid", name: "Owner" },
    mapping: {
      root: { id: "root", message: null, parent: null, children: ["m1"] },
      m1: {
        id: "m1",
        parent: "root",
        children: [],
        message: {
          id: "m1",
          author: { role: "user" },
          create_time: 1,
          content: {
            content_type: "multimodal_text",
            parts: [
              { content_type: "image_asset_pointer", asset_pointer: "sediment://file_000000001111", size_bytes: 9 },
              "look",
            ],
          },
          metadata: {
            attachments: [
              { id: "file_000000001111", name: attachmentName, mime_type: "image/png" },
            ],
          },
        },
      },
    },
  };
}

function normalize(raw: Record<string, unknown>) {
  return normalizeProviderConversationRecord(raw, {
    sourcePath: "conversations.json",
    sourceRef: "r9",
    sourceFormat: "chatgpt-live",
    producerType: "fixture",
    producerId: "r9",
  });
}

describe("BUG-R9-04 uploaded image name", () => {
  it("takes the name and MIME type from metadata.attachments by file id", () => {
    const candidate = normalize(conversation("fake-diagram.png"));
    const image = candidate.normalized.messages[0]!.content[0]!;
    expect(image.kind).toBe("image");
    expect(image.kind === "image" ? [image.asset.originalName, image.asset.mimeType] : null)
      .toEqual(["fake-diagram.png", "image/png"]);
    expect(candidate.assetReferences.map((reference) => reference.displayName)).toEqual(["fake-diagram.png"]);
  });
});

describe("BUG-R9-05 account identifiers", () => {
  it("keeps only the basename of an upload path and redacts the account id", () => {
    const candidate = normalize(conversation(`${USER}/793bee849d1349bf822fd4ed0b2499d0/tmp/invoice.png`));
    const json = JSON.stringify(candidate.normalized);
    expect(json).not.toContain(USER);
    expect(json).not.toContain("owner@example.invalid");
    const image = candidate.normalized.messages[0]!.content[0]!;
    expect(image.kind === "image" ? image.asset.originalName : null).toBe("invoice.png");
    expect(candidate.assetReferences[0]!.displayName).toBe("invoice.png");
    const owner = (candidate.normalized.sourceExtras as { topLevelExtras: { owner: unknown } }).topLevelExtras.owner;
    expect(owner).toEqual({ user_id: "[redacted]", user_email: "[redacted]", name: "Owner" });
    // The raw source stays verbatim (it is the evidence of record).
    expect(candidate.rawJson).toContain(USER);
  });

  it("helpers have exact outputs", () => {
    expect(providerFileName(`${USER}/x/tmp/a b.png`)).toBe("a b.png");
    expect(providerFileName("C:\\\\tmp\\\\c.txt")).toBe("c.txt");
    expect(providerFileName("plain.txt")).toBe("plain.txt");
    expect(providerFileName("dir/")).toBe("dir");
    expect(providerFileName(null)).toBeNull();
    expect(providerFileName(`/tmp/${USER}_export.png`)).toBe("user-[redacted]_export.png");
    expect(redactAccountIdentifiers({ a: `see ${USER}`, user_id: "x", list: [{ email: "e" }] }))
      .toEqual({ a: "see user-[redacted]", user_id: "[redacted]", list: [{ email: "[redacted]" }] });
  });
});
