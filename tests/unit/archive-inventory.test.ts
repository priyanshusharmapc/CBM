import { describe, expect, it } from "vitest";

import {
  ArchiveInventoryError,
  assertSupportedArchiveScanScope,
  reconcileArchiveInventory,
  type ArchiveInventoryObservation,
} from "../../src/domain/archive-inventory.js";
import {
  conversationIdentity,
  projectIdentity,
  projectSourceIdentity,
} from "../../src/domain/identity.js";
import {
  attachmentLogicalIdentity,
} from "../../src/domain/attachment-identity.js";

describe("T014 supported archive scope and inventory model", () => {
  it("deduplicates overlapping scopes by canonical identity while preserving scope state", async () => {
    const project = projectIdentity("project-1");
    const general = conversationIdentity("conversation-general");
    const projectConversation = conversationIdentity(
      "conversation-project",
    );
    const sameTitleDifferentIdentity = conversationIdentity(
      "conversation-general-2",
    );
    const source = projectSourceIdentity("source-1");
    const attachmentA = await attachmentLogicalIdentity({
      providerId: "asset-1",
    });
    const attachmentB = await attachmentLogicalIdentity({
      providerId: "asset-2",
    });

    const observations: ArchiveInventoryObservation[] = [
      {
        kind: "project",
        identity: project,
        displayName: "Project One",
        metadata: {
          description: "alpha",
          nested: { b: 2, a: 1 },
        },
      },
      {
        kind: "project",
        identity: project,
        displayName: "Project One",
        metadata: {
          nested: { a: 1, b: 2 },
          description: "alpha",
        },
      },
      {
        kind: "conversation",
        identity: general,
        displayTitle: "Same Title",
        scope: "general",
      },
      {
        kind: "conversation",
        identity: general,
        displayTitle: "Same Title",
        scope: "starred",
      },
      {
        kind: "conversation",
        identity: projectConversation,
        displayTitle: "Project Thread",
        scope: "projects",
        projectIdentity: project,
      },
      {
        kind: "conversation",
        identity: projectConversation,
        displayTitle: "Project Thread",
        scope: "archived",
        projectIdentity: project,
      },
      {
        kind: "conversation",
        identity: sameTitleDifferentIdentity,
        displayTitle: "Same Title",
        scope: "general",
      },
      {
        kind: "project-source",
        identity: source,
        projectIdentity: project,
        displayName: "Requirements.pdf",
        mimeType: "application/pdf",
      },
      {
        kind: "project-source",
        identity: source,
        projectIdentity: project,
        displayName: "Requirements.pdf",
        mimeType: "APPLICATION/PDF",
      },
      {
        kind: "conversation-attachment",
        identity: attachmentA,
        conversationIdentity: general,
        displayName: "image.png",
        mimeType: "image/png",
      },
      {
        kind: "conversation-attachment",
        identity: attachmentA,
        conversationIdentity: general,
        displayName: "image.png",
        mimeType: "image/png",
      },
      {
        kind: "conversation-attachment",
        identity: attachmentB,
        conversationIdentity: general,
        displayName: "image.png",
        mimeType: "image/png",
      },
      {
        kind: "library-item",
        sourceId: "library-item-1",
        displayName: "Disabled Library object",
      },
    ];

    const inventory = reconcileArchiveInventory(observations);

    expect(inventory.projects).toHaveLength(1);
    expect(inventory.projects[0]?.metadataSnapshots).toHaveLength(1);

    expect(inventory.conversations).toHaveLength(3);
    const generalRecord = inventory.conversations.find(
      (record) => record.identity.id === general.id,
    );
    expect(generalRecord).toMatchObject({
      scopes: ["general", "starred"],
      projectIds: [],
      observedState: {
        active: true,
        starred: true,
        archived: false,
      },
    });

    const projectRecord = inventory.conversations.find(
      (record) =>
        record.identity.id === projectConversation.id,
    );
    expect(projectRecord).toMatchObject({
      scopes: ["projects", "archived"],
      projectIds: [project.id],
      observedState: {
        active: true,
        starred: false,
        archived: true,
      },
    });

    expect(inventory.projectSources).toHaveLength(1);
    expect(inventory.projectSources[0]).toMatchObject({
      projectIds: [project.id],
      mimeTypes: ["application/pdf"],
    });

    expect(inventory.conversationAttachments).toHaveLength(2);
    expect(
      inventory.conversationAttachments.map(
        (record) => record.identity.assetId,
      ),
    ).toEqual(["provider:asset-1", "provider:asset-2"]);

    expect(inventory.exclusions).toEqual([
      {
        kind: "library-item",
        sourceId: "library-item-1",
        displayName: "Disabled Library object",
        reason: "LIBRARY_DISABLED",
      },
    ]);
    expect(inventory.conflicts).toEqual([]);
    expect(inventory.counts).toEqual({
      projects: 1,
      conversations: 3,
      projectSources: 1,
      conversationAttachments: 2,
      generalConversations: 2,
      projectConversations: 1,
      activeConversations: 3,
      starredConversations: 1,
      archivedConversations: 1,
      excludedLibraryItems: 1,
    });
  });

  it("keeps Library disabled rather than silently treating it as a selectable scope", () => {
    expect(assertSupportedArchiveScanScope("general")).toBe(
      "general",
    );
    expect(assertSupportedArchiveScanScope("archived")).toBe(
      "archived",
    );

    expect(() =>
      assertSupportedArchiveScanScope("library"),
    ).toThrowError(ArchiveInventoryError);

    try {
      assertSupportedArchiveScanScope("library");
    } catch (error) {
      expect(error).toMatchObject({
        code: "DISABLED_SCOPE",
      });
    }
  });

  it("preserves ambiguous Project relationships as conflicts instead of guessing", () => {
    const projectA = projectIdentity("project-a");
    const projectB = projectIdentity("project-b");
    const conversation = conversationIdentity(
      "conversation-ambiguous",
    );
    const source = projectSourceIdentity("source-ambiguous");

    const inventory = reconcileArchiveInventory([
      {
        kind: "conversation",
        identity: conversation,
        displayTitle: "Ambiguous",
        scope: "starred",
        projectIdentity: projectA,
      },
      {
        kind: "conversation",
        identity: conversation,
        displayTitle: "Ambiguous",
        scope: "archived",
        projectIdentity: projectB,
      },
      {
        kind: "project-source",
        identity: source,
        projectIdentity: projectA,
        displayName: "Spec.pdf",
      },
      {
        kind: "project-source",
        identity: source,
        projectIdentity: projectB,
        displayName: "Spec.pdf",
      },
    ]);

    expect(inventory.conflicts).toEqual([
      {
        kind: "conversation-multiple-projects",
        canonicalId: conversation.id,
        projectIds: [projectA.id, projectB.id],
      },
      {
        kind: "project-source-multiple-projects",
        canonicalId: source.id,
        projectIds: [projectA.id, projectB.id],
      },
    ]);
  });

  it("rejects structurally contradictory General/Projects observations", () => {
    const project = projectIdentity("project-1");
    const conversation = conversationIdentity("conversation-1");

    expect(() =>
      reconcileArchiveInventory([
        {
          kind: "conversation",
          identity: conversation,
          displayTitle: "General",
          scope: "general",
          projectIdentity: project,
        },
      ]),
    ).toThrowError(ArchiveInventoryError);

    expect(() =>
      reconcileArchiveInventory([
        {
          kind: "conversation",
          identity: conversation,
          displayTitle: "Project",
          scope: "projects",
        },
      ]),
    ).toThrowError(ArchiveInventoryError);
  });

  it("preserves reserved project metadata keys without mutating metadata prototypes", () => {
    const project = projectIdentity(
      "project-reserved-metadata",
    );
    const metadata = JSON.parse(
      '{"__proto__":{"provider":"metadata"},"constructor":"literal","safe":1}',
    );

    const inventory = reconcileArchiveInventory([
      {
        kind: "project",
        identity: project,
        displayName: "Reserved Metadata",
        metadata,
      },
    ]);

    const snapshot =
      inventory.projects[0]?.metadataSnapshots[0];
    expect(snapshot).toBeDefined();
    expect(
      Object.prototype.hasOwnProperty.call(
        snapshot ?? {},
        "__proto__",
      ),
    ).toBe(true);
    expect(
      (snapshot as Readonly<Record<string, unknown>>)[
        "__proto__"
      ],
    ).toEqual({
      provider: "metadata",
    });
    expect(
      Object.getPrototypeOf(snapshot),
    ).not.toMatchObject({
      provider: "metadata",
    });
  });

});
