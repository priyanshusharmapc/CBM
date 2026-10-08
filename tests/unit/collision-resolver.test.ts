import { describe, expect, it } from "vitest";

import {
  COLLISION_DECISION_WINDOW_MS,
  CollisionResolutionError,
  allocateNextSafeVersionPath,
  classifyCollisionRequest,
  collisionDecisionRemainingMs,
  listSafeVersionChoices,
  openCollisionDecisionWindow,
  resolveCollisionAfterTimeout,
  resolveCollisionManually,
  summarizeCollisionResolutions,
} from "../../src/archive/collision-resolver.js";
import {
  planConversationAttachmentPath,
  type ArchivePathBudget,
} from "../../src/archive/path-planner.js";
import {
  conversationIdentity,
  projectSourceIdentity,
} from "../../src/domain/identity.js";

const BUDGET: ArchivePathBudget = {
  archiveRootAbsoluteLength: 30,
  maxAbsolutePathLength: 220,
  maxSegmentLength: 96,
  collisionSuffixReserve: 20,
};

describe("T005 collision resolver", () => {
  it("routes the same canonical identity to update instead of collision flow", () => {
    const identity = conversationIdentity("conv-1");

    expect(
      classifyCollisionRequest({
        requestedPath: "General/Same",
        incomingIdentity: identity,
        occupiedCanonicalPaths: [
          { identity, relativePath: "General/Same" },
        ],
      }),
    ).toMatchObject({
      disposition: "same-identity-update",
      requestedPath: "General/Same",
      incomingIdentity: identity,
      occupyingIdentities: [],
    });
  });

  it("classifies case-only Windows path aliases as occupied", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");

    expect(
      classifyCollisionRequest({
        requestedPath: "General/foo",
        incomingIdentity: incoming,
        occupiedCanonicalPaths: [
          {
            identity: existing,
            relativePath: "General/Foo",
          },
        ],
      }),
    ).toMatchObject({
      disposition: "true-collision",
      occupyingIdentities: [existing],
    });

    expect(
      classifyCollisionRequest({
        requestedPath: "General/foo",
        incomingIdentity: existing,
        occupiedCanonicalPaths: [
          {
            identity: existing,
            relativePath: "General/Foo",
          },
        ],
      }).disposition,
    ).toBe("same-identity-update");
  });

  it("skips case-only occupied Version N paths", () => {
    expect(
      allocateNextSafeVersionPath({
        requestedPath: "General/Same",
        occupiedPaths: [
          "General/Same",
          "general/same (version 1)",
        ],
        budget: BUDGET,
      }),
    ).toEqual({
      versionNumber: 2,
      relativePath: "General/Same (Version 2)",
    });
  });

  it("preserves a distinguishing Version suffix after a max-length attachment leaf has already been fitted", () => {
    const requested =
      planConversationAttachmentPath({
        conversationRoot: "General/Conversation",
        originalFilename:
          "A".repeat(220) + ".pdf",
        budget: BUDGET,
      }).relativePath;

    const choice =
      allocateNextSafeVersionPath({
        requestedPath: requested,
        occupiedPaths: [requested],
        budget: BUDGET,
      });

    expect(choice.versionNumber).toBe(1);
    expect(choice.relativePath).not.toBe(
      requested,
    );
    expect(choice.relativePath).toBe(
      requested + " (Version 1)",
    );
    expect(
      choice.relativePath.split("/").at(-1),
    ).toContain("(Version 1)");
  });

  it("classifies an unrelated object at the requested path as a true collision", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");

    expect(
      classifyCollisionRequest({
        requestedPath: "General/Same",
        incomingIdentity: incoming,
        occupiedCanonicalPaths: [
          { identity: existing, relativePath: "General/Same" },
        ],
      }),
    ).toMatchObject({
      disposition: "true-collision",
      occupyingIdentities: [existing],
    });
  });

  it("opens an exact ten-second window and exposes safe non-overwriting choices", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");

    const window = openCollisionDecisionWindow({
      requestedPath: "General/Same",
      incomingIdentity: incoming,
      occupiedCanonicalPaths: [
        { identity: existing, relativePath: "General/Same" },
      ],
      occupiedPaths: [
        "General/Same",
        "General/Same (Version 1)",
      ],
      budget: BUDGET,
      openedAtMs: 1_000,
    });

    expect(window.expiresAtMs - window.openedAtMs).toBe(
      COLLISION_DECISION_WINDOW_MS,
    );
    expect(window.safeChoices).toEqual([
      {
        versionNumber: 2,
        relativePath: "General/Same (Version 2)",
      },
      {
        versionNumber: 3,
        relativePath: "General/Same (Version 3)",
      },
      {
        versionNumber: 4,
        relativePath: "General/Same (Version 4)",
      },
    ]);
    expect(collisionDecisionRemainingMs(window, 5_000)).toBe(6_000);
  });

  it("accepts a manual safe Version N choice only while the window is open", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");
    const occupiedPaths = [
      "General/Same",
      "General/Same (Version 1)",
      "General/Same (Version 2)",
    ];

    const window = openCollisionDecisionWindow({
      requestedPath: "General/Same",
      incomingIdentity: incoming,
      occupiedCanonicalPaths: [
        { identity: existing, relativePath: "General/Same" },
      ],
      occupiedPaths,
      budget: BUDGET,
      openedAtMs: 2_000,
    });

    const record = resolveCollisionManually({
      window,
      versionNumber: 5,
      nowMs: 6_000,
      occupiedPaths,
      budget: BUDGET,
    });

    expect(record).toMatchObject({
      decisionSource: "manual",
      versionNumber: 5,
      requestedPath: "General/Same",
      resultingPath: "General/Same (Version 5)",
      nonOverwriting: true,
      persistenceRequired: true,
      finalResultsRequired: true,
    });

    expect(() =>
      resolveCollisionManually({
        window,
        versionNumber: 6,
        nowMs: window.expiresAtMs,
        occupiedPaths,
        budget: BUDGET,
      }),
    ).toThrowError(CollisionResolutionError);
  });

  it("rejects a manual path that became occupied while the window was open", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");

    const window = openCollisionDecisionWindow({
      requestedPath: "General/Same",
      incomingIdentity: incoming,
      occupiedCanonicalPaths: [
        { identity: existing, relativePath: "General/Same" },
      ],
      occupiedPaths: ["General/Same"],
      budget: BUDGET,
      openedAtMs: 0,
    });

    expect(() =>
      resolveCollisionManually({
        window,
        versionNumber: 1,
        nowMs: 5_000,
        occupiedPaths: [
          "General/Same",
          "General/Same (Version 1)",
        ],
        budget: BUDGET,
      }),
    ).toThrowError(CollisionResolutionError);
  });

  it("times out only at expiry and recomputes the next free Version N without overwrite", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");
    const window = openCollisionDecisionWindow({
      requestedPath: "General/Same",
      incomingIdentity: incoming,
      occupiedCanonicalPaths: [
        { identity: existing, relativePath: "General/Same" },
      ],
      occupiedPaths: ["General/Same"],
      budget: BUDGET,
      openedAtMs: 10_000,
    });

    expect(() =>
      resolveCollisionAfterTimeout({
        window,
        nowMs: window.expiresAtMs - 1,
        occupiedPaths: ["General/Same"],
        budget: BUDGET,
      }),
    ).toThrowError(CollisionResolutionError);

    const record = resolveCollisionAfterTimeout({
      window,
      nowMs: window.expiresAtMs,
      occupiedPaths: [
        "General/Same",
        "General/Same (Version 1)",
        "General/Same (Version 2)",
      ],
      budget: BUDGET,
    });

    expect(record).toMatchObject({
      decisionSource: "timeout",
      versionNumber: 3,
      resultingPath: "General/Same (Version 3)",
    });
  });

  it("allocates Version N for leaf collisions without overwriting a Project Source", () => {
    const base = "Projects/P/Project Sources/notes.md";
    expect(
      allocateNextSafeVersionPath({
        requestedPath: base,
        occupiedPaths: [
          base,
          base + " (Version 1)",
          base + " (Version 3)",
        ],
        budget: BUDGET,
      }),
    ).toEqual({
      versionNumber: 2,
      relativePath:
        "Projects/P/Project Sources/notes.md (Version 2)",
    });

    expect(
      classifyCollisionRequest({
        requestedPath: base,
        incomingIdentity: projectSourceIdentity("source-new"),
        occupiedCanonicalPaths: [
          {
            identity: projectSourceIdentity("source-existing"),
            relativePath: base,
          },
        ],
      }).disposition,
    ).toBe("true-collision");
  });

  it("fails closed when no Version N suffix can fit the reserved budget", () => {
    const tinySuffixBudget: ArchivePathBudget = {
      archiveRootAbsoluteLength: 0,
      maxAbsolutePathLength: 200,
      maxSegmentLength: 40,
      collisionSuffixReserve: 5,
    };

    expect(() =>
      listSafeVersionChoices({
        requestedPath: "General/Same",
        occupiedPaths: ["General/Same"],
        budget: tinySuffixBudget,
      }),
    ).toThrowError(CollisionResolutionError);
  });

  it("summarizes manual and automatic outcomes for final Results projection", () => {
    const incoming = conversationIdentity("conv-new");
    const existing = conversationIdentity("conv-existing");
    const window = openCollisionDecisionWindow({
      requestedPath: "General/Same",
      incomingIdentity: incoming,
      occupiedCanonicalPaths: [
        { identity: existing, relativePath: "General/Same" },
      ],
      occupiedPaths: ["General/Same"],
      budget: BUDGET,
      openedAtMs: 0,
    });

    const manual = resolveCollisionManually({
      window,
      versionNumber: 2,
      nowMs: 1_000,
      occupiedPaths: ["General/Same"],
      budget: BUDGET,
    });
    const automatic = resolveCollisionAfterTimeout({
      window,
      nowMs: 10_000,
      occupiedPaths: [
        "General/Same",
        "General/Same (Version 1)",
        "General/Same (Version 2)",
      ],
      budget: BUDGET,
    });

    expect(
      summarizeCollisionResolutions([manual, automatic]),
    ).toMatchObject({
      collisionCount: 2,
      manuallyResolvedCount: 1,
      automaticallyVersionedCount: 1,
      exactResultingPaths: [
        "General/Same (Version 2)",
        "General/Same (Version 3)",
      ],
    });
  });
});
