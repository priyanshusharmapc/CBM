import {
  readFile,
} from "node:fs/promises";

import {
  describe,
  expect,
  it,
} from "vitest";

interface MatrixRow {
  readonly id: string;
  readonly browser: string;
  readonly manager: string;
  readonly claimed: boolean;
  readonly requiredRuntimeEvidence: boolean;
  readonly declaredDisposition?:
    | "not-supported";
  readonly reason?: string;
}

interface SuiteBMatrix {
  readonly schemaVersion: 1;
  readonly task: "T048";
  readonly candidateUserscript: string;
  readonly claimedCombinations:
    readonly string[];
  readonly managerArtifacts: {
    readonly violentmonkey: {
      readonly version: string;
      readonly license: string;
      readonly downloadUrl: string;
      readonly sha256: string;
    };
  };
  readonly matrix: readonly MatrixRow[];
}

describe("T048 Suite B support-matrix contract", () => {
  it("declares every intended browser/manager family explicitly and claims only runtime-qualified rows", async () => {
    const matrix = JSON.parse(
      await readFile(
        "qualification/suite-b-matrix.json",
        "utf8",
      ),
    ) as SuiteBMatrix;

    expect(matrix.schemaVersion).toBe(1);
    expect(matrix.task).toBe("T048");
    expect(matrix.matrix.map((row) => row.id))
      .toEqual([
        "chromium+violentmonkey",
        "chromium+tampermonkey",
        "edge+violentmonkey",
        "edge+tampermonkey",
        "firefox+violentmonkey",
        "firefox+tampermonkey",
      ]);

    const claimed = matrix.matrix.filter(
      (row) => row.claimed,
    );
    expect(claimed.map((row) => row.id))
      .toEqual(matrix.claimedCombinations);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({
      id: "chromium+violentmonkey",
      requiredRuntimeEvidence: true,
    });

    for (const row of matrix.matrix) {
      if (row.claimed) {
        expect(row.declaredDisposition)
          .toBeUndefined();
        continue;
      }
      expect(row.declaredDisposition)
        .toBe("not-supported");
      expect(row.reason?.length ?? 0)
        .toBeGreaterThan(20);
    }
  });

  it("pins the real Violentmonkey manager artifact by exact version and SHA-256", async () => {
    const matrix = JSON.parse(
      await readFile(
        "qualification/suite-b-matrix.json",
        "utf8",
      ),
    ) as SuiteBMatrix;
    const vm =
      matrix.managerArtifacts.violentmonkey;

    expect(vm.version).toBe("2.49.0");
    expect(vm.license).toBe("MIT");
    expect(vm.downloadUrl).toBe(
      "https://github.com/violentmonkey/violentmonkey/releases/download/v2.49.0/Violentmonkey-mv3-v2.49.0.zip",
    );
    expect(vm.sha256).toMatch(
      /^[a-f0-9]{64}$/,
    );
  });

  it("binds the matrix to the deterministic packaged userscript build contract", async () => {
    const matrix = JSON.parse(
      await readFile(
        "qualification/suite-b-matrix.json",
        "utf8",
      ),
    ) as SuiteBMatrix;
    const buildSource = await readFile(
      "esbuild.config.mjs",
      "utf8",
    );

    expect(matrix.candidateUserscript).toBe(
      "dist/chatgpt-backup-manager.user.js",
    );
    expect(buildSource).toMatch(
      /outfile:\s*["']dist\/chatgpt-backup-manager\.user\.js["']/,
    );
    expect(buildSource).toContain(
      "// @name         ChatGPT Backup Manager",
    );
    expect([...buildSource.matchAll(/^\s*\/\/ @grant\s+(\S+)\s*$/gm)].map((match) => match[1])).toEqual([
      "GM_xmlhttpRequest",
    ]);
    expect([...buildSource.matchAll(/^\s*\/\/ @connect\s+(\S+)\s*$/gm)].map((match) => match[1])).toEqual([
      "127.0.0.1",
    ]);
    expect(buildSource).not.toMatch(/^\s*\/\/ @connect\s+\*/m);
  });
});
