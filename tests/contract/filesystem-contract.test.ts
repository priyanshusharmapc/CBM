import { describe, expect, it } from "vitest";

import { IMPLEMENTATION_STAGE } from "../../src/shared/constants.js";
import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";

describe("T056 filesystem rules in the self-describing Archive Contract", () => {
  it("publishes capability gating, bounded I/O, and non-authoritative handle caching", () => {
    expect(ARCHIVE_CONTRACT.product.implementationStage).toBe(
      IMPLEMENTATION_STAGE,
    );
    expect(ARCHIVE_CONTRACT.filesystemAccess).toEqual({
      archiveRootAuthority: "user-selected writable directory",
      fullDirectoryModeRequiresQualification: true,
      relativePathsOnly: true,
      traversalRejected: true,
      boundedChunkIoRequired: true,
      browserPrivateStateAuthoritative: false,
      cachedHandleAuthoritative: false,
      safeReplace: {
        stageBeforeTargetMutation: true,
        verifyPriorSnapshotBeforeOverwrite: true,
        retainRecoveryEvidenceUntilVerifiedCleanup: true,
        verifyPromotionAndRecoveryCopies: true,
      },
    });
  });

  it("persists the same rules in machine and human archive artifacts", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const machineArtifact = artifacts.find(
      (item) => item.path === "Archive System/archive-contract.json",
    );
    const contract = artifacts.find(
      (item) => item.path === "Archive System/Archive Contract.md",
    );
    const recovery = artifacts.find(
      (item) =>
        item.path ===
        "Archive System/Verification Recovery and Collision Guide.md",
    );

    expect(machineArtifact).toBeDefined();
    const parsed = JSON.parse(machineArtifact?.content ?? "{}") as {
      filesystemAccess?: typeof ARCHIVE_CONTRACT.filesystemAccess;
    };
    expect(parsed.filesystemAccess).toEqual(
      ARCHIVE_CONTRACT.filesystemAccess,
    );

    expect(contract?.content).toContain(
      "user-selected writable directory",
    );
    expect(contract?.content).toContain("chunk-bounded");
    expect(contract?.content).toContain("convenience only");
    expect(recovery?.content).toContain(".next");
    expect(recovery?.content).toContain(".prev");
    expect(recovery?.content).toContain(
      "verified before target overwrite",
    );
  });
});
