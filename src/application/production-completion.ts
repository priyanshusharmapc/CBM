import {
  evaluateCompletion,
  persistExecutionReport,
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
import type {
  ProductionCompletionIndexEvidence,
  ProductionConversationIndexState,
} from "../index/production-operations.js";
import {
  DOWNSTREAM_REGENERATION_VERSION,
  DOWNSTREAM_VERIFICATION_FILENAME,
} from "./downstream-regeneration.js";
import {
  verifyCoreSourceOutput,
  type CoreVerificationResult,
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
    "full-fidelity-docx":
      "Conversation - Full Fidelity.docx",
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
    execution.terminalDisposition === "UNAVAILABLE"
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

const COMPLETION_ROLE_PATHS = Object.freeze({
  raw: "Raw Conversation.json",
  normalized: "Normalized Conversation.json",
  "standard-markdown": "Conversation.md",
  "standard-docx": "Conversation.docx",
  "full-fidelity-markdown":
    "Conversation - Full Fidelity.md",
  "full-fidelity-docx":
    "Conversation - Full Fidelity.docx",
} as const);

const INDEX_OUTPUT_ROLE = Object.freeze({
  normalized: "normalized",
  "standard-markdown": "standard-markdown",
  "standard-docx": "standard-docx",
  "full-fidelity-markdown": "full-fidelity-markdown",
  "full-fidelity-docx": "full-fidelity-docx",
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
      typeof record.role !== "string" ||
      outputByRole.has(record.role)
    ) {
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
        persisted.checks,
        fresh.checks,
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
    "Conversation - Full Fidelity.docx":
      root +
      "/Conversation - Full Fidelity.docx",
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

  const core =
    await verifyCoreSourceOutput({
      artifacts:
        artifactBytes,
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
  const fullDocx =
    entries.find(
      ([path]) =>
        path ===
        "Conversation - Full Fidelity.docx",
    )?.[1] ?? null;

  const markdown =
    verifyMarkdownFidelity({
      conversation:
        normalized,
      title:
        state.displayTitle,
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
          ...(fullDocx === null
            ? []
            : [
                {
                  profile:
                    "full-fidelity" as const,
                  bytes:
                    fullDocx,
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

  const attachments =
    await runtime.worker.client
      .productionConversationAttachments(
        conversationId,
      );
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

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export async function verifyProductionIntegrityArtifacts(
  filesystem: ProductionArchiveRuntime["filesystem"],
): Promise<ProductionIntegrityVerification> {
  const issues = new Set<string>();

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
      const parsed = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          manifestBytes,
        ),
      ) as unknown;
      if (!isJsonObject(parsed)) {
        issues.add("integrity-manifest-malformed");
      }
    } catch {
      issues.add("integrity-manifest-malformed");
    }
  }

  const ledgerBytes = await readBounded(
    INTEGRITY_HASH_LEDGER_PATH,
    "integrity-hash-ledger-missing",
  );
  if (ledgerBytes !== null) {
    try {
      const text = new TextDecoder("utf-8", {
        fatal: true,
      }).decode(ledgerBytes);
      const lines = text
        .split("\n")
        .filter((line) => line.trim().length > 0);
      if (lines.length === 0) {
        issues.add("integrity-hash-ledger-malformed");
      } else {
        for (const line of lines) {
          const parsed = JSON.parse(line) as unknown;
          if (!isJsonObject(parsed)) {
            issues.add("integrity-hash-ledger-malformed");
            break;
          }
        }
      }
    } catch {
      issues.add("integrity-hash-ledger-malformed");
    }
  }

  return Object.freeze({
    valid: issues.size === 0,
    issueCodes: Object.freeze([...issues].sort()),
  });
}

async function archiveSystemIntegrity(
  runtime: ProductionArchiveRuntime,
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

  const integrity =
    await verifyProductionIntegrityArtifacts(
      runtime.filesystem,
    );

  return Object.freeze({
    reconciled:
      archiveSystemIssueCount === 0,
    integrityReconciled:
      integrity.valid,
    issueCount:
      archiveSystemIssueCount +
      integrity.issueCodes.length,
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
  const completionEvidenceIssues =
    new Set<string>();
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

  const indexValidation =
    await input.runtime.worker.client
      .validate();
  const indexBytes =
    await input.runtime
      .currentIndexBytes();
  const inspected =
    await input.runtime.worker.client
      .inspect(indexBytes);
  const system =
    await archiveSystemIntegrity(
      input.runtime,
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

  const report =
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
          Object.freeze([]),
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
