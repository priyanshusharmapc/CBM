import { describe, expect, it } from "vitest";

import {
  ARCHIVE_CONTRACT,
  ARCHIVE_SCHEMA_CATALOG,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  ARCHIVE_INDEX_HIERARCHY_VIEW,
  ARCHIVE_INDEX_SCHEMA_SQL,
  ARCHIVE_INDEX_SCHEMA_VERSION,
  ARCHIVE_INDEX_TABLE_NAMES,
  CANONICAL_ARCHIVE_INDEX_PATH,
} from "../../src/index/schema.js";

describe("T011 Archive Index contract projection", () => {
  it("publishes the executable SQLite schema to a fresh harness", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const schema = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/sql/archive-index-schema.sql",
    );

    expect(schema).toBeDefined();
    expect(schema?.mediaType).toBe("text/sql");
    expect(schema?.content).toBe(
      ARCHIVE_INDEX_SCHEMA_SQL,
    );
    expect(ARCHIVE_INDEX_TABLE_NAMES).toHaveLength(21);
    expect(ARCHIVE_INDEX_SCHEMA_SQL).toContain(
      "CREATE VIEW IF NOT EXISTS archive_hierarchy",
    );
  });

  it("keeps content external and deterministic hierarchy/rebuild semantics explicit", () => {
    expect(
      ARCHIVE_CONTRACT.sqliteIndex.canonicalPath,
    ).toBe(CANONICAL_ARCHIVE_INDEX_PATH);
    expect(
      ARCHIVE_CONTRACT.sqliteIndex.schemaVersion,
    ).toBe(ARCHIVE_INDEX_SCHEMA_VERSION);
    expect(
      ARCHIVE_CONTRACT.sqliteIndex.substantiveContentStoredInSqlite,
    ).toBe(false);
    expect(
      ARCHIVE_CONTRACT.sqliteIndex.deterministicRebuildable,
    ).toBe(true);
    expect(
      ARCHIVE_CONTRACT.sqliteIndex.hierarchyView,
    ).toBe(ARCHIVE_INDEX_HIERARCHY_VIEW);
    expect(
      ARCHIVE_SCHEMA_CATALOG.sqliteIndex.workerRuntime,
    ).toBe("dedicated-worker");
    expect(
      ARCHIVE_SCHEMA_CATALOG.sqliteIndex.readOnlyProjectionFormats,
    ).toEqual(["jsonl", "tsv", "markdown"]);
  });
});
