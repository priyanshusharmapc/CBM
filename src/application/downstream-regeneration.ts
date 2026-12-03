import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import {
  markConversationTransactionVerified,
  prepareConversationTransaction,
  promoteConversationTransaction,
  stageConversationTransactionArtifacts,
  stageConversationTransactionIndex,
  type ConversationTransactionManifest,
  type ConversationTransactionPreparationGuard,
  type ConversationTransactionPromotionGuard,
  type ConversationTransactionPromotionResult,
} from "../archive/conversation-transaction.js";
import {
  baselineArtifact,
  buildRawNormalizedBaseline,
  createBaselineTransactionPreparation,
  reopenRawBaseline,
  type BaselineArtifact,
  type RawBaselineSource,
  type RawNormalizedBaseline,
} from "../render/raw-normalized-baseline.js";
import type {
  NormalizedConversation,
  NormalizedJsonValue,
} from "../domain/normalized-content.js";
import {
  verifyCoreSourceOutput,
  type CoreSourceCompletenessInput,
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
import {
  execute,
  queryRows,
  type SqliteDatabasePort,
} from "../index/archive-index.js";
import {
  exportSqliteDatabase,
  openTransientSqliteDatabase,
  type SqliteRuntimePort,
} from "../index/sqlite-runtime.js";
import { sha256Bytes } from "../shared/sha256.js";
import { OUTPUT_FORMAT_VERSION } from "../domain/output-format-version.js";

export const DOWNSTREAM_REGENERATION_VERSION = 1 as const;
export const DOWNSTREAM_VERIFICATION_FILENAME =
  "_verification.json" as const;

export interface DownstreamRegenerationTimestamps {
  readonly startedAt: string;
  readonly stagedAt: string;
  readonly verifiedAt: string;
  readonly indexStagedAt: string;
}

export interface PrepareDownstreamRegenerationInput {
  readonly filesystem: ArchiveFileSystem;
  readonly sqlite: SqliteRuntimePort;
  readonly raw: RawBaselineSource;
  readonly normalizeRaw:
    (raw: RawBaselineSource) =>
      NormalizedConversation | Promise<NormalizedConversation>;
  readonly sourceCompleteness: CoreSourceCompletenessInput;
  readonly deterministicComparisonPassed: boolean;
  readonly conversationRoot: string;
  readonly commitId: string;
  readonly runId: string;
  readonly baseRevision: number | null;
  readonly baseRawSha256: string | null;
  readonly baseIndexSha256: string | null;
  readonly candidateIndexBytesBeforeDerivatives: Uint8Array;
  readonly timestamps: DownstreamRegenerationTimestamps;
  readonly guard: ConversationTransactionPreparationGuard;
}

export interface DownstreamVerificationArtifact {
  readonly role: "other";
  readonly relativePath: typeof DOWNSTREAM_VERIFICATION_FILENAME;
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

export interface PreparedDownstreamRegeneration {
  readonly schemaVersion: typeof DOWNSTREAM_REGENERATION_VERSION;
  readonly task: "T037";
  readonly commitId: string;
  readonly conversationId: string;
  readonly candidateRevision: number;
  readonly candidateRawSha256: string;
  readonly baseline: RawNormalizedBaseline;
  readonly verificationArtifact: DownstreamVerificationArtifact;
  readonly coreVerification: CoreVerificationResult;
  readonly markdownVerification: MarkdownFidelityResult;
  readonly docxVerification: DocxPackageResult;
  readonly candidateIndexBytes: Uint8Array;
  readonly candidateIndexSha256: string;
  readonly transaction: ConversationTransactionManifest;
}

export interface DownstreamRegenerationResult
  extends PreparedDownstreamRegeneration {
  readonly promotion: ConversationTransactionPromotionResult;
}

export class DownstreamRegenerationError extends Error {
  readonly code:
    | "COMPARISON_NOT_ACCEPTED"
    | "RAW_UNCHANGED"
    | "VERIFICATION_FAILED"
    | "CANDIDATE_INDEX_BINDING_MISMATCH"
    | "CANDIDATE_INDEX_OUTPUT_MISMATCH"
    | "FORMAT_REFRESH_RAW_MISMATCH";

  constructor(
    code: DownstreamRegenerationError["code"],
    message: string,
  ) {
    super(message);
    this.name = "DownstreamRegenerationError";
    this.code = code;
  }
}

interface CurrentConversationBindingRow {
  readonly current_revision: number | bigint;
  readonly current_raw_sha256: string | null;
  readonly current_normalized_sha256: string | null;
  readonly revision_raw_sha256: string;
}

interface OutputBindingRow {
  readonly output_kind: string;
  readonly sha256: string;
  readonly verifier_state: string;
  readonly revision_no: number | bigint;
}

interface VerificationBindingRow {
  readonly verifier: string;
  readonly state: string;
  readonly revision_no: number | bigint | null;
  readonly evidence_relpath: string | null;
}

export interface CandidateVerificationBundle {
  readonly core: CoreVerificationResult;
  readonly markdown: MarkdownFidelityResult;
  readonly docx: DocxPackageResult;
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function numberValue(value: number | bigint): number {
  return typeof value === "bigint" ? Number(value) : value;
}

function joinConversationPath(
  conversationRoot: string,
  relativePath: string,
): string {
  const root = conversationRoot.replace(/\/+$/, "");
  return root.length === 0 ? relativePath : `${root}/${relativePath}`;
}

function rawTitle(
  raw: NormalizedJsonValue,
): string | null {
  if (
    raw === null ||
    typeof raw !== "object" ||
    Array.isArray(raw)
  ) {
    return null;
  }
  const record = raw as {
    readonly [key: string]: NormalizedJsonValue;
  };
  const title = record["title"];
  return typeof title === "string" && title.trim().length > 0
    ? title
    : null;
}

function artifactByRole(
  baseline: RawNormalizedBaseline,
  role: BaselineArtifact["role"],
): BaselineArtifact {
  return baselineArtifact(baseline, role);
}

export function allRequiredVerificationPassed(
  bundle: CandidateVerificationBundle,
): boolean {
  return (
    bundle.core.disposition === "pass" &&
    bundle.core.independentVerificationPassed &&
    bundle.core.completenessPassed &&
    bundle.core.cleanVerifiedCompleteAllowed &&
    bundle.markdown.disposition === "pass" &&
    bundle.markdown.cleanFidelityAllowed &&
    bundle.docx.disposition === "pass" &&
    bundle.docx.cleanFidelityAllowed
  );
}

function verificationId(
  conversationId: string,
  revision: number,
  verifier: "T038" | "T039" | "T040",
): string {
  return `verification:${conversationId}:r${String(revision)}:${verifier}`;
}

export function candidateVerificationEvidenceIds(
  conversationId: string,
  revision: number,
  bundle: CandidateVerificationBundle,
): readonly string[] {
  return Object.freeze([
    ...bundle.core.evidenceIds,
    verificationId(conversationId, revision, "T039"),
    verificationId(conversationId, revision, "T040"),
  ]);
}

export function buildDownstreamVerificationArtifact(input: {
  readonly baseline: RawNormalizedBaseline;
  readonly candidateRevision: number;
  readonly runId: string;
  readonly verifiedAt: string;
  readonly bundle: CandidateVerificationBundle;
}): DownstreamVerificationArtifact {
  const raw = artifactByRole(input.baseline, "raw");
  const normalized = artifactByRole(input.baseline, "normalized");
  const value = {
    schemaVersion: DOWNSTREAM_REGENERATION_VERSION,
    task: "T037",
    conversationId: input.baseline.conversationId,
    revision: input.candidateRevision,
    runId: input.runId,
    sourceRawSha256: raw.sha256,
    normalizedSha256: normalized.sha256,
    verifiedAt: input.verifiedAt,
    currentDerivativesRegeneratedFromScratch: true,
    producerSuccessIsVerifierSuccess: false,
    outputs: input.baseline.artifacts.map((artifact) => ({
      role: artifact.role,
      relativePath: artifact.relativePath,
      sha256: artifact.sha256,
      byteLength: artifact.bytes.byteLength,
    })),
    verifiers: {
      T038: {
        disposition: input.bundle.core.disposition,
        verifierVersion: input.bundle.core.verifierVersion,
        evidenceIds: input.bundle.core.evidenceIds,
        checks: input.bundle.core.checks,
      },
      T039: {
        disposition: input.bundle.markdown.disposition,
        verifierVersion: input.bundle.markdown.verifierVersion,
        checks: input.bundle.markdown.checks,
      },
      T040: {
        disposition: input.bundle.docx.disposition,
        verifierVersion: input.bundle.docx.verifierVersion,
        checks: input.bundle.docx.checks,
      },
    },
  };
  const bytes = utf8(`${JSON.stringify(value)}\n`);
  return Object.freeze({
    role: "other",
    relativePath: DOWNSTREAM_VERIFICATION_FILENAME,
    bytes,
    sha256: sha256Bytes(bytes),
  });
}

export interface CandidateDerivativeIndexOutputBinding {
  readonly outputKind:
    | "normalized"
    | "standard-markdown"
    | "standard-docx"
    | "full-fidelity-markdown";
  readonly relativePath: string;
  readonly sha256: string;
  readonly byteLength: number;
}

export interface CandidateDerivativeIndexVerificationBinding {
  readonly verifier: "T038" | "T039" | "T040";
  readonly scope:
    | "core-source-output"
    | "markdown-fidelity"
    | "docx-package-fidelity";
  readonly checks: readonly unknown[];
}

export interface CandidateDerivativeIndexBinding {
  readonly conversationId: string;
  readonly candidateRevision: number;
  readonly runId: string | null;
  readonly verifiedAt: string;
  readonly verificationArtifactPath: string;
  readonly candidateRawSha256: string;
  readonly normalizedSha256: string;
  readonly outputs:
    readonly CandidateDerivativeIndexOutputBinding[];
  readonly verifications:
    readonly CandidateDerivativeIndexVerificationBinding[];
}

export function createCandidateDerivativeIndexBinding(input: {
  readonly baseline: RawNormalizedBaseline;
  readonly candidateRevision: number;
  readonly runId: string | null;
  readonly verifiedAt: string;
  readonly conversationRoot: string;
  readonly bundle: CandidateVerificationBundle;
}): CandidateDerivativeIndexBinding {
  const raw = artifactByRole(input.baseline, "raw");
  const normalized =
    artifactByRole(input.baseline, "normalized");
  const outputKinds = [
    ["normalized", "normalized"],
    ["standard-markdown", "standard-markdown"],
    ["standard-docx", "standard-docx"],
    ["full-fidelity-markdown", "full-fidelity-markdown"],
  ] as const;
  const outputs = outputKinds.map(
    ([outputKind, role]) => {
      const artifact = artifactByRole(
        input.baseline,
        role,
      );
      return Object.freeze({
        outputKind,
        relativePath: artifact.relativePath,
        sha256: artifact.sha256,
        byteLength: artifact.bytes.byteLength,
      });
    },
  );
  return Object.freeze({
    conversationId: input.baseline.conversationId,
    candidateRevision: input.candidateRevision,
    runId: input.runId,
    verifiedAt: input.verifiedAt,
    verificationArtifactPath: joinConversationPath(
      input.conversationRoot,
      DOWNSTREAM_VERIFICATION_FILENAME,
    ),
    candidateRawSha256: raw.sha256,
    normalizedSha256: normalized.sha256,
    outputs: Object.freeze(outputs),
    verifications: Object.freeze([
      Object.freeze({
        verifier: "T038" as const,
        scope: "core-source-output" as const,
        checks: input.bundle.core.checks,
      }),
      Object.freeze({
        verifier: "T039" as const,
        scope: "markdown-fidelity" as const,
        checks: input.bundle.markdown.checks,
      }),
      Object.freeze({
        verifier: "T040" as const,
        scope: "docx-package-fidelity" as const,
        checks: input.bundle.docx.checks,
      }),
    ]),
  });
}

function withImmediateTransaction<T>(
  database: SqliteDatabasePort,
  operation: () => T,
): T {
  execute(database, "BEGIN IMMEDIATE");
  try {
    const result = operation();
    execute(database, "COMMIT");
    return result;
  } catch (error) {
    try {
      execute(database, "ROLLBACK");
    } catch {
      // Preserve the primary error.
    }
    throw error;
  }
}

function expectedOutputBindings(
  baseline: RawNormalizedBaseline,
): readonly {
  readonly outputKind: string;
  readonly artifact: BaselineArtifact;
}[] {
  return Object.freeze([
    {
      outputKind: "normalized",
      artifact: artifactByRole(baseline, "normalized"),
    },
    {
      outputKind: "standard-markdown",
      artifact: artifactByRole(baseline, "standard-markdown"),
    },
    {
      outputKind: "standard-docx",
      artifact: artifactByRole(baseline, "standard-docx"),
    },
    {
      outputKind: "full-fidelity-markdown",
      artifact: artifactByRole(baseline, "full-fidelity-markdown"),
    },
  ]);
}

function assertCandidateAcceptedRawBinding(
  database: SqliteDatabasePort,
  conversationId: string,
  candidateRevision: number,
  candidateRawSha256: string,
): void {
  const row = queryRows<CurrentConversationBindingRow>(
    database,
    `SELECT
       c.current_revision,
       c.current_raw_sha256,
       c.current_normalized_sha256,
       r.raw_sha256 AS revision_raw_sha256
     FROM conversations AS c
     JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = c.current_revision
     WHERE c.conversation_id = ?1`,
    [conversationId],
  )[0];
  if (
    row === undefined ||
    numberValue(row.current_revision) !== candidateRevision ||
    row.current_raw_sha256 !== candidateRawSha256 ||
    row.revision_raw_sha256 !== candidateRawSha256
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_BINDING_MISMATCH",
      "candidate Archive Index is not bound to the newly accepted Raw revision",
    );
  }
}

function writeCandidateDerivativeBindings(
  database: SqliteDatabasePort,
  input: {
    readonly baseline: RawNormalizedBaseline;
    readonly candidateRevision: number;
    readonly runId: string | null;
    readonly verifiedAt: string;
    readonly verificationArtifactPath: string;
    readonly bundle: CandidateVerificationBundle;
  },
): void {
  const normalized = artifactByRole(input.baseline, "normalized");
  execute(
    database,
    `UPDATE conversations
     SET current_normalized_sha256 = ?1,
         output_format_version = ?4
     WHERE conversation_id = ?2
       AND current_revision = ?3`,
    [
      normalized.sha256,
      input.baseline.conversationId,
      input.candidateRevision,
      OUTPUT_FORMAT_VERSION,
    ],
  );
  execute(
    database,
    `UPDATE conversation_revisions
     SET output_format_version = ?1
     WHERE conversation_id = ?2
       AND revision_no = ?3`,
    [
      OUTPUT_FORMAT_VERSION,
      input.baseline.conversationId,
      input.candidateRevision,
    ],
  );

  execute(
    database,
    `DELETE FROM conversation_outputs
     WHERE conversation_id = ?1
       AND revision_no = ?2`,
    [input.baseline.conversationId, input.candidateRevision],
  );

  for (const binding of expectedOutputBindings(input.baseline)) {
    execute(
      database,
      `INSERT INTO conversation_outputs(
         conversation_id,
         revision_no,
         output_kind,
         relpath,
         sha256,
         byte_size,
         verifier_state,
         verified_at
       ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, 'PASS', ?7)`,
      [
        input.baseline.conversationId,
        input.candidateRevision,
        binding.outputKind,
        binding.artifact.relativePath,
        binding.artifact.sha256,
        binding.artifact.bytes.byteLength,
        input.verifiedAt,
      ],
    );
  }

  execute(
    database,
    `DELETE FROM verification_results
     WHERE conversation_id = ?1
       AND revision_no = ?2
       AND verifier IN ('T038', 'T039', 'T040')`,
    [input.baseline.conversationId, input.candidateRevision],
  );

  const verificationRows = [
    {
      verifier: "T038" as const,
      scope: "core-source-output",
      checks: input.bundle.core.checks,
    },
    {
      verifier: "T039" as const,
      scope: "markdown-fidelity",
      checks: input.bundle.markdown.checks,
    },
    {
      verifier: "T040" as const,
      scope: "docx-package-fidelity",
      checks: input.bundle.docx.checks,
    },
  ];
  for (const row of verificationRows) {
    execute(
      database,
      `INSERT INTO verification_results(
         verification_id,
         run_id,
         conversation_id,
         revision_no,
         verifier,
         scope,
         state,
         checks_json,
         evidence_relpath,
         created_at
       ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, 'PASS', ?7, ?8, ?9)`,
      [
        verificationId(
          input.baseline.conversationId,
          input.candidateRevision,
          row.verifier,
        ),
        input.runId,
        input.baseline.conversationId,
        input.candidateRevision,
        row.verifier,
        row.scope,
        JSON.stringify(row.checks),
        input.verificationArtifactPath,
        input.verifiedAt,
      ],
    );
  }
}

function validateCandidateDerivativeBindings(
  database: SqliteDatabasePort,
  input: {
    readonly baseline: RawNormalizedBaseline;
    readonly candidateRevision: number;
    readonly verificationArtifactPath: string;
  },
): void {
  const binding = queryRows<CurrentConversationBindingRow>(
    database,
    `SELECT
       c.current_revision,
       c.current_raw_sha256,
       c.current_normalized_sha256,
       r.raw_sha256 AS revision_raw_sha256
     FROM conversations AS c
     JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = c.current_revision
     WHERE c.conversation_id = ?1`,
    [input.baseline.conversationId],
  )[0];
  const raw = artifactByRole(input.baseline, "raw");
  const normalized = artifactByRole(input.baseline, "normalized");
  if (
    binding === undefined ||
    numberValue(binding.current_revision) !== input.candidateRevision ||
    binding.current_raw_sha256 !== raw.sha256 ||
    binding.revision_raw_sha256 !== raw.sha256 ||
    binding.current_normalized_sha256 !== normalized.sha256
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_BINDING_MISMATCH",
      "candidate Archive Index current Raw/Normalized binding is stale",
    );
  }
  const formatVersion = queryRows<{
    readonly conversation_version: number | bigint | null;
    readonly revision_version: number | bigint | null;
  }>(
    database,
    `SELECT
       c.output_format_version AS conversation_version,
       r.output_format_version AS revision_version
     FROM conversations AS c
     JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = c.current_revision
     WHERE c.conversation_id = ?1`,
    [input.baseline.conversationId],
  )[0];
  if (
    formatVersion === undefined ||
    formatVersion.conversation_version === null ||
    formatVersion.revision_version === null ||
    numberValue(formatVersion.conversation_version) !==
      OUTPUT_FORMAT_VERSION ||
    numberValue(formatVersion.revision_version) !==
      OUTPUT_FORMAT_VERSION
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_BINDING_MISMATCH",
      "candidate Archive Index is missing the current output format version",
    );
  }

  const outputs = queryRows<OutputBindingRow>(
    database,
    `SELECT output_kind, sha256, verifier_state, revision_no
     FROM conversation_outputs
     WHERE conversation_id = ?1
       AND revision_no = ?2
     ORDER BY output_kind`,
    [input.baseline.conversationId, input.candidateRevision],
  );
  const byKind = new Map(outputs.map((row) => [row.output_kind, row]));
  for (const expected of expectedOutputBindings(input.baseline)) {
    const actual = byKind.get(expected.outputKind);
    if (
      actual === undefined ||
      numberValue(actual.revision_no) !== input.candidateRevision ||
      actual.sha256 !== expected.artifact.sha256 ||
      actual.verifier_state !== "PASS"
    ) {
      throw new DownstreamRegenerationError(
        "CANDIDATE_INDEX_OUTPUT_MISMATCH",
        `candidate Archive Index output binding is stale: ${expected.outputKind}`,
      );
    }
  }
  if (outputs.length !== expectedOutputBindings(input.baseline).length) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_OUTPUT_MISMATCH",
      "candidate Archive Index contains an unexpected current output binding set",
    );
  }

  const verification = queryRows<VerificationBindingRow>(
    database,
    `SELECT verifier, state, revision_no, evidence_relpath
     FROM verification_results
     WHERE conversation_id = ?1
       AND revision_no = ?2
       AND verifier IN ('T038', 'T039', 'T040')
     ORDER BY verifier`,
    [input.baseline.conversationId, input.candidateRevision],
  );
  if (
    verification.length !== 3 ||
    verification.some(
      (row) =>
        row.state !== "PASS" ||
        row.revision_no === null ||
        numberValue(row.revision_no) !== input.candidateRevision ||
        row.evidence_relpath !== input.verificationArtifactPath,
    )
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_OUTPUT_MISMATCH",
      "candidate Archive Index verification evidence is incomplete or stale",
    );
  }
}

export function applyCandidateDerivativeIndexBinding(
  database: SqliteDatabasePort,
  binding: CandidateDerivativeIndexBinding,
): void {
  assertCandidateAcceptedRawBinding(
    database,
    binding.conversationId,
    binding.candidateRevision,
    binding.candidateRawSha256,
  );

  withImmediateTransaction(database, () => {
    execute(
      database,
      `UPDATE conversations
       SET current_normalized_sha256 = ?1,
           output_format_version = ?4
       WHERE conversation_id = ?2
         AND current_revision = ?3`,
      [
        binding.normalizedSha256,
        binding.conversationId,
        binding.candidateRevision,
        OUTPUT_FORMAT_VERSION,
      ],
    );
    execute(
      database,
      `UPDATE conversation_revisions
       SET output_format_version = ?1
       WHERE conversation_id = ?2
         AND revision_no = ?3`,
      [
        OUTPUT_FORMAT_VERSION,
        binding.conversationId,
        binding.candidateRevision,
      ],
    );

    execute(
      database,
      `DELETE FROM conversation_outputs
       WHERE conversation_id = ?1
         AND revision_no = ?2`,
      [
        binding.conversationId,
        binding.candidateRevision,
      ],
    );
    for (const output of binding.outputs) {
      execute(
        database,
        `INSERT INTO conversation_outputs(
           conversation_id, revision_no, output_kind,
           relpath, sha256, byte_size,
           verifier_state, verified_at
         ) VALUES(
           ?1, ?2, ?3, ?4, ?5, ?6, 'PASS', ?7
         )`,
        [
          binding.conversationId,
          binding.candidateRevision,
          output.outputKind,
          output.relativePath,
          output.sha256,
          output.byteLength,
          binding.verifiedAt,
        ],
      );
    }

    execute(
      database,
      `DELETE FROM verification_results
       WHERE conversation_id = ?1
         AND revision_no = ?2
         AND verifier IN ('T038', 'T039', 'T040')`,
      [
        binding.conversationId,
        binding.candidateRevision,
      ],
    );
    for (const verification of binding.verifications) {
      execute(
        database,
        `INSERT INTO verification_results(
           verification_id, run_id, conversation_id,
           revision_no, verifier, scope, state,
           checks_json, evidence_relpath, created_at
         ) VALUES(
           ?1, ?2, ?3, ?4, ?5, ?6, 'PASS',
           ?7, ?8, ?9
         )`,
        [
          verificationId(
            binding.conversationId,
            binding.candidateRevision,
            verification.verifier,
          ),
          binding.runId,
          binding.conversationId,
          binding.candidateRevision,
          verification.verifier,
          verification.scope,
          JSON.stringify(verification.checks),
          binding.verificationArtifactPath,
          binding.verifiedAt,
        ],
      );
    }
  });

  const current = queryRows<CurrentConversationBindingRow>(
    database,
    `SELECT
       c.current_revision,
       c.current_raw_sha256,
       c.current_normalized_sha256,
       r.raw_sha256 AS revision_raw_sha256
     FROM conversations AS c
     JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = c.current_revision
     WHERE c.conversation_id = ?1`,
    [binding.conversationId],
  )[0];
  if (
    current === undefined ||
    numberValue(current.current_revision) !==
      binding.candidateRevision ||
    current.current_raw_sha256 !==
      binding.candidateRawSha256 ||
    current.revision_raw_sha256 !==
      binding.candidateRawSha256 ||
    current.current_normalized_sha256 !==
      binding.normalizedSha256
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_BINDING_MISMATCH",
      "candidate Archive Index current Raw/Normalized binding is stale",
    );
  }
  const appliedFormat = queryRows<{
    readonly conversation_version: number | bigint | null;
    readonly revision_version: number | bigint | null;
  }>(
    database,
    `SELECT
       c.output_format_version AS conversation_version,
       r.output_format_version AS revision_version
     FROM conversations AS c
     JOIN conversation_revisions AS r
       ON r.conversation_id = c.conversation_id
      AND r.revision_no = ?2
     WHERE c.conversation_id = ?1`,
    [binding.conversationId, binding.candidateRevision],
  )[0];
  if (
    appliedFormat === undefined ||
    appliedFormat.conversation_version === null ||
    appliedFormat.revision_version === null ||
    numberValue(appliedFormat.conversation_version) !==
      OUTPUT_FORMAT_VERSION ||
    numberValue(appliedFormat.revision_version) !==
      OUTPUT_FORMAT_VERSION
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_BINDING_MISMATCH",
      "output format version was not recorded on the current revision",
    );
  }

  const outputs = queryRows<OutputBindingRow>(
    database,
    `SELECT output_kind, sha256, verifier_state, revision_no
     FROM conversation_outputs
     WHERE conversation_id = ?1
       AND revision_no = ?2
     ORDER BY output_kind`,
    [
      binding.conversationId,
      binding.candidateRevision,
    ],
  );
  const byKind = new Map(
    outputs.map((row) => [row.output_kind, row]),
  );
  for (const expected of binding.outputs) {
    const actual = byKind.get(expected.outputKind);
    if (
      actual === undefined ||
      numberValue(actual.revision_no) !==
        binding.candidateRevision ||
      actual.sha256 !== expected.sha256 ||
      actual.verifier_state !== "PASS"
    ) {
      throw new DownstreamRegenerationError(
        "CANDIDATE_INDEX_OUTPUT_MISMATCH",
        `candidate Archive Index output binding is stale: ${expected.outputKind}`,
      );
    }
  }
  if (outputs.length !== binding.outputs.length) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_OUTPUT_MISMATCH",
      "candidate Archive Index contains an unexpected current output binding set",
    );
  }

  const verification = queryRows<VerificationBindingRow>(
    database,
    `SELECT verifier, state, revision_no, evidence_relpath
     FROM verification_results
     WHERE conversation_id = ?1
       AND revision_no = ?2
       AND verifier IN ('T038', 'T039', 'T040')
     ORDER BY verifier`,
    [
      binding.conversationId,
      binding.candidateRevision,
    ],
  );
  if (
    verification.length !== binding.verifications.length ||
    verification.some(
      (row) =>
        row.state !== "PASS" ||
        row.revision_no === null ||
        numberValue(row.revision_no) !==
          binding.candidateRevision ||
        row.evidence_relpath !==
          binding.verificationArtifactPath,
    )
  ) {
    throw new DownstreamRegenerationError(
      "CANDIDATE_INDEX_OUTPUT_MISMATCH",
      "candidate Archive Index verification evidence is incomplete or stale",
    );
  }
}

export function regenerateCandidateIndexBindings(input: {
  readonly sqlite: SqliteRuntimePort;
  readonly candidateIndexBytesBeforeDerivatives: Uint8Array;
  readonly baseline: RawNormalizedBaseline;
  readonly candidateRevision: number;
  readonly runId: string | null;
  readonly verifiedAt: string;
  readonly conversationRoot: string;
  readonly bundle: CandidateVerificationBundle;
}): Uint8Array {
  const database = openTransientSqliteDatabase(
    input.sqlite,
    input.candidateIndexBytesBeforeDerivatives,
  );
  try {
    applyCandidateDerivativeIndexBinding(
      database,
      createCandidateDerivativeIndexBinding({
        baseline: input.baseline,
        candidateRevision: input.candidateRevision,
        runId: input.runId,
        verifiedAt: input.verifiedAt,
        conversationRoot: input.conversationRoot,
        bundle: input.bundle,
      }),
    );
    return exportSqliteDatabase(input.sqlite, database);
  } finally {
    database.close();
  }
}

export function validateRegeneratedCandidateIndex(input: {
  readonly sqlite: SqliteRuntimePort;
  readonly candidateIndexBytes: Uint8Array;
  readonly baseline: RawNormalizedBaseline;
  readonly candidateRevision: number;
  readonly conversationRoot: string;
}): void {
  const database = openTransientSqliteDatabase(
    input.sqlite,
    input.candidateIndexBytes,
  );
  try {
    validateCandidateDerivativeBindings(database, {
      baseline: input.baseline,
      candidateRevision: input.candidateRevision,
      verificationArtifactPath: joinConversationPath(
        input.conversationRoot,
        DOWNSTREAM_VERIFICATION_FILENAME,
      ),
    });
  } finally {
    database.close();
  }
}

/**
 * Stored-file evidence for the independent verifiers: provider id to the path
 * of its accepted stored file relative to the conversation folder, built only
 * from the accepted index attachment rows (never from a candidate). A row that
 * is not VERIFIED is not accepted evidence and is left out, so a conversation
 * without accepted stored attachments yields an empty map and no link is
 * demanded.
 */
export function storedAssetPathsFromAttachments(
  conversationRoot: string,
  attachments: readonly {
    readonly providerId: string | null;
    readonly relpath: string;
    readonly integrityState: string;
  }[],
): ReadonlyMap<string, string> {
  const root = conversationRoot.replace(/\/+$/, "");
  const prefix = root + "/";
  const paths = new Map<string, string>();
  for (const attachment of attachments) {
    if (
      attachment.integrityState !== "VERIFIED" ||
      attachment.providerId === null ||
      attachment.providerId.length === 0 ||
      paths.has(attachment.providerId)
    ) {
      continue;
    }
    paths.set(
      attachment.providerId,
      attachment.relpath.startsWith(prefix)
        ? attachment.relpath.slice(prefix.length)
        : attachment.relpath,
    );
  }
  return paths;
}

export async function verifyCandidateDerivatives(
  baseline: RawNormalizedBaseline,
  sourceCompleteness: CoreSourceCompletenessInput,
  storedAssetPaths?: ReadonlyMap<string, string>,
): Promise<CandidateVerificationBundle> {
  const raw = artifactByRole(baseline, "raw");
  const title = rawTitle(reopenRawBaseline(raw.bytes));
  const core = await verifyCoreSourceOutput({
    artifacts: baseline.artifacts.map((artifact) => ({
      relativePath: artifact.relativePath,
      bytes: artifact.bytes,
    })),
    sourceCompleteness,
  });
  const markdown = await verifyMarkdownFidelity({
    conversation: baseline.normalized,
    title,
    ...(storedAssetPaths === undefined ? {} : { storedAssetPaths }),
    documents: [
      {
        profile: "standard",
        bytes: artifactByRole(baseline, "standard-markdown").bytes,
      },
      {
        profile: "full-fidelity",
        bytes: artifactByRole(baseline, "full-fidelity-markdown").bytes,
      },
    ],
  });
  const docx = await verifyDocxPackage({
    conversation: baseline.normalized,
    title,
    ...(storedAssetPaths === undefined ? {} : { storedAssetPaths }),
    documents: [
      {
        profile: "standard",
        bytes: artifactByRole(baseline, "standard-docx").bytes,
      },
    ],
  });
  return Object.freeze({ core, markdown, docx });
}

export async function prepareDownstreamRegeneration(
  input: PrepareDownstreamRegenerationInput,
): Promise<PreparedDownstreamRegeneration> {
  if (!input.deterministicComparisonPassed) {
    throw new DownstreamRegenerationError(
      "COMPARISON_NOT_ACCEPTED",
      "T037 requires an accepted changed Raw candidate; deterministic comparison did not pass",
    );
  }

  const normalized = await input.normalizeRaw(input.raw);
  const baseline = await buildRawNormalizedBaseline({
    raw: input.raw,
    normalized,
  });
  const raw = artifactByRole(baseline, "raw");
  if (
    input.baseRawSha256 !== null &&
    raw.sha256 === input.baseRawSha256
  ) {
    throw new DownstreamRegenerationError(
      "RAW_UNCHANGED",
      "T037 regeneration is only valid after the accepted Raw hash changes",
    );
  }

  const candidateRevision = (input.baseRevision ?? 0) + 1;
  const bundle = await verifyCandidateDerivatives(
    baseline,
    input.sourceCompleteness,
  );
  if (!allRequiredVerificationPassed(bundle)) {
    throw new DownstreamRegenerationError(
      "VERIFICATION_FAILED",
      "new Raw derivatives failed required independent T038/T039/T040 verification",
    );
  }

  const verificationArtifact = buildDownstreamVerificationArtifact({
    baseline,
    candidateRevision,
    runId: input.runId,
    verifiedAt: input.timestamps.verifiedAt,
    bundle,
  });
  const candidateIndexBytes = regenerateCandidateIndexBindings({
    sqlite: input.sqlite,
    candidateIndexBytesBeforeDerivatives:
      input.candidateIndexBytesBeforeDerivatives,
    baseline,
    candidateRevision,
    runId: input.runId,
    verifiedAt: input.timestamps.verifiedAt,
    conversationRoot: input.conversationRoot,
    bundle,
  });
  const candidateIndexSha256 = sha256Bytes(candidateIndexBytes);
  validateRegeneratedCandidateIndex({
    sqlite: input.sqlite,
    candidateIndexBytes,
    baseline,
    candidateRevision,
    conversationRoot: input.conversationRoot,
  });

  const baselinePreparation = createBaselineTransactionPreparation({
    baseline,
    conversationRoot: input.conversationRoot,
    commitId: input.commitId,
    runId: input.runId,
    startedAt: input.timestamps.startedAt,
    baseRevision: input.baseRevision,
    baseRawSha256: input.baseRawSha256,
    baseIndexSha256: input.baseIndexSha256,
    candidateIndexSha256,
  });
  const verificationTargetPath = joinConversationPath(
    input.conversationRoot,
    verificationArtifact.relativePath,
  );
  const preparation = {
    ...baselinePreparation,
    artifacts: Object.freeze([
      ...baselinePreparation.artifacts,
      Object.freeze({
        role: verificationArtifact.role,
        targetPath: verificationTargetPath,
        candidateSha256: verificationArtifact.sha256,
        expectedByteLength: verificationArtifact.bytes.byteLength,
      }),
    ]),
  };

  const prepared = await prepareConversationTransaction(
    input.filesystem,
    preparation,
    input.guard,
  );
  const sources = [
    ...baseline.artifacts.map((artifact) => ({
      targetPath: joinConversationPath(
        input.conversationRoot,
        artifact.relativePath,
      ),
      chunks: [artifact.bytes] as readonly Uint8Array[],
    })),
    {
      targetPath: verificationTargetPath,
      chunks: [verificationArtifact.bytes] as readonly Uint8Array[],
    },
  ];
  await stageConversationTransactionArtifacts(
    input.filesystem,
    input.commitId,
    sources,
    input.timestamps.stagedAt,
  );
  await markConversationTransactionVerified(
    input.filesystem,
    input.commitId,
    {
      deterministicComparisonPassed: true,
      normalizationPassed: true,
      requiredOutputsGenerated: true,
      independentVerificationPassed: true,
      completenessPassed: bundle.core.completenessPassed,
      evidenceIds: candidateVerificationEvidenceIds(
        baseline.conversationId,
        candidateRevision,
        bundle,
      ),
    },
    input.timestamps.verifiedAt,
  );
  const transaction = await stageConversationTransactionIndex(
    input.filesystem,
    input.commitId,
    candidateIndexBytes,
    input.timestamps.indexStagedAt,
  );

  return Object.freeze({
    schemaVersion: DOWNSTREAM_REGENERATION_VERSION,
    task: "T037" as const,
    commitId: input.commitId,
    conversationId: baseline.conversationId,
    candidateRevision,
    candidateRawSha256: raw.sha256,
    baseline,
    verificationArtifact,
    coreVerification: bundle.core,
    markdownVerification: bundle.markdown,
    docxVerification: bundle.docx,
    candidateIndexBytes,
    candidateIndexSha256,
    transaction,
  });
}

export async function promoteDownstreamRegeneration(
  filesystem: ArchiveFileSystem,
  prepared: PreparedDownstreamRegeneration,
  guard: ConversationTransactionPromotionGuard,
  promotedAt: string,
): Promise<ConversationTransactionPromotionResult> {
  return promoteConversationTransaction(
    filesystem,
    prepared.commitId,
    guard,
    promotedAt,
  );
}

export async function executeDownstreamRegeneration(
  input: PrepareDownstreamRegenerationInput & {
    readonly promotionGuard: ConversationTransactionPromotionGuard;
    readonly promotedAt: string;
  },
): Promise<DownstreamRegenerationResult> {
  const prepared = await prepareDownstreamRegeneration(input);
  const promotion = await promoteDownstreamRegeneration(
    input.filesystem,
    prepared,
    input.promotionGuard,
    input.promotedAt,
  );
  return Object.freeze({
    ...prepared,
    promotion,
  });
}

export interface InPlaceOutputFormatRefreshInput {
  readonly filesystem: ArchiveFileSystem;
  readonly baseline: RawNormalizedBaseline;
  readonly bundle: CandidateVerificationBundle;
  readonly conversationRoot: string;
  readonly commitId: string;
  readonly runId?: string;
  readonly baseRevision: number;
  readonly baseRawSha256: string;
  readonly baseIndexSha256: string;
  readonly candidateIndexBytes: Uint8Array;
  readonly timestamps: DownstreamRegenerationTimestamps;
  readonly guard: ConversationTransactionPreparationGuard;
  readonly obsoleteAcceptedPaths?: readonly string[];
}

/**
 * Replace the current revision's derivatives from the accepted Raw.
 * The accepted revision number does not change.
 */
export async function stageInPlaceOutputFormatRefresh(
  input: InPlaceOutputFormatRefreshInput,
): Promise<PreparedDownstreamRegeneration> {
  const raw = artifactByRole(input.baseline, "raw");
  if (raw.sha256 !== input.baseRawSha256) {
    throw new DownstreamRegenerationError(
      "FORMAT_REFRESH_RAW_MISMATCH",
      "output format refresh must keep the accepted Raw bytes",
    );
  }
  if (!allRequiredVerificationPassed(input.bundle)) {
    throw new DownstreamRegenerationError(
      "VERIFICATION_FAILED",
      "in-place output refresh failed required independent verification",
    );
  }
  const verificationArtifact = buildDownstreamVerificationArtifact({
    baseline: input.baseline,
    candidateRevision: input.baseRevision,
    runId: input.runId ?? "",
    verifiedAt: input.timestamps.verifiedAt,
    bundle: input.bundle,
  });
  const candidateIndexSha256 = sha256Bytes(input.candidateIndexBytes);
  const root = input.conversationRoot.replace(/\/+$/, "");
  const preparation = {
    commitId: input.commitId,
    conversationId: input.baseline.conversationId,
    ...(input.runId === undefined ? {} : { runId: input.runId }),
    startedAt: input.timestamps.startedAt,
    baseRevision: input.baseRevision,
    candidateRevision: input.baseRevision,
    preservesAcceptedRevision: true as const,
    baseRawSha256: input.baseRawSha256,
    candidateRawSha256: raw.sha256,
    baseIndexSha256: input.baseIndexSha256,
    candidateIndexSha256,
    ...(input.obsoleteAcceptedPaths === undefined ||
    input.obsoleteAcceptedPaths.length === 0
      ? {}
      : {
          obsoleteAcceptedPaths: Object.freeze([
            ...input.obsoleteAcceptedPaths,
          ]),
        }),
    artifacts: Object.freeze([
      ...input.baseline.artifacts.map((artifact) =>
        Object.freeze({
          role: artifact.role,
          targetPath: joinConversationPath(root, artifact.relativePath),
          candidateSha256: artifact.sha256,
          expectedByteLength: artifact.bytes.byteLength,
        }),
      ),
      Object.freeze({
        role: verificationArtifact.role,
        targetPath: joinConversationPath(
          root,
          verificationArtifact.relativePath,
        ),
        candidateSha256: verificationArtifact.sha256,
        expectedByteLength: verificationArtifact.bytes.byteLength,
      }),
    ]),
  };
  await prepareConversationTransaction(
    input.filesystem,
    preparation,
    input.guard,
  );
  await stageConversationTransactionArtifacts(
    input.filesystem,
    input.commitId,
    [
      ...input.baseline.artifacts.map((artifact) => ({
        targetPath: joinConversationPath(root, artifact.relativePath),
        chunks: [artifact.bytes] as readonly Uint8Array[],
      })),
      {
        targetPath: joinConversationPath(
          root,
          verificationArtifact.relativePath,
        ),
        chunks: [verificationArtifact.bytes] as readonly Uint8Array[],
      },
    ],
    input.timestamps.stagedAt,
  );
  await markConversationTransactionVerified(
    input.filesystem,
    input.commitId,
    {
      deterministicComparisonPassed: true,
      normalizationPassed: true,
      requiredOutputsGenerated: true,
      independentVerificationPassed: true,
      completenessPassed: input.bundle.core.completenessPassed,
      evidenceIds: candidateVerificationEvidenceIds(
        input.baseline.conversationId,
        input.baseRevision,
        input.bundle,
      ),
    },
    input.timestamps.verifiedAt,
  );
  const transaction = await stageConversationTransactionIndex(
    input.filesystem,
    input.commitId,
    input.candidateIndexBytes,
    input.timestamps.indexStagedAt,
  );
  return Object.freeze({
    schemaVersion: DOWNSTREAM_REGENERATION_VERSION,
    task: "T037" as const,
    commitId: input.commitId,
    conversationId: input.baseline.conversationId,
    candidateRevision: input.baseRevision,
    candidateRawSha256: raw.sha256,
    baseline: input.baseline,
    verificationArtifact,
    coreVerification: input.bundle.core,
    markdownVerification: input.bundle.markdown,
    docxVerification: input.bundle.docx,
    candidateIndexBytes: input.candidateIndexBytes,
    candidateIndexSha256,
    transaction,
  });
}

export async function executeInPlaceOutputFormatRefresh(
  input: InPlaceOutputFormatRefreshInput & {
    readonly promotionGuard: ConversationTransactionPromotionGuard;
    readonly promotedAt: string;
  },
): Promise<DownstreamRegenerationResult> {
  const prepared = await stageInPlaceOutputFormatRefresh(input);
  const promotion = await promoteDownstreamRegeneration(
    input.filesystem,
    prepared,
    input.promotionGuard,
    input.promotedAt,
  );
  return Object.freeze({
    ...prepared,
    promotion,
  });
}
