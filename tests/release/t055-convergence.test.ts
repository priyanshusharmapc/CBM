import {
  execFileSync,
  spawnSync,
} from "node:child_process";
import {
  createHash,
} from "node:crypto";
import {
  readFile,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  collectConvergenceHashGateFailures,
  blockerObservationFailure,
  trackedOwnerLiveIsSentinel,
  ownerLiveEvidenceFailure,
} from "../../scripts/t055-convergence.mjs";
import { computeQualificationFingerprint, stableJson } from "../../scripts/qualification-revalidation-core.mjs";

const root = process.cwd();

async function readJson(relativePath: string) {
  return JSON.parse(
    await readFile(
      path.join(root, relativePath),
      "utf8",
    ),
  ) as Record<string, unknown>;
}

async function exactCandidateBindings(): Promise<{
  head: string;
  userscriptSha256: string;
}> {
  const head = execFileSync(
    "git",
    ["rev-parse", "HEAD"],
    {
      cwd: root,
      encoding: "utf8",
    },
  ).trim();
  const artifact = await readFile(
    path.join(
      root,
      "dist/chatgpt-backup-manager.user.js",
    ),
  );
  return {
    head,
    userscriptSha256:
      createHash("sha256")
        .update(artifact)
        .digest("hex"),
  };
}

function ownerLiveEntry(
  report: Record<string, unknown>,
): Record<string, unknown> | null {
  const entries = Array.isArray(report.externalEvidence)
    ? (report.externalEvidence as Record<string, unknown>[])
    : [];
  return entries.find(
    (entry) => entry?.role === "owner-live-qualification",
  ) ?? null;
}

const expectedSources = {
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
const expectedAddedOwners = {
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

describe("T055 source governance metadata", () => {
  it("pins the approved Drive revisions and assigns one primary owner to every accepted ID", async () => {
    const closure = await readJson("qualification/t055-requirement-closure-snapshot.json");
    const tasks = closure.tasks as { id: string; primary: string[] }[];
    const requirements = closure.requirements as { id: string; primaryTask: string }[];
    const assignments = tasks.flatMap(({ id, primary }) =>
      primary.map((requirement) => [requirement, id] as const),
    );
    const owners = new Map(assignments);
    const additions = closure.addedStableRequirements as { id: string; definition: string }[];

    expect(closure.canonicalSources).toEqual(expectedSources);
    expect(closure.requirementCount).toBe(207);
    expect(closure.requirementPrimaryCoverageCount).toBe(207);
    expect(closure.duplicatePrimaryCoverageCount).toBe(0);
    expect(closure.uncoveredRequirementCount).toBe(0);
    expect(tasks).toHaveLength(57);
    expect(new Set(tasks.map(({ id }) => id)).size).toBe(57);
    expect(requirements).toHaveLength(207);
    expect(new Set(requirements.map(({ id }) => id)).size).toBe(207);
    expect(assignments).toHaveLength(207);
    expect(owners.size).toBe(207);
    for (const { id, primaryTask } of requirements) {
      expect(owners.get(id), id).toBe(primaryTask);
    }
    expect(owners.get("REQ-OUT-027")).toBe("T034");
    expect(additions.map(({ id }) => id).sort()).toEqual(Object.keys(expectedAddedOwners));
    for (const { id, definition } of additions) {
      expect(owners.get(id), id).toBe(expectedAddedOwners[id as keyof typeof expectedAddedOwners]);
      expect(definition.trim()).not.toBe("");
    }
  });
});

describe("T055 final convergence report", () => {
  it("closes all 207 requirements against 57 tasks with no failed convergence check", async () => {
    const [report, bindings, closure] =
      await Promise.all([
        readJson(
          "test-results/convergence/t055/t055-convergence.json",
        ),
        exactCandidateBindings(),
        readJson("qualification/t055-requirement-closure-snapshot.json"),
      ]);
    const ownerEntry = ownerLiveEntry(report);
    const ownerReady =
      report.evidenceMode === "FINAL_CANDIDATE" &&
      ownerEntry !== null;

    expect(report.status).toBe("PASS");
    expect(report.releaseDecision).toBe(
      ownerReady
        ? "PRIVATE_INTERNAL_RELEASE_READY"
        : "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    );
    expect(report.exactGitRevision).toBe(
      bindings.head,
    );
    expect(
      report.publicReleaseAuthorized,
    ).toBe(false);
    expect(report.requirementCount).toBe(207);
    expect(report.taskCount).toBe(57);
    expect(
      report.prerequisiteTaskCount,
    ).toBe(56);
    expect(
      report.prerequisiteClosureBasis,
    ).toBe(
      "canonical task graph + structured historical acceptance snapshot + exact-source T054 freshness + hash-bound production-entrypoint revalidation; STATUS prose is not convergence evidence",
    );
    expect(
      report.stableRequirementChanges,
    ).toBe(9);
    expect(report.addedStableRequirements).toEqual(closure.addedStableRequirements);
    expect(report.failedCheckIds).toEqual([]);
    expect(report.exactGitRevision).toMatch(
      /^[a-f0-9]{40}$/,
    );
    if (ownerEntry !== null) {
      expect(ownerEntry).toMatchObject({
        role: "owner-live-qualification",
        gitRevision: bindings.head,
        userscriptSha256: bindings.userscriptSha256,
      });
      expect(ownerEntry.sha256).toMatch(
        /^[a-f0-9]{64}$/,
      );
    } else {
      expect(ownerEntry).toBeNull();
    }
  });

  it("does not use STATUS prose as convergence evidence and requires the production entrypoint gate", async () => {
    const [report, source] = await Promise.all([
      readJson(
        "test-results/convergence/t055/t055-convergence.json",
      ),
      readFile(
        path.join(
          root,
          "scripts/t055-convergence.mjs",
        ),
        "utf8",
      ),
    ]);

    expect(source).not.toContain(
      'path.join(root, "STATUS.md")',
    );
    expect(source).not.toMatch(
      /accepted-complete/,
    );

    const checks = report.checks as {
      id: string;
      pass: boolean;
    }[];
    expect(checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "canonical-governance-source-identities",
          pass: true,
        }),
        expect.objectContaining({
          id: "primary-coverage-fixpoint",
          pass: true,
        }),
        expect.objectContaining({
          id: "added-stable-requirement-definitions",
          pass: true,
        }),
        expect.objectContaining({
          id: "prerequisite-task-graph-closure",
          pass: true,
        }),
        expect.objectContaining({
          id: "structured-historical-task-acceptance",
          pass: true,
        }),
        expect.objectContaining({
          id: "production-audit-reopened-task-set",
          pass: true,
        }),
        expect.objectContaining({
          id: "current-prerequisite-task-acceptance",
          pass: true,
        }),
        expect.objectContaining({
          id: "production-entrypoint-qualified",
          pass: true,
        }),
      ]),
    );
  });

  it("binds private readiness to independent owner evidence and withholds it while that gate is pending", async () => {
    const [report, owner, bindings] =
      await Promise.all([
        readJson(
          "test-results/convergence/t055/t055-convergence.json",
        ),
        readJson(
          "qualification/owner-live-qualification.json",
        ),
        exactCandidateBindings(),
      ]);
    const ownerEntry = ownerLiveEntry(report);
    const ownerMatched = ownerEntry !== null;
    const ownerReady =
      report.evidenceMode === "FINAL_CANDIDATE" &&
      ownerMatched;

    expect(
      report.publicReleaseAuthorized,
    ).toBe(false);
    expect(
      report.ownerLiveQualification,
    ).toEqual({
      status: owner.status,
      exactSourceMatched: ownerMatched,
      readinessGateSatisfied: ownerReady,
      evidencePath:
        "qualification/owner-live-qualification.json",
      externalEvidenceSha256: ownerEntry?.sha256 ?? null,
    });
    expect(
      report.releaseDecision,
    ).toBe(
      ownerReady
        ? "PRIVATE_INTERNAL_RELEASE_READY"
        : "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    );
    if (ownerEntry !== null) {
      expect(ownerEntry).toMatchObject({
        role: "owner-live-qualification",
        gitRevision: bindings.head,
        userscriptSha256: bindings.userscriptSha256,
      });
      expect(ownerEntry.sha256).toMatch(
        /^[a-f0-9]{64}$/,
      );
    } else {
      expect(ownerMatched).toBe(false);
    }
    if (ownerReady) {
      expect(
        report.ownerLiveQualification,
      ).toMatchObject({
        exactSourceMatched: true,
        readinessGateSatisfied: true,
        externalEvidenceSha256: ownerEntry?.sha256,
      });
    } else {
      expect(report.status).toBe("PASS");
      expect(report.releaseDecision).toBe(
        "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      );
      expect(
        report.ownerLiveQualification,
      ).toMatchObject({
        status: "PENDING_OWNER_QUALIFICATION",
        readinessGateSatisfied: false,
      });
    }
  });

  it("retains the exact support and compliance limitations instead of broadening the release claim", async () => {
    const report =
      await readJson(
        "test-results/convergence/t055/t055-convergence.json",
      );

    expect(
      report.supportedBrowserManagerPairs,
    ).toEqual([
      "chromium+violentmonkey",
    ]);
    expect(
      report.liveAcquisitionStatus,
    ).toBe("LIVE_BACKUP_RESTORATION_IN_PROGRESS");

    const limitations =
      report.knownLimitations as string[];
    expect(limitations).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /signed-in ChatGPT acquisition is implemented.*owner-authorized exact-build live qualification passes/i,
        ),
        expect.stringMatching(
          /Google Docs.*not executed.*not claimed/i,
        ),
        expect.stringMatching(
          /public release number.*publicReleaseAuthorized/i,
        ),
      ]),
    );
  });

  it("publishes a deterministic SHA-256 sidecar for the final convergence report", async () => {
    const reportPath =
      path.join(
        root,
        "test-results/convergence/t055/t055-convergence.json",
      );
    const reportBytes =
      await readFile(reportPath);
    const sidecar =
      await readFile(
        path.join(
          root,
          "test-results/convergence/t055/t055-convergence.sha256",
        ),
        "utf8",
      );
    const expected =
      createHash("sha256")
        .update(reportBytes)
        .digest("hex");

    expect(sidecar.trim()).toBe(
      expected +
        "  t055-convergence.json",
    );
  });

  it("preserves the canonical Drive source identities in convergence evidence", async () => {
    const report =
      await readJson(
        "test-results/convergence/t055/t055-convergence.json",
      );
    expect(report.canonicalSources).toEqual(expectedSources);
  });
});

const userscriptSha256 =
  "455be99a0146219897e4736ab715f37508aa3db56ac9b127cffa2fe93fc3858f";
const fingerprintDigest = "a".repeat(64);
function boundInput(
  overrides: Record<string, unknown> = {},
) {
  return {
    suiteB: {
      supportClaimAllowed: true,
      candidateSha256: userscriptSha256,
      matrix: [
        {
          id: "chromium+violentmonkey",
          status: "pass",
          candidateSha256: userscriptSha256,
        },
      ],
    },
    claimedCombinations: [
      "chromium+violentmonkey",
    ],
    currentUserscriptSha256: userscriptSha256,
    evidenceUserscriptSha256: userscriptSha256,
    recomputedFingerprintDigest:
      fingerprintDigest,
    storedFingerprintDigest:
      fingerprintDigest,
    evidenceFingerprintDigest:
      fingerprintDigest,
    ...overrides,
  };
}

describe("T055 hash-bound convergence predicates", () => {
  it("rejects a Suite B flag without a hash-bound pass row", () => {
    const failures =
      collectConvergenceHashGateFailures(
        boundInput({
          suiteB: {
            supportClaimAllowed: true,
            candidateSha256: "0".repeat(64),
            matrix: [],
          },
        }),
      );
    expect(
      failures.map((entry) => entry.id),
    ).toContain("suite-b-hash-bound");
  });

  it("rejects a userscript hash differing from exactSource.userscript.sha256", () => {
    const failures =
      collectConvergenceHashGateFailures(
        boundInput({
          currentUserscriptSha256:
            "b".repeat(64),
        }),
      );
    expect(
      failures.map((entry) => entry.id),
    ).toContain("userscript-hash-current");
  });

  it("rejects a recomputed fingerprint differing from the stored T054 digest", () => {
    const failures =
      collectConvergenceHashGateFailures(
        boundInput({
          recomputedFingerprintDigest:
            "c".repeat(64),
        }),
      );
    expect(
      failures.map((entry) => entry.id),
    ).toContain(
      "t054-fingerprint-recomputed",
    );
  });

  it("accepts hash-bound fixtures and does not treat owner-pending qualification as an input", async () => {
    const source =
      await readFile(
        path.join(
          root,
          "scripts/t055-convergence.mjs",
        ),
        "utf8",
      );
    expect(source).toContain(
      "computeQualificationFingerprint",
    );
    expect(source).toContain(
      "collectConvergenceHashGateFailures",
    );
    expect(source).toContain(
      "dist/chatgpt-backup-manager.user.js",
    );
    expect(
      collectConvergenceHashGateFailures(
        boundInput(),
      ),
    ).toEqual([]);
    expect(source).toContain(
      "PENDING_OWNER_QUALIFICATION",
    );
    expect(source).not.toContain(
      "ownerLiveQualification.status !==",
    );
  });
});

const blockerPolicyPath = "qualification/t055-release-blockers.json";
const repository = "priyanshusharmapc/CBM";
const observationTime = Date.parse("2026-12-02T15:00:00Z");
const observationCandidate = {
  head: "a".repeat(40),
  sourceTree: "b".repeat(40),
  committedAtMs: observationTime - 1000,
  repository,
};
const issue = { number: 42, title: "Update help text", labels: ["documentation"] };

function digest(value: string | Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

function observation(
  candidate = observationCandidate,
  observedAtUtc = new Date(observationTime).toISOString(),
  openIssues = [issue],
) {
  const responsePayload = {
    issues: openIssues.map((row) => ({ ...row, labels: row.labels.map((name) => ({ name })) })),
    total_count: openIssues.length,
  };
  return {
    schemaVersion: 1,
    repository,
    query: `repo:${repository} is:issue is:open`,
    observer: "synthetic test fixture",
    candidateCommit: candidate.head,
    candidateSourceTree: candidate.sourceTree,
    observedAtUtc,
    openIssues,
    resultCount: openIssues.length,
    openP0P1Issues: [],
    openCorrectnessBlockers: [],
    responsePayload,
    responseSha256: digest(stableJson(responsePayload)),
  };
}

describe("T055 blocker observation", () => {
  it("uses the public repository identity from the tracked blocker policy", async () => {
    const policy = await readJson(blockerPolicyPath);
    expect(policy.repository).toBe(repository);
  });

  it("permits unrelated open issues and accepts the 24-hour boundary", () => {
    expect(blockerObservationFailure(observation(), observationCandidate, observationTime)).toBeNull();
    expect(blockerObservationFailure(observation(), observationCandidate, observationTime + 86_400_000)).toBeNull();
  });

  it.each([
    ["wrong root", { candidateCommit: "c".repeat(40) }, /root commit and source tree/],
    ["wrong source tree", { candidateSourceTree: "c".repeat(40) }, /root commit and source tree/],
    ["wrong repository", { repository: "other/repo" }, /invalid blocker observation/],
    ["wrong count", { resultCount: 0 }, /issue count/],
    ["wrong payload digest", { responseSha256: "0".repeat(64) }, /mismatched SHA-256/],
    ["wrong issue projection", { openIssues: [{ ...issue, labels: [] }] }, /differs from the response payload/],
    ["non-UTC time", { observedAtUtc: "2026-12-02T20:30:00+05:30" }, /ISO 8601 UTC/],
    ["before commit", { observedAtUtc: "2026-12-02T14:59:58Z" }, /at or after/],
    ["future time", { observedAtUtc: "2026-12-02T15:00:01Z" }, /no later than now/],
    ["explicit P1", { openP0P1Issues: [42] }, /classified open/],
    ["unlabelled correctness", { openCorrectnessBlockers: [42] }, /classified open/],
  ] as const)("rejects %s", (_case, overrides, message) => {
    expect(blockerObservationFailure({ ...observation(), ...overrides }, observationCandidate, observationTime)).toMatch(message);
  });

  it("rejects a stale observation or an issue with a blocker label", () => {
    expect(blockerObservationFailure(observation(), observationCandidate, observationTime + 86_400_001)).toMatch(/within 24 hours/);
    for (const label of ["P0", "priority: P1", "release-blocking-correctness"]) {
      const record = observation(observationCandidate, undefined, [{ ...issue, labels: [label] }]);
      expect(blockerObservationFailure(record, observationCandidate, observationTime)).toMatch(/blocker: #42/);
    }
  });
});

function ownerLiveFixture(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    gate: "OWNER_AUTHORIZED_SIGNED_IN_LIVE_BACKUP",
    status: "PASS",
    exactSource: {
      gitRevision: "a".repeat(40),
      userscriptSha256: "b".repeat(64),
    },
    runModes: {
      currentThread: "PASS",
      incrementalSync: "PASS",
      fullExport: "PASS",
    },
    successState: "PASS",
    canonicalCounts: { selected: 3, completed: 3, committed: 1, unchanged: 2, failed: 0 },
    archiveVerification: { status: "PASS" },
    httpStatusClassSummary: { "2xx": 3 },
    credentialsPersisted: false,
    conversationBodiesPersistedInEvidence: false,
    protectiveMeasureBypass: false,
    notes: "Sanitized synthetic owner-live fixture.",
    ...overrides,
  };
}

describe("T055 owner-live evidence", () => {
  const candidate = {
    head: "a".repeat(40),
    userscriptSha256: "b".repeat(64),
  };

  it("accepts only the tracked pending sentinel as the in-checkout record", async () => {
    const sentinel = await readJson("qualification/owner-live-qualification.json");
    expect(trackedOwnerLiveIsSentinel(sentinel)).toBe(true);
    expect(trackedOwnerLiveIsSentinel({
      ...sentinel,
      status: "PASS",
      exactSource: { gitRevision: candidate.head, userscriptSha256: candidate.userscriptSha256 },
    })).toBe(false);
    expect(trackedOwnerLiveIsSentinel({
      ...sentinel,
      exactSource: { gitRevision: candidate.head, userscriptSha256: null },
    })).toBe(false);
  });

  it("accepts a complete sanitized external PASS bound to the candidate and userscript", () => {
    expect(ownerLiveEvidenceFailure(ownerLiveFixture(), candidate)).toBeNull();
  });

  it.each([
    ["wrong candidate", { exactSource: { gitRevision: "c".repeat(40), userscriptSha256: candidate.userscriptSha256 } }],
    ["wrong userscript hash", { exactSource: { gitRevision: candidate.head, userscriptSha256: "c".repeat(64) } }],
    ["pending status", { status: "PENDING_OWNER_QUALIFICATION" }],
    ["partial modes", { runModes: { currentThread: "PASS", incrementalSync: "PENDING", fullExport: "PASS" } }],
    ["missing success", { successState: null }],
    ["persisted credentials", { credentialsPersisted: true }],
    ["persisted bodies", { conversationBodiesPersistedInEvidence: true }],
    ["bypass", { protectiveMeasureBypass: true }],
    ["missing canonical counts", { canonicalCounts: null }],
    ["invalid canonical counts", { canonicalCounts: { selected: 3, completed: 3, committed: 1, unchanged: 1, failed: 0 } }],
    ["failed canonical run", { canonicalCounts: { selected: 3, completed: 3, committed: 1, unchanged: 2, failed: 1 } }],
    ["non-integer canonical counts", { canonicalCounts: { selected: 3, completed: 3, committed: 1.5, unchanged: 1.5, failed: 0 } }],
    ["missing archive verification", { archiveVerification: null }],
    ["failed archive verification", { archiveVerification: { status: "FAIL" } }],
    ["unlabelled archive verification", { archiveVerification: { result: "PASS" } }],
    ["missing HTTP evidence", { httpStatusClassSummary: null }],
    ["malformed HTTP status class", { httpStatusClassSummary: { "2xx": 3, "6xx": 1 } }],
    ["numeric HTTP status class", { httpStatusClassSummary: { "200": 3 } }],
    ["non-integer HTTP count", { httpStatusClassSummary: { "2xx": 3.5 } }],
    ["string HTTP count", { httpStatusClassSummary: { "2xx": "3" } }],
    ["negative HTTP count", { httpStatusClassSummary: { "2xx": -1 } }],
    ["unsupported field", { conversationBody: "must not be accepted" }],
  ] as const)("rejects %s", (_case, overrides) => {
    expect(ownerLiveEvidenceFailure(ownerLiveFixture(overrides), candidate)).toEqual(expect.any(String));
  });
});

describe("T055 qualification modes", () => {
  it.each(["nested", "flattened"] as const)("binds an external observation and refuses an integration report or a changed checkout (%s checkout layout)", async (layout) => {
    const temporary = await mkdtemp(path.join(tmpdir(), "t055-modes-"));
    const checkout = path.join(temporary, "checkout");
    // nested: the package lives in <repo>/source. flattened: the package is the repository root.
    const source = layout === "nested" ? path.join(checkout, "source") : checkout;
    const packageStatusPath = layout === "nested" ? "source/package.json" : "package.json";
    const observationPath = path.join(temporary, "observation.json");
    const reportDirectory = path.join(source, "test-results/convergence/t055");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: checkout, encoding: "utf8" }).trim();
    const save = async (name: string, data: unknown) => {
      const file = path.join(source, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, JSON.stringify(data));
    };
    const run = (args: string[], nodeOptions: string[] = [], env: NodeJS.ProcessEnv = {}) => {
      const result = spawnSync(process.execPath, [
        ...nodeOptions, path.join(root, "scripts/t055-convergence.mjs"), ...args,
      ], { cwd: source, encoding: "utf8", timeout: 15_000, env: { ...process.env, ...env } });
      expect(result.error).toBeUndefined();
      return { exit: result.status, output: result.stdout + result.stderr };
    };
    const integrationPath = path.join(reportDirectory, "t055-convergence.json");
    const finalPath = path.join(reportDirectory, "final-candidate-convergence.json");
    try {
      await mkdir(source, { recursive: true });
      git("init", "-q");
      await writeFile(path.join(source, ".gitignore"), "/test-results/\n/dist/\n");
      await writeFile(path.join(source, "package.json"), "{}");
      await writeFile(path.join(source, "package-lock.json"), "{}");
      for (const name of [
        blockerPolicyPath, "qualification/t055-requirement-closure-snapshot.json",
        "qualification/t055-task-acceptance-snapshot.json", "qualification/owner-live-qualification.json",
        "docs/RELEASE_PROCESS.md",
      ]) {
        await mkdir(path.dirname(path.join(source, name)), { recursive: true });
        await copyFile(path.join(root, name), path.join(source, name));
      }
      const actualPolicy = await readJson("qualification/revalidation-policy.json");
      expect(actualPolicy.criticalAssets).toContain(blockerPolicyPath);
      const policy = {
        schemaVersion: 1, policyId: "synthetic-t054-policy",
        supportClaimRequiredGates: [], releaseClaimRequiredGates: ["PRODUCTION_ENTRYPOINT", "G-OUT", "G-READER-SCALE"],
        criticalAssets: [blockerPolicyPath], criticalDependencies: [],
      };
      await save("qualification/revalidation-policy.json", policy);
      git("add", ".");
      git("-c", "user.name=T055 Test", "-c", "user.email=t055@example.invalid", "-c", "commit.gpgSign=false",
        "-c", "core.hooksPath=" + path.join(temporary, "no-hooks"), "commit", "-qm", "Synthetic T055 candidate");
      const head = git("rev-parse", "HEAD");
      // The CLI runs in the package directory and must resolve the same tree in both layouts.
      const sourceTree = execFileSync("git", ["rev-parse", "HEAD:./"], { cwd: source, encoding: "utf8" }).trim();
      if (layout === "nested") expect(sourceTree).toBe(git("rev-parse", "HEAD:source"));
      else expect(sourceTree).toBe(git("rev-parse", "HEAD^{tree}"));
      const committedAtMs = Number(git("show", "-s", "--format=%ct", head)) * 1000;
      const candidate = { head, sourceTree, committedAtMs, repository };
      const external = observation(candidate, new Date().toISOString());
      await writeFile(observationPath, JSON.stringify(external));
      const evidenceHash = digest(await readFile(observationPath));
      const ledgerHash = digest(await readFile(path.join(source, blockerPolicyPath)));
      const fingerprint = await computeQualificationFingerprint(source, policy);

      await seedConvergencePrerequisites(source, head, fingerprint.digest, save);
      const finalArgs = ["--final-candidate", head, "--blocker-observation", observationPath];
      const verifyArgs = ["--verify-final-candidate", ...finalArgs.slice(1)];
      expect(run([])).toMatchObject({ exit: 0, output: expect.stringContaining("INTEGRATION convergence PASS") });
      const integrationReport = await readFile(integrationPath, "utf8");
      expect(JSON.parse(integrationReport)).toMatchObject({ evidenceMode: "INTEGRATION", blockerObservation: "NOT_PROVIDED", externalEvidence: [] });
      expect(run(verifyArgs).exit).toBe(1);
      await copyFile(integrationPath, finalPath);
      expect(run(verifyArgs)).toMatchObject({ exit: 1, output: expect.stringContaining("requires FINAL_CANDIDATE evidence") });
      expect(run(finalArgs)).toMatchObject({ exit: 0, output: expect.stringContaining("FINAL_CANDIDATE convergence PASS") });
      const finalReport = await readFile(finalPath, "utf8");
      expect(JSON.parse(finalReport)).toMatchObject({
        status: "PASS", evidenceMode: "FINAL_CANDIDATE", exactGitRevision: head, exactSourceTree: sourceTree,
        blockerObservation: "VERIFIED", releaseDecision: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
        externalEvidence: [{ role: "github-blocker-observation", sha256: evidenceHash, responseSha256: external.responseSha256 }],
      });
      expect(run(verifyArgs).exit).toBe(0);
      expect(await readFile(integrationPath, "utf8")).toBe(integrationReport);
      expect(git("status", "--porcelain", "--untracked-files=all")).toBe("");
      expect(digest(await readFile(path.join(source, blockerPolicyPath)))).toBe(ledgerHash);
      expect((await computeQualificationFingerprint(source, policy)).digest).toBe(fingerprint.digest);

      const ownerSentinelPath = path.join(source, "qualification/owner-live-qualification.json");
      const ownerSentinelBytes = await readFile(ownerSentinelPath);
      const ownerLivePath = path.join(temporary, "owner-live-evidence.json");
      const userscriptSha256 = digest(await readFile(path.join(source, "dist/chatgpt-backup-manager.user.js")));
      await writeFile(ownerLivePath, JSON.stringify(ownerLiveFixture({
        exactSource: { gitRevision: head, userscriptSha256 },
      })));
      const ownerLiveSha256 = digest(await readFile(ownerLivePath));
      const readyArgs = [...finalArgs, "--owner-live-evidence", ownerLivePath];
      expect(run(readyArgs)).toMatchObject({
        exit: 0, output: expect.stringContaining("PRIVATE_INTERNAL_RELEASE_READY"),
      });
      const readyReport = JSON.parse(await readFile(finalPath, "utf8"));
      expect(readyReport).toMatchObject({
        status: "PASS",
        releaseDecision: "PRIVATE_INTERNAL_RELEASE_READY",
        ownerLiveQualification: {
          exactSourceMatched: true,
          readinessGateSatisfied: true,
          externalEvidenceSha256: ownerLiveSha256,
        },
        externalEvidence: [
          { role: "github-blocker-observation" },
          {
            role: "owner-live-qualification",
            sha256: ownerLiveSha256,
            gitRevision: head,
            userscriptSha256,
          },
        ],
      });
      const ownerEntry = readyReport.externalEvidence.find(
        (entry: { role?: string }) => entry.role === "owner-live-qualification",
      );
      expect(ownerEntry).not.toHaveProperty("path");
      expect(JSON.stringify(ownerEntry)).not.toContain(temporary);
      expect(readyReport.ownerLiveQualification).not.toHaveProperty("externalEvidencePath");
      expect(JSON.stringify(readyReport)).not.toContain(ownerLivePath);
      expect(JSON.stringify(readyReport)).not.toContain(ownerLivePath.replaceAll("\\", "\\\\"));
      expect(JSON.stringify(readyReport)).not.toContain("externalEvidencePath");
      const ownerEvidenceCheck = readyReport.checks.find(
        (entry: { id?: string }) => entry.id === "owner-live-evidence-valid",
      );
      expect(ownerEvidenceCheck).toMatchObject({
        pass: true,
        detail: "external owner live evidence verified and bound to the exact candidate and userscript",
      });
      expect(run([...verifyArgs, "--owner-live-evidence", ownerLivePath]).exit).toBe(0);

      const ownerLiveBytes = await readFile(ownerLivePath);
      await writeFile(ownerLivePath, JSON.stringify({
        ...JSON.parse(ownerLiveBytes.toString("utf8")),
        notes: "changed after the release-ready report",
      }));
      expect(run([...verifyArgs, "--owner-live-evidence", ownerLivePath])).toMatchObject({
        exit: 1,
        output: expect.stringContaining("does not match the release-ready report"),
      });
      await writeFile(ownerLivePath, ownerLiveBytes);
      expect(run([...verifyArgs, "--owner-live-evidence", ownerLivePath]).exit).toBe(0);

      for (const [name, exactSource, message] of [
        ["wrong revision", { gitRevision: "c".repeat(40), userscriptSha256 }, "not bound to the exact candidate and userscript"],
        ["wrong userscript", { gitRevision: head, userscriptSha256: "c".repeat(64) }, "not bound to the exact candidate and userscript"],
      ] as const) {
        await writeFile(ownerLivePath, JSON.stringify(ownerLiveFixture({ exactSource })));
        expect(run(readyArgs), name).toMatchObject({
          exit: 1,
          output: expect.stringContaining(message),
        });
      }
      await writeFile(ownerLivePath, ownerLiveBytes);
      expect(run([...verifyArgs, "--owner-live-evidence", ownerLivePath]).exit).toBe(0);

      // A supported symlink is only an alias: the real target and the supplied
      // path must both stay outside the checkout.
      const ownerAliasPath = path.join(temporary, "owner-live-alias.json");
      let symlinkSupported = true;
      try {
        await symlink(ownerLivePath, ownerAliasPath);
      } catch {
        symlinkSupported = false;
      }
      if (symlinkSupported) {
        expect(run([...verifyArgs, "--owner-live-evidence", ownerAliasPath]).exit).toBe(0);
        const insideAlias = path.join(source, "test-results/owner-live-alias.json");
        await symlink(ownerLivePath, insideAlias);
        expect(run([...finalArgs, "--owner-live-evidence", insideAlias])).toMatchObject({
          exit: 1, output: expect.stringContaining("outside the checkout"),
        });
        const insideTarget = path.join(source, "test-results/owner-live-target.json");
        await copyFile(ownerLivePath, insideTarget);
        const outsideAlias = path.join(temporary, "owner-live-to-inside.json");
        await symlink(insideTarget, outsideAlias);
        expect(run([...finalArgs, "--owner-live-evidence", outsideAlias])).toMatchObject({
          exit: 1, output: expect.stringContaining("outside the checkout"),
        });
      }

      expect(run(verifyArgs)).toMatchObject({
        exit: 1, output: expect.stringContaining("requires --owner-live-evidence"),
      });
      expect(git("status", "--porcelain", "--untracked-files=all")).toBe("");
      expect(await readFile(ownerSentinelPath)).toEqual(ownerSentinelBytes);
      expect((await computeQualificationFingerprint(source, policy)).digest).toBe(fingerprint.digest);

      // External owner evidence may be inspected in integration mode, but it cannot
      // produce release readiness outside FINAL_CANDIDATE mode.
      expect(run(["--owner-live-evidence", ownerLivePath])).toMatchObject({ exit: 0 });
      const integrationOwnerReport = JSON.parse(await readFile(integrationPath, "utf8"));
      expect(integrationOwnerReport).toMatchObject({
        evidenceMode: "INTEGRATION",
        releaseDecision: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
        ownerLiveQualification: {
          exactSourceMatched: true,
          readinessGateSatisfied: false,
        },
      });
      expect(run([])).toMatchObject({ exit: 0 });
      expect(await readFile(integrationPath, "utf8")).toBe(integrationReport);

      // Restore the pending final report before the remaining negative cases.
      expect(run(finalArgs)).toMatchObject({ exit: 0 });
      expect(run(verifyArgs)).toMatchObject({ exit: 0 });
      expect(await readFile(finalPath, "utf8")).toBe(finalReport);

      const trackedPass = {
        ...JSON.parse(ownerSentinelBytes.toString("utf8")),
        status: "PASS",
        exactSource: { gitRevision: head, userscriptSha256 },
        runModes: { currentThread: "PASS", incrementalSync: "PASS", fullExport: "PASS" },
        successState: "PASS",
        canonicalCounts: { selected: 3, completed: 3, committed: 1, unchanged: 2, failed: 0 },
        archiveVerification: { status: "PASS" },
        httpStatusClassSummary: { "2xx": 3 },
      };
      await writeFile(ownerSentinelPath, JSON.stringify(trackedPass));
      expect(run([])).toMatchObject({
        exit: 1,
        output: expect.stringContaining("owner-live-qualification-record-safe"),
      });
      await writeFile(ownerSentinelPath, ownerSentinelBytes);
      expect(run([])).toMatchObject({ exit: 0 });
      expect(await readFile(integrationPath, "utf8")).toBe(integrationReport);
      expect((await computeQualificationFingerprint(source, policy)).digest).toBe(fingerprint.digest);

      const missingOwnerPath = path.join(temporary, "missing-owner-live.json");
      expect(run([...finalArgs, "--owner-live-evidence", missingOwnerPath])).toMatchObject({
        exit: 1,
        output: expect.stringContaining("readable file outside the checkout"),
      });
      const insideOwnerPath = path.join(source, "test-results/owner-live.json");
      await copyFile(ownerLivePath, insideOwnerPath);
      expect(run([...finalArgs, "--owner-live-evidence", insideOwnerPath])).toMatchObject({
        exit: 1,
        output: expect.stringContaining("outside the checkout"),
      });

      const ownerFaultPreload = path.join(temporary, "owner-fault.mjs");
      await writeFile(ownerFaultPreload, `
        import fs from "node:fs";
        import { syncBuiltinESMExports } from "node:module";
        const stat = fs.promises.stat;
        const readFile = fs.promises.readFile;
        const fault = process.env.T055_OWNER_FAULT;
        const ownerPath = (value) => String(value).endsWith("owner-live-evidence.json");
        fs.promises.stat = (...args) => {
          if (fault === "stat" && ownerPath(args[0])) {
            const error = new Error("EACCES: permission denied, stat '" + String(args[0]) + "'");
            error.code = "EACCES";
            return Promise.reject(error);
          }
          return stat(...args);
        };
        fs.promises.readFile = (...args) => {
          if (fault === "readFile" && ownerPath(args[0])) {
            const error = new Error("EACCES: permission denied, open '" + String(args[0]) + "'");
            error.code = "EACCES";
            return Promise.reject(error);
          }
          return readFile(...args);
        };
        syncBuiltinESMExports();
      `);
      for (const fault of ["stat", "readFile"]) {
        const failedRun = run(
          [...finalArgs, "--owner-live-evidence", ownerLivePath],
          ["--import", pathToFileURL(ownerFaultPreload).href],
          { T055_OWNER_FAULT: fault },
        );
        expect(failedRun, fault).toMatchObject({
          exit: 1,
          output: expect.stringContaining("readable file outside the checkout"),
        });
        const reportMatch = /T055 failed check report: (.+)/u.exec(failedRun.output);
        expect(reportMatch, fault).not.toBeNull();
        const failedReportPath = reportMatch?.[1]?.trim();
        expect(failedReportPath, fault).toBeTruthy();
        const failedReport = await readFile(failedReportPath!, "utf8");
        expect(failedReport, fault).not.toContain(ownerLivePath);
        expect(failedReport, fault).not.toContain(ownerLivePath.replaceAll("\\", "\\\\"));
        expect(failedReport, fault).toContain("readable file outside the checkout");
      }

      const statusPath = "test-results/revalidation/t054-release-status.json";
      const freshStatus = await readFile(path.join(source, statusPath), "utf8");
      const freshT054 = JSON.parse(freshStatus);
      await save(statusPath, { state: "STALE" });
      expect(run(finalArgs)).toMatchObject({
        exit: 1, output: expect.stringMatching(/final-candidate-convergence-failed-[\da-f-]+\.json/u),
      });
      expect(await readFile(finalPath, "utf8")).toBe(finalReport);
      await writeFile(path.join(source, statusPath), freshStatus);

      // Verification re-applies the shared T054 release-state predicate even
      // when the receipt bindings themselves remain intact.
      await save(statusPath, {
        ...freshT054,
        state: "STALE",
        releaseOrSupportClaimAllowed: false,
      });
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("T054 release state is not a FRESH release claim"),
      });
      await writeFile(path.join(source, statusPath), freshStatus);
      expect(run(verifyArgs).exit).toBe(0);

      await save(statusPath, {
        ...freshT054,
        currentFingerprintDigest: "0".repeat(64),
      });
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("T049 release evidence does not carry the T054 fingerprint"),
      });
      await writeFile(path.join(source, statusPath), freshStatus);
      expect(run(verifyArgs).exit).toBe(0);

      const gOutReceiptPath = path.join(source, "test-results/g-out/final-candidate-receipt.json");
      const readerScaleReceiptPath = path.join(source, "test-results/g-reader-scale/receipt.json");
      const t049Path = path.join(source, "test-results/release/t049/release-evidence.json");
      const gOutReceiptBytes = await readFile(gOutReceiptPath);
      const readerScaleReceiptBytes = await readFile(readerScaleReceiptPath);
      const t049Bytes = await readFile(t049Path);
      const expectFailedReceiptCheck = async (id: string) => {
        expect(run(finalArgs)).toMatchObject({
          exit: 1,
          output: expect.stringContaining(id),
        });
        expect(await readFile(finalPath, "utf8")).toBe(finalReport);
      };

      // Verification rehashes the receipts and rejects replacement after T054.
      await writeFile(gOutReceiptPath, JSON.stringify({ synthetic: "replaced G-OUT" }) + "\n");
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("do not match the T054 receipt bindings"),
      });
      await writeFile(gOutReceiptPath, gOutReceiptBytes);
      expect(run(verifyArgs).exit).toBe(0);

      await rm(gOutReceiptPath);
      await expectFailedReceiptCheck("t054-release-receipts-current");
      await writeFile(gOutReceiptPath, gOutReceiptBytes);

      await writeFile(readerScaleReceiptPath, JSON.stringify({ synthetic: "replaced reader scale" }) + "\n");
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("do not match the T054 receipt bindings"),
      });
      await writeFile(readerScaleReceiptPath, readerScaleReceiptBytes);
      expect(run(verifyArgs).exit).toBe(0);
      await writeFile(readerScaleReceiptPath, JSON.stringify({ synthetic: "replaced reader scale" }) + "\n");
      await expectFailedReceiptCheck("t054-release-receipts-current");
      await writeFile(readerScaleReceiptPath, readerScaleReceiptBytes);

      // L1: receipt bytes can still match T054 bindings after dist is rebuilt.
      // T055 must validate the receipts against the current candidate build.
      const userscriptPath = path.join(source, "dist/chatgpt-backup-manager.user.js");
      const userscriptBytes = await readFile(userscriptPath);
      const differentUserscript = Buffer.from(
        userscriptBytes.toString("utf8").replace(
          "synthetic userscript bytes",
          "different synthetic userscript bytes",
        ),
      );
      await writeFile(userscriptPath, differentUserscript);
      const staleDist = run(finalArgs);
      expect(staleDist.exit).toBe(1);
      expect(staleDist.output).toContain("t054-release-receipts-candidate");
      expect(staleDist.output).toContain("not bound to the current userscript hash");
      expect(await readFile(finalPath, "utf8")).toBe(finalReport);
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("not bound to the current userscript hash"),
      });
      await writeFile(userscriptPath, userscriptBytes);
      expect(run(verifyArgs).exit).toBe(0);

      await save(statusPath, { ...freshT054, receiptBindings: undefined });
      await expectFailedReceiptCheck("t054-release-receipts-bound");
      await save(statusPath, {
        ...freshT054,
        receiptBindings: { gOutSha256: freshT054.receiptBindings.gOutSha256 },
      });
      await expectFailedReceiptCheck("t054-release-receipts-bound");
      await save(statusPath, {
        ...freshT054,
        receiptBindings: {
          gOutSha256: "not-a-sha256",
          readerScaleSha256: freshT054.receiptBindings.readerScaleSha256,
        },
      });
      await expectFailedReceiptCheck("t054-release-receipts-bound");
      await save(statusPath, {
        ...freshT054,
        requiredGates: ["PRODUCTION_ENTRYPOINT"],
      });
      await expectFailedReceiptCheck("t054-release-freshness");
      await save(statusPath, {
        ...freshT054,
        freshPassedGates: ["PRODUCTION_ENTRYPOINT"],
      });
      await expectFailedReceiptCheck("t054-release-freshness");
      await writeFile(path.join(source, statusPath), freshStatus);

      const t049 = JSON.parse(t049Bytes.toString("utf8"));
      await save("test-results/release/t049/release-evidence.json", {
        ...t049,
        qualification: {
          ...t049.qualification,
          dependencyRevalidation: {
            fingerprint: t049.qualification.dependencyRevalidation.fingerprint,
          },
        },
      });
      await expectFailedReceiptCheck("t054-release-receipts-bound");
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("T049 release evidence does not carry the T054 receipt bindings"),
      });
      await save("test-results/release/t049/release-evidence.json", {
        ...t049,
        qualification: {
          ...t049.qualification,
          dependencyRevalidation: {
            fingerprint: t049.qualification.dependencyRevalidation.fingerprint,
            receiptBindings: {
              gOutSha256: "0".repeat(64),
              readerScaleSha256: freshT054.receiptBindings.readerScaleSha256,
            },
          },
        },
      });
      await expectFailedReceiptCheck("t054-release-receipts-bound");
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("T049 release evidence does not carry the T054 receipt bindings"),
      });
      await writeFile(t049Path, t049Bytes);
      expect(run(verifyArgs).exit).toBe(0);

      expect(run(finalArgs)).toMatchObject({ exit: 0 });
      expect(run(verifyArgs)).toMatchObject({ exit: 0 });
      expect(await readFile(finalPath, "utf8")).toBe(finalReport);

      const parsedFinalReport = JSON.parse(finalReport);
      await save("test-results/convergence/t055/final-candidate-convergence.json", {
        ...parsedFinalReport,
        t054ReceiptBindings: {
          gOutSha256: "0".repeat(64),
          readerScaleSha256: parsedFinalReport.t054ReceiptBindings.readerScaleSha256,
        },
      });
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("does not carry the T054 receipt bindings and observed receipt hashes"),
      });
      await writeFile(finalPath, finalReport);
      expect(run(verifyArgs).exit).toBe(0);

      await save("test-results/convergence/t055/final-candidate-convergence.json", {
        ...parsedFinalReport,
        releaseReceiptSha256: {
          gOutSha256: parsedFinalReport.releaseReceiptSha256.gOutSha256,
          readerScaleSha256: "0".repeat(64),
        },
      });
      expect(run(verifyArgs)).toMatchObject({
        exit: 1,
        output: expect.stringContaining("does not carry the T054 receipt bindings and observed receipt hashes"),
      });
      await writeFile(finalPath, finalReport);
      expect(run(verifyArgs).exit).toBe(0);

      await writeFile(observationPath, JSON.stringify(external) + "\n");
      expect(run(verifyArgs)).toMatchObject({ exit: 1, output: expect.stringContaining("does not match candidate evidence") });
      const inside = path.join(source, "test-results/observation.json");
      await copyFile(observationPath, inside);
      expect(run([...finalArgs.slice(0, -1), inside])).toMatchObject({
        exit: 1, output: expect.stringContaining("outside the checkout"),
      });
      expect(run(finalArgs.slice(0, -1))).toMatchObject({ exit: 1, output: expect.stringContaining("Usage:") });
      expect(run(["--final-candidate", "c".repeat(40), ...finalArgs.slice(2)])).toMatchObject({
        exit: 1, output: expect.stringContaining("root commit does not match HEAD"),
      });
      for (const [overrides, message] of [
        [{ candidateSourceTree: "c".repeat(40) }, "root commit and source tree"],
        [{ observedAtUtc: new Date(committedAtMs - 86_400_001).toISOString() }, "within 24 hours"],
        [{ observedAtUtc: new Date(Date.now() + 60_000).toISOString() }, "no later than now"],
        [{ openCorrectnessBlockers: [42] }, "classified open"],
      ] as const) {
        await writeFile(observationPath, JSON.stringify({ ...external, ...overrides }));
        expect(run(finalArgs)).toMatchObject({ exit: 1, output: expect.stringContaining(message) });
      }
      await writeFile(observationPath, JSON.stringify(external));
      await writeFile(path.join(source, "dirty-start"), "untracked\n");
      expect(run(finalArgs)).toMatchObject({ exit: 1, output: expect.stringContaining("requires a clean worktree") });
      await rm(path.join(source, "dirty-start"));

      // Trigger the late mutation when the CLI reads T049, after it validates the starting checkout.
      const preload = path.join(temporary, "late-mutation.mjs");
      await writeFile(preload, `
        import fs from "node:fs";
        import { syncBuiltinESMExports } from "node:module";
        const readFile = fs.promises.readFile;
        fs.promises.readFile = (...args) => {
          if (String(args[0]).endsWith("release-evidence.json")) fs.appendFileSync("package.json", "\\n");
          return readFile(...args);
        };
        syncBuiltinESMExports();
      `);
      expect(run(finalArgs, ["--import", pathToFileURL(preload).href])).toMatchObject({
        exit: 1, output: expect.stringContaining("requires a clean worktree"),
      });
      expect(git("status", "--porcelain")).toContain(packageStatusPath);
    } finally {
      await rm(temporary, { recursive: true, force: true, maxRetries: 3 });
    }
  }, 120_000);
});

async function seedConvergencePrerequisites(
  source: string,
  head: string,
  fingerprint: string,
  save: (name: string, data: unknown) => Promise<void>,
) {
  const artifact = "synthetic userscript bytes\nPRODUCT_BUILD_ID = \"synthetic-build-id\";\n";
  const hash = digest(artifact);
  const sourceTree = execFileSync("git", ["rev-parse", "HEAD:./"], {
    cwd: source, encoding: "utf8",
  }).trim();
  const buildId = "synthetic-build-id";
  await mkdir(path.join(source, "dist"));
  await writeFile(path.join(source, "dist/chatgpt-backup-manager.user.js"), artifact);
  const liveAcquisitionStatus = "LIVE_BACKUP_RESTORATION_IN_PROGRESS";
  const claimedCombinations = ["chromium+violentmonkey"];
  const gOutReceipt = {
    status: "FINAL_CANDIDATE_VERIFIED",
    evidenceClass: "final-candidate",
    finalCandidateRerunRequired: false,
    worktreeDirty: false,
    commit: head,
    sourceTree,
    buildId,
    expectedCandidate: { commit: head, buildId },
    build: [{ path: "dist/chatgpt-backup-manager.user.js", sha256: hash }],
  };
  const readerScaleReceipt = {
    gate: "G-READER-SCALE",
    status: "GO",
    evidenceClass: "acceptance",
    worktreeDirty: false,
    commit: head,
    sourceTree,
    buildId,
    userscriptSha256: hash,
  };
  await save("test-results/g-out/final-candidate-receipt.json", gOutReceipt);
  await save("test-results/g-reader-scale/receipt.json", readerScaleReceipt);
  const receiptBindings = {
    gOutSha256: digest(JSON.stringify(gOutReceipt)),
    readerScaleSha256: digest(JSON.stringify(readerScaleReceipt)),
  };
  const productionEntrypoint = {
    gate: "PRODUCTION_ENTRYPOINT", status: "pass", userscriptSha256: hash,
    productionComposition: "production-entrypoint-1", liveAcquisitionStatus,
    runtimeInitialState: "no-active-run", archiveInitialState: "no-archive-selected", workflowModesActionable: true,
    workflowExecution: { fullExport: "committed-1", incrementalSync: "unchanged-1", currentThread: "unchanged-1", recovery: "unavailable-1" },
    canonicalArchiveEvidence: { attachment: "General/Production entrypoint import/Attachments/note.txt" },
    finalAuthorityEvidence: {
      t030ExecutionReportCount: 4, forensicManifestCount: 4, forensicHealthyFinalizedCount: 4, runSummaryCount: 4,
      t030CleanCompleteModes: ["current-thread", "full-export", "incremental-sync"],
    },
    collisionQualification: {
      gate: "T005_PRODUCTION_COLLISION", decisionWindowMs: 10_000, uiDecisionWindowObserved: true,
      manual: { decisionSource: "manual", resultingPath: "General/Production entrypoint import (Version 1)", t030Headline: "clean-complete" },
      timeout: { decisionSource: "timeout", resultingPath: "General/Production entrypoint import (Version 2)", minimumObservedWaitMs: 9_000, t030Headline: "clean-complete" },
    },
    expectedLiveNetworkRequestCount: 3, expectedLiveNetworkRequestClasses: ["session", "inventory", "conversation-or-project"],
    unexpectedNetworkRequestCount: 0,
  };
  await save("test-results/release/t049/release-evidence.json", {
    releaseDecision: "QUALIFIED_FOR_T055_CONVERGENCE_ONLY", t055Required: true,
    exactSource: { gitRevision: head, userscript: { sha256: hash } },
    qualification: {
      suiteB: { claimedCombinations }, suiteA: { largestQualifiedTier: 10_000 },
      crossReader: { status: "pass" }, dependencyRevalidation: { fingerprint, receiptBindings }, productionEntrypoint,
      testInventory: {
        count: 60,
        files: ["tests/release/t049-release-evidence.test.ts", "tests/release/t055-convergence.test.ts", "tests/browser/production-entrypoint.spec.ts"],
      },
    },
    archiveVerification: {
      coreVerifier: "T038", markdownVerifier: "T039", docxVerifier: "T040", optionalOutputVerifier: "T041", allRequiredByReleaseEvidence: true,
    },
    forensicLogger: { owner: "T028", privacyTransformOwner: "T029" },
    compliance: { liveAcquisitionStatus, personalAccountQualification: "owner-authorized-only", protectiveMeasureBypass: false },
    knownLimitations: ["Google Docs not executed"],
    criticalDependencies: Object.fromEntries(Array.from({ length: 10 }, (_, index) =>
      ["fixture-dependency-" + index, { version: "1.0.0", integrity: "sha512-fixture", license: "MIT" }])),
  });
  await save("test-results/revalidation/t054-release-status.json", {
    claim: "release", state: "FRESH", releaseOrSupportClaimAllowed: true, currentFingerprintDigest: fingerprint,
    requiredGates: ["PRODUCTION_ENTRYPOINT", "G-OUT", "G-READER-SCALE"],
    freshPassedGates: ["PRODUCTION_ENTRYPOINT", "G-OUT", "G-READER-SCALE"],
    receiptBindings,
  });
  await save("test-results/suite-b/t048-suite-b-matrix.json", {
    supportClaimAllowed: true, candidateSha256: hash,
    matrix: [
      { id: claimedCombinations[0], status: "pass", candidateSha256: hash },
      ...Array.from({ length: 5 }, (_, index) => ({ id: "unsupported-" + index, status: "not-supported" })),
    ],
  });
}
