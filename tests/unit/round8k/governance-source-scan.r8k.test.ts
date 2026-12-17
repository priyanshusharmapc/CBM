import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Round 8k governance scans (REQ-API-009, REQ-ARCH-002, REQ-INGEST-010,
 * REQ-REC-004, REQ-SEC-002). Exact inventories of the runtime source so any
 * new network surface, scheduler, OAuth/Drive, LLM call or header spoof makes
 * this test fail and forces a governance review.
 */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : full.endsWith(".ts") ? [full] : [];
  });
}
const files = walk("src").sort();
const code = (file: string) =>
  readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const hits = (re: RegExp) =>
  files.flatMap((f) => (re.test(code(f)) ? [f.replace(/\\/g, "/")] : []));

describe("R8K governance source scans (exact inventories)", () => {
  it("REQ-ARCH-002: no Drive/OAuth/cloud-storage runtime", () => {
    expect(hits(/googleapis\.com|accounts\.google\.com|drive\.google\.com|oauth2?\b|gapi\.|onedrive|dropbox/i)).toEqual([]);
  });

  it("REQ-INGEST-010/REQ-SEM-002: no LLM or model API calls anywhere in runtime source", () => {
    expect(hits(/chat\/completions|\/v1\/(responses|completions|chat|embeddings)|api\.anthropic|generativelanguage|openai\.com\/v1/i)).toEqual([]);
  });

  it("REQ-SEC-002/REQ-REC-004: ChatGPT API and pinned QA-loopback fetch only; no XHR/WebSocket/beacon or header spoofing", () => {
    expect(hits(/\bXMLHttpRequest\b|\bnew WebSocket\b|\bEventSource\b|sendBeacon|importScripts\(/)).toEqual([]);
    expect(hits(/globalThis\.fetch|window\.fetch|windowValue\.fetch/)).toEqual([
      "src/acquisition/chatgpt-live-client.ts",
      "src/bootstrap/entrypoint-archive-outputs.ts",
      "src/bootstrap/entrypoint-live-discovery.ts",
      "src/filesystem/local-qa-archive.ts",
    ]);
    const qaArchive = code("src/filesystem/local-qa-archive.ts");
    expect(qaArchive).toContain('"http://127.0.0.1:8130/cbm-qa"');
    expect(qaArchive).toContain('credentials: "omit"');
    expect(qaArchive).not.toContain("arbitraryPath");
    expect(hits(/["'](user-agent|sec-ch-ua[\w-]*|x-device-id|oai-device-id|x-requested-with)["']\s*,/i)).toEqual([]);
    // Only the declarations that forbid bypass (constant false + gate) mention CAPTCHA.
    expect(hits(/captcha|turnstile|arkose|hcaptcha|recaptcha/i)).toEqual([
      "src/compliance/live-acquisition.ts",
      "src/interop/archive-system/human-documents.ts",
      "src/interop/archive-system/machine-contracts.ts",
      "src/interop/archive-system/model.ts",
    ]);
  });

  it("REQ-SEC-002/REQ-REC-004: acquisition endpoints are exactly the signed-in web app's same-origin paths", () => {
    const client = code("src/acquisition/chatgpt-live-client.ts");
    const paths = [...new Set([...client.matchAll(/"\/(?:backend-api|api)\/[A-Za-z0-9_/.-]*/g)].map((m) => m[0].slice(1)))].sort();
    expect(paths).toEqual([
      "/api/auth/session",
      "/backend-api/",
      "/backend-api/conversation/",
      "/backend-api/conversations",
      "/backend-api/files/",
      "/backend-api/files/download/",
      "/backend-api/gizmos/",
      "/backend-api/gizmos/snorlax/sidebar",
    ]);
    expect(hits(/"\/(?:backend-api|api)\//).filter((f) => f !== "src/acquisition/chatgpt-live-client.ts")).toEqual([]);
  });

  it("REQ-API-009: no scheduled acquisition; timers exist only in these UI/lease modules", () => {
    expect(hits(/setInterval\(/)).toEqual([
      "src/application/inventory-watch.ts",
      "src/archive/run-lease.ts",
      "src/bootstrap/entrypoint-live-discovery.ts",
      "src/bootstrap/entrypoint-run-controller.ts",
      "src/ui/production-collision-decision.ts",
    ]);
    expect(hits(/chrome\.alarms|navigator\.serviceWorker|registerPeriodicSync|periodicSync/)).toEqual([]);
    expect(hits(/\bGM_\w+\b/)).toEqual([
      "src/bootstrap/entrypoint-archive-outputs.ts",
      "src/bootstrap/production-entrypoint.ts",
    ]);
    expect([...new Set(code("src/bootstrap/production-entrypoint.ts").match(/\bGM_\w+\b/g))]).toEqual(["GM_xmlhttpRequest"]);
    const banner = readFileSync("esbuild.config.mjs", "utf8");
    expect(banner.match(/^\/\/ @(match|grant|connect|run-at|require)\b.*$/gm)).toEqual([
      "// @match        https://chatgpt.com/*",
      "// @grant        GM_xmlhttpRequest",
      "// @connect      127.0.0.1",
    ]);
  });
});
