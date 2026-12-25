import { describe, expect, it } from "vitest";
import { normalizeProviderConversationRecord } from "../../src/ingest/official-export.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import { verifyCandidateDerivatives, allRequiredVerificationPassed } from "../../src/application/downstream-regeneration.js";
import { prepareProviderMarkdown, maskMath } from "../../src/render/provider-markdown.js";

const opts = {
  sourcePath: "live",
  sourceRef: "p26",
  sourceFormat: "fixture",
  producerType: "fixture",
  producerId: "p26",
  catalog: [],
} as const;

describe("indented JSX/XML code block round-trip", () => {
  it("preserves CommonMark indented code blocks verbatim across MD, Full Fidelity MD, DOCX, and T038/T039/T040", async () => {
    const jsxReply = [
      "## Card List: Fake title",
      "",
      "Intro paragraph.",
      "",
      '<Group gap="md" wrap={false}>',
      '  <Card pad="sm">',
      '    <Badge tone="neutral" label="ok"/>',
      '    <Box gap="xs">',
      "      **Heading One**",
      "",
      '      <Tag color="blue" size="sm">Label One</Tag>',
      "",
      "      Detail line with fake.example (v1.0) text.",
      "    </Box>",
      "  </Card>",
      '  <Divider/>',
      '  <Card pad="sm">',
      '    <Badge tone="neutral"/>',
      '    <Box gap="xs">',
      "      **Heading Two**",
      "",
      "      Detail line two with `C:\\fake\\path` text.",
      "    </Box>",
      "  </Card>",
      '  <Divider/>',
      '  <Card pad="sm">',
      '    <Badge tone="neutral"/>',
      '    <Box gap="xs">',
      "      **Heading Three**",
      "",
      "      Detail line three.",
      "    </Box>",
      "  </Card>",
      "</Group>",
    ].join("\n");

    const rec = {
      id: "conv-indented-jsx",
      conversation_id: "conv-indented-jsx",
      title: "Fake JSX card",
      create_time: 1,
      update_time: 2,
      current_node: "a1",
      mapping: {
        root: { id: "root", parent: null, children: ["u1"], message: null },
        u1: {
          id: "u1",
          parent: "root",
          children: ["a1"],
          message: {
            id: "m-u1",
            author: { role: "user" },
            create_time: 2,
            content: { content_type: "text", parts: ["Show layout"] },
          },
        },
        a1: {
          id: "a1",
          parent: "u1",
          children: [],
          message: {
            id: "m-a1",
            author: { role: "assistant" },
            create_time: 3,
            recipient: "all",
            content: { content_type: "text", parts: [jsxReply] },
          },
        },
      },
    };
    const candidate = normalizeProviderConversationRecord(rec, opts as never);
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: candidate.rawSource },
      normalized: candidate.normalized,
    });
    const verified = await verifyCandidateDerivatives(baseline, {
      trustClass: "structured-complete",
      completenessState: "COMPLETE",
      paginationProof: null,
    });
    expect(verified.core.checks.filter((c) => c.disposition === "fail")).toEqual([]);
    expect(verified.markdown.checks.filter((c) => c.disposition === "fail")).toEqual([]);
    expect(verified.docx.checks.filter((c) => c.disposition === "fail")).toEqual([]);
    expect(allRequiredVerificationPassed(verified)).toBe(true);
  });

  it("still escapes HTML in prose and list continuations while leaving top-level indented code untouched", () => {
    const sample = [
      "<Outer>",
      "  <Inner>x</Inner>",
      "",
      "    <CodeTag>keep</CodeTag>",
      "    # not-a-heading",
      "    $VAR",
      "",
      "- item",
      "",
      "    <ListHtml>escape</ListHtml>",
    ].join("\n");
    const out = prepareProviderMarkdown(sample);
    expect(out).toContain("&lt;Outer>");
    expect(out).toContain("  &lt;Inner>x&lt;/Inner>");
    expect(out).toContain("    <CodeTag>keep</CodeTag>");
    expect(out).toContain("    # not-a-heading");
    expect(out).toContain("    $VAR");
    expect(out).toContain("    &lt;ListHtml>escape&lt;/ListHtml>");

    const masked = maskMath("    $x$\n\n$y$", (tex) => `[MATH:${tex}]`);
    expect(masked).toContain("    $x$");
    expect(masked).toContain("[MATH:y]");
  });
});
