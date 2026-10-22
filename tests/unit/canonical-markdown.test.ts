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
    const markdown = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "conv-fence",
        messages: [
          {
            messageId: "m1",
            sourceRole: "assistant",
            content: [{ type: "code", language: "js", code }],
          },
        ],
      }),
      profile: "standard",
      title: "Fence",
    });
    expect(markdown).toContain(`${fence}js\n${code}\n${fence}`);
    expect(markdown).not.toContain(code.replace("inner", "INNER"));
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
    expect(first).toContain("$x^2$");
    expect(first).toContain("$$E=mc^2$$");
    expect(first).toContain("Price $5");
    expect(first).toContain("| ---: | :--- |");
    const transcript = first.slice(first.indexOf("## Transcript"));
    // R9-02: user text is literal; pipes, dollars and line breaks survive.
    expect(transcript).toContain(
      "Price \\$5 and math \\$x^2\\$ plus \\$\\$E=mc^2\\$\\$\n\n\\| Col A \\| Col B \\|\\\n\\| ---: \\| :--- \\|\\\n\\| a\\\\\\|b \\| 1 \\|\n\n\\# not a heading\\\n1\\. not a list",
    );
    expect(transcript).not.toContain("\n# not a heading");
    expect(transcript).toContain("\\# not a heading");
    expect(first.slice(0, first.indexOf("## Transcript"))).toContain("\n# not a heading");
    expect(first).toContain("1\\. not a list");
    expect(first).toContain("print('hi')");
    expect(first).toContain("````\nstill code");
    expect(first).toContain("[Spec (part)](<https://example.com/a(b)>)");
    expect(first).toContain("src-1");
    expect(first).toContain("notes.txt");
    expect(first).toContain(SHA);
    expect(first).not.toContain("web.run");
    expect(first).toContain(
      "Provider-exposed auxiliary content for this message is preserved in the Full Fidelity transcript.",
    );
    expect(first).not.toContain("## Contents");
    expect(first.startsWith("---\n")).toBe(false);
    expect(first).toContain("## Prompt Index");
    expect(first).toContain("Message Number: 1");
    expect(first).toContain("Exchange Number: 1");
    expect(first).toContain("Created: unknown");
    expect(first).toContain("Updated: unknown");
    expect(first).toContain("Active path: not designated.");
    expect(first).toContain("Price $5 and math $x^2$ plus $$E=mc^2$$");
    expect(first).not.toContain("1970-");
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

    const transcript = markdown.slice(markdown.indexOf("## Transcript"));
    expect(transcript).toContain(
      "\\| A \\| B \\| C \\|\\\n\\| :--- \\| ---: \\| :---: \\|\\\n\\| a\\\\\\|b \\| long value \\| \\$\\\\alpha+\\\\beta\\$ \\|",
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
    expect(markdown).toContain("No destination");
    expect(markdown).toContain("missing-url");
    expect(markdown).not.toContain("](");
    expect(markdown).toContain("# conv-cite");
    expect(markdown).toContain("Title: unavailable");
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
    expect(withToc).toContain(canonical.slice(canonical.indexOf("## Transcript")));
    expect(withToc).toContain("$x^2$");
    expect(withToc).toContain("print('hi')");

    const referenced = renderCanonicalMarkdown({
      conversation: conversation(),
      profile: "standard",
      title: "Markdown fixture",
      citationPresentation: "reference",
    });
    expect(referenced).toContain("[Spec (part)][cite-001]");
    expect(referenced).toContain(
      '[cite-001]: <https://example.com/a(b)> "Spec (part)"',
    );
    expect(referenced).toContain("src-1");
    expect(CANONICAL_MARKDOWN_VERSION).toBe("t032-1");
  });
});
