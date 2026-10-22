import { readFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const distPath = path.resolve(
  process.cwd(),
  "dist/chatgpt-backup-manager.user.js",
);
const source = await readFile(distPath, "utf8");

if (
  source.includes(
    "__CBM_SQLITE_INDEX_WORKER_BASE64__",
  ) ||
  source.includes(
    "__CBM_LOCAL_PROCESSING_WORKER_BASE64__",
  )
) {
  throw new Error(
    "the production bundle still names a base64-encoded JavaScript worker",
  );
}

const longBase64Pattern =
  /(?<![A-Za-z0-9+/])([A-Za-z0-9+/]{1024,}={0,2})(?![A-Za-z0-9+/=])/g;
const allowedBinaryMagic = new Set([
  "\u0000asm",
  "wOF2",
  "wOFF",
  "OTTO",
]);
const violations = [];
let binaryRunCount = 0;

for (const match of source.matchAll(longBase64Pattern)) {
  const encoded = match[1];
  const bytes = Buffer.from(encoded, "base64");
  const magic = bytes.subarray(0, 4).toString("latin1");
  if (allowedBinaryMagic.has(magic)) {
    binaryRunCount += 1;
    continue;
  }

  const decoded = bytes.toString("utf8");
  const printableCount = [...decoded].filter(
    (character) =>
      character === "\n" ||
      character === "\r" ||
      character === "\t" ||
      (character.codePointAt(0) ?? 0) >= 0x20,
  ).length;
  const printableRatio =
    decoded.length === 0
      ? 0
      : printableCount / decoded.length;
  if (
    printableRatio >= 0.8 ||
    /(?:^|\n)\s*(?:import|export|const|let|var|function|class)\b/.test(
      decoded,
    ) ||
    /(?:self|globalThis)\.(?:onmessage|postMessage)\b/.test(
      decoded,
    )
  ) {
    violations.push({
      offset: match.index ?? -1,
      bytes: bytes.length,
      magic,
      reason: "readable JavaScript was encoded as base64",
    });
  } else {
    violations.push({
      offset: match.index ?? -1,
      bytes: bytes.length,
      magic,
      reason: "unknown long base64 payload; only wasm/font binaries are allowed",
    });
  }
}

if (violations.length > 0) {
  throw new Error(
    `readable-worker check failed: ${JSON.stringify(violations)}`,
  );
}

if (!source.includes("createArchiveIndexWorkerSession")) {
  throw new Error(
    "SQLite worker source is not visibly present in the production bundle",
  );
}
if (!source.includes("createLocalProcessingWorkerSession")) {
  throw new Error(
    "local-processing worker source is not visibly present in the production bundle",
  );
}

console.log(
  `Readable-worker check passed: worker source is readable; ${binaryRunCount} allowed wasm/font base64 payload(s) remain.`,
);
