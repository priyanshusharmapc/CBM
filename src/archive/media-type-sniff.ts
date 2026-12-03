/**
 * BUG-R8-15: ChatGPT-generated images and tool outputs arrive as nameless
 * asset pointers (no file name, no MIME). The stored leaf then had no
 * extension (the provider id, with no original name) and the index recorded
 * application/octet-stream although the bytes are PNG/JPEG/etc.
 * Spec 05 section 43.8 stores that nameless output as
 * "Generated image N.<ext>" or "Generated file N.<ext>". The extension
 * still comes from the sniff below.
 *
 * This module sniffs a small, closed set of magic numbers and resolves the
 * stored name + MIME. Only unambiguous signatures are sniffed (PNG, JPEG,
 * GIF, WebP, PDF); ZIP-based and weak signatures are left alone. A declared, specific MIME always wins over sniffing;
 * an existing extension is never replaced.
 */

export interface SniffedMediaType {
  readonly mimeType: string;
  readonly extension: string;
}

const GENERIC_MIME_TYPES: ReadonlySet<string> = new Set([
  "",
  "application/octet-stream",
  "binary/octet-stream",
  "application/unknown",
]);

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = Object.freeze({
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
});

function startsWith(
  bytes: Uint8Array,
  signature: readonly number[],
  offset = 0,
): boolean {
  if (bytes.byteLength < offset + signature.length) {
    return false;
  }
  for (let index = 0; index < signature.length; index += 1) {
    if (bytes[offset + index] !== signature[index]) {
      return false;
    }
  }
  return true;
}

const ASCII = (text: string): number[] =>
  Array.from(text, (character) => character.charCodeAt(0));

export function sniffMediaType(
  bytes: Uint8Array,
): SniffedMediaType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { mimeType: "image/png", extension: ".png" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { mimeType: "image/jpeg", extension: ".jpg" };
  }
  if (startsWith(bytes, ASCII("GIF87a")) || startsWith(bytes, ASCII("GIF89a"))) {
    return { mimeType: "image/gif", extension: ".gif" };
  }
  if (startsWith(bytes, ASCII("RIFF")) && startsWith(bytes, ASCII("WEBP"), 8)) {
    return { mimeType: "image/webp", extension: ".webp" };
  }
  if (startsWith(bytes, ASCII("%PDF-"))) {
    return { mimeType: "application/pdf", extension: ".pdf" };
  }
  return null;
}

export function hasFileExtension(name: string): boolean {
  return /\.[A-Za-z0-9]{1,10}$/.test(name);
}

function isGenericMimeType(value: string | null): boolean {
  return value === null || GENERIC_MIME_TYPES.has(value.trim().toLowerCase());
}

export function resolveAttachmentMediaNaming(input: {
  readonly originalFilename: string;
  readonly declaredMimeType: string | null;
  readonly bytes: Uint8Array;
}): { readonly originalFilename: string; readonly mimeType: string } {
  const declaredGeneric = isGenericMimeType(input.declaredMimeType);
  const sniffed = sniffMediaType(input.bytes);
  const mimeType = !declaredGeneric
    ? input.declaredMimeType!
    : sniffed?.mimeType ?? "application/octet-stream";
  if (hasFileExtension(input.originalFilename)) {
    return { originalFilename: input.originalFilename, mimeType };
  }
  const extension = !declaredGeneric
    ? EXTENSION_BY_MIME[mimeType.trim().toLowerCase()] ??
      sniffed?.extension ??
      ""
    : sniffed?.extension ?? "";
  return {
    originalFilename: input.originalFilename + extension,
    mimeType,
  };
}
