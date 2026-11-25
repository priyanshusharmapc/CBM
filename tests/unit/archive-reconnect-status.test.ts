import { describe, expect, it } from "vitest";
import { connectedArchiveWorkflowStatus } from "../../src/bootstrap/production-entrypoint.js";

describe("archive reconnect status", () => {
  it("keeps a failed cleanup distinct from the current connected state", () => {
    const failure = "Archive attachment failed: selected archive root sustained the path budget, but qualification cleanup failed";
    const connected = connectedArchiveWorkflowStatus({
      provider: "directory",
      replacedExisting: true,
      localQaArea: null,
      localQaRoot: null,
    });
    const localQa = connectedArchiveWorkflowStatus({
      provider: "local-qa",
      replacedExisting: true,
      localQaArea: "certification/build-example",
      localQaRoot: "Z:\\ORCA\\Workspace\\ChatGPTBackupManager\\runtime\\qa-archive",
    });

    expect(failure).toContain("qualification cleanup failed");
    expect(connected).toBe("Canonical local archive destination switched and qualified.");
    expect(connected).not.toContain("failed");
    expect(localQa).toBe(
      "Local QA archive connected at Z:\\ORCA\\Workspace\\ChatGPTBackupManager\\runtime\\qa-archive\\certification\\build-example.",
    );
    expect(localQa).not.toContain("cleanup failed");
    expect(connectedArchiveWorkflowStatus({
      provider: "directory",
      replacedExisting: false,
      localQaArea: null,
      localQaRoot: null,
    })).toBe("Canonical local archive attached and qualified.");
  });
});
