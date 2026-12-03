import { describe, expect, it } from "vitest";
import { extractRawText } from "mammoth";

import {
  prepareConversationTransaction,
  stageConversationTransactionArtifacts,
  type ConversationTransactionPreparationGuard,
} from "../../src/archive/conversation-transaction.js";
import {
  normalizeProviderExposedConversation,
  type NormalizedJsonObject,
  type NormalizedJsonValue,
} from "../../src/domain/normalized-content.js";
import { FileSystemAccessArchiveAdapter } from "../../src/filesystem/file-system-access.js";
import {
  RawNormalizedBaselineError,
  buildRawNormalizedBaseline,
  createBaselineTransactionPreparation,
  reopenNormalizedBaseline,
  reopenRawBaseline,
  type RawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { MemoryFileSystemAccess } from "../helpers/memory-file-system-access.js";

const SHA_A = "a".repeat(64);

interface FixtureNode {
  id: string;
  parent: string | null;
  children: string[];
  message: {
    id: string;
    author: { role: string };
    content: { parts: string[] };
  } | null;
}

function mappingFixture(): {
  id: string;
  conversation_id: string;
  title: string;
  project_id: string;
  project_name: string;
  create_time: number;
  update_time: number;
  current_node: string;
  mapping: Record<string, FixtureNode>;
} {
  return {
    id: "conv-branch",
    conversation_id: "conv-branch",
    title: "Branch fixture",
    project_id: "project-1",
    project_name: "Project One",
    create_time: 10,
    update_time: 20,
    current_node: "c",
    mapping: {
      a: {
        id: "a",
        parent: null,
        children: ["b", "d", "e"],
        message: {
          id: "m-a",
          author: { role: "user" },
          content: { parts: ["root"] },
        },
      },
      b: {
        id: "b",
        parent: "a",
        children: ["c"],
        message: {
          id: "m-b",
          author: { role: "assistant" },
          content: { parts: ["main"] },
        },
      },
      c: {
        id: "c",
        parent: "b",
        children: [] as string[],
        message: {
          id: "m-c",
          author: { role: "user" },
          content: { parts: ["leaf <html> mention"] },
        },
      },
      d: {
        id: "d",
        parent: "a",
        children: [] as string[],
        message: {
          id: "m-d",
          author: { role: "assistant" },
          content: { parts: ["side branch"] },
        },
      },
      e: {
        id: "e",
        parent: "a",
        children: [] as string[],
        message: null,
      },
    },
  };
}

function normalizedFor(
  conversationId: string,
  sourceExtras: NormalizedJsonObject = {
    producerNote: "kept",
  },
) {
  return normalizeProviderExposedConversation({
    conversationId,
    messages: [
      {
        messageId: "m-a",
        sourceRole: "user",
        content: [{ type: "text", text: "root" }],
        sourceExtras: { sourceNodeId: "a" },
      },
      {
        messageId: "m-b",
        sourceRole: "assistant",
        content: [{ type: "text", text: "main" }],
        sourceExtras: { sourceNodeId: "b" },
      },
      {
        messageId: "m-c",
        sourceRole: "user",
        content: [{ type: "text", text: "leaf <html> mention" }],
        sourceExtras: { sourceNodeId: "c" },
      },
      {
        messageId: "m-file",
        sourceRole: "user",
        content: [
          {
            type: "file-attachment",
            asset: {
              sourceId: "file-1",
              originalName: "notes.txt",
              sha256: SHA_A,
              sourceCategory: "file",
            },
          },
        ],
      },
    ],
    sourceExtras,
  });
}

function asJson(value: unknown): NormalizedJsonValue {
  return JSON.parse(JSON.stringify(value)) as NormalizedJsonValue;
}

function artifact(
  baseline: RawNormalizedBaseline,
  role: RawNormalizedBaseline["artifacts"][number]["role"],
) {
  const found = baseline.artifacts.find(
    (candidate) => candidate.role === role,
  );
  expect(found).toBeDefined();
  return found!;
}

function textOf(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

describe("T031 raw/normalized output baseline", () => {
  it("uses locale-neutral ordering for branch and attachment evidence arrays", async () => {
    const node = (
      id: string,
      text: string,
    ) => ({
      id,
      parent: null,
      children: [] as string[],
      message: {
        id: "m-" + id,
        author: { role: "assistant" },
        content: { parts: [text] },
      },
    });
    const rawA = {
      id: "locale-baseline",
      conversation_id:
        "locale-baseline",
      title: "Locale Baseline",
      current_node: "z",
      mapping: {
        "ä": node("ä", "umlaut"),
        z: node("z", "zee"),
      },
    };
    const rawB = {
      ...rawA,
      mapping: {
        z: node("z", "zee"),
        "ä": node("ä", "umlaut"),
      },
    };
    const normalized =
      normalizeProviderExposedConversation({
        conversationId:
          "locale-baseline",
        messages: [
          {
            messageId: "m-ä",
            sourceRole: "assistant",
            content: [
              {
                type: "file-attachment",
                asset: {
                  sourceId: "ä",
                  originalName: "umlaut.txt",
                  sha256: SHA_A,
                  sourceCategory: "file",
                },
              },
            ],
            sourceExtras: {
              sourceNodeId: "ä",
            },
          },
          {
            messageId: "m-z",
            sourceRole: "assistant",
            content: [
              {
                type: "file-attachment",
                asset: {
                  sourceId: "z",
                  originalName: "zee.txt",
                  sha256: SHA_A,
                  sourceCategory: "file",
                },
              },
            ],
            sourceExtras: {
              sourceNodeId: "z",
            },
          },
        ],
      });
    const first =
      await buildRawNormalizedBaseline({
        raw: {
          authority: "canonical-object",
          value: asJson(rawA),
        },
        normalized,
      });
    const second =
      await buildRawNormalizedBaseline({
        raw: {
          authority: "canonical-object",
          value: asJson(rawB),
        },
        normalized,
      });

    expect(
      artifact(first, "normalized")
        .bytes,
    ).toEqual(
      artifact(second, "normalized")
        .bytes,
    );
    expect(
      artifact(first, "other").bytes,
    ).toEqual(
      artifact(second, "other").bytes,
    );

    const reopened =
      reopenNormalizedBaseline(
        artifact(first, "normalized")
          .bytes,
      );
    const branchTree =
      reopened.sourceExtras
        ?.branchTree as {
        nodes: { id: string }[];
      };
    expect(
      branchTree.nodes.map(
        (entry) => entry.id,
      ),
    ).toEqual(["z", "ä"]);

    const record = JSON.parse(
      textOf(
        artifact(first, "other").bytes,
      ),
    ) as {
      attachmentInventory: {
        messageId: string;
      }[];
    };
    expect(
      record.attachmentInventory.map(
        (entry) => entry.messageId,
      ),
    ).toEqual(["m-z", "m-ä"]);
  });

  it("preserves the full raw tree, reopens normalized JSON, and keeps hashes stable", async () => {
    const raw = mappingFixture();
    const first = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: asJson(raw) },
      normalized: normalizedFor("conv-branch"),
    });
    const second = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: asJson(raw) },
      normalized: normalizedFor("conv-branch"),
    });

    expect(first.artifacts.map((item) => item.bytes)).toEqual(
      second.artifacts.map((item) => item.bytes),
    );
    expect(first.artifacts.map((item) => item.sha256)).toEqual(
      second.artifacts.map((item) => item.sha256),
    );
    expect(first.canonicalObjectSha256).toBe(
      artifact(first, "raw").sha256,
    );
    expect(first.originalByteSha256).toBeNull();
    expect(first.byteAuthority).toBe("canonical-object");
    expect(first.htmlArtifactEmitted).toBe(false);
    expect(first.branchAnnexEmitted).toBe(false);
    expect(first.canonicalTranscriptsEmitted).toBe(true);
    expect(first.verificationStatus).toBe(
      "not-independently-verified",
    );

    const reopenedRaw = reopenRawBaseline(
      artifact(first, "raw").bytes,
    );
    expect(reopenedRaw).toEqual(raw);
    expect(textOf(artifact(first, "raw").bytes)).toContain(
      "side branch",
    );
    expect(textOf(artifact(first, "raw").bytes)).toContain(
      "leaf <html> mention",
    );

    const normalizedBytes = artifact(first, "normalized").bytes;
    const reopened = reopenNormalizedBaseline(normalizedBytes);
    expect(reopened.conversationId).toBe("conv-branch");
    expect(reopened.messages).toHaveLength(4);
    expect(reopened.schema).toBe(
      "chatgpt-backup-manager/normalized-conversation",
    );
    expect(reopened.schemaVersion).toBe("2.0.0");
    expect(reopened.sourceExtras).toMatchObject({
      producerNote: "kept",
      branchTree: {
        annexRequired: false,
        currentNodeId: "c",
        nodeCount: 5,
        activePathNodeIds: ["a", "b", "c"],
      },
    });
    expect(reopened.sourceExtras).not.toHaveProperty("outputBaseline");
    expect(JSON.stringify(reopened)).not.toContain("verificationStatus");
    const branchTree = reopened.sourceExtras?.branchTree as {
      nodes: { id: string; parentId: string | null; childIds: string[] }[];
    };
    expect(branchTree.nodes.map((node) => node.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
    expect(
      branchTree.nodes.find((node) => node.id === "a")?.childIds,
    ).toEqual(["b", "d", "e"]);
    expect(first.branchNodeIds).toEqual(["a", "b", "c", "d", "e"]);
    expect(first.activePathNodeIds).toEqual(["a", "b", "c"]);

    const record = JSON.parse(
      textOf(artifact(first, "other").bytes),
    ) as {
      raw: { sha256: string; byteAuthority: string };
      normalized: { sha256: string };
      branch: { nodeIds: string[]; annexRequired: boolean };
      htmlArtifact: null;
      attachmentInventory: { sha256: string }[];
      verificationStatus: string;
      deferredRoles: { transcriptEmitted: boolean; htmlEmitted: boolean }[];
    };
    expect(record.raw.sha256).toBe(artifact(first, "raw").sha256);
    expect(record.normalized.sha256).toBe(
      artifact(first, "normalized").sha256,
    );
    expect(record.raw.byteAuthority).toBe("canonical-object");
    expect(record.branch.nodeIds).toEqual(first.branchNodeIds);
    expect(record.branch.annexRequired).toBe(false);
    expect(record.htmlArtifact).toBeNull();
    expect(record.verificationStatus).toBe(
      "not-independently-verified",
    );
    expect(record.attachmentInventory).toEqual([
      expect.objectContaining({
        messageId: "m-file",
        sha256: SHA_A,
      }),
    ]);
    expect(record.deferredRoles).toEqual([]);
    const docxTranscripts = (
      JSON.parse(textOf(artifact(first, "other").bytes)) as {
        docxTranscripts: {
          transcriptEmitted: boolean;
          htmlEmitted: boolean;
          path: string;
          generatorVersion: string;
          generatorLicense: string;
        }[];
      }
    ).docxTranscripts;
    // Output Set v2 (spec 05 s43.1): one DOCX transcript record (the reading
    // copy); the retired Full Fidelity DOCX record no longer exists.
    expect(docxTranscripts).toHaveLength(1);
    expect(docxTranscripts[0]!.path).toBe("Conversation.docx");
    expect(
      JSON.stringify(
        JSON.parse(textOf(artifact(first, "other").bytes)),
      ),
    ).not.toContain("Full Fidelity.docx");
    expect(
      docxTranscripts.every(
        (role) =>
          role.transcriptEmitted === true &&
          role.htmlEmitted === false &&
          role.generatorVersion === "9.8.1" &&
          role.generatorLicense === "MIT",
      ),
    ).toBe(true);
    const markdownTranscripts = (
      JSON.parse(textOf(artifact(first, "other").bytes)) as {
        markdownTranscripts: {
          transcriptEmitted: boolean;
          htmlEmitted: boolean;
          path: string;
        }[];
      }
    ).markdownTranscripts;
    expect(markdownTranscripts).toHaveLength(2);
    expect(
      markdownTranscripts.every(
        (role) =>
          role.transcriptEmitted === true &&
          role.htmlEmitted === false,
      ),
    ).toBe(true);

    expect(artifact(first, "standard-docx").relativePath).toBe(
      "Conversation.docx",
    );
    expect(first.artifacts.some((item) => item.relativePath === "Conversation - Full Fidelity.docx")).toBe(false);
    expect(artifact(first, "standard-docx").mediaType).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(artifact(first, "standard-docx").transcriptEmitted).toBe(true);
    expect(artifact(first, "standard-docx").htmlEmitted).toBe(false);

    const standard = textOf(artifact(first, "standard-markdown").bytes);
    const fullFidelity = textOf(
      artifact(first, "full-fidelity-markdown").bytes,
    );
    expect(artifact(first, "standard-markdown").relativePath).toBe(
      "Conversation.md",
    );
    expect(
      artifact(first, "full-fidelity-markdown").relativePath,
    ).toBe("Conversation - Full Fidelity.md");
    expect(artifact(first, "standard-markdown").mediaType).toBe(
      "text/markdown",
    );
    // Spec 05 s43.6/43.9 (REQ-OUT-027, amended): Standard is the reading
    // copy (title, one italic line, "## You · <turn>" headings, no metadata);
    // Full Fidelity keeps the Prompt Index, path notes and timestamps, and
    // carries no build-internal profile marker.
    expect(standard).toMatch(/^# Branch fixture\n\n\*2 turns\*\n\n## You · 1\n/u);
    const transcript = standard.slice(standard.indexOf("## You · 1"));
    expect(transcript).toContain("## You · 2");
    expect(transcript).toContain("root");
    expect(transcript).toContain("main");
    // Minimal escaping (N5): only the "<" that would open a tag is escaped.
    expect(transcript).toContain("leaf \\<html> mention");
    expect(transcript).not.toContain("notes.txt");
    expect(transcript).not.toContain("side branch");
    expect(transcript).not.toMatch(/(^|[^\\])<html>/);
    for (const absent of ["## Prompt Index", "Created:", "Markdown profile:", "m-file", "1970-"]) {
      expect(standard, absent).not.toContain(absent);
    }
    const promptIndex = fullFidelity.slice(0, fullFidelity.indexOf("## Transcript"));
    expect(promptIndex).toContain("leaf <html> mention");
    expect(promptIndex).toContain("## Prompt Index");
    expect(promptIndex).toContain("Current node: `c`");
    expect(promptIndex).toContain("m-file");
    expect(promptIndex).toContain("### Turn 2 · [Message 3](#message-3)");
    expect(fullFidelity).toContain("Created: unknown");
    expect(fullFidelity).not.toContain("1970-");
    expect(fullFidelity).not.toContain("Markdown profile:");
    expect(first.markdownTranscriptsEmitted).toBe(true);
    expect(first.docxTranscriptsEmitted).toBe(true);

    expect(
      first.artifacts.some((item) => item.relativePath.endsWith(".html")),
    ).toBe(false);
    expect(
      first.artifacts.some((item) => item.relativePath.endsWith(".docx")),
    ).toBe(true);
    expect(
      first.artifacts.some((item) =>
        item.relativePath.startsWith("Deferred Outputs/"),
      ),
    ).toBe(false);

    const corrupted = new Uint8Array(artifact(first, "raw").bytes);
    corrupted[corrupted.length - 3] =
      (corrupted[corrupted.length - 3] ?? 0) ^ 1;
    expect(sha256Bytes(corrupted)).not.toBe(
      artifact(first, "raw").sha256,
    );
    expect(corrupted.byteLength).toBe(
      artifact(first, "raw").bytes.byteLength,
    );
  });

  it("stores original raw bytes without relabeling them as the canonical object hash", async () => {
    const originalText =
      '{"mapping":{"a":{"children":[],"id":"a","parent":null}},"current_node":"a","id":"conv-bytes"}\n';
    const original = new TextEncoder().encode(originalText);
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "original-bytes", bytes: original },
      normalized: normalizedFor("conv-bytes"),
    });
    const raw = artifact(baseline, "raw");

    expect(raw.bytes).toEqual(original);
    expect(baseline.originalByteSha256).toBe(sha256Bytes(original));
    expect(baseline.byteAuthority).toBe("original-bytes");
    expect(baseline.canonicalObjectSha256).not.toBe(
      baseline.originalByteSha256,
    );
    expect(reopenRawBaseline(raw.bytes)).toEqual(
      JSON.parse(originalText),
    );
    const integrity = reopenNormalizedBaseline(
      artifact(baseline, "normalized").bytes,
    ).sourceExtras?.rawIntegrity as {
      byteAuthority: string;
      originalByteSha256: string;
    };
    expect(integrity.byteAuthority).toBe("original-bytes");
    expect(integrity.originalByteSha256).toBe(
      baseline.originalByteSha256,
    );
  });

  it("rejects incomplete or cyclic branch evidence", async () => {
    const normalized = normalizedFor("conv-branch");
    await expect(
      buildRawNormalizedBaseline({
        raw: {
          authority: "canonical-object",
          value: asJson({ id: "conv-branch", current_node: "a" }),
        },
        normalized,
      }),
    ).rejects.toBeInstanceOf(RawNormalizedBaselineError);

    const cycle = mappingFixture();
    const cycleB = cycle.mapping.b;
    const cycleC = cycle.mapping.c;
    if (cycleB === undefined || cycleC === undefined) {
      throw new Error("fixture nodes b and c are required");
    }
    cycleB.parent = "c";
    cycleC.children = ["b"];
    await expect(
      buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: asJson(cycle) },
        normalized,
      }),
    ).rejects.toBeInstanceOf(RawNormalizedBaselineError);

    await expect(
      buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: asJson(cycle) },
        normalized,
      }),
    ).rejects.toMatchObject({ code: "BRANCH_CYCLE" });
  });

  it("stages raw, normalized, markdown, and structural DOCX through the T006 transaction", async () => {
    const baseline = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: asJson(mappingFixture()) },
      normalized: normalizedFor("conv-branch"),
    });
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const preparation = createBaselineTransactionPreparation({
      baseline,
      conversationRoot: "General/Branch fixture",
      commitId: "commit-t031",
      runId: "run-t031",
      startedAt: "2026-10-04T09:00:00.000Z",
      baseRevision: null,
      baseRawSha256: null,
      baseIndexSha256: null,
      candidateIndexSha256: "b".repeat(64),
    });
    const guard: ConversationTransactionPreparationGuard = {
      async observeAcceptedBase() {
        return {
          writerCoordinationValidated: true,
          baseRevision: preparation.baseRevision,
          baseRawSha256: preparation.baseRawSha256,
          baseIndexSha256: preparation.baseIndexSha256,
        };
      },
    };

    const prepared = await prepareConversationTransaction(
      filesystem,
      preparation,
      guard,
    );
    expect(prepared.state).toBe("PREPARED");
    expect(prepared.artifacts.map((item) => item.role)).toEqual([
      "raw",
      "normalized",
      "standard-markdown",
      "standard-docx",
      "full-fidelity-markdown",
      "other",
    ]);
    expect(
      prepared.artifacts.some((item) =>
        item.targetPath.endsWith("Conversation.md"),
      ),
    ).toBe(true);
    expect(
      prepared.artifacts.some((item) =>
        item.targetPath.endsWith("Conversation - Full Fidelity.md"),
      ),
    ).toBe(true);
    expect(
      prepared.artifacts.some((item) => item.targetPath.endsWith(".html")),
    ).toBe(false);
    expect(
      prepared.artifacts.some((item) =>
        item.targetPath.endsWith("Conversation.docx"),
      ),
    ).toBe(true);
    expect(
      prepared.artifacts.some((item) =>
        item.targetPath.endsWith("Conversation - Full Fidelity.docx"),
      ),
    ).toBe(false);

    const staged = await stageConversationTransactionArtifacts(
      filesystem,
      prepared.commitId,
      prepared.artifacts.map((planned) => {
        const source = baseline.artifacts.find(
          (item) => item.role === planned.role,
        );
        if (source === undefined) {
          throw new Error("missing baseline artifact");
        }
        return {
          targetPath: planned.targetPath,
          chunks: [source.bytes],
        };
      }),
      "2026-10-04T09:01:00.000Z",
    );
    expect(staged.state).toBe("STAGED");

    for (const planned of staged.artifacts) {
      const source = baseline.artifacts.find(
        (item) => item.role === planned.role,
      );
      expect(memory.getFile(planned.stagedPath)).toEqual(source?.bytes);
      expect(planned.candidateSha256).toBe(source?.sha256);
    }

    const stagedRaw = memory.getFile(
      staged.artifacts[0]?.stagedPath ?? "",
    );
    const stagedNormalized = memory.getFile(
      staged.artifacts[1]?.stagedPath ?? "",
    );
    expect(reopenRawBaseline(stagedRaw ?? new Uint8Array())).toEqual(
      mappingFixture(),
    );
    expect(
      reopenNormalizedBaseline(stagedNormalized ?? new Uint8Array())
        .conversationId,
    ).toBe("conv-branch");
    expect(staged.state).not.toBe("VERIFIED");
  });

  it("preserves reserved normalized source-extra keys while adding baseline evidence", async () => {
    const sourceExtras = JSON.parse(
      '{"__proto__":{"provider":"kept-through-baseline"},"constructor":"literal","producerNote":"kept"}',
    ) as NormalizedJsonObject;

    const baseline = await buildRawNormalizedBaseline({
      raw: {
        authority: "canonical-object",
        value: asJson(mappingFixture()),
      },
      normalized: normalizedFor(
        "conv-branch",
        sourceExtras,
      ),
    });

    const reopened = reopenNormalizedBaseline(
      artifact(baseline, "normalized").bytes,
    );
    const extras = reopened.sourceExtras as Readonly<
      Record<string, unknown>
    >;

    expect(
      Object.prototype.hasOwnProperty.call(
        extras,
        "__proto__",
      ),
    ).toBe(true);
    expect(extras["__proto__"]).toEqual({
      provider: "kept-through-baseline",
    });
    expect(JSON.stringify(extras)).toContain(
      '"__proto__":{"provider":"kept-through-baseline"}',
    );
  });

  it(
    "completes a large synthetic formatting-stress baseline with every transcript artifact",
    async () => {
      const mathLine = `$$${"x".repeat(12 * 1024)}`;
      const emphasisRun = `__${"x".repeat(8 * 1024)}__`;
      const unclosedCodeFence =
        `\`\`\`typescript\n${"const synthetic = 1;\n".repeat(650)}`;
      const stressText = [
        mathLine,
        emphasisRun,
        unclosedCodeFence,
      ].join("\n");
      const stressByteLength = new TextEncoder().encode(stressText).byteLength;
      expect(stressByteLength).toBeGreaterThanOrEqual(30 * 1024);
      expect(stressByteLength).toBeLessThanOrEqual(40 * 1024);

      const raw = mappingFixture();
      const currentNode = raw.mapping.c;
      if (currentNode?.message === null || currentNode?.message === undefined) {
        throw new Error("synthetic current-node message is required");
      }
      currentNode.message.content.parts = [stressText];

      const normalized = normalizeProviderExposedConversation({
        conversationId: raw.conversation_id,
        messages: [
          {
            messageId: currentNode.message.id,
            sourceRole: currentNode.message.author.role,
            content: [{ type: "text", text: stressText }],
            sourceExtras: { sourceNodeId: currentNode.id },
          },
        ],
      });
      const baseline = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: asJson(raw) },
        normalized,
      });

      const requiredRoles = [
        "raw",
        "normalized",
        "standard-markdown",
        "full-fidelity-markdown",
        "standard-docx",
      ] as const;
      expect(baseline.artifacts.map((item) => item.role)).toEqual(
        expect.arrayContaining([...requiredRoles]),
      );
      for (const role of requiredRoles) {
        expect(artifact(baseline, role).bytes.byteLength, role).toBeGreaterThan(0);
      }
      for (const role of ["standard-markdown", "full-fidelity-markdown"] as const) {
        expect(new TextDecoder().decode(artifact(baseline, role).bytes)).toContain("const synthetic = 1;");
      }
      for (const role of ["standard-docx"] as const) {
        const text = await extractRawText({ buffer: Buffer.from(artifact(baseline, role).bytes) });
        expect(text.value).toContain("const synthetic = 1;");
      }
      expect(
        reopenNormalizedBaseline(artifact(baseline, "normalized").bytes)
          .messages[0]?.content[0],
      ).toMatchObject({ kind: "text", text: stressText });
      expect(artifact(baseline, "standard-docx").mediaType).toBe(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      );
    },
    5_000,
  );

});

// Opus C1 option (b), spec 05 43.3: Refresh keeps an accepted canonical-object
// Raw byte for byte, whatever its formatting.
describe("canonical-object Raw kept as stored bytes (Refresh outputs)", () => {
  const pretty = () => new TextEncoder().encode(`${JSON.stringify(mappingFixture(), null, 2)}\n`);

  it("stores the accepted bytes unchanged under the canonical-object label with no original byte hash", async () => {
    const bytes = pretty();
    const canonical = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object", value: asJson(mappingFixture()) },
      normalized: normalizedFor("conv-branch"),
    });
    expect(artifact(canonical, "raw").bytes).not.toEqual(bytes);
    const kept = await buildRawNormalizedBaseline({
      raw: { authority: "canonical-object-stored-bytes", bytes },
      normalized: normalizedFor("conv-branch"),
    });
    expect(artifact(kept, "raw").bytes).toEqual(bytes);
    expect(artifact(kept, "raw").sha256).toBe(sha256Bytes(bytes));
    expect(kept.byteAuthority).toBe("canonical-object");
    expect(kept.originalByteSha256).toBeNull();
    expect(kept.canonicalObjectSha256).toBe(sha256Bytes(bytes));
    const record = JSON.parse(textOf(kept.artifacts.find((item) => item.relativePath === "_record.json")!.bytes)) as { raw: Record<string, unknown> };
    expect(record.raw.byteAuthority).toBe("canonical-object");
    expect(record.raw.originalByteSha256).toBeNull();
    expect(record.raw.sha256).toBe(sha256Bytes(bytes));
    const normalized = JSON.parse(textOf(artifact(kept, "normalized").bytes)) as {
      conversation: { source: Record<string, unknown> };
    };
    expect(normalized.conversation.source.rawSha256).toBe(sha256Bytes(bytes));
    expect(normalized.conversation.source.byteAuthority).toBe("canonical-object");
  });

  it("refuses malformed, non-object and BOM-prefixed stored bytes", async () => {
    const enc = (text: string) => new TextEncoder().encode(text);
    for (const bytes of [enc("{ nope"), enc("[]\n"), enc("null"), new Uint8Array([0xef, 0xbb, 0xbf, ...pretty()]), new Uint8Array([0xff, 0xfe])]) {
      await expect(
        buildRawNormalizedBaseline({
          raw: { authority: "canonical-object-stored-bytes", bytes },
          normalized: normalizedFor("conv-branch"),
        }),
      ).rejects.toBeInstanceOf(RawNormalizedBaselineError);
    }
  });
});
