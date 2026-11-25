import {
  mkdirSync,
  writeFileSync,
} from "node:fs";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  renderCanonicalMarkdown,
} from "../../src/render/canonical-markdown.js";
import {
  renderStructuralDocx,
} from "../../src/render/structural-docx.js";
import {
  verifyMarkdownFidelity,
} from "../../src/verify/markdown-fidelity-verifier.js";
import {
  verifyDocxPackage,
} from "../../src/verify/docx-package-verifier.js";
import {
  createT050AdversarialConversation,
  T050_REQUIRED_VISUAL_MARKERS,
} from "./fixtures/t050-adversarial-conversation.js";
import {
  evaluateVisualReadability,
} from "./readability.js";

const encoder = new TextEncoder();

function emitArtifacts(input: {
  standardMarkdown: string;
  fullMarkdown: string;
  standardDocx: Uint8Array;
  fullDocx: Uint8Array;
}): void {
  const root =
    "test-results/visual/t050";
  mkdirSync(root, {
    recursive: true,
  });
  writeFileSync(
    root + "/Conversation.md",
    input.standardMarkdown,
    "utf8",
  );
  writeFileSync(
    root + "/Conversation - Full Fidelity.md",
    input.fullMarkdown,
    "utf8",
  );
  writeFileSync(
    root + "/Conversation.docx",
    input.standardDocx,
  );
  writeFileSync(
    root + "/Conversation - Full Fidelity.docx",
    input.fullDocx,
  );
}

describe("T050 semantic completeness before visual acceptance", () => {
  it("renders adversarial Markdown/DOCX locally and passes independent T039/T040 verification", async () => {
    const conversation =
      createT050AdversarialConversation();
    const title =
      "T050 Recursive Visual QA Fixture";

    const standardMarkdown =
      renderCanonicalMarkdown({
        conversation,
        profile: "standard",
        title,
      });
    const fullMarkdown =
      renderCanonicalMarkdown({
        conversation,
        profile: "full-fidelity",
        title,
      });
    const standardDocx =
      await renderStructuralDocx({
        conversation,
        profile: "standard",
        title,
      });
    const fullDocx =
      await renderStructuralDocx({
        conversation,
        profile: "full-fidelity",
        title,
      });

    const markdownVerification =
      verifyMarkdownFidelity({
        conversation,
        title,
        documents: [
          {
            profile: "standard",
            bytes: encoder.encode(
              standardMarkdown,
            ),
          },
          {
            profile: "full-fidelity",
            bytes: encoder.encode(
              fullMarkdown,
            ),
          },
        ],
      });
    const docxVerification =
      await verifyDocxPackage({
        conversation,
        title,
        documents: [
          {
            profile: "standard",
            bytes: standardDocx,
          },
          {
            profile: "full-fidelity",
            bytes: fullDocx,
          },
        ],
      });

    if (
      markdownVerification.disposition !==
      "pass"
    ) {
      throw new Error(
        "T050 Markdown fidelity failed: " +
          JSON.stringify(
            markdownVerification.checks.filter(
              (check) =>
                check.disposition !== "pass",
            ),
          ),
      );
    }
    expect(
      markdownVerification.cleanFidelityAllowed,
    ).toBe(true);
    if (
      docxVerification.disposition !== "pass"
    ) {
      throw new Error(
        "T050 DOCX fidelity failed: " +
          JSON.stringify(
            docxVerification.checks.filter(
              (check) =>
                check.disposition !== "pass",
            ),
          ),
      );
    }
    expect(
      docxVerification.cleanFidelityAllowed,
    ).toBe(true);

    // REQ-OUT-027: the reading copy labels prompts in place; the Prompt
    // Index lives in Full Fidelity.
    expect(
      standardMarkdown.match(
        /^### You · #\d+$/gmu,
      )?.length ?? 0,
    ).toBeGreaterThanOrEqual(25);
    expect(
      fullMarkdown.match(
        /^### Prompt for message \d+$/gm,
      )?.length ?? 0,
    ).toBeGreaterThanOrEqual(25);

    for (const marker of
      T050_REQUIRED_VISUAL_MARKERS) {
      expect(
        fullMarkdown,
        marker,
      ).toContain(marker);
    }

    emitArtifacts({
      standardMarkdown,
      fullMarkdown,
      standardDocx,
      fullDocx,
    });
  });

  it("fails beautiful-but-truncated output even when the remaining prefix is well-formed", () => {
    const conversation =
      createT050AdversarialConversation();
    const title =
      "T050 Recursive Visual QA Fixture";
    const standardMarkdown =
      renderCanonicalMarkdown({
        conversation,
        profile: "standard",
        title,
      });
    const fullMarkdown =
      renderCanonicalMarkdown({
        conversation,
        profile: "full-fidelity",
        title,
      });

    const cut =
      standardMarkdown.indexOf(
        "Adversarial final prompt",
      );
    expect(cut).toBeGreaterThan(0);
    const visuallyPlausiblePrefix =
      standardMarkdown.slice(0, cut).trim() +
      "\n";

    const result =
      verifyMarkdownFidelity({
        conversation,
        title,
        documents: [
          {
            profile: "standard",
            bytes: encoder.encode(
              visuallyPlausiblePrefix,
            ),
          },
          {
            profile: "full-fidelity",
            bytes: encoder.encode(
              fullMarkdown,
            ),
          },
        ],
      });

    expect(result.disposition).toBe("fail");
    expect(
      result.cleanFidelityAllowed,
    ).toBe(false);
  });

  it("fails complete-but-unreadable rendered observations", () => {
    const result =
      evaluateVisualReadability({
        surface: "markdown",
        horizontalOverflowPx: 420,
        minimumFontPx: 7,
        renderedTextCharacters: 9000,
        visiblePageCount: 1,
        missingMarkers: [],
      });

    expect(result.pass).toBe(false);
    expect(result.reasons).toEqual(
      expect.arrayContaining([
        "HORIZONTAL_OVERFLOW_OR_CLIPPING",
        "TEXT_TOO_SMALL",
      ]),
    );
  });
});
