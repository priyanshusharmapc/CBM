import { createHash } from "node:crypto";
import {
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = process.cwd();

function sha256(bytes) {
  return createHash("sha256")
    .update(bytes)
    .digest("hex");
}

export function normalizeSha256(value) {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

export function suiteBSupportClaimFailure(
  suiteB,
  claimedCombinations,
  userscriptSha256,
) {
  if (suiteB?.supportClaimAllowed !== true) {
    return "T048 Suite B support claim is not allowed";
  }
  const expected = normalizeSha256(
    userscriptSha256,
  );
  if (expected === null) {
    return "current userscript hash is not a SHA-256 digest";
  }
  if (
    normalizeSha256(
      suiteB.candidateSha256,
    ) !== expected
  ) {
    return "T048 Suite B candidateSha256 is not bound to the current userscript";
  }
  if (
    !Array.isArray(claimedCombinations) ||
    claimedCombinations.length === 0
  ) {
    return "T048 Suite B has no claimed combination";
  }
  const rows = Array.isArray(suiteB.matrix)
    ? suiteB.matrix
    : [];
  for (const id of claimedCombinations) {
    if (typeof id !== "string" || id.length === 0) {
      return "T048 Suite B claimed combination is invalid";
    }
    const row = rows.find(
      (entry) => entry?.id === id,
    );
    if (row === undefined) {
      return (
        "T048 Suite B claimed row is missing: " +
        id
      );
    }
    if (row.status !== "pass") {
      return (
        "T048 Suite B claimed row did not pass: " +
        id
      );
    }
    if (
      normalizeSha256(
        row.candidateSha256,
      ) !== expected
    ) {
      return (
        "T048 Suite B claimed row is not hash-bound: " +
        id
      );
    }
  }
  return null;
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

async function readJson(relativePath) {
  return JSON.parse(
    await readFile(
      path.join(root, relativePath),
      "utf8",
    ),
  );
}

async function fileEvidence(relativePath) {
  const bytes = await readFile(
    path.join(root, relativePath),
  );
  return {
    path: relativePath,
    sha256: sha256(bytes),
    byteLength: bytes.byteLength,
  };
}

async function listFiles(directory) {
  const result = [];
  async function walk(current) {
    for (const entry of await readdir(
      current,
      { withFileTypes: true },
    )) {
      const full =
        path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        result.push(
          path.relative(root, full)
            .split(path.sep)
            .join("/"),
        );
      }
    }
  }
  await walk(path.join(root, directory));
  return result.sort();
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
      "unable to resolve exact Git revision",
    );
  }
  const revision =
    result.stdout.trim();
  if (!/^[a-f0-9]{40}$/.test(revision)) {
    throw new Error(
      "unexpected Git revision: " +
        revision,
    );
  }
  return revision;
}

function sourceVersion(
  source,
  constantName,
) {
  const pattern = new RegExp(
    `export const ${constantName} = ["']([^"']+)["']`,
  );
  const match = pattern.exec(source);
  if (match === null) {
    throw new Error(
      `unable to read ${constantName}`,
    );
  }
  return match[1];
}

function numericSourceVersion(
  source,
  constantName,
) {
  const pattern = new RegExp(
    `export const ${constantName}\\s*=\\s*(\\d+)`,
  );
  const match = pattern.exec(source);
  if (match === null) {
    throw new Error(
      `unable to read ${constantName}`,
    );
  }
  return Number(match[1]);
}

async function main() {
  const packageJson =
    await readJson("package.json");
  const packageLock =
    await readJson("package-lock.json");
  const suiteB =
    await readJson(
      "test-results/suite-b/t048-suite-b-matrix.json",
    );
  const releaseFreshness =
    await readJson(
      "test-results/revalidation/t054-release-status.json",
    );
  const crossReader =
    await readJson(
      "test-results/cross-reader/t049/t049-cross-reader.json",
    );
  const productionEntrypoint =
    await readJson(
      "test-results/production-entrypoint/production-entrypoint-qualification.json",
    );
  const scale =
    await readJson(
      "test-results/suite-a/t047-scale-report.json",
    );
  const policy =
    await readJson(
      "qualification/revalidation-policy.json",
    );
  const matrix =
    await readJson(
      "qualification/suite-b-matrix.json",
    );

  const [modelSource, settingsSource] =
    await Promise.all([
      readFile(
        path.join(
          root,
          "src/interop/archive-system/model.ts",
        ),
        "utf8",
      ),
      readFile(
        path.join(
          root,
          "src/settings/settings-schema.ts",
        ),
        "utf8",
      ),
    ]);

  const criticalDependencies = {};
  for (const name of policy.criticalDependencies) {
    const record =
      packageLock.packages?.[
        `node_modules/${name}`
      ];
    if (record === undefined) {
      throw new Error(
        `critical dependency missing from lockfile: ${name}`,
      );
    }
    criticalDependencies[name] = {
      version: String(
        record.version ?? "",
      ),
      integrity:
        record.integrity === undefined
          ? null
          : String(record.integrity),
      license:
        record.license === undefined
          ? null
          : String(record.license),
    };
  }

  const testFiles = [
    ...(await listFiles("tests/unit")),
    ...(await listFiles("tests/contract")),
    ...(await listFiles("tests/suite-a")),
    ...(await listFiles("tests/visual")),
    ...(await listFiles("tests/browser")),
    ...(await listFiles("tests/release")),
  ].filter((item) =>
    /\.(test|spec)\.ts$/.test(item),
  );

  const exactRevision = gitRevision();
  const userscriptEvidence =
    await fileEvidence(
      "dist/chatgpt-backup-manager.user.js",
    );
  const lockfileEvidence =
    await fileEvidence("package-lock.json");
  const packageEvidence =
    await fileEvidence("package.json");

  const suiteBFailure =
    suiteBSupportClaimFailure(
      suiteB,
      matrix.claimedCombinations,
      userscriptEvidence.sha256,
    );
  if (suiteBFailure !== null) {
    throw new Error(suiteBFailure);
  }
  if (
    releaseFreshness.state !== "FRESH" ||
    releaseFreshness.claim !== "release" ||
    !releaseFreshness
      .releaseOrSupportClaimAllowed
  ) {
    throw new Error(
      "T054 release freshness is not FRESH",
    );
  }
  const receiptBindings = {
    gOutSha256: normalizeSha256(
      releaseFreshness.receiptBindings?.gOutSha256,
    ),
    readerScaleSha256: normalizeSha256(
      releaseFreshness.receiptBindings?.readerScaleSha256,
    ),
  };
  if (
    receiptBindings.gOutSha256 === null ||
    receiptBindings.readerScaleSha256 === null
  ) {
    throw new Error(
      "T054 release freshness is missing valid receipt bindings",
    );
  }
  if (
    crossReader.crossReaderQualification
      .status !== "pass"
  ) {
    throw new Error(
      "T049 cross-reader qualification did not pass",
    );
  }
  if (
    scale.largestQualifiedTier !== 10_000
  ) {
    throw new Error(
      "Suite A largest qualified tier is not 10,000",
    );
  }
  if (
    productionEntrypoint.gate !==
        "PRODUCTION_ENTRYPOINT" ||
    productionEntrypoint.status !== "pass" ||
    productionEntrypoint.userscriptSha256 !==
        userscriptEvidence.sha256 ||
    productionEntrypoint.productionComposition !==
        "production-entrypoint-1" ||
    productionEntrypoint.liveAcquisitionStatus !==
        "LIVE_BACKUP_RESTORATION_IN_PROGRESS" ||
    productionEntrypoint.runtimeInitialState !==
        "no-active-run" ||
    productionEntrypoint.archiveInitialState !==
        "no-archive-selected" ||
    productionEntrypoint.workflowModesActionable !==
        true ||
    productionEntrypoint.workflowExecution
        ?.fullExport !== "committed-1" ||
    productionEntrypoint.workflowExecution
        ?.incrementalSync !== "unchanged-1" ||
    productionEntrypoint.workflowExecution
        ?.currentThread !== "unchanged-1" ||
    productionEntrypoint.workflowExecution
        ?.recovery !== "unavailable-1" ||
    productionEntrypoint.canonicalArchiveEvidence
        ?.index !== "Index/Archive Index.sqlite" ||
    productionEntrypoint.canonicalArchiveEvidence
        ?.raw !==
        "General/Production entrypoint import/Raw Conversation.json" ||
    productionEntrypoint.canonicalArchiveEvidence
        ?.verification !==
        "General/Production entrypoint import/_verification.json" ||
    productionEntrypoint.canonicalArchiveEvidence
        ?.attachment !==
        "General/Production entrypoint import/Attachments/note.txt" ||
    productionEntrypoint.finalAuthorityEvidence
        ?.t030ExecutionReportCount !== 4 ||
    productionEntrypoint.finalAuthorityEvidence
        ?.forensicManifestCount !== 4 ||
    productionEntrypoint.finalAuthorityEvidence
        ?.forensicHealthyFinalizedCount !== 4 ||
    productionEntrypoint.finalAuthorityEvidence
        ?.runSummaryCount !== 4 ||
    productionEntrypoint.collisionQualification
        ?.gate !== "T005_PRODUCTION_COLLISION" ||
    productionEntrypoint.collisionQualification
        ?.decisionWindowMs !== 10_000 ||
    productionEntrypoint.collisionQualification
        ?.uiDecisionWindowObserved !== true ||
    productionEntrypoint.collisionQualification
        ?.manual?.decisionSource !== "manual" ||
    productionEntrypoint.collisionQualification
        ?.manual?.resultingPath !==
        "General/Production entrypoint import (Version 1)" ||
    productionEntrypoint.collisionQualification
        ?.manual?.t030Headline !==
        "clean-complete" ||
    productionEntrypoint.collisionQualification
        ?.timeout?.decisionSource !== "timeout" ||
    !Number.isFinite(
      productionEntrypoint.collisionQualification
        ?.timeout?.minimumObservedWaitMs,
    ) ||
    productionEntrypoint.collisionQualification
        .timeout.minimumObservedWaitMs < 9_000 ||
    productionEntrypoint.collisionQualification
        ?.timeout?.resultingPath !==
        "General/Production entrypoint import (Version 2)" ||
    productionEntrypoint.collisionQualification
        ?.timeout?.t030Headline !==
        "clean-complete" ||
    JSON.stringify(
      productionEntrypoint.finalAuthorityEvidence
        ?.t030CleanCompleteModes ?? [],
    ) !==
        JSON.stringify([
          "current-thread",
          "full-export",
          "incremental-sync",
        ]) ||
    !Number.isSafeInteger(
      productionEntrypoint
        .expectedLiveNetworkRequestCount,
    ) ||
    productionEntrypoint
        .expectedLiveNetworkRequestCount <= 0 ||
    !Array.isArray(
      productionEntrypoint
        .expectedLiveNetworkRequestClasses,
    ) ||
    !productionEntrypoint
        .expectedLiveNetworkRequestClasses
        .includes("session") ||
    !productionEntrypoint
        .expectedLiveNetworkRequestClasses
        .includes("inventory") ||
    !productionEntrypoint
        .expectedLiveNetworkRequestClasses
        .includes("conversation-or-project") ||
    productionEntrypoint
        .unexpectedNetworkRequestCount !== 0
  ) {
    throw new Error(
      "production-entrypoint qualification is missing, stale, or not bound to the exact userscript",
    );
  }

  const limitations = [
    "Signed-in ChatGPT acquisition is implemented and exercised with mocked provider traffic, but release readiness remains withheld until the owner-authorized exact-build live qualification passes. Official export/manual input remains fallback and Recovery remains local-first.",
    "Browser/userscript-manager support is claimed only for desktop Chromium + Violentmonkey 2.49.0 in this release evidence.",
    "Chromium + Tampermonkey, Edge + Violentmonkey, Edge + Tampermonkey, Firefox + Violentmonkey, and Firefox + Tampermonkey are NOT SUPPORTED for this release.",
    "The native archive folder must be reattached after reload.",
    "Identical-filename behavior and the distinct Project Attachments surface still require signed-in verification.",
    "Full Fidelity DOCX is retired. Cross-reader qualification covers Conversation.docx.",
    "Google Docs cross-reader compatibility was not executed and is not claimed.",
    "No public release number is asserted. publicReleaseAuthorized stays false until a separate maintainer decision. Repository visibility is not that decision.",
  ];

  const releaseEvidence = {
    schemaVersion: 1,
    task: "T049",
    releaseDecision:
      "QUALIFIED_FOR_T055_CONVERGENCE_ONLY",
    exactSource: {
      gitRevision: exactRevision,
      packageJson: packageEvidence,
      packageLock: lockfileEvidence,
      userscript: userscriptEvidence,
    },
    versions: {
      archiveContractVersion:
        sourceVersion(
          modelSource,
          "ARCHIVE_CONTRACT_VERSION",
        ),
      archiveSchemaCatalogVersion:
        sourceVersion(
          modelSource,
          "ARCHIVE_SCHEMA_CATALOG_VERSION",
        ),
      semanticSchemaVersion:
        sourceVersion(
          modelSource,
          "SEMANTIC_SCHEMA_VERSION",
        ),
      sourceRegisterVersion:
        sourceVersion(
          modelSource,
          "SOURCE_REGISTER_VERSION",
        ),
      settingsSchemaVersion:
        numericSourceVersion(
          settingsSource,
          "SETTINGS_SCHEMA_VERSION",
        ),
      packageVersion:
        packageJson.version,
    },
    qualification: {
      suiteA: {
        largestQualifiedTier:
          scale.largestQualifiedTier,
        report:
          "test-results/suite-a/t047-scale-report.json",
      },
      suiteB: {
        report:
          "test-results/suite-b/t048-suite-b-matrix.json",
        claimedCombinations:
          matrix.claimedCombinations,
        supportClaimAllowed:
          suiteB.supportClaimAllowed,
      },
      visual: {
        semantic:
          "test-results/visual/t050/",
        browser:
          "test-results/visual/t050/browser/",
        requirement:
          "semantic completeness and rendered readability both mandatory",
      },
      crossReader: {
        report:
          "test-results/cross-reader/t049/t049-cross-reader.json",
        status:
          crossReader
            .crossReaderQualification
            .status,
      },
      dependencyRevalidation: {
        report:
          "test-results/revalidation/t054-release-status.json",
        state:
          releaseFreshness.state,
        fingerprint:
          releaseFreshness
            .currentFingerprintDigest,
        receiptBindings,
      },
      productionEntrypoint: {
        report:
          "test-results/production-entrypoint/production-entrypoint-qualification.json",
        gate: productionEntrypoint.gate,
        status: productionEntrypoint.status,
        userscriptSha256:
          productionEntrypoint.userscriptSha256,
        productionComposition:
          productionEntrypoint.productionComposition,
        liveAcquisitionStatus:
          productionEntrypoint.liveAcquisitionStatus,
        runtimeInitialState:
          productionEntrypoint.runtimeInitialState,
        archiveInitialState:
          productionEntrypoint.archiveInitialState,
        workflowModesActionable:
          productionEntrypoint.workflowModesActionable,
        workflowExecution:
          productionEntrypoint.workflowExecution,
        canonicalArchiveEvidence:
          productionEntrypoint.canonicalArchiveEvidence,
        finalAuthorityEvidence:
          productionEntrypoint.finalAuthorityEvidence,
        collisionQualification:
          productionEntrypoint.collisionQualification,
        expectedLiveNetworkRequestCount:
          productionEntrypoint
            .expectedLiveNetworkRequestCount,
        expectedLiveNetworkRequestClasses:
          productionEntrypoint
            .expectedLiveNetworkRequestClasses,
        unexpectedNetworkRequestCount:
          productionEntrypoint
            .unexpectedNetworkRequestCount,
      },
      testInventory: {
        count: testFiles.length,
        files: testFiles,
      },
    },
    archiveVerification: {
      coreVerifier: "T038",
      markdownVerifier: "T039",
      docxVerifier: "T040",
      optionalOutputVerifier: "T041",
      allRequiredByReleaseEvidence: true,
    },
    uiEvidence: {
      renderedQualification:
        "T046",
      visualOutputQualification:
        "T050",
      suiteBManagerLifecycle:
        "T048",
      productionEntrypoint:
        "PRODUCTION_ENTRYPOINT",
    },
    forensicLogger: {
      owner: "T028",
      privacyTransformOwner: "T029",
      selfTestEvidence:
        "tests/unit/forensic-logger.test.ts",
    },
    compliance: {
      liveAcquisitionStatus:
        "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      personalAccountQualification:
        "owner-authorized-only",
      protectiveMeasureBypass:
        false,
    },
    criticalDependencies,
    knownLimitations: limitations,
    t055Required: true,
  };

  const outputDirectory =
    path.join(
      root,
      "test-results/release/t049",
    );
  await mkdir(outputDirectory, {
    recursive: true,
  });
  const outputPath =
    path.join(
      outputDirectory,
      "release-evidence.json",
    );
  await writeFile(
    outputPath,
    JSON.stringify(
      releaseEvidence,
      null,
      2,
    ) + "\n",
    "utf8",
  );

  const evidenceBytes =
    await readFile(outputPath);
  await writeFile(
    path.join(
      outputDirectory,
      "release-evidence.sha256",
    ),
    sha256(evidenceBytes) +
      "  release-evidence.json\n",
    "utf8",
  );

  process.stdout.write(
    `T049 release evidence prepared for ${exactRevision}; T055 convergence remains required.\n`,
  );
}

if (invokedDirectly()) {
  await main();
}
