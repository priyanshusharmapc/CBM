import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  MARKDOWN_PARSER_PACKAGES,
  verifyMarkdownFidelity,
  type MarkdownFidelityDocument,
  type MarkdownFidelityProfile,
} from "../../src/verify/markdown-fidelity-verifier.js";

const SHA = "ab".repeat(32);
const REPORT_CODE = "print('keep')\n````\nstill report code";

function conversation() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-md",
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
            text: "Price $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |\n\n# not a heading\n1. not a list",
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
            // R9: tables and math are assistant Markdown; the same text typed
            // by the user (above) is literal.
            type: "text",
            text: "Price $5 and math $x^2$ plus $$E=mc^2$$\n\n| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |",
          },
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
            type: "citation-reference",
            reference: {
              title: "No destination",
              diagnostic: "missing-url",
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
            type: "deep-research",
            title: "Report title",
            content:
              "## Findings heading\n\n| Keep | Col |\n| --- | --- |\n| cell-keep | 1 |\n\n`````python\n" +
              REPORT_CODE +
              "\n`````\n\nBody sentence stays whole.",
            sources: [
              {
                title: "Research source",
                url: "https://example.com/research",
                sourceId: "src-research",
              },
            ],
            rawPayload: {
              activity: [{ note: "activity-token" }],
              search_activity: { query: "search-activity-token" },
            },
          },
          {
            type: "tool-call",
            toolName: "web.run",
            callId: "call-1",
            arguments: { q: "alpha" },
          },
          {
            type: "execution-output",
            output: "exec-token",
            stream: "stdout",
            exitCode: 0,
          },
          {
            type: "reasoning-summary",
            exposure: "provider-exposed",
            summary: "exposed reasoning summary token",
            metadata: { kind: "provider-visible" },
          },
          {
            type: "artifact",
            artifactKind: "canvas",
            sourceType: "canvas",
            sourceId: "canvas-9",
            title: "Canvas title",
            rawPayload: { body: "artifact-body-token" },
          },
          {
            type: "unknown",
            sourceType: "future_widget",
            raw: { detail: "unknown-detail-token" },
          },
        ],
      },
      {
        messageId: "m-tail",
        sourceRole: "user",
        sourceExtras: { sourceNodeId: "node-b" },
        content: [{ type: "text", text: "trailing prompt stays whole" }],
      },
    ],
    nonMessageObjects: [
      {
        objectKind: "canvas",
        sourceType: "canvas",
        sourceId: "canvas-object",
        title: "Board",
        rawPayload: { body: "keep-object" },
      },
    ],
  });
}

function documents(
  source = conversation(),
  mutate?: (markdown: string, profile: MarkdownFidelityProfile) => string,
): MarkdownFidelityDocument[] {
  return (["standard", "full-fidelity"] as const).map((profile) => {
    const rendered = renderCanonicalMarkdown({
      conversation: source,
      profile,
      title: "Markdown fixture",
    });
    const markdown = mutate === undefined ? rendered : mutate(rendered, profile);
    return {
      profile,
      bytes: new TextEncoder().encode(markdown),
    };
  });
}

function failed(id: string, result: ReturnType<typeof verifyMarkdownFidelity>): boolean {
  return result.checks.some((item) => item.id === id && item.disposition === "fail");
}

describe("T039 independent markdown fidelity verifier", () => {
  it("does not import the markdown producer", () => {
    const source = readFileSync(
      new URL("../../src/verify/markdown-fidelity-verifier.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toMatch(/from\s+["'][^"']*render\//);
    expect(source).not.toContain("renderCanonicalMarkdown");
    expect(source).not.toContain("projectHumanReadablePath");
    expect(source).not.toContain("canonical-markdown");
    expect(source).toContain("remark-parse");
    expect(source).toContain("remark-gfm");
    expect(source).toContain("unified");
    expect(source).not.toContain("mammoth");
    expect(source).not.toContain("docx-preview");
  });

  it("parses producer markdown and compares the tree to normalized evidence", () => {
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(),
    });
    expect(result.verifier).toBe("T039");
    expect(result.independentOfProducer).toBe(true);
    expect(result.producerSuccessIsVerifierSuccess).toBe(false);
    expect(result.docxPackageVerifierImplemented).toBe(false);
    expect(result.completionAuthority).toBe(false);
    expect(result.parser).toBe("unified/remark-parse+remark-gfm");
    expect(result.parserPackages).toEqual(MARKDOWN_PARSER_PACKAGES);
    expect(result.disposition).toBe("pass");
    expect(result.cleanFidelityAllowed).toBe(true);
    expect(result.failCount).toBe(0);
    expect(result.checks.find((item) => item.id === "active-path:standard")?.detail)
      .toContain("off-path");
  });

  it("accepts the live-shaped multiline bracketed math span without weakening independent parsing", () => {
    const math =
      "\\[\nF:\\mathbb{R}^n\\to\\mathbb{R}^n\n\\]";
    const source =
      normalizeProviderExposedConversation({
        conversationId:
          "conv-live-multiline-math",
        messages: [
          {
            messageId:
              "m-live-multiline-math",
            sourceRole: "assistant",
            content: [
              {
                type: "text",
                text:
                  "A theorem statement follows.\n" +
                  math +
                  "\n\n" +
                  "1. Preserve this numbered source line.\n" +
                  "- Preserve this source bullet.",
              },
            ],
          },
        ],
      });

    const result =
      verifyMarkdownFidelity({
        conversation: source,
        title: "Live multiline math",
        documents: (
          [
            "standard",
            "full-fidelity",
          ] as const
        ).map((profile) => ({
          profile,
          bytes:
            new TextEncoder().encode(
              renderCanonicalMarkdown({
                conversation: source,
                profile,
                title:
                  "Live multiline math",
              }),
            ),
        })),
      });

    expect(result.disposition).toBe(
      "pass",
    );
    expect(result.failCount).toBe(0);
  });

  it("detects a shortened fence, a broken table, a replaced link, and dropped math", () => {
    const fence = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) =>
        markdown.replaceAll("`````python", "```python").replaceAll("\n`````\n", "\n```\n"),
      ),
    });
    expect(fence.cleanFidelityAllowed).toBe(false);
    expect(failed("fences:full-fidelity", fence) || failed("fences:standard", fence)).toBe(true);

    const table = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) =>
        markdown.replace(/((?:- Role: Assistant|### ChatGPT · #\d+)[\s\S]*?)\| a\\\|b \| 1 \|/u, "$1| a|b | 1 |"),
      ),
    });
    expect(table.cleanFidelityAllowed).toBe(false);
    expect(failed("tables:standard", table)).toBe(true);

    const link = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) =>
        markdown.replaceAll("https://example.com/a(b)", "https://example.com/forged"),
      ),
    });
    expect(link.cleanFidelityAllowed).toBe(false);
    expect(failed("links:standard", link)).toBe(true);

    const math = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown, profile) => {
        if (profile !== "standard") {
          return markdown;
        }
        const at = markdown.indexOf("## Transcript");
        return markdown.slice(0, at).replaceAll("$x^2$", "x squared") +
          markdown.slice(at).replaceAll("$x^2$", "x squared");
      }),
    });
    expect(math.cleanFidelityAllowed).toBe(false);
    expect(failed("math:standard", math)).toBe(true);
  });

  it("preserves LaTeX backslashes for parenthesized and bracketed math through Markdown parsing", () => {
    const source = normalizeProviderExposedConversation({
      conversationId:
        "conv-backslash-math",
      messages: [
        {
          messageId:
            "m-user-backslash-math",
          sourceRole: "user",
          content: [
            {
              type: "text",
              text:
                "Inline \\(x_1 + \\alpha + \\{y\\}\\) and display \\[E = mc^2 + \\beta\\] plus dollar $z\\_1 + \\gamma$.",
            },
          ],
        },
      ],
    });

    const result = verifyMarkdownFidelity({
      conversation: source,
      title: "Backslash math",
      documents: (
        ["standard", "full-fidelity"] as const
      ).map((profile) => ({
        profile,
        bytes:
          new TextEncoder().encode(
            renderCanonicalMarkdown({
              conversation: source,
              profile,
              title:
                "Backslash math",
            }),
          ),
      })),
    });

    expect(result.disposition).toBe(
      "pass",
    );
    expect(
      result.cleanFidelityAllowed,
    ).toBe(true);
    expect(
      failed(
        "math:standard",
        result,
      ),
    ).toBe(false);
    expect(
      failed(
        "math:full-fidelity",
        result,
      ),
    ).toBe(false);
    expect(
      failed(
        "round-trip:standard",
        result,
      ),
    ).toBe(false);
    expect(
      failed(
        "round-trip:full-fidelity",
        result,
      ),
    ).toBe(false);
  });

  it("accepts intact GFM tables containing escaped pipes and inline math", () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-table-math",
      messages: [
        {
          messageId: "m-user-table",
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

    const result = verifyMarkdownFidelity({
      conversation: source,
      title: "Table math",
      documents: (
        ["standard", "full-fidelity"] as const
      ).map((profile) => ({
        profile,
        bytes: new TextEncoder().encode(
          renderCanonicalMarkdown({
            conversation: source,
            profile,
            title: "Table math",
          }),
        ),
      })),
    });

    expect(result.disposition).toBe("pass");
    expect(result.cleanFidelityAllowed).toBe(true);
    expect(
      failed("tables:standard", result),
    ).toBe(false);
    expect(
      failed("tables:full-fidelity", result),
    ).toBe(false);
  });

  it("detects dropped assets, artifacts, and full-fidelity auxiliary content", () => {
    const asset = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) => markdown.replaceAll(SHA, "0".repeat(64))),
    });
    expect(failed("assets:full-fidelity", asset)).toBe(true);
    // REQ-OUT-027: the reading copy names the file and its type, not its hash.
    const assetType = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) => markdown.replaceAll("`text/plain`", "`text/html`")),
    });
    expect(failed("assets:standard", assetType)).toBe(true);

    const artifact = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown, profile) =>
        profile === "full-fidelity"
          ? markdown.replace("artifact-body-token", "changed-token")
          : markdown,
      ),
    });
    expect(failed("artifacts:full-fidelity", artifact)).toBe(true);

    const auxiliary = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown, profile) =>
        profile === "full-fidelity"
          ? markdown.replaceAll("web.run", "renamed.tool")
          : markdown,
      ),
    });
    expect(failed("auxiliary:full-fidelity", auxiliary)).toBe(true);
    expect(auxiliary.checks.find((item) => item.id === "auxiliary:standard")?.disposition)
      .toBe("pass");
  });

  it("fails when an off-path message id is inserted or the prompt text is truncated", () => {
    const offPath = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) =>
        `${markdown}\n\n\`m-offpath\`\n`,
      ),
    });
    expect(failed("active-path:standard", offPath)).toBe(true);

    const truncated = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) =>
        markdown.replace("trailing prompt stays whole", "trailing prompt stays"),
      ),
    });
    expect(failed("prompts:full-fidelity", truncated)).toBe(true);
    // REQ-OUT-027: the reading copy has no Prompt Index; the prompt itself
    // must still be complete.
    expect(failed("plain-text:standard", truncated)).toBe(true);
  });

  it("does not treat a self-identical mutated string as fidelity", () => {
    const mutated = documents(conversation(), (markdown) =>
      markdown.replace("Body sentence stays whole.", "Body sentence was shortened."),
    );
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: mutated,
    });
    expect(result.cleanFidelityAllowed).toBe(false);
    expect(failed("auxiliary:standard", result)).toBe(true);
    expect(mutated[0]?.bytes).not.toBeUndefined();
  });
});

describe("R8 deep-research title check (mutation gap)", () => {
  it("fails standard auxiliary when the deep research title is removed", () => {
    let hits = 0;
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown, profile) => {
        if (profile !== "standard") return markdown;
        hits = markdown.split("Report title").length - 1;
        return markdown.replaceAll("Report title", "Renamed heading");
      }),
    });
    expect(hits).toBeGreaterThan(0);
    const check = result.checks.find((item) => item.id === "auxiliary:standard");
    expect(check?.disposition).toBe("fail");
    expect(check?.detail).toContain("deep research title is missing");
  });
});
