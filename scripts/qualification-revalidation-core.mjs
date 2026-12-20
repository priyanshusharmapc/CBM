import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const REVALIDATION_SCHEMA_VERSION = 1;

export function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}

function stableObject(value) {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(stableObject);
  }
  const result = {};
  for (const key of Object.keys(value).sort()) {
    result[key] = stableObject(value[key]);
  }
  return result;
}

export function stableJson(value) {
  return JSON.stringify(stableObject(value));
}

function normalizePackageNode(lock, dependencyName) {
  const directPath = `node_modules/${dependencyName}`;
  const record = lock.packages?.[directPath];
  if (record === undefined) {
    throw new Error(
      `critical dependency missing from lockfile: ${dependencyName}`,
    );
  }
  return Object.freeze({
    version: String(record.version ?? ""),
    integrity:
      record.integrity === undefined
        ? null
        : String(record.integrity),
    resolved:
      record.resolved === undefined
        ? null
        : String(record.resolved),
  });
}

export async function computeQualificationFingerprint(
  rootDirectory,
  policy,
) {
  const packageJson = JSON.parse(
    await readFile(
      path.join(rootDirectory, "package.json"),
      "utf8",
    ),
  );
  const lock = JSON.parse(
    await readFile(
      path.join(rootDirectory, "package-lock.json"),
      "utf8",
    ),
  );

  const dependencies = {};
  for (const name of policy.criticalDependencies) {
    dependencies[name] =
      normalizePackageNode(lock, name);
  }

  const assets = {};
  for (const relativePath of policy.criticalAssets) {
    const bytes = await readFile(
      path.join(rootDirectory, relativePath),
    );
    assets[relativePath] = Object.freeze({
      sha256: sha256Bytes(bytes),
      byteLength: bytes.byteLength,
    });
  }

  const policySemantics = {
    schemaVersion: policy.schemaVersion,
    policyId: policy.policyId,
    supportClaimRequiredGates:
      [...policy.supportClaimRequiredGates],
    releaseClaimRequiredGates:
      [...policy.releaseClaimRequiredGates],
    criticalDependencies:
      [...policy.criticalDependencies],
    criticalAssets:
      [...policy.criticalAssets],
  };
  const policyDigest = sha256Bytes(
    stableJson(policySemantics),
  );

  const fingerprint = {
    schemaVersion: REVALIDATION_SCHEMA_VERSION,
    policyId: policy.policyId,
    policyDigest,
    runtime: {
      nodeEngine:
        packageJson.engines?.node ?? null,
      npmEngine:
        packageJson.engines?.npm ?? null,
      packageManager:
        packageJson.packageManager ?? null,
    },
    dependencies,
    assets,
  };

  return Object.freeze({
    ...fingerprint,
    digest: sha256Bytes(stableJson(fingerprint)),
  });
}

export function diffQualificationFingerprints(
  previous,
  current,
) {
  const changed = [];

  if (previous.policyId !== current.policyId) {
    changed.push({
      kind: "policy",
      id: "policyId",
      before: previous.policyId,
      after: current.policyId,
    });
  }
  if (
    previous.policyDigest !== current.policyDigest
  ) {
    changed.push({
      kind: "policy",
      id: "policyDigest",
      before: previous.policyDigest ?? null,
      after: current.policyDigest ?? null,
    });
  }

  for (const key of [
    "nodeEngine",
    "npmEngine",
    "packageManager",
  ]) {
    const before = previous.runtime?.[key] ?? null;
    const after = current.runtime?.[key] ?? null;
    if (before !== after) {
      changed.push({
        kind: "runtime",
        id: key,
        before,
        after,
      });
    }
  }

  const dependencyNames = new Set([
    ...Object.keys(previous.dependencies ?? {}),
    ...Object.keys(current.dependencies ?? {}),
  ]);
  for (const name of [...dependencyNames].sort()) {
    const before =
      previous.dependencies?.[name] ?? null;
    const after =
      current.dependencies?.[name] ?? null;
    if (stableJson(before) !== stableJson(after)) {
      changed.push({
        kind: "dependency",
        id: name,
        before,
        after,
      });
    }
  }

  const assetNames = new Set([
    ...Object.keys(previous.assets ?? {}),
    ...Object.keys(current.assets ?? {}),
  ]);
  for (const name of [...assetNames].sort()) {
    const before =
      previous.assets?.[name] ?? null;
    const after =
      current.assets?.[name] ?? null;
    if (stableJson(before) !== stableJson(after)) {
      changed.push({
        kind: "asset",
        id: name,
        before,
        after,
      });
    }
  }

  return Object.freeze(changed);
}

export function gOutFinalReceiptFailure(receipt, candidate) {
  if (receipt?.status !== "FINAL_CANDIDATE_VERIFIED" ||
      receipt.evidenceClass !== "final-candidate" ||
      receipt.finalCandidateRerunRequired !== false ||
      receipt.worktreeDirty !== false ||
      receipt.commit !== candidate?.head ||
      receipt.sourceTree !== candidate?.sourceTree ||
      receipt.buildId !== candidate?.buildId ||
      receipt.expectedCandidate?.commit !== candidate?.head ||
      receipt.expectedCandidate?.buildId !== candidate?.buildId) {
    return "G-OUT final-candidate receipt is not bound to this clean package tree and build";
  }
  const userscript = Array.isArray(receipt.build)
    ? receipt.build.find((entry) => entry?.path === "dist/chatgpt-backup-manager.user.js")
    : null;
  if (!userscript || userscript.sha256 !== candidate?.userscriptSha256) {
    return "G-OUT final-candidate receipt is not bound to the current userscript hash";
  }
  return null;
}

export function readerScaleReceiptFailure(receipt, candidate) {
  if (receipt?.gate !== "G-READER-SCALE" ||
      receipt.status !== "GO" ||
      receipt.evidenceClass !== "acceptance" ||
      receipt.worktreeDirty !== false ||
      receipt.commit !== candidate?.head ||
      receipt.sourceTree !== candidate?.sourceTree ||
      receipt.buildId !== candidate?.buildId ||
      receipt.userscriptSha256 !== candidate?.userscriptSha256) {
    return "G-READER-SCALE receipt is not bound to this clean package tree and build";
  }
  return null;
}

export function evaluateRevalidation({
  previousFingerprint,
  currentFingerprint,
  claim,
  policy,
  freshPassedGates,
}) {
  if (claim !== "support" && claim !== "release") {
    throw new TypeError(
      "claim must be support or release",
    );
  }

  const requiredGates =
    claim === "support"
      ? policy.supportClaimRequiredGates
      : policy.releaseClaimRequiredGates;
  const fresh = new Set(freshPassedGates);
  const changedComponents =
    previousFingerprint === null
      ? Object.freeze([
          {
            kind: "baseline",
            id: "no-prior-evidence",
            before: null,
            after: currentFingerprint.digest,
          },
        ])
      : diffQualificationFingerprints(
          previousFingerprint,
          currentFingerprint,
        );

  const revalidationRequired =
    previousFingerprint === null ||
    previousFingerprint.digest !==
      currentFingerprint.digest ||
    changedComponents.length > 0;

  const missingFreshGates = revalidationRequired
    ? requiredGates.filter(
        (gate) => !fresh.has(gate),
      )
    : [];

  const state =
    missingFreshGates.length === 0
      ? "FRESH"
      : "STALE";

  return Object.freeze({
    schemaVersion: REVALIDATION_SCHEMA_VERSION,
    authority: "T054",
    policyId: policy.policyId,
    claim,
    state,
    releaseOrSupportClaimAllowed:
      state === "FRESH",
    currentFingerprintDigest:
      currentFingerprint.digest,
    previousFingerprintDigest:
      previousFingerprint?.digest ?? null,
    revalidationRequired,
    changedComponents,
    requiredGates: Object.freeze([
      ...requiredGates,
    ]),
    freshPassedGates: Object.freeze([
      ...freshPassedGates,
    ]),
    missingFreshGates: Object.freeze(
      missingFreshGates,
    ),
  });
}
