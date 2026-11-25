import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  TextReader,
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
  type Entry,
  type FileEntry,
} from "@zip.js/zip.js";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderStructuralDocx } from "../../src/render/structural-docx.js";
import {
  DOCX_VERIFIER_PACKAGES,
  verifyDocxPackage,
  type DocxPackageDocument,
  type DocxPackageProfile,
  type DocxPackageResult,
} from "../../src/verify/docx-package-verifier.js";

const SHA = "ab".repeat(32);

function conversation() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-docx",
    sourceExtras: {
      branchTree: {
        currentNodeId: "node-b",
        activePathNodeIds: ["node-a", "node-b"],
      },
    },
    messages: [
      {
        messageId: "m-user",
        sourceRole: "user",
        sourceExtras: { sourceNodeId: "node-a" },
        content: [
          {
            type: "text",
            text: "Price $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# Section heading\n- alpha item\n1. first item",
          },
        ],
      },
      {
        messageId: "m-offpath",
        sourceRole: "user",
        sourceExtras: { sourceNodeId: "node-z" },
        content: [{ type: "text", text: "OFFPATH-UNIQUE-TOKEN" }],
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        sourceExtras: { sourceNodeId: "node-b" },
        content: [
          {
            type: "text",
            text: "Assistant prose 🚀 𐀀 unique-assistant-prose survives exactly.\n\nPrice $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# Section heading\n- alpha item\n1. first item",  // R9: Markdown structure is assistant content
          },
          {
            type: "code",
            language: "python",
            code: "print('hi')\n````\nstill code",
          },
          {
            type: "citation-reference",
            reference: {
              title: "Spec part",
              url: "https://example.com/spec",
              sourceId: "src-1",
            },
          },
          {
            type: "citation-reference",
            reference: {
              title: "No destination",
              diagnostic: "missing-url",
            },
          },
          {
            type: "image",
            altText: "diagram",
            asset: {
              sourceId: "image-1",
              originalName: "diagram.png",
              mimeType: "image/png",
              sourceCategory: "image",
            },
          },
          {
            type: "file-attachment",
            asset: {
              sourceId: "file-1",
              originalName: "notes.txt",
              mimeType: "text/plain",
              byteSize: 4,
              sha256: SHA,
              sourceCategory: "file",
            },
          },
          {
            type: "tool-call",
            toolName: "web.run",
            callId: "call-1",
            arguments: { q: "alpha" },
          },
          {
            type: "unknown",
            sourceType: "future-widget",
            raw: { kept: true },
          },
        ],
      },
    ],
    nonMessageObjects: [
      {
        objectKind: "canvas",
        sourceType: "canvas",
        sourceId: "canvas-1",
        title: "Board",
        rawPayload: { body: "keep" },
      },
    ],
  });
}

async function documents(
  mutate?: (bytes: Uint8Array, profile: DocxPackageProfile) => Promise<Uint8Array>,
): Promise<DocxPackageDocument[]> {
  const source = conversation();
  const rendered = await Promise.all(
    (["standard", "full-fidelity"] as const).map(async (profile) => {
      const bytes = await renderStructuralDocx({
        conversation: source,
        profile,
        title: "DOCX fixture",
      });
      return {
        profile,
        bytes: mutate === undefined ? bytes : await mutate(bytes, profile),
      };
    }),
  );
  return rendered;
}

function isFileEntry(entry: Entry): entry is FileEntry {
  return entry.directory === false;
}

async function rewriteZip(
  docx: Uint8Array,
  change: (name: string, text: string | null, bytes: Uint8Array) =>
    | { readonly omit: true; readonly text?: undefined }
    | { readonly omit?: false; readonly text: string }
    | null,
): Promise<Uint8Array> {
  const reader = new ZipReader(new Uint8ArrayReader(docx));
  const entries = await reader.getEntries();
  const writer = new ZipWriter(new Uint8ArrayWriter());
  for (const entry of entries) {
    if (!isFileEntry(entry)) {
      continue;
    }
    const data = await entry.getData(new Uint8ArrayWriter());
    const text = entry.filename.endsWith(".xml") || entry.filename.endsWith(".rels")
      ? new TextDecoder().decode(data)
      : null;
    const next = change(entry.filename, text, data);
    if (next !== null && next.omit === true) {
      continue;
    }
    if (next !== null && next.text !== undefined) {
      await writer.add(entry.filename, new TextReader(next.text), { dataDescriptor: false });
      continue;
    }
    await writer.add(entry.filename, new Uint8ArrayReader(data), { dataDescriptor: false });
  }
  await reader.close();
  return writer.close();
}

async function appendZipAliasEntry(
  docx: Uint8Array,
  sourceName: string,
  aliasName: string,
): Promise<Uint8Array> {
  const reader = new ZipReader(new Uint8ArrayReader(docx));
  const entries = await reader.getEntries();
  const writer = new ZipWriter(new Uint8ArrayWriter());
  let aliasBytes: Uint8Array | null = null;
  for (const entry of entries) {
    if (!isFileEntry(entry)) {
      continue;
    }
    const data = await entry.getData(new Uint8ArrayWriter());
    if (entry.filename === sourceName) {
      aliasBytes = data;
    }
    await writer.add(
      entry.filename,
      new Uint8ArrayReader(data),
      { dataDescriptor: false },
    );
  }
  await reader.close();
  if (aliasBytes === null) {
    throw new Error("alias fixture source entry was not found");
  }
  await writer.add(
    aliasName,
    new Uint8ArrayReader(aliasBytes),
    { dataDescriptor: false },
  );
  return writer.close();
}

function failed(id: string, result: DocxPackageResult): boolean {
  return result.checks.some((item) => item.id === id && item.disposition === "fail");
}

describe("T040 independent DOCX package verifier", () => {
  it("does not import the DOCX producer or the core text scan", () => {
    const source = readFileSync(
      new URL("../../src/verify/docx-package-verifier.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/from\s+["'][^"']*render\//);
    expect(source).not.toMatch(/from\s+["']docx["']/);
    expect(source).not.toContain("renderStructuralDocx");
    expect(source).not.toContain("docxVisibleText");
    expect(source).not.toContain("core-source-output-verifier");
    expect(DOCX_VERIFIER_PACKAGES.map((item) => item.name)).toEqual([
      "@zip.js/zip.js",
      "mammoth",
      "docx-preview",
      "@xmldom/xmldom",
    ]);
  });

  it("accepts producer bytes only after independent package, mammoth, and preview checks", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents(),
    });
    expect(result.verifier).toBe("T040");
    expect(result.independentOfProducer).toBe(true);
    expect(result.producerSuccessIsVerifierSuccess).toBe(false);
    expect(result.usesCoreVisibleTextScan).toBe(false);
    expect(result.semanticParser).toBe("mammoth");
    expect(result.reader).toBe("docx-preview");
    expect(result.hostReaders).toEqual({
      microsoftWordCompatible: "docx-preview",
      libreOffice: "not-executed",
      googleDocs: "not-executed",
    });
    expect(result.completionAuthority).toBe(false);
    expect(result.disposition, result.checks.filter((item) => item.disposition !== "pass").map((item) => `${item.id}: ${item.detail}`).join(" | ")).toBe("pass");
    expect(result.failCount).toBe(0);
    expect(result.cleanFidelityAllowed).toBe(true);
    if (result.disposition !== "pass") {
      console.log(result.checks.filter((item) => item.disposition !== "pass"));
    }
  });

  it("fails when ordinary assistant prose is corrupted, including supplementary Unicode", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents(async (bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return {
            text: text.replaceAll(
              "Assistant prose 🚀 𐀀 unique-assistant-prose survives exactly.",
              "Assistant prose � � unique-assistant-prose was corrupted.",
            ),
          };
        }),
      ),
    });

    expect(failed("text:standard", result)).toBe(true);
    expect(failed("text:full-fidelity", result)).toBe(true);
    expect(failed("reader-content:standard", result)).toBe(true);
    expect(failed("reader-content:full-fidelity", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails a corrupt package even if some bytes remain", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents(async (bytes) => bytes.subarray(0, 32)),
    });
    expect(result.disposition).toBe("fail");
    expect(failed("package:standard", result)).toBe(true);
    expect(failed("package:full-fidelity", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails duplicate or normalized-alias OPC part names before semantic readback", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        appendZipAliasEntry(
          bytes,
          "word/document.xml",
          "word\\document.xml",
        ),
      ),
    });

    expect(failed("package:standard", result)).toBe(true);
    expect(failed("package:full-fidelity", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails oversized decompressed XML before semantic readback", async () => {
    const oversizedStyles =
      "<w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">" +
      "x".repeat(17 * 1024 * 1024) +
      "</w:styles>";
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name) =>
          name === "word/styles.xml"
            ? { text: oversizedStyles }
            : null,
        ),
      ),
    });

    expect(failed("package:standard", result)).toBe(true);
    expect(failed("package:full-fidelity", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails relationship targets that traverse above the package root", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "_rels/.rels" || text === null) {
            return null;
          }
          return {
            text: text.replace(
              'Target="word/document.xml"',
              'Target="../word/document.xml"',
            ),
          };
        }),
      ),
    });

    expect(failed("relationships:standard", result)).toBe(true);
    expect(failed("relationships:full-fidelity", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails a missing document part and a broken relationship target", async () => {
    const missingPart = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name) =>
          name === "word/document.xml" ? { omit: true } : null,
        ),
      ),
    });
    expect(failed("package:standard", missingPart)).toBe(true);

    const brokenRel = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/_rels/document.xml.rels" || text === null) {
            return null;
          }
          return {
            text: text.replace(
              /Target="[^"]+"/,
              'Target="missing-part.xml"',
            ),
          };
        }),
      ),
    });
    expect(failed("relationships:standard", brokenRel)).toBe(true);
    expect(brokenRel.cleanFidelityAllowed).toBe(false);
  });

  it("fails altChunk, a dropped table cell, and dropped code", async () => {
    const altChunk = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return {
            text: text.replace(
              "</w:body>",
              '<w:altChunk r:id="alt1"/></w:body>',
            ),
          };
        }),
      ),
    });
    expect(failed("portability:standard", altChunk)).toBe(true);

    const droppedTable = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return { text: text.replaceAll("Col A", "GONE") };
        }),
      ),
    });
    expect(failed("tables:standard", droppedTable)).toBe(true);
    expect(droppedTable.producerSuccessIsVerifierSuccess).toBe(false);

    const droppedCode = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return { text: text.replaceAll("still code", "removed") };
        }),
      ),
    });
    expect(failed("code:standard", droppedCode)).toBe(true);
  });

  it("accepts multiline execution output when DOCX readers normalize line breaks", async () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-multiline-exec",
      messages: [
        {
          messageId: "m1",
          sourceRole: "assistant",
          content: [
            {
              type: "execution-output",
              stream: "stdout",
              exitCode: 0,
              output:
                "execution line one\n" +
                "result=result=result=result=",
            },
          ],
        },
      ],
    });

    const documents = await Promise.all(
      (["standard", "full-fidelity"] as const).map(
        async (profile) => ({
          profile,
          bytes: await renderStructuralDocx({
            conversation: source,
            profile,
            title: "Multiline execution",
          }),
        }),
      ),
    );
    const result = await verifyDocxPackage({
      conversation: source,
      title: "Multiline execution",
      documents,
    });

    expect(result.disposition).toBe("pass");
    expect(result.cleanFidelityAllowed).toBe(true);
    expect(
      failed("auxiliary:full-fidelity", result),
    ).toBe(false);
  });

  it("accepts a faithful standalone markdown image fallback and still rejects missing ordinary text", async () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-image-fallback",
      messages: [
        {
          messageId: "m-image",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "Look ![diagram alt](https://example.com/a.png) here.",
            },
          ],
        },
      ],
    });
    const rendered = await Promise.all(
      (["standard", "full-fidelity"] as const).map(async (profile) => ({
        profile,
        bytes: await renderStructuralDocx({
          conversation: source,
          profile,
          title: "Image fallback",
        }),
      })),
    );
    const result = await verifyDocxPackage({
      conversation: source,
      title: "Image fallback",
      documents: rendered,
    });
    expect(
      result.disposition,
      result.checks
        .filter((item) => item.disposition !== "pass")
        .map((item) => `${item.id}: ${item.detail}`)
        .join(" | "),
    ).toBe("pass");
    expect(result.cleanFidelityAllowed).toBe(true);
    expect(failed("text:standard", result)).toBe(false);
    expect(failed("text:full-fidelity", result)).toBe(false);
    expect(failed("reader-content:standard", result)).toBe(false);
    expect(failed("reader-content:full-fidelity", result)).toBe(false);

    const missingOrdinary = await verifyDocxPackage({
      conversation: source,
      title: "Image fallback",
      documents: await Promise.all(
        rendered.map(async (document) => ({
          profile: document.profile,
          bytes: await rewriteZip(document.bytes, (name, text) => {
            if (name !== "word/document.xml" || text === null) {
              return null;
            }
            return { text: text.replaceAll("here.", "gone.") };
          }),
        })),
      ),
    });
    expect(failed("text:standard", missingOrdinary)).toBe(true);
    expect(failed("reader-content:standard", missingOrdinary)).toBe(true);
    expect(missingOrdinary.cleanFidelityAllowed).toBe(false);

    const missingImage = await verifyDocxPackage({
      conversation: source,
      title: "Image fallback",
      documents: await Promise.all(
        rendered.map(async (document) => ({
          profile: document.profile,
          bytes: await rewriteZip(document.bytes, (name, text) => {
            if (name !== "word/document.xml" || text === null) {
              return null;
            }
            return {
              text: text
                .replaceAll("[Image: diagram alt]", "")
                .replaceAll("https://example.com/a.png", ""),
            };
          }),
        })),
      ),
    });
    expect(failed("text:standard", missingImage)).toBe(true);
    expect(failed("reader-content:standard", missingImage)).toBe(true);
    expect(missingImage.cleanFidelityAllowed).toBe(false);
  });

  it("fails a replaced citation, a removed image fallback, and auxiliary leakage", async () => {
    const replacedLink = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (!name.endsWith(".rels") || text === null) {
            return null;
          }
          return {
            text: text.replaceAll("https://example.com/spec", "https://example.invalid/forged"),
          };
        }),
      ),
    });
    expect(failed("links:standard", replacedLink)).toBe(true);

    const droppedFallback = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return {
            text: text.replaceAll(
              "Image bytes are not embedded. The normalized model stores an attachment reference, not image bytes.",
              "embedded",
            ),
          };
        }),
      ),
    });
    expect(failed("assets:standard", droppedFallback)).toBe(true);

    const leaked = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes, profile) =>
        rewriteZip(bytes, (name, text) => {
          if (profile !== "standard" || name !== "word/document.xml" || text === null) {
            return null;
          }
          return { text: text.replace("</w:body>", "<w:p><w:r><w:t>web.run</w:t></w:r></w:p></w:body>") };
        }),
      ),
    });
    expect(failed("auxiliary:standard", leaked)).toBe(true);

    const droppedFull = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes, profile) =>
        rewriteZip(bytes, (name, text) => {
          if (profile !== "full-fidelity" || name !== "word/document.xml" || text === null) {
            return null;
          }
          return { text: text.replaceAll("web.run", "hidden-tool") };
        }),
      ),
    });
    expect(failed("auxiliary:full-fidelity", droppedFull)).toBe(true);
  });

  it("fails when an off-path message id is inserted", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return {
            text: text.replace("</w:body>", "<w:p><w:r><w:t>m-offpath</w:t></w:r></w:p></w:body>"),
          };
        }),
      ),
    });
    expect(failed("coverage:standard", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });
});

describe("R8 table row-count check (mutation gap)", () => {
  it("fails when the last table row is dropped from the DOCX", async () => {
    let removed = false;
    const droppedRow = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) return null;
          const start = text.lastIndexOf("<w:tr>") >= 0 ? text.lastIndexOf("<w:tr>") : text.lastIndexOf("<w:tr ");
          const end = text.indexOf("</w:tr>", start);
          if (start < 0 || end < 0) return null;
          removed = true;
          return { text: text.slice(0, start) + text.slice(end + "</w:tr>".length) };
        }),
      ),
    });
    expect(removed).toBe(true);
    expect(failed("tables:standard", droppedRow)).toBe(true);
    expect(droppedRow.producerSuccessIsVerifierSuccess).toBe(false);
  });
});
