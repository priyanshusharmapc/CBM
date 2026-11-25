import { describe, expect, it } from "vitest";

import type {
  ChatGptLiveClient,
  ChatGptLiveInventory,
} from "../../src/acquisition/chatgpt-live-client.js";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import {
  storeAcceptedAttachment,
} from "../../src/archive/attachment-store.js";
import {
  buildLiveInventoryFromPreparedSource,
  buildProductionLiveInventory,
  createProgressiveProductionLiveSource,
  prepareProductionLiveSource,
} from "../../src/application/production-live-source.js";
import {
  attachmentLogicalIdentity,
} from "../../src/domain/attachment-identity.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  execute,
  initializeArchiveIndex,
} from "../../src/index/archive-index.js";
import {
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../../src/index/sqlite-runtime.js";
import {
  normalizeProviderConversationRecord,
} from "../../src/ingest/official-export.js";
import {
  sha256Bytes,
} from "../../src/shared/sha256.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";
import type {
  PreparedImportSource,
} from "../../src/ui/selection-import.js";
import {
  normalizeProviderExposedConversation,
} from "../../src/domain/normalized-content.js";
import {
  createCanonicalIngestionCandidate,
} from "../../src/ingest/canonical-candidate.js";
import {
  RETRY_POLICY_VERSION,
} from "../../src/scheduler/retry-policy.js";

function liveCandidate(
  id: string,
  options: {
    readonly projectId?: string | null;
    readonly sharedProviderFileId?: string | null;
    readonly sandboxArtifact?: {
      readonly providerId: string;
      readonly sandboxPath: string;
      readonly messageId: string;
    };
  } = {},
) {
  const normalized =
    normalizeProviderExposedConversation({
      conversationId: id,
      messages: [
        {
          messageId: id + "-user",
          sourceRole: "user",
          content: [
            {
              type: "text",
              text: "hello",
            },
          ],
        },
        {
          messageId: id + "-assistant",
          sourceRole: "assistant",
          content: [
            {
              type: "text",
              text: "world",
            },
          ],
        },
      ],
    });
  return createCanonicalIngestionCandidate({
    conversationId: id,
    displayTitle: "Live " + id,
    rawSource: {
      id,
      conversation_id: id,
      title: "Live " + id,
      mapping:
        options.sandboxArtifact === undefined
          ? {}
          : {
              "sandbox-node": {
                id: "sandbox-node",
                parent: null,
                children: [],
                message: {
                  id:
                    options.sandboxArtifact
                      .messageId,
                  author: {
                    role: "assistant",
                  },
                  content: {
                    content_type:
                      "multimodal_text",
                    parts: [
                      {
                        content_type:
                          "computer_file",
                        asset_pointer:
                          options.sandboxArtifact
                            .sandboxPath,
                        name:
                          options.sandboxArtifact
                            .providerId,
                      },
                    ],
                  },
                },
              },
            },
      current_node: "terminal",
      ...(options.projectId == null
        ? {}
        : { project_id: options.projectId }),
    },
    normalized,
    producerType: "chatgpt-live-web",
    producerId: "live-regression",
    sourceRef: "chatgpt-web://" + id,
    assetReferences: [
      ...(options.sharedProviderFileId == null
        ? []
        : [
            {
              sourcePointer:
                "asset://" +
                options.sharedProviderFileId,
              providerId:
                options.sharedProviderFileId,
              sourceEntryPath:
                options.sharedProviderFileId,
              displayName: "shared.bin",
              mimeType:
                "application/octet-stream",
            },
          ]),
      ...(options.sandboxArtifact === undefined
        ? []
        : [
            {
              sourcePointer:
                options.sandboxArtifact
                  .sandboxPath,
              providerId:
                options.sandboxArtifact
                  .providerId,
              sourceEntryPath:
                options.sandboxArtifact
                  .providerId,
              displayName:
                options.sandboxArtifact
                  .providerId,
              mimeType:
                "application/octet-stream",
            },
          ]),
    ],
  });
}

function liveSummary(
  id: string,
  projectId: string | null,
) {
  return Object.freeze({
    id,
    title: "Live " + id,
    updateTime: null,
    createTime: null,
    isArchived: false,
    isStarred: false,
    projectId,
    raw: {},
  });
}

function multiProjectInventory(): ChatGptLiveInventory {
  const conversationId =
    "conversation-multi-project";
  return Object.freeze({
    general: Object.freeze([]),
    archived: Object.freeze([]),
    starred: Object.freeze([]),
    projects: Object.freeze([
      Object.freeze({
        id: "project-a",
        name: "Project A",
        raw: {},
      }),
      Object.freeze({
        id: "project-b",
        name: "Project B",
        raw: {},
      }),
    ]),
    projectConversations: new Map([
      [
        "project-a",
        Object.freeze([
          liveSummary(
            conversationId,
            "project-a",
          ),
        ]),
      ],
      [
        "project-b",
        Object.freeze([
          liveSummary(
            conversationId,
            "project-b",
          ),
        ]),
      ],
    ]),
    paginationProofs: Object.freeze([]),
  });
}

function boundedPreparedSource(
  id: string,
): PreparedImportSource {
  const candidate =
    liveCandidate(id);
  return {
    result: {
      sourceKind:
        "conversations-json",
      sourceRef:
        "chatgpt-web:signed-in-session",
      sourceSha256:
        candidate.rawSha256,
      conversationShardPaths:
        Object.freeze([
          "live-provider",
        ]),
      candidates:
        Object.freeze([
          candidate,
        ]),
      assetCatalog:
        Object.freeze([]),
      diagnostics:
        Object.freeze([]),
    },
    assessment: {
      trustClass:
        "structured-complete",
      completenessState:
        "COMPLETE",
    },
    async close() {},
  } as unknown as PreparedImportSource;
}

function deferredPreparedSource(
  id: string,
): PreparedImportSource {
  return {
    result: {
      sourceKind:
        "conversations-json",
      sourceRef:
        "chatgpt-web:signed-in-session",
      sourceSha256: "deferred-" + id,
      conversationShardPaths:
        Object.freeze(["live-provider"]),
      candidates: Object.freeze([]),
      assetCatalog: Object.freeze([]),
      diagnostics: Object.freeze([
        {
          code:
            "LIVE_CONVERSATION_DEFERRED",
          severity: "warning",
          detail:
            "synthetic deferred conversation",
          sourcePath: id,
          retryState:
            "deferred-after-bounded-retries",
          retryEligible: true,
        },
      ]),
    },
    assessment: {
      trustClass: "structured-partial",
      completenessState: "PARTIAL",
    },
    async close() {},
  } as unknown as PreparedImportSource;
}

describe("progressive production live-source working set", () => {
  for (const size of [
    1_000,
    5_000,
    10_000,
  ] as const) {
    it(
      "keeps at most one retained canonical candidate across " +
        String(size) +
        " selected conversations",
      async () => {
        const ids =
          Array.from(
            { length: size },
            (_, index) =>
              "conversation-" +
              String(index)
                .padStart(
                  5,
                  "0",
                ),
          );
        const controller =
          createProgressiveProductionLiveSource({
            client:
              {} as ChatGptLiveClient,
            inventory:
              Object.freeze({
                general:
                  Object.freeze([]),
                archived:
                  Object.freeze([]),
                starred:
                  Object.freeze([]),
                projects:
                  Object.freeze([]),
                projectConversations:
                  new Map(),
                paginationProofs:
                  Object.freeze([]),
              }),
            conversationIds:
              ids,
            prepareConversationSource:
              async (
                conversationId,
              ) =>
                boundedPreparedSource(
                  conversationId,
                ),
          });

        for (const id of ids) {
          const lease =
            await controller
              .acquireConversation(
                id,
              );
          expect(
            controller
              .snapshot()
              .retainedCandidateCount,
          ).toBeLessThanOrEqual(
            1,
          );
          await lease.release();
        }

        expect(
          controller.snapshot(),
        ).toEqual({
          totalConversationCount:
            size,
          startedConversationCount:
            size,
          settledConversationCount:
            size,
          failedAcquisitionCount:
            0,
          activeLeaseCount: 0,
          retainedCandidateCount:
            0,
          peakRetainedCandidateCount:
            1,
        });
        expect(
          controller
            .completionAssessment(),
        ).toEqual({
          trustClass:
            "structured-complete",
          completenessState:
            "COMPLETE",
        });
      },
    );
  }

  it("fails closed instead of admitting a second active conversation", async () => {
    const controller =
      createProgressiveProductionLiveSource({
        client:
          {} as ChatGptLiveClient,
        inventory:
          Object.freeze({
            general:
              Object.freeze([]),
            archived:
              Object.freeze([]),
            starred:
              Object.freeze([]),
            projects:
              Object.freeze([]),
            projectConversations:
              new Map(),
            paginationProofs:
              Object.freeze([]),
          }),
        conversationIds:
          Object.freeze([
            "conversation-a",
            "conversation-b",
          ]),
        prepareConversationSource:
          async (
            conversationId,
          ) =>
            boundedPreparedSource(
              conversationId,
            ),
      });

    const first =
      await controller
        .acquireConversation(
          "conversation-a",
        );
    await expect(
      controller
        .acquireConversation(
          "conversation-b",
        ),
    ).rejects.toThrow(
      /working-set limit is one/,
    );
    await first.release();
  });

  it("reacquires deferred conversations one-per-round and restores COMPLETE after late success", async () => {
    const calls: string[] = [];
    const firstAttempt = new Set<string>();
    const controller =
      createProgressiveProductionLiveSource({
        client:
          {} as ChatGptLiveClient,
        inventory:
          Object.freeze({
            general: Object.freeze([]),
            archived: Object.freeze([]),
            starred: Object.freeze([]),
            projects: Object.freeze([]),
            projectConversations: new Map(),
            paginationProofs: Object.freeze([]),
          }),
        conversationIds: Object.freeze([
          "conversation-a",
          "conversation-b",
        ]),
        retryPolicy: Object.freeze({
          version: RETRY_POLICY_VERSION,
          immediateRetryCount: 0,
          lateRetryRounds: 2,
          default429CooldownMs: 1,
          lateRetryDelayMs: 1,
        }),
        prepareConversationSource: async (
          conversationId,
        ) => {
          calls.push(conversationId);
          if (!firstAttempt.has(conversationId)) {
            firstAttempt.add(conversationId);
            return deferredPreparedSource(
              conversationId,
            );
          }
          return boundedPreparedSource(
            conversationId,
          );
        },
      });

    for (const conversationId of [
      "conversation-a",
      "conversation-b",
    ]) {
      const lease =
        await controller.acquireConversation(
          conversationId,
        );
      await lease.release();
    }

    await controller.deferredRetryController
      .beforeRound(1);
    for (const conversationId of [
      "conversation-a",
      "conversation-b",
    ]) {
      const lease =
        await controller.acquireConversation(
          conversationId,
        );
      await lease.release();
    }

    expect(calls).toEqual([
      "conversation-a",
      "conversation-b",
      "conversation-a",
      "conversation-b",
    ]);
    expect(
      controller.completionAssessment(),
    ).toEqual({
      trustClass: "structured-complete",
      completenessState: "COMPLETE",
    });
  });
});

describe("production live-source failure provenance", () => {
  it("projects discovered Project Source files into the canonical live inventory", async () => {
    const inventory =
      await buildProductionLiveInventory({
        general: Object.freeze([]),
        archived: Object.freeze([]),
        starred: Object.freeze([]),
        projects: Object.freeze([
          Object.freeze({
            id: "g-p-project-source",
            name: "Source Project",
            files: Object.freeze([
              Object.freeze({
                id: "file-source-1",
                name: "requirements.pdf",
                mimeType:
                  "application/pdf",
                byteSize: 1234,
              }),
            ]),
            raw: {},
          }),
        ]),
        projectConversations:
          new Map(),
        paginationProofs:
          Object.freeze([]),
      });

    expect(
      inventory.projectSources,
    ).toEqual([
      expect.objectContaining({
        identity:
          expect.objectContaining({
            id: "file-source-1",
          }),
        projectIds: [
          "g-p-project-source",
        ],
        displayNames: [
          "requirements.pdf",
        ],
        mimeTypes: [
          "application/pdf",
        ],
      }),
    ]);
  });


  it("filters live candidate assets and catalog to the effective attachment selection", async () => {
    const base =
      liveCandidate(
        "conversation-filter",
        {
          sharedProviderFileId:
            "file-keep",
        },
      );
    const candidate =
      Object.freeze({
        ...base,
        assetReferences:
          Object.freeze([
            ...base.assetReferences,
            Object.freeze({
              sourcePointer:
                "asset://file-drop",
              providerId:
                "file-drop",
              sourceEntryPath:
                "file-drop",
              displayName:
                "drop.bin",
              mimeType:
                "application/octet-stream",
            }),
          ]),
      });
    const downloads:
      string[] = [];
    const client = {
      async fetchCandidate() {
        return candidate;
      },
      async downloadFile(input: {
        readonly fileId: string;
      }) {
        downloads.push(
          input.fileId,
        );
        return new Uint8Array([
          1, 2, 3,
        ]);
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory: null,
        conversationIds: [
          "conversation-filter",
        ],
        selectedAttachmentIds: [
          "provider:file-keep",
        ],
      });

    expect(
      source.result.candidates[0]
        ?.assetReferences.map(
          (reference) =>
            reference.providerId,
        ),
    ).toEqual([
      "file-keep",
    ]);
    expect(
      source.result.assetCatalog.map(
        (entry) => entry.path,
      ),
    ).toEqual([
      "file-keep",
    ]);
    await expect(
      source.readEntryBytes(
        "file-keep",
        1024,
        {
          conversationId:
            "conversation-filter",
        },
      ),
    ).resolves.toEqual(
      new Uint8Array([
        1, 2, 3,
      ]),
    );
    expect(downloads).toEqual([
      "file-keep",
    ]);
    await expect(
      source.readEntryBytes(
        "file-drop",
        1024,
        {
          conversationId:
            "conversation-filter",
        },
      ),
    ).rejects.toThrow();
  });

  it("downgrades mixed live success/failure instead of claiming structured-complete", async () => {
    const failure =
      Object.assign(
        new Error("synthetic deferred detail"),
        {
          status: 503,
          retryAfter: null,
          code: "HTTP_ERROR",
        },
      );
    const client = {
      async fetchCandidate(id: string) {
        if (id === "conversation-ok") {
          return liveCandidate(id);
        }
        throw failure;
      },
      async downloadFile() {
        return new Uint8Array();
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory: null,
        conversationIds: Object.freeze([
          "conversation-ok",
          "conversation-fail",
        ]),
        retryPolicy: Object.freeze({
          version: RETRY_POLICY_VERSION,
          immediateRetryCount: 0,
          lateRetryRounds: 0,
          default429CooldownMs: 1,
          lateRetryDelayMs: 1,
        }),
      });

    expect(source.result.candidates).toHaveLength(1);
    expect(source.assessment).toMatchObject({
      sourceCompleteClaimAllowed: false,
      verifiedCompleteClaimAllowed: false,
    });
    expect(source.assessment.trustClass).not.toBe(
      "structured-complete",
    );
    expect(source.assessment.completenessState).not.toBe(
      "COMPLETE",
    );
  });

  it("preserves every live Project membership so T014 surfaces ambiguity instead of choosing one", async () => {
    const inventory =
      await buildProductionLiveInventory(
        multiProjectInventory(),
      );

    const conversation =
      inventory.conversations.find(
        (item) =>
          item.identity.id ===
          "conversation-multi-project",
      );
    expect(conversation?.projectIds).toEqual([
      "project-a",
      "project-b",
    ]);
    expect(inventory.conflicts).toContainEqual({
      kind: "conversation-multiple-projects",
      canonicalId:
        "conversation-multi-project",
      projectIds: [
        "project-a",
        "project-b",
      ],
    });
  });

  it("does not issue a provider detail request when one conversation has ambiguous Project context", async () => {
    const fetchCalls: Array<{
      readonly id: string;
      readonly projectId: string | null;
    }> = [];
    const client = {
      async fetchCandidate(
        id: string,
        projectId: string | null,
      ) {
        fetchCalls.push({ id, projectId });
        return liveCandidate(id, {
          projectId,
        });
      },
      async downloadFile() {
        return new Uint8Array();
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory: multiProjectInventory(),
        conversationIds: Object.freeze([
          "conversation-multi-project",
        ]),
      });

    expect(fetchCalls).toEqual([]);
    expect(source.result.candidates).toEqual([]);
    expect(source.result.diagnostics).toContainEqual(
      expect.objectContaining({
        code:
          "LIVE_CONVERSATION_PROJECT_CONTEXT_AMBIGUOUS",
        sourcePath:
          "conversation-multi-project",
      }),
    );
    expect(source.assessment.completenessState).not.toBe(
      "COMPLETE",
    );
  });

  it("reads a shared provider file ID through the exact candidate conversation and Project context", async () => {
    const downloads: Array<{
      readonly fileId: string;
      readonly conversationId?: string | null;
      readonly projectId?: string | null;
    }> = [];
    const candidates = new Map([
      [
        "conversation-a",
        liveCandidate("conversation-a", {
          projectId: "project-a",
          sharedProviderFileId:
            "file-shared",
        }),
      ],
      [
        "conversation-b",
        liveCandidate("conversation-b", {
          projectId: "project-b",
          sharedProviderFileId:
            "file-shared",
        }),
      ],
    ]);
    const inventory: ChatGptLiveInventory =
      Object.freeze({
        general: Object.freeze([]),
        archived: Object.freeze([]),
        starred: Object.freeze([]),
        projects: Object.freeze([
          Object.freeze({
            id: "project-a",
            name: "Project A",
            raw: {},
          }),
          Object.freeze({
            id: "project-b",
            name: "Project B",
            raw: {},
          }),
        ]),
        projectConversations: new Map([
          [
            "project-a",
            Object.freeze([
              liveSummary(
                "conversation-a",
                "project-a",
              ),
            ]),
          ],
          [
            "project-b",
            Object.freeze([
              liveSummary(
                "conversation-b",
                "project-b",
              ),
            ]),
          ],
        ]),
        paginationProofs: Object.freeze([]),
      });
    const client = {
      async fetchCandidate(id: string) {
        const candidate = candidates.get(id);
        if (candidate === undefined) {
          throw new Error("unexpected candidate");
        }
        return candidate;
      },
      async downloadFile(input: {
        readonly fileId: string;
        readonly conversationId?: string | null;
        readonly projectId?: string | null;
      }) {
        downloads.push(input);
        return new Uint8Array([1, 2, 3]);
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory,
        conversationIds: Object.freeze([
          "conversation-a",
          "conversation-b",
        ]),
      });

    await expect(
      source.readEntryBytes(
        "file-shared",
        1024,
      ),
    ).rejects.toThrow(
      /asset context is ambiguous/i,
    );
    expect(downloads).toEqual([]);

    await source.readEntryBytes(
      "file-shared",
      1024,
      { conversationId: "conversation-a" },
    );
    await source.readEntryBytes(
      "file-shared",
      1024,
      { conversationId: "conversation-b" },
    );

    expect(downloads).toEqual([
      {
        fileId: "file-shared",
        conversationId: "conversation-a",
        projectId: "project-a",
        maxBytes: 1024,
      },
      {
        fileId: "file-shared",
        conversationId: "conversation-b",
        projectId: "project-b",
        maxBytes: 1024,
      },
    ]);
  });

  it("routes sandbox artifacts through the interpreter downloader with exact message context", async () => {
    const sandboxDownloads: Array<{
      readonly conversationId: string;
      readonly messageId: string;
      readonly sandboxPath: string;
      readonly projectId?: string | null;
      readonly maxBytes?: number;
    }> = [];
    const fileDownloads: unknown[] = [];
    const candidate = liveCandidate(
      "conversation-sandbox",
      {
        projectId: "project-a",
        sandboxArtifact: {
          providerId: "generated.csv",
          sandboxPath:
            "sandbox:/mnt/data/generated.csv",
          messageId: "message-code-output",
        },
      },
    );
    const inventory: ChatGptLiveInventory =
      Object.freeze({
        general: Object.freeze([]),
        archived: Object.freeze([]),
        starred: Object.freeze([]),
        projects: Object.freeze([
          Object.freeze({
            id: "project-a",
            name: "Project A",
            raw: {},
          }),
        ]),
        projectConversations: new Map([
          [
            "project-a",
            Object.freeze([
              liveSummary(
                "conversation-sandbox",
                "project-a",
              ),
            ]),
          ],
        ]),
        paginationProofs: Object.freeze([]),
      });
    const client = {
      async fetchCandidate() {
        return candidate;
      },
      async downloadFile(input: unknown) {
        fileDownloads.push(input);
        return new Uint8Array([1]);
      },
      async downloadSandboxArtifact(input: {
        readonly conversationId: string;
        readonly messageId: string;
        readonly sandboxPath: string;
        readonly projectId?: string | null;
        readonly maxBytes?: number;
      }) {
        sandboxDownloads.push(input);
        return new Uint8Array([7, 8, 9]);
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory,
        conversationIds: Object.freeze([
          "conversation-sandbox",
        ]),
      });

    await expect(
      source.readEntryBytes(
        "generated.csv",
        1024,
        {
          conversationId:
            "conversation-sandbox",
        },
      ),
    ).resolves.toEqual(
      new Uint8Array([7, 8, 9]),
    );
    expect(fileDownloads).toEqual([]);
    expect(sandboxDownloads).toEqual([
      {
        conversationId:
          "conversation-sandbox",
        messageId:
          "message-code-output",
        sandboxPath:
          "sandbox:/mnt/data/generated.csv",
        projectId: "project-a",
        maxBytes: 1024,
      },
    ]);
  });

  it("fails sandbox artifacts truthfully when message provenance is unavailable instead of falling back to ordinary file download", async () => {
    const fileDownloads: unknown[] = [];
    const sandboxDownloads: unknown[] = [];
    const base = liveCandidate(
      "conversation-sandbox-missing",
    );
    const candidate =
      createCanonicalIngestionCandidate({
        conversationId:
          "conversation-sandbox-missing",
        displayTitle:
          "Live conversation-sandbox-missing",
        rawSource: {
          id:
            "conversation-sandbox-missing",
          conversation_id:
            "conversation-sandbox-missing",
          title:
            "Live conversation-sandbox-missing",
          mapping: {},
          current_node: "terminal",
        },
        normalized: base.normalized,
        producerType:
          "chatgpt-live-web",
        producerId:
          "live-regression",
        sourceRef:
          "chatgpt-web://conversation-sandbox-missing",
        assetReferences: [
          {
            sourcePointer:
              "sandbox:/mnt/data/missing.csv",
            providerId:
              "missing.csv",
            sourceEntryPath:
              "missing.csv",
            displayName:
              "missing.csv",
            mimeType:
              "text/csv",
          },
        ],
      });
    const client = {
      async fetchCandidate() {
        return candidate;
      },
      async downloadFile(input: unknown) {
        fileDownloads.push(input);
        return new Uint8Array([1]);
      },
      async downloadSandboxArtifact(
        input: unknown,
      ) {
        sandboxDownloads.push(input);
        return new Uint8Array([2]);
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory: null,
        conversationIds:
          Object.freeze([
            "conversation-sandbox-missing",
          ]),
      });

    await expect(
      source.readEntryBytes(
        "missing.csv",
        1024,
        {
          conversationId:
            "conversation-sandbox-missing",
        },
      ),
    ).rejects.toThrow(
      /message provenance is unavailable/i,
    );
    expect(fileDownloads).toEqual([]);
    expect(sandboxDownloads).toEqual([]);
  });

  it("preserves 5xx status, retry attempts, error identity, and last failure detail", async () => {
    const failure =
      Object.assign(
        new Error(
          "synthetic upstream service unavailable",
        ),
        {
          status: 503,
          retryAfter: null,
          code: "HTTP_ERROR",
        },
      );
    const client = {
      async fetchCandidate() {
        throw failure;
      },
      async downloadFile() {
        return new Uint8Array();
      },
    } as unknown as ChatGptLiveClient;

    const source =
      await prepareProductionLiveSource({
        client,
        inventory: null,
        conversationIds:
          Object.freeze([
            "conversation-503",
          ]),
        retryPolicy:
          Object.freeze({
            version:
              RETRY_POLICY_VERSION,
            immediateRetryCount: 0,
            lateRetryRounds: 0,
            default429CooldownMs: 1,
            lateRetryDelayMs: 1,
          }),
      });

    expect(source.result.candidates).toHaveLength(0);
    expect(source.result.diagnostics).toEqual([
      expect.objectContaining({
        code:
          "LIVE_CONVERSATION_DEFERRED",
        sourcePath:
          "conversation-503",
        attemptNumber: 1,
        httpStatus: 503,
        errorCode: "HTTP_ERROR",
        retryState:
          "deferred-after-bounded-retries",
        retryEligible: true,
        detail:
          expect.stringContaining(
            "synthetic upstream service unavailable",
          ),
      }),
    ]);
  });
});

describe("round 6: offline mid-run (TypeError: Failed to fetch on conversation detail)", () => {
  const inventory = Object.freeze({
    general: Object.freeze([]), archived: Object.freeze([]), starred: Object.freeze([]),
    projects: Object.freeze([]), projectConversations: new Map(), paginationProofs: Object.freeze([]),
  }) as unknown as ChatGptLiveInventory;
  const policy = Object.freeze({
    version: RETRY_POLICY_VERSION, immediateRetryCount: 1, lateRetryRounds: 1,
    default429CooldownMs: 1, lateRetryDelayMs: 1,
  });

  it("marks the deferral NETWORK_UNAVAILABLE and grants bounded network-recovery rounds until the fetch succeeds", async () => {
    let failuresLeft = 2; // fails in the initial pass and in late round 1 (archive 42 T20-00-07 path)
    const client = {
      async fetchCandidate(id: string) {
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          throw new TypeError("Failed to fetch");
        }
        return liveCandidate(id);
      },
      async downloadFile() { return new Uint8Array(); },
    } as unknown as ChatGptLiveClient;
    const source = createProgressiveProductionLiveSource({
      client, inventory, conversationIds: ["conversation-offline"], retryPolicy: policy,
    });
    const attempt = async () => {
      try {
        const lease = await source.acquireConversation("conversation-offline");
        const ok = lease.source.result.candidates.length === 1;
        const codes = lease.source.result.diagnostics.map((d) => d.errorCode);
        await lease.release();
        return { ok, codes };
      } catch (error) {
        return { ok: false, codes: ["threw:" + String((error as Error).message).slice(0, 40)] };
      }
    };
    const first = await attempt();
    expect(first.ok).toBe(false);
    expect(first.codes).toContain("NETWORK_UNAVAILABLE");
    await source.deferredRetryController.beforeRound(1);
    const late = await attempt();
    expect(late.ok).toBe(false);
    expect(source.deferredRetryController.grantNetworkRecoveryRound?.()).toBe(true);
    await source.deferredRetryController.beforeRound(2);
    const recovered = await attempt();
    expect({ recovered, failuresLeft }).toEqual({ recovered: { ok: true, codes: [] }, failuresLeft: 0 });
  });

  it("does not grant network-recovery rounds for HTTP 5xx deferrals", async () => {
    const client = {
      async fetchCandidate() {
        throw Object.assign(new Error("provider response returned HTTP 503"), { status: 503 });
      },
      async downloadFile() { return new Uint8Array(); },
    } as unknown as ChatGptLiveClient;
    const source = createProgressiveProductionLiveSource({
      client, inventory, conversationIds: ["conversation-5xx"], retryPolicy: policy,
    });
    try { const lease = await source.acquireConversation("conversation-5xx"); await lease.release(); } catch { /* deferred */ }
    expect(source.deferredRetryController.grantNetworkRecoveryRound?.()).toBe(false);
  });
});

describe("SP-003 prepared live inventory identity", () => {
  function preparedCandidate(
    id: string,
    raw: Record<string, unknown>,
  ) {
    return createCanonicalIngestionCandidate({
      conversationId: id,
      displayTitle: "Prepared " + id,
      rawSource: {
        id,
        conversation_id: id,
        title: "Prepared " + id,
        mapping: {},
        ...raw,
      },
      normalized: normalizeProviderExposedConversation({
        conversationId: id,
        messages: [
          {
            messageId: id + "-user",
            sourceRole: "user",
            content: [{ type: "text", text: "hello" }],
          },
        ],
      }),
      producerType: "chatgpt-live-web",
      producerId: "sp-003",
      sourceRef: "chatgpt-web://" + id,
    });
  }

  it("keeps gizmo identity and archive/star flags instead of inventing an active General chat", async () => {
    const inventory = await buildLiveInventoryFromPreparedSource({
      result: {
        candidates: [
          preparedCandidate("fake-proj-conv", {
            project_id: "   ",
            gizmo_id: "g-p-fake",
            is_archived: true,
            is_starred: true,
          }),
          preparedCandidate("archived-general", {
            is_archived: true,
            is_starred: true,
          }),
        ],
      },
    } as unknown as PreparedImportSource);
    const projectChat = inventory.conversations.find(
      (item) => item.identity.id === "fake-proj-conv",
    );
    const archivedChat = inventory.conversations.find(
      (item) => item.identity.id === "archived-general",
    );

    expect(projectChat?.scopes).toEqual([
      "projects",
      "starred",
      "archived",
    ]);
    expect(projectChat?.scopes).not.toContain("general");
    expect(projectChat?.projectIds).toEqual(["g-p-fake"]);
    expect(projectChat?.observedState).toEqual({
      active: true,
      starred: true,
      archived: true,
    });
    expect(inventory.projects.map((item) => item.identity.id)).toEqual([
      "g-p-fake",
    ]);
    expect(archivedChat?.scopes).toEqual(["starred", "archived"]);
    expect(archivedChat?.observedState).toEqual({
      active: false,
      starred: true,
      archived: true,
    });
    expect(archivedChat?.projectIds).toEqual([]);
  });
});

describe("SS-002 archived and starred flag retention", () => {
  function summary(
    id: string,
    flags: { readonly isArchived: boolean; readonly isStarred: boolean },
  ) {
    return Object.freeze({
      id,
      title: "Live " + id,
      updateTime: null,
      createTime: null,
      isArchived: flags.isArchived,
      isStarred: flags.isStarred,
      projectId: null,
      raw: {},
    });
  }

  it("records both scopes when either listing carries the other flag", async () => {
    const fromArchived = await buildProductionLiveInventory({
      general: Object.freeze([]),
      archived: Object.freeze([
        summary("archived-and-starred", {
          isArchived: true,
          isStarred: true,
        }),
      ]),
      starred: Object.freeze([]),
      projects: Object.freeze([]),
      projectConversations: new Map(),
      paginationProofs: Object.freeze([]),
    });
    const fromStarred = await buildProductionLiveInventory({
      general: Object.freeze([]),
      archived: Object.freeze([]),
      starred: Object.freeze([
        summary("starred-and-archived", {
          isArchived: true,
          isStarred: true,
        }),
      ]),
      projects: Object.freeze([]),
      projectConversations: new Map(),
      paginationProofs: Object.freeze([]),
    });

    expect(
      fromArchived.conversations.find(
        (item) => item.identity.id === "archived-and-starred",
      ),
    ).toMatchObject({
      scopes: ["starred", "archived"],
      observedState: {
        active: false,
        starred: true,
        archived: true,
      },
    });
    expect(
      fromStarred.conversations.find(
        (item) => item.identity.id === "starred-and-archived",
      ),
    ).toMatchObject({
      scopes: ["starred", "archived"],
      observedState: {
        active: false,
        starred: true,
        archived: true,
      },
    });
  });
});

describe("AP-002 sandbox leaf collisions", () => {
  const PATH_A = "sandbox:/mnt/data/a/generated.csv";
  const PATH_B = "sandbox:/mnt/data/b/generated.csv";
  const BYTES_A = new Uint8Array([1, 2, 3]);
  const BYTES_B = new Uint8Array([4, 5, 6]);
  const BYTES_C = new Uint8Array([7, 8, 9]);

  function sandboxConversation(
    id: string,
    files: readonly {
      readonly messageId: string;
      readonly pointer: string;
    }[],
  ) {
    const mapping: Record<string, unknown> = {};
    for (const file of files) {
      mapping[file.messageId] = {
        id: file.messageId,
        parent: null,
        children: [],
        message: {
          id: file.messageId,
          author: { role: "assistant" },
          content: {
            content_type: "multimodal_text",
            parts: [
              {
                content_type: "computer_file",
                asset_pointer: file.pointer,
                name: "generated.csv",
              },
            ],
          },
        },
      };
    }
    return normalizeProviderConversationRecord(
      {
        id,
        conversation_id: id,
        title: "Sandbox " + id,
        current_node: files[0]?.messageId ?? "missing",
        mapping,
      },
      {
        sourcePath: "conversation/" + id,
        sourceRef: "chatgpt-web",
        sourceFormat: "chatgpt-live-web",
        producerType: "chatgpt-live-web",
        producerId: "ap-002",
        unresolvedAssetSource: "provider-id",
      },
    );
  }

  it("downloads and stores two same-leaf sandbox paths, including a second conversation", async () => {
    const first = sandboxConversation("conv-sandbox", [
      { messageId: "m1", pointer: PATH_A },
      { messageId: "m2", pointer: PATH_B },
    ]);
    const second = sandboxConversation("conv-sandbox-b", [
      { messageId: "m3", pointer: PATH_A },
    ]);
    const downloads: Array<{
      readonly sandboxPath: string;
      readonly conversationId: string;
    }> = [];
    const bytesFor = new Map<string, Uint8Array>([
      ["conv-sandbox:" + PATH_A, BYTES_A],
      ["conv-sandbox:" + PATH_B, BYTES_B],
      ["conv-sandbox-b:" + PATH_A, BYTES_C],
    ]);
    const client = {
      async fetchCandidate(id: string) {
        if (id === "conv-sandbox") return first;
        if (id === "conv-sandbox-b") return second;
        throw new Error("unexpected candidate " + id);
      },
      async downloadFile() {
        throw new Error("sandbox leaf must not use ordinary file download");
      },
      async downloadSandboxArtifact(input: {
        readonly conversationId: string;
        readonly sandboxPath: string;
      }) {
        downloads.push({
          sandboxPath: input.sandboxPath,
          conversationId: input.conversationId,
        });
        const bytes = bytesFor.get(
          input.conversationId + ":" + input.sandboxPath,
        );
        if (bytes === undefined) {
          throw new Error("missing sandbox bytes");
        }
        return bytes;
      },
    } as unknown as ChatGptLiveClient;
    const selected = [
      ...first.assetReferences,
      ...second.assetReferences,
    ].map((reference) => "provider:" + reference.providerId);

    const source = await prepareProductionLiveSource({
      client,
      inventory: null,
      conversationIds: ["conv-sandbox", "conv-sandbox-b"],
      selectedAttachmentIds: selected,
    });
    const kept = source.result.candidates.flatMap((candidate) =>
      candidate.assetReferences.map((reference) => reference.providerId),
    );
    expect(new Set(kept).size).toBe(3);
    expect(kept).not.toContain("generated.csv");

    const read = async (
      candidateId: string,
      pointer: string,
    ) => {
      const candidate = source.result.candidates.find(
        (item) => item.identity.id === candidateId,
      );
      const reference = candidate?.assetReferences.find(
        (item) => item.sourcePointer === pointer,
      );
      expect(reference?.sourceEntryPath).toBe(pointer);
      return source.readEntryBytes(
        reference?.sourceEntryPath ?? "",
        1024,
        { conversationId: candidateId },
      );
    };
    await expect(read("conv-sandbox", PATH_A)).resolves.toEqual(BYTES_A);
    await expect(read("conv-sandbox", PATH_B)).resolves.toEqual(BYTES_B);
    await expect(read("conv-sandbox-b", PATH_A)).resolves.toEqual(BYTES_C);
    expect(downloads).toEqual([
      { conversationId: "conv-sandbox", sandboxPath: PATH_A },
      { conversationId: "conv-sandbox", sandboxPath: PATH_B },
      { conversationId: "conv-sandbox-b", sandboxPath: PATH_A },
    ]);

    const identities = await Promise.all(
      [...first.assetReferences, ...second.assetReferences].map(
        (reference) =>
          attachmentLogicalIdentity({
            providerId: reference.providerId,
          }),
      ),
    );
    expect(new Set(identities.map((item) => item.assetId)).size).toBe(3);

    const runtime = (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
    const database = openTransientSqliteDatabase(runtime);
    initializeArchiveIndex(database, {
      archiveUuid: "archive-ap-002",
      now: "2026-10-23T00:00:00.000Z",
    });
    const raw = "a".repeat(64);
    for (const id of ["conv-sandbox", "conv-sandbox-b"]) {
      execute(
        database,
        `INSERT INTO conversations(
          conversation_id, project_id, display_title, canonical_relpath,
          source_scope, current_revision, current_raw_sha256,
          current_normalized_sha256, completeness_state, status,
          first_archived_at, last_checked_at, last_accepted_at,
          sync_check_count, increment_count, repair_count,
          rejected_candidate_count
        ) VALUES(
          ?1, NULL, ?2, ?3, 'general', 1, ?4, NULL, 'COMPLETE', 'ACCEPTED',
          '2026-10-23T00:00:00.000Z', '2026-10-23T00:00:00.000Z',
          '2026-10-23T00:00:00.000Z', 1, 1, 0, 0
        )`,
        [id, "Sandbox " + id, "General/" + id + "/", raw],
      );
      execute(
        database,
        `INSERT INTO conversation_revisions(
          conversation_id, revision_no, accepted_at, source_observed_at,
          raw_relpath, raw_sha256, source_fingerprint, source_class,
          completeness_state, message_count, exchange_count, asset_count,
          previous_raw_sha256, acceptance_class, acceptance_reason,
          run_id, is_current
        ) VALUES(
          ?1, 1, '2026-10-23T00:00:00.000Z', '2026-10-23T00:00:00.000Z',
          ?2, ?3, ?4, 'STRUCTURED_COMPLETE', 'COMPLETE', 1, 1, 1,
          NULL, 'strict continuation', 'ap-002', NULL, 1
        )`,
        [
          id,
          "General/" + id + "/Raw Conversation.json",
          raw,
          "fingerprint-" + id,
        ],
      );
    }
    const memory = new MemoryFileSystemAccess();
    const filesystem = new FileSystemAccessArchiveAdapter(memory.root);
    const stored = [];
    const rows = [
      {
        conversationId: "conv-sandbox",
        providerId: first.assetReferences[0]?.providerId ?? "",
        bytes: BYTES_A,
        stagedPath: "_transactions/a/generated.csv",
        logicalRelpath: "General/conv-sandbox/Attachments/a-generated.csv",
        messageId: "m1",
        ordinal: 0,
      },
      {
        conversationId: "conv-sandbox",
        providerId: first.assetReferences[1]?.providerId ?? "",
        bytes: BYTES_B,
        stagedPath: "_transactions/b/generated.csv",
        logicalRelpath: "General/conv-sandbox/Attachments/b-generated.csv",
        messageId: "m2",
        ordinal: 1,
      },
      {
        conversationId: "conv-sandbox-b",
        providerId: second.assetReferences[0]?.providerId ?? "",
        bytes: BYTES_C,
        stagedPath: "_transactions/c/generated.csv",
        logicalRelpath: "General/conv-sandbox-b/Attachments/generated.csv",
        messageId: "m3",
        ordinal: 0,
      },
    ];
    for (const row of rows) {
      memory.setFile(row.stagedPath, row.bytes);
      const result = await storeAcceptedAttachment(database, filesystem, {
        conversationId: row.conversationId,
        revisionNumber: 1,
        providerId: row.providerId,
        originalFilename: "generated.csv",
        mimeType: "text/csv",
        byteSize: row.bytes.byteLength,
        sha256: sha256Bytes(row.bytes),
        logicalRelpath: row.logicalRelpath,
        stagedPath: row.stagedPath,
        physicalDeduplication: false,
        firstSeenAt: "2026-10-23T00:01:00.000Z",
        role: "attachment",
        sourceMessageId: row.messageId,
        sourceEventPath: null,
        occurrenceOrdinal: row.ordinal,
      });
      stored.push(result.attachment.sha256);
    }
    expect(stored).toEqual([
      sha256Bytes(BYTES_A),
      sha256Bytes(BYTES_B),
      sha256Bytes(BYTES_C),
    ]);
    expect(new Set(stored).size).toBe(3);
    memory.setFile("_transactions/drift/generated.csv", BYTES_C);
    await expect(
      storeAcceptedAttachment(database, filesystem, {
        conversationId: "conv-sandbox",
        revisionNumber: 1,
        providerId: first.assetReferences[0]?.providerId ?? "",
        originalFilename: "generated.csv",
        mimeType: "text/csv",
        byteSize: BYTES_C.byteLength,
        sha256: sha256Bytes(BYTES_C),
        logicalRelpath: "General/conv-sandbox/Attachments/a-generated.csv",
        stagedPath: "_transactions/drift/generated.csv",
        physicalDeduplication: false,
        firstSeenAt: "2026-10-23T00:02:00.000Z",
        role: "attachment",
        sourceMessageId: "m1",
        sourceEventPath: null,
        occurrenceOrdinal: 0,
      }),
    ).rejects.toMatchObject({
      name: "AttachmentStoreError",
      code: "HASH_DRIFT",
    });
  });
});
