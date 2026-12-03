import { ARCHIVE_INDEX_SCHEMA_SQL } from "../../index/schema.js";
import type { ArchiveSystemArtifact } from "./model.js";
import {
  ARCHIVE_CONTRACT,
  ARCHIVE_CONTRACT_JSON_SCHEMA,
  ARCHIVE_SCHEMA_CATALOG,
  REQUIRED_ARCHIVE_SYSTEM_PATHS,
  SEMANTIC_WRITE_JSON_SCHEMA,
  SOURCE_LINEAGE,
  SOURCE_REGISTER_JSON_SCHEMA,
} from "./machine-contracts.js";
import { HUMAN_DOCUMENTS } from "./human-documents.js";
import { METHODOLOGY_ADAPTATIONS } from "./methodology.js";
import { SOURCE_REGISTER_ENTRIES } from "./source-register.js";
import {
  EXTERNAL_HARNESS_PROTOCOL,
  EXTERNAL_HARNESS_PROTOCOL_JSON_SCHEMA,
} from "./external-harness-protocol.js";
import {
  NORMALIZED_CONVERSATION_JSON_SCHEMA,
  NORMALIZED_CONVERSATION_SCHEMA_PATH,
} from "./normalized-conversation-schema.js";

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function artifact(
  path: string,
  role: ArchiveSystemArtifact["role"],
  content: string,
  mediaType: ArchiveSystemArtifact["mediaType"] = "text/markdown",
): ArchiveSystemArtifact {
  return Object.freeze({ path, role, content, mediaType });
}

function buildMachineArtifacts(): readonly ArchiveSystemArtifact[] {
  return [
    artifact(
      "Archive System/archive-contract.json",
      "machine-contract",
      json(ARCHIVE_CONTRACT),
      "application/json",
    ),
    artifact(
      "Archive System/archive-schema.json",
      "machine-contract",
      json(ARCHIVE_SCHEMA_CATALOG),
      "application/json",
    ),
    artifact(
      "Archive System/source-lineage.json",
      "machine-contract",
      json(SOURCE_LINEAGE),
      "application/json",
    ),
    artifact(
      "Archive System/source-register.json",
      "source-register",
      json({
        version: "1.0.0",
        entries: SOURCE_REGISTER_ENTRIES,
      }),
      "application/json",
    ),
    artifact(
      "Archive System/external-harness-protocol.json",
      "machine-contract",
      json(EXTERNAL_HARNESS_PROTOCOL),
      "application/json",
    ),
    artifact(
      "Archive System/schemas/archive-contract.schema.json",
      "machine-schema",
      json(ARCHIVE_CONTRACT_JSON_SCHEMA),
      "application/json",
    ),
    artifact(
      "Archive System/schemas/source-register.schema.json",
      "machine-schema",
      json(SOURCE_REGISTER_JSON_SCHEMA),
      "application/json",
    ),
    artifact(
      "Archive System/schemas/external-harness-protocol.schema.json",
      "machine-schema",
      json(EXTERNAL_HARNESS_PROTOCOL_JSON_SCHEMA),
      "application/json",
    ),
    artifact(
      "Archive System/schemas/semantic-write.schema.json",
      "machine-schema",
      json(SEMANTIC_WRITE_JSON_SCHEMA),
      "application/json",
    ),
    artifact(
      NORMALIZED_CONVERSATION_SCHEMA_PATH,
      "machine-schema",
      json(NORMALIZED_CONVERSATION_JSON_SCHEMA),
      "application/json",
    ),
    artifact(
      "Archive System/sql/archive-index-schema.sql",
      "machine-schema",
      ARCHIVE_INDEX_SCHEMA_SQL,
      "text/sql",
    ),
  ];
}

export function buildArchiveSystemArtifacts(): readonly ArchiveSystemArtifact[] {
  const artifacts = [
    ...Object.entries(HUMAN_DOCUMENTS).map(([path, content]) =>
      artifact(path, "human-guide", content),
    ),
    ...buildMachineArtifacts(),
    ...Object.entries(METHODOLOGY_ADAPTATIONS).map(([path, content]) =>
      artifact(path, "methodology-adaptation", content),
    ),
  ].sort((left, right) => left.path.localeCompare(right.path));

  const seen = new Set<string>();
  for (const item of artifacts) {
    if (seen.has(item.path)) {
      throw new Error(`Duplicate Archive System artifact path: ${item.path}`);
    }
    seen.add(item.path);

    if (!item.path.startsWith("Archive System/")) {
      throw new Error(`Archive System artifact escaped its root: ${item.path}`);
    }

    if (!item.content.endsWith("\n")) {
      throw new Error(`Archive System artifact must end with newline: ${item.path}`);
    }
  }

  for (const requiredPath of REQUIRED_ARCHIVE_SYSTEM_PATHS) {
    if (!seen.has(requiredPath)) {
      throw new Error(`Missing required Archive System artifact: ${requiredPath}`);
    }
  }

  if (artifacts.length !== REQUIRED_ARCHIVE_SYSTEM_PATHS.length) {
    throw new Error(
      `Unexpected Archive System artifact count: ${artifacts.length} != ${REQUIRED_ARCHIVE_SYSTEM_PATHS.length}`,
    );
  }

  return Object.freeze(artifacts);
}

export {
  ARCHIVE_CONTRACT,
  ARCHIVE_SCHEMA_CATALOG,
  REQUIRED_ARCHIVE_SYSTEM_PATHS,
  SOURCE_LINEAGE,
  SOURCE_REGISTER_ENTRIES,
  EXTERNAL_HARNESS_PROTOCOL,
  EXTERNAL_HARNESS_PROTOCOL_JSON_SCHEMA,
};
