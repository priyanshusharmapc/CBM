// Round 9 synthetic corpus: one raw ChatGPT conversation covering every
// supported content type, rendered through the real ingest + baseline path.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { normalizeProviderConversationRecord } from "../../../src/ingest/official-export.js";
import { buildRawNormalizedBaseline, type RawNormalizedBaseline } from "../../../src/render/raw-normalized-baseline.js";
import type { RenderAssetEvidence } from "../../../src/render/presentation.js";

export const CORPUS_PATH = fileURLToPath(new URL("./corpus-raw.json", import.meta.url));
export const GOLDEN_DIR = fileURLToPath(new URL("./golden/", import.meta.url));

/** 2x2 RGBA PNG used as the stored bytes of the uploaded image. */
export const CORPUS_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000002000000020806000000f4783dd40000000d49444154789c63f8cfc0f01f000502020055c7ba1b0000000049454e44ae426082",
  "hex",
);

export async function renderCorpus(): Promise<{
  readonly title: string | null;
  readonly baseline: RawNormalizedBaseline;
}> {
  const raw = JSON.parse(readFileSync(CORPUS_PATH, "utf8")) as Record<string, unknown>;
  const candidate = normalizeProviderConversationRecord(raw, {
    sourcePath: "conversations.json",
    sourceRef: "r9",
    sourceFormat: "openai-export",
    producerType: "fixture",
    producerId: "r9",
  });
  const evidence: RenderAssetEvidence = {
    relpath: "Attachments/fake-diagram.png",
    originalName: "fake-diagram.png",
    mimeType: "image/png",
    byteSize: CORPUS_PNG.length,
    sha256: createHash("sha256").update(CORPUS_PNG).digest("hex"),
    bytes: new Uint8Array(CORPUS_PNG),
  };
  const baseline = await buildRawNormalizedBaseline({
    raw: { authority: "canonical-object", value: candidate.rawSource as never },
    normalized: candidate.normalized,
    presentation: {
      timeZone: "Asia/Kolkata",
      assets: new Map([["file_00000000aaaa", evidence]]),
      buildId: "r9-corpus-build",
    },
  });
  return { title: candidate.displayTitle ?? null, baseline };
}
