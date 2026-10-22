import { describe, expect, it } from "vitest";

import {
  hasFileExtension,
  resolveAttachmentMediaNaming,
  sniffMediaType,
} from "../../../src/archive/media-type-sniff.js";

const b = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);
const PNG = b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13);
const JPEG = b(0xff, 0xd8, 0xff, 0xe0, 0, 16);
const WEBP = ascii("RIFF\u0010\u0000\u0000\u0000WEBPVP8 ");

describe("BUG-R8-15 media type sniffing (exact outputs)", () => {
  it("recognises exactly the closed signature set", () => {
    expect([
      sniffMediaType(PNG),
      sniffMediaType(JPEG),
      sniffMediaType(ascii("GIF87a....")),
      sniffMediaType(ascii("GIF89a....")),
      sniffMediaType(WEBP),
      sniffMediaType(ascii("%PDF-1.7\n")),
    ]).toEqual([
      { mimeType: "image/png", extension: ".png" },
      { mimeType: "image/jpeg", extension: ".jpg" },
      { mimeType: "image/gif", extension: ".gif" },
      { mimeType: "image/gif", extension: ".gif" },
      { mimeType: "image/webp", extension: ".webp" },
      { mimeType: "application/pdf", extension: ".pdf" },
    ]);
  });

  it("rejects truncated, near-miss and unknown signatures", () => {
    expect([
      sniffMediaType(new Uint8Array()),
      sniffMediaType(PNG.subarray(0, 7)),
      sniffMediaType(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0b)),
      sniffMediaType(b(0xff, 0xd8)),
      sniffMediaType(ascii("GIF88a")),
      sniffMediaType(ascii("RIFF\u0000\u0000\u0000\u0000WAVE")),
      sniffMediaType(ascii("RIFF\u0000\u0000\u0000\u0000WEB")),
      sniffMediaType(ascii("%PDF")),
      sniffMediaType(b(0x50, 0x4b, 0x03, 0x04)),
      sniffMediaType(ascii("BM text that is not a bitmap.")),
      sniffMediaType(ascii("id,color\n")),
    ]).toEqual([null, null, null, null, null, null, null, null, null, null, null]);
  });

  it("hasFileExtension boundaries", () => {
    expect(
      ["a.png", "file_0000abc", "a.", ".png", "a.abcdefghij", "a.abcdefghijk", "a.p-g", "dir.d/name"].map(hasFileExtension),
    ).toEqual([true, false, false, true, true, false, false, false]);
  });

  it("nameless generated image: sniffed extension and MIME", () => {
    expect([
      resolveAttachmentMediaNaming({ originalFilename: "file_000000aa", declaredMimeType: null, bytes: PNG }),
      resolveAttachmentMediaNaming({ originalFilename: "file_000000bb", declaredMimeType: "application/octet-stream", bytes: JPEG }),
      resolveAttachmentMediaNaming({ originalFilename: "file_000000cc", declaredMimeType: " Application/Octet-Stream ", bytes: WEBP }),
      resolveAttachmentMediaNaming({ originalFilename: "file_000000dd", declaredMimeType: "binary/octet-stream", bytes: ascii("GIF89a") }),
      resolveAttachmentMediaNaming({ originalFilename: "file_000000ee", declaredMimeType: "application/unknown", bytes: ascii("%PDF-1.4") }),
      resolveAttachmentMediaNaming({ originalFilename: "file_000000ff", declaredMimeType: "", bytes: PNG }),
    ]).toEqual([
      { originalFilename: "file_000000aa.png", mimeType: "image/png" },
      { originalFilename: "file_000000bb.jpg", mimeType: "image/jpeg" },
      { originalFilename: "file_000000cc.webp", mimeType: "image/webp" },
      { originalFilename: "file_000000dd.gif", mimeType: "image/gif" },
      { originalFilename: "file_000000ee.pdf", mimeType: "application/pdf" },
      { originalFilename: "file_000000ff.png", mimeType: "image/png" },
    ]);
  });

  it("declared names and MIME types are never overridden", () => {
    expect([
      // uploaded file keeps its name and declared MIME even if bytes differ
      resolveAttachmentMediaNaming({ originalFilename: "invoice.png", declaredMimeType: "image/png", bytes: JPEG }),
      // existing extension is kept; only the generic MIME is upgraded
      resolveAttachmentMediaNaming({ originalFilename: "scan.bin", declaredMimeType: null, bytes: PNG }),
      // declared specific MIME supplies the extension and is kept verbatim
      resolveAttachmentMediaNaming({ originalFilename: "file_01", declaredMimeType: "Image/JPEG", bytes: PNG }),
      // declared specific MIME without a mapping: sniffed extension, declared MIME
      resolveAttachmentMediaNaming({ originalFilename: "file_02", declaredMimeType: "image/x-custom", bytes: PNG }),
      // declared specific MIME, no mapping, unknown bytes: unchanged name
      resolveAttachmentMediaNaming({ originalFilename: "file_03", declaredMimeType: "text/csv", bytes: ascii("a,b\n") }),
      // nothing known: octet-stream and unchanged name
      resolveAttachmentMediaNaming({ originalFilename: "file_04", declaredMimeType: null, bytes: ascii("plain") }),
    ]).toEqual([
      { originalFilename: "invoice.png", mimeType: "image/png" },
      { originalFilename: "scan.bin", mimeType: "image/png" },
      { originalFilename: "file_01.jpg", mimeType: "Image/JPEG" },
      { originalFilename: "file_02.png", mimeType: "image/x-custom" },
      { originalFilename: "file_03", mimeType: "text/csv" },
      { originalFilename: "file_04", mimeType: "application/octet-stream" },
    ]);
  });
});
