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
        // REQ-OUT-027: the reading copy names the trailing message by its label.
        .replace(/^### (You|ChatGPT) · #5$/mu, "### Summary"),
    );
    artifacts = replaceArtifact(artifacts, markdownPath, truncated);
    const docxPath = "Conversation.docx";
    const docx = artifacts.find((artifact) => artifact.relativePath === docxPath);
    if (docx === undefined) {
      throw new Error("docx missing");
    }
    const truncatedDocx = await replaceDocumentXml(docx.bytes, (xml) =>
      xml
        .replaceAll("TRAILING-TOKEN prompt", "This transcript looks complete.")
        .replaceAll("m-e", "omitted-tail")
        .replace(/(You|ChatGPT) · #5</u, "Summary<"),
    );
    artifacts = refreshRecord(replaceArtifact(artifacts, docxPath, truncatedDocx));
    const result = await verifyCoreSourceOutput({
      artifacts,
      sourceCompleteness: COMPLETE,
    });
    expect(result.disposition).toBe("fail");
    expect(result.cleanVerifiedCompleteAllowed).toBe(false);
    expect(result.independentVerificationPassed).toBe(false);
    expect(result.checks.some((item) => item.id.startsWith("hash:") && item.disposition === "fail")).toBe(false);
    expect(result.checks.some((item) => item.id.includes("region:trailing") && item.disposition === "fail")).toBe(true);
  });

  it("rejects supplementary Unicode corruption in DOCX even when record hashes are refreshed", async () => {
    let artifacts = await producedArtifacts(["a", "b", "c", "d", "e"]);
    const docxPath = "Conversation.docx";
    const docx = artifacts.find((artifact) => artifact.relativePath === docxPath);
    if (docx === undefined) {
      throw new Error("docx missing");
    }
    const corrupted = await replaceDocumentXml(docx.bytes, (xml) =>
      xml.replaceAll(
        "MIDDLE-TOKEN answer 🚀 𐀀 with math",
        "MIDDLE-TOKEN answer � � with math",
      ),
    );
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
