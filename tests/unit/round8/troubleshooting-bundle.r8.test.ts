import { describe, expect, it } from "vitest";
import { buildCompatibilityTroubleshootingBundle, serializeTroubleshootingBundle, TroubleshootingBundleError } from "../../../src/logging/troubleshooting-bundle.js";

type Input = Parameters<typeof buildCompatibilityTroubleshootingBundle>[0];
const base = (over: Partial<Input> = {}): Input => ({
  generatedAt: "2026-10-14T05:00:00.000Z", productVersion: "0.8.0", archiveContractVersion: "1.0.0", archiveSchemaVersion: "1", semanticSchemaVersion: "1",
  rawUserAgent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/131.0", userscriptManager: { name: "Violentmonkey", version: "2.20.0" },
  capabilities: { zeta: false, alpha: true }, endpointObservations: [], diagnostics: [], aggregateCounts: { b: 2, a: 1 },
  logger: { health: "HEALTHY", loss: { preInit: 0, truncated: 0, persistence: 0, index: 0, flush: 0, total: 0 } },
  correlations: [], pseudonymKey: "fake-key-0123456789abcdef0123456789", ...over,
});
const code = (f: () => unknown) => { try { f(); return "none"; } catch (e) { return e instanceof TroubleshootingBundleError ? `${e.code}:${e.message}` : String(e); } };

describe("r8 troubleshooting bundle", () => {
  it.each([
    ["Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/130.0 Safari/537.36 Edg/130.0", "Edge", 130, "Windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit Chrome/129.1 Safari/537.36", "Chrome", 129, "macOS"],
    ["Mozilla/5.0 (X11; Linux x86_64) Firefox/131.0", "Firefox", 131, "Linux"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.2 Mobile Safari/604.1", "Safari", 17, "iOS"],
    ["Mozilla/5.0 (Linux; Android 14) Chrome/128.0 Mobile", "Chrome", 128, "Android"],
    ["curl/8.0", "Other", null, "Other"],
  ])("environment %#", (ua, fam, maj, plat) => {
    expect(buildCompatibilityTroubleshootingBundle(base({ rawUserAgent: ua })).environment).toEqual({
      browserFamily: fam, browserMajorVersion: maj, platformFamily: plat, userscriptManager: "Violentmonkey", userscriptManagerMajorVersion: 2 });
  });
  it.each([["TamperMonkey BETA", "5.1", "Tampermonkey", 5], ["greasemonkey", "4", "Greasemonkey", 4], ["Userscripts", "beta", "Other", null]])("manager %s", (n, v, m, maj) => {
    const e = buildCompatibilityTroubleshootingBundle(base({ userscriptManager: { name: n, version: v } })).environment;
    expect([e.userscriptManager, e.userscriptManagerMajorVersion]).toEqual([m, maj]);
  });
  it("endpoint shapes keep only static segments, sorted query names, safe hosts", () => {
    const b = buildCompatibilityTroubleshootingBundle(base({ endpointObservations: [
      { method: "get", url: "https://chatgpt.com/backend-api/conversation/123e4567-e89b-12d3-a456-426614174000?offset=0&limit=20", statusClass: "2xx", errorClass: null },
      { method: "POST", url: "http://192.168.1.5/api/files/12345/fake@example.com", statusClass: null, errorClass: "NET" },
      { method: "PUT", url: "http://172.16.0.1/Status", statusClass: null, errorClass: null },
      { method: "GET", url: "https://api.openai.com/v1/models/abcdefghijklmnopqrstu?a b=1", statusClass: null, errorClass: null },
    ] }));
    expect(b.endpointShapes).toEqual([
      { method: "GET", host: "chatgpt.com", pathShape: "/backend-api/conversation/:segment", queryParameterNames: ["limit", "offset"], statusClass: "2xx", errorClass: null },
      { method: "POST", host: "private-host", pathShape: "/api/files/:segment/:segment", queryParameterNames: [], statusClass: null, errorClass: "NET" },
      { method: "PUT", host: "private-host", pathShape: "/status", queryParameterNames: [], statusClass: null, errorClass: null },
      { method: "GET", host: "api.openai.com", pathShape: "/v1/models/:segment", queryParameterNames: ["a_b"], statusClass: null, errorClass: null },
    ]);
    const other = buildCompatibilityTroubleshootingBundle(base({ endpointObservations: [{ method: "GET", url: "https://172.32.0.1/", statusClass: null, errorClass: null }] })).endpointShapes[0]!;
    expect(other.host).not.toBe("private-host");
    expect(other.host).not.toContain("172.32");
    expect(other.pathShape).toBe("/");
  });
  it("records are key-sorted and the serialization is stable and newline-terminated", () => {
    const b = buildCompatibilityTroubleshootingBundle(base());
    expect(Object.keys(b.capabilities)).toEqual(["alpha", "zeta"]);
    expect(Object.keys(b.aggregateCounts)).toEqual(["a", "b"]);
    const s = serializeTroubleshootingBundle(b);
    expect(s.endsWith("}\n")).toBe(true);
    expect(s).toBe(serializeTroubleshootingBundle(buildCompatibilityTroubleshootingBundle(base())));
    expect(b.reviewRequiredBeforeSharing).toBe(true);
  });
  it("pseudonyms are keyed and deterministic", () => {
    const p = (k: string) => buildCompatibilityTroubleshootingBundle(base({ pseudonymKey: k, correlations: [{ scope: "conversation", rawId: "fake-conv-general-0001" }] })).correlations[0]!.pseudonym;
    expect(p("k1-fake-key-0123456789abcdef0123")).toBe(p("k1-fake-key-0123456789abcdef0123"));
    expect(p("k1-fake-key-0123456789abcdef0123")).not.toBe(p("k2-fake-key-0123456789abcdef0123"));
    expect(p("k1-fake-key-0123456789abcdef0123")).not.toContain("fake-conv");
  });
  it.each([
    [{ generatedAt: "2026-10-14 05:00" }, "INVALID_INPUT:generatedAt must be an ISO-8601 UTC timestamp"],
    [{ productVersion: "1 0" }, "INVALID_INPUT:productVersion is not a safe version/identifier string"],
    [{ logger: { health: "OK" as never, loss: { preInit: 0, truncated: 0, persistence: 0, index: 0, flush: 0, total: 0 } } }, "INVALID_INPUT:logger health is invalid"],
    [{ aggregateCounts: { n: -1 } }, "INVALID_INPUT:aggregate count n must be a non-negative safe integer"],
    [{ aggregateCounts: { "9bad": 1 } }, "UNSAFE_METRIC:aggregate count name must be a safe metric identifier"],
    [{ correlations: [{ scope: "secret" as never, rawId: "x" }] }, "INVALID_INPUT:correlation scope is invalid"],
    [{ endpointObservations: [{ method: "GET", url: "ftp://x/", statusClass: null, errorClass: null }] }, "UNSAFE_ENDPOINT:endpoint protocol is unsupported"],
    [{ endpointObservations: [{ method: "G", url: "https://x/", statusClass: null, errorClass: null }] }, "UNSAFE_ENDPOINT:endpoint method is invalid"],
    [{ endpointObservations: [{ method: "GET", url: "https://x/", statusClass: "has space", errorClass: null }] }, "UNSAFE_METRIC:statusClass must be a short diagnostic class token"],
    [{ diagnostics: [{ category: "ok", state: "S", count: 1.5 }] }, "INVALID_INPUT:diagnostic count must be a non-negative safe integer"],
  ] as [Partial<Input>, string][])("rejects bad input %#", (over, expected) => {
    expect(code(() => buildCompatibilityTroubleshootingBundle(base(over)))).toBe(expected);
  });
  it("loss total must equal the sum and boundary values are accepted", () => {
    const loss = (l: Record<string, number>) => code(() => buildCompatibilityTroubleshootingBundle(base({ logger: { health: "DEGRADED", loss: { preInit: 1, truncated: 1, persistence: 1, index: 1, flush: 1, ...l } as never } })));
    expect(loss({ total: 5 })).toBe("none");
    expect(loss({ total: 4 })).toMatch(/^INVALID_INPUT:/);
    expect(loss({ total: 6 })).toMatch(/^INVALID_INPUT:/);
    expect(loss({ preInit: -1, total: 3 })).toMatch(/^INVALID_INPUT:/);
    expect(loss({ preInit: 0.5, total: 4.5 })).toMatch(/^INVALID_INPUT:/);
    expect(code(() => buildCompatibilityTroubleshootingBundle(base({ aggregateCounts: { z: 0 } })))).toBe("none");
  });
});
