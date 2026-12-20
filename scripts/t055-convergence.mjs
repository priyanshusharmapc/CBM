import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  normalizeSha256,
  suiteBSupportClaimFailure,
} from "./t049-release-evidence.mjs";
import {
  computeQualificationFingerprint,
  gOutFinalReceiptFailure,
  readerScaleReceiptFailure,
  stableJson,
} from "./qualification-revalidation-core.mjs";

const root = process.cwd();
const reportDirectory = "test-results/convergence/t055";
const finalReportName = "final-candidate-convergence";
const blockerPolicyPath = "qualification/t055-release-blockers.json";
const observationRole = "github-blocker-observation";
const ownerLiveEvidenceRole = "owner-live-qualification";
const releaseReceiptPaths = {
  "G-OUT": "test-results/g-out/final-candidate-receipt.json",
  "G-READER-SCALE": "test-results/g-reader-scale/receipt.json",
};
const releaseReceiptGates = ["G-OUT", "G-READER-SCALE"];
const gitObjectId = /^[a-f0-9]{40}$/u;
const maxObservationAgeMs = 24 * 60 * 60 * 1000;
const expectedRequirementCount = 207;
const canonicalGovernanceSources = {
  requirementRegistry: {
    documentId: "1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0",
    revisionId: "AHj4eMR5WjbUhdtxfrepv7Q0z0wVd3yApVrNfI_kvTvolAeIfi9RVYGK5WSMdubJVIvWGSbsGyLDrmK31A3_z7eyv3rA70uEBQcojUKtFaY",
  },
  taskGraph: {
    documentId: "1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg",
    revisionId: "AHj4eMSdhD8MURHBmDmrH1SiSuWsUnOnvZpjDl9d30p2odrGM3Gzly46pvjHcM2ejODeW_xcd2",
  },
  conversationOutputs: {
    documentId: "1_BLt157K5-UxaLGE_LOytgW0AfnRu9Wgmo9QH9NnoXs",
    revisionId: "AHj4eMQMExhzGjB093vYRlSxhUoAurU8EZXd4XNeXnKEkkX2DAUqFU9_pbk3KvwIU6y8x8ESrHPF8MiHS1scfnGBnh-V2cRi8qC1_j1Lafk",
  },
};
const addedRequirementOwners = {
  "REQ-OUT-028": "T032",
  "REQ-OUT-029": "T033",
  "REQ-OUT-030": "T031",
  "REQ-OUT-031": "T031",
  "REQ-OUT-032": "T033",
  "REQ-OUT-033": "T032",
  "REQ-OUT-034": "T037",
  "REQ-OUT-035": "T034",
  "REQ-OUT-036": "T039",
};
// PR 119 and its historical CI receipts refer to this earlier task-graph revision.
const historicalAcceptanceTaskGraphRevision =
  "ANLCKQlQeFtt2JWQK-4R_dL0nAbsb4wNOzK-P0KufCYRtCHF60GMcgX2M28UnhVAC1_7oiks37JKtRutQyOe4ki0WnnQCMLWGTochbSeyS0";

async function readJson(relativePath) {
  return JSON.parse(
    await readFile(
      path.join(root, relativePath),
      "utf8",
    ),
  );
}

function git(args) {
  const result = spawnSync(
    "git",
    args,
    {
      cwd: root,
      encoding: "utf8",
    },
  );
  if (
    result.error !== undefined ||
    result.status !== 0
  ) {
    throw new Error(
      `T055 Git command failed: git ${args.join(" ")}`,
    );
  }
  return result.stdout.trim();
}

function sha256(bytes) {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

export function userscriptHashMatches(
  currentSha256,
  evidenceSha256,
) {
  const current = normalizeSha256(
    currentSha256,
  );
  const evidence = normalizeSha256(
    evidenceSha256,
  );
  return (
    current !== null &&
    current === evidence
  );
}

export function fingerprintDigestMatches(
  recomputedDigest,
  storedDigests,
) {
  if (
    typeof recomputedDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(
      recomputedDigest,
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(storedDigests) ||
    storedDigests.length === 0
  ) {
    return false;
  }
  return storedDigests.every(
    (digest) => digest === recomputedDigest,
  );
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, required, optional = []) {
  if (!isPlainObject(value)) return false;
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key)) &&
    keys.every((key) => allowed.has(key));
}

function normalizedReceiptBindings(value) {
  if (!isPlainObject(value)) return null;
  const gOutSha256 = normalizeSha256(value.gOutSha256);
  const readerScaleSha256 = normalizeSha256(value.readerScaleSha256);
  if (gOutSha256 === null || readerScaleSha256 === null) return null;
  return { gOutSha256, readerScaleSha256 };
}

function sameReceiptBindings(left, right) {
  return left !== null && right !== null &&
    left.gOutSha256 === right.gOutSha256 &&
    left.readerScaleSha256 === right.readerScaleSha256;
}

const t054ReleaseGates = ["PRODUCTION_ENTRYPOINT", ...releaseReceiptGates];
const userscriptAssetPath = "dist/chatgpt-backup-manager.user.js";

function t054ReleaseStateFailure(releaseFreshness, releaseEvidence) {
  if (releaseFreshness?.claim !== "release" ||
      releaseFreshness.state !== "FRESH" ||
      releaseFreshness.releaseOrSupportClaimAllowed !== true) {
    return "T054 release state is not a FRESH release claim";
  }
  const requiredGates = releaseFreshness.requiredGates;
  if (!Array.isArray(requiredGates) ||
      !t054ReleaseGates.every((gate) => requiredGates.includes(gate))) {
    return "T054 release requiredGates must include PRODUCTION_ENTRYPOINT, G-OUT and G-READER-SCALE";
  }
  const freshPassedGates = releaseFreshness.freshPassedGates;
  if (!Array.isArray(freshPassedGates) ||
      !t054ReleaseGates.every((gate) => freshPassedGates.includes(gate))) {
    return "T054 release freshPassedGates must include PRODUCTION_ENTRYPOINT, G-OUT and G-READER-SCALE";
  }
  if (typeof releaseFreshness.currentFingerprintDigest !== "string" ||
      releaseEvidence?.qualification?.dependencyRevalidation?.fingerprint !==
        releaseFreshness.currentFingerprintDigest) {
    return "T049 release evidence does not carry the T054 fingerprint";
  }
  return null;
}

function t054ReleaseReceiptInputsFailure(releaseFreshness, releaseEvidence) {
  const requiredGates = releaseFreshness?.requiredGates;
  if (!Array.isArray(requiredGates) ||
      !releaseReceiptGates.every((gate) => requiredGates.includes(gate))) {
    return "T054 release requiredGates must include G-OUT and G-READER-SCALE";
  }
  const freshPassedGates = releaseFreshness?.freshPassedGates;
  if (!Array.isArray(freshPassedGates) ||
      !releaseReceiptGates.every((gate) => freshPassedGates.includes(gate))) {
    return "T054 release freshPassedGates must include G-OUT and G-READER-SCALE";
  }
  const t054Bindings = normalizedReceiptBindings(releaseFreshness?.receiptBindings);
  if (t054Bindings === null) {
    return "T054 release report is missing valid G-OUT and G-READER-SCALE receiptBindings";
  }
  const t049Bindings = normalizedReceiptBindings(
    releaseEvidence?.qualification?.dependencyRevalidation?.receiptBindings,
  );
  if (!sameReceiptBindings(t054Bindings, t049Bindings)) {
    return "T049 release evidence does not carry the T054 receipt bindings";
  }
  return null;
}

function releaseReceiptCandidateFailure(receipts, candidate) {
  if (receipts === null || candidate === null) {
    return "T055 cannot validate release receipts against the current candidate";
  }
  return gOutFinalReceiptFailure(receipts["G-OUT"], candidate) ??
    readerScaleReceiptFailure(receipts["G-READER-SCALE"], candidate);
}

async function readCurrentReleaseCandidate() {
  const head = git(["rev-parse", "HEAD"]);
  const sourceTree = git(["rev-parse", "HEAD:./"]);
  if (!gitObjectId.test(head) || !gitObjectId.test(sourceTree)) {
    throw new Error("T055 cannot resolve candidate Git identity");
  }
  let userscriptBytes;
  try {
    userscriptBytes = await readFile(path.join(root, userscriptAssetPath));
  } catch {
    throw new Error("T055 cannot read the current userscript");
  }
  const buildId = /\bPRODUCT_BUILD_ID\s*=\s*(?:true\s*\?\s*)?["']([^"']+)["']/u
    .exec(userscriptBytes.toString())?.[1];
  if (!buildId) throw new Error("T055 cannot resolve candidate userscript build id");
  return {
    head,
    sourceTree,
    buildId,
    userscriptSha256: sha256(userscriptBytes),
  };
}

async function readReleaseReceipts() {
  const hashes = {};
  const receipts = {};
  for (const [gate, relativePath] of Object.entries(releaseReceiptPaths)) {
    try {
      const bytes = await readFile(path.join(root, relativePath));
      hashes[gate === "G-OUT" ? "gOutSha256" : "readerScaleSha256"] = sha256(bytes);
      receipts[gate] = JSON.parse(bytes.toString("utf8"));
    } catch {
      return {
        hashes: null,
        receipts: null,
        error: `T055 cannot read the ${gate} release receipt`,
      };
    }
  }
  return { hashes, receipts, error: null };
}

const ownerLiveRequiredKeys = [
  "schemaVersion",
  "gate",
  "status",
  "exactSource",
  "runModes",
  "credentialsPersisted",
  "conversationBodiesPersistedInEvidence",
  "protectiveMeasureBypass",
];
const ownerLiveOptionalKeys = [
  "successState",
  "canonicalCounts",
  "archiveVerification",
  "httpStatusClassSummary",
  "notes",
];

export function trackedOwnerLiveIsSentinel(record) {
  return hasExactKeys(record, ownerLiveRequiredKeys, ownerLiveOptionalKeys) &&
    record.schemaVersion === 1 &&
    record.gate === "OWNER_AUTHORIZED_SIGNED_IN_LIVE_BACKUP" &&
    record.status === "PENDING_OWNER_QUALIFICATION" &&
    hasExactKeys(record.exactSource, ["gitRevision", "userscriptSha256"]) &&
    record.exactSource.gitRevision === null &&
    record.exactSource.userscriptSha256 === null &&
    hasExactKeys(record.runModes, ["currentThread", "incrementalSync", "fullExport"]) &&
    record.runModes.currentThread === "PENDING" &&
    record.runModes.incrementalSync === "PENDING" &&
    record.runModes.fullExport === "PENDING" &&
    record.successState === null &&
    record.canonicalCounts === null &&
    record.archiveVerification === null &&
    record.httpStatusClassSummary === null &&
    record.credentialsPersisted === false &&
    record.conversationBodiesPersistedInEvidence === false &&
    record.protectiveMeasureBypass === false;
}

export function ownerLiveEvidenceFailure(record, candidate) {
  if (!hasExactKeys(record, ownerLiveRequiredKeys, ownerLiveOptionalKeys)) {
    return "owner live evidence has missing or unsupported fields";
  }
  if (record.schemaVersion !== 1 ||
      record.gate !== "OWNER_AUTHORIZED_SIGNED_IN_LIVE_BACKUP" ||
      record.status !== "PASS") {
    return "owner live evidence schema, gate, or status is not a PASS record";
  }
  if (!hasExactKeys(record.exactSource, ["gitRevision", "userscriptSha256"]) ||
      record.exactSource.gitRevision !== candidate.head ||
      record.exactSource.userscriptSha256 !== candidate.userscriptSha256) {
    return "owner live evidence is not bound to the exact candidate and userscript";
  }
  if (!hasExactKeys(record.runModes, ["currentThread", "incrementalSync", "fullExport"]) ||
      record.runModes.currentThread !== "PASS" ||
      record.runModes.incrementalSync !== "PASS" ||
      record.runModes.fullExport !== "PASS") {
    return "owner live evidence does not pass all three run modes";
  }
  if (record.successState !== "PASS") {
    return "owner live evidence success state is not PASS";
  }
  if (record.credentialsPersisted !== false ||
      record.conversationBodiesPersistedInEvidence !== false ||
      record.protectiveMeasureBypass !== false) {
    return "owner live evidence is not sanitized and bypass-free";
  }
  if (record.notes !== undefined && typeof record.notes !== "string") {
    return "owner live evidence notes are invalid";
  }
  const canonicalCounts = record.canonicalCounts;
  if (!isPlainObject(canonicalCounts)) {
    return "owner live evidence is missing canonicalCounts";
  }
  const countKeys = ["selected", "completed", "committed", "unchanged", "failed"];
  if (!countKeys.every((key) => Number.isSafeInteger(canonicalCounts[key]) && canonicalCounts[key] >= 0)) {
    return "owner live canonicalCounts are invalid";
  }
  if (canonicalCounts.selected < 1 ||
      canonicalCounts.completed !== canonicalCounts.selected ||
      canonicalCounts.failed !== 0 ||
      canonicalCounts.committed + canonicalCounts.unchanged !== canonicalCounts.completed) {
    return "owner live canonicalCounts are inconsistent with the owner runbook";
  }
  if (!isPlainObject(record.archiveVerification) ||
      record.archiveVerification.status !== "PASS") {
    return "owner live archive verification is not PASS";
  }
  if (!isPlainObject(record.httpStatusClassSummary) ||
      Object.keys(record.httpStatusClassSummary).length === 0) {
    return "owner live evidence is missing httpStatusClassSummary";
  }
  const httpStatusClasses = new Set(["1xx", "2xx", "3xx", "4xx", "5xx"]);
  if (Object.keys(record.httpStatusClassSummary).some((key) => !httpStatusClasses.has(key)) ||
      Object.values(record.httpStatusClassSummary).some(
        (value) => !Number.isSafeInteger(value) || value < 0,
      )) {
    return "owner live HTTP status-class summary is invalid";
  }
  return null;
}

export function blockerObservationFailure(observation, candidate, now = Date.now()) {
  if (
    observation?.schemaVersion !== 1 ||
    observation.repository !== candidate.repository ||
    observation.query !== `repo:${candidate.repository} is:issue is:open` ||
    typeof observation.observer !== "string" || !observation.observer.trim() ||
    !Array.isArray(observation.openIssues) ||
    !Array.isArray(observation.openP0P1Issues) ||
    !Array.isArray(observation.openCorrectnessBlockers) ||
    observation.resultCount !== observation.openIssues.length
  ) {
    return "invalid blocker observation metadata or issue count";
  }
  const payload = observation.responsePayload;
  if (!Array.isArray(payload?.issues) || payload.issues.length !== observation.resultCount ||
      payload.incomplete_results === true ||
      [payload.total_count, payload.totalCount].some((count) => count !== undefined && count !== observation.resultCount) ||
      observation.responseSha256 !== sha256(stableJson(payload))) {
    return "blocker observation response payload is incomplete or has a mismatched SHA-256";
  }
  const projectedIssues = payload.issues.map((issue) => ({
    number: issue?.number ?? null,
    title: issue?.title ?? null,
    labels: Array.isArray(issue?.labels)
      ? issue.labels.map((label) => typeof label === "string" ? label : label?.name ?? null)
      : null,
  }));
  if (stableJson(projectedIssues) !== stableJson(observation.openIssues)) {
    return "blocker observation issue list differs from the response payload";
  }
  if (observation.candidateCommit !== candidate.head ||
      observation.candidateSourceTree !== candidate.sourceTree) {
    return "blocker observation does not match the candidate root commit and source tree";
  }

  const timestamp = observation.observedAtUtc;
  const observed = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(observed) ||
      ![new Date(observed).toISOString(), new Date(observed).toISOString().replace(".000Z", "Z")].includes(timestamp)) {
    return "blocker observation timestamp must be ISO 8601 UTC";
  }
  if (observed < candidate.committedAtMs || observed > now || now - observed > maxObservationAgeMs) {
    return "blocker observation must be at or after the candidate commit, within 24 hours, and no later than now";
  }
  if (observation.openP0P1Issues.length || observation.openCorrectnessBlockers.length) {
    return "blocker observation contains classified open P0/P1 or correctness blockers";
  }

  const issueNumbers = new Set();
  for (const issue of observation.openIssues) {
    if (!Number.isSafeInteger(issue?.number) || issue.number < 1 || issueNumbers.has(issue.number) ||
        typeof issue.title !== "string" || !issue.title.trim() ||
        !Array.isArray(issue.labels) || issue.labels.some((label) => typeof label !== "string" || !label.trim())) {
      return "invalid or duplicate blocker observation issue";
    }
    issueNumbers.add(issue.number);
    if (issue.labels.some((label) => /\b(?:p[01]|correctness)\b/iu.test(label.replaceAll("_", "-")))) {
      return `open P0/P1 or correctness blocker: #${issue.number}`;
    }
  }
  return null;
}

function requireCleanCandidate(expectedHead) {
  const head = git(["rev-parse", "HEAD"]);
  if (head !== expectedHead) throw new Error("T055 candidate root commit does not match HEAD");
  if (git(["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"])) {
    throw new Error("T055 final-candidate mode requires a clean worktree");
  }
  return head;
}

function isOutside(checkout, file) {
  const relative = path.relative(checkout, file);
  return relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative);
}

async function readCandidateObservation(expectedHead, observationPath, blockers) {
  const head = requireCleanCandidate(expectedHead);
  const sourceTree = git(["rev-parse", "HEAD:./"]);
  const committedAtMs = Number(git(["show", "-s", "--format=%ct", head])) * 1000;
  if (!gitObjectId.test(sourceTree) || git(["cat-file", "-t", sourceTree]) !== "tree" || !Number.isFinite(committedAtMs)) {
    throw new Error("T055 cannot resolve candidate source tree and commit time");
  }
  const checkout = await realpath(git(["rev-parse", "--show-toplevel"]));
  const suppliedPath = path.resolve(observationPath);
  const resolvedPath = await realpath(suppliedPath);
  if (!isOutside(checkout, suppliedPath) || !isOutside(checkout, resolvedPath) ||
      !(await stat(resolvedPath)).isFile()) {
    throw new Error("T055 blocker observation must be a file outside the checkout");
  }
  const bytes = await readFile(resolvedPath);
  const observation = JSON.parse(bytes.toString("utf8"));
  const failure = blockerObservationFailure(observation, {
    head, sourceTree, committedAtMs, repository: blockers.repository,
  });
  if (failure) throw new Error(`T055 ${failure}`);
  return {
    head,
    sourceTree,
    evidence: {
      role: observationRole,
      path: resolvedPath,
      sha256: sha256(bytes),
      observedAtUtc: observation.observedAtUtc,
      responseSha256: observation.responseSha256,
    },
  };
}

async function readOwnerLiveEvidence(evidencePath, head, userscriptSha256) {
  if (typeof evidencePath !== "string" || !path.isAbsolute(evidencePath)) {
    throw new Error("T055 owner live evidence path must be absolute");
  }
  const checkout = await realpath(git(["rev-parse", "--show-toplevel"]));
  const suppliedPath = path.resolve(evidencePath);
  let resolvedPath;
  try {
    resolvedPath = await realpath(suppliedPath);
  } catch {
    throw new Error("T055 owner live evidence must be a readable file outside the checkout");
  }
  if (!isOutside(checkout, suppliedPath) || !isOutside(checkout, resolvedPath)) {
    throw new Error("T055 owner live evidence must be a file outside the checkout");
  }
  let fileStat;
  try {
    fileStat = await stat(resolvedPath);
  } catch {
    throw new Error("T055 owner live evidence must be a readable file outside the checkout");
  }
  if (!fileStat.isFile()) {
    throw new Error("T055 owner live evidence must be a file outside the checkout");
  }
  let bytes;
  try {
    bytes = await readFile(resolvedPath);
  } catch {
    throw new Error("T055 owner live evidence must be a readable file outside the checkout");
  }
  let record;
  try {
    record = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("T055 owner live evidence is not valid JSON");
  }
  const failure = ownerLiveEvidenceFailure(record, { head, userscriptSha256 });
  if (failure) throw new Error(`T055 ${failure}`);
  return {
    record,
    evidence: {
      role: ownerLiveEvidenceRole,
      sha256: sha256(bytes),
      gitRevision: record.exactSource.gitRevision,
      userscriptSha256: record.exactSource.userscriptSha256,
    },
  };
}

function blockerPolicyPasses(blockers) {
  return blockers?.schemaVersion === 1 &&
    blockers.task === "T055" &&
    typeof blockers.repository === "string" && Boolean(blockers.repository.trim()) &&
    Array.isArray(blockers.openP0P1Issues) && blockers.openP0P1Issues.length === 0 &&
    Array.isArray(blockers.openCorrectnessBlockers) && blockers.openCorrectnessBlockers.length === 0;
}

function parseMode(args) {
  const usage = "Usage: node scripts/t055-convergence.mjs [--final-candidate|--verify-final-candidate <commit> --blocker-observation <absolute path>] [--owner-live-evidence <absolute path>]";
  if (args.length === 0) {
    return {
      evidenceMode: "INTEGRATION",
      expectedHead: null,
      observationPath: null,
      ownerLiveEvidencePath: null,
      verify: false,
    };
  }
  let evidenceMode = "INTEGRATION";
  let expectedHead = null;
  let observationPath = null;
  let ownerLiveEvidencePath = null;
  let verify = false;
  let index = 0;
  if (args[0] === "--final-candidate" || args[0] === "--verify-final-candidate") {
    verify = args[0] === "--verify-final-candidate";
    evidenceMode = "FINAL_CANDIDATE";
    expectedHead = args[1];
    if (!gitObjectId.test(expectedHead ?? "")) throw new Error(usage);
    index = 2;
  }
  while (index < args.length) {
    const flag = args[index];
    const value = args[index + 1];
    if (flag === "--blocker-observation" && observationPath === null &&
        typeof value === "string" && path.isAbsolute(value)) {
      observationPath = value;
      index += 2;
    } else if (flag === "--owner-live-evidence" && ownerLiveEvidencePath === null &&
        typeof value === "string" && path.isAbsolute(value)) {
      ownerLiveEvidencePath = value;
      index += 2;
    } else {
      throw new Error(usage);
    }
  }
  if (evidenceMode === "FINAL_CANDIDATE") {
    if (observationPath === null) throw new Error(usage);
  } else if (observationPath !== null) {
    throw new Error(usage);
  }
  return {
    evidenceMode,
    expectedHead,
    observationPath,
    ownerLiveEvidencePath,
    verify,
  };
}

async function verifyFinalCandidate({
  expectedHead,
  observationPath,
  ownerLiveEvidencePath,
}) {
  requireCleanCandidate(expectedHead);
  const bytes = await readFile(path.join(root, reportDirectory, finalReportName + ".json"));
  const report = JSON.parse(bytes.toString("utf8"));
  if (report.evidenceMode !== "FINAL_CANDIDATE") {
    throw new Error("T055 release verification requires FINAL_CANDIDATE evidence");
  }
  const blockers = await readJson(blockerPolicyPath);
  const candidate = await readCandidateObservation(expectedHead, observationPath, blockers);
  const releaseFreshness = await readJson("test-results/revalidation/t054-release-status.json");
  const releaseEvidence = await readJson("test-results/release/t049/release-evidence.json");
  const releaseStateFailure = t054ReleaseStateFailure(releaseFreshness, releaseEvidence);
  if (releaseStateFailure !== null) {
    throw new Error(`T055 ${releaseStateFailure}`);
  }
  const releaseReceiptInputsFailure = t054ReleaseReceiptInputsFailure(releaseFreshness, releaseEvidence);
  if (releaseReceiptInputsFailure !== null) {
    throw new Error(`T055 ${releaseReceiptInputsFailure}`);
  }
  const t054ReceiptBindings = normalizedReceiptBindings(releaseFreshness.receiptBindings);
  const reportReceiptBindings = normalizedReceiptBindings(report.t054ReceiptBindings);
  const reportReceiptHashes = normalizedReceiptBindings(report.releaseReceiptSha256);
  if (!sameReceiptBindings(reportReceiptBindings, t054ReceiptBindings) ||
      !sameReceiptBindings(reportReceiptHashes, t054ReceiptBindings)) {
    throw new Error("T055 final report does not carry the T054 receipt bindings and observed receipt hashes");
  }
  const releaseReceiptObservation = await readReleaseReceipts();
  if (releaseReceiptObservation.error !== null ||
      !sameReceiptBindings(releaseReceiptObservation.hashes, t054ReceiptBindings)) {
    throw new Error("T055 final G-OUT and G-READER-SCALE receipts do not match the T054 receipt bindings");
  }
  let releaseCandidate;
  try {
    releaseCandidate = await readCurrentReleaseCandidate();
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : String(error));
  }
  const releaseCandidateFailure = releaseReceiptCandidateFailure(
    releaseReceiptObservation.receipts,
    releaseCandidate,
  );
  if (releaseCandidateFailure !== null) {
    throw new Error(`T055 ${releaseCandidateFailure}`);
  }
  const sidecar = await readFile(path.join(root, reportDirectory, finalReportName + ".sha256"), "utf8");
  const externalEvidence = Array.isArray(report.externalEvidence) ? report.externalEvidence : [];
  const [evidence] = externalEvidence;
  const ownerEntries = externalEvidence.filter((entry) => entry?.role === ownerLiveEvidenceRole);
  const ready = report.releaseDecision === "PRIVATE_INTERNAL_RELEASE_READY";
  const pending = report.releaseDecision === "LIVE_BACKUP_RESTORATION_IN_PROGRESS";
  let ownerLive = null;
  if (ready) {
    if (ownerLiveEvidencePath === null) {
      throw new Error("T055 release-ready verification requires --owner-live-evidence");
    }
    const userscriptSha256 = sha256(await readFile(path.join(root, "dist/chatgpt-backup-manager.user.js")));
    ownerLive = await readOwnerLiveEvidence(ownerLiveEvidencePath, candidate.head, userscriptSha256);
    const [ownerEntry] = ownerEntries;
    if (ownerEntries.length !== 1 ||
        ownerEntry.sha256 !== ownerLive.evidence.sha256 ||
        ownerEntry.gitRevision !== candidate.head ||
        ownerEntry.userscriptSha256 !== userscriptSha256 ||
        report.ownerLiveQualification?.readinessGateSatisfied !== true) {
      throw new Error("T055 owner live evidence does not match the release-ready report");
    }
  } else if (pending) {
    if (ownerLiveEvidencePath !== null || ownerEntries.length !== 0 ||
        report.ownerLiveQualification?.readinessGateSatisfied !== false) {
      throw new Error("T055 pending owner qualification must not carry owner live evidence");
    }
  } else {
    throw new Error("T055 final report has an invalid release decision");
  }
  if (!blockerPolicyPasses(blockers) || report.task !== "T055" || report.schemaVersion !== 1 ||
      report.status !== "PASS" || !Array.isArray(report.failedCheckIds) || report.failedCheckIds.length !== 0 ||
      report.exactGitRevision !== candidate.head || report.exactSourceTree !== candidate.sourceTree ||
      report.blockerObservation !== "VERIFIED" ||
      externalEvidence.length !== 1 + ownerEntries.length ||
      evidence?.role !== candidate.evidence.role || evidence.sha256 !== candidate.evidence.sha256 ||
      evidence.observedAtUtc !== candidate.evidence.observedAtUtc ||
      evidence.responseSha256 !== candidate.evidence.responseSha256 ||
      sidecar.trim() !== sha256(bytes) + `  ${finalReportName}.json`) {
    throw new Error("T055 final report, sidecar, or blocker observation does not match candidate evidence");
  }
  const endCandidate = await readCandidateObservation(expectedHead, observationPath, blockers);
  if (endCandidate.evidence.path !== candidate.evidence.path ||
      endCandidate.evidence.sha256 !== candidate.evidence.sha256) {
    throw new Error("T055 blocker observation changed during verification");
  }
  if (ownerLive) {
    const userscriptSha256 = sha256(await readFile(path.join(root, "dist/chatgpt-backup-manager.user.js")));
    const endOwnerLive = await readOwnerLiveEvidence(ownerLiveEvidencePath, candidate.head, userscriptSha256);
    if (endOwnerLive.evidence.sha256 !== ownerLive.evidence.sha256) {
      throw new Error("T055 owner live evidence changed during verification");
    }
  }
  const endReleaseReceipts = await readReleaseReceipts();
  if (endReleaseReceipts.error !== null ||
      !sameReceiptBindings(endReleaseReceipts.hashes, releaseReceiptObservation.hashes)) {
    throw new Error("T055 release receipts changed during verification");
  }
  requireCleanCandidate(expectedHead);
  console.log(`T055 FINAL_CANDIDATE evidence verified for ${candidate.head}`);
}

export function collectConvergenceHashGateFailures(
  input,
) {
  const failures = [];
  if (
    typeof input.userscriptError ===
      "string" ||
    !userscriptHashMatches(
      input.currentUserscriptSha256,
      input.evidenceUserscriptSha256,
    )
  ) {
    failures.push({
      id: "userscript-hash-current",
      detail:
        typeof input.userscriptError ===
          "string"
          ? input.userscriptError
          : "current userscript hash differs from exactSource.userscript.sha256",
    });
  }
  const suiteBFailure =
    suiteBSupportClaimFailure(
      input.suiteB,
      input.claimedCombinations,
      input.currentUserscriptSha256,
    );
  if (suiteBFailure !== null) {
    failures.push({
      id: "suite-b-hash-bound",
      detail: suiteBFailure,
    });
  }
  if (
    typeof input.fingerprintError ===
      "string" ||
    !fingerprintDigestMatches(
      input.recomputedFingerprintDigest,
      [
        input.storedFingerprintDigest,
        input.evidenceFingerprintDigest,
      ],
    )
  ) {
    failures.push({
      id: "t054-fingerprint-recomputed",
      detail:
        typeof input.fingerprintError ===
          "string"
          ? input.fingerprintError
          : "recomputed T054 fingerprint differs from the stored digest",
    });
  }
  return failures;
}

function invokedDirectly() {
  return (
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) ===
      path.resolve(
        fileURLToPath(import.meta.url),
      )
  );
}

const checks = [];
function check(id, condition, detail) {
  checks.push({
    id,
    pass: Boolean(condition),
    detail,
  });
}

async function main({
  evidenceMode,
  expectedHead,
  observationPath,
  ownerLiveEvidencePath,
}) {
  const finalCandidate = evidenceMode === "FINAL_CANDIDATE";
  const head = finalCandidate ? requireCleanCandidate(expectedHead) : git(["rev-parse", "HEAD"]);
  const blockers = await readJson(blockerPolicyPath);
  const candidate = finalCandidate
    ? await readCandidateObservation(expectedHead, observationPath, blockers)
    : null;
  const [
    closure,
    taskAcceptance,
    releaseEvidence,
    releaseFreshness,
    suiteB,
    ownerLiveQualification,
  ] = await Promise.all([
    readJson(
      "qualification/t055-requirement-closure-snapshot.json",
    ),
    readJson(
      "qualification/t055-task-acceptance-snapshot.json",
    ),
    readJson(
      "test-results/release/t049/release-evidence.json",
    ),
    readJson(
      "test-results/revalidation/t054-release-status.json",
    ),
    readJson(
      "test-results/suite-b/t048-suite-b-matrix.json",
    ),
    readJson(
      "qualification/owner-live-qualification.json",
    ),
  ]);

  const releaseProcessText =
    await readFile(
      path.join(
        root,
        "docs/RELEASE_PROCESS.md",
      ),
      "utf8",
    );

  let currentUserscriptSha256 = null;
  let userscriptError = null;
  try {
    currentUserscriptSha256 = sha256(
      await readFile(
        path.join(
          root,
          "dist/chatgpt-backup-manager.user.js",
        ),
      ),
    );
  } catch (error) {
    userscriptError =
      error instanceof Error
        ? error.message
        : String(error);
  }
  let recomputedFingerprintDigest = null;
  let fingerprintError = null;
  try {
    const policy = await readJson(
      "qualification/revalidation-policy.json",
    );
    recomputedFingerprintDigest = (
      await computeQualificationFingerprint(
        root,
        policy,
      )
    ).digest;
  } catch (error) {
    fingerprintError =
      error instanceof Error
        ? error.message
        : String(error);
  }
  const hashGateFailures =
    collectConvergenceHashGateFailures({
      suiteB,
      claimedCombinations:
        releaseEvidence.qualification
          ?.suiteB
          ?.claimedCombinations,
      currentUserscriptSha256,
      evidenceUserscriptSha256:
        releaseEvidence.exactSource
          ?.userscript
          ?.sha256,
      userscriptError,
      recomputedFingerprintDigest,
      storedFingerprintDigest:
        releaseFreshness.currentFingerprintDigest,
      evidenceFingerprintDigest:
        releaseEvidence.qualification
          ?.dependencyRevalidation
          ?.fingerprint,
      fingerprintError,
    });

  const t054ReceiptBindings = normalizedReceiptBindings(
    releaseFreshness.receiptBindings,
  );
  const releaseReceiptInputsFailure = t054ReleaseReceiptInputsFailure(
    releaseFreshness,
    releaseEvidence,
  );
  const releaseReceiptObservation = await readReleaseReceipts();
  const releaseReceiptsCurrent =
    releaseReceiptObservation.error === null &&
    sameReceiptBindings(
      releaseReceiptObservation.hashes,
      t054ReceiptBindings,
    );
  const releaseStateFailure = t054ReleaseStateFailure(
    releaseFreshness,
    releaseEvidence,
  );
  let releaseCandidate = null;
  let releaseCandidateError = null;
  try {
    releaseCandidate = await readCurrentReleaseCandidate();
  } catch (error) {
    releaseCandidateError =
      error instanceof Error ? error.message : String(error);
  }
  const releaseCandidateFailure =
    releaseReceiptObservation.error !== null
      ? releaseReceiptObservation.error
      : releaseCandidateError ??
        releaseReceiptCandidateFailure(
          releaseReceiptObservation.receipts,
          releaseCandidate,
        );

  let ownerLiveEvidence = null;
  let ownerLiveEvidenceError = null;
  if (ownerLiveEvidencePath !== null) {
    try {
      ownerLiveEvidence = await readOwnerLiveEvidence(
        ownerLiveEvidencePath,
        head,
        currentUserscriptSha256,
      );
    } catch (error) {
      ownerLiveEvidenceError =
        error instanceof Error ? error.message : String(error);
    }
  }

  const requirementIds =
    closure.requirements.map(
      (entry) => entry.id,
    );
  const requirementSet =
    new Set(requirementIds);
  const taskIds =
    closure.tasks.map(
      (entry) => entry.id,
    );
  const taskSet = new Set(taskIds);

  const primaryOwners = new Map();
  let duplicatePrimary = 0;
  for (const task of closure.tasks) {
    for (const requirement of task.primary) {
      if (primaryOwners.has(requirement)) {
        duplicatePrimary += 1;
      } else {
        primaryOwners.set(
          requirement,
          task.id,
        );
      }
    }
  }
  const uncovered =
    requirementIds.filter(
      (id) => !primaryOwners.has(id),
    );
  const unknownPrimary =
    [...primaryOwners.keys()].filter(
      (id) => !requirementSet.has(id),
    );
  const ownerMismatches = closure.requirements.filter(
    ({ id, primaryTask }) => primaryOwners.get(id) !== primaryTask,
  );
  const addedStableRequirements = closure.addedStableRequirements;
  const addedIds = new Set(
    addedStableRequirements?.map(({ id }) => id),
  );

  check(
    "canonical-requirement-count",
    closure.requirementCount === expectedRequirementCount &&
      requirementIds.length === expectedRequirementCount &&
      requirementSet.size === expectedRequirementCount,
    `requirementCount=${String(closure.requirementCount)} unique=${String(requirementSet.size)}`,
  );
  check(
    "canonical-task-count",
    closure.taskCount === 57 &&
      taskIds.length === 57 &&
      taskSet.size === 57,
    `taskCount=${String(closure.taskCount)} unique=${String(taskSet.size)}`,
  );
  check(
    "primary-coverage-fixpoint",
    primaryOwners.size === expectedRequirementCount &&
      closure.requirementPrimaryCoverageCount === primaryOwners.size &&
      closure.duplicatePrimaryCoverageCount === duplicatePrimary &&
      closure.uncoveredRequirementCount === uncovered.length &&
      duplicatePrimary === 0 &&
      uncovered.length === 0 &&
      unknownPrimary.length === 0 &&
      ownerMismatches.length === 0,
    `primary=${String(primaryOwners.size)} duplicate=${String(duplicatePrimary)} uncovered=${String(uncovered.length)} unknown=${String(unknownPrimary.length)} ownerMismatches=${ownerMismatches.map(({ id }) => id).join(",") || "none"}`,
  );
  check(
    "added-stable-requirement-definitions",
    addedStableRequirements?.length === Object.keys(addedRequirementOwners).length &&
      addedIds.size === addedStableRequirements.length &&
      Object.entries(addedRequirementOwners).every(
        ([id, owner]) => addedIds.has(id) && primaryOwners.get(id) === owner,
      ) &&
      addedStableRequirements.every(
        ({ definition }) => typeof definition === "string" && definition.trim().length > 0,
      ),
    `recorded additions=${[...addedIds].join(",") || "none"}`,
  );
  check(
    "canonical-governance-source-identities",
    Object.entries(canonicalGovernanceSources).every(
      ([name, { documentId, revisionId }]) =>
        closure.canonicalSources?.[name]?.documentId === documentId &&
        closure.canonicalSources?.[name]?.revisionId === revisionId,
    ),
    "Drive authority IDs and revisions match the owner-approved governance readback",
  );

  const finalTask =
    closure.finalTask;
  const prerequisiteTaskIds =
    taskIds.filter(
      (id) => id !== finalTask,
    );
  check(
    "prerequisite-task-graph-closure",
    finalTask === "T055" &&
      closure.expectedAcceptedBeforeT055 === 56 &&
      prerequisiteTaskIds.length === 56 &&
      new Set(prerequisiteTaskIds).size === 56,
    `finalTask=${String(finalTask)} prerequisiteTasks=${String(prerequisiteTaskIds.length)} expectedBeforeT055=${String(closure.expectedAcceptedBeforeT055)}`,
  );

  const historicalAccepted =
    Array.isArray(
      taskAcceptance
        .historicallyAcceptedPrerequisiteTaskIds,
    )
      ? taskAcceptance
          .historicallyAcceptedPrerequisiteTaskIds
      : [];
  const historicalAcceptedSet =
    new Set(historicalAccepted);
  const reopenedTasks =
    Array.isArray(
      taskAcceptance
        .reopenedByProductionEntrypointAudit,
    )
      ? taskAcceptance
          .reopenedByProductionEntrypointAudit
      : [];
  const reopenedSet =
    new Set(reopenedTasks);
  const prerequisiteSet =
    new Set(prerequisiteTaskIds);
  const historicalMismatch =
    prerequisiteTaskIds.filter(
      (id) =>
        !historicalAcceptedSet.has(id),
    );
  const extraHistorical =
    historicalAccepted.filter(
      (id) => !prerequisiteSet.has(id),
    );

  check(
    "structured-historical-task-acceptance",
    taskAcceptance.schemaVersion === 1 &&
      taskAcceptance.task === "T055" &&
      taskAcceptance.canonicalTaskGraph
        ?.documentId ===
        closure.canonicalSources.taskGraph
          .documentId &&
      taskAcceptance.canonicalTaskGraph
        ?.revisionId ===
        historicalAcceptanceTaskGraphRevision &&
      historicalAccepted.length === 56 &&
      historicalAcceptedSet.size === 56 &&
      historicalMismatch.length === 0 &&
      extraHistorical.length === 0 &&
      taskAcceptance.historicalClosure
        ?.pullRequest === 119 &&
      taskAcceptance.historicalClosure
        ?.correctedHeadSha ===
        "093f7cc85f26a58cff0d1d7ff12ea17113c90277" &&
      taskAcceptance.historicalClosure
        ?.mergeCommitSha ===
        "a035a9c3a448e22337e80742e6cdb877576f5b77" &&
      taskAcceptance.historicalClosure
        ?.correctedCiRunId ===
        37238072360 &&
      taskAcceptance.historicalClosure
        ?.correctedCiVerifyJobId ===
        111541082610 &&
      taskAcceptance.historicalClosure
        ?.conclusion === "success" &&
      taskAcceptance.finalHistoricalHardening
        ?.exactMainCommitSha ===
        "f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74" &&
      taskAcceptance.finalHistoricalHardening
        ?.exactMainCiRunId ===
        37252169155 &&
      taskAcceptance.finalHistoricalHardening
        ?.exactMainVerifyJobId ===
        111581866693 &&
      taskAcceptance.finalHistoricalHardening
        ?.conclusion === "success",
    `historicallyAccepted=${String(historicalAccepted.length)} missing=${historicalMismatch.join(",") || "none"} extra=${extraHistorical.join(",") || "none"}`,
  );

  check(
    "production-audit-reopened-task-set",
    reopenedTasks.length === 3 &&
      reopenedSet.size === 3 &&
      reopenedSet.has("T043") &&
      reopenedSet.has("T044") &&
      reopenedSet.has("T045") &&
      [...reopenedSet].every(
        (id) => prerequisiteSet.has(id),
      ),
    `reopened=${reopenedTasks.join(",") || "none"}`,
  );

  const missingMandatory =
    closure.mandatoryConvergencePrerequisites.filter(
      (task) => !taskSet.has(task),
    );
  check(
    "mandatory-convergence-prerequisites",
    closure.mandatoryConvergencePrerequisites.length ===
        16 &&
      missingMandatory.length === 0 &&
      !closure.mandatoryConvergencePrerequisites.includes(
        "T055",
      ),
    `mandatory=${String(closure.mandatoryConvergencePrerequisites.length)} missing=${missingMandatory.join(",") || "none"}`,
  );

  check(
    "no-p0-p1-correctness-blockers",
    blockerPolicyPasses(blockers),
    "tracked T055 policy requires empty P0/P1 and correctness blocker lists",
  );

  check(
    "release-evidence-exact-source",
    releaseEvidence.exactSource
        ?.gitRevision === head,
    `releaseEvidence=${String(releaseEvidence.exactSource?.gitRevision)} HEAD=${head}`,
  );
  check(
    "t049-convergence-only-decision",
    releaseEvidence.releaseDecision ===
      "QUALIFIED_FOR_T055_CONVERGENCE_ONLY" &&
      releaseEvidence.t055Required === true,
    `decision=${String(releaseEvidence.releaseDecision)} t055Required=${String(releaseEvidence.t055Required)}`,
  );
  check(
    "t054-release-freshness",
    releaseStateFailure === null &&
      !hashGateFailures.some(
        (entry) =>
          entry.id ===
            "t054-fingerprint-recomputed",
      ),
    releaseStateFailure ??
      `claim=${String(releaseFreshness.claim)} state=${String(releaseFreshness.state)} productionEntrypointFresh=${String(releaseFreshness.freshPassedGates?.includes?.("PRODUCTION_ENTRYPOINT") ?? false)} gOutFresh=${String(releaseFreshness.freshPassedGates?.includes?.("G-OUT") ?? false)} readerScaleFresh=${String(releaseFreshness.freshPassedGates?.includes?.("G-READER-SCALE") ?? false)} fingerprintRecomputed=${String(!hashGateFailures.some((entry) => entry.id === "t054-fingerprint-recomputed"))}`,
  );

  check(
    "t054-release-receipts-bound",
    releaseReceiptInputsFailure === null,
    releaseReceiptInputsFailure ??
      "T054 receiptBindings are valid and carried by T049 release evidence",
  );
  check(
    "t054-release-receipts-current",
    releaseReceiptsCurrent,
    releaseReceiptObservation.error ??
      (releaseReceiptsCurrent
        ? "current final G-OUT and G-READER-SCALE receipt bytes match T054 receiptBindings"
        : "current final G-OUT and G-READER-SCALE receipt bytes do not match T054 receiptBindings"),
  );
  check(
    "t054-release-receipts-candidate",
    releaseCandidateFailure === null,
    releaseCandidateFailure ??
      "current final G-OUT and G-READER-SCALE receipts are bound to the current candidate HEAD, source tree, build id, and userscript",
  );

  const productionEntrypointAccepted =
    releaseEvidence.qualification
      ?.productionEntrypoint
      ?.gate ===
      "PRODUCTION_ENTRYPOINT" &&
    releaseEvidence.qualification
      .productionEntrypoint
      .status === "pass" &&
    releaseEvidence.qualification
      .productionEntrypoint
      .workflowModesActionable === true;

  check(
    "current-prerequisite-task-acceptance",
    historicalAcceptedSet.size === 56 &&
      reopenedSet.size === 3 &&
      releaseFreshness.state === "FRESH" &&
      releaseFreshness
        .releaseOrSupportClaimAllowed ===
        true &&
      productionEntrypointAccepted,
    `historical=56/56 unaffectedRevalidatedBy=T054 reopened=T043,T044,T045 productionEntrypoint=${String(productionEntrypointAccepted)}`,
  );

  check(
    "production-entrypoint-qualified",
    releaseEvidence.qualification
        ?.productionEntrypoint
        ?.gate ===
        "PRODUCTION_ENTRYPOINT" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .status === "pass" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .userscriptSha256 ===
        releaseEvidence.exactSource
          ?.userscript
          ?.sha256 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .productionComposition ===
        "production-entrypoint-1" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .liveAcquisitionStatus ===
        "LIVE_BACKUP_RESTORATION_IN_PROGRESS" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .runtimeInitialState ===
        "no-active-run" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .archiveInitialState ===
        "no-archive-selected" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .workflowModesActionable ===
        true &&
      releaseEvidence.qualification
        .productionEntrypoint
        .workflowExecution
        ?.fullExport === "committed-1" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .workflowExecution
        ?.incrementalSync === "unchanged-1" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .workflowExecution
        ?.currentThread === "unchanged-1" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .workflowExecution
        ?.recovery === "unavailable-1" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .canonicalArchiveEvidence
        ?.attachment ===
        "General/Production entrypoint import/Attachments/note.txt" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .finalAuthorityEvidence
        ?.t030ExecutionReportCount === 4 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .finalAuthorityEvidence
        ?.forensicManifestCount === 4 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .finalAuthorityEvidence
        ?.forensicHealthyFinalizedCount === 4 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .finalAuthorityEvidence
        ?.runSummaryCount === 4 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.gate ===
        "T005_PRODUCTION_COLLISION" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.decisionWindowMs ===
        10_000 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.uiDecisionWindowObserved ===
        true &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.manual?.decisionSource ===
        "manual" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.manual?.resultingPath ===
        "General/Production entrypoint import (Version 1)" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.manual?.t030Headline ===
        "clean-complete" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.timeout?.decisionSource ===
        "timeout" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.timeout?.minimumObservedWaitMs >=
        9_000 &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.timeout?.resultingPath ===
        "General/Production entrypoint import (Version 2)" &&
      releaseEvidence.qualification
        .productionEntrypoint
        .collisionQualification
        ?.timeout?.t030Headline ===
        "clean-complete" &&
      JSON.stringify(
        releaseEvidence.qualification
          .productionEntrypoint
          .finalAuthorityEvidence
          ?.t030CleanCompleteModes ?? [],
      ) ===
        JSON.stringify([
          "current-thread",
          "full-export",
          "incremental-sync",
        ]) &&
      Number.isSafeInteger(
        releaseEvidence.qualification
          .productionEntrypoint
          .expectedLiveNetworkRequestCount,
      ) &&
      releaseEvidence.qualification
        .productionEntrypoint
        .expectedLiveNetworkRequestCount > 0 &&
      Array.isArray(
        releaseEvidence.qualification
          .productionEntrypoint
          .expectedLiveNetworkRequestClasses,
      ) &&
      releaseEvidence.qualification
        .productionEntrypoint
        .expectedLiveNetworkRequestClasses
        .includes("session") &&
      releaseEvidence.qualification
        .productionEntrypoint
        .expectedLiveNetworkRequestClasses
        .includes("inventory") &&
      releaseEvidence.qualification
        .productionEntrypoint
        .expectedLiveNetworkRequestClasses
        .includes("conversation-or-project") &&
      releaseEvidence.qualification
        .productionEntrypoint
        .unexpectedNetworkRequestCount === 0,
    "built userscript production composition passed, all canonical workflow modes are actionable, final authority is persisted for all four modes, the deliberately damaged Recovery case is explicitly unavailable/non-clean, and the clean-complete mode set is hash-bound to T049 exact-source evidence",
  );

  check(
    "suite-b-supported-matrix",
    suiteB.supportClaimAllowed === true &&
      Array.isArray(
        releaseEvidence.qualification
          ?.suiteB
          ?.claimedCombinations,
      ) &&
      releaseEvidence.qualification
        .suiteB.claimedCombinations
        .length === 1 &&
      releaseEvidence.qualification
        .suiteB.claimedCombinations[0] ===
        "chromium+violentmonkey" &&
      !hashGateFailures.some(
        (entry) =>
          entry.id === "suite-b-hash-bound",
      ),
    "only Chromium + Violentmonkey is claimed, passed, and hash-bound to the current userscript",
  );

  const matrixRows =
    suiteB.matrix ?? [];
  const unsupportedRows =
    matrixRows.filter(
      (row) =>
        row.id !==
        "chromium+violentmonkey",
    );
  check(
    "unqualified-browser-pairs-declared",
    unsupportedRows.length >= 5 &&
      unsupportedRows.every(
        (row) =>
          row.status ===
            "not-supported" ||
          row.status ===
            "NOT SUPPORTED" ||
          row.claimed === false,
      ),
    `unsupportedRows=${String(unsupportedRows.length)}`,
  );

  check(
    "cross-reader-qualified-without-overclaim",
    releaseEvidence.qualification
        ?.crossReader
        ?.status === "pass" &&
      releaseEvidence.knownLimitations.some(
        (item) =>
          /Google Docs/i.test(item) &&
          /not (executed|claimed)/i.test(
            item,
          ),
      ),
    "LibreOffice cross-reader passed; Google Docs remains explicitly unclaimed",
  );

  check(
    "suite-a-scale-qualified",
    releaseEvidence.qualification
        ?.suiteA
        ?.largestQualifiedTier ===
        10_000,
    `largestTier=${String(releaseEvidence.qualification?.suiteA?.largestQualifiedTier)}`,
  );

  check(
    "independent-verifier-chain",
    releaseEvidence.archiveVerification
        ?.coreVerifier === "T038" &&
      releaseEvidence.archiveVerification
        ?.markdownVerifier === "T039" &&
      releaseEvidence.archiveVerification
        ?.docxVerifier === "T040" &&
      releaseEvidence.archiveVerification
        ?.optionalOutputVerifier ===
        "T041" &&
      releaseEvidence.archiveVerification
        ?.allRequiredByReleaseEvidence ===
        true,
    "T038/T039/T040/T041 verifier chain is required",
  );

  check(
    "forensic-and-privacy-owners",
    releaseEvidence.forensicLogger
        ?.owner === "T028" &&
      releaseEvidence.forensicLogger
        ?.privacyTransformOwner === "T029",
    "T028 logger and T029 privacy transform are present in release evidence",
  );

  check(
    "compliance-boundary-current",
    releaseEvidence.compliance
        ?.liveAcquisitionStatus ===
        "LIVE_BACKUP_RESTORATION_IN_PROGRESS" &&
      releaseEvidence.compliance
        ?.personalAccountQualification ===
        "owner-authorized-only" &&
      releaseEvidence.compliance
        ?.protectiveMeasureBypass ===
        false,
    "live backup restoration is active, personal qualification is owner-authorized only, and no bypass is allowed",
  );

  const dependencies =
    Object.entries(
      releaseEvidence
        .criticalDependencies ?? {},
    );
  check(
    "critical-dependency-evidence",
    dependencies.length >= 10 &&
      dependencies.every(
        ([, value]) =>
          typeof value.version ===
            "string" &&
          value.version.length > 0 &&
          typeof value.integrity ===
            "string" &&
          value.integrity.startsWith(
            "sha512-",
          ) &&
          Object.prototype.hasOwnProperty.call(
            value,
            "license",
          ),
      ),
    `criticalDependencies=${String(dependencies.length)}`,
  );

  check(
    "test-inventory-present",
    releaseEvidence.qualification
        ?.testInventory
        ?.count >= 60 &&
      releaseEvidence.qualification
        .testInventory.files.some(
          (item) =>
            item ===
            "tests/release/t049-release-evidence.test.ts",
        ) &&
      releaseEvidence.qualification
        .testInventory.files.some(
          (item) =>
            item ===
            "tests/release/t055-convergence.test.ts",
        ) &&
      releaseEvidence.qualification
        .testInventory.files.some(
          (item) =>
            item ===
            "tests/browser/production-entrypoint.spec.ts",
        ),
    `testFiles=${String(releaseEvidence.qualification?.testInventory?.count)}`,
  );

  const ownerLiveQualificationRecordSafe =
    trackedOwnerLiveIsSentinel(
      ownerLiveQualification,
    );

  check(
    "owner-live-qualification-record-safe",
    ownerLiveQualificationRecordSafe,
    "tracked owner live qualification must remain the pending sentinel; PASS evidence is external",
  );
  check(
    "owner-live-evidence-valid",
    ownerLiveEvidencePath === null ||
      ownerLiveEvidence !== null,
    ownerLiveEvidenceError ??
      (ownerLiveEvidence !== null
        ? "external owner live evidence verified and bound to the exact candidate and userscript"
        : "no external owner live evidence supplied"),
  );

  const ownerLiveQualificationPassed =
    ownerLiveQualificationRecordSafe &&
    ownerLiveEvidence !== null &&
    ownerLiveEvidence.record.exactSource
      .userscriptSha256 ===
      releaseEvidence.exactSource
        ?.userscript?.sha256;
  const ownerLiveReleaseReady =
    finalCandidate && ownerLiveQualificationPassed;

  check(
    "release-process-t055-authority",
    releaseProcessText.includes(
      "T055 remains mandatory",
    ) ||
      releaseProcessText.includes(
        "T055 remains mandatory before any release-ready claim",
      ) ||
      releaseProcessText.includes(
        "T055 is the sole final convergence",
      ),
    "release process retains T055 as final authority",
  );

  for (const failure of hashGateFailures) {
    check(
      failure.id,
      false,
      failure.detail,
    );
  }
  for (const id of [
    "userscript-hash-current",
    "suite-b-hash-bound",
    "t054-fingerprint-recomputed",
  ]) {
    if (
      !hashGateFailures.some(
        (entry) => entry.id === id,
      )
    ) {
      check(
        id,
        true,
        "bound to current source",
      );
    }
  }

  const outputDirectory = path.join(root, reportDirectory);
  await mkdir(outputDirectory, {
    recursive: true,
  });

  if (candidate) {
    const endCandidate = await readCandidateObservation(expectedHead, observationPath, blockers);
    if (endCandidate.evidence.path !== candidate.evidence.path ||
        endCandidate.evidence.sha256 !== candidate.evidence.sha256) {
      throw new Error("T055 blocker observation changed during convergence");
    }
    if (ownerLiveEvidence) {
      const endOwnerLive = await readOwnerLiveEvidence(
        ownerLiveEvidencePath,
        head,
        currentUserscriptSha256,
      );
      if (endOwnerLive.evidence.sha256 !== ownerLiveEvidence.evidence.sha256) {
        throw new Error("T055 owner live evidence changed during convergence");
      }
    }
    requireCleanCandidate(expectedHead);
    check("blocker-observation", true, "fresh external observation bound to the clean candidate commit and source tree");
  } else {
    check("blocker-observation", true, "NOT_PROVIDED");
  }

  if (releaseReceiptObservation.error === null) {
    const endReleaseReceipts = await readReleaseReceipts();
    if (endReleaseReceipts.error !== null ||
        !sameReceiptBindings(endReleaseReceipts.hashes, releaseReceiptObservation.hashes)) {
      throw new Error("T055 release receipts changed during convergence");
    }
  }

  const failed = checks.filter((entry) => !entry.pass);
  const report = {
    schemaVersion: 1,
    task: "T055",
    evidenceMode,
    blockerObservation: candidate ? "VERIFIED" : "NOT_PROVIDED",
    t054ReceiptBindings,
    releaseReceiptSha256:
      releaseReceiptObservation.error === null
        ? releaseReceiptObservation.hashes
        : null,
    externalEvidence: [
      ...(candidate ? [candidate.evidence] : []),
      ...(ownerLiveEvidence ? [ownerLiveEvidence.evidence] : []),
    ],
    ...(candidate && { exactSourceTree: candidate.sourceTree }),
    status:
      failed.length === 0
        ? "PASS"
        : "FAIL",
    releaseDecision:
      failed.length !== 0
        ? "NOT_RELEASE_READY"
        : ownerLiveReleaseReady
          ? "PRIVATE_INTERNAL_RELEASE_READY"
          : "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    publicReleaseAuthorized: false,
    exactGitRevision: head,
    requirementCount: requirementSet.size,
    taskCount: taskSet.size,
    prerequisiteTaskCount:
      prerequisiteTaskIds.length,
    prerequisiteClosureBasis:
      "canonical task graph + structured historical acceptance snapshot + exact-source T054 freshness + hash-bound production-entrypoint revalidation; STATUS prose is not convergence evidence",
    stableRequirementChanges: addedIds.size,
    addedStableRequirements,
    checks,
    failedCheckIds:
      failed.map((entry) => entry.id),
    supportedBrowserManagerPairs:
      releaseEvidence.qualification
        .suiteB.claimedCombinations,
    knownLimitations:
      releaseEvidence.knownLimitations,
    liveAcquisitionStatus:
      releaseEvidence.compliance
        .liveAcquisitionStatus,
    ownerLiveQualification: {
      status:
        ownerLiveQualification.status,
      exactSourceMatched:
        ownerLiveQualificationPassed,
      readinessGateSatisfied:
        ownerLiveReleaseReady,
      evidencePath:
        "qualification/owner-live-qualification.json",
      externalEvidenceSha256:
        ownerLiveEvidence?.evidence.sha256 ?? null,
    },
    canonicalSources:
      closure.canonicalSources,
  };

  const reportName = candidate
    ? failed.length ? `${finalReportName}-failed-${randomUUID()}` : finalReportName
    : "t055-convergence";
  const reportPath = path.join(outputDirectory, reportName + ".json");
  const bytes = JSON.stringify(report, null, 2) + "\n";
  await writeFile(
    reportPath,
    bytes,
    "utf8",
  );
  await writeFile(
    path.join(outputDirectory, reportName + ".sha256"),
    sha256(bytes) + `  ${reportName}.json\n`,
    "utf8",
  );

  if (failed.length > 0) {
    console.error(`T055 failed check report: ${reportPath}`);
    for (const failure of failed) {
      process.stderr.write(
        `T055 FAIL ${failure.id}: ${failure.detail}\n`,
      );
    }
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `T055 ${evidenceMode} convergence PASS for ${head}: automated convergence is green; owner live qualification=${String(ownerLiveQualification.status)}; releaseDecision=${String(report.releaseDecision)}.\n`,
    );
  }
}

if (invokedDirectly()) {
  try {
    const mode = parseMode(process.argv.slice(2));
    if (mode.verify) await verifyFinalCandidate(mode);
    else await main(mode);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
