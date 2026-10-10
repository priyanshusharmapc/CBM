import { describe, expect, it } from "vitest";

import {
  problemContextForSelection,
  problemInputForExecution,
} from "../../src/application/problem-projection.js";
import type {
  WorkflowConversationSelection,
  WorkflowEngineFailure,
} from "../../src/application/archive-workflows.js";
import {
  conversationIdentity,
  projectIdentity,
} from "../../src/domain/identity.js";
import type {
  ReconciledArchiveInventory,
} from "../../src/domain/archive-inventory.js";

function inventory(
  projects: readonly {
    id: string;
    displayName: string;
  }[] = [],
): ReconciledArchiveInventory {
  return Object.freeze({
    projects: Object.freeze(
      projects.map((project) =>
        Object.freeze({
          identity:
            projectIdentity(project.id),
          displayNames:
            Object.freeze([
              project.displayName,
            ]),
          metadataSnapshots:
            Object.freeze([]),
        }),
      ),
    ),
    conversations: Object.freeze([]),
    projectSources: Object.freeze([]),
    conversationAttachments:
      Object.freeze([]),
    exclusions: Object.freeze([]),
    conflicts: Object.freeze([]),
    counts: Object.freeze({
      projects: projects.length,
      conversations: 0,
      projectSources: 0,
      conversationAttachments: 0,
      generalConversations: 0,
      projectConversations: 0,
      activeConversations: 0,
      starredConversations: 0,
      archivedConversations: 0,
      excludedLibraryItems: 0,
    }),
  });
}

function selection(
  input: {
    scopes: WorkflowConversationSelection["scopes"];
    projectIds?: readonly string[];
  },
): WorkflowConversationSelection {
  return Object.freeze({
    conversationId:
      conversationIdentity(
        "problem-projection-conversation",
      ).id,
    displayTitles:
      Object.freeze([
        "Problem projection conversation",
      ]),
    scopes: input.scopes,
    projectIds:
      Object.freeze(
        (input.projectIds ?? []).map(
          (id) => projectIdentity(id).id,
        ),
      ),
    selectionOrigin: "inventory",
    archiveRelpath: null,
  });
}

describe("durable problem context projection", () => {
  it("uses the inventory project display name for an unambiguous project selection", () => {
    const context =
      problemContextForSelection(
        selection({
          scopes: Object.freeze([
            "projects",
          ]),
          projectIds: ["project-alpha"],
        }),
        inventory([
          {
            id: "project-alpha",
            displayName: "Project Alpha",
          },
        ]),
        2,
      );

    expect(context).toMatchObject({
      scope: "project",
      projectId: "project-alpha",
      projectName: "Project Alpha",
    });
  });

  it("preserves general scope only when no project membership is claimed", () => {
    const context =
      problemContextForSelection(
        selection({
          scopes: Object.freeze([
            "general",
            "starred",
          ]),
        }),
        inventory(),
      );

    expect(context).toMatchObject({
      scope: "general",
      projectId: null,
      projectName: null,
    });
  });

  it("fails closed to unscoped context for ambiguous or incomplete project metadata", () => {
    const ambiguous =
      problemContextForSelection(
        selection({
          scopes: Object.freeze([
            "projects",
          ]),
          projectIds: [
            "project-alpha",
            "project-beta",
          ],
        }),
        inventory([
          {
            id: "project-alpha",
            displayName: "Project Alpha",
          },
          {
            id: "project-beta",
            displayName: "Project Beta",
          },
        ]),
      );
    const missingProject =
      problemContextForSelection(
        selection({
          scopes: Object.freeze([
            "projects",
          ]),
          projectIds: ["project-missing"],
        }),
        inventory(),
      );
    const overlappingNonProjectScope =
      problemContextForSelection(
        selection({
          scopes: Object.freeze([
            "starred",
          ]),
          projectIds: ["project-alpha"],
        }),
        inventory([
          {
            id: "project-alpha",
            displayName: "Project Alpha",
          },
        ]),
      );

    for (const context of [
      ambiguous,
      missingProject,
      overlappingNonProjectScope,
    ]) {
      expect(context).toMatchObject({
        scope: null,
        projectId: null,
        projectName: null,
      });
    }
  });

  it("categorizes engine failures by their actual failure domain", () => {
    const selected = selection({
      scopes: Object.freeze([
        "general",
      ]),
    });
    const cases = [
      {
        errorName:
          "CollisionResolutionError",
        errorMessage:
          "true collision requires operator choice",
        category:
          "filesystem-issue",
      },
      {
        errorName:
          "ArchiveFileSystemError",
        errorMessage:
          "canonical file write failed",
        category:
          "filesystem-issue",
      },
      {
        errorName:
          "ChatGptLiveClientError",
        errorMessage:
          "provider source acquisition failed",
        category:
          "conversation-source-failure",
      },
      {
        errorName:
          "ConversationTransactionError",
        errorMessage:
          "transaction promotion failed",
        category:
          "filesystem-issue",
      },
      {
        errorName:
          "VerificationError",
        errorMessage:
          "independent verification failed",
        category:
          "archive-verification-failure",
      },
      {
        errorName:
          "AttachmentStoreError",
        errorMessage:
          "attachment bytes are unavailable",
        category:
          "attachment-failure",
      },
    ] as const;

    for (const item of cases) {
      const execution:
        WorkflowEngineFailure =
        Object.freeze({
          kind:
            "engine-failure",
          selection: selected,
          errorName:
            item.errorName,
          errorMessage:
            item.errorMessage,
        });
      const problem =
        problemInputForExecution(
          execution,
          "run-domain-problem",
          "2026-10-10T00:00:00.000Z",
          inventory(),
          4,
        );
      expect(
        problem?.category,
      ).toBe(item.category);
    }
  });

  it("projects an engine failure into registry-valid project context", () => {
    const selected = selection({
      scopes: Object.freeze([
        "projects",
      ]),
      projectIds: ["project-alpha"],
    });
    const execution:
      WorkflowEngineFailure =
      Object.freeze({
        kind: "engine-failure",
        selection: selected,
        errorName: "SyntheticFailure",
        errorMessage:
          "synthetic project failure",
      });

    const problem =
      problemInputForExecution(
        execution,
        "run-project-problem",
        "2026-10-06T16:00:00.000Z",
        inventory([
          {
            id: "project-alpha",
            displayName: "Project Alpha",
          },
        ]),
      );

    expect(problem).toMatchObject({
      category:
        "archive-verification-failure",
      severity: "ERROR",
      occurrence: {
        attemptNumber: 2,
      },
      context: {
        conversationId:
          "problem-projection-conversation",
        scope: "project",
        projectId: "project-alpha",
        projectName: "Project Alpha",
      },
    });
  });
});
