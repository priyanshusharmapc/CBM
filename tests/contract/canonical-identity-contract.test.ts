import { describe, expect, it } from "vitest";

import {
  ARCHIVE_CONTRACT,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";

describe("T003 identity rules in the self-describing Archive Contract", () => {
  it("publishes path-independent and producer-independent canonical identity rules", () => {
    expect(ARCHIVE_CONTRACT.identity).toEqual({
      canonicalKinds: ["project", "conversation", "project-source"],
      sourceCanonicalIdRequired: true,
      displayNamePrimaryKey: false,
      pathIndependent: true,
      producerIndependent: true,
      browserPrivateStateAuthoritative: false,
      externalReorganizationRule:
        "The same canonical identity at a different archive-relative path is a reorganization of the same object, not a deletion or new identity.",
    });
  });

  it("persists the same identity rules into archive-contract.json", () => {
    const artifact = buildArchiveSystemArtifacts().find(
      (item) => item.path === "Archive System/archive-contract.json",
    );

    expect(artifact).toBeDefined();

    const parsed = JSON.parse(artifact?.content ?? "{}") as {
      identity?: typeof ARCHIVE_CONTRACT.identity;
      product?: { implementationStage?: string };
    };

    expect(parsed.identity).toEqual(ARCHIVE_CONTRACT.identity);
    expect(parsed.product?.implementationStage).toBe(
      "T003-canonical-identities",
    );
  });
});
