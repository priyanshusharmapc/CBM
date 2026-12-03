import { describe, expect, it } from "vitest";

import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";

describe("T006 transaction Archive Contract projection", () => {
  it("publishes the frozen transaction states and independent conversation commit semantics", () => {
    expect(ARCHIVE_CONTRACT.safeWrite.transactionStates).toEqual([
      "PREPARED",
      "STAGED",
      "VERIFIED",
      "INDEX_STAGED",
      "PROMOTING",
      "COMMITTED",
      "ABORTED",
      "RECOVERY_REQUIRED",
    ]);
    expect(ARCHIVE_CONTRACT.safeWrite.commitUnit).toBe("conversation");
    expect(
      ARCHIVE_CONTRACT.safeWrite.requiredCurrentArtifactRoles,
    ).toEqual([
      "raw",
      "normalized",
      "standard-markdown",
      "standard-docx",
      "full-fidelity-markdown",
    ]);
    // Output Set v2 (spec 05 s43.1): the retired sixth role is absent.
    expect(
      ARCHIVE_CONTRACT.safeWrite.requiredCurrentArtifactRoles,
    ).not.toContain("full-fidelity-docx");
    expect(
      ARCHIVE_CONTRACT.outputBaseline.retiredOutputFilenames,
    ).toEqual(["Conversation - Full Fidelity.docx"]);
    expect(
      ARCHIVE_CONTRACT.safeWrite.laterObjectFailureCanRollbackCommitted,
    ).toBe(false);
    expect(
      ARCHIVE_CONTRACT.safeWrite.commitEvidenceRequired,
    ).toBe(true);
    expect(
      ARCHIVE_CONTRACT.safeWrite.writerCoordinationRequired,
    ).toBe(true);
  });

  it("keeps transaction recovery discoverable to a fresh harness", () => {
    const guide = buildArchiveSystemArtifacts().find(
      (artifact) =>
        artifact.path ===
        "Archive System/Verification Recovery and Collision Guide.md",
    );
    expect(guide?.content).toContain("PREPARED");
    expect(guide?.content).toContain("RECOVERY_REQUIRED");
    expect(guide?.content).toContain(
      "later conversation/object failure cannot roll back",
    );
    expect(guide?.content).toContain("_transactions/<commit-id>/");
  });
});
