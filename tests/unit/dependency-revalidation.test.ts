import {
  execFileSync,
  spawnSync,
} from "node:child_process";
import {
  createHash,
} from "node:crypto";
import {
  readFile,
  readdir,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  describe,
  expect,
  it,
} from "vitest";

import {
  computeQualificationFingerprint,
  diffQualificationFingerprints,
  evaluateRevalidation,
  gOutFinalReceiptFailure,
  readerScaleReceiptFailure,
} from "../../scripts/qualification-revalidation-core.mjs";

function fingerprint(
  overrides: Partial<{
    digest: string;
    dependencyVersion: string;
    dependencyIntegrity: string;
    assetSha: string;
  }> = {},
) {
  return {
    schemaVersion: 1,
    policyId:
      "t054-archive-critical-revalidation",
    policyDigest: "f".repeat(64),
    runtime: {
      // Historical synthetic fixture: a prior toolchain generation, not the current pin.
      nodeEngine: ">=24 <25",
      npmEngine: ">=11 <12",
      packageManager: "npm@11.19.0",
    },
    dependencies: {
      docx: {
        version:
          overrides.dependencyVersion ?? "9.8.1",
        integrity:
          overrides.dependencyIntegrity ??
          "sha512-old",
        resolved:
          "https://registry.npmjs.org/docx/-/docx-9.8.1.tgz",
      },
    },
    assets: {
      "src/render/docx-renderer.ts": {
        sha256:
          overrides.assetSha ??
          "a".repeat(64),
        byteLength: 123,
      },
    },
    digest:
      overrides.digest ?? "1".repeat(64),
  };
}

const policy = {
  schemaVersion: 1,
  policyId:
    "t054-archive-critical-revalidation",
  supportClaimRequiredGates: [
    "T046",
    "T047",
  ],
  releaseClaimRequiredGates: [
    "T046",
    "T047",
    "T048",
    "T050",
  ],
  criticalDependencies: ["docx"],
  criticalAssets: [
    "src/render/docx-renderer.ts",
  ],
};


async function listSourceTypeScript(
  absoluteDirectory: string,
  relativeDirectory = "src",
): Promise<string[]> {
  const entries = await readdir(
    absoluteDirectory,
    { withFileTypes: true },
  );
  const paths: string[] = [];

  for (const entry of entries) {
    const absolute = path.join(
      absoluteDirectory,
      entry.name,
    );
    const relative = path.posix.join(
      relativeDirectory,
      entry.name,
    );
    if (entry.isDirectory()) {
      paths.push(
        ...(await listSourceTypeScript(
          absolute,
          relative,
        )),
      );
      continue;
    }
    if (entry.isFile() && entry.name.endsWith(".ts")) {
      paths.push(relative);
    }
  }

  return paths.sort();
}


async function listFilesRecursively(
  absoluteDirectory: string,
  relativeDirectory: string,
): Promise<string[]> {
  const entries = await readdir(
    absoluteDirectory,
    { withFileTypes: true },
  );
  const paths: string[] = [];

  for (const entry of entries) {
    const absolute = path.join(
      absoluteDirectory,
      entry.name,
    );
    const relative = path.posix.join(
      relativeDirectory,
      entry.name,
    );
    if (entry.isDirectory()) {
      paths.push(
        ...(await listFilesRecursively(
          absolute,
          relative,
        )),
      );
    } else if (entry.isFile()) {
      paths.push(relative);
    }
  }

  return paths.sort();
}

describe("T054 dependency-change revalidation gate", () => {
  it("marks archive-critical dependency version drift stale until support gates rerun", () => {
    const previous = fingerprint();
    const current = fingerprint({
      digest: "2".repeat(64),
      dependencyVersion: "9.9.0",
    });

    const stale = evaluateRevalidation({
      previousFingerprint: previous,
      currentFingerprint: current,
      claim: "support",
      policy,
      freshPassedGates: ["T046"],
    });

    expect(stale.state).toBe("STALE");
    expect(
      stale.releaseOrSupportClaimAllowed,
    ).toBe(false);
    expect(stale.missingFreshGates).toEqual([
      "T047",
    ]);
    expect(
      stale.changedComponents,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "dependency",
          id: "docx",
        }),
      ]),
    );

    const fresh = evaluateRevalidation({
      previousFingerprint: previous,
      currentFingerprint: current,
      claim: "support",
      policy,
      freshPassedGates: [
        "T046",
        "T047",
      ],
    });
    expect(fresh.state).toBe("FRESH");
    expect(
      fresh.releaseOrSupportClaimAllowed,
    ).toBe(true);
  });

  it("treats integrity-only dependency or runtime-asset drift as qualification-invalidating", () => {
    const previous = fingerprint();
    const integrityChanged = fingerprint({
      digest: "3".repeat(64),
      dependencyIntegrity:
        "sha512-new-integrity",
    });
    const assetChanged = fingerprint({
      digest: "4".repeat(64),
      assetSha: "b".repeat(64),
    });

    expect(
      diffQualificationFingerprints(
        previous,
        integrityChanged,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "dependency",
          id: "docx",
        }),
      ]),
    );
    expect(
      diffQualificationFingerprints(
        previous,
        assetChanged,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "asset",
          id: "src/render/docx-renderer.ts",
        }),
      ]),
    );
  });

  it("blocks a renewed release claim until every release-affecting qualification reruns", () => {
    const previous = fingerprint();
    const current = fingerprint({
      digest: "5".repeat(64),
      assetSha: "c".repeat(64),
    });

    const stale = evaluateRevalidation({
      previousFingerprint: previous,
      currentFingerprint: current,
      claim: "release",
      policy,
      freshPassedGates: [
        "T046",
        "T047",
      ],
    });
    expect(stale.state).toBe("STALE");
    expect(stale.missingFreshGates).toEqual([
      "T048",
      "T050",
    ]);

    const fresh = evaluateRevalidation({
      previousFingerprint: previous,
      currentFingerprint: current,
      claim: "release",
      policy,
      freshPassedGates: [
        "T046",
        "T047",
        "T048",
        "T050",
      ],
    });
    expect(fresh.state).toBe("FRESH");
  });

  it("requires fresh evidence when no prior fingerprint exists", () => {
    const current = fingerprint();
    const result = evaluateRevalidation({
      previousFingerprint: null,
      currentFingerprint: current,
      claim: "support",
      policy,
      freshPassedGates: [],
    });

    expect(result.state).toBe("STALE");
    expect(result.revalidationRequired).toBe(true);
    expect(result.missingFreshGates).toEqual([
      "T046",
      "T047",
    ]);
    expect(result.changedComponents).toEqual([
      expect.objectContaining({
        kind: "baseline",
        id: "no-prior-evidence",
      }),
    ]);
  });

  it("computes a real repository fingerprint from pinned lock integrity and local critical assets", async () => {
    const repositoryPolicy = JSON.parse(
      await readFile(
        path.join(
          process.cwd(),
          "qualification/revalidation-policy.json",
        ),
        "utf8",
      ),
    );
    const actual =
      await computeQualificationFingerprint(
        process.cwd(),
        repositoryPolicy,
      );

    expect(actual.digest).toMatch(
      /^[a-f0-9]{64}$/,
    );
    expect(
      Object.keys(actual.dependencies),
    ).toEqual(
      expect.arrayContaining([
        "docx",
        "@sqlite.org/sqlite-wasm",
        "@zip.js/zip.js",
        "mammoth",
      ]),
    );
    for (const dependency of Object.values(
      actual.dependencies,
    )) {
      expect(
        dependency.version.length,
      ).toBeGreaterThan(0);
      expect(
        dependency.integrity,
      ).toMatch(/^sha512-/);
    }
    for (const asset of Object.values(
      actual.assets,
    )) {
      expect(asset.sha256).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(asset.byteLength).toBeGreaterThan(0);
    }
  });
  it("changes the qualification fingerprint when gate policy semantics change under the same policyId", async () => {
    const repositoryPolicy = JSON.parse(
      await readFile(
        path.join(
          process.cwd(),
          "qualification/revalidation-policy.json",
        ),
        "utf8",
      ),
    );
    const changedPolicy = {
      ...repositoryPolicy,
      supportClaimRequiredGates: [
        ...repositoryPolicy.supportClaimRequiredGates,
        "T999-synthetic",
      ],
    };

    const [before, after] = await Promise.all([
      computeQualificationFingerprint(
        process.cwd(),
        repositoryPolicy,
      ),
      computeQualificationFingerprint(
        process.cwd(),
        changedPolicy,
      ),
    ]);

    expect(after.digest).not.toBe(before.digest);
  });

  it("requires G-OUT freshness for release claims, but not support claims", async () => {
    const repositoryPolicy = JSON.parse(
      await readFile(
        path.join(process.cwd(), "qualification/revalidation-policy.json"),
        "utf8",
      ),
    ) as {
      schemaVersion: number;
      policyId: string;
      supportClaimRequiredGates: string[];
      releaseClaimRequiredGates: string[];
      criticalDependencies: string[];
      criticalAssets: string[];
    };
    expect(repositoryPolicy.releaseClaimRequiredGates).toContain("G-OUT");
    expect(repositoryPolicy.supportClaimRequiredGates).not.toContain("G-OUT");
    expect(repositoryPolicy.criticalAssets).toEqual(
      expect.arrayContaining([
        "qualification/g-out-manifest.json",
        "scripts/g-out-qualification.mjs",
        "tests/release/g-out-qualification.test.ts",
        "tests/unit/round11/qa-archive-rerender.test.ts",
        "tests/unit/offline-reader.test.ts",
        "tests/browser/offline-reader.spec.ts",
      ]),
    );
    const packageJson = JSON.parse(
      await readFile(path.join(process.cwd(), "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };
    expect(packageJson.scripts.ci).toContain(
      "npm run qualification:g-out && npm run qualification:g-out:final && npm run test:revalidation:release:t054",
    );
    expect(packageJson.scripts["qualification:g-out"]).toBe(
      "node scripts/g-out-qualification.mjs",
    );
    expect(packageJson.scripts["qualification:g-out:final"]).toBe(
      "node scripts/g-out-qualification.mjs --final-candidate",
    );
    expect(packageJson.scripts["qualification:g-out:final"]).toBe(
      "node scripts/g-out-qualification.mjs --final-candidate",
    );
    expect(packageJson.scripts["test:revalidation:release:t054"]).toContain(
      "--fresh-gate G-OUT",
    );

    const previous = fingerprint({ digest: "a".repeat(64) });
    const current = fingerprint({ digest: "b".repeat(64) });
    const release = evaluateRevalidation({
      previousFingerprint: previous,
      currentFingerprint: current,
      claim: "release",
      policy: repositoryPolicy,
      freshPassedGates: repositoryPolicy.releaseClaimRequiredGates.filter(
        (gate) => gate !== "G-OUT",
      ),
    });
    expect(release.state).toBe("STALE");
    expect(release.missingFreshGates).toContain("G-OUT");

    const support = evaluateRevalidation({
      previousFingerprint: previous,
      currentFingerprint: current,
      claim: "support",
      policy: repositoryPolicy,
      freshPassedGates: repositoryPolicy.supportClaimRequiredGates,
    });
    expect(support.state).toBe("FRESH");
    expect(support.missingFreshGates).not.toContain("G-OUT");
  });

  it("requires a successful Reader scale run for release freshness only", async () => {
    const root = process.cwd();
    const repositoryPolicy = JSON.parse(
      await readFile(path.join(root, "qualification/revalidation-policy.json"), "utf8"),
    ) as typeof policy;
    const gate = "G-READER-SCALE";
    const currentFingerprint = fingerprint({ digest: "a".repeat(64) });
    const freshPassedGates = repositoryPolicy.releaseClaimRequiredGates.filter(
      (required) => required !== gate,
    );
    const evaluate = (claim: "release" | "support", gates: readonly string[]) =>
      evaluateRevalidation({
        previousFingerprint: null,
        currentFingerprint,
        claim,
        policy: repositoryPolicy,
        freshPassedGates: gates,
      });
    expect(evaluate("release", freshPassedGates).missingFreshGates).toEqual([gate]);
    expect(evaluate("release", [...freshPassedGates, gate]).state).toBe("FRESH");
    expect(evaluate("support", repositoryPolicy.supportClaimRequiredGates).state).toBe("FRESH");
    expect(repositoryPolicy.criticalAssets).toEqual(expect.arrayContaining([
      "qualification/revalidation-policy.json",
      "scripts/reader-scale-qualification.mjs",
      "tests/browser/reader-scale-entry.ts",
      "tests/unit/dependency-revalidation.test.ts",
    ]));
    const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(packageJson.scripts["test:revalidation:release:t054"]).toContain(
      "node scripts/reader-scale-qualification.mjs && node scripts/qualification-revalidation.mjs",
    );
    expect(packageJson.scripts["test:revalidation:release:t054"]).toContain(`--fresh-gate ${gate}`);
  });

  it("fingerprints archive-critical transaction, coordination, scheduling, persistence, logging, and UI runtime assets", async () => {
    const repositoryPolicy = JSON.parse(
      await readFile(
        path.join(
          process.cwd(),
          "qualification/revalidation-policy.json",
        ),
        "utf8",
      ),
    ) as {
      criticalAssets: string[];
    };

    expect(
      repositoryPolicy.criticalAssets,
    ).toEqual(
      expect.arrayContaining([
        "src/archive/conversation-transaction.ts",
        "src/archive/mutation-coordinator.ts",
        "src/scheduler/request-scheduler.ts",
        "src/settings/settings-store.ts",
        "src/logging/forensic-logger.ts",
        "src/security/privacy-redaction.ts",
        "src/ui/selection-import.ts",
        "src/index/archive-index.ts",
        "src/index/archive-index-file.ts",
        "src/index/rebuild.ts",
        "src/index/schema.ts",
        "src/index/projections.ts",
        "src/index/sqlite-runtime.ts",
        "src/index/sqlite-worker-client.ts",
        "src/index/sqlite-worker-session.ts",
        "src/index/sqlite-worker-entry.ts",
        "src/index/worker-protocol.ts",
        "src/domain/archive-inventory.ts",
        "src/domain/normalized-content.ts",
        "src/ingest/official-export.ts",
      ]),
    );
  });


  it("fingerprints every TypeScript runtime source module so maintenance code changes cannot reuse stale qualification", async () => {
    const repositoryPolicy = JSON.parse(
      await readFile(
        path.join(
          process.cwd(),
          "qualification/revalidation-policy.json",
        ),
        "utf8",
      ),
    ) as {
      criticalAssets: string[];
    };
    const sourcePaths = await listSourceTypeScript(
      path.join(process.cwd(), "src"),
    );

    const missing = sourcePaths.filter(
      (sourcePath) =>
        !repositoryPolicy.criticalAssets.includes(
          sourcePath,
        ),
    );

    expect(sourcePaths.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });


  it("fingerprints every qualification script, policy artifact, CI workflow, and build/test config", async () => {
    const repositoryPolicy = JSON.parse(
      await readFile(
        path.join(
          process.cwd(),
          "qualification/revalidation-policy.json",
        ),
        "utf8",
      ),
    ) as {
      criticalAssets: string[];
    };

    const controlPaths = [
      ...(await listFilesRecursively(
        path.join(process.cwd(), "scripts"),
        "scripts",
      )),
      ...(await listFilesRecursively(
        path.join(process.cwd(), "qualification"),
        "qualification",
      )),
      ...(await listFilesRecursively(
        path.join(
          process.cwd(),
          ".github/workflows",
        ),
        ".github/workflows",
      )),
      "esbuild.config.mjs",
      "package.json",
      "package-lock.json",
      "playwright-executable-override.ts",
      "playwright.config.ts",
      "tsconfig.json",
      "vitest.config.ts",
    ].sort();

    const missing = controlPaths.filter(
      (controlPath) =>
        !repositoryPolicy.criticalAssets.includes(
          controlPath,
        ),
    );

    expect(controlPaths.length).toBeGreaterThan(0);
    expect(missing).toEqual([]);
  });

  it("binds release T054 to actual final G-OUT and G-READER-SCALE receipt files", async () => {
    const source = await readFile(
      path.join(process.cwd(), "scripts/qualification-revalidation.mjs"),
      "utf8",
    );
    expect(source).toContain("test-results/g-out/final-candidate-receipt.json");
    expect(source).toContain("test-results/g-reader-scale/receipt.json");
    expect(source).toContain("gOutFinalReceiptFailure");
    expect(source).toContain("readerScaleReceiptFailure");
  });

  it("accepts only final G-OUT receipts bound to the clean candidate tree, build, and userscript", () => {
    const candidate = {
      head: "a".repeat(40),
      sourceTree: "b".repeat(40),
      buildId: "3.1.0+src.0123456789ab",
      userscriptSha256: "c".repeat(64),
    };
    const valid = {
      status: "FINAL_CANDIDATE_VERIFIED",
      evidenceClass: "final-candidate",
      finalCandidateRerunRequired: false,
      worktreeDirty: false,
      commit: candidate.head,
      sourceTree: candidate.sourceTree,
      buildId: candidate.buildId,
      expectedCandidate: { commit: candidate.head, buildId: candidate.buildId },
      build: [{
        path: "dist/chatgpt-backup-manager.user.js",
        sha256: candidate.userscriptSha256,
        bytes: 123,
      }],
    };
    expect(gOutFinalReceiptFailure(valid, candidate)).toBeNull();
    const invalid = [
      ["checkpoint status", { ...valid, status: "CHECKPOINT_VERIFIED" }],
      ["checkpoint class", { ...valid, evidenceClass: "integration-checkpoint" }],
      ["rerun required", { ...valid, finalCandidateRerunRequired: true }],
      ["dirty worktree", { ...valid, worktreeDirty: true }],
      ["wrong commit", { ...valid, commit: "d".repeat(40) }],
      ["wrong tree", { ...valid, sourceTree: "d".repeat(40) }],
      ["wrong build", { ...valid, buildId: "3.1.0+src.ffffffffffff" }],
      ["wrong expected candidate", { ...valid, expectedCandidate: { commit: "d".repeat(40), buildId: candidate.buildId } }],
      ["missing userscript", { ...valid, build: [] }],
      ["wrong userscript hash", { ...valid, build: [{ ...valid.build[0], sha256: "d".repeat(64) }] }],
    ] as const;
    for (const [name, receipt] of invalid) {
      expect(gOutFinalReceiptFailure(receipt, candidate), name).toEqual(expect.any(String));
    }
  });

  it("accepts only final G-READER-SCALE receipts bound to the same candidate", () => {
    const candidate = {
      head: "a".repeat(40),
      sourceTree: "b".repeat(40),
      buildId: "3.1.0+src.0123456789ab",
      userscriptSha256: "c".repeat(64),
    };
    const valid = {
      gate: "G-READER-SCALE",
      status: "GO",
      evidenceClass: "acceptance",
      worktreeDirty: false,
      commit: candidate.head,
      sourceTree: candidate.sourceTree,
      buildId: candidate.buildId,
      userscriptSha256: candidate.userscriptSha256,
    };
    expect(readerScaleReceiptFailure(valid, candidate)).toBeNull();
    const invalid = [
      ["diagnostic class", { ...valid, evidenceClass: "diagnostic" }],
      ["NO-GO", { ...valid, status: "NO-GO" }],
      ["dirty worktree", { ...valid, worktreeDirty: true }],
      ["wrong commit", { ...valid, commit: "d".repeat(40) }],
      ["wrong tree", { ...valid, sourceTree: "d".repeat(40) }],
      ["wrong build", { ...valid, buildId: "3.1.0+src.ffffffffffff" }],
      ["wrong userscript hash", { ...valid, userscriptSha256: "d".repeat(64) }],
      ["missing userscript hash", { ...valid, userscriptSha256: null }],
    ] as const;
    for (const [name, receipt] of invalid) {
      expect(readerScaleReceiptFailure(receipt, candidate), name).toEqual(expect.any(String));
    }
  });

});

describe("T054 release receipt CLI", () => {
  it("binds release freshness to actual final receipt bytes in a disposable repository", async () => {
    const temporary = await mkdtemp(path.join(tmpdir(), "t054-receipts-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: temporary, encoding: "utf8" }).trim();
    const write = async (relativePath: string, data: string) => {
      const target = path.join(temporary, relativePath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
    };
    const digest = (bytes: Uint8Array | string) =>
      createHash("sha256").update(bytes).digest("hex");
    const gOutPath = "test-results/g-out/final-candidate-receipt.json";
    const readerScalePath = "test-results/g-reader-scale/receipt.json";
    const reportPath = path.join(
      temporary,
      "test-results/revalidation/t054-release-status.json",
    );

    try {
      await write(
        "scripts/qualification-revalidation.mjs",
        await readFile(
          path.join(process.cwd(), "scripts/qualification-revalidation.mjs"),
          "utf8",
        ),
      );
      await write(
        "scripts/qualification-revalidation-core.mjs",
        await readFile(
          path.join(process.cwd(), "scripts/qualification-revalidation-core.mjs"),
          "utf8",
        ),
      );
      await write(
        "package.json",
        JSON.stringify({
          name: "synthetic-t054-candidate",
          version: "3.1.0",
          // Historical synthetic fixture values; deliberately not the current toolchain pin.
          engines: { node: ">=24 <25", npm: ">=11 <12" },
          packageManager: "npm@11.19.0",
        }),
      );
      await write("package-lock.json", "{}");
      await write(".gitignore", "/dist/\n/test-results/\n");
      await write(
        "qualification/revalidation-policy.json",
        JSON.stringify({
          schemaVersion: 1,
          policyId: "synthetic-t054-policy",
          supportClaimRequiredGates: ["T046"],
          releaseClaimRequiredGates: ["G-OUT", "G-READER-SCALE"],
          criticalDependencies: [],
          criticalAssets: [],
        }),
      );
      const buildId = "3.1.0+src.0123456789ab";
      const userscript = `const PRODUCT_BUILD_ID = "${buildId}";\n`;
      await write("dist/chatgpt-backup-manager.user.js", userscript);
      git("init", "-q");
      git("add", ".");
      git(
        "-c", "user.name=T054 Test",
        "-c", "user.email=t054@example.invalid",
        "-c", "commit.gpgSign=false",
        "-c", "core.hooksPath=" + path.join(temporary, "no-hooks"),
        "commit", "-qm", "Synthetic T054 candidate",
      );
      const head = git("rev-parse", "HEAD");
      const sourceTree = git("rev-parse", "HEAD:./");
      const userscriptSha256 = digest(userscript);
      const gOut = {
        status: "FINAL_CANDIDATE_VERIFIED",
        evidenceClass: "final-candidate",
        finalCandidateRerunRequired: false,
        worktreeDirty: false,
        commit: head,
        sourceTree,
        buildId,
        expectedCandidate: { commit: head, buildId },
        build: [{
          path: "dist/chatgpt-backup-manager.user.js",
          sha256: userscriptSha256,
          bytes: userscript.length,
        }],
      };
      const readerScale = {
        gate: "G-READER-SCALE",
        status: "GO",
        evidenceClass: "acceptance",
        worktreeDirty: false,
        commit: head,
        sourceTree,
        buildId,
        userscriptSha256,
      };
      const writeReceipts = async (
        gOutOverrides: Record<string, unknown> = {},
        readerOverrides: Record<string, unknown> = {},
      ) => {
        await write(
          gOutPath,
          JSON.stringify({ ...gOut, ...gOutOverrides }, null, 2) + "\n",
        );
        await write(
          readerScalePath,
          JSON.stringify({ ...readerScale, ...readerOverrides }, null, 2) + "\n",
        );
      };
      const run = () =>
        spawnSync(
          process.execPath,
          [
            "scripts/qualification-revalidation.mjs",
            "--claim", "release",
            "--fresh-gate", "G-OUT",
            "--fresh-gate", "G-READER-SCALE",
            "--out", "test-results/revalidation/t054-release-status.json",
          ],
          { cwd: temporary, encoding: "utf8", timeout: 15_000 },
        );
      const readReport = async () =>
        JSON.parse(await readFile(reportPath, "utf8")) as {
          state: string;
          releaseOrSupportClaimAllowed: boolean;
          missingFreshGates: string[];
          receiptFailures: { gate: string }[];
          receiptBindings: Record<string, string>;
        };
      const expectFailure = async (gate: string) => {
        const result = run();
        expect(result.status, result.stdout + result.stderr).toBe(1);
        const report = await readReport();
        expect(report.state).toBe("STALE");
        expect(report.releaseOrSupportClaimAllowed).toBe(false);
        expect(report.missingFreshGates).toContain(gate);
        expect(report.receiptFailures).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ gate }),
          ]),
        );
        return report;
      };

      const missing = await expectFailure("G-OUT");
      expect(missing.missingFreshGates).toEqual([
        "G-OUT",
        "G-READER-SCALE",
      ]);

      await write(gOutPath, "{not json");
      await write(readerScalePath, "{not json");
      const malformed = await expectFailure("G-OUT");
      expect(malformed.missingFreshGates).toEqual([
        "G-OUT",
        "G-READER-SCALE",
      ]);

      await writeReceipts({
        status: "CHECKPOINT_VERIFIED",
        evidenceClass: "integration-checkpoint",
        finalCandidateRerunRequired: true,
      });
      const checkpoint = await expectFailure("G-OUT");
      expect(checkpoint.missingFreshGates).not.toContain("G-READER-SCALE");

      await writeReceipts({}, { evidenceClass: "diagnostic" });
      const diagnostic = await expectFailure("G-READER-SCALE");
      expect(diagnostic.missingFreshGates).not.toContain("G-OUT");

      const wrongCases: {
        gate: string;
        gOut?: Record<string, unknown>;
        reader?: Record<string, unknown>;
      }[] = [
        { gate: "G-OUT", gOut: { commit: "0".repeat(40) } },
        { gate: "G-OUT", gOut: { sourceTree: "0".repeat(40) } },
        { gate: "G-OUT", gOut: { buildId: "3.1.0+src.ffffffffffff" } },
        {
          gate: "G-OUT",
          gOut: {
            build: [{
              path: "dist/chatgpt-backup-manager.user.js",
              sha256: "0".repeat(64),
              bytes: userscript.length,
            }],
          },
        },
        { gate: "G-READER-SCALE", reader: { commit: "0".repeat(40) } },
        { gate: "G-READER-SCALE", reader: { sourceTree: "0".repeat(40) } },
        { gate: "G-READER-SCALE", reader: { buildId: "3.1.0+src.ffffffffffff" } },
        { gate: "G-READER-SCALE", reader: { userscriptSha256: "0".repeat(64) } },
      ];
      for (const { gate, gOut: gOutOverrides, reader: readerOverrides } of wrongCases) {
        await writeReceipts(gOutOverrides, readerOverrides);
        await expectFailure(gate);
      }

      await writeReceipts();
      const gOutBytes = await readFile(path.join(temporary, gOutPath));
      const readerScaleBytes = await readFile(
        path.join(temporary, readerScalePath),
      );
      const valid = run();
      expect(valid.status, valid.stdout + valid.stderr).toBe(0);
      const report = await readReport();
      expect(report.state).toBe("FRESH");
      expect(report.releaseOrSupportClaimAllowed).toBe(true);
      expect(report.missingFreshGates).toEqual([]);
      expect(report.receiptFailures).toEqual([]);
      expect(report.receiptBindings).toEqual({
        gOutSha256: digest(gOutBytes),
        readerScaleSha256: digest(readerScaleBytes),
      });
    } finally {
      await rm(temporary, { recursive: true, force: true, maxRetries: 3 });
    }
  }, 60_000);
});
