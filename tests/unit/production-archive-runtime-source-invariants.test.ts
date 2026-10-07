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
});
