import { describe, expect, it } from "vitest";

import {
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
import {
  resolveProductionSelection,
} from "../../src/application/production-selection.js";
import {
  defaultSettingsValues,
} from "../../src/settings/settings-schema.js";
import {
  buildRuntimeSettings,
} from "../../src/settings/settings-runtime.js";
import {
  assessPastedConversationsJsonForUi,
  clearAllInventorySelection,
  prepareOfficialExportFileForUi,
  preparePastedConversationsJsonForUi,
  defaultSelectionUiState,
  formatSelectionFooterCount,
  projectSelectionUi,
  reconcileConversationSelectionForInventory,
  reconcileSelectionRefresh,
  selectAllInventorySelection,
  type SelectionUiState,
} from "../../src/ui/selection-import.js";

async function inventoryFixture() {
  const project = projectIdentity("project-alpha");
  const general = conversationIdentity("conv-general");
  const projectConversation =
    conversationIdentity("conv-project");
  const archived = conversationIdentity("conv-archived");
  const source = projectSourceIdentity("source-alpha");
  const attachment = await attachmentLogicalIdentity({
    providerId: "asset-alpha",
  });

  const observations: ArchiveInventoryObservation[] = [
    {
      kind: "project",
      identity: project,
      displayName: "Alpha Project",
      metadata: {},
    },
    {
      kind: "conversation",
      identity: general,
      displayTitle: "General notes",
      scope: "general",
    },
    {
      kind: "conversation",
      identity: general,
      displayTitle: "General notes",
      scope: "starred",
    },
    {
      kind: "conversation",
      identity: projectConversation,
      displayTitle: "Project plan",
      scope: "projects",
      projectIdentity: project,
    },
    {
      kind: "conversation",
      identity: archived,
      displayTitle: "Archived general",
      scope: "general",
    },
    {
      kind: "conversation",
      identity: archived,
      displayTitle: "Archived general",
      scope: "archived",
    },
    {
      kind: "project-source",
      identity: source,
      projectIdentity: project,
      displayName: "Requirements.pdf",
      mimeType: "application/pdf",
    },
    {
      kind: "conversation-attachment",
      identity: attachment,
      conversationIdentity: general,
      displayName: "plot.png",
      mimeType: "image/png",
    },
  ];

  return {
    project,
    general,
    projectConversation,
    archived,
    source,
    attachment,
    inventory: reconcileArchiveInventory(observations),
  };
}

function exportConversation() {
  return {
    id: "export-conv",
    conversation_id: "export-conv",
    title: "Imported",
    create_time: 1_700_000_000,
    update_time: 1_700_000_010,
    current_node: "assistant",
    mapping: {
      root: {
        id: "root",
        message: null,
        parent: null,
        children: ["user"],
      },
      user: {
        id: "user",
        parent: "root",
        children: ["assistant"],
        message: {
          id: "msg-user",
          author: { role: "user", metadata: {} },
          create_time: 1_700_000_000,
          content: {
            content_type: "text",
            parts: ["Hello"],
          },
        },
      },
      assistant: {
        id: "assistant",
        parent: "user",
        children: [],
        message: {
          id: "msg-assistant",
          author: { role: "assistant", metadata: {} },
          create_time: 1_700_000_010,
          content: {
            content_type: "text",
            parts: ["Hi"],
          },
        },
      },
    },
  };
}

describe("T044 selection/import diagnostics UI model", () => {
  it("filters canonical inventory by scope/status/project/search/date and expands groups", async () => {
    const fixture = await inventoryFixture();
    const state: SelectionUiState = {
      ...defaultSelectionUiState(),
      locationScopes: ["general"],
      statuses: ["active"],
      selectedConversationIds: [
        String(fixture.general.id),
      ],
      selectedGroupIds: ["recent"],
      search: "general",
      dateFrom: "2026-10-01",
      dateTo: "2026-10-31",
    };

    const projection = projectSelectionUi({
      inventory: fixture.inventory,
      metadata: [
        {
          conversationId: String(fixture.general.id),
          observedAt: "2026-10-04T12:00:00.000Z",
        },
        {
          conversationId: String(fixture.archived.id),
          observedAt: null,
        },
      ],
      groups: [
        {
          groupId: "recent",
          label: "Recent work",
          conversationIds: [
            String(fixture.projectConversation.id),
          ],
        },
      ],
      state,
    });

    expect(projection.conversations.map((row) => row.conversationId))
      .toEqual([String(fixture.general.id)]);
    expect(projection.selectedConversationIds).toEqual([
      String(fixture.general.id),
      String(fixture.projectConversation.id),
    ]);
    expect(projection.dateMetadataUnavailableCount).toBe(1);
    expect(projection.projectSources).toHaveLength(1);
    expect(projection.attachments).toHaveLength(1);
    expect(projection.attachments[0]?.attachmentId).toBe(
      fixture.attachment.assetId,
    );
  });

  it("scopes Project Sources by selected Project and validates unknown selection IDs", async () => {
    const fixture = await inventoryFixture();
    const state: SelectionUiState = {
      ...defaultSelectionUiState(),
      projectIds: [String(fixture.project.id)],
      selectedProjectSourceIds: [
        String(fixture.source.id),
      ],
      selectedAttachmentIds: [
        fixture.attachment.assetId,
      ],
    };
    const projection = projectSelectionUi({
      inventory: fixture.inventory,
      state,
    });

    expect(projection.projectSources).toEqual([
      expect.objectContaining({
        sourceId: String(fixture.source.id),
        selected: true,
      }),
    ]);
    expect(projection.selectedAttachmentIds).toEqual([
      fixture.attachment.assetId,
    ]);

    expect(() =>
      projectSelectionUi({
        inventory: fixture.inventory,
        state: {
          ...state,
          selectedConversationIds: ["not-canonical"],
        },
      }),
    ).toThrow(/unknown canonical identity/);
  });

  it("preserves an explicit canonical conversation selection across an inventory refresh and rejects drift", async () => {
    const fixture = await inventoryFixture();
    expect(
      reconcileConversationSelectionForInventory(
        fixture.inventory,
        [
          String(fixture.projectConversation.id),
          String(fixture.general.id),
          String(fixture.general.id),
        ],
      ),
    ).toEqual([
      String(fixture.general.id),
      String(fixture.projectConversation.id),
    ]);

    expect(() =>
      reconcileConversationSelectionForInventory(
        fixture.inventory,
        [
          String(fixture.general.id),
          "conversation-removed-during-refresh",
        ],
      ),
    ).toThrow(/unknown canonical identity/);
  });

  it("preserves every still-valid selection and filter across inventory refresh while pruning only disappeared IDs", async () => {
    const fixture =
      await inventoryFixture();
    const group = Object.freeze({
      groupId: "recent",
      label: "Recent work",
      conversationIds:
        Object.freeze([
          String(
            fixture.projectConversation.id,
          ),
          String(fixture.general.id),
        ]),
    });
    const state: SelectionUiState =
      Object.freeze({
        ...defaultSelectionUiState(),
        locationScopes:
          Object.freeze([
            "general" as const,
          ]),
        statuses:
          Object.freeze([
            "active" as const,
          ]),
        projectIds:
          Object.freeze([
            String(fixture.project.id),
          ]),
        selectedConversationIds:
          Object.freeze([
            String(fixture.general.id),
            String(
              fixture.projectConversation.id,
            ),
          ]),
        selectedProjectSourceIds:
          Object.freeze([
            String(fixture.source.id),
          ]),
        selectedAttachmentIds:
          Object.freeze([
            fixture.attachment.assetId,
          ]),
        selectedGroupIds:
          Object.freeze(["recent"]),
        search: "general",
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
        showProjectSources: false,
        showAttachments: false,
      });

    const reduced =
      reconcileArchiveInventory([
        {
          kind: "project",
          identity: fixture.project,
          displayName:
            "Alpha Project",
          metadata: {},
        },
        {
          kind: "conversation",
          identity: fixture.general,
          displayTitle:
            "General notes",
          scope: "general",
        },
        {
          kind: "conversation",
          identity: fixture.general,
          displayTitle:
            "General notes",
          scope: "starred",
        },
        {
          kind: "project-source",
          identity: fixture.source,
          projectIdentity:
            fixture.project,
          displayName:
            "Requirements.pdf",
          mimeType:
            "application/pdf",
        },
        {
          kind:
            "conversation-attachment",
          identity:
            fixture.attachment,
          conversationIdentity:
            fixture.general,
          displayName: "plot.png",
          mimeType: "image/png",
        },
      ]);

    const reconciled =
      reconcileSelectionRefresh({
        inventory: reduced,
        state,
        groups: [group],
      });

    expect(
      reconciled.state
        .selectedConversationIds,
    ).toEqual([
      String(fixture.general.id),
    ]);
    expect(
      reconciled.state.projectIds,
    ).toEqual([
      String(fixture.project.id),
    ]);
    expect(
      reconciled.state
        .selectedProjectSourceIds,
    ).toEqual([
      String(fixture.source.id),
    ]);
    expect(
      reconciled.state
        .selectedAttachmentIds,
    ).toEqual([
      fixture.attachment.assetId,
    ]);
    expect(
      reconciled.state.selectedGroupIds,
    ).toEqual(["recent"]);
    expect(
      reconciled.groups,
    ).toEqual([
      {
        groupId: "recent",
        label: "Recent work",
        conversationIds: [
          String(fixture.general.id),
        ],
      },
    ]);

    expect(reconciled.state).toMatchObject({
      locationScopes: ["general"],
      statuses: ["active"],
      search: "general",
      dateFrom: "2026-10-01",
      dateTo: "2026-10-31",
      showProjectSources: false,
      showAttachments: false,
    });
  });

  it("feeds pasted official-export JSON into T016/T017 and exposes trust/completeness without acceptance inflation", async () => {
    const result = await assessPastedConversationsJsonForUi(
      JSON.stringify([exportConversation()]),
      "fixture-conversations.json",
    );

    expect(result).toMatchObject({
      sourceKind: "conversations-json",
      sourceRef: "fixture-conversations.json",
      candidateCount: 1,
      assetCount: 0,
      trustClass: "structured-complete",
      completenessState: "COMPLETE",
      authorityClass: "structured-source",
      eligibleForOrdinaryAcceptance: false,
      verifiedCompleteClaimAllowed: false,
    });
  });

  it("surfaces a PARTIAL source classification when unsupported material affects completeness", async () => {
    const conversation = exportConversation();
    const assistant = conversation.mapping.assistant.message;
    (assistant as unknown as { content: unknown }).content = {
      content_type: "multimodal_text",
      parts: [
        {
          content_type: "future_provider_part",
          opaque: { preserved: true },
        },
      ],
    };

    const result = await assessPastedConversationsJsonForUi(
      JSON.stringify([conversation]),
    );

    expect(result.trustClass).toBe("structured-partial");
    expect(result.completenessState).toBe("PARTIAL");
    expect(result.eligibleForOrdinaryAcceptance).toBe(false);
    expect(
      result.diagnostics.some(
        (item) =>
          item.code === "UNSUPPORTED_MATERIAL_PRESERVED",
      ),
    ).toBe(true);
  });

  it("keeps a retired prepared source readable until every active lease releases", async () => {
    const prepared =
      await preparePastedConversationsJsonForUi(
        JSON.stringify([
          exportConversation(),
        ]),
        "leased-conversations.json",
      );

    const release =
      prepared.retain();
    await prepared.close();

    await expect(
      prepared.readEntryBytes(
        "conversations.json",
        1024 * 1024,
      ),
    ).resolves.toBeInstanceOf(
      Uint8Array,
    );

    await release();
    await release();

    await expect(
      prepared.readEntryBytes(
        "conversations.json",
        1024 * 1024,
      ),
    ).rejects.toThrow(
      /prepared import source is closed/i,
    );
  });

  it("rejects an oversized direct JSON import before whole-file text materialization", async () => {
    let textCalled = false;
    const file = {
      name: "oversized-conversations.json",
      size: 256 * 1024 * 1024 + 1,
      text: async () => {
        textCalled = true;
        return "[]";
      },
    } as unknown as File;

    await expect(
      prepareOfficialExportFileForUi(file),
    ).rejects.toMatchObject({
      code: "IMPORT_FILE_TOO_LARGE",
    });
    expect(textCalled).toBe(false);
  });

  it("rejects invalid date ranges instead of silently widening the selection", async () => {
    const fixture = await inventoryFixture();
    expect(() =>
      projectSelectionUi({
        inventory: fixture.inventory,
        state: {
          ...defaultSelectionUiState(),
          dateFrom: "2026-10-31",
          dateTo: "2026-10-01",
        },
      }),
    ).toThrow(/dateFrom cannot be after dateTo/);
  });
});

describe("SS-001 Select all includes Sources and attachments", () => {
  it("selects every current inventory id and keeps Sources and attachments without the empty-selection bypass", async () => {
    const project = projectIdentity("project-ss001");
    const conversation = conversationIdentity("conv-ss001");
    const source = projectSourceIdentity("source-ss001");
    const attachment = await attachmentLogicalIdentity({
      providerId: "asset-ss001",
    });
    const inventory = reconcileArchiveInventory([
      {
        kind: "project",
        identity: project,
        displayName: "SS Project",
        metadata: {},
      },
      {
        kind: "conversation",
        identity: conversation,
        displayTitle: "One conversation",
        scope: "projects",
        projectIdentity: project,
      },
      {
        kind: "project-source",
        identity: source,
        projectIdentity: project,
        displayName: "source.pdf",
        mimeType: "application/pdf",
      },
      {
        kind: "conversation-attachment",
        identity: attachment,
        conversationIdentity: conversation,
        displayName: "file.bin",
        mimeType: "application/octet-stream",
      },
    ]);

    expect(inventory.conversations).toHaveLength(1);
    expect(inventory.projectSources).toHaveLength(1);
    expect(inventory.conversationAttachments).toHaveLength(1);

    const selected = selectAllInventorySelection(inventory);
    expect(selected.selectedConversationIds).toEqual([
      String(conversation.id),
    ]);
    expect(selected.selectedProjectSourceIds).toEqual([
      String(source.id),
    ]);
    expect(selected.selectedAttachmentIds).toEqual([
      attachment.assetId,
    ]);
    expect(selected.selectedGroupIds).toEqual([]);

    const runtime = buildRuntimeSettings({
      schemaVersion: 1,
      values: defaultSettingsValues(),
    });
    const resolved = resolveProductionSelection({
      inventory,
      runtime,
      selectedConversationIds:
        selected.selectedConversationIds,
      selectedProjectIds: [],
      explicitlySelectedAttachmentIds:
        selected.selectedAttachmentIds,
      explicitlySelectedProjectSourceIds:
        selected.selectedProjectSourceIds,
      fullAccountExport: false,
    });
    expect(resolved.projectSourceIds).toEqual([
      String(source.id),
    ]);
    expect(resolved.attachmentIds).toEqual([
      attachment.assetId,
    ]);

    const inheritanceOff = buildRuntimeSettings({
      schemaVersion: 1,
      values: {
        ...defaultSettingsValues(),
        "processing.attachmentsInheritParent": false,
      },
    });
    const resolvedWithoutInheritance =
      resolveProductionSelection({
        inventory,
        runtime: inheritanceOff,
        selectedConversationIds:
          selected.selectedConversationIds,
        selectedProjectIds: [],
        explicitlySelectedAttachmentIds:
          selected.selectedAttachmentIds,
        explicitlySelectedProjectSourceIds:
          selected.selectedProjectSourceIds,
        fullAccountExport: false,
      });
    expect(
      resolvedWithoutInheritance.projectSourceIds,
    ).toEqual([String(source.id)]);
    expect(
      resolvedWithoutInheritance.attachmentIds,
    ).toEqual([attachment.assetId]);

    const cleared = clearAllInventorySelection();
    expect(cleared.selectedConversationIds).toEqual([]);
    expect(cleared.selectedProjectSourceIds).toEqual([]);
    expect(cleared.selectedAttachmentIds).toEqual([]);
    expect(cleared.selectedGroupIds).toEqual([]);

    const clearedResolved = resolveProductionSelection({
      inventory,
      runtime,
      selectedConversationIds:
        cleared.selectedConversationIds,
      selectedProjectIds: [],
      explicitlySelectedAttachmentIds:
        cleared.selectedAttachmentIds,
      explicitlySelectedProjectSourceIds:
        cleared.selectedProjectSourceIds,
      fullAccountExport: false,
    });
    expect(clearedResolved.conversationIds).toEqual([]);
    expect(clearedResolved.projectSourceIds).toEqual([]);
    expect(clearedResolved.attachmentIds).toEqual([]);
  });
});

describe("R8 selection-import project ordering", () => {
  it("orders projects by label first, projectId only as a tiebreak", () => {
    const inventory = reconcileArchiveInventory([
      { kind: "project", identity: projectIdentity("p-a"), displayName: "Zeta", metadata: {} },
      { kind: "project", identity: projectIdentity("p-c"), displayName: "Alpha", metadata: {} },
      { kind: "project", identity: projectIdentity("p-b"), displayName: "Alpha", metadata: {} },
    ]);
    const projection = projectSelectionUi({ inventory, state: defaultSelectionUiState() });
    expect(projection.projects.map((p) => [p.label, p.projectId])).toEqual([["Alpha", "p-b"], ["Alpha", "p-c"], ["Zeta", "p-a"]]);
  });

  it("formats the footer count with singular and plural conversation and Project Source wording", () => {
    expect(formatSelectionFooterCount(0, 0)).toBe("0 conversations selected");
    expect(formatSelectionFooterCount(1, 0)).toBe("1 conversation selected");
    expect(formatSelectionFooterCount(2, 1)).toBe("2 conversations selected · 1 Project Source selected");
    expect(formatSelectionFooterCount(1, 3)).toBe("1 conversation selected · 3 Project Sources selected");
  });
});
