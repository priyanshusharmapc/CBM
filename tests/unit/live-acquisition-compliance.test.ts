import { describe, expect, it } from "vitest";

import {
  CURRENT_LIVE_ACQUISITION_RELEASE_GATE,
  LiveAcquisitionComplianceError,
  assertQualificationAccountClass,
  currentReleaseLiveAcquisitionDecision,
  evaluateLiveAcquisitionGate,
  validateLiveAcquisitionComplianceBasis,
  type LiveAcquisitionComplianceBasis,
} from "../../src/compliance/live-acquisition.js";
import {
  assertRemoteRequestPermission,
  createSyntheticRemoteRequestPermission,
} from "../../src/scheduler/request-scheduler.js";

function permittedBasis(
  overrides: Partial<LiveAcquisitionComplianceBasis> = {},
): LiveAcquisitionComplianceBasis {
  return {
    agreementReference: "owner-directive-or-reviewed-basis",
    evidenceReference: "evidence-ref-for-test-only",
    serviceSurface: "chatgpt-web",
    permittedMechanism: "signed-in user-initiated read-only backup",
    explicitlyPermitsAutomatedAcquisition: true,
    reviewedBy: "owner-or-reviewer",
    reviewedAt: "2026-10-05T00:00:00.000Z",
    qualificationAccountClass: "non-personal-test-environment",
    ownerAuthorizedPersonalQualification: false,
    bypass: {
      authenticationBypass: false,
      captchaBypass: false,
      rateLimitBypass: false,
      antiAbuseBypass: false,
      protectiveMeasureBypass: false,
    },
    ...overrides,
  };
}

describe("T026 owner-corrected live-acquisition boundary", () => {
  it("records restoration in progress instead of a permanent live-client ban", () => {
    expect(CURRENT_LIVE_ACQUISITION_RELEASE_GATE).toEqual({
      schemaVersion: 2,
      releaseStatus: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      implementationEnabled: false,
      complianceBasis: null,
      permissionMintingAvailable: false,
      personalChatGPTAccountQualificationAllowed: true,
      ownerAuthorizationRequiredForPersonalQualification: true,
      officialExportManualSyntheticPathsRequireLiveAcquisition: false,
      userRunRequired: true,
      protectiveMeasureBypassAllowed: false,
    });
    expect(currentReleaseLiveAcquisitionDecision("chatgpt-web")).toEqual({
      status: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      requestedSurface: "chatgpt-web",
      reasons: ["IMPLEMENTATION_NOT_YET_PRESENT"],
      permissionMintingAvailable: false,
    });
  });

  it("allows an implemented client instead of requiring the feature to stay blocked", () => {
    expect(evaluateLiveAcquisitionGate({
      implementationEnabled: true,
      requestedSurface: "chatgpt-web",
      basis: permittedBasis(),
    })).toEqual({
      status: "LIVE_CLIENT_AVAILABLE",
      requestedSurface: "chatgpt-web",
      reasons: [],
      permissionMintingAvailable: true,
    });
  });

  it("allows owner-authorized personal-session qualification and rejects silent personal qualification", () => {
    expect(() => assertQualificationAccountClass("personal-chatgpt-account", true)).not.toThrow();
    expect(() => assertQualificationAccountClass("personal-chatgpt-account", false)).toThrowError(LiveAcquisitionComplianceError);
    expect(() => validateLiveAcquisitionComplianceBasis(permittedBasis({
      qualificationAccountClass: "personal-chatgpt-account",
      ownerAuthorizedPersonalQualification: true,
    }))).not.toThrow();
  });

  it("still rejects authentication, CAPTCHA, rate-limit, anti-abuse, or protective-measure bypass", () => {
    const fields = [
      "authenticationBypass",
      "captchaBypass",
      "rateLimitBypass",
      "antiAbuseBypass",
      "protectiveMeasureBypass",
    ] as const;
    for (const field of fields) {
      const invalid = permittedBasis({
        bypass: {
          ...permittedBasis().bypass,
          [field]: true,
        } as never,
      });
      expect(() => validateLiveAcquisitionComplianceBasis(invalid)).toThrowError(LiveAcquisitionComplianceError);
    }
  });

  it("keeps default CI scheduler qualification synthetic-only until the live adapter PR lands", () => {
    const synthetic = createSyntheticRemoteRequestPermission("t026-synthetic-fixture");
    expect(() => assertRemoteRequestPermission(synthetic)).not.toThrow();
    expect(() => assertRemoteRequestPermission({
      kind: "live-provider",
      liveProviderAcquisition: true,
      serviceSurface: "chatgpt-web",
    })).toThrowError();
  });
});
