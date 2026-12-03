import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { NormalizedMessage } from "../../src/domain/normalized-content.js";

import { buildArchiveSystemArtifacts } from "../../src/interop/archive-system/index.js";
import { NORMALIZED_PIPELINE_STATE_KEYS } from "../../src/domain/normalized-content.js";
import {
  createOfficialExportFileMapSource,
  ingestOfficialOpenAiExport,
  normalizeProviderConversationRecord,
} from "../../src/ingest/official-export.js";
import { createAcceptedAttachmentIndexBinding } from "../../src/archive/attachment-store.js";
import { relativeArchivePath } from "../../src/application/production-canonical-engine.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import type { RenderAssetEvidence } from "../../src/render/presentation.js";
import { sha256Bytes } from "../../src/shared/sha256.js";
import { expectReadingCopy } from "../../src/verify/reading-expectations.js";
import { exportConversations, ATTACHMENT_BYTES } from "../fixtures/round8/fake-account.js";
import { renderCorpus } from "../fixtures/round9/corpus.js";

const require = createRequire(import.meta.url);
const Ajv = require("ajv") as new (options?: { allErrors?: boolean; schemaId?: string }) => {
  compile: (schema: object) => ((data: unknown) => boolean) & { errors?: readonly { dataPath?: string; message?: string }[] | null };
};

interface EnvelopeFile {
  schema: string;
  schemaVersion: string;
  conversationId: string;
  conversation: {
    title: string | null;
    project: { id: string | null; name: string | null } | null;
    gizmo: { id: string | null; type: string | null } | null;
    createdAt: { source: unknown; iso: string | null };
    updatedAt: { source: unknown; iso: string | null };
    flags: { archived: boolean | null; starred: boolean | null; pinned: boolean | null };
    models: string[];
    source: { kind: string | null; sourceRef: string | null; rawSha256: string | null; byteAuthority: string | null };
    currentNodeId: string | null;
    activePath: { nodeId: string; messageId: string; messageNumber: number; turnNumber: number | null }[];
    counts: {
      treeNodes: number;
      messages: number;
      activePathMessages: number;
      turns: number;
      alternateBranches: number;
      attachments: number;
    };
  };
  messages: { messageId: string; role: { role: string; sourceRole: string }; content: unknown[]; sourceExtras: unknown }[];
  attachments: {
    providerId: string | null;
    originalName: string | null;
    displayName: string | null;
    kind: string;
    mimeType: string | null;
    byteSize: number | null;
    sha256: string | null;
    archivePath: string | null;
    messageIds: string[];
  }[];
  nonMessageObjects: unknown[];
  sourceExtras: unknown;
}

function publishedSchema(): object {
  const artifact = buildArchiveSystemArtifacts().find(
    (item) => item.path === "Archive System/schemas/normalized-conversation.schema.json",
  );
  if (artifact === undefined) {
    throw new Error("normalized conversation schema was not published");
  }
  return JSON.parse(artifact.content) as object;
}

function validator(): (data: unknown) => string[] {
  const published = publishedSchema() as { $schema?: string };
  expect(published.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  // The lockfile provides ajv 6, which validates the draft-07 keyword subset
  // used by this 2020-12 document. The dialect URI itself is asserted above.
  const compilable = { ...published };
  delete compilable.$schema;
  const ajv = new Ajv({ allErrors: true, schemaId: "auto" });
  const validate = ajv.compile(compilable);
  return (data: unknown) => {
    if (validate(data)) {
      return [];
    }
    return (validate.errors ?? []).map(
      (error) => `${error.dataPath ?? ""} ${error.message ?? "invalid"}`.trim(),
    );
  };
}

function text(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function bannedKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => bannedKeys(item, `${path}[${String(index)}]`));
  }
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const found: string[] = [];
  for (const key of Object.keys(value)) {
    if ((NORMALIZED_PIPELINE_STATE_KEYS as readonly string[]).includes(key)) {
      found.push(`${path}.${key}`);
    }
    found.push(...bannedKeys((value as Record<string, unknown>)[key], `${path}.${key}`));
  }
  return found;
}

function youTurns(markdown: string): number[] {
  return [...markdown.matchAll(/^## You · (\d+)$/gmu)].map((match) => Number(match[1]));
}

async function fileFor(raw: Record<string, unknown>, sourceRef: string, assets?: ReadonlyMap<string, RenderAssetEvidence>): Promise<EnvelopeFile> {
  const candidate = normalizeProviderConversationRecord(raw, {
    sourcePath: "conversations.json",
    sourceRef,
    sourceFormat: "official-export-fixture",
    producerType: "fixture",
    producerId: sourceRef,
  });
  const baseline = await buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: candidate.rawSource },
    normalized: candidate.normalized,
    ...(assets === undefined ? {} : { presentation: { assets } }),
  });
  const normalized = baseline.artifacts.find((item) => item.role === "normalized");
  if (normalized === undefined) {
    throw new Error("missing normalized artifact");
  }
  return JSON.parse(text(normalized.bytes)) as EnvelopeFile;
}

function linear(id: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    conversation_id: id,
    title: extra.title ?? "Fixture",
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: "a",
    ...extra,
    mapping: {
      root: { id: "root", parent: null, children: ["u"], message: null },
      u: {
        id: "u",
        parent: "root",
        children: ["a"],
        message: {
          id: "m-u",
          author: { role: "user" },
          create_time: 1_700_000_001,
          content: { content_type: "text", parts: ["Prompt"] },
          metadata: {},
        },
      },
      a: {
        id: "a",
        parent: "u",
        children: [],
        message: {
          id: "m-a",
          author: { role: "assistant" },
          create_time: 1_700_000_002,
          content: { content_type: "text", parts: ["Reply"] },
          metadata: (extra.assistantMetadata as Record<string, unknown> | undefined) ?? {},
        },
      },
    },
  };
}

describe("Normalized Conversation schema 2", () => {
  const validate = validator();

  it("validates the R8 fake-account set, the R9 corpus and official-export fixtures", async () => {
    const errors: string[] = [];
    const src = createOfficialExportFileMapSource(
      { "conversations.json": JSON.stringify(exportConversations()), ...ATTACHMENT_BYTES },
      { kind: "extracted-folder", sourceRef: "r8-fake" },
    );
    const ingested = await ingestOfficialOpenAiExport(src);
    for (const candidate of ingested.candidates) {
      const baseline = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: candidate.rawSource },
        normalized: candidate.normalized,
      });
      const bytes = baseline.artifacts.find((item) => item.role === "normalized")!.bytes;
      const parsed = JSON.parse(text(bytes)) as unknown;
      const problems = validate(parsed);
      if (problems.length > 0) {
        errors.push(`${candidate.identity.id}: ${problems.slice(0, 4).join("; ")}`);
      }
      expect(bannedKeys(parsed)).toEqual([]);
    }
    await src.close();

    const corpus = await renderCorpus();
    const corpusBytes = corpus.baseline.artifacts.find((item) => item.role === "normalized")!.bytes;
    const corpusProblems = validate(JSON.parse(text(corpusBytes)));
    if (corpusProblems.length > 0) {
      errors.push(`r9: ${corpusProblems.slice(0, 6).join("; ")}`);
    }

    const fixtureDir = fileURLToPath(new URL("../fixtures/representative-corpus/", import.meta.url));
    for (const name of readdirSync(fixtureDir)) {
      if (!name.endsWith(".json") || name === "manifest.json") {
        continue;
      }
      const fixture = JSON.parse(readFileSync(`${fixtureDir}${name}`, "utf8")) as {
        rawConversation?: Record<string, unknown>;
      };
      const raw = fixture.rawConversation;
      if (raw === undefined || typeof raw.mapping !== "object" || raw.mapping === null) {
        continue;
      }
      const candidate = normalizeProviderConversationRecord(raw, {
        sourcePath: name,
        sourceRef: "representative-corpus",
        sourceFormat: "official-export-fixture",
        producerType: "fixture",
        producerId: name,
      });
      const baseline = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: candidate.rawSource },
        normalized: candidate.normalized,
      });
      const parsed = JSON.parse(text(baseline.artifacts.find((item) => item.role === "normalized")!.bytes)) as unknown;
      const problems = validate(parsed);
      if (problems.length > 0) {
        errors.push(`${name}: ${problems.slice(0, 4).join("; ")}`);
      }
    }
    expect(errors).toEqual([]);
  });

  it("fills the envelope for a branchy chat, a Project, a custom GPT, attachments and a resolved model", async () => {
    const branchy = exportConversations().find((item) => item.id === "fake-conv-branchy-0002");
    if (branchy === undefined) {
      throw new Error("branchy fixture missing");
    }
    const branchyFile = await fileFor(branchy, "branchy");
    expect(branchyFile.conversation.counts.alternateBranches).toBeGreaterThan(0);
    expect(branchyFile.conversation.currentNodeId).toBe("a3");
    expect(branchyFile.conversation.activePath.map((entry) => entry.messageId)).toEqual([
      "m-u1e",
      "m-a2r",
      "m-u3",
      "m-a3",
    ]);
    expect(branchyFile.messages).toHaveLength(7);
    expect(branchyFile.conversation.counts.messages).toBe(7);
    expect(branchyFile.conversation.counts.activePathMessages).toBe(4);

    const project = await fileFor(
      linear("conv-project", {
        title: "Project chat",
        project_id: "g-p-fakeproject0001",
        project_name: "Fake Research",
        gizmo_id: "g-p-fakeproject0001",
        gizmo_type: "snorlax",
        is_archived: false,
        is_starred: true,
      }),
      "project",
    );
    expect(project.conversation.project).toEqual({ id: "g-p-fakeproject0001", name: "Fake Research" });
    expect(project.conversation.gizmo).toBeNull();
    expect(project.conversation.flags).toEqual({ archived: false, starred: true, pinned: null });
    expect(project.conversation.createdAt.source).toBe(1_700_000_000);
    expect(project.conversation.createdAt.iso).toBe("2023-11-14T22:13:20.000Z");

    const gizmo = await fileFor(
      linear("conv-gpt", { title: "Custom GPT", gizmo_id: "g-fake-helper", gizmo_type: "gpt" }),
      "gizmo",
    );
    expect(gizmo.conversation.gizmo).toEqual({ id: "g-fake-helper", type: "gpt" });
    expect(gizmo.conversation.project).toBeNull();

    const png = new Uint8Array([137, 80, 78, 71, 1]);
    const pdf = new TextEncoder().encode("%PDF-1.4");
    const gen = new Uint8Array([137, 80, 78, 71, 9]);
    const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
    const evidence = (relpath: string, archiveRelpath: string, originalName: string | null, bytes: Uint8Array, mimeType: string): RenderAssetEvidence => ({
      relpath,
      archiveRelpath,
      originalName,
      mimeType,
      byteSize: bytes.byteLength,
      sha256: sha(bytes),
    });
    const assets = new Map<string, RenderAssetEvidence>([
      ["file-pdf", evidence("Attachments/notes.pdf", "General/Chat/Attachments/notes.pdf", "notes.pdf", pdf, "application/pdf")],
      ["file-img", evidence("Attachments/photo.png", "General/Chat/Attachments/photo.png", "photo.png", png, "image/png")],
      ["file-gen", evidence("Attachments/Generated image 1.png", "General/Chat/Attachments/Generated image 1.png", "Generated image 1.png", gen, "image/png")],
    ]);
    const attached = await fileFor(
      {
        id: "conv-files",
        conversation_id: "conv-files",
        title: "Files",
        create_time: 1_700_000_000,
        update_time: 1_700_000_003,
        current_node: "a",
        mapping: {
          root: { id: "root", parent: null, children: ["u"], message: null },
          u: {
            id: "u",
            parent: "root",
            children: ["a"],
            message: {
              id: "m-u",
              author: { role: "user" },
              create_time: 1_700_000_001,
              content: {
                content_type: "multimodal_text",
                parts: [
                  { content_type: "file_attachment", asset_pointer: "file-service://file-pdf", name: "notes.pdf", mime_type: "application/pdf" },
                  { content_type: "image_asset_pointer", asset_pointer: "file-service://file-img", name: "photo.png", mime_type: "image/png" },
                  "See the files",
                ],
              },
              metadata: {},
            },
          },
          a: {
            id: "a",
            parent: "u",
            children: [],
            message: {
              id: "m-a",
              author: { role: "assistant" },
              create_time: 1_700_000_002,
              content: {
                content_type: "multimodal_text",
                parts: [
                  { content_type: "image_asset_pointer", asset_pointer: "file-service://file-gen" },
                  "Generated",
                ],
              },
              metadata: { model_slug: "auto", resolved_model_slug: "gpt-test-9" },
            },
          },
        },
      },
      "files",
      assets,
    );
    expect(attached.conversation.models).toEqual(["gpt-test-9"]);
    expect(attached.attachments.map((item) => [item.kind, item.originalName, item.archivePath, item.byteSize, item.sha256])).toEqual([
      ["file", "notes.pdf", "General/Chat/Attachments/notes.pdf", pdf.byteLength, sha(pdf)],
      ["image", "photo.png", "General/Chat/Attachments/photo.png", png.byteLength, sha(png)],
      ["generated-image", "Generated image 1.png", "General/Chat/Attachments/Generated image 1.png", gen.byteLength, sha(gen)],
    ]);
    expect(attached.attachments[2]?.displayName).toBe("Generated image 1.png");
    expect(validate(attached)).toEqual([]);

    const autoOnly = await fileFor(
      linear("conv-auto", { title: "Placeholder", assistantMetadata: { model_slug: "auto" } }),
      "auto",
    );
    expect(autoOnly.conversation.models).toEqual([]);
    expect(JSON.stringify(autoOnly.conversation.models)).not.toContain("auto");
  });

  it("copies archive path, name, byte size and sha256 from the stored asset and the index binding", async () => {
    const stored = new TextEncoder().encode("%PDF-1.4 stored-not-rebuilt\n");
    const digest = sha256Bytes(stored);
    const conversationRoot = "General/Files Chat";
    // A name Lane B would allocate. This test must not derive it.
    const allocated = "General/Files Chat/Attachments/notes (2).pdf";
    const binding = await createAcceptedAttachmentIndexBinding({
      conversationId: "conv-stored",
      revisionNumber: 1,
      providerId: "file-stored",
      originalFilename: "notes (2).pdf",
      mimeType: "application/pdf",
      byteSize: stored.byteLength,
      sha256: digest,
      relpath: allocated,
      firstSeenAt: "2026-11-28T00:00:00.000Z",
      role: "attachment",
      sourceEventPath: "file-service://file-stored",
      occurrenceOrdinal: 0,
    });
    const evidence: RenderAssetEvidence = {
      relpath: relativeArchivePath(conversationRoot, binding.relpath),
      archiveRelpath: binding.relpath,
      originalName: binding.originalFilename,
      mimeType: binding.mimeType,
      byteSize: binding.byteSize,
      sha256: binding.sha256,
    };
    expect(evidence.relpath).not.toBe(binding.relpath);
    const file = await fileFor(
      {
        id: "conv-stored",
        conversation_id: "conv-stored",
        title: "Stored",
        create_time: 1_700_000_000,
        update_time: 1_700_000_001,
        current_node: "u",
        mapping: {
          root: { id: "root", parent: null, children: ["u"], message: null },
          u: {
            id: "u",
            parent: "root",
            children: [],
            message: {
              id: "m-u",
              author: { role: "user" },
              create_time: 1_700_000_001,
              content: {
                content_type: "multimodal_text",
                parts: [
                  {
                    content_type: "file_attachment",
                    asset_pointer: "file-service://file-stored",
                    name: "provider-original.pdf",
                    mime_type: "application/pdf",
                  },
                  "The file",
                ],
              },
              metadata: {},
            },
          },
        },
      },
      "stored",
      new Map([["file-stored", evidence]]),
    );
    expect(file.attachments).toEqual([
      {
        providerId: "file-stored",
        originalName: binding.originalFilename,
        displayName: binding.originalFilename,
        kind: "file",
        mimeType: binding.mimeType,
        byteSize: stored.byteLength,
        sha256: digest,
        archivePath: binding.relpath,
        messageIds: ["m-u"],
      },
    ]);
    expect(file.attachments[0]?.sha256).toBe(sha256Bytes(stored));
    expect(file.attachments[0]?.archivePath).toBe(allocated);
    expect(file.attachments[0]?.originalName).not.toBe("provider-original.pdf");
  });

  it("uses the reading copy's turn numbers and keeps schema 1 messages", async () => {
    const src = createOfficialExportFileMapSource(
      { "conversations.json": JSON.stringify(exportConversations()), ...ATTACHMENT_BYTES },
      { kind: "extracted-folder", sourceRef: "r8-turns" },
    );
    const ingested = await ingestOfficialOpenAiExport(src);
    for (const candidate of ingested.candidates) {
      const first = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: candidate.rawSource },
        normalized: candidate.normalized,
      });
      const second = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object", value: candidate.rawSource },
        normalized: candidate.normalized,
      });
      const normalized = first.artifacts.find((item) => item.role === "normalized")!;
      expect(second.artifacts.find((item) => item.role === "normalized")!.bytes).toEqual(normalized.bytes);
      const file = JSON.parse(text(normalized.bytes)) as EnvelopeFile;
      const markdown = text(first.artifacts.find((item) => item.relativePath === "Conversation.md")!.bytes);
      const headings = youTurns(markdown);
      expect(file.conversation.counts.turns).toBe(headings.length);
      expect(headings).toEqual(Array.from({ length: headings.length }, (_, index) => index + 1));
      const used = [...new Set(file.conversation.activePath.map((entry) => entry.turnNumber).filter((turn): turn is number => turn !== null))];
      expect(used.sort((left, right) => left - right)).toEqual(headings);
      const byId = new Map(file.messages.map((message) => [message.messageId, message]));
      const activeMessages = file.conversation.activePath.map((entry) => byId.get(entry.messageId)!);
      const expected = expectReadingCopy(activeMessages as NormalizedMessage[]);
      expect(expected.turnCount).toBe(headings.length);
      file.conversation.activePath.forEach((entry, index) => {
        expect(entry.turnNumber).toBe(expected.entries[index]?.turnNumber ?? null);
      });
      expect(file.messages.map((message) => message.messageId)).toEqual(
        candidate.normalized.messages.map((message) => message.messageId),
      );
      for (const message of file.messages) {
        expect(Object.keys(message).sort()).toEqual(["content", "messageId", "role", "sourceExtras"]);
        expect(Object.keys(message.role).sort()).toEqual(["role", "sourceRole"]);
      }
    }
    await src.close();
  });
});
