import { PRODUCT_BUILD_ID } from "../shared/build-info.js";
import {
  evaluateCompletion,
  persistExecutionReport,
  readExecutionReport,
  type CompletionEvaluationInput,
  type ExecutionReport,
  type ObservedObjectState,
} from "./completion-evaluator.js";
import type {
  ArchiveWorkflowRunReport,
  WorkflowObjectExecution,
} from "./archive-workflows.js";
import type {
  ProductionArchiveRuntime,
} from "./production-archive-runtime.js";
import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../interop/archive-system/index.js";
import {
  REQUIRED_TRANSACTION_ARTIFACT_ROLES,
  type ConversationTransactionState,
  type RequiredTransactionArtifactRole,
  type TransactionCompletionState,
} from "../archive/conversation-transaction.js";
import {
  summarizeCollisionResolutions,
} from "../archive/collision-resolver.js";
import type {
  SourceCompletenessState,
  SourceTrustClass,
} from "../ingest/source-trust.js";
import {
  reopenNormalizedBaseline,
} from "../render/raw-normalized-baseline.js";
import {
  forensicRunManifestPath,
  forensicRunSummaryPath,
  type ForensicRunManifest,
  type ForensicVerificationResult,
} from "../logging/forensic-logger.js";
import {
  sha256Bytes,
} from "../shared/sha256.js";
import {
  compareCodeUnitStrings,
  stringifyDeterministicJson,
} from "../shared/deterministic-json.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  promoteStagedReplacement,
  recoverSafeReplace,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";
import {
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../index/schema.js";
import type {
  ProductionCompletionIndexEvidence,
  ProductionConversationIndexState,
} from "../index/production-operations.js";
import {
  DOWNSTREAM_REGENERATION_VERSION,
  DOWNSTREAM_VERIFICATION_FILENAME,
  storedAssetPathsFromAttachments,
} from "./downstream-regeneration.js";
import {
  verifyCoreSourceOutput,
  type CoreVerificationResult,
  type StoredAttachmentEvidence,
} from "../verify/core-source-output-verifier.js";
import {
  verifyMarkdownFidelity,
  type MarkdownFidelityResult,
} from "../verify/markdown-fidelity-verifier.js";
import {
  verifyDocxPackage,
  type DocxPackageResult,
} from "../verify/docx-package-verifier.js";

export const PRODUCTION_COMPLETION_VERSION =
  "production-completion-1" as const;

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

const REQUIRED_PATH_BY_ROLE:
  Readonly<
    Record<
      RequiredTransactionArtifactRole,
      string
    >
  > = Object.freeze({
    raw: "Raw Conversation.json",
    normalized:
      "Normalized Conversation.json",
    "standard-markdown":
      "Conversation.md",
    "standard-docx":
      "Conversation.docx",
    "full-fidelity-markdown":
      "Conversation - Full Fidelity.md",
  });

const VERIFIER_RECORD_PATH =
  "_record.json";

export interface ProductionCompletionInput {
  readonly runtime:
    ProductionArchiveRuntime;
  readonly workflow:
    ArchiveWorkflowRunReport;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly sourceFallback:
    | {
        readonly trustClass:
          SourceTrustClass;
        readonly completenessState:
          SourceCompletenessState;
      }
    | null;
  readonly forensicManifest:
    ForensicRunManifest;
  readonly forensicVerification:
    ForensicVerificationResult;
  readonly projectSources?:
    readonly {
      readonly sourceId: string;
      readonly verified: boolean;
      readonly providerRead?: "refused";
      readonly displayName?: string;
    }[];
  /**
   * T087/KBUG-144: captured before the current run mutates the canonical
   * Archive Index. Resume reuses the durable scope copy rather than
   * revalidating a prior-complete marker against current-run mutations.
   */
  readonly backupCompletePrecondition:
    BackupCompletePrecondition;
}

export interface ProductionCompletionResult {
  readonly version:
    typeof PRODUCTION_COMPLETION_VERSION;
  readonly report:
    ExecutionReport;
  readonly artifact:
    Awaited<
      ReturnType<
        typeof persistExecutionReport
      >
    >;
  readonly semanticStatuses:
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionSemanticStatuses"]
      >
    >;
  readonly problems:
    Awaited<
      ReturnType<
        ProductionArchiveRuntime["worker"]["client"]["productionProblems"]
      >
    >;
}

export function describeProjectSourceReadDisposition(input: {
  readonly displayName: string;
  readonly providerRead: "refused";
  readonly retainedVerified: boolean;
}): string {
  const displayName =
    input.displayName.trim() || "unnamed Project Source";
  return input.retainedVerified
    ? "Project Source \"" +
      displayName +
      "\" was refused in the current run; it was verified in an earlier run and the retained local bytes were reverified."
    : "Project Source \"" +
      displayName +
      "\" was refused in the current run and no retained verified copy was available.";
}

interface VerifiedConversation {
  readonly core:
    CoreVerificationResult;
  readonly markdown:
    MarkdownFidelityResult;
  readonly docx:
    DocxPackageResult;
  readonly outputPresence:
    Readonly<
      Record<
        RequiredTransactionArtifactRole,
        boolean
      >
    >;
  readonly attachmentIds:
    readonly string[];
  readonly attachmentPresent:
    ReadonlyMap<string, boolean>;
  readonly filesystemIssueCount: number;
  readonly evidenceReconciliation:
    ProductionCompletionEvidenceReconciliation;
}

function rootPath(
  canonicalRelpath: string,
): string {
  return canonicalRelpath.replace(
    /\/+$/,
    "",
  );
}

function sourceState(input: {
  readonly sourceClass:
    string | null;
  readonly completenessState:
    string;
  readonly fallback:
    ProductionCompletionInput["sourceFallback"];
}): {
  readonly trustClass:
    SourceTrustClass;
  readonly completenessState:
    SourceCompletenessState;
} {
  const trust =
    SOURCE_TRUST_CLASSES.has(
      input.sourceClass as SourceTrustClass,
    )
      ? input.sourceClass as SourceTrustClass
      : input.fallback?.trustClass ??
        "unknown";
  const completeness =
    COMPLETENESS_STATES.has(
      input.completenessState as SourceCompletenessState,
    )
      ? input.completenessState as SourceCompletenessState
      : input.fallback?.completenessState ??
        "UNKNOWN";
  return Object.freeze({
    trustClass: trust,
    completenessState:
      completeness,
  });
}

export interface ProductionCompletionEvidenceReconciliation {
  readonly valid: boolean;
  readonly issueCodes: readonly string[];
}

export interface ProductionAttemptExecutionView {
  readonly kind: "engine-failure" | "engine-result";
  readonly terminalDisposition?:
    | "COMMITTED"
    | "UNCHANGED"
    | "REJECTED"
    | "UNAVAILABLE"
    | "SKIPPED"
    | "FAILED";
  readonly transactionState?:
    ConversationTransactionState | null;
  readonly commitId?: string | null;
}

export function resolveProductionAttemptTransactionState(
  execution: ProductionAttemptExecutionView,
  evidence: ProductionCompletionIndexEvidence,
): TransactionCompletionState {
  const durable = evidence.transaction;
  if (durable !== null) {
    if (
      execution.kind === "engine-result" &&
      execution.transactionState !== undefined &&
      execution.transactionState !== null
    ) {
      if (
        execution.commitId === null ||
        execution.commitId === undefined ||
        execution.commitId !== durable.commitId ||
        execution.transactionState !== durable.state
      ) {
        return durable.state === "COMMITTED"
          ? "MISSING"
          : durable.state;
      }
    }
    return durable.state;
  }

  if (execution.kind === "engine-failure") {
    return "MISSING";
  }
  if (
    execution.transactionState !== undefined &&
    execution.transactionState !== null
  ) {
    return "MISSING";
  }
  if (
    execution.terminalDisposition === "UNCHANGED" ||
    execution.terminalDisposition === "REJECTED" ||
    execution.terminalDisposition === "UNAVAILABLE" ||
    execution.terminalDisposition === "SKIPPED"
  ) {
    return "NOT_APPLICABLE";
  }
  return "MISSING";
}

type JsonRecord = Readonly<Record<string, unknown>>;

function evidenceRecord(value: unknown): JsonRecord | null {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  )
    ? value as JsonRecord
    : null;
}

function canonicalComparisonJson(value: unknown): string {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("completion evidence must contain finite JSON numbers");
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return "[" +
      value.map((item) => canonicalComparisonJson(item)).join(",") +
      "]";
  }
  const record = evidenceRecord(value);
  if (record === null) {
    throw new TypeError("completion evidence must be JSON-compatible");
  }
  return "{" +
    Object.keys(record)
      .sort()
      .map((key) => {
        const item = record[key];
        if (item === undefined) {
          throw new TypeError(
            "completion evidence cannot contain undefined values",
          );
        }
        return JSON.stringify(key) + ":" +
          canonicalComparisonJson(item);
      })
      .join(",") +
    "}";
}

function jsonEvidenceEqual(left: unknown, right: unknown): boolean {
  try {
    return canonicalComparisonJson(left) ===
      canonicalComparisonJson(right);
  } catch {
    return false;
  }
}

function comparableVerifierChecks(
  verifier: "T038" | "T039" | "T040",
  checks: unknown,
): unknown {
  if (
    verifier !== "T038" ||
    !Array.isArray(checks)
  ) {
    return checks;
  }
  return checks.map((item) => {
    const record = evidenceRecord(item);
    if (record === null) {
      return item;
    }
    if (record.id === "source-completeness") {
      return Object.freeze({
        ...record,
        detail: "<durable-source-completeness-detail>",
      });
    }
    if (record.id === "normalized:attachment-evidence") {
      // At initial acceptance this check has no VERIFIED index rows to compare;
      // T030 reopens it after promotion with authoritative rows. Preserve and
      // compare the check id and disposition, while treating its detail as
      // completion-time evidence that is expected to differ.
      return Object.freeze({
        ...record,
        detail: "<accepted-attachment-evidence-detail>",
      });
    }
    return item;
  });
}

const COMPLETION_ROLE_PATHS = Object.freeze({
  raw: "Raw Conversation.json",
  normalized: "Normalized Conversation.json",
  "standard-markdown": "Conversation.md",
  "standard-docx": "Conversation.docx",
  "full-fidelity-markdown":
    "Conversation - Full Fidelity.md",
} as const);

const INDEX_OUTPUT_ROLE = Object.freeze({
  normalized: "normalized",
  "standard-markdown": "standard-markdown",
  "standard-docx": "standard-docx",
  "full-fidelity-markdown": "full-fidelity-markdown",
} as const);

const VERIFIER_SCOPE = Object.freeze({
  T038: "core-source-output",
  T039: "markdown-fidelity",
  T040: "docx-package-fidelity",
} as const);

export function reconcileProductionCompletionEvidence(input: {
  readonly state: ProductionConversationIndexState;
  readonly indexEvidence: ProductionCompletionIndexEvidence;
  readonly artifacts: readonly {
    readonly relativePath: string;
    readonly bytes: Uint8Array;
  }[];
  readonly verificationArtifactBytes: Uint8Array | null;
  readonly freshVerification: {
    readonly core: {
      readonly disposition: string;
      readonly checks: readonly unknown[];
    };
    readonly markdown: {
      readonly disposition: string;
      readonly checks: readonly unknown[];
    };
    readonly docx: {
      readonly disposition: string;
      readonly checks: readonly unknown[];
    };
  };
}): ProductionCompletionEvidenceReconciliation {
  const issues = new Set<string>();
  const artifactByPath = new Map(
    input.artifacts.map((artifact) => [
      artifact.relativePath,
      artifact,
    ]),
  );

  if (
    input.indexEvidence.conversationId !==
      input.state.conversationId ||
    input.indexEvidence.currentRevision !==
      input.state.currentRevision
  ) {
    issues.add("index-current-revision-binding-mismatch");
  }

  const verificationBytes = input.verificationArtifactBytes;
  if (verificationBytes === null) {
    issues.add("verification-artifact-missing");
    return Object.freeze({
      valid: false,
      issueCodes: Object.freeze([...issues].sort()),
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        verificationBytes,
      ),
    ) as unknown;
  } catch {
    issues.add("verification-artifact-malformed");
    return Object.freeze({
      valid: false,
      issueCodes: Object.freeze([...issues].sort()),
    });
  }
  const artifact = evidenceRecord(parsed);
  const verifiers =
    artifact === null
      ? null
      : evidenceRecord(artifact.verifiers);
  const t038 =
    verifiers === null
      ? null
      : evidenceRecord(verifiers.T038);
  const t039 =
    verifiers === null
      ? null
      : evidenceRecord(verifiers.T039);
  const t040 =
    verifiers === null
      ? null
      : evidenceRecord(verifiers.T040);
  const outputs =
    artifact !== null && Array.isArray(artifact.outputs)
      ? artifact.outputs
      : null;

  if (
    artifact === null ||
    artifact.schemaVersion !==
      DOWNSTREAM_REGENERATION_VERSION ||
    artifact.task !== "T037" ||
    artifact.conversationId !==
      input.state.conversationId ||
    artifact.revision !==
      input.state.currentRevision ||
    typeof artifact.runId !== "string" ||
    artifact.runId.trim().length === 0 ||
    typeof artifact.sourceRawSha256 !== "string" ||
    typeof artifact.normalizedSha256 !== "string" ||
    artifact.currentDerivativesRegeneratedFromScratch !== true ||
    artifact.producerSuccessIsVerifierSuccess !== false ||
    outputs === null ||
    t038 === null ||
    t039 === null ||
    t040 === null
  ) {
    issues.add("verification-artifact-malformed");
    return Object.freeze({
      valid: false,
      issueCodes: Object.freeze([...issues].sort()),
    });
  }

  if (
    artifact.sourceRawSha256 !==
      input.state.currentRawSha256
  ) {
    issues.add("verification-artifact-raw-hash-mismatch");
  }
  if (
    artifact.normalizedSha256 !==
      input.state.currentNormalizedSha256
  ) {
    issues.add(
      "verification-artifact-normalized-hash-mismatch",
    );
  }

  const outputByRole = new Map<string, JsonRecord>();
  for (const output of outputs) {
    const record = evidenceRecord(output);
    if (
      record === null ||
      typeof record.role !== "string"
    ) {
      issues.add("verification-artifact-output-mismatch");
      continue;
    }
    if (
      !Object.prototype.hasOwnProperty.call(
        COMPLETION_ROLE_PATHS,
        record.role,
      )
    ) {
      continue;
    }
    if (outputByRole.has(record.role)) {
      issues.add("verification-artifact-output-mismatch");
      continue;
    }
    outputByRole.set(record.role, record);
  }

  for (const [role, relativePath] of Object.entries(
    COMPLETION_ROLE_PATHS,
  )) {
    const file = artifactByPath.get(relativePath);
    const persisted = outputByRole.get(role);
    if (
      file === undefined ||
      persisted === undefined ||
      persisted.relativePath !== relativePath ||
      persisted.sha256 !== sha256Bytes(file.bytes) ||
      persisted.byteLength !== file.bytes.byteLength
    ) {
      issues.add("verification-artifact-output-mismatch");
    }
  }
  if (
    outputByRole.size !==
      Object.keys(COMPLETION_ROLE_PATHS).length
  ) {
    issues.add("verification-artifact-output-mismatch");
  }

  const raw = artifactByPath.get(
    COMPLETION_ROLE_PATHS.raw,
  );
  const normalized = artifactByPath.get(
    COMPLETION_ROLE_PATHS.normalized,
  );
  if (
    raw === undefined ||
    sha256Bytes(raw.bytes) !==
      input.state.currentRawSha256
  ) {
    issues.add("current-raw-hash-mismatch");
  }
  if (
    normalized === undefined ||
    sha256Bytes(normalized.bytes) !==
      input.state.currentNormalizedSha256
  ) {
    issues.add("current-normalized-hash-mismatch");
  }

  const freshByVerifier = Object.freeze({
    T038: input.freshVerification.core,
    T039: input.freshVerification.markdown,
    T040: input.freshVerification.docx,
  });
  const persistedVerifierByName =
    Object.freeze({
      T038: t038,
      T039: t039,
      T040: t040,
    });
  for (const verifier of [
    "T038",
    "T039",
    "T040",
  ] as const) {
    const persisted =
      persistedVerifierByName[verifier];
    const fresh =
      freshByVerifier[verifier];
    if (
      persisted.disposition !== fresh.disposition ||
      !Array.isArray(persisted.checks) ||
      !jsonEvidenceEqual(
        comparableVerifierChecks(
          verifier,
          persisted.checks,
        ),
        comparableVerifierChecks(
          verifier,
          fresh.checks,
        ),
      )
    ) {
      issues.add(
        "verification-artifact-verifier-mismatch",
      );
    }
  }

  const expectedIndexOutputs = new Map<
    string,
    {
      readonly relativePath: string;
      readonly sha256: string;
      readonly byteLength: number;
    }
  >();
  for (
    const [outputKind, role] of
      Object.entries(INDEX_OUTPUT_ROLE)
  ) {
    const persisted = outputByRole.get(role);
    if (
      persisted !== undefined &&
      typeof persisted.relativePath === "string" &&
      typeof persisted.sha256 === "string" &&
      typeof persisted.byteLength === "number"
    ) {
      expectedIndexOutputs.set(outputKind, {
        relativePath: persisted.relativePath,
        sha256: persisted.sha256,
        byteLength: persisted.byteLength,
      });
    }
  }
  const indexedOutputs = new Map(
    input.indexEvidence.outputs.map((output) => [
      output.outputKind,
      output,
    ]),
  );
  if (
    indexedOutputs.size !==
      expectedIndexOutputs.size ||
    input.indexEvidence.outputs.length !==
      expectedIndexOutputs.size
  ) {
    issues.add("index-output-binding-mismatch");
  }
  for (
    const [outputKind, expected] of
      expectedIndexOutputs
  ) {
    const actual = indexedOutputs.get(outputKind);
    if (
      actual === undefined ||
      actual.relpath !== expected.relativePath ||
      actual.sha256 !== expected.sha256 ||
      actual.byteSize !== expected.byteLength ||
      actual.verifierState !== "PASS"
    ) {
      issues.add("index-output-binding-mismatch");
    }
  }

  const root = rootPath(
    input.state.canonicalRelpath,
  );
  const evidenceRelpath =
    root + "/" +
    DOWNSTREAM_VERIFICATION_FILENAME;
  const indexedVerifiers = new Map(
    input.indexEvidence.verifications.map(
      (verification) => [
        verification.verifier,
        verification,
      ],
    ),
  );
  if (
    indexedVerifiers.size !== 3 ||
    input.indexEvidence.verifications.length !== 3
  ) {
    issues.add("index-verification-binding-mismatch");
  }
  for (const verifier of [
    "T038",
    "T039",
    "T040",
  ] as const) {
    const actual =
      indexedVerifiers.get(verifier);
    const persisted =
      persistedVerifierByName[verifier];
    let parsedChecks: unknown = null;
    try {
      parsedChecks =
        actual === undefined
          ? null
          : JSON.parse(actual.checksJson);
    } catch {
      parsedChecks = null;
    }
    if (
      actual === undefined ||
      actual.state !== "PASS" ||
      actual.scope !== VERIFIER_SCOPE[verifier] ||
      actual.evidenceRelpath !== evidenceRelpath ||
      actual.runId !== artifact.runId ||
      !jsonEvidenceEqual(
        parsedChecks,
        persisted.checks,
      )
    ) {
      issues.add("index-verification-binding-mismatch");
    }
  }

  return Object.freeze({
    valid: issues.size === 0,
    issueCodes: Object.freeze([...issues].sort()),
  });
}

async function readFile(
  runtime: ProductionArchiveRuntime,
  path: string,
  maxBytes =
    512 * 1024 * 1024,
): Promise<Uint8Array | null> {
  if (
    !(await runtime.filesystem.fileExists(
      path,
    ))
  ) {
    return null;
  }
  return runtime.filesystem.readAllBytes(
    path,
    { maxBytes },
  );
}

async function verifyConversation(
  runtime: ProductionArchiveRuntime,
  conversationId: string,
  state: ProductionConversationIndexState,
  indexEvidence: ProductionCompletionIndexEvidence,
): Promise<VerifiedConversation | null> {
  const root =
    rootPath(
      state.canonicalRelpath,
    );
  const pathMap = {
    "Raw Conversation.json":
      root +
      "/Raw Conversation.json",
    "Normalized Conversation.json":
      root +
      "/Normalized Conversation.json",
    "_record.json":
      root +
      "/_record.json",
    [DOWNSTREAM_VERIFICATION_FILENAME]:
      root +
      "/" +
      DOWNSTREAM_VERIFICATION_FILENAME,
    "Conversation.md":
      root +
      "/Conversation.md",
    "Conversation - Full Fidelity.md":
      root +
      "/Conversation - Full Fidelity.md",
    "Conversation.docx":
      root +
      "/Conversation.docx",
  } as const;

  const entries =
    await Promise.all(
      Object.entries(pathMap).map(
        async ([relativePath, path]) =>
          [
            relativePath,
            await readFile(
              runtime,
              path,
            ),
          ] as const,
      ),
    );
  const artifactBytes =
    entries
      .filter(
        (
          entry,
        ): entry is readonly [
          string,
          Uint8Array,
        ] => entry[1] !== null,
      )
      .map(
        ([relativePath, bytes]) => ({
          relativePath,
          bytes,
        }),
      );

  const source =
    sourceState({
      sourceClass:
        state.sourceClass,
      completenessState:
        state.completenessState,
      fallback: null,
    });

  // The accepted index rows are the authority for where each stored
  // attachment lives and for the size and hash measured from its bytes: the
  // rendered card must link to that file and the Normalized record must agree.
  const attachments =
    await runtime.worker.client
      .productionConversationAttachments(
        conversationId,
      );
  const storedAttachments =
    new Map<string, StoredAttachmentEvidence>();
  for (const attachment of attachments) {
    if (
      attachment.integrityState === "VERIFIED" &&
      attachment.providerId !== null &&
      attachment.providerId.length > 0 &&
      !storedAttachments.has(
        attachment.providerId,
      )
    ) {
      storedAttachments.set(
        attachment.providerId,
        {
          byteSize: attachment.byteSize,
          sha256: attachment.sha256,
          archivePath: attachment.relpath,
        },
      );
    }
  }
  const core =
    await verifyCoreSourceOutput({
      storedAttachments,
      artifacts:
        artifactBytes.filter(
          (artifact) =>
            artifact.relativePath !==
            DOWNSTREAM_VERIFICATION_FILENAME,
        ),
      sourceCompleteness: {
        completenessState:
          source.completenessState,
        trustClass:
          source.trustClass,
        paginationProof: null,
      },
    });

  const normalizedBytes =
    entries.find(
      ([path]) =>
        path ===
        "Normalized Conversation.json",
    )?.[1] ?? null;
  if (normalizedBytes === null) {
    return null;
  }

  const normalized =
    reopenNormalizedBaseline(
      normalizedBytes,
    );
  const standardMarkdown =
    entries.find(
      ([path]) =>
        path ===
        "Conversation.md",
    )?.[1] ?? null;
  const fullMarkdown =
    entries.find(
      ([path]) =>
        path ===
        "Conversation - Full Fidelity.md",
    )?.[1] ?? null;
  const standardDocx =
    entries.find(
      ([path]) =>
        path ===
        "Conversation.docx",
    )?.[1] ?? null;

  const storedAssetPaths =
    storedAssetPathsFromAttachments(
      root,
      attachments,
    );
  const markdown =
    verifyMarkdownFidelity({
      conversation:
        normalized,
      title:
        state.displayTitle,
      storedAssetPaths,
      documents:
        [
          ...(standardMarkdown === null
            ? []
            : [
                {
                  profile:
                    "standard" as const,
                  bytes:
                    standardMarkdown,
                },
              ]),
          ...(fullMarkdown === null
            ? []
            : [
                {
                  profile:
                    "full-fidelity" as const,
                  bytes:
                    fullMarkdown,
                },
              ]),
        ],
    });
  const docx =
    await verifyDocxPackage({
      conversation:
        normalized,
      title:
        state.displayTitle,
      storedAssetPaths,
      documents:
        [
          ...(standardDocx === null
            ? []
            : [
                {
                  profile:
                    "standard" as const,
                  bytes:
                    standardDocx,
                },
              ]),
        ],
    });

  const verificationArtifactBytes =
    entries.find(
      ([path]) =>
        path ===
        DOWNSTREAM_VERIFICATION_FILENAME,
    )?.[1] ?? null;
  const evidenceReconciliation =
    reconcileProductionCompletionEvidence({
      state,
      indexEvidence,
      artifacts: artifactBytes,
      verificationArtifactBytes,
      freshVerification: {
        core: {
          disposition: core.disposition,
          checks: core.checks,
        },
        markdown: {
          disposition: markdown.disposition,
          checks: markdown.checks,
        },
        docx: {
          disposition: docx.disposition,
          checks: docx.checks,
        },
      },
    });

  const attachmentPresent =
    new Map<string, boolean>();
  let filesystemIssueCount = 0;
  for (const attachment of attachments) {
    const bytes =
      await readFile(
        runtime,
        attachment.relpath,
        Math.max(
          attachment.byteSize,
          1,
        ),
      );
    const present =
      bytes !== null &&
      bytes.byteLength ===
        attachment.byteSize &&
      sha256Bytes(bytes) ===
        attachment.sha256;
    attachmentPresent.set(
      attachment.assetId,
      present,
    );
    if (!present) {
      filesystemIssueCount += 1;
    }
  }

  const outputPresence =
    Object.freeze(
      Object.fromEntries(
        REQUIRED_TRANSACTION_ARTIFACT_ROLES.map(
          (role) => [
            role,
            entries.some(
              ([path, bytes]) =>
                path ===
                  REQUIRED_PATH_BY_ROLE[
                    role
                  ] &&
                bytes !== null,
            ),
          ],
        ),
      ) as Record<
        RequiredTransactionArtifactRole,
        boolean
      >,
    );
  filesystemIssueCount +=
    Object.values(
      outputPresence,
    ).filter(
      (present) => !present,
    ).length;

  return Object.freeze({
    core,
    markdown,
    docx,
    outputPresence,
    attachmentIds:
      Object.freeze(
        attachments.map(
          (attachment) =>
            attachment.assetId,
        ),
      ),
    attachmentPresent,
    filesystemIssueCount,
    evidenceReconciliation,
  });
}

function resultState(
  execution:
    WorkflowObjectExecution,
): ObservedObjectState {
  if (
    execution.kind ===
    "engine-failure"
  ) {
    return "failed";
  }
  switch (
    execution.result
      .terminalDisposition
  ) {
    case "COMMITTED":
    case "UNCHANGED":
      return "complete";
    case "REJECTED":
      return "partial";
    case "UNAVAILABLE":
      return "unavailable";
    case "SKIPPED":
      return "skipped_by_user";
    case "FAILED":
      return "failed";
  }
}

export interface ProductionIntegrityVerification {
  readonly valid: boolean;
  readonly issueCodes: readonly string[];
}

const INTEGRITY_MANIFEST_PATH =
  "_integrity/archive-manifest.json";
const INTEGRITY_HASH_LEDGER_PATH =
  "_integrity/hash-ledger.ndjson";
export const BACKUP_COMPLETE_PATH =
  "BACKUP_COMPLETE.json" as const;
const PRODUCTION_INTEGRITY_SCHEMA_VERSION = 1 as const;
const BACKUP_COMPLETE_SCHEMA_VERSION = 1 as const;

interface ProductionIntegrityLedgerEntry {
  readonly path: string;
  readonly byteLength: number;
  readonly sha256: string;
}

interface ProductionIntegrityManifest {
  readonly schemaVersion:
    typeof PRODUCTION_INTEGRITY_SCHEMA_VERSION;
  readonly archiveUuid: string;
  readonly runId: string;
  readonly generatedAt: string;
  readonly files: readonly string[];
  readonly requiredRootPaths: readonly string[];
}

interface ProductionBackupCompleteMarker {
  readonly schemaVersion:
    typeof BACKUP_COMPLETE_SCHEMA_VERSION;
  readonly authority: "T030";
  readonly archiveUuid: string;
  readonly runId: string;
  readonly completedAt: string;
  readonly executionReportPath: string;
  readonly executionReportSha256: string;
  readonly integrityManifestSha256: string;
  readonly integrityHashLedgerSha256: string;
  /** BUG-R9-14: the product build that completed the run. */
  readonly productBuildId: string;
}

export interface BackupCompletePrecondition {
  readonly valid: boolean;
  readonly priorCompletedRunId: string | null;
  readonly issueCodes: readonly string[];
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function nonEmptyString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0
  );
}

function sameOrderedStrings(
  left: readonly string[],
  right: readonly string[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (value, index) =>
        value === right[index],
    )
  );
}

function integrityLedgerPaths(): readonly string[] {
  return Object.freeze(
    [
      CANONICAL_ARCHIVE_INDEX_PATH,
      ...buildArchiveSystemArtifacts().map(
        (artifact) => artifact.path,
      ),
    ].sort(compareCodeUnitStrings),
  );
}

function encodeDeterministicJson(
  value: unknown,
): Uint8Array {
  return new TextEncoder().encode(
    stringifyDeterministicJson(
      value,
      2,
    ) + "\n",
  );
}

function encodeIntegrityLedger(
  entries: readonly ProductionIntegrityLedgerEntry[],
): Uint8Array {
  return new TextEncoder().encode(
    entries
      .map((entry) =>
        stringifyDeterministicJson(
          entry,
        ),
      )
      .join("\n") + "\n",
  );
}

async function readIntegrityTarget(
  filesystem: ProductionArchiveRuntime["filesystem"],
  path: string,
): Promise<Uint8Array> {
  return filesystem.readAllBytes(
    path,
    {
      maxBytes:
        path === CANONICAL_ARCHIVE_INDEX_PATH
          ? 512 * 1024 * 1024
          : 16 * 1024 * 1024,
    },
  );
}

async function reconcileControlReplacement(
  filesystem: ProductionArchiveRuntime["filesystem"],
  path: string,
): Promise<void> {
  const paths = safeReplacePaths(path);
  const inspection =
    await inspectSafeReplace(
      filesystem,
      paths,
    );

  switch (inspection.state) {
    case "empty":
    case "stable-target":
      return;
    case "staged-new-target":
      await recoverSafeReplace(
        filesystem,
        paths,
        "reapply-staged",
      );
      await cleanupSafeReplaceEvidence(
        filesystem,
        paths,
        {
          removeStaged: true,
          removePrevious: true,
        },
      );
      return;
    case "staged-existing-target":
      await filesystem.removeFile(
        paths.stagedPath,
      );
      return;
    case "recoverable-promotion":
      if (
        await filesystem.filesEqual(
          paths.targetPath,
          paths.stagedPath,
        )
      ) {
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: true,
          },
        );
        return;
      }
      if (
        await filesystem.filesEqual(
          paths.targetPath,
          paths.previousPath,
        )
      ) {
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: true,
          },
        );
        return;
      }
      await recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      );
      await cleanupSafeReplaceEvidence(
        filesystem,
        paths,
        {
          removeStaged: true,
          removePrevious: true,
        },
      );
      return;
    case "previous-only-recovery":
      await recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      );
      await cleanupSafeReplaceEvidence(
        filesystem,
        paths,
        {
          removeStaged: false,
          removePrevious: true,
        },
      );
      return;
    case "ambiguous-residue":
      throw new Error(
        "ambiguous safe-replace residue for " +
          path,
      );
  }
}

async function replaceControlFile(
  filesystem: ProductionArchiveRuntime["filesystem"],
  path: string,
  bytes: Uint8Array,
): Promise<void> {
  const slash = path.lastIndexOf("/");
  if (slash > 0) {
    await filesystem.ensureDirectory(
      path.slice(0, slash),
    );
  }
  await reconcileControlReplacement(
    filesystem,
    path,
  );
  const paths = safeReplacePaths(path);
  await stageReplacement(
    filesystem,
    paths,
    [bytes],
  );
  await promoteStagedReplacement(
    filesystem,
    paths,
  );
  if (
    !(await filesystem.filesEqual(
      paths.targetPath,
      paths.stagedPath,
    ))
  ) {
    throw new Error(
      "safe replacement readback failed for " +
        path,
    );
  }
  await cleanupSafeReplaceEvidence(
    filesystem,
    paths,
    {
      removeStaged: true,
      removePrevious: true,
    },
  );
}

function parseIntegrityManifest(
  value: unknown,
): ProductionIntegrityManifest | null {
  if (!isJsonObject(value)) {
    return null;
  }
  if (
    value.schemaVersion !==
      PRODUCTION_INTEGRITY_SCHEMA_VERSION ||
    !nonEmptyString(value.archiveUuid) ||
    !nonEmptyString(value.runId) ||
    !nonEmptyString(value.generatedAt) ||
    !Array.isArray(value.files) ||
    !Array.isArray(value.requiredRootPaths)
  ) {
    return null;
  }
  const files = value.files;
  const requiredRootPaths =
    value.requiredRootPaths;
  if (
    !files.every(nonEmptyString) ||
    !requiredRootPaths.every(
      nonEmptyString,
    )
  ) {
    return null;
  }
  const expectedFiles =
    integrityLedgerPaths();
  const normalizedFiles =
    [...files].sort(
      compareCodeUnitStrings,
    );
  if (
    new Set(normalizedFiles).size !==
      normalizedFiles.length ||
    !sameOrderedStrings(
      normalizedFiles,
      expectedFiles,
    ) ||
    !sameOrderedStrings(
      requiredRootPaths,
      ARCHIVE_CONTRACT.requiredRootPaths,
    )
  ) {
    return null;
  }
  return Object.freeze({
    schemaVersion:
      PRODUCTION_INTEGRITY_SCHEMA_VERSION,
    archiveUuid: value.archiveUuid,
    runId: value.runId,
    generatedAt: value.generatedAt,
    files: Object.freeze(
      [...files],
    ),
    requiredRootPaths:
      Object.freeze([
        ...requiredRootPaths,
      ]),
  });
}

function parseIntegrityLedger(
  text: string,
): readonly ProductionIntegrityLedgerEntry[] | null {
  const lines = text
    .split("\n")
    .filter(
      (line) =>
        line.trim().length > 0,
    );
  if (lines.length === 0) {
    return null;
  }
  const entries:
    ProductionIntegrityLedgerEntry[] =
    [];
  try {
    for (const line of lines) {
      const value =
        JSON.parse(line) as unknown;
      if (
        !isJsonObject(value) ||
        !nonEmptyString(value.path) ||
        !Number.isSafeInteger(
          value.byteLength,
        ) ||
        Number(value.byteLength) < 0 ||
        typeof value.sha256 !== "string" ||
        !/^[0-9a-f]{64}$/.test(
          value.sha256,
        )
      ) {
        return null;
      }
      entries.push(
        Object.freeze({
          path: value.path,
          byteLength:
            Number(value.byteLength),
          sha256: value.sha256,
        }),
      );
    }
  } catch {
    return null;
  }
  const sorted = entries.sort(
    (left, right) =>
      compareCodeUnitStrings(
        left.path,
        right.path,
      ),
  );
  if (
    new Set(
      sorted.map(
        (entry) => entry.path,
      ),
    ).size !== sorted.length ||
    !sameOrderedStrings(
      sorted.map(
        (entry) => entry.path,
      ),
      integrityLedgerPaths(),
    )
  ) {
    return null;
  }
  return Object.freeze(sorted);
}

export async function refreshProductionIntegrityArtifacts(
  runtime: ProductionArchiveRuntime,
  runId: string,
  generatedAt: string,
): Promise<void> {
  if (
    runId.trim().length === 0 ||
    generatedAt.trim().length === 0
  ) {
    throw new TypeError(
      "integrity refresh requires runId and generatedAt",
    );
  }
  const expectedIndexSha256 =
    await runtime.currentIndexSha256();
  const coordinator =
    runtime.createCoordinator(
      runId + "-integrity",
      async () =>
        Object.freeze({
          baseRevision: null,
          baseRawSha256: null,
          baseIndexSha256:
            await runtime.currentIndexSha256(),
        }),
    );

  await coordinator.runExclusive(
    {
      baseRevision: null,
      baseRawSha256: null,
      baseIndexSha256:
        expectedIndexSha256,
    },
    async (context) => {
      await context.assertHeld();
      const entries:
        ProductionIntegrityLedgerEntry[] =
        [];
      for (
        const path of
          integrityLedgerPaths()
      ) {
        if (
          !(await runtime.filesystem.fileExists(
            path,
          ))
        ) {
          throw new Error(
            "canonical integrity target is missing: " +
              path,
          );
        }
        const bytes =
          await readIntegrityTarget(
            runtime.filesystem,
            path,
          );
        entries.push(
          Object.freeze({
            path,
            byteLength:
              bytes.byteLength,
            sha256:
              sha256Bytes(bytes),
          }),
        );
      }
      const manifest:
        ProductionIntegrityManifest =
        Object.freeze({
          schemaVersion:
            PRODUCTION_INTEGRITY_SCHEMA_VERSION,
          archiveUuid:
            runtime.archiveUuid,
          runId,
          generatedAt,
          files: Object.freeze(
            entries.map(
              (entry) =>
                entry.path,
            ),
          ),
          requiredRootPaths:
            Object.freeze([
              ...ARCHIVE_CONTRACT
                .requiredRootPaths,
            ]),
        });
      const ledgerBytes =
        encodeIntegrityLedger(
          entries,
        );
      const manifestBytes =
        encodeDeterministicJson(
          manifest,
        );

      await context.assertHeld();
      await replaceControlFile(
        runtime.filesystem,
        INTEGRITY_HASH_LEDGER_PATH,
        ledgerBytes,
      );
      await context.assertHeld();
      await replaceControlFile(
        runtime.filesystem,
        INTEGRITY_MANIFEST_PATH,
        manifestBytes,
      );
      await context.assertHeld();
    },
  );
}

export async function verifyBackupCompletePrecondition(
  runtime: ProductionArchiveRuntime,
  currentRunId: string,
): Promise<BackupCompletePrecondition> {
  const issues = new Set<string>();
  const recentRuns =
    await runtime.worker.client
      .productionRecentRuns(100);
  const priorTerminal =
    recentRuns.find(
      (run) =>
        run.runId !== currentRunId &&
        run.endedAt !== null &&
        (
          run.status === "COMPLETED" ||
          run.status === "PARTIAL" ||
          run.status === "FAILED" ||
          run.status === "CANCELLED"
        ),
    ) ?? null;
  const markerExists =
    await runtime.filesystem.fileExists(
      BACKUP_COMPLETE_PATH,
    );

  if (
    priorTerminal === null ||
    priorTerminal.status !== "COMPLETED"
  ) {
    return Object.freeze({
      valid: true,
      priorCompletedRunId: null,
      issueCodes: Object.freeze([]),
    });
  }

  if (!markerExists) {
    issues.add(
      "backup-complete-missing",
    );
    return Object.freeze({
      valid: false,
      priorCompletedRunId:
        priorTerminal.runId,
      issueCodes: Object.freeze([
        ...issues,
      ]),
    });
  }

  let marker:
    ProductionBackupCompleteMarker | null =
    null;
  try {
    const bytes =
      await runtime.filesystem.readAllBytes(
        BACKUP_COMPLETE_PATH,
        { maxBytes: 1024 * 1024 },
      );
    const value = JSON.parse(
      new TextDecoder(
        "utf-8",
        { fatal: true },
      ).decode(bytes),
    ) as unknown;
    if (
      isJsonObject(value) &&
      value.schemaVersion ===
        BACKUP_COMPLETE_SCHEMA_VERSION &&
      value.authority === "T030" &&
      value.archiveUuid ===
        runtime.archiveUuid &&
      value.runId ===
        priorTerminal.runId &&
      nonEmptyString(
        value.completedAt,
      ) &&
      nonEmptyString(
        value.executionReportPath,
      ) &&
      typeof value.executionReportSha256 ===
        "string" &&
      /^[0-9a-f]{64}$/.test(
        value.executionReportSha256,
      ) &&
      typeof value.integrityManifestSha256 ===
        "string" &&
      /^[0-9a-f]{64}$/.test(
        value.integrityManifestSha256,
      ) &&
      typeof value.integrityHashLedgerSha256 ===
        "string" &&
      /^[0-9a-f]{64}$/.test(
        value.integrityHashLedgerSha256,
      )
    ) {
      marker =
        value as unknown as
          ProductionBackupCompleteMarker;
    }
  } catch {
    marker = null;
  }

  if (marker === null) {
    issues.add(
      "backup-complete-malformed",
    );
  } else {
    try {
      const report =
        await readExecutionReport(
          runtime.filesystem,
          priorTerminal.runId,
        );
      const reportBytes =
        await runtime.filesystem.readAllBytes(
          report.relativePath,
          { maxBytes: 16 * 1024 * 1024 },
        );
      if (
        report.cleanComplete !== true ||
        report.headline !==
          "clean-complete" ||
        marker.executionReportPath !==
          report.relativePath ||
        marker.executionReportSha256 !==
          sha256Bytes(reportBytes)
      ) {
        issues.add(
          "backup-complete-report-mismatch",
        );
      }
    } catch {
      issues.add(
        "backup-complete-report-mismatch",
      );
    }

    try {
      const [
        manifestBytes,
        ledgerBytes,
      ] = await Promise.all([
        runtime.filesystem.readAllBytes(
          INTEGRITY_MANIFEST_PATH,
          { maxBytes: 16 * 1024 * 1024 },
        ),
        runtime.filesystem.readAllBytes(
          INTEGRITY_HASH_LEDGER_PATH,
          { maxBytes: 16 * 1024 * 1024 },
        ),
      ]);
      if (
        marker.integrityManifestSha256 !==
          sha256Bytes(
            manifestBytes,
          ) ||
        marker.integrityHashLedgerSha256 !==
          sha256Bytes(
            ledgerBytes,
          )
      ) {
        issues.add(
          "backup-complete-integrity-mismatch",
        );
      }
    } catch {
      issues.add(
        "backup-complete-integrity-mismatch",
      );
    }

    try {
      const integrityState =
        await verifyProductionIntegrityArtifacts(
          runtime.filesystem,
          runtime.archiveUuid,
        );
      if (!integrityState.valid) {
        issues.add(
          "backup-complete-integrity-state-mismatch",
        );
      }
    } catch {
      issues.add(
        "backup-complete-integrity-state-mismatch",
      );
    }
  }

  return Object.freeze({
    valid: issues.size === 0,
    priorCompletedRunId:
      priorTerminal.runId,
    issueCodes: Object.freeze([
      ...issues,
    ].sort(compareCodeUnitStrings)),
  });
}

export async function invalidateBackupCompleteMarker(
  runtime: ProductionArchiveRuntime,
  runId: string,
): Promise<void> {
  if (
    !(await runtime.filesystem.fileExists(
      BACKUP_COMPLETE_PATH,
    ))
  ) {
    return;
  }
  const expectedIndexSha256 =
    await runtime.currentIndexSha256();
  const coordinator =
    runtime.createCoordinator(
      runId + "-backup-invalidate",
      async () =>
        Object.freeze({
          baseRevision: null,
          baseRawSha256: null,
          baseIndexSha256:
            await runtime.currentIndexSha256(),
        }),
    );
  await coordinator.runExclusive(
    {
      baseRevision: null,
      baseRawSha256: null,
      baseIndexSha256:
        expectedIndexSha256,
    },
    async (context) => {
      await context.assertHeld();
      await reconcileControlReplacement(
        runtime.filesystem,
        BACKUP_COMPLETE_PATH,
      );
      if (
        await runtime.filesystem.fileExists(
          BACKUP_COMPLETE_PATH,
        )
      ) {
        await runtime.filesystem.removeFile(
          BACKUP_COMPLETE_PATH,
        );
      }
      if (
        await runtime.filesystem.fileExists(
          BACKUP_COMPLETE_PATH,
        )
      ) {
        throw new Error(
          "BACKUP_COMPLETE invalidation did not remove the marker",
        );
      }
      await context.assertHeld();
    },
  );
}

export async function persistBackupCompleteMarker(
  runtime: ProductionArchiveRuntime,
  completion: ProductionCompletionResult,
  completedAt: string,
): Promise<void> {
  if (
    completion.report.cleanComplete !==
      true ||
    completion.report.headline !==
      "clean-complete"
  ) {
    throw new Error(
      "BACKUP_COMPLETE may be written only for a clean T030 completion",
    );
  }
  await refreshProductionIntegrityArtifacts(
    runtime,
    completion.report.runId,
    completedAt,
  );
  const [
    reportBytes,
    manifestBytes,
    ledgerBytes,
  ] = await Promise.all([
    runtime.filesystem.readAllBytes(
      completion.artifact.path,
      { maxBytes: 16 * 1024 * 1024 },
    ),
    runtime.filesystem.readAllBytes(
      INTEGRITY_MANIFEST_PATH,
      { maxBytes: 16 * 1024 * 1024 },
    ),
    runtime.filesystem.readAllBytes(
      INTEGRITY_HASH_LEDGER_PATH,
      { maxBytes: 16 * 1024 * 1024 },
    ),
  ]);
  const marker:
    ProductionBackupCompleteMarker =
    Object.freeze({
      schemaVersion:
        BACKUP_COMPLETE_SCHEMA_VERSION,
      authority: "T030",
      archiveUuid:
        runtime.archiveUuid,
      runId:
        completion.report.runId,
      completedAt,
      executionReportPath:
        completion.artifact.path,
      executionReportSha256:
        sha256Bytes(reportBytes),
      integrityManifestSha256:
        sha256Bytes(
          manifestBytes,
        ),
      integrityHashLedgerSha256:
        sha256Bytes(
          ledgerBytes,
        ),
      productBuildId:
        PRODUCT_BUILD_ID,
    });
  const expectedIndexSha256 =
    await runtime.currentIndexSha256();
  const coordinator =
    runtime.createCoordinator(
      completion.report.runId +
        "-backup-complete",
      async () =>
        Object.freeze({
          baseRevision: null,
          baseRawSha256: null,
          baseIndexSha256:
            await runtime.currentIndexSha256(),
        }),
    );
  await coordinator.runExclusive(
    {
      baseRevision: null,
      baseRawSha256: null,
      baseIndexSha256:
        expectedIndexSha256,
    },
    async (context) => {
      await context.assertHeld();
      await replaceControlFile(
        runtime.filesystem,
        BACKUP_COMPLETE_PATH,
        encodeDeterministicJson(
          marker,
        ),
      );
      await context.assertHeld();
    },
  );
}

export async function verifyProductionIntegrityArtifacts(
  filesystem: ProductionArchiveRuntime["filesystem"],
  expectedArchiveUuid?: string,
): Promise<ProductionIntegrityVerification> {
  const issues = new Set<string>();
  let manifest:
    ProductionIntegrityManifest | null =
    null;
  let ledger:
    readonly ProductionIntegrityLedgerEntry[] | null =
    null;

  const readBounded = async (
    path: string,
    missingCode: string,
  ): Promise<Uint8Array | null> => {
    if (!(await filesystem.fileExists(path))) {
      issues.add(missingCode);
      return null;
    }
    try {
      const bytes = await filesystem.readAllBytes(
        path,
        { maxBytes: 16 * 1024 * 1024 },
      );
      if (bytes.byteLength === 0) {
        issues.add(
          path === INTEGRITY_MANIFEST_PATH
            ? "integrity-manifest-malformed"
            : "integrity-hash-ledger-malformed",
        );
        return null;
      }
      return bytes;
    } catch {
      issues.add(
        path === INTEGRITY_MANIFEST_PATH
          ? "integrity-manifest-malformed"
          : "integrity-hash-ledger-malformed",
      );
      return null;
    }
  };

  const manifestBytes = await readBounded(
    INTEGRITY_MANIFEST_PATH,
    "integrity-manifest-missing",
  );
  if (manifestBytes !== null) {
    try {
      manifest = parseIntegrityManifest(
        JSON.parse(
          new TextDecoder("utf-8", {
            fatal: true,
          }).decode(
            manifestBytes,
          ),
        ) as unknown,
      );
      if (manifest === null) {
        issues.add(
          "integrity-manifest-malformed",
        );
      } else if (
        expectedArchiveUuid !== undefined &&
        manifest.archiveUuid !==
          expectedArchiveUuid
      ) {
        issues.add(
          "integrity-manifest-archive-mismatch",
        );
      }
    } catch {
      issues.add(
        "integrity-manifest-malformed",
      );
    }
  }

  const ledgerBytes = await readBounded(
    INTEGRITY_HASH_LEDGER_PATH,
    "integrity-hash-ledger-missing",
  );
  if (ledgerBytes !== null) {
    try {
      ledger = parseIntegrityLedger(
        new TextDecoder("utf-8", {
          fatal: true,
        }).decode(ledgerBytes),
      );
      if (ledger === null) {
        issues.add(
          "integrity-hash-ledger-malformed",
        );
      }
    } catch {
      issues.add(
        "integrity-hash-ledger-malformed",
      );
    }
  }

  if (
    manifest !== null &&
    ledger !== null
  ) {
    const ledgerPaths =
      ledger.map(
        (entry) => entry.path,
      );
    if (
      !sameOrderedStrings(
        [...manifest.files].sort(
          compareCodeUnitStrings,
        ),
        ledgerPaths,
      )
    ) {
      issues.add(
        "integrity-manifest-ledger-mismatch",
      );
    }

    for (const entry of ledger) {
      if (
        !(await filesystem.fileExists(
          entry.path,
        ))
      ) {
        issues.add(
          "integrity-ledger-file-missing",
        );
        continue;
      }
      try {
        const bytes =
          await readIntegrityTarget(
            filesystem,
            entry.path,
          );
        if (
          bytes.byteLength !==
            entry.byteLength ||
          sha256Bytes(bytes) !==
            entry.sha256
        ) {
          issues.add(
            "integrity-ledger-file-mismatch",
          );
        }
      } catch {
        issues.add(
          "integrity-ledger-file-mismatch",
        );
      }
    }
  }

  return Object.freeze({
    valid: issues.size === 0,
    issueCodes: Object.freeze(
      [...issues].sort(
        compareCodeUnitStrings,
      ),
    ),
  });
}

async function archiveSystemIntegrity(
  runtime: ProductionArchiveRuntime,
  backupCompletePrecondition:
    BackupCompletePrecondition,
): Promise<{
  readonly reconciled: boolean;
  readonly integrityReconciled: boolean;
  readonly issueCount: number;
}> {
  let archiveSystemIssueCount = 0;
  for (
    const artifact of
      buildArchiveSystemArtifacts()
  ) {
    const bytes =
      await readFile(
        runtime,
        artifact.path,
        8 * 1024 * 1024,
      );
    if (bytes === null) {
      archiveSystemIssueCount += 1;
      continue;
    }
    const text =
      new TextDecoder().decode(bytes);
    if (
      text !==
      artifact.content
    ) {
      archiveSystemIssueCount += 1;
    }
  }

  let requiredRootIssueCount = 0;
  for (
    const requiredPath of
      ARCHIVE_CONTRACT.requiredRootPaths
  ) {
    if (
      requiredPath ===
        BACKUP_COMPLETE_PATH
    ) {
      continue;
    }
    const present =
      requiredPath.endsWith("/")
        ? await runtime.filesystem
            .directoryExists(
              requiredPath.slice(
                0,
                -1,
              ),
            )
        : await runtime.filesystem
            .fileExists(
              requiredPath,
            );
    if (!present) {
      requiredRootIssueCount += 1;
    }
  }

  const integrity =
    await verifyProductionIntegrityArtifacts(
      runtime.filesystem,
      runtime.archiveUuid,
    );

  return Object.freeze({
    reconciled:
      archiveSystemIssueCount === 0 &&
      requiredRootIssueCount === 0 &&
      backupCompletePrecondition.valid,
    integrityReconciled:
      integrity.valid,
    issueCount:
      archiveSystemIssueCount +
      requiredRootIssueCount +
      integrity.issueCodes.length +
      backupCompletePrecondition
        .issueCodes.length,
  });
}

function accounting(
  workflow:
    ArchiveWorkflowRunReport,
): CompletionEvaluationInput["accounting"] {
  let newCount = 0;
  let changedCount = 0;
  let repairCount = 0;
  let acceptedIncrementCount = 0;
  for (
    const execution of
      workflow.objectExecutions
  ) {
    if (
      execution.kind !==
      "engine-result" ||
      execution.result
        .terminalDisposition !==
        "COMMITTED"
    ) {
      continue;
    }
    switch (
      execution.result
        .comparisonDisposition
    ) {
      case "NEW_OBJECT":
        newCount += 1;
        break;
      case "PROCEED_REPAIR":
        changedCount += 1;
        repairCount += 1;
        break;
      case "PROCEED_INCREMENT":
        changedCount += 1;
        acceptedIncrementCount += 1;
        break;
      default:
        changedCount += 1;
        break;
    }
  }
  return Object.freeze({
    newCount,
    changedCount,
    unchangedCount:
      workflow.summary.unchanged,
    repairCount,
    rejectedCount:
      workflow.summary.rejected,
    acceptedIncrementCount,
  });
}

export async function finalizeProductionCompletion(
  input: ProductionCompletionInput,
): Promise<ProductionCompletionResult> {
  const selectedObjects:
    Array<
      CompletionEvaluationInput[
        "selectedObjects"
      ][number]
    > = [];
  const sourceContent:
    Array<
      CompletionEvaluationInput[
        "sourceContent"
      ][number]
    > = [];
  const assets:
    Array<
      CompletionEvaluationInput[
        "assets"
      ][number]
    > = [];
  const outputs:
    Array<
      CompletionEvaluationInput[
        "outputs"
      ][number]
    > = [];
  const verifiers:
    Array<
      CompletionEvaluationInput[
        "verifiers"
      ][number]
    > = [];
  const markdownFidelityEvidence:
    Array<
      NonNullable<
        CompletionEvaluationInput[
          "markdownFidelityEvidence"
        ]
      >[number]
    > = [];
  const docxPackageEvidence:
    Array<
      NonNullable<
        CompletionEvaluationInput[
          "docxPackageEvidence"
        ]
      >[number]
    > = [];
  const transactions:
    Array<
      CompletionEvaluationInput[
        "transactions"
      ][number]
    > = [];
  const conversationIds:
    string[] = [];
  const attachmentIds =
    new Set<string>();
  const projectSourceIds =
    new Set<string>();
  const completionEvidenceIssues =
    new Set<string>();
  const reviewNotes: string[] = [];
  let filesystemIssueCount = 0;

  for (
    const execution of
      input.workflow
        .objectExecutions
  ) {
    const conversationId =
      String(
        execution.selection
          .conversationId,
      );
    conversationIds.push(
      conversationId,
    );
    const [
      state,
      indexEvidence,
    ] = await Promise.all([
      input.runtime.worker.client
        .productionConversationState(
          conversationId,
        ),
      input.runtime.worker.client
        .productionCompletionEvidence(
          input.workflow.runId,
          conversationId,
        ),
    ]);
    const verified =
      state === null
        ? null
        : await verifyConversation(
            input.runtime,
            conversationId,
            state,
            indexEvidence,
          );
    const observed =
      resultState(execution);
    selectedObjects.push({
      objectId:
        conversationId,
      kind: "conversation",
      observedState:
        observed,
    });

    const source =
      state === null
        ? input.sourceFallback ??
          {
            trustClass:
              "unknown" as const,
            completenessState:
              "UNKNOWN" as const,
          }
        : sourceState({
            sourceClass:
              state.sourceClass,
            completenessState:
              state.completenessState,
            fallback:
              input.sourceFallback,
          });
    sourceContent.push({
      objectId:
        conversationId,
      sourceCompleteness:
        source.completenessState,
      trustClass:
        source.trustClass,
      contentState:
        observed === "complete"
          ? verified?.core
              .completenessPassed ===
              true
            ? "complete"
            : "partial"
          : observed === "failed"
            ? "failed"
            : observed ===
                "unavailable"
              ? "missing"
              : observed ===
                  "skipped_by_user"
                ? "unknown"
                : "partial",
      rendererSucceeded:
        verified !== null,
    });

    for (
      const role of
        REQUIRED_TRANSACTION_ARTIFACT_ROLES
    ) {
      outputs.push({
        objectId:
          conversationId,
        role,
        presence:
          verified?.outputPresence[
            role
          ] === true
            ? "present"
            : "missing",
        producerSucceeded:
          verified !== null,
      });
    }

    verifiers.push({
      objectId:
        conversationId,
      core:
        verified?.core ??
        null,
      producerVerificationStatus:
        null,
    });
    if (verified !== null) {
      markdownFidelityEvidence.push({
        objectId:
          conversationId,
        evidence: {
          verifier: "T039",
          independentOfProducer:
            true,
          disposition:
            verified.markdown
              .disposition,
          failCount:
            verified.markdown
              .failCount,
          warnCount:
            verified.markdown
              .warnCount,
          cleanFidelityAllowed:
            verified.markdown
              .cleanFidelityAllowed,
        },
      });
      docxPackageEvidence.push({
        objectId:
          conversationId,
        evidence: {
          verifier: "T040",
          independentOfProducer:
            true,
          disposition:
            verified.docx
              .disposition,
          failCount:
            verified.docx
              .failCount,
          warnCount:
            verified.docx
              .warnCount,
          cleanFidelityAllowed:
            verified.docx
              .cleanFidelityAllowed,
        },
      });
      for (
        const assetId of
          verified.attachmentIds
      ) {
        if (
          attachmentIds.has(
            assetId,
          )
        ) {
          continue;
        }
        attachmentIds.add(
          assetId,
        );
        const present =
          verified.attachmentPresent
            .get(assetId) ===
          true;
        selectedObjects.push({
          objectId:
            assetId,
          kind: "attachment",
          observedState:
            present
              ? "complete"
              : "unavailable",
        });
        assets.push({
          objectId:
            assetId,
          state:
            present
              ? "present"
              : "missing",
        });
      }
      filesystemIssueCount +=
        verified
          .filesystemIssueCount;
      if (!verified.evidenceReconciliation.valid) {
        filesystemIssueCount += Math.max(
          1,
          verified.evidenceReconciliation
            .issueCodes.length,
        );
        for (
          const issue of
            verified.evidenceReconciliation
              .issueCodes
        ) {
          completionEvidenceIssues.add(issue);
        }
      }
    }

    const attemptView:
      ProductionAttemptExecutionView =
      execution.kind === "engine-failure"
        ? Object.freeze({
            kind: "engine-failure" as const,
          })
        : Object.freeze({
            kind: "engine-result" as const,
            terminalDisposition:
              execution.result
                .terminalDisposition,
            transactionState:
              execution.result
                .transactionState,
            commitId:
              execution.result.commitId,
          });
    transactions.push({
      objectId:
        conversationId,
      state:
        resolveProductionAttemptTransactionState(
          attemptView,
          indexEvidence,
        ),
    });
  }

  for (
    const projectSource of
      input.projectSources ??
      Object.freeze([])
  ) {
    const sourceId =
      projectSource.sourceId.trim();
    if (sourceId.length === 0) {
      throw new TypeError(
        "project source completion identity must be non-empty",
      );
    }
    projectSourceIds.add(
      sourceId,
    );

    let durableVerified =
      projectSource.verified;
    const durableState =
      await input.runtime.worker.client
        .productionProjectSourceState(
          sourceId,
        );
    if (
      durableState === null ||
      durableState.integrityState !==
        "VERIFIED" ||
      durableState.sha256 === null ||
      durableState.byteSize === null ||
      durableState.relpath.trim().length === 0
    ) {
      durableVerified = false;
    } else {
      try {
        const bytes =
          await input.runtime.filesystem
            .readAllBytes(
              durableState.relpath,
              {
                maxBytes:
                  Math.max(
                    1,
                    durableState.byteSize,
                  ),
              },
            );
        durableVerified =
          bytes.byteLength ===
            durableState.byteSize &&
          sha256Bytes(bytes) ===
            durableState.sha256;
      } catch {
        durableVerified = false;
      }
    }

    if (
      projectSource.providerRead === "refused"
    ) {
      reviewNotes.push(
        describeProjectSourceReadDisposition({
          displayName:
            projectSource.displayName ??
            sourceId,
          providerRead:
            projectSource.providerRead,
          retainedVerified:
            durableVerified,
        }),
      );
    }

    selectedObjects.push({
      objectId: sourceId,
      kind: "project-source",
      observedState:
        durableVerified
          ? "complete"
          : "unavailable",
    });
    if (!durableVerified) {
      completionEvidenceIssues.add(
        "project-source-unverified",
      );
    }
  }

  const indexValidation =
    await input.runtime.worker.client
      .validate();
  const indexBytes =
    await input.runtime
      .currentIndexBytes();
  const inspected =
    await input.runtime.worker.client
      .inspect(indexBytes);
  const backupCompletePrecondition =
    input.backupCompletePrecondition;
  await refreshProductionIntegrityArtifacts(
    input.runtime,
    input.workflow.runId,
    input.endedAt,
  );
  const system =
    await archiveSystemIntegrity(
      input.runtime,
      backupCompletePrecondition,
    );
  filesystemIssueCount +=
    system.issueCount;

  const scopedConversationIds =
    Object.freeze(
      Array.from(
        new Set(
          conversationIds,
        ),
      ).sort(
        (left, right) =>
          left.localeCompare(right),
      ),
    );
  const [
    problems,
    semanticStatuses,
    collisionResolutions,
  ] = await Promise.all([
    input.runtime.worker.client
      .productionProblems(
        input.workflow.runId,
        scopedConversationIds,
      ),
    input.runtime.worker.client
      .productionSemanticStatuses(
        scopedConversationIds,
      ),
    input.runtime.worker.client
      .productionCollisions(
        input.workflow.runId,
      ),
  ]);
  const collisionSummary =
    summarizeCollisionResolutions(
      collisionResolutions,
    );

  const collisionFailure =
    input.workflow.objectExecutions
      .some(
        (execution) =>
          execution.kind ===
            "engine-failure" &&
          /collision/i.test(
            execution.errorMessage,
          ),
      );

  const evaluatedReport =
    evaluateCompletion({
      runId:
        input.workflow.runId,
      mode:
        input.workflow.mode,
      scope: {
        description:
          "production local/manual " +
          input.workflow.mode,
        conversationIds:
          Object.freeze(
            [...conversationIds],
          ),
        attachmentIds:
          Object.freeze(
            [...attachmentIds],
          ),
        projectSourceIds:
          Object.freeze(
            [...projectSourceIds],
          ),
      },
      startedAt:
        input.startedAt,
      endedAt:
        input.endedAt,
      selectedObjects,
      sourceContent,
      assets,
      outputs,
      verifiers,
      markdownFidelityEvidence,
      docxPackageEvidence,
      transactions,
      logger: {
        health:
          input.forensicManifest
            .loggerHealth,
        state:
          input.forensicManifest
            .state,
        reconciled:
          input.forensicVerification
            .valid,
        lossTotal:
          input.forensicManifest
            .loss.total,
        summaryPath:
          forensicRunSummaryPath(
            input.workflow.runId,
          ),
        manifestPath:
          forensicRunManifestPath(
            input.workflow.runId,
          ),
      },
      problems,
      indexValidation,
      indexState:
        inspected.state,
      filesystem: {
        healthy:
          filesystemIssueCount ===
          0,
        issueCount:
          filesystemIssueCount,
      },
      completionEvidenceIssues:
        Object.freeze(
          [...completionEvidenceIssues]
            .sort(),
        ),
      catalogManifest: {
        reconciled:
          system.reconciled,
        integrityReconciled:
          system.integrityReconciled,
      },
      accounting:
        accounting(
          input.workflow,
        ),
      collisions:
        collisionSummary,
      unresolvedCollisionCount:
        collisionFailure
          ? 1
          : 0,
      workflowReport:
        input.workflow,
    });
  const report = Object.freeze({
    ...evaluatedReport,
    reviewNotes: Object.freeze(
      [...reviewNotes].sort(),
    ),
  });
  const artifact =
    await persistExecutionReport(
      input.runtime.filesystem,
      report,
    );
  return Object.freeze({
    version:
      PRODUCTION_COMPLETION_VERSION,
    report:
      artifact.report,
    artifact,
    semanticStatuses,
    problems,
  });
}
