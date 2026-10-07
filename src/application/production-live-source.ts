import {
  type ChatGptLiveClient,
  type ChatGptLiveConversationSummary,
  type ChatGptLiveInventory,
} from "../acquisition/chatgpt-live-client.js";
import {
  attachmentLogicalIdentity,
} from "../domain/attachment-identity.js";
import {
  reconcileArchiveInventory,
  type ArchiveInventoryObservation,
  type ReconciledArchiveInventory,
} from "../domain/archive-inventory.js";
import {
  conversationIdentity,
  projectIdentity,
} from "../domain/identity.js";
import {
  assessOfficialExportIngestion,
  constrainStructuredSourceDiscovery,
} from "../ingest/source-trust.js";
import {
  paginationTerminationProven,
} from "../ingest/pagination-progress.js";
import type {
  OfficialExportAssetCatalogEntry,
  OfficialExportIngestionResult,
} from "../ingest/official-export.js";
import type {
  CanonicalIngestionCandidate,
  CanonicalIngestionDiagnostic,
} from "../ingest/canonical-candidate.js";
import {
  DEFAULT_RETRY_POLICY,
  RetryCoordinator,
  type RetryPolicy,
} from "../scheduler/retry-policy.js";
import {
  SYSTEM_REQUEST_TIMING_PORT,
} from "../scheduler/request-timing.js";
import {
  sha256Text,
} from "../shared/sha256.js";
import type {
  PreparedImportSource,
} from "../ui/selection-import.js";

export const PRODUCTION_LIVE_SOURCE_VERSION =
  "production-live-source-1" as const;

function failureHttpStatus(
  failure: unknown,
): number | null {
  if (
    typeof failure !== "object" ||
    failure === null ||
    !("status" in failure)
  ) {
    return null;
  }
  const value =
    (failure as { readonly status?: unknown })
      .status;
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 100 &&
    value <= 599
    ? value
    : null;
}

function failureErrorCode(
  failure: unknown,
): string | null {
  if (
    typeof failure === "object" &&
    failure !== null &&
    "code" in failure
  ) {
    const value =
      (failure as { readonly code?: unknown })
        .code;
    if (
      typeof value === "string" &&
      value.trim().length > 0
    ) {
      return value;
    }
  }
  return failure instanceof Error &&
    failure.name.trim().length > 0
    ? failure.name
    : null;
}

function failureMessage(
  failure: unknown,
): string | null {
  return failure instanceof Error
    ? failure.message
    : typeof failure === "object" &&
        failure !== null &&
        "message" in failure &&
        typeof (
          failure as {
            readonly message?: unknown;
          }
        ).message === "string"
      ? (
          failure as {
            readonly message: string;
          }
        ).message
      : null;
}

function uniqueConversationSummaries(
  inventory: ChatGptLiveInventory,
): readonly ChatGptLiveConversationSummary[] {
  const byId =
    new Map<string, ChatGptLiveConversationSummary>();
  for (
    const item of [
      ...inventory.general,
      ...inventory.archived,
      ...inventory.starred,
      ...Array.from(
        inventory.projectConversations.values(),
      ).flat(),
    ]
  ) {
    const existing =
      byId.get(item.id);
    byId.set(
      item.id,
      existing === undefined
        ? item
        : Object.freeze({
            ...existing,
            isArchived:
              existing.isArchived ||
              item.isArchived,
            isStarred:
              existing.isStarred ||
              item.isStarred,
            projectId:
              existing.projectId ??
              item.projectId,
          }),
    );
  }
  return Object.freeze(
    Array.from(byId.values()),
  );
}

export async function buildProductionLiveInventory(
  input: ChatGptLiveInventory,
): Promise<ReconciledArchiveInventory> {
  const observations:
    ArchiveInventoryObservation[] = [];

  for (const project of input.projects) {
    observations.push({
      kind: "project",
      identity:
        projectIdentity(
          project.id,
        ),
      displayName:
        project.name,
      metadata: {
        source:
          "chatgpt-live-web",
      },
    });
  }

  for (
    const conversation of
      uniqueConversationSummaries(
        input,
      )
  ) {
    const identity =
      conversationIdentity(
        conversation.id,
      );
    const project =
      conversation.projectId === null
        ? null
        : projectIdentity(
            conversation.projectId,
          );
    observations.push({
      kind: "conversation",
      identity,
      displayTitle:
        conversation.title,
      scope:
        project === null
          ? "general"
          : "projects",
      ...(project === null
        ? {}
        : {
            projectIdentity:
              project,
          }),
    });
    if (
      conversation.isArchived
    ) {
      observations.push({
        kind: "conversation",
        identity,
        displayTitle:
          conversation.title,
        scope: "archived",
        ...(project === null
          ? {}
          : {
              projectIdentity:
                project,
            }),
      });
    }
    if (
      conversation.isStarred
    ) {
      observations.push({
        kind: "conversation",
        identity,
        displayTitle:
          conversation.title,
        scope: "starred",
        ...(project === null
          ? {}
          : {
              projectIdentity:
                project,
            }),
      });
    }
  }

  return reconcileArchiveInventory(
    observations,
  );
}

function projectContextByConversation(
  inventory: ChatGptLiveInventory,
): ReadonlyMap<string, string> {
  const map =
    new Map<string, string>();
  for (
    const [
      projectId,
      conversations,
    ] of
      inventory.projectConversations
  ) {
    for (
      const conversation of
        conversations
    ) {
      map.set(
        conversation.id,
        projectId,
      );
    }
  }
  return map;
}

export async function prepareProductionLiveSource(
  input: {
    readonly client:
      ChatGptLiveClient;
    readonly inventory:
      ChatGptLiveInventory | null;
    readonly conversationIds:
      readonly string[];
    readonly retryPolicy?:
      RetryPolicy;
  },
): Promise<PreparedImportSource> {
  const projectByConversation =
    input.inventory === null
      ? new Map<string, string>()
      : projectContextByConversation(
          input.inventory,
        );
  const uniqueIds =
    Array.from(
      new Set(
        input.conversationIds.map(
          (value) =>
            value.trim(),
        ),
      ),
    ).filter(
      (value) =>
        value.length > 0,
    );
  const candidates:
    CanonicalIngestionCandidate[] =
    [];
  const diagnostics:
    CanonicalIngestionDiagnostic[] =
    [];
  const assetContext =
    new Map<
      string,
      {
        readonly conversationId:
          string;
        readonly projectId:
          string | null;
      }
    >();

  const retry =
    await new RetryCoordinator(
      input.retryPolicy ??
        DEFAULT_RETRY_POLICY,
      SYSTEM_REQUEST_TIMING_PORT,
    ).runBatch(
      uniqueIds.map((id) => {
        const projectId =
          projectByConversation.get(
            id,
          ) ?? null;
        return Object.freeze({
          id,
          execute: async () =>
            input.client
              .fetchCandidate(
                id,
                projectId,
              ),
        });
      }),
    );

  for (const item of retry.results) {
    if (
      item.state !==
        "SUCCEEDED" ||
      item.value === null
    ) {
      const httpStatus =
        failureHttpStatus(
          item.lastFailure,
        );
      const errorCode =
        failureErrorCode(
          item.lastFailure,
        );
      const lastMessage =
        failureMessage(
          item.lastFailure,
        );
      const deferred =
        item.state === "DEFERRED";
      diagnostics.push({
        code:
          deferred
            ? "LIVE_CONVERSATION_DEFERRED"
            : "LIVE_CONVERSATION_FETCH_FAILED",
        severity: "warning",
        detail:
          "live conversation " +
          item.id +
          " was not available after " +
          String(item.attempts) +
          " bounded attempt(s)" +
          (lastMessage === null
            ? ""
            : "; last failure: " +
              lastMessage) +
          "; existing accepted archive state must be preserved",
        sourcePath: item.id,
        attemptNumber:
          item.attempts,
        httpStatus,
        errorCode,
        retryState:
          deferred
            ? "deferred-after-bounded-retries"
            : "non-retryable-failure",
        retryEligible:
          deferred,
      });
      continue;
    }

    const candidate =
      item.value;
    candidates.push(
      candidate,
    );
    const projectId =
      projectByConversation.get(
        item.id,
      ) ?? null;
    for (
      const reference of
        candidate.assetReferences
    ) {
      if (
        reference.providerId ===
        null
      ) {
        continue;
      }
      assetContext.set(
        reference.providerId,
        {
          conversationId:
            item.id,
          projectId,
        },
      );
    }
  }

  const assetCatalog:
    OfficialExportAssetCatalogEntry[] =
    Array.from(
      assetContext.keys(),
    )
      .sort(
        (left, right) =>
          left.localeCompare(
            right,
          ),
      )
      .map((path) =>
        Object.freeze({
          path,
          uncompressedSize:
            null,
          compressedSize: null,
        }),
      );

  const sourceFingerprint =
    sha256Text(
      candidates
        .map(
          (candidate) =>
            candidate.rawSha256,
        )
        .sort(
          (left, right) =>
            left.localeCompare(
              right,
            ),
        )
        .join("\n"),
    );

  const result:
    OfficialExportIngestionResult =
    Object.freeze({
      sourceKind:
        "conversations-json",
      sourceRef:
        "chatgpt-web:signed-in-session",
      sourceSha256:
        sourceFingerprint,
      conversationShardPaths:
        Object.freeze([
          "live-provider",
        ]),
      candidates:
        Object.freeze(
          candidates,
        ),
      assetCatalog:
        Object.freeze(
          assetCatalog,
        ),
      diagnostics:
        Object.freeze(
          diagnostics,
        ),
    });

  const paginationRequired =
    input.inventory !== null;
  const paginationProofs =
    input.inventory?.paginationProofs ??
    Object.freeze([]);
  const paginationComplete =
    !paginationRequired ||
    (
      paginationProofs.length > 0 &&
      paginationProofs.every(
        paginationTerminationProven,
      )
    );
  const detailTerminationProven =
    retry.results.length ===
      uniqueIds.length &&
    retry.results.every(
      (item) =>
        item.state === "SUCCEEDED" &&
        item.value !== null,
    );
  const discovery =
    Object.freeze({
      inventoryComplete:
        input.inventory === null
          ? true
          : paginationComplete,
      paginationComplete,
      detailTerminationProven,
      detailCompleteConversationIds:
        Object.freeze(
          candidates.map(
            (candidate) =>
              String(
                candidate.identity.id,
              ),
          ),
        ),
      paginationRequired,
      paginationProofs:
        Object.freeze([
          ...paginationProofs,
        ]),
    });
  const assessment =
    constrainStructuredSourceDiscovery(
      assessOfficialExportIngestion(
        result,
      ),
      discovery,
    );
  const projection =
    Object.freeze({
      sourceKind:
        "chatgpt-live-web",
      sourceRef:
        result.sourceRef,
      candidateCount:
        result.candidates.length,
      assetCount:
        result.assetCatalog.length,
      trustClass:
        assessment.trustClass,
      completenessState:
        assessment.completenessState,
      authorityClass:
        assessment.authorityClass,
      eligibleForOrdinaryAcceptance:
        assessment.eligibleForOrdinaryAcceptance,
      verifiedCompleteClaimAllowed:
        assessment.verifiedCompleteClaimAllowed,
      diagnostics:
        Object.freeze(
          assessment.diagnostics.map(
            (diagnostic) =>
              Object.freeze({
                code:
                  diagnostic.code,
                severity:
                  diagnostic.severity,
                detail:
                  diagnostic.detail,
              }),
          ),
        ),
    });

  return Object.freeze({
    result,
    assessment,
    projection,
    discovery,
    async readEntryBytes(
      path: string,
      maxBytes: number,
    ): Promise<Uint8Array> {
      const context =
        assetContext.get(path);
      if (
        context === undefined
      ) {
        throw new Error(
          "live asset context is unavailable for " +
            path,
        );
      }
      const bytes =
        await input.client
          .downloadFile({
            fileId: path,
            conversationId:
              context.conversationId,
            projectId:
              context.projectId,
          });
      if (
        bytes.byteLength >
        maxBytes
      ) {
        throw new Error(
          "live asset exceeds configured production byte guard",
        );
      }
      return bytes;
    },
    async close():
      Promise<void> {},
  });
}

export async function buildLiveInventoryFromPreparedSource(
  source: PreparedImportSource,
): Promise<ReconciledArchiveInventory> {
  const observations:
    ArchiveInventoryObservation[] =
    [];
  for (
    const candidate of
      source.result.candidates
  ) {
    const raw =
      candidate.rawSource;
    const rawRecord =
      typeof raw === "object" &&
      raw !== null &&
      !Array.isArray(raw)
        ? raw as Readonly<
            Record<string, unknown>
          >
        : {};
    const projectId =
      typeof rawRecord.project_id ===
        "string" &&
      rawRecord.project_id.trim()
        .length > 0
        ? rawRecord.project_id
        : null;
    const identity =
      conversationIdentity(
        candidate.identity.id,
      );
    const project =
      projectId === null
        ? null
        : projectIdentity(
            projectId,
          );
    observations.push({
      kind: "conversation",
      identity,
      displayTitle:
        candidate.displayTitle,
      scope:
        project === null
          ? "general"
          : "projects",
      ...(project === null
        ? {}
        : {
            projectIdentity:
              project,
          }),
    });
    for (
      const reference of
        candidate.assetReferences
    ) {
      if (
        reference.providerId ===
        null
      ) {
        continue;
      }
      observations.push({
        kind:
          "conversation-attachment",
        identity:
          await attachmentLogicalIdentity({
            providerId:
              reference.providerId,
          }),
        conversationIdentity:
          identity,
        displayName:
          reference.displayName ??
          reference.providerId,
        mimeType:
          reference.mimeType,
      });
    }
  }
  return reconcileArchiveInventory(
    observations,
  );
}
