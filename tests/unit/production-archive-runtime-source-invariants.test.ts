import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("production archive runtime source invariants", () => {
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
      "if (\n        comparison.disposition ===",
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
      "running = true;",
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

  it("uses reserved collision-suffix headroom for attachment Version N paths after base fitting", () => {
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
      "versionedCollisionPath,",
    );
    expect(body).toContain(
      "versionedCollisionPath(",
    );
    expect(body).not.toContain(
      "versionedAttachmentFilename(",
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
});
