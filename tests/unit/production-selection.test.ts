import { describe, expect, it } from "vitest";

import {
  resolveProductionSelection,
} from "../../src/application/production-selection.js";
import {
  reconcileArchiveInventory,
} from "../../src/domain/archive-inventory.js";
import {
  attachmentLogicalIdentity,
} from "../../src/domain/attachment-identity.js";
import {
  conversationIdentity,
  projectIdentity,
  projectSourceIdentity,
} from "../../src/domain/identity.js";
import {
  defaultSettingsValues,
} from "../../src/settings/settings-schema.js";
import {
  buildRuntimeSettings,
} from "../../src/settings/settings-runtime.js";

async function fixture() {
  const project = projectIdentity("project-1");
  const conversation = conversationIdentity("conversation-1");
  const explicitOnly = conversationIdentity("conversation-2");
  const inheritedAttachment = await attachmentLogicalIdentity({
    providerId: "attachment-inherited",
  });
  const explicitAttachment = await attachmentLogicalIdentity({
    providerId: "attachment-explicit",
  });
  const source = projectSourceIdentity("project-file-1");
  const inventory = reconcileArchiveInventory([
    {
      kind: "project",
      identity: project,
      displayName: "Project One",
      metadata: {},
    },
    {
      kind: "conversation",
      identity: conversation,
      displayTitle: "Selected parent",
      scope: "projects",
      projectIdentity: project,
    },
    {
      kind: "conversation",
      identity: explicitOnly,
      displayTitle: "Not selected",
      scope: "general",
    },
    {
      kind: "conversation-attachment",
      identity: inheritedAttachment,
      conversationIdentity: conversation,
      displayName: "inherited.txt",
      mimeType: "text/plain",
    },
    {
      kind: "conversation-attachment",
      identity: explicitAttachment,
      conversationIdentity: explicitOnly,
      displayName: "explicit.txt",
      mimeType: "text/plain",
    },
    {
      kind: "project-source",
      identity: source,
      projectIdentity: project,
      displayName: "requirements.pdf",
      mimeType: "application/pdf",
    },
  ]);
  return {
    project,
    conversation,
    explicitOnly,
    inheritedAttachment,
    explicitAttachment,
    source,
    inventory,
  };
}

describe("production selection policy", () => {
  it("makes attachment inheritance and Project Source policy change the effective production object set", async () => {
    const f = await fixture();
    const defaults = buildRuntimeSettings({
      schemaVersion: 1,
      values: defaultSettingsValues(),
    });

    const inherited = resolveProductionSelection({
      inventory: f.inventory,
      runtime: defaults,
      selectedConversationIds: [String(f.conversation.id)],
      selectedProjectIds: [String(f.project.id)],
      explicitlySelectedAttachmentIds: [
        f.explicitAttachment.assetId,
      ],
      explicitlySelectedProjectSourceIds: [],
    });

    expect(inherited.conversationIds).toEqual([
      String(f.conversation.id),
    ]);
    expect(inherited.attachmentIds).toEqual([
      f.explicitAttachment.assetId,
      f.inheritedAttachment.assetId,
    ].sort());
    expect(inherited.projectSourceIds).toEqual([]);

    const relaxed = buildRuntimeSettings({
      schemaVersion: 1,
      values: {
        ...defaultSettingsValues(),
        "processing.attachmentsInheritParent": false,
        "processing.projectSourcesSelectedOnly": false,
      },
    });
    const explicitAndProject = resolveProductionSelection({
      inventory: f.inventory,
      runtime: relaxed,
      selectedConversationIds: [String(f.conversation.id)],
      selectedProjectIds: [String(f.project.id)],
      explicitlySelectedAttachmentIds: [
        f.explicitAttachment.assetId,
      ],
      explicitlySelectedProjectSourceIds: [],
    });

    expect(explicitAndProject.attachmentIds).toEqual([
      f.explicitAttachment.assetId,
    ]);
    expect(explicitAndProject.projectSourceIds).toEqual([
      String(f.source.id),
    ]);
  });

  it("always honors explicit attachment and Project Source selections", async () => {
    const f = await fixture();
    const runtime = buildRuntimeSettings({
      schemaVersion: 1,
      values: defaultSettingsValues(),
    });
    const resolved = resolveProductionSelection({
      inventory: f.inventory,
      runtime,
      selectedConversationIds: [],
      selectedProjectIds: [],
      explicitlySelectedAttachmentIds: [
        f.explicitAttachment.assetId,
      ],
      explicitlySelectedProjectSourceIds: [
        String(f.source.id),
      ],
    });

    expect(resolved.attachmentIds).toEqual([
      f.explicitAttachment.assetId,
    ]);
    expect(resolved.projectSourceIds).toEqual([
      String(f.source.id),
    ]);
  });
});
