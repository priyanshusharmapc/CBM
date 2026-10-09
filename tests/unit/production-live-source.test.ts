import { describe, expect, it } from "vitest";

import type {
  ChatGptLiveClient,
  ChatGptLiveInventory,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  buildProductionLiveInventory,
  prepareProductionLiveSource,
} from "../../src/application/production-live-source.js";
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
      mapping: {},
      current_node: "terminal",
      ...(options.projectId == null
        ? {}
        : { project_id: options.projectId }),
    },
    normalized,
    producerType: "chatgpt-live-web",
    producerId: "live-regression",
    sourceRef: "chatgpt-web://" + id,
    assetReferences:
      options.sharedProviderFileId == null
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

describe("production live-source failure provenance", () => {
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
