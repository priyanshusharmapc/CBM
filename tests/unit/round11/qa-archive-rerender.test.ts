// Developer QA (opt-in): re-render every conversation of an existing archive
// folder from its stored Raw Conversation.json through the current
// normalizer, renderers and independent verifiers, writing the outputs to an
// output folder. Archive content is read only; nothing is written back.
//
//   CBM_QA_ARCHIVE=<archive-root> CBM_QA_OUT=<out-dir> npx vitest run tests/unit/round11/qa-archive-rerender.test.ts
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { normalizeProviderConversationRecord } from "../../../src/ingest/official-export.js";
import { buildRawNormalizedBaseline } from "../../../src/render/raw-normalized-baseline.js";
import { verifyCandidateDerivatives } from "../../../src/application/downstream-regeneration.js";
import type { RenderAssetEvidence } from "../../../src/render/presentation.js";

import { describe, expect, it } from "vitest";

const root = process.env.CBM_QA_ARCHIVE;
const out = process.env.CBM_QA_OUT;
const contentFree = process.env.CBM_QA_CONTENT_FREE === "1";

function conversationFolders(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (!statSync(full).isDirectory() || name.startsWith("_") || name === "Archive System" || name === "Index" || name === "Revisions") {
      continue;
    }
    if (existsSync(path.join(full, "Raw Conversation.json"))) {
      found.push(full);
    }
    found.push(...conversationFolders(full));
  }
  return found;
}

const imageTypes: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };

describe.skipIf(root === undefined || out === undefined)("QA archive re-render (opt-in)", () => {
  it("re-renders and verifies every conversation", async () => {
    const report: string[] = [];
    const failures: string[] = [];
    const receipts: object[] = [];
    let conversations = 0;
for (const folder of conversationFolders(root!)) {
  const raw = JSON.parse(readFileSync(path.join(folder, "Raw Conversation.json"), "utf8")) as Record<string, unknown>;
  const candidate = normalizeProviderConversationRecord(raw, {
    sourcePath: "conversation.json",
    sourceRef: "qa-rerender",
    sourceFormat: "chatgpt-live-web",
    producerType: "fixture",
    producerId: "qa-rerender",
  });
  // Stored attachment evidence keyed by provider id (read from the existing record).
  const assets = new Map<string, RenderAssetEvidence>();
  const recordPath = path.join(folder, "_record.json");
  const attachmentsDir = path.join(folder, "Attachments");
  if (existsSync(recordPath) && existsSync(attachmentsDir)) {
    const files = readdirSync(attachmentsDir);
    for (const message of candidate.normalized.messages) {
      for (const block of message.content) {
        if (block.kind !== "image" && block.kind !== "file-attachment") {
          continue;
        }
        const asset = block.asset;
        const leaf = (asset.providerId ?? "").replace(/^.*\//, "");
        const match = files.find((file) =>
          (asset.originalName !== null &&
            (file === asset.originalName || file === `attachment_${asset.originalName}`)) ||
          (leaf.length > 0 && file.includes(leaf)));
        if (match === undefined || asset.providerId === null) {
          continue;
        }
        const bytes = new Uint8Array(readFileSync(path.join(attachmentsDir, match)));
        const evidence: RenderAssetEvidence = {
          relpath: `Attachments/${match}`,
          originalName: asset.originalName ?? match.replace(/^attachment_/, ""),
          mimeType: asset.mimeType ?? imageTypes[path.extname(match).toLowerCase()] ?? null,
          byteSize: bytes.byteLength,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          bytes,
        };
        assets.set(asset.providerId, evidence);
        if (asset.sourceId !== null) {
          assets.set(asset.sourceId, evidence);
        }
      }
    }
  }
  const projectMatch = /[\\/]Projects[\\/]([^\\/]+)[\\/]/.exec(folder);
  const baseline = await buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: candidate.rawSource as never },
    normalized: candidate.normalized,
    presentation: { timeZone: "Asia/Calcutta", assets, buildId: "qa-rerender", projectName: projectMatch?.[1] ?? null },
  });
  const name = path.basename(folder);
  const target = path.join(out!, name);
  mkdirSync(target, { recursive: true });
  for (const artifact of baseline.artifacts) {
    writeFileSync(path.join(target, artifact.relativePath), artifact.bytes);
  }
  // The same verifier adapter used by production Refresh outputs.
  const storedAssetPaths = new Map([...assets].map(([key, evidence]) => [key, evidence.relpath] as const));
  const { core, markdown, docx } = await verifyCandidateDerivatives(baseline, {
    completenessState: "COMPLETE", trustClass: "structured-complete", paginationProof: null,
  }, storedAssetPaths);
  if (contentFree) {
    receipts.push({
      id: baseline.conversationId,
      outputs: baseline.artifacts.filter((artifact) => artifact.kind !== "record").map((artifact) => ({
        path: artifact.relativePath, bytes: artifact.bytes.byteLength, sha256: artifact.sha256,
      })),
      verifiers: Object.fromEntries(Object.entries({ T038: core, T039: markdown, T040: docx })
        .map(([task, result]) => [task, {
          disposition: result.disposition, version: result.verifierVersion,
          checks: result.checks.map(({ id, disposition }) => ({ id, disposition })),
        }])),
    });
  }
  const problems = [core, markdown, docx].flatMap((result) =>
    result.checks.filter((item) => item.disposition !== "pass").map((item) => `${item.disposition} ${item.id}: ${item.detail}`));
  report.push(`${name}: core=${core.disposition} markdown=${markdown.disposition} docx=${docx.disposition}`);
  for (const problem of problems) {
    report.push(`   ${problem.slice(0, 400)}`);
  }
  conversations += 1;
  for (const result of [core, markdown, docx]) {
    for (const item of result.checks) {
      if (item.disposition === "fail") {
        failures.push(contentFree ? `${name} ${item.id}` : `${name} ${item.id}: ${item.detail.slice(0, 300)}`);
      }
    }
  }
}
    if (contentFree) {
      writeFileSync(path.join(out!, "verification.json"), JSON.stringify(receipts) + "\n");
    } else {
      writeFileSync(path.join(out!, "verification.txt"), report.join(String.fromCharCode(10)) + String.fromCharCode(10));
    }
    // The report alone proves nothing: a corpus conversation that any independent verifier fails fails this test.
    expect(conversations, "no conversation was found under CBM_QA_ARCHIVE").toBeGreaterThan(0);
    expect(failures).toEqual([]);
  }, 600_000);
});
