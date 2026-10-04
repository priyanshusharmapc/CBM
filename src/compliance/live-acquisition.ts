export const LIVE_ACQUISITION_COMPLIANCE_SCHEMA_VERSION =
  1 as const;

export const LIVE_ACQUISITION_RELEASE_STATUS =
  "IMPLEMENTATION_BLOCKED" as const;

export const LIVE_ACQUISITION_SERVICE_SURFACES = Object.freeze([
  "chatgpt-web",
  "openai-api",
  "other-documented-surface",
] as const);

export type LiveAcquisitionServiceSurface =
  (typeof LIVE_ACQUISITION_SERVICE_SURFACES)[number];

export type QualificationAccountClass =
  | "synthetic-fixture"
  | "non-personal-test-environment"
  | "personal-chatgpt-account";

export interface ProtectiveMeasureBypassDeclaration {
  readonly authenticationBypass: false;
  readonly captchaBypass: false;
  readonly rateLimitBypass: false;
  readonly antiAbuseBypass: false;
  readonly protectiveMeasureBypass: false;
}

export interface LiveAcquisitionComplianceBasis {
  readonly agreementReference: string;
  readonly evidenceReference: string;
  readonly serviceSurface: LiveAcquisitionServiceSurface;
  readonly permittedMechanism: string;
  readonly explicitlyPermitsAutomatedAcquisition: true;
  readonly reviewedBy: string;
  readonly reviewedAt: string;
  readonly qualificationAccountClass:
    Exclude<QualificationAccountClass, "personal-chatgpt-account">;
  readonly bypass: ProtectiveMeasureBypassDeclaration;
}

export interface LiveAcquisitionGateInput {
  readonly implementationEnabled: boolean;
  readonly requestedSurface: LiveAcquisitionServiceSurface;
  readonly basis: LiveAcquisitionComplianceBasis | null;
}

export type LiveAcquisitionGateReason =
  | "IMPLEMENTATION_DISABLED"
  | "COMPLIANCE_BASIS_MISSING"
  | "SERVICE_SURFACE_MISMATCH"
  | "AGREEMENT_REFERENCE_MISSING"
  | "EVIDENCE_REFERENCE_MISSING"
  | "PERMITTED_MECHANISM_MISSING"
  | "REVIEWER_MISSING"
  | "REVIEW_TIMESTAMP_MISSING"
  | "AUTOMATED_ACQUISITION_NOT_EXPLICITLY_PERMITTED"
  | "PERSONAL_ACCOUNT_QUALIFICATION_FORBIDDEN"
  | "PROTECTIVE_MEASURE_BYPASS_FORBIDDEN";

export interface LiveAcquisitionGateDecision {
  readonly status:
    | "IMPLEMENTATION_BLOCKED"
    | "ELIGIBLE_FOR_FUTURE_IMPLEMENTATION";
  readonly requestedSurface: LiveAcquisitionServiceSurface;
  readonly reasons: readonly LiveAcquisitionGateReason[];
  readonly permissionMintingAvailable: false;
}

export interface CurrentLiveAcquisitionReleaseGate {
  readonly schemaVersion:
    typeof LIVE_ACQUISITION_COMPLIANCE_SCHEMA_VERSION;
  readonly releaseStatus:
    typeof LIVE_ACQUISITION_RELEASE_STATUS;
  readonly implementationEnabled: false;
  readonly complianceBasis: null;
  readonly permissionMintingAvailable: false;
  readonly personalChatGPTAccountQualificationAllowed: false;
  readonly officialExportManualSyntheticPathsRequireLiveAcquisition: false;
  readonly futureEnablementRequiresExplicitPermittedBasis: true;
  readonly basisMustBindChosenServiceSurface: true;
  readonly basisMustBeAuditable: true;
  readonly protectiveMeasureBypassAllowed: false;
}

export const CURRENT_LIVE_ACQUISITION_RELEASE_GATE:
  CurrentLiveAcquisitionReleaseGate = Object.freeze({
    schemaVersion: LIVE_ACQUISITION_COMPLIANCE_SCHEMA_VERSION,
    releaseStatus: LIVE_ACQUISITION_RELEASE_STATUS,
    implementationEnabled: false,
    complianceBasis: null,
    permissionMintingAvailable: false,
    personalChatGPTAccountQualificationAllowed: false,
    officialExportManualSyntheticPathsRequireLiveAcquisition: false,
    futureEnablementRequiresExplicitPermittedBasis: true,
    basisMustBindChosenServiceSurface: true,
    basisMustBeAuditable: true,
    protectiveMeasureBypassAllowed: false,
  });

export class LiveAcquisitionComplianceError extends Error {
  readonly code:
    | "INVALID_BASIS"
    | "PERSONAL_ACCOUNT_FORBIDDEN"
    | "PROTECTIVE_MEASURE_BYPASS_FORBIDDEN";

  constructor(
    code: LiveAcquisitionComplianceError["code"],
    message: string,
  ) {
    super(message);
    this.name = "LiveAcquisitionComplianceError";
    this.code = code;
  }
}

function nonEmpty(value: string, label: string): string {
  const normalized = value.trim();
  if (normalized.length === 0) {
    throw new LiveAcquisitionComplianceError(
      "INVALID_BASIS",
      label + " must be non-empty",
    );
  }
  return normalized;
}

function hasProtectiveMeasureBypass(
  bypass: ProtectiveMeasureBypassDeclaration,
): boolean {
  return (
    bypass.authenticationBypass !== false ||
    bypass.captchaBypass !== false ||
    bypass.rateLimitBypass !== false ||
    bypass.antiAbuseBypass !== false ||
    bypass.protectiveMeasureBypass !== false
  );
}

export function assertQualificationAccountClass(
  accountClass: QualificationAccountClass,
): asserts accountClass is Exclude<
  QualificationAccountClass,
  "personal-chatgpt-account"
> {
  if (accountClass === "personal-chatgpt-account") {
    throw new LiveAcquisitionComplianceError(
      "PERSONAL_ACCOUNT_FORBIDDEN",
      "personal ChatGPT accounts are excluded from development qualification",
    );
  }
}

export function validateLiveAcquisitionComplianceBasis(
  basis: LiveAcquisitionComplianceBasis,
): LiveAcquisitionComplianceBasis {
  nonEmpty(basis.agreementReference, "agreementReference");
  nonEmpty(basis.evidenceReference, "evidenceReference");
  nonEmpty(basis.permittedMechanism, "permittedMechanism");
  nonEmpty(basis.reviewedBy, "reviewedBy");
  nonEmpty(basis.reviewedAt, "reviewedAt");
  assertQualificationAccountClass(
    basis.qualificationAccountClass,
  );

  if (
    basis.explicitlyPermitsAutomatedAcquisition !== true
  ) {
    throw new LiveAcquisitionComplianceError(
      "INVALID_BASIS",
      "basis must explicitly permit the exact automated acquisition mechanism",
    );
  }

  if (hasProtectiveMeasureBypass(basis.bypass)) {
    throw new LiveAcquisitionComplianceError(
      "PROTECTIVE_MEASURE_BYPASS_FORBIDDEN",
      "authentication, CAPTCHA, rate-limit, anti-abuse, and protective-measure bypass are forbidden",
    );
  }

  return basis;
}

export function evaluateLiveAcquisitionGate(
  input: LiveAcquisitionGateInput,
): LiveAcquisitionGateDecision {
  const reasons: LiveAcquisitionGateReason[] = [];

  if (!input.implementationEnabled) {
    reasons.push("IMPLEMENTATION_DISABLED");
  }

  if (input.basis === null) {
    reasons.push("COMPLIANCE_BASIS_MISSING");
  } else {
    const basis = input.basis;

    if (
      basis.serviceSurface !== input.requestedSurface
    ) {
      reasons.push("SERVICE_SURFACE_MISMATCH");
    }
    if (basis.agreementReference.trim().length === 0) {
      reasons.push("AGREEMENT_REFERENCE_MISSING");
    }
    if (basis.evidenceReference.trim().length === 0) {
      reasons.push("EVIDENCE_REFERENCE_MISSING");
    }
    if (basis.permittedMechanism.trim().length === 0) {
      reasons.push("PERMITTED_MECHANISM_MISSING");
    }
    if (basis.reviewedBy.trim().length === 0) {
      reasons.push("REVIEWER_MISSING");
    }
    if (basis.reviewedAt.trim().length === 0) {
      reasons.push("REVIEW_TIMESTAMP_MISSING");
    }
    if (
      basis.explicitlyPermitsAutomatedAcquisition !== true
    ) {
      reasons.push(
        "AUTOMATED_ACQUISITION_NOT_EXPLICITLY_PERMITTED",
      );
    }
    if (
      basis.qualificationAccountClass ===
      ("personal-chatgpt-account" as QualificationAccountClass)
    ) {
      reasons.push(
        "PERSONAL_ACCOUNT_QUALIFICATION_FORBIDDEN",
      );
    }
    if (hasProtectiveMeasureBypass(basis.bypass)) {
      reasons.push(
        "PROTECTIVE_MEASURE_BYPASS_FORBIDDEN",
      );
    }
  }

  return Object.freeze({
    status:
      reasons.length === 0
        ? ("ELIGIBLE_FOR_FUTURE_IMPLEMENTATION" as const)
        : ("IMPLEMENTATION_BLOCKED" as const),
    requestedSurface: input.requestedSurface,
    reasons: Object.freeze(reasons),
    permissionMintingAvailable: false as const,
  });
}

export function currentReleaseLiveAcquisitionDecision(
  requestedSurface: LiveAcquisitionServiceSurface,
): LiveAcquisitionGateDecision {
  return evaluateLiveAcquisitionGate({
    implementationEnabled:
      CURRENT_LIVE_ACQUISITION_RELEASE_GATE
        .implementationEnabled,
    requestedSurface,
    basis:
      CURRENT_LIVE_ACQUISITION_RELEASE_GATE
        .complianceBasis,
  });
}
