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
import { createDerivedShareCopy } from "../../src/security/privacy-redaction.js";
import { sha256Text } from "../../src/shared/sha256.js";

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

  it("builds a read-only local reader whose cache deletion cannot touch canonical paths", async () => {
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
        dataFile: string;
      }[];
      searchRecords: { conversationId: string; field: string; text: string }[];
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

    // The index carries the list and search data, not conversation content.
    expect(data.conversations[0]?.canonicalProjectId).toBeNull();
    expect(data.conversations[1]?.canonicalProjectId).toBe("project-1");
    expect(JSON.stringify(data)).not.toContain("reader-math");
    expect(JSON.stringify(data)).not.toContain("FULL-ONLY-MARKER");

    const general = conversationData(
      reader.files,
      data.conversations[0]?.canonicalConversationId ?? "",
    );
    expect(general.source.standardMarkdownSha256).toBe(
      sha256Text(accepted.standard),
    );
    expect(general.source.fullFidelityMarkdownSha256).toBe(
      sha256Text(accepted.full),
    );
    expect(general.display.fullFidelityHtml).toContain("FULL-ONLY-MARKER");
    expect(general.display.standardHtml).not.toContain("FULL-ONLY-MARKER");
    expect(
      general.prompts.some((prompt) => prompt.text.includes(LONG_PROMPT)),
    ).toBe(true);
    expect(general.display.standardHtml).toContain("reader-math");
    expect(general.display.standardHtml).toContain("x^2");
    expect(general.display.standardHtml).toContain("$5");
    expect(general.display.standardHtml).toContain("<table>");
    // Spec 05 43.6 (N1): code the assistant ran is hidden in the reading
    // copy and kept in Full Fidelity.
    expect(general.display.standardHtml).not.toContain("print('keep')");
    expect(general.display.fullFidelityHtml).toContain("print('keep')");
    expect(general.display.standardHtml).not.toContain("<script>");
    expect(general.attachments[0]?.contentType).toBe("text/plain");
    expect(general.attachments[0]?.archiveRelativePath).toContain(
      "Attachments/attachment_notes.txt",
    );
    expect(
      general.branch.nodes.find((node) => node.id === "c")?.onActivePath,
    ).toBe(true);
    expect(
      general.branch.nodes.find((node) => node.id === "d")?.onActivePath,
    ).toBe(false);
    expect(general.branch.offPathMessages[0]?.text).toBe("OFF-PATH-TEXT");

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

    const context = readerContext(reader.files);
    vm.runInContext(script, context);
    await flush();
    const sanitized = context.sanitized as string[];
    expect(sanitized.some((html) => html.includes(LONG_PROMPT))).toBe(true);
    expect(sanitized.join("\n")).not.toContain("<script>");
    expect(String(context.document.getElementById("projects").innerHTML)).toContain(
      "&lt;script&gt;",
    );
    context.document.getElementById("print").listeners.click?.({});
    expect(context.window.printed).toBe(true);
    context.document.getElementById("profile-full").listeners.click?.({});
    await flush();
    expect(sanitized.some((html) => html.includes("FULL-ONLY-MARKER"))).toBe(true);
    context.document.getElementById("search").listeners.input?.({
      target: { value: "END-OF-PROMPT-UNIQUE" },
    });
    await flush();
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

type Listener = (event?: {
  target?: { value?: string; getAttribute?: (name: string) => string | null };
}) => void;

/** The index page's embedded document, which is what reader.js parses. */
function embeddedReaderIndex(
  files: readonly { relativePath: string; bytes: Uint8Array }[],
): string {
  const html = textOf(files, "/index.html");
  const match =
    /<script id="reader-data" type="application\/json">([\s\S]*?)<\/script>/u.exec(
      html,
    );
  return match?.[1] ?? "";
}

/** Reads one conversation's data file the way the browser does: as a script. */
function conversationData(
  files: readonly { relativePath: string; bytes: Uint8Array }[],
  id: string,
): ReaderConversationData {
  const index = JSON.parse(textOf(files, "/reader-data.json")) as {
    conversations: { canonicalConversationId: string; dataFile: string }[];
  };
  const entry = index.conversations.find(
    (item) => item.canonicalConversationId === id,
  );
  expect(entry).toBeDefined();
  const sandbox = { window: {} as { CBM_READER_DATA?: Record<string, unknown> } };
  vm.runInNewContext(
    textOf(files, "/" + (entry?.dataFile ?? "")),
    sandbox,
  );
  return sandbox.window.CBM_READER_DATA?.[id] as ReaderConversationData;
}

interface ReaderConversationData {
  source: { standardMarkdownSha256: string; fullFidelityMarkdownSha256: string };
  display: { standardHtml: string; fullFidelityHtml: string };
  prompts: { text: string; anchor: string }[];
  attachments: { contentType: string; archiveRelativePath: string | null }[];
  branch: {
    nodes: { id: string; onActivePath: boolean }[];
    offPathMessages: { text: string }[];
  };
}

async function flush(): Promise<void> {
  for (let round = 0; round < 6; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * A minimal DOM for reader.js. Conversation data files are served from the
 * generated file set when the reader appends a script element, exactly like
 * the browser loads them over file://.
 */
function readerContext(
  files: readonly { relativePath: string; bytes: Uint8Array }[],
) {
  const sanitized: string[] = [];
  const loadedScripts: string[] = [];
  function element() {
    return {
      textContent: "",
      innerHTML: "",
      value: "",
      listeners: {} as Record<string, Listener>,
      addEventListener(type: string, fn: Listener) {
        this.listeners[type] = fn;
      },
      attributes: {} as Record<string, string>,
      setAttribute(name: string, value: string) {
        this.attributes[name] = value;
      },
      getAttribute(name: string) {
        return this.attributes[name] ?? null;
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
  getElementById("reader-data").textContent = embeddedReaderIndex(files);
  const document = {
    getElementById,
    querySelectorAll() {
      return [];
    },
    createElement(tag: string) {
      return {
        tagName: tag,
        src: "",
        onload: null as null | (() => void),
        onerror: null as null | (() => void),
      };
    },
    head: {
      appendChild(node: {
        src: string;
        onload: null | (() => void);
        onerror: null | (() => void);
      }) {
        loadedScripts.push(node.src);
        setTimeout(() => {
          const file = files.find(
            (entry) =>
              entry.relativePath === "Derived/Offline Reader/" + node.src,
          );
          if (file === undefined) {
            node.onerror?.();
            return;
          }
          vm.runInContext(new TextDecoder().decode(file.bytes), context);
          node.onload?.();
        }, 0);
      },
    },
  };
  const context = vm.createContext({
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
    loadedScripts,
  }) as {
    document: typeof document;
    window: { print(): void; printed: boolean; document: typeof document };
    sanitized: string[];
    loadedScripts: string[];
  };
  return context;
}

describe("offline reader verified findings", () => {
  const assetHref =
    "../../General/Alpha%20conversation/Attachments/chart.png";

  async function openReader(
    conversations: Parameters<typeof generateOfflineReader>[0]["conversations"],
  ) {
    const reader = generateOfflineReader({
      vendors: vendors(),
      conversations,
    });
    const script = textOf(reader.files, "/reader.js");
    const context = readerContext(reader.files);
    vm.runInContext(script, context);
    await flush();
    return { files: reader.files, context };
  }

  async function search(
    context: ReturnType<typeof readerContext>,
    query: string,
  ): Promise<{ projects: string; view: string; attachments: string }> {
    context.document.getElementById("search").listeners.input?.({
      target: { value: query },
    });
    await flush();
    return {
      projects: String(context.document.getElementById("projects").innerHTML),
      view: String(context.document.getElementById("view").innerHTML),
      attachments: String(
        context.document.getElementById("attachments").innerHTML,
      ),
    };
  }

  it("rebases reader asset links onto the same archive files as Conversation.md", async () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "conv-alpha",
      messages: [
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [{ type: "text", text: "see chart" }],
        },
        {
          messageId: "m-image",
          sourceRole: "assistant",
          content: [
            {
              type: "image",
              altText: "chart alt",
              asset: {
                sourceId: "img-1",
                originalName: "chart.png",
                mimeType: "image/png",
                sha256: SHA,
                sourceCategory: "image",
              },
            },
          ],
        },
      ],
    });
    const markdown = [
      "![chart alt](Attachments/chart.png)",
      "",
      "- Stored file: [chart.png](Attachments/chart.png)",
    ].join("\n");
    const { files, context } = await openReader([
      {
        conversationId: "conv-alpha",
        projectId: null,
        projectTitle: null,
        title: "Alpha conversation",
        standardMarkdown: markdown,
        fullFidelityMarkdown: markdown,
        conversation,
        attachmentLinks: [
          {
            sourceId: "img-1",
            archiveRelativePath:
              "General/Alpha conversation/Attachments/chart.png",
          },
        ],
      },
    ]);
    const display = conversationData(files, "conv-alpha").display.standardHtml;
    expect(display).toContain(`src="${assetHref}"`);
    expect(display).toContain(`href="${assetHref}"`);
    expect(display).not.toMatch(/\b(?:href|src)="Attachments\/chart\.png"/);
    const attachments = String(
      context.document.getElementById("attachments").innerHTML,
    );
    expect(attachments).toContain(`<a href="${assetHref}">`);
    expect(attachments).toContain(
      "General/Alpha conversation/Attachments/chart.png",
    );
  });

  it("replaces a filtered selection in the article and print surface, loading data only on demand", async () => {
    const alpha = normalizeProviderExposedConversation({
      conversationId: "conv-alpha",
      messages: [
        {
          messageId: "a1",
          sourceRole: "assistant",
          content: [{ type: "text", text: "VISIBLE-ASSISTANT-MARKER" }],
        },
      ],
    });
    const beta = normalizeProviderExposedConversation({
      conversationId: "conv-beta",
      messages: [
        {
          messageId: "b1",
          sourceRole: "user",
          content: [{ type: "text", text: "BETA-ONLY-PROMPT" }],
        },
      ],
    });
    const { context } = await openReader([
      {
        conversationId: "conv-alpha",
        projectId: null,
        projectTitle: null,
        title: "Alpha conversation",
        standardMarkdown: "VISIBLE-ASSISTANT-MARKER",
        fullFidelityMarkdown: "VISIBLE-ASSISTANT-MARKER",
        conversation: alpha,
      },
      {
        conversationId: "conv-beta",
        projectId: null,
        projectTitle: null,
        title: "Beta conversation",
        standardMarkdown: "BETA-ONLY-PROMPT",
        fullFidelityMarkdown: "BETA-ONLY-PROMPT",
        conversation: beta,
      },
    ]);
    expect(String(context.document.getElementById("view").innerHTML)).toContain(
      "VISIBLE-ASSISTANT-MARKER",
    );
    // Only the first conversation's file has been requested so far.
    expect(context.loadedScripts).toHaveLength(1);
    const matched = await search(context, "BETA-ONLY-PROMPT");
    expect(matched.projects).toContain("conv-beta");
    expect(matched.projects).not.toContain("conv-alpha");
    expect(matched.view).toContain("BETA-ONLY-PROMPT");
    expect(matched.view).not.toContain("VISIBLE-ASSISTANT-MARKER");
    expect(context.loadedScripts).toHaveLength(2);
    const empty = await search(context, "NO-MATCH-SENTINEL");
    expect(empty.projects).not.toContain("conv-alpha");
    expect(empty.projects).not.toContain("conv-beta");
    expect(empty.view).toBe("");
    // A conversation that was already opened is never requested twice.
    await search(context, "");
    await search(context, "BETA-ONLY-PROMPT");
    expect(context.loadedScripts).toHaveLength(2);
  });

  it("stamps message ids only on the canonical h3 transcript heading of Full Fidelity", () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "conv-headings",
      messages: [
        {
          messageId: "m1",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "# Message 2\n\nFAKE-HEADING-BODY" },
          ],
        },
        {
          messageId: "m2",
          sourceRole: "user",
          content: [{ type: "text", text: "REAL-PROMPT-TWO" }],
        },
      ],
    });
    // The transcript heading "### Message N" exists only in Full Fidelity
    // (spec 05 43.9); reply headings are demoted, so a reply that imitates
    // the heading is an h4 and never receives the navigation id.
    const html = renderReaderDisplayHtml(
      renderCanonicalMarkdown({
        conversation,
        profile: "full-fidelity",
        title: "Headings",
      }),
      "full-fidelity",
    );
    expect(html.match(/id="message-2"/g)).toEqual(['id="message-2"']);
    expect(html).toContain("<h4>Message 2</h4>");
    expect(html).not.toContain('<h4 id="message-2">');
    const fake = html.indexOf("FAKE-HEADING-BODY");
    const heading = html.indexOf('<h3 id="message-2">Message 2</h3>');
    const prompt = html.indexOf("REAL-PROMPT-TWO", heading);
    expect(fake).toBeGreaterThan(-1);
    expect(heading).toBeGreaterThan(fake);
    expect(prompt).toBeGreaterThan(heading);
  });

  it("in the reading copy a reply heading can never claim a message anchor (regression: demoted reply heading was stamped message-2)", () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "conv-headings",
      messages: [
        {
          messageId: "m1",
          sourceRole: "assistant",
          content: [
            { type: "text", text: "# Message 2\n\nFAKE-HEADING-BODY" },
          ],
        },
        {
          messageId: "m2",
          sourceRole: "user",
          content: [{ type: "text", text: "REAL-PROMPT-TWO" }],
        },
      ],
    });
    const markdown = renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "Headings",
    });
    // The reading copy demotes the reply's "# Message 2" to an h3 (REQ-OUT-033).
    expect(markdown).toContain("### Message 2");
    const html = renderReaderDisplayHtml(markdown, "reading");
    expect(html).toContain("<h3>Message 2</h3>");
    expect(html).not.toContain('id="message-');
    expect(html).toContain('<h2 id="turn-1">You · 1</h2>');
  });

  it("keeps visible fenced code carried in reply Markdown in the reading copy (spec 05 43.6)", () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "conv-fenced",
      messages: [
        {
          messageId: "f1",
          sourceRole: "user",
          content: [{ type: "text", text: "show code" }],
        },
        {
          messageId: "f2",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "Here:\n\n```js\nconsole.log('visible-in-reading-copy');\n```",
            },
          ],
        },
      ],
    });
    const markdown = renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "Fenced",
    });
    const html = renderReaderDisplayHtml(markdown, "reading");
    expect(html).toContain("<pre><code");
    expect(html).toContain("visible-in-reading-copy");
  });

  it("stamps turn ids only on the reading copy's '## You · N' headings, in order", () => {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "conv-turns",
      messages: [
        {
          messageId: "m1",
          sourceRole: "user",
          content: [{ type: "text", text: "FIRST-PROMPT" }],
        },
        {
          messageId: "m2",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "# You · 2\n\n## You · 1\n\nFAKE-TURN-BODY",
            },
          ],
        },
        {
          messageId: "m3",
          sourceRole: "user",
          content: [{ type: "text", text: "SECOND-PROMPT" }],
        },
      ],
    });
    const markdown = renderCanonicalMarkdown({
      conversation,
      profile: "standard",
      title: "Turns",
    });
    const html = renderReaderDisplayHtml(markdown, "reading");
    expect(html.match(/id="turn-1"/g)).toEqual(['id="turn-1"']);
    expect(html.match(/id="turn-2"/g)).toEqual(['id="turn-2"']);
    expect(html).not.toContain("id=\"message-");
    // The reply's imitation of "You · 2" is a demoted heading without an id:
    // two such headings exist, only the real turn marker is an anchor.
    expect(html.match(/<h[1-6][^>]*>You · 2<\/h[1-6]>/gu)).toHaveLength(2);
    expect(html.match(/<h2 id="turn-2">You · 2<\/h2>/gu)).toHaveLength(1);
    expect(html.indexOf('id="turn-1"')).toBeLessThan(html.indexOf("FIRST-PROMPT"));
    expect(html.indexOf('id="turn-2"')).toBeGreaterThan(
      html.indexOf("FAKE-TURN-BODY"),
    );
    expect(html.indexOf('id="turn-2"')).toBeLessThan(html.indexOf("SECOND-PROMPT"));
  });

  it("searches off-path text, project titles, attachment names, and decoded article text", async () => {
    const offPath = normalizeProviderExposedConversation({
      conversationId: "conv-offpath",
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
          content: [{ type: "text", text: "OFFPATH-VISIBLE-ONLY" }],
          sourceExtras: { sourceNodeId: "d" },
        },
        {
          messageId: "m-user",
          sourceRole: "user",
          content: [{ type: "text", text: "visible prompt" }],
          sourceExtras: { sourceNodeId: "a" },
        },
        {
          messageId: "m-assistant",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "Entity AT&amp;T stays encoded in source.",
            },
            {
              type: "file-attachment",
              asset: {
                sourceId: "file-panel",
                originalName: "PANEL-SEARCH-NAME.txt",
                mimeType: "text/plain",
                sha256: SHA,
                sourceCategory: "file",
              },
            },
          ],
          sourceExtras: { sourceNodeId: "c" },
        },
      ],
    });
    const titled = normalizeProviderExposedConversation({
      conversationId: "conv-title",
      messages: [
        {
          messageId: "p1",
          sourceRole: "user",
          content: [{ type: "text", text: "ordinary project body" }],
        },
      ],
    });
    const entityMarkdown = "Entity AT&amp;T stays encoded in source.";
    const { context } = await openReader([
      {
        conversationId: "conv-offpath",
        projectId: null,
        projectTitle: null,
        title: "Offpath conversation",
        standardMarkdown: entityMarkdown,
        fullFidelityMarkdown: entityMarkdown,
        conversation: offPath,
        attachmentLinks: [
          {
            sourceId: "file-panel",
            archiveRelativePath:
              "General/Offpath conversation/Attachments/PANEL-SEARCH-NAME.txt",
          },
        ],
      },
      {
        conversationId: "conv-title",
        projectId: "project-title",
        projectTitle: "PROJECT-TITLE-ONLY",
        title: "Other conversation",
        standardMarkdown: "ordinary project body",
        fullFidelityMarkdown: "ordinary project body",
        conversation: titled,
      },
    ]);
    expect((await search(context, "OFFPATH-VISIBLE-ONLY")).projects).toContain(
      "conv-offpath",
    );
    expect((await search(context, "PROJECT-TITLE-ONLY")).projects).toContain(
      "conv-title",
    );
    expect((await search(context, "PROJECT-TITLE-ONLY")).projects).not.toContain(
      "conv-offpath",
    );
    expect((await search(context, "AT&T")).projects).toContain("conv-offpath");
    expect((await search(context, "PANEL-SEARCH-NAME.txt")).projects).toContain(
      "conv-offpath",
    );
  });

  it("keeps dollars in indented code literal and still renders paragraph math", () => {
    const indented = renderReaderDisplayHtml("    indented $code-math$");
    expect(indented).toContain("<pre><code>indented $code-math$");
    expect(indented).not.toContain("reader-math");
    const afterParagraph = renderReaderDisplayHtml(
      "price\n\n    indented $code-math$",
    );
    expect(afterParagraph).toContain("indented $code-math$");
    expect(afterParagraph).not.toContain("reader-math");
    expect(renderReaderDisplayHtml("price\n    still $x^2$")).toContain(
      "reader-math",
    );
    expect(renderReaderDisplayHtml("`inline $code-math$`")).not.toContain(
      "reader-math",
    );
    expect(renderReaderDisplayHtml("```\n$fenced-math$\n```")).not.toContain(
      "reader-math",
    );
    expect(renderReaderDisplayHtml("Assistant $E=mc^2$")).toContain(
      "reader-math",
    );
  });
});

describe("SEC-PRIV-001 derived share copy", () => {
  const source = [
    "https://app.example/cb#access_token=supersecretvalue",
    "__Secure-next-auth.session-token=opaquesessionsecret",
    "__Host-csrf=hostcookiesecret",
  ].join("\n");

  it("omits fragment tokens and bare cookie assignments from share artifacts", () => {
    const derived = createDerivedShareCopy(source);
    const generated = generateRedactedShareCopy({
      conversationId: "conv-sec-priv",
      acceptedMarkdown: [
        { role: "standard-markdown", text: source },
        { role: "full-fidelity-markdown", text: source },
      ],
    });
    const emitted = [
      derived.redactedText,
      ...generated.files.map((file) =>
        new TextDecoder().decode(file.bytes),
      ),
    ].join("\n");
    expect(source).toContain("supersecretvalue");
    expect(emitted).not.toContain("supersecretvalue");
    expect(emitted).not.toContain("opaquesessionsecret");
    expect(emitted).not.toContain("hostcookiesecret");
    expect(emitted).not.toContain("__Secure-");
    expect(emitted).not.toContain("__Host-");
    expect(derived.automaticShareAllowed).toBe(false);
  });
});
