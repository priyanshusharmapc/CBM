import { isTransientTransportFailure } from "../scheduler/retry-policy.js";
import { recordOperationalActivity } from "../logging/operational-activity.js";
import {
  liveRejectionOf,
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
  projectSourceIdentity,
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
import type {
  DeferredRetryController,
} from "./archive-workflows.js";

export const PRODUCTION_LIVE_SOURCE_VERSION =
  "production-live-source-1" as const;

export interface RejectedLiveConversationBody {
  readonly conversationId: string;
  readonly bytes: Uint8Array;
  readonly reasonCode: string;
  readonly reason: string;
}

const rejectedBodiesByResult =
  new WeakMap<
    OfficialExportIngestionResult,
    readonly RejectedLiveConversationBody[]
  >();

export function rejectedLiveConversationBodies(
  result: OfficialExportIngestionResult,
): readonly RejectedLiveConversationBody[] {
  return (
    rejectedBodiesByResult.get(result) ??
    Object.freeze([])
  );
}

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
    const identity =
      projectIdentity(project.id);
    observations.push({
      kind: "project",
      identity,
      displayName:
        project.name,
      metadata: {
        source:
          "chatgpt-live-web",
      },
    });
    for (
      const file of
        project.files ?? Object.freeze([])
    ) {
      observations.push({
        kind: "project-source",
        identity:
          projectSourceIdentity(
            file.id,
          ),
        projectIdentity:
          identity,
        displayName:
          file.name,
        ...(file.mimeType === null
          ? {}
          : {
              mimeType:
                file.mimeType,
            }),
      });
    }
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
    addConversationStateObservations(
      observations,
      conversation,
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
    addConversationStateObservations(
      observations,
      conversation,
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

type LiveAssetTransport =
  | {
      readonly kind: "file";
    }
  | {
      readonly kind: "sandbox";
      readonly messageId: string;
      readonly sandboxPath: string;
    }
  | {
      readonly kind:
        "sandbox-unavailable";
      readonly reason: string;
    };

function jsonRecord(
  value: unknown,
): Readonly<Record<string, unknown>> | null {
  return typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
    ? value as Readonly<
        Record<string, unknown>
      >
    : null;
}

function containsExactJsonString(
  value: unknown,
  expected: string,
): boolean {
  if (typeof value === "string") {
    return value === expected;
  }
  if (Array.isArray(value)) {
    return value.some((item) =>
      containsExactJsonString(
        item,
        expected,
      ),
    );
  }
  const record = jsonRecord(value);
  if (record === null) {
    return false;
  }
  return Object.values(record).some(
    (item) =>
      containsExactJsonString(
        item,
        expected,
      ),
  );
}

function sandboxMessageIds(
  candidate: CanonicalIngestionCandidate,
  sandboxPath: string,
): readonly string[] {
  const raw = jsonRecord(
    candidate.rawSource,
  );
  const mapping = jsonRecord(
    raw?.mapping,
  );
  if (mapping === null) {
    return Object.freeze([]);
  }

  const messageIds =
    new Set<string>();
  for (
    const [nodeId, nodeValue] of
      Object.entries(mapping)
  ) {
    const node =
      jsonRecord(nodeValue);
    const message =
      jsonRecord(node?.message);
    if (message === null) {
      continue;
    }
    if (
      !containsExactJsonString(
        message.content,
        sandboxPath,
      )
    ) {
      continue;
    }
    const rawMessageId =
      typeof message.id === "string"
        ? message.id.trim()
        : "";
    const messageId =
      rawMessageId.length > 0
        ? rawMessageId
        : nodeId.trim();
    if (messageId.length > 0) {
      messageIds.add(messageId);
    }
  }
  return Object.freeze(
    [...messageIds].sort(),
  );
}

function transportForReference(
  candidate: CanonicalIngestionCandidate,
  sourcePointer: string,
): LiveAssetTransport {
  if (!/^sandbox:/i.test(sourcePointer)) {
    return Object.freeze({
      kind: "file" as const,
    });
  }
  const messageIds =
    sandboxMessageIds(
      candidate,
      sourcePointer,
    );
  if (messageIds.length !== 1) {
    return Object.freeze({
      kind:
        "sandbox-unavailable" as const,
      reason:
        messageIds.length === 0
          ? "sandbox artifact message provenance is unavailable"
          : "sandbox artifact message provenance is ambiguous",
    });
  }
  return Object.freeze({
    kind: "sandbox" as const,
    messageId:
      messageIds[0]!,
    sandboxPath:
      sourcePointer,
  });
}

function rememberAssetLookup(
  lookups: Map<string, Set<string>>,
  path: string,
  sourcePointer: string,
): void {
  if (path.length === 0) {
    return;
  }
  let pointers =
    lookups.get(path);
  if (pointers === undefined) {
    pointers = new Set();
    lookups.set(path, pointers);
  }
  pointers.add(sourcePointer);
}

function sameTransport(
  left: LiveAssetTransport,
  right: LiveAssetTransport,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  if (
    left.kind === "sandbox" &&
    right.kind === "sandbox"
  ) {
    return (
      left.messageId ===
        right.messageId &&
      left.sandboxPath ===
        right.sandboxPath
    );
  }
  if (
    left.kind ===
      "sandbox-unavailable" &&
    right.kind ===
      "sandbox-unavailable"
  ) {
    return left.reason === right.reason;
  }
  return true;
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

function mergeProjectContexts(
  base: ReadonlyMap<string, readonly string[]>,
  extra:
    | ReadonlyMap<string, readonly string[]>
    | undefined,
): ReadonlyMap<string, readonly string[]> {
  if (extra === undefined || extra.size === 0) {
    return base;
  }
  const merged = new Map<string, Set<string>>();
  for (const source of [base, extra]) {
    for (const [id, contexts] of source) {
      const set = merged.get(id) ?? new Set<string>();
      for (const context of contexts) {
        set.add(context);
      }
      merged.set(id, set);
    }
  }
  return new Map(
    Array.from(merged, ([id, set]) => [
      id,
      Object.freeze(Array.from(set).sort()),
    ] as const),
  );
}

export async function prepareProductionLiveSource(
  input: {
    readonly client:
      ChatGptLiveClient;
    readonly inventory:
      ChatGptLiveInventory | null;
    /** Extra known Project contexts, merged with inventory-derived ones. */
    readonly knownProjectContexts?:
      ReadonlyMap<string, readonly string[]>;
    readonly conversationIds:
      readonly string[];
    readonly selectedAttachmentIds?:
      readonly string[];
    readonly retryPolicy?:
      RetryPolicy;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<PreparedImportSource> {
  const selectedAttachmentIds =
    input.selectedAttachmentIds ===
    undefined
      ? null
      : new Set(
          input.selectedAttachmentIds
            .map((value) =>
              value.trim(),
            )
            .filter(
              (value) =>
                value.length > 0,
            ),
        );
  const projectContexts =
    mergeProjectContexts(
      input.inventory === null
        ? new Map<
            string,
            readonly string[]
          >()
        : projectContextsByConversation(
            input.inventory,
          ),
      input.knownProjectContexts,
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
  const rejectedBodies:
    RejectedLiveConversationBody[] =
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
          readonly transport:
            LiveAssetTransport;
        }
      >
    >();
  const assetLookups =
    new Map<string, Set<string>>();
  const catalogPaths =
    new Set<string>();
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
      input.signal === undefined
        ? {}
        : {
            signal: input.signal,
          },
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
      // Round 6: transport failures (offline) carry an explicit code so the
      // progressive source can grant connectivity-recovery late rounds.
      const errorCode =
        item.state === "DEFERRED" &&
        isTransientTransportFailure(item.lastFailure)
          ? NETWORK_UNAVAILABLE_ERROR_CODE
          : failureErrorCode(
              item.lastFailure,
            );
      const lastMessage =
        failureMessage(
          item.lastFailure,
        );
      const deferred =
        item.state === "DEFERRED";
      const rejected =
        liveRejectionOf(
          item.lastFailure,
        );
      if (rejected !== null) {
        rejectedBodies.push(
          Object.freeze({
            conversationId: item.id,
            bytes: rejected.bytes,
            reasonCode:
              rejected.reasonCode,
            reason: rejected.reason,
          }),
        );
      }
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
    const selectedCandidate =
      selectedAttachmentIds ===
      null
        ? candidate
        : Object.freeze({
            ...candidate,
            assetReferences:
              Object.freeze(
                candidate
                  .assetReferences
                  .filter(
                    (reference) =>
                      reference
                        .providerId !==
                        null &&
                      selectedAttachmentIds
                        .has(
                          "provider:" +
                            reference
                              .providerId,
                        ),
                  ),
              ),
          });
    candidates.push(
      selectedCandidate,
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
        selectedCandidate.assetReferences
    ) {
      if (
        reference.providerId ===
        null
      ) {
        continue;
      }
      const sourcePointer =
        reference.sourcePointer;
      let contexts =
        assetContexts.get(
          sourcePointer,
        );
      if (contexts === undefined) {
        contexts = new Map();
        assetContexts.set(
          sourcePointer,
          contexts,
        );
      }
      const downloadPath =
        reference.sourceEntryPath ??
        reference.providerId;
      rememberAssetLookup(
        assetLookups,
        sourcePointer,
        sourcePointer,
      );
      rememberAssetLookup(
        assetLookups,
        downloadPath,
        sourcePointer,
      );
      if (
        reference.providerId !==
        downloadPath
      ) {
        rememberAssetLookup(
          assetLookups,
          reference.providerId,
          sourcePointer,
        );
      }
      catalogPaths.add(
        downloadPath,
      );
      const transport =
        transportForReference(
          candidate,
          sourcePointer,
        );
      const existing =
        contexts.get(item.id);
      contexts.set(
        item.id,
        existing === undefined ||
          sameTransport(
            existing.transport,
            transport,
          )
          ? Object.freeze({
              conversationId:
                item.id,
              projectId,
              transport,
            })
          : Object.freeze({
              conversationId:
                item.id,
              projectId,
              transport:
                Object.freeze({
                  kind:
                    "sandbox-unavailable" as const,
                  reason:
                    "multiple incompatible asset transports share the same provider identity",
                }),
            }),
      );
    }
  }

  const assetCatalog:
    OfficialExportAssetCatalogEntry[] =
    Array.from(
      catalogPaths,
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
  rejectedBodiesByResult.set(
    result,
    Object.freeze(rejectedBodies),
  );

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
      const pointers =
        assetLookups.get(path);
      if (
        pointers === undefined ||
        pointers.size === 0
      ) {
        throw new Error(
          "live asset context is unavailable for " +
            path,
        );
      }
      const requestedConversationId =
        requestContext?.conversationId
          .trim() ?? "";
      let contexts =
        pointers.size === 1
          ? assetContexts.get(
              [...pointers][0]!,
            )
          : undefined;
      if (
        contexts === undefined &&
        requestedConversationId.length > 0
      ) {
        const matched = [...pointers]
          .filter((pointer) =>
            assetContexts
              .get(pointer)
              ?.has(
                requestedConversationId,
              ),
          );
        if (matched.length === 1) {
          contexts =
            assetContexts.get(
              matched[0]!,
            );
        }
      }
      if (
        pointers.size > 1 &&
        contexts === undefined
      ) {
        throw new Error(
          "live asset context is ambiguous for " +
            path +
            "; candidate conversation context is required",
        );
      }
      if (
        contexts === undefined ||
        contexts.size === 0
      ) {
        throw new Error(
          "live asset context is unavailable for " +
            path,
        );
      }

      let context:
        | {
            readonly conversationId:
              string;
            readonly projectId:
              string | null;
            readonly transport:
              LiveAssetTransport;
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

      if (
        context.transport.kind ===
        "sandbox-unavailable"
      ) {
        throw new Error(
          context.transport.reason +
            " for " +
            path,
        );
      }

      const bytes =
        context.transport.kind ===
        "sandbox"
          ? await input.client
              .downloadSandboxArtifact({
                conversationId:
                  context.conversationId,
                messageId:
                  context.transport
                    .messageId,
                sandboxPath:
                  context.transport
                    .sandboxPath,
                projectId:
                  context.projectId,
                maxBytes,
              })
          : await input.client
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
    retain(): () => Promise<void> {
      let released = false;
      return async (): Promise<void> => {
        if (released) {
          return;
        }
        released = true;
      };
    },
    async close():
      Promise<void> {},
  });
}

export interface ProgressiveProductionLiveSourceSnapshot {
  readonly totalConversationCount: number;
  readonly startedConversationCount: number;
  readonly settledConversationCount: number;
  readonly failedAcquisitionCount: number;
  readonly activeLeaseCount: number;
  readonly retainedCandidateCount: number;
  readonly peakRetainedCandidateCount: number;
}

export interface ProgressiveProductionLiveSourceLease {
  readonly conversationId: string;
  readonly source: PreparedImportSource;
  release(): Promise<void>;
}

export interface ProgressiveProductionLiveSource {
  readonly sourceRef: "chatgpt-web:signed-in-session";
  readonly conversationIds: readonly string[];
  readonly deferredRetryController:
    DeferredRetryController;
  acquireConversation(
    conversationId: string,
  ): Promise<ProgressiveProductionLiveSourceLease>;
  snapshot(): ProgressiveProductionLiveSourceSnapshot;
  completionAssessment(): {
    readonly trustClass:
      | "structured-complete"
      | "structured-partial";
    readonly completenessState:
      | "COMPLETE"
      | "PARTIAL";
  };
}

type ProgressiveConversationSourcePreparer = (
  conversationId: string,
) => Promise<PreparedImportSource>;

export const NETWORK_UNAVAILABLE_ERROR_CODE = "NETWORK_UNAVAILABLE";
/** Extra late rounds allowed only for network/offline deferrals. */
export const MAX_NETWORK_RECOVERY_ROUNDS = 3;

export interface LateRetryConnectivityPort {
  isOnline(): boolean;
  /** Resolves true when online, false on timeout or abort. */
  waitForOnline(
    signal: AbortSignal | undefined,
    timeoutMs: number,
  ): Promise<boolean>;
  readonly maxWaitMs: number;
}

export function createWindowConnectivityPort(
  windowValue: Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout"> & {
    readonly navigator: { readonly onLine?: boolean };
  },
  maxWaitMs = 120_000,
): LateRetryConnectivityPort {
  return Object.freeze({
    maxWaitMs,
    isOnline: () => windowValue.navigator.onLine !== false,
    waitForOnline(signal: AbortSignal | undefined, timeoutMs: number): Promise<boolean> {
      if (windowValue.navigator.onLine !== false) return Promise.resolve(true);
      if (signal?.aborted) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        let done = false;
        const finish = (value: boolean) => {
          if (done) return;
          done = true;
          windowValue.removeEventListener("online", onOnline);
          signal?.removeEventListener("abort", onAbort);
          windowValue.clearTimeout(timer);
          resolve(value);
        };
        const onOnline = () => finish(true);
        const onAbort = () => finish(false);
        const timer = windowValue.setTimeout(() => finish(windowValue.navigator.onLine !== false), timeoutMs);
        windowValue.addEventListener("online", onOnline);
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    },
  });
}

export function createProgressiveProductionLiveSource(
  input: {
    readonly client:
      ChatGptLiveClient;
    readonly inventory:
      ChatGptLiveInventory;
    readonly conversationIds:
      readonly string[];
    readonly selectedAttachmentIds?:
      readonly string[];
    readonly retryPolicy?:
      RetryPolicy;
    readonly signal?: AbortSignal | undefined;
    readonly prepareConversationSource?:
      ProgressiveConversationSourcePreparer;
    /**
     * Round 5 (AUD-007 + offline): before a late retry round, wait (bounded,
     * abort-aware) for connectivity to return so deferred network failures
     * are retried once the browser is back online instead of burning the
     * round while still offline.
     */
    readonly connectivity?: LateRetryConnectivityPort;
  },
): ProgressiveProductionLiveSource {
  const conversationIds =
    Object.freeze(
      Array.from(
        new Set(
          input.conversationIds
            .map((value) =>
              value.trim(),
            )
            .filter(
              (value) =>
                value.length > 0,
            ),
        ),
      ).sort(
        (left, right) =>
          left.localeCompare(right),
      ),
    );
  if (conversationIds.length === 0) {
    throw new TypeError(
      "progressive live source requires at least one conversation",
    );
  }

  const allowed =
    new Set(conversationIds);
  const settled =
    new Set<string>();
  const deferred =
    new Set<string>();
  const networkDeferred =
    new Set<string>();
  let active:
    | {
        readonly conversationId: string;
        readonly candidateCount: number;
      }
    | null = null;
  let startedConversationCount = 0;
  let failedAcquisitionCount = 0;
  let peakRetainedCandidateCount = 0;
  let degraded = false;
  const baseRetryPolicy =
    input.retryPolicy ??
    DEFAULT_RETRY_POLICY;
  const lateRetryCoordinator =
    new RetryCoordinator(
      baseRetryPolicy,
      SYSTEM_REQUEST_TIMING_PORT,
    );
  let networkRecoveryRoundsGranted = 0;
  const deferredRetryController:
    DeferredRetryController = Object.freeze({
      maxRounds:
        baseRetryPolicy.lateRetryRounds,
      canRetry(): boolean {
        return !input.signal?.aborted;
      },
      grantNetworkRecoveryRound(): boolean {
        if (
          input.signal?.aborted === true ||
          networkRecoveryRoundsGranted >= MAX_NETWORK_RECOVERY_ROUNDS
        ) {
          return false;
        }
        const pendingNetwork = [...deferred].some((id) =>
          networkDeferred.has(id),
        );
        if (!pendingNetwork) {
          return false;
        }
        networkRecoveryRoundsGranted += 1;
        recordOperationalActivity({
          category: "api",
          eventType: "retry.network-recovery-round-granted",
          severity: "warn",
          message:
            "Deferred work remains because of network/offline failures; one more bounded late round is granted after connectivity returns.",
          data: Object.freeze({
            networkRecoveryRound: networkRecoveryRoundsGranted,
            maxNetworkRecoveryRounds: MAX_NETWORK_RECOVERY_ROUNDS,
          }),
        });
        return true;
      },
      async beforeRound(
        round: number,
      ): Promise<void> {
        if (
          round < 1 ||
          round >
            baseRetryPolicy.lateRetryRounds +
              networkRecoveryRoundsGranted
        ) {
          throw new RangeError(
            "late retry round is outside the configured policy",
          );
        }
        const connectivity = input.connectivity;
        const onlineAtRoundStart =
          connectivity === undefined
            ? null
            : connectivity.isOnline();
        // Round 7: always record the connectivity check so Activity shows
        // why a late/network-recovery round did or did not wait.
        recordOperationalActivity({
          category: "api",
          eventType:
            "retry.late-round-connectivity-check",
          severity: "info",
          message:
            onlineAtRoundStart === false
              ? "Late retry round: browser reports offline; waiting for connectivity."
              : "Late retry round: browser reports online; retrying deferred conversations after the late-retry delay.",
          data: Object.freeze({
            round,
            online: onlineAtRoundStart,
            networkDeferred:
              networkDeferred.size,
            networkRecoveryRoundsGranted,
          }),
        });
        if (
          connectivity !== undefined &&
          onlineAtRoundStart === false
        ) {
          recordOperationalActivity({
            category: "api",
            eventType: "retry.waiting-for-connectivity",
            severity: "warn",
            message:
              "Browser is offline; the late retry round waits for connectivity (bounded) before retrying deferred conversations.",
            data: Object.freeze({
              round,
              maxWaitMs: connectivity.maxWaitMs,
            }),
          });
          const online = await connectivity.waitForOnline(
            input.signal,
            connectivity.maxWaitMs,
          );
          recordOperationalActivity({
            category: "api",
            eventType: online
              ? "retry.connectivity-restored"
              : "retry.connectivity-wait-expired",
            severity: online ? "info" : "warn",
            message: online
              ? "Connectivity restored; running the late retry round."
              : "Still offline after the bounded wait; the late retry round runs and unresolved items stay deferred (use Retry now later).",
            data: Object.freeze({ round }),
          });
        }
        await lateRetryCoordinator
          .waitBeforeLateRound(
            input.signal,
          );
      },
    });

  const sourceRetryEligible = (
    source: PreparedImportSource,
    conversationId: string,
  ): boolean =>
    source.result.diagnostics.some(
      (diagnostic) =>
        diagnostic.sourcePath ===
          conversationId &&
        diagnostic.retryEligible === true,
    );

  const prepareConversation =
    input.prepareConversationSource !== undefined
      ? async (
          conversationId: string,
          _lateRetry: boolean,
        ): Promise<PreparedImportSource> =>
          input.prepareConversationSource!(
            conversationId,
          )
      : async (
          conversationId: string,
          lateRetry: boolean,
        ): Promise<PreparedImportSource> =>
          prepareProductionLiveSource({
        client: input.client,
        inventory: input.inventory,
        conversationIds:
          Object.freeze([
            conversationId,
          ]),
        ...(input.selectedAttachmentIds ===
        undefined
          ? {}
          : {
              selectedAttachmentIds:
                input.selectedAttachmentIds,
            }),
        retryPolicy: Object.freeze({
          ...baseRetryPolicy,
          immediateRetryCount: lateRetry
            ? 0
            : baseRetryPolicy.immediateRetryCount,
          lateRetryRounds: 0,
        }),
        ...(input.signal === undefined
          ? {}
          : {
              signal: input.signal,
            }),
          });

  return Object.freeze({
    sourceRef:
      "chatgpt-web:signed-in-session" as const,
    conversationIds,
    deferredRetryController,
    async acquireConversation(
      rawConversationId: string,
    ): Promise<ProgressiveProductionLiveSourceLease> {
      const conversationId =
        rawConversationId.trim();
      if (
        !allowed.has(
          conversationId,
        )
      ) {
        throw new Error(
          "progressive live source received an out-of-scope conversation: " +
            conversationId,
        );
      }
      const lateRetry =
        deferred.has(conversationId);
      if (
        settled.has(conversationId) &&
        !lateRetry
      ) {
        throw new Error(
          "progressive live source cannot reacquire an already settled conversation: " +
            conversationId,
        );
      }
      if (lateRetry) {
        deferred.delete(conversationId);
      }
      if (active !== null) {
        throw new Error(
          "progressive live source working-set limit is one active conversation",
        );
      }

      startedConversationCount += 1;
      let source:
        PreparedImportSource;
      try {
        source =
          await prepareConversation(
            conversationId,
            lateRetry,
          );
      } catch (error) {
        const retryEligible =
          typeof error === "object" &&
          error !== null &&
          "retryEligible" in error &&
          (error as {
            readonly retryEligible?: unknown;
          }).retryEligible === true;
        if (
          lateRetry &&
          retryEligible &&
          !input.signal?.aborted
        ) {
          deferred.add(conversationId);
        } else if (lateRetry) {
          failedAcquisitionCount += 1;
          degraded = true;
          settled.add(conversationId);
        } else {
          deferred.add(conversationId);
        }
        throw error;
      }

      const candidateCount =
        source.result.candidates.length;
      const candidate =
        source.result.candidates[0];
      const retryEligible =
        sourceRetryEligible(
          source,
          conversationId,
        );
      if (
        source.result.diagnostics.some(
          (diagnostic) =>
            diagnostic.sourcePath === conversationId &&
            diagnostic.errorCode === NETWORK_UNAVAILABLE_ERROR_CODE,
        )
      ) {
        networkDeferred.add(conversationId);
      } else {
        networkDeferred.delete(conversationId);
      }
      if (
        candidateCount > 1 ||
        (
          candidate !== undefined &&
          String(
            candidate.identity.id,
          ) !== conversationId
        )
      ) {
        await source.close();
        if (
          lateRetry &&
          retryEligible &&
          !input.signal?.aborted
        ) {
          deferred.add(conversationId);
        } else if (lateRetry) {
          failedAcquisitionCount += 1;
          degraded = true;
          settled.add(conversationId);
        } else {
          deferred.add(conversationId);
        }
        throw new Error(
          "progressive live source preparer violated the one-conversation working-set contract",
        );
      }

      active = Object.freeze({
        conversationId,
        candidateCount,
      });
      peakRetainedCandidateCount =
        Math.max(
          peakRetainedCandidateCount,
          candidateCount,
        );
      let released = false;

      return Object.freeze({
        conversationId,
        source,
        async release():
          Promise<void> {
          if (released) {
            return;
          }
          released = true;
          try {
            await source.close();
          } finally {
            const completeSource =
              source.assessment
                .trustClass ===
                "structured-complete" &&
              source.assessment
                .completenessState ===
                "COMPLETE";
            if (completeSource) {
              settled.add(conversationId);
            } else if (
              lateRetry &&
              retryEligible &&
              !input.signal?.aborted
            ) {
              deferred.add(conversationId);
            } else if (lateRetry) {
              failedAcquisitionCount += 1;
              degraded = true;
              settled.add(conversationId);
            } else if (retryEligible) {
              deferred.add(conversationId);
            } else {
              failedAcquisitionCount += 1;
              degraded = true;
              settled.add(conversationId);
            }
            active = null;
          }
        },
      });
    },
    snapshot():
      ProgressiveProductionLiveSourceSnapshot {
      return Object.freeze({
        totalConversationCount:
          conversationIds.length,
        startedConversationCount,
        settledConversationCount:
          settled.size,
        failedAcquisitionCount,
        activeLeaseCount:
          active === null
            ? 0
            : 1,
        retainedCandidateCount:
          active?.candidateCount ??
          0,
        peakRetainedCandidateCount,
      });
    },
    completionAssessment() {
      const complete =
        !degraded &&
        failedAcquisitionCount === 0 &&
        settled.size ===
          conversationIds.length;
      return Object.freeze(
        complete
          ? {
              trustClass:
                "structured-complete" as const,
              completenessState:
                "COMPLETE" as const,
            }
          : {
              trustClass:
                "structured-partial" as const,
              completenessState:
                "PARTIAL" as const,
            },
      );
    },
  });
}

function preparedSourceString(
  value: unknown,
): string | null {
  return typeof value === "string" &&
    value.trim().length > 0
    ? value
    : null;
}

function preparedSourceFlag(
  value: unknown,
): boolean {
  return value === true;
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
      preparedSourceString(
        rawRecord.project_id,
      ) ??
      preparedSourceString(
        rawRecord.gizmo_id,
      );
    const projectName =
      preparedSourceString(
        rawRecord.project_name,
      ) ?? projectId;
    const identity =
      conversationIdentity(
        candidate.identity.id,
      );
    const archived =
      preparedSourceFlag(
        rawRecord.is_archived,
      );
    const starred =
      preparedSourceFlag(
        rawRecord.is_starred,
      );
    if (
      projectId !== null &&
      projectName !== null
    ) {
      const project =
        projectIdentity(projectId);
      observations.push({
        kind: "project",
        identity: project,
        displayName:
          projectName,
        metadata: {
          source:
            "chatgpt-live-web",
        },
      });
      observations.push({
        kind: "conversation",
        identity,
        displayTitle:
          candidate.displayTitle,
        scope: "projects",
        projectIdentity:
          project,
      });
      if (archived) {
        observations.push({
          kind: "conversation",
          identity,
          displayTitle:
            candidate.displayTitle,
          scope: "archived",
          projectIdentity:
            project,
        });
      }
      if (starred) {
        observations.push({
          kind: "conversation",
          identity,
          displayTitle:
            candidate.displayTitle,
          scope: "starred",
          projectIdentity:
            project,
        });
      }
    } else if (!archived) {
      observations.push({
        kind: "conversation",
        identity,
        displayTitle:
          candidate.displayTitle,
        scope: "general",
      });
    }
    if (
      projectId === null &&
      archived
    ) {
      observations.push({
        kind: "conversation",
        identity,
        displayTitle:
          candidate.displayTitle,
        scope: "archived",
      });
    }
    if (
      projectId === null &&
      starred
    ) {
      observations.push({
        kind: "conversation",
        identity,
        displayTitle:
          candidate.displayTitle,
        scope: "starred",
      });
    }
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
