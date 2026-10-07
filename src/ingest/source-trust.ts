import type { SqliteDatabasePort } from "../index/archive-index.js";
import {
  execute,
  queryRows,
} from "../index/archive-index.js";
import type {
  NormalizedContentBlock,
  NormalizedConversation,
} from "../domain/normalized-content.js";
import {
  verifyCanonicalIngestionCandidate,
  type CanonicalIngestionCandidate,
  type CanonicalIngestionDiagnostic,
  type CanonicalIngestionVerification,
} from "./canonical-candidate.js";
import type {
  OfficialExportIngestionResult,
} from "./official-export.js";

export const SOURCE_TRUST_SCHEMA_VERSION = 1 as const;

export const SOURCE_TRUST_CLASSES = [
  "structured-complete",
  "structured-partial",
  "dom-fallback",
  "manual-recovery",
  "unknown",
] as const;

export type SourceTrustClass =
  (typeof SOURCE_TRUST_CLASSES)[number];

export type SourceCompletenessState =
  | "COMPLETE"
  | "PARTIAL"
  | "UNKNOWN";

export type SourceAuthorityClass =
  | "structured-source"
  | "recovery-input"
  | "unknown-input";

export interface SourceTrustDiagnostic {
  readonly code: string;
  readonly severity: "info" | "warning" | "error";
  readonly detail: string;
}

export interface SourceIndependentVerification {
  readonly passed: boolean;
  readonly evidenceIds: readonly string[];
}

export interface SourceTrustAssessment {
  readonly schemaVersion:
    typeof SOURCE_TRUST_SCHEMA_VERSION;
  readonly trustClass: SourceTrustClass;
  readonly completenessState: SourceCompletenessState;
  readonly authorityClass: SourceAuthorityClass;
  readonly sourceCompleteClaimAllowed: boolean;
  readonly canonicalCandidatesValid: boolean;
  readonly independentVerificationPassed: boolean;
  readonly evidenceIds: readonly string[];
  /**
   * This flag means only that the source is complete and independently
   * verified. It does not mean the conversation has been accepted.
   */
  readonly verifiedCompleteClaimAllowed: boolean;
  /**
   * This flag means the input is eligible to enter the ordinary
   * deterministic acceptance path. T018 still owns the accept/reject
   * decision and T006 still owns transaction promotion.
   */
  readonly eligibleForOrdinaryAcceptance: boolean;
  readonly requiresCanonicalAcceptancePath: true;
  readonly diagnostics: readonly SourceTrustDiagnostic[];
}

export interface StructuredSourceAssessmentInput {
  readonly parserTerminationProven: boolean;
  readonly mappingComplete: boolean;
  readonly requiredReferencesAccountedFor: boolean;
  readonly unsupportedMaterialPresent: boolean;
  readonly candidates:
    readonly CanonicalIngestionCandidate[];
  readonly independentVerification?:
    SourceIndependentVerification | undefined;
  readonly diagnostics?: readonly SourceTrustDiagnostic[];
}

export interface RecoverySourceAssessmentInput {
  readonly trustClass:
    | "dom-fallback"
    | "manual-recovery"
    | "unknown";
  readonly candidates:
    readonly CanonicalIngestionCandidate[];
  readonly independentVerification?:
    SourceIndependentVerification | undefined;
  readonly diagnostics?: readonly SourceTrustDiagnostic[];
}

export interface PersistSourceTrustAssessmentInput {
  readonly ingestId: string;
  readonly runId?: string | null;
  readonly sourceType: string;
  readonly sourceRef?: string | null;
  readonly sourceSha256?: string | null;
  readonly assessment: SourceTrustAssessment;
  readonly createdAt: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface PersistedSourceTrustAssessment {
  readonly ingestId: string;
  readonly runId: string | null;
  readonly sourceType: string;
  readonly sourceRef: string | null;
  readonly trustClass: SourceTrustClass;
  readonly completenessState: SourceCompletenessState;
  readonly sourceSha256: string | null;
  readonly createdAt: string;
  readonly metadata: Readonly<Record<string, unknown>>;
}

export class SourceTrustError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "INVALID_SHA256"
    | "ASSESSMENT_NOT_FOUND"
    | "ASSESSMENT_CORRUPT"
    | "RECOVERY_NOT_CANONICALLY_VALIDATED";

  constructor(
    code: SourceTrustError["code"],
    message: string,
  ) {
    super(message);
    this.name = "SourceTrustError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new SourceTrustError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function validateSha256(
  value: string | null | undefined,
  label: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new SourceTrustError(
      "INVALID_SHA256",
      label + " must be lowercase SHA-256 hex or null",
    );
  }
  return value;
}

function normalizedEvidenceIds(
  verification:
    | SourceIndependentVerification
    | undefined,
): readonly string[] {
  if (verification === undefined) {
    return Object.freeze([]);
  }
  const values = verification.evidenceIds.map((value) =>
    nonEmpty(value, "evidenceId"),
  );
  return Object.freeze(
    Array.from(new Set(values)).sort((left, right) =>
      left.localeCompare(right),
    ),
  );
}

function normalizedDiagnostics(
  diagnostics:
    | readonly SourceTrustDiagnostic[]
    | undefined,
): readonly SourceTrustDiagnostic[] {
  return Object.freeze(
    [...(diagnostics ?? [])]
      .map((diagnostic) =>
        Object.freeze({
          code: nonEmpty(
            diagnostic.code,
            "diagnostic code",
          ),
          severity: diagnostic.severity,
          detail: nonEmpty(
            diagnostic.detail,
            "diagnostic detail",
          ),
        }),
      )
      .sort((left, right) => {
        const code = left.code.localeCompare(right.code);
        return code !== 0
          ? code
          : left.detail.localeCompare(right.detail);
      }),
  );
}

function candidateVerification(
  candidates:
    readonly CanonicalIngestionCandidate[],
): {
  readonly valid: boolean;
  readonly verifications:
    readonly CanonicalIngestionVerification[];
} {
  if (candidates.length === 0) {
    return Object.freeze({
      valid: false,
      verifications: Object.freeze([]),
    });
  }
  const verifications = Object.freeze(
    candidates.map((candidate) =>
      verifyCanonicalIngestionCandidate(candidate),
    ),
  );
  return Object.freeze({
    valid: verifications.every(
      (verification) => verification.valid,
    ),
    verifications,
  });
}

function assessment(input: {
  readonly trustClass: SourceTrustClass;
  readonly completenessState: SourceCompletenessState;
  readonly authorityClass: SourceAuthorityClass;
  readonly sourceCompleteClaimAllowed: boolean;
  readonly canonicalCandidatesValid: boolean;
  readonly independentVerification?:
    SourceIndependentVerification | undefined;
  readonly diagnostics?: readonly SourceTrustDiagnostic[];
}): SourceTrustAssessment {
  const evidenceIds = normalizedEvidenceIds(
    input.independentVerification,
  );
  const independentVerificationPassed =
    input.independentVerification?.passed === true &&
    evidenceIds.length > 0;

  const verifiedCompleteClaimAllowed =
    input.sourceCompleteClaimAllowed &&
    input.canonicalCandidatesValid &&
    independentVerificationPassed;

  const eligibleForOrdinaryAcceptance =
    input.authorityClass !== "unknown-input" &&
    input.canonicalCandidatesValid &&
    independentVerificationPassed;

  return Object.freeze({
    schemaVersion: SOURCE_TRUST_SCHEMA_VERSION,
    trustClass: input.trustClass,
    completenessState: input.completenessState,
    authorityClass: input.authorityClass,
    sourceCompleteClaimAllowed:
      input.sourceCompleteClaimAllowed,
    canonicalCandidatesValid:
      input.canonicalCandidatesValid,
    independentVerificationPassed,
    evidenceIds,
    verifiedCompleteClaimAllowed,
    eligibleForOrdinaryAcceptance,
    requiresCanonicalAcceptancePath: true as const,
    diagnostics: normalizedDiagnostics(
      input.diagnostics,
    ),
  });
}

export function withIndependentVerification(
  base: SourceTrustAssessment,
  independentVerification:
    SourceIndependentVerification,
): SourceTrustAssessment {
  return assessment({
    trustClass: base.trustClass,
    completenessState:
      base.completenessState,
    authorityClass:
      base.authorityClass,
    sourceCompleteClaimAllowed:
      base.sourceCompleteClaimAllowed,
    canonicalCandidatesValid:
      base.canonicalCandidatesValid,
    independentVerification,
    diagnostics:
      base.diagnostics,
  });
}

export function constrainStructuredSourceDiscovery(
  base: SourceTrustAssessment,
  input: {
    readonly inventoryComplete: boolean;
    readonly paginationComplete: boolean;
    readonly detailTerminationProven: boolean;
  },
): SourceTrustAssessment {
  const discoveryComplete =
    input.inventoryComplete &&
    input.paginationComplete &&
    input.detailTerminationProven;
  if (discoveryComplete) {
    return base;
  }

  const diagnostics: SourceTrustDiagnostic[] = [
    ...base.diagnostics,
  ];
  if (!input.inventoryComplete) {
    diagnostics.push({
      code: "LIVE_INVENTORY_INCOMPLETE",
      severity: "warning",
      detail:
        "live source inventory discovery did not prove complete coverage",
    });
  }
  if (!input.paginationComplete) {
    diagnostics.push({
      code: "LIVE_PAGINATION_INCOMPLETE",
      severity: "warning",
      detail:
        "one or more live pagination chains lack explicit source-exhaustion proof",
    });
  }
  if (!input.detailTerminationProven) {
    diagnostics.push({
      code: "LIVE_DETAIL_DISCOVERY_INCOMPLETE",
      severity: "warning",
      detail:
        "one or more selected live conversation detail reads failed or were deferred",
    });
  }

  const trustClass: SourceTrustClass =
    base.canonicalCandidatesValid
      ? "structured-partial"
      : "unknown";
  const completenessState:
    SourceCompletenessState =
    base.canonicalCandidatesValid
      ? "PARTIAL"
      : "UNKNOWN";
  return assessment({
    trustClass,
    completenessState,
    authorityClass:
      trustClass === "unknown"
        ? "unknown-input"
        : "structured-source",
    sourceCompleteClaimAllowed: false,
    canonicalCandidatesValid:
      base.canonicalCandidatesValid,
    diagnostics,
  });
}

export function assessStructuredSource(
  input: StructuredSourceAssessmentInput,
): SourceTrustAssessment {
  const verification = candidateVerification(
    input.candidates,
  );

  const complete =
    input.parserTerminationProven &&
    input.mappingComplete &&
    input.requiredReferencesAccountedFor &&
    !input.unsupportedMaterialPresent &&
    verification.valid;

  const sourceCanBeClassified =
    input.parserTerminationProven &&
    verification.valid;

  const trustClass: SourceTrustClass = complete
    ? "structured-complete"
    : sourceCanBeClassified
      ? "structured-partial"
      : "unknown";

  const completenessState: SourceCompletenessState =
    complete
      ? "COMPLETE"
      : sourceCanBeClassified
        ? "PARTIAL"
        : "UNKNOWN";

  const diagnostics: SourceTrustDiagnostic[] = [
    ...(input.diagnostics ?? []),
  ];
  if (!input.parserTerminationProven) {
    diagnostics.push({
      code: "PARSER_TERMINATION_UNPROVEN",
      severity: "error",
      detail:
        "structured source parser termination was not proven",
    });
  }
  if (!input.mappingComplete) {
    diagnostics.push({
      code: "SOURCE_MAPPING_INCOMPLETE",
      severity: "warning",
      detail:
        "structured source mapping is incomplete",
    });
  }
  if (!input.requiredReferencesAccountedFor) {
    diagnostics.push({
      code: "REQUIRED_REFERENCE_UNACCOUNTED",
      severity: "warning",
      detail:
        "one or more required source references/assets are unresolved or ambiguous",
    });
  }
  if (input.unsupportedMaterialPresent) {
    diagnostics.push({
      code: "UNSUPPORTED_MATERIAL_PRESERVED",
      severity: "warning",
      detail:
        "source contains preserved material whose semantics are not fully supported",
    });
  }
  if (!verification.valid) {
    diagnostics.push({
      code: "CANONICAL_CANDIDATE_INVALID",
      severity: "error",
      detail:
        "one or more canonical ingestion candidates failed deterministic validation",
    });
  }

  return assessment({
    trustClass,
    completenessState,
    authorityClass:
      trustClass === "unknown"
        ? "unknown-input"
        : "structured-source",
    sourceCompleteClaimAllowed: complete,
    canonicalCandidatesValid: verification.valid,
    independentVerification:
      input.independentVerification,
    diagnostics,
  });
}

function blockContainsUnknown(
  block: NormalizedContentBlock,
): boolean {
  return block.kind === "unknown";
}

function conversationContainsUnknown(
  conversation: NormalizedConversation,
): boolean {
  if (
    conversation.messages.some((message) =>
      message.content.some(blockContainsUnknown),
    )
  ) {
    return true;
  }
  return conversation.nonMessageObjects.some(
    (object) =>
      object.objectKind === "unknown" ||
      object.diagnostic === "UNKNOWN_PROVIDER_OBJECT",
  );
}

function mapCanonicalDiagnostic(
  diagnostic: CanonicalIngestionDiagnostic,
): SourceTrustDiagnostic {
  return Object.freeze({
    code: diagnostic.code,
    severity: diagnostic.severity,
    detail: diagnostic.detail,
  });
}

export function assessOfficialExportIngestion(
  result: OfficialExportIngestionResult,
  independentVerification?:
    SourceIndependentVerification,
): SourceTrustAssessment {
  const unresolvedReference =
    result.candidates.some((candidate) =>
      candidate.assetReferences.some(
        (reference) =>
          reference.sourceEntryPath === null,
      ),
    ) ||
    result.candidates.some((candidate) =>
      candidate.diagnostics.some(
        (diagnostic) =>
          diagnostic.code ===
            "UNRESOLVED_ASSET_REFERENCE" ||
          diagnostic.code ===
            "AMBIGUOUS_ASSET_REFERENCE",
      ),
    );

  const unsupportedMaterialPresent =
    result.candidates.some((candidate) =>
      conversationContainsUnknown(
        candidate.normalized,
      ),
    );

  const diagnostics = [
    ...result.diagnostics.map(mapCanonicalDiagnostic),
    ...result.candidates.flatMap((candidate) =>
      candidate.diagnostics.map(mapCanonicalDiagnostic),
    ),
  ];

  return assessStructuredSource({
    parserTerminationProven: true,
    mappingComplete: true,
    requiredReferencesAccountedFor:
      !unresolvedReference,
    unsupportedMaterialPresent,
    candidates: result.candidates,
    independentVerification,
    diagnostics,
  });
}

export function assessRecoverySource(
  input: RecoverySourceAssessmentInput,
): SourceTrustAssessment {
  const verification = candidateVerification(
    input.candidates,
  );

  const completenessState:
    SourceCompletenessState =
    input.trustClass === "unknown"
      ? "UNKNOWN"
      : "PARTIAL";

  const authorityClass: SourceAuthorityClass =
    input.trustClass === "unknown"
      ? "unknown-input"
      : "recovery-input";

  const diagnostics: SourceTrustDiagnostic[] = [
    ...(input.diagnostics ?? []),
  ];
  if (!verification.valid) {
    diagnostics.push({
      code: "CANONICAL_CANDIDATE_INVALID",
      severity: "error",
      detail:
        "recovery input failed canonical candidate validation",
    });
  }
  diagnostics.push({
    code:
      input.trustClass === "dom-fallback"
        ? "DOM_FALLBACK_NOT_ARCHIVAL_AUTHORITY"
        : input.trustClass === "manual-recovery"
          ? "MANUAL_RECOVERY_NOT_ARCHIVAL_AUTHORITY"
          : "UNKNOWN_SOURCE_NOT_ARCHIVAL_AUTHORITY",
    severity: "warning",
    detail:
      "source rendering or capture alone cannot establish archival authority or verified-complete status",
  });

  return assessment({
    trustClass: input.trustClass,
    completenessState,
    authorityClass,
    sourceCompleteClaimAllowed: false,
    canonicalCandidatesValid: verification.valid,
    independentVerification:
      input.independentVerification,
    diagnostics,
  });
}

export interface RecoveryAdmission {
  readonly eligible: boolean;
  readonly sourceClass: SourceTrustClass;
  readonly completenessState: SourceCompletenessState;
  readonly evidenceIds: readonly string[];
  readonly rejectionReasons: readonly string[];
  readonly nextAuthority:
    | "T018_DETERMINISTIC_ACCEPTANCE"
    | "REJECT_OR_REMEDIATE";
}

export function recoveryAdmission(
  assessmentInput: SourceTrustAssessment,
): RecoveryAdmission {
  const rejectionReasons: string[] = [];

  if (
    assessmentInput.authorityClass !==
      "recovery-input"
  ) {
    rejectionReasons.push(
      "SOURCE_IS_NOT_RECOVERY_INPUT",
    );
  }
  if (!assessmentInput.canonicalCandidatesValid) {
    rejectionReasons.push(
      "CANONICAL_CANDIDATE_INVALID",
    );
  }
  if (
    !assessmentInput.independentVerificationPassed
  ) {
    rejectionReasons.push(
      "INDEPENDENT_VERIFICATION_REQUIRED",
    );
  }
  if (assessmentInput.evidenceIds.length === 0) {
    rejectionReasons.push(
      "VERIFICATION_EVIDENCE_REQUIRED",
    );
  }

  const eligible =
    rejectionReasons.length === 0 &&
    assessmentInput.eligibleForOrdinaryAcceptance;

  return Object.freeze({
    eligible,
    sourceClass: assessmentInput.trustClass,
    completenessState:
      assessmentInput.completenessState,
    evidenceIds: assessmentInput.evidenceIds,
    rejectionReasons: Object.freeze(rejectionReasons),
    nextAuthority: eligible
      ? "T018_DETERMINISTIC_ACCEPTANCE"
      : "REJECT_OR_REMEDIATE",
  });
}

export function assertRecoveryEligibleForOrdinaryAcceptance(
  assessmentInput: SourceTrustAssessment,
): RecoveryAdmission {
  const admission = recoveryAdmission(
    assessmentInput,
  );
  if (!admission.eligible) {
    throw new SourceTrustError(
      "RECOVERY_NOT_CANONICALLY_VALIDATED",
      "recovery input cannot enter the ordinary acceptance path until canonical validation and independent verification pass",
    );
  }
  return admission;
}

function jsonMetadata(
  value: Readonly<Record<string, unknown>>,
): string {
  try {
    return JSON.stringify(value);
  } catch {
    throw new SourceTrustError(
      "INVALID_INPUT",
      "source trust metadata must be JSON serializable",
    );
  }
}

export function persistSourceTrustAssessment(
  database: SqliteDatabasePort,
  input: PersistSourceTrustAssessmentInput,
): void {
  const ingestId = nonEmpty(
    input.ingestId,
    "ingestId",
  );
  const sourceType = nonEmpty(
    input.sourceType,
    "sourceType",
  );
  const createdAt = nonEmpty(
    input.createdAt,
    "createdAt",
  );
  const runId =
    input.runId == null
      ? null
      : nonEmpty(input.runId, "runId");
  const sourceRef =
    input.sourceRef == null
      ? null
      : nonEmpty(input.sourceRef, "sourceRef");
  const sourceSha256 = validateSha256(
    input.sourceSha256,
    "sourceSha256",
  );

  const metadata = Object.freeze({
    ...(input.metadata ?? {}),
    sourceTrustSchemaVersion:
      SOURCE_TRUST_SCHEMA_VERSION,
    authorityClass:
      input.assessment.authorityClass,
    sourceCompleteClaimAllowed:
      input.assessment.sourceCompleteClaimAllowed,
    canonicalCandidatesValid:
      input.assessment.canonicalCandidatesValid,
    independentVerificationPassed:
      input.assessment.independentVerificationPassed,
    evidenceIds: input.assessment.evidenceIds,
    verifiedCompleteClaimAllowed:
      input.assessment.verifiedCompleteClaimAllowed,
    eligibleForOrdinaryAcceptance:
      input.assessment.eligibleForOrdinaryAcceptance,
    requiresCanonicalAcceptancePath: true,
    diagnostics: input.assessment.diagnostics,
  });

  execute(
    database,
    `INSERT INTO ingest_sources(
       ingest_id,
       run_id,
       source_type,
       source_ref,
       trust_class,
       completeness_state,
       source_sha256,
       metadata_json,
       created_at
     ) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
    [
      ingestId,
      runId,
      sourceType,
      sourceRef,
      input.assessment.trustClass,
      input.assessment.completenessState,
      sourceSha256,
      jsonMetadata(metadata),
      createdAt,
    ],
  );
}

interface PersistedRow {
  readonly ingest_id: string;
  readonly run_id: string | null;
  readonly source_type: string;
  readonly source_ref: string | null;
  readonly trust_class: string;
  readonly completeness_state: string;
  readonly source_sha256: string | null;
  readonly metadata_json: string;
  readonly created_at: string;
}

export function readPersistedSourceTrustAssessment(
  database: SqliteDatabasePort,
  ingestId: string,
): PersistedSourceTrustAssessment {
  const id = nonEmpty(ingestId, "ingestId");
  const row = queryRows<PersistedRow>(
    database,
    `SELECT
       ingest_id,
       run_id,
       source_type,
       source_ref,
       trust_class,
       completeness_state,
       source_sha256,
       metadata_json,
       created_at
     FROM ingest_sources
     WHERE ingest_id = ?1`,
    [id],
  )[0];

  if (row === undefined) {
    throw new SourceTrustError(
      "ASSESSMENT_NOT_FOUND",
      "source trust assessment not found",
    );
  }
  if (
    !(
      SOURCE_TRUST_CLASSES as readonly string[]
    ).includes(row.trust_class) ||
    !["COMPLETE", "PARTIAL", "UNKNOWN"].includes(
      row.completeness_state,
    )
  ) {
    throw new SourceTrustError(
      "ASSESSMENT_CORRUPT",
      "persisted source trust classification is invalid",
    );
  }

  let metadata: unknown;
  try {
    metadata = JSON.parse(row.metadata_json);
  } catch {
    throw new SourceTrustError(
      "ASSESSMENT_CORRUPT",
      "persisted source trust metadata is invalid JSON",
    );
  }
  if (
    typeof metadata !== "object" ||
    metadata === null ||
    Array.isArray(metadata)
  ) {
    throw new SourceTrustError(
      "ASSESSMENT_CORRUPT",
      "persisted source trust metadata must be an object",
    );
  }

  return Object.freeze({
    ingestId: row.ingest_id,
    runId: row.run_id,
    sourceType: row.source_type,
    sourceRef: row.source_ref,
    trustClass: row.trust_class as SourceTrustClass,
    completenessState:
      row.completeness_state as SourceCompletenessState,
    sourceSha256: row.source_sha256,
    createdAt: row.created_at,
    metadata:
      metadata as Readonly<Record<string, unknown>>,
  });
}
