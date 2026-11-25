import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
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
} from "./qualification-revalidation-core.mjs";

const root = process.cwd();

async function readJson(relativePath) {
  return JSON.parse(
    await readFile(
      path.join(root, relativePath),
      "utf8",
    ),
  );
}

function gitRevision() {
  const result = spawnSync(
    "git",
    ["rev-parse", "HEAD"],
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
      "T055 cannot resolve exact Git HEAD",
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

export function blockerLedgerMatchesHead(
  blockers,
  head,
) {
  if (
    typeof head !== "string" ||
    typeof blockers?.observedAgainstMainCommit !==
      "string"
  ) {
    return false;
  }
  const observed =
    blockers.observedAgainstMainCommit.toLowerCase();
  const current = head.toLowerCase();
  return (
    /^[a-f0-9]{40}$/.test(current) &&
    observed === current
  );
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
  if (
    !blockerLedgerMatchesHead(
      input.blockers,
      input.head,
    )
  ) {
    failures.push({
      id: "blocker-ledger-observed-at-head",
      detail:
        "blocker ledger observedAgainstMainCommit differs from HEAD",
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

async function main() {
  const [
    closure,
    taskAcceptance,
    blockers,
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
      "qualification/t055-release-blockers.json",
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

  const head = gitRevision();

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
      blockers,
      head,
    });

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

  check(
    "canonical-requirement-count",
    closure.requirementCount === 198 &&
      requirementIds.length === 198 &&
      requirementSet.size === 198,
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
    primaryOwners.size === 198 &&
      duplicatePrimary === 0 &&
      uncovered.length === 0 &&
      unknownPrimary.length === 0,
    `primary=${String(primaryOwners.size)} duplicate=${String(duplicatePrimary)} uncovered=${String(uncovered.length)} unknown=${String(unknownPrimary.length)}`,
  );
  check(
    "canonical-governance-source-identities",
    closure.canonicalSources
        ?.requirementRegistry
        ?.documentId ===
        "1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0" &&
      typeof closure.canonicalSources
        ?.requirementRegistry
        ?.revisionId === "string" &&
      closure.canonicalSources
        .requirementRegistry
        .revisionId.length > 0 &&
      closure.canonicalSources
        ?.taskGraph
        ?.documentId ===
        "1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg" &&
      typeof closure.canonicalSources
        ?.taskGraph
        ?.revisionId === "string" &&
      closure.canonicalSources
        .taskGraph
        .revisionId.length > 0,
    "Drive authority IDs and revisions are pinned in the evidence snapshot",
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
        closure.canonicalSources.taskGraph
          .revisionId &&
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
    Array.isArray(
      blockers.openP0P1Issues,
    ) &&
      blockers.openP0P1Issues.length ===
        0 &&
      Array.isArray(
        blockers.openCorrectnessBlockers,
      ) &&
      blockers.openCorrectnessBlockers
        .length === 0 &&
      blockerLedgerMatchesHead(
        blockers,
        head,
      ),
    `p0p1=${String(blockers.openP0P1Issues?.length ?? -1)} correctness=${String(blockers.openCorrectnessBlockers?.length ?? -1)} observedAgainstMainCommit=${String(blockers.observedAgainstMainCommit)} HEAD=${head}`,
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
    releaseFreshness.claim ===
        "release" &&
      releaseFreshness.state ===
        "FRESH" &&
      releaseFreshness
        .releaseOrSupportClaimAllowed ===
        true &&
      Array.isArray(
        releaseFreshness.requiredGates,
      ) &&
      releaseFreshness.requiredGates.includes(
        "PRODUCTION_ENTRYPOINT",
      ) &&
      Array.isArray(
        releaseFreshness.freshPassedGates,
      ) &&
      releaseFreshness.freshPassedGates.includes(
        "PRODUCTION_ENTRYPOINT",
      ) &&
      releaseEvidence.qualification
        ?.dependencyRevalidation
        ?.fingerprint ===
        releaseFreshness
          .currentFingerprintDigest &&
      !hashGateFailures.some(
        (entry) =>
          entry.id ===
            "t054-fingerprint-recomputed",
      ),
    `claim=${String(releaseFreshness.claim)} state=${String(releaseFreshness.state)} productionEntrypointFresh=${String(releaseFreshness.freshPassedGates?.includes?.("PRODUCTION_ENTRYPOINT") ?? false)} fingerprintRecomputed=${String(!hashGateFailures.some((entry) => entry.id === "t054-fingerprint-recomputed"))}`,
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
        "General/Production entrypoint import/Attachments/attachment_note.txt" &&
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
    ownerLiveQualification.schemaVersion === 1 &&
    ownerLiveQualification.gate ===
      "OWNER_AUTHORIZED_SIGNED_IN_LIVE_BACKUP" &&
    [
      "PENDING_OWNER_QUALIFICATION",
      "PASS",
      "FAIL",
    ].includes(
      ownerLiveQualification.status,
    ) &&
    ownerLiveQualification.credentialsPersisted ===
      false &&
    ownerLiveQualification
      .conversationBodiesPersistedInEvidence ===
      false &&
    ownerLiveQualification
      .protectiveMeasureBypass ===
      false;

  check(
    "owner-live-qualification-record-safe",
    ownerLiveQualificationRecordSafe,
    "owner live qualification record must be sanitized, bypass-free, and explicitly statused",
  );

  const ownerLiveQualificationPassed =
    ownerLiveQualificationRecordSafe &&
    ownerLiveQualification.status ===
      "PASS" &&
    ownerLiveQualification.exactSource
      ?.gitRevision === head &&
    ownerLiveQualification.exactSource
      ?.userscriptSha256 ===
      releaseEvidence.exactSource
        ?.userscript?.sha256 &&
    ownerLiveQualification.runModes
      ?.currentThread === "PASS" &&
    ownerLiveQualification.runModes
      ?.incrementalSync === "PASS" &&
    ownerLiveQualification.runModes
      ?.fullExport === "PASS" &&
    ownerLiveQualification.successState ===
      "PASS";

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
    "blocker-ledger-observed-at-head",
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

  const failed =
    checks.filter(
      (entry) => !entry.pass,
    );

  const outputDirectory =
    path.join(
      root,
      "test-results/convergence/t055",
    );
  await mkdir(outputDirectory, {
    recursive: true,
  });

  const report = {
    schemaVersion: 1,
    task: "T055",
    status:
      failed.length === 0
        ? "PASS"
        : "FAIL",
    releaseDecision:
      failed.length !== 0
        ? "NOT_RELEASE_READY"
        : ownerLiveQualificationPassed
          ? "PRIVATE_INTERNAL_RELEASE_READY"
          : "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    publicReleaseAuthorized: false,
    exactGitRevision: head,
    requirementCount: 198,
    taskCount: 57,
    prerequisiteTaskCount:
      prerequisiteTaskIds.length,
    prerequisiteClosureBasis:
      "canonical task graph + structured historical acceptance snapshot + exact-source T054 freshness + hash-bound production-entrypoint revalidation; STATUS prose is not convergence evidence",
    stableRequirementChanges: 0,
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
        ownerLiveQualificationPassed,
      evidencePath:
        "qualification/owner-live-qualification.json",
    },
    canonicalSources:
      closure.canonicalSources,
  };

  const reportPath =
    path.join(
      outputDirectory,
      "t055-convergence.json",
    );
  await writeFile(
    reportPath,
    JSON.stringify(report, null, 2) +
      "\n",
    "utf8",
  );
  const bytes =
    await readFile(reportPath);
  await writeFile(
    path.join(
      outputDirectory,
      "t055-convergence.sha256",
    ),
    sha256(bytes) +
      "  t055-convergence.json\n",
    "utf8",
  );

  if (failed.length > 0) {
    for (const failure of failed) {
      process.stderr.write(
        `T055 FAIL ${failure.id}: ${failure.detail}\n`,
      );
    }
    process.exitCode = 1;
  } else {
    process.stdout.write(
      `T055 convergence PASS for ${head}: automated convergence is green; owner live qualification=${String(ownerLiveQualification.status)}; releaseDecision=${String(report.releaseDecision)}.\n`,
    );
  }
}

if (invokedDirectly()) {
  await main();
}
