import { citationReplies } from "../fixtures/inline-citations.js";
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
            text: "Assistant prose 🚀 𐀀 unique-assistant-prose survives exactly.\n\nPrice $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# Section heading\n- alpha item\n1. first item\n\n```python\nprint('hi')\nstill code\n```",  // R9: Markdown structure is assistant content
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

/**
 * Output Set v2 (spec 05 43.1): Conversation.docx is the only DOCX. The
 * Full Fidelity DOCX is retired, so the fixture renders and mutates one
 * "standard" document.
 */
async function documents(
  mutate?: (bytes: Uint8Array, profile: DocxPackageProfile) => Promise<Uint8Array>,
  source: ReturnType<typeof conversation> = conversation(),
  title = "DOCX fixture",
  presentation?: Parameters<typeof renderStructuralDocx>[0]["presentation"],
): Promise<DocxPackageDocument[]> {
  const bytes = await renderStructuralDocx({
    conversation: source,
    title,
    ...(presentation === undefined ? {} : { presentation }),
  });
  const mutated = mutate === undefined ? bytes : await mutate(bytes, "standard");
  if (mutate !== undefined && Buffer.from(mutated).equals(Buffer.from(bytes))) {
    throw new Error("mutation left the package bytes unchanged (no-op fixture)");
  }
  return [{ profile: "standard", bytes: mutated }];
}

/**
 * Replaces `needle` with `replacement` in a paragraph's visible text even when
 * Word runs split it (emoji, code colouring and hyperlinks each get their own
 * run). Throws when nothing changes so a mutation can never be a silent no-op.
 */
function replaceAcrossRuns(xml: string, needle: string, replacement: string): string {
  let changed = false;
  const result = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gu, (paragraph) => {
    const runs = [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/gu)];
    const joined = runs.map((run) => run[1] ?? "").join("");
    const at = joined.indexOf(needle);
    if (at < 0) {
      return paragraph;
    }
    changed = true;
    const end = at + needle.length;
    let offset = 0;
    let first = true;
    const pieces: { index: number; length: number; text: string }[] = [];
    for (const run of runs) {
      const text = run[1] ?? "";
      const from = offset;
      const to = offset + text.length;
      offset = to;
      if (to <= at || from >= end) {
        continue;
      }
      const inner =
        text.slice(0, Math.max(0, at - from)) + (first ? replacement : "") + text.slice(Math.max(0, end - from));
      first = false;
      const tag = run[0].slice(0, run[0].indexOf(">") + 1);
      pieces.push({ index: run.index ?? 0, length: run[0].length, text: `${tag}${inner}</w:t>` });
    }
    let next = paragraph;
    for (const piece of pieces.reverse()) {
      next = next.slice(0, piece.index) + piece.text + next.slice(piece.index + piece.length);
    }
    return next;
  });
  if (!changed || result === xml) {
    throw new Error(`mutation is a no-op: "${needle}" not found in any paragraph`);
  }
  return result;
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
          // The reading copy puts the emoji in its own Word run, so the old
          // literal search matched nothing. replaceAcrossRuns really changes it.
          return {
            text: replaceAcrossRuns(
              text,
              "Assistant prose 🚀 𐀀 unique-assistant-prose survives exactly.",
              "Assistant prose � � unique-assistant-prose was corrupted.",
            ),
          };
        }),
      ),
    });

    expect(failed("text:standard", result)).toBe(true);
    expect(failed("reader-content:standard", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("ignores a legacy Full Fidelity DOCX: it is retired, tolerated and never verified (spec 05 43.1)", async () => {
    const clean = await documents();
    const withLegacy = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: [...clean, { profile: "full-fidelity", bytes: new Uint8Array([1, 2, 3]) }],
    });
    expect(withLegacy.disposition).toBe("pass");
    expect(withLegacy.checks.some((item) => item.id.endsWith(":full-fidelity"))).toBe(false);
    const missingStandard = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: [{ profile: "full-fidelity", bytes: clean[0]!.bytes }],
    });
    expect(failed("document:standard", missingStandard)).toBe(true);
    expect(missingStandard.cleanFidelityAllowed).toBe(false);
  });

  it("fails a corrupt package even if some bytes remain", async () => {
    const result = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents(async (bytes) => bytes.subarray(0, 32)),
    });
    expect(result.disposition).toBe("fail");
    expect(failed("package:standard", result)).toBe(true);
    expect(result.checks.find((item) => item.id === "package:standard")?.detail).toContain(
      "DOCX bytes are not a readable OPC/ZIP package",
    );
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
    const packageCheck = result.checks.find((item) => item.id === "package:standard");
    expect(packageCheck?.detail).toContain("word/styles.xml exceeded verifier byte limit");
    expect(packageCheck?.detail).not.toContain("not a readable OPC/ZIP package");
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
          // The fenced block now lives in the reply text (a bare "code" block
          // is N1 code-interpreter input and is not in the reading copy).
          return { text: replaceAcrossRuns(text, "still code", "removed") };
        }),
      ),
    });
    expect(failed("code:standard", droppedCode)).toBe(true);
  });

  it("accepts multiline prompt and reply text when DOCX readers normalize line breaks", async () => {
    // Spec 05 43.5 (N1): execution output is hidden-by-default activity, so
    // the reading copy never shows it. What readers normalize is the line
    // structure of visible text, so that is what this fixture exercises.
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-multiline",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [{ type: "text", text: "prompt line one\nresult=result=result=result=" }],
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [{ type: "text", text: "reply line one  \nreply line two" }],
        },
      ],
    });
    const result = await verifyDocxPackage({
      conversation: source,
      title: "Multiline text",
      documents: await documents(undefined, source, "Multiline text"),
    });
    expect(
      result.disposition,
      result.checks.filter((item) => item.disposition !== "pass").map((item) => `${item.id}: ${item.detail}`).join(" | "),
    ).toBe("pass");
    expect(result.cleanFidelityAllowed).toBe(true);
    expect(failed("auxiliary:standard", result)).toBe(false);
  });

  it("keeps execution output out of the reading copy and rejects it when it leaks in (N1)", async () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-exec-noise",
      messages: [
        { messageId: "m-user", sourceRole: "user", content: [{ type: "text", text: "run it" }] },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "Here is the answer." },
            {
              type: "execution-output",
              stream: "stdout",
              exitCode: 0,
              output: "execution line one\nresult=result=result=result=",
            },
          ],
        },
      ],
    });
    const clean = await verifyDocxPackage({
      conversation: source,
      title: "Execution noise",
      documents: await documents(undefined, source, "Execution noise"),
    });
    expect(
      clean.disposition,
      clean.checks.filter((item) => item.disposition !== "pass").map((item) => `${item.id}: ${item.detail}`).join(" | "),
    ).toBe("pass");
    const leaked = await verifyDocxPackage({
      conversation: source,
      title: "Execution noise",
      documents: await documents(
        (bytes) =>
          rewriteZip(bytes, (name, text) =>
            name === "word/document.xml" && text !== null
              ? {
                  text: text.replace(
                    "</w:body>",
                    "<w:p><w:r><w:t>execution line one</w:t></w:r></w:p></w:body>",
                  ),
                }
              : null,
          ),
        source,
        "Execution noise",
      ),
    });
    expect(failed("auxiliary:standard", leaked)).toBe(true);
    expect(leaked.cleanFidelityAllowed).toBe(false);
  });

  it("accepts a faithful standalone markdown image fallback and still rejects missing ordinary text", async () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-image-fallback",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [{ type: "text", text: "Show me a diagram." }],
        },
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
    const rendered = await documents(undefined, source, "Image fallback");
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
    expect(failed("reader-content:standard", result)).toBe(false);

    const missingOrdinary = await verifyDocxPackage({
      conversation: source,
      title: "Image fallback",
      documents: await documents(
        (bytes) =>
          rewriteZip(bytes, (name, text) =>
            name === "word/document.xml" && text !== null
              ? { text: replaceAcrossRuns(text, "here.", "gone.") }
              : null,
          ),
        source,
        "Image fallback",
      ),
    });
    expect(failed("text:standard", missingOrdinary)).toBe(true);
    expect(failed("reader-content:standard", missingOrdinary)).toBe(true);
    expect(missingOrdinary.cleanFidelityAllowed).toBe(false);

    const missingImage = await verifyDocxPackage({
      conversation: source,
      title: "Image fallback",
      documents: await documents(
        (bytes) =>
          rewriteZip(bytes, (name, text) =>
            name === "word/document.xml" && text !== null
              ? {
                  text: replaceAcrossRuns(
                    replaceAcrossRuns(text, "[Image: diagram alt]", ""),
                    "https://example.com/a.png",
                    "",
                  ),
                }
              : null,
          ),
        source,
        "Image fallback",
      ),
    });
    expect(failed("text:standard", missingImage)).toBe(true);
    expect(failed("reader-content:standard", missingImage)).toBe(true);
    expect(missingImage.cleanFidelityAllowed).toBe(false);
  });

  describe("images without a name (generated images) are matched one-to-one", () => {
    // A real 2x2 PNG: the renderer can embed it as a picture.
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACAQAAAABazTCJAAAADElEQVR4nGM4wMQAAAJIAMOA19R5AAAAAElFTkSuQmCC",
      "base64",
    );
    const nameless = (sourceId: string) => ({
      type: "image" as const,
      altText: "generated",
      asset: { sourceId, mimeType: "image/png", sourceCategory: "image" as const },
    });
    const source = (ids: readonly string[]) =>
      normalizeProviderExposedConversation({
        conversationId: "conv-docx-nameless-images",
        messages: [
          { messageId: "m-user", sourceRole: "user", content: [{ type: "text", text: "Draw two pictures." }] },
          { messageId: "m-assistant", sourceRole: "assistant", content: [{ type: "text", text: "Here you go." }, ...ids.map(nameless)] },
        ],
      });
    const presentation = (embedded: readonly string[], stored: readonly string[]) => ({
      assets: new Map(
        stored.map((id, index) => [
          id,
          {
            relpath: `Attachments/Generated image ${String(index + 1)}.png`,
            originalName: null,
            mimeType: "image/png",
            byteSize: png.length,
            sha256: SHA,
            ...(embedded.includes(id) ? { bytes: png } : {}),
          },
        ]),
      ),
    });
    const verify = async (
      ids: readonly string[],
      embedded: readonly string[],
      mutate?: (xml: string) => string,
    ) => {
      const model = source(ids);
      return verifyDocxPackage({
        conversation: model,
        title: "Nameless images",
        documents: await documents(
          mutate === undefined
            ? undefined
            : (bytes) =>
                rewriteZip(bytes, (name, text) =>
                  name === "word/document.xml" && text !== null ? { text: mutate(text) } : null,
                ),
          model,
          "Nameless images",
          presentation(embedded, ids) as never,
        ),
      });
    };
    const paragraphWith = (xml: string, needle: string) => {
      const paragraphs = xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu) ?? [];
      const found = paragraphs.find((paragraph) => paragraph.includes(needle));
      if (found === undefined) {
        throw new Error(`fixture has no paragraph with ${needle}`);
      }
      return found;
    };
    const message = (result: DocxPackageResult) =>
      result.checks.filter((item) => item.disposition !== "pass").map((item) => `${item.id}: ${item.detail}`).join(" | ");

    it("accepts a nameless image the renderer cannot embed (fallback line) and rejects its line being removed", async () => {
      const clean = await verify(["gen-1"], []);
      expect(clean.disposition, message(clean)).toBe("pass");
      const removed = await verify(["gen-1"], [], (xml) => xml.replace(paragraphWith(xml, ">Image   <"), ""));
      expect(failed("assets:standard", removed)).toBe(true);
      expect(removed.cleanFidelityAllowed).toBe(false);
    });

    it("accepts a nameless embedded image and rejects its picture being removed", async () => {
      const clean = await verify(["gen-1"], ["gen-1"]);
      expect(clean.disposition, message(clean)).toBe("pass");
      expect(await documents(undefined, source(["gen-1"]), "Nameless images", presentation(["gen-1"], ["gen-1"]) as never)).toHaveLength(1);
      const removed = await verify(["gen-1"], ["gen-1"], (xml) => xml.replace(/<w:drawing>[\s\S]*?<\/w:drawing>/u, ""));
      expect(failed("assets:standard", removed)).toBe(true);
    });

    it("matches each nameless image to a distinct picture or line (one removed of two fails)", async () => {
      const both = await verify(["gen-1", "gen-2"], ["gen-1"]); // one picture, one line
      expect(both.disposition, message(both)).toBe("pass");
      const dropLine = await verify(["gen-1", "gen-2"], ["gen-1"], (xml) => xml.replace(paragraphWith(xml, ">Image   <"), ""));
      expect(failed("assets:standard", dropLine)).toBe(true);
      const dropPicture = await verify(["gen-1", "gen-2"], ["gen-1"], (xml) => xml.replace(/<w:drawing>[\s\S]*?<\/w:drawing>/u, ""));
      expect(failed("assets:standard", dropPicture)).toBe(true);
    });
  });

  it("accepts a reply-only conversation that has no visible user prompt (zero turns)", async () => {
    // A reading copy with no prompt has no turn marker. The verifier used to
    // demand "representative turn 1" anyway and rejected the faithful output.
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-reply-only",
      messages: [
        {
          messageId: "m-image",
          sourceRole: "assistant",
          content: [{ type: "text", text: "A reply that opens the conversation." }],
        },
      ],
    });
    const result = await verifyDocxPackage({
      conversation: source,
      title: "Reply only",
      documents: await documents(undefined, source, "Reply only"),
    });
    expect(
      result.disposition,
      result.checks.filter((item) => item.disposition !== "pass").map((item) => `${item.id}: ${item.detail}`).join(" | "),
    ).toBe("pass");
    const dropped = await verifyDocxPackage({
      conversation: source,
      title: "Reply only",
      documents: await documents(
        (bytes) =>
          rewriteZip(bytes, (name, text) =>
            name === "word/document.xml" && text !== null
              ? { text: replaceAcrossRuns(text, "opens the conversation", "was removed") }
              : null,
          ),
        source,
        "Reply only",
      ),
    });
    expect(failed("text:standard", dropped)).toBe(true);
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
          // Spec 05 43.7: with no stored bytes the reading copy names the image
          // on a file line; there is no "bytes are not embedded" note any more.
          // Removing that name leaves the image neither embedded nor named.
          return { text: replaceAcrossRuns(text, "diagram.png", "gone") };
        }),
      ),
    });
    expect(failed("assets:standard", droppedFallback)).toBe(true);

    const leaked = await verifyDocxPackage({
      conversation: conversation(),
      title: "DOCX fixture",
      documents: await documents((bytes) =>
        rewriteZip(bytes, (name, text) => {
          if (name !== "word/document.xml" || text === null) {
            return null;
          }
          return { text: text.replace("</w:body>", "<w:p><w:r><w:t>web.run</w:t></w:r></w:p></w:body>") };
        }),
      ),
    });
    expect(failed("auxiliary:standard", leaked)).toBe(true);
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
    // The reading copy carries no message ids; an off-path id leaking into it
    // is a catalogued noise finding (auxiliary:standard), not a coverage one.
    expect(failed("auxiliary:standard", result)).toBe(true);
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

// REQ-OUT-036 / spec 05 43.5 N1: hidden activity (here the memory tool "bio")
// must not reach the reading copy, even when its name is shorter than six
// characters, and ordinary prose that merely contains those letters must not
// be reported as a leak.
describe("REQ-OUT-036 reading copy: short hidden-activity tokens (N1)", () => {
  function bioConversation(reply: string, prompt = "Tell me about my notes") {
    return normalizeProviderExposedConversation({
      conversationId: "conv-docx-bio",
      messages: [
        { messageId: "m-user", sourceRole: "user", content: [{ type: "text", text: prompt }] },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "tool-call", toolName: "bio", callId: "call-bio", arguments: { memory: "likes tea" } },
            { type: "text", text: reply },
          ],
        },
      ],
    });
  }
  const reply = "A biography is the story of a life.";
  const appendParagraph = (text: string) => (bytes: Uint8Array) =>
    rewriteZip(bytes, (name, xml) =>
      name === "word/document.xml" && xml !== null
        ? { text: xml.replace("</w:body>", `<w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body>`) }
        : null,
    );

  it("passes a reading copy whose ordinary prose contains the letters of a hidden short tool name", async () => {
    const source = bioConversation(reply);
    const clean = await verifyDocxPackage({
      conversation: source,
      title: "Bio notes",
      documents: await documents(undefined, source, "Bio notes"),
    });
    expect(failed("auxiliary:standard", clean)).toBe(false);
    expect(clean.disposition).toBe("pass");
  });

  it("passes when the user legitimately writes the same word as a whole word", async () => {
    const source = bioConversation(reply, "Please write my bio");
    const clean = await verifyDocxPackage({
      conversation: source,
      title: "Bio notes",
      documents: await documents(undefined, source, "Bio notes"),
    });
    expect(failed("auxiliary:standard", clean)).toBe(false);
  });

  it("fails when the hidden tool name appears as its own paragraph in a turn (package bytes change)", async () => {
    const source = bioConversation(reply);
    const leaked = await verifyDocxPackage({
      conversation: source,
      title: "Bio notes",
      documents: await documents(appendParagraph("bio"), source, "Bio notes"),
    });
    expect(failed("auxiliary:standard", leaked)).toBe(true);
    expect(leaked.cleanFidelityAllowed).toBe(false);
  });

  it("fails when the hidden tool name is embedded as a whole word in a paragraph", async () => {
    const source = bioConversation(reply);
    const leaked = await verifyDocxPackage({
      conversation: source,
      title: "Bio notes",
      documents: await documents(appendParagraph("Memory updated: bio"), source, "Bio notes"),
    });
    expect(failed("auxiliary:standard", leaked)).toBe(true);
  });

  it("does not take a bare digit of execution output for a leak", async () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-docx-digit",
      messages: [
        { messageId: "m-user", sourceRole: "user", content: [{ type: "text", text: "run it" }] },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "Done in 1 step." },
            { type: "execution-output", stream: "stdout", exitCode: 0, output: "1" },
          ],
        },
      ],
    });
    const clean = await verifyDocxPackage({
      conversation: source,
      title: "Digit",
      documents: await documents(undefined, source, "Digit"),
    });
    expect(failed("auxiliary:standard", clean)).toBe(false);
  });
});

// REQ-OUT-036 / spec 05 43.7: an attachment card is name, type and readable
// size. The name alone must not satisfy the verifier.
describe("REQ-OUT-036 reading copy: attachment card content", () => {
  const stored = new Map([["file-1", "Attachments/notes (1).txt"]]);
  const presentation = {
    assets: new Map([
      [
        "file-1",
        {
          relpath: "Attachments/notes (1).txt",
          originalName: "notes.txt",
          mimeType: "text/plain",
          byteSize: 4,
          sha256: SHA,
        },
      ],
    ]),
  };
  function cardSource() {
    const asset = {
      sourceId: "file-1",
      originalName: "notes.txt",
      mimeType: "text/plain",
      byteSize: 4,
      sha256: SHA,
      sourceCategory: "file" as const,
    };
    return normalizeProviderExposedConversation({
      conversationId: "conv-docx-card",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [
            { type: "text", text: "Please read the attached notes" },
            { type: "file-attachment", asset },
          ],
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "Read." },
            { type: "file-attachment", asset },
          ],
        },
      ],
    });
  }
  const verify = async (mutate?: (bytes: Uint8Array) => Promise<Uint8Array>, withPaths = true) => {
    const source = cardSource();
    return verifyDocxPackage({
      conversation: source,
      title: "Card",
      documents: await documents(mutate, source, "Card", presentation),
      ...(withPaths ? { storedAssetPaths: stored } : {}),
    });
  };
  const editDocument = (change: (xml: string) => string) => (bytes: Uint8Array) =>
    rewriteZip(bytes, (name, xml) => (name === "word/document.xml" && xml !== null ? { text: change(xml) } : null));

  it("accepts the producer cards (prompt and reply) and their links to the stored file", async () => {
    const clean = await verify();
    expect(failed("assets:standard", clean)).toBe(false);
    expect(clean.disposition).toBe("pass");
  });

  it("fails a wrong type label with the original name and link intact", async () => {
    const result = await verify(editDocument((xml) => replaceAcrossRuns(xml, "TXT · 4 bytes", "ZIP · 4 bytes")));
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("fails a wrong readable size with the original name and link intact", async () => {
    const result = await verify(editDocument((xml) => replaceAcrossRuns(xml, "TXT · 4 bytes", "TXT · 4.0 MB")));
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("fails a card that lost its details entirely", async () => {
    const result = await verify(editDocument((xml) => replaceAcrossRuns(xml, "   TXT · 4 bytes", "")));
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("fails a card whose hyperlink no longer points at the stored file", async () => {
    const result = await verify((bytes) =>
      rewriteZip(bytes, (name, xml) =>
        name === "word/_rels/document.xml.rels" && xml !== null
          ? { text: xml.replaceAll("Attachments/notes%20(1).txt", "Attachments/elsewhere.txt") }
          : null,
      ),
    );
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("does not demand a link when no stored-file evidence is supplied", async () => {
    const result = await verify(undefined, false);
    expect(failed("assets:standard", result)).toBe(false);
  });
});

// REQ-OUT-028/036 (spec 05 43.7): the reading copy carries every visible
// prompt and reply, numbered 1..N without gaps, under the turn the reader saw.
describe("REQ-OUT-036 reading copy: complete visible content under turns 1..N", () => {
  function twoTurns() {
    return normalizeProviderExposedConversation({
      conversationId: "conv-docx-two-turns",
      messages: [
        { messageId: "m-u1", sourceRole: "user", content: [{ type: "text", text: "Alpha prompt text" }] },
        { messageId: "m-a1", sourceRole: "assistant", content: [{ type: "text", text: "Alpha reply paragraph one.\n\nAlpha reply paragraph two." }] },
        { messageId: "m-u2", sourceRole: "user", content: [{ type: "text", text: "Beta prompt text" }] },
        { messageId: "m-a2", sourceRole: "assistant", content: [{ type: "text", text: "Beta reply paragraph." }] },
      ],
    });
  }
  const run = async (change?: (xml: string) => string) => {
    const source = twoTurns();
    return verifyDocxPackage({
      conversation: source,
      title: "Turns",
      documents: await documents(
        change === undefined
          ? undefined
          : (bytes) => rewriteZip(bytes, (name, xml) => (name === "word/document.xml" && xml !== null ? { text: change(xml) } : null)),
        source,
        "Turns",
      ),
    });
  };

  it("accepts the producer output", async () => {
    expect((await run()).disposition).toBe("pass");
  });

  it("fails a renumbered turn (gap in 1..N)", async () => {
    const result = await run((xml) => xml.replace('w:name="turn-2"', 'w:name="turn-3"'));
    expect(failed("messages:standard", result)).toBe(true);
  });

  it("fails a duplicated turn number", async () => {
    const result = await run((xml) => xml.replace('w:name="turn-2"', 'w:name="turn-1"'));
    expect(failed("messages:standard", result)).toBe(true);
  });

  it("fails a dropped reply paragraph", async () => {
    const result = await run((xml) => replaceAcrossRuns(xml, "Alpha reply paragraph two.", ""));
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails a truncated prompt", async () => {
    const result = await run((xml) => replaceAcrossRuns(xml, "Beta prompt text", "Beta prompt"));
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails prompts swapped between turns", async () => {
    const result = await run((xml) =>
      replaceAcrossRuns(
        replaceAcrossRuns(replaceAcrossRuns(xml, "Alpha prompt text", "TMPSWAP"), "Beta prompt text", "Alpha prompt text"),
        "TMPSWAP",
        "Beta prompt text",
      ),
    );
    expect(result.cleanFidelityAllowed).toBe(false);
  });

  it("fails a reply moved under the other turn", async () => {
    const result = await run((xml) =>
      replaceAcrossRuns(
        replaceAcrossRuns(replaceAcrossRuns(xml, "Beta reply paragraph.", "TMPSWAP"), "Alpha reply paragraph one.", "Beta reply paragraph."),
        "TMPSWAP",
        "Alpha reply paragraph one.",
      ),
    );
    expect(result.cleanFidelityAllowed).toBe(false);
  });
});

describe("Standard citation superscript readback", () => {
  const source = citationReplies();
  const marker = /<w:r><w:rPr>(?:(?!<\/w:rPr>)[\s\S])*?<w:vertAlign w:val="superscript"\/>(?:(?!<\/w:rPr>)[\s\S])*?<\/w:rPr><w:t[^>]*>1<\/w:t><\/w:r>/;
  const verify = async (mutate?: (xml: string) => string) => verifyDocxPackage({
    conversation: source,
    title: "DOCX fixture",
    documents: await documents(mutate === undefined ? undefined : (bytes) =>
      rewriteZip(bytes, (name, xml) => name === "word/document.xml" && xml !== null ? { text: mutate(xml) } : null),
    source),
  });

  it("accepts deterministic packages with superscripts restarting at one", async () => {
    expect((await verify()).checks.filter((entry) => entry.disposition !== "pass")).toEqual([]);
    expect((await documents(undefined, source))[0]?.bytes).toEqual((await documents(undefined, source))[0]?.bytes);
  });

  it.each([
    ["removed", (xml: string) => xml.replace(marker, "")],
    ["moved", (xml: string) => {
      const run = marker.exec(xml)?.[0] ?? "";
      return xml.replace(marker, "").replace(". Another sentence follows.</w:t></w:r>",
        ". Another sentence follows.</w:t></w:r>" + run);
    }],
    ["renumbered", (xml: string) => xml.replace(marker, (run) => run.replace(">1</w:t>", ">2</w:t>"))],
    ["de-superscripted", (xml: string) => xml.replace(marker, (run) => run.replace('<w:vertAlign w:val="superscript"/>', ""))],
    ["merged lists", (xml: string) => {
      const paragraphs = xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g) ?? [];
      const label = paragraphs.find((part) => part.includes(">Sources</w:t>")) ?? "";
      const tileRow = paragraphs.find((part) => part.includes(">Tile inventory</w:t>")) ?? "";
      const stoneRow = paragraphs.find((part) => part.includes(">Stone inventory</w:t>")) ?? "";
      return xml.replace(label, "").replace(tileRow, "").replace(stoneRow,
        tileRow + stoneRow.replace(">1. </w:t>", ">2. </w:t>"));
    }],
  ] as const)("rejects %s with the source hyperlinks still present", async (_name, mutate) => {
    const result = await verify(mutate);
    expect(failed("citations:standard", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });
});
