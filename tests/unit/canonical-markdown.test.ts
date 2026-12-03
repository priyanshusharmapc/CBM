import { describe, expect, it } from "vitest";

import {
  normalizeProviderExposedConversation,
} from "../../src/domain/normalized-content.js";
import {
  CANONICAL_MARKDOWN_VERSION,
  applyMarkdownPresentationAddition,
  renderCanonicalMarkdown,
  selectCodeFence,
} from "../../src/render/canonical-markdown.js";

const SHA = "ab".repeat(32);

function conversation() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-md",
    messages: [
      {
        messageId: "m-user",
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: "Price $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# not a heading\n1. not a list",
          },
        ],
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        content: [
          {
            type: "code",
            language: "python",
            code: "print('hi')\n````\nstill code",
          },
          {
            type: "citation-reference",
            reference: {
              title: "Spec (part)",
              url: "https://example.com/a(b)",
              sourceId: "src-1",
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

describe("T032 canonical markdown serializer", () => {
  it("selects a fence longer than any backtick run without changing code", () => {
    const code = "```\ninner\n````";
    const fence = selectCodeFence(code);
    expect(fence.length).toBeGreaterThan(4);
    expect(fence.includes("`".repeat(fence.length))).toBe(true);
    const fenceConversation = normalizeProviderExposedConversation({
      conversationId: "conv-fence",
      messages: [
        {
          messageId: "m1",
          sourceRole: "assistant",
          content: [{ type: "code", language: "js", code }],
        },
      ],
    });
    // Full Fidelity keeps the code block (an assistant `code` block is tool
    // input) with a fence longer than any backtick run in it.
    const markdown = renderCanonicalMarkdown({
      conversation: fenceConversation,
      profile: "full-fidelity",
      title: "Fence",
    });
    expect(markdown).toContain(`${fence}js\n${code}\n${fence}`);
    expect(markdown).not.toContain(code.replace("inner", "INNER"));
    // Spec 05 section 43.5 N1: the reading copy leaves out code the assistant
    // ran; the conversation has no visible content, so no reply is shown.
    const reading = renderCanonicalMarkdown({
      conversation: fenceConversation,
      profile: "standard",
      title: "Fence",
    });
    expect(reading).toBe("# Fence\n\n*0 turns*\n");
  });

  it("keeps a reply's fenced code in the reading copy when no user turn precedes it", () => {
    // Assistant content before (or without) a user prompt must not be dropped
    // (spec 05 section 43.2): it sits under the "**ChatGPT**" label.
    const reading = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "conv-reply-only",
        messages: [
          {
            messageId: "m1",
            sourceRole: "assistant",
            content: [{ type: "text", text: "Intro line.\n\n```js\nconst kept = 1;\n```\n" }],
          },
        ],
      }),
      profile: "standard",
      title: "Reply only",
    });
    expect(reading.startsWith("# Reply only\n\n*0 turns*\n\n**ChatGPT**\n\n")).toBe(true);
    expect(reading).toContain("Intro line.");
    expect(reading).toMatch(/^`{3,}js\nconst kept = 1;\n`{3,}$/mu);
  });

  it("is byte-deterministic and preserves table, math, link, and code semantics", () => {
    const input = {
      conversation: conversation(),
      profile: "standard" as const,
      title: "Markdown fixture",
    };
    const first = renderCanonicalMarkdown(input);
    const second = renderCanonicalMarkdown(input);
    expect(first).toBe(second);
    expect(first.endsWith("\n")).toBe(true);
    // REQ-OUT-027 / spec 05 section 43.6: the reading copy is the title, one
    // italic header line, then "## You · N" turns and a "**ChatGPT**" reply.
    expect(first.startsWith("# Markdown fixture\n\n*1 turn*\n\n## You · 1\n")).toBe(true);
    expect(first).toContain("\n**ChatGPT**\n");
    const transcript = first.slice(first.indexOf("## You · 1"));
    // R9-02: user text is literal; pipes, dollars and line breaks survive.
    expect(transcript).toContain(
      "Price \\$5 and math \\$x^2\\$ plus \\$\\$E=mc^2\\$\\$\n\n\\| Col A \\| Col B \\|  \n\\| ---: \\| :--- \\|  \n\\| a\\\\\\|b \\| 1 \\|\n\n\\# not a heading  \n1\\. not a list",
    );
    expect(transcript).not.toContain("\n# not a heading");
    // N1: the assistant `code` block is tool input and the tool call is
    // activity; both stay out of the reading copy (kept in Full Fidelity below).
    expect(first).not.toContain("print('hi')");
    expect(first).not.toContain("still code");
    expect(first).toContain("1. [Spec (part)](<https://example.com/a(b)>)");
    expect(first).toContain("*Attachment:* notes.txt · TXT · 4 bytes");
    expect(first).not.toContain("web.run");
    for (const absent of [
      "src-1",
      "file-1",
      SHA,
      "conv-md",
      "m-user",
      "m-assistant",
      "## Prompt Index",
      "Message ID",
      "Exchange",
      "Created:",
      "Updated:",
      "Active path",
      "Provider-exposed auxiliary content",
      "### Message 1",
    ]) {
      expect(first, absent).not.toContain(absent);
    }
    expect(first).not.toContain("## Contents");
    expect(first.startsWith("---\n")).toBe(false);

    // Full Fidelity keeps every identifier, timestamp and the Prompt Index.
    const full = renderCanonicalMarkdown({ ...input, profile: "full-fidelity" });
    expect(full).toContain("## Prompt Index");
    expect(full).toContain("### Message 1");
    // Spec 05 section 43.9: one metadata line per message.
    expect(full).toContain("- Turn 1 · **User** · unknown · ID `m-user`");
    expect(full).toContain("print('hi')");
    expect(full).toContain("````\nstill code");
    expect(full).toContain("Created: unknown");
    expect(full).toContain("Updated: unknown");
    expect(full).toContain("Active path: not designated.");
    expect(full).toContain("Price $5 and math $x^2$ plus $$E=mc^2$$");
    expect(full).toContain("$x^2$");
    expect(full).toContain("$$E=mc^2$$");
    expect(full).toContain("| ---: | :--- |");
    expect(full.slice(0, full.indexOf("## Transcript"))).toContain("\n# not a heading");
    expect(full).toContain("src-1");
    expect(full).toContain(SHA);
    expect(full).toContain("web.run");
    expect(full).not.toContain("1970-");
  });

  it("renders a Canvas document body as authored Markdown while retaining technical structure", () => {
    const markdown = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "canvas-render",
        messages: [],
        nonMessageObjects: [
          {
            objectKind: "canvas",
            sourceType: "canvas",
            sourceId: "canvas-doc-1",
            title: "Canvas Board",
            rawPayload: {
              name: "Canvas Board",
              type: "document",
              content: "# Authored heading\n\n**bold body**.",
            },
          },
        ],
      }),
      profile: "full-fidelity",
      title: "Canvas fixture",
    });
    const section = markdown.slice(
      markdown.indexOf("### Canvas Board"),
    );
    // A non-message Canvas object sits under "## Non-message objects".
    expect(section).toContain("#### Authored heading");
    expect(section).toContain("**bold body**.");
    expect(section).toContain("Technical structure:");
    expect(section).toContain(
      '{"content":"# Authored heading\\n\\n**bold body**.","name":"Canvas Board","type":"document"}',
    );
  });

  it("keeps bold delimiters around inline math while preserving TeX tokens", () => {
    const markdown = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "bold-math",
        messages: [
          {
            messageId: "assistant-bold-math",
            sourceRole: "assistant",
            content: [
              {
                type: "text",
                text: "**$x^2$** and $\\mathbf{x}$",
              },
            ],
          },
        ],
      }),
      profile: "standard",
      title: "Bold math",
    });
    expect(markdown).toContain("**$x^2$** and $\\mathbf{x}$");
  });

  it("R9-02: rewrites LaTeX bracket delimiters to $$/$ so CommonMark keeps every backslash", () => {
    const math =
      "\\[\nF:\\mathbb{R}^n\\to\\mathbb{R}^n\n\\]";
    const source =
      normalizeProviderExposedConversation({
        conversationId:
          "conv-multiline-math",
        messages: [
          {
            messageId:
              "m-multiline-math",
            sourceRole: "assistant",
            content: [
              {
                type: "text",
                text:
                  "Before display math.\n" +
                  math +
                  "\nAfter display math.\n\n" +
                  "| Metric | Value |\n" +
                  "| --- | --- |\n" +
                  "| map | \\(F(x)\\) |",
              },
            ],
          },
        ],
      });

    const markdown =
      renderCanonicalMarkdown({
        conversation: source,
        profile: "standard",
        title: "Multiline math",
      });

    expect(markdown).toContain(
      "Before display math.\n$$\nF:\\mathbb{R}^n\\to\\mathbb{R}^n\n$$\nAfter display math.",
    );
    expect(markdown).not.toContain(math);
    expect(markdown).toContain(
      "| map | $F(x)$ |",
    );
  });

  it("R9-02: a pipe table typed by the user stays literal text", () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-table-math",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [
            {
              type: "text",
              text:
                "| A | B | C |\n" +
                "| :--- | ---: | :---: |\n" +
                "| a\\|b | long value | $\\alpha+\\beta$ |",
            },
          ],
        },
      ],
    });
    const markdown = renderCanonicalMarkdown({
      conversation: source,
      profile: "standard",
      title: "Table math",
    });

    const transcript = markdown.slice(markdown.indexOf("## You · 1"));
    expect(transcript).toContain(
      "\\| A \\| B \\| C \\|  \n\\| :--- \\| ---: \\| :---: \\|  \n\\| a\\\\\\|b \\| long value \\| \\$\\alpha+\\beta\\$ \\|",
    );
  });

  it("puts auxiliary events only in the full-fidelity transcript", () => {
    const full = renderCanonicalMarkdown({
      conversation: conversation(),
      profile: "full-fidelity",
      title: "Markdown fixture",
    });
    expect(full).toContain("web.run");
    expect(full).toContain('"q":"alpha"');
    expect(full).toContain("## Non-message objects");
    expect(full).toContain("canvas-1");
    expect(full).toContain("keep");
    expect(full).not.toContain(
      "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.",
    );
  });

  it("does not fabricate unresolved citation destinations", () => {
    const markdown = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "conv-cite",
        messages: [
          {
            messageId: "m1",
            sourceRole: "assistant",
            content: [
              {
                type: "citation-reference",
                reference: {
                  title: "No destination",
                  diagnostic: "missing-url",
                },
              },
            ],
          },
        ],
      }),
      profile: "standard",
      title: null,
    });
    // Spec 05 section 43.6: unresolved citations are dropped from the reading
    // copy and kept in Full Fidelity. Nothing is fabricated in either.
    expect(markdown).not.toContain("No destination");
    expect(markdown).not.toContain("missing-url");
    expect(markdown).not.toContain("](");
    expect(markdown).toContain("# conv-cite");
    expect(markdown).not.toContain("Title: unavailable");
    const full = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "conv-cite",
        messages: [
          {
            messageId: "m1",
            sourceRole: "assistant",
            content: [
              {
                type: "citation-reference",
                reference: { title: "No destination", diagnostic: "missing-url" },
              },
            ],
          },
        ],
      }),
      profile: "full-fidelity",
      title: null,
    });
    expect(full).toContain("No destination");
    expect(full).not.toContain("](");
  });

  it("adds optional presentation without removing canonical source content", () => {
    const canonical = renderCanonicalMarkdown({
      conversation: conversation(),
      profile: "standard",
      title: "Markdown fixture",
    });
    const withFrontmatter = applyMarkdownPresentationAddition(
      canonical,
      "yaml-frontmatter",
      {
        conversationId: "conv-md",
        profile: "standard",
        title: "Markdown fixture",
      },
    );
    expect(withFrontmatter.endsWith(canonical)).toBe(true);
    expect(withFrontmatter).toContain(
      'conversationId: "conv-md"',
    );
    const withToc = applyMarkdownPresentationAddition(
      canonical,
      "toc",
      {
        conversationId: "conv-md",
        profile: "standard",
        title: "Markdown fixture",
      },
    );
    expect(withToc).toContain("## Contents");
    expect(withToc).toContain(canonical.slice(canonical.indexOf("## You · 1")));
    expect(withToc).toContain("\\$x^2\\$");
    expect(withToc).toContain("- [You · 1](#you-1)");

    // Reference-style citations are a Full Fidelity presentation; the reading
    // copy always uses compact numbered Sources links (spec 05 section 43.6).
    const referenced = renderCanonicalMarkdown({
      conversation: conversation(),
      profile: "full-fidelity",
      title: "Markdown fixture",
      citationPresentation: "reference",
    });
    expect(referenced).toContain("[Spec (part)][cite-001]");
    expect(referenced).toContain(
      '[cite-001]: <https://example.com/a(b)> "Spec (part)"',
    );
    const readingReferenced = renderCanonicalMarkdown({
      conversation: conversation(),
      profile: "standard",
      title: "Markdown fixture",
      citationPresentation: "reference",
    });
    expect(readingReferenced).toBe(canonical);
    expect(CANONICAL_MARKDOWN_VERSION).toBe("t032-1");
  });

  it("OD-05 renders canmore create and update textdocs in both profiles", () => {
    const documentJson =
      '{"name":"Fake Doc","type":"document","content":"# Canvas title\\n\\nCanvas body with **bold**."}';
    const codeJson =
      '{"name":"Snippet","type":"code","content":"# not a heading\\nprint(1)","language":"python"}';
    for (const recipient of [
      "canmore.create_textdoc",
      "canmore.update_textdoc",
    ] as const) {
      for (const profile of ["standard", "full-fidelity"] as const) {
        const markdown = renderCanonicalMarkdown({
          conversation: normalizeProviderExposedConversation({
            conversationId: `canmore-${profile}`,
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
        });
        const full = profile === "full-fidelity";
        // The reading copy titles the document at H3 (turn H2 > reply H3) and
        // demotes its headings below it; Full Fidelity nests one level deeper
        // and keeps the technical structure (spec 05 sections 43.6, 43.9).
        const docHeading = full ? "#### Fake Doc" : "### Fake Doc";
        const codeHeading = full ? "#### Snippet" : "### Snippet";
        const docSection = markdown.slice(
          markdown.indexOf(docHeading),
          markdown.indexOf(codeHeading),
        );
        expect(markdown, recipient + " " + profile).toContain(docHeading);
        expect(docSection, recipient + " " + profile).toContain(
          full ? "##### Canvas title" : "#### Canvas title",
        );
        expect(docSection, recipient + " " + profile).toContain(
          "**bold**.",
        );
        const codeSection = markdown.slice(markdown.indexOf(codeHeading));
        expect(codeSection, recipient + " " + profile).toContain(
          "```python\n# not a heading\nprint(1)\n```",
        );
        expect(codeSection, recipient + " " + profile).not.toContain(
          "##### not a heading",
        );
        if (full) {
          expect(docSection, recipient + " " + profile).toContain(
            "Technical structure:",
          );
          expect(docSection, recipient + " " + profile).toContain(
            "```json\n" + documentJson + "\n```",
          );
          expect(codeSection, recipient + " " + profile).toContain(codeJson);
        } else {
          // N4: the raw tool JSON is not shown in the reading copy.
          expect(markdown, recipient + " " + profile).not.toContain(
            "Technical structure:",
          );
          expect(markdown, recipient + " " + profile).not.toContain(documentJson);
          expect(markdown, recipient + " " + profile).not.toContain(codeJson);
        }
      }
    }
  });

  it("does not retitle ordinary JSON code that is not a canmore textdoc", () => {
    const documentJson =
      '{"name":"Fake Doc","type":"document","content":"# Canvas title\\n\\nCanvas body with **bold**."}';
    const ordinary = normalizeProviderExposedConversation({
      conversationId: "ordinary-json",
      messages: [
        {
          messageId: "code",
          sourceRole: "assistant",
          sourceExtras: { recipient: "all" },
          content: [
            { type: "code", language: "json", code: documentJson },
          ],
        },
      ],
    });
    const markdown = renderCanonicalMarkdown({
      conversation: ordinary,
      profile: "full-fidelity",
      title: "Ordinary",
    });
    expect(markdown).toContain("```json\n" + documentJson + "\n```");
    expect(markdown).not.toContain("#### Fake Doc");
    expect(markdown).not.toContain("##### Canvas title");
    // N1: ordinary assistant code is tool input; the reading copy neither
    // shows it nor invents a Canvas section from it.
    const reading = renderCanonicalMarkdown({
      conversation: ordinary,
      profile: "standard",
      title: "Ordinary",
    });
    expect(reading).toBe("# Ordinary\n\n*0 turns*\n");
  });

  it("shows a Canvas artifact's object-payload body under its title in the reading copy", () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "canvas-object-payload",
      messages: [
        { messageId: "u", sourceRole: "user", content: [{ type: "text", text: "Write it" }] },
        {
          messageId: "a",
          sourceRole: "assistant",
          content: [
            {
              type: "artifact",
              artifactKind: "canvas",
              sourceType: "canvas",
              sourceId: "canvas-1",
              title: "Plan doc",
              rawPayload: { name: "Plan doc", type: "document", content: "# Goals\n\ncanvas-body-token **bold**" },
            },
          ],
        },
      ],
    });
    const reading = renderCanonicalMarkdown({ conversation: source, profile: "standard", title: "Canvas" });
    const at = reading.indexOf("### Plan doc");
    expect(at).toBeGreaterThan(0);
    expect(reading.indexOf("canvas-body-token")).toBeGreaterThan(at);
    expect(reading).toContain("**bold**");
    expect(reading).not.toContain('"content"');
    expect(reading).not.toContain("*Document:*");
  });
});
