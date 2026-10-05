import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";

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

const checks = [];
function check(id, condition, detail) {
  checks.push({
    id,
    pass: Boolean(condition),
    detail,
  });
}

const [
  closure,
  blockers,
  releaseEvidence,
  releaseFreshness,
  suiteB,
] = await Promise.all([
  readJson(
    "qualification/t055-requirement-closure-snapshot.json",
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
  closure.requirementCount === 197 &&
    requirementIds.length === 197 &&
    requirementSet.size === 197,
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
  primaryOwners.size === 197 &&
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
      .length === 0,
  `p0p1=${String(blockers.openP0P1Issues?.length ?? -1)} correctness=${String(blockers.openCorrectnessBlockers?.length ?? -1)}`,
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
        .currentFingerprintDigest,
  `claim=${String(releaseFreshness.claim)} state=${String(releaseFreshness.state)} productionEntrypointFresh=${String(releaseFreshness.freshPassedGates?.includes?.("PRODUCTION_ENTRYPOINT") ?? false)}`,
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
      "IMPLEMENTATION_BLOCKED" &&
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
      ?.recovery === "unchanged-1" &&
    releaseEvidence.qualification
      .productionEntrypoint
      .canonicalArchiveEvidence
      ?.attachment ===
      "General/Production entrypoint import/Attachments/attachment_note.txt" &&
    releaseEvidence.qualification
      .productionEntrypoint
      .unexpectedNetworkRequestCount === 0,
  "built userscript production composition passed, all canonical workflow modes are actionable, and the evidence is hash-bound to T049 exact-source evidence",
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
      "chromium+violentmonkey",
  "only Chromium + Violentmonkey is claimed and it passed",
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
      "IMPLEMENTATION_BLOCKED" &&
    releaseEvidence.compliance
      ?.personalAccountQualification ===
      false &&
    releaseEvidence.compliance
      ?.protectiveMeasureBypass ===
      false,
  "live automated/programmatic acquisition remains blocked and no bypass is allowed",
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
    failed.length === 0
      ? "PRIVATE_INTERNAL_RELEASE_READY"
      : "NOT_RELEASE_READY",
  publicReleaseAuthorized: false,
  exactGitRevision: head,
  requirementCount: 197,
  taskCount: 57,
  prerequisiteTaskCount:
    prerequisiteTaskIds.length,
  prerequisiteClosureBasis:
    "canonical structured task graph + exact-source release evidence; STATUS prose is not convergence evidence",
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
    `T055 convergence PASS for ${head}: 197/197 requirements, 56 prerequisite tasks, hash-bound production-entrypoint evidence, exact release evidence, no recorded P0/P1 blocker.\n`,
  );
}
