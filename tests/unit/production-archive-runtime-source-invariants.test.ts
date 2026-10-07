import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

describe("production archive runtime source invariants", () => {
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
