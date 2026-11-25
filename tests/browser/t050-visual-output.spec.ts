import {
  readFile,
  writeFile,
  mkdir,
} from "node:fs/promises";
import path from "node:path";

import { build } from "esbuild";
import {
  expect,
  test,
} from "@playwright/test";

import {
  normalizeProviderExposedConversation,
  type NormalizedConversation,
} from "../../src/domain/normalized-content.js";
import {
  normalizeProviderConversationRecord,
} from "../../src/ingest/official-export.js";
import {
  renderCanonicalMarkdown,
} from "../../src/render/canonical-markdown.js";
import {
  renderReaderDisplayHtml,
} from "../../src/render/offline-reader.js";
import {
  projectHumanReadablePath,
} from "../../src/render/human-readable-path.js";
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
} from "../visual/fixtures/t050-adversarial-conversation.js";
import {
  evaluateVisualReadability,
  type VisualReadabilityObservation,
} from "../visual/readability.js";

const encoder = new TextEncoder();
let docxPreviewBundle = "";

test.beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: [
        'import { renderAsync } from "docx-preview";',
        "window.__t050RenderDocx = async function(base64, targetId) {",
        "  const raw = atob(base64);",
        "  const bytes = new Uint8Array(raw.length);",
        "  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);",
        "  const target = document.getElementById(targetId);",
        '  if (!target) throw new Error("DOCX target missing");',
        "  await renderAsync(bytes.buffer, target, undefined, {",
        "    inWrapper: true, breakPages: true, renderHeaders: true, renderFooters: true,",
        "    renderFootnotes: true, renderEndnotes: true, useBase64URL: true",
        "  });",
        "};",
      ].join("\n"),
      resolveDir: process.cwd(),
      sourcefile:
        "t050-docx-preview-entry.js",
    },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    target: ["es2022"],
    legalComments: "none",
    logLevel: "silent",
  });
  docxPreviewBundle =
    result.outputFiles?.[0]?.text ?? "";
  if (docxPreviewBundle.length === 0) {
    throw new Error(
      "failed to bundle docx-preview for T050",
    );
  }
});

function viewerShell(
  bodyHtml: string,
  kind: "markdown" | "docx",
): string {
  return [
    "<!doctype html>",
    '<html lang="en"><head><meta charset="utf-8">',
    "<title>T050 local visual QA</title>",
    "<style>",
    "*{box-sizing:border-box}",
    "html,body{margin:0;background:#e9e9e9;color:#111;font-family:Arial,sans-serif}",
    "#qa-banner{position:sticky;top:0;z-index:10;background:#111;color:#fff;padding:8px 12px;font-size:14px}",
    "#surface{max-width:1120px;margin:24px auto;padding:0 20px}",
    ".markdown-page{background:#fff;max-width:900px;margin:0 auto;padding:48px;box-shadow:0 2px 10px rgba(0,0,0,.15);font-size:16px;line-height:1.55;overflow-wrap:anywhere}",
    ".markdown-page pre{white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%;background:#f5f5f5;padding:12px;border-radius:6px}",
    ".markdown-page code{overflow-wrap:anywhere}",
    ".markdown-page table{width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed}",
    ".markdown-page th,.markdown-page td{border:1px solid #aaa;padding:6px;overflow-wrap:anywhere;vertical-align:top}",
    ".markdown-page img{max-width:100%;height:auto}",
    ".docx-host{max-width:100%;overflow:visible}",
    ".docx-wrapper{padding:20px !important;max-width:100%;overflow:visible !important}",
    ".docx-wrapper section.docx{max-width:100%;margin:0 auto 20px !important;box-shadow:0 2px 10px rgba(0,0,0,.15)}",
    ".docx-wrapper section.docx *{overflow-wrap:anywhere}",
    "@media(max-width:900px){#surface{padding:0 8px}.markdown-page{padding:24px}}",
    "</style></head><body>",
    '<div id="qa-banner">T050 ' +
      kind +
      " local rendering</div>",
    '<main id="surface">' +
      bodyHtml +
      "</main>",
    "</body></html>",
  ].join("");
}

async function collectObservation(
  page: import("@playwright/test").Page,
  surface:
    | "markdown"
    | "docx-preview",
  markers: readonly string[],
): Promise<VisualReadabilityObservation> {
  return page.evaluate(
    ({ surfaceName, requiredMarkers }) => {
      const root =
        document.getElementById("surface");
      if (root === null) {
        throw new Error("surface missing");
      }

      const text = root.innerText;
      const selectors =
        "p,li,td,th,pre,code,h1,h2,h3,h4,h5,h6";
      const sizes = Array.from(
        root.querySelectorAll(selectors),
      )
        .filter((element) => {
          const rect =
            element.getBoundingClientRect();
          return (
            rect.width > 0 &&
            rect.height > 0
          );
        })
        .map((element) =>
          Number.parseFloat(
            getComputedStyle(element).fontSize,
          ),
        )
        .filter(Number.isFinite);

      const pageCount =
        surfaceName === "docx-preview"
          ? Math.max(
              1,
              root.querySelectorAll(
                "section.docx",
              ).length,
            )
          : 1;

      return {
        surface: surfaceName,
        horizontalOverflowPx:
          Math.max(
            0,
            document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
        minimumFontPx:
          sizes.length === 0
            ? 0
            : Math.min(...sizes),
        renderedTextCharacters:
          text.length,
        visiblePageCount: pageCount,
        missingMarkers:
          requiredMarkers.filter(
            (marker) =>
              !text.includes(marker),
          ),
      };
    },
    {
      surfaceName: surface,
      requiredMarkers: [...markers],
    },
  );
}

async function attachTopBottomScreenshots(
  page: import("@playwright/test").Page,
  testInfo: import("@playwright/test").TestInfo,
  prefix: string,
): Promise<void> {
  const evidenceRoot =
    "test-results/visual/t050/browser";
  await mkdir(evidenceRoot, {
    recursive: true,
  });

  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  const top =
    testInfo.outputPath(prefix + "-top.png");
  await page.screenshot({
    path: top,
    fullPage: false,
  });
  await testInfo.attach(prefix + " top", {
    path: top,
    contentType: "image/png",
  });

  await page.evaluate(() => {
    window.scrollTo(
      0,
      document.documentElement.scrollHeight,
    );
  });
  const bottom =
    testInfo.outputPath(prefix + "-bottom.png");
  await page.screenshot({
    path: bottom,
    fullPage: false,
  });
  await testInfo.attach(
    prefix + " bottom",
    {
      path: bottom,
      contentType: "image/png",
    },
  );
}

function fixtureFromRepresentative(
  raw: {
    fixtureId: string;
    fixtureKind?: string;
    title: string;
    rawConversation?: Record<string, unknown>;
    messages?: readonly {
      index: number;
      role: string;
      text: string;
    }[];
  },
): NormalizedConversation {
  if (
    raw.fixtureKind ===
      "official-export-record" &&
    raw.rawConversation !== undefined
  ) {
    return normalizeProviderConversationRecord(
      raw.rawConversation,
      {
        sourcePath:
          "representative-corpus/" +
          raw.fixtureId +
          ".json",
        sourceRef:
          "representative-read-only-test-fixture",
        sourceFormat:
          "openai-official-export",
        producerType:
          "representative-corpus",
        producerId: "t051-drive-corpus",
        unresolvedAssetSource:
          "provider-id",
      },
    ).normalized;
  }

  const messages = raw.messages ?? [];
  return normalizeProviderExposedConversation({
    conversationId: raw.fixtureId,
    messages: messages.map(
      (message) => ({
        messageId:
          raw.fixtureId +
          "-" +
          String(message.index),
        sourceRole: message.role,
        content: [
          {
            type: "text" as const,
            text: message.text,
          },
        ],
      }),
    ),
  });
}

function representativeMarkers(
  raw: {
    fixtureId: string;
    title: string;
    messages?: readonly {
      text: string;
    }[];
  },
  conversation: NormalizedConversation,
): readonly string[] {
  if (
    raw.messages !== undefined &&
    raw.messages.length > 0
  ) {
    // Round 9 (BUG-R9-02): assistant text is rendered as Markdown, so a
    // leading ATX heading marker is not visible text; match the visible words.
    const visible = (text: string): string =>
      text.replace(/^#{1,6}[ \t]+/, "").slice(0, 24);
    return [
      visible(raw.messages[0]!.text),
      visible(
        raw.messages[
          raw.messages.length - 1
        ]!.text,
      ),
    ];
  }
  // REQ-OUT-027: the reading copy carries no conversation id, so a raw
  // fixture is marked by its title and the opening words of the last
  // visible text message on the rendered path.
  const lastText = projectHumanReadablePath(conversation)
    .messages.flatMap((entry) => entry.message.content)
    .filter(
      (block): block is Extract<typeof block, { kind: "text" }> =>
        block.kind === "text" && block.text.trim().length > 0,
    )
    .at(-1);
  return Object.freeze(
    lastText === undefined
      ? [raw.title]
      : [
          raw.title,
          lastText.text.trim().replace(/^#{1,6}[ \t]+/, "").slice(0, 24),
        ],
  );
}

async function renderMarkdownSurface(
  page: import("@playwright/test").Page,
  markdown: string,
): Promise<void> {
  const html =
    renderReaderDisplayHtml(markdown);
  await page.setContent(
    viewerShell(
      '<article class="markdown-page">' +
        html +
        "</article>",
      "markdown",
    ),
  );
}

async function renderDocxSurface(
  page: import("@playwright/test").Page,
  docx: Uint8Array,
): Promise<void> {
  await page.setContent(
    viewerShell(
      '<div id="docx-target" class="docx-host"></div>',
      "docx",
    ),
  );
  await page.addScriptTag({
    content: docxPreviewBundle,
  });
  const base64 =
    Buffer.from(docx).toString("base64");
  await page.evaluate(async (encoded) => {
    const host = window as Window & {
      __t050RenderDocx?: (
        value: string,
        targetId: string,
      ) => Promise<void>;
    };
    if (
      typeof host.__t050RenderDocx !==
      "function"
    ) {
      throw new Error(
        "docx-preview bridge missing",
      );
    }
    await host.__t050RenderDocx(
      encoded,
      "docx-target",
    );
  }, base64);
}

for (const profile of [
  "standard",
  "full-fidelity",
] as const) {
  test(
    "T050 adversarial " +
      profile +
      " Markdown is semantically complete and readable",
    async ({ page }, testInfo) => {
      await page.setViewportSize({
        width: 1280,
        height: 900,
      });
      const conversation =
        createT050AdversarialConversation();
      const title =
        "T050 Recursive Visual QA Fixture";
      const markdownByProfile =
        Object.fromEntries(
          (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map((candidateProfile) => [
            candidateProfile,
            renderCanonicalMarkdown({
              conversation,
              profile: candidateProfile,
              title,
            }),
          ]),
        ) as Record<
          "standard" | "full-fidelity",
          string
        >;
      const markdown =
        markdownByProfile[profile];

      const verify =
        verifyMarkdownFidelity({
          conversation,
          title,
          documents: (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map((candidateProfile) => ({
            profile: candidateProfile,
            bytes: encoder.encode(
              markdownByProfile[
                candidateProfile
              ],
            ),
          })),
        });
      expect(verify.disposition).toBe(
        "pass",
      );

      await renderMarkdownSurface(
        page,
        markdown,
      );
      const observation =
        await collectObservation(
          page,
          "markdown",
          T050_REQUIRED_VISUAL_MARKERS,
        );
      const readable =
        evaluateVisualReadability(
          observation,
        );
      expect(readable).toEqual({
        pass: true,
        reasons: [],
      });

      await attachTopBottomScreenshots(
        page,
        testInfo,
        "t050-" +
          profile +
          "-markdown",
      );
      await mkdir(
        "test-results/visual/t050",
        { recursive: true },
      );
      await writeFile(
        "test-results/visual/t050/" +
          profile +
          "-markdown-observation.json",
        JSON.stringify(
          {
            profile,
            verification: {
              disposition:
                verify.disposition,
              passCount:
                verify.passCount,
              warnCount:
                verify.warnCount,
              failCount:
                verify.failCount,
            },
            observation,
            readable,
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );
    },
  );

  test(
    "T050 adversarial " +
      profile +
      " DOCX is semantically complete and readable in docx-preview",
    async ({ page }, testInfo) => {
      await page.setViewportSize({
        width: 1280,
        height: 900,
      });
      const conversation =
        createT050AdversarialConversation();
      const title =
        "T050 Recursive Visual QA Fixture";
      const docxPairs =
        await Promise.all(
          (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map(
            async (candidateProfile) =>
              [
                candidateProfile,
                await renderStructuralDocx({
                  conversation,
                  profile:
                    candidateProfile,
                  title,
                }),
              ] as const,
          ),
        );
      const docxByProfile =
        Object.fromEntries(
          docxPairs,
        ) as Record<
          "standard" | "full-fidelity",
          Uint8Array
        >;
      const docx =
        docxByProfile[profile];

      const verify =
        await verifyDocxPackage({
          conversation,
          title,
          documents: (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map((candidateProfile) => ({
            profile: candidateProfile,
            bytes:
              docxByProfile[
                candidateProfile
              ],
          })),
        });
      expect(verify.disposition).toBe(
        "pass",
      );

      await renderDocxSurface(
        page,
        docx,
      );
      const observation =
        await collectObservation(
          page,
          "docx-preview",
          T050_REQUIRED_VISUAL_MARKERS,
        );
      const readable =
        evaluateVisualReadability(
          observation,
        );
      expect(readable).toEqual({
        pass: true,
        reasons: [],
      });

      await attachTopBottomScreenshots(
        page,
        testInfo,
        "t050-" +
          profile +
          "-docx",
      );
      await mkdir(
        "test-results/visual/t050",
        { recursive: true },
      );
      await writeFile(
        "test-results/visual/t050/" +
          profile +
          "-docx-observation.json",
        JSON.stringify(
          {
            profile,
            verification: {
              disposition:
                verify.disposition,
              passCount:
                verify.passCount,
              warnCount:
                verify.warnCount,
              failCount:
                verify.failCount,
            },
            observation,
            readable,
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );
    },
  );
}

for (const file of [
  "chatgpt-mantis-short.json",
  "third-party-iit-structured.json",
  "raw-openai-tool-rich.json",
  "raw-openai-multimodal.json",
  "raw-openai-branching-table.json",
]) {
  test(
    "T050 representative corpus renders readably: " +
      file,
    async ({ page }, testInfo) => {
      await page.setViewportSize({
        width: 1024,
        height: 768,
      });
      const raw = JSON.parse(
        await readFile(
          path.join(
            "tests/fixtures/representative-corpus",
            file,
          ),
          "utf8",
        ),
      );
      const conversation =
        fixtureFromRepresentative(raw);
      const markdownByProfile =
        Object.fromEntries(
          (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map((candidateProfile) => [
            candidateProfile,
            renderCanonicalMarkdown({
              conversation,
              profile: candidateProfile,
              title: raw.title,
            }),
          ]),
        ) as Record<
          "standard" | "full-fidelity",
          string
        >;
      const markdown =
        markdownByProfile.standard;

      const docxPairs =
        await Promise.all(
          (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map(
            async (candidateProfile) =>
              [
                candidateProfile,
                await renderStructuralDocx({
                  conversation,
                  profile:
                    candidateProfile,
                  title: raw.title,
                }),
              ] as const,
          ),
        );
      const docxByProfile =
        Object.fromEntries(
          docxPairs,
        ) as Record<
          "standard" | "full-fidelity",
          Uint8Array
        >;
      const docx =
        docxByProfile.standard;

      const mdVerify =
        verifyMarkdownFidelity({
          conversation,
          title: raw.title,
          documents: (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map((candidateProfile) => ({
            profile: candidateProfile,
            bytes: encoder.encode(
              markdownByProfile[
                candidateProfile
              ],
            ),
          })),
        });
      const docxVerify =
        await verifyDocxPackage({
          conversation,
          title: raw.title,
          documents: (
            [
              "standard",
              "full-fidelity",
            ] as const
          ).map((candidateProfile) => ({
            profile: candidateProfile,
            bytes:
              docxByProfile[
                candidateProfile
              ],
          })),
        });

      expect(mdVerify.disposition).toBe(
        "pass",
      );
      expect(
        docxVerify.disposition,
      ).toBe("pass");

      const markers =
        representativeMarkers(raw, conversation);

      const readerEvidence =
        path.join(
          "test-results",
          "reader-qualification",
          raw.fixtureId,
        );
      await mkdir(
        readerEvidence,
        { recursive: true },
      );
      await Promise.all([
        writeFile(
          path.join(
            readerEvidence,
            "Conversation.md",
          ),
          markdownByProfile.standard,
          "utf8",
        ),
        writeFile(
          path.join(
            readerEvidence,
            "Conversation - Full Fidelity.md",
          ),
          markdownByProfile[
            "full-fidelity"
          ],
          "utf8",
        ),
        writeFile(
          path.join(
            readerEvidence,
            "Conversation.docx",
          ),
          docxByProfile.standard,
        ),
        writeFile(
          path.join(
            readerEvidence,
            "Conversation - Full Fidelity.docx",
          ),
          docxByProfile[
            "full-fidelity"
          ],
        ),
        writeFile(
          path.join(
            readerEvidence,
            "verification.json",
          ),
          JSON.stringify(
            {
              fixtureId:
                raw.fixtureId,
              fixtureKind:
                raw.fixtureKind ??
                "normalized-message-fixture",
              markdown:
                mdVerify.disposition,
              docx:
                docxVerify.disposition,
              title: raw.title,
            },
            null,
            2,
          ) + "\n",
          "utf8",
        ),
      ]);

      await renderMarkdownSurface(
        page,
        markdown,
      );
      const mdObservation =
        await collectObservation(
          page,
          "markdown",
          markers,
        );
      expect(
        evaluateVisualReadability(
          mdObservation,
        ).pass,
      ).toBe(true);

      await renderDocxSurface(
        page,
        docx,
      );
      const docxObservation =
        await collectObservation(
          page,
          "docx-preview",
          markers,
        );
      expect(
        evaluateVisualReadability(
          docxObservation,
        ).pass,
      ).toBe(true);

      await attachTopBottomScreenshots(
        page,
        testInfo,
        "t050-representative-" +
          raw.fixtureId,
      );
    },
  );
}
