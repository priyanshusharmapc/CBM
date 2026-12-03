import { describe, expect, it } from "vitest";

import {
  generateAndPersistOptionalDerivedOutputs,
} from "../../src/application/optional-derived-production.js";
import type {
  ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  normalizeProviderExposedConversation,
  serializeNormalizedConversation,
} from "../../src/domain/normalized-content.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  renderCanonicalMarkdown,
} from "../../src/render/canonical-markdown.js";
import {
  offlineReaderConversationDataPath,
  readOfflineReaderInputKey,
} from "../../src/render/offline-reader.js";
import { verifyOptionalDerivedOutputs } from "../../src/verify/optional-derived-output-verifier.js";
import {
  NORMALIZED_CONVERSATION_FILENAME,
} from "../../src/render/raw-normalized-baseline.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";
import { readerVendors } from "../helpers/synthetic-reader-archive.js";

/**
 * Spec 05 43.10 through the optional-derived production path: generated
 * after a run, only changed conversations' files rewritten, switchable off,
 * never touching canonical paths.
 */

const READER = "Derived/Offline Reader/";
const IDS = ["conv-one", "conv-two", "conv-three"] as const;

interface Fixture {
  readonly memory: MemoryFileSystemAccess;
  readonly filesystem: FileSystemAccessArchiveAdapter;
  runtime: ProductionArchiveRuntime;
  /** Every path written through the archive filesystem adapter. */
  readonly writes: string[];
  hierarchy: string[];
  assertHeld?: () => void;
}

function conversationFor(id: string, marker: string) {
  return normalizeProviderExposedConversation({
    conversationId: id,
    messages: [
      {
        messageId: id + "-u",
        sourceRole: "user",
        content: [{ type: "text", text: `Prompt ${marker} for ${id}` }],
      },
      {
        messageId: id + "-a",
        sourceRole: "assistant",
        content: [{ type: "text", text: `Answer ${marker} with $x^2$ for ${id}` }],
      },
    ],
  });
}

function rootOf(id: string): string {
  return "General/" + id;
}

async function writeText(
  filesystem: FileSystemAccessArchiveAdapter,
  path: string,
  text: string,
): Promise<void> {
  await filesystem.ensureDirectory(path.slice(0, path.lastIndexOf("/")));
  await filesystem.writeChunks(path, [new TextEncoder().encode(text)]);
}

async function writeConversation(
  filesystem: FileSystemAccessArchiveAdapter,
  id: string,
  marker: string,
): Promise<void> {
  const conversation = conversationFor(id, marker);
  await writeText(
    filesystem,
    rootOf(id) + "/" + NORMALIZED_CONVERSATION_FILENAME,
    serializeNormalizedConversation(conversation) + "\n",
  );
  await writeText(
    filesystem,
    rootOf(id) + "/Conversation.md",
    renderCanonicalMarkdown({ conversation, profile: "standard", title: id }),
  );
  await writeText(
    filesystem,
    rootOf(id) + "/Conversation - Full Fidelity.md",
    renderCanonicalMarkdown({ conversation, profile: "full-fidelity", title: id }),
  );
}

async function fixture(): Promise<Fixture> {
  const memory = new MemoryFileSystemAccess();
  const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
  const writes: string[] = [];
  const originalWrite = filesystem.writeChunks.bind(filesystem);
  filesystem.writeChunks = async (path, chunks, options) => {
    writes.push(path);
    return originalWrite(path, chunks, options);
  };
  for (const id of IDS) {
    await writeConversation(filesystem, id, "v1");
  }
  await writeText(filesystem, "Index/Index.sqlite", "canonical-index-sentinel");
  writes.length = 0;

  const state: Fixture = {
    memory,
    filesystem,
    writes,
    hierarchy: [...IDS],
    runtime: undefined as unknown as ProductionArchiveRuntime,
  };
  const runtime = {
    filesystem,
    rootHandle: memory.root,
    archiveUuid: "archive-reader-persistence",
    worker: {
      client: {
        async hierarchy() {
          return state.hierarchy.map((id) => ({
            node_key: "conversation:" + id,
            parent_key: null,
            node_type: "conversation",
            canonical_id: id,
            display_name: id,
            canonical_relpath: rootOf(id) + "/",
            sort_key: id,
          }));
        },
        async productionConversationState(conversationId: string) {
          return {
            conversationId,
            projectId: null,
            displayTitle: conversationId,
            canonicalRelpath: rootOf(conversationId) + "/",
            sourceScope: "general",
            currentRevision: 1,
            currentRawSha256: null,
            currentNormalizedSha256: null,
            completenessState: "COMPLETE",
            status: "ACTIVE",
            sourceFingerprint: null,
            sourceClass: null,
            sourceObservedAt: null,
            rawRelpath: null,
            messageCount: 2,
            exchangeCount: 1,
            assetCount: 0,
            metrics: { syncChecks: 0, increments: 0, repairs: 0, rejectedCandidates: 0 },
          };
        },
        async productionConversationAttachments() {
          return [];
        },
      },
    },
    async currentIndexSha256() {
      return "ab".repeat(32);
    },
    createCoordinator() {
      return {
        version: "archive-mutation-coordinator-1",
        archiveUuid: "archive-reader-persistence",
        ownerId: "test-owner",
        async runExclusive(
          _expected: unknown,
          action: (context: { assertHeld(): Promise<void> }) => Promise<unknown>,
        ) {
          return action({ async assertHeld() { state.assertHeld?.(); } });
        },
      };
    },
  } as unknown as ProductionArchiveRuntime;
  state.runtime = runtime;
  return state;
}

function snapshot(memory: MemoryFileSystemAccess, prefix: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const [path, bytes] of memory.files) {
    if (path.startsWith(prefix)) {
      result.set(path, new TextDecoder().decode(bytes));
    }
  }
  return result;
}

function readerPaths(memory: MemoryFileSystemAccess): string[] {
  return [...memory.files.keys()].filter((path) => path.startsWith(READER)).sort();
}

function dataPaths(memory: MemoryFileSystemAccess): string[] {
  return readerPaths(memory).filter((path) => path.startsWith(READER + "data/"));
}

const options = (extra: Record<string, unknown> = {}) => ({
  operationId: "derived-reader-test",
  vendors: readerVendors(),
  scope: "reader" as const,
  ...extra,
});

describe("Offline Reader production (spec 05 43.10)", () => {
  it("is generated by default: one index page and one data file per conversation, verified, reader-only", async () => {
    const f = await fixture();
    const result = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options(),
    });
    expect(result.reader).not.toBeNull();
    expect(result.verification.disposition).not.toBe("fail");
    expect(result.canonicalConversationCount).toBe(3);
    expect(dataPaths(f.memory)).toEqual(
      IDS.map((id) => offlineReaderConversationDataPath(id)).sort(),
    );
    for (const required of ["index.html", "reader-data.json", "reader-manifest.json", "reader.js"]) {
      expect(f.memory.files.has(READER + required)).toBe(true);
    }
    // Reader-only scope: no share copies and the combined record is untouched.
    expect([...f.memory.files.keys()].some((path) => path.startsWith("Derived/Redacted Share Copy"))).toBe(false);
    expect(f.memory.files.has("Derived/OPTIONAL_DERIVED_VERIFICATION.json")).toBe(false);
    expect(f.memory.files.has(READER + "reader-verification.json")).toBe(true);
    expect(result.canonicalMutationAllowed).toBe(false);
    expect(result.indexMutationAllowed).toBe(false);
    expect(result.upgradesCanonicalCompleteness).toBe(false);
  });

  it("publishes the same T041 checks for generated and persisted bytes", async () => {
    const f = await fixture();
    const result = await generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() });
    const canonicalSources = IDS.map((id) => {
      const conversation = conversationFor(id, "v1");
      return {
        conversation,
        standardMarkdown: renderCanonicalMarkdown({ conversation, profile: "standard", title: id }),
        fullFidelityMarkdown: renderCanonicalMarkdown({ conversation, profile: "full-fidelity", title: id }),
      };
    });
    const persisted = result.artifacts.map(({ relativePath, bytes }) => {
      const readback = f.memory.getFile(relativePath);
      if (readback === undefined) throw new Error("Expected persisted Reader artifact");
      expect(readback).toEqual(bytes);
      return { relativePath, bytes: readback };
    });
    expect(result.verification.disposition).toBe("pass");
    expect(result.verification).toEqual(verifyOptionalDerivedOutputs({
      canonicalSources, optionalArtifacts: result.artifacts,
    }));
    expect(result.verification).toEqual(verifyOptionalDerivedOutputs({
      canonicalSources, optionalArtifacts: persisted,
    }));
    expect(JSON.parse(new TextDecoder().decode(f.memory.getFile(READER + "reader-verification.json"))))
      .toEqual(result.verification);
  });

  it("leaves no receipt when the lease is lost at a readback verification yield", async () => {
    const f = await fixture();
    const receipt = READER + "reader-verification.json";
    const index = READER + "index.html";
    await generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() });
    expect(f.memory.files.has(receipt)).toBe(true);
    await writeConversation(f.filesystem, IDS[0], "changed");
    f.writes.length = 0;

    const read = f.filesystem.readChunks.bind(f.filesystem);
    let readbackStarted = false;
    f.filesystem.readChunks = (path, settings) => {
      if (path === index && f.writes.includes(index)) readbackStarted = true;
      return read(path, settings);
    };
    const lost = new Error("synthetic lease lost at verification yield");
    f.assertHeld = () => { if (readbackStarted) throw lost; };

    await expect(generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() }))
      .rejects.toBe(lost);
    expect(readbackStarted).toBe(true);
    expect(f.writes).not.toContain(receipt);
    expect(f.memory.files.has(receipt)).toBe(false);
  });

  it("the Settings switch suppresses generation entirely and touches nothing", async () => {
    const f = await fixture();
    const off = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ offlineReader: false }),
    });
    expect(off.reader).toBeNull();
    expect(off.readerSync).toBeNull();
    expect(readerPaths(f.memory)).toEqual([]);

    // Combined generation with the reader switched off still produces the
    // share copies but no Offline Reader directory.
    const combined = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      operationId: "derived-reader-test-all",
      scope: "all",
      offlineReader: false,
    });
    expect(combined.reader).toBeNull();
    expect(readerPaths(f.memory)).toEqual([]);
    expect(
      [...f.memory.files.keys()].some((path) =>
        path.startsWith("Derived/Redacted Share Copy"),
      ),
    ).toBe(true);

    // An existing reader is neither rewritten nor deleted while off.
    await generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() });
    const before = snapshot(f.memory, READER);
    f.writes.length = 0;
    await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ offlineReader: false }),
    });
    expect(snapshot(f.memory, READER)).toEqual(before);
    expect(f.writes.filter((path) => path.startsWith(READER))).toEqual([]);
  });

  it("rewrites only changed conversations' data files", async () => {
    const f = await fixture();
    await generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() });
    const before = snapshot(f.memory, READER + "data/");
    expect(before.size).toBe(3);

    // A run that changed nothing rewrites no reader file at all.
    f.writes.length = 0;
    const idle = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ reuseUnchanged: true }),
    });
    expect(idle.readerSync?.written).toEqual([]);
    expect(idle.readerSync?.removed).toEqual([]);
    expect(f.writes.filter((path) => path.startsWith(READER + "data/"))).toEqual([]);

    // One conversation changes: exactly its data file is written.
    await writeConversation(f.filesystem, "conv-two", "v2");
    f.writes.length = 0;
    const changed = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ reuseUnchanged: true }),
    });
    const changedDataWrites = f.writes.filter((path) => path.startsWith(READER + "data/"));
    expect(changedDataWrites).toEqual([offlineReaderConversationDataPath("conv-two")]);
    expect(changed.readerSync?.written).toContain(offlineReaderConversationDataPath("conv-two"));
    expect(
      changed.readerSync?.written.filter((path) => path.startsWith(READER + "data/")),
    ).toEqual([offlineReaderConversationDataPath("conv-two")]);
    const after = snapshot(f.memory, READER + "data/");
    for (const id of ["conv-one", "conv-three"]) {
      const path = offlineReaderConversationDataPath(id);
      expect(after.get(path)).toBe(before.get(path));
    }
    const two = offlineReaderConversationDataPath("conv-two");
    expect(after.get(two)).not.toBe(before.get(two));
    expect(after.get(two)).toContain("Answer v2");
    expect(changed.verification.disposition).not.toBe("fail");
  });

  it("deletes the data file of a conversation that left the archive, and nothing else", async () => {
    const f = await fixture();
    await generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() });
    await writeText(f.filesystem, "Derived/Keep Me/unrelated.txt", "keep");
    f.hierarchy = ["conv-one", "conv-three"];
    const result = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ reuseUnchanged: true }),
    });
    expect(result.readerSync?.removed).toEqual([offlineReaderConversationDataPath("conv-two")]);
    expect(dataPaths(f.memory)).toEqual(
      ["conv-one", "conv-three"].map((id) => offlineReaderConversationDataPath(id)).sort(),
    );
    expect(f.memory.files.has("Derived/Keep Me/unrelated.txt")).toBe(true);
    expect(result.verification.disposition).not.toBe("fail");
  });

  it("never writes or removes outside the reader directory: canonical files and the index stay byte-identical", async () => {
    const f = await fixture();
    // Legacy and stray reader leftovers, plus neighbours that must survive.
    await writeText(f.filesystem, READER + "data/stale.js", "stale");
    await writeText(f.filesystem, READER + "old/nested/legacy.json", "legacy");
    await writeText(f.filesystem, "Derived/Keep Me/unrelated.txt", "keep");
    const canonicalBefore = snapshot(f.memory, "General/");
    const indexBefore = f.memory.getFile("Index/Index.sqlite");
    f.writes.length = 0;

    const result = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options(),
    });
    expect(result.verification.disposition).not.toBe("fail");
    expect(f.memory.files.has(READER + "data/stale.js")).toBe(false);
    expect(f.memory.files.has(READER + "old/nested/legacy.json")).toBe(false);
    expect([...f.memory.directories].filter((path) => path.includes("/old"))).toEqual([]);
    expect(f.memory.files.get("Derived/Keep Me/unrelated.txt")).toBeDefined();
    expect(snapshot(f.memory, "General/")).toEqual(canonicalBefore);
    expect(f.memory.getFile("Index/Index.sqlite")).toEqual(indexBefore);
    // Everything written lives under Derived/ (reader or its verification).
    expect(f.writes.length).toBeGreaterThan(0);
    for (const path of f.writes) {
      expect(path.startsWith(READER)).toBe(true);
    }
  });

  it("Regenerate rebuilds every file; automatic generation keeps intact unchanged files and repairs damaged ones", async () => {
    const f = await fixture();
    await generateAndPersistOptionalDerivedOutputs({ runtime: f.runtime, ...options() });
    const path = offlineReaderConversationDataPath("conv-one");
    const original = new TextDecoder().decode(f.memory.getFile(path));

    // A display-HTML edit that stays a valid script is not reused. T041
    // rejects it before regeneration, and automatic generation renders it again.
    const altered = original.replace(
      /"standardHtml":"/u,
      '"standardHtml":"DISPLAY-TAMPER ',
    );
    expect(altered).not.toBe(original);
    const alteredBytes = new TextEncoder().encode(altered);
    expect(alteredBytes).not.toEqual(new TextEncoder().encode(original));
    f.memory.setFile(path, alteredBytes);
    expect(readOfflineReaderInputKey(alteredBytes)).toBeNull();
    const beforeRegen = verifyOptionalDerivedOutputs({
      canonicalSources: IDS.map((id) => {
        const conversation = conversationFor(id, "v1");
        return {
          conversation,
          standardMarkdown: renderCanonicalMarkdown({
            conversation,
            profile: "standard",
            title: id,
          }),
          fullFidelityMarkdown: renderCanonicalMarkdown({
            conversation,
            profile: "full-fidelity",
            title: id,
          }),
        };
      }),
      optionalArtifacts: [...f.memory.files.entries()]
        .filter(([name]) => name.startsWith(READER))
        .map(([relativePath, bytes]) => ({ relativePath, bytes })),
    });
    expect(beforeRegen.disposition).toBe("fail");
    const identity = beforeRegen.checks.find((item) => item.id === "reader:identity");
    expect(identity?.detail).toContain("payload self-hash mismatch");
    expect(identity?.detail).not.toContain("DISPLAY-TAMPER");
    const healed = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ reuseUnchanged: true }),
    });
    expect(new TextDecoder().decode(f.memory.getFile(path))).toBe(original);
    expect(new TextDecoder().decode(f.memory.getFile(path))).not.toContain("DISPLAY-TAMPER");
    expect(healed.readerSync?.written).toContain(path);

    // Regenerate (no reuse) also rebuilds a display-HTML edit from canonical outputs.
    f.memory.setFile(path, alteredBytes);
    const regenerated = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options(),
    });
    expect(new TextDecoder().decode(f.memory.getFile(path))).toBe(original);
    expect(regenerated.readerSync?.written).toContain(path);

    // A structurally damaged file is never reused: automatic generation
    // rebuilds it instead of failing verification forever.
    f.memory.setFile(path, new TextEncoder().encode(original + "/* damaged */\n"));
    const repaired = await generateAndPersistOptionalDerivedOutputs({
      runtime: f.runtime,
      ...options({ reuseUnchanged: true }),
    });
    expect(new TextDecoder().decode(f.memory.getFile(path))).toBe(original);
    expect(repaired.readerSync?.written).toEqual([path]);
    expect(repaired.verification.disposition).not.toBe("fail");
  });

  it("a reader failure is reported as a derived-output error and leaves every archive file untouched", async () => {
    const f = await fixture();
    const before = snapshot(f.memory, "");
    f.writes.length = 0;
    await expect(
      generateAndPersistOptionalDerivedOutputs({
        runtime: f.runtime,
        operationId: "derived-reader-failure",
        scope: "reader",
        vendors: { ...readerVendors(), dompurifyJavaScript: "   " },
      }),
    ).rejects.toThrow(/DOMPurify and KaTeX local assets are required/u);
    expect(f.writes).toEqual([]);
    expect(snapshot(f.memory, "")).toEqual(before);
  });
});
