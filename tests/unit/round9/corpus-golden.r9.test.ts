// Round 9 golden corpus: the synthetic conversation in
// tests/fixtures/round9/corpus-raw.json goes through the real normalizer and
// baseline renderers for both profiles; Markdown, its GFM rendering and the
// DOCX paragraph view must match the reviewed goldens byte for byte, and the
// three independent verifiers must accept the outputs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderCorpus, GOLDEN_DIR } from "../../fixtures/round9/corpus.js";
import { goldenFiles } from "../../fixtures/round9/golden-files.js";
import { verifyMarkdownFidelity } from "../../../src/verify/markdown-fidelity-verifier.js";
import { verifyDocxPackage } from "../../../src/verify/docx-package-verifier.js";
import { verifyCoreSourceOutput } from "../../../src/verify/core-source-output-verifier.js";

const rendered = renderCorpus();

describe("R9 synthetic corpus goldens", () => {
  it("every golden file matches exactly (Markdown, GFM HTML, DOCX paragraphs, hashes)", async () => {
    const { baseline } = await rendered;
    const files = await goldenFiles(baseline);
    expect(files.map(([name]) => name)).toEqual([
      "Conversation.md",
      "Conversation.md.gfm.html",
      "Conversation - Full Fidelity.md",
      "Conversation - Full Fidelity.md.gfm.html",
      "Conversation.docx.paragraphs.txt",
      "hashes.json",
    ].sort((a, b) => files.findIndex(([n]) => n === a) - files.findIndex(([n]) => n === b)));
    // Output Set v2 (spec 05 s43.1): the retired Full Fidelity DOCX has no golden.
    expect(files.some(([name]) => name.includes("Full Fidelity.docx"))).toBe(false);
    for (const [name, text] of files) {
      expect(text, name).toBe(readFileSync(`${GOLDEN_DIR}${name}`, "utf8"));
    }
  });

  it("markdown, docx and core verifiers accept the corpus outputs", async () => {
    const { baseline, title } = await rendered;
    const md = baseline.artifacts
      .filter((artifact) => artifact.kind === "markdown-transcript")
      .map((artifact) => ({ profile: /Full/u.test(artifact.relativePath) ? "full-fidelity" as const : "standard" as const, bytes: artifact.bytes }));
    const docx = baseline.artifacts
      .filter((artifact) => artifact.kind === "docx-transcript")
      .map((artifact) => ({ profile: /Full/u.test(artifact.relativePath) ? "full-fidelity" as const : "standard" as const, bytes: artifact.bytes }));
    const markdown = verifyMarkdownFidelity({ conversation: baseline.normalized, title, documents: md });
    expect(markdown.checks.filter((check) => check.disposition !== "pass")).toEqual([]);
    const word = await verifyDocxPackage({ conversation: baseline.normalized, title, documents: docx });
    expect(word.checks.filter((check) => check.disposition !== "pass")).toEqual([]);
    const core = await verifyCoreSourceOutput({
      artifacts: baseline.artifacts.map((artifact) => ({ relativePath: artifact.relativePath, bytes: artifact.bytes })),
      sourceCompleteness: null,
    });
    expect(core.checks.filter((check) => check.disposition !== "pass").map((check) => check.id)).toEqual(["source-completeness"]);
  });

  it("R9-02/R9-19/R9-21 exact Markdown lines for the riskiest constructs", async () => {
    const { baseline } = await rendered;
    const text = new TextDecoder().decode(baseline.artifacts.find((artifact) => artifact.relativePath === "Conversation - Full Fidelity.md")!.bytes);
    for (const line of [
      "Currency: it costs \\$5 and \\$10 (not math). Inline math $a_i^2 + b_{j}$ and $e^{i\\pi}+1=0$.",
      "$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$",
      "| a \\| pipe | **b** | 3.14 | `x|y` |",
      "HTML-looking text: &lt;div class=\"x\">not html&lt;/div>, &lt;script>alert(1)&lt;/script>, a < b > c, x&lt;y.",
      "Footnote reference[^m3-1].\n\n[^m3-1]: The footnote text.",
      "Citation marker: see the source \\[cite: turn0search0, turn0news3\\] for details.",
      "```js\n// unterminated fence at end of message\nconsole.log(\"still code\");\n```",
      "\\*\\*not bold\\*\\* \\_not italic\\_ \\# not heading\\",
      "&#160;&#160;\\- two leading spaces keep\\",
      "**Audio transcription**\n\n**Audio asset**",
      "- Stored file: [fake-diagram.png](Attachments/fake-diagram.png)",
    ]) {
      expect(text, line).toContain(line);
    }
    // Spec 05 s43.9: the edited-away prompt is an alternate branch. It is
    // absent from the transcript and present only in the "Other versions"
    // appendix; the reading copy never shows it.
    const appendixStart = text.indexOf("\n## Other versions\n");
    expect(appendixStart).toBeGreaterThan(0);
    expect(text.slice(0, appendixStart)).not.toContain("Original question (edited away)");
    expect(text.slice(appendixStart)).toContain("Original question (edited away)");
    const reading = new TextDecoder().decode(baseline.artifacts.find((artifact) => artifact.relativePath === "Conversation.md")!.bytes);
    expect(reading).toContain("Final answer with a citation[\\[1\\]](https://example.com/source) and a table:");
    expect(reading).toContain("*Sources*\n\n1. [Example Source](https://example.com/source)");
    expect(reading).toContain("Citation marker: see the source for details.");
    expect(reading).not.toContain("Original question (edited away)");
    expect(reading).not.toContain("Other versions");
  });
});
