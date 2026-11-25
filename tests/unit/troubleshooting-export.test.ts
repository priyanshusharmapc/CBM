import { describe, expect, it } from "vitest";

import {
  buildRuntimeTroubleshootingExport,
  scrubTroubleshootingText,
} from "../../src/logging/troubleshooting-export.js";

describe("round 4 troubleshooting bundle export (SF-4)", () => {
  it("emits a content-free bundle without raw ids, user-agent suffixes, or keys", () => {
    const archiveUuid = "archive-0f9e8d7c-6b5a-4321-8fed-cba987654321";
    const conversationId = "6acb7c25-1111-2222-3333-444455556666";
    const pseudonymKey = "local-pseudonym-key-never-exported-0123456789";
    const result = buildRuntimeTroubleshootingExport({
      generatedAt: "2026-10-14T01:02:03.004Z",
      productVersion: "2.3.15-rebuild.0",
      rawUserAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/141.0.0.0 Safari/537.36 Private-UA-Suffix-777",
      userscriptManagerName: "Violentmonkey",
      userscriptManagerVersion: "2.31.0",
      capabilities: { fileSystemAccess: true, webLocks: true },
      diagnostics: [{ category: "runs", state: "PARTIAL", count: 1 }],
      aggregateCounts: { conversations: 27, openProblems: 1 },
      loggerPersistenceFailures: 0,
      correlations: [
        { scope: "account", rawId: archiveUuid },
        { scope: "conversation", rawId: conversationId },
      ],
      pseudonymKey,
    });
    expect(result.fileName).toBe("troubleshooting-bundle-2026-10-14T01-02-03-004Z.json");
    expect(result.text).not.toContain(archiveUuid);
    expect(result.text).not.toContain(conversationId);
    expect(result.text).not.toContain(pseudonymKey);
    expect(result.text).not.toContain("Private-UA-Suffix-777");
    const parsed = JSON.parse(result.text) as { privacy: { contentFreeByDefault: boolean }; reviewRequiredBeforeSharing: boolean };
    expect(parsed.privacy.contentFreeByDefault).toBe(true);
    expect(parsed.reviewRequiredBeforeSharing).toBe(true);
  });

  it("final scrub removes secret-shaped values", () => {
    const secrets = [
      "Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXNpZw",
      "sk-proj-ABCDEFGHIJKLMNOPQRSTUV",
      "https://files.example/x?X-Amz-Signature=deadbeefcafe&ok=1",
      "__Secure-next-auth.session-token=abc.def.ghi",
      "__Secure-next-auth.session-token=opaquesessionsecret",
      "__Host-csrf=hostcookiesecret",
      "owner@example.com",
      "access_token=zzzzzzzz",
    ];
    const scrubbed = scrubTroubleshootingText(secrets.join("\n"));
    for (const fragment of [
      "abcdefghijklmnopqrstuvwxyz0123",
      "eyJhbGciOiJIUzI1NiJ9",
      "sk-proj-ABCDEFGHIJKLMNOPQRSTUV",
      "deadbeefcafe",
      "abc.def.ghi",
      "opaquesessionsecret",
      "hostcookiesecret",
      "__Secure-",
      "__Host-",
      "owner@example.com",
      "zzzzzzzz",
    ]) {
      expect(scrubbed).not.toContain(fragment);
    }
    expect(scrubbed).toContain("ok=1");
  });

  it("removes secure-cookie names before generic token consumption", () => {
    const input =
      "__Secure-next-auth.session-token=opaquesessionsecret";
    const scrubbed = scrubTroubleshootingText(input);
    expect(scrubbed).not.toContain("__Secure-");
    expect(scrubbed).not.toContain("session-token");
    expect(scrubbed).not.toContain("opaquesessionsecret");
    const host = scrubTroubleshootingText(
      "__Host-csrf=hostcookiesecret",
    );
    expect(host).not.toContain("__Host-");
    expect(host).not.toContain("hostcookiesecret");
    const bundled = scrubTroubleshootingText(
      '{"note":"__Secure-next-auth.session-token=opaquesessionsecret","credentialsIncluded":false}',
    );
    expect(bundled).not.toContain("__Secure-");
    expect(bundled).not.toContain("opaquesessionsecret");
  });
});
