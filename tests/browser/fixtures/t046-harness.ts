import {
  conversationIdentity,
  projectIdentity,
  projectSourceIdentity,
} from "../../../src/domain/identity.js";
import {
  attachmentLogicalIdentity,
} from "../../../src/domain/attachment-identity.js";
import {
  reconcileArchiveInventory,
  type ArchiveInventoryObservation,
} from "../../../src/domain/archive-inventory.js";
import {
  recordOperationalActivity,
} from "../../../src/logging/operational-activity.js";
import {
  installOperationalManager,
} from "../../../src/ui/operational-manager.js";
import {
  renderOperationalProjection,
  renderWorkflowRunState,
  type OperationalStateProjection,
} from "../../../src/ui/operational-state.js";
import {
  mountSelectionImportUi,
  type ConversationSelectionGroup,
  type ConversationSelectionMetadata,
} from "../../../src/ui/selection-import.js";
import {
  renderArchiveVisibility,
  type ArchiveVisibilityProjection,
} from "../../../src/ui/archive-visibility.js";
import {
  mountSettingsPanel,
} from "../../../src/ui/settings-panel.js";

declare global {
  interface Window {
    __cbmQualificationReady?: boolean;
    __cbmRenderActiveRun?: () => void;
    __cbmRenderOperationalState?: () => void;
    __cbmRenderRunPhase?: (
      phase: "starting" | "running" | "complete" | "failed",
      completed: number,
    ) => void;
    __cbmRecordActivity?: (count: number) => void;
  }
}

async function mount(): Promise<void> {
  const manager = installOperationalManager(
    document,
    window,
    { exposeDiagnostics: true },
  );

  const projection: OperationalStateProjection = {
    schemaVersion: 1,
    version: "t043-1",
    runId: "run-t046",
    cards: Object.freeze([
      { key: "overall", label: "Overall", state: "partial", detail: "synthetic qualification scope" },
      { key: "acquisition", label: "Acquisition", state: "complete", detail: "admitted 24 · active 0 · completed 24" },
      { key: "processing", label: "Processing", state: "running", detail: "queued 2 · active 2 · completed 20 · failed 0" },
      { key: "buffers", label: "Buffers", state: "occupied", detail: "4/64 items · 1048576/16777216 bytes" },
      { key: "attachments", label: "Attachments", state: "pending", detail: "selected 8 · complete 6 · pending 2 · retry 0 · partial 0 · unavailable 0 · failed 0" },
      { key: "sources", label: "Sources", state: "settled", detail: "selected 4 · complete 4 · pending 0 · retry 0 · partial 0 · unavailable 0 · failed 0" },
      { key: "problems", label: "Problems", state: "retry-wait", detail: "unresolved 1 · retry 1 · HTTP 5xx 0" },
      { key: "retry", label: "Retry / cooldown", state: "cooldown", detail: "attempt 2 · until 2026-10-04T16:00:00.000Z · synthetic retry" },
      { key: "pipeline", label: "Staging / comparison / rendering / verification", state: "verifying", detail: "comparison accepted-changed · transaction VERIFIED · rendering complete · verification verifying" },
      { key: "sqlite", label: "SQLite / Archive Index", state: "valid", detail: "present true · valid true · blocks clean complete false" },
      { key: "collisions", label: "Collisions", state: "resolved", detail: "total 2 · unresolved 0 · manual 1 · automatic version 1" },
      { key: "semantics", label: "Semantic work", state: "queued", detail: "queued 3 · active 1 · completed 20 · failed 0 · lagging 2" },
      { key: "completion", label: "Completion", state: "partial", detail: "retry-wait remains visible" },
    ]),
    liveLog: Object.freeze(
      Array.from({ length: 16 }, (_, index) => ({
        sequence: index + 1,
        timestamp: `2026-10-04T15:30:${String(index).padStart(2, "0")}.000Z`,
        severity: index % 5 === 0 ? "warn" : "info",
        category: index % 2 === 0 ? "processing" : "verification",
        eventType: `qualification.event.${String(index + 1)}`,
        message: "Synthetic rendered qualification event with long but wrap-safe diagnostic text.",
      })),
    ),
    liveLogSource: "T028",
    completionSource: "T030",
    unexplainedGenericStateCount: 0,
  };
  const renderOperationalState = (): void => {
    renderOperationalProjection(
      manager,
      projection,
    );
  };
  renderOperationalState();
  window.__cbmRenderOperationalState =
    renderOperationalState;

  window.__cbmRenderActiveRun = () => {
    renderWorkflowRunState(
      manager,
      {
        runId: "run-t046-live",
        mode: "incremental-sync",
        phase: "running",
        detail:
          "Canonical comparison, transaction, output, index, and independent verification are active.",
        selected: 12,
        completed: 5,
        currentObject:
          "Qualification conversation 6 with a deliberately long but readable title",
        currentOrdinal: 6,
        elapsedMs: 55_000,
        etaMs: 77_000,
        committed: 4,
        unchanged: 1,
        rejected: 0,
        unavailable: 0,
        failed: 0,
        sourceMode: "live",
        provider: {
          queued: 2,
          running: 1,
          succeeded: 17,
          failed: 1,
          cancelled: 0,
          totalAdmissions: 21,
          pacingDelayMs: 1_250,
          adaptiveSlowdownLevel: 1,
        },
      },
    );
  };

  // U5-A2 synthetic drivers: major run phases and activity events.
  window.__cbmRenderRunPhase = (phase, completed) => {
    renderWorkflowRunState(manager, {
      runId: "run-t046-a2",
      mode: "incremental-sync",
      phase,
      detail: "Synthetic phase for announcement qualification.",
      selected: 10,
      completed,
    });
  };
  window.__cbmRecordActivity = (count) => {
    for (let index = 0; index < count; index += 1) {
      recordOperationalActivity({
        category: "processing",
        eventType: "qualification.a2." + String(index),
        severity: "info",
        message: "Synthetic activity event.",
      });
    }
  };

  const project = projectIdentity("project-t046");
  const source = projectSourceIdentity("source-t046");
  const observations: ArchiveInventoryObservation[] = [
    {
      kind: "project",
      identity: project,
      displayName: "Qualification Project With A Long Visible Name",
      metadata: {},
    },
    {
      kind: "project-source",
      identity: source,
      projectIdentity: project,
      displayName: "Very Long Project Source Filename For Responsive Qualification.pdf",
      mimeType: "application/pdf",
    },
  ];
  const metadata: ConversationSelectionMetadata[] = [];
  const groupConversationIds: string[] = [];

  for (let index = 0; index < 18; index += 1) {
    const conversation = conversationIdentity(
      `conv-t046-${String(index).padStart(2, "0")}`,
    );
    groupConversationIds.push(String(conversation.id));
    observations.push({
      kind: "conversation",
      identity: conversation,
      displayTitle:
        `Qualification conversation ${String(index + 1)} with a deliberately long title to test wrapping`,
      scope: index % 3 === 0 ? "projects" : "general",
      ...(index % 3 === 0
        ? { projectIdentity: project }
        : {}),
    });
    if (index % 4 === 0) {
      observations.push({
        kind: "conversation",
        identity: conversation,
        displayTitle: `Qualification conversation ${String(index + 1)}`,
        scope: "starred",
      });
    }
    metadata.push({
      conversationId: String(conversation.id),
      observedAt: `2026-10-${String((index % 20) + 1).padStart(2, "0")}T12:00:00.000Z`,
    });
  }

  const attachment = await attachmentLogicalIdentity({
    providerId: "asset-t046",
  });
  observations.push({
    kind: "conversation-attachment",
    identity: attachment,
    conversationIdentity: conversationIdentity("conv-t046-00"),
    displayName: "responsive-qualification-attachment-with-long-name.png",
    mimeType: "image/png",
  });

  const groups: ConversationSelectionGroup[] = [
    {
      groupId: "qualification-group",
      label: "Qualification group with many conversations",
      conversationIds: Object.freeze(groupConversationIds.slice(0, 9)),
    },
  ];

  mountSelectionImportUi({
    manager,
    inventory: reconcileArchiveInventory(observations),
    metadata,
    groups,
  });

  const archiveProjection: ArchiveVisibilityProjection = {
    schemaVersion: 1,
    version: "ps-workflow-1",
    outputMeaning: {
      standard: "human-readable selected-path transcript",
      fullFidelity:
        "human-readable selected-path transcript plus supported auxiliary/full-fidelity evidence",
      rawAuthority:
        "Raw remains source authority; rendered outputs are derivatives",
    },
    reader: {
      enabled: true,
      readOnly: true,
      archiveAuthority: false,
      upgradesCanonicalCompleteness: false,
      localFullTextSearch: true,
      projectGrouping: true,
      promptOutlineJumpNavigation: true,
      attachmentIndicators: true,
      branchVisibility: true,
      standardAndFullFidelityViews: true,
      cacheRebuildableFromDerivedReaderData: true,
    },
    shareCopy: {
      enabled: true,
      copyCount: 2,
      visiblyDerived: true,
      archiveAuthority: false,
      upgradesCanonicalCompleteness: false,
      reviewRequired: true,
    },
    index: {
      state: {
        archiveUuid: "archive-t046",
        schemaVersion: 1,
        archiveContractVersion: "1.0.0",
        currentIndexGeneration: 12,
        currentIndexSha256: "synthetic-index-sha",
        lastCommitId: "commit-t046",
        updatedAt: "2026-10-04T15:30:00.000Z",
      },
      validation: {
        valid: true,
        quickCheck: "ok",
        foreignKeyIssueCount: 0,
        foreignKeysEnabled: true,
        schemaVersion: 1,
        archiveStateCount: 1,
      },
    },
    revisions: Object.freeze(
      groupConversationIds.slice(0, 8).map((conversationId, index) => ({
        conversationId,
        title: `Indexed qualification conversation ${String(index + 1)} with long status text`,
        currentRevision: index + 1,
        syncChecks: 10 + index,
        increments: index,
        repairs: index % 2,
        rejectedCandidates: index % 3,
        completenessState: index % 3 === 0 ? "PARTIAL" : "COMPLETE",
        status: "ACCEPTED",
      })),
    ),
    semantics: {
      statuses: Object.freeze([]),
      current: 8,
      pending: 3,
      claimed: 1,
      blocked: 0,
      failed: 0,
      lagging: 2,
      missingOrStale: 1,
      lagIncrements: 4,
    },
    durableReports: Object.freeze([
      {
        runId: "run-t046",
        mode: "incremental-sync",
        scope: "General + Qualification Project",
        headline: "partial",
        cleanComplete: false,
        persisted: true,
        path: "_logs/run-t046/execution-report.json",
        summaryPath: "_logs/run-t046/summary.md",
        manifestPath: "_logs/run-t046/manifest.json",
        accounting: {
          newCount: 2,
          changedCount: 4,
          unchangedCount: 12,
          repairCount: 1,
          rejectedCount: 1,
          acceptedIncrementCount: 4,
        },
      },
    ]),
  };
  renderArchiveVisibility(manager, archiveProjection);

  const settings =
    mountSettingsPanel({
      manager,
      windowValue: window,
      isBusy: () => false,
    });
  await settings.ready;

  manager.refreshPlacement();
  window.__cbmQualificationReady = true;
}

void mount();
