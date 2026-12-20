import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium, type Browser, type Page, type Request } from "@playwright/test";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { expect, it } from "vitest";

import manifest from "../../qualification/g-out-manifest.json";
import { OUTPUT_FORMAT_VERSION } from "../../src/domain/output-format-version.js";
import { execute, initializeArchiveIndex, queryRows } from "../../src/index/archive-index.js";
import { CANONICAL_ARCHIVE_INDEX_PATH } from "../../src/index/schema.js";
import { exportSqliteDatabase, openTransientSqliteDatabase, type SqliteRuntimePort } from "../../src/index/sqlite-runtime.js";
import { normalizeProviderConversationRecord } from "../../src/ingest/official-export.js";
import { buildArchiveSystemArtifacts } from "../../src/interop/archive-system/index.js";
import { buildRawNormalizedBaseline } from "../../src/render/raw-normalized-baseline.js";
import { offlineReaderConversationDataPath } from "../../src/render/offline-reader.js";
import { exportConversations } from "../fixtures/round8/fake-account.js";
import { bumpPatch, hostPins, writePinSources } from "../helpers/toolchain-fixture.js";
import { hostHtml, installMockArchiveFileSystem } from "../helpers/production-entrypoint-harness.js";

const workspace = process.env.CBM_G_OUT_WORKSPACE;
const samples = process.env.CBM_G_OUT_SAMPLES;
const rawFile = "Raw Conversation.json";
const normalizedFile = "Normalized Conversation.json";
const schemaPath = "Archive System/schemas/normalized-conversation.schema.json";
const readerRoot = "Derived/Offline Reader";
const t0 = "2026-12-01T12:00:00.000Z";
const digest = (bytes: Uint8Array) => ({
  bytes: bytes.byteLength,
  sha256: createHash("sha256").update(bytes).digest("hex"),
});

it("preserves checkpoint receipts and only promotes successful exact-candidate runs", () => {
  const root = mkdtempSync(path.join(tmpdir(), "cbm-g-out-receipt-test-"));
  const write = (filename: string, content: string) => {
    const target = path.join(root, filename);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  const sourceBytes = Buffer.from("export const synthetic = true;\n");
  const sourceRoot = path.join(root, "src") + path.sep;
  let buildId = "";
  const checkpointPath = path.join(root, "test-results/g-out/receipt.json");
  const finalPath = path.join(root, "test-results/g-out/final-candidate-receipt.json");
  try {
    // Exercise the real CLI and Git checks with disposable stand-ins for the costly qualification suites.
    const pins = hostPins();
    mkdirSync(path.join(root, "scripts"));
    for (const script of ["g-out-qualification.mjs", "toolchain-preflight.mjs"]) {
      copyFileSync(new URL(`../../scripts/${script}`, import.meta.url), path.join(root, "scripts", script));
    }
    const fixture = { path: "fixture.json", ...digest(Buffer.from("{}")), suite: "fixture.test.ts" };
    write(fixture.path, "{}");
    // The shared preflight reads the pins from these synthetic sources, pinned to this host.
    writePinSources(root, pins);
    write("src/index.ts", sourceBytes.toString("utf8"));
    const sourceEntries = readdirSync(sourceRoot, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => `${entry.parentPath}/${entry.name}`.slice(sourceRoot.length).replaceAll("\\", "/"))
      .sort();
    const sourceFingerprint = createHash("sha256");
    for (const relative of sourceEntries) {
      sourceFingerprint.update(relative);
      sourceFingerprint.update("\0");
      sourceFingerprint.update(readFileSync(path.join(sourceRoot, relative)));
      sourceFingerprint.update("\0");
    }
    buildId = `3.1.0+src.${sourceFingerprint.digest("hex").slice(0, 12)}`;
    write("qualification/g-out-manifest.json", JSON.stringify({
      ...manifest, samples: [fixture], r8: fixture, r9: fixture,
      toolchain: { node: pins.node, npm: pins.npm },
    }));
    write(".gitignore", "/dist/\n/node_modules/\n/test-results/\n");
    write("npm.mjs", `
      import { mkdirSync, writeFileSync } from "node:fs";
      if (process.argv.includes("--version")) console.log(process.env.STUB_NPM_VERSION ?? ${JSON.stringify(pins.npm)});
      else {
        mkdirSync("dist", { recursive: true });
        for (const name of ["chatgpt-backup-manager.user.js", "local-processing-worker.js", "sqlite-index-worker.js", "sqlite3.wasm"]) {
          writeFileSync("dist/" + name, 'PRODUCT_BUILD_ID = "${buildId}"');
        }
      }
    `);
    write("node_modules/vitest/vitest.mjs", `
      import { writeFileSync } from "node:fs";
      const suite = process.argv.at(-1);
      const rows = Array(8).fill({});
      if (suite.endsWith("g-out-qualification.test.ts")) {
        writeFileSync(process.env.CBM_G_OUT_WORKSPACE + "/evidence.json", JSON.stringify({
          phase: "complete", inputs: rows, conversations: rows,
        }));
        if (process.env.FAIL_GATE === "1") process.exitCode = 1;
      } else if (suite.endsWith("qa-archive-rerender.test.ts")) {
        writeFileSync(process.env.CBM_QA_OUT + "/verification.json", JSON.stringify(rows));
      } else if (process.env.MUTATE_WORKTREE === "1") {
        writeFileSync("late-dirty.txt", "changed during qualification");
      }
    `);
    git("init", "--quiet", "--object-format=sha1");
    git("add", ".");
    git("-c", "user.name=G-OUT Test", "-c", "user.email=g-out@example.invalid", "-c", "commit.gpgsign=false",
      "-c", "core.hooksPath=", "commit", "--quiet", "-m", "Receipt fixture");
    const commit = git("rev-parse", "HEAD");
    // Windows deduplicates environment keys without regard to case when spawning.
    const childEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "npm_execpath"));
    const run = (args: string[] = [], scenario: NodeJS.ProcessEnv = {}) => {
      const result = spawnSync(process.execPath, ["scripts/g-out-qualification.mjs", ...args], {
        cwd: root, encoding: "utf8", env: {
          ...childEnv, npm_execpath: path.join(root, "npm.mjs"), CBM_G_OUT_SAMPLES: root, ...scenario,
        },
      });
      expect(result.error).toBeUndefined();
      const receiptPath = args.length ? finalPath : checkpointPath;
      return { status: result.status, receipt: JSON.parse(readFileSync(receiptPath, "utf8")) as unknown };
    };
    const candidate = ["--final-candidate", commit, buildId];
    write("dirty.txt", "untracked");
    const checkpointRun = run();
    expect(checkpointRun, JSON.stringify(checkpointRun.receipt)).toMatchObject({ status: 0, receipt: {
      status: "CHECKPOINT_VERIFIED", evidenceClass: "integration-checkpoint", finalCandidateRerunRequired: true, worktreeDirty: true,
    } });
    const checkpoint = readFileSync(checkpointPath, "utf8");
    const expectIncomplete = (result: ReturnType<typeof run>, failure?: string) => {
      expect(result).toMatchObject({ status: 1, receipt: {
        status: "INCOMPLETE", evidenceClass: "integration-checkpoint", finalCandidateRerunRequired: true,
        ...(failure && { failure }),
      } });
    };
    expectIncomplete(run(candidate), "CANDIDATE_WORKTREE_MISMATCH");
    rmSync(path.join(root, "dirty.txt"));
    expectIncomplete(run(["--final-candidate", "0".repeat(40), buildId]), "CANDIDATE_WORKTREE_MISMATCH");
    expectIncomplete(run(["--final-candidate", commit, "wrong-build"]), "CANDIDATE_BUILD_MISMATCH");
    const failedGate = run(candidate, { FAIL_GATE: "1" });
    expectIncomplete(failedGate);
    expect(failedGate.receipt).toMatchObject({ commands: expect.arrayContaining([
      expect.objectContaining({ scope: "G-OUT eight approved records", exitCode: 1 }),
    ]) });
    expectIncomplete(run(candidate, { MUTATE_WORKTREE: "1" }), "CANDIDATE_WORKTREE_MISMATCH");
    rmSync(path.join(root, "late-dirty.txt"));
    expect(run(candidate)).toMatchObject({ status: 0, receipt: {
      status: "FINAL_CANDIDATE_VERIFIED", evidenceClass: "final-candidate", finalCandidateRerunRequired: false,
      commit, buildId, sourceTree: git("rev-parse", "HEAD^{tree}"), worktreeDirty: false, disposableArchiveRemoved: true,
    } });
    expect(run(["--final-candidate", commit])).toMatchObject({ status: 0, receipt: {
      status: "FINAL_CANDIDATE_VERIFIED",
      expectedCandidate: { commit, buildId },
      buildId,
    } });
    expect(readFileSync(checkpointPath, "utf8")).toBe(checkpoint);
    // A patch-only npm mismatch stops the gate before Git, build or any input sampling.
    const wrongNpm = run([], { STUB_NPM_VERSION: bumpPatch(pins.npm) });
    expectIncomplete(wrongNpm, "TOOLCHAIN_MISMATCH");
    expect(wrongNpm.receipt).toMatchObject({
      inputs: [], commands: [],
      toolchain: { node: pins.node, npm: bumpPatch(pins.npm), expected: pins,
        failures: [{ code: "NPM_MISMATCH", expected: pins.npm, actual: bumpPatch(pins.npm) }] },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60_000);

const roleByPath: Readonly<Record<string, string>> = {
  [normalizedFile]: "normalized",
  "Conversation.md": "standard-markdown",
  "Conversation.docx": "standard-docx",
  "Conversation - Full Fidelity.md": "full-fidelity-markdown",
};
type Seed = ReturnType<typeof loadInputs>[number];
type Archive = Map<string, Uint8Array>;

function loadInputs(sampleRoot: string) {
  const fixture = exportConversations();
  const inputs: { id: string; source: string; bytes: Buffer; value: Record<string, unknown> }[] = [
    ...manifest.samples.map((sample) => {
      const source = path.join(sampleRoot, sample.path);
      const bytes = readFileSync(source);
      const fingerprint = digest(bytes);
      expect(fingerprint).toEqual({ bytes: sample.bytes, sha256: sample.sha256 });
      return { id: sample.id, source, bytes, value: JSON.parse(bytes.toString("utf8")) as Record<string, unknown> };
    }),
    ...manifest.r8.gOutIds.map((id) => {
      const value = fixture.find((record) => record.id === id);
      if (!value) throw new Error("Missing approved R8 ID");
      return {
        id, source: path.resolve(manifest.r8.path), value,
        bytes: Buffer.from(JSON.stringify(value) + "\n"),
      };
    }),
  ];
  expect(new Set(inputs.map((item) => item.id)).size).toBe(8);
  return inputs.map((input) => {
    const { value, id } = input;
    const project = typeof value.project_id === "string" ? value.project_id : null;
    const root = project ? `Projects/${project}/${id}` : `General/${id}`;
    const candidate = normalizeProviderConversationRecord(value, {
      sourcePath: root + "/" + rawFile,
      sourceFormat: "accepted-raw", sourceRef: id, producerType: "fixture", producerId: "g-out",
    });
    expect(String(candidate.identity.id)).toBe(id);
    return { ...input, project, root, candidate, input: { path: input.source, ...digest(input.bytes) } };
  });
}

// As in the Round 11 archive rerender, the accepted Raw is the sole content
// input. Seed legacy index state so the built Refresh outputs path also owns
// the real transaction, current index bindings, and derived Reader generation.
async function seedArchive(sqlite: SqliteRuntimePort, inputs: Seed[]): Promise<Archive> {
  const files: Archive = new Map(buildArchiveSystemArtifacts().map((item) =>
    [item.path, Buffer.from(item.content)]));
  const db = openTransientSqliteDatabase(sqlite);
  try {
    initializeArchiveIndex(db, { archiveUuid: "archive-g-out-synthetic", now: t0 });
    for (const { id, value, root, project, bytes, candidate, input } of inputs) {
      if (project) {
        execute(db, `INSERT OR IGNORE INTO projects(project_id, display_name, canonical_relpath, source_scope, status)
          VALUES (?1, ?2, ?3, 'projects', 'ACCEPTED')`,
        [project, String(value.project_name ?? project), `Projects/${project}/`]);
      }
      const baseline = await buildRawNormalizedBaseline({
        raw: { authority: "canonical-object-stored-bytes", bytes },
        normalized: candidate.normalized,
        presentation: { timeZone: "Asia/Calcutta", buildId: "g-out-legacy-fixture", projectName: project ? String(value.project_name ?? project) : null },
      });
      const normalized = baseline.artifacts.find((item) => item.relativePath === normalizedFile);
      if (!normalized) throw new Error("Missing seed Normalized");
      execute(db, `INSERT INTO conversations(conversation_id, project_id, display_title, canonical_relpath,
        source_scope, current_revision, current_raw_sha256, current_normalized_sha256, completeness_state, status, first_archived_at)
        VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, 'COMPLETE', 'ACCEPTED', ?8)`,
      [id, project, String(value.title ?? id), root + "/", project ? "projects" : "general", input.sha256, normalized.sha256, t0]);
      execute(db, `INSERT INTO conversation_revisions(conversation_id, revision_no, accepted_at,
        raw_relpath, raw_sha256, source_fingerprint, source_class, completeness_state, message_count,
        exchange_count, asset_count, acceptance_class, acceptance_reason, is_current)
        VALUES (?1, 1, ?2, ?3, ?4, ?5, 'structured-complete', 'COMPLETE', ?6, 0, 0, 'initial', 'fixture', 1)`,
      [id, t0, root + "/" + rawFile, input.sha256, candidate.sourceFingerprint, candidate.normalized.messages.length]);
      for (const artifact of baseline.artifacts) {
        const relative = artifact.relativePath;
        const content = relative === "Conversation.md" ? Buffer.from("G-OUT stale Markdown fixture\n") : artifact.bytes;
        files.set(root + "/" + relative, content);
        const role = roleByPath[relative];
        if (role) {
          execute(db, `INSERT INTO conversation_outputs(conversation_id, revision_no, output_kind, relpath, sha256,
            byte_size, verifier_state, verified_at) VALUES (?1, 1, ?2, ?3, ?4, ?5, 'PASS', ?6)`,
          [id, role, relative, digest(content).sha256, content.byteLength, t0]);
        }
      }
      files.set(root + "/_verification.json", Buffer.from(JSON.stringify({ state: "legacy qualification fixture" })));
      files.set(root + "/Conversation - Full Fidelity.docx", Buffer.from("retired output fixture"));
    }
    files.set(CANONICAL_ARCHIVE_INDEX_PATH, exportSqliteDatabase(sqlite, db));
    return files;
  } finally {
    db.close();
  }
}

type MockArchiveWindow = Window & {
  __cbmMockFiles: Archive;
  __cbmMockDirectories: Set<string>;
};
async function installArchive(page: Page, files: Archive) {
  await installMockArchiveFileSystem(page);
  await page.evaluate((entries) => {
    const fixture = window as unknown as MockArchiveWindow;
    for (const [relative, base64] of entries) {
      fixture.__cbmMockFiles.set(relative, Uint8Array.from(atob(base64), (byte) => byte.charCodeAt(0)));
      const segments = relative.split("/");
      segments.pop();
      while (segments.length) {
        fixture.__cbmMockDirectories.add(segments.join("/"));
        segments.pop();
      }
    }
  }, [...files].map(([name, bytes]) => [name, Buffer.from(bytes).toString("base64")] as const));
}

async function extractArchive(page: Page): Promise<Archive> {
  const entries = await page.evaluate(() =>
    [...(window as unknown as MockArchiveWindow).__cbmMockFiles]
      .filter(([name]) => name.startsWith("General/") || name.startsWith("Projects/") ||
        name.startsWith("Derived/Offline Reader/") ||
        name === "Index/Archive Index.sqlite" ||
        name === "Archive System/schemas/normalized-conversation.schema.json")
      .map(([name, bytes]) => [name, Array.from(bytes)] as const));
  return new Map(entries.map(([name, bytes]) => [name, Uint8Array.from(bytes)]));
}

function decode<T>(files: Archive, name: string): T {
  return JSON.parse(Buffer.from(files.get(name) ?? []).toString("utf8")) as T;
}

type RecordFile = {
  conversationId: string;
  outputFormatVersion: number;
  raw: RecordEntry & { byteAuthority: string; originalByteSha256: string | null; canonicalObjectSha256: string };
  normalized: RecordEntry;
  markdownTranscripts: RecordEntry[];
  docxTranscripts: RecordEntry[];
};
type RecordEntry = { path: string; sha256: string; byteLength: number };
type Verification = { disposition: string; verifierVersion: string; checks: { id: string; disposition: string }[] };

function inspectArchive(sqlite: SqliteRuntimePort, archive: Archive, inputs: Seed[]) {
  const schema = decode<Record<string, unknown>>(archive, schemaPath);
  const dialect = schema.$schema;
  delete schema.$schema;
  // Same lockfile-pinned Ajv 6 and draft-07 keyword subset as normalized-schema-v2.test.ts.
  const Ajv = createRequire(import.meta.url)("ajv") as new () => {
    compile: (document: object) => (value: unknown) => boolean;
  };
  const validate = new Ajv().compile(schema);
  const db = openTransientSqliteDatabase(sqlite, archive.get(CANONICAL_ARCHIVE_INDEX_PATH));
  try {
    const allIds = queryRows<{ conversation_id: string }>(db, "SELECT conversation_id FROM conversations ORDER BY conversation_id");
    expect(allIds.map((row) => row.conversation_id)).toEqual(inputs.map(({ id }) => id).sort());
    return inputs.map(({ id, root, input }) => {
      const scope = root + "/";
      const names = [...archive.keys()].filter((file) => file.startsWith(scope))
        .map((file) => file.slice(scope.length)).filter((file) => !file.startsWith("_") && !file.includes("/")).sort();
      const outputs = manifest.outputFiles.flatMap((name) => {
        const bytes = archive.get(scope + name);
        return bytes ? [{ path: scope + name, ...digest(bytes) }] : [];
      });
      const rawUnchanged = outputs.find(({ path }) => path === scope + rawFile)?.sha256 === input.sha256;
      const base = { id, input, outputs, rawUnchanged, currentOutputNames: names };
      if (!decode<{ verifiers?: unknown }>(archive, scope + "_verification.json").verifiers) return { ...base, refreshCommitted: false };
      const record = decode<RecordFile>(archive, scope + "_record.json");
      const normalized = decode<{
        conversationId: string;
        schemaVersion: string;
        attachments: { archivePath: string | null }[];
        conversation: { source: { byteAuthority: string; rawSha256: string } };
      }>(archive, scope + normalizedFile);
      const verification = decode<{
        conversationId: string;
        revision: number;
        outputs: { relativePath: string; sha256: string; byteLength: number }[];
        verifiers: Record<string, Verification>;
      }>(archive, scope + "_verification.json");
      const verifiers = verification.verifiers;
      const verifierResults = Object.fromEntries(Object.entries(verifiers).map(([task, verifier]) =>
        [task, {
          disposition: verifier.disposition, version: verifier.verifierVersion,
          checks: verifier.checks.map(({ id, disposition }) => ({ id, disposition })),
        }]));
      const revisions = queryRows<{
        raw_relpath: string; raw_sha256: string; output_format_version: number; revision_no: number; is_current: number;
      }>(db, "SELECT raw_relpath, raw_sha256, output_format_version, revision_no, is_current FROM conversation_revisions WHERE conversation_id = ?1", [id]);
      const [revision] = revisions;
      const [conversation] = queryRows<{
        canonical_relpath: string; output_format_version: number; current_revision: number; current_raw_sha256: string; current_normalized_sha256: string;
      }>(db, "SELECT canonical_relpath, output_format_version, current_revision, current_raw_sha256, current_normalized_sha256 FROM conversations WHERE conversation_id = ?1", [id]);
      const indexed = queryRows<{
        relpath: string; sha256: string; byte_size: number; output_kind: string; verifier_state: string;
      }>(db, "SELECT relpath, sha256, byte_size, output_kind, verifier_state FROM conversation_outputs WHERE conversation_id = ?1 AND revision_no = 1", [id]);
      const recordEntries = [record.raw, record.normalized, ...record.markdownTranscripts, ...record.docxTranscripts];
      const recordIndexAgreement = record.conversationId === id && recordEntries.length === 5 &&
        record.outputFormatVersion === OUTPUT_FORMAT_VERSION && revisions.length === 1 &&
        revision?.output_format_version === OUTPUT_FORMAT_VERSION && revision.revision_no === 1 &&
        revision.is_current === 1 && revision.raw_relpath === scope + rawFile &&
        revision.raw_sha256 === input.sha256 && conversation?.current_revision === 1 &&
        conversation.canonical_relpath === scope && conversation.output_format_version === OUTPUT_FORMAT_VERSION &&
        conversation.current_raw_sha256 === input.sha256 &&
        conversation.current_normalized_sha256 === record.normalized.sha256 &&
        indexed.length === 4 && outputs.every((output) => {
          const relative = output.path.slice(scope.length);
          const metadata = recordEntries.find((item) => item.path === relative);
          return metadata?.sha256 === output.sha256 && metadata.byteLength === output.bytes &&
            (relative === rawFile || indexed.some((row) => row.relpath === relative &&
              row.sha256 === output.sha256 && row.byte_size === output.bytes &&
              row.output_kind === roleByPath[relative] && row.verifier_state === "PASS"));
        });
      return {
        ...base, refreshCommitted: true, recordIndexAgreement,
        revisionCount: revisions.length, outputFormatVersion: record.outputFormatVersion,
        verifierOutputAgreement: verification.conversationId === id && verification.revision === 1 &&
          outputs.every((output) => verification.outputs.some((verified) =>
            verified.relativePath === output.path.slice(scope.length) &&
            verified.sha256 === output.sha256 && verified.byteLength === output.bytes)),
        exactOutputSet: names.join("\n") === [...manifest.outputFiles].sort().join("\n"),
        normalizedSchemaValid: dialect === "https://json-schema.org/draft/2020-12/schema" &&
          validate(normalized) && normalized.conversationId === id && normalized.schemaVersion === manifest.contract.normalizedSchemaVersion,
        rawAuthority: record.raw.byteAuthority,
        rawAuthorityAgreement: record.raw.byteAuthority === "canonical-object" && record.raw.originalByteSha256 === null &&
          normalized.conversation.source.byteAuthority === record.raw.byteAuthority &&
          normalized.conversation.source.rawSha256 === input.sha256 && record.raw.canonicalObjectSha256 === input.sha256,
        logicalAttachments: normalized.attachments.length,
        storedAttachments: normalized.attachments.filter((asset) => asset.archivePath !== null).length,
        verifiers: verifierResults,
      };
    });
  } finally {
    db.close();
  }
}

async function proveReader(browser: Browser, workspace: string, archive: Archive, ids: string[]) {
  const root = path.join(workspace, "archive");
  for (const [name, bytes] of archive) {
    if (!name.startsWith(readerRoot + "/")) continue;
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, bytes);
  }
  const context = await browser.newContext({ offline: true, serviceWorkers: "block" });
  try {
    // Keep only protocol for denied requests. URLs could contain source data.
    type RequestEvidence = {
      protocol: string;
      path?: string;
      type: string;
      conversationId?: string | null;
      targetSha256?: string;
      disposition?: string;
    };
    const requests: RequestEvidence[] = [];
    const network = new Map<Request, RequestEvidence>();
    let activeId: string | null = null;
    await context.route(/^(?:https?|ftp):/u, (route) => {
      const evidence = network.get(route.request());
      if (evidence) evidence.disposition = "blocked-by-route";
      return route.abort("blockedbyclient");
    });
    await context.routeWebSocket(/.*/u, (socket) => {
      requests.push({
        protocol: new URL(socket.url()).protocol, type: "websocket",
        conversationId: activeId, targetSha256: digest(Buffer.from(socket.url())).sha256,
        disposition: "blocked-by-route",
      });
      return socket.close();
    });
    context.on("request", (request) => {
      const url = new URL(request.url());
      const evidence: RequestEvidence = { protocol: url.protocol, type: request.resourceType() };
      if (url.protocol === "file:") {
        evidence.path = path.relative(root, fileURLToPath(url)).replaceAll("\\", "/");
      } else if (url.protocol !== "data:") {
        evidence.conversationId = activeId;
        evidence.targetSha256 = digest(Buffer.from(request.url())).sha256;
        evidence.disposition = "observed";
        network.set(request, evidence);
      }
      requests.push(evidence);
    });
    context.on("requestfailed", (request) => {
      const evidence = network.get(request);
      const failure = request.failure()?.errorText ?? "";
      if (evidence?.disposition === "observed") {
        evidence.disposition = /^net::ERR_[A-Z_]+$/u.test(failure) ? failure : "failed";
      }
    });
    const reader = await context.newPage();
    const cdp = await context.newCDPSession(reader);
    const remoteRequestIds = new Map<string, string>();
    const browserBlocks: { targetSha256: string; blockedReason: string | null; canceled: boolean }[] = [];
    cdp.on("Network.requestWillBeSent", ({ requestId, request }) => {
      const protocol = new URL(request.url).protocol;
      if (protocol !== "file:" && protocol !== "data:") {
        remoteRequestIds.set(requestId, digest(Buffer.from(request.url)).sha256);
      }
    });
    cdp.on("Network.loadingFailed", ({ requestId, blockedReason, canceled }) => {
      const targetSha256 = remoteRequestIds.get(requestId);
      if (targetSha256) browserBlocks.push({ targetSha256, blockedReason: blockedReason ?? null, canceled: canceled ?? false });
    });
    await cdp.send("Network.enable");
    const entry = pathToFileURL(path.join(root, readerRoot, "index.html"));
    await reader.goto(entry.href);
    await expect.poll(() => reader.locator("#projects button").count()).toBe(ids.length);
    const dataRequests = () => requests.filter((request) => request.path?.startsWith(readerRoot + "/data/c-"));
    await expect.poll(() => dataRequests().length).toBe(1);
    const initiallyLoaded = dataRequests()[0]?.path;
    const loaded = [];
    for (const id of ids) {
      activeId = id;
      const dataPath = offlineReaderConversationDataPath(id);
      const button = reader.locator(`#projects button[data-conversation="${id}"]`);
      await button.click();
      await expect.poll(() => reader.evaluate((expected) => {
        return document.querySelector("#projects button[aria-current=true]")?.getAttribute("data-conversation") === expected &&
          document.querySelector("#load-status")?.textContent === "" &&
          (document.querySelector("#view")?.childElementCount ?? 0) > 0;
      }, id)).toBe(true);
      const requestCount = dataRequests().filter((request) => request.path === dataPath).length;
      loaded.push({ id, dataPath, requestCount, rendered: true });
    }
    return {
      entryProtocol: new URL(reader.url()).protocol, browserOffline: true, initiallyLoaded,
      loaded, requests, browserBlocks,
      networkRequests: requests.filter((request) => request.protocol !== "file:" && request.protocol !== "data:").length,
    };
  } finally {
    await context.close();
  }
}

it.skipIf(!workspace || !samples)("qualifies eight approved synthetic records through the built Refresh outputs path", async () => {
  const result: Record<string, unknown> = { phase: "seed" };
  let browser: Browser | undefined;
  try {
    const inputs = loadInputs(samples!);
    result.inputs = inputs.map(({ id, input }) => ({ id, ...input }));
    for (const { root, bytes } of inputs) {
      const folder = path.join(workspace!, "accepted-raw", root);
      mkdirSync(folder, { recursive: true });
      writeFileSync(path.join(folder, rawFile), bytes);
    }
    const sqlite = (await sqlite3InitModule()) as unknown as SqliteRuntimePort;
    const seed = await seedArchive(sqlite, inputs);
    result.phase = "launch";
    const executablePath = process.env.CBM_PLAYWRIGHT_EXECUTABLE_PATH;
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : { channel: "chrome" }),
      headless: true,
      args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"],
    });
    result.browser = { name: "Chrome", version: browser.version() };
    const context = await browser.newContext({ serviceWorkers: "block", timezoneId: "Asia/Calcutta" });
    const requestLedger: { protocol: string; type: string; handling: string }[] = [];
    result.productionRequests = requestLedger;
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const document = url.href === "https://chatgpt.com/" && request.resourceType() === "document";
      requestLedger.push({ protocol: url.protocol, type: request.resourceType(), handling: document ? "synthetic-document" : "blocked" });
      if (document) await route.fulfill({ contentType: "text/html", body: hostHtml() });
      else await route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    result.phase = "attach";
    await page.goto("https://chatgpt.com/");
    await installArchive(page, seed);
    await page.addScriptTag({ path: "dist/chatgpt-backup-manager.user.js" });
    await page.getByRole("button", { name: "Open ChatGPT Backup Manager" }).click();
    const dialog = page.getByRole("dialog", { name: "ChatGPT Backup Manager" });
    await dialog.locator('button[data-cbm-action="attach-archive"]').first().click();
    const host = page.locator("#chatgpt-backup-manager-ui");
    await expect.poll(() => host.getAttribute("data-cbm-archive-attached"), { timeout: 30_000 }).toBe("true");
    result.phase = "refresh";
    await dialog.getByRole("tab", { name: "Archive & Verify" }).click();
    const refresh = dialog.getByRole("button", { name: "Refresh outputs", exact: true });
    const startRequests = requestLedger.length;
    result.phase = "refresh-click";
    const status = dialog.locator("[data-cbm-workflow-status]");
    try {
      await refresh.click();
    } catch (error) {
      const workflowText = await status.textContent();
      result.refreshBlocked = {
        recoveryPrompt: await host.getAttribute("data-cbm-recovery-prompt"),
        recoveryReason: /(?:canonical Archive Index validation failed|canonical Archive Index replacement recovery is required|local filesystem recovery is required for \d+ conversation\(s\)|local transaction recovery is required for \d+ transaction\(s\))/u.exec(workflowText ?? "")?.[0],
        enabled: await refresh.isEnabled(),
      };
      throw error;
    }
    result.phase = "refresh-wait";
    await expect.poll(() => host.getAttribute("data-cbm-output-refresh"), { timeout: 120_000 }).toMatch(/^(?:verified|partial|failed)$/u);
    result.refreshDisposition = await host.getAttribute("data-cbm-output-refresh");
    if (result.refreshDisposition !== "failed") {
      await expect.poll(() => host.getAttribute("data-cbm-offline-reader"), { timeout: 120_000 }).toMatch(/^(?:verified|failed|skipped|off)$/u);
    }
    result.refreshRequests = requestLedger.slice(startRequests);
    result.readerDisposition = await host.getAttribute("data-cbm-offline-reader");
    const archive = await extractArchive(page);
    result.phase = "inspect";
    const conversations = inspectArchive(sqlite, archive, inputs).map((row) => {
      const input = inputs.find(({ id }) => id === row.id)!;
      const name = input.root + "/Conversation.md";
      const oldMarkdown = digest(seed.get(name)!);
      const regeneratedMarkdown = row.outputs.find((output) => output.path === name);
      return { ...row, oldMarkdown, staleMarkdownReplaced: regeneratedMarkdown?.sha256 !== oldMarkdown.sha256 };
    });
    result.conversations = conversations;
    result.phase = "reader";
    const reader = archive.has(readerRoot + "/index.html")
      ? await proveReader(browser, workspace!, archive, inputs.map(({ id }) => id))
      : null;
    result.reader = reader;
    result.phase = "assert";
    expect(result.refreshDisposition).toBe("verified");
    expect(result.refreshRequests).toEqual([]);
    for (const row of conversations) {
      expect(row, row.id).toMatchObject({
        refreshCommitted: true, rawUnchanged: true, rawAuthorityAgreement: true, staleMarkdownReplaced: true,
        exactOutputSet: true, recordIndexAgreement: true, normalizedSchemaValid: true, verifierOutputAgreement: true,
        verifiers: { T038: { disposition: "pass" }, T039: { disposition: "pass" }, T040: { disposition: "pass" } },
      });
    }
    expect(result.readerDisposition).toBe("verified");
    expect(reader?.loaded.length).toBe(8);
    expect(reader?.entryProtocol).toBe("file:");
    expect(reader?.networkRequests).toBe(0);
    expect(reader?.loaded.every((row) => row.requestCount === 1)).toBe(true);
    result.phase = "complete";
  } finally {
    try {
      await browser?.close();
    } finally {
      writeFileSync(path.join(workspace!, "evidence.json"), JSON.stringify(result) + "\n");
    }
  }
}, 300_000);
