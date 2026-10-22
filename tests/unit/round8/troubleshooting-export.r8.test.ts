import { describe, expect, it } from "vitest";
import { buildRuntimeTroubleshootingExport, scrubTroubleshootingText, TROUBLESHOOTING_EXPORT_DIRECTORY } from "../../../src/logging/troubleshooting-export.js";

const base = {
  generatedAt: "2026-10-14T10:20:30.400Z", productVersion: "9.9.9-fake", rawUserAgent: "FakeAgent/1.0",
  userscriptManagerName: "FakeMonkey", userscriptManagerVersion: "0.0.1", capabilities: { fileSystemAccess: false },
  diagnostics: [], aggregateCounts: { conversations: 3 }, correlations: [], pseudonymKey: "fake-key-0000000000000000",
};
describe("R8 troubleshooting-export (verified output)", () => {
  it.each([
    ["Authorization: Bearer abcdefgh12345678", "Authorization: [REDACTED]"],
    ["jwt eyJabcdefghij.klmnopqrst.uvwxyzABCD end", "jwt [REDACTED] end"],
    ["key sk-ABCDEFGHIJKLMNOPQRST", "key [REDACTED]"],
    ["u?token=SECRET123&x=1", "u?[REDACTED]&x=1"],
    // generic token= pattern runs first; the secret value is still removed
    ["c __Secure-next-auth.session-token=abc; p", "c __Secure-next-auth.session-[REDACTED] p"],
    ["c __Secure-fake=abc; p", "c [REDACTED]; p"],
    ["mail fake.person@example.test now", "mail [REDACTED] now"],
    ["sk-short stays", "sk-short stays"],
    ["Bearer short", "Bearer short"],
  ])("scrubs %j exactly", (input, out) => { expect(scrubTroubleshootingText(input)).toBe(out); });

  it("derives health from persistence failures and names the file from the timestamp", () => {
    const ok = buildRuntimeTroubleshootingExport({ ...base, loggerPersistenceFailures: 0 });
    const bad = buildRuntimeTroubleshootingExport({ ...base, loggerPersistenceFailures: 3 });
    expect(ok.fileName).toBe("troubleshooting-bundle-2026-10-14T10-20-30-400Z.json");
    expect(TROUBLESHOOTING_EXPORT_DIRECTORY).toBe("_logs/troubleshooting");
    const a = JSON.parse(ok.text); const b = JSON.parse(bad.text);
    expect(JSON.stringify(a)).toContain('"HEALTHY"');
    expect(JSON.stringify(a)).not.toContain('"DEGRADED"');
    expect(JSON.stringify(b)).toContain('"DEGRADED"');
    const findLoss = (o: unknown): unknown => JSON.stringify(o).match(/"loss":\{[^}]*\}/)?.[0];
    expect(findLoss(b)).toBe('"loss":{"preInit":0,"truncated":0,"persistence":3,"index":0,"flush":0,"total":3}');
    expect(findLoss(a)).toBe('"loss":{"preInit":0,"truncated":0,"persistence":0,"index":0,"flush":0,"total":0}');
    expect(ok.text).toBe(buildRuntimeTroubleshootingExport({ ...base, loggerPersistenceFailures: 0 }).text);
  });
});

import { readFileSync } from "node:fs";
describe("R8 troubleshooting-export pinned bundle", () => {
  const input = { ...base, rawUserAgent: "FakeAgent/1.0 Bearer abcdefgh12345678", capabilities: { fileSystemAccess: false, workers: true }, loggerPersistenceFailures: 1 };
  it("produces exactly the pinned, content-free bundle (raw user agent is never echoed)", () => {
    const out = buildRuntimeTroubleshootingExport(input);
    expect(out.text).toBe(readFileSync(new URL("../../fixtures/round8/troubleshooting-golden.json", import.meta.url), "utf8"));
    const b = JSON.parse(out.text);
    expect(b.product).toEqual({ version: "9.9.9-fake", archiveContractVersion: "1.0.0", archiveSchemaVersion: "1.0.0", semanticSchemaVersion: "1.0.0" });
    expect(b.capabilities).toEqual({ fileSystemAccess: false, workers: true });
    expect(b.aggregateCounts).toEqual({ conversations: 3 });
    expect(b.logger.health).toBe("DEGRADED");
    expect(b.privacy.fullUserAgentIncluded).toBe(false);
    expect(b.reviewRequiredBeforeSharing).toBe(true);
    expect(out.text.includes("FakeAgent")).toBe(false);
    expect(out.text.includes("abcdefgh12345678")).toBe(false);
    expect(out.text.includes("fake-key-0000000000000000")).toBe(false);
  });
  it("scrubbing is applied to the serialized bundle", () => {
    expect(scrubTroubleshootingText('{"x":"token=abc"}')).toBe('{"x":"[REDACTED]"}');
    expect(scrubTroubleshootingText("a@b.co")).toBe("[REDACTED]");
  });
});
describe("R8 troubleshooting-export scrubs pass-through keys", () => {
  it("redacts a secret that reaches the bundle through a capability key", () => {
    const out = buildRuntimeTroubleshootingExport({ ...base, capabilities: { "sk-SECRETVALUE1ABCDEFGH": true }, loggerPersistenceFailures: 0 });
    expect(JSON.parse(out.text).capabilities).toEqual({ "[REDACTED]": true });
    expect(out.text.includes("SECRETVALUE1ABCDEFGH")).toBe(false);
  });
});
