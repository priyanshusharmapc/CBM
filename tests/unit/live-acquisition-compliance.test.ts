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
    agreementReference: "agreement-ref-for-test-only",
    evidenceReference: "evidence-ref-for-test-only",
    serviceSurface: "other-documented-surface",
    permittedMechanism: "documented test mechanism",
    explicitlyPermitsAutomatedAcquisition: true,
    reviewedBy: "compliance-reviewer",
    reviewedAt: "2026-10-04T00:00:00.000Z",
    qualificationAccountClass:
      "non-personal-test-environment",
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

describe("T026 live-acquisition compliance boundary", () => {
  it("keeps every current live service surface implementation-blocked", () => {
    expect(CURRENT_LIVE_ACQUISITION_RELEASE_GATE).toEqual({
      schemaVersion: 1,
      releaseStatus: "IMPLEMENTATION_BLOCKED",
      implementationEnabled: false,
      complianceBasis: null,
      permissionMintingAvailable: false,
      personalChatGPTAccountQualificationAllowed: false,
      officialExportManualSyntheticPathsRequireLiveAcquisition:
        false,
      futureEnablementRequiresExplicitPermittedBasis: true,
      basisMustBindChosenServiceSurface: true,
      basisMustBeAuditable: true,
      protectiveMeasureBypassAllowed: false,
    });

    for (const surface of [
      "chatgpt-web",
      "openai-api",
      "other-documented-surface",
    ] as const) {
      expect(
        currentReleaseLiveAcquisitionDecision(surface),
      ).toEqual({
        status: "IMPLEMENTATION_BLOCKED",
        requestedSurface: surface,
        reasons: [
          "IMPLEMENTATION_DISABLED",
          "COMPLIANCE_BASIS_MISSING",
        ],
        permissionMintingAvailable: false,
      });
    }
  });

  it("requires both explicit implementation enablement and a surface-bound auditable basis even for a hypothetical future release", () => {
    const basis = permittedBasis();

    expect(
      evaluateLiveAcquisitionGate({
        implementationEnabled: false,
        requestedSurface: "other-documented-surface",
        basis,
      }),
    ).toMatchObject({
      status: "IMPLEMENTATION_BLOCKED",
      reasons: ["IMPLEMENTATION_DISABLED"],
      permissionMintingAvailable: false,
    });

    expect(
      evaluateLiveAcquisitionGate({
        implementationEnabled: true,
        requestedSurface: "chatgpt-web",
        basis,
      }),
    ).toMatchObject({
      status: "IMPLEMENTATION_BLOCKED",
      reasons: ["SERVICE_SURFACE_MISMATCH"],
      permissionMintingAvailable: false,
    });

    expect(
      evaluateLiveAcquisitionGate({
        implementationEnabled: true,
        requestedSurface: "other-documented-surface",
        basis,
      }),
    ).toEqual({
      status: "ELIGIBLE_FOR_FUTURE_IMPLEMENTATION",
      requestedSurface: "other-documented-surface",
      reasons: [],
      permissionMintingAvailable: false,
    });
  });

  it("forbids personal ChatGPT accounts from development qualification", () => {
    expect(() =>
      assertQualificationAccountClass(
        "personal-chatgpt-account",
      ),
    ).toThrowError(LiveAcquisitionComplianceError);

    try {
      assertQualificationAccountClass(
        "personal-chatgpt-account",
      );
    } catch (error) {
      expect(error).toMatchObject({
        code: "PERSONAL_ACCOUNT_FORBIDDEN",
      });
    }

    const invalid = permittedBasis({
      qualificationAccountClass:
        "personal-chatgpt-account" as never,
    });
    expect(
      evaluateLiveAcquisitionGate({
        implementationEnabled: true,
        requestedSurface: "other-documented-surface",
        basis: invalid,
      }).reasons,
    ).toContain(
      "PERSONAL_ACCOUNT_QUALIFICATION_FORBIDDEN",
    );
  });

  it("rejects any authentication, CAPTCHA, rate-limit, anti-abuse, or protective-measure bypass declaration", () => {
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

      expect(() =>
        validateLiveAcquisitionComplianceBasis(invalid),
      ).toThrowError(LiveAcquisitionComplianceError);

      expect(
        evaluateLiveAcquisitionGate({
          implementationEnabled: true,
          requestedSurface: "other-documented-surface",
          basis: invalid,
        }).reasons,
      ).toContain(
        "PROTECTIVE_MEASURE_BYPASS_FORBIDDEN",
      );
    }
  });

  it("does not expose a live scheduler permission while keeping synthetic qualification usable", () => {
    const synthetic =
      createSyntheticRemoteRequestPermission(
        "t026-synthetic-fixture",
      );
    expect(() =>
      assertRemoteRequestPermission(synthetic),
    ).not.toThrow();

    expect(() =>
      assertRemoteRequestPermission({
        kind: "live-provider",
        liveProviderAcquisition: true,
        serviceSurface: "chatgpt-web",
      }),
    ).toThrowError();
  });

  it("validates a future basis only as evidence and never turns it into current permission authority", () => {
    const basis = validateLiveAcquisitionComplianceBasis(
      permittedBasis(),
    );
    expect(basis.serviceSurface).toBe(
      "other-documented-surface",
    );

    const decision = evaluateLiveAcquisitionGate({
      implementationEnabled: true,
      requestedSurface: basis.serviceSurface,
      basis,
    });
    expect(decision.status).toBe(
      "ELIGIBLE_FOR_FUTURE_IMPLEMENTATION",
    );
    expect(decision.permissionMintingAvailable).toBe(false);

    // The current scheduler permission surface remains synthetic-only.
    expect(() =>
      assertRemoteRequestPermission({
        ...decision,
        kind: "live-provider",
        liveProviderAcquisition: true,
      }),
    ).toThrowError();
  });
});
