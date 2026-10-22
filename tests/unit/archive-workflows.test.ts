import { describe, expect, it } from "vitest";

import {
  reconcileArchiveInventory,
} from "../../src/domain/archive-inventory.js";
import {
  conversationIdentity,
  projectIdentity,
} from "../../src/domain/identity.js";
import {
  ArchiveWorkflowError,
  CANONICAL_ARCHIVE_AUTHORITY,
  CANONICAL_ARCHIVE_OBJECT_RULES,
  CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
  executeArchiveWorkflow,
  resolveArchiveWorkflowSelection,
  runCurrentThread,
  runFullExport,
  runIncrementalSync,
  runRecovery,
  type CanonicalArchiveObjectEnginePort,
  type CanonicalArchiveObjectRequest,
  type CanonicalArchiveObjectResult,
} from "../../src/application/archive-workflows.js";

function inventory() {
  const project = projectIdentity("project-1");
  const alpha = conversationIdentity("conversation-a");
  const beta = conversationIdentity("conversation-b");

  return reconcileArchiveInventory([
    {
      kind: "project",
      identity: project,
      displayName: "Project One",
      metadata: {
        source: "synthetic",
      },
    },
    {
      kind: "conversation",
      identity: beta,
      displayTitle: "Beta",
      scope: "general",
    },
    {
      kind: "conversation",
      identity: alpha,
      displayTitle: "Alpha",
      scope: "projects",
      projectIdentity: project,
    },
    {
      kind: "conversation",
      identity: alpha,
      displayTitle: "Alpha",
      scope: "starred",
      projectIdentity: project,
    },
  ]);
}

function committedResult(
  request: CanonicalArchiveObjectRequest,
): CanonicalArchiveObjectResult {
  return Object.freeze({
    conversationId:
      request.selection.conversationId,
    terminalDisposition: "COMMITTED",
    comparisonDisposition: "PROCEED_INCREMENT",
    transactionState: "COMMITTED",
    outputState: "SATISFIED",
    indexState: "UPDATED",
    verificationState: "PASS",
    archiveAuthority:
      CANONICAL_ARCHIVE_AUTHORITY,
    commitId:
      "commit-" +
      String(request.selection.conversationId),
    evidenceIds: Object.freeze([
      "verify-" +
        String(request.selection.conversationId),
    ]),
  });
}

function recordingEngine(
  calls: CanonicalArchiveObjectRequest[],
): CanonicalArchiveObjectEnginePort {
  return {
    async processConversation(request) {
      calls.push(request);
      return committedResult(request);
    },
  };
}

describe("T021 canonical archive workflow orchestration", () => {
  it("runs deferred live retries after unrelated initial attempts", async () => {
    const calls: string[] = [];
    let firstConversationAttempt = true;
    const engine: CanonicalArchiveObjectEnginePort = {
      async processConversation(request) {
        const conversationId = String(
          request.selection.conversationId,
        );
        calls.push(conversationId);
        if (
          conversationId === "conversation-a" &&
          firstConversationAttempt
        ) {
          firstConversationAttempt = false;
          const error = new Error(
            "deferred live conversation",
          ) as Error & { code: string };
          error.code = "LIVE_CONVERSATION_DEFERRED";
          throw error;
        }
        return committedResult(request);
      },
    };

    const report = await executeArchiveWorkflow(
      {
        mode: "full-export",
        runId: "run-deferred-retry",
        inventory: inventory(),
        selectedConversationIds: [
          "conversation-a",
          "conversation-b",
        ],
      },
      engine,
    );

    expect(calls).toEqual([
      "conversation-a",
      "conversation-b",
      "conversation-a",
    ]);
    expect(report.summary).toMatchObject({
      selected: 2,
      engineFailures: 0,
      committed: 2,
    });
  });

  it("round 6: extends late rounds while the controller grants network-recovery rounds (archive 42 offline path)", async () => {
    const rounds: number[] = [];
    let attemptsA = 0;
    let grants = 0;
    const engine: CanonicalArchiveObjectEnginePort = {
      deferredRetryController: {
        maxRounds: 1,
        canRetry: () => true,
        grantNetworkRecoveryRound: () => { grants += 1; return grants <= 3; },
        beforeRound: async (round) => { rounds.push(round); },
      },
      async processConversation(request) {
        if (String(request.selection.conversationId) === "conversation-a") {
          attemptsA += 1;
          if (attemptsA <= 2) {
            const error = new Error("deferred live conversation") as Error & { code: string };
            error.code = "LIVE_CONVERSATION_DEFERRED";
            throw error;
          }
        }
        return committedResult(request);
      },
    };
    const report = await executeArchiveWorkflow(
      { mode: "full-export", runId: "run-network-recovery", inventory: inventory(),
        selectedConversationIds: ["conversation-a", "conversation-b"] },
      engine,
    );
    expect(rounds).toEqual([1, 2]);
    expect(attemptsA).toBe(3);
    expect(report.summary).toMatchObject({ engineFailures: 0, committed: 2 });
  });

  it("runs eligible deferred work in configured rounds and does not retry when the budget is zero", async () => {
    const calls: string[] = [];
    const rounds: number[] = [];
    const firstAttempts = new Set<string>();
    const engine: CanonicalArchiveObjectEnginePort = {
      deferredRetryController: {
        maxRounds: 2,
        canRetry: () => true,
        beforeRound: async (round) => {
          rounds.push(round);
        },
      },
      async processConversation(request) {
        const conversationId = String(
          request.selection.conversationId,
        );
        calls.push(conversationId);
        if (!firstAttempts.has(conversationId)) {
          firstAttempts.add(conversationId);
          const error = new Error(
            "deferred live conversation",
          ) as Error & { code: string };
          error.code = "LIVE_CONVERSATION_DEFERRED";
          throw error;
        }
        return committedResult(request);
      },
    };

    const report = await executeArchiveWorkflow(
      {
        mode: "full-export",
        runId: "run-round-retry",
        inventory: inventory(),
        selectedConversationIds: [
          "conversation-a",
          "conversation-b",
        ],
      },
      engine,
    );

    expect(calls).toEqual([
      "conversation-a",
      "conversation-b",
      "conversation-a",
      "conversation-b",
    ]);
    expect(rounds).toEqual([1]);
    expect(report.summary.engineFailures).toBe(0);

    const zeroRoundCalls: string[] = [];
    const zeroRoundEngine: CanonicalArchiveObjectEnginePort = {
      deferredRetryController: {
        maxRounds: 0,
        canRetry: () => true,
        beforeRound: async () => {
          throw new Error("zero-round controller was entered");
        },
      },
      async processConversation(request) {
        zeroRoundCalls.push(
          String(request.selection.conversationId),
        );
        const error = new Error(
          "deferred live conversation",
        ) as Error & { code: string };
        error.code = "LIVE_CONVERSATION_DEFERRED";
        throw error;
      },
    };

    const zeroRoundReport = await executeArchiveWorkflow(
      {
        mode: "full-export",
        runId: "run-zero-round-retry",
        inventory: inventory(),
        selectedConversationIds: [
          "conversation-a",
        ],
      },
      zeroRoundEngine,
    );

    expect(zeroRoundCalls).toEqual([
      "conversation-a",
    ]);
    expect(zeroRoundReport.summary.engineFailures).toBe(1);
  });

  it("does not late-retry a terminal non-retryable live fetch failure", async () => {
    const calls: string[] = [];
    const engine: CanonicalArchiveObjectEnginePort = {
      async processConversation(request) {
        calls.push(
          String(request.selection.conversationId),
        );
        const error = new Error(
          "non-retryable live fetch failure",
        ) as Error & { code: string };
        error.code = "LIVE_CONVERSATION_FETCH_FAILED";
        throw error;
      },
    };

    const report = await executeArchiveWorkflow(
      {
        mode: "full-export",
        runId: "run-terminal-live-failure",
        inventory: inventory(),
        selectedConversationIds: [
          "conversation-a",
        ],
      },
      engine,
    );

    expect(calls).toEqual([
      "conversation-a",
    ]);
    expect(report.summary.engineFailures).toBe(1);
  });

  it("routes Full Export, Incremental Sync, Current Thread, and Recovery through the same canonical object contract", async () => {
    const calls: CanonicalArchiveObjectRequest[] = [];
    const engine = recordingEngine(calls);
    const sourceInventory = inventory();

    const full = await runFullExport(
      {
        runId: "run-full",
        inventory: sourceInventory,
        selectedConversationIds: [
          "conversation-a",
        ],
      },
      engine,
    );
    const sync = await runIncrementalSync(
      {
        runId: "run-sync",
        inventory: sourceInventory,
        selectedConversationIds: [
          "conversation-a",
        ],
      },
      engine,
    );
    const current = await runCurrentThread(
      {
        runId: "run-current",
        inventory: sourceInventory,
        conversationId: "conversation-a",
      },
      engine,
    );
    const recovery = await runRecovery(
      {
        runId: "run-recovery",
        conversations: [
          {
            conversationId: "conversation-a",
            displayTitle: "Alpha",
            scope: "project",
            projectId: "project-1",
            archiveRelpath:
              "Projects/Project One/Conversations/Alpha",
          },
        ],
      },
      engine,
    );

    expect(calls).toHaveLength(4);
    expect(calls.map((call) => call.mode)).toEqual([
      "full-export",
      "incremental-sync",
      "current-thread",
      "recovery",
    ]);

    for (const call of calls) {
      expect(call.selection.conversationId).toBe(
        "conversation-a",
      );
      expect(call.pipeline).toBe(
        CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
      );
      expect(call.rules).toBe(
        CANONICAL_ARCHIVE_OBJECT_RULES,
      );
      expect(call.rules).toEqual({
        archiveAuthority:
          "canonical-filesystem-and-index",
        inventoryOwner: "T014",
        comparisonOwner: "T018",
        transactionOwner: "T006",
        workflowOwner: "T021",
        requiredArtifactRoles: [
          "raw",
          "normalized",
          "standard-markdown",
          "standard-docx",
          "full-fidelity-markdown",
          "full-fidelity-docx",
        ],
        independentVerificationRequired: true,
        modeSpecificArchiveAuthorityAllowed: false,
      });
    }

    for (const report of [
      full,
      sync,
      current,
      recovery,
    ]) {
      expect(report).toMatchObject({
        archiveAuthority:
          "canonical-filesystem-and-index",
        summary: {
          selected: 1,
          engineResults: 1,
          engineFailures: 0,
          committed: 1,
          unchanged: 0,
          rejected: 0,
          unavailable: 0,
          failed: 0,
        },
        finalCompletionAuthority: "T030",
        finalCompletionClassified: false,
      });
      expect(
        report.objectExecutions[0],
      ).toMatchObject({
        kind: "engine-result",
        result: {
          terminalDisposition: "COMMITTED",
          comparisonDisposition:
            "PROCEED_INCREMENT",
          transactionState: "COMMITTED",
          outputState: "SATISFIED",
          indexState: "UPDATED",
          verificationState: "PASS",
          archiveAuthority:
            "canonical-filesystem-and-index",
        },
      });
    }
  });

  it("emits deterministic per-object progress without changing canonical execution ordering", async () => {
    const events: Array<{
      phase: string;
      ordinal: number;
      total: number;
      completed: number;
      conversationId: string;
      executionKind: string | null;
    }> = [];

    const report = await runFullExport(
      {
        runId: "run-progress",
        inventory: inventory(),
      },
      recordingEngine([]),
      (event) => {
        events.push({
          phase: event.phase,
          ordinal: event.ordinal,
          total: event.total,
          completed: event.completed,
          conversationId: String(
            event.selection.conversationId,
          ),
          executionKind:
            event.execution?.kind ?? null,
        });
      },
    );

    expect(report.summary.selected).toBe(2);
    expect(events).toEqual([
      {
        phase: "object-start",
        ordinal: 0,
        total: 2,
        completed: 0,
        conversationId: "conversation-a",
        executionKind: null,
      },
      {
        phase: "object-settled",
        ordinal: 0,
        total: 2,
        completed: 1,
        conversationId: "conversation-a",
        executionKind: "engine-result",
      },
      {
        phase: "object-start",
        ordinal: 1,
        total: 2,
        completed: 1,
        conversationId: "conversation-b",
        executionKind: null,
      },
      {
        phase: "object-settled",
        ordinal: 1,
        total: 2,
        completed: 2,
        conversationId: "conversation-b",
        executionKind: "engine-result",
      },
    ]);
  });

  it("uses deterministic canonical selection for Full Export and Incremental Sync instead of scope membership as identity", () => {
    const sourceInventory = inventory();

    const full = resolveArchiveWorkflowSelection({
      mode: "full-export",
      runId: "run-full",
      inventory: sourceInventory,
      selectedConversationIds: [
        "conversation-b",
        "conversation-a",
        "conversation-a",
      ],
    });

    const sync = resolveArchiveWorkflowSelection({
      mode: "incremental-sync",
      runId: "run-sync",
      inventory: sourceInventory,
      selectedConversationIds: [
        "conversation-a",
        "conversation-b",
      ],
    });

    expect(
      full.map((entry) =>
        String(entry.conversationId),
      ),
    ).toEqual([
      "conversation-a",
      "conversation-b",
    ]);
    expect(
      sync.map((entry) =>
        String(entry.conversationId),
      ),
    ).toEqual([
      "conversation-a",
      "conversation-b",
    ]);

    expect(full[0]).toMatchObject({
      displayTitles: ["Alpha"],
      scopes: ["projects", "starred"],
      projectIds: ["project-1"],
      selectionOrigin: "inventory",
      archiveRelpath: null,
    });
  });

  it("treats Current Thread as a one-object selection over the same engine and never as reduced-quality output", async () => {
    const calls: CanonicalArchiveObjectRequest[] = [];
    const report = await runCurrentThread(
      {
        runId: "run-current",
        inventory: inventory(),
        conversationId: "conversation-a",
      },
      recordingEngine(calls),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      ordinal: 0,
      selection: {
        conversationId: "conversation-a",
        selectionOrigin: "current-thread",
      },
      rules: {
        requiredArtifactRoles: [
          "raw",
          "normalized",
          "standard-markdown",
          "standard-docx",
          "full-fidelity-markdown",
          "full-fidelity-docx",
        ],
        independentVerificationRequired: true,
      },
    });
    expect(report.summary.committed).toBe(1);
  });

  it("treats Recovery as filesystem-first selection while preserving the same archive authority and object pipeline", async () => {
    const calls: CanonicalArchiveObjectRequest[] = [];

    const report = await runRecovery(
      {
        runId: "run-recovery",
        conversations: [
          {
            conversationId:
              "conversation-recovered",
            displayTitle:
              "Recovered Conversation",
            scope: "general",
            projectId: null,
            archiveRelpath:
              "General/Recovered Conversation",
          },
        ],
      },
      recordingEngine(calls),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      mode: "recovery",
      selection: {
        conversationId:
          "conversation-recovered",
        displayTitles: [
          "Recovered Conversation",
        ],
        scopes: ["general"],
        projectIds: [],
        selectionOrigin:
          "filesystem-recovery",
        archiveRelpath:
          "General/Recovered Conversation",
      },
    });
    expect(calls[0]?.pipeline).toBe(
      CANONICAL_ARCHIVE_WORKFLOW_PIPELINE,
    );
    expect(report.archiveAuthority).toBe(
      CANONICAL_ARCHIVE_AUTHORITY,
    );
  });

  it("fails closed on missing inventory selection, empty selection, or conflicting recovery identity", async () => {
    const engine = recordingEngine([]);

    await expect(
      runFullExport(
        {
          runId: "run-missing",
          inventory: inventory(),
          selectedConversationIds: [
            "not-in-inventory",
          ],
        },
        engine,
      ),
    ).rejects.toMatchObject({
      code: "SELECTION_NOT_FOUND",
    });

    await expect(
      runIncrementalSync(
        {
          runId: "run-empty",
          inventory: inventory(),
          selectedConversationIds: [],
        },
        engine,
      ),
    ).rejects.toMatchObject({
      code: "EMPTY_SELECTION",
    });

    await expect(
      runRecovery(
        {
          runId: "run-conflict",
          conversations: [
            {
              conversationId: "conversation-a",
              displayTitle: "Alpha",
              scope: "general",
              projectId: null,
              archiveRelpath: "General/Alpha",
            },
            {
              conversationId: "conversation-a",
              displayTitle: "Alpha",
              scope: "project",
              projectId: "project-1",
              archiveRelpath:
                "Projects/Project One/Conversations/Alpha",
            },
          ],
        },
        engine,
      ),
    ).rejects.toMatchObject({
      code: "DUPLICATE_RECOVERY_IDENTITY",
    });
  });

  it("continues independent object execution after one engine failure without fabricating final completion", async () => {
    const seen: string[] = [];
    const engine: CanonicalArchiveObjectEnginePort = {
      async processConversation(request) {
        const id = String(
          request.selection.conversationId,
        );
        seen.push(id);
        if (id === "conversation-a") {
          throw new Error(
            "synthetic object failure",
          );
        }
        return committedResult(request);
      },
    };

    const report = await runFullExport(
      {
        runId: "run-partial",
        inventory: inventory(),
      },
      engine,
    );

    expect(seen).toEqual([
      "conversation-a",
      "conversation-b",
    ]);
    expect(report.summary).toEqual({
      selected: 2,
      skipped: 0,
      engineResults: 1,
      engineFailures: 1,
      committed: 1,
      unchanged: 0,
      rejected: 0,
      unavailable: 0,
      failed: 1,
    });
    expect(report.objectExecutions[0]).toMatchObject({
      kind: "engine-failure",
      errorName: "Error",
      errorMessage:
        "synthetic object failure",
    });
    expect(report.objectExecutions[1]).toMatchObject({
      kind: "engine-result",
      result: {
        terminalDisposition: "COMMITTED",
      },
    });
    expect(
      report.finalCompletionClassified,
    ).toBe(false);
    expect(report.finalCompletionAuthority).toBe(
      "T030",
    );
  });

  it("rejects an engine result that tries to fork archive authority or claim COMMITTED without T006/output/index/verification closure", async () => {
    const badAuthority: CanonicalArchiveObjectEnginePort = {
      async processConversation(request) {
        return {
          ...committedResult(request),
          archiveAuthority:
            "foreign-mode-authority" as typeof CANONICAL_ARCHIVE_AUTHORITY,
        };
      },
    };

    const authorityReport = await runCurrentThread(
      {
        runId: "run-bad-authority",
        inventory: inventory(),
        conversationId: "conversation-a",
      },
      badAuthority,
    );

    expect(
      authorityReport.objectExecutions[0],
    ).toMatchObject({
      kind: "engine-failure",
      errorName: "ArchiveWorkflowError",
      errorMessage:
        "canonical object engine attempted to return a mode-specific or foreign archive authority",
    });

    const invalidCommitted:
      CanonicalArchiveObjectEnginePort = {
        async processConversation(request) {
          return {
            ...committedResult(request),
            verificationState: "WARN",
          };
        },
      };

    const closureReport =
      await executeArchiveWorkflow(
        {
          mode: "current-thread",
          runId: "run-bad-commit",
          inventory: inventory(),
          conversationId: "conversation-a",
        },
        invalidCommitted,
      );

    expect(
      closureReport.objectExecutions[0],
    ).toMatchObject({
      kind: "engine-failure",
      errorName: "ArchiveWorkflowError",
      errorMessage:
        "COMMITTED requires committed transaction, satisfied outputs, updated index, and passing verification",
    });
  });

  it("keeps exact duplicate filesystem recovery observations deduplicated and validates archive-relative recovery paths", () => {
    const selection = resolveArchiveWorkflowSelection({
      mode: "recovery",
      runId: "run-dedup",
      conversations: [
        {
          conversationId: "conversation-a",
          displayTitle: "Alpha",
          scope: "general",
          projectId: null,
          archiveRelpath: "General/Alpha",
        },
        {
          conversationId: "conversation-a",
          displayTitle: "Alpha",
          scope: "general",
          projectId: null,
          archiveRelpath: "General/Alpha",
        },
      ],
    });

    expect(selection).toHaveLength(1);

    expect(() =>
      resolveArchiveWorkflowSelection({
        mode: "recovery",
        runId: "run-unsafe-path",
        conversations: [
          {
            conversationId: "conversation-a",
            displayTitle: "Alpha",
            scope: "general",
            projectId: null,
            archiveRelpath:
              "../outside-archive",
          },
        ],
      }),
    ).toThrowError();
  });

  it("exports a specific workflow error type for orchestration validation", () => {
    expect(
      () =>
        resolveArchiveWorkflowSelection({
          mode: "current-thread",
          runId: "run-current-missing",
          inventory: inventory(),
          conversationId:
            "conversation-missing",
        }),
    ).toThrowError(ArchiveWorkflowError);
  });
});
