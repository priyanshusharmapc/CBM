import {
  readFile,
} from "node:fs/promises";
import path from "node:path";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  suiteBSupportClaimFailure,
} from "../../scripts/t049-release-evidence.mjs";

const root = process.cwd();

async function readJson(relativePath: string) {
  return JSON.parse(
    await readFile(
      path.join(root, relativePath),
      "utf8",
    ),
  ) as Record<string, unknown>;
}

describe("T049 release evidence verification", () => {
  it("binds release evidence to exact source, fresh release qualification, real Suite B support, and cross-reader pass", async () => {
    const evidence =
      await readJson(
        "test-results/release/t049/release-evidence.json",
      );
    const exactSource =
      evidence.exactSource as {
        gitRevision: string;
        packageJson: { sha256: string };
        packageLock: { sha256: string };
        userscript: { sha256: string };
      };
    const qualification =
      evidence.qualification as {
        suiteA: {
          largestQualifiedTier: number;
        };
        suiteB: {
          supportClaimAllowed: boolean;
          claimedCombinations:
            readonly string[];
        };
        crossReader: {
          status: string;
        };
        dependencyRevalidation: {
          state: string;
          fingerprint: string;
          receiptBindings: {
            gOutSha256: string;
            readerScaleSha256: string;
          };
        };
        productionEntrypoint: {
          gate: string;
          status: string;
          userscriptSha256: string;
          productionComposition: string;
          liveAcquisitionStatus: string;
          runtimeInitialState: string;
          archiveInitialState: string;
          workflowModesActionable: boolean;
          workflowExecution: {
            fullExport: string;
            incrementalSync: string;
            currentThread: string;
            recovery: string;
          };
          canonicalArchiveEvidence: {
            index: string;
            raw: string;
            verification: string;
            attachment: string;
          };
          finalAuthorityEvidence: {
            t030ExecutionReportCount: number;
            t030CleanCompleteModes:
              readonly string[];
            forensicManifestCount: number;
            forensicHealthyFinalizedCount: number;
            runSummaryCount: number;
          };
          collisionQualification: {
            gate: string;
            decisionWindowMs: number;
            uiDecisionWindowObserved:
              boolean;
            manual: {
              decisionSource: string;
              resultingPath:
                string | null;
              t030Headline:
                string | null;
            };
            timeout: {
              decisionSource: string;
              minimumObservedWaitMs:
                number;
              resultingPath:
                string | null;
              t030Headline:
                string | null;
            };
          };
          expectedLiveNetworkRequestCount: number;
          expectedLiveNetworkRequestClasses:
            readonly string[];
          unexpectedNetworkRequestCount: number;
        };
        testInventory: {
          count: number;
          files: readonly string[];
        };
      };

    expect(exactSource.gitRevision).toMatch(
      /^[a-f0-9]{40}$/,
    );
    expect(exactSource.packageJson.sha256).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(exactSource.packageLock.sha256).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(exactSource.userscript.sha256).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(
      qualification.suiteA.largestQualifiedTier,
    ).toBe(10_000);
    expect(
      qualification.suiteB.supportClaimAllowed,
    ).toBe(true);
    expect(
      qualification.suiteB.claimedCombinations,
    ).toEqual([
      "chromium+violentmonkey",
    ]);
    expect(
      qualification.crossReader.status,
    ).toBe("pass");
    expect(
      qualification.dependencyRevalidation.state,
    ).toBe("FRESH");
    expect(
      qualification.dependencyRevalidation.fingerprint,
    ).toMatch(/^[a-f0-9]{64}$/);
    expect(
      qualification.dependencyRevalidation.receiptBindings,
    ).toEqual({
      gOutSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      readerScaleSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(
      qualification.productionEntrypoint,
    ).toMatchObject({
      gate: "PRODUCTION_ENTRYPOINT",
      status: "pass",
      userscriptSha256:
        exactSource.userscript.sha256,
      productionComposition:
        "production-entrypoint-1",
      liveAcquisitionStatus:
        "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      runtimeInitialState:
        "no-active-run",
      archiveInitialState:
        "no-archive-selected",
      workflowModesActionable: true,
      workflowExecution: {
        fullExport: "committed-1",
        incrementalSync: "unchanged-1",
        currentThread: "unchanged-1",
        recovery: "unavailable-1",
      },
      canonicalArchiveEvidence: {
        index: "Index/Archive Index.sqlite",
        raw:
          "General/Production entrypoint import/Raw Conversation.json",
        verification:
          "General/Production entrypoint import/_verification.json",
        attachment:
          "General/Production entrypoint import/Attachments/note.txt",
      },
      finalAuthorityEvidence: {
        t030ExecutionReportCount: 4,
        t030CleanCompleteModes: [
          "current-thread",
          "full-export",
          "incremental-sync",
        ],
        forensicManifestCount: 4,
        forensicHealthyFinalizedCount: 4,
        runSummaryCount: 4,
      },
      collisionQualification: {
        gate:
          "T005_PRODUCTION_COLLISION",
        decisionWindowMs: 10_000,
        uiDecisionWindowObserved:
          true,
        manual: {
          decisionSource:
            "manual",
          resultingPath:
            "General/Production entrypoint import (Version 1)",
          t030Headline:
            "clean-complete",
        },
        timeout: {
          decisionSource:
            "timeout",
          resultingPath:
            "General/Production entrypoint import (Version 2)",
          t030Headline:
            "clean-complete",
        },
      },
      expectedLiveNetworkRequestCount:
        expect.any(Number),
      expectedLiveNetworkRequestClasses:
        expect.arrayContaining([
          "session",
          "inventory",
          "conversation-or-project",
        ]),
      unexpectedNetworkRequestCount: 0,
    });
    expect(
      qualification.productionEntrypoint
        .expectedLiveNetworkRequestCount,
    ).toBeGreaterThan(0);
    expect(
      qualification.productionEntrypoint
        .collisionQualification
        .timeout
        .minimumObservedWaitMs,
    ).toBeGreaterThanOrEqual(
      9_000,
    );
    expect(
      qualification.testInventory.count,
    ).toBeGreaterThan(60);
    expect(
      qualification.testInventory.files,
    ).toEqual(
      expect.arrayContaining([
        "tests/unit/docx-package-verifier.test.ts",
        "tests/visual/t050-semantic-visual.test.ts",
        "tests/browser/t050-visual-output.spec.ts",
        "tests/browser/production-entrypoint.spec.ts",
        "tests/unit/suite-b-matrix.test.ts",
      ]),
    );
    expect(evidence.releaseDecision).toBe(
      "QUALIFIED_FOR_T055_CONVERGENCE_ONLY",
    );
    expect(evidence.t055Required).toBe(true);
  });

  it("records Google Docs as unexecuted rather than claiming compatibility", async () => {
    const crossReader =
      await readJson(
        "test-results/cross-reader/t049/t049-cross-reader.json",
      );
    const rows =
      (
        crossReader.crossReaderQualification as {
          readers: readonly {
            reader: string;
            status: string;
          }[];
        }
      ).readers;

    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reader: "LibreOffice Writer",
          status: "pass",
        }),
        expect.objectContaining({
          reader: "Google Docs",
          status:
            "not-executed-not-claimed",
        }),
      ]),
    );
  });

  it("records the desktop support, native reattach, live verification, and current DOCX scope", async () => {
    const evidence = await readJson("test-results/release/t049/release-evidence.json");
    expect(evidence.knownLimitations).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/desktop Chromium \+ Violentmonkey 2\.49\.0/),
        expect.stringMatching(/native archive folder must be reattached after reload/i),
        expect.stringMatching(/identical-filename.*Project Attachments.*signed-in verification/i),
        expect.stringMatching(/Full Fidelity DOCX is retired\. Cross-reader qualification covers Conversation\.docx\./),
      ]),
    );
  });

  it("does not infer repository visibility from release authorization", async () => {
    const source = await readFile(
      path.join(root, "scripts/t049-release-evidence.mjs"),
      "utf8",
    );
    expect(source).not.toContain("The product remains private/internal");
    expect(source).toContain("Repository visibility is not that decision");
  });

  it("publishes a deterministic SHA-256 sidecar for the release evidence document", async () => {
    const evidenceBytes =
      await readFile(
        path.join(
          root,
          "test-results/release/t049/release-evidence.json",
        ),
      );
    const sidecar =
      await readFile(
        path.join(
          root,
          "test-results/release/t049/release-evidence.sha256",
        ),
        "utf8",
      );

    const { createHash } =
      await import("node:crypto");
    const expected =
      createHash("sha256")
        .update(evidenceBytes)
        .digest("hex");
    expect(sidecar.trim()).toBe(
      expected +
        "  release-evidence.json",
    );
  });
});

const currentUserscriptSha256 =
  "455be99a0146219897e4736ab715f37508aa3db56ac9b127cffa2fe93fc3858f";

function hashBoundSuiteB(hash: string) {
  return {
    supportClaimAllowed: true,
    candidateSha256: hash,
    matrix: [
      {
        id: "chromium+violentmonkey",
        status: "pass",
        candidateSha256: hash,
      },
    ],
  };
}

describe("T049 Suite B support-claim predicate", () => {
  it("rejects a support-claim flag without a hash-bound pass row", () => {
    expect(
      suiteBSupportClaimFailure(
        {
          supportClaimAllowed: true,
          candidateSha256: "0".repeat(64),
          matrix: [
            {
              id: "chromium+tampermonkey",
              status: "not-supported",
              claimed: false,
            },
          ],
        },
        ["chromium+violentmonkey"],
        currentUserscriptSha256,
      ),
    ).toEqual(expect.any(String));
    expect(
      suiteBSupportClaimFailure(
        {
          supportClaimAllowed: true,
          candidateSha256:
            currentUserscriptSha256,
          matrix: [
            {
              id: "chromium+violentmonkey",
              status: "not-supported",
              candidateSha256:
                currentUserscriptSha256,
            },
          ],
        },
        ["chromium+violentmonkey"],
        currentUserscriptSha256,
      ),
    ).toMatch(/did not pass/);
    expect(
      suiteBSupportClaimFailure(
        hashBoundSuiteB("0".repeat(64)),
        ["chromium+violentmonkey"],
        currentUserscriptSha256,
      ),
    ).toMatch(/not bound|not hash-bound/);
  });

  it("accepts only a claimed pass row bound to the current userscript hash", async () => {
    const source =
      await readFile(
        path.join(
          root,
          "scripts/t049-release-evidence.mjs",
        ),
        "utf8",
      );
    expect(source).toMatch(
      /suiteBSupportClaimFailure\(\s*suiteB,/,
    );
    expect(
      suiteBSupportClaimFailure(
        hashBoundSuiteB(
          currentUserscriptSha256.toUpperCase(),
        ),
        ["chromium+violentmonkey"],
        currentUserscriptSha256,
      ),
    ).toBeNull();
  });
});
