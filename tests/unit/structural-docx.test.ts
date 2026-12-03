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
            text: "Assistant emoji 🚀 and supplementary 𐀀 survive exactly.\n\nPrice $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# Section heading\n- alpha item\n- beta item\n1. first item\n2. second item\n\n```python\nfenced_reply_code()\n```",  // R9: Markdown structure is assistant content
          },
          {
            // Code the assistant ran is N1 (spec 05 43.5): not in the reading copy.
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

/** One entry per paragraph: its text with the Word runs joined (emoji, code and links get their own runs). */
function paragraphTexts(xml: string): string[] {
  return (xml.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu) ?? []).map((paragraph) =>
    [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/gu)]
      .map((run) => run[1] ?? "")
      .join("")
      .replaceAll("&apos;", "'")
      .replaceAll("&quot;", '"')
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&amp;", "&"),
  );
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
    // Spec 05 43.1: retired. The name survives only so legacy files can be
    // recognised and removed; it is never produced.
    expect(FULL_FIDELITY_DOCX_FILENAME).toBe(
      "Conversation - Full Fidelity.docx",
    );
  });

  it("builds a deterministic reading-copy OOXML package with structure and no HTML", async () => {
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
    const paragraphs = paragraphTexts(document);
    const visible = paragraphs.join("\n");
    expect(document.length).toBeGreaterThan(0);
    expect(contentTypes).toContain(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
    );
    expect(document).not.toContain("altChunk");
    expect(contentTypes).not.toContain("text/html");
    expect(document).not.toContain("<html");
    expect(visible).toContain("DOCX fixture");

    // The prompt is verbatim (spec 43.7): Markdown and math stay literal text.
    expect(visible).toContain("User emoji 😀 and supplementary 𐀀 survive. Price $5 and math $x^2$ plus $$E=mc^2$$");
    // The reply is rendered. Emoji sit in their own Segoe UI Emoji run, so the
    // sentence is read across runs; nothing may be lost or replaced.
    expect(paragraphs).toContain("Assistant emoji 🚀 and supplementary 𐀀 survive exactly.");
    expect(document).toContain('w:ascii="Segoe UI Emoji"');
    expect(visible).not.toContain("User emoji �");
    expect(visible).not.toContain("Assistant emoji �");
    // REQ-OUT-029: math in a reply is a native Word equation, not "$…$" text.
    expect((document.match(/<m:oMath>/gu) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(paragraphs.some((text) => text.startsWith("Price $5 and math "))).toBe(true);
    expect(paragraphs.filter((text) => text.includes("$x^2$"))).toHaveLength(1); // only the verbatim prompt
    // Reply Markdown becomes Word structure: heading, table, real list.
    expect(visible).toContain("Col A");
    expect(document).toContain("w:tbl");
    expect(document).toMatch(/<w:pStyle w:val="Heading3"\/>[\s\S]{0,400}Section heading/u);
    expect(paragraphs.filter((text) => text === "# Section heading")).toHaveLength(0);
    expect(paragraphs).toContain("alpha item");
    expect(paragraphs).toContain("first item");
    expect(document).toContain("w:numPr");
    // A fenced block in the reply is code; code the assistant ran (N1) is not.
    expect(visible).toContain("fenced_reply_code()");
    expect(visible).toContain("Code · python");
    expect(visible).not.toContain("print(");
    expect(visible).not.toContain("still code");
    // Sources: a titled, linked source; an unresolved citation is dropped.
    expect(visible).toContain("Spec part");
    expect(relationships).toContain("https://example.com/spec");
    expect(visible).not.toContain("No destination");
    expect(document).not.toContain("https://example.invalid");
    // Files and images are named; no notices, hashes or bookkeeping.
    expect(visible).toContain("diagram.png");
    expect(visible).toContain("notes.txt");
    expect(visible).not.toContain("Image bytes are not embedded");
    expect(visible).not.toContain("web.run");
    expect(visible).not.toContain("future-widget");
    expect(visible).not.toContain("Board");
    expect(document).toContain("w:sectPr");
    expect(document).toContain("w:pgSz");
    expect(document).toContain("w:pgMar");
    expect(document).toContain("w:keepNext");
    expect(files.has("word/footer1.xml")).toBe(true);
    // Runs without an explicit face inherit Calibri, never a serif fallback.
    expect(files.get("word/styles.xml") ?? "").toMatch(/<w:docDefaults>[\s\S]*Calibri/);
    expect(document).not.toContain("1970-");
    // Spec 43.7: a turn marker (Heading 2, bookmark turn-N), no message numbers.
    expect(visible).toContain("—   TURN 1   —");
    expect(document).toMatch(/<w:pStyle w:val="Heading2"\/>[\s\S]{0,300}<w:bookmarkStart w:name="turn-1"/u);
    expect(document).toContain("w:bookmarkEnd");
    expect(document).not.toContain("You · #");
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
  });

  it("produces no Full Fidelity DOCX: a legacy profile request yields the same reading copy (spec 05 43.1)", async () => {
    const input = { conversation: conversation(), title: "DOCX fixture" };
    const reading = await renderStructuralDocx({ ...input, profile: "standard" });
    // The retired profile is not a mode: the renderer ignores it, so there is
    // no transcript, id, hash or "DOCX profile" text to be had from it.
    const legacy = await renderStructuralDocx({ ...input, profile: "full-fidelity" as never });
    expect(Array.from(legacy)).toEqual(Array.from(reading));
    const document = (await packageXml(legacy)).get("word/document.xml") ?? "";
    for (const absent of ["conv-docx", "DOCX profile", SHA, "Prompt Index", "web.run", "future-widget", "canvas-1"]) {
      expect(document, absent).not.toContain(absent);
    }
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
    const uploadedCaption = "Uploaded caption: blue and green swatches.";

    it.each([
      { name: "an embedded image with a caption", bytes: compactImage, caption: uploadedCaption },
      { name: "a linked image with a caption", bytes: undefined, caption: uploadedCaption },
      { name: "an embedded image without a caption", bytes: compactImage, caption: undefined },
    ])("preserves the prompt bubble for $name", async ({ bytes, caption }) => {
      const relpath = "Attachments/Uploaded swatches.png";
      const promptLines = ["# Literal prompt **text**", "Second line has $x^2$."];
      const fixture = normalizeProviderExposedConversation({
        conversationId: "prompt-image-caption",
        messages: [{
          messageId: "user-message",
          sourceRole: "user",
          content: [
            { type: "text", text: promptLines.join("\n") },
            {
              type: "image",
              altText: "Uploaded swatches",
              ...(caption === undefined ? {} : { caption }),
              asset: { sourceId: "swatches", originalName: "Uploaded swatches.png", mimeType: "image/png", sourceCategory: "image" },
            },
          ],
        }],
      });
      const files = await packageXml(await renderStructuralDocx({
        conversation: fixture,
        profile: "standard",
        title: "Prompt image",
        presentation: { assets: new Map([["swatches", {
          relpath,
          originalName: "Uploaded swatches.png",
          mimeType: "image/png",
          byteSize: compactImage.length,
          sha256: SHA,
          ...(bytes === undefined ? {} : { bytes }),
        }]]) },
      }));
      const document = files.get("word/document.xml") ?? "";
      const bubble = (document.match(/<w:tc>[\s\S]*?<\/w:tc>/gu) ?? [])
        .find((cell) => cell.includes(promptLines[0] ?? ""));
      const paragraphs = bubble?.match(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/gu) ?? [];
      const texts = paragraphTexts(bubble ?? "");
      if (bytes === undefined) {
        expect(paragraphs[0]).toContain("<w:hyperlink");
        expect(texts[0]).toContain("Uploaded swatches.png");
        expect(files.get("word/_rels/document.xml.rels")).toContain("Attachments/Uploaded%20swatches.png");
      } else {
        expect(paragraphs[0]).toContain("<w:drawing>");
        expect(paragraphs[0]).toContain('descr="Uploaded swatches"');
        expect([...files.keys()].some((name) => name.startsWith("word/media/"))).toBe(true);
      }
      expect(texts.slice(1)).toEqual(caption === undefined ? [promptLines.join("")] : [caption, promptLines.join("")]);
      expect(paragraphs.at(-1)).toContain("<w:br/>");
      expect(paragraphTexts(document).filter((text) => text === uploadedCaption)).toHaveLength(caption === undefined ? 0 : 1);
      expect(document).not.toContain("Generated by ChatGPT");
    });

    // The caption is the picture's note line (spec 43.7); a compact picture
    // with a short one-line note is kept together on one page, everything
    // else flows. The note must never be stranded alone on the next page.
    it.each([
      { name: "compact image", bytes: compactImage, caption: "Test chart caption", hasDrawing: true, keepsGroup: true },
      { name: "tall image", bytes: tallImage, caption: "Test chart caption", hasDrawing: true, keepsGroup: false },
      { name: "long metadata", bytes: compactImage, caption: "Test chart caption ".repeat(40), hasDrawing: true, keepsGroup: false },
      { name: "multiline metadata", bytes: compactImage, caption: "Test chart caption\nSecond line", hasDrawing: true, keepsGroup: false },
      { name: "unrecognized bytes", bytes: Buffer.from("not an image"), caption: "Test chart caption", hasDrawing: false, keepsGroup: false },
      { name: "missing bytes", bytes: undefined, caption: "Test chart caption", hasDrawing: false, keepsGroup: false },
    ])("uses bounded pagination for $name", async ({ bytes, caption, hasDrawing, keepsGroup }) => {
      const relpath = "Attachments/test chart.png";
      const fixture = normalizeProviderExposedConversation({
        conversationId: "image-pagination",
        messages: [
          {
            messageId: "user-message",
            sourceRole: "user",
            content: [{ type: "text", text: "Draw a chart." }],
          },
          {
            messageId: "image-message",
            sourceRole: "assistant",
            content: [
              {
                type: "image",
                altText: "Chart alt",
                caption,
                asset: { sourceId: "test-chart", originalName: "test chart.png", mimeType: "image/png", sourceCategory: "image" },
              },
              { type: "text", text: "This following block must remain free to flow." },
            ],
          },
        ],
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
      const texts = paragraphTexts(document);
      const noteAt = texts.findIndex((text) => text.includes("Test chart caption") && text.includes("Generated by ChatGPT"));
      expect(noteAt, "the picture note line").toBeGreaterThanOrEqual(2);
      const note = paragraphs[noteAt] ?? "";
      const drawing = paragraphs.findIndex((paragraph) => paragraph.includes("<w:drawing>"));
      expect(drawing).toBe(hasDrawing ? noteAt - 1 : -1);
      if (hasDrawing) {
        expect(paragraphs[drawing]).toContain('descr="Chart alt"');
        expect([...files.keys()].some((name) => name.startsWith("word/media/"))).toBe(true);
        expect(texts[noteAt - 2] ?? "").toContain("ChatGPT"); // the reply label leads the group
      } else {
        // Not embeddable: the picture is a linked file line instead.
        const line = texts[noteAt - 1] ?? "";
        expect(line).toContain("test chart.png");
        expect(files.get("word/_rels/document.xml.rels")).toContain("Attachments/test%20chart.png");
      }
      const group = hasDrawing ? [paragraphs[drawing] ?? "", note] : [paragraphs[noteAt - 1] ?? "", note];
      expect(group.map((paragraph) => paragraph.includes("<w:keepNext/>")))
        .toEqual([keepsGroup, false]);
      expect(group.map((paragraph) => paragraph.includes("<w:keepLines/>")))
        .toEqual([keepsGroup, keepsGroup]);
      // The text after the group stays free to flow.
      const following = texts.findIndex((text) => text === "This following block must remain free to flow.");
      expect(following).toBe(noteAt + 1);
      expect(paragraphs[following]).not.toContain("<w:keepNext/>");
      expect(paragraphs[following]).not.toContain("<w:keepLines/>");
      expect(document.includes("Image bytes are not embedded")).toBe(false);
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

  async function mathDocument(text: string): Promise<string> {
    const files = await packageXml(
      await renderStructuralDocx({
        conversation: normalizeProviderExposedConversation({
          conversationId: "bold-math-docx",
          messages: [
            { messageId: "bold-math-prompt", sourceRole: "user", content: [{ type: "text", text: "math" }] },
            { messageId: "bold-math-message", sourceRole: "assistant", content: [{ type: "text", text }] },
          ],
        }),
        profile: "standard",
        title: "Bold math",
      }),
    );
    const document = files.get("word/document.xml") ?? "";
    // Only the reply: everything after the "ChatGPT" speaker label.
    return document.slice(document.lastIndexOf(">ChatGPT</w:t>"));
  }

  it("preserves bold styling on an inline math run (native equation)", async () => {
    // REQ-OUT-029: the equation is native OMML, so bold lives in the math
    // run style (m:sty), not in a Cambria Math Word run.
    const reply = await mathDocument("**$x^2$** and $\\mathbf{x}$ and $y$");
    expect(reply).not.toContain("Cambria Math");
    const equations = reply.match(/<m:oMath>[\s\S]*?<\/m:oMath>/gu) ?? [];
    expect(equations).toHaveLength(3);
    // **$x^2$**: base and exponent are both bold.
    expect(equations[0]).toMatch(/<m:sSup>/u);
    expect(equations[0]).toMatch(/<m:sty m:val="b[i]?"\/>/u);
    expect(equations[0]).not.toMatch(/<m:sty m:val="[ip]"\/>/u);
    // $\mathbf{x}$ is bold by its own markup; plain $y$ is not bold.
    expect(equations[1]).toContain('<m:sty m:val="b"/>');
    expect(equations[2]).not.toMatch(/<m:sty m:val="b/u);
  });

  it("falls back to bold italic LaTeX in Cambria Math when a formula cannot be converted (REQ-OUT-029)", async () => {
    const reply = await mathDocument("**$\\frac{1}{$** after");
    expect(reply).not.toContain("<m:oMath>");
    expect(reply).toContain("Cambria Math");
    expect(reply).toMatch(/<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*Cambria Math(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr><w:t[^>]*>\\frac\{1\}\{<\/w:t>/u);
    expect(reply).toMatch(/<w:i\/>/u);
    expect(reply).toMatch(/<w:b\/>/u);
  });

  it("OD-05 renders canmore create and update textdocs as a titled section", async () => {
    const documentJson =
      '{"name":"Fake Doc","type":"document","content":"# Canvas title\\n\\nCanvas body with **bold**."}';
    const codeJson =
      '{"name":"Snippet","type":"code","content":"# not a heading\\nprint(1)","language":"python"}';
    for (const recipient of [
      "canmore.create_textdoc",
      "canmore.update_textdoc",
    ] as const) {
      const files = await packageXml(
        await renderStructuralDocx({
          conversation: normalizeProviderExposedConversation({
            conversationId: `canmore-docx-${recipient}`,
            messages: [
              {
                messageId: "prompt",
                sourceRole: "user",
                content: [{ type: "text", text: "Write a doc." }],
              },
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
          profile: "standard",
          title: "Canmore",
        }),
      );
      const document = files.get("word/document.xml") ?? "";
      const label = recipient;
      // Spec 43.7: a canvas document is a titled section (Heading 3); its
      // own headings nest below it (Heading 4 for the body's H1).
      expect(document, label).toMatch(
        /<w:pStyle w:val="Heading3"\/>[\s\S]{0,500}Fake Doc/,
      );
      expect(document, label).toMatch(
        /<w:pStyle w:val="Heading4"\/>[\s\S]{0,500}Canvas title/,
      );
      expect(document, label).toMatch(/<w:b\/>[\s\S]{0,300}bold/);
      expect(document, label).not.toContain("**bold**");
      // A code document shows its code, and its "# not a heading" line is code.
      expect(document, label).toContain("Code · python");
      expect(paragraphTexts(document).join("\n"), label).toContain("print(1)");
      expect(document, label).not.toMatch(
        /<w:pStyle w:val="Heading[3-6]"\/>[\s\S]{0,300}not a heading/,
      );
      // The raw tool JSON (N3) never appears.
      expect(document, label).not.toContain('"type":"document"');
      expect(document, label).not.toContain("Technical structure");
      expect(document, label).not.toContain("Code · json");
    }
  });

  it("keeps a long conversation in turn order with the reading copy's own page structure", async () => {
    const prompts = [
      "First prompt fills the list with several ordinary lines.\n".repeat(20), // long: full width, flows
      "Second prompt continues without leaving the canonical path.\n".repeat(16), // over 15 lines: may split
      "Third prompt is still part of the conversation.\n".repeat(6),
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
            text: `Reply ${String(index + 1)} follows its prompt.`,
          }],
        },
      ]),
    });
    const files = await packageXml(
      await renderStructuralDocx({
        conversation,
        profile: "standard",
        title: "Page break fixture",
      }),
    );
    const document = files.get("word/document.xml") ?? "";
    const text = paragraphTexts(document).join("\n");
    // No forced page breaks, no Prompt Index, no message numbers (spec 43.7).
    expect(document).not.toMatch(/<w:br\b[^>]*w:type="page"/);
    expect(text).not.toContain("Prompt Index");
    expect(text).not.toContain("Jump to message");
    expect(document).not.toContain('w:anchor="message');
    expect(text).toContain("Blue square");
    // Four turns, in order, each with a bookmark and its prompt before its reply.
    expect([...document.matchAll(/w:name="turn-(\d+)"/gu)].map((match) => match[1])).toEqual(["1", "2", "3", "4"]);
    const order = ["TURN 1", "First prompt", "Reply 1 follows", "TURN 2", "Second prompt", "Reply 2 follows", "TURN 3", "Third prompt", "Reply 3 follows", "TURN 4", "Blue square", "Reply 4 follows"];
    const positions = order.map((marker) => text.indexOf(marker));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    // A prompt of 15 lines or fewer is not split across pages; a long one flows (spec 43.7 pagination).
    const rows = document.match(/<w:tr>[\s\S]*?<\/w:tr>/gu) ?? [];
    const cantSplit = (needle: string) => rows.find((row) => row.includes(needle))?.includes("<w:cantSplit/>");
    expect(cantSplit("Third prompt")).toBe(true);
    expect(cantSplit("Blue square")).toBe(true);
    expect(cantSplit("First prompt")).toBe(false);
    expect(cantSplit("Second prompt")).toBe(false);
  });
});
