import { readFileSync } from "node:fs";

import {
  TextReader,
  TextWriter,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
  ZipWriter,
  type Entry,
  type FileEntry,
} from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";

import {
  normalizeProviderExposedConversation,
  type NormalizedJsonValue,
  type ProviderExposedMessageInput,
} from "../../src/domain/normalized-content.js";
import { serializeCanonicalJson } from "../../src/ingest/canonical-candidate.js";
import { normalizeProviderConversationRecord } from "../../src/ingest/official-export.js";
import type { PaginationProof } from "../../src/ingest/pagination-progress.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import {
  verifyCoreSourceOutput,
  type CoreSourceCompletenessInput,
  type CoreVerifierArtifactBytes,
} from "../../src/verify/core-source-output-verifier.js";

const COMPLETE: CoreSourceCompletenessInput = {
  completenessState: "COMPLETE",
  trustClass: "structured-complete",
  paginationProof: null,
};

const INCOMPLETE_PAGINATION: PaginationProof = {
  schemaVersion: 1,
  state: "INCOMPLETE",
  terminationReason: "UNCERTAIN_TERMINATION",
  terminationDetail: "upstream ended without explicit pagination termination evidence",
  limits: { maxPages: 10, maxBytes: 1000 },
  pagesObserved: 2,
  bytesObserved: 20,
  itemsObserved: 2,
  newItemsObserved: 2,
  distinctNonNullCursorsObserved: 1,
  terminalCursorObserved: false,
  repeatedCursorDetected: false,
  nonProgressDetected: false,
  cursorCycle: null,
  pageEvidence: [],
};

function rawConversation(nodeIds: readonly string[], current: string) {
  const mapping: Record<string, unknown> = {};
  nodeIds.forEach((id, index) => {
    mapping[id] = {
      id,
      parent: index === 0 ? null : nodeIds[index - 1],
      children: index === nodeIds.length - 1 ? [] : [nodeIds[index + 1]],
      message: {
        id: `m-${id}`,
        author: { role: "user" },
        content: { parts: ["source"] },
      },
    };
  });
  mapping.off = {
    id: "off",
    parent: nodeIds[0],
    children: [],
    message: {
      id: "m-off",
      author: { role: "user" },
      content: { parts: ["OFFPATH-UNIQUE-TOKEN"] },
    },
  };
  return {
    id: "conv-verify",
    conversation_id: "conv-verify",
    title: "Verifier fixture",
    project_id: "project-verify",
    project_name: "Verifier Project",
    create_time: 10,
    update_time: 20,
    current_node: current,
    mapping,
  };
}

function conversation(nodeIds: readonly string[]) {
  return normalizeProviderExposedConversation({
    conversationId: "conv-verify",
    messages: [
      {
        messageId: "m-a",
        sourceRole: "user",
        content: [{ type: "text", text: "OPENING-TOKEN prompt" }],
        sourceExtras: { sourceNodeId: "a", createTime: 1700000000 },
      },
      {
        messageId: "m-b",
        sourceRole: "assistant",
        content: [{ type: "text", text: "MIDDLE-TOKEN answer 🚀 𐀀 with math \\(x_1 + \\alpha\\) and \\[E=mc^2 + \\beta\\]\n\n\\[\nF:\\mathbb{R}^n\\to\\mathbb{R}^n\n\\]\n\n# Markdown-shaped source heading\n- semantic bullet | with [brackets] and + punctuation\n\n|Metric|Value|\n|---|---|\n|alpha|\\(x_1 + \\alpha\\)|" }],
        sourceExtras: { sourceNodeId: "b" },
      },
      {
        messageId: "m-c",
        sourceRole: "user",
        content: [{ type: "text", text: "plain middle prompt" }],
        sourceExtras: { sourceNodeId: "c" },
      },
      {
        messageId: "m-d",
        sourceRole: "assistant",
        content: [
          { type: "text", text: "visible answer" },
          {
            type: "deep-research",
            title: "Research title",
            content: "Research body unique-research-zeta",
            sources: [
              {
                title: "Cited source",
                url: "https://example.com/cited-source",
              },
            ],
            rawPayload: { activity: { note: "activity-unique-zeta" } },
          },
          {
            type: "tool-call",
            toolName: "tool-unique-zeta",
            arguments: { query: "lookup" },
          },
          {
            type: "reasoning-summary",
            exposure: "provider-exposed",
            summary: "reasoning-unique-zeta",
          },
          {
            type: "unknown",
            sourceType: "future_widget",
            raw: { detail: "unknown-detail-token" },
          },
        ],
        sourceExtras: { sourceNodeId: "d" },
      },
      {
        messageId: "m-e",
        sourceRole: "user",
        content: [{ type: "text", text: "TRAILING-TOKEN prompt" }],
        sourceExtras: { sourceNodeId: "e" },
      },
      {
        messageId: "m-off",
        sourceRole: "user",
        content: [{ type: "text", text: "OFFPATH-UNIQUE-TOKEN" }],
        sourceExtras: { sourceNodeId: "off" },
      },
    ].filter((message) =>
      nodeIds.includes(
        String(
          (message.sourceExtras as { sourceNodeId?: string }).sourceNodeId,
        ),
      ) || message.messageId === "m-off",
    ) as ProviderExposedMessageInput[],
    nonMessageObjects: [
      {
        objectKind: "canvas",
        sourceType: "canvas",
        sourceId: "loose-canvas",
        title: "Loose canvas title",
        rawPayload: { body: "loose-object-token" },
      },
    ],
  });
}

async function producedArtifacts(
  nodeIds: readonly string[],
): Promise<CoreVerifierArtifactBytes[]> {
  const baseline = await buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: rawConversation(nodeIds, "e") as NormalizedJsonValue },
    normalized: conversation(nodeIds),
  });
  return baseline.artifacts.map((artifact) => ({
    relativePath: artifact.relativePath,
    bytes: artifact.bytes,
  }));
}

function refreshRecord(
  artifacts: readonly CoreVerifierArtifactBytes[],
): CoreVerifierArtifactBytes[] {
  const record = artifacts.find((artifact) => artifact.relativePath === "_record.json");
  if (record === undefined) {
    throw new Error("record missing");
  }
  const parsed = JSON.parse(new TextDecoder().decode(record.bytes)) as {
    raw: Record<string, unknown>;
    normalized: Record<string, unknown>;
    markdownTranscripts: { path: string }[];
    docxTranscripts: { path: string }[];
  };
  const hashOf = (path: string) => {
    const artifact = artifacts.find((item) => item.relativePath === path);
    if (artifact === undefined) {
      throw new Error(`missing ${path}`);
    }
    return {
      sha256: sha256Bytes(artifact.bytes),
      byteLength: artifact.bytes.byteLength,
    };
  };
  parsed.raw = { ...parsed.raw, ...hashOf("Raw Conversation.json") };
  parsed.normalized = {
    ...parsed.normalized,
    ...hashOf("Normalized Conversation.json"),
  };
  parsed.markdownTranscripts = parsed.markdownTranscripts.map((entry) => ({
    ...entry,
    ...hashOf(entry.path),
  }));
  parsed.docxTranscripts = parsed.docxTranscripts.map((entry) => ({
    ...entry,
    ...hashOf(entry.path),
  }));
  const bytes = new TextEncoder().encode(`${serializeCanonicalJson(parsed as NormalizedJsonValue)}\n`);
  return artifacts.map((artifact) =>
    artifact.relativePath === "_record.json"
      ? { relativePath: artifact.relativePath, bytes }
      : artifact,
  );
}

function replaceArtifact(
  artifacts: readonly CoreVerifierArtifactBytes[],
  path: string,
  bytes: Uint8Array,
): CoreVerifierArtifactBytes[] {
  return artifacts.map((artifact) =>
    artifact.relativePath === path
      ? { relativePath: path, bytes }
      : artifact,
  );
}


function isFileEntry(entry: Entry): entry is FileEntry {
  return entry.directory === false;
}

async function replaceDocumentXml(
  docx: Uint8Array,
  transform: (xml: string) => string,
): Promise<Uint8Array> {
  const reader = new ZipReader(new Uint8ArrayReader(docx));
  const entries = await reader.getEntries();
  const writer = new ZipWriter(new Uint8ArrayWriter());
  for (const entry of entries) {
    if (!isFileEntry(entry)) {
      continue;
    }
    if (entry.filename === "word/document.xml") {
      const xml = await entry.getData(new TextWriter());
      await writer.add(entry.filename, new TextReader(transform(xml)), { dataDescriptor: false });
    } else {
      const data = await entry.getData(new Uint8ArrayWriter());
      await writer.add(entry.filename, new Uint8ArrayReader(data), { dataDescriptor: false });
    }
  }
  await reader.close();
  return writer.close();
}

/**
 * Replaces `needle` with `replacement` in a paragraph's visible text even when
 * Word runs split it (the reading copy puts emoji in their own run). Throws when
 * nothing changes, so a mutation can never be a silent no-op (A1 ledger,
 * REQ-OUT-036: negative tests must really change the package).
 */
function replaceAcrossRuns(xml: string, needle: string, replacement: string): string {
  let changed = false;
  const result = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gu, (paragraph) => {
    const runs = [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/gu)];
    const joined = runs.map((run) => run[1] ?? "").join("");
    const at = joined.indexOf(needle);
    if (at < 0) {
      return paragraph;
    }
    changed = true;
    const end = at + needle.length;
    let offset = 0;
    let first = true;
    const pieces: { index: number; length: number; text: string }[] = [];
    for (const run of runs) {
      const text = run[1] ?? "";
      const from = offset;
      const to = offset + text.length;
      offset = to;
      if (to <= at || from >= end) {
        continue;
      }
      const keepBefore = text.slice(0, Math.max(0, at - from));
      const keepAfter = text.slice(Math.max(0, end - from));
      const inner = keepBefore + (first ? replacement : "") + keepAfter;
      first = false;
      const tag = run[0].slice(0, run[0].indexOf(">") + 1);
      pieces.push({ index: run.index ?? 0, length: run[0].length, text: `${tag}${inner}</w:t>` });
    }
    let next = paragraph;
    for (const piece of pieces.reverse()) {
      next = next.slice(0, piece.index) + piece.text + next.slice(piece.index + piece.length);
    }
    return next;
  });
  if (!changed || result === xml) {
    throw new Error(`mutation is a no-op: "${needle}" not found in any paragraph`);
  }
  return result;
}

describe("T038 independent core source/output verifier", () => {
  it("does not import producer renderers or T039/T040 parsers", () => {
    const source = readFileSync(
      new URL(
        "../../src/verify/core-source-output-verifier.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(source).not.toMatch(/from\s+["'][^"']*render\//);
    expect(source).not.toMatch(
      /remark|unified|mammoth|docx-preview|from\s+["']docx["']|@zip\.js/,
    );
    expect(source).not.toContain("renderCanonicalMarkdown");
    expect(source).not.toContain("renderStructuralDocx");
    expect(source).not.toContain("projectHumanReadablePath");
  });

  it("passes a complete reopened conversation without treating producer status as verification", async () => {
    const artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const record = JSON.parse(
      new TextDecoder().decode(
        artifacts.find((artifact) => artifact.relativePath === "_record.json")
          ?.bytes ?? new Uint8Array(),
      ),
    ) as { verificationStatus: string };
    expect(record.verificationStatus).toBe("not-independently-verified");
    const result = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: COMPLETE,
    });
    expect(result.disposition).toBe("pass");
    expect(result.cleanVerifiedCompleteAllowed).toBe(true);
    expect(result.independentVerificationPassed).toBe(true);
    expect(result.completenessPassed).toBe(true);
    expect(result.producerSuccessIsVerifierSuccess).toBe(false);
    expect(result.markdownParserVerifierImplemented).toBe(false);
    expect(result.docxPackageVerifierImplemented).toBe(false);
    expect(result.completionEvaluatorImplemented).toBe(false);
    expect(result.failCount).toBe(0);
    expect(
      result.checks
        .filter(
          (item) =>
            item.id.startsWith(
              "coverage:evidence:",
            ),
        )
        .every(
          (item) =>
            item.disposition ===
            "pass",
        ),
    ).toBe(true);
    expect(result.checks.some((item) => item.detail.includes("OFFPATH-UNIQUE-TOKEN"))).toBe(false);
  });

  it("blocks clean verified-complete when source completeness is partial or pagination is incomplete", async () => {
    const artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const partial = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: {
        completenessState: "PARTIAL",
        trustClass: "dom-fallback",
        paginationProof: null,
      },
    });
    expect(partial.disposition).toBe("fail");
    expect(partial.cleanVerifiedCompleteAllowed).toBe(false);
    expect(partial.completenessPassed).toBe(false);
    expect(partial.independentVerificationPassed).toBe(true);
    expect(partial.checks.find((item) => item.id === "source-completeness")?.disposition).toBe("fail");

    const paginated = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: {
        completenessState: "COMPLETE",
        trustClass: "structured-complete",
        paginationProof: INCOMPLETE_PAGINATION,
      },
    });
    expect(paginated.cleanVerifiedCompleteAllowed).toBe(false);
    expect(paginated.completenessPassed).toBe(false);

    const missingRequiredPagination =
      await verifyCoreSourceOutput({
        artifacts,
        sourceCompleteness: {
          completenessState: "COMPLETE",
          trustClass: "structured-complete",
          paginationProof: null,
          paginationRequired: true,
        },
      });
    expect(
      missingRequiredPagination
        .cleanVerifiedCompleteAllowed,
    ).toBe(false);
    expect(
      missingRequiredPagination
        .completenessPassed,
    ).toBe(false);

    const omitted = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: null,
    });
    expect(omitted.cleanVerifiedCompleteAllowed).toBe(false);
    expect(omitted.completenessPassed).toBe(false);
  });

  it("fails beautiful truncation even when the truncated bytes match a rewritten record", async () => {
    let artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const markdownPath = "Conversation.md";
    const markdown = artifacts.find((artifact) => artifact.relativePath === markdownPath);
    if (markdown === undefined) {
      throw new Error("markdown missing");
    }
    const truncated = new TextEncoder().encode(
      new TextDecoder()
        .decode(markdown.bytes)
        .replaceAll("TRAILING-TOKEN prompt", "This transcript looks complete.")
        .replaceAll("m-e", "omitted-tail")
        // Spec 05 43.6 / REQ-OUT-036: the reading copy names its trailing
        // turn by the "## You · N" heading (turns 1..3 for this fixture).
        .replace(/^## You · 3$/mu, "## Summary"),
    );
    expect(Buffer.from(truncated).equals(Buffer.from(markdown.bytes))).toBe(false);
    expect(new TextDecoder().decode(truncated)).not.toMatch(/^## You · 3$/mu);
    artifacts = replaceArtifact(artifacts, markdownPath, truncated);
    const docxPath = "Conversation.docx";
    const docx = artifacts.find((artifact) => artifact.relativePath === docxPath);
    if (docx === undefined) {
      throw new Error("docx missing");
    }
    // Spec 05 43.7: the DOCX names turn N by its "turn-N" bookmark. Dropping
    // the trailing bookmark and its prompt is a real truncation (the helper
    // throws if a replacement changes nothing).
    const truncatedDocx = await replaceDocumentXml(docx.bytes, (xml) => {
      expect(xml).toContain('w:name="turn-3"');
      return replaceAcrossRuns(
        xml.replace('w:name="turn-3"', 'w:name="summary"'),
        "TRAILING-TOKEN prompt",
        "This transcript looks complete.",
      );
    });
    artifacts = refreshRecord(replaceArtifact(artifacts, docxPath, truncatedDocx));
    const result = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: COMPLETE,
    });
    expect(result.disposition).toBe("fail");
    expect(result.cleanVerifiedCompleteAllowed).toBe(false);
    expect(result.independentVerificationPassed).toBe(false);
    expect(result.checks.some((item) => item.id.startsWith("hash:") && item.disposition === "fail")).toBe(false);
    expect(result.checks.some((item) => item.id === "region:trailing:standard:markdown" && item.disposition === "fail")).toBe(true);
    expect(result.checks.some((item) => item.id === "region:trailing:standard:docx" && item.disposition === "fail")).toBe(true);
  });

  it("rejects supplementary Unicode corruption in DOCX even when record hashes are refreshed", async () => {
    let artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const docxPath = "Conversation.docx";
    const docx = artifacts.find((artifact) => artifact.relativePath === docxPath);
    if (docx === undefined) {
      throw new Error("docx missing");
    }
    // The reading copy puts the emoji in its own Word run, so the old literal
    // search never matched (a no-op). replaceAcrossRuns changes the text for
    // real and throws if it does not.
    const corrupted = await replaceDocumentXml(docx.bytes, (xml) =>
      replaceAcrossRuns(
        xml,
        "MIDDLE-TOKEN answer 🚀 𐀀 with math",
        "MIDDLE-TOKEN answer � � with math",
      ),
    );
    expect(Buffer.from(corrupted).equals(Buffer.from(docx.bytes))).toBe(false);
    artifacts = refreshRecord(replaceArtifact(artifacts, docxPath, corrupted));
    const result = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: COMPLETE,
    });
    expect(result.disposition).toBe("fail");
    expect(result.cleanVerifiedCompleteAllowed).toBe(false);
    expect(
      result.checks.some(
        (item) =>
          item.id === "coverage:evidence:standard:docx" &&
          item.disposition === "fail",
      ),
    ).toBe(true);
  });

  it("fails a same-size hash drift that leaves the file looking intact", async () => {
    const artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const markdown = artifacts.find((artifact) => artifact.relativePath === "Conversation.md");
    if (markdown === undefined) {
      throw new Error("markdown missing");
    }
    const bytes = new Uint8Array(markdown.bytes);
    const token = new TextEncoder().encode("OPENING-TOKEN");
    const index = Buffer.from(bytes).indexOf(Buffer.from(token));
    expect(index).toBeGreaterThanOrEqual(0);
    bytes[index] = "X".charCodeAt(0);
    const result = await verifyCoreSourceOutput({
      artifacts: replaceArtifact(artifacts, "Conversation.md", bytes),
      sourceCompleteness: COMPLETE,
    });
    expect(result.checks.some((item) => item.id === "hash:Conversation.md" && item.disposition === "fail")).toBe(true);
    expect(result.cleanVerifiedCompleteAllowed).toBe(false);
  });

  it("proves a long virtualized conversation covers opening, middle, and trailing turns", async () => {
    const nodeIds = ["n0", "n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8"];
    const mapping: Record<string, unknown> = {};
    nodeIds.forEach((id, index) => {
      mapping[id] = {
        id,
        parent: index === 0 ? null : nodeIds[index - 1],
        children: index === nodeIds.length - 1 ? [] : [nodeIds[index + 1]],
        message: {
          id: `m-${id}`,
          author: { role: index % 2 === 0 ? "user" : "assistant" },
          content: { parts: ["turn"] },
        },
      };
    });
    const raw = {
      id: "conv-long",
      conversation_id: "conv-long",
      title: "Long virtualized fixture",
      project_id: null,
      project_name: null,
      create_time: 1,
      update_time: 2,
      current_node: "n8",
      mapping,
    };
    const normalized = normalizeProviderExposedConversation({
      conversationId: "conv-long",
      messages: nodeIds.map((id, index) => ({
        messageId: `m-${id}`,
        sourceRole: index % 2 === 0 ? "user" as const : "assistant" as const,
        content: [
          {
            type: "text" as const,
            text:
              index === 0
                ? "OPENING-LONG-TOKEN"
                : index === 4
                  ? "MIDDLE-LONG-TOKEN"
                  : index === 8
                    ? "TRAILING-LONG-TOKEN"
                    : `turn ${String(index)} body`,
          },
        ],
        sourceExtras: { sourceNodeId: id },
      })),
    });
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: raw as NormalizedJsonValue },
      normalized,
    });
    const artifacts = baseline.artifacts.map((artifact) => ({
      relativePath: artifact.relativePath,
      bytes: artifact.bytes,
    }));
    const full = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: COMPLETE,
    });
    expect(full.disposition).toBe("pass");
    expect(full.checks.filter((item) => item.id.startsWith("region:")).every((item) => item.disposition === "pass")).toBe(true);

    const recentOnly = new TextEncoder().encode(
      [
        "# Long virtualized fixture",
        "",
        "## Prompt Index",
        "",
        "### Prompt for message 1",
        "",
        "TRAILING-LONG-TOKEN",
        "",
        "## Transcript",
        "",
        "### Message 1",
        "",
        "Message ID: `m-n8`",
        "",
        "TRAILING-LONG-TOKEN",
        "",
      ].join("\n"),
    );
    const standard = artifacts.find((artifact) => artifact.relativePath === "Conversation.md");
    const fullMarkdown = artifacts.find((artifact) => artifact.relativePath === "Conversation - Full Fidelity.md");
    if (standard === undefined || fullMarkdown === undefined) {
      throw new Error("markdown missing");
    }
    let truncated = replaceArtifact(artifacts, standard.relativePath, recentOnly);
    truncated = replaceArtifact(truncated, fullMarkdown.relativePath, recentOnly);
    const truncatedResult = await verifyCoreSourceOutput({
      artifacts: refreshRecord(truncated),
      sourceCompleteness: COMPLETE,
    });
    expect(truncatedResult.disposition).toBe("fail");
    expect(truncatedResult.cleanVerifiedCompleteAllowed).toBe(false);
    expect(truncatedResult.checks.some((item) => item.id.startsWith("region:opening:") && item.disposition === "fail")).toBe(true);
    expect(truncatedResult.checks.some((item) => item.detail.includes("recent-turn"))).toBe(true);
  });

  it("covers source text containing literal Markdown backslash escapes (live UNAVAILABLE regression)", async () => {
    const lines = [
      "intro",
      "\\*literal stars\\*",
      "1\\. escaped ordinal",
      "regex \\d+\\.\\d+ and path C:\\tmp\\_x",
      "math stays \\(x^2\\)",
    ];
    const text = lines.join("\n");
    const build = async (sourceText: string, renderedText: string) => {
      const raw = {
        id: "conv-esc", conversation_id: "conv-esc", title: "Escape fixture",
        project_id: null, project_name: null, create_time: 1, update_time: 2, current_node: "n0",
        mapping: { n0: { id: "n0", parent: null, children: [], message: { id: "m0", author: { role: "assistant" }, content: { parts: [sourceText] } } } },
      };
      const normalized = (text: string) => normalizeProviderExposedConversation({
        conversationId: "conv-esc",
        messages: [{ messageId: "m0", sourceRole: "assistant" as const, content: [{ type: "text" as const, text }], sourceExtras: { sourceNodeId: "n0" } }],
      });
      const rendered = await buildRawNormalizedBaseline({ raw: { authority: "canonical-object", value: raw as NormalizedJsonValue }, normalized: normalized(renderedText) });
      const source = await buildRawNormalizedBaseline({ raw: { authority: "canonical-object", value: raw as NormalizedJsonValue }, normalized: normalized(sourceText) });
      const humans = new Set(["Conversation.md", "Conversation - Full Fidelity.md"]);
      return source.artifacts.map((artifact) => ({
        relativePath: artifact.relativePath,
        bytes: humans.has(artifact.relativePath)
          ? (rendered.artifacts.find((other) => other.relativePath === artifact.relativePath)?.bytes ?? artifact.bytes)
          : artifact.bytes,
      }));
    };
    const ok = await verifyCoreSourceOutput({ artifacts: await build(text, text), sourceCompleteness: COMPLETE });
    expect(ok.checks.filter((item) => item.id.startsWith("coverage:evidence:") && item.disposition === "fail")).toEqual([]);

    // Fail-closed: Markdown that omits the escaped line must still be caught.
    const dropped = lines.filter((_, index) => index !== 1).join("\n");
    const missing = await verifyCoreSourceOutput({ artifacts: refreshRecord(await build(text, dropped)), sourceCompleteness: COMPLETE });
    expect(missing.checks.some((item) => item.id === "coverage:evidence:standard:markdown" && item.disposition === "fail")).toBe(true);
  });

  it("ignores an optional derived file and does not let it upgrade partial source", async () => {
    const artifacts = [
      ...(await producedArtifacts(["a", "b", "c", "d", "e"])),
      {
        relativePath: "Derived/Redacted Share Copy/share.md",
        bytes: new TextEncoder().encode("share\n"),
      },
    ];
    const result = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: {
        completenessState: "UNKNOWN",
        trustClass: "unknown",
        paginationProof: null,
      },
    });
    expect(result.optionalOutputVerifierImplemented).toBe(false);
    expect(result.cleanVerifiedCompleteAllowed).toBe(false);
    expect(result.checks.find((item) => item.id === "optional-artifacts-not-authority")?.disposition).toBe("pass");
  });
});

describe("R8 auxiliary-leak warning (mutation gap)", () => {
  it.each(["INVOICE-4815", "[]"])(
    "accepts a reading copy when auxiliary output %s does not establish a leak",
    async (executionOutput) => {
      const raw = rawConversation(["a", "b", "e"], "e");
      const normalized = normalizeProviderExposedConversation({
        conversationId: raw.conversation_id,
        messages: [
          {
            messageId: "m-a",
            sourceRole: "user",
            content: [{ type: "text", text: "Find the invoice number." }],
            sourceExtras: { sourceNodeId: "a" },
          },
          {
            messageId: "m-b",
            sourceRole: "tool",
            content: [{ type: "execution-output", output: executionOutput, stream: "stdout" }],
            sourceExtras: { sourceNodeId: "b" },
          },
          {
            messageId: "m-e",
            sourceRole: "assistant",
            content: [{ type: "text", text: "The invoice number is **INVOICE-4815**." }],
            sourceExtras: { sourceNodeId: "e" },
          },
        ],
      });
      const baseline = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: raw as NormalizedJsonValue },
        normalized,
      });
      const result = await verifyCoreSourceOutput({
        artifacts: baseline.artifacts,
        sourceCompleteness: COMPLETE,
      });
      expect(result.checks.filter((check) => check.id.startsWith("profile:auxiliary-leak:"))).toEqual([]);
      expect(result.disposition).toBe("pass");
    },
  );

  it("warns when Standard Markdown and DOCX contain full-fidelity-only reasoning text", async () => {
    let artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const md = artifacts.find((a) => a.relativePath === "Conversation.md")!;
    const docx = artifacts.find((a) => a.relativePath === "Conversation.docx")!;
    const text = new TextDecoder().decode(md.bytes);
    expect(text.includes("reasoning-unique-zeta")).toBe(false);
    artifacts = replaceArtifact(artifacts, md.relativePath, new TextEncoder().encode(text + "\n\nreasoning-unique-zeta\n"));
    const leakedDocx = await replaceDocumentXml(docx.bytes, (xml) =>
      xml.replace("<w:sectPr", "<w:p><w:r><w:t>reasoning-unique-zeta</w:t></w:r></w:p><w:sectPr"));
    artifacts = refreshRecord(replaceArtifact(artifacts, docx.relativePath, leakedDocx));
    const result = await verifyCoreSourceOutput({ artifacts, sourceCompleteness: COMPLETE });
    const leaks = result.checks.filter((c) => c.id.startsWith("profile:auxiliary-leak:"));
    expect(leaks.map((c) => c.id)).toEqual([
      "profile:auxiliary-leak:standard:markdown",
      "profile:auxiliary-leak:standard:docx",
    ]);
    expect(leaks.every((check) => check.disposition === "warn" && check.detail.includes("reasoning"))).toBe(true);
  });
});

// REQ-OUT-030/031/036 (spec 05 43.3, 43.4, 43.11): the core verifier checks the
// Raw byte authority label against the stored bytes and the Normalized schema 2
// envelope against the Raw bytes, the record and the reading-copy numbers.
describe("REQ-OUT-036 Raw byte authority and Normalized envelope", () => {
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const find = (artifacts: readonly CoreVerifierArtifactBytes[], path: string) => {
    const artifact = artifacts.find((item) => item.relativePath === path);
    if (artifact === undefined) {
      throw new Error(`${path} missing`);
    }
    return artifact;
  };
  const failedCheck = (id: string, result: Awaited<ReturnType<typeof verifyCoreSourceOutput>>) =>
    result.checks.some((item) => item.id === id && item.disposition === "fail");
  const passedCheck = (id: string, result: Awaited<ReturnType<typeof verifyCoreSourceOutput>>) =>
    result.checks.some((item) => item.id === id && item.disposition === "pass");

  /** Rewrites a JSON artifact through `change`, proves the bytes changed, and refreshes the record hashes. */
  function editJson(
    artifacts: readonly CoreVerifierArtifactBytes[],
    path: string,
    change: (value: Record<string, any>) => void,
    refresh = true,
  ): CoreVerifierArtifactBytes[] {
    const before = find(artifacts, path).bytes;
    const value = JSON.parse(decode(before)) as Record<string, any>;
    change(value);
    const after = new TextEncoder().encode(`${serializeCanonicalJson(value as NormalizedJsonValue)}\n`);
    expect(Buffer.from(after).equals(Buffer.from(before)), `${path} bytes must change`).toBe(false);
    const edited = replaceArtifact(artifacts, path, after);
    return refresh ? refreshRecord(edited) : edited;
  }

  async function originalBytesArtifacts(): Promise<CoreVerifierArtifactBytes[]> {
    const nodeIds = ["a", "b", "c", "d", "e"];
    const served = new TextEncoder().encode(`${JSON.stringify(rawConversation(nodeIds, "e"), null, 2)}\n`);
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "original-bytes", bytes: served },
      normalized: conversation(nodeIds),
    });
    return baseline.artifacts.map((artifact) => ({ relativePath: artifact.relativePath, bytes: artifact.bytes }));
  }

  it("accepts a canonical-object Raw and an original-bytes Raw with their envelopes", async () => {
    for (const artifacts of [await producedArtifacts(["a", "b", "c", "d", "e"]), await originalBytesArtifacts()]) {
      const result = await verifyCoreSourceOutput({ artifacts, sourceCompleteness: COMPLETE });
      expect(passedCheck("raw:byte-authority", result)).toBe(true);
      expect(passedCheck("normalized:envelope", result)).toBe(true);
      expect(result.disposition).toBe("pass");
    }
  });

  it("fails an original-bytes Raw that was reformatted after the original hash was recorded", async () => {
    const artifacts = await originalBytesArtifacts();
    const raw = find(artifacts, "Raw Conversation.json").bytes;
    const reformatted = new TextEncoder().encode(`${JSON.stringify(JSON.parse(decode(raw)))}\n`);
    expect(Buffer.from(reformatted).equals(Buffer.from(raw))).toBe(false);
    const result = await verifyCoreSourceOutput({
      artifacts: refreshRecord(replaceArtifact(artifacts, "Raw Conversation.json", reformatted)),
      sourceCompleteness: COMPLETE,
    });
    expect(failedCheck("raw:byte-authority", result)).toBe(true);
  });

  it("fails a canonical-object Raw that claims an original byte hash", async () => {
    const artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const claimed = editJson(artifacts, "_record.json", (record) => {
      record.raw.originalByteSha256 = record.raw.sha256;
    }, false);
    const result = await verifyCoreSourceOutput({ artifacts: claimed, sourceCompleteness: COMPLETE });
    expect(failedCheck("raw:byte-authority", result)).toBe(true);
  });

  it("fails a Raw whose byte authority label is missing or unknown", async () => {
    const artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    for (const label of [null, "reconstructed"]) {
      const result = await verifyCoreSourceOutput({
        artifacts: editJson(artifacts, "_record.json", (record) => {
          record.raw.byteAuthority = label;
        }, false),
        sourceCompleteness: COMPLETE,
      });
      expect(failedCheck("raw:byte-authority", result)).toBe(true);
    }
  });

  it("fails a Raw that begins with a byte order mark", async () => {
    const artifacts = await originalBytesArtifacts();
    const raw = find(artifacts, "Raw Conversation.json").bytes;
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...raw]);
    const result = await verifyCoreSourceOutput({
      artifacts: refreshRecord(replaceArtifact(artifacts, "Raw Conversation.json", withBom)),
      sourceCompleteness: COMPLETE,
    });
    expect(result.cleanVerifiedCompleteAllowed).toBe(false);
  });

  const envelopeCorruptions: readonly (readonly [string, (normalized: Record<string, any>) => void])[] = [
    ["a schema 1 file without the envelope", (n) => {
      delete n.schema;
      delete n.schemaVersion;
      delete n.conversation;
      delete n.attachments;
    }],
    ["a wrong schema version", (n) => { n.schemaVersion = "1.0.0"; }],
    ["a turn count that disagrees with the reading copies", (n) => { n.conversation.counts.turns += 1; }],
    ["a message count that disagrees with the messages", (n) => { n.conversation.counts.messages += 1; }],
    ["an active path with the wrong turn number", (n) => { n.conversation.activePath[2].turnNumber = 9; }],
    ["an active path with the wrong message number", (n) => { n.conversation.activePath[1].messageNumber = 7; }],
    ["a Raw hash that is not the stored Raw bytes", (n) => { n.conversation.source.rawSha256 = "0".repeat(64); }],
    ["a byte authority that differs from the record", (n) => { n.conversation.source.byteAuthority = "original-bytes"; }],
    ["an attachment citing a message that does not exist", (n) => {
      n.attachments = [{
        providerId: "file-x", originalName: "x.txt", displayName: "x.txt", kind: "file", mimeType: "text/plain",
        byteSize: 1, sha256: "a".repeat(64), archivePath: "Attachments/x.txt", messageIds: ["m-missing"],
      }];
      n.conversation.counts.attachments = 1;
    }],
    ["an attachment path that escapes the archive", (n) => {
      n.attachments = [{
        providerId: "file-x", originalName: "x.txt", displayName: "x.txt", kind: "file", mimeType: "text/plain",
        byteSize: 1, sha256: "a".repeat(64), archivePath: "../x.txt", messageIds: ["m-a"],
      }];
      n.conversation.counts.attachments = 1;
    }],
  ];
  for (const [name, corrupt] of envelopeCorruptions) {
    it(`fails ${name} even when the record hashes are refreshed`, async () => {
      const artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
      // The canonical-object fixture's envelope byteAuthority is "canonical-object"; start from a clean pass.
      const clean = await verifyCoreSourceOutput({ artifacts, sourceCompleteness: COMPLETE });
      expect(passedCheck("normalized:envelope", clean)).toBe(true);
      const result = await verifyCoreSourceOutput({
        artifacts: editJson(artifacts, "Normalized Conversation.json", corrupt),
        sourceCompleteness: COMPLETE,
      });
      expect(result.checks.some((item) => item.id.startsWith("hash:") && item.disposition === "fail")).toBe(false);
      // The public parser itself refuses an unknown schema version; every other
      // corruption parses and is caught by the independent envelope check.
      const expectedCheck = name === "a wrong schema version" ? "reopen:normalized" : "normalized:envelope";
      expect(failedCheck(expectedCheck, result), `${expectedCheck} did not fail for ${name}`).toBe(true);
      expect(result.cleanVerifiedCompleteAllowed).toBe(false);
    });
  }
});

// Opus review R2/R3/R5 (spec 05 43.4, 43.11): the header summary is
// recomputed from the Raw tree, the published schema's closed keys are
// enforced without a schema engine, and attachment size/hash are compared
// with accepted stored evidence. Every negative edits the Normalized bytes and
// refreshes the record hashes, so a hash failure cannot mask the finding.
describe("REQ-OUT-036 header recomputation, closed keys and attachment evidence", () => {
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
  const failedCheck = (id: string, result: Awaited<ReturnType<typeof verifyCoreSourceOutput>>) =>
    result.checks.some((item) => item.id === id && item.disposition === "fail");
  const passedCheck = (id: string, result: Awaited<ReturnType<typeof verifyCoreSourceOutput>>) =>
    result.checks.some((item) => item.id === id && item.disposition === "pass");

  const node = (id: string, parent: string | null, children: string[], message: Record<string, unknown> | null) => ({
    id,
    parent,
    children,
    message,
  });
  const text = (id: string, role: string, answer: string, metadata: Record<string, unknown> = {}) => ({
    id: `m-${id}`,
    author: { role },
    create_time: 1_700_000_000,
    content: { content_type: "text", parts: [answer] },
    metadata,
  });
  const record = {
    id: "conv-tree",
    conversation_id: "conv-tree",
    title: "Tree header",
    create_time: 1_700_000_000,
    update_time: 1_700_000_100,
    current_node: "a2",
    mapping: {
      root: node("root", null, ["u1"], null),
      u1: node("u1", "root", ["a1", "alt"], text("u1", "user", "First prompt")),
      a1: node("a1", "u1", ["u2"], text("a1", "assistant", "First answer", { resolved_model_slug: "gpt-5", model_slug: "auto" })),
      u2: node("u2", "a1", ["a2"], text("u2", "user", "Second prompt")),
      a2: node("a2", "u2", [], text("a2", "assistant", "Second answer", { model_slug: "gpt-5-mini" })),
      alt: node("alt", "u1", [], text("alt", "assistant", "Regenerated answer", { model_slug: "gpt-4o" })),
    },
  };

  async function treeArtifacts(): Promise<CoreVerifierArtifactBytes[]> {
    const candidate = normalizeProviderConversationRecord(record, {
      sourcePath: "conversations.json",
      sourceRef: "tree-header",
      sourceFormat: "tree-header",
      producerType: "fixture",
      producerId: "tree-header",
    });
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: candidate.rawSource },
      normalized: candidate.normalized,
    });
    return baseline.artifacts.map((artifact) => ({ relativePath: artifact.relativePath, bytes: artifact.bytes }));
  }

  function editNormalized(
    artifacts: readonly CoreVerifierArtifactBytes[],
    change: (value: Record<string, any>) => void,
  ): CoreVerifierArtifactBytes[] {
    const before = artifacts.find((item) => item.relativePath === "Normalized Conversation.json")?.bytes;
    if (before === undefined) {
      throw new Error("normalized missing");
    }
    const value = JSON.parse(decode(before)) as Record<string, any>;
    change(value);
    const after = new TextEncoder().encode(`${serializeCanonicalJson(value as NormalizedJsonValue)}\n`);
    expect(Buffer.from(after).equals(Buffer.from(before)), "normalized bytes must change").toBe(false);
    return refreshRecord(replaceArtifact(artifacts, "Normalized Conversation.json", after));
  }

  it("fixture really has a branch, two models and a messageless root, and the header controls pass", async () => {
    const artifacts = await treeArtifacts();
    const normalized = JSON.parse(
      decode(artifacts.find((item) => item.relativePath === "Normalized Conversation.json")?.bytes ?? new Uint8Array()),
    ) as Record<string, any>;
    expect(normalized.conversation.counts.treeNodes).toBe(6);
    expect(normalized.conversation.counts.alternateBranches).toBe(1);
    expect(normalized.conversation.models).toEqual(["gpt-5", "gpt-5-mini"]);
    expect(normalized.conversation.currentNodeId).toBe("a2");
    const result = await verifyCoreSourceOutput({ artifacts, sourceCompleteness: COMPLETE });
    expect(passedCheck("normalized:tree-header", result)).toBe(true);
    expect(passedCheck("normalized:closed-keys", result)).toBe(true);
    expect(passedCheck("normalized:envelope", result)).toBe(true);
  });

  const headerCorruptions: readonly (readonly [string, (n: Record<string, any>) => void])[] = [
    ["counts.treeNodes", (n) => { n.conversation.counts.treeNodes += 1; }],
    ["counts.alternateBranches", (n) => { n.conversation.counts.alternateBranches += 1; }],
    ["counts.alternateBranches reported as zero", (n) => { n.conversation.counts.alternateBranches = 0; }],
    ["currentNodeId", (n) => { n.conversation.currentNodeId = "u2"; }],
    ["an active-path nodeId", (n) => { n.conversation.activePath[1].nodeId = "alt"; }],
    ["models in the wrong order", (n) => { n.conversation.models = ["gpt-5-mini", "gpt-5"]; }],
    ["a model that is not on the active path", (n) => { n.conversation.models = ["gpt-5", "gpt-5-mini", "gpt-4o"]; }],
  ];
  for (const [name, corrupt] of headerCorruptions) {
    it(`fails ${name} with refreshed record hashes`, async () => {
      const artifacts = await treeArtifacts();
      const result = await verifyCoreSourceOutput({ artifacts: editNormalized(artifacts, corrupt), sourceCompleteness: COMPLETE });
      expect(result.checks.some((item) => item.id.startsWith("hash:") && item.disposition === "fail")).toBe(false);
      expect(failedCheck("normalized:tree-header", result)).toBe(true);
    });
  }

  it("still refuses a placeholder model through the public parser", async () => {
    const artifacts = await treeArtifacts();
    const result = await verifyCoreSourceOutput({
      artifacts: editNormalized(artifacts, (n) => { n.conversation.models = ["auto", "gpt-5", "gpt-5-mini"]; }),
      sourceCompleteness: COMPLETE,
    });
    expect(failedCheck("reopen:normalized", result)).toBe(true);
  });

  const extraKeyLevels: readonly (readonly [string, (n: Record<string, any>) => void])[] = [
    ["the envelope", (n) => { n.extraEnvelopeKey = 1; }],
    ["the header", (n) => { n.conversation.extraHeaderKey = true; }],
    ["header.counts", (n) => { n.conversation.counts.extraCount = 1; }],
    ["header.source", (n) => { n.conversation.source.extraSource = "x"; }],
    ["header.flags", (n) => { n.conversation.flags.extraFlag = false; }],
    ["a timestamp", (n) => { n.conversation.createdAt.extraTime = 0; }],
    ["an activePath entry", (n) => { n.conversation.activePath[0].extraPath = 0; }],
    ["an attachment record", (n) => {
      n.attachments = [{
        providerId: "file-x", originalName: "x.txt", displayName: "x.txt", kind: "file", mimeType: "text/plain",
        byteSize: 1, sha256: "a".repeat(64), archivePath: "Attachments/x.txt", messageIds: ["m-u1"], extraAttachment: 1,
      }];
      n.conversation.counts.attachments = 1;
    }],
  ];
  for (const [level, corrupt] of extraKeyLevels) {
    it(`rejects an unknown key on ${level}`, async () => {
      const artifacts = await treeArtifacts();
      const result = await verifyCoreSourceOutput({ artifacts: editNormalized(artifacts, corrupt), sourceCompleteness: COMPLETE });
      expect(result.checks.some((item) => item.id.startsWith("hash:") && item.disposition === "fail")).toBe(false);
      expect(failedCheck("normalized:closed-keys", result), `${level} extra key was accepted`).toBe(true);
    });
  }

  describe("attachment size and hash against accepted stored evidence", () => {
    const attachmentRecord = {
      providerId: "file-1", originalName: "notes.txt", displayName: "notes.txt", kind: "file", mimeType: "text/plain",
      byteSize: 4, sha256: "ab".repeat(32), archivePath: "General/Tree header/Attachments/notes.txt", messageIds: ["m-u1"],
    };
    const evidence = (overrides: Record<string, unknown> = {}) =>
      new Map([["file-1", { byteSize: 4, sha256: "ab".repeat(32), archivePath: attachmentRecord.archivePath, ...overrides }]]);
    const withAttachment = async (change: (record: Record<string, any>) => void = () => {}) =>
      editNormalized(await treeArtifacts(), (n) => {
        const entry = { ...attachmentRecord };
        change(entry);
        n.attachments = [entry];
        n.conversation.counts.attachments = 1;
      });

    it("passes when the records agree with the stored evidence, and when no evidence is supplied", async () => {
      const artifacts = await withAttachment();
      const agreed = await verifyCoreSourceOutput({ artifacts, sourceCompleteness: COMPLETE, storedAttachments: evidence() });
      expect(passedCheck("normalized:attachment-evidence", agreed)).toBe(true);
      const none = await verifyCoreSourceOutput({ artifacts, sourceCompleteness: COMPLETE });
      expect(passedCheck("normalized:attachment-evidence", none)).toBe(true);
    });

    for (const [name, change] of [
      ["byteSize", (r: Record<string, any>) => { r.byteSize = 5; }],
      ["sha256", (r: Record<string, any>) => { r.sha256 = "cd".repeat(32); }],
      ["archivePath", (r: Record<string, any>) => { r.archivePath = "General/Tree header/Attachments/other.txt"; }],
    ] as const) {
      it(`fails a ${name} that disagrees with the accepted stored attachment`, async () => {
        const result = await verifyCoreSourceOutput({
          artifacts: await withAttachment(change),
          sourceCompleteness: COMPLETE,
          storedAttachments: evidence(),
        });
        expect(result.checks.some((item) => item.id.startsWith("hash:") && item.disposition === "fail")).toBe(false);
        expect(failedCheck("normalized:attachment-evidence", result)).toBe(true);
      });
    }

    it("fails an accepted stored attachment that the Normalized file does not record", async () => {
      const result = await verifyCoreSourceOutput({
        artifacts: await treeArtifacts(),
        sourceCompleteness: COMPLETE,
        storedAttachments: evidence(),
      });
      expect(failedCheck("normalized:attachment-evidence", result)).toBe(true);
    });
  });
});
