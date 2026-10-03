import { describe, expect, it } from "vitest";

import {
  ARCHIVE_CONTRACT,
  ARCHIVE_SCHEMA_CATALOG,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";

describe("T004 path rules in the self-describing Archive Contract", () => {
  it("publishes canonical hierarchy, sanitization, prefix, history, and budget rules", () => {
    expect(ARCHIVE_CONTRACT.product.implementationStage).toBe(
      "T004-archive-path-planner",
    );
    expect(ARCHIVE_CONTRACT.pathPlanning).toMatchObject({
      generalConversationRootTemplate:
        "General/<Conversation Title>/",
      projectConversationRootTemplate:
        "Projects/<Project Name>/Conversations/<Conversation Title>/",
      projectAttachmentsRootTemplate:
        "Projects/<Project Name>/Project Attachments/",
      projectSourcesRootTemplate:
        "Projects/<Project Name>/Project Sources/",
      conversationAttachmentPrefix: "attachment_",
      projectAttachmentPrefix: "project_attachment_",
      revisionRootTemplate: "Revisions/Revision <NNNN>/",
      rejectedCandidatesRoot: "Revisions/Rejected Candidates/",
      exactOriginalNameMetadataRequired: true,
      fullDescendantBudgetRequired: true,
      collisionSuffixBudgetRequired: true,
    });
    expect(
      ARCHIVE_CONTRACT.pathPlanning.currentConversationFiles,
    ).toEqual([
      "Raw Conversation.json",
      "Normalized Conversation.json",
      "Conversation.md",
      "Conversation.docx",
      "Conversation - Full Fidelity.md",
      "Conversation - Full Fidelity.docx",
    ]);
    expect(
      ARCHIVE_CONTRACT.pathPlanning.titleSanitization,
    ).toMatchObject({
      replacement: "space",
      collapseWhitespace: true,
      trimWhitespace: true,
      trimTrailingDotsAndSpaces: true,
    });
  });

  it("keeps archive-schema hierarchy aligned with the path contract", () => {
    expect(
      ARCHIVE_SCHEMA_CATALOG.hierarchy.generalConversationRoot,
    ).toBe(ARCHIVE_CONTRACT.pathPlanning.generalConversationRootTemplate);
    expect(
      ARCHIVE_SCHEMA_CATALOG.hierarchy.projectConversationRoot,
    ).toBe(ARCHIVE_CONTRACT.pathPlanning.projectConversationRootTemplate);
    expect(
      ARCHIVE_SCHEMA_CATALOG.hierarchy.projectAttachmentsRoot,
    ).toBe(ARCHIVE_CONTRACT.pathPlanning.projectAttachmentsRootTemplate);
    expect(
      ARCHIVE_SCHEMA_CATALOG.hierarchy.projectSourcesRoot,
    ).toBe(ARCHIVE_CONTRACT.pathPlanning.projectSourcesRootTemplate);
  });

  it("persists the path rules into archive-contract.json for a fresh harness", () => {
    const artifact = buildArchiveSystemArtifacts().find(
      (item) => item.path === "Archive System/archive-contract.json",
    );
    expect(artifact).toBeDefined();

    const parsed = JSON.parse(artifact?.content ?? "{}") as {
      pathPlanning?: typeof ARCHIVE_CONTRACT.pathPlanning;
    };

    expect(parsed.pathPlanning).toEqual(
      ARCHIVE_CONTRACT.pathPlanning,
    );
  });
});
