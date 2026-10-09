import { describe, expect, it } from "vitest";

import {
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  bootstrapExternalHarness,
  ExternalHarnessBootstrapError,
} from "../../src/interop/external-harness.js";

function artifactReader(
  overrides: Readonly<Record<string, string | null>> = {},
) {
  const artifacts = new Map(
    buildArchiveSystemArtifacts().map((artifact) => [
      artifact.path,
      artifact.content,
    ]),
  );

  for (const [path, value] of Object.entries(overrides)) {
    if (value === null) {
      artifacts.delete(path);
    } else {
      artifacts.set(path, value);
    }
  }

  return {
    readText(path: string): string {
      const value = artifacts.get(path);
      if (value === undefined) {
        throw new Error("missing artifact: " + path);
      }
      return value;
    },
  };
}

describe("T013 external harness bootstrap", () => {
  it("boots from archive-root machine artifacts without userscript state or chat context", async () => {
    const view = await bootstrapExternalHarness(
      artifactReader(),
    );

    expect(view).toMatchObject({
      contractVersion: "1.0.0",
      schemaCatalogVersion: "1.0.0",
      semanticSchemaVersion: "1.0.0",
      protocolVersion: "1.0.0",
      canonicalIndexPath: "Index/Archive Index.sqlite",
    });
    expect(view.deterministicOwner).toContain(
      "contract-conforming deterministic producer",
    );
    expect(view.semanticOwner).toContain(
      "authorized external harness",
    );
    expect(Object.keys(view.operations).sort()).toEqual([
      "plan-path",
      "render-deterministic",
      "resolve-collision",
      "update-index",
      "update-integrity",
      "validate-archive",
      "verify-output",
      "write-semantic",
    ]);
    expect(
      view.operations["write-semantic"],
    ).toMatchObject({
      owner: "semantic",
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
      mayMutateDeterministicState: false,
      mayMutateSemanticState: true,
    });
    expect(
      view.operations["update-index"],
    ).toMatchObject({
      owner: "deterministic",
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
      mayMutateDeterministicState: true,
      mayMutateSemanticState: false,
    });
  });

  it("refuses bootstrap when a required machine artifact is missing", async () => {
    await expect(
      bootstrapExternalHarness(
        artifactReader({
          "Archive System/source-lineage.json": null,
        }),
      ),
    ).rejects.toMatchObject({
      code: "MISSING_ARTIFACT",
    });
  });

  it("refuses mutation semantics when protocol versions are unsupported", async () => {
    const protocolPath =
      "Archive System/external-harness-protocol.json";
    const artifacts = new Map(
      buildArchiveSystemArtifacts().map((artifact) => [
        artifact.path,
        artifact.content,
      ]),
    );
    const parsed = JSON.parse(
      artifacts.get(protocolPath) ?? "{}",
    ) as { protocolVersion: string };
    parsed.protocolVersion = "999.0.0";

    await expect(
      bootstrapExternalHarness(
        artifactReader({
          [protocolPath]: JSON.stringify(parsed),
        }),
      ),
    ).rejects.toMatchObject({
      code: "UNSUPPORTED_VERSION",
    });
  });

  it("rejects an archive contract that points to a different harness protocol", async () => {
    const contractPath = "Archive System/archive-contract.json";
    const artifacts = new Map(
      buildArchiveSystemArtifacts().map((artifact) => [
        artifact.path,
        artifact.content,
      ]),
    );
    const parsed = JSON.parse(
      artifacts.get(contractPath) ?? "{}",
    ) as {
      externalHarness?: {
        protocolPath?: string;
      };
    };
    if (parsed.externalHarness === undefined) {
      throw new Error("externalHarness contract section missing");
    }
    parsed.externalHarness.protocolPath =
      "Archive System/foreign-harness-protocol.json";

    await expect(
      bootstrapExternalHarness(
        artifactReader({
          [contractPath]: JSON.stringify(parsed),
        }),
      ),
    ).rejects.toMatchObject({
      code: "INVALID_PROTOCOL",
    });
  });

  it("rejects an archive schema that points at a non-canonical index path", async () => {
    const schemaPath = "Archive System/archive-schema.json";
    const artifacts = new Map(
      buildArchiveSystemArtifacts().map((artifact) => [
        artifact.path,
        artifact.content,
      ]),
    );
    const parsed = JSON.parse(
      artifacts.get(schemaPath) ?? "{}",
    ) as { canonicalIndexPath?: unknown };
    parsed.canonicalIndexPath = "Index/Foreign.sqlite";

    await expect(
      bootstrapExternalHarness(
        artifactReader({
          [schemaPath]: JSON.stringify(parsed),
        }),
      ),
    ).rejects.toMatchObject({
      code: "INVALID_PROTOCOL",
    });
  });

  it("rejects missing or blank deterministic/semantic authority owners", async () => {
    const contractPath = "Archive System/archive-contract.json";
    const artifacts = new Map(
      buildArchiveSystemArtifacts().map((artifact) => [
        artifact.path,
        artifact.content,
      ]),
    );
    const parsed = JSON.parse(
      artifacts.get(contractPath) ?? "{}",
    ) as {
      authority?: {
        deterministicOwner?: unknown;
        semanticOwner?: unknown;
      };
    };
    if (parsed.authority === undefined) {
      throw new Error("authority contract section missing");
    }
    delete parsed.authority.deterministicOwner;
    parsed.authority.semanticOwner = "   ";

    await expect(
      bootstrapExternalHarness(
        artifactReader({
          [contractPath]: JSON.stringify(parsed),
        }),
      ),
    ).rejects.toMatchObject({
      code: "INVALID_PROTOCOL",
    });
  });

  it("rejects a mutating operation that omits writer coordination or compare-and-swap", async () => {
    const protocolPath =
      "Archive System/external-harness-protocol.json";
    const artifacts = new Map(
      buildArchiveSystemArtifacts().map((artifact) => [
        artifact.path,
        artifact.content,
      ]),
    );
    const parsed = JSON.parse(
      artifacts.get(protocolPath) ?? "{}",
    ) as {
      operations: Array<{
        id: string;
        requiresWriterLease: boolean;
      }>;
    };
    const updateIndex = parsed.operations.find(
      (operation) => operation.id === "update-index",
    );
    if (updateIndex === undefined) {
      throw new Error("update-index operation missing");
    }
    updateIndex.requiresWriterLease = false;

    await expect(
      bootstrapExternalHarness(
        artifactReader({
          [protocolPath]: JSON.stringify(parsed),
        }),
      ),
    ).rejects.toBeInstanceOf(
      ExternalHarnessBootstrapError,
    );
  });
});
