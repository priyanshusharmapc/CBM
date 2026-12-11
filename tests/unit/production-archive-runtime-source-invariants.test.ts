import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  ensureProductionRequiredRootDirectories,
  PORTABLE_PRODUCTION_PATH_BUDGET,
  qualifySelectedRootPathBudget,
} from "../../src/application/production-archive-runtime.js";
import {
  FileSystemAccessArchiveAdapter,
} from "../../src/filesystem/file-system-access.js";
import {
  ARCHIVE_CONTRACT,
} from "../../src/interop/archive-system/index.js";
import {
  MemoryFileSystemAccess,
} from "../helpers/memory-file-system-access.js";

describe("production archive runtime source invariants", () => {
  it("qualifies the configured portable path budget against the actual selected root and removes the probe", async () => {
    const memory =
      new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );

    const result =
      await qualifySelectedRootPathBudget(
        memory.root,
        filesystem,
        PORTABLE_PRODUCTION_PATH_BUDGET,
        "kbug-092",
      );

    expect(result.qualified).toBe(true);
    expect(
      result.probeRelativePathLength,
    ).toBe(
      PORTABLE_PRODUCTION_PATH_BUDGET
        .maxAbsolutePathLength,
    );
    expect(
      await filesystem.listDirectory(""),
    ).toEqual([]);
  });

  it("materializes every directory-form canonical requiredRootPath", async () => {
    const memory =
      new MemoryFileSystemAccess();
    const filesystem =
      new FileSystemAccessArchiveAdapter(
        memory.root,
      );

    await ensureProductionRequiredRootDirectories(
      filesystem,
    );

    for (
      const requiredPath of
        ARCHIVE_CONTRACT.requiredRootPaths
    ) {
      if (!requiredPath.endsWith("/")) {
        continue;
      }
      await expect(
        filesystem.directoryExists(
          requiredPath.slice(0, -1),
        ),
      ).resolves.toBe(true);
    }
  });

  it("uses prepared-source discovery evidence instead of hardcoded complete booleans", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-canonical-engine.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const helperStart = source.indexOf(
      "function candidateDiscovery(",
    );
    const helperEnd = source.indexOf(
      "function sourceCompletenessInput(",
      helperStart,
    );
    expect(helperStart).toBeGreaterThanOrEqual(0);
    expect(helperEnd).toBeGreaterThan(helperStart);
    const helper = source.slice(
      helperStart,
      helperEnd,
    );
    expect(helper).toContain(
      "source.discovery.inventoryComplete",
    );
    expect(helper).toContain(
      "source.discovery.paginationComplete",
    );
    expect(helper).toContain(
      ".detailCompleteConversationIds",
    );

    const start = source.indexOf(
      "compareCanonicalCandidates({",
    );
    const end = source.indexOf(
      "const storedRawUnchanged =",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).not.toContain(
      "inventoryComplete: true",
    );
    expect(body).not.toContain(
      "paginationComplete: true",
    );
    expect(body).not.toContain(
      "detailTerminationProven:\n              true",
    );
    expect(body).toContain(
      "...candidateDiscovery(",
    );
  });

  it("reconciles generic canonical Index residue only through explicit Recovery under writer coordination", () => {
    const runtimeSource = readFileSync(
      new URL(
        "../../src/application/production-archive-runtime.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const openStart = runtimeSource.indexOf(
      "export async function openProductionArchiveRuntime(",
    );
    const runtimeObjectStart = runtimeSource.indexOf(
      "const runtime:",
      openStart,
    );
    expect(openStart).toBeGreaterThanOrEqual(0);
    expect(runtimeObjectStart).toBeGreaterThan(openStart);
    const openBody = runtimeSource.slice(
      openStart,
      runtimeObjectStart,
    );
    expect(openBody).not.toContain(
      "await reconcileCanonicalArchiveIndexReplacement(",
    );
    expect(openBody).toContain(
      "await selectCanonicalArchiveIndexOpenCandidate(",
    );

    const recoveryStart = runtimeSource.indexOf(
      "async reconcileCanonicalIndexReplacement(",
    );
    const recoveryEnd = runtimeSource.indexOf(
      "async replaceCanonicalIndex(",
      recoveryStart,
    );
    expect(recoveryStart).toBeGreaterThanOrEqual(0);
    expect(recoveryEnd).toBeGreaterThan(recoveryStart);
    const recoveryBody = runtimeSource.slice(
      recoveryStart,
      recoveryEnd,
    );
    expect(recoveryBody).toContain(
      ".runExclusive(",
    );
    expect(recoveryBody).toContain(
      "await context.assertHeld();",
    );
    expect(recoveryBody).toContain(
      "await reconcileCanonicalArchiveIndexReplacement(",
    );
    expect(recoveryBody).toContain(
      "currentCanonicalIndexSha256OrNull(",
    );
    expect(recoveryBody).not.toContain(
      "await runtime.currentIndexSha256()",
    );

    const entrypointSource = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const explicitRecoveryStart =
      entrypointSource.indexOf(
        'mode === "recovery" &&',
      );
    const runStart = entrypointSource.indexOf(
      "?? claimActiveOperation();",
      explicitRecoveryStart,
    );
    expect(explicitRecoveryStart).toBeGreaterThanOrEqual(0);
    expect(runStart).toBeGreaterThan(explicitRecoveryStart);
    expect(
      entrypointSource.slice(
        explicitRecoveryStart,
        runStart,
      ),
    ).toContain(
      ".reconcileCanonicalIndexReplacement(",
    );
  });

  it("keeps ordinary workflows disabled while local Recovery is actionable", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const start = source.indexOf(
      "const ordinaryWorkflowEnabled =",
    );
    const end = source.indexOf(
      "for (const button of workflowButtons(",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(
      source.slice(start, end),
    ).toContain(
      "!recoveryActionable",
    );
  });

  it("uses an explicit replacement path when the operator attaches a new archive destination", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const attachHandlerStart =
      source.lastIndexOf(
        '"attach-archive"',
      );
    const attachHandlerEnd =
      source.indexOf(
        "for (const button of actionButtons(",
        attachHandlerStart + 1,
      );
    expect(attachHandlerStart).toBeGreaterThanOrEqual(0);
    const attachHandler = source.slice(
      attachHandlerStart,
      attachHandlerEnd < 0
        ? attachHandlerStart + 900
        : attachHandlerEnd,
    );
    expect(attachHandler).toContain(
      "attachArchiveDestination(true)",
    );
    expect(attachHandler).not.toContain(
      "ensureRuntime().catch",
    );
  });

  it("serializes archive destination attachment through one in-flight promise", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(source).toContain(
      "let archiveAttachmentPromise:",
    );
    const start = source.indexOf(
      "async function attachArchiveDestination(",
    );
    const end = source.indexOf(
      "async function ensureRuntime()",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain(
      "archiveAttachmentPromise !== null",
    );
    expect(body).toContain(
      "archiveAttachmentPromise =",
    );
    expect(body).toContain(
      "archiveAttachmentPromise = null",
    );
  });

  it("awaits activity sink detachment before closing a destroyed archive runtime", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(source).toContain(
      "destroy(): Promise<void>",
    );
    const start = source.lastIndexOf(
      "async destroy(): Promise<void>",
    );
    const end = source.indexOf(
      "CONTROLLERS.set(",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    const detachAt = body.indexOf(
      "await detachOperationalActivityArchiveSink(",
    );
    const closeAt = body.indexOf(
      ".close();",
    );
    expect(detachAt).toBeGreaterThanOrEqual(0);
    expect(closeAt).toBeGreaterThan(detachAt);
  });

  it("pins prepared fallback state for an active run and waits for active work before controller teardown", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(source).toContain(
      "const runPreparedSource =\n      preparedSource;",
    );
    expect(source).toContain(
      "runPreparedSource?.retain()",
    );
    expect(source).toContain(
      "fallbackSource:\n      PreparedImportSource | null",
    );
    expect(source).toContain(
      "const runInventory =\n        resolvedSource.inventory;",
    );
    expect(source).toContain(
      "problemInputForExecution(\n              execution,\n              id,\n              now(),\n              runInventory,",
    );

    const destroyStart =
      source.lastIndexOf(
        "async destroy(): Promise<void>",
      );
    const destroyEnd =
      source.indexOf(
        "CONTROLLERS.set(",
        destroyStart,
      );
    const destroyBody =
      source.slice(
        destroyStart,
        destroyEnd,
      );
    const settleAt =
      destroyBody.indexOf(
        "await waitForActiveOperationSettlement();",
      );
    const closeAt =
      destroyBody.indexOf(
        "runtime?.close();",
      );
    expect(settleAt).toBeGreaterThanOrEqual(0);
    expect(closeAt).toBeGreaterThan(settleAt);
  });

  it("revalidates writer lease immediately before canonical index publication", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-archive-runtime.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const start = source.indexOf(
      "async persistIndexMutation<T>(",
    );
    const end = source.indexOf(
      "async reloadWorkerFromCanonicalIndex()",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);

    const body = source.slice(start, end);
    const mutateAt = body.indexOf("await mutate()");
    const exportAt = body.indexOf(".exportDatabase()");
    const replaceAt = body.indexOf(
      "await replaceCanonicalIndex(",
    );
    expect(mutateAt).toBeGreaterThanOrEqual(0);
    expect(exportAt).toBeGreaterThan(mutateAt);
    expect(replaceAt).toBeGreaterThan(exportAt);

    const beforePublication = body.slice(
      exportAt,
      replaceAt,
    );
    expect(beforePublication).toContain(
      "await context.assertHeld();",
    );
  });

  it("quarantines the runtime when mutation recovery cannot reload the canonical worker", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-archive-runtime.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const runtimeStart = source.indexOf(
      "let closed = false;",
    );
    expect(runtimeStart).toBeGreaterThanOrEqual(0);
    expect(source).toContain(
      '"RUNTIME_QUARANTINED"',
    );
    expect(source).toContain(
      "let mutationQuarantine:",
    );
    expect(source).toContain(
      "function assertMutationAvailable(",
    );

    for (const marker of [
      "async reconcileCanonicalIndexReplacement(",
      "async replaceCanonicalIndex(",
      "async persistIndexMutation<T>(",
      "async reloadWorkerFromCanonicalIndex()",
      "createCoordinator(\n        runOrCommitId: string,",
    ]) {
      const start = source.indexOf(
        marker,
        runtimeStart,
      );
      expect(start).toBeGreaterThanOrEqual(0);
      const body = source.slice(
        start,
        start + 700,
      );
      expect(body).toContain(
        "assertMutationAvailable();",
      );
    }

    const quarantineStart = source.indexOf(
      "function quarantineRuntime(",
      runtimeStart,
    );
    const runtimeObjectStart = source.indexOf(
      "const runtime:",
      quarantineStart,
    );
    const quarantineBody = source.slice(
      quarantineStart,
      runtimeObjectStart,
    );
    expect(quarantineBody).toContain(
      "mutationQuarantine =",
    );
    expect(quarantineBody).toContain(
      '"archive.runtime-quarantined"',
    );
    expect(quarantineBody).toContain(
      "worker.dispose();",
    );

    const persistStart = source.indexOf(
      "async persistIndexMutation<T>(",
      runtimeStart,
    );
    const reloadStart = source.indexOf(
      "async reloadWorkerFromCanonicalIndex()",
      persistStart,
    );
    const persistBody = source.slice(
      persistStart,
      reloadStart,
    );
    expect(persistBody).toContain(
      ".reloadWorkerFromCanonicalIndex();",
    );
    expect(persistBody).toContain(
      "Preserve the primary mutation failure here.",
    );
    expect(persistBody).toContain(
      "throw error;",
    );

    const reloadBody = source.slice(
      reloadStart,
      source.indexOf(
        "createCoordinator(",
        reloadStart,
      ),
    );
    expect(reloadBody).toContain(
      "quarantineRuntime(error);",
    );
  });

  it("uses filesystem-equivalent keys for in-flight attachment path reservations", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-canonical-engine.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const start = source.indexOf(
      "async function allocateAttachmentPath(",
    );
    const end = source.indexOf(
      "async function productionSha256(",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);

    expect(source).toContain(
      "archivePathEquivalenceKey,",
    );
    expect(body).toContain(
      "archivePathEquivalenceKey(",
    );
    expect(body).not.toContain(
      "reservedPaths.has(\n        planned.relativePath",
    );
    expect(body).not.toContain(
      "reservedPaths.add(\n        planned.relativePath",
    );
  });

  it("fits attachment (2) suffixes into the path budget instead of Version N", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-canonical-engine.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const start = source.indexOf(
      "async function allocateAttachmentPath(",
    );
    const end = source.indexOf(
      "async function productionSha256(",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);

    expect(source).toContain(
      "attachmentStoredNameForCopy,",
    );
    expect(body).toContain(
      "attachmentStoredNameForCopy(",
    );
    expect(body).not.toContain(
      "versionedCollisionPath(",
    );
    expect(body).toContain(
      "planConversationAttachmentPath({",
    );
  });

  it("reconstructs accepted comparison state from persisted Normalized evidence instead of current T016 parsing", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-canonical-engine.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const start = source.indexOf(
      "async function acceptedCandidate(",
    );
    const end = source.indexOf(
      "function acceptedSource(",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);

    const body = source.slice(start, end);
    expect(body).toContain(
      ".productionConversationAttachments(",
    );
    expect(body).toContain(
      "reconstructAcceptedCandidateFromPersistedEvidence({",
    );
    expect(body).not.toContain(
      "ingestOfficialOpenAiExport(",
    );
    expect(body).not.toContain(
      "createOfficialExportFileMapSource(",
    );
  });

  it("passes canonical conversation identity into attachment byte reads", () => {
    const source = readFileSync(
      new URL(
        "../../src/application/production-canonical-engine.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const start = source.indexOf(
      "async function prepareCandidateAttachments(",
    );
    const end = source.indexOf(
      "function singleCandidateSource(",
      start,
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);

    expect(body).toContain(
      "input.source.readEntryBytes(",
    );
    expect(body).toContain(
      "conversationId:",
    );
    expect(body).toContain(
      "input.candidate",
    );
    expect(body).toContain(
      ".identity.id",
    );
  });

  it("persists a fresh durable run before provider acquisition and refines that same scope after resolution", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const executeStart = source.indexOf(
      "async function executeMode(",
    );
    const executeEnd = source.indexOf(
      'actionButtons(\n    manager,\n    "resume-run"',
      executeStart,
    );
    expect(executeStart).toBeGreaterThanOrEqual(0);
    expect(executeEnd).toBeGreaterThan(executeStart);
    const body = source.slice(
      executeStart,
      executeEnd,
    );
    const startRun = body.indexOf(
      ".startProductionRun(",
    );
    const resolveSource = body.indexOf(
      "await resolveLiveFirstSource(",
    );
    const updateScope = body.indexOf(
      ".updateProductionRunScope(",
    );
    const sourceProblems = body.indexOf(
      '"-source-problems-"',
    );

    expect(startRun).toBeGreaterThanOrEqual(0);
    expect(resolveSource).toBeGreaterThanOrEqual(0);
    expect(updateScope).toBeGreaterThanOrEqual(0);
    expect(sourceProblems).toBeGreaterThanOrEqual(0);
    expect(startRun).toBeLessThan(resolveSource);
    expect(resolveSource).toBeLessThan(updateScope);
    expect(startRun).toBeLessThan(sourceProblems);
    expect(body).toContain(
      '"pending-provider-inventory"',
    );
    expect(body).toContain(
      "resumePendingProviderScope",
    );
    expect(body).toContain(
      "scopeResolutionFromScope(",
    );
  });

  it("durably opens each non-preserved T021 attempt before engine execution and settles non-success outcomes", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(source).toContain(
      ".startProductionRunItemAttempt(",
    );
    expect(source).toContain(
      ".settleProductionRunItemAttempt(",
    );
    expect(source.indexOf(".startProductionRunItemAttempt(")).toBeLessThan(
      source.indexOf(
        "activeEngine\n                  .processConversation(",
      ),
    );
  });

  it("publishes terminal truth after T030 and never lets later projection errors overwrite it", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );

    const t021 = source.indexOf(
      "const workflowEndedAt =",
    );
    const forensicFinalize =
      source.indexOf(
        "await forensicLogger.finalize({",
        t021,
      );
    const t030 = source.indexOf(
      "await finalizeProductionCompletion({",
      forensicFinalize,
    );
    const amendSuccess = source.indexOf(
      "amendFinalizedForensicRunSummary(",
      t030,
    );
    const terminalTime =
      source.indexOf(
        "const terminalPublishedAt =",
        amendSuccess,
      );
    const finish = source.indexOf(
      ".finishProductionRun({",
      terminalTime,
    );
    const durableStatus = source.indexOf(
      "durableTerminalStatus =",
      finish,
    );
    const catchStart = source.indexOf(
      "} catch (error) {",
      amendSuccess,
    );
    const terminalGuard = source.indexOf(
      "durableTerminalStatus !== null",
      catchStart,
    );
    const failureSummaryStatus =
      source.indexOf(
        "const forensicFailureStatus =",
        terminalGuard,
      );
    const failureSummaryAmend =
      source.indexOf(
        "amendFinalizedForensicRunSummary(",
        failureSummaryStatus,
      );
    const genericFailedProjection =
      source.indexOf(
        'phase: "failed"',
        catchStart,
      );

    expect(t021).toBeGreaterThanOrEqual(0);
    expect(forensicFinalize).toBeGreaterThan(
      t021,
    );
    expect(t030).toBeGreaterThan(
      forensicFinalize,
    );
    expect(
      source.slice(
        forensicFinalize,
        t030,
      ),
    ).toContain(
      'runStatus:\n            "T030_PENDING"',
    );
    expect(amendSuccess).toBeGreaterThan(
      t030,
    );
    expect(terminalTime).toBeGreaterThan(
      amendSuccess,
    );
    expect(finish).toBeGreaterThan(
      terminalTime,
    );
    expect(
      source.slice(
        finish,
        finish + 700,
      ),
    ).toContain(
      "endedAt:\n                terminalPublishedAt",
    );
    expect(durableStatus).toBeGreaterThan(
      finish,
    );
    expect(catchStart).toBeGreaterThan(
      durableStatus,
    );
    expect(terminalGuard).toBeGreaterThan(
      catchStart,
    );
    expect(
      failureSummaryStatus,
    ).toBeGreaterThan(
      terminalGuard,
    );
    expect(
      failureSummaryAmend,
    ).toBeGreaterThan(
      failureSummaryStatus,
    );
    expect(
      genericFailedProjection,
    ).toBeGreaterThan(
      terminalGuard,
    );
  });

  it("uses a narrowed Resume compatibility fingerprint and durably preserves the original runtime settings evidence", () => {
    const entrypointSource =
      readFileSync(
        new URL(
          "../../src/bootstrap/production-entrypoint.ts",
          import.meta.url,
        ),
        "utf8",
      );
    const settingsRuntimeSource =
      readFileSync(
        new URL(
          "../../src/settings/settings-runtime.ts",
          import.meta.url,
        ),
        "utf8",
      );

    const helperStart =
      settingsRuntimeSource.indexOf(
        "export function resumeCompatibilitySettings(",
      );
    const helperEnd =
      settingsRuntimeSource.indexOf(
        "\n}\n",
        helperStart,
      );
    expect(helperStart).toBeGreaterThanOrEqual(0);
    expect(helperEnd).toBeGreaterThan(helperStart);
    const helperBody =
      settingsRuntimeSource.slice(
        helperStart,
        helperEnd + 3,
      );
    expect(helperBody).toContain(
      "scanScopes",
    );
    expect(helperBody).toContain(
      ".sort()",
    );
    expect(helperBody).toContain(
      "attachmentsInheritParent",
    );
    expect(helperBody).toContain(
      "projectSourcesSelectedOnly",
    );
    expect(helperBody).toContain(
      "verifyAfterRun",
    );
    expect(helperBody).not.toContain(
      "requestSpacingMs",
    );
    expect(helperBody).not.toContain(
      "workerConcurrency",
    );
    expect(helperBody).not.toContain(
      "runtime.logging",
    );
    expect(helperBody).not.toContain(
      "runtime.ui",
    );

    expect(entrypointSource).toContain(
      "activeResumeCompatibilitySettings",
    );
    expect(entrypointSource).toContain(
      "production-entrypoint-resume-settings-v1:",
    );
    expect(entrypointSource).toContain(
      "legacyRuntimeSettingsFingerprint(",
    );
    expect(entrypointSource).not.toContain(
      '"production-entrypoint-settings-v2:" +\n          JSON.stringify(\n            activeSettings,',
    );
    expect(entrypointSource).toContain(
      "runtimeSettingsSnapshot:\n                      activeSettings",
    );
    expect(entrypointSource).toContain(
      "resumeCompatibilitySettings:\n                      activeResumeCompatibilitySettings",
    );
    expect(entrypointSource).toContain(
      'durableRuntimeSettingsSnapshot !==\n              undefined',
    );
    expect(entrypointSource).toContain(
      "...resumeSettingsEvidence",
    );
  });

  it("does not pre-filter inherited live attachments before conversation detail discovery", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const progressiveStart = source.indexOf(
      "createProgressiveProductionLiveSource({",
    );
    expect(progressiveStart).toBeGreaterThanOrEqual(0);
    const progressiveBlock = source.slice(
      progressiveStart,
      source.indexOf("});", progressiveStart) + 3,
    );
    expect(progressiveBlock).toContain(
      "activeSettings.processing\n            .attachmentsInheritParent",
    );
    expect(progressiveBlock).toContain(
      "? {}\n            : {\n                selectedAttachmentIds:\n                  requestedAttachmentIds",
    );
    expect(progressiveBlock).not.toContain(
      "effectiveSelection\n              .attachmentIds",
    );
  });

  it("never claims a durable terminal run when setup failed before lineage creation", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const executeStart = source.indexOf(
      "async function executeMode(",
    );
    const durableFlag = source.indexOf(
      "let durableRunLineageExists =",
      executeStart,
    );
    const startRun = source.indexOf(
      ".startProductionRun({",
      durableFlag,
    );
    const lineageCreated = source.indexOf(
      "durableRunLineageExists = true;",
      startRun,
    );
    const outerCatch = source.indexOf(
      "} catch (error) {\n      const message =",
      lineageCreated,
    );
    const problemGuard = source.indexOf(
      "activeRuntime !== null &&\n        durableRunLineageExists",
      outerCatch,
    );
    const notCreatedForensic = source.indexOf(
      '"NOT_CREATED"',
      outerCatch,
    );
    const guidance = source.indexOf(
      "const failureGuidance =",
      outerCatch,
    );
    const notCreatedGuidance = source.indexOf(
      "!durableRunLineageExists",
      guidance,
    );
    const notStartedHeading = source.indexOf(
      '"Backup was not started"',
      guidance,
    );

    expect(durableFlag).toBeGreaterThanOrEqual(0);
    expect(startRun).toBeGreaterThan(durableFlag);
    expect(lineageCreated).toBeGreaterThan(startRun);
    expect(outerCatch).toBeGreaterThan(lineageCreated);
    expect(problemGuard).toBeGreaterThan(outerCatch);
    expect(notCreatedForensic).toBeGreaterThan(outerCatch);
    expect(guidance).toBeGreaterThan(outerCatch);
    expect(notCreatedGuidance).toBeGreaterThan(guidance);
    expect(notStartedHeading).toBeGreaterThan(guidance);
  });

  it("wires the qualified T045 Archive Visibility projection into production refresh", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const refreshStart =
      source.indexOf(
        "async function refreshArchiveVisibility()",
      );
    const refreshEnd =
      source.indexOf(
        "async function attachArchiveDestination(",
        refreshStart,
      );
    expect(refreshStart).toBeGreaterThanOrEqual(0);
    expect(refreshEnd).toBeGreaterThan(refreshStart);
    const refresh = source.slice(
      refreshStart,
      refreshEnd,
    );

    expect(refresh).toContain(
      ".productionConversationState(",
    );
    expect(refresh).toContain(
      ".productionSemanticStatuses(",
    );
    expect(refresh).toContain(
      "readExecutionReport(",
    );
    expect(refresh).toContain(
      "projectArchiveVisibilityFromProductionState({",
    );
    expect(refresh).toContain(
      "renderArchiveVisibility(",
    );
    expect(refresh).not.toContain(
      "renderSelectedArchiveRuntime(",
    );
  });

  it("catches Refresh Archive failures and blocks stale ordinary actionability with explicit evidence", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(source).toContain(
      "async function handleArchiveRefreshFailure(",
    );
    expect(source).toContain(
      '"archive.health-refresh-failed"',
    );
    expect(source).toContain(
      "renderArchiveRefreshFailure(",
    );
    expect(source).toContain(
      "recoveryActionable = true;",
    );
    expect(source).toContain(
      "refreshWorkflowActionability();",
    );

    const buttonStart =
      source.indexOf(
        '"refresh-archive"',
      );
    const buttonEnd =
      source.indexOf(
        '"run-selected-sync"',
        buttonStart,
      );
    const buttonBody =
      source.slice(
        buttonStart,
        buttonEnd,
      );
    expect(buttonBody).toContain(
      "refreshArchiveVisibility().catch(",
    );
    expect(buttonBody).toContain(
      "handleArchiveRefreshFailure(",
    );
  });

  it("ships every declared Settings group and exposes persistence recovery truth", () => {
    const panelSource = readFileSync(
      new URL(
        "../../src/ui/settings-panel.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(panelSource).toContain(
      "const group of\n        SETTINGS_GROUPS",
    );
    expect(panelSource).toContain(
      "const controls =\n      surface.model();",
    );
    expect(panelSource).not.toContain(
      "ACTIVE_SETTING_IDS",
    );
    expect(panelSource).toContain(
      ".cbmSettingsPersistence",
    );
    expect(panelSource).toContain(
      '"session-only"',
    );
    expect(panelSource).toContain(
      '"recovered-defaults"',
    );
    expect(panelSource).toContain(
      "without overwriting the original stored evidence",
    );
  });

  it("binds live Activity filters and verbosity to the shipped operator projection only", () => {
    const panelSource = readFileSync(
      new URL(
        "../../src/ui/settings-panel.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const managerSource = readFileSync(
      new URL(
        "../../src/ui/operational-manager.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(panelSource).toContain(
      ".cbmLogVerbosity",
    );
    expect(panelSource).toContain(
      ".cbmLiveLogFilters",
    );
    expect(managerSource).toContain(
      ".cbmLiveLogFilters",
    );
    expect(managerSource).toContain(
      "liveLogFilterKeys(event).some(",
    );
    expect(managerSource).toContain(
      '.cbmLogVerbosity ===\n      "verbose"',
    );
    // Spec 18: the activity row always appends the human-readable message.
    // Verbosity still adds operator data and does not hide that message.
    expect(managerSource).toContain(
      "parts.push(message);",
    );
    expect(managerSource).toContain(
      "event.data,",
    );
  });

  it("gates only the optional archive-level post-run audit behind verifyAfterRun", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const mandatoryCompletion =
      source.indexOf(
        "await finalizeProductionCompletion({",
      );
    const optionalGate =
      source.indexOf(
        "activeSettings.archive\n          .verifyAfterRun",
        mandatoryCompletion,
      );
    const optionalValidate =
      source.indexOf(
        "const optionalValidation =",
        optionalGate,
      );
    const skipped =
      source.indexOf(
        '"verification.optional-archive-audit-skipped"',
        optionalGate,
      );

    expect(mandatoryCompletion).toBeGreaterThanOrEqual(0);
    expect(optionalGate).toBeGreaterThan(mandatoryCompletion);
    expect(optionalValidate).toBeGreaterThan(optionalGate);
    expect(skipped).toBeGreaterThan(optionalGate);
    expect(
      source.slice(
        mandatoryCompletion,
        optionalGate,
      ),
    ).toContain(
      "forensicVerification",
    );
  });

  it("keeps Resume progress monotonic and distinguishes preserved terminal objects", () => {
    const source = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const progressStart =
      source.indexOf(
        "const runStartedAtMs =",
      );
    const progressEnd =
      source.indexOf(
        "renderWorkflowRunState(\n        manager,\n        {\n          runId: id,\n          mode,\n          phase: \"starting\"",
        progressStart,
      );
    const body = source.slice(
      progressStart,
      progressEnd,
    );

    expect(body).toContain(
      "const preservedCompletedCount =",
    );
    expect(body).toContain(
      "processing.object-preserved",
    );
    expect(body).toContain(
      "preservedCompletedCount +",
    );
    expect(body).not.toContain(
      "completedObjects =\n            event.completed;",
    );
  });

  it("binds durable Problem occurrences to the run-item attempt count instead of hardcoding attempt one", () => {
    const entrypointSource =
      readFileSync(
        new URL(
          "../../src/bootstrap/production-entrypoint.ts",
          import.meta.url,
        ),
        "utf8",
      );
    const problemSource =
      readFileSync(
        new URL(
          "../../src/application/problem-projection.ts",
          import.meta.url,
        ),
        "utf8",
      );

    expect(entrypointSource).toContain(
      "attemptNumberByConversation",
    );
    expect(entrypointSource).toContain(
      ".attemptCount",
    );
    expect(entrypointSource).toContain(
      "problemInputForExecution(\n              execution,\n              id,\n              now(),\n              runInventory,",
    );
    expect(problemSource).not.toContain(
      "attemptNumber: 1",
    );
    expect(problemSource).toContain(
      "attemptNumber:",
    );
  });

  it("wires browser-wide provider coordination into every production scheduler instance", () => {
    const entrypointSource = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const schedulerSource = readFileSync(
      new URL(
        "../../src/scheduler/request-scheduler.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const coordinationSource = readFileSync(
      new URL(
        "../../src/scheduler/browser-provider-coordination.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(entrypointSource).toContain(
      "createBrowserProviderAdmissionCoordinationPort({",
    );
    expect(entrypointSource).toContain(
      "navigatorValue: windowValue.navigator",
    );
    expect(entrypointSource).toContain(
      "storage: windowValue.localStorage",
    );
    expect(
      entrypointSource.match(
        /providerCoordination,/g,
      )?.length ?? 0,
    ).toBeGreaterThanOrEqual(2);

    expect(schedulerSource).toContain(
      "ProviderAdmissionCoordinationPort",
    );
    expect(schedulerSource).toContain(
      "CROSS_TAB_COORDINATION_FAILED",
    );
    expect(schedulerSource).toContain(
      "this.#providerCoordination",
    );
    expect(coordinationSource).toContain(
      "navigatorValue.locks",
    );
    expect(coordinationSource).toContain(
      "chatgpt-backup-manager:provider-admission-state:v1",
    );
  });

  it("fences ordinary run creation through the archive-wide cross-tab index CAS", () => {
    const entrypointSource = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const startRun = entrypointSource.indexOf(
      ".startProductionRun(",
    );
    expect(startRun).toBeGreaterThanOrEqual(0);
    const mutationStart =
      entrypointSource.lastIndexOf(
        ".persistIndexMutation(",
        startRun,
      );
    expect(mutationStart).toBeGreaterThanOrEqual(0);
    expect(
      entrypointSource.slice(
        mutationStart,
        startRun,
      ),
    ).toContain('id + "-start"');

    const runtimeSource = readFileSync(
      new URL(
        "../../src/application/production-archive-runtime.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const persistStart = runtimeSource.indexOf(
      "async persistIndexMutation<T>(",
    );
    const persistEnd = runtimeSource.indexOf(
      "async reloadWorkerFromCanonicalIndex()",
      persistStart,
    );
    expect(persistStart).toBeGreaterThanOrEqual(0);
    expect(persistEnd).toBeGreaterThan(persistStart);
    const persistBody = runtimeSource.slice(
      persistStart,
      persistEnd,
    );
    expect(persistBody).toContain(
      "const expectedIndexSha256",
    );
    expect(persistBody).toContain(
      ".currentIndexSha256();",
    );
    expect(persistBody).toContain(
      ".runExclusive(",
    );
    expect(persistBody).toContain(
      "baseIndexSha256:",
    );
    expect(persistBody).toContain(
      "await mutate()",
    );
    expect(
      persistBody.indexOf(".runExclusive("),
    ).toBeLessThan(
      persistBody.indexOf("await mutate()"),
    );
  });

  it("serializes first-open initialization and rejects canonical UUID drift before ordinary mutation", () => {
    const runtimeSource = readFileSync(
      new URL(
        "../../src/application/production-archive-runtime.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(runtimeSource).toContain(
      "chatgpt-backup-manager:archive-initialization:v1",
    );
    expect(runtimeSource).toContain(
      "createBrowserExclusiveLockPort(",
    );
    expect(runtimeSource).toContain(
      "assertCanonicalArchiveUuid",
    );
    expect(runtimeSource).toContain(
      "canonical Archive Index archive UUID does not match this runtime",
    );
    const mutationStart = runtimeSource.indexOf(
      "async persistIndexMutation<T>(",
    );
    const mutationEnd = runtimeSource.indexOf(
      "async reloadWorkerFromCanonicalIndex()",
      mutationStart,
    );
    expect(mutationStart).toBeGreaterThanOrEqual(0);
    expect(mutationEnd).toBeGreaterThan(mutationStart);
    expect(
      runtimeSource.slice(mutationStart, mutationEnd),
    ).toContain("await assertCanonicalArchiveUuid();");
  });

  it("creates the canonical required root directories and wires T030-owned backup completion evidence", () => {
    const runtimeSource = readFileSync(
      new URL(
        "../../src/application/production-archive-runtime.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(runtimeSource).toContain(
      "ensureProductionRequiredRootDirectories(",
    );
    expect(runtimeSource).toContain(
      "ARCHIVE_CONTRACT.requiredRootPaths",
    );

    const completionSource = readFileSync(
      new URL(
        "../../src/application/production-completion.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(completionSource).toContain(
      "BACKUP_COMPLETE.json",
    );
    expect(completionSource).toContain(
      "refreshProductionIntegrityArtifacts(",
    );
    expect(completionSource).toContain(
      "verifyBackupCompletePrecondition(",
    );
    const preconditionStart =
      completionSource.indexOf(
        "export async function verifyBackupCompletePrecondition(",
      );
    const preconditionEnd =
      completionSource.indexOf(
        "export async function invalidateBackupCompleteMarker(",
        preconditionStart,
      );
    expect(preconditionStart).toBeGreaterThanOrEqual(0);
    expect(preconditionEnd).toBeGreaterThan(
      preconditionStart,
    );
    expect(
      completionSource.slice(
        preconditionStart,
        preconditionEnd,
      ),
    ).toContain(
      "verifyProductionIntegrityArtifacts(",
    );

    const entrypointSource = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    expect(entrypointSource).toContain(
      "persistBackupCompleteMarker(",
    );
  });

  it("exposes a supported operator Stop control and terminalizes the same run lineage as CANCELLED", () => {
    const entrypointSource = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const managerSource = readFileSync(
      new URL(
        "../../src/ui/operational-manager.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(managerSource).toContain(
      'data-cbm-action="stop-run"',
    );
    expect(managerSource).toContain(
      "Stop active run",
    );
    expect(entrypointSource).toContain(
      'actionButtons(\n    manager,\n    "stop-run"',
    );
    expect(entrypointSource).toContain(
      "activeRunStop?.();",
    );
    expect(entrypointSource).toContain(
      "requestScheduler.dispose();",
    );
    expect(entrypointSource).toContain(
      "localProcessing?.dispose();",
    );
    expect(entrypointSource).toContain(
      '"OPERATOR_STOP_REQUESTED"',
    );
    expect(entrypointSource).toContain(
      'status:\n                        "CANCELLED"',
    );
    expect(entrypointSource).toContain(
      'phase:\n              cancellationPersisted\n                ? "cancelled"',
    );
    expect(entrypointSource).toContain(
      '"run.stop-requested"',
    );
    expect(entrypointSource).toContain(
      '"run.stop-settled"',
    );
  });

  it("wires governed optional Reader and Share generation through the shipped Archive surface", () => {
    const entrypointSource = readFileSync(
      new URL(
        "../../src/bootstrap/production-entrypoint.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const managerSource = readFileSync(
      new URL(
        "../../src/ui/operational-manager.ts",
        import.meta.url,
      ),
      "utf8",
    );
    const serviceSource = readFileSync(
      new URL(
        "../../src/application/optional-derived-production.ts",
        import.meta.url,
      ),
      "utf8",
    );

    expect(managerSource).toContain(
      'data-cbm-action="generate-derived"',
    );
    expect(managerSource).toContain(
      "Generate & verify derived outputs",
    );
    expect(entrypointSource).toContain(
      "generateAndPersistOptionalDerivedOutputs({",
    );
    expect(entrypointSource).toContain(
      '"derived.generation-verified"',
    );
    expect(entrypointSource).toContain(
      "optionalDerivedResult?.reader",
    );
    expect(serviceSource).toContain(
      "verifyOptionalDerivedOutputs({",
    );
    expect(serviceSource).toContain(
      "input.runtime.createCoordinator(",
    );
    expect(serviceSource).not.toContain(
      ".persistIndexMutation(",
    );
    expect(serviceSource).toContain(
      "canonicalMutationAllowed:\n      false as const",
    );
    expect(serviceSource).toContain(
      "indexMutationAllowed:\n      false as const",
    );
  });

  it("never reports a healthy archive after a failed refresh in the Recovery done path", () => {
    const entrypointSource = readFileSync(
      new URL("../../src/bootstrap/production-entrypoint.ts", import.meta.url),
      "utf8",
    );
    const doneStart = entrypointSource.indexOf("const recoveryDoneMessage =");
    const statusWrite = entrypointSource.indexOf("recoveryDoneMessage;", doneStart);
    expect(doneStart).toBeGreaterThanOrEqual(0);
    const slice = entrypointSource.slice(doneStart, statusWrite);
    expect(slice).toContain("await refreshArchiveVisibility();");
    expect(slice).toContain("await handleArchiveRefreshFailure(refreshError);");
    expect(slice).not.toContain("Status below still reports");
    expect(slice.indexOf("handleArchiveRefreshFailure")).toBeLessThan(slice.length);
    const failureReturn = slice.indexOf("return;", slice.indexOf("handleArchiveRefreshFailure"));
    expect(failureReturn).toBeGreaterThan(0);
  });

  it("claims the single active operation in the Recovery prelude before its lease wait and hands the same claim to the run phase", () => {
    const entrypointSource = readFileSync(
      new URL("../../src/bootstrap/production-entrypoint.ts", import.meta.url),
      "utf8",
    );
    const preludeStart = entrypointSource.indexOf('mode === "recovery" &&\n      resumeContext === null');
    const preludeClaim = entrypointSource.indexOf("= claimActiveOperation();", preludeStart);
    const preludeLease = entrypointSource.indexOf('"recovery",', preludeStart);
    const reconcile = entrypointSource.indexOf(".reconcileCanonicalIndexReplacement(", preludeStart);
    const runPhaseClaim = entrypointSource.indexOf("recoveryPreludeClaim ?? claimActiveOperation();", preludeStart);
    expect(preludeStart).toBeGreaterThanOrEqual(0);
    // Prelude claim precedes the lease wait and any reconciliation.
    expect(preludeClaim).toBeGreaterThan(preludeStart);
    expect(preludeClaim).toBeLessThan(preludeLease);
    expect(preludeLease).toBeLessThan(reconcile);
    // The run phase reuses that claim instead of taking a second one.
    expect(runPhaseClaim).toBeGreaterThan(reconcile);
    expect(entrypointSource).toContain("recoveryPreludeClaim = recoveryClaim;");
    // Stop and Pause stay disabled during the local-only prelude and are re-enabled at hand-off.
    expect(entrypointSource).toContain("setRecoveryPreparationControlsLocked(manager, true);");
    expect(entrypointSource).toContain("recoveryContinuesToRun = true;");
  });

  it("clears the Recovery-preparation control reason in the executeMode exception cleanup", () => {
    const source = readFileSync(
      new URL("../../src/bootstrap/production-entrypoint.ts", import.meta.url),
      "utf8",
    );
    const wrapperStart = source.indexOf("await executeModeBody(mode, resumeContext);");
    const wrapperEnd = source.indexOf("async function executeModeBody(", wrapperStart);
    expect(wrapperStart).toBeGreaterThanOrEqual(0);
    const wrapper = source.slice(wrapperStart, wrapperEnd);
    const busyOff = wrapper.indexOf("setWorkflowBusy(manager, false");
    const unlock = wrapper.indexOf("setRecoveryPreparationControlsLocked(manager, false);");
    const release = wrapper.indexOf("releaseActiveOperation(claim);");
    expect(busyOff).toBeGreaterThanOrEqual(0);
    // The reason is cleared right after the busy state is cleared, before the claim is released.
    expect(unlock).toBeGreaterThan(busyOff);
    expect(unlock).toBeLessThan(release);
    // Only the owner of the claim runs this cleanup.
    expect(wrapper).toContain("activeOperationClaim === claim");
  });
});
