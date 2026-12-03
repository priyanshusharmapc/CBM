import vm from "node:vm";

import { describe, expect, it } from "vitest";

import { CURRENT_CONVERSATION_FILENAMES } from "../../src/archive/path-planner.js";
import {
  createOfficialExportFileMapSource,
  ingestOfficialOpenAiExport,
} from "../../src/ingest/official-export.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import {
  ATTACHMENT_BYTES,
  IDS,
  exportConversations,
} from "../fixtures/round8/fake-account.js";
import { renderCorpus } from "../fixtures/round9/corpus.js";
import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import {
  generateOfflineReader,
  generateOfflineReaderYielding,
  offlineReaderConversationDataPath,
  readOfflineReaderInputKey,
  renderReaderDisplayHtml,
  type OfflineReaderConversationInput,
} from "../../src/render/offline-reader.js";
import { sha256Text } from "../../src/shared/sha256.js";
import {
  verifyOptionalDerivedOutputs,
  type CanonicalOptionalSource,
  type OptionalDerivedArtifact,
} from "../../src/verify/optional-derived-output-verifier.js";
import {
  SYNTHETIC_IMAGE_ARCHIVE_PATH,
  readerVendors,
  syntheticReaderArchive,
} from "../helpers/synthetic-reader-archive.js";

/**
 * Spec 05 43.10: archive-level reader, one index page plus one data file per
 * conversation, loaded on demand; derived and disposable.
 */

const ROOT = "Derived/Offline Reader/";

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function generate(
  conversations: readonly OfflineReaderConversationInput[],
  reuse?: Parameters<typeof generateOfflineReader>[0]["reuse"],
) {
  return generateOfflineReader({
    conversations,
    vendors: readerVendors(),
    ...(reuse === undefined ? {} : { reuse }),
  });
}

function sourcesOf(
  inputs: readonly OfflineReaderConversationInput[],
): CanonicalOptionalSource[] {
  return inputs.map((input) => ({
    conversation: input.conversation,
    standardMarkdown: input.standardMarkdown,
    fullFidelityMarkdown: input.fullFidelityMarkdown,
  }));
}

function artifacts(
  files: readonly { relativePath: string; bytes: Uint8Array }[],
): OptionalDerivedArtifact[] {
  return files.map((file) => ({
    relativePath: file.relativePath,
    bytes: file.bytes,
  }));
}

/** Shell of index.html with the inert reader-data element removed. */
function readerShell(html: string): string {
  const open = '<script id="reader-data" type="application/json">';
  const openAt = html.indexOf(open);
  if (openAt < 0) {
    return html;
  }
  const readerJsAt = html.indexOf('<script src="reader.js">', openAt);
  const end = readerJsAt >= 0 ? readerJsAt : html.length;
  return html.slice(0, openAt) + html.slice(end);
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength &&
    left.every((byte, index) => byte === right[index])
  );
}

/** Replaces one file's bytes and proves the mutation really changed them. */
function mutateFile(
  files: readonly OptionalDerivedArtifact[],
  path: string,
  change: (text: string) => string,
): OptionalDerivedArtifact[] {
  const before = files.find((file) => file.relativePath === path);
  expect(before).toBeDefined();
  const after = new TextEncoder().encode(change(decode(before?.bytes ?? new Uint8Array())));
  expect(sameBytes(before?.bytes ?? new Uint8Array(), after)).toBe(false);
  return files.map((file) =>
    file.relativePath === path ? { relativePath: path, bytes: after } : file,
  );
}

function dataPathOf(id: string): string {
  return offlineReaderConversationDataPath(id);
}

describe("offline reader file set", () => {
  it("is an index page plus one script data file per conversation, all under Derived/Offline Reader", () => {
    const archive = syntheticReaderArchive(5);
    const reader = generate(archive.inputs);
    const paths = reader.files.map((file) => file.relativePath);

    for (const required of [
      "index.html",
      "reader.js",
      "reader.css",
      "reader-data.json",
      "reader-manifest.json",
      "reader-cache/search-index.json",
      "vendor/purify.min.js",
      "vendor/katex.min.js",
      "vendor/katex.min.css",
    ]) {
      expect(paths).toContain(ROOT + required);
    }
    expect(paths.some((path) => path.includes("/vendor/fonts/"))).toBe(true);

    const dataFiles = paths.filter((path) => path.startsWith(ROOT + "data/"));
    expect(dataFiles).toHaveLength(5);
    for (const input of archive.inputs) {
      expect(dataFiles).toContain(dataPathOf(input.conversationId));
    }
    for (const path of dataFiles) {
      expect(path).toMatch(/^Derived\/Offline Reader\/data\/c-[0-9a-f]{32}\.js$/u);
    }

    // Nothing is outside the reader directory and nothing is a canonical name.
    const canonicalNames = new Set<string>(CURRENT_CONVERSATION_FILENAMES);
    for (const path of paths) {
      expect(path.startsWith(ROOT)).toBe(true);
      expect(canonicalNames.has(path.split("/").at(-1) ?? "")).toBe(false);
    }

    // The manifest lists every file but itself, with hashes of the real bytes.
    const listed = (reader.manifest.files as { relativePath: string; sha256: string }[]);
    expect(listed.map((file) => file.relativePath).sort()).toEqual(
      paths.filter((path) => path !== ROOT + "reader-manifest.json").sort(),
    );
    expect(reader.manifest.conversationDataLoading).toBe("on-demand-script-files");
    expect(reader.manifest.networkRequestsAllowed).toBe(false);
    expect(reader.manifest.entryPoint).toBe(ROOT + "index.html");
  });

  it("carries the list and search data in the index page and no conversation content", () => {
    const archive = syntheticReaderArchive(3);
    const reader = generate(archive.inputs);
    const byPath = new Map(reader.files.map((file) => [file.relativePath, file]));
    const html = decode(byPath.get(ROOT + "index.html")?.bytes ?? new Uint8Array());
    const indexJson = decode(byPath.get(ROOT + "reader-data.json")?.bytes ?? new Uint8Array());
    const embedded = /<script id="reader-data" type="application\/json">([\s\S]*?)<\/script>/u.exec(html);
    expect(embedded).not.toBeNull();
    const embeddedDoc = JSON.parse(embedded?.[1] ?? "") as {
      conversations: { title: string; dataFile: string }[];
      searchRecords: { field: string; text: string }[];
    };
    const listDoc = JSON.parse(indexJson) as {
      conversations: { title: string; dataFile: string }[];
      searchRecords?: unknown;
      searchRecordsSha256: string;
    };
    // The index page carries the list and the search data. reader-data.json
    // keeps the list and a hash of the search data, not a third copy of the text.
    expect(listDoc.conversations).toEqual(embeddedDoc.conversations);
    expect(listDoc.searchRecords).toBeUndefined();
    expect(listDoc.searchRecordsSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(embeddedDoc.conversations.map((entry) => entry.title).sort()).toEqual(
      archive.inputs.map((input) => input.title).sort(),
    );
    expect(embeddedDoc.searchRecords.length).toBeGreaterThan(0);
    // Rendered display HTML lives only in the per-conversation files.
    expect(html).not.toContain("reader-math");
    expect(html).not.toContain("katex-display");
    expect(indexJson).not.toContain("reader-math");
    expect(indexJson).not.toContain("standardHtml");
    // Opening index.html needs only local files: no remote URL in the shell.
    const shell = readerShell(html);
    expect(shell).not.toMatch(/https?:\/\//u);
    expect(shell).toContain("connect-src 'none'");
    for (const name of ["reader.js", "reader.css"]) {
      expect(decode(byPath.get(ROOT + name)?.bytes ?? new Uint8Array())).not.toMatch(
        /https?:\/\//u,
      );
    }
    expect(html).toContain("connect-src 'none'");
  });

  it("is deterministic: identical input gives identical bytes", () => {
    const archive = syntheticReaderArchive(4);
    const first = generate(archive.inputs);
    const second = generate([...archive.inputs].reverse());
    expect(first.files.map((file) => file.relativePath)).toEqual(
      second.files.map((file) => file.relativePath),
    );
    for (const [index, file] of first.files.entries()) {
      expect(sameBytes(file.bytes, second.files[index]?.bytes ?? new Uint8Array())).toBe(true);
    }
  });

  it("keeps an unchanged conversation's file byte for byte and renders only the changed one", () => {
    const archive = syntheticReaderArchive(4);
    const first = generate(archive.inputs);
    const reuse = new Map<string, { inputSha256: string; script: Uint8Array }>();
    for (const input of archive.inputs) {
      const file = first.files.find(
        (entry) => entry.relativePath === dataPathOf(input.conversationId),
      );
      const key = readOfflineReaderInputKey(file?.bytes ?? new Uint8Array());
      expect(key).toMatch(/^[0-9a-f]{64}$/u);
      reuse.set(input.conversationId, {
        inputSha256: key ?? "",
        script: file?.bytes ?? new Uint8Array(),
      });
    }
    const changedId = archive.inputs[1]?.conversationId ?? "";
    const changedInputs = archive.inputs.map((input) =>
      input.conversationId === changedId
        ? {
            ...input,
            standardMarkdown: input.standardMarkdown + "\n\nEDITED-LATER\n",
          }
        : input,
    );
    const rendered: string[] = [];
    const second = generateOfflineReader({
      conversations: changedInputs,
      vendors: readerVendors(),
      reuse,
      onConversationRendered: (id) => rendered.push(id),
    });
    expect(rendered).toEqual([changedId]);
    for (const input of archive.inputs) {
      const file = second.files.find(
        (entry) => entry.relativePath === dataPathOf(input.conversationId),
      );
      const text = decode(file?.bytes ?? new Uint8Array());
      const original = decode(
        first.files.find((entry) => entry.relativePath === dataPathOf(input.conversationId))
          ?.bytes ?? new Uint8Array(),
      );
      if (input.conversationId === changedId) {
        expect(text).toContain("window.CBM_READER_DATA");
        expect(text).not.toBe(original);
        expect(text).toContain(sha256Text(input.standardMarkdown + "\n\nEDITED-LATER\n"));
      } else {
        expect(text).toBe(original);
      }
    }
    // The index page still searches the edited text. The slim list file does not.
    const indexHtml = decode(
      second.files.find((file) => file.relativePath === ROOT + "index.html")?.bytes ??
        new Uint8Array(),
    );
    const listJson = decode(
      second.files.find((file) => file.relativePath === ROOT + "reader-data.json")?.bytes ??
        new Uint8Array(),
    );
    expect(indexHtml).toContain("EDITED-LATER");
    expect(listJson).not.toContain("EDITED-LATER");
  });

  it("does not reuse a file whose input changed in any way (title, attachment link, normalized content)", () => {
    const archive = syntheticReaderArchive(3);
    const first = generate(archive.inputs);
    const target = archive.inputs[1] as OfflineReaderConversationInput;
    const file = first.files.find(
      (entry) => entry.relativePath === dataPathOf(target.conversationId),
    );
    const key = readOfflineReaderInputKey(file?.bytes ?? new Uint8Array()) ?? "";
    const reuse = new Map([
      [
        target.conversationId,
        { inputSha256: key, script: new TextEncoder().encode("/* stale */") },
      ],
    ]);
    const retitled = archive.inputs.map((input) =>
      input === target ? { ...input, title: input.title + " (renamed)" } : input,
    );
    const second = generate(retitled, reuse);
    expect(
      decode(
        second.files.find((entry) => entry.relativePath === dataPathOf(target.conversationId))
          ?.bytes ?? new Uint8Array(),
      ),
    ).not.toContain("/* stale */");
  });
});

describe("offline reader sanitization", () => {
  const HOSTILE = '</script><script>window.__pwned=1</script><img src=x onerror="window.__pwned=2">';

  function hostileInput(): OfflineReaderConversationInput {
    const conversation = normalizeProviderExposedConversation({
      conversationId: "conv-hostile",
      messages: [
        {
          messageId: "h-u",
          sourceRole: "user",
          content: [{ type: "text", text: HOSTILE + "   line separator" }],
        },
        {
          messageId: "h-a",
          sourceRole: "assistant",
          content: [
            { type: "text", text: HOSTILE + " [x](javascript:alert(1)) ![i](https://evil.example/p.png)" },
            {
              type: "file-attachment",
              asset: {
                sourceId: "file-evil",
                originalName: '"><img src=x onerror=alert(1)>.txt',
                mimeType: "text/plain",
                sha256: "ab".repeat(32),
                sourceCategory: "file",
              },
            },
          ],
        },
      ],
    });
    const title = HOSTILE + " title";
    return {
      conversationId: "conv-hostile",
      projectId: "project-evil",
      projectTitle: HOSTILE + " project",
      title,
      standardMarkdown: renderCanonicalMarkdown({ conversation, profile: "standard", title }),
      fullFidelityMarkdown: renderCanonicalMarkdown({ conversation, profile: "full-fidelity", title }),
      conversation,
      attachmentLinks: [
        { sourceId: "file-evil", archiveRelativePath: "General/Evil/Attachments/a b.txt" },
      ],
    };
  }

  it("never lets a title, project, file name or content close a script or break out of its literal", () => {
    const reader = generate([hostileInput()]);
    const html = decode(reader.files.find((file) => file.relativePath === ROOT + "index.html")?.bytes ?? new Uint8Array());
    // Only the four structural script elements exist.
    expect(html.match(/<script/gu)).toHaveLength(4);
    expect(html.match(/<\/script>/gu)).toHaveLength(4);
    expect(html).not.toContain("<img src=x");

    const dataFile = reader.files.find((file) => file.relativePath === dataPathOf("conv-hostile"));
    const script = decode(dataFile?.bytes ?? new Uint8Array());
    expect(script).not.toContain("<");
    expect(script).not.toContain(" ");
    expect(script).not.toContain(" ");

    // The data script is data: evaluating it only defines the record and
    // runs nothing else.
    const sandbox: { window: { CBM_READER_DATA?: Record<string, { title: string }> } } = {
      window: {},
    };
    vm.runInNewContext(script, sandbox);
    expect(Object.keys((sandbox.window as Record<string, unknown>)).sort()).toEqual(["CBM_READER_DATA"]);
    expect(sandbox.window.CBM_READER_DATA?.["conv-hostile"]?.title).toBe(HOSTILE + " title");
    expect((sandbox as unknown as Record<string, unknown>).__pwned).toBeUndefined();

    // The rendered display HTML holds no executable markup: raw HTML in
    // conversation text is escaped, links with script protocols are dropped,
    // and no element is created from conversation text.
    const data = (sandbox.window.CBM_READER_DATA?.["conv-hostile"] as unknown) as {
      display: { standardHtml: string; fullFidelityHtml: string };
    };
    for (const display of [data.display.standardHtml, data.display.fullFidelityHtml]) {
      expect(display).not.toMatch(/<script/iu);
      expect(display).not.toMatch(/<img[^>]*onerror/iu);
      expect(display).not.toMatch(/href="javascript:/iu);
    }
  });

  it("escapes titles, project names, attachment names and paths when the client renders them", async () => {
    const reader = generate([hostileInput()]);
    // The same DOM harness the browser-free reader tests use, with a
    // sanitizer that only mirrors DOMPurify's removal of script elements.
    const html: Record<string, string> = {};
    const listeners: Record<string, (event?: { target?: { value?: string; getAttribute?: (n: string) => string | null } }) => void> = {};
    const element = (id: string) => ({
      id,
      textContent: "",
      set innerHTML(value: string) {
        html[id] = value;
      },
      get innerHTML() {
        return html[id] ?? "";
      },
      addEventListener(type: string, fn: (event?: { target?: { value?: string; getAttribute?: (n: string) => string | null } }) => void) {
        listeners[id + ":" + type] = fn;
      },
      setAttribute() {
        return;
      },
      getAttribute() {
        return null;
      },
    });
    const elements = new Map<string, ReturnType<typeof element>>();
    const getElementById = (id: string) => {
      const existing = elements.get(id) ?? element(id);
      elements.set(id, existing);
      return existing;
    };
    getElementById("reader-data").textContent = decode(
      reader.files.find((file) => file.relativePath === ROOT + "reader-data.json")?.bytes ?? new Uint8Array(),
    );
    const context = vm.createContext({
      document: {
        getElementById,
        querySelectorAll: () => [],
        createElement: () => ({ src: "", onload: null as null | (() => void), onerror: null as null | (() => void) }),
        head: {
          appendChild(node: { src: string; onload: null | (() => void) }) {
            setTimeout(() => {
              vm.runInContext(
                decode(reader.files.find((file) => file.relativePath === ROOT + node.src)?.bytes ?? new Uint8Array()),
                context,
              );
              node.onload?.();
            }, 0);
          },
        },
      },
      window: {},
      DOMPurify: { sanitize: (value: string) => value },
      katex: { render: () => undefined },
    });
    vm.runInContext(
      decode(reader.files.find((file) => file.relativePath === ROOT + "reader.js")?.bytes ?? new Uint8Array()),
      context,
    );
    for (let round = 0; round < 6; round += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const rendered = [html.projects, html.attachments, html.outline, html.branch].join("\n");
    expect(html.projects).toContain("&lt;/script&gt;&lt;script&gt;");
    expect(html.attachments).toContain("&quot;&gt;&lt;img src=x onerror=alert(1)&gt;.txt");
    // The stored path is percent-encoded into the link, never raw markup.
    expect(html.attachments).toContain('href="../../General/Evil/Attachments/a%20b.txt"');
    expect(rendered).not.toMatch(/<script/iu);
    expect(rendered).not.toMatch(/<img/iu);
    // The title element is assigned as text, so it cannot become markup.
    expect(getElementById("current-title").textContent).toBe(HOSTILE + " title");
  });
});

describe("offline reader verification (T041) of the on-demand layout", () => {
  function build() {
    const archive = syntheticReaderArchive(4);
    const reader = generate(archive.inputs);
    return {
      archive,
      files: artifacts(reader.files),
      sources: sourcesOf(archive.inputs),
    };
  }

  function verify(
    sources: readonly CanonicalOptionalSource[],
    files: readonly OptionalDerivedArtifact[],
  ) {
    return verifyOptionalDerivedOutputs({
      canonicalSources: sources,
      optionalArtifacts: files,
    });
  }

  function check(result: ReturnType<typeof verify>, id: string) {
    return result.checks.find((item) => item.id === id);
  }

  it("passes a freshly generated reader", () => {
    const { files, sources } = build();
    const result = verify(sources, files);
    expect(result.disposition).toBe("pass");
    expect(check(result, "reader:identity")?.disposition).toBe("pass");
    expect(check(result, "reader:offline-safety")?.disposition).toBe("pass");
    expect(check(result, "files:offline-reader")?.disposition).toBe("pass");
  });

  it("fails when a conversation data file no longer matches the accepted Markdown", () => {
    const { files, sources } = build();
    const target = dataPathOf("conv-math");
    const mutated = mutateFile(files, target, (text) =>
      text.replace(/"standardMarkdownSha256":"[0-9a-f]/u, (match) =>
        match.slice(0, -1) + (match.endsWith("0") ? "1" : "0"),
      ),
    );
    const result = verify(sources, mutated);
    expect(result.disposition).toBe("fail");
    expect(check(result, "reader:identity")?.disposition).toBe("fail");
    expect(check(result, "reader:identity")?.detail).toContain("Markdown identity mismatch");
  });

  it("fails when a conversation's data file is missing, unreferenced or not a reader script", () => {
    const { files, sources } = build();
    const target = dataPathOf("conv-image");
    const removed = files.filter((file) => file.relativePath !== target);
    expect(removed).toHaveLength(files.length - 1);
    const missing = verify(sources, removed);
    expect(missing.disposition).toBe("fail");
    expect(check(missing, "reader:identity")?.detail).toContain("missing conversation data file");

    const orphan = [
      ...files,
      { relativePath: ROOT + "data/c-" + "0".repeat(32) + ".js", bytes: new TextEncoder().encode("// stray\n") },
    ];
    const stray = verify(sources, orphan);
    expect(stray.disposition).toBe("fail");
    expect(check(stray, "reader:identity")?.detail).toContain("unreferenced conversation data file");

    const garbled = mutateFile(files, dataPathOf("conv-math"), (text) => "alert(1);\n" + text);
    const notScript = verify(sources, garbled);
    expect(notScript.disposition).toBe("fail");
    expect(check(notScript, "reader:identity")?.detail).toContain("not a valid reader script");
  });

  it("fails when the reader does not cover every canonical conversation", () => {
    const { files, sources } = build();
    const extra: CanonicalOptionalSource = {
      conversation: normalizeProviderExposedConversation({
        conversationId: "conv-not-in-reader",
        messages: [{ messageId: "x", sourceRole: "user", content: [{ type: "text", text: "x" }] }],
      }),
      standardMarkdown: "x",
      fullFidelityMarkdown: "x",
    };
    const result = verify([...sources, extra], files);
    expect(result.disposition).toBe("fail");
    expect(check(result, "reader:identity")?.detail).toContain(
      "canonical conversation conv-not-in-reader is missing from the reader",
    );
  });

  it("fails when the index page stops carrying the list and search data or gains a remote reference", () => {
    const { files, sources } = build();
    const tamperedIndex = mutateFile(files, ROOT + "index.html", (text) =>
      text.replace("Math lesson", "Math lessen"),
    );
    const indexResult = verify(sources, tamperedIndex);
    expect(indexResult.disposition).toBe("fail");
    expect(check(indexResult, "reader:offline-safety")?.disposition).toBe("fail");
    expect(check(indexResult, "reader:offline-safety")?.detail).toContain(
      "does not carry the reader-data conversation list and search data",
    );

    const remote = mutateFile(files, ROOT + "reader.css", (text) =>
      text + "\n@import url(https://example.invalid/x.css);\n",
    );
    const remoteResult = verify(sources, remote);
    expect(remoteResult.disposition).toBe("fail");
    expect(check(remoteResult, "reader:offline-safety")?.detail).toContain(
      "reader.css references a remote URL",
    );

    const noCsp = mutateFile(files, ROOT + "index.html", (text) =>
      text.replace("connect-src 'none'", "connect-src *"),
    );
    const cspResult = verify(sources, noCsp);
    expect(cspResult.disposition).toBe("fail");
    expect(check(cspResult, "reader:offline-safety")?.detail).toContain(
      "index.html does not forbid network connections",
    );

    for (const [label, snippet] of [
      ["script", '<script src="https://evil.example/a.js"></script>'],
      ["link", '<link rel="stylesheet" href="https://evil.example/a.css">'],
      ["image", '<img src="https://evil.example/p.png" alt="">'],
    ] as const) {
      const remoteShell = mutateFile(files, ROOT + "index.html", (text) =>
        text.replace("<head>", "<head>\n" + snippet),
      );
      const shellResult = verify(sources, remoteShell);
      expect(shellResult.disposition, label).toBe("fail");
      expect(check(shellResult, "reader:offline-safety")?.detail).toContain(
        "index.html references a remote URL",
      );
    }
  });

  it("rejects a shell that lost its CSP even when the data block still contains the directive", () => {
    const { files, sources } = build();
    const mutated = mutateFile(files, ROOT + "index.html", (text) => {
      const stripped = text.replace("connect-src 'none'", "connect-src 'self'");
      return stripped.replace(
        '<script id="reader-data" type="application/json">{',
        '<script id="reader-data" type="application/json">{"decoy":"connect-src \'none\'",',
      );
    });
    const html = decode(
      mutated.find((file) => file.relativePath === ROOT + "index.html")?.bytes ??
        new Uint8Array(),
    );
    expect(html).toContain("connect-src 'none'");
    expect(readerShell(html)).not.toContain("connect-src 'none'");
    const result = verify(sources, mutated);
    expect(result.disposition).toBe("fail");
    expect(check(result, "reader:offline-safety")?.detail).toContain(
      "index.html does not forbid network connections",
    );
  });

  it("rejects a reader-data block that can break out of its script element", () => {
    const { files, sources } = build();
    for (const token of ["</script", "</SCRIPT", "<!--"]) {
      const mutated = mutateFile(files, ROOT + "index.html", (text) =>
        text.replace(
          '<script id="reader-data" type="application/json">',
          '<script id="reader-data" type="application/json">' + token,
        ),
      );
      const result = verify(sources, mutated);
      expect(result.disposition, token).toBe("fail");
      expect(check(result, "reader:offline-safety")?.detail).toContain(
        "break out of its script element",
      );
    }
  });

  it("passes T041 when reading-copy text contains links and a remote image", () => {
    const archive = syntheticReaderArchive(1);
    const inputs = archive.inputs.map((input, index) =>
      index === 0
        ? {
            ...input,
            standardMarkdown:
              input.standardMarkdown +
              "\n\n[Reference](https://example.com/reference)\n\n![i](https://evil.example/p.png)\n",
            fullFidelityMarkdown:
              input.fullFidelityMarkdown +
              "\n\n[Reference](https://example.com/reference)\n",
          }
        : input,
    );
    const reader = generate(inputs);
    const html = decode(
      reader.files.find((file) => file.relativePath === ROOT + "index.html")?.bytes ??
        new Uint8Array(),
    );
    expect(html).toContain("https://example.com/reference");
    expect(html).toContain("https://evil.example/p.png");
    expect(readerShell(html)).not.toMatch(/https?:\/\//u);
    const script = reader.files.find((file) => file.relativePath === dataPathOf(inputs[0]!.conversationId));
    const sandbox: { window: { CBM_READER_DATA?: Record<string, { display: { standardHtml: string } }> } } = {
      window: {},
    };
    vm.runInNewContext(decode(script!.bytes), sandbox);
    const display = sandbox.window.CBM_READER_DATA?.[inputs[0]!.conversationId]?.display.standardHtml;
    expect(display).toContain("Image: i");
    expect(display).not.toContain("<img");
    expect(display).toContain('<a href="https://example.com/reference">Reference</a>');
    const result = verify(sourcesOf(inputs), artifacts(reader.files));
    expect(result.disposition).toBe("pass");
    expect(check(result, "reader:offline-safety")?.disposition).toBe("pass");
  });

  it("renders remote image alt and title as text and only embeds known archive attachments", () => {
    const markdown = [
      '![Chart & notes](https://example.invalid/chart.png "Reference figure")',
      '![Remote reference][chart]',
      '[chart]: //example.invalid/chart.png',
      '![Unstored](Attachments/unstored.png)',
      '![Stored](Attachments/chart.png)',
      '[Stored file](Attachments/chart.png)',
    ].join("\n\n");
    const html = renderReaderDisplayHtml(markdown, "full-fidelity", [SYNTHETIC_IMAGE_ARCHIVE_PATH]);
    expect(html).toContain("Image: Chart &amp; notes (Reference figure)");
    expect(html).toContain("Image: Remote reference");
    expect(html).toContain("Image: Unstored");
    expect(html.match(/<img /gu)).toHaveLength(1);
    const local = "../../General/Chart%20talk/Attachments/chart.png";
    expect(html).toContain(`<img src="${local}" alt="Stored" />`);
    expect(html).toContain(`<a href="${local}">Stored file</a>`);
  });

  it("fails T041 on a display-HTML edit that stays a valid script, and does not reuse it", () => {
    const archive = syntheticReaderArchive(2);
    const reader = generate(archive.inputs);
    const files = artifacts(reader.files);
    const sources = sourcesOf(archive.inputs);
    const target = dataPathOf(archive.inputs[0]?.conversationId ?? "");
    const edited = mutateFile(files, target, (text) => {
      const next = text.replace(
        /"standardHtml":"/u,
        '"standardHtml":"DISPLAY-TAMPER ',
      );
      expect(next).not.toBe(text);
      expect(next.startsWith("window.CBM_READER_DATA")).toBe(true);
      return next;
    });
    expect(readOfflineReaderInputKey(
      edited.find((file) => file.relativePath === target)?.bytes ?? new Uint8Array(),
    )).toBeNull();
    const failed = verify(sources, edited);
    expect(failed.disposition).toBe("fail");
    expect(check(failed, "reader:identity")?.detail).toContain("payload self-hash mismatch");
    expect(check(failed, "reader:identity")?.detail).not.toContain("DISPLAY-TAMPER");

    const original = files.find((file) => file.relativePath === target);
    const key = readOfflineReaderInputKey(original?.bytes ?? new Uint8Array()) ?? "";
    const rendered: string[] = [];
    const again = generateOfflineReader({
      conversations: archive.inputs,
      vendors: readerVendors(),
      reuse: new Map([
        [
          archive.inputs[0]?.conversationId ?? "",
          {
            inputSha256: key,
            script: edited.find((file) => file.relativePath === target)?.bytes ?? new Uint8Array(),
          },
        ],
      ]),
      onConversationRendered: (id) => rendered.push(id),
    });
    expect(rendered).toContain(archive.inputs[0]?.conversationId);
    const rewritten = decode(
      again.files.find((file) => file.relativePath === target)?.bytes ?? new Uint8Array(),
    );
    expect(rewritten).not.toContain("DISPLAY-TAMPER");
    expect(rewritten).toBe(decode(original?.bytes ?? new Uint8Array()));
  });

  it("yields between conversations and during finalization without changing the synchronous bytes", async () => {
    const archive = syntheticReaderArchive(4);
    let yields = 0;
    let sawTimer = false;
    const timer = setTimeout(() => {
      sawTimer = true;
    }, 0);
    const yielded = await generateOfflineReaderYielding(
      { conversations: archive.inputs, vendors: readerVendors() },
      async () => {
        yields += 1;
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      },
    );
    clearTimeout(timer);
    expect(yields).toBeGreaterThan(archive.inputs.length);
    expect(sawTimer).toBe(true);
    const sync = generate(archive.inputs);
    expect(yielded.files.map((file) => file.relativePath)).toEqual(
      sync.files.map((file) => file.relativePath),
    );
    for (const [index, file] of sync.files.entries()) {
      expect(sameBytes(file.bytes, yielded.files[index]?.bytes ?? new Uint8Array())).toBe(true);
    }
  });

  it("passes T041 over the R8 fake-account set and the R9 corpus", async () => {
    const r8 = await r8ReaderInputs();
    const r9 = await r9ReaderInput();
    for (const [name, inputs, link] of [
      ["R8", r8, false],
      ["R9", r9, true],
    ] as const) {
      const reader = generate(inputs);
      const html = decode(
        reader.files.find((file) => file.relativePath === ROOT + "index.html")?.bytes ??
          new Uint8Array(),
      );
      expect(readerShell(html), name).not.toMatch(/https?:\/\//u);
      if (link) {
        expect(html, name).toContain("https://example.com/");
      }
      const result = verify(sourcesOf(inputs), artifacts(reader.files));
      expect(result.disposition, name).toBe("pass");
      expect(check(result, "reader:offline-safety")?.disposition, name).toBe("pass");
    }
  }, 120_000);

  it("fails when a listed file no longer matches its manifest hash", () => {
    const { files, sources } = build();
    const mutated = mutateFile(files, ROOT + "vendor/purify.min.js", (text) =>
      text + "\n/* tampered */\n",
    );
    const result = verify(sources, mutated);
    expect(result.disposition).toBe("fail");
    expect(check(result, "files:offline-reader")?.detail).toContain("SHA-256 mismatch");
  });
});

function textOfArtifact(
  baseline: { artifacts: readonly { relativePath: string; bytes: Uint8Array }[] },
  filename: string,
): string {
  const file = baseline.artifacts.find((item) => item.relativePath === filename);
  if (file === undefined) {
    throw new Error("missing " + filename);
  }
  return new TextDecoder().decode(file.bytes);
}

async function r8ReaderInputs(): Promise<OfflineReaderConversationInput[]> {
  const source = createOfficialExportFileMapSource(
    {
      "conversations.json": JSON.stringify(exportConversations()),
      ...ATTACHMENT_BYTES,
    },
    { kind: "extracted-folder", sourceRef: "r8-fake" },
  );
  const ingested = await ingestOfficialOpenAiExport(source);
  const inputs: OfflineReaderConversationInput[] = [];
  for (const candidate of ingested.candidates) {
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: candidate.rawSource },
      normalized: candidate.normalized,
    });
    const project = candidate.identity.id === IDS.project;
    inputs.push({
      conversationId: baseline.conversationId,
      projectId: project ? IDS.projectId : null,
      projectTitle: project ? "Fake Research Project" : null,
      title: candidate.displayTitle,
      standardMarkdown: textOfArtifact(baseline, "Conversation.md"),
      fullFidelityMarkdown: textOfArtifact(baseline, "Conversation - Full Fidelity.md"),
      conversation: baseline.normalized,
    });
  }
  await source.close();
  return inputs;
}

async function r9ReaderInput(): Promise<OfflineReaderConversationInput[]> {
  const rendered = await renderCorpus();
  const baseline = rendered.baseline;
  return [
    {
      conversationId: baseline.conversationId,
      projectId: null,
      projectTitle: null,
      title: rendered.title ?? baseline.conversationId,
      standardMarkdown: textOfArtifact(baseline, "Conversation.md"),
      fullFidelityMarkdown: textOfArtifact(baseline, "Conversation - Full Fidelity.md"),
      conversation: baseline.normalized,
    },
  ];
}
