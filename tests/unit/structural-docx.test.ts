import { readFile } from "node:fs/promises";

import {
  TextWriter,
  Uint8ArrayReader,
  ZipReader,
} from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import {
  DOCX_MEDIA_TYPE,
  FULL_FIDELITY_DOCX_FILENAME,
  STANDARD_DOCX_FILENAME,
  STRUCTURAL_DOCX_LIBRARY_VERSION,
  STRUCTURAL_DOCX_LICENSE,
  renderStructuralDocx,
} from "../../src/render/structural-docx.js";

const SHA = "ab".repeat(32);

function conversation() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-docx",
    messages: [
      {
        messageId: "m-user",
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: "User emoji 😀 and supplementary 𐀀 survive. Price $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# Section heading\n- alpha item\n- beta item\n1. first item\n2. second item",
          },
        ],
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        content: [
          {
            type: "text",
            text: "Assistant emoji 🚀 and supplementary 𐀀 survive exactly.\n\nPrice $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# Section heading\n- alpha item\n- beta item\n1. first item\n2. second item",  // R9: Markdown structure is assistant content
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

async function packageXml(
  bytes: Uint8Array,
): Promise<Map<string, string>> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes));
  const entries = await reader.getEntries();
  const files = new Map<string, string>();
  for (const entry of entries) {
    if (entry.directory) {
      continue;
    }
    const text = await entry.getData(new TextWriter());
    files.set(entry.filename, text);
  }
  await reader.close();
  return files;
}

describe("T033 structural DOCX renderer", () => {
  it("does not generate DOCX bytes from the Markdown serializer", async () => {
    const source = await readFile(
      new URL("../../src/render/structural-docx.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain("canonical-markdown");
    expect(source).not.toContain("renderCanonicalMarkdown");
    expect(source).not.toContain("Packer.toBuffer");
    expect(source).toContain("Packer.toArrayBuffer");
    expect(source).not.toContain("altChunk");
    expect(source).not.toContain("text/html");
    expect(STRUCTURAL_DOCX_LIBRARY_VERSION).toBe("9.8.1");
    expect(STRUCTURAL_DOCX_LICENSE).toBe("MIT");
    expect(DOCX_MEDIA_TYPE).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(STANDARD_DOCX_FILENAME).toBe("Conversation.docx");
    expect(FULL_FIDELITY_DOCX_FILENAME).toBe(
      "Conversation - Full Fidelity.docx",
    );
  });

  it("builds a deterministic OOXML package with structure and no HTML", async () => {
    const input = {
      conversation: conversation(),
      profile: "standard" as const,
      title: "DOCX fixture",
    };
    const first = await renderStructuralDocx(input);
    const second = await renderStructuralDocx(input);
    expect(Array.from(first)).toEqual(Array.from(second));
    expect(first[0]).toBe(0x50);
    expect(first[1]).toBe(0x4b);

    const files = await packageXml(first);
    const document = files.get("word/document.xml") ?? "";
    const contentTypes = files.get("[Content_Types].xml") ?? "";
    const relationships =
      files.get("word/_rels/document.xml.rels") ?? "";
    expect(document.length).toBeGreaterThan(0);
    expect(contentTypes).toContain(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
    );
    expect(document).not.toContain("altChunk");
    expect(contentTypes).not.toContain("text/html");
    expect(document).not.toContain("<html");
    expect(document).toContain("DOCX fixture");
    expect(document).toContain("conv-docx");
    expect(document).toContain("DOCX profile: standard");
    expect(document).toContain("$x^2$");
    expect(document).toContain("$$E=mc^2$$");
    expect(document).toContain("Price $5");
    expect(document).toContain("User emoji 😀 and supplementary 𐀀 survive.");
    expect(document).toContain("Assistant emoji 🚀 and supplementary 𐀀 survive exactly.");
    expect(document).not.toContain("User emoji �");
    expect(document).not.toContain("Assistant emoji �");
    expect(document).toContain("Col A");
    expect(document).toContain("w:tbl");
    expect(document).toContain("# Section heading");
    expect(document).toContain("w:pStyle");
    expect(document).toContain("- alpha item");
    expect(document).toContain("1. first item");
    expect(document).toContain("w:numPr");
    expect(document).toContain("print(&apos;hi&apos;)");
    expect(document).toContain("````");
    expect(document).toContain("still code");
    expect(document).toContain("Spec part");
    expect(relationships).toContain("https://example.com/spec");
    expect(document).toContain("No destination");
    expect(document).toContain("missing-url");
    expect(document).toContain("No destination was invented");
    expect(document).not.toContain("https://example.invalid");
    expect(document).toContain("diagram.png");
    expect(document).toContain("Image bytes are not embedded");
    expect(document).toContain("notes.txt");
    expect(document).toContain(SHA);
    expect(document).not.toContain("web.run");
    expect(document).not.toContain("future-widget");
    expect(document).toContain(
      "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.",
    );
    expect(document).toContain("w:sectPr");
    expect(document).toContain("w:pgSz");
    expect(document).toContain("w:pgMar");
    expect(document).toContain("w:keepNext");
    expect(files.has("word/footer1.xml")).toBe(true);
    expect(document).toContain("Prompt Index");
    expect(document).toContain("Message Number: 1");
    expect(document).toContain("Exchange Number: 1");
    expect(document).toContain("Created: unknown");
    expect(document).toContain("Updated: unknown");
    expect(document).toContain("Active path: not designated.");
    expect(document).toContain("w:bookmarkStart");
    expect(document).toContain('w:anchor="message1"');
    expect(document).not.toContain("1970-");
  });

  it("restores Date and Math.random before asynchronous packing settles", async () => {
    const originalDate = globalThis.Date;
    const originalRandom = Math.random;
    const input = {
      conversation: conversation(),
      profile: "standard" as const,
      title: "Concurrent DOCX fixture",
    };

    const firstPending = renderStructuralDocx(input);
    expect(globalThis.Date).toBe(originalDate);
    expect(Math.random).toBe(originalRandom);

    const secondPending = renderStructuralDocx(input);
    expect(globalThis.Date).toBe(originalDate);
    expect(Math.random).toBe(originalRandom);

    const [first, second] = await Promise.all([firstPending, secondPending]);
    expect(Array.from(first)).toEqual(Array.from(second));
    expect(globalThis.Date).toBe(originalDate);
    expect(Math.random).toBe(originalRandom);
  });

  it("keeps the quote border on every paragraph of a quoted list", async () => {
    const quoted = normalizeProviderExposedConversation({
      conversationId: "quoted-list",
      messages: [
        {
          messageId: "quoted-message",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "> Quoted introduction\n>\n> - first quoted item\n> - second quoted item",
            },
          ],
        },
      ],
    });
    const files = await packageXml(
      await renderStructuralDocx({
        conversation: quoted,
        profile: "standard",
        title: "Quoted list",
      }),
    );
    const document = files.get("word/document.xml") ?? "";
    const quotedListParagraphs = [
      ...document.matchAll(
        /<w:p>.*?<w:pStyle w:val="ListParagraph".*?<\/w:p>/gs,
      ),
    ].map((match) => match[0]);
    expect(quotedListParagraphs).toHaveLength(2);
    quotedListParagraphs.forEach((paragraph, index) => {
      expect(paragraph).toContain("<w:pBdr>");
      expect(paragraph).toContain('w:val="single"');
      expect(paragraph).toContain(
        index === 0 ? "first quoted item" : "second quoted item",
      );
    });
  });

  it("preserves bold styling on an inline math run", async () => {
    const mathConversation = normalizeProviderExposedConversation({
      conversationId: "bold-math-docx",
      messages: [
        {
          messageId: "bold-math-message",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "**$x^2$** and $\\mathbf{x}$",
            },
          ],
        },
      ],
    });
    const files = await packageXml(
      await renderStructuralDocx({
        conversation: mathConversation,
        profile: "standard",
        title: "Bold math",
      }),
    );
    const document = files.get("word/document.xml") ?? "";
    expect(document).toContain("Cambria Math");
    expect(document).toContain("x^2");
    expect(document).toContain("<w:b/>");
  });

  it("keeps auxiliary and non-message content in Full Fidelity only", async () => {
    const full = await renderStructuralDocx({
      conversation: conversation(),
      profile: "full-fidelity",
      title: "DOCX fixture",
    });
    const files = await packageXml(full);
    const document = files.get("word/document.xml") ?? "";
    expect(document).toContain("DOCX profile: full-fidelity");
    expect(document).toContain("web.run");
    expect(document).toContain("future-widget");
    expect(document).toContain("UNKNOWN_PROVIDER_CONTENT");
    expect(document).toContain("canvas-1");
    expect(document).toContain("Board");
    expect(document).toContain("keep");
    expect(document).not.toContain(
      "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.",
    );
    expect(document).not.toContain("altChunk");
  });
});
