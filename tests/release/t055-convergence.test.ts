import {
  createHash,
} from "node:crypto";
import {
  readFile,
} from "node:fs/promises";
import path from "node:path";

import {
  describe,
  expect,
  it,
} from "vitest";

const root = process.cwd();

async function readJson(relativePath: string) {
  return JSON.parse(
    await readFile(
      path.join(root, relativePath),
      "utf8",
    ),
  ) as Record<string, unknown>;
}

describe("T055 final convergence report", () => {
  it("closes all 197 requirements against 57 tasks with no failed convergence check", async () => {
    const report =
      await readJson(
        "test-results/convergence/t055/t055-convergence.json",
      );

    expect(report.status).toBe("PASS");
    expect(report.releaseDecision).toBe(
      "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    );
    expect(
      report.publicReleaseAuthorized,
    ).toBe(false);
    expect(report.requirementCount).toBe(197);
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
    ).toBe(0);
    expect(report.failedCheckIds).toEqual([]);
    expect(report.exactGitRevision).toMatch(
      /^[a-f0-9]{40}$/,
    );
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

  it("withholds READY while the owner-authorized exact-build live gate is pending", async () => {
    const report =
      await readJson(
        "test-results/convergence/t055/t055-convergence.json",
      );
    const gate =
      report.ownerLiveQualification as {
        status: string;
        exactSourceMatched: boolean;
        readinessGateSatisfied: boolean;
        evidencePath: string;
      };

    expect(gate).toEqual({
      status:
        "PENDING_OWNER_QUALIFICATION",
      exactSourceMatched: false,
      readinessGateSatisfied: false,
      evidencePath:
        "qualification/owner-live-qualification.json",
    });
    expect(
      report.releaseDecision,
    ).toBe(
      "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
    );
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
          /private\/internal/i,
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
    const sources =
      report.canonicalSources as {
        requirementRegistry: {
          documentId: string;
          revisionId: string;
        };
        taskGraph: {
          documentId: string;
          revisionId: string;
        };
      };

    expect(
      sources.requirementRegistry.documentId,
    ).toBe(
      "1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0",
    );
    expect(
      sources.taskGraph.documentId,
    ).toBe(
      "1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg",
    );
    expect(
      sources.requirementRegistry.revisionId
        .length,
    ).toBeGreaterThan(20);
    expect(
      sources.taskGraph.revisionId.length,
    ).toBeGreaterThan(20);
  });
});
