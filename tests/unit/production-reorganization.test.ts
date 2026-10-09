import { describe, expect, it } from "vitest";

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
  buildProductionImportInventory,
} from "../../src/application/production-source.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  normalizeProviderConversationRecord,
  type OfficialExportIngestionResult,
} from "../../src/ingest/official-export.js";
import {
  assessOfficialExportIngestion,
} from "../../src/ingest/source-trust.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";
import {
  buildRawNormalizedBaseline,
} from "../../src/render/raw-normalized-baseline.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

const encoder = new TextEncoder();

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

function conversationRecord(input: {
  readonly title: string;
  readonly updateTime: number;
  readonly projectId?: string;
  readonly projectName?: string;
}): Record<string, unknown> {
  return {
    id: "conversation-reorg",
    conversation_id: "conversation-reorg",
    title: input.title,
    create_time: 1_700_000_000,
    update_time: input.updateTime,
    current_node: "assistant",
    ...(input.projectId === undefined
      ? {}
      : {
          project_id: input.projectId,
          project_name:
            input.projectName ?? input.projectId,
        }),
    mapping: {
      root: {
        id: "root",
        parent: null,
        children: ["user"],
        message: null,
      },
      user: {
        id: "user",
        parent: "root",
        children: ["assistant"],
        message: {
          id: "message-user",
          author: { role: "user" },
          create_time: 1_700_000_000,
          content: {
            content_type: "text",
            parts: ["Keep this accepted evidence."],
          },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: "message-assistant",
          author: { role: "assistant" },
          create_time: 1_700_000_001,
          content: {
            content_type: "text",
            parts: ["Preserved response."],
          },
        },
      },
    },
  };
}

function candidateFor(
  record: Record<string, unknown>,
) {
  return normalizeProviderConversationRecord(
    record,
    {
      sourcePath: "conversations.json",
      sourceRef: "reorganization-fixture",
      sourceFormat: "reorganization-fixture",
      producerType: "fixture",
      producerId: "production-reorganization-test",
      catalog: [],
    },
  );
}

function productionSource(
  candidate: ReturnType<typeof candidateFor>,
): ProductionCanonicalSource {
  const result: OfficialExportIngestionResult =
    Object.freeze({
      sourceKind: "conversations-json",
      sourceRef: "reorganization-fixture",
      sourceSha256: candidate.rawSha256,
      conversationShardPaths:
        Object.freeze(["conversations.json"]),
      candidates: Object.freeze([candidate]),
      assetCatalog: Object.freeze([]),
      diagnostics: Object.freeze([]),
    });
  return Object.freeze({
    result,
    assessment:
      assessOfficialExportIngestion(result),
    discovery: Object.freeze({
      inventoryComplete: true,
      paginationComplete: true,
      detailTerminationProven: true,
      detailCompleteConversationIds:
        Object.freeze([
          String(candidate.identity.id),
        ]),
      paginationRequired: false,
      paginationProofs: Object.freeze([]),
    }),
    async readEntryBytes() {
      throw new Error(
        "fixture has no attachment entries",
      );
    },
  });
}

interface Scenario {
  readonly name: string;
  readonly oldRecord: Record<string, unknown>;
  readonly newRecord: Record<string, unknown>;
  readonly oldRoot: string;
  readonly targetRoot: string;
  readonly oldProjectId: string | null;
  readonly hierarchy: readonly Readonly<
    Record<string, unknown>
  >[];
}

function runtimeFor(input: {
  readonly memory: MemoryFileSystemAccess;
  readonly oldCandidate:
    ReturnType<typeof candidateFor>;
  readonly oldRoot: string;
  readonly oldProjectId: string | null;
  readonly hierarchy:
    readonly Readonly<Record<string, unknown>>[];
  readonly oldRawSha256: string;
  readonly oldNormalizedSha256: string;
  readonly candidateIndexBytes: Uint8Array;
  readonly currentRevision?: number;
}) {
  const filesystem =
    new FileSystemAccessArchiveAdapter(
      input.memory.root,
    );
  const currentRevision =
    input.currentRevision ?? 1;
  let changedInput:
    Readonly<Record<string, unknown>> | null =
    null;

  const runtime = {
    version: "production-runtime-1",
    filesystem,
    rootHandle: input.memory.root,
    archiveUuid: "archive-reorganization-test",
    ownerId: "owner-reorganization-test",
    pathBudget: {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 240,
      maxSegmentLength: 96,
      collisionSuffixReserve: 20,
    },
    worker: {
      client: {
        async productionConversationState() {
          return {
            conversationId:
              String(input.oldCandidate.identity.id),
            projectId: input.oldProjectId,
            displayTitle:
              input.oldCandidate.displayTitle,
            canonicalRelpath:
              input.oldRoot + "/",
            sourceScope:
              input.oldProjectId === null
                ? "general"
                : "projects",
            currentRevision,
            currentRawSha256:
              input.oldRawSha256,
            currentNormalizedSha256:
              input.oldNormalizedSha256,
            completenessState: "COMPLETE",
            status: "ACCEPTED",
            sourceFingerprint:
              input.oldCandidate.sourceFingerprint,
            sourceClass: "structured-complete",
            sourceObservedAt:
              input.oldCandidate.observedAt,
            rawRelpath:
              input.oldRoot +
              "/Raw Conversation.json",
            messageCount:
              input.oldCandidate.normalized
                .messages.length,
            exchangeCount: 1,
            assetCount: 0,
            metrics: {
              syncCheckCount: 1,
              acceptedRevisionNumber:
                currentRevision,
              incrementCount:
                Math.max(
                  0,
                  currentRevision - 1,
                ),
              repairCount: 0,
              rejectedCandidateCount: 0,
            },
          };
        },
        async productionConversationAttachments() {
          return [];
        },
        async productionAttachmentState() {
          return null;
        },
        async hierarchy() {
          return input.hierarchy;
        },
        async applyChangedProductionAcceptance(
          value: Readonly<Record<string, unknown>>,
        ) {
          changedInput = value;
          return {
            revisionNumber:
              currentRevision + 1,
            transactionState: "COMMITTED",
          };
        },
        async applyRejectedProductionCandidate(
          _value: Readonly<Record<string, unknown>>,
        ) {
          return {};
        },
        async exportDatabase() {
          return input.candidateIndexBytes.slice();
        },
      },
    },
    async currentIndexBytes() {
      return (
        input.memory.getFile(
          CANONICAL_ARCHIVE_INDEX_PATH,
        ) ?? bytes()
      );
    },
    async currentIndexSha256() {
      return sha256Bytes(
        input.memory.getFile(
          CANONICAL_ARCHIVE_INDEX_PATH,
        ) ?? bytes(),
      );
    },
    async replaceCanonicalIndex(
      value: Uint8Array,
    ) {
      input.memory.setFile(
        CANONICAL_ARCHIVE_INDEX_PATH,
        value,
      );
    },
    async persistIndexMutation<T>(
      _id: string,
      mutate: () => Promise<T>,
    ): Promise<T> {
      return mutate();
    },
    async reloadWorkerFromCanonicalIndex() {},
    createCoordinator(
      _runOrCommitId: string,
      observeAcceptedBase: () => Promise<{
        readonly baseRevision: number | null;
        readonly baseRawSha256: string | null;
        readonly baseIndexSha256: string | null;
      }>,
    ) {
      return {
        version: "test-coordinator",
        archiveUuid:
          "archive-reorganization-test",
        ownerId:
          "owner-reorganization-test",
        async runExclusive<T>(
          _expectedBase: unknown,
          action: (
            context: {
              readonly guard: {
                observeAcceptedBase(
                  _input: unknown,
                ): Promise<{
                  readonly writerCoordinationValidated: true;
                  readonly baseRevision: number | null;
                  readonly baseRawSha256: string | null;
                  readonly baseIndexSha256: string | null;
                }>;
                assertWriterLeaseHeld(): Promise<void>;
              };
              assertHeld(): Promise<void>;
              renew(): Promise<unknown>;
            },
          ) => Promise<T>,
        ): Promise<T> {
          const guard = {
            async observeAcceptedBase(
              _input: unknown,
            ) {
              return {
                writerCoordinationValidated:
                  true as const,
                ...(await observeAcceptedBase()),
              };
            },
            async assertWriterLeaseHeld() {},
          };
          return action({
            guard,
            async assertHeld() {},
            async renew() {
              return {};
            },
          });
        },
      };
    },
    close() {},
  } as unknown as ProductionArchiveRuntime;

  return {
    runtime,
    changedInput: () => changedInput,
  };
}

describe(
  "production canonical accepted reorganization",
  () => {
    const scenarios: readonly Scenario[] = [
      {
        name: "moves accepted title enrichment within General",
        oldRecord: conversationRecord({
          title: "Original Title",
          updateTime: 1_700_000_001,
        }),
        newRecord: conversationRecord({
          title: "Renamed Title",
          updateTime: 1_700_000_010,
        }),
        oldRoot: "General/Original Title",
        targetRoot: "General/Renamed Title",
        oldProjectId: null,
        hierarchy: [
          {
            node_type: "conversation",
            canonical_id: "conversation-reorg",
            canonical_relpath:
              "General/Original Title/",
          },
        ],
      },
      {
        name: "moves General into an existing Project",
        oldRecord: conversationRecord({
          title: "Move Me",
          updateTime: 1_700_000_001,
        }),
        newRecord: conversationRecord({
          title: "Move Me",
          updateTime: 1_700_000_010,
          projectId: "project-2",
          projectName: "Project Two",
        }),
        oldRoot: "General/Move Me",
        targetRoot:
          "Projects/Project Two/Conversations/Move Me",
        oldProjectId: null,
        hierarchy: [
          {
            node_type: "project",
            canonical_id: "project-2",
            canonical_relpath:
              "Projects/Project Two/",
          },
          {
            node_type: "conversation",
            canonical_id: "conversation-reorg",
            canonical_relpath: "General/Move Me/",
          },
        ],
      },
      {
        name: "moves between existing Projects",
        oldRecord: conversationRecord({
          title: "Move Me",
          updateTime: 1_700_000_001,
          projectId: "project-1",
          projectName: "Project One",
        }),
        newRecord: conversationRecord({
          title: "Move Me",
          updateTime: 1_700_000_010,
          projectId: "project-2",
          projectName: "Project Two",
        }),
        oldRoot:
          "Projects/Project One/Conversations/Move Me",
        targetRoot:
          "Projects/Project Two/Conversations/Move Me",
        oldProjectId: "project-1",
        hierarchy: [
          {
            node_type: "project",
            canonical_id: "project-1",
            canonical_relpath:
              "Projects/Project One/",
          },
          {
            node_type: "project",
            canonical_id: "project-2",
            canonical_relpath:
              "Projects/Project Two/",
          },
          {
            node_type: "conversation",
            canonical_id: "conversation-reorg",
            canonical_relpath:
              "Projects/Project One/Conversations/Move Me/",
          },
        ],
      },
    ];

    it("finalizes accepted Raw retention after production revision 4 closes", async () => {
      const oldRecord = conversationRecord({
        title: "Retention Production",
        updateTime: 1_700_000_003,
      });
      const newRecord = conversationRecord({
        title: "Retention Production",
        updateTime: 1_700_000_004,
      });
      const oldCandidate =
        candidateFor(oldRecord);
      const newCandidate =
        candidateFor(newRecord);
      const oldBaseline =
        await buildRawNormalizedBaseline({
          raw: {
            authority: "canonical-object",
            value: oldCandidate.rawSource,
          },
          normalized:
            oldCandidate.normalized,
        });
      const oldRawArtifact =
        oldBaseline.artifacts.find(
          (artifact) =>
            artifact.role === "raw",
        );
      const oldNormalizedArtifact =
        oldBaseline.artifacts.find(
          (artifact) =>
            artifact.role === "normalized",
        );
      expect(oldRawArtifact).toBeDefined();
      expect(
        oldNormalizedArtifact,
      ).toBeDefined();

      const root =
        "General/Retention Production";
      const memory =
        new MemoryFileSystemAccess();
      for (const artifact of oldBaseline.artifacts) {
        memory.setFile(
          root +
            "/" +
            artifact.relativePath,
          artifact.bytes,
        );
      }
      memory.setFile(
        root + "/_verification.json",
        encoder.encode(
          "{\"previous\":true}\n",
        ),
      );
      memory.setFile(
        root +
          "/Revisions/Revision 0001/Raw Conversation.json",
        bytes(1),
      );
      memory.setFile(
        root +
          "/Revisions/Revision 0002/Raw Conversation.json",
        bytes(2),
      );
      const oldIndexBytes =
        bytes(1, 2, 3);
      const candidateIndexBytes =
        bytes(9, 8, 7, 6);
      memory.setFile(
        CANONICAL_ARCHIVE_INDEX_PATH,
        oldIndexBytes,
      );

      const stub = runtimeFor({
        memory,
        oldCandidate,
        oldRoot: root,
        oldProjectId: null,
        hierarchy: [
          {
            node_type: "conversation",
            canonical_id:
              "conversation-reorg",
            canonical_relpath:
              root + "/",
          },
        ],
        oldRawSha256:
          oldRawArtifact!.sha256,
        oldNormalizedSha256:
          oldNormalizedArtifact!.sha256,
        candidateIndexBytes,
        currentRevision: 3,
      });
      const source =
        productionSource(newCandidate);
      const inventory =
        await buildProductionImportInventory(
          source.result,
        );
      const engine =
        createProductionCanonicalEngine({
          runtime: stub.runtime,
          source,
          now: (() => {
            let tick = 0;
            return () =>
              new Date(
                Date.UTC(
                  2026,
                  9,
                  10,
                  0,
                  0,
                  tick++,
                ),
              ).toISOString();
          })(),
          nowMs: (() => {
            let tick = 0;
            return () => tick++;
          })(),
          sleep: async () => {},
        });

      const report =
        await runIncrementalSync(
          {
            runId:
              "run-production-retention",
            inventory,
            selectedConversationIds: [
              String(
                newCandidate.identity.id,
              ),
            ],
          },
          engine,
        );

      expect(report.summary).toMatchObject({
        selected: 1,
        committed: 1,
        failed: 0,
        rejected: 0,
      });
      expect(
        memory.getFile(
          root +
            "/Revisions/Revision 0001/Raw Conversation.json",
        ),
      ).toBeUndefined();
      expect(
        memory.getFile(
          root +
            "/Revisions/Revision 0002/Raw Conversation.json",
        ),
      ).toEqual(bytes(2));
      expect(
        memory.getFile(
          root +
            "/Revisions/Revision 0003/Raw Conversation.json",
        ),
      ).toEqual(
        oldRawArtifact!.bytes,
      );
    });

    for (const scenario of scenarios) {
      it(scenario.name, async () => {
        const oldCandidate =
          candidateFor(scenario.oldRecord);
        const newCandidate =
          candidateFor(scenario.newRecord);
        const oldBaseline =
          await buildRawNormalizedBaseline({
            raw: {
              authority: "canonical-object",
              value: oldCandidate.rawSource,
            },
            normalized:
              oldCandidate.normalized,
          });
        const oldRawArtifact =
          oldBaseline.artifacts.find(
            (artifact) =>
              artifact.role === "raw",
          );
        const oldNormalizedArtifact =
          oldBaseline.artifacts.find(
            (artifact) =>
              artifact.role === "normalized",
          );
        expect(oldRawArtifact).toBeDefined();
        expect(oldNormalizedArtifact).toBeDefined();

        const memory =
          new MemoryFileSystemAccess();
        for (const artifact of oldBaseline.artifacts) {
          memory.setFile(
            scenario.oldRoot +
              "/" +
              artifact.relativePath,
            artifact.bytes,
          );
        }
        memory.setFile(
          scenario.oldRoot +
            "/_verification.json",
          encoder.encode(
            "{\"previous\":true}\n",
          ),
        );
        const oldIndexBytes = bytes(1, 2, 3);
        const candidateIndexBytes =
          bytes(9, 8, 7, 6);
        memory.setFile(
          CANONICAL_ARCHIVE_INDEX_PATH,
          oldIndexBytes,
        );

        const stub = runtimeFor({
          memory,
          oldCandidate,
          oldRoot: scenario.oldRoot,
          oldProjectId:
            scenario.oldProjectId,
          hierarchy: scenario.hierarchy,
          oldRawSha256:
            oldRawArtifact!.sha256,
          oldNormalizedSha256:
            oldNormalizedArtifact!.sha256,
          candidateIndexBytes,
        });
        const source =
          productionSource(newCandidate);
        const inventory =
          await buildProductionImportInventory(
            source.result,
          );
        const engine =
          createProductionCanonicalEngine({
            runtime: stub.runtime,
            source,
            now: (() => {
              let tick = 0;
              return () =>
                new Date(
                  Date.UTC(
                    2026,
                    9,
                    9,
                    3,
                    0,
                    tick++,
                  ),
                ).toISOString();
            })(),
            nowMs: (() => {
              let tick = 0;
              return () => tick++;
            })(),
            sleep: async () => {},
          });

        const report =
          await runIncrementalSync(
            {
              runId:
                "run-reorganization-" +
                scenario.name
                  .replace(/[^A-Za-z0-9]+/g, "-")
                  .toLowerCase(),
              inventory,
              selectedConversationIds: [
                String(
                  newCandidate.identity.id,
                ),
              ],
            },
            engine,
          );

        expect(report.summary).toMatchObject({
          selected: 1,
          committed: 1,
          failed: 0,
          rejected: 0,
        });
        expect(
          report.objectExecutions[0],
        ).toMatchObject({
          kind: "engine-result",
          result: {
            terminalDisposition: "COMMITTED",
            comparisonDisposition:
              "PROCEED_INCREMENT",
          },
        });

        const changed =
          stub.changedInput();
        expect(changed).not.toBeNull();
        expect(changed).toMatchObject({
          rawRelpath:
            scenario.targetRoot +
            "/Raw Conversation.json",
          location: {
            displayTitle:
              newCandidate.displayTitle,
            canonicalRelpath:
              scenario.targetRoot + "/",
            projectId:
              scenario.newRecord[
                "project_id"
              ] ?? null,
          },
        });

        for (const artifact of oldBaseline.artifacts) {
          expect(
            memory.getFile(
              scenario.oldRoot +
                "/" +
                artifact.relativePath,
            ),
          ).toBeUndefined();
        }
        expect(
          memory.getFile(
            scenario.oldRoot +
              "/_verification.json",
          ),
        ).toBeUndefined();

        const retainedRaw =
          memory.getFile(
            scenario.targetRoot +
              "/Revisions/Revision 0001/Raw Conversation.json",
          );
        expect(retainedRaw).toEqual(
          oldRawArtifact!.bytes,
        );

        expect(
          memory.getFile(
            scenario.targetRoot +
              "/Raw Conversation.json",
          ),
        ).toBeDefined();
        expect(
          memory.getFile(
            scenario.targetRoot +
              "/_record.json",
          ),
        ).toBeDefined();
        expect(
          memory.getFile(
            scenario.targetRoot +
              "/_verification.json",
          ),
        ).toBeDefined();
        expect(
          memory.getFile(
            CANONICAL_ARCHIVE_INDEX_PATH,
          ),
        ).toEqual(candidateIndexBytes);
      });
    }
  },
);
