import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

import {
  computeQualificationFingerprint,
  evaluateRevalidation,
  gOutFinalReceiptFailure,
  readerScaleReceiptFailure,
} from "./qualification-revalidation-core.mjs";

const releaseReceiptPaths = {
  "G-OUT": "test-results/g-out/final-candidate-receipt.json",
  "G-READER-SCALE": "test-results/g-reader-scale/receipt.json",
};

function gitValue(args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

async function readCandidateIdentity() {
  const head = gitValue(["rev-parse", "HEAD"]);
  const sourceTree = gitValue(["rev-parse", "HEAD:./"]);
  if (!/^[a-f0-9]{40}$/u.test(head) || !/^[a-f0-9]{40}$/u.test(sourceTree)) {
    throw new Error("T054 cannot resolve candidate Git identity");
  }
  const userscriptBytes = await readFile(
    path.join(root, "dist/chatgpt-backup-manager.user.js"),
  );
  const buildId = /\bPRODUCT_BUILD_ID\s*=\s*(?:true\s*\?\s*)?["']([^"']+)["']/u
    .exec(userscriptBytes.toString())?.[1];
  if (!buildId) throw new Error("T054 cannot resolve candidate userscript build id");
  return {
    head,
    sourceTree,
    buildId,
    userscriptSha256: createHash("sha256").update(userscriptBytes).digest("hex"),
  };
}

async function readReceipt(relativePath) {
  const bytes = await readFile(path.join(root, relativePath));
  return {
    receipt: JSON.parse(bytes.toString("utf8")),
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

function parseArgs(argv) {
  const result = {
    claim: "support",
    prior: null,
    out:
      "test-results/revalidation/t054-status.json",
    freshGates: [],
  };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--claim") {
      result.claim = argv[++index];
    } else if (value === "--prior") {
      result.prior = argv[++index];
    } else if (value === "--out") {
      result.out = argv[++index];
    } else if (value === "--fresh-gate") {
      result.freshGates.push(argv[++index]);
    } else {
      throw new Error(`unknown argument: ${value}`);
    }
  }

  return result;
}

const root = process.cwd();
const args = parseArgs(process.argv.slice(2));
const policy = JSON.parse(
  await readFile(
    path.join(
      root,
      "qualification/revalidation-policy.json",
    ),
    "utf8",
  ),
);

const currentFingerprint =
  await computeQualificationFingerprint(
    root,
    policy,
  );

let previousFingerprint = null;
if (args.prior !== null) {
  const prior = JSON.parse(
    await readFile(
      path.resolve(root, args.prior),
      "utf8",
    ),
  );
  previousFingerprint =
    prior.currentFingerprint ??
    prior.fingerprint ??
    prior;
}

const evaluation = evaluateRevalidation({
  previousFingerprint,
  currentFingerprint,
  claim: args.claim,
  policy,
  freshPassedGates: args.freshGates,
});

const receiptBindings = {};
const receiptFailures = [];
let finalEvaluation = evaluation;
if (args.claim === "release") {
  let candidate = null;
  let candidateError = null;
  try {
    candidate = await readCandidateIdentity();
  } catch (error) {
    candidateError = error instanceof Error ? error.message : String(error);
  }
  const missingFreshGates = new Set(evaluation.missingFreshGates);
  for (const gate of ["G-OUT", "G-READER-SCALE"]) {
    if (!evaluation.requiredGates.includes(gate)) continue;
    const receiptPath = releaseReceiptPaths[gate];
    if (candidateError !== null) {
      missingFreshGates.add(gate);
      receiptFailures.push({ gate, path: receiptPath, failure: candidateError });
      continue;
    }
    try {
      const { receipt, sha256 } = await readReceipt(receiptPath);
      const failure = gate === "G-OUT"
        ? gOutFinalReceiptFailure(receipt, candidate)
        : readerScaleReceiptFailure(receipt, candidate);
      if (failure) {
        missingFreshGates.add(gate);
        receiptFailures.push({ gate, path: receiptPath, failure });
      } else if (gate === "G-OUT") {
        receiptBindings.gOutSha256 = sha256;
      } else {
        receiptBindings.readerScaleSha256 = sha256;
      }
    } catch (error) {
      missingFreshGates.add(gate);
      receiptFailures.push({
        gate,
        path: receiptPath,
        failure: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (receiptFailures.length > 0) {
    finalEvaluation = Object.freeze({
      ...evaluation,
      state: "STALE",
      releaseOrSupportClaimAllowed: false,
      missingFreshGates: Object.freeze(
        evaluation.requiredGates.filter((gate) => missingFreshGates.has(gate)),
      ),
    });
  }
}

const report = {
  ...finalEvaluation,
  currentFingerprint,
  receiptBindings,
  receiptFailures,
};

const outPath = path.resolve(root, args.out);
await mkdir(path.dirname(outPath), {
  recursive: true,
});
await writeFile(
  outPath,
  JSON.stringify(report, null, 2) + "\n",
  "utf8",
);

process.stdout.write(
  `T054 ${finalEvaluation.claim} evidence: ${finalEvaluation.state}\n`,
);
process.stdout.write(
  `fingerprint: ${finalEvaluation.currentFingerprintDigest}\n`,
);
if (finalEvaluation.changedComponents.length > 0) {
  process.stdout.write(
    `changed components: ${String(finalEvaluation.changedComponents.length)}\n`,
  );
}
for (const failure of receiptFailures) {
  process.stderr.write(
    `receipt failure: ${failure.gate}: ${failure.failure}\n`,
  );
}
if (finalEvaluation.missingFreshGates.length > 0) {
  process.stderr.write(
    `missing fresh gates: ${finalEvaluation.missingFreshGates.join(", ")}\n`,
  );
  process.exitCode = 1;
}
