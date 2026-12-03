import { describe, expect, it } from "vitest";

import {
  ArchivePathPlanningError,
  archiveAbsolutePathLength,
  pathHasCollisionSuffixHeadroom,
  planArchiveLayout,
  sanitizeFilesystemSegment,
  type ArchivePathBudget,
} from "../../src/archive/path-planner.js";
import {
  conversationIdentity,
  projectIdentity,
  projectSourceIdentity,
} from "../../src/domain/identity.js";

const BUDGET: ArchivePathBudget = {
  archiveRootAbsoluteLength: 30,
  maxAbsolutePathLength: 220,
  maxSegmentLength: 96,
  collisionSuffixReserve: 20,
};

describe("T004 archive path planner", () => {
  it("sanitizes Windows-invalid title characters without using title as identity", () => {
    expect(
      sanitizeFilesystemSegment('  Alpha:<Beta>*  "Gamma"  '),
    ).toBe("Alpha Beta Gamma");
    expect(sanitizeFilesystemSegment("CON.txt")).toBe("_CON.txt");
    expect(sanitizeFilesystemSegment("NUL.")).toBe("_NUL");
    expect(sanitizeFilesystemSegment('<>:"/\\|?*')).toBe("_");
  });

  it("plans General conversation roots and every required current/history descendant", () => {
    const plan = planArchiveLayout({
      budget: BUDGET,
      generalConversations: [
        {
          identity: conversationIdentity("conv-general-1"),
          originalTitle: "General: Conversation?",
          attachmentOriginalFilenames: ["report?.pdf"],
        },
      ],
    });

    const conversation = plan.generalConversations[0];
    expect(conversation).toBeDefined();
    expect(conversation?.originalTitle).toBe(
      "General: Conversation?",
    );
    expect(conversation?.sanitizedTitle).toBe(
      "General Conversation",
    );
    expect(conversation?.root).toBe(
      "General/General Conversation",
    );
    expect(conversation?.currentFiles).toContain(
      "General/General Conversation/Raw Conversation.json",
    );
    expect(conversation?.currentFiles).toContain(
      "General/General Conversation/Conversation - Full Fidelity.md",
    );
    // Output Set v2 (spec 05 s43.1): exactly five current files; the
    // retired Full Fidelity DOCX is never planned.
    expect(conversation?.currentFiles).toHaveLength(5);
    expect(
      conversation?.currentFiles.some((p) =>
        p.endsWith("Conversation - Full Fidelity.docx"),
      ),
    ).toBe(false);
    expect(conversation?.attachments[0]).toEqual({
      originalName: "report?.pdf",
      storedName: "report .pdf",
      relativePath:
        "General/General Conversation/Attachments/report .pdf",
    });
    expect(conversation?.revisionExampleRawPath).toBe(
      "General/General Conversation/Revisions/Revision 0000/Raw Conversation.json",
    );
    expect(conversation?.revisionExampleManifestPath).toBe(
      "General/General Conversation/Revisions/Revision 0000/revision-manifest.json",
    );
    expect(conversation?.rejectedCandidateExampleRawPath).toBe(
      "General/General Conversation/Revisions/Rejected Candidates/Raw Conversation.json",
    );
  });

  it("plans Project-level attachments, Sources, and conversation descendants with required prefixes", () => {
    const plan = planArchiveLayout({
      budget: BUDGET,
      projects: [
        {
          identity: projectIdentity("project-1"),
          originalTitle: "Project / Alpha",
          projectAttachmentOriginalFilenames: ["board?.png"],
          projectSources: [
            {
              identity: projectSourceIdentity("source-1"),
              originalFilename: "source:notes.md",
            },
          ],
          conversations: [
            {
              identity: conversationIdentity("conv-project-1"),
              originalTitle: "Conversation * One",
              attachmentOriginalFilenames: ["image|1.png"],
            },
          ],
        },
      ],
    });

    const project = plan.projects[0];
    const conversation = project?.conversations[0];

    expect(project?.root).toBe("Projects/Project Alpha");
    expect(project?.projectAttachments[0]?.storedName).toBe(
      "project_attachment_board .png",
    );
    expect(project?.projectSources[0]?.relativePath).toBe(
      "Projects/Project Alpha/Project Sources/source notes.md",
    );
    expect(conversation?.root).toBe(
      "Projects/Project Alpha/Conversations/Conversation One",
    );
    expect(conversation?.attachments[0]?.storedName).toBe(
      "image 1.png",
    );
  });

  it("truncates readable folder and leaf names only as required by the full descendant budget", () => {
    const tight: ArchivePathBudget = {
      archiveRootAbsoluteLength: 60,
      maxAbsolutePathLength: 150,
      maxSegmentLength: 64,
      collisionSuffixReserve: 18,
    };

    const plan = planArchiveLayout({
      budget: tight,
      generalConversations: [
        {
          identity: conversationIdentity("conv-long"),
          originalTitle: "A".repeat(180),
          attachmentOriginalFilenames: ["B".repeat(180) + ".pdf"],
        },
      ],
    });

    const conversation = plan.generalConversations[0];
    expect(conversation).toBeDefined();
    expect(conversation?.folderName.length).toBeLessThan(
      conversation?.sanitizedTitle.length ?? 0,
    );
    expect(conversation?.folderName.length).toBeLessThanOrEqual(
      tight.maxSegmentLength - tight.collisionSuffixReserve,
    );

    for (const relativePath of conversation?.allPaths ?? []) {
      expect(archiveAbsolutePathLength(relativePath, tight)).toBeLessThanOrEqual(
        tight.maxAbsolutePathLength,
      );
      for (const segment of relativePath.split("/")) {
        expect(segment.length).toBeLessThanOrEqual(tight.maxSegmentLength);
      }
    }
  });

  it("treats case-only Windows path aliases as canonical collisions", () => {
    const plan = planArchiveLayout({
      budget: BUDGET,
      generalConversations: [
        {
          identity: conversationIdentity("conv-upper"),
          originalTitle: "Foo",
        },
        {
          identity: conversationIdentity("conv-lower"),
          originalTitle: "foo",
        },
      ],
    });

    expect(plan.collisionCandidates).toHaveLength(1);
    expect(plan.collisionCandidates[0]?.relativePath).toBe(
      "General/Foo",
    );
    expect(
      plan.collisionCandidates[0]?.owners.map(
        (owner) => owner.id,
      ),
    ).toEqual(["conv-upper", "conv-lower"]);
  });

  it("reserves collision suffix headroom without deciding the T005 collision outcome", () => {
    const plan = planArchiveLayout({
      budget: BUDGET,
      generalConversations: [
        {
          identity: conversationIdentity("conv-a"),
          originalTitle: "Same Title",
        },
        {
          identity: conversationIdentity("conv-b"),
          originalTitle: "Same Title",
        },
      ],
    });

    expect(plan.collisionCandidates).toHaveLength(1);
    expect(plan.collisionCandidates[0]?.relativePath).toBe(
      "General/Same Title",
    );
    expect(plan.collisionCandidates[0]?.owners).toHaveLength(2);

    expect(
      pathHasCollisionSuffixHeadroom(
        "General/Same Title",
        " (Version 9999)",
        BUDGET,
      ),
    ).toBe(true);
    expect(
      pathHasCollisionSuffixHeadroom(
        "General/Same Title",
        "x".repeat(BUDGET.collisionSuffixReserve + 1),
        BUDGET,
      ),
    ).toBe(false);
  });

  it("treats duplicate Source display names as a pending identity-aware collision rather than collapsing identities", () => {
    const plan = planArchiveLayout({
      budget: BUDGET,
      projects: [
        {
          identity: projectIdentity("project-source-collision"),
          originalTitle: "Project",
          projectSources: [
            {
              identity: projectSourceIdentity("source-a"),
              originalFilename: "notes.md",
            },
            {
              identity: projectSourceIdentity("source-b"),
              originalFilename: "notes.md",
            },
          ],
        },
      ],
    });

    expect(plan.collisionCandidates).toHaveLength(1);
    expect(plan.collisionCandidates[0]?.relativePath).toBe(
      "Projects/Project/Project Sources/notes.md",
    );
    expect(
      pathHasCollisionSuffixHeadroom(
        "Projects/Project/Project Sources/notes.md",
        " (Version 2)",
        BUDGET,
      ),
    ).toBe(true);
  });

  it("rejects budgets that cannot fit fixed required descendants", () => {
    expect(() =>
      planArchiveLayout({
        budget: {
          archiveRootAbsoluteLength: 90,
          maxAbsolutePathLength: 110,
          maxSegmentLength: 32,
          collisionSuffixReserve: 10,
        },
        generalConversations: [
          {
            identity: conversationIdentity("conv-impossible"),
            originalTitle: "x",
          },
        ],
      }),
    ).toThrow(ArchivePathPlanningError);
  });
});
