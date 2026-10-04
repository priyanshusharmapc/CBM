import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

import {
  computeQualificationFingerprint,
  evaluateRevalidation,
} from "./qualification-revalidation-core.mjs";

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

const report = {
  ...evaluation,
  currentFingerprint,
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
  `T054 ${evaluation.claim} evidence: ${evaluation.state}\n`,
);
process.stdout.write(
  `fingerprint: ${evaluation.currentFingerprintDigest}\n`,
);
if (evaluation.changedComponents.length > 0) {
  process.stdout.write(
    `changed components: ${String(evaluation.changedComponents.length)}\n`,
  );
}
if (evaluation.missingFreshGates.length > 0) {
  process.stderr.write(
    `missing fresh gates: ${evaluation.missingFreshGates.join(", ")}\n`,
  );
  process.exitCode = 1;
}
