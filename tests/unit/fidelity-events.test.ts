import { describe, expect, it } from "vitest";

import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  blockIncludedInProfile,
  deepResearchActivityRegions,
  segmentResearchReport,
} from "../../src/render/fidelity-events.js";
import { renderStructuralDocx } from "../../src/render/structural-docx.js";
import {
  TextWriter,
  Uint8ArrayReader,
  ZipReader,
} from "@zip.js/zip.js";

const ACTIVITY_TEXT = "activity-token-" + "n".repeat(4000);
const REPORT_CODE = "print('keep')\n````\nstill report code";

function eventConversation() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-events",
    messages: [
      {
        messageId: "m-system",
        sourceRole: "system",
        content: [
          {
            type: "text",
            text: "system event text stays available",
          },
        ],
      },
      {
        messageId: "m-user",
        sourceRole: "user",
        content: [{ type: "text", text: "Research this" }],
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        content: [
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
              cacheHint: "bookkeeping-flag",
              activity: [{ note: ACTIVITY_TEXT }],
              search_activity: { query: "search-activity-token" },
            },
          },
          {
            type: "tool-call",
            toolName: "web.run",
            callId: "call-9",
            arguments: { q: "tool-arg-token" },
          },
          {
            type: "tool-result",
            toolName: "web.run",
            callId: "call-9",
            result: { text: "tool-result-token" },
          },
          {
            type: "execution-output",
            output: "exec-token-" + "e".repeat(3000),
            stream: "stdout",
            exitCode: 0,
          },
          {
            type: "search-source-group",
            query: "visible-search-query",
            sources: [
              {
                title: "Search hit",
                url: "https://example.com/hit",
              },
            ],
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
            type: "image",
            asset: {
              sourceId: "img-1",
              originalName: "diagram.png",
              mimeType: "image/png",
              sourceCategory: "image",
            },
            altText: "diagram alt",
          },
          {
            type: "unknown",
            sourceType: "future_widget",
            raw: { detail: "unknown-detail-token" },
          },
        ],
      },
    ],
    nonMessageObjects: [
      {
        objectKind: "canvas",
        sourceType: "canvas",
        sourceId: "loose-canvas",
        title: "Loose",
        rawPayload: { body: "loose-object-token" },
      },
    ],
  });
}

async function docxXml(bytes: Uint8Array): Promise<string> {
  const reader = new ZipReader(new Uint8ArrayReader(bytes));
  const entries = await reader.getEntries();
  let xml = "";
  for (const entry of entries) {
    if (entry.directory) {
      continue;
    }
    if (entry.filename === "word/document.xml") {
      xml = await entry.getData(new TextWriter());
    }
  }
  await reader.close();
  return xml;
}

describe("T035 fidelity events", () => {
  it("keeps the T032 standard block set and full-fidelity inclusion", () => {
    expect(blockIncludedInProfile("tool-call", "standard")).toBe(false);
    expect(blockIncludedInProfile("execution-output", "standard")).toBe(false);
    expect(blockIncludedInProfile("reasoning-summary", "standard")).toBe(false);
    expect(blockIncludedInProfile("unknown", "standard")).toBe(false);
    expect(blockIncludedInProfile("search-source-group", "standard")).toBe(true);
    expect(blockIncludedInProfile("deep-research", "standard")).toBe(true);
    expect(blockIncludedInProfile("text", "full-fidelity")).toBe(true);
    expect(blockIncludedInProfile("tool-call", "full-fidelity")).toBe(true);
  });

  it("segments a research report without dropping code or heading text", () => {
    const segments = segmentResearchReport(
      "## Findings heading\n\n`````python\n" + REPORT_CODE + "\n`````\n\nAfter",
    );
    expect(segments.map((segment) => segment.kind)).toEqual([
      "heading",
      "code",
      "prose",
    ]);
    const code = segments[1];
    expect(code?.kind).toBe("code");
    if (code?.kind === "code") {
      expect(code.code).toBe(REPORT_CODE);
      expect(code.language).toBe("python");
    }
  });

  it("emits activity regions in payload key order and skips bookkeeping keys", () => {
    const regions = deepResearchActivityRegions({
      cacheHint: "nope",
      search_activity: { query: "second" },
      activity: { note: "first" },
    });
    expect(regions.map((region) => region.key)).toEqual([
      "search_activity",
      "activity",
    ]);
    expect(regions[1]?.canonicalJson).toContain("first");
    expect(regions.some((region) => region.key === "cacheHint")).toBe(false);
  });

  it("puts report, sources, code, and tables in both profiles and events only in full fidelity", () => {
    const conversation = eventConversation();
    const standard = renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "Events",
    });
    const full = renderCanonicalMarkdown({
      conversation,
      profile: "full-fidelity",
      title: "Events",
    });
    for (const markdown of [standard, full]) {
      expect(markdown).toContain("Findings heading");
      expect(markdown).toContain("cell-keep");
      expect(markdown).toContain(REPORT_CODE);
      expect(markdown).toContain("Body sentence stays whole.");
      expect(markdown).toContain("Research source");
      expect(markdown).toContain("https://example.com/research");
      expect(markdown).toContain("Canvas title");
      expect(markdown).toContain("diagram.png");
      expect(markdown).not.toContain("<html");
    }
    // Spec 05 section 43.6: report headings are demoted by two levels
    // (research H2 -> H5 below the reply's H3 title); Full Fidelity keeps them.
    expect(standard).toContain("### Report title");
    expect(standard).toContain("##### Findings heading");
    expect(full).toContain("\n## Findings heading");
    // N1: search activity and system messages are Full Fidelity detail (kept
    // there, left out of the reading copy). Canvas documents are kept: the
    // body of an object payload sits under the document title (43.6).
    expect(standard).toMatch(/Canvas title[\s\S]*artifact-body-token/u);
    expect(standard).not.toContain('"body"');
    expect(standard).not.toContain("visible-search-query");
    expect(standard).not.toContain("system event text stays available");
    expect(full).toContain("visible-search-query");
    expect(full).toContain("system event text stays available");
    expect(full).toContain("artifact-body-token");
    // REQ-OUT-027: source ids are Full Fidelity detail.
    expect(standard).not.toContain("src-research");
    expect(full).toContain("src-research");
    expect(standard).not.toContain(ACTIVITY_TEXT);
    expect(standard).not.toContain("search-activity-token");
    expect(standard).not.toContain("tool-arg-token");
    expect(standard).not.toContain("tool-result-token");
    expect(standard).not.toContain("exec-token-");
    expect(standard).not.toContain("exposed reasoning summary token");
    expect(standard).not.toContain("unknown-detail-token");
    expect(standard).not.toContain("loose-object-token");
    expect(standard).not.toContain("bookkeeping-flag");
    expect(full).toContain(ACTIVITY_TEXT);
    expect(full).toContain("search-activity-token");
    expect(full).toContain("tool-arg-token");
    expect(full).toContain("tool-result-token");
    expect(full).toContain("exec-token-" + "e".repeat(3000));
    expect(full).toContain("exposed reasoning summary token");
    expect(full).toContain("unknown-detail-token");
    expect(full).toContain("loose-object-token");
    expect(full).toContain("bookkeeping-flag");
    const order = [
      "Findings heading",
      "cell-keep",
      REPORT_CODE,
      "https://example.com/research",
      ACTIVITY_TEXT,
      "search-activity-token",
      "tool-arg-token",
      "tool-result-token",
      "exec-token-",
      "visible-search-query",
      "exposed reasoning summary token",
      "artifact-body-token",
      "diagram.png",
      "unknown-detail-token",
    ];
    let cursor = 0;
    for (const token of order) {
      const at = full.indexOf(token, cursor);
      expect(at).toBeGreaterThanOrEqual(0);
      cursor = at + token.length;
    }
    expect(full.indexOf("**Deep Research activity**")).toBeLessThan(
      full.indexOf(ACTIVITY_TEXT),
    );
  });

  it("keeps a payload-only research body in standard output", () => {
    const markdown = renderCanonicalMarkdown({
      conversation: normalizeProviderExposedConversation({
        conversationId: "conv-payload",
        messages: [
          {
            messageId: "m1",
            sourceRole: "assistant",
            content: [
              {
                type: "deep-research",
                title: null,
                rawPayload: { report: "only-body-token" },
              },
            ],
          },
        ],
      }),
      profile: "standard",
      title: "Payload",
    });
    // Spec 05 section 43.5 N1: Deep Research reports are kept in the reading
    // copy, also when the provider carries the report text only in the payload.
    expect(markdown).toContain("only-body-token");
    expect(markdown).not.toContain("Deep Research activity");
    expect(markdown).not.toContain('"report"');
  });

  it("serializes the research report into the reading DOCX without HTML or activity", async () => {
    // Spec 05 section 43.1: Conversation.docx is the only DOCX; the retired
    // Full Fidelity DOCX carried the activity regions, which now live only in
    // Conversation - Full Fidelity.md (asserted in the Markdown test above).
    const conversation = eventConversation();
    const bytes = await renderStructuralDocx({
      conversation,
      profile: "standard",
      title: "Events",
    });
    const standard = await docxXml(bytes);
    expect(standard).toContain("Findings heading");
    expect(standard).toContain("w:tbl");
    expect(standard).toContain("cell-keep");
    expect(standard).toContain("still report code");
    expect(standard).toContain("Research source");
    expect(standard).not.toContain("src-research");
    // N1: search activity, tool calls/results, execution output, reasoning
    // summaries, unknown content and system messages stay out of the reading copy.
    expect(standard).not.toContain("visible-search-query");
    expect(standard).not.toContain(ACTIVITY_TEXT);
    expect(standard).not.toContain("search-activity-token");
    expect(standard).not.toContain("tool-arg-token");
    expect(standard).not.toContain("tool-result-token");
    expect(standard).not.toContain("exec-token-");
    expect(standard).not.toContain("exposed reasoning summary token");
    expect(standard).not.toContain("unknown-detail-token");
    expect(standard).not.toContain("system event text stays available");
    expect(standard).not.toContain("altChunk");
    expect(standard).not.toContain("<html");
    const again = await renderStructuralDocx({
      conversation,
      profile: "standard",
      title: "Events",
    });
    expect(Buffer.from(again).equals(Buffer.from(bytes))).toBe(true);
  });
});
