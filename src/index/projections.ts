import {
  queryRows,
  type SqliteDatabasePort,
} from "./archive-index.js";

export interface ArchiveHierarchyRow {
  readonly node_key: string;
  readonly parent_key: string | null;
  readonly node_type: string;
  readonly canonical_id: string;
  readonly display_name: string;
  readonly canonical_relpath: string;
  readonly sort_key: string;
}

export interface ArchiveIndexProjectionBundle {
  readonly authority: "read-only-reproducible-projection";
  readonly jsonl: string;
  readonly tsv: string;
  readonly markdown: string;
}

export function readArchiveHierarchy(
  database: SqliteDatabasePort,
): ArchiveHierarchyRow[] {
  return queryRows<ArchiveHierarchyRow>(
    database,
    `SELECT
       node_key,
       parent_key,
       node_type,
       canonical_id,
       display_name,
       canonical_relpath,
       sort_key
     FROM archive_hierarchy
     ORDER BY sort_key, node_key`,
  );
}

function tsv(value: string | null): string {
  return (value ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("\t", "\\t")
    .replaceAll("\r", "\\r")
    .replaceAll("\n", "\\n");
}

function markdown(value: string | null): string {
  return (value ?? "")
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|")
    .replaceAll("\r", "")
    .replaceAll("\n", "<br>");
}

export function renderArchiveIndexProjections(
  rows: readonly ArchiveHierarchyRow[],
): ArchiveIndexProjectionBundle {
  const jsonl =
    rows.map((row) => JSON.stringify(row)).join("\n") +
    (rows.length === 0 ? "" : "\n");

  const headers = [
    "node_key",
    "parent_key",
    "node_type",
    "canonical_id",
    "display_name",
    "canonical_relpath",
    "sort_key",
  ] as const;

  const tsvText = [
    headers.join("\t"),
    ...rows.map((row) =>
      headers
        .map((header) => tsv(row[header]))
        .join("\t"),
    ),
  ].join("\n") + "\n";

  const markdownText = [
    "# Archive Index Hierarchy Projection",
    "",
    "Authority: read-only reproducible projection. The SQLite index and accepted archive files remain canonical.",
    "",
    "| Node | Parent | Type | Canonical ID | Display Name | Relative Path | Sort Key |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(
      (row) =>
        `| ${markdown(row.node_key)} | ${markdown(row.parent_key)} | ${markdown(row.node_type)} | ${markdown(row.canonical_id)} | ${markdown(row.display_name)} | ${markdown(row.canonical_relpath)} | ${markdown(row.sort_key)} |`,
    ),
    "",
  ].join("\n");

  return Object.freeze({
    authority: "read-only-reproducible-projection",
    jsonl,
    tsv: tsvText,
    markdown: markdownText,
  });
}

export function buildArchiveIndexProjections(
  database: SqliteDatabasePort,
): ArchiveIndexProjectionBundle {
  return renderArchiveIndexProjections(
    readArchiveHierarchy(database),
  );
}
