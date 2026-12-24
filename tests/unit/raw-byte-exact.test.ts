import { describe, expect, it } from "vitest";

import {
  ChatGptLiveClient,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  runIncrementalSync,
} from "../../src/application/archive-workflows.js";
import {
  createProductionCanonicalEngine,
  type ProductionCanonicalSource,
} from "../../src/application/production-canonical-engine.js";
import type {
  ProductionArchiveRuntime,
} from "../../src/application/production-archive-runtime.js";
import {
  buildLiveInventoryFromPreparedSource,
  prepareProductionLiveSource,
} from "../../src/application/production-live-source.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  ingestOfficialOpenAiExport,
  isolateOfficialExportConversationBytes,
  normalizeProviderConversationRecord,
  type OfficialExportSource,
} from "../../src/ingest/official-export.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  operationalActivityNdjson,
  subscribeOperationalActivity,
} from "../../src/logging/operational-activity.js";
import {
  assertAcceptableRawConversationBytes,
  buildRawNormalizedBaseline,
  RawNormalizedBaselineError,
} from "../../src/render/raw-normalized-baseline.js";
import {
  CentralRequestScheduler,
  createLiveChatGptRemoteRequestPermission,
} from "../../src/scheduler/request-scheduler.js";
import {
  REQUEST_TIMING_POLICY_VERSION,
} from "../../src/scheduler/request-timing.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

const REJECTED_RAW_PATH =
  /\/Revisions\/Rejected Candidates\/[0-9a-f]{64}\/Raw Conversation\.json$/u;

const SECRET = "SECRET_MARKER_cbm_raw_d";

const SERVED = [
  "{",
  '  "update_time": 2,',
  '  "title": "Caf\\u00e9 notes",',
  '  "mapping": {',
  '    "m1": {"id": "m1", "parent": "root", "children": [], "message": {"id": "m1", "author": {"role": "user"}, "content": {"content_type": "text", "parts": ["caf\u00e9"]}}},',
  '    "root": {"children": ["m1"], "id": "root", "message": null, "parent": null}',
  "  },",
  '  "current_node": "m1",',
  '  "id": "conv-bytes",',
  '  "create_time": 1',
  "}",
  "",
].join("\n");

const REFORMATTED =
  JSON.stringify(JSON.parse(SERVED), null, 4) + "\n";

const APPENDED = JSON.stringify(
  (() => {
    const record = JSON.parse(SERVED) as Record<string, any>;
    record.mapping.m1.children = ["m2"];
    record.mapping.m2 = {
      id: "m2",
      parent: "m1",
      children: [],
      message: {
        id: "m2",
        author: { role: "assistant" },
        content: { content_type: "text", parts: ["appended reply"] },
      },
    };
    record.current_node = "m2";
    return record;
  })(),
  null,
  4,
) + "\n";

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function liveClient(
  bodies: ReadonlyMap<string, Uint8Array | string>,
): { client: ChatGptLiveClient; dispose: () => void } {
  const scheduler = new CentralRequestScheduler({
    timingPolicy: Object.freeze({
      version: REQUEST_TIMING_POLICY_VERSION,
      minimumStartSpacingMs: 0,
      jitterMaxMs: 0,
      phaseTimeouts: Object.freeze({
        inventoryMs: 60_000,
        conversationMs: 60_000,
        fileMs: 60_000,
      }),
      adaptiveSlowdownMaxLevel: 0,
      slowRequestFraction: 1,
    }),
    random: () => 0,
  });
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url === "/api/auth/session") {
      return new Response(
        JSON.stringify({ accessToken: "token" }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }
    const body = bodies.get(url);
    if (body === undefined) {
      throw new Error("unexpected URL " + url);
    }
    const bytes = typeof body === "string" ? utf8(body) : body;
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    return new Response(copy, {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const client = new ChatGptLiveClient({
    scheduler,
    permission: createLiveChatGptRemoteRequestPermission({
      runId: "run-raw-bytes",
      origin: "foreground-user",
    }),
    fetchImpl,
  });
  return {
    client,
    dispose: () => scheduler.dispose(),
  };
}

function runtime(options?: {
  readonly pathBudget?: ProductionArchiveRuntime["pathBudget"];
}): {
  runtime: ProductionArchiveRuntime;
  memory: MemoryFileSystemAccess;
  accepted: () => Readonly<Record<string, unknown>> | null;
  unchangedHashes: () => readonly string[];
  changedInputs: () => readonly Readonly<Record<string, unknown>>[];
  rejectedInputs: () => readonly Readonly<Record<string, unknown>>[];
  seedAccepted: (state: Readonly<Record<string, unknown>>) => void;
  sealAccepted: () => void;
} {
  const memory = new MemoryFileSystemAccess();
  memory.setFile(
    CANONICAL_ARCHIVE_INDEX_PATH,
    utf8("index-v1"),
  );
  let accepted: Readonly<Record<string, unknown>> | null =
    null;
  let pending: Readonly<Record<string, unknown>> | null =
    null;
  const unchangedHashes: string[] = [];
  const changedInputs: Readonly<Record<string, unknown>>[] = [];
  const rejectedInputs: Readonly<Record<string, unknown>>[] = [];
  const runtime = {
    version: "production-runtime-1",
    filesystem: new FileSystemAccessArchiveAdapter(memory.root),
    rootHandle: memory.root,
    archiveUuid: "archive-raw-bytes",
    ownerId: "owner-raw-bytes",
    pathBudget: options?.pathBudget ?? {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 240,
      maxSegmentLength: 96,
      collisionSuffixReserve: 20,
    },
    worker: {
      client: {
        async productionConversationState() {
          return accepted;
        },
        async productionConversationAttachments() {
          return [];
        },
        async productionAttachmentState() {
          return null;
        },
        async hierarchy() {
          return accepted === null
            ? []
            : [
                {
                  node_type: "conversation",
                  canonical_id: accepted.conversationId,
                  canonical_relpath: accepted.canonicalRelpath,
                },
              ];
        },
        async applyInitialProductionAcceptance(
          input: Readonly<Record<string, unknown>>,
        ) {
          pending = input;
          return {
            revisionNumber: 1,
            transactionState: "COMMITTED",
            assetsCreated: 0,
            relationsCreated: 0,
          };
        },
        async applyChangedProductionAcceptance(
          input: Readonly<Record<string, unknown>>,
        ) {
          changedInputs.push(input);
          pending = input;
          return {
            revisionNumber: 2,
            transactionState: "COMMITTED",
            assetsCreated: 0,
            relationsCreated: 0,
          };
        },
        async applyUnchangedProductionCheck(
          input: Readonly<Record<string, unknown>>,
        ) {
          unchangedHashes.push(String(input.candidateRawSha256));
          return {
            syncCheckCount: 1,
            acceptedRevisionNumber: 1,
            incrementCount: 1,
            repairCount: 0,
            rejectedCandidateCount: 0,
          };
        },
        async applyRejectedProductionCandidate(
          input: Readonly<Record<string, unknown>>,
        ) {
          rejectedInputs.push(input);
          return {};
        },
        async exportDatabase() {
          return utf8("index-v2");
        },
      },
    },
    async currentIndexBytes() {
      return memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array();
    },
    async currentIndexSha256() {
      return sha256Bytes(
        memory.getFile(CANONICAL_ARCHIVE_INDEX_PATH) ?? new Uint8Array(),
      );
    },
    async replaceCanonicalIndex(value: Uint8Array) {
      memory.setFile(CANONICAL_ARCHIVE_INDEX_PATH, value);
    },
    async persistIndexMutation<T>(
      _id: string,
      mutate: () => Promise<T>,
    ) {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(
      _id: string,
      observeAcceptedBase: () => Promise<Record<string, unknown>>,
    ) {
      return {
        version: "test-coordinator",
        archiveUuid: "archive-raw-bytes",
        ownerId: "owner-raw-bytes",
        async runExclusive<T>(
          _expected: unknown,
          action: (context: {
            guard: {
              observeAcceptedBase: () => Promise<Record<string, unknown>>;
              assertWriterLeaseHeld: () => Promise<void>;
            };
            assertHeld: () => Promise<void>;
          }) => Promise<T>,
        ): Promise<T> {
          const guard = {
            async observeAcceptedBase() {
              return {
                writerCoordinationValidated: true as const,
                ...(await observeAcceptedBase()),
              };
            },
            async assertWriterLeaseHeld() {},
          };
          return action({
            guard,
            async assertHeld() {},
          });
        },
        async observe() {
          return observeAcceptedBase();
        },
      };
    },
    close() {},
  } as unknown as ProductionArchiveRuntime;
  return {
    runtime,
    memory,
    accepted: () => accepted,
    unchangedHashes: () => unchangedHashes,
    changedInputs: () => changedInputs,
    rejectedInputs: () => rejectedInputs,
    seedAccepted(state) {
      accepted = state;
    },
    sealAccepted() {
      if (pending === null) {
        throw new Error("no acceptance to seal");
      }
      const root = String(pending.canonicalRelpath).replace(
        /\/+$/,
        "",
      );
      const rawBytes =
        memory.getFile(String(pending.rawRelpath)) ??
        new Uint8Array();
      const normalizedBytes =
        memory.getFile(root + "/Normalized Conversation.json") ??
        new Uint8Array();
      accepted = {
        conversationId: pending.conversationId,
        projectId: pending.projectId ?? null,
        displayTitle: pending.displayTitle,
        canonicalRelpath: pending.canonicalRelpath,
        sourceScope: pending.sourceScope,
        currentRevision: 1,
        currentRawSha256: sha256Bytes(rawBytes),
        currentNormalizedSha256: sha256Bytes(normalizedBytes),
        completenessState: pending.completenessState,
        status: "ACCEPTED",
        sourceFingerprint: pending.sourceFingerprint,
        sourceClass: pending.sourceClass,
        sourceObservedAt: pending.observedAt,
        rawRelpath: pending.rawRelpath,
        messageCount: 1,
        exchangeCount: 1,
        assetCount: 0,
        metrics: {
          syncCheckCount: 0,
          acceptedRevisionNumber: 1,
          incrementCount: 1,
          repairCount: 0,
          rejectedCandidateCount: 0,
        },
      };
    },
  };
}

async function acceptLive(
  client: ChatGptLiveClient,
  harness: ReturnType<typeof runtime>,
  conversationId: string,
  runId: string,
) {
  const source = await prepareProductionLiveSource({
    client,
    inventory: null,
    conversationIds: [conversationId],
  });
  const inventory = await buildLiveInventoryFromPreparedSource(source);
  const engine = createProductionCanonicalEngine({
    runtime: harness.runtime,
    source: source as unknown as ProductionCanonicalSource,
    now: () => "2026-12-01T00:00:00.000Z",
    nowMs: () => 0,
    sleep: async () => {},
  });
  const report = await runIncrementalSync(
    {
      runId,
      inventory,
      selectedConversationIds: [conversationId],
    },
    engine,
  );
  return { source, report };
}

describe("byte-exact live Raw Conversation.json", () => {
  it("commits a reformatted body that also appends a message through the changed path", async () => {
    const servedBytes = utf8(SERVED);
    const first = liveClient(
      new Map([["/backend-api/conversation/conv-bytes", SERVED]]),
    );
    const harness = runtime();
    try {
      await acceptLive(first.client, harness, "conv-bytes", "run-app-1");
      harness.sealAccepted();
    } finally {
      first.dispose();
    }
    const second = liveClient(
      new Map([["/backend-api/conversation/conv-bytes", APPENDED]]),
    );
    try {
      const resync = await acceptLive(
        second.client,
        harness,
        "conv-bytes",
        "run-app-2",
      );
      const execution = resync.report.objectExecutions[0];
      expect(
        execution?.kind === "engine-result"
          ? execution.result.terminalDisposition
          : execution?.kind +
              ": " +
              (execution?.kind === "engine-failure"
                ? execution.errorMessage
                : ""),
      ).toBe("COMMITTED");
      expect(harness.changedInputs()).toHaveLength(1);
      expect(harness.changedInputs()[0]?.kind).toBe("increment");
      expect(harness.unchangedHashes()).toEqual([]);
      const stored = harness.memory.getFile(
        String(harness.changedInputs()[0]?.rawRelpath),
      );
      expect(stored).toEqual(utf8(APPENDED));
      expect(stored).not.toEqual(servedBytes);
    } finally {
      second.dispose();
    }
  });

  it("stores the served body byte for byte and ignores formatting-only resync", async () => {
    const servedBytes = utf8(SERVED);
    const servedHash = sha256Bytes(servedBytes);
    expect(utf8(REFORMATTED)).not.toEqual(servedBytes);
    const first = liveClient(
      new Map([["/backend-api/conversation/conv-bytes", SERVED]]),
    );
    const harness = runtime();
    try {
      const accepted = await acceptLive(
        first.client,
        harness,
        "conv-bytes",
        "run-bytes-1",
      );
      const execution = accepted.report.objectExecutions[0];
      expect(
        execution?.kind === "engine-failure"
          ? execution.errorName + ": " + execution.errorMessage
          : execution?.result.terminalDisposition,
      ).toBe("COMMITTED");
      harness.sealAccepted();
      const state = harness.accepted();
      const rawPath = String(state?.rawRelpath);
      const stored = harness.memory.getFile(rawPath);
      expect(stored).toEqual(servedBytes);
      expect(sha256Bytes(stored!)).toBe(servedHash);
      expect(state?.currentRawSha256).toBe(servedHash);
      const record = JSON.parse(
        new TextDecoder().decode(
          harness.memory.getFile(
            rawPath.replace(
              /Raw Conversation\.json$/,
              "_record.json",
            ),
          )!,
        ),
      ) as {
        raw: {
          sha256: string;
          byteAuthority: string;
          originalByteSha256: string;
        };
      };
      expect(record.raw.byteAuthority).toBe("original-bytes");
      expect(record.raw.originalByteSha256).toBe(servedHash);
      expect(record.raw.sha256).toBe(servedHash);
    } finally {
      first.dispose();
    }

    const second = liveClient(
      new Map([
        ["/backend-api/conversation/conv-bytes", REFORMATTED],
      ]),
    );
    try {
      const resync = await acceptLive(
        second.client,
        harness,
        "conv-bytes",
        "run-bytes-2",
      );
      const execution = resync.report.objectExecutions[0];
      expect(
        execution?.kind === "engine-result"
          ? execution.result.terminalDisposition
          : execution?.kind +
              ": " +
              (execution?.kind === "engine-failure"
                ? execution.errorMessage
                : ""),
      ).toBe("UNCHANGED");
      const stored = harness.memory.getFile(
        String(harness.accepted()?.rawRelpath),
      );
      expect(stored).toEqual(servedBytes);
      expect(harness.unchangedHashes()).toEqual([servedHash]);
      expect(harness.changedInputs()).toEqual([]);
    } finally {
      second.dispose();
    }
  });

  it("preserves malformed, truncated, non-UTF-8, BOM, and wrong-identity bodies without leaking source text", async () => {
    const cases: readonly {
      readonly id: string;
      readonly body: Uint8Array;
      readonly code: string;
    }[] = [
      {
        id: "conv-malformed",
        body: utf8('{"id":"conv-malformed", "note": "' + SECRET),
        code: "INVALID_JSON",
      },
      {
        id: "conv-truncated",
        body: utf8('{"id":"conv-truncated","mapping":'),
        code: "INVALID_JSON",
      },
      {
        id: "conv-binary",
        body: Uint8Array.from([
          ...utf8('{"id":"conv-binary",' + SECRET),
          0xff,
        ]),
        code: "INVALID_JSON",
      },
      {
        id: "conv-bom",
        body: Uint8Array.from([
          0xef,
          0xbb,
          0xbf,
          ...utf8(SERVED.replaceAll("conv-bytes", "conv-bom")),
        ]),
        code: "INVALID_JSON",
      },
      {
        id: "conv-wrong",
        body: utf8(SERVED),
        code: "IDENTITY_MISMATCH",
      },
    ];
    const events: string[] = [];
    const unsubscribe = subscribeOperationalActivity((event) => {
      events.push(JSON.stringify(event));
    });
    const harness = runtime();
    try {
      for (const item of cases) {
        const client = liveClient(
          new Map([
            ["/backend-api/conversation/" + item.id, item.body],
          ]),
        );
        try {
          const source = await prepareProductionLiveSource({
            client: client.client,
            inventory: null,
            conversationIds: [item.id],
          });
          const engine = createProductionCanonicalEngine({
            runtime: harness.runtime,
            source: source as unknown as ProductionCanonicalSource,
            now: () => "2026-12-01T00:00:00.000Z",
            nowMs: () => 0,
            sleep: async () => {},
          });
          const result = await engine.processConversation({
            runId: "run-" + item.id,
            mode: "incremental-sync",
            ordinal: 0,
            selection: {
              conversationId: item.id,
              displayTitles: [item.id],
              scopes: ["general"],
              projectIds: [],
              selectionOrigin: "inventory",
              archiveRelpath: null,
            },
            pipeline: [],
            rules: {},
          } as never);
          expect(result.terminalDisposition).toBe("REJECTED");
          const surfaced = [
            ...source.result.diagnostics.map(
              (diagnostic) =>
                diagnostic.code +
                " " +
                diagnostic.detail +
                " " +
                String(diagnostic.errorCode),
            ),
            ...events,
            JSON.stringify(result),
          ].join("\n");
          expect(surfaced).not.toContain(SECRET);
          expect(surfaced).toContain(item.code);
          const rejected = [
            ...harness.memory.files.keys(),
          ].find(
            (path) =>
              path.includes(item.id) &&
              REJECTED_RAW_PATH.test(path),
          );
          expect(rejected).toBeDefined();
          expect(harness.memory.getFile(rejected!)).toEqual(item.body);
          const manifestPath = rejected!.replace(
            "Raw Conversation.json",
            "candidate-manifest.json",
          );
          const manifest = new TextDecoder().decode(
            harness.memory.getFile(manifestPath)!,
          );
          expect(manifest).not.toContain(SECRET);
          expect(manifest).toContain(item.code);
          expect(manifest).toContain(sha256Bytes(item.body));
          expect(sha256Bytes(harness.memory.getFile(rejected!)!)).toBe(
            sha256Bytes(item.body),
          );
          for (const [path, bytes] of harness.memory.files) {
            if (REJECTED_RAW_PATH.test(path)) {
              continue;
            }
            expect(
              new TextDecoder("utf-8").decode(bytes as Uint8Array),
              path,
            ).not.toContain(SECRET);
          }
          expect(
            harness.memory.getFile(
              rejected!.replace(
                /\/Revisions\/Rejected Candidates\/[0-9a-f]{64}\/Raw Conversation\.json$/u,
                "/Raw Conversation.json",
              ),
            ),
          ).toBeUndefined();
        } finally {
          client.dispose();
        }
      }
    } finally {
      unsubscribe();
    }
  });
});

describe("rejected candidate retention", () => {
  it("keeps every rejected body for one conversation under its own hash directory", async () => {
    const id = "conv-twice";
    const bodies = [
      utf8('{"id":"conv-twice", "note": "first ' + SECRET),
      utf8('{"id":"conv-twice", "mapping": {"x": '),
    ];
    const harness = runtime();
    const results: string[] = [];
    for (const [index, body] of bodies.entries()) {
      const client = liveClient(
        new Map([["/backend-api/conversation/" + id, body]]),
      );
      try {
        const source = await prepareProductionLiveSource({
          client: client.client,
          inventory: null,
          conversationIds: [id],
        });
        const engine = createProductionCanonicalEngine({
          runtime: harness.runtime,
          source: source as unknown as ProductionCanonicalSource,
          now: () => "2026-12-01T00:00:0" + index + ".000Z",
          nowMs: () => 0,
          sleep: async () => {},
        });
        const result = await engine.processConversation({
          runId: "run-twice-" + index,
          mode: "incremental-sync",
          ordinal: 0,
          selection: {
            conversationId: id,
            displayTitles: [id],
            scopes: ["general"],
            projectIds: [],
            selectionOrigin: "inventory",
            archiveRelpath: null,
          },
          pipeline: [],
          rules: {},
        } as never);
        expect(result.terminalDisposition).toBe("REJECTED");
        results.push(JSON.stringify(result));
      } finally {
        client.dispose();
      }
      // After each rejection, every earlier body must still be intact.
      for (const earlier of bodies.slice(0, index + 1)) {
        const sha = sha256Bytes(earlier);
        const rawPath = [...harness.memory.files.keys()].find(
          (path) =>
            path.includes(id) &&
            path.endsWith(
              "/Revisions/Rejected Candidates/" +
                sha +
                "/Raw Conversation.json",
            ),
        );
        expect(rawPath, "raw for " + sha).toBeDefined();
        expect(rawPath!.length).toBeLessThanOrEqual(220);
        expect(harness.memory.getFile(rawPath!)).toEqual(earlier);
        expect(sha256Bytes(harness.memory.getFile(rawPath!)!)).toBe(sha);
        const manifest = new TextDecoder().decode(
          harness.memory.getFile(
            rawPath!.replace(
              "Raw Conversation.json",
              "candidate-manifest.json",
            ),
          )!,
        );
        expect(manifest).toContain(sha);
        expect(manifest).toContain("INVALID_JSON");
        expect(manifest).not.toContain(SECRET);
      }
    }
    expect(sha256Bytes(bodies[0]!)).not.toBe(sha256Bytes(bodies[1]!));
    const rejectedRaws = [...harness.memory.files.keys()].filter(
      (path) => path.includes(id) && REJECTED_RAW_PATH.test(path),
    );
    expect(rejectedRaws).toHaveLength(2);
    expect(results.join(", ")).not.toContain(SECRET);
  });

  it("fails closed for a legacy 146-character folder plus a 117-character rejected raw suffix", async () => {
    const legacyRoot =
      "Projects/" +
      "P".repeat(76) +
      "/Conversations/" +
      "C".repeat(46);
    expect(legacyRoot).toHaveLength(146);
    const rejectedRawSuffix =
      "Revisions/Rejected Candidates/" +
      "0".repeat(64) +
      "/Raw Conversation.json";
    const rejectedManifestSuffix =
      "Revisions/Rejected Candidates/" +
      "0".repeat(64) +
      "/candidate-manifest.json";
    expect(rejectedRawSuffix).toHaveLength(116);
    expect(rejectedManifestSuffix).toHaveLength(118);
    const id = "conv-legacy";
    const body = utf8('{"id":"conv-legacy", "note": "' + SECRET);
    const harness = runtime({
      pathBudget: {
        archiveRootAbsoluteLength: 0,
        maxAbsolutePathLength: 220,
        maxSegmentLength: 96,
        collisionSuffixReserve: 20,
      },
    });
    harness.seedAccepted({
      conversationId: id,
      projectId: "project-legacy",
      displayTitle: "C".repeat(46),
      canonicalRelpath: legacyRoot,
      sourceScope: "projects",
      currentRevision: 1,
      currentRawSha256: "a".repeat(64),
      currentNormalizedSha256: "b".repeat(64),
      completenessState: "COMPLETE",
      status: "ACCEPTED",
      sourceFingerprint: "c".repeat(64),
      sourceClass: "structured-complete",
      sourceObservedAt: "2026-12-01T00:00:00.000Z",
      rawRelpath: legacyRoot + "/Raw Conversation.json",
      messageCount: 1,
      exchangeCount: 1,
      assetCount: 0,
      metrics: {
        syncCheckCount: 0,
        acceptedRevisionNumber: 1,
        incrementCount: 0,
        repairCount: 0,
        rejectedCandidateCount: 0,
      },
    });
    const written: string[] = [];
    const filesystem = harness.runtime.filesystem as unknown as {
      writeBytes: (relativePath: string, bytes: Uint8Array) => Promise<void>;
    };
    const writeBytes = filesystem.writeBytes.bind(harness.runtime.filesystem);
    filesystem.writeBytes = async (relativePath, bytes) => {
      written.push(relativePath);
      return writeBytes(relativePath, bytes);
    };
    const events: string[] = [];
    const unsubscribe = subscribeOperationalActivity((event) => {
      events.push(JSON.stringify(event));
    });
    const client = liveClient(
      new Map([["/backend-api/conversation/" + id, body]]),
    );
    try {
      const source = await prepareProductionLiveSource({
        client: client.client,
        inventory: null,
        conversationIds: [id],
      });
      const engine = createProductionCanonicalEngine({
        runtime: harness.runtime,
        source: source as unknown as ProductionCanonicalSource,
        now: () => "2026-12-01T00:00:00.000Z",
        nowMs: () => 0,
        sleep: async () => {},
      });
      const result = await engine.processConversation({
        runId: "run-legacy-path",
        mode: "incremental-sync",
        ordinal: 0,
        selection: {
          conversationId: id,
          displayTitles: [id],
          scopes: ["projects"],
          projectIds: ["project-legacy"],
          selectionOrigin: "inventory",
          archiveRelpath: null,
        },
        pipeline: [],
        rules: {},
      } as never);
      expect(result.terminalDisposition).toBe("REJECTED");
      expect(written.filter((path) => path.length > 220)).toEqual([]);
      expect(
        [...harness.memory.files.keys()].some((path) =>
          REJECTED_RAW_PATH.test(path),
        ),
      ).toBe(false);
      expect(harness.accepted()?.canonicalRelpath).toBe(legacyRoot);
      expect(harness.rejectedInputs()).toHaveLength(1);
      expect(harness.rejectedInputs()[0]).toMatchObject({
        conversationId: id,
        candidateRawSha256: sha256Bytes(body),
      });
      const surfaced = events.join("\n");
      expect(surfaced).toContain("PATH_BUDGET_EXHAUSTED");
      expect(surfaced).toContain(id);
      expect(surfaced).toContain('"rawRelativeLength":263');
      expect(surfaced).toContain('"manifestRelativeLength":265');
      expect(surfaced).not.toContain(SECRET);
      expect(surfaced).not.toMatch(/[A-Za-z]:\\/);
    } finally {
      unsubscribe();
      client.dispose();
    }
  });
});

describe("official export raw byte labels", () => {
  it("uses original-bytes only when the conversation text is isolated losslessly", async () => {
    const conversation = JSON.parse(SERVED) as Record<string, unknown>;
    const shard =
      "[\n  " +
      SERVED.trim() +
      ",\n  " +
      JSON.stringify({ ...conversation, id: "other" }) +
      "\n]\n";
    const shardBytes = utf8(shard);
    const isolated = isolateOfficialExportConversationBytes(
      shardBytes,
      conversation,
    );
    expect(isolated).not.toBeNull();
    expect(new TextDecoder().decode(isolated!)).toBe(SERVED.trim());
    expect(
      isolateOfficialExportConversationBytes(shardBytes, {
        ...conversation,
        title: "rewritten",
      }),
    ).toBeNull();

    const source: OfficialExportSource = {
      kind: "conversations-json",
      sourceRef: "fixture-export",
      async listEntries() {
        return [
          {
            path: "conversations.json",
            uncompressedSize: shardBytes.byteLength,
            compressedSize: null,
          },
        ];
      },
      async readEntryBytes() {
        return shardBytes;
      },
      async sourceSha256() {
        return sha256Bytes(shardBytes);
      },
      async close() {},
    };
    const ingested = await ingestOfficialOpenAiExport(source);
    const exact = ingested.candidates.find(
      (candidate) => candidate.identity.id === "conv-bytes",
    );
    expect(exact?.originalRawBytes).toEqual(isolated);
    const normalized = normalizeProviderConversationRecord(conversation, {
      sourcePath: "conversations.json",
      sourceRef: "fixture-export",
      sourceFormat: "openai-official-export",
      producerType: "official-openai-export",
      producerId: "test",
    });
    expect(normalized.originalRawBytes).toBeUndefined();
    const originalBaseline = await buildRawNormalizedBaseline({
      raw: {
        authority: "original-bytes",
        bytes: exact!.originalRawBytes!,
      },
      normalized: exact!.normalized,
    });
    const canonicalBaseline = await buildRawNormalizedBaseline({
      raw: {
        authority: "canonical-object",
        value: normalized.rawSource,
      },
      normalized: normalized.normalized,
    });
    expect(originalBaseline.byteAuthority).toBe("original-bytes");
    expect(originalBaseline.originalByteSha256).toBe(
      sha256Bytes(isolated!),
    );
    expect(canonicalBaseline.byteAuthority).toBe("canonical-object");
    expect(canonicalBaseline.originalByteSha256).toBeNull();
  });
});

describe("content-free raw rejection reasons", () => {
  it("does not copy parser or decoder text into the rejection error", () => {
    const secretBody = utf8('{"broken": "' + SECRET);
    expect(() =>
      assertAcceptableRawConversationBytes(secretBody, "conv-secret"),
    ).toThrow(RawNormalizedBaselineError);
    try {
      assertAcceptableRawConversationBytes(secretBody, "conv-secret");
    } catch (error) {
      expect(error).toBeInstanceOf(RawNormalizedBaselineError);
      expect((error as Error).message).toBe(
        "raw conversation JSON did not parse",
      );
      expect((error as Error).message).not.toContain(SECRET);
    }
    const invalidUtf8 = Uint8Array.from([
      ...utf8("{"),
      0xff,
      ...utf8(SECRET),
    ]);
    try {
      assertAcceptableRawConversationBytes(invalidUtf8);
    } catch (error) {
      expect((error as Error).message).toBe(
        "raw conversation bytes are not valid UTF-8",
      );
      expect((error as Error).message).not.toContain(SECRET);
    }
  });
});
