import { generateAndPersistOptionalDerivedOutputs, OFFLINE_READER_VERIFICATION_PATH } from "../../src/application/optional-derived-production.js";
import type { ProductionArchiveRuntime } from "../../src/application/production-archive-runtime.js";
import { normalizeProviderExposedConversation, serializeNormalizedConversation } from "../../src/domain/normalized-content.js";
import { FileSystemAccessArchiveAdapter, type ArchiveDirectoryHandleLike } from "../../src/filesystem/file-system-access.js";
import { renderCanonicalMarkdown } from "../../src/render/canonical-markdown.js";
import { NORMALIZED_CONVERSATION_FILENAME } from "../../src/render/raw-normalized-baseline.js";
import { OFFLINE_READER_DIRECTORY } from "../../src/render/offline-reader.js";

const count = 2_000;
const ids = Array.from({ length: count }, (_, index) => "synthetic-" + String(index).padStart(4, "0"));
const target = ids.at(-1)!;
const searchToken = "quincesundialqualificationsentinel";
const encoder = new TextEncoder();
const root = await navigator.storage.getDirectory();
const rootHandle = root as unknown as ArchiveDirectoryHandleLike;
const filesystem = new FileSystemAccessArchiveAdapter(rootHandle);
const pathFor = (id: string) => "General/" + id;

function summarize(sizes: number[]) {
  sizes.sort((a, b) => a - b);
  return {
    count: sizes.length,
    min: sizes[0],
    p50: sizes[Math.ceil(sizes.length * 0.5) - 1],
    p95: sizes[Math.ceil(sizes.length * 0.95) - 1],
    max: sizes.at(-1),
    bytes: sizes.reduce((sum, size) => sum + size, 0),
  };
}

async function seed() {
  const standard: number[] = [];
  const full: number[] = [];
  let normalizedBytes = 0;
  for (const [index, id] of ids.entries()) {
    const path = pathFor(id);
    const size = 20_250 + (index % 40) * 1_000;
    const paragraph = "Synthetic reading material for the archive qualification. A sample paragraph exercises local Markdown rendering and embedded text search.\n\n";
    const body = paragraph.repeat(Math.ceil(size / paragraph.length)).slice(0, size);
    const conversation = normalizeProviderExposedConversation({
      conversationId: id,
      messages: [
        { messageId: id + "-u", sourceRole: "user", content: [{ type: "text", text: "Summarize the synthetic reading material." }] },
        { messageId: id + "-a", sourceRole: "assistant", content: [{ type: "text", text: body + (id === target ? "\n\n" + searchToken : "") }] },
      ],
    });
    const copies = [
      encoder.encode(renderCanonicalMarkdown({ conversation, title: id, profile: "standard" })),
      encoder.encode(renderCanonicalMarkdown({ conversation, title: id, profile: "full-fidelity" })),
    ] as const;
    const normalized = encoder.encode(serializeNormalizedConversation(conversation) + "\n");
    await filesystem.ensureDirectory(path);
    await filesystem.writeChunks(path + "/" + NORMALIZED_CONVERSATION_FILENAME, [normalized]);
    await filesystem.writeChunks(path + "/Conversation.md", [copies[0]]);
    await filesystem.writeChunks(path + "/Conversation - Full Fidelity.md", [copies[1]]);
    standard.push(copies[0].length);
    full.push(copies[1].length);
    normalizedBytes += normalized.length;
  }
  const standardCopy = summarize(standard);
  const fullFidelityCopy = summarize(full);
  return {
    conversations: new Set(ids).size,
    standardCopy,
    fullFidelityCopy,
    normalizedBytes,
    totalInputBytes: standardCopy.bytes + fullFidelityCopy.bytes + normalizedBytes,
  };
}

// Only the SQLite discovery and exclusive lease are fixtures. The product
// reads accepted inputs from, writes to, and verifies them against Chrome OPFS.
const runtime = {
  rootHandle,
  filesystem,
  async currentIndexSha256() { return "ab".repeat(32); },
  worker: {
    client: {
      async hierarchy() { return ids.map((id) => ({ node_type: "conversation", canonical_id: id })); },
      async productionConversationState(id: string) {
        return {
          conversationId: id,
          projectId: null,
          displayTitle: id,
          canonicalRelpath: pathFor(id),
          currentRevision: 1,
        };
      },
      async productionConversationAttachments() { return []; },
    },
  },
  createCoordinator() {
    return {
      async runExclusive(_base: unknown, action: (context: { assertHeld(): Promise<void> }) => Promise<void>) {
        await action({ async assertHeld() { return; } });
      },
    };
  },
} as unknown as ProductionArchiveRuntime;

async function measure() {
  const tasks: PerformanceEntry[] = [];
  const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()));
  observer.observe({ type: "longtask" });
  const readUsedJsHeapBytes = (): number => {
    const currentMemory = (
      performance as Performance & {
        memory: { usedJSHeapSize: number };
      }
    ).memory;
    return currentMemory.usedJSHeapSize;
  };
  let peakSampledJsHeapBytes = readUsedJsHeapBytes();
  const sampleHeap = () => {
    peakSampledJsHeapBytes = Math.max(peakSampledJsHeapBytes, readUsedJsHeapBytes());
  };
  const probe = window.setInterval(sampleHeap, 10);
  const writes = new Map<string, number>();
  const write = filesystem.writeChunks.bind(filesystem);
  let firstWriteMs: number | null = null;
  let lastReaderAssetWriteMs: number | null = null;
  let verificationWriteMs: number | null = null;
  let publishedConversations = 0;
  let verification = "unavailable";
  let failure: string | null = null;
  const started = performance.now();
  performance.mark("cbm-scale-generation-start");
  filesystem.writeChunks = async (path, chunks, options) => {
    firstWriteMs ??= performance.now() - started;
    if (path === OFFLINE_READER_VERIFICATION_PATH) verificationWriteMs = performance.now() - started;
    sampleHeap();
    let bytes = 0;
    async function* countedChunks() {
      for await (const chunk of chunks) {
        bytes += chunk.byteLength;
        yield chunk;
      }
    }
    await write(path, countedChunks(), options);
    if (path !== OFFLINE_READER_VERIFICATION_PATH) lastReaderAssetWriteMs = performance.now() - started;
    writes.set(path, bytes);
    sampleHeap();
  };
  try {
    const result = await generateAndPersistOptionalDerivedOutputs({
      runtime, operationId: "reader-scale", scope: "reader", reuseUnchanged: true,
    });
    publishedConversations = result.canonicalConversationCount;
    verification = result.verification.disposition;
    sampleHeap();
  } catch (error) {
    failure = error instanceof Error ? error.constructor.name : "UnknownError";
  } finally {
    filesystem.writeChunks = write;
    window.clearInterval(probe);
  }
  const elapsedMs = performance.now() - started;
  performance.mark("cbm-scale-generation-end");
  // Delivery of the final long-task record happens after that task has ended.
  await new Promise((resolve) => window.setTimeout(resolve, 100));
  tasks.push(...observer.takeRecords());
  observer.disconnect();
  const observed = tasks.filter((task) => task.startTime < started + elapsedMs && task.startTime + task.duration >= started);
  return {
    elapsedMs,
    firstWriteMs,
    lastReaderAssetWriteMs,
    verificationWriteMs,
    longestTaskMs: Math.max(0, ...observed.map((task) => task.duration)),
    longTaskCount: observed.length,
    longestTasks: observed.sort((a, b) => b.duration - a.duration).slice(0, 8).map((task) => ({
      startMs: task.startTime - started, durationMs: task.duration,
    })),
    peakSampledJsHeapBytes,
    bytesWritten: [...writes.values()].reduce((sum, size) => sum + size, 0),
    filesWritten: writes.size,
    dataFiles: [...writes.keys()].filter((path) => path.startsWith(OFFLINE_READER_DIRECTORY + "/data/")).length,
    indexBytes: writes.get(OFFLINE_READER_DIRECTORY + "/index.html") ?? 0,
    cacheBytes: writes.get(OFFLINE_READER_DIRECTORY + "/reader-cache/search-index.json") ?? 0,
    publishedConversations, verification, failure,
  };
}

async function exportReader() {
  const derived = await root.getDirectoryHandle("Derived");
  const reader = await derived.getDirectoryHandle("Offline Reader");
  async function copy(directory: FileSystemDirectoryHandle, prefix: string) {
    for await (const [name, handle] of (directory as FileSystemDirectoryHandle & {
      entries(): AsyncIterable<[string, FileSystemFileHandle | FileSystemDirectoryHandle]>;
    }).entries()) {
      const path = prefix + "/" + name;
      if (handle.kind === "directory") {
        await copy(handle, path);
      } else {
        const response = await fetch("/archive/" + path.split("/").map(encodeURIComponent).join("/"), {
          method: "PUT", body: await handle.getFile(),
        });
        if (!response.ok) throw new Error("EXPORT_FAILED");
      }
    }
  }
  await copy(reader, OFFLINE_READER_DIRECTORY);
}

Object.assign(globalThis, { readerScale: { seed, measure, exportReader, target, searchToken } });
