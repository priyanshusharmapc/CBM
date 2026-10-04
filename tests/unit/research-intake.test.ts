import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

function run(
  script: string,
  args: readonly string[],
) {
  return spawnSync(
    process.execPath,
    [script, ...args],
    {
      cwd: process.cwd(),
      encoding: "utf8",
    },
  );
}

function baseRecord() {
  return {
    schemaVersion: 1,
    recordId: "research-test-001",
    capturedAt: "2026-10-04T16:30:00.000Z",
    source: {
      name: "Example upstream documentation",
      url: "https://example.invalid/reference",
      version: "1.2.3",
      commit: null,
      license: "MIT",
      sourceClass: "official-docs",
    },
    evidence: [
      {
        kind: "documentation",
        locator: "section: deterministic behavior",
        summary:
          "Documents a behavior relevant to deterministic qualification.",
      },
    ],
    relevance:
      "Potential implementation evidence for a bounded qualification decision.",
    disposition: "candidate",
    reason:
      "Useful candidate evidence but not promoted into specification authority.",
    specImpact: {
      kind: "none",
      stableRequirementIds: [],
    },
    promotion: null,
  };
}

describe("T053 governed research intake", () => {
  it("validates the repository research registry", () => {
    const result = run(
      "scripts/validate-research-intake.mjs",
      ["research/intake"],
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
    expect(
      JSON.parse(result.stdout),
    ).toMatchObject({
      recordCount: 0,
      valid: true,
    });
  });

  it("persists a canonical immutable record and deterministic registry entry", () => {
    const directory = mkdtempSync(
      path.join(tmpdir(), "cbm-t053-"),
    );
    try {
      const outputDirectory = path.join(
        directory,
        "intake",
      );
      mkdirSync(outputDirectory, {
        recursive: true,
      });
      writeFileSync(
        path.join(outputDirectory, "registry.json"),
        '{"records":[],"schemaVersion":1}\n',
        "utf8",
      );
      const input = path.join(
        directory,
        "input.json",
      );
      writeFileSync(
        input,
        JSON.stringify(baseRecord()),
        "utf8",
      );

      const first = run(
        "scripts/record-research.mjs",
        [
          "--input",
          input,
          "--out-dir",
          outputDirectory,
        ],
      );
      expect(first.status).toBe(0);
      expect(first.stderr).toBe("");

      const stored = JSON.parse(
        readFileSync(
          path.join(
            outputDirectory,
            "research-test-001.json",
          ),
          "utf8",
        ),
      );
      expect(stored.recordHash).toMatch(
        /^[a-f0-9]{64}$/,
      );
      expect(stored).toMatchObject({
        disposition: "candidate",
        specImpact: {
          kind: "none",
          stableRequirementIds: [],
        },
      });

      const repeat = run(
        "scripts/record-research.mjs",
        [
          "--input",
          input,
          "--out-dir",
          outputDirectory,
        ],
      );
      expect(repeat.status).toBe(0);

      const validation = run(
        "scripts/validate-research-intake.mjs",
        [outputDirectory],
      );
      expect(validation.status).toBe(0);
      expect(
        JSON.parse(validation.stdout),
      ).toMatchObject({
        recordCount: 1,
        valid: true,
      });

      const changed = {
        ...baseRecord(),
        reason:
          "Conflicting rewrite must be rejected.",
      };
      writeFileSync(
        input,
        JSON.stringify(changed),
        "utf8",
      );
      const conflict = run(
        "scripts/record-research.mjs",
        [
          "--input",
          input,
          "--out-dir",
          outputDirectory,
        ],
      );
      expect(conflict.status).toBe(1);
      expect(conflict.stderr).toContain(
        "recordId already exists with different content",
      );
    } finally {
      rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  it("keeps GPL/AGPL code as concept evidence unless reuse authorization is explicit", () => {
    const directory = mkdtempSync(
      path.join(tmpdir(), "cbm-t053-gpl-"),
    );
    try {
      writeFileSync(
        path.join(directory, "registry.json"),
        '{"records":[],"schemaVersion":1}\n',
        "utf8",
      );
      const input = path.join(
        directory,
        "input.json",
      );
      const unauthorized = {
        ...baseRecord(),
        recordId: "gpl-candidate",
        source: {
          ...baseRecord().source,
          sourceClass: "ecosystem-code",
          license: "AGPL-3.0-only",
        },
        disposition: "candidate",
      };
      writeFileSync(
        input,
        JSON.stringify(unauthorized),
        "utf8",
      );
      const denied = run(
        "scripts/record-research.mjs",
        [
          "--input",
          input,
          "--out-dir",
          directory,
        ],
      );
      expect(denied.status).toBe(1);
      expect(denied.stderr).toContain(
        "GPL/AGPL code remains concept evidence",
      );

      const authorized = {
        ...unauthorized,
        recordId: "gpl-promoted",
        disposition: "promoted",
        promotion: {
          decisionId: "D-test-authorization",
          approvedBy: "explicit-test-approver",
          approvedAt:
            "2026-10-04T16:31:00.000Z",
          reuseAuthorization: {
            scope:
              "Test-only explicit authorization fixture",
            approvedBy:
              "explicit-test-approver",
            approvedAt:
              "2026-10-04T16:31:00.000Z",
          },
        },
      };
      writeFileSync(
        input,
        JSON.stringify(authorized),
        "utf8",
      );
      const accepted = run(
        "scripts/record-research.mjs",
        [
          "--input",
          input,
          "--out-dir",
          directory,
        ],
      );
      expect(accepted.status).toBe(0);
    } finally {
      rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  it("cannot silently turn research into a stable requirement change", () => {
    const directory = mkdtempSync(
      path.join(tmpdir(), "cbm-t053-spec-"),
    );
    try {
      writeFileSync(
        path.join(directory, "registry.json"),
        '{"records":[],"schemaVersion":1}\n',
        "utf8",
      );
      const input = path.join(
        directory,
        "input.json",
      );
      const invalid = {
        ...baseRecord(),
        recordId: "silent-spec-change",
        specImpact: {
          kind: "approved-change",
          stableRequirementIds: [
            "REQ-TEST-001",
          ],
        },
      };
      writeFileSync(
        input,
        JSON.stringify(invalid),
        "utf8",
      );
      const denied = run(
        "scripts/record-research.mjs",
        [
          "--input",
          input,
          "--out-dir",
          directory,
        ],
      );
      expect(denied.status).toBe(1);
      expect(denied.stderr).toContain(
        "approved stable-requirement impact requires explicit promoted disposition",
      );
    } finally {
      rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  });
});
