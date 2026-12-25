import type {
  RenderAssetEvidence,
  RenderPresentation,
} from "../render/presentation.js";
import { PRODUCT_BUILD_ID } from "../shared/build-info.js";
import {
  resolveAttachmentMediaNaming,
} from "../archive/media-type-sniff.js";
import {
  CANONICAL_ARCHIVE_AUTHORITY,
  type CanonicalArchiveObjectEnginePort,
  type CanonicalArchiveObjectRequest,
  type CanonicalArchiveObjectResult,
} from "./archive-workflows.js";
import type {
  ProductionArchiveRuntime,
} from "./production-archive-runtime.js";
import {
  allRequiredVerificationPassed,
  buildDownstreamVerificationArtifact,
  candidateVerificationEvidenceIds,
  createCandidateDerivativeIndexBinding,
  executeInPlaceOutputFormatRefresh,
  verifyCandidateDerivatives,
  type CandidateVerificationBundle,
} from "./downstream-regeneration.js";
import { outputFormatNeedsRefresh } from "../domain/output-format-version.js";
import { buildAcceptedOutputBaseline } from "./output-format-refresh.js";
import { FULL_FIDELITY_DOCX_FILENAME } from "../render/structural-docx.js";
import {
  inspectConversationTransactionRecoveryHealth,
  markConversationTransactionVerified,
  prepareConversationTransaction,
  promoteConversationTransaction,
  reconcileConversationTransactionRecovery,
  stageConversationTransactionArtifacts,
  stageConversationTransactionIndex,
  type ConversationTransactionPreparation,
  type ConversationTransactionRecoveryHealth,
} from "../archive/conversation-transaction.js";
import {
  finalizeAcceptedRawRetention,
} from "../archive/revision-retention.js";
import {
  COLLISION_DECISION_WINDOW_MS,
  classifyCollisionRequest,
  openCollisionDecisionWindow,
  resolveCollisionAfterTimeout,
  resolveCollisionManually,
  type CollisionDecisionWindow,
  type CollisionResolutionRecord,
} from "../archive/collision-resolver.js";
import {
  createAcceptedAttachmentIndexBinding,
  type AcceptedAttachmentIndexBinding,
} from "../archive/attachment-store.js";
import {
  ArchivePathPlanningError,
  archivePathEquivalenceKey,
  assertArchiveRelativePathFits,
  generatedAttachmentFilename,
  attachmentStoredNameForCopy,
  planArchiveLayout,
  planConversationAttachmentPath,
  REJECTED_CANDIDATES_DIRECTORY,
  type PlannedCanonicalPathOwner,
} from "../archive/path-planner.js";
import {
  conversationIdentity,
  producerProvenance,
  projectIdentity,
  type CanonicalIdentity,
} from "../domain/identity.js";
import type {
  NormalizedAssetReference,
  NormalizedContentBlock,
  NormalizedConversation,
} from "../domain/normalized-content.js";
import {
  compareCanonicalCandidates,
  type AcceptedSourceComparisonState,
  type CandidateComparisonResult,
} from "../ingest/candidate-comparison.js";
import {
  verifyCanonicalIngestionCandidate,
  type CanonicalIngestionAssetReference,
  type CanonicalIngestionCandidate,
} from "../ingest/canonical-candidate.js";
import type {
  OfficialExportIngestionResult,
} from "../ingest/official-export.js";
import {
  assessOfficialExportIngestion,
  constrainStructuredSourceDiscovery,
  withIndependentVerification,
  type SourceCompletenessState,
  type SourceTrustAssessment,
  type SourceTrustClass,
} from "../ingest/source-trust.js";
import type {
  PaginationProof,
} from "../ingest/pagination-progress.js";
import {
  assertAcceptableRawConversationBytes,
  baselineArtifact,
  buildRawNormalizedBaseline,
  createBaselineTransactionPreparation,
  RAW_CONVERSATION_FILENAME,
  rejectedCandidateManifestBytes,
  reopenNormalizedBaseline,
  reopenRawBaseline,
  RawNormalizedBaselineError,
  type RawBaselineSource,
  type RawNormalizedBaseline,
} from "../render/raw-normalized-baseline.js";
import {
  rejectedLiveConversationBodies,
} from "./production-live-source.js";
import {
  projectHumanReadablePath,
} from "../render/human-readable-path.js";
import type {
  ProductionConversationAttachmentEvidence,
} from "../index/production-operations.js";
import {
  sha256Bytes,
  sha256Text,
} from "../shared/sha256.js";
import type {
  LocalProcessingPool,
} from "../workers/local-processing-pool.js";
import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import type {
  CoreSourceCompletenessInput,
} from "../verify/core-source-output-verifier.js";

export const PRODUCTION_CANONICAL_ENGINE_VERSION =
  "production-canonical-engine-1" as const;

const SOURCE_TRUST_CLASSES =
  new Set<SourceTrustClass>([
    "structured-complete",
    "structured-partial",
    "dom-fallback",
    "manual-recovery",
    "unknown",
  ]);
const COMPLETENESS_STATES =
  new Set<SourceCompletenessState>([
    "COMPLETE",
    "PARTIAL",
    "UNKNOWN",
  ]);

const MAX_PRODUCTION_ATTACHMENT_BYTES =
  512 * 1024 * 1024;

export interface ProductionCanonicalSource {
  readonly result:
    OfficialExportIngestionResult;
  readonly assessment:
    SourceTrustAssessment;
  readonly discovery: {
    readonly inventoryComplete: boolean;
    readonly paginationComplete: boolean;
    readonly detailTerminationProven: boolean;
    readonly detailCompleteConversationIds:
      readonly string[];
    readonly paginationRequired: boolean;
    readonly paginationProofs:
      readonly PaginationProof[];
  };
  readEntryBytes(
    path: string,
    maxBytes: number,
    context?: {
      readonly conversationId: string;
    },
  ): Promise<Uint8Array>;
}

export interface ProductionCollisionDecisionRequest {
  readonly objectKind:
    | "project"
    | "conversation";
  readonly displayName: string;
  readonly window:
    CollisionDecisionWindow;
}

export interface ProductionCollisionDecisionPort {
  decide(
    request:
      ProductionCollisionDecisionRequest,
  ): Promise<number | null>;
}

export interface ProductionCanonicalEngineOptions {
  readonly runtime:
    ProductionArchiveRuntime;
  readonly source:
    ProductionCanonicalSource | null;
  readonly now: () => string;
  readonly nowMs?: () => number;
  readonly sleep?: (
    milliseconds: number,
  ) => Promise<void>;
  readonly collisionDecision?:
    ProductionCollisionDecisionPort;
  readonly localProcessingPool?:
    LocalProcessingPool;
}

export class ProductionCanonicalEngineError
  extends Error {
  readonly code:
    | "SOURCE_REQUIRED"
    | "SOURCE_CONVERSATION_MISSING"
    | "ACCEPTED_STATE_CORRUPT"
    | "TRUE_COLLISION"
    | "ASSET_SOURCE_UNRESOLVED"
    | "ASSET_TOO_LARGE"
    | "ASSET_HASH_DRIFT"
    | "IDENTICAL_RAW_LOCATION_MISMATCH"
    | "SAME_RAW_CHANGED_REVISION";

  constructor(
    code: ProductionCanonicalEngineError["code"],
    message: string,
  ) {
    super(message);
    this.name =
      "ProductionCanonicalEngineError";
    this.code = code;
  }
}

interface CandidateLocation {
  readonly conversationRoot: string;
  readonly conversationRelpath: string;
  readonly sourceScope:
    "general" | "projects";
  readonly projectId: string | null;
  readonly projectDisplayName: string | null;
  readonly projectCanonicalRelpath: string | null;
}

interface PreparedProductionAttachmentArtifact {
  readonly targetPath: string;
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

interface PreparedProductionAttachments {
  /**
   * BUG-R9-07/08: stored-file evidence for the transcripts, keyed by provider
   * id and by source pointer; relpaths are relative to the conversation
   * folder (where Conversation.md lives).
   */
  readonly evidence?: ReadonlyMap<string, RenderAssetEvidence>;
  readonly bindings:
    readonly AcceptedAttachmentIndexBinding[];
  readonly artifacts:
    readonly PreparedProductionAttachmentArtifact[];
  readonly newAssetIds:
    readonly string[];
}


/**
 * Identical Raw SHA with attachment identities absent from the accepted
 * attachment index is incomplete prior ingest (e.g. harvest gap that wrote
 * Raw while skipping binaries), not index corruption. Complete the missing
 * binaries via enrichment/repair (REQ-DATA-014 eventually-complete assets).
 */
export function identicalRawAttachmentGapAction(
  newAssetIds: readonly string[],
): "skip-unchanged" | "complete-missing-attachments" {
  return newAssetIds.length > 0
    ? "complete-missing-attachments"
    : "skip-unchanged";
}

/**
 * BUG-R8-11: after T018 comparison, decide how an identical-Raw candidate
 * with attachment identities missing from the accepted index is committed.
 *
 * T007 forbids an accepted *changed* revision whose Raw hash is unchanged
 * ("accepted changed revision must change the Raw hash"), so the R8-10
 * fall-through must never reach changed-revision acceptance. Completing the
 * missing binaries is safe enrichment of the EXISTING current revision:
 * attachment rows + files are added; Raw, revision number and ledger are kept.
 * A T018 reject/hold still wins (accepted state preserved).
 */
export type IdenticalRawAttachmentRoute =
  | "not-identical-raw"
  | "skip-unchanged"
  | "complete-attachments-current-revision"
  | "preserve-accepted";

/**
 * Exhaustive post-comparison route for a candidate against an accepted
 * conversation. One decision point; first match wins:
 *
 *  1. T018 REJECT/HOLD always preserves accepted state (any Raw, any assets).
 *  2. Stored Raw unchanged + missing assets -> complete assets in place.
 *  3. Stored Raw unchanged, nothing missing -> UNCHANGED (even when T018 said
 *     PROCEED_*; the caller emits RAW_UNCHANGED_PROCEED_SUPPRESSED).
 *  4. SKIP_IDENTICAL + missing assets -> complete assets in place.
 *  5. SKIP_IDENTICAL -> UNCHANGED.
 *  6. PROCEED_INCREMENT/REPAIR with changed Raw -> changed-revision commit.
 *
 * T007 forbids a changed revision with an unchanged Raw hash, so
 * `commit-changed` is never returned when `storedRawUnchanged` is true.
 */
export type SameRawRoute =
  | "preserve-accepted"
  | "complete-attachments-current-revision"
  | "skip-unchanged"
  | "commit-changed";

export function sameRawRoute(input: {
  readonly storedRawUnchanged: boolean;
  readonly newAssetIds: readonly string[];
  readonly comparisonDisposition:
    CandidateComparisonResult["disposition"];
}): SameRawRoute {
  const missingAssets =
    identicalRawAttachmentGapAction(
      input.newAssetIds,
    ) === "complete-missing-attachments";
  const disposition =
    input.comparisonDisposition;
  if (
    disposition ===
      "REJECT_PRESERVE_ACCEPTED" ||
    disposition === "HOLD_UNCERTAIN"
  ) {
    return "preserve-accepted";
  }
  if (input.storedRawUnchanged) {
    return missingAssets
      ? "complete-attachments-current-revision"
      : "skip-unchanged";
  }
  if (disposition === "SKIP_IDENTICAL") {
    return missingAssets
      ? "complete-attachments-current-revision"
      : "skip-unchanged";
  }
  if (
    disposition === "PROCEED_INCREMENT" ||
    disposition === "PROCEED_REPAIR"
  ) {
    return "commit-changed";
  }
  return assertNeverDisposition(disposition);
}

function assertNeverDisposition(
  value: never,
): never {
  throw new ProductionCanonicalEngineError(
    "ACCEPTED_STATE_CORRUPT",
    "unhandled comparison disposition " +
      String(value),
  );
}

/**
 * Legacy BUG-R8-11 view of {@link sameRawRoute}: only meaningful for an
 * identical-Raw candidate.
 */
export function identicalRawAttachmentRoute(input: {
  readonly rawUnchanged: boolean;
  readonly newAssetIds: readonly string[];
  readonly comparisonDisposition:
    CandidateComparisonResult["disposition"];
}): IdenticalRawAttachmentRoute {
  if (!input.rawUnchanged) {
    return "not-identical-raw";
  }
  const route = sameRawRoute({
    storedRawUnchanged: true,
    newAssetIds: input.newAssetIds,
    comparisonDisposition:
      input.comparisonDisposition,
  });
  if (route === "commit-changed") {
    throw new ProductionCanonicalEngineError(
      "SAME_RAW_CHANGED_REVISION",
      "unchanged stored Raw can never route to a changed revision",
    );
  }
  return route;
}

function rawRecord(
  candidate: CanonicalIngestionCandidate,
): Readonly<Record<string, unknown>> {
  if (
    candidate.rawSource === null ||
    Array.isArray(candidate.rawSource) ||
    typeof candidate.rawSource !== "object"
  ) {
    return {};
  }
  return candidate.rawSource as Readonly<
    Record<string, unknown>
  >;
}

function optionalSourceString(
  value: unknown,
): string | null {
  return typeof value === "string" &&
    value.trim().length > 0
    ? value
    : null;
}

function optionalSourceBoolean(
  value: unknown,
): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (value === 0 || value === 1) {
    return value === 1;
  }
  return null;
}

function candidateArchiveFlags(
  candidate: CanonicalIngestionCandidate,
): {
  readonly isStarred?: boolean | null;
  readonly isArchived?: boolean | null;
  readonly isPinned?: boolean | null;
} {
  const raw = rawRecord(candidate);
  const flags: {
    isStarred?: boolean | null;
    isArchived?: boolean | null;
    isPinned?: boolean | null;
  } = {};
  if (
    Object.prototype.hasOwnProperty.call(
      raw,
      "is_starred",
    )
  ) {
    flags.isStarred = optionalSourceBoolean(
      raw.is_starred,
    );
  }
  if (
    Object.prototype.hasOwnProperty.call(
      raw,
      "is_archived",
    )
  ) {
    flags.isArchived = optionalSourceBoolean(
      raw.is_archived,
    );
  }
  if (
    Object.prototype.hasOwnProperty.call(
      raw,
      "is_pinned",
    )
  ) {
    flags.isPinned = optionalSourceBoolean(
      raw.is_pinned,
    );
  } else if (
    Object.prototype.hasOwnProperty.call(
      raw,
      "pinned_time",
    )
  ) {
    flags.isPinned = raw.pinned_time !== null;
  }
  return Object.freeze(flags);
}

function candidateProject(
  candidate: CanonicalIngestionCandidate,
): {
  readonly projectId: string | null;
  readonly projectName: string | null;
} {
  const raw = rawRecord(candidate);
  const projectId =
    optionalSourceString(
      raw["project_id"],
    );
  if (projectId === null) {
    return {
      projectId: null,
      projectName: null,
    };
  }
  return {
    projectId,
    projectName:
      optionalSourceString(
        raw["project_name"],
      ) ?? projectId,
  };
}

function occupiedCanonicalOwners(
  rows: Awaited<
    ReturnType<
      ProductionArchiveRuntime["worker"]["client"]["hierarchy"]
    >
  >,
): readonly PlannedCanonicalPathOwner[] {
  const owners: PlannedCanonicalPathOwner[] =
    [];
  for (const row of rows) {
    let identity:
      CanonicalIdentity | null = null;
    if (row.node_type === "conversation") {
      identity =
        conversationIdentity(
          row.canonical_id,
        );
    } else if (row.node_type === "project") {
      identity =
        projectIdentity(
          row.canonical_id,
        );
    }
    if (identity !== null) {
      owners.push({
        identity,
        relativePath:
          row.canonical_relpath.replace(
            /\/$/,
            "",
          ),
      });
    }
  }
  return Object.freeze(owners);
}

function defaultSleep(
  milliseconds: number,
): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(
      resolve,
      Math.max(0, milliseconds),
    );
  });
}

async function resolveProductionCollision(
  input: {
    readonly runtime:
      ProductionArchiveRuntime;
    readonly runId: string;
    readonly requestedPath: string;
    readonly incomingIdentity:
      CanonicalIdentity;
    readonly objectKind:
      | "project"
      | "conversation";
    readonly displayName: string;
    readonly now: () => string;
    readonly nowMs: () => number;
    readonly sleep:
      (milliseconds: number) =>
        Promise<void>;
    readonly decisionPort:
      ProductionCollisionDecisionPort | undefined;
  },
): Promise<{
  readonly path: string;
  readonly resolution:
    CollisionResolutionRecord | null;
}> {
  const hierarchy =
    await input.runtime.worker.client
      .hierarchy();
  const owners =
    occupiedCanonicalOwners(
      hierarchy,
    );
  const classification =
    classifyCollisionRequest({
      requestedPath:
        input.requestedPath,
      incomingIdentity:
        input.incomingIdentity,
      occupiedCanonicalPaths:
        owners,
    });
  if (
    classification.disposition !==
    "true-collision"
  ) {
    return Object.freeze({
      path:
        input.requestedPath,
      resolution: null,
    });
  }

  const openedAtMs =
    input.nowMs();
  const window =
    openCollisionDecisionWindow({
      requestedPath:
        input.requestedPath,
      incomingIdentity:
        input.incomingIdentity,
      occupiedCanonicalPaths:
        owners,
      occupiedPaths:
        owners.map(
          (owner) =>
            owner.relativePath,
        ),
      budget:
        input.runtime.pathBudget,
      openedAtMs,
    });

  let versionNumber:
    number | null = null;
  if (
    input.decisionPort ===
    undefined
  ) {
    await input.sleep(
      COLLISION_DECISION_WINDOW_MS,
    );
  } else {
    versionNumber =
      await input.decisionPort
        .decide({
          objectKind:
            input.objectKind,
          displayName:
            input.displayName,
          window,
        });
  }

  let decidedAtMs =
    input.nowMs();
  if (
    versionNumber === null &&
    decidedAtMs <
      window.expiresAtMs
  ) {
    await input.sleep(
      window.expiresAtMs -
        decidedAtMs,
    );
    decidedAtMs =
      Math.max(
        input.nowMs(),
        window.expiresAtMs,
      );
  }

  const freshHierarchy =
    await input.runtime.worker.client
      .hierarchy();
  const freshOwners =
    occupiedCanonicalOwners(
      freshHierarchy,
    );
  const freshPaths =
    freshOwners.map(
      (owner) =>
        owner.relativePath,
    );

  const resolution =
    versionNumber !== null &&
    decidedAtMs <
      window.expiresAtMs
      ? resolveCollisionManually({
          window,
          versionNumber,
          nowMs:
            decidedAtMs,
          occupiedPaths:
            freshPaths,
          budget:
            input.runtime.pathBudget,
        })
      : resolveCollisionAfterTimeout({
          window,
          nowMs:
            Math.max(
              decidedAtMs,
              window.expiresAtMs,
            ),
          occupiedPaths:
            freshPaths,
          budget:
            input.runtime.pathBudget,
        });

  const collisionId =
    identifier(
      "collision",
      [
        input.runId,
        input.incomingIdentity.kind,
        input.incomingIdentity.id,
        resolution.requestedPath,
        resolution.resultingPath,
        String(
          resolution.decidedAtMs,
        ),
      ],
    );
  await input.runtime
    .persistIndexMutation(
      collisionId,
      () =>
        input.runtime.worker.client
          .recordProductionCollision({
            collisionId,
            runId:
              input.runId,
            record:
              resolution,
            createdAt:
              input.now(),
          }),
    );

  return Object.freeze({
    path:
      resolution.resultingPath,
    resolution,
  });
}

async function planCandidateLocation(
  runtime: ProductionArchiveRuntime,
  candidate:
    CanonicalIngestionCandidate,
  input: {
    readonly runId: string;
    readonly now: () => string;
    readonly nowMs: () => number;
    readonly sleep:
      (milliseconds: number) =>
        Promise<void>;
    readonly decisionPort:
      ProductionCollisionDecisionPort | undefined;
  },
): Promise<CandidateLocation> {
  const project =
    candidateProject(candidate);
  const plan =
    project.projectId === null
      ? planArchiveLayout({
          budget: runtime.pathBudget,
          generalConversations: [
            {
              identity:
                candidate.identity,
              originalTitle:
                candidate.displayTitle,
            },
          ],
        })
      : planArchiveLayout({
          budget: runtime.pathBudget,
          projects: [
            {
              identity:
                projectIdentity(
                  project.projectId,
                ),
              originalTitle:
                project.projectName ??
                project.projectId,
              conversations: [
                {
                  identity:
                    candidate.identity,
                  originalTitle:
                    candidate.displayTitle,
                },
              ],
            },
          ],
        });

  const conversation =
    project.projectId === null
      ? plan.generalConversations[0]
      : plan.projects[0]
          ?.conversations[0];
  if (conversation === undefined) {
    throw new Error(
      "path planner did not produce a conversation root",
    );
  }

  const plannedProject =
    project.projectId === null
      ? undefined
      : plan.projects[0];

  const existingProjectRoot =
    project.projectId === null
      ? null
      : (
          await runtime.worker.client
            .hierarchy()
        ).find(
          (row) =>
            row.node_type === "project" &&
            row.canonical_id ===
              project.projectId,
        )?.canonical_relpath.replace(
          /\/+$/,
          "",
        ) ?? null;

  let projectRoot =
    existingProjectRoot ??
    plannedProject?.root ??
    null;
  if (
    project.projectId !== null &&
    projectRoot !== null &&
    existingProjectRoot === null
  ) {
    projectRoot =
      (
        await resolveProductionCollision({
          runtime,
          runId:
            input.runId,
          requestedPath:
            projectRoot,
          incomingIdentity:
            projectIdentity(
              project.projectId,
            ),
          objectKind:
            "project",
          displayName:
            project.projectName ??
            project.projectId,
          now:
            input.now,
          nowMs:
            input.nowMs,
          sleep:
            input.sleep,
          decisionPort:
            input.decisionPort,
        })
      ).path;
  }

  let conversationRoot =
    conversation.root;
  if (
    plannedProject !==
      undefined &&
    projectRoot !== null &&
    projectRoot !==
      plannedProject.root
  ) {
    conversationRoot =
      projectRoot +
      conversation.root.slice(
        plannedProject.root.length,
      );
  }

  conversationRoot =
    (
      await resolveProductionCollision({
        runtime,
        runId:
          input.runId,
        requestedPath:
          conversationRoot,
        incomingIdentity:
          candidate.identity,
        objectKind:
          "conversation",
        displayName:
          candidate.displayTitle,
        now:
          input.now,
        nowMs:
          input.nowMs,
        sleep:
          input.sleep,
        decisionPort:
          input.decisionPort,
      })
    ).path;

  return Object.freeze({
    conversationRoot,
    conversationRelpath:
      conversationRoot + "/",
    sourceScope:
      project.projectId === null
        ? "general"
        : "projects",
    projectId:
      project.projectId,
    projectDisplayName:
      project.projectName,
    projectCanonicalRelpath:
      projectRoot === null
        ? null
        : projectRoot + "/",
  });
}

function sourceBasename(
  path: string,
): string {
  const normalized =
    path.replace(/\\/g, "/");
  const slash =
    normalized.lastIndexOf("/");
  const leaf =
    slash < 0
      ? normalized
      : normalized.slice(
          slash + 1,
        );
  return leaf.trim().length > 0
    ? leaf
    : "attachment";
}

function attachmentReadLimit(
  source: ProductionCanonicalSource,
  sourceEntryPath: string,
): number {
  const descriptor =
    source.result.assetCatalog.find(
      (entry) =>
        entry.path ===
        sourceEntryPath,
    );
  const declared =
    descriptor?.uncompressedSize ??
    null;
  if (
    declared !== null &&
    declared >
      MAX_PRODUCTION_ATTACHMENT_BYTES
  ) {
    throw new ProductionCanonicalEngineError(
      "ASSET_TOO_LARGE",
      "attachment exceeds the production byte guard: " +
        sourceEntryPath,
    );
  }
  return declared ??
    MAX_PRODUCTION_ATTACHMENT_BYTES;
}

async function allocateAttachmentPath(
  runtime: ProductionArchiveRuntime,
  conversationRoot: string,
  originalFilename: string,
  reservedPathKeys: Set<string>,
): Promise<string> {
  const requested =
    planConversationAttachmentPath({
      conversationRoot,
      originalFilename,
      budget:
        runtime.pathBudget,
    });
  const slash = requested.relativePath.lastIndexOf("/");
  const parent =
    slash < 0
      ? ""
      : requested.relativePath.slice(0, slash);

  for (
    let copy = 1;
    copy <= 1000;
    copy += 1
  ) {
    let candidatePath: string;
    try {
      const storedName =
        attachmentStoredNameForCopy(
          requested.storedName,
          copy,
          parent,
          runtime.pathBudget,
        );
      candidatePath =
        parent.length === 0
          ? storedName
          : parent + "/" + storedName;
    } catch (error) {
      if (error instanceof ArchivePathPlanningError) {
        break;
      }
      throw error;
    }
    const equivalenceKey =
      archivePathEquivalenceKey(
        candidatePath,
      );
    if (
      !reservedPathKeys.has(
        equivalenceKey,
      ) &&
      !(await runtime.filesystem.fileExists(
        candidatePath,
      ))
    ) {
      reservedPathKeys.add(
        equivalenceKey,
      );
      return candidatePath;
    }
    reservedPathKeys.add(
      equivalenceKey,
    );
  }
  throw new ProductionCanonicalEngineError(
    "TRUE_COLLISION",
    "no non-overwriting attachment path was available inside the production path budget",
  );
}

async function allocateGeneratedAttachmentPath(
  runtime: ProductionArchiveRuntime,
  conversationRoot: string,
  kind: "image" | "file",
  extension: string,
  reservedPathKeys: Set<string>,
  nextOrdinal: { image: number; file: number },
): Promise<string> {
  for (
    let ordinal = nextOrdinal[kind];
    ordinal <= 1000;
    ordinal += 1
  ) {
    const filename =
      generatedAttachmentFilename(
        kind,
        ordinal,
        extension,
      );
    let candidatePath: string;
    try {
      candidatePath =
        planConversationAttachmentPath({
          conversationRoot,
          originalFilename: filename,
          budget: runtime.pathBudget,
        }).relativePath;
      assertArchiveRelativePathFits(
        candidatePath,
        runtime.pathBudget,
      );
    } catch (error) {
      if (error instanceof ArchivePathPlanningError) {
        break;
      }
      throw error;
    }
    const equivalenceKey =
      archivePathEquivalenceKey(
        candidatePath,
      );
    if (
      !reservedPathKeys.has(
        equivalenceKey,
      ) &&
      !(await runtime.filesystem.fileExists(
        candidatePath,
      ))
    ) {
      reservedPathKeys.add(
        equivalenceKey,
      );
      nextOrdinal[kind] = ordinal + 1;
      return candidatePath;
    }
    reservedPathKeys.add(
      equivalenceKey,
    );
  }
  throw new ProductionCanonicalEngineError(
    "TRUE_COLLISION",
    "no non-overwriting generated attachment path was available inside the production path budget",
  );
}

function observeGeneratedLeaf(
  name: string,
  nextOrdinal: { image: number; file: number },
): void {
  const match =
    /^(Generated image|Generated file) (\d+)(?:\.[A-Za-z0-9]{1,10})?$/iu.exec(
      name,
    );
  if (match === null) {
    return;
  }
  const kind =
    match[1]!.toLowerCase() === "generated image"
      ? "image"
      : "file";
  const value = Number(match[2]);
  if (
    Number.isInteger(value) &&
    value >= nextOrdinal[kind]
  ) {
    nextOrdinal[kind] = value + 1;
  }
}

async function reserveStoredAttachmentNames(
  runtime: ProductionArchiveRuntime,
  conversationRoot: string,
  reservedPathKeys: Set<string>,
  nextOrdinal: { image: number; file: number },
): Promise<void> {
  const root =
    conversationRoot.replace(/\/+$/, "");
  const attachmentsDir =
    root.length === 0
      ? "Attachments"
      : root + "/Attachments";
  if (
    !(await runtime.filesystem.directoryExists(
      attachmentsDir,
    ))
  ) {
    return;
  }
  const entries =
    await runtime.filesystem.listDirectory(
      attachmentsDir,
    );
  for (const entry of entries) {
    if (entry.kind !== "file") {
      continue;
    }
    reservedPathKeys.add(
      archivePathEquivalenceKey(
        attachmentsDir + "/" + entry.name,
      ),
    );
    observeGeneratedLeaf(
      entry.name,
      nextOrdinal,
    );
  }
}

async function productionSha256(
  bytes: Uint8Array,
  pool: LocalProcessingPool | null,
): Promise<string> {
  if (pool === null) {
    return sha256Bytes(bytes);
  }
  const handle =
    await pool.submitWhenAvailable({
      operation: "sha256",
      workClass: "asset-processing",
      bytes,
    });
  const result = await handle.result;
  if (result.operation !== "sha256") {
    throw new Error(
      "local processing returned an unexpected hashing result",
    );
  }
  return result.sha256;
}

async function verifyExistingAttachment(
  runtime: ProductionArchiveRuntime,
  input: {
    readonly relpath: string;
    readonly sha256: string;
    readonly byteSize: number;
  },
  localProcessingPool:
    LocalProcessingPool | null,
): Promise<void> {
  if (
    !(await runtime.filesystem.fileExists(
      input.relpath,
    ))
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted attachment bytes are missing: " +
        input.relpath,
    );
  }
  const bytes =
    await runtime.filesystem.readAllBytes(
      input.relpath,
      {
        maxBytes:
          input.byteSize,
      },
    );
  if (
    bytes.byteLength !==
      input.byteSize ||
    await productionSha256(
      bytes,
      localProcessingPool,
    ) !== input.sha256
  ) {
    throw new ProductionCanonicalEngineError(
      "ASSET_HASH_DRIFT",
      "accepted attachment bytes no longer match the canonical index: " +
        input.relpath,
    );
  }
}

/** POSIX relative path from one archive folder to an archive file. */
export function relativeArchivePath(
  fromFolder: string,
  toFile: string,
): string {
  const from = fromFolder.split("/").filter((piece) => piece.length > 0);
  const to = toFile.split("/").filter((piece) => piece.length > 0);
  let common = 0;
  while (
    common < from.length &&
    common < to.length - 1 &&
    from[common] === to[common]
  ) {
    common += 1;
  }
  return [
    ...Array.from({ length: from.length - common }, () => ".."),
    ...to.slice(common),
  ].join("/");
}

/** BUG-R9-11/14: time zone and build id stamped into every transcript. */
function basePresentation(): RenderPresentation {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  return Object.freeze({
    ...(timeZone === undefined || timeZone.length === 0
      ? {}
      : { timeZone }),
    buildId: PRODUCT_BUILD_ID,
  });
}

async function prepareCandidateAttachments(
  input: {
    readonly runtime:
      ProductionArchiveRuntime;
    readonly source:
      ProductionCanonicalSource;
    readonly candidate:
      CanonicalIngestionCandidate;
    readonly conversationRoot: string;
    readonly revisionNumber: number;
    readonly firstSeenAt: string;
    readonly localProcessingPool:
      LocalProcessingPool | null;
  },
): Promise<PreparedProductionAttachments> {
  if (
    input.candidate
      .assetReferences.length === 0
  ) {
    return Object.freeze({
      bindings: Object.freeze([]),
      artifacts: Object.freeze([]),
      newAssetIds: Object.freeze([]),
    });
  }

  const bindings:
    AcceptedAttachmentIndexBinding[] =
    [];
  const artifactByPath =
    new Map<
      string,
      PreparedProductionAttachmentArtifact
    >();
  const relpathByAssetId =
    new Map<
      string,
      {
        readonly relpath: string;
        readonly bindingName: string;
        readonly evidenceName: string;
      }
    >();
  const reservedPathKeys =
    new Set<string>();
  const nextGeneratedOrdinal = {
    image: 1,
    file: 1,
  };
  await reserveStoredAttachmentNames(
    input.runtime,
    input.conversationRoot,
    reservedPathKeys,
    nextGeneratedOrdinal,
  );
  const newAssetIds =
    new Set<string>();
  const evidence =
    new Map<string, RenderAssetEvidence>();

  for (
    let occurrenceOrdinal = 0;
    occurrenceOrdinal <
      input.candidate
        .assetReferences.length;
    occurrenceOrdinal += 1
  ) {
    const reference =
      input.candidate
        .assetReferences[
        occurrenceOrdinal
      ]!;
    if (
      reference.sourceEntryPath ===
      null
    ) {
      throw new ProductionCanonicalEngineError(
        "ASSET_SOURCE_UNRESOLVED",
        "official/manual source did not resolve attachment bytes for " +
          reference.sourcePointer,
      );
    }

    const maxBytes =
      attachmentReadLimit(
        input.source,
        reference.sourceEntryPath,
      );
    const bytes =
      await input.source.readEntryBytes(
        reference.sourceEntryPath,
        maxBytes,
        {
          conversationId:
            String(
              input.candidate
                .identity.id,
            ),
        },
      );
    const sha256 =
      await productionSha256(
        bytes,
        input.localProcessingPool,
      );
    // BUG-R8-15: nameless bytes still get a sniffed extension and MIME.
    // 43.8: a provider display name is stored under that name; a tool
    // output with no original name is "Generated image N" / "Generated file N".
    // The legacy filename stays the fallback-identity input so an existing
    // provider-less row is found and its path is not renamed.
    const rawName =
      reference.displayName ??
      sourceBasename(
        reference.sourceEntryPath,
      );
    const named =
      reference.displayName !== null &&
      reference.displayName.trim().length > 0;
    const media =
      resolveAttachmentMediaNaming({
        originalFilename: rawName,
        declaredMimeType:
          reference.mimeType,
        bytes,
      });
    const mimeType = media.mimeType;
    const legacyName = media.originalFilename;
    const extension =
      /\.[A-Za-z0-9]{1,10}$/.exec(legacyName)?.[0] ??
      "";
    const probePath =
      planConversationAttachmentPath({
        conversationRoot:
          input.conversationRoot,
        originalFilename: legacyName,
        budget:
          input.runtime.pathBudget,
      }).relativePath;

    let binding =
      await createAcceptedAttachmentIndexBinding(
        {
          conversationId:
            input.candidate
              .identity.id,
          revisionNumber:
            input.revisionNumber,
          providerId:
            reference.providerId,
          originalFilename: legacyName,
          mimeType,
          byteSize:
            bytes.byteLength,
          sha256,
          relpath:
            probePath,
          firstSeenAt:
            input.firstSeenAt,
          role: "attachment",
          sourceMessageId: null,
          sourceEventPath:
            reference.sourcePointer,
          occurrenceOrdinal,
        },
      );

    const probeId =
      binding.logicalIdentity.assetId;
    const alreadyPlanned =
      relpathByAssetId.get(probeId);
    let acceptedRelpath: string;
    let bindingName: string;
    let evidenceName: string;
    let requiresArtifact = false;

    if (
      alreadyPlanned !== undefined
    ) {
      acceptedRelpath =
        alreadyPlanned.relpath;
      bindingName =
        alreadyPlanned.bindingName;
      evidenceName =
        alreadyPlanned.evidenceName;
    } else {
      const existing =
        await input.runtime.worker.client
          .productionAttachmentState(
            probeId,
          );
      if (existing !== null) {
        if (
          existing.sha256 !==
            sha256 ||
          existing.byteSize !==
            bytes.byteLength
        ) {
          throw new ProductionCanonicalEngineError(
            "ASSET_HASH_DRIFT",
            "stable attachment identity produced different bytes: " +
              probeId,
          );
        }
        await verifyExistingAttachment(
          input.runtime,
          {
            relpath:
              existing.relpath,
            sha256:
              existing.sha256,
            byteSize:
              existing.byteSize,
          },
          input.localProcessingPool,
        );
        acceptedRelpath =
          existing.relpath;
        // Keep the name that identifies an existing row. The file is not renamed.
        bindingName = legacyName;
        const storedLeaf =
          existing.relpath.split("/").at(-1) ??
          existing.relpath;
        evidenceName = named
          ? legacyName
          : storedLeaf;
      } else if (!named) {
        const kind =
          mimeType.toLowerCase().startsWith("image/")
            ? "image"
            : "file";
        acceptedRelpath =
          await allocateGeneratedAttachmentPath(
            input.runtime,
            input.conversationRoot,
            kind,
            extension,
            reservedPathKeys,
            nextGeneratedOrdinal,
          );
        bindingName =
          acceptedRelpath.split("/").at(-1) ??
          acceptedRelpath;
        evidenceName = bindingName;
        requiresArtifact = true;
      } else {
        acceptedRelpath =
          await allocateAttachmentPath(
            input.runtime,
            input.conversationRoot,
            legacyName,
            reservedPathKeys,
          );
        bindingName = legacyName;
        evidenceName = legacyName;
        requiresArtifact = true;
      }
      relpathByAssetId.set(probeId, {
        relpath: acceptedRelpath,
        bindingName,
        evidenceName,
      });
    }

    if (
      acceptedRelpath !== binding.relpath ||
      bindingName !== binding.originalFilename
    ) {
      binding =
        await createAcceptedAttachmentIndexBinding(
          {
            conversationId:
              input.candidate
                .identity.id,
            revisionNumber:
              input.revisionNumber,
            providerId:
              reference.providerId,
            originalFilename: bindingName,
            mimeType,
            byteSize:
              bytes.byteLength,
            sha256,
            relpath:
              acceptedRelpath,
            firstSeenAt:
              input.firstSeenAt,
            role: "attachment",
            sourceMessageId: null,
            sourceEventPath:
              reference.sourcePointer,
            occurrenceOrdinal,
          },
        );
      relpathByAssetId.set(
        binding.logicalIdentity.assetId,
        {
          relpath: acceptedRelpath,
          bindingName,
          evidenceName,
        },
      );
    }
    if (requiresArtifact) {
      newAssetIds.add(
        binding.logicalIdentity.assetId,
      );
    }

    bindings.push(binding);
    const assetEvidence: RenderAssetEvidence = Object.freeze({
      relpath: relativeArchivePath(
        input.conversationRoot,
        acceptedRelpath,
      ),
      // Keep the index path as authority for Normalized archivePath.
      archiveRelpath: acceptedRelpath,
      // Preserve the readable source name selected alongside the stored asset.
      originalName: evidenceName,
      mimeType,
      byteSize: bytes.byteLength,
      sha256,
      // Only raster images are embedded in the DOCX transcript.
      ...(mimeType.toLowerCase().startsWith("image/")
        ? { bytes }
        : {}),
    });
    for (const key of [
      reference.providerId,
      reference.sourcePointer,
    ]) {
      if (
        typeof key === "string" &&
        key.length > 0 &&
        !evidence.has(key)
      ) {
        evidence.set(key, assetEvidence);
      }
    }
    if (requiresArtifact) {
      artifactByPath.set(
        acceptedRelpath,
        Object.freeze({
          targetPath:
            acceptedRelpath,
          bytes,
          sha256,
        }),
      );
    }
  }

  return Object.freeze({
    evidence,
    bindings:
      Object.freeze(bindings),
    artifacts:
      Object.freeze(
        [...artifactByPath.values()],
      ),
    newAssetIds:
      Object.freeze(
        [...newAssetIds].sort(
          (left, right) =>
            left.localeCompare(right),
        ),
      ),
  });
}

function singleCandidateSource(
  result: OfficialExportIngestionResult,
  candidate: CanonicalIngestionCandidate,
): OfficialExportIngestionResult {
  return Object.freeze({
    ...result,
    candidates:
      Object.freeze([candidate]),
  });
}

function candidateDiscovery(
  source: ProductionCanonicalSource,
  conversationId: string,
) {
  return Object.freeze({
    inventoryComplete:
      source.discovery.inventoryComplete,
    paginationComplete:
      source.discovery.paginationComplete,
    detailTerminationProven:
      source.discovery
        .detailCompleteConversationIds
        .includes(conversationId),
  });
}

function sourceCompletenessInput(
  source: ProductionCanonicalSource,
  assessment: SourceTrustAssessment,
): CoreSourceCompletenessInput {
  const proofs =
    source.discovery.paginationProofs;
  return Object.freeze({
    completenessState:
      assessment.completenessState,
    trustClass:
      assessment.trustClass,
    paginationProof:
      proofs[0] ?? null,
    paginationProofs:
      Object.freeze([
        ...proofs,
      ]),
    paginationRequired:
      source.discovery.paginationRequired,
  });
}

function structuralCounts(
  baseline: RawNormalizedBaseline,
  candidate: CanonicalIngestionCandidate,
): {
  readonly messageCount: number;
  readonly exchangeCount: number;
  readonly assetCount: number;
} {
  return Object.freeze({
    messageCount:
      baseline.normalized.messages.length,
    exchangeCount:
      projectHumanReadablePath(
        baseline.normalized,
      ).prompts.length,
    assetCount:
      candidate.assetReferences.length,
  });
}

function identifier(
  prefix: string,
  parts: readonly string[],
): string {
  return (
    prefix +
    "-" +
    sha256Text(
      parts.join("\u0000"),
    ).slice(0, 32)
  );
}

export interface PersistedAcceptedCandidateState {
  readonly conversationId: string;
  readonly displayTitle: string;
  readonly currentRawSha256: string | null;
  readonly currentNormalizedSha256: string | null;
  readonly sourceFingerprint: string | null;
  readonly sourceObservedAt: string | null;
  readonly rawRelpath: string | null;
}

function normalizedBlockAsset(
  block: NormalizedContentBlock,
): NormalizedAssetReference | null {
  switch (block.kind) {
    case "file-attachment":
    case "image":
    case "video-realtime-media-reference":
      return block.asset;
    case "audio-transcription":
      return block.asset;
    default:
      return null;
  }
}

function acceptedAssetReferences(
  normalized: NormalizedConversation,
  acceptedAttachments:
    readonly ProductionConversationAttachmentEvidence[],
): readonly CanonicalIngestionAssetReference[] {
  const byProviderId =
    new Map<
      string,
      ProductionConversationAttachmentEvidence
    >();
  const bySourcePointer =
    new Map<
      string,
      ProductionConversationAttachmentEvidence
    >();
  for (const attachment of acceptedAttachments) {
    if (
      attachment.providerId !== null &&
      !byProviderId.has(
        attachment.providerId,
      )
    ) {
      byProviderId.set(
        attachment.providerId,
        attachment,
      );
    }
    if (
      attachment.sourceEventPath !== null &&
      !bySourcePointer.has(
        attachment.sourceEventPath,
      )
    ) {
      bySourcePointer.set(
        attachment.sourceEventPath,
        attachment,
      );
    }
  }

  const references:
    CanonicalIngestionAssetReference[] =
    [];
  for (const message of normalized.messages) {
    for (
      let blockIndex = 0;
      blockIndex < message.content.length;
      blockIndex += 1
    ) {
      const block =
        message.content[blockIndex]!;
      const asset =
        normalizedBlockAsset(block);
      if (asset === null) {
        continue;
      }
      const accepted =
        asset.providerId === null
          ? asset.sourceId === null
            ? undefined
            : bySourcePointer.get(
                asset.sourceId,
              )
          : byProviderId.get(
              asset.providerId,
            );
      const sourcePointer =
        asset.sourceId ??
        accepted?.sourceEventPath ??
        (
          asset.providerId === null
            ? "normalized:" +
              message.messageId +
              ":" +
              String(blockIndex)
            : "provider:" +
              asset.providerId
        );
      references.push(
        Object.freeze({
          sourcePointer,
          providerId:
            asset.providerId,
          sourceEntryPath:
            accepted?.relpath ??
            null,
          displayName:
            asset.originalName,
          mimeType:
            asset.mimeType,
        }),
      );
    }
  }
  return Object.freeze(references);
}

function decodeAcceptedUtf8(
  bytes: Uint8Array,
  label: string,
): string {
  try {
    return new TextDecoder(
      "utf-8",
      { fatal: true },
    ).decode(bytes);
  } catch {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      label +
        " is not valid UTF-8",
    );
  }
}

export function reconstructAcceptedCandidateFromPersistedEvidence(
  input: {
    readonly state:
      PersistedAcceptedCandidateState;
    readonly rawBytes:
      Uint8Array;
    readonly normalizedBytes:
      Uint8Array;
    readonly acceptedAttachments:
      readonly ProductionConversationAttachmentEvidence[];
  },
): CanonicalIngestionCandidate {
  const state = input.state;
  if (
    state.rawRelpath === null ||
    state.currentRawSha256 === null ||
    state.currentNormalizedSha256 === null ||
    state.sourceFingerprint === null
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted conversation is missing Raw/Normalized/source binding in the canonical index",
    );
  }
  if (
    sha256Bytes(input.rawBytes) !==
      state.currentRawSha256 ||
    sha256Bytes(input.normalizedBytes) !==
      state.currentNormalizedSha256
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted Raw/Normalized bytes do not match the canonical index hashes",
    );
  }
  if (
    !/^[0-9a-f]{64}$/.test(
      state.sourceFingerprint,
    )
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted source fingerprint is not a lowercase SHA-256 value",
    );
  }

  const rawJson =
    decodeAcceptedUtf8(
      input.rawBytes,
      "accepted Raw",
    );
  const normalizedJson =
    decodeAcceptedUtf8(
      input.normalizedBytes,
      "accepted Normalized",
    );
  const rawSource =
    reopenRawBaseline(
      input.rawBytes,
    );
  const normalized =
    reopenNormalizedBaseline(
      input.normalizedBytes,
    );
  if (
    normalized.conversationId !==
    state.conversationId
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "persisted Normalized conversation identity does not match the canonical index",
    );
  }

  const candidate:
    CanonicalIngestionCandidate =
    Object.freeze({
      identity:
        conversationIdentity(
          state.conversationId,
        ),
      displayTitle:
        state.displayTitle,
      rawSource,
      rawJson,
      rawSha256:
        state.currentRawSha256,
      sourceFingerprint:
        state.sourceFingerprint,
      normalized,
      normalizedJson,
      normalizedSha256:
        state.currentNormalizedSha256,
      producer:
        producerProvenance(
          "accepted-archive",
          "canonical-index",
          {
            sourceRef:
              state.rawRelpath,
            sourceFingerprint:
              state.sourceFingerprint,
          },
        ),
      sourceRef:
        state.rawRelpath,
      observedAt:
        state.sourceObservedAt,
      assetReferences:
        acceptedAssetReferences(
          normalized,
          input.acceptedAttachments,
        ),
      diagnostics:
        Object.freeze([]),
    });
  const verification =
    verifyCanonicalIngestionCandidate(
      candidate,
    );
  if (!verification.valid) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "persisted accepted candidate failed canonical verification: " +
        verification.errorCodes.join(","),
    );
  }
  return candidate;
}

async function acceptedCandidate(
  runtime: ProductionArchiveRuntime,
  state: NonNullable<
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
      >
    >
  >,
): Promise<CanonicalIngestionCandidate> {
  if (
    state.rawRelpath === null ||
    state.currentRawSha256 === null ||
    state.currentNormalizedSha256 === null ||
    state.sourceFingerprint === null
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted conversation is missing Raw/Normalized/source binding in the canonical index",
    );
  }
  const normalizedPath =
    state.canonicalRelpath.replace(
      /\/+$/,
      "",
    ) +
    "/Normalized Conversation.json";
  const [
    rawBytes,
    normalizedBytes,
    acceptedAttachments,
  ] =
    await Promise.all([
      runtime.filesystem.readAllBytes(
        state.rawRelpath,
        {
          maxBytes:
            256 * 1024 * 1024,
        },
      ),
      runtime.filesystem.readAllBytes(
        normalizedPath,
        {
          maxBytes:
            256 * 1024 * 1024,
        },
      ),
      runtime.worker.client
        .productionConversationAttachments(
          state.conversationId,
        ),
    ]);
  if (
    sha256Bytes(rawBytes) !==
      state.currentRawSha256 ||
    sha256Bytes(normalizedBytes) !==
      state.currentNormalizedSha256
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted Raw/Normalized bytes do not match the canonical index hashes",
    );
  }

  return reconstructAcceptedCandidateFromPersistedEvidence({
    state,
    rawBytes,
    normalizedBytes,
    acceptedAttachments,
  });
}

function acceptedSource(
  state: NonNullable<
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
      >
    >
  >,
): AcceptedSourceComparisonState {
  if (
    !SOURCE_TRUST_CLASSES.has(
      state.sourceClass as SourceTrustClass,
    ) ||
    !COMPLETENESS_STATES.has(
      state.completenessState as SourceCompletenessState,
    )
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "accepted source trust/completeness state is unsupported",
    );
  }
  return Object.freeze({
    trustClass:
      state.sourceClass as SourceTrustClass,
    completenessState:
      state.completenessState as SourceCompletenessState,
  });
}

function verificationPreparation(
  baseline: RawNormalizedBaseline,
  verificationArtifact: ReturnType<
    typeof buildDownstreamVerificationArtifact
  >,
  input: {
    readonly conversationRoot: string;
    readonly commitId: string;
    readonly runId: string;
    readonly startedAt: string;
    readonly baseRevision: number | null;
    readonly baseRawSha256: string | null;
    readonly baseRawSourcePath?: string;
    readonly baseIndexSha256: string | null;
    readonly candidateIndexSha256: string;
    readonly attachmentArtifacts:
      readonly PreparedProductionAttachmentArtifact[];
    readonly obsoleteAcceptedPaths?:
      readonly string[];
  },
): ConversationTransactionPreparation {
  const base =
    createBaselineTransactionPreparation({
      baseline,
      conversationRoot:
        input.conversationRoot,
      commitId: input.commitId,
      runId: input.runId,
      startedAt:
        input.startedAt,
      baseRevision:
        input.baseRevision,
      baseRawSha256:
        input.baseRawSha256,
      baseIndexSha256:
        input.baseIndexSha256,
      candidateIndexSha256:
        input.candidateIndexSha256,
    });
  const root =
    input.conversationRoot.replace(
      /\/+$/,
      "",
    );
  return Object.freeze({
    ...base,
    ...(input.baseRawSourcePath === undefined
      ? {}
      : {
          baseRawSourcePath:
            input.baseRawSourcePath,
        }),
    ...(input.obsoleteAcceptedPaths === undefined ||
    input.obsoleteAcceptedPaths.length === 0
      ? {}
      : {
          obsoleteAcceptedPaths:
            Object.freeze([
              ...input.obsoleteAcceptedPaths,
            ]),
        }),
    artifacts: Object.freeze([
      ...base.artifacts,
      Object.freeze({
        role:
          verificationArtifact.role,
        targetPath:
          root +
          "/" +
          verificationArtifact.relativePath,
        candidateSha256:
          verificationArtifact.sha256,
        expectedByteLength:
          verificationArtifact.bytes.byteLength,
      }),
      ...input.attachmentArtifacts.map(
        (artifact) =>
          Object.freeze({
            role: "other" as const,
            targetPath:
              artifact.targetPath,
            candidateSha256:
              artifact.sha256,
            expectedByteLength:
              artifact.bytes.byteLength,
          }),
      ),
    ]),
  });
}

async function assertNewLocationSafeUnderLease(
  input: {
    readonly runtime:
      ProductionArchiveRuntime;
    readonly candidate:
      CanonicalIngestionCandidate;
    readonly location:
      CandidateLocation;
  },
): Promise<void> {
  const hierarchy =
    await input.runtime.worker.client
      .hierarchy();
  const owners =
    occupiedCanonicalOwners(
      hierarchy,
    );

  if (
    input.location.projectId !==
      null &&
    input.location
      .projectCanonicalRelpath !==
      null
  ) {
    const projectPath =
      input.location
        .projectCanonicalRelpath
        .replace(/\/+$/, "");
    const projectClassification =
      classifyCollisionRequest({
        requestedPath:
          projectPath,
        incomingIdentity:
          projectIdentity(
            input.location.projectId,
          ),
        occupiedCanonicalPaths:
          owners,
      });
    if (
      projectClassification
        .disposition ===
      "true-collision"
    ) {
      throw new ProductionCanonicalEngineError(
        "TRUE_COLLISION",
        "resolved Project path became occupied before T006 promotion; retry to open a fresh T005 decision window",
      );
    }
  }

  const conversationClassification =
    classifyCollisionRequest({
      requestedPath:
        input.location
          .conversationRoot,
      incomingIdentity:
        input.candidate.identity,
      occupiedCanonicalPaths:
        owners,
    });
  if (
    conversationClassification
      .disposition ===
    "true-collision"
  ) {
    throw new ProductionCanonicalEngineError(
      "TRUE_COLLISION",
      "resolved conversation path became occupied before T006 promotion; retry to open a fresh T005 decision window",
    );
  }
}

async function noteUnchangedLocationLeftInPlace(input: {
  readonly runtime: ProductionArchiveRuntime;
  readonly candidate: CanonicalIngestionCandidate;
  readonly location: CandidateLocation;
  readonly current: {
    readonly canonicalRelpath: string;
    readonly projectId: string | null;
    readonly sourceScope: string;
  };
  readonly runId: string;
}): Promise<void> {
  const currentRoot = input.current.canonicalRelpath.replace(
    /\/+$/,
    "",
  );
  const plannedRoot = input.location.conversationRoot.replace(
    /\/+$/,
    "",
  );
  const samePlace =
    archivePathEquivalenceKey(currentRoot) ===
      archivePathEquivalenceKey(plannedRoot) &&
    (input.current.projectId ?? null) ===
      input.location.projectId &&
    input.current.sourceScope === input.location.sourceScope;
  if (samePlace) {
    return;
  }

  // Archive filesystem has no directory-move method. Do not copy+delete.
  // Leave the existing folder and index path untouched.
  let reasonCode = "DIRECTORY_MOVE_UNAVAILABLE";
  try {
    await assertNewLocationSafeUnderLease({
      runtime: input.runtime,
      candidate: input.candidate,
      location: input.location,
    });
  } catch (error) {
    if (error instanceof ProductionCanonicalEngineError) {
      reasonCode = error.code;
    } else {
      throw error;
    }
  }
  recordOperationalActivity({
    category: "filesystem",
    eventType: "conversation.unchanged-location-move-skipped",
    severity: "warn",
    message:
      "Identical Raw bytes changed conversation location, but the archive filesystem has no directory-move primitive. The existing folder and index path were left unchanged.",
    data: Object.freeze({
      runId: input.runId,
      conversationId: String(input.candidate.identity.id),
      reasonCode,
      currentRelativeLength: currentRoot.length,
      plannedRelativeLength: plannedRoot.length,
    }),
  });
}

async function observedBase(
  runtime: ProductionArchiveRuntime,
  state: Awaited<
    ReturnType<
      ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
    >
  >,
): Promise<{
  readonly baseRevision: number | null;
  readonly baseRawSha256: string | null;
  readonly baseIndexSha256: string;
}> {
  const baseIndexSha256 =
    await runtime.currentIndexSha256();
  if (state === null) {
    return Object.freeze({
      baseRevision: null,
      baseRawSha256: null,
      baseIndexSha256,
    });
  }
  if (
    state.rawRelpath === null ||
    state.currentRawSha256 === null
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "existing accepted conversation is missing Raw binding",
    );
  }
  const rawBytes =
    await runtime.filesystem.readAllBytes(
      state.rawRelpath,
      {
        maxBytes:
          256 * 1024 * 1024,
      },
    );
  return Object.freeze({
    baseRevision:
      state.currentRevision,
    baseRawSha256:
      sha256Bytes(rawBytes),
    baseIndexSha256,
  });
}

/** Exported only so the same-Raw guard can be tested before any staging. */
export async function commitAcceptedCandidate(input: {
  readonly request:
    CanonicalArchiveObjectRequest;
  readonly runtime:
    ProductionArchiveRuntime;
  readonly candidate:
    CanonicalIngestionCandidate;
  readonly location:
    CandidateLocation;
  readonly baseline:
    RawNormalizedBaseline;
  readonly sourceAssessment:
    ReturnType<
      typeof assessOfficialExportIngestion
    >;
  readonly verification:
    CandidateVerificationBundle;
  readonly attachments:
    PreparedProductionAttachments;
  readonly current:
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
      >
    >;
  readonly comparison:
    CandidateComparisonResult | null;
  readonly now: () => string;
}): Promise<CanonicalArchiveObjectResult> {
  if (
    input.current !== null &&
    input.comparison !== null &&
    input.current.currentRawSha256 ===
      baselineArtifact(
        input.baseline,
        "raw",
      ).sha256
  ) {
    // Defence in depth (before any staging): T007 forbids a changed revision
    // whose Raw hash is unchanged. Routing must never reach here.
    throw new ProductionCanonicalEngineError(
      "SAME_RAW_CHANGED_REVISION",
      "refusing to stage a changed revision whose stored Raw hash is unchanged",
    );
  }
  const archiveFlags = candidateArchiveFlags(
    input.candidate,
  );
  const candidateRevision =
    (input.current?.currentRevision ?? 0) +
    1;
  const verification =
    input.verification;
  if (
    !allRequiredVerificationPassed(
      verification,
    )
  ) {
    return Object.freeze({
      conversationId:
        input.candidate.identity.id,
      terminalDisposition:
        "FAILED" as const,
      comparisonDisposition:
        input.comparison?.disposition ??
        "NEW_OBJECT",
      transactionState: null,
      outputState: "FAILED" as const,
      indexState: "PRESERVED" as const,
      verificationState:
        "FAIL" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId: null,
      evidenceIds:
        Object.freeze([
          "independent-verification-failed",
        ]),
    });
  }

  const verifiedAt = input.now();
  const evidenceIds =
    candidateVerificationEvidenceIds(
      input.candidate.identity.id,
      candidateRevision,
      verification,
    );
  const verificationArtifact =
    buildDownstreamVerificationArtifact({
      baseline: input.baseline,
      candidateRevision,
      runId:
        input.request.runId,
      verifiedAt,
      bundle: verification,
    });
  const derivatives =
    createCandidateDerivativeIndexBinding({
      baseline: input.baseline,
      candidateRevision,
      runId:
        input.request.runId,
      verifiedAt,
      conversationRoot:
        input.location.conversationRoot,
      bundle: verification,
    });
  const startedAt = input.now();
  const commitId = identifier(
    "commit",
    [
      input.request.runId,
      String(
        input.request.ordinal,
      ),
      input.candidate.identity.id,
      input.candidate.rawSha256,
    ],
  );
  const changeId = identifier(
    "change",
    [commitId],
  );
  const base = await observedBase(
    input.runtime,
    input.current,
  );
  const targetRoot =
    input.location.conversationRoot.replace(
      /\/+$/,
      "",
    );
  const previousRoot =
    input.current === null
      ? null
      : input.current.canonicalRelpath.replace(
          /\/+$/,
          "",
        );
  const physicalRelocation =
    previousRoot !== null &&
    archivePathEquivalenceKey(
      previousRoot,
    ) !==
      archivePathEquivalenceKey(
        targetRoot,
      );
  const baseRawSourcePath =
    physicalRelocation &&
    input.current !== null &&
    input.current.rawRelpath !== null
      ? input.current.rawRelpath
      : undefined;
  const obsoleteAcceptedPaths =
    physicalRelocation &&
    previousRoot !== null
      ? Object.freeze([
          ...input.baseline.artifacts.map(
            (artifact) =>
              previousRoot +
              "/" +
              artifact.relativePath,
          ),
          previousRoot +
            "/" +
            verificationArtifact.relativePath,
        ])
      : Object.freeze([] as string[]);

  const observeAcceptedBase =
    async () => {
      const indexHash =
        await input.runtime
          .currentIndexSha256();
      if (input.current === null) {
        return {
          baseRevision: null,
          baseRawSha256: null,
          baseIndexSha256:
            indexHash,
        };
      }
      if (
        input.current.rawRelpath ===
          null
      ) {
        throw new ProductionCanonicalEngineError(
          "ACCEPTED_STATE_CORRUPT",
          "accepted state lost Raw path during mutation guard",
        );
      }
      const raw =
        await input.runtime.filesystem
          .readAllBytes(
            input.current.rawRelpath,
            {
              maxBytes:
                256 * 1024 * 1024,
            },
          );
      return {
        baseRevision:
          input.current.currentRevision,
        baseRawSha256:
          sha256Bytes(raw),
        baseIndexSha256:
          indexHash,
      };
    };

  const coordinator =
    input.runtime.createCoordinator(
      commitId,
      observeAcceptedBase,
    );

  try {
    const result =
      await coordinator.runExclusive(
        base,
        async (context) => {
          await context.assertHeld();

          await assertNewLocationSafeUnderLease({
            runtime:
              input.runtime,
            candidate:
              input.candidate,
            location:
              input.location,
          });
          await context.assertHeld();

          if (input.current === null) {
            await input.runtime.worker.client
              .applyInitialProductionAcceptance(
                {
                  changeId,
                  commitId,
                  conversationId:
                    input.candidate.identity.id,
                  runId:
                    input.request.runId,
                  displayTitle:
                    input.candidate.displayTitle,
                  canonicalRelpath:
                    input.location
                      .conversationRelpath,
                  sourceScope:
                    input.location.sourceScope,
                  projectId:
                    input.location.projectId,
                  projectDisplayName:
                    input.location
                      .projectDisplayName,
                  projectCanonicalRelpath:
                    input.location
                      .projectCanonicalRelpath,
                  acceptedAt: verifiedAt,
                  observedAt:
                    input.candidate.observedAt,
                  transactionStartedAt:
                    startedAt,
                  rawRelpath:
                    input.location
                      .conversationRoot +
                    "/Raw Conversation.json",
                  currentRawSha256:
                    baselineArtifact(
                      input.baseline,
                      "raw",
                    ).sha256,
                  sourceFingerprint:
                    input.candidate
                      .sourceFingerprint,
                  sourceClass:
                    input.sourceAssessment
                      .trustClass,
                  completenessState:
                    input.sourceAssessment
                      .completenessState,
                  ...archiveFlags,
                  diagnosticCodes:
                    input.candidate.diagnostics.map(
                      (diagnostic) => diagnostic.code,
                    ),
                  counts:
                    structuralCounts(
                      input.baseline,
                      input.candidate,
                    ),
                  baseIndexSha256:
                    base.baseIndexSha256,
                },
                derivatives,
                input.attachments.bindings,
              );
          } else {
            const comparison =
              input.comparison;
            if (comparison === null) {
              throw new Error(
                "changed acceptance requires T018 comparison evidence",
              );
            }
            const ledgerKind =
              comparison.ledgerKind;
            if (
              ledgerKind !== "increment" &&
              ledgerKind !== "repair"
            ) {
              throw new Error(
                "changed acceptance requires T018 increment/repair ledger intent",
              );
            }
            await input.runtime.worker.client
              .applyChangedProductionAcceptance(
                {
                  changeId,
                  commitId,
                  conversationId:
                    input.candidate.identity.id,
                  runId:
                    input.request.runId,
                  kind: ledgerKind,
                  classification:
                    comparison.classification,
                  acceptanceReason:
                    comparison.reasonCodes.join(","),
                  acceptedAt: verifiedAt,
                  observedAt:
                    input.candidate.observedAt,
                  transactionStartedAt:
                    startedAt,
                  rawRelpath:
                    input.location
                      .conversationRoot +
                    "/Raw Conversation.json",
                  currentRawSha256:
                    baselineArtifact(
                      input.baseline,
                      "raw",
                    ).sha256,
                  sourceFingerprint:
                    input.candidate
                      .sourceFingerprint,
                  sourceClass:
                    input.sourceAssessment
                      .trustClass,
                  completenessState:
                    input.sourceAssessment
                      .completenessState,
                  ...archiveFlags,
                  diagnosticCodes:
                    input.candidate.diagnostics.map(
                      (diagnostic) => diagnostic.code,
                    ),
                  counts:
                    structuralCounts(
                      input.baseline,
                      input.candidate,
                    ),
                  baseIndexSha256:
                    base.baseIndexSha256,
                  location:
                    Object.freeze({
                      displayTitle:
                        input.candidate
                          .displayTitle,
                      canonicalRelpath:
                        input.location
                          .conversationRelpath,
                      sourceScope:
                        input.location
                          .sourceScope,
                      projectId:
                        input.location
                          .projectId,
                      projectDisplayName:
                        input.location
                          .projectDisplayName,
                      projectCanonicalRelpath:
                        input.location
                          .projectCanonicalRelpath,
                    }),
                },
                derivatives,
                input.attachments.bindings,
              );
          }

          const candidateIndexBytes =
            await input.runtime.worker.client
              .exportDatabase();
          const preparation =
            verificationPreparation(
              input.baseline,
              verificationArtifact,
              {
                conversationRoot:
                  input.location
                    .conversationRoot,
                commitId,
                runId:
                  input.request.runId,
                startedAt,
                baseRevision:
                  base.baseRevision,
                baseRawSha256:
                  base.baseRawSha256,
                ...(baseRawSourcePath ===
                undefined
                  ? {}
                  : { baseRawSourcePath }),
                baseIndexSha256:
                  base.baseIndexSha256,
                candidateIndexSha256:
                  sha256Bytes(
                    candidateIndexBytes,
                  ),
                attachmentArtifacts:
                  input.attachments.artifacts,
                obsoleteAcceptedPaths,
              },
            );

          const prepared =
            await prepareConversationTransaction(
              input.runtime.filesystem,
              preparation,
              context.guard,
            );
          const artifactSources = [
            ...input.baseline.artifacts.map(
              (artifact) => ({
                targetPath:
                  input.location
                    .conversationRoot +
                  "/" +
                  artifact.relativePath,
                chunks:
                  [artifact.bytes] as
                    readonly Uint8Array[],
              }),
            ),
            {
              targetPath:
                input.location
                  .conversationRoot +
                "/" +
                verificationArtifact
                  .relativePath,
              chunks:
                [verificationArtifact.bytes] as
                  readonly Uint8Array[],
            },
            ...input.attachments.artifacts.map(
              (artifact) => ({
                targetPath:
                  artifact.targetPath,
                chunks:
                  [artifact.bytes] as
                    readonly Uint8Array[],
              }),
            ),
          ];
          await stageConversationTransactionArtifacts(
            input.runtime.filesystem,
            commitId,
            artifactSources,
            input.now(),
          );
          await markConversationTransactionVerified(
            input.runtime.filesystem,
            commitId,
            {
              deterministicComparisonPassed:
                true,
              normalizationPassed: true,
              requiredOutputsGenerated:
                true,
              independentVerificationPassed:
                true,
              completenessPassed:
                verification.core
                  .completenessPassed,
              evidenceIds,
            },
            verifiedAt,
          );
          await stageConversationTransactionIndex(
            input.runtime.filesystem,
            commitId,
            candidateIndexBytes,
            input.now(),
          );
          const promotion =
            await promoteConversationTransaction(
              input.runtime.filesystem,
              commitId,
              context.guard,
              input.now(),
            );
          return promotion;
        },
      );

    if (input.current !== null) {
      const semanticWorkCueEvidenceId =
        identifier(
          "semantic-work-cue",
          [
            input.candidate.identity.id,
            String(
              result.manifest
                .candidateRevision,
            ),
            input.candidate
              .sourceFingerprint,
          ],
        );
      try {
        const retention =
          await finalizeAcceptedRawRetention(
            input.runtime.filesystem,
            result.manifest,
            {
              semanticWorkCueCommitted:
                true,
              semanticWorkCueEvidenceId,
              finalizedAt:
                input.now(),
            },
          );
        recordOperationalActivity({
          category: "filesystem",
          eventType:
            "retention.accepted-raw-finalized",
          severity:
            retention
              .cleanupPendingPaths
              .length === 0
              ? "info"
              : "warn",
          message:
            "Accepted Raw retention finalization ran after the durable conversation commit.",
          data: Object.freeze({
            runId:
              input.request.runId,
            conversationId:
              input.candidate.identity.id,
            candidateRevision:
              result.manifest
                .candidateRevision,
            semanticWorkCueEvidenceId,
            prunedRawRevisionNumbers:
              retention
                .prunedRawRevisionNumbers,
            alreadyAbsentRevisionNumbers:
              retention
                .alreadyAbsentRevisionNumbers,
            cleanupPendingPaths:
              retention
                .cleanupPendingPaths,
          }),
        });
      } catch (error) {
        recordOperationalActivity({
          category: "error",
          eventType:
            "retention.accepted-raw-deferred",
          severity: "warn",
          message:
            "Accepted Raw retention finalization was deferred after the durable conversation commit.",
          data: Object.freeze({
            runId:
              input.request.runId,
            conversationId:
              input.candidate.identity.id,
            candidateRevision:
              result.manifest
                .candidateRevision,
            semanticWorkCueEvidenceId,
            error:
              error instanceof Error
                ? error.name +
                  ": " +
                  error.message
                : String(error),
          }),
        });
      }
    }

    return Object.freeze({
      conversationId:
        input.candidate.identity.id,
      terminalDisposition:
        "COMMITTED" as const,
      comparisonDisposition:
        input.comparison?.disposition ??
        "NEW_OBJECT",
      transactionState:
        result.manifest.state,
      outputState:
        "SATISFIED" as const,
      indexState:
        "UPDATED" as const,
      verificationState:
        "PASS" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId,
      evidenceIds:
        Object.freeze([
          ...evidenceIds,
          identifier(
            "commit-evidence",
            [commitId],
          ),
        ]),
    });
  } catch (error) {
    try {
      await input.runtime
        .reloadWorkerFromCanonicalIndex();
    } catch {
      // The durable transaction manifest and canonical filesystem
      // remain the recovery authority when reload is not possible.
    }
    throw error;
  }
}

/**
 * BUG-R8-11: identical Raw + attachment identities missing from the accepted
 * index. Write only the missing attachment binaries, bind them to the CURRENT
 * revision, and record an unchanged sync check — all under the writer lease,
 * with the canonical index replaced only after the bytes were read back and
 * verified. No T006 transaction / T007 revision is created because the Raw
 * (the revision authority) did not change.
 */
async function completeIdenticalRawAttachments(input: {
  readonly request:
    CanonicalArchiveObjectRequest;
  readonly runtime:
    ProductionArchiveRuntime;
  readonly candidate:
    CanonicalIngestionCandidate;
  readonly location:
    CandidateLocation;
  readonly attachments:
    PreparedProductionAttachments;
  readonly current: NonNullable<
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
      >
    >
  >;
  readonly comparison:
    CandidateComparisonResult;
  readonly now: () => string;
}): Promise<CanonicalArchiveObjectResult> {
  const currentRoot =
    input.current.canonicalRelpath.replace(
      /\/+$/,
      "",
    );
  const targetRoot =
    input.location.conversationRoot.replace(
      /\/+$/,
      "",
    );
  if (
    archivePathEquivalenceKey(
      currentRoot,
    ) !==
    archivePathEquivalenceKey(
      targetRoot,
    )
  ) {
    throw new ProductionCanonicalEngineError(
      "IDENTICAL_RAW_LOCATION_MISMATCH",
      "identical Raw attachment completion requires the accepted conversation root",
    );
  }
  if (
    input.current.currentRawSha256 ===
    null
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "identical Raw attachment completion requires an accepted Raw hash",
    );
  }
  const acceptedRawSha256 =
    input.current.currentRawSha256;
  const revisionNumber =
    input.current.currentRevision;
  const missing = new Set(
    input.attachments.newAssetIds,
  );
  const bindings = Object.freeze(
    input.attachments.bindings
      .filter((binding) =>
        missing.has(
          binding.logicalIdentity.assetId,
        ),
      )
      .map((binding) =>
        Object.freeze({
          ...binding,
          revisionNumber,
        }),
      ),
  );
  const completionId = identifier(
    "attachment-completion",
    [
      input.request.runId,
      input.candidate.identity.id,
      acceptedRawSha256,
    ],
  );
  const indexSha =
    await input.runtime
      .currentIndexSha256();
  const written: string[] = [];
  let applied:
    | Awaited<
        ReturnType<
          ProductionArchiveRuntime["worker"]["client"]["applyIdenticalRawAttachmentCompletion"]
        >
      >
    | null = null;
  try {
    await persistIndexOnly(
      input.runtime,
      completionId,
      indexSha,
      async () => {
        for (const artifact of input
          .attachments.artifacts) {
          if (
            await input.runtime.filesystem.fileExists(
              artifact.targetPath,
            )
          ) {
            const occupant =
              await input.runtime.filesystem.readAllBytes(
                artifact.targetPath,
                {
                  maxBytes:
                    MAX_PRODUCTION_ATTACHMENT_BYTES,
                },
              );
            if (
              occupant.byteLength !==
                artifact.bytes.byteLength ||
              sha256Bytes(occupant) !==
                artifact.sha256
            ) {
              throw new ProductionCanonicalEngineError(
                "TRUE_COLLISION",
                "attachment completion path is occupied by different bytes: " +
                  artifact.targetPath,
              );
            }
          } else {
            await input.runtime.filesystem.writeChunks(
              artifact.targetPath,
              [artifact.bytes],
            );
            written.push(
              artifact.targetPath,
            );
          }
          const readBack =
            await input.runtime.filesystem.readAllBytes(
              artifact.targetPath,
              {
                maxBytes:
                  MAX_PRODUCTION_ATTACHMENT_BYTES,
              },
            );
          if (
            readBack.byteLength !==
              artifact.bytes.byteLength ||
            sha256Bytes(readBack) !==
              artifact.sha256
          ) {
            throw new ProductionCanonicalEngineError(
              "ASSET_HASH_DRIFT",
              "attachment completion read-back verification failed: " +
                artifact.targetPath,
            );
          }
        }
        applied =
          await input.runtime.worker.client
            .applyIdenticalRawAttachmentCompletion(
              {
                conversationId:
                  String(
                    input.candidate.identity.id,
                  ),
                runId:
                  input.request.runId,
                checkedAt:
                  input.now(),
                candidateRawSha256:
                  acceptedRawSha256,
                revisionNumber,
                classification:
                  "identical-raw-attachment-completion",
                ...candidateArchiveFlags(
                  input.candidate,
                ),
              },
              bindings,
            );
      },
    );
  } catch (error) {
    for (const path of written) {
      try {
        await input.runtime.filesystem.removeFile(
          path,
        );
      } catch {
        // Unindexed bytes are inert; preserve the primary failure.
      }
    }
    throw error;
  }
  const completed =
    applied as
      | {
          readonly revisionNumber: number;
          readonly rawSha256: string;
          readonly assetsCreated: number;
        }
      | null;
  if (
    completed === null ||
    completed.revisionNumber !==
      revisionNumber ||
    completed.rawSha256 !==
      acceptedRawSha256
  ) {
    throw new ProductionCanonicalEngineError(
      "ACCEPTED_STATE_CORRUPT",
      "identical Raw attachment completion did not bind to the accepted current revision",
    );
  }
  recordOperationalActivity({
    category: "filesystem",
    eventType:
      "attachments.identical-raw-completed",
    message:
      "Missing attachment binaries for an unchanged Raw were completed on the current accepted revision.",
    data: Object.freeze({
      runId:
        input.request.runId,
      conversationId:
        String(
          input.candidate.identity.id,
        ),
      revisionNumber,
      completedAssetCount:
        missing.size,
      writtenFileCount:
        written.length,
      comparisonClassification:
        input.comparison.classification,
    }),
  });
  return Object.freeze({
    conversationId:
      input.candidate.identity.id,
    terminalDisposition:
      "UNCHANGED" as const,
    comparisonDisposition:
      "SKIP_IDENTICAL" as const,
    transactionState: null,
    outputState:
      "PRESERVED" as const,
    indexState:
      "UPDATED" as const,
    verificationState:
      "PASS" as const,
    archiveAuthority:
      CANONICAL_ARCHIVE_AUTHORITY,
    commitId: null,
    evidenceIds:
      Object.freeze([
        "IDENTICAL_RAW_ATTACHMENT_COMPLETION",
        "DETERMINISTIC_CANONICAL_RAW_HASH_MATCH",
        "ATTACHMENTS_COMPLETED:" +
          String(missing.size),
      ]),
  });
}

async function persistIndexOnly(
  runtime: ProductionArchiveRuntime,
  runOrCommitId: string,
  expectedIndexSha256: string,
  mutate: () => Promise<void>,
): Promise<void> {
  const coordinator =
    runtime.createCoordinator(
      runOrCommitId,
      async () => ({
        baseRevision: null,
        baseRawSha256: null,
        baseIndexSha256:
          await runtime
            .currentIndexSha256(),
      }),
    );
  try {
    await coordinator.runExclusive(
      {
        baseRevision: null,
        baseRawSha256: null,
        baseIndexSha256:
          expectedIndexSha256,
      },
      async (context) => {
        await context.assertHeld();
        await mutate();
        const bytes =
          await runtime.worker.client
            .exportDatabase();
        await runtime.replaceCanonicalIndex(
          bytes,
        );
        await context.assertHeld();
      },
    );
  } catch (error) {
    try {
      await runtime
        .reloadWorkerFromCanonicalIndex();
    } catch {
      // Preserve the primary failure.
    }
    throw error;
  }
}

async function refreshUnchangedOutputFormat(input: {
  readonly request: CanonicalArchiveObjectRequest;
  readonly runtime: ProductionArchiveRuntime;
  readonly candidate: CanonicalIngestionCandidate;
  readonly location: CandidateLocation;
  readonly baseline: RawNormalizedBaseline;
  readonly verification: CandidateVerificationBundle;
  readonly current: NonNullable<
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
      >
    >
  >;
  readonly classification: string;
  readonly now: () => string;
}): Promise<CanonicalArchiveObjectResult | null> {
  if (
    !outputFormatNeedsRefresh(
      input.current.outputFormatVersion,
    ) ||
    input.current.currentRawSha256 === null ||
    input.current.currentRevision < 1 ||
    input.current.rawRelpath === null
  ) {
    return null;
  }
  // REQ-OUT-034/43.2: regenerate from the ACCEPTED Raw bytes and stored
  // attachment evidence. The candidate detail may be formatted differently
  // while T018 still says SKIP_IDENTICAL; it is never written.
  const acceptedRoot = input.current.canonicalRelpath.replace(
    /\/+$/,
    "",
  );
  let accepted: Awaited<
    ReturnType<typeof buildAcceptedOutputBaseline>
  > | null = null;
  try {
    accepted = await buildAcceptedOutputBaseline({
      runtime: input.runtime,
      conversationId: String(input.candidate.identity.id),
      state: input.current,
      root: acceptedRoot,
    });
  } catch {
    accepted = null;
  }
  if (
    accepted === null ||
    !allRequiredVerificationPassed(accepted.bundle)
  ) {
    return Object.freeze({
      conversationId:
        input.candidate.identity.id,
      terminalDisposition: "FAILED" as const,
      comparisonDisposition:
        "SKIP_IDENTICAL" as const,
      transactionState: null,
      outputState: "FAILED" as const,
      indexState: "PRESERVED" as const,
      verificationState: "FAIL" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId: null,
      evidenceIds: Object.freeze([
        "OUTPUT_FORMAT_REFRESH_BLOCKED",
      ]),
    });
  }
  const acceptedBaseline = accepted.baseline;
  const acceptedVerification = accepted.bundle;

  const commitId = identifier("refresh", [
    input.request.runId,
    input.candidate.identity.id,
    input.current.currentRawSha256,
  ]);
  const root = acceptedRoot;
  const legacyPath =
    root + "/" + FULL_FIDELITY_DOCX_FILENAME;
  const startedAt = input.now();
  const observeAcceptedBase = async () => {
    const indexHash =
      await input.runtime.currentIndexSha256();
    const rawBytes =
      await input.runtime.filesystem.readAllBytes(
        input.current.rawRelpath ?? "",
        { maxBytes: 256 * 1024 * 1024 },
      );
    return {
      baseRevision: input.current.currentRevision,
      baseRawSha256: sha256Bytes(rawBytes),
      baseIndexSha256: indexHash,
    };
  };
  const coordinator =
    input.runtime.createCoordinator(
      commitId,
      observeAcceptedBase,
    );
  try {
    const promotion =
      await coordinator.runExclusive(
        await observeAcceptedBase(),
        async (context) => {
          await context.assertHeld();
          const base = await observeAcceptedBase();
          if (
            base.baseRawSha256 !==
              input.current.currentRawSha256 ||
            base.baseRevision !==
              input.current.currentRevision
          ) {
            throw new ProductionCanonicalEngineError(
              "ACCEPTED_STATE_CORRUPT",
              "accepted Raw changed before output format refresh",
            );
          }
          const binding =
            createCandidateDerivativeIndexBinding({
              baseline: acceptedBaseline,
              candidateRevision:
                input.current.currentRevision,
              runId: input.request.runId,
              verifiedAt: startedAt,
              conversationRoot: root,
              bundle: acceptedVerification,
            });
          await input.runtime.worker.client.applyCurrentOutputBindings(
            binding,
          );
          await input.runtime.worker.client.applyUnchangedProductionCheck(
            {
              conversationId:
                input.candidate.identity.id,
              runId: input.request.runId,
              checkedAt: startedAt,
              classification:
                input.classification,
              candidateRawSha256:
                input.candidate.rawSha256,
              ...candidateArchiveFlags(
                input.candidate,
              ),
            },
          );
          const candidateIndexBytes =
            await input.runtime.worker.client.exportDatabase();
          const legacyExists =
            await input.runtime.filesystem.fileExists(
              legacyPath,
            );
          return executeInPlaceOutputFormatRefresh({
            filesystem: input.runtime.filesystem,
            baseline: acceptedBaseline,
            bundle: acceptedVerification,
            conversationRoot: root,
            commitId,
            runId: input.request.runId,
            baseRevision:
              input.current.currentRevision,
            baseRawSha256:
              input.current.currentRawSha256 ?? "",
            baseIndexSha256:
              base.baseIndexSha256 ?? "",
            candidateIndexBytes,
            timestamps: {
              startedAt,
              stagedAt: input.now(),
              verifiedAt: input.now(),
              indexStagedAt: input.now(),
            },
            guard: context.guard,
            promotionGuard: context.guard,
            promotedAt: input.now(),
            ...(legacyExists
              ? {
                  obsoleteAcceptedPaths:
                    Object.freeze([legacyPath]),
                }
              : {}),
          });
        },
      );
    recordOperationalActivity({
      category: "processing",
      eventType: "outputs.refresh-committed",
      message:
        "Older output format regenerated locally from the accepted Raw without a new revision.",
      data: Object.freeze({
        runId: input.request.runId,
        conversationId:
          input.candidate.identity.id,
        revision: input.current.currentRevision,
        commitId,
      }),
    });
    return Object.freeze({
      conversationId:
        input.candidate.identity.id,
      terminalDisposition: "UNCHANGED" as const,
      comparisonDisposition:
        "SKIP_IDENTICAL" as const,
      transactionState:
        promotion.promotion.manifest.state,
      outputState: "SATISFIED" as const,
      indexState: "UPDATED" as const,
      verificationState: "PASS" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId,
      evidenceIds: Object.freeze([
        "OUTPUT_FORMAT_REFRESH",
        "DETERMINISTIC_CANONICAL_RAW_HASH_MATCH",
      ]),
    });
  } catch (error) {
    try {
      await input.runtime.reloadWorkerFromCanonicalIndex();
    } catch {
      // Keep the refresh failure.
    }
    recordOperationalActivity({
      category: "error",
      eventType: "outputs.refresh-failed",
      severity: "error",
      message:
        "Local output format refresh failed before the conversation was published.",
      data: Object.freeze({
        runId: input.request.runId,
        conversationId:
          input.candidate.identity.id,
        errorName:
          error instanceof Error
            ? error.name
            : "UnknownError",
        errorMessage:
          error instanceof Error
            ? error.message
            : String(error),
      }),
    });
    return Object.freeze({
      conversationId:
        input.candidate.identity.id,
      terminalDisposition: "FAILED" as const,
      comparisonDisposition:
        "SKIP_IDENTICAL" as const,
      transactionState: null,
      outputState: "FAILED" as const,
      indexState: "PRESERVED" as const,
      verificationState: "FAIL" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId: null,
      evidenceIds: Object.freeze([
        "OUTPUT_FORMAT_REFRESH_FAILED",
      ]),
    });
  }
}

export async function reconcileProductionTransactionRecovery(
  runtime: ProductionArchiveRuntime,
  now: string,
): Promise<ConversationTransactionRecoveryHealth> {
  const before =
    await inspectConversationTransactionRecoveryHealth(
      runtime.filesystem,
    );
  if (before.ready) {
    return before;
  }

  const after =
    await reconcileConversationTransactionRecovery(
      runtime.filesystem,
      now,
    );
  await runtime.reloadWorkerFromCanonicalIndex();
  return after;
}

export interface ProductionConversationRecoveryHealth {
  readonly conversationId: string;
  readonly ready: boolean;
  readonly indexed: boolean;
  readonly missingPaths: readonly string[];
  readonly attachmentIssueCount: number;
}

const REQUIRED_PRODUCTION_RECOVERY_FILES = Object.freeze([
  "Raw Conversation.json",
  "Normalized Conversation.json",
  "Conversation.md",
  "Conversation.docx",
  "Conversation - Full Fidelity.md",
  "_verification.json",
  "_record.json",
]);

export async function inspectProductionConversationRecoveryHealth(
  runtime: ProductionArchiveRuntime,
  conversationId: string,
  localProcessingPool:
    LocalProcessingPool | null = null,
): Promise<ProductionConversationRecoveryHealth> {
  const state =
    await runtime.worker.client
      .productionConversationState(
        conversationId,
      );
  if (state === null) {
    return Object.freeze({
      conversationId,
      ready: false,
      indexed: false,
      missingPaths:
        Object.freeze([]),
      attachmentIssueCount: 0,
    });
  }

  const root =
    state.canonicalRelpath.replace(
      /\/+$/,
      "",
    );
  const missingPaths: string[] = [];
  for (
    const name of
      REQUIRED_PRODUCTION_RECOVERY_FILES
  ) {
    const path = root + "/" + name;
    if (
      !(await runtime.filesystem.fileExists(
        path,
      ))
    ) {
      missingPaths.push(path);
    }
  }

  const attachments =
    await runtime.worker.client
      .productionConversationAttachments(
        conversationId,
      );
  let attachmentIssueCount = 0;
  for (const attachment of attachments) {
    if (
      attachment.integrityState !==
        "VERIFIED"
    ) {
      attachmentIssueCount += 1;
      continue;
    }
    try {
      await verifyExistingAttachment(
        runtime,
        attachment,
        localProcessingPool,
      );
    } catch {
      attachmentIssueCount += 1;
    }
  }

  return Object.freeze({
    conversationId,
    ready:
      missingPaths.length === 0 &&
      attachmentIssueCount === 0,
    indexed: true,
    missingPaths:
      Object.freeze(missingPaths),
    attachmentIssueCount,
  });
}

async function healthyRecoveryResult(
  request: CanonicalArchiveObjectRequest,
  runtime: ProductionArchiveRuntime,
  localProcessingPool:
    LocalProcessingPool | null,
): Promise<CanonicalArchiveObjectResult> {
  const health =
    await inspectProductionConversationRecoveryHealth(
      runtime,
      String(
        request.selection.conversationId,
      ),
      localProcessingPool,
    );
  if (!health.indexed) {
    return Object.freeze({
      conversationId:
        request.selection.conversationId,
      terminalDisposition:
        "UNAVAILABLE" as const,
      comparisonDisposition:
        "NOT_APPLICABLE" as const,
      transactionState: null,
      outputState:
        "NOT_APPLICABLE" as const,
      indexState:
        "PRESERVED" as const,
      verificationState:
        "NOT_RUN" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId: null,
      evidenceIds:
        Object.freeze([
          "recovery-conversation-not-indexed",
        ]),
    });
  }

  const indexValidation =
    await runtime.worker.client.validate();
  if (
    !indexValidation.valid ||
    !health.ready
  ) {
    return Object.freeze({
      conversationId:
        request.selection.conversationId,
      terminalDisposition:
        "UNAVAILABLE" as const,
      comparisonDisposition:
        "NOT_APPLICABLE" as const,
      transactionState: null,
      outputState:
        "PRESERVED" as const,
      indexState:
        indexValidation.valid
          ? "PRESERVED"
          : "FAILED",
      verificationState:
        "WARN" as const,
      archiveAuthority:
        CANONICAL_ARCHIVE_AUTHORITY,
      commitId: null,
      evidenceIds:
        Object.freeze([
          "recovery-requires-filesystem-reconciliation",
        ]),
    });
  }

  return Object.freeze({
    conversationId:
      request.selection.conversationId,
    terminalDisposition:
      "UNCHANGED" as const,
    comparisonDisposition:
      "NOT_APPLICABLE" as const,
    transactionState: null,
    outputState:
      "PRESERVED" as const,
    indexState:
      "PRESERVED" as const,
    verificationState:
      "PASS" as const,
    archiveAuthority:
      CANONICAL_ARCHIVE_AUTHORITY,
    commitId: null,
    evidenceIds:
      Object.freeze([
        "recovery-health-check-pass",
      ]),
  });
}

function rawBaselineSource(
  candidate: CanonicalIngestionCandidate,
): RawBaselineSource {
  const bytes = candidate.originalRawBytes;
  if (bytes !== undefined) {
    return Object.freeze({
      authority: "original-bytes",
      bytes,
    });
  }
  return Object.freeze({
    authority: "canonical-object",
    value: candidate.rawSource,
  });
}

function contentFreeRejection(
  error: unknown,
): {
  readonly reasonCode: string;
  readonly reason: string;
} {
  if (error instanceof RawNormalizedBaselineError) {
    return Object.freeze({
      reasonCode: error.code,
      reason: error.message,
    });
  }
  return Object.freeze({
    reasonCode: "INVALID_RAW_JSON",
    reason: "raw conversation JSON did not parse",
  });
}

async function preserveRejectedConversationBody(input: {
  readonly runtime: ProductionArchiveRuntime;
  readonly request: CanonicalArchiveObjectRequest;
  readonly conversationId: string;
  readonly bytes: Uint8Array;
  readonly reasonCode: string;
  readonly reason: string;
  readonly now: () => string;
}): Promise<CanonicalArchiveObjectResult> {
  const state =
    await input.runtime.worker.client.productionConversationState(
      input.conversationId,
    );
  const planned =
    state?.canonicalRelpath.replace(/\/+$/, "") ??
    planArchiveLayout({
      budget: input.runtime.pathBudget,
      generalConversations: [
        {
          identity: conversationIdentity(
            input.conversationId,
          ),
          originalTitle: input.conversationId,
        },
      ],
    }).generalConversations[0]?.root;
  if (planned === undefined) {
    throw new ProductionCanonicalEngineError(
      "SOURCE_CONVERSATION_MISSING",
      "rejected conversation bytes could not be placed",
    );
  }
  const rawSha256 = sha256Bytes(input.bytes);
  // One directory per rejected body (keyed by its SHA-256) so a later
  // rejection never replaces an earlier rejected artifact.
  const directory =
    planned +
    "/" +
    REJECTED_CANDIDATES_DIRECTORY +
    "/" +
    rawSha256;
  const rawRelativePath =
    directory + "/" + RAW_CONVERSATION_FILENAME;
  const manifestRelativePath =
    directory + "/candidate-manifest.json";
  let pathsFit = true;
  try {
    assertArchiveRelativePathFits(
      rawRelativePath,
      input.runtime.pathBudget,
    );
    assertArchiveRelativePathFits(
      manifestRelativePath,
      input.runtime.pathBudget,
    );
  } catch (error) {
    if (
      !(error instanceof ArchivePathPlanningError) ||
      error.code !== "PATH_BUDGET_EXHAUSTED"
    ) {
      throw error;
    }
    pathsFit = false;
    recordOperationalActivity({
      category: "filesystem",
      eventType: "rejected-candidate.path-budget-exhausted",
      severity: "warn",
      message:
        "Rejected candidate files were not written because an archive-relative path exceeds the portable path budget.",
      data: Object.freeze({
        conversationId: input.conversationId,
        reasonCode: "PATH_BUDGET_EXHAUSTED",
        rawRelativeLength: rawRelativePath.length,
        manifestRelativeLength: manifestRelativePath.length,
      }),
    });
  }
  if (pathsFit) {
    await input.runtime.filesystem.writeBytes(
      rawRelativePath,
      input.bytes,
    );
    await input.runtime.filesystem.writeBytes(
      manifestRelativePath,
      rejectedCandidateManifestBytes({
        conversationId: input.conversationId,
        reasonCode: input.reasonCode,
        reason: input.reason,
        rawSha256,
        observedAt: input.now(),
        byteLength: input.bytes.byteLength,
      }),
    );
  }
  if (
    state !== null &&
    state.currentRawSha256 !== null &&
    state.completenessState !== null
  ) {
    const indexSha =
      await input.runtime.currentIndexSha256();
    const rejectionId = identifier("rejection", [
      input.request.runId,
      input.conversationId,
      rawSha256,
    ]);
    await persistIndexOnly(
      input.runtime,
      rejectionId,
      indexSha,
      async () => {
        await input.runtime.worker.client.applyRejectedProductionCandidate(
          {
            rejectionId,
            conversationId: input.conversationId,
            runId: input.request.runId,
            observedAt: input.now(),
            classification: "rejected-raw",
            rejectionReason:
              input.reasonCode + ": " + input.reason,
            completenessState: state.completenessState,
            candidateRawSha256: rawSha256,
            counts: Object.freeze({
              messageCount: 0,
              exchangeCount: 0,
              assetCount: 0,
            }),
          },
        );
      },
    );
  }
  return Object.freeze({
    conversationId: conversationIdentity(
      input.conversationId,
    ).id,
    terminalDisposition: "REJECTED" as const,
    comparisonDisposition:
      state === null
        ? ("NOT_APPLICABLE" as const)
        : ("REJECT_PRESERVE_ACCEPTED" as const),
    transactionState: null,
    outputState: "PRESERVED" as const,
    indexState:
      state !== null && state.currentRawSha256 !== null
        ? ("UPDATED" as const)
        : ("PRESERVED" as const),
    verificationState: "FAIL" as const,
    archiveAuthority: CANONICAL_ARCHIVE_AUTHORITY,
    commitId: null,
    evidenceIds: Object.freeze([input.reasonCode]),
  });
}

export function createProductionCanonicalEngine(
  options: ProductionCanonicalEngineOptions,
): CanonicalArchiveObjectEnginePort {
  const nowMs =
    options.nowMs ??
    (() => Date.now());
  const sleep =
    options.sleep ??
    defaultSleep;
  const byConversation =
    new Map<string, CanonicalIngestionCandidate>(
      options.source?.result.candidates.map(
        (candidate) => [
          String(
            candidate.identity.id,
          ),
          candidate,
        ],
      ) ?? [],
    );

  return Object.freeze({
    async processConversation(
      request:
        CanonicalArchiveObjectRequest,
    ): Promise<CanonicalArchiveObjectResult> {
      if (request.mode === "recovery") {
        await reconcileProductionTransactionRecovery(
          options.runtime,
          options.now(),
        );
        return healthyRecoveryResult(
          request,
          options.runtime,
          options.localProcessingPool ??
            null,
        );
      }

      if (options.source === null) {
        throw new ProductionCanonicalEngineError(
          "SOURCE_REQUIRED",
          "Full Export, Incremental Sync, and Current Thread require an assessed live or prepared source",
        );
      }
      const selectedConversationId =
        String(
          request.selection
            .conversationId,
        );
      const candidate =
        byConversation.get(
          selectedConversationId,
        );
      if (candidate === undefined) {
        const rejected =
          rejectedLiveConversationBodies(
            options.source.result,
          ).find(
            (item) =>
              item.conversationId ===
              selectedConversationId,
          );
        if (rejected === undefined) {
          throw new ProductionCanonicalEngineError(
            "SOURCE_CONVERSATION_MISSING",
            "selected canonical conversation is not present in the resolved live/prepared source",
          );
        }
        return preserveRejectedConversationBody({
          runtime: options.runtime,
          request,
          conversationId:
            selectedConversationId,
          bytes: rejected.bytes,
          reasonCode: rejected.reasonCode,
          reason: rejected.reason,
          now: options.now,
        });
      }

      const current =
        await options.runtime.worker.client
          .productionConversationState(
            candidate.identity.id,
          );
      const location =
        await planCandidateLocation(
          options.runtime,
          candidate,
          {
            runId:
              request.runId,
            now:
              options.now,
            nowMs,
            sleep,
            decisionPort:
              options.collisionDecision,
          },
        );

      if (
        candidate.originalRawBytes !==
        undefined
      ) {
        try {
          assertAcceptableRawConversationBytes(
            candidate.originalRawBytes,
            candidate.identity.id,
          );
        } catch (error) {
          const rejection =
            contentFreeRejection(error);
          return preserveRejectedConversationBody({
            runtime: options.runtime,
            request,
            conversationId:
              candidate.identity.id,
            bytes:
              candidate.originalRawBytes,
            reasonCode:
              rejection.reasonCode,
            reason: rejection.reason,
            now: options.now,
          });
        }
      }

      const presentation =
        basePresentation();
      let baseline =
        await buildRawNormalizedBaseline({
          raw: rawBaselineSource(
            candidate,
          ),
          normalized:
            candidate.normalized,
          presentation,
        });
      const preliminaryAssessment =
        constrainStructuredSourceDiscovery(
          assessOfficialExportIngestion(
            singleCandidateSource(
              options.source.result,
              candidate,
            ),
          ),
          candidateDiscovery(
            options.source,
            String(
              candidate.identity.id,
            ),
          ),
        );
      const sourceCompleteness =
        sourceCompletenessInput(
          options.source,
          preliminaryAssessment,
        );
      const candidateRevision =
        (current?.currentRevision ?? 0) +
        1;
      recordOperationalActivity({
        category: "verification",
        eventType:
          "verification.preliminary-started",
        message:
          "Independent preliminary derivative verification started before canonical acceptance.",
        data: Object.freeze({
          runId:
            request.runId,
          conversationId:
            String(
              candidate.identity.id,
            ),
          candidateRevision,
          trustClass:
            preliminaryAssessment
              .trustClass,
          completenessState:
            preliminaryAssessment
              .completenessState,
        }),
      });
      // The preliminary render carries no stored-file evidence yet, so it has
      // no attachment links and no accepted stored path to check them against;
      // the evidence-bearing render below is verified against its stored paths.
      let preliminaryVerification =
        await verifyCandidateDerivatives(
          baseline,
          sourceCompleteness,
        );
      const failedCoreChecks =
        preliminaryVerification.core.checks
          .filter(
            (check) =>
              check.disposition !==
              "pass",
          )
          .map((check) =>
            Object.freeze({
              id: check.id,
              disposition:
                check.disposition,
              detail:
                check.detail,
            }),
          );
      const failedMarkdownChecks =
        preliminaryVerification.markdown.checks
          .filter(
            (check) =>
              check.disposition !==
              "pass",
          )
          .map((check) =>
            Object.freeze({
              id: check.id,
              disposition:
                check.disposition,
              detail:
                check.detail,
            }),
          );
      const failedDocxChecks =
        preliminaryVerification.docx.checks
          .filter(
            (check) =>
              check.disposition !==
              "pass",
          )
          .map((check) =>
            Object.freeze({
              id: check.id,
              disposition:
                check.disposition,
              detail:
                check.detail,
            }),
          );
      recordOperationalActivity({
        category: "verification",
        eventType:
          "verification.preliminary-complete",
        severity:
          allRequiredVerificationPassed(
            preliminaryVerification,
          )
            ? "info"
            : "warn",
        message:
          "Independent preliminary derivative verification completed.",
        data: Object.freeze({
          runId:
            request.runId,
          conversationId:
            String(
              candidate.identity.id,
            ),
          candidateRevision,
          coreDisposition:
            preliminaryVerification
              .core.disposition,
          markdownDisposition:
            preliminaryVerification
              .markdown.disposition,
          docxDisposition:
            preliminaryVerification
              .docx.disposition,
          failedCoreChecks:
            Object.freeze(
              failedCoreChecks,
            ),
          failedMarkdownChecks:
            Object.freeze(
              failedMarkdownChecks,
            ),
          failedDocxChecks:
            Object.freeze(
              failedDocxChecks,
            ),
        }),
      });
      const sourceAssessment =
        withIndependentVerification(
          preliminaryAssessment,
          {
            passed:
              allRequiredVerificationPassed(
                preliminaryVerification,
              ),
            evidenceIds:
              candidateVerificationEvidenceIds(
                candidate.identity.id,
                candidateRevision,
                preliminaryVerification,
              ),
          },
        );

      if (
        !sourceAssessment
          .eligibleForOrdinaryAcceptance
      ) {
        recordOperationalActivity({
          category: "verification",
          eventType:
            "verification.acceptance-blocked",
          severity: "error",
          message:
            "Candidate was blocked before canonical transaction promotion because mandatory verification or source acceptance did not pass.",
          data: Object.freeze({
            runId:
              request.runId,
            conversationId:
              String(
                candidate.identity.id,
              ),
            candidateRevision,
            existingAcceptedRevision:
              current?.currentRevision ??
              null,
            coreDisposition:
              preliminaryVerification
                .core.disposition,
            markdownDisposition:
              preliminaryVerification
                .markdown.disposition,
            docxDisposition:
              preliminaryVerification
                .docx.disposition,
            failedCoreChecks:
              Object.freeze(
                failedCoreChecks,
              ),
            failedMarkdownChecks:
              Object.freeze(
                failedMarkdownChecks,
              ),
            failedDocxChecks:
              Object.freeze(
                failedDocxChecks,
              ),
            source:
              acceptanceBlockedSourceDetail(
                preliminaryAssessment,
                candidate,
              ),
          }),
        });
        return Object.freeze({
          conversationId:
            candidate.identity.id,
          // Round 4: a candidate blocked by mandatory verification is a
          // verifier rejection whether or not an accepted revision exists;
          // it was never "unavailable" from the provider.
          terminalDisposition:
            "REJECTED" as const,
          comparisonDisposition:
            "HOLD_UNCERTAIN" as const,
          transactionState: null,
          outputState:
            "PRESERVED" as const,
          indexState:
            "PRESERVED" as const,
          verificationState:
            preliminaryVerification
              .core
              .independentVerificationPassed
              ? "WARN" as const
              : "FAIL" as const,
          archiveAuthority:
            CANONICAL_ARCHIVE_AUTHORITY,
          commitId: null,
          evidenceIds:
            Object.freeze([
              ...preliminaryVerification
                .core.evidenceIds,
              `T038:${preliminaryVerification.core.disposition}`,
              ...preliminaryVerification.core.checks
                .filter(
                  (check) =>
                    check.disposition !==
                    "pass",
                )
                .map(
                  (check) =>
                    `T038:${check.disposition}:${check.id}`,
                ),
              `T039:${preliminaryVerification.markdown.disposition}`,
              ...preliminaryVerification.markdown.checks
                .filter(
                  (check) =>
                    check.disposition !==
                    "pass",
                )
                .map(
                  (check) =>
                    `T039:${check.disposition}:${check.id}`,
                ),
              `T040:${preliminaryVerification.docx.disposition}`,
              ...preliminaryVerification.docx.checks
                .filter(
                  (check) =>
                    check.disposition !==
                    "pass",
                )
                .map(
                  (check) =>
                    `T040:${check.disposition}:${check.id}`,
                ),
              "source-not-eligible-for-ordinary-acceptance",
            ]),
        });
      }

      const attachments =
        await prepareCandidateAttachments({
          runtime:
            options.runtime,
          source:
            options.source,
          candidate,
          conversationRoot:
            location.conversationRoot,
          revisionNumber:
            candidateRevision,
          firstSeenAt:
            options.now(),
          localProcessingPool:
            options.localProcessingPool ??
            null,
        });

      // BUG-R9-07/08: the transcripts are rendered again with the stored
      // attachment evidence (relative link, size, SHA-256, embedded image)
      // and independently re-verified. If the evidence-bearing outputs do
      // not verify, the already-verified outputs are kept.
      if (
        attachments.evidence !== undefined &&
        attachments.evidence.size > 0
      ) {
        const enriched =
          await buildRawNormalizedBaseline({
            raw: rawBaselineSource(
              candidate,
            ),
            normalized:
              candidate.normalized,
            presentation: Object.freeze({
              ...presentation,
              assets:
                attachments.evidence,
            }),
          });
        // Only stored attachments (bytes hashed and planned under the
        // conversation root) supply paths; a link must match them exactly.
        const storedAssetPaths =
          new Map<string, string>(
            [...attachments.evidence].map(
              ([key, stored]) =>
                [key, stored.relpath] as const,
            ),
          );
        const enrichedVerification =
          await verifyCandidateDerivatives(
            enriched,
            sourceCompleteness,
            storedAssetPaths,
          );
        if (
          allRequiredVerificationPassed(
            enrichedVerification,
          )
        ) {
          baseline = enriched;
          preliminaryVerification =
            enrichedVerification;
        } else {
          recordOperationalActivity({
            category: "verification",
            eventType:
              "verification.asset-evidence-rejected",
            severity: "warn",
            message:
              "Transcripts with stored attachment evidence did not verify; the verified transcripts without it were kept.",
            data: Object.freeze({
              runId:
                request.runId,
              conversationId:
                String(
                  candidate.identity.id,
                ),
            }),
          });
        }
      }

      if (current === null) {
        return commitAcceptedCandidate({
          request,
          runtime:
            options.runtime,
          candidate,
          location,
          baseline,
          sourceAssessment,
          verification:
            preliminaryVerification,
          attachments,
          current,
          comparison: null,
          now: options.now,
        });
      }

      const accepted =
        await acceptedCandidate(
          options.runtime,
          current,
        );
      const comparison =
        compareCanonicalCandidates({
          accepted,
          acceptedSource:
            acceptedSource(current),
          candidate,
          candidateSource:
            sourceAssessment,
          discovery: {
            ...candidateDiscovery(
              options.source,
              String(
                candidate.identity.id,
              ),
            ),
            acceptedObservedAt:
              current.sourceObservedAt,
            candidateObservedAt:
              candidate.observedAt,
          },
        });

      // One fact, used everywhere: the stored Raw bytes are unchanged. The
      // candidate canonical-JSON hash is a legacy alias for canonical-object
      // Raw only; for byte-authoritative Raw the stored-bytes hash decides.
      const storedRawUnchanged =
        current.currentRawSha256 ===
          baselineArtifact(
            baseline,
            "raw",
          ).sha256 ||
        current.currentRawSha256 ===
          candidate.rawSha256;
      // Claimed only when the candidate canonical-JSON hash really equals the
      // accepted Raw hash (canonical-object Raw); original-bytes Raw can be
      // unchanged without any canonical hash match.
      const canonicalRawHashMatch =
        current.currentRawSha256 ===
        candidate.rawSha256;
      const route = sameRawRoute({
        storedRawUnchanged,
        newAssetIds:
          attachments.newAssetIds,
        comparisonDisposition:
          comparison.disposition,
      });

      switch (route) {
        case "preserve-accepted": {
          const indexSha =
            await options.runtime
              .currentIndexSha256();
          const rejectionId =
            identifier(
              "rejection",
              [
                request.runId,
                candidate.identity.id,
                candidate.rawSha256,
              ],
            );
          await persistIndexOnly(
            options.runtime,
            rejectionId,
            indexSha,
            async () => {
              await options.runtime.worker.client
                .applyRejectedProductionCandidate(
                  {
                    rejectionId,
                    conversationId:
                      candidate.identity.id,
                    runId:
                      request.runId,
                    observedAt:
                      candidate.observedAt ??
                      options.now(),
                    classification:
                      comparison.classification,
                    rejectionReason:
                      comparison.reasonCodes
                        .join(","),
                    completenessState:
                      sourceAssessment
                        .completenessState,
                    candidateRawSha256:
                      candidate.rawSha256,
                    counts:
                      structuralCounts(
                        baseline,
                        candidate,
                      ),
                  },
                );
            },
          );
          return Object.freeze({
            conversationId:
              candidate.identity.id,
            terminalDisposition:
              "REJECTED" as const,
            comparisonDisposition:
              comparison.disposition,
            transactionState: null,
            outputState:
              "PRESERVED" as const,
            indexState:
              "UPDATED" as const,
            verificationState:
              "WARN" as const,
            archiveAuthority:
              CANONICAL_ARCHIVE_AUTHORITY,
            commitId: null,
            evidenceIds:
              Object.freeze(
                comparison.reasonCodes,
              ),
          });
        }
        case "complete-attachments-current-revision":
          // BUG-R8-11: never accept a changed revision for an unchanged
          // Raw (T007 ACCEPTED_HASH_UNCHANGED). Complete binaries in place.
          return completeIdenticalRawAttachments({
            request,
            runtime:
              options.runtime,
            candidate,
            location,
            attachments,
            current,
            comparison,
            now: options.now,
          });
        case "skip-unchanged": {
          const suppressed =
            comparison.disposition !==
            "SKIP_IDENTICAL";
          if (suppressed) {
            recordOperationalActivity({
              category: "verification",
              eventType:
                "RAW_UNCHANGED_PROCEED_SUPPRESSED",
              severity: "info",
              message:
                "T018 allowed proceeding, but the stored Raw bytes are unchanged and nothing is missing; recorded as unchanged.",
              data: Object.freeze({
                runId:
                  request.runId,
                conversationId:
                  String(
                    candidate.identity.id,
                  ),
                comparisonDisposition:
                  comparison.disposition,
                comparisonClassification:
                  comparison.classification,
                reasonCodes:
                  comparison.reasonCodes,
              }),
            });
          }
          const refreshed =
            await refreshUnchangedOutputFormat({
              request,
              runtime: options.runtime,
              candidate,
              location,
              baseline,
              verification:
                preliminaryVerification,
              current,
              classification: suppressed
                ? "identical"
                : comparison.classification,
              now: options.now,
            });
          if (refreshed !== null) {
            return refreshed;
          }
          await noteUnchangedLocationLeftInPlace({
            runtime: options.runtime,
            candidate,
            location,
            current,
            runId: request.runId,
          });
          const indexSha =
            await options.runtime
              .currentIndexSha256();
          await persistIndexOnly(
            options.runtime,
            identifier(
              "unchanged",
              [
                request.runId,
                candidate.identity.id,
              ],
            ),
            indexSha,
            async () => {
              await options.runtime.worker.client
                .applyUnchangedProductionCheck(
                  {
                    conversationId:
                      candidate.identity.id,
                    runId:
                      request.runId,
                    checkedAt:
                      options.now(),
                    classification:
                      suppressed
                        ? "identical"
                        : comparison.classification,
                    candidateRawSha256:
                      current.currentRawSha256 ??
                      candidate.rawSha256,
                    ...candidateArchiveFlags(candidate),
                  },
                );
            },
          );
          return Object.freeze({
            conversationId:
              candidate.identity.id,
            terminalDisposition:
              "UNCHANGED" as const,
            comparisonDisposition:
              "SKIP_IDENTICAL" as const,
            transactionState: null,
            outputState:
              "PRESERVED" as const,
            indexState:
              "UPDATED" as const,
            verificationState:
              "PASS" as const,
            archiveAuthority:
              CANONICAL_ARCHIVE_AUTHORITY,
            commitId: null,
            evidenceIds:
              Object.freeze(
                suppressed
                  ? [
                      ...(canonicalRawHashMatch
                        ? [
                            "DETERMINISTIC_CANONICAL_RAW_HASH_MATCH",
                          ]
                        : []),
                      "RAW_UNCHANGED_PROCEED_SUPPRESSED",
                      ...comparison.reasonCodes,
                    ]
                  : comparison.reasonCodes,
              ),
          });
        }
        case "commit-changed":
          return commitAcceptedCandidate({
            request,
            runtime:
              options.runtime,
            candidate,
            location,
            baseline,
            sourceAssessment,
            verification:
              preliminaryVerification,
            attachments,
            current,
            comparison,
            now: options.now,
          });
        default:
          return assertNeverRoute(route);
      }
    },
  });
}

function assertNeverRoute(
  value: never,
): never {
  throw new ProductionCanonicalEngineError(
    "ACCEPTED_STATE_CORRUPT",
    "unhandled same-Raw route " +
      String(value),
  );
}

/**
 * BUG-R8-08: names why a candidate's source is not eligible for ordinary
 * acceptance, using diagnostic codes and provider content-type names only
 * (never message content), for the verification.acceptance-blocked event.
 */
export function acceptanceBlockedSourceDetail(
  assessment: SourceTrustAssessment,
  candidate: { readonly normalized: { readonly messages: readonly { readonly content: readonly { readonly kind: string; readonly sourceType?: unknown }[] }[] } },
): {
  readonly trustClass: string;
  readonly completenessState: string;
  readonly sourceDiagnosticCodes: readonly string[];
  readonly unknownContentTypes: readonly string[];
} {
  const unknownTypes = new Set<string>();
  for (const message of candidate.normalized.messages) {
    for (const block of message.content) {
      if (block.kind === "unknown" && typeof block.sourceType === "string") {
        unknownTypes.add(block.sourceType);
      }
    }
  }
  return Object.freeze({
    trustClass: assessment.trustClass,
    completenessState: assessment.completenessState,
    sourceDiagnosticCodes: Object.freeze(
      [...new Set(assessment.diagnostics.map((d) => d.code))].sort(),
    ),
    unknownContentTypes: Object.freeze([...unknownTypes].sort()),
  });
}
