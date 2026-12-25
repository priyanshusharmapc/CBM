import { citationReplies, TILE_URL, STONE_URL } from "../fixtures/inline-citations.js";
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
  storedAssetPaths?: ReadonlyMap<string, string>,
): MarkdownFidelityDocument[] {
  let changed = false;
  const result = (["standard", "full-fidelity"] as const).map((profile) => {
    const rendered = renderCanonicalMarkdown({
      conversation: source,
      profile,
      title: "Markdown fixture",
      ...(storedAssetPaths === undefined
        ? {}
        : {
            presentation: {
              assets: new Map(
                [...storedAssetPaths].map(([key, relpath]) => [
                  key,
                  { relpath, originalName: "notes.txt", mimeType: "text/plain", byteSize: 4, sha256: SHA },
                ]),
              ),
            },
          }),
    });
    const markdown = mutate === undefined ? rendered : mutate(rendered, profile);
    changed = changed || markdown !== rendered;
    return {
      profile,
      bytes: new TextEncoder().encode(markdown),
    };
  });
  // A negative test is only meaningful when the mutation really changes bytes
  // of the current output format (a stale search string would be a no-op).
  if (mutate !== undefined && !changed) {
    throw new Error("the mutation did not change any output byte");
  }
  return result;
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

    expect(result.checks.filter((item) => item.disposition === "fail")).toEqual([]);
    expect(result.disposition).toBe(
      "pass",
    );
    expect(result.failCount).toBe(0);

    // The same reply-only document (no "## You · N" turn heading, only the
    // "**ChatGPT**" label) must still be judged: altering its math fails.
    const readingBytes = (mutate: (markdown: string) => string) =>
      (["standard", "full-fidelity"] as const).map((profile) => {
        const markdown = renderCanonicalMarkdown({
          conversation: source,
          profile,
          title: "Live multiline math",
        });
        return {
          profile,
          bytes: new TextEncoder().encode(profile === "standard" ? mutate(markdown) : markdown),
        };
      });
    const original = renderCanonicalMarkdown({
      conversation: source,
      profile: "standard",
      title: "Live multiline math",
    });
    expect(original).toContain("$$\nF:\\mathbb{R}^n\\to\\mathbb{R}^n\n$$");
    const altered = original.replace("\\to", "\\mapsto");
    expect(altered).not.toBe(original);
    const mutated = verifyMarkdownFidelity({
      conversation: source,
      title: "Live multiline math",
      documents: readingBytes((markdown) => markdown.replace("\\to", "\\mapsto")),
    });
    expect(mutated.cleanFidelityAllowed).toBe(false);
    expect(failed("math:standard", mutated)).toBe(true);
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
      documents: documents(conversation(), (markdown) => {
        // The assistant's table is the last `| a\|b | 1 |` row in each output
        // (the user's copy of it is literal text: escaped in the reading copy,
        // earlier in Full Fidelity). Dropping the escape splits the cell.
        const row = "| a\\|b | 1 |";
        const at = markdown.lastIndexOf(row);
        return markdown.slice(0, at) + "| a|b | 1 |" + markdown.slice(at + row.length);
      }),
    });
    expect(table.cleanFidelityAllowed).toBe(false);
    expect(failed("tables:standard", table)).toBe(true);
    expect(failed("tables:full-fidelity", table)).toBe(true);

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
      // The reading copy keeps the assistant's `$x^2$` unchanged; the user's
      // copy is escaped (`\$x^2\$`) and is not matched by this search string.
      documents: documents(conversation(), (markdown, profile) =>
        profile === "standard" ? markdown.replaceAll("$x^2$", "x squared") : markdown,
      ),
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
    // Full Fidelity lists the MIME type; the reading copy (spec 05 section
    // 43.6, N4) shows a type label instead and never the MIME type or hash.
    const assetType = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown) => markdown.replaceAll("`text/plain`", "`text/html`")),
    });
    expect(failed("assets:full-fidelity", assetType)).toBe(true);
    // The reading copy must name the file: renaming the attachment card fails.
    const assetName = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown, profile) =>
        profile === "standard" ? markdown.replaceAll("notes.txt", "renamed.txt") : markdown,
      ),
    });
    expect(failed("assets:standard", assetName)).toBe(true);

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

// REQ-OUT-036 / spec 05 43.5 N1: hidden activity (here the memory tool "bio")
// must not reach the reading copy, even when its name is shorter than six
// characters, and ordinary prose that merely contains those letters must not
// be reported as a leak.
describe("REQ-OUT-036 reading copy: short hidden-activity tokens (N1)", () => {
  function bioConversation(reply: string, prompt = "Tell me about my notes") {
    return normalizeProviderExposedConversation({
      conversationId: "conv-md-bio",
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

  it("passes a reading copy whose ordinary prose contains the letters of a hidden short tool name", () => {
    const source = bioConversation(reply);
    const clean = verifyMarkdownFidelity({ conversation: source, title: "Markdown fixture", documents: documents(source) });
    expect(failed("noise:standard", clean)).toBe(false);
    expect(clean.disposition).not.toBe("fail");
  });

  it("passes when the user legitimately writes the same word as a whole word", () => {
    const source = bioConversation(reply, "Please write my bio");
    const clean = verifyMarkdownFidelity({ conversation: source, title: "Markdown fixture", documents: documents(source) });
    expect(failed("noise:standard", clean)).toBe(false);
  });

  it("fails when the hidden tool name appears as its own line in a turn (bytes change)", () => {
    const source = bioConversation(reply);
    const leaked = verifyMarkdownFidelity({
      conversation: source,
      title: "Markdown fixture",
      documents: documents(source, (markdown, profile) =>
        profile === "standard" ? `${markdown}\nbio\n` : markdown,
      ),
    });
    expect(failed("noise:standard", leaked)).toBe(true);
    expect(leaked.cleanFidelityAllowed).toBe(false);
  });

  it("fails when the hidden tool name is embedded as a whole word in a line of the reply", () => {
    const source = bioConversation(reply);
    const leaked = verifyMarkdownFidelity({
      conversation: source,
      title: "Markdown fixture",
      documents: documents(source, (markdown, profile) =>
        profile === "standard" ? markdown.replace(reply, `${reply}\n\nMemory updated: bio`) : markdown,
      ),
    });
    expect(failed("noise:standard", leaked)).toBe(true);
  });

  it("fails when a long hidden token (execution output) leaks into the reading copy", () => {
    const leaked = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: documents(conversation(), (markdown, profile) =>
        profile === "standard" ? `${markdown}\nexec-token\n` : markdown,
      ),
    });
    expect(failed("noise:standard", leaked)).toBe(true);
  });
});

// REQ-OUT-036 / spec 05 43.6: an attachment card is name, type and readable
// size. The name alone must not satisfy the verifier.
describe("REQ-OUT-036 reading copy: attachment card content", () => {
  const stored = new Map([["file-1", "Attachments/notes (1).txt"]]);
  function cardDocuments(mutate?: (markdown: string, profile: MarkdownFidelityProfile) => string) {
    const source = conversation();
    return documents(source, mutate, stored);
  }

  it("accepts the producer card and its link to the stored file", () => {
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: cardDocuments(),
      storedAssetPaths: stored,
    });
    expect(failed("assets:standard", result)).toBe(false);
  });

  it("fails a wrong type label with the original name and link intact", () => {
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: cardDocuments((markdown, profile) =>
        profile === "standard" ? markdown.replace("· TXT · 4 bytes", "· ZIP · 4 bytes") : markdown,
      ),
      storedAssetPaths: stored,
    });
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("fails a wrong readable size with the original name and link intact", () => {
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: cardDocuments((markdown, profile) =>
        profile === "standard" ? markdown.replace("· TXT · 4 bytes", "· TXT · 4.0 MB") : markdown,
      ),
      storedAssetPaths: stored,
    });
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("fails an attachment card that lost its details entirely", () => {
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: cardDocuments((markdown, profile) =>
        profile === "standard" ? markdown.replace(" · TXT · 4 bytes", "") : markdown,
      ),
      storedAssetPaths: stored,
    });
    expect(failed("assets:standard", result)).toBe(true);
  });

  it("fails a card that no longer links to its stored file", () => {
    const result = verifyMarkdownFidelity({
      conversation: conversation(),
      title: "Markdown fixture",
      documents: cardDocuments((markdown, profile) =>
        profile === "standard" ? markdown.replace("Attachments/notes%20(1).txt", "Attachments/elsewhere.txt") : markdown,
      ),
      storedAssetPaths: stored,
    });
    expect(failed("assets:standard", result)).toBe(true);
  });
});

describe("Canvas code turn content and image chrome noise", () => {
  it("passes turn-content:standard for an active-path Canvas code message fenced in Markdown", () => {
    const codeJson = JSON.stringify({
      name: "Snippet",
      type: "code",
      content: "# not a heading\nprint(1)",
      language: "python",
    });
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-canvas-code",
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
          content: [{ type: "text", text: "Show the canvas" }],
        },
        {
          messageId: "m-canvas",
          sourceRole: "assistant",
          sourceExtras: { sourceNodeId: "node-b", recipient: "canmore.create_textdoc" },
          content: [{ type: "code", language: "json", code: codeJson }],
        },
      ],
    });
    const result = verifyMarkdownFidelity({
      conversation: source,
      title: "Canvas code",
      documents: documents(source),
    });
    expect(failed("turn-content:standard", result)).toBe(false);
  });

  it("does not treat ChatGPT or Generated image chrome as hidden-activity noise", () => {
    const source = normalizeProviderExposedConversation({
      conversationId: "conv-image-chrome",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [{ type: "text", text: "Draw a picture" }],
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            { type: "execution-output", output: "ChatGPT\nGenerated", stream: "stdout", exitCode: 0 },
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
            { type: "text", text: "Here is the picture." },
          ],
        },
      ],
    });
    const result = verifyMarkdownFidelity({
      conversation: source,
      title: "Image chrome",
      documents: documents(source),
    });
    expect(failed("noise:standard", result)).toBe(false);
    expect(result.checks.find((item) => item.id === "noise:standard")?.detail ?? "").not.toContain("hidden activity");
  });
});

// REQ-OUT-036 / spec 05 43.9: Full Fidelity shows both numbers (Message and
// Turn) and appends the alternate branches. The reading copies' turn numbers
// and the appendix must be asserted, not inferred.
describe("REQ-OUT-036 Full Fidelity: message and turn numbers and the branch appendix", () => {
  function branching() {
    const node = (id: string, parent: string | null, children: string[]) => ({
      sourceNodeId: id,
      parentNodeId: parent,
      childNodeIds: children,
    });
    return normalizeProviderExposedConversation({
      conversationId: "conv-branches",
      sourceExtras: {
        branchTree: { currentNodeId: "n4", activePathNodeIds: ["n1", "n2", "n3", "n4"] },
      },
      messages: [
        { messageId: "m-u1", sourceRole: "user", sourceExtras: node("n1", null, ["n2", "n5"]), content: [{ type: "text", text: "First question" }] },
        { messageId: "m-a1", sourceRole: "assistant", sourceExtras: node("n2", "n1", ["n3"]), content: [{ type: "text", text: "First answer" }] },
        { messageId: "m-u2", sourceRole: "user", sourceExtras: node("n3", "n2", ["n4", "n7"]), content: [{ type: "text", text: "Second question" }] },
        { messageId: "m-a2", sourceRole: "assistant", sourceExtras: node("n4", "n3", []), content: [{ type: "text", text: "Second answer" }] },
        { messageId: "m-alt1", sourceRole: "assistant", sourceExtras: node("n5", "n1", ["n6"]), content: [{ type: "text", text: "Regenerated first answer" }] },
        { messageId: "m-alt2", sourceRole: "user", sourceExtras: node("n6", "n5", []), content: [{ type: "text", text: "Follow-up on the regenerated answer" }] },
        { messageId: "m-alt3", sourceRole: "user", sourceExtras: node("n7", "n3", []), content: [{ type: "text", text: "Edited second question" }] },
      ],
    });
  }
  const run = (mutate?: (markdown: string, profile: MarkdownFidelityProfile) => string) => {
    const source = branching();
    return verifyMarkdownFidelity({ conversation: source, title: "Markdown fixture", documents: documents(source, mutate) });
  };
  const fullFidelity = (change: (markdown: string) => string) => (markdown: string, profile: MarkdownFidelityProfile) =>
    profile === "full-fidelity" ? change(markdown) : markdown;

  it("accepts the producer output: numbers agree and the appendix lists both branches", () => {
    const clean = run();
    expect(failed("numbers:full-fidelity", clean)).toBe(false);
    expect(failed("branches:full-fidelity", clean)).toBe(false);
    expect(clean.disposition).toBe("pass");
    const markdown = new TextDecoder().decode(documents(branching())[1]?.bytes);
    expect(markdown).toContain("### Branch 1 · regenerated reply after Message 1");
    expect(markdown).toContain("#### Branch 1 · 2");
    expect(markdown).toContain("### Branch 2 · edited prompt after Message 3");
  });

  it("fails a wrong Turn number on a transcript message", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("- Turn 2 · **User**", "- Turn 7 · **User**")));
    expect(failed("numbers:full-fidelity", result)).toBe(true);
  });

  it("fails a wrong Turn number in the Prompt Index", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("### Turn 2 · [Message 3]", "### Turn 9 · [Message 3]")));
    expect(failed("numbers:full-fidelity", result)).toBe(true);
  });

  it("fails a Prompt Index entry that pairs the turn with the wrong message number", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("### Turn 2 · [Message 3](#message-3)", "### Turn 2 · [Message 4](#message-3)")));
    expect(failed("numbers:full-fidelity", result)).toBe(true);
  });

  it("fails a branch attached to the wrong point of the active path", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("regenerated reply after Message 1", "regenerated reply after Message 2")));
    expect(failed("branches:full-fidelity", result)).toBe(true);
  });

  it("fails a branch of the wrong kind", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("### Branch 2 · edited prompt", "### Branch 2 · regenerated reply")));
    expect(failed("branches:full-fidelity", result)).toBe(true);
  });

  it("fails branch message numbering that does not run 1..k inside its branch", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("#### Branch 1 · 2", "#### Branch 1 · 5")));
    expect(failed("branches:full-fidelity", result)).toBe(true);
  });

  it("fails branch numbers out of sequence", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("### Branch 2 · edited prompt", "### Branch 4 · edited prompt")));
    expect(failed("branches:full-fidelity", result)).toBe(true);
  });

  it("fails when the appendix is dropped from a conversation that has branches", () => {
    const result = run(fullFidelity((markdown) => markdown.replace("## Other versions", "## Others")));
    expect(failed("branches:full-fidelity", result)).toBe(true);
  });

  it("fails an appendix invented for a conversation without alternate branches", () => {
    const source = conversation();
    const result = verifyMarkdownFidelity({
      conversation: source,
      title: "Markdown fixture",
      documents: documents(source, (markdown, profile) =>
        profile === "full-fidelity" ? `${markdown}\n## Other versions\n\n### Branch 1 · edited prompt at the start of the conversation\n` : markdown,
      ),
    });
    expect(failed("branches:full-fidelity", result)).toBe(true);
  });
});

// REQ-OUT-028/036 (spec 05 43.6): the reading copy states every visible
// prompt and reply under turns 1..N, in order.
describe("REQ-OUT-036 reading copy: complete visible content under turns 1..N", () => {
  function twoTurns() {
    return normalizeProviderExposedConversation({
      conversationId: "conv-two-turns",
      messages: [
        { messageId: "m-u1", sourceRole: "user", content: [{ type: "text", text: "Alpha prompt text" }] },
        { messageId: "m-a1", sourceRole: "assistant", content: [{ type: "text", text: "Alpha reply paragraph one.\n\nAlpha reply paragraph two." }] },
        { messageId: "m-u2", sourceRole: "user", content: [{ type: "text", text: "Beta prompt text" }] },
        { messageId: "m-a2", sourceRole: "assistant", content: [{ type: "text", text: "Beta reply paragraph." }] },
      ],
    });
  }
  const run = (mutate: (markdown: string) => string) => {
    const source = twoTurns();
    return verifyMarkdownFidelity({
      conversation: source,
      title: "Markdown fixture",
      documents: documents(source, (markdown, profile) => (profile === "standard" ? mutate(markdown) : markdown)),
    });
  };

  it("accepts the producer output", () => {
    const source = twoTurns();
    const clean = verifyMarkdownFidelity({ conversation: source, title: "Markdown fixture", documents: documents(source) });
    expect(clean.disposition).toBe("pass");
  });

  it("fails a renumbered turn (gap in 1..N)", () => {
    expect(failed("messages:standard", run((markdown) => markdown.replace("## You · 2", "## You · 3")))).toBe(true);
  });

  it("fails a duplicated turn number", () => {
    expect(failed("messages:standard", run((markdown) => markdown.replace("## You · 2", "## You · 1")))).toBe(true);
  });

  it("fails turns that are out of order", () => {
    const swapped = run((markdown) =>
      markdown.replace("## You · 1", "## You · TMP").replace("## You · 2", "## You · 1").replace("## You · TMP", "## You · 2"),
    );
    expect(failed("messages:standard", swapped)).toBe(true);
  });

  it("fails a dropped reply paragraph", () => {
    expect(run((markdown) => markdown.replace("Alpha reply paragraph two.", "")).cleanFidelityAllowed).toBe(false);
  });

  it("fails a truncated prompt", () => {
    expect(run((markdown) => markdown.replace("Beta prompt text", "Beta prompt")).cleanFidelityAllowed).toBe(false);
  });

  it("fails prompts swapped between turns", () => {
    const swapped = run((markdown) =>
      markdown.replace("Alpha prompt text", "TMP").replace("Beta prompt text", "Alpha prompt text").replace("TMP", "Beta prompt text"),
    );
    expect(swapped.cleanFidelityAllowed).toBe(false);
  });

  it("fails a reply moved under the other turn", () => {
    const swapped = run((markdown) =>
      markdown.replace("Beta reply paragraph.", "TMP").replace("Alpha reply paragraph one.", "Beta reply paragraph.").replace("TMP", "Alpha reply paragraph one."),
    );
    expect(swapped.cleanFidelityAllowed).toBe(false);
  });
});

describe("Standard inline citation readback", () => {
  const source = citationReplies();
  const verify = (change?: (markdown: string) => string) => verifyMarkdownFidelity({
    conversation: source,
    title: "Markdown fixture",
    documents: documents(source, change === undefined ? undefined : (markdown, profile) =>
      profile === "standard" ? change(markdown) : markdown),
  });
  const marker = "[\\[1\\]](" + TILE_URL + ")";

  it("accepts two correctly cited messages in one turn", () => {
    expect(verify().checks.filter((entry) => entry.disposition !== "pass")).toEqual([]);
  });

  it.each([
    ["removed", (markdown: string) => markdown.replace(marker, "")],
    ["moved", (markdown: string) => markdown.replace(marker, "").replace("sentence follows.", "sentence follows" + marker + ".")],
    ["renumbered", (markdown: string) => markdown.replace(marker, marker.replace("1", "2"))],
    ["retargeted", (markdown: string) => markdown.replace(marker, marker.replace(TILE_URL, STONE_URL))],
    ["merged lists", (markdown: string) => markdown
      .replace("*Sources*\n\n1. [Tile inventory](" + TILE_URL + ")\n\n", "")
      .replace("1. [Stone inventory](" + STONE_URL + ")",
        "1. [Tile inventory](" + TILE_URL + ")\n2. [Stone inventory](" + STONE_URL + ")")],
  ] as const)("rejects %s even when both source rows survive", (_name, mutate) => {
    const result = verify(mutate);
    expect(failed("citations:standard", result)).toBe(true);
    expect(result.cleanFidelityAllowed).toBe(false);
  });
});
