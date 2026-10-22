import { readFileSync } from "node:fs";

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
  ARCHIVE_CONTRACT,
  ARCHIVE_CONTRACT_JSON_SCHEMA,
  ARCHIVE_SCHEMA_CATALOG,
} from "../../src/interop/archive-system/machine-contracts.js";
import {
  HUMAN_DOCUMENTS,
} from "../../src/interop/archive-system/human-documents.js";
import {
  SETTING_DEFINITIONS,
} from "../../src/settings/settings-schema.js";
import {
  assertRemoteRequestPermission,
  createLiveChatGptRemoteRequestPermission,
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
      implementationEnabled: true,
      complianceBasis: null,
      permissionMintingAvailable: true,
      personalChatGPTAccountQualificationAllowed: true,
      ownerAuthorizationRequiredForPersonalQualification: true,
      officialExportManualSyntheticPathsRequireLiveAcquisition: false,
      userRunRequired: true,
      protectiveMeasureBypassAllowed: false,
    });
    expect(currentReleaseLiveAcquisitionDecision("chatgpt-web")).toEqual({
      status: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      requestedSurface: "chatgpt-web",
      reasons: [
        "AGREEMENT_REFERENCE_MISSING",
        "EVIDENCE_REFERENCE_MISSING",
      ],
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

  it("keeps generated machine, human, README, and settings contracts aligned with shipped runtime truth", () => {
    const implementationEnabled =
      CURRENT_LIVE_ACQUISITION_RELEASE_GATE
        .implementationEnabled;

    expect(
      ARCHIVE_CONTRACT.requestScheduler
        .liveAcquisitionEnabled,
    ).toBe(implementationEnabled);
    expect(
      ARCHIVE_CONTRACT.requestTiming
        .liveAcquisitionEnabled,
    ).toBe(implementationEnabled);
    expect(
      ARCHIVE_SCHEMA_CATALOG
        .requestScheduler
        .liveAcquisitionEnabled,
    ).toBe(implementationEnabled);
    expect(
      ARCHIVE_SCHEMA_CATALOG
        .liveAcquisition.enabled,
    ).toBe(implementationEnabled);
    expect(
      ARCHIVE_CONTRACT_JSON_SCHEMA
        .properties.requestScheduler
        .properties.liveAcquisitionEnabled
        .const,
    ).toBe(implementationEnabled);
    expect(
      ARCHIVE_CONTRACT_JSON_SCHEMA
        .properties.requestTiming
        .properties.liveAcquisitionEnabled
        .const,
    ).toBe(implementationEnabled);

    expect(
      ARCHIVE_CONTRACT.settings
        .settingDefinitions,
    ).toEqual(SETTING_DEFINITIONS);
    expect(
      ARCHIVE_SCHEMA_CATALOG.settings
        .settingDefinitions,
    ).toEqual(SETTING_DEFINITIONS);
    expect(
      ARCHIVE_CONTRACT_JSON_SCHEMA
        .properties.settings.properties
        .settingDefinitions.const,
    ).toEqual(SETTING_DEFINITIONS);
    expect(
      SETTING_DEFINITIONS.every(
        (definition) =>
          definition.runtimeConsumer
            .trim().length > 0,
      ),
    ).toBe(true);

    const humanDocuments =
      Object.values(HUMAN_DOCUMENTS)
        .join("\n");
    const readme = readFileSync(
      new URL(
        "../../src/README.md",
        import.meta.url,
      ),
      "utf8",
    );
    for (const text of [
      humanDocuments,
      readme,
    ]) {
      expect(text).not.toContain(
        "live adapter is not yet present",
      );
      expect(text).not.toContain(
        "permission minting remains false",
      );
      expect(text).not.toContain(
        "Live acquisition stays disabled",
      );
      expect(text).not.toContain(
        "IMPLEMENTATION_BLOCKED",
      );
      expect(text).toContain(
        CURRENT_LIVE_ACQUISITION_RELEASE_GATE
          .releaseStatus,
      );
    }
  });

  it("keeps default CI synthetic while allowing only branded foreground live permission", () => {
    const synthetic = createSyntheticRemoteRequestPermission("t026-synthetic-fixture");
    expect(() => assertRemoteRequestPermission(synthetic)).not.toThrow();
    const live = createLiveChatGptRemoteRequestPermission({
      runId: "run-t026-live",
      origin: "foreground-user",
    });
    expect(() => assertRemoteRequestPermission(live)).not.toThrow();
    expect(() => assertRemoteRequestPermission({
      kind: "live-chatgpt-web",
      runId: "forged",
      liveProviderAcquisition: true,
      serviceSurface: "signed-in-chatgpt-web",
      explicitForegroundUserAction: true,
    })).toThrowError();
  });
});
