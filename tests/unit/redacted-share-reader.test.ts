import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

import { CURRENT_CONVERSATION_FILENAMES } from "../../src/archive/path-planner.js";
import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  generateOfflineReader,
  isOfflineReaderCachePath,
  rebuildOfflineReaderCache,
  renderReaderDisplayHtml,
  withoutOfflineReaderCache,
  type OfflineReaderVendors,
} from "../../src/render/offline-reader.js";
import {
  generateRedactedShareCopy,
  isRedactedShareCopyPath,
} from "../../src/render/redacted-share-copy.js";

const SHA = "ab".repeat(32);
const LONG_PROMPT = `${"A".repeat(4000)}END-OF-PROMPT-UNIQUE`;
const SECRET =
  "Authorization: Bearer share-secret-123456789 operator@example.com";

function vendors(): OfflineReaderVendors {
  const fontDir = "node_modules/katex/dist/fonts";
  return {
    dompurifyJavaScript: readFileSync(
      "node_modules/dompurify/dist/purify.min.js",
      "utf8",
    ),
    katexJavaScript: readFileSync(
      "node_modules/katex/dist/katex.min.js",
      "utf8",
    ),
    katexStylesheet: readFileSync(
      "node_modules/katex/dist/katex.min.css",
      "utf8",
    ),
    katexWoff2: readdirSync(fontDir)
      .filter((name) => name.endsWith(".woff2"))
      .sort()
      .map((filename) => ({
        filename,
        bytes: new Uint8Array(readFileSync(`${fontDir}/${filename}`)),
      })),
  };
}

function branched() {
  return normalizeProviderExposedConversation({
    conversationId: "conv-share",
    sourceExtras: {
      branchTree: {
        currentNodeId: "c",
        activePathNodeIds: ["a", "c"],
        nodes: [
          { id: "a", parentId: null, childIds: ["c", "d"] },
          { id: "c", parentId: "a", childIds: [] },
          { id: "d", parentId: "a", childIds: [] },
        ],
      },
    },
    messages: [
      {
        messageId: "m-off",
        sourceRole: "user",
        content: [{ type: "text", text: "OFF-PATH-TEXT" }],
        sourceExtras: { sourceNodeId: "d" },
      },
      {
        messageId: "m-user",
        sourceRole: "user",
        content: [
          {
            type: "text",
            text: `${LONG_PROMPT}\n\nPrice $5 and $x^2$\n\n<script>alert(1)</script>\n\n${SECRET}`,
          },
          {
            type: "text",
            text: "| Col A | Col B |\n| ---: | :--- |\n| a\\|b | 1 |",
          },
        ],
        sourceExtras: { sourceNodeId: "a" },
      },
      {
        messageId: "m-assistant",
        sourceRole: "assistant",
        content: [
          {
            // R9-02: math is rendered from assistant Markdown; user text is literal.
            type: "text",
            text: "Assistant math $x^2$\n\n| A | B |\n| --- | --- |\n| 1 | 2 |",
          },
          {
            type: "code",
            language: "js",
            code: "print('keep')",
          },
          {
            type: "file-attachment",
            asset: {
              sourceId: "file-1",
              originalName: "notes.txt",
              mimeType: "text/plain",
              sha256: SHA,
              sourceCategory: "file",
            },
          },
          {
            type: "tool-call",
            toolName: "web.run",
            callId: "call-1",
            arguments: { q: "FULL-ONLY-MARKER" },
          },
        ],
        sourceExtras: { sourceNodeId: "c" },
      },
    ],
  });
}

function acceptedMarkdown(conversation = branched()) {
  return {
    conversation,
    standard: renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "Share <script> title",
    }),
    full: renderCanonicalMarkdown({
      conversation,
      profile: "full-fidelity",
      title: "Share <script> title",
    }),
  };
}

function textOf(files: readonly { relativePath: string; bytes: Uint8Array }[], suffix: string): string {
  const file = files.find((entry) => entry.relativePath.endsWith(suffix));
  expect(file).toBeDefined();
  return new TextDecoder().decode(file?.bytes);
}

describe("T036 redacted share copy and offline reader", () => {
  it("redacts accepted Markdown without mutating it or replacing canonical files", () => {
    const accepted = acceptedMarkdown();
    const before = accepted.standard;
    const first = generateRedactedShareCopy({
      conversationId: "conv-share",
      acceptedMarkdown: [
        { role: "full-fidelity-markdown", text: accepted.full },
        { role: "standard-markdown", text: accepted.standard },
      ],
    });
    const second = generateRedactedShareCopy({
      conversationId: "conv-share",
      acceptedMarkdown: [
        { role: "standard-markdown", text: accepted.standard },
        { role: "full-fidelity-markdown", text: accepted.full },
      ],
    });
    expect(accepted.standard).toBe(before);
    expect(accepted.standard).toContain("operator@example.com");
    expect(accepted.standard).toContain("share-secret");
    const standard = textOf(first.files, "Redacted Share Copy.md");
    expect(standard).not.toContain("operator@example.com");
    expect(standard).not.toContain("share-secret");
    expect(standard).toContain("heuristic and incomplete");
    expect(standard).toContain("may miss private information");
    expect(standard).toContain(LONG_PROMPT);
    const report = textOf(first.files, "redaction-report.md");
    expect(report).toContain("Finding count:");
    expect(report).not.toMatch(/Finding count: 0/);
    expect(first.manifest.heuristicIncomplete).toBe(true);
    expect(first.manifest.reviewRequired).toBe(true);
    expect(first.manifest.automaticShareAllowed).toBe(false);
    expect(first.manifest.canonicalMutationAllowed).toBe(false);
    expect(first.manifest.upgradesCanonicalCompleteness).toBe(false);
    expect(first.manifest.archiveAuthority).toBe(false);
    expect(first.manifest.redactionPolicy).toBe("T029");
    for (const file of first.files) {
      expect(isRedactedShareCopyPath(file.relativePath)).toBe(true);
      const canonicalNames = new Set<string>(CURRENT_CONVERSATION_FILENAMES);
    expect(
      canonicalNames.has(file.relativePath.split("/").at(-1) ?? ""),
    ).toBe(false);
    }
    expect(
      first.files.map((file) => new TextDecoder().decode(file.bytes)),
    ).toEqual(
      second.files.map((file) => new TextDecoder().decode(file.bytes)),
    );
  });

  it("builds a read-only local reader whose cache deletion cannot touch canonical paths", () => {
    const accepted = acceptedMarkdown();
    const other = normalizeProviderExposedConversation({
      conversationId: "conv-project",
      messages: [
        {
          messageId: "p1",
          sourceRole: "user",
          content: [{ type: "text", text: "project prompt" }],
        },
      ],
    });
    const reader = generateOfflineReader({
      vendors: vendors(),
      conversations: [
        {
          conversationId: "conv-project",
          projectId: "project-1",
          projectTitle: "Alpha",
          title: "Project conversation",
          standardMarkdown: renderCanonicalMarkdown({
            conversation: other,
            profile: "standard",
            title: "Project conversation",
          }),
          fullFidelityMarkdown: renderCanonicalMarkdown({
            conversation: other,
            profile: "full-fidelity",
            title: "Project conversation",
          }),
          conversation: other,
        },
        {
          conversationId: "conv-share",
          projectId: null,
          projectTitle: null,
          title: "Share <script> title",
          standardMarkdown: accepted.standard,
          fullFidelityMarkdown: accepted.full,
          conversation: accepted.conversation,
          attachmentLinks: [
            {
              sourceId: "file-1",
              archiveRelativePath:
                "General/Share/Attachments/attachment_notes.txt",
            },
          ],
        },
      ],
    });
    const html = textOf(reader.files, "/index.html");
    const script = textOf(reader.files, "/reader.js");
    const css = textOf(reader.files, "/vendor/katex.min.css");
    const data = JSON.parse(textOf(reader.files, "/reader-data.json")) as {
      archiveAuthority: boolean;
      conversations: {
        canonicalConversationId: string;
        canonicalProjectId: string | null;
        standardMarkdown: string;
        fullFidelityMarkdown: string;
        display: { standardHtml: string; fullFidelityHtml: string };
        attachments: {
          contentType: string;
          archiveRelativePath: string | null;
        }[];
        branch: {
          nodes: { id: string; onActivePath: boolean }[];
          offPathMessages: { text: string }[];
        };
        prompts: { text: string; anchor: string }[];
      }[];
    };
    expect(reader.manifest.archiveAuthority).toBe(false);
    expect(reader.manifest.readOnly).toBe(true);
    expect(reader.manifest.upgradesCanonicalCompleteness).toBe(false);
    expect(reader.manifest.canBackup).toBe(false);
    expect(reader.manifest.canCloudSync).toBe(false);
    expect(reader.manifest.canEditSqlite).toBe(false);
    expect(reader.manifest.pdfFileEmitted).toBe(false);
    expect(reader.manifest.liveAcquisitionEnabled).toBe(false);
    expect(reader.manifest.verificationStatus).toBe(
      "not-independently-verified",
    );
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain('src="vendor/purify.min.js"');
    expect(html).toContain('src="vendor/katex.min.js"');
    expect(html).not.toMatch(/https?:\/\//);
    expect(script).not.toMatch(/\bfetch\s*\(/);
    expect(script).not.toContain("XMLHttpRequest");
    expect(script).not.toContain("WebSocket");
    expect(script).toContain("DOMPurify.sanitize");
    expect(script).toContain("window.print");
    expect(css).not.toMatch(/https?:/);
    expect(css).toContain("url(fonts/");
    expect(
      reader.files.some((file) =>
        file.relativePath.endsWith(".woff2"),
      ),
    ).toBe(true);
    expect(
      reader.files.some((file) => file.relativePath.endsWith(".pdf")),
    ).toBe(false);
    const general = data.conversations[0];
    expect(general?.canonicalProjectId).toBeNull();
    expect(general?.standardMarkdown).toBe(accepted.standard);
    expect(general?.fullFidelityMarkdown).toContain("FULL-ONLY-MARKER");
    expect(general?.standardMarkdown).not.toContain("FULL-ONLY-MARKER");
    expect(general?.prompts.some((prompt) => prompt.text.includes(LONG_PROMPT))).toBe(true);
    expect(general?.display.standardHtml).toContain("reader-math");
    expect(general?.display.standardHtml).toContain("x^2");
    expect(general?.display.standardHtml).toContain("$5");
    expect(general?.display.standardHtml).toContain("<table>");
    expect(general?.display.standardHtml).toContain("print('keep')");
    expect(general?.display.standardHtml).not.toContain("<script>");
    expect(general?.attachments[0]?.contentType).toBe("text/plain");
    expect(general?.attachments[0]?.archiveRelativePath).toContain(
      "Attachments/attachment_notes.txt",
    );
    expect(
      general?.branch.nodes.find((node) => node.id === "c")?.onActivePath,
    ).toBe(true);
    expect(
      general?.branch.nodes.find((node) => node.id === "d")?.onActivePath,
    ).toBe(false);
    expect(general?.branch.offPathMessages[0]?.text).toBe("OFF-PATH-TEXT");
    expect(data.conversations[1]?.canonicalProjectId).toBe("project-1");

    const canonical = {
      relativePath: "General/Share/Conversation.md",
      mediaType: "text/markdown",
      bytes: new TextEncoder().encode(accepted.standard),
    };
    const mixed = [...reader.files, canonical];
    const kept = withoutOfflineReaderCache(mixed);
    const removed = mixed.filter(
      (file) =>
        !kept.some((entry) => entry.relativePath === file.relativePath),
    );
    expect(removed.length).toBeGreaterThan(0);
    expect(removed.every((file) => isOfflineReaderCachePath(file.relativePath))).toBe(true);
    expect(kept.some((file) => file.relativePath === canonical.relativePath)).toBe(true);
    expect(kept.some((file) => file.relativePath.endsWith("reader-data.json"))).toBe(true);
    const rebuilt = rebuildOfflineReaderCache(kept);
    const originalCache = textOf(reader.files, "search-index.json");
    const rebuiltCache = textOf(rebuilt, "search-index.json");
    expect(rebuiltCache).toBe(originalCache);
    expect(rebuiltCache).toContain(LONG_PROMPT);
    expect(JSON.parse(rebuiltCache).evidenceAuthority).toBe(false);

    const context = readerContext(textOf(reader.files, "/reader-data.json"));
    vm.runInNewContext(script, context);
    const sanitized = context.sanitized as string[];
    expect(sanitized.some((html) => html.includes(LONG_PROMPT))).toBe(true);
    expect(sanitized.join("\n")).not.toContain("<script>");
    expect(String(context.document.getElementById("projects").innerHTML)).toContain(
      "&lt;script&gt;",
    );
    context.document.getElementById("print").listeners.click?.({});
    expect(context.window.printed).toBe(true);
    context.document.getElementById("profile-full").listeners.click?.({});
    expect(sanitized.some((html) => html.includes("FULL-ONLY-MARKER"))).toBe(true);
    context.document.getElementById("search").listeners.input?.({
      target: { value: "END-OF-PROMPT-UNIQUE" },
    });
    const projects = String(context.document.getElementById("projects").innerHTML);
    expect(projects).toContain("conv-share");
    expect(projects).not.toContain("conv-project");
  });

  it("rejects identity mismatches, traversal, and missing accepted artifacts", () => {
    const accepted = acceptedMarkdown();
    expect(() =>
      generateRedactedShareCopy({
        conversationId: "conv-share",
        acceptedMarkdown: [
          { role: "standard-markdown", text: accepted.standard },
        ],
      }),
    ).toThrow(/accepted standard and full-fidelity/);
    expect(() =>
      generateOfflineReader({
        vendors: vendors(),
        conversations: [
          {
            conversationId: "other-id",
            projectId: null,
            projectTitle: null,
            title: "x",
            standardMarkdown: accepted.standard,
            fullFidelityMarkdown: accepted.full,
            conversation: accepted.conversation,
          },
        ],
      }),
    ).toThrow(/canonical conversation id/);
    expect(() =>
      generateOfflineReader({
        vendors: vendors(),
        conversations: [
          {
            conversationId: "conv-share",
            projectId: null,
            projectTitle: null,
            title: "x",
            standardMarkdown: accepted.standard,
            fullFidelityMarkdown: accepted.full,
            conversation: accepted.conversation,
            attachmentLinks: [
              { sourceId: "file-1", archiveRelativePath: "../Raw Conversation.json" },
            ],
          },
        ],
      }),
    ).toThrow(/cannot traverse/);
    expect(renderReaderDisplayHtml("[x](javascript:alert(1))")).not.toContain(
      "href=\"javascript:",
    );
  });
});

function readerContext(readerData: string) {
  const sanitized: string[] = [];
  function element() {
    return {
      textContent: "",
      innerHTML: "",
      value: "",
      listeners: {} as Record<string, (event?: { target?: { value?: string; getAttribute?: (name: string) => string | null } }) => void>,
      addEventListener(
        type: string,
        fn: (event?: { target?: { value?: string; getAttribute?: (name: string) => string | null } }) => void,
      ) {
        this.listeners[type] = fn;
      },
      getAttribute(name: string) {
        return name === "data-display" ? null : null;
      },
    };
  }
  const elements = new Map<string, ReturnType<typeof element>>();
  function getElementById(id: string) {
    const existing = elements.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const created = element();
    elements.set(id, created);
    return created;
  }
  getElementById("reader-data").textContent = readerData;
  const document = {
    getElementById,
    querySelectorAll() {
      return [];
    },
  };
  const context = {
    document,
    window: { print() { context.window.printed = true; }, printed: false, document },
    DOMPurify: {
      sanitize(html: string) {
        const clean = String(html).replace(/<script\b[^>]*>/gi, "&lt;script&gt;");
        sanitized.push(clean);
        return clean;
      },
    },
    katex: { render() { return; } },
    sanitized,
  };
  return context;
}
