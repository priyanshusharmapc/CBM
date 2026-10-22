export const LIVE_ACQUISITION_COMPLIANCE_SCHEMA_VERSION =
  2 as const;

export const LIVE_ACQUISITION_RELEASE_STATUS =
  "LIVE_BACKUP_RESTORATION_IN_PROGRESS" as const;

export const OWNER_DIRECTIVE_REFERENCE =
  "Drive:1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w" as const;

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
  readonly qualificationAccountClass: QualificationAccountClass;
  readonly ownerAuthorizedPersonalQualification?: boolean;
  readonly bypass: ProtectiveMeasureBypassDeclaration;
}

export interface LiveAcquisitionGateInput {
  readonly implementationEnabled: boolean;
  readonly requestedSurface: LiveAcquisitionServiceSurface;
  readonly basis: LiveAcquisitionComplianceBasis | null;
}

export type LiveAcquisitionGateReason =
  | "IMPLEMENTATION_NOT_YET_PRESENT"
  | "SERVICE_SURFACE_MISMATCH"
  | "AGREEMENT_REFERENCE_MISSING"
  | "EVIDENCE_REFERENCE_MISSING"
  | "PERMITTED_MECHANISM_MISSING"
  | "REVIEWER_MISSING"
  | "REVIEW_TIMESTAMP_MISSING"
  | "AUTOMATED_ACQUISITION_NOT_EXPLICITLY_PERMITTED"
  | "OWNER_AUTHORIZATION_REQUIRED_FOR_PERSONAL_QUALIFICATION"
  | "PROTECTIVE_MEASURE_BYPASS_FORBIDDEN";

export interface LiveAcquisitionGateDecision {
  readonly status:
    | "LIVE_BACKUP_RESTORATION_IN_PROGRESS"
    | "LIVE_CLIENT_AVAILABLE";
  readonly requestedSurface: LiveAcquisitionServiceSurface;
  readonly reasons: readonly LiveAcquisitionGateReason[];
  readonly permissionMintingAvailable: boolean;
}

export interface CurrentLiveAcquisitionReleaseGate {
  readonly schemaVersion: typeof LIVE_ACQUISITION_COMPLIANCE_SCHEMA_VERSION;
  readonly releaseStatus: typeof LIVE_ACQUISITION_RELEASE_STATUS;
  readonly implementationEnabled: true;
  readonly complianceBasis: null;
  readonly permissionMintingAvailable: true;
  readonly personalChatGPTAccountQualificationAllowed: true;
  readonly ownerAuthorizationRequiredForPersonalQualification: true;
  readonly officialExportManualSyntheticPathsRequireLiveAcquisition: false;
  readonly userRunRequired: true;
  readonly protectiveMeasureBypassAllowed: false;
}

export const CURRENT_LIVE_ACQUISITION_RELEASE_GATE:
  CurrentLiveAcquisitionReleaseGate = Object.freeze({
    schemaVersion: LIVE_ACQUISITION_COMPLIANCE_SCHEMA_VERSION,
    releaseStatus: LIVE_ACQUISITION_RELEASE_STATUS,
    implementationEnabled: true,
    complianceBasis: null,
    permissionMintingAvailable: true,
    personalChatGPTAccountQualificationAllowed: true,
    ownerAuthorizationRequiredForPersonalQualification: true,
    officialExportManualSyntheticPathsRequireLiveAcquisition: false,
    userRunRequired: true,
    protectiveMeasureBypassAllowed: false,
  });

export class LiveAcquisitionComplianceError extends Error {
  readonly code:
    | "INVALID_BASIS"
    | "OWNER_AUTHORIZATION_REQUIRED"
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
  ownerAuthorizedPersonalQualification = false,
): void {
  if (
    accountClass === "personal-chatgpt-account" &&
    ownerAuthorizedPersonalQualification !== true
  ) {
    throw new LiveAcquisitionComplianceError(
      "OWNER_AUTHORIZATION_REQUIRED",
      "personal ChatGPT qualification requires explicit owner authorization",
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
    basis.ownerAuthorizedPersonalQualification === true,
  );
  if (basis.explicitlyPermitsAutomatedAcquisition !== true) {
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
    reasons.push("IMPLEMENTATION_NOT_YET_PRESENT");
  }
  if (input.basis === null) {
    if (input.implementationEnabled) {
      reasons.push(
        "AGREEMENT_REFERENCE_MISSING",
        "EVIDENCE_REFERENCE_MISSING",
      );
    }
  } else {
    const basis = input.basis;
    if (basis.serviceSurface !== input.requestedSurface) reasons.push("SERVICE_SURFACE_MISMATCH");
    if (basis.agreementReference.trim().length === 0) reasons.push("AGREEMENT_REFERENCE_MISSING");
    if (basis.evidenceReference.trim().length === 0) reasons.push("EVIDENCE_REFERENCE_MISSING");
    if (basis.permittedMechanism.trim().length === 0) reasons.push("PERMITTED_MECHANISM_MISSING");
    if (basis.reviewedBy.trim().length === 0) reasons.push("REVIEWER_MISSING");
    if (basis.reviewedAt.trim().length === 0) reasons.push("REVIEW_TIMESTAMP_MISSING");
    if (basis.explicitlyPermitsAutomatedAcquisition !== true) reasons.push("AUTOMATED_ACQUISITION_NOT_EXPLICITLY_PERMITTED");
    if (
      basis.qualificationAccountClass === "personal-chatgpt-account" &&
      basis.ownerAuthorizedPersonalQualification !== true
    ) {
      reasons.push("OWNER_AUTHORIZATION_REQUIRED_FOR_PERSONAL_QUALIFICATION");
    }
    if (hasProtectiveMeasureBypass(basis.bypass)) reasons.push("PROTECTIVE_MEASURE_BYPASS_FORBIDDEN");
  }
  const available = input.implementationEnabled && reasons.length === 0;
  return Object.freeze({
    status: available
      ? ("LIVE_CLIENT_AVAILABLE" as const)
      : ("LIVE_BACKUP_RESTORATION_IN_PROGRESS" as const),
    requestedSurface: input.requestedSurface,
    reasons: Object.freeze(reasons),
    permissionMintingAvailable: available,
  });
}

export function currentReleaseLiveAcquisitionDecision(
  requestedSurface: LiveAcquisitionServiceSurface,
): LiveAcquisitionGateDecision {
  return evaluateLiveAcquisitionGate({
    implementationEnabled: CURRENT_LIVE_ACQUISITION_RELEASE_GATE.implementationEnabled,
    requestedSurface,
    basis: CURRENT_LIVE_ACQUISITION_RELEASE_GATE.complianceBasis,
  });
}
