import { describe, expect, it } from "vitest";
import type { ChatGptLiveClient, ChatGptLiveInventory } from "../../src/acquisition/chatgpt-live-client.js";
import { createProgressiveProductionLiveSource } from "../../src/application/production-live-source.js";
import { normalizeProviderExposedConversation } from "../../src/domain/normalized-content.js";
import { createCanonicalIngestionCandidate } from "../../src/ingest/canonical-candidate.js";
import { reconcileArchiveInventory } from "../../src/domain/archive-inventory.js";
import { conversationIdentity } from "../../src/domain/identity.js";
import { CANONICAL_ARCHIVE_AUTHORITY, executeArchiveWorkflow, type CanonicalArchiveObjectEnginePort } from "../../src/application/archive-workflows.js";
import { writeFileSync, mkdirSync } from "node:fs";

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

// SF-1 (box-only): bounded working set at 1000/5000/10000 synthetic conversations.
const results: unknown[] = [];
describe("SF-1 bounded working set (box)", () => {
  for (const n of [1000, 5000, 10000]) {
    it(`N=${n}`, async () => {
      const ids = Array.from({ length: n }, (_, i) => "conversation-" + String(i).padStart(6, "0"));
      const liveInventory = Object.freeze({ general: Object.freeze([]), archived: Object.freeze([]), starred: Object.freeze([]),
        projects: Object.freeze([]), projectConversations: new Map(), paginationProofs: Object.freeze([]) }) as unknown as ChatGptLiveInventory;
      const client = { async fetchCandidate(id: string) { return liveCandidate(id); }, async downloadFile() { return new Uint8Array(); } } as unknown as ChatGptLiveClient;
      const source = createProgressiveProductionLiveSource({ client, inventory: liveInventory, conversationIds: ids });
      const inv = reconcileArchiveInventory(ids.map((id) => ({ kind: "conversation" as const, identity: conversationIdentity(id), displayTitle: "x", scope: "general" as const })));
      let maxActive = 0;
      const engine: CanonicalArchiveObjectEnginePort = {
        async processConversation(request) {
          const lease = await source.acquireConversation(String(request.selection.conversationId));
          maxActive = Math.max(maxActive, source.snapshot().activeLeaseCount);
          await lease.release();
          return Object.freeze({ conversationId: request.selection.conversationId, terminalDisposition: "COMMITTED", comparisonDisposition: "PROCEED_INCREMENT",
            transactionState: "COMMITTED", outputState: "SATISFIED", indexState: "UPDATED", verificationState: "PASS",
            archiveAuthority: CANONICAL_ARCHIVE_AUTHORITY, commitId: "c", evidenceIds: Object.freeze(["v"]) }) as never;
        },
      };
      (globalThis as { gc?: () => void }).gc?.();
      const before = process.memoryUsage();
      let peakHeap = before.heapUsed;
      const timer = setInterval(() => { peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed); }, 20);
      const t0 = performance.now();
      const report = await executeArchiveWorkflow({ mode: "full-export", runId: "sf1-" + n, inventory: inv, selectedConversationIds: ids }, engine);
      const ms = performance.now() - t0;
      clearInterval(timer);
      peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
      const snap = source.snapshot();
      const row = { n, ms: Math.round(ms), heapBeforeMB: +(before.heapUsed / 2 ** 20).toFixed(1), peakHeapMB: +(peakHeap / 2 ** 20).toFixed(1),
        rssMB: +(process.memoryUsage().rss / 2 ** 20).toFixed(1), committed: report.summary.committed, settled: snap.settledConversationCount,
        peakRetainedCandidates: snap.peakRetainedCandidateCount, maxActiveLeases: maxActive, pass: false };
      row.pass = report.summary.committed === n && snap.settledConversationCount === n && snap.peakRetainedCandidateCount <= 1 && maxActive <= 1;
      results.push(row);
      mkdirSync("/workspace/cbm/r6", { recursive: true });
      writeFileSync("/workspace/cbm/r6/sf1-results.json", JSON.stringify({ node: process.version, results }, null, 2));
      expect(row.pass).toBe(true);
    }, 600_000);
  }
});
