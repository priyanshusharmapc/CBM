import { describe, expect, it } from "vitest";

import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";

describe("T005 collision rules in the self-describing Archive Contract", () => {
  it("publishes the frozen ten-second non-overwriting collision policy", () => {
    expect(ARCHIVE_CONTRACT.product.implementationStage).toBe(
      "T005-collision-resolution",
    );
    expect(ARCHIVE_CONTRACT.collisionResolution).toEqual({
      sameCanonicalIdentityIsUpdate: true,
      decisionWindowMs: 10_000,
      manualChoice: "safe non-overwriting Version N path",
      timeoutAction: "next safe non-overwriting Version N path",
      overwriteUnrelatedObjectAllowed: false,
      durableResolutionRecordRequired: true,
      finalResultsCountsAndPathsRequired: true,
    });
  });

  it("persists the same policy in archive-contract.json and the human collision guide", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const machine = artifacts.find(
      (item) => item.path === "Archive System/archive-contract.json",
    );
    const guide = artifacts.find(
      (item) =>
        item.path ===
        "Archive System/Verification Recovery and Collision Guide.md",
    );

    expect(machine).toBeDefined();
    const parsed = JSON.parse(machine?.content ?? "{}") as {
      collisionResolution?: typeof ARCHIVE_CONTRACT.collisionResolution;
    };
    expect(parsed.collisionResolution).toEqual(
      ARCHIVE_CONTRACT.collisionResolution,
    );

    expect(guide?.content).toContain("ten-second decision window");
    expect(guide?.content).toContain("Version N");
    expect(guide?.content).toContain("never overwrites");
    expect(guide?.content).toContain("manual");
    expect(guide?.content).toContain("timeout");
  });
});
