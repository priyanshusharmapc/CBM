import { describe, expect, it } from "vitest";

import type {
  ChatGptLiveClient,
} from "../../src/acquisition/chatgpt-live-client.js";
import {
  prepareProductionLiveSource,
} from "../../src/application/production-live-source.js";
import {
  currentChatRoute,
  currentThreadProjectContext,
} from "../../src/application/production-source.js";
import {
  normalizeProviderExposedConversation,
} from "../../src/domain/normalized-content.js";
import {
  createCanonicalIngestionCandidate,
} from "../../src/ingest/canonical-candidate.js";

const CONVERSATION = "synthetic-conversation-1";
const PROJECT = "g-p-0123456789abcdef0123456789abcdef";
const OTHER_PROJECT = "g-p-fedcba9876543210fedcba9876543210";

function route(segment: string | null) {
  return currentChatRoute({
    pathname:
      segment === null
        ? "/c/" + CONVERSATION
        : "/g/" + segment + "/c/" + CONVERSATION,
  });
}

function record(projectIds: string[]) {
  return { identity: { id: CONVERSATION }, projectIds };
}

function candidate(id: string, projectId: string | null) {
  return createCanonicalIngestionCandidate({
    conversationId: id,
    displayTitle: "Synthetic " + id,
    rawSource: {
      id,
      conversation_id: id,
      title: "Synthetic " + id,
      mapping: {},
      current_node: "terminal",
      ...(projectId === null ? {} : { project_id: projectId }),
    },
    normalized: normalizeProviderExposedConversation({
      conversationId: id,
      messages: [
        {
          messageId: id + "-user",
          sourceRole: "user",
          content: [{ type: "text", text: "synthetic" }],
        },
      ],
    }),
    producerType: "chatgpt-live-web",
    producerId: "synthetic-regression",
    sourceRef: "chatgpt-web://" + id,
  });
}

async function acquire(
  contexts: readonly string[],
): Promise<Array<string | null>> {
  const projectIds: Array<string | null> = [];
  const client = {
    async fetchCandidate(id: string, projectId: string | null) {
      projectIds.push(projectId);
      return candidate(id, projectId);
    },
    async downloadFile() {
      return new Uint8Array();
    },
  } as unknown as ChatGptLiveClient;
  await prepareProductionLiveSource({
    client,
    inventory: null,
    knownProjectContexts: new Map([[CONVERSATION, contexts]]),
    conversationIds: [CONVERSATION],
  });
  return projectIds;
}

describe("Current Thread Project context", () => {
  it("passes the route Project id to acquisition when the inventory is empty", async () => {
    const contexts = currentThreadProjectContext({
      conversationId: CONVERSATION,
      inventoryRecords: [],
      route: route(PROJECT + "-synthetic-name"),
    });
    expect(contexts).toEqual([PROJECT]);
    expect(await acquire(contexts)).toEqual([PROJECT]);
  });

  it("prefers a single inventory association and normalizes an agreeing route", async () => {
    const contexts = currentThreadProjectContext({
      conversationId: CONVERSATION,
      inventoryRecords: [record([PROJECT])],
      route: route(PROJECT + "-slug"),
    });
    expect(contexts).toEqual([PROJECT]);
    expect(await acquire(contexts)).toEqual([PROJECT]);
    expect(
      currentThreadProjectContext({
        conversationId: CONVERSATION,
        inventoryRecords: [record([PROJECT])],
        route: null,
      }),
    ).toEqual([PROJECT]);
  });

  it("keeps a non-Project route with no inventory on the unchanged null context", async () => {
    for (const segment of [null, "g-custom-gpt", "g-p-not-hex"]) {
      const contexts = currentThreadProjectContext({
        conversationId: CONVERSATION,
        inventoryRecords: [],
        route: route(segment),
      });
      expect(contexts).toEqual([]);
      expect(await acquire(contexts)).toEqual([null]);
    }
  });

  it("ignores a route that is not the reviewed conversation", () => {
    expect(
      currentThreadProjectContext({
        conversationId: "another-conversation",
        inventoryRecords: [],
        route: route(PROJECT),
      }),
    ).toEqual([]);
  });

  it("fails closed without a provider request when inventory and route disagree", async () => {
    const contexts = currentThreadProjectContext({
      conversationId: CONVERSATION,
      inventoryRecords: [record([OTHER_PROJECT])],
      route: route(PROJECT),
    });
    expect(contexts).toEqual([PROJECT, OTHER_PROJECT].sort());
    expect(await acquire(contexts)).toEqual([]);
  });

  it("fails closed when the inventory lists several Projects", async () => {
    const contexts = currentThreadProjectContext({
      conversationId: CONVERSATION,
      inventoryRecords: [record([PROJECT, OTHER_PROJECT])],
      route: null,
    });
    expect(contexts).toHaveLength(2);
    expect(await acquire(contexts)).toEqual([]);
  });
});