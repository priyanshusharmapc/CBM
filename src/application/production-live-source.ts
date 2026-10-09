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

function addConversationObservation(
  observations: ArchiveInventoryObservation[],
  conversation: ChatGptLiveConversationSummary,
  scope:
    | "general"
    | "projects"
    | "archived"
    | "starred",
  projectId: string | null,
): void {
  const identity =
    conversationIdentity(
      conversation.id,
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
      conversation.title,
    scope,
    ...(project === null
      ? {}
      : {
          projectIdentity:
            project,
        }),
  });
}

function addConversationStateObservations(
  observations: ArchiveInventoryObservation[],
  conversation: ChatGptLiveConversationSummary,
  projectId: string | null,
): void {
  if (conversation.isArchived) {
    addConversationObservation(
      observations,
      conversation,
      "archived",
      projectId,
    );
  }
  if (conversation.isStarred) {
    addConversationObservation(
      observations,
      conversation,
      "starred",
      projectId,
    );
  }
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

  for (const conversation of input.general) {
    addConversationObservation(
      observations,
      conversation,
      "general",
      null,
    );
    if (conversation.projectId !== null) {
      addConversationObservation(
        observations,
        conversation,
        "projects",
        conversation.projectId,
      );
    }
    addConversationStateObservations(
      observations,
      conversation,
      conversation.projectId,
    );
  }

  for (const conversation of input.archived) {
    addConversationObservation(
      observations,
      conversation,
      "archived",
      conversation.projectId,
    );
  }

  for (const conversation of input.starred) {
    addConversationObservation(
      observations,
      conversation,
      "starred",
      conversation.projectId,
    );
  }

  for (
    const [
      projectId,
      conversations,
    ] of
      input.projectConversations
  ) {
    for (const conversation of conversations) {
      addConversationObservation(
        observations,
        conversation,
        "projects",
        projectId,
      );
      addConversationStateObservations(
        observations,
        conversation,
        projectId,
      );
      if (
        conversation.projectId !== null &&
        conversation.projectId !== projectId
      ) {
        addConversationObservation(
          observations,
          conversation,
          "projects",
          conversation.projectId,
        );
        addConversationStateObservations(
          observations,
          conversation,
          conversation.projectId,
        );
      }
    }
  }

  return reconcileArchiveInventory(
    observations,
  );
}

function projectContextsByConversation(
  inventory: ChatGptLiveInventory,
): ReadonlyMap<string, readonly string[]> {
  const byConversation =
    new Map<string, Set<string>>();

  const addContext = (
    conversationId: string,
    projectId: string | null,
  ): void => {
    if (projectId === null) {
      return;
    }
    let contexts =
      byConversation.get(
        conversationId,
      );
    if (contexts === undefined) {
      contexts = new Set<string>();
      byConversation.set(
        conversationId,
        contexts,
      );
    }
    contexts.add(projectId);
  };

  for (
    const conversation of [
      ...inventory.general,
      ...inventory.archived,
      ...inventory.starred,
    ]
  ) {
    addContext(
      conversation.id,
      conversation.projectId,
    );
  }

  for (
    const [
      projectId,
      conversations,
    ] of
      inventory.projectConversations
  ) {
    for (const conversation of conversations) {
      addContext(
        conversation.id,
        projectId,
      );
      addContext(
        conversation.id,
        conversation.projectId,
      );
    }
  }

  return new Map(
    Array.from(
      byConversation.entries(),
      ([conversationId, contexts]) => [
        conversationId,
        Object.freeze(
          Array.from(contexts).sort(),
        ),
      ] as const,
    ),
  );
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
  const projectContexts =
    input.inventory === null
      ? new Map<
          string,
          readonly string[]
        >()
      : projectContextsByConversation(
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
  const assetContexts =
    new Map<
      string,
      Map<
        string,
        {
          readonly conversationId:
            string;
          readonly projectId:
            string | null;
        }
      >
    >();
  const ambiguousProjectIds =
    new Set<string>();

  for (const id of uniqueIds) {
    const contexts =
      projectContexts.get(id) ??
      Object.freeze([]);
    if (contexts.length <= 1) {
      continue;
    }
    ambiguousProjectIds.add(id);
    diagnostics.push({
      code:
        "LIVE_CONVERSATION_PROJECT_CONTEXT_AMBIGUOUS",
      severity: "error",
      detail:
        "live conversation " +
        id +
        " was observed in multiple Projects (" +
        contexts.join(", ") +
        "); provider detail acquisition is blocked until Project context is unambiguous",
      sourcePath: id,
      retryState:
        "non-retryable-failure",
      retryEligible: false,
    });
  }

  const retry =
    await new RetryCoordinator(
      input.retryPolicy ??
        DEFAULT_RETRY_POLICY,
      SYSTEM_REQUEST_TIMING_PORT,
    ).runBatch(
      uniqueIds
        .filter(
          (id) =>
            !ambiguousProjectIds.has(id),
        )
        .map((id) => {
          const contexts =
            projectContexts.get(id) ??
            Object.freeze([]);
          const projectId =
            contexts[0] ?? null;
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
      (
        projectContexts.get(
          item.id,
        ) ??
        Object.freeze([])
      )[0] ?? null;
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
      let contexts =
        assetContexts.get(
          reference.providerId,
        );
      if (contexts === undefined) {
        contexts = new Map();
        assetContexts.set(
          reference.providerId,
          contexts,
        );
      }
      contexts.set(
        item.id,
        Object.freeze({
          conversationId:
            item.id,
          projectId,
        }),
      );
    }
  }

  const assetCatalog:
    OfficialExportAssetCatalogEntry[] =
    Array.from(
      assetContexts.keys(),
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
      requestContext?: {
        readonly conversationId: string;
      },
    ): Promise<Uint8Array> {
      const contexts =
        assetContexts.get(path);
      if (
        contexts === undefined ||
        contexts.size === 0
      ) {
        throw new Error(
          "live asset context is unavailable for " +
            path,
        );
      }

      const requestedConversationId =
        requestContext?.conversationId
          .trim() ?? "";
      let context:
        | {
            readonly conversationId:
              string;
            readonly projectId:
              string | null;
          }
        | undefined;
      if (
        requestedConversationId.length > 0
      ) {
        context =
          contexts.get(
            requestedConversationId,
          );
        if (context === undefined) {
          throw new Error(
            "live asset context does not match conversation " +
              requestedConversationId +
              " for " +
              path,
          );
        }
      } else if (contexts.size === 1) {
        context =
          contexts.values().next()
            .value;
      } else {
        throw new Error(
          "live asset context is ambiguous for " +
            path +
            "; candidate conversation context is required",
        );
      }

      if (context === undefined) {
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
            maxBytes,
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
