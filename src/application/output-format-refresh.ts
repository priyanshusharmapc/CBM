import type { ProductionArchiveRuntime } from "./production-archive-runtime.js";
import {
  createCandidateDerivativeIndexBinding,
  executeInPlaceOutputFormatRefresh,
  storedAssetPathsFromAttachments,
  verifyCandidateDerivatives,
} from "./downstream-regeneration.js";
import {
  OUTPUT_FORMAT_VERSION,
  outputFormatNeedsRefresh,
} from "../domain/output-format-version.js";
import { normalizeProviderConversationRecord } from "../ingest/official-export.js";
import type {
  SourceCompletenessState,
  SourceTrustClass,
} from "../ingest/source-trust.js";
import { SOURCE_TRUST_CLASSES } from "../ingest/source-trust.js";
import { recordOperationalActivity } from "../logging/operational-activity.js";
import { PRODUCT_BUILD_ID } from "../shared/build-info.js";
import { sha256Bytes } from "../shared/sha256.js";
import {
  buildRawNormalizedBaseline,
  reopenRawBaseline,
} from "../render/raw-normalized-baseline.js";
import type { RenderAssetEvidence, RenderPresentation } from "../render/presentation.js";
import { FULL_FIDELITY_DOCX_FILENAME } from "../render/structural-docx.js";
import type { CoreSourceCompletenessInput } from "../verify/core-source-output-verifier.js";

const TRUST = new Set<string>(SOURCE_TRUST_CLASSES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function presentation(
  assets: ReadonlyMap<string, RenderAssetEvidence>,
  projectName: string | null,
): RenderPresentation {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  return Object.freeze({
    ...(timeZone === undefined || timeZone.length === 0 ? {} : { timeZone }),
    buildId: PRODUCT_BUILD_ID,
    ...(assets.size === 0 ? {} : { assets }),
    ...(projectName === null ? {} : { projectName }),
  });
}

function completeness(
  completenessState: string,
  sourceClass: string | null,
): CoreSourceCompletenessInput | null {
  if (
    sourceClass === null ||
    !TRUST.has(sourceClass) ||
    (completenessState !== "COMPLETE" &&
      completenessState !== "PARTIAL" &&
      completenessState !== "UNKNOWN")
  ) {
    return null;
  }
  return Object.freeze({
    completenessState: completenessState as SourceCompletenessState,
    trustClass: sourceClass as SourceTrustClass,
    paginationProof: null,
    paginationRequired: false,
  });
}

type AcceptedConversationState = NonNullable<
  Awaited<
    ReturnType<
      ProductionArchiveRuntime["worker"]["client"]["productionConversationState"]
    >
  >
>;

/**
 * Spec 05 43.3: the Raw byte authority label is never overstated. A refresh
 * keeps the accepted label: "original-bytes" only when the accepted record
 * says so and its original byte hash is the stored Raw hash; anything else
 * (canonical-object, a missing or unreadable record, a missing label) is
 * canonical-object. A refresh can never upgrade a Raw.
 */
async function acceptedRawAuthority(
  runtime: ProductionArchiveRuntime,
  root: string,
  rawSha256: string,
): Promise<"original-bytes" | "canonical-object"> {
  try {
    const bytes = await runtime.filesystem.readAllBytes(
      root + "/_record.json",
      { maxBytes: 16 * 1024 * 1024 },
    );
    const record: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const raw = isRecord(record) && isRecord(record.raw) ? record.raw : null;
    if (
      raw !== null &&
      raw.byteAuthority === "original-bytes" &&
      raw.originalByteSha256 === rawSha256
    ) {
      return "original-bytes";
    }
  } catch {
    // No readable accepted record: the honest label is canonical-object.
  }
  return "canonical-object";
}

/**
 * Rebuild a conversation's outputs from its ACCEPTED Raw bytes and its stored
 * attachment evidence, never from a provider candidate. The Raw bytes must
 * hash to the index value. Shared by Refresh outputs and the unchanged
 * Incremental Sync path so a differently formatted candidate can never be
 * written as the accepted Raw.
 */
export async function buildAcceptedOutputBaseline(input: {
  readonly runtime: ProductionArchiveRuntime;
  readonly conversationId: string;
  readonly state: AcceptedConversationState;
  readonly root: string;
}) {
  const { conversationId, state, root } = input;
  if (state.rawRelpath === null || state.currentRawSha256 === null) {
    throw new Error("accepted conversation has no stored Raw");
  }
  const sourceCompleteness = completeness(
    state.completenessState,
    state.sourceClass,
  );
  if (sourceCompleteness === null) {
    throw new Error(
      "accepted conversation is missing a usable source class",
    );
  }
  const rawBytes = await input.runtime.filesystem.readAllBytes(
    state.rawRelpath,
    { maxBytes: 256 * 1024 * 1024 },
  );
  if (sha256Bytes(rawBytes) !== state.currentRawSha256) {
    throw new Error("accepted Raw bytes do not match the index");
  }
  const rawValue = reopenRawBaseline(rawBytes);
  if (!isRecord(rawValue)) {
    throw new Error("accepted Raw is not a JSON object");
  }
  const candidate = normalizeProviderConversationRecord(rawValue, {
    sourcePath: state.rawRelpath,
    sourceRef: state.rawRelpath,
    sourceFormat: "accepted-raw",
    producerType: "accepted-archive",
    producerId: "output-format-refresh",
  });
  if (String(candidate.identity.id) !== conversationId) {
    throw new Error("accepted Raw identity does not match the indexed conversation");
  }
  // Preserve the archive's stored Project display name (index hierarchy),
  // exactly as initial acceptance supplied it. Never a candidate label.
  let projectName: string | null = null;
  if (state.projectId !== null) {
    const hierarchy = await input.runtime.worker.client.hierarchy();
    const row = hierarchy.find(
      (item) =>
        item.node_type === "project" &&
        item.canonical_id === state.projectId,
    );
    const stored = row?.display_name?.trim() ?? "";
    projectName = stored.length > 0 ? stored : state.projectId;
  }
  const assets = new Map<string, RenderAssetEvidence>();
  const stored =
    await input.runtime.worker.client.productionConversationAttachments(
      conversationId,
    );
  // Only accepted VERIFIED rows are rendered: when one provider id has rows in
  // mixed integrity states, an unverified row (however it sorts) never wins.
  for (const attachment of stored) {
    if (attachment.integrityState !== "VERIFIED") {
      continue;
    }
    const prefix = root + "/";
    const relpath = attachment.relpath.startsWith(prefix)
      ? attachment.relpath.slice(prefix.length)
      : attachment.relpath;
    const image =
      (attachment.mimeType ?? "").toLowerCase().startsWith("image/");
    const bytes = image
      ? await input.runtime.filesystem.readAllBytes(attachment.relpath, {
          maxBytes: 64 * 1024 * 1024,
        })
      : undefined;
    const evidence = Object.freeze({
      relpath,
      // The index path is the authority for Normalized archivePath, exactly as
      // at first acceptance (an archive-root path, not the link path).
      archiveRelpath: attachment.relpath,
      originalName: attachment.displayName,
      mimeType: attachment.mimeType,
      byteSize: attachment.byteSize ?? bytes?.byteLength ?? 0,
      sha256: attachment.sha256,
      ...(bytes === undefined ? {} : { bytes }),
    });
    if (
      attachment.providerId !== null &&
      attachment.providerId.length > 0 &&
      !assets.has(attachment.providerId)
    ) {
      assets.set(attachment.providerId, evidence);
    }
  }
  const authority = await acceptedRawAuthority(
    input.runtime,
    root,
    state.currentRawSha256,
  );
  const baseline = await buildRawNormalizedBaseline({
    raw:
      authority === "original-bytes"
        ? { authority: "original-bytes", bytes: rawBytes }
        : { authority: "canonical-object-stored-bytes", bytes: rawBytes },
    normalized: candidate.normalized,
    presentation: presentation(assets, projectName),
  });
  // The accepted Raw is kept byte for byte under its accepted label; a
  // rebuilt Raw that differs from the stored bytes is never written.
  const rebuiltRaw = baseline.artifacts.find((item) => item.role === "raw");
  if (rebuiltRaw === undefined || rebuiltRaw.sha256 !== state.currentRawSha256) {
    throw new Error("rebuilt Raw does not match the accepted Raw bytes; refusing to refresh");
  }
  // The accepted VERIFIED index rows decide where each attachment lives; the
  // rendered link must be that exact conversation-relative path.
  const bundle = await verifyCandidateDerivatives(
    baseline,
    sourceCompleteness,
    storedAssetPathsFromAttachments(root, stored),
  );
  return { baseline, bundle };
}

export interface OutputFormatRefreshReport {
  readonly outputFormatVersion: typeof OUTPUT_FORMAT_VERSION;
  readonly refreshed: number;
  readonly skipped: number;
  readonly failed: number;
  readonly legacyDocxDeleted: number;
}

/**
 * Regenerate every conversation whose stored output format is older than
 * the product constant. Each conversation commits on its own, so a stop
 * leaves the others either fully old or fully new.
 */
export async function refreshArchiveOutputFormats(input: {
  readonly runtime: ProductionArchiveRuntime;
  readonly operationId: string;
  readonly now: () => string;
}): Promise<OutputFormatRefreshReport> {
  const hierarchy = await input.runtime.worker.client.hierarchy();
  const conversationIds = hierarchy
    .filter((row) => row.node_type === "conversation")
    .map((row) => row.canonical_id);
  let refreshed = 0;
  let skipped = 0;
  let failed = 0;
  let legacyDocxDeleted = 0;

  for (const conversationId of conversationIds) {
    const state =
      await input.runtime.worker.client.productionConversationState(
        conversationId,
      );
    if (
      state === null ||
      state.currentRevision < 1 ||
      state.currentRawSha256 === null ||
      state.rawRelpath === null ||
      !outputFormatNeedsRefresh(state.outputFormatVersion)
    ) {
      skipped += 1;
      continue;
    }
    const root = state.canonicalRelpath.replace(/\/+$/, "");
    const legacyPath = root + "/" + FULL_FIDELITY_DOCX_FILENAME;
    try {
      const { baseline, bundle } = await buildAcceptedOutputBaseline({
        runtime: input.runtime,
        conversationId,
        state,
        root,
      });
      const commitId =
        "refresh-" +
        sha256Bytes(
          new TextEncoder().encode(
            input.operationId + "\u0000" + conversationId,
          ),
        ).slice(0, 32);
      const startedAt = input.now();
      const observeAcceptedBase = async () => ({
        baseRevision: state.currentRevision,
        baseRawSha256: state.currentRawSha256,
        baseIndexSha256: await input.runtime.currentIndexSha256(),
      });
      const coordinator = input.runtime.createCoordinator(
        commitId,
        observeAcceptedBase,
      );
      const legacyExists =
        await input.runtime.filesystem.fileExists(legacyPath);
      await coordinator.runExclusive(
        await observeAcceptedBase(),
        async (context) => {
          await context.assertHeld();
          const base = await observeAcceptedBase();
          const binding = createCandidateDerivativeIndexBinding({
            baseline,
            candidateRevision: state.currentRevision,
            runId: null,
            verifiedAt: startedAt,
            conversationRoot: root,
            bundle,
          });
          await input.runtime.worker.client.applyCurrentOutputBindings(
            binding,
          );
          const candidateIndexBytes =
            await input.runtime.worker.client.exportDatabase();
          await executeInPlaceOutputFormatRefresh({
            filesystem: input.runtime.filesystem,
            baseline,
            bundle,
            conversationRoot: root,
            commitId,
            baseRevision: state.currentRevision,
            baseRawSha256: state.currentRawSha256 ?? "",
            baseIndexSha256: base.baseIndexSha256 ?? "",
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
              ? { obsoleteAcceptedPaths: Object.freeze([legacyPath]) }
              : {}),
          });
          await context.assertHeld();
        },
      );
      refreshed += 1;
      if (legacyExists) {
        legacyDocxDeleted += 1;
      }
      recordOperationalActivity({
        category: "processing",
        eventType: "outputs.refresh-conversation",
        message:
          "Refreshed one conversation's outputs locally from its accepted Raw.",
        data: Object.freeze({
          operationId: input.operationId,
          conversationId,
          revision: state.currentRevision,
          outputFormatVersion: OUTPUT_FORMAT_VERSION,
          legacyDocxDeleted: legacyExists,
        }),
      });
    } catch (error) {
      failed += 1;
      try {
        await input.runtime.reloadWorkerFromCanonicalIndex();
      } catch {
        // The failed conversation stays at its previous committed bytes.
      }
      recordOperationalActivity({
        category: "error",
        eventType: "outputs.refresh-conversation-failed",
        severity: "error",
        message:
          "One conversation's output refresh failed and was left unchanged.",
        data: Object.freeze({
          operationId: input.operationId,
          conversationId,
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : String(error),
        }),
      });
    }
  }

  return Object.freeze({
    outputFormatVersion: OUTPUT_FORMAT_VERSION,
    refreshed,
    skipped,
    failed,
    legacyDocxDeleted,
  });
}
