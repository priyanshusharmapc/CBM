import { describe, expect, it } from "vitest";

import {
  buildCompatibilityTroubleshootingBundle,
  serializeTroubleshootingBundle,
} from "../../src/logging/troubleshooting-bundle.js";

describe("T029 sanitized Compatibility/Troubleshooting Bundle", () => {
  it("produces a content-free bundle with pseudonymous correlation and coarse environment data", () => {
    const bundle = buildCompatibilityTroubleshootingBundle({
      generatedAt: "2026-10-04T09:00:00.000Z",
      productVersion: "0.0.0",
      archiveContractVersion: "1.0.0",
      archiveSchemaVersion: "1.0.0",
      semanticSchemaVersion: "1.0.0",
      rawUserAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/154.0.0.0 Safari/537.36 Secret-UA-Suffix-999",
      userscriptManager: {
        name: "Tampermonkey",
        version: "5.3.3-beta",
      },
      capabilities: {
        fileSystemAccess: true,
        dedicatedWorker: true,
        sqliteWasm: true,
      },
      endpointObservations: [
        {
          method: "GET",
          url:
            "https://chatgpt.com/backend-api/conversation/123e4567-e89b-12d3-a456-426614174000?X-Amz-Credential=credential-secret&X-Amz-Signature=signature-secret&limit=20",
          statusClass: "5xx",
          errorClass: "HTTP_500",
        },
        {
          method: "POST",
          url:
            "https://workspace-secret.example.com/api/projects/private-project-12345678901234567890?token=endpoint-secret",
          statusClass: "4xx",
          errorClass: "HTTP_403",
        },
      ],
      diagnostics: [
        {
          category: "pagination",
          state: "INCOMPLETE",
          count: 2,
        },
        {
          category: "verification",
          state: "FAILED",
          count: 1,
        },
      ],
      diagnosticPayloads: [
        {
          conversationBody:
            "This private conversation body must never leave the machine.",
          title: "Highly Private Conversation Title",
          filename: "private-attachment.pdf",
          conversationId: "conversation-raw-id-123",
          projectId: "project-raw-id-987",
          profileEmail: "private.user@example.com",
          fullPath:
            "C:\\Users\\private.user\\Archive\\private-attachment.pdf",
          authorization:
            "Bearer diagnostic-secret-token-123456789",
          rawResponseBody:
            "private provider response body",
          downloadUrl:
            "https://example.com/file?X-Amz-Signature=diagnostic-signature&view=metadata",
          note:
            "Contact hidden@example.com and inspect C:\\Users\\hidden\\private.log or /home/hidden/private.log",
          safeStatus: "FAILED",
          safeCount: 3,
        },
      ],
      aggregateCounts: {
        conversationsChecked: 12,
        failures: 2,
        verified: 10,
      },
      logger: {
        health: "DEGRADED",
        loss: {
          preInit: 1,
          truncated: 0,
          persistence: 1,
          index: 0,
          flush: 0,
          total: 2,
        },
      },
      correlations: [
        {
          scope: "account",
          rawId: "account-secret-id-1",
        },
        {
          scope: "workspace",
          rawId: "workspace-secret-id-2",
        },
        {
          scope: "conversation",
          rawId: "conversation-raw-id-123",
        },
        {
          scope: "project",
          rawId: "project-raw-id-987",
        },
      ],
      pseudonymKey:
        "0123456789abcdef0123456789abcdef",
    });

    const serialized = serializeTroubleshootingBundle(bundle);

    expect(bundle.environment).toEqual({
      browserFamily: "Chrome",
      browserMajorVersion: 154,
      platformFamily: "Windows",
      userscriptManager: "Tampermonkey",
      userscriptManagerMajorVersion: 5,
    });

    expect(bundle.endpointShapes[0]).toMatchObject({
      method: "GET",
      host: "chatgpt.com",
      pathShape:
        "/backend-api/conversation/:segment",
      statusClass: "5xx",
      errorClass: "HTTP_500",
    });
    expect(bundle.endpointShapes[0]?.queryParameterNames).toEqual([
      "limit",
      "X-Amz-Credential",
      "X-Amz-Signature",
    ]);
    expect(bundle.endpointShapes[1]?.host).toMatch(
      /^host-[0-9a-f]{20}$/,
    );

    expect(serialized).not.toContain(
      "Secret-UA-Suffix-999",
    );
    expect(serialized).not.toContain(
      "credential-secret",
    );
    expect(serialized).not.toContain(
      "signature-secret",
    );
    expect(serialized).not.toContain(
      "endpoint-secret",
    );
    expect(serialized).not.toContain(
      "This private conversation body",
    );
    expect(serialized).not.toContain(
      "Highly Private Conversation Title",
    );
    expect(serialized).not.toContain(
      "private-attachment.pdf",
    );
    expect(serialized).not.toContain(
      "conversation-raw-id-123",
    );
    expect(serialized).not.toContain(
      "project-raw-id-987",
    );
    expect(serialized).not.toContain(
      "private.user@example.com",
    );
    expect(serialized).not.toContain(
      "C:\\Users\\private.user",
    );
    expect(serialized).not.toContain(
      "diagnostic-secret-token",
    );
    expect(serialized).not.toContain(
      "private provider response body",
    );
    expect(serialized).not.toContain(
      "diagnostic-signature",
    );
    expect(serialized).not.toContain(
      "hidden@example.com",
    );
    expect(serialized).not.toContain(
      "C:\\Users\\hidden",
    );
    expect(serialized).not.toContain(
      "/home/hidden/private.log",
    );
    expect(serialized).toContain("view=metadata");
    expect(serialized).toContain("content-summary");
    expect(serialized).toContain('"safeStatus": "FAILED"');
    expect(serialized).toContain('"safeCount": 3');

    expect(bundle.correlations).toHaveLength(4);
    for (const correlation of bundle.correlations) {
      expect(correlation.pseudonym).toMatch(
        /^[A-Za-z0-9_-]+-[0-9a-f]{20}$/,
      );
    }

    expect(bundle.privacy).toEqual({
      contentFreeByDefault: true,
      rawIdentifiersIncluded: false,
      conversationBodiesIncluded: false,
      titlesIncluded: false,
      filenamesIncluded: false,
      profileEmailIncluded: false,
      credentialsIncluded: false,
      rawPrivateResponseBodiesIncluded: false,
      fullPathsIncluded: false,
      fullUserAgentIncluded: false,
      pseudonymousCorrelation: true,
    });
    expect(bundle.reviewRequiredBeforeSharing).toBe(true);
  });

  it("never emits the pseudonymization key and keeps repeated raw IDs correlated only through pseudonyms", () => {
    const key =
      "fedcba9876543210fedcba9876543210";
    const bundle = buildCompatibilityTroubleshootingBundle({
      generatedAt: "2026-10-04T09:01:00.000Z",
      productVersion: "0.0.0",
      archiveContractVersion: "1.0.0",
      archiveSchemaVersion: "1.0.0",
      semanticSchemaVersion: "1.0.0",
      rawUserAgent:
        "Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0",
      userscriptManager: {
        name: "Violentmonkey",
        version: "2.31.0",
      },
      capabilities: {},
      endpointObservations: [],
      diagnostics: [],
      aggregateCounts: {},
      logger: {
        health: "HEALTHY",
        loss: {
          preInit: 0,
          truncated: 0,
          persistence: 0,
          index: 0,
          flush: 0,
          total: 0,
        },
      },
      correlations: [
        {
          scope: "conversation",
          rawId: "same-conversation-id",
        },
        {
          scope: "conversation",
          rawId: "same-conversation-id",
        },
      ],
      pseudonymKey: key,
    });

    expect(bundle.correlations[0]?.pseudonym).toBe(
      bundle.correlations[1]?.pseudonym,
    );
    const serialized = serializeTroubleshootingBundle(bundle);
    expect(serialized).not.toContain(key);
    expect(serialized).not.toContain(
      "same-conversation-id",
    );
  });

  it("rejects diagnostics that try to smuggle arbitrary human prose into class fields", () => {
    expect(() =>
      buildCompatibilityTroubleshootingBundle({
        generatedAt: "2026-10-04T09:02:00.000Z",
        productVersion: "0.0.0",
        archiveContractVersion: "1.0.0",
        archiveSchemaVersion: "1.0.0",
        semanticSchemaVersion: "1.0.0",
        rawUserAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1.15",
        userscriptManager: {
          name: "Other",
          version: "1",
        },
        capabilities: {},
        endpointObservations: [],
        diagnostics: [
          {
            category: "verification",
            state:
              "The entire private conversation text should not be accepted here",
            count: 1,
          },
        ],
        aggregateCounts: {},
        logger: {
          health: "HEALTHY",
          loss: {
            preInit: 0,
            truncated: 0,
            persistence: 0,
            index: 0,
            flush: 0,
            total: 0,
          },
        },
        correlations: [],
        pseudonymKey:
          "0123456789abcdef0123456789abcdef",
      }),
    ).toThrow();
  });
});
