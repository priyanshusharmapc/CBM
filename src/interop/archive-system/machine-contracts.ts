import {
  ARCHIVE_CONTRACT_VERSION,
  ARCHIVE_SCHEMA_CATALOG_VERSION,
  SEMANTIC_SCHEMA_VERSION,
  SOURCE_REGISTER_VERSION,
  type ArchiveContractMachineView,
} from "./model.js";
import { SOURCE_REGISTER_ENTRIES } from "./source-register.js";

export const REQUIRED_ARCHIVE_SYSTEM_PATHS = [
  "Archive System/START HERE.md",
  "Archive System/Archive Contract.md",
  "Archive System/SQLite and Index Contract.md",
  "Archive System/R0-R4 Semantic Guide.md",
  "Archive System/Derivation and Source Binding.md",
  "Archive System/Harness Read Write Protocol.md",
  "Archive System/Incremental Safety and Revision Contract.md",
  "Archive System/Verification Recovery and Collision Guide.md",
  "Archive System/Source Methodologies.md",
  "Archive System/Source Register.md",
  "Archive System/archive-contract.json",
  "Archive System/archive-schema.json",
  "Archive System/source-lineage.json",
  "Archive System/source-register.json",
  "Archive System/schemas/archive-contract.schema.json",
  "Archive System/schemas/source-register.schema.json",
  "Archive System/schemas/semantic-write.schema.json",
  "Archive System/methodology/canonical-semantic-document-authoring.md",
  "Archive System/methodology/master-file-table-methodology.md",
  "Archive System/methodology/master-file-table-operating-contract.md",
] as const;

export const ARCHIVE_CONTRACT = {
  contractVersion: ARCHIVE_CONTRACT_VERSION,
  archiveSchemaVersion: ARCHIVE_SCHEMA_CATALOG_VERSION,
  semanticSchemaVersion: SEMANTIC_SCHEMA_VERSION,
  sourceRegisterVersion: SOURCE_REGISTER_VERSION,
  product: {
    name: "ChatGPT Backup Manager",
    implementationStage: "T003-canonical-identities",
  },
  purpose:
    "A local-first, producer-neutral archive contract for accepted ChatGPT conversation evidence, deterministic derivatives, index state, verification, and revision-bound semantic projections.",
  authority: {
    acceptedArchiveAuthority: [
      "accepted archive files under the selected archive root",
      "Index/Archive Index.sqlite for index/state relationships",
    ],
    browserPrivateState: "non-authoritative",
    deterministicOwner:
      "ChatGPT Backup Manager or any contract-conforming deterministic producer",
    semanticOwner: "authorized external harness/LLM for allocated R0-R4 fields",
    producerNeutralAcceptance: true,
  },
  identity: {
    canonicalKinds: ["project", "conversation", "project-source"],
    sourceCanonicalIdRequired: true,
    displayNamePrimaryKey: false,
    pathIndependent: true,
    producerIndependent: true,
    browserPrivateStateAuthoritative: false,
    externalReorganizationRule:
      "The same canonical identity at a different archive-relative path is a reorganization of the same object, not a deletion or new identity.",
  },
  semantic: {
    levels: ["R0", "R1", "R2", "R3", "R4"],
    workStates: [
      "MISSING",
      "PENDING",
      "CLAIMED",
      "CURRENT",
      "STALE",
      "FAILED",
      "BLOCKED",
    ],
    sourceBindingRequired: true,
  },
  safeWrite: {
    stagingBeforePromotion: true,
    preservePriorAcceptedStateUntilCommit: true,
    independentVerificationRequired: true,
    deterministicAcceptanceOnly: true,
    acceptedBaseHashCompareAndSwapRequired: true,
  },
  liveAcquisition: {
    enabled: false,
    complianceGated: true,
  },
  requiredRootPaths: [
    "General/",
    "Projects/",
    "Archive System/",
    "Index/Archive Index.sqlite",
    "_integrity/",
    "_issues/",
    "_logs/",
    "_transactions/",
    "BACKUP_COMPLETE.json",
  ],
  requiredArchiveSystemPaths: REQUIRED_ARCHIVE_SYSTEM_PATHS,
} as const satisfies ArchiveContractMachineView;

export const ARCHIVE_SCHEMA_CATALOG = {
  schemaCatalogVersion: ARCHIVE_SCHEMA_CATALOG_VERSION,
  contractVersion: ARCHIVE_CONTRACT_VERSION,
  canonicalIndexPath: "Index/Archive Index.sqlite",
  canonicalIndexImplementationTask: "T011",
  substantiveContentStoredInSqlite: false,
  identityColumns: {
    project: "projects.project_id",
    conversation: "conversations.conversation_id",
    projectSource: "project_sources.source_id",
    displayNamesArePrimaryKeys: false,
    pathsAreIdentity: false,
    producerProvenanceIsIdentity: false,
  },
  hierarchy: {
    generalConversationRoot: "General/<Conversation Title>/",
    projectConversationRoot:
      "Projects/<Project Name>/Conversations/<Conversation Title>/",
    projectAttachmentsRoot: "Projects/<Project Name>/Project Attachments/",
    projectSourcesRoot: "Projects/<Project Name>/Project Sources/",
    conversationCurrentFiles: [
      "Raw Conversation.json",
      "Normalized Conversation.json",
      "Conversation.md",
      "Conversation.docx",
      "Conversation - Full Fidelity.md",
      "Conversation - Full Fidelity.docx",
    ],
    conversationOptionalDirectories: ["Attachments/", "Revisions/"],
  },
  machineSchemas: {
    archiveContract: "Archive System/schemas/archive-contract.schema.json",
    sourceRegister: "Archive System/schemas/source-register.schema.json",
    semanticWrite: "Archive System/schemas/semantic-write.schema.json",
  },
  mutableControlPaths: {
    lock: "Archive System/locks/archive-write.lock.json",
    integrityManifest: "_integrity/archive-manifest.json",
    hashLedger: "_integrity/hash-ledger.ndjson",
    issues: "_issues/issues.ndjson",
  },
  deterministicOwnership:
    "identity, paths, hashes, revisions, run state, verification, completeness, collisions, work cues",
  semanticOwnership:
    "R0-R4 content and allocated semantic provenance fields bound to an accepted revision/fingerprint",
} as const;

export const SOURCE_LINEAGE = {
  version: "1.0.0",
  contractVersion: ARCHIVE_CONTRACT_VERSION,
  policy:
    "Bundled methodology adaptations remain source-registered and revision-bound. External implementation references remain subordinate to the product requirements and pinned dependency state.",
  bundledMethodologySourceIds: SOURCE_REGISTER_ENTRIES.filter(
    (entry) => entry.disposition === "bundled-adaptation",
  ).map((entry) => entry.id),
  implementationReferenceIds: SOURCE_REGISTER_ENTRIES.filter(
    (entry) => entry.disposition === "implementation-reference",
  ).map((entry) => entry.id),
} as const;

export const ARCHIVE_CONTRACT_JSON_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:chatgpt-backup-manager:archive-contract:1.0.0",
  title: "ChatGPT Backup Manager Archive Contract",
  type: "object",
  required: [
    "contractVersion",
    "archiveSchemaVersion",
    "semanticSchemaVersion",
    "sourceRegisterVersion",
    "product",
    "purpose",
    "authority",
    "identity",
    "semantic",
    "safeWrite",
    "liveAcquisition",
    "requiredRootPaths",
    "requiredArchiveSystemPaths",
  ],
  properties: {
    contractVersion: { const: ARCHIVE_CONTRACT_VERSION },
    archiveSchemaVersion: { type: "string" },
    semanticSchemaVersion: { type: "string" },
    sourceRegisterVersion: { type: "string" },
    purpose: { type: "string", minLength: 1 },
    authority: { type: "object" },
    identity: {
      type: "object",
      required: [
        "canonicalKinds",
        "sourceCanonicalIdRequired",
        "displayNamePrimaryKey",
        "pathIndependent",
        "producerIndependent",
        "browserPrivateStateAuthoritative",
        "externalReorganizationRule",
      ],
      properties: {
        canonicalKinds: {
          const: ["project", "conversation", "project-source"],
        },
        sourceCanonicalIdRequired: { const: true },
        displayNamePrimaryKey: { const: false },
        pathIndependent: { const: true },
        producerIndependent: { const: true },
        browserPrivateStateAuthoritative: { const: false },
        externalReorganizationRule: { type: "string", minLength: 1 },
      },
      additionalProperties: false,
    },
    semantic: { type: "object" },
    safeWrite: { type: "object" },
    liveAcquisition: { type: "object" },
    requiredRootPaths: { type: "array", items: { type: "string" } },
    requiredArchiveSystemPaths: { type: "array", items: { type: "string" } },
  },
  additionalProperties: true,
} as const;

export const SOURCE_REGISTER_JSON_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:chatgpt-backup-manager:source-register:1.0.0",
  title: "ChatGPT Backup Manager Source Register",
  type: "object",
  required: ["version", "entries"],
  properties: {
    version: { const: SOURCE_REGISTER_VERSION },
    entries: {
      type: "array",
      items: {
        type: "object",
        required: [
          "id",
          "title",
          "kind",
          "stableIdentity",
          "sourceRevision",
          "sourceFingerprint",
          "originalLocator",
          "bundledLocalPath",
          "licenseAuthority",
          "productVersionRelation",
          "disposition",
          "pinRequiredBeforeReuse",
        ],
      },
    },
  },
  additionalProperties: false,
} as const;

export const SEMANTIC_WRITE_JSON_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:chatgpt-backup-manager:semantic-write:1.0.0",
  title: "Revision-bound semantic write envelope",
  type: "object",
  required: [
    "schemaVersion",
    "conversationId",
    "acceptedRevision",
    "sourceFingerprint",
    "producer",
    "provenance",
    "levels",
  ],
  properties: {
    schemaVersion: { const: SEMANTIC_SCHEMA_VERSION },
    conversationId: { type: "string", minLength: 1 },
    acceptedRevision: { type: "integer", minimum: 1 },
    sourceFingerprint: { type: "string", minLength: 1 },
    producer: { type: "string", minLength: 1 },
    provenance: { type: "object" },
    levels: {
      type: "object",
      propertyNames: { enum: ["R0", "R1", "R2", "R3", "R4"] },
      additionalProperties: { type: ["string", "null"] },
    },
  },
  additionalProperties: false,
} as const;
