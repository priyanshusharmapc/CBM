import {
  readFile,
  readdir,
} from "node:fs/promises";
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
      "npm run qualification:g-out && npm run test:revalidation:release:t054",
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

});
