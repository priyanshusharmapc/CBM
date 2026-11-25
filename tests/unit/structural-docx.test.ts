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
    // Code is split into coloured runs; its text is unchanged.
    expect(document.replace(/<[^>]+>/gu, "")).toContain("print(&apos;hi&apos;)");
    expect(document).toContain("````");
    expect(document).toContain("still code");
    expect(document).toContain("Spec part");
    expect(relationships).toContain("https://example.com/spec");
    expect(document).toContain("No destination");
    expect(document).toContain("No destination was invented");
    expect(document).not.toContain("https://example.invalid");
    expect(document).toContain("diagram.png");
    expect(document).toContain("Image bytes are not embedded");
    expect(document).toContain("notes.txt");
    expect(document).not.toContain("web.run");
    expect(document).not.toContain("future-widget");
    expect(document).toContain("w:sectPr");
    expect(document).toContain("w:pgSz");
    expect(document).toContain("w:pgMar");
    expect(document).toContain("w:keepNext");
    expect(files.has("word/footer1.xml")).toBe(true);
    // Runs without an explicit face inherit Calibri, never a serif fallback.
    expect(files.get("word/styles.xml") ?? "").toMatch(/<w:docDefaults>[\s\S]*Calibri/);
    expect(document).toContain("w:bookmarkStart");
    expect(document).not.toContain("1970-");
    // REQ-OUT-027: the Standard DOCX is a reading copy.
    expect(document).toContain("You · #1");
    for (const absent of [
      "conv-docx",
      "DOCX profile",
      "missing-url",
      SHA,
      "Prompt Index",
      "Message ID",
      "Exchange 1",
      "Created:",
      "Updated:",
      "Active path",
      "Provider-exposed auxiliary content",
      'w:anchor="message1"',
    ]) {
      expect(document, absent).not.toContain(absent);
    }
    const fullFiles = await packageXml(
      await renderStructuralDocx({ ...input, profile: "full-fidelity" }),
    );
    const fullDocument = fullFiles.get("word/document.xml") ?? "";
    const fullText = fullDocument.replace(/<[^>]+>/gu, "");
    expect(fullDocument).toContain("conv-docx");
    expect(fullText).toContain("DOCX profile: full-fidelity");
    expect(fullDocument).toContain("missing-url");
    expect(fullDocument).toContain(SHA);
    expect(fullDocument).toContain("Prompt Index");
    expect(fullText).toContain("Exchange 1 · Message ID:");
    expect(fullText).toContain("Created: unknown");
    expect(fullText).toContain("Updated: unknown");
    expect(fullText).toContain("Active path: not designated.");
    expect(fullDocument).toContain('w:anchor="message1"');
    expect(fullDocument).not.toContain("1970-");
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

  describe("Standard image groups", () => {
    // Real PNGs with rendered heights of 2px and 480px, respectively.
    const compactImage = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACAQAAAABazTCJAAAADElEQVR4nGM4wMQAAAJIAMOA19R5AAAAAElFTkSuQmCC",
      "base64",
    );
    const tallImage = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAEAAAAHgAQAAAAA9eVYpAAAAJUlEQVR4nO3GsQ0AAAgDoOr/P+vgFSYwUZPTERERERERERF5mQWF0QS/YuiVigAAAABJRU5ErkJggg==",
      "base64",
    );
    it.each([
      { name: "compact image", bytes: compactImage, altText: "Chart alt", hasDrawing: true, keepsGroup: true },
      { name: "tall image", bytes: tallImage, altText: "Chart alt", hasDrawing: true, keepsGroup: false },
      { name: "long metadata", bytes: compactImage, altText: "Chart alt ".repeat(40), hasDrawing: true, keepsGroup: false },
      { name: "multiline metadata", bytes: compactImage, altText: "Chart alt\nSecond line", hasDrawing: true, keepsGroup: false },
      { name: "unrecognized bytes", bytes: Buffer.from("not an image"), altText: "Chart alt", hasDrawing: false, keepsGroup: false },
      { name: "missing bytes", bytes: undefined, altText: "Chart alt", hasDrawing: false, keepsGroup: false },
    ])("uses bounded pagination for $name", async ({ bytes, altText, hasDrawing, keepsGroup }) => {
      const relpath = "Attachments/test chart.png";
      const fixture = normalizeProviderExposedConversation({
        conversationId: "image-pagination",
        messages: [{
          messageId: "image-message",
          sourceRole: "assistant",
          content: [
            {
              type: "image",
              altText,
              caption: "Test chart caption",
              asset: { sourceId: "test-chart", originalName: "test chart.png", mimeType: "image/png", sourceCategory: "image" },
            },
            { type: "text", text: "This following block must remain free to flow." },
          ],
        }],
      });
      const files = await packageXml(await renderStructuralDocx({
        conversation: fixture,
        profile: "standard",
        title: "Image pagination",
        presentation: { assets: new Map([["test-chart", {
          relpath,
          originalName: "test chart.png",
          mimeType: "image/png",
          byteSize: bytes?.length ?? 0,
          sha256: SHA,
          ...(bytes === undefined ? {} : { bytes }),
        }]]) },
      }));
      const document = files.get("word/document.xml") ?? "";
      const paragraphs = document.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu) ?? [];
      const caption = paragraphs.findIndex((paragraph) => paragraph.includes("Caption: Test chart caption"));
      const fields = paragraphs.slice(caption - 2, caption + 1);
      expect(caption).toBeGreaterThanOrEqual(2);
      expect(fields[0]).toContain("open file");
      expect(fields[1]).toContain("Alt text: Chart alt");
      expect(files.get("word/_rels/document.xml.rels")).toContain("Attachments/test%20chart.png");
      const drawing = paragraphs.findIndex((paragraph) => paragraph.includes("<w:drawing>"));
      expect(drawing).toBe(hasDrawing ? caption - 3 : -1);
      expect(paragraphs[drawing]?.includes("<w:keepNext/>") ?? false).toBe(keepsGroup);
      expect(fields.map((paragraph) => paragraph.includes("<w:keepNext/>")))
        .toEqual([keepsGroup, keepsGroup, false]);
      expect(fields.map((paragraph) => paragraph.includes("<w:keepLines/>")))
        .toEqual([keepsGroup, keepsGroup, keepsGroup]);
      expect(document.includes("Image bytes are not embedded")).toBe(!hasDrawing);
      expect(document).toContain("This following block must remain free to flow.");
    });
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
    expect(document.replace(/<[^>]+>/gu, "")).toContain("DOCX profile: full-fidelity");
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

  it("OD-05 renders canmore create and update textdocs in both DOCX profiles", async () => {
    const documentJson =
      '{"name":"Fake Doc","type":"document","content":"# Canvas title\\n\\nCanvas body with **bold**."}';
    const codeJson =
      '{"name":"Snippet","type":"code","content":"# not a heading\\nprint(1)","language":"python"}';
    for (const recipient of [
      "canmore.create_textdoc",
      "canmore.update_textdoc",
    ] as const) {
      for (const profile of ["standard", "full-fidelity"] as const) {
        const files = await packageXml(
          await renderStructuralDocx({
            conversation: normalizeProviderExposedConversation({
              conversationId: `canmore-docx-${profile}`,
              messages: [
                {
                  messageId: "doc",
                  sourceRole: "assistant",
                  sourceExtras: { recipient },
                  content: [
                    { type: "code", language: "json", code: documentJson },
                  ],
                },
                {
                  messageId: "code-doc",
                  sourceRole: "assistant",
                  sourceExtras: { recipient },
                  content: [
                    { type: "code", language: "json", code: codeJson },
                  ],
                },
              ],
            }),
            profile,
            title: "Canmore",
          }),
        );
        const document = files.get("word/document.xml") ?? "";
        const label = recipient + " " + profile;
        expect(document, label).toMatch(
          /<w:pStyle w:val="Heading4"[\s\S]{0,500}Fake Doc/,
        );
        expect(document, label).toMatch(
          /<w:pStyle w:val="Heading5"[\s\S]{0,500}Canvas title/,
        );
        expect(document, label).toMatch(/<w:b\/>[\s\S]{0,300}bold/);
        expect(document, label).toContain("**bold**.");
        expect(document, label).toContain("Technical structure");
        expect(document, label).toContain("Code · python");
        expect(document, label).toContain("print(1)");
        expect(document, label).not.toMatch(
          /<w:pStyle w:val="Heading5"[\s\S]{0,300}not a heading/,
        );
        expect(document, label).toContain("Code · json");
      }
    }
  });

  it("keeps the Full Fidelity transcript on the prompt-index page when room remains", async () => {
    const prompts = [
      "First prompt fills the index with several ordinary lines.\n".repeat(8),
      "Second prompt continues the index without leaving the canonical path.\n".repeat(8),
      "Third prompt is still part of the index and stays with its jump link.\n".repeat(6),
      "Blue square",
    ];
    const conversation = normalizeProviderExposedConversation({
      conversationId: "page-break-conv",
      messages: prompts.flatMap((text, index) => [
        {
          messageId: `user-${String(index + 1)}`,
          sourceRole: "user" as const,
          content: [{ type: "text" as const, text }],
        },
        {
          messageId: `assistant-${String(index + 1)}`,
          sourceRole: "assistant" as const,
          content: [{
            type: "text" as const,
            text: `Reply ${String(index + 1)} stays in the transcript after the prompt index.`,
          }],
        },
      ]),
    });
    const fullFiles = await packageXml(
      await renderStructuralDocx({
        conversation,
        profile: "full-fidelity",
        title: "Page break fixture",
      }),
    );
    const fullDocument = fullFiles.get("word/document.xml") ?? "";
    const fullText = fullDocument.replace(/<[^>]+>/gu, "");
    expect(fullDocument).not.toMatch(/<w:br\b[^>]*w:type="page"/);
    expect(fullText).toContain("Prompt Index");
    expect(fullText).toContain("Prompt for message 7");
    expect(fullText).toContain("Blue square");
    expect(fullText).toContain("Jump to message 7");
    expect(fullDocument).toContain('w:anchor="message7"');
    expect(fullDocument).toContain('w:name="message7"');
    const promptAt = fullText.indexOf("Prompt for message 7");
    const transcriptAt = fullText.indexOf("Transcript");
    expect(promptAt).toBeGreaterThan(-1);
    expect(transcriptAt).toBeGreaterThan(promptAt);
    expect(fullText.indexOf("Reply 1 stays in the transcript")).toBeGreaterThan(transcriptAt);

    const standardFiles = await packageXml(
      await renderStructuralDocx({
        conversation,
        profile: "standard",
        title: "Page break fixture",
      }),
    );
    const standardDocument = standardFiles.get("word/document.xml") ?? "";
    const standardText = standardDocument.replace(/<[^>]+>/gu, "");
    expect(standardDocument).not.toMatch(/<w:br\b[^>]*w:type="page"/);
    expect(standardText).not.toContain("Prompt Index");
    expect(standardText).toContain("Blue square");
    expect(standardText).toContain("Reply 1 stays in the transcript");
  });
});
