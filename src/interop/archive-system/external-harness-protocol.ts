import {
  EXTERNAL_HARNESS_PROTOCOL_VERSION,
  SEMANTIC_SCHEMA_VERSION,
} from "./model.js";

export const EXTERNAL_HARNESS_PROTOCOL_PATH =
  "Archive System/external-harness-protocol.json" as const;
export const EXTERNAL_HARNESS_PROTOCOL_SCHEMA_PATH =
  "Archive System/schemas/external-harness-protocol.schema.json" as const;

export const EXTERNAL_HARNESS_OPERATION_IDS = [
  "validate-archive",
  "render-deterministic",
  "plan-path",
  "resolve-collision",
  "update-index",
  "update-integrity",
  "write-semantic",
  "verify-output",
] as const;

export type ExternalHarnessOperationId =
  (typeof EXTERNAL_HARNESS_OPERATION_IDS)[number];

export type ExternalHarnessOperationOwner =
  | "read-only"
  | "deterministic"
  | "semantic";

export interface ExternalHarnessOperationContract {
  readonly id: ExternalHarnessOperationId;
  readonly owner: ExternalHarnessOperationOwner;
  readonly requiresWriterLease: boolean;
  readonly requiresBaseCompareAndSwap: boolean;
  readonly mayMutateDeterministicState: boolean;
  readonly mayMutateSemanticState: boolean;
  readonly requiredContractSections: readonly string[];
  readonly requiredArtifacts: readonly string[];
  readonly resultRule: string;
}

export interface ExternalHarnessProtocol {
  readonly protocolVersion: typeof EXTERNAL_HARNESS_PROTOCOL_VERSION;
  readonly languageNeutral: true;
  readonly bootstrap: {
    readonly requiredArtifacts: readonly string[];
    readonly dynamicAuthorityPaths: readonly string[];
    readonly unsupportedVersionAction: "refuse-mutation";
  };
  readonly producerNeutrality: {
    readonly browserAndHarnessEqualParticipants: true;
    readonly acceptedAuthorityDependsOnProducerIdentity: false;
    readonly specialForeignRecordNamespaceRequired: false;
    readonly browserSpecialImportRequired: false;
    readonly producerIdentityIsProvenanceOnly: true;
  };
  readonly ownership: {
    readonly deterministicOwner: string;
    readonly semanticOwner: string;
    readonly semanticWritableFields: readonly [
      "R0",
      "R1",
      "R2",
      "R3",
      "R4",
      "semantic provenance",
    ];
    readonly semanticForbiddenDeterministicFields: readonly string[];
  };
  readonly operations: readonly ExternalHarnessOperationContract[];
  readonly semanticWrite: {
    readonly schemaVersion: typeof SEMANTIC_SCHEMA_VERSION;
    readonly schemaPath:
      "Archive System/schemas/semantic-write.schema.json";
    readonly exactRevisionAndFingerprintRequired: true;
    readonly acceptedRawHashComesFromDeterministicState: true;
    readonly postWriteReadbackRequired: true;
  };
  readonly deterministicWrite: {
    readonly fullTransactionProtocolRequired: true;
    readonly transactionProgression: readonly [
      "PREPARED",
      "STAGED",
      "VERIFIED",
      "INDEX_STAGED",
      "PROMOTING",
      "COMMITTED",
    ];
    readonly writerCoordinationRequired: true;
    readonly canonicalIndexBaseHashRequired: true;
    readonly targetAcceptedRawBaseHashRequiredWhenPresent: true;
    readonly recheckBaseImmediatelyBeforePromotion: true;
    readonly newerBaseMustAbortAndReconcile: true;
  };
  readonly recognition: {
    readonly harnessProducedAcceptedStateUsesOrdinarySchema: true;
    readonly harnessProducedAcceptedStateUsesOrdinaryPaths: true;
    readonly browserMustRecognizeWithoutForeignRecordBranch: true;
  };
}

function operation(
  input: ExternalHarnessOperationContract,
): ExternalHarnessOperationContract {
  return Object.freeze({
    ...input,
    requiredContractSections: Object.freeze([
      ...input.requiredContractSections,
    ]),
    requiredArtifacts: Object.freeze([
      ...input.requiredArtifacts,
    ]),
  });
}

export const EXTERNAL_HARNESS_PROTOCOL = Object.freeze({
  protocolVersion: EXTERNAL_HARNESS_PROTOCOL_VERSION,
  languageNeutral: true as const,
  bootstrap: Object.freeze({
    requiredArtifacts: Object.freeze([
      "Archive System/archive-contract.json",
      "Archive System/archive-schema.json",
      EXTERNAL_HARNESS_PROTOCOL_PATH,
      "Archive System/source-lineage.json",
      "Archive System/source-register.json",
      "Archive System/sql/archive-index-schema.sql",
    ]),
    dynamicAuthorityPaths: Object.freeze([
      "Index/Archive Index.sqlite",
      "Archive System/locks/archive-write.lock.json",
    ]),
    unsupportedVersionAction: "refuse-mutation" as const,
  }),
  producerNeutrality: Object.freeze({
    browserAndHarnessEqualParticipants: true as const,
    acceptedAuthorityDependsOnProducerIdentity: false as const,
    specialForeignRecordNamespaceRequired: false as const,
    browserSpecialImportRequired: false as const,
    producerIdentityIsProvenanceOnly: true as const,
  }),
  ownership: Object.freeze({
    deterministicOwner:
      "ChatGPT Backup Manager or any contract-conforming deterministic producer",
    semanticOwner:
      "authorized external harness/LLM for allocated R0-R4 fields",
    semanticWritableFields: Object.freeze([
      "R0",
      "R1",
      "R2",
      "R3",
      "R4",
      "semantic provenance",
    ] as const),
    semanticForbiddenDeterministicFields: Object.freeze([
      "canonical identity",
      "canonical path",
      "accepted revision",
      "accepted Raw SHA-256",
      "Normalized SHA-256",
      "completeness/trust classification",
      "transaction state",
      "verification state",
      "run state",
      "collision state",
      "semantic work cue",
    ]),
  }),
  operations: Object.freeze([
    operation({
      id: "validate-archive",
      owner: "read-only",
      requiresWriterLease: false,
      requiresBaseCompareAndSwap: false,
      mayMutateDeterministicState: false,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "authority",
        "identity",
        "sqliteIndex",
        "safeWrite",
      ],
      requiredArtifacts: [
        "Archive System/archive-contract.json",
        "Archive System/archive-schema.json",
        "Index/Archive Index.sqlite",
      ],
      resultRule:
        "Validation is evidence only and never upgrades incomplete source or mutation state.",
    }),
    operation({
      id: "render-deterministic",
      owner: "deterministic",
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
      mayMutateDeterministicState: true,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "identity",
        "pathPlanning",
        "safeWrite",
      ],
      requiredArtifacts: [
        "Archive System/archive-contract.json",
        "Index/Archive Index.sqlite",
      ],
      resultRule:
        "Rendered candidates become accepted only through the ordinary verified conversation transaction.",
    }),
    operation({
      id: "plan-path",
      owner: "deterministic",
      requiresWriterLease: false,
      requiresBaseCompareAndSwap: false,
      mayMutateDeterministicState: false,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "identity",
        "pathPlanning",
      ],
      requiredArtifacts: [
        "Archive System/archive-contract.json",
      ],
      resultRule:
        "Planning is pure; accepted path mutation occurs only inside the ordinary deterministic write protocol.",
    }),
    operation({
      id: "resolve-collision",
      owner: "deterministic",
      requiresWriterLease: false,
      requiresBaseCompareAndSwap: false,
      mayMutateDeterministicState: false,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "identity",
        "collisionResolution",
      ],
      requiredArtifacts: [
        "Archive System/archive-contract.json",
      ],
      resultRule:
        "Resolution is producer-neutral and may never overwrite an unrelated accepted object.",
    }),
    operation({
      id: "update-index",
      owner: "deterministic",
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
      mayMutateDeterministicState: true,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "sqliteIndex",
        "safeWrite",
      ],
      requiredArtifacts: [
        "Archive System/sql/archive-index-schema.sql",
        "Index/Archive Index.sqlite",
      ],
      resultRule:
        "Canonical SQLite mutation follows ordinary transaction, validation, staging, promotion and recovery rules.",
    }),
    operation({
      id: "update-integrity",
      owner: "deterministic",
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
      mayMutateDeterministicState: true,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "safeWrite",
      ],
      requiredArtifacts: [
        "_integrity/archive-manifest.json",
        "_integrity/hash-ledger.ndjson",
      ],
      resultRule:
        "Integrity evidence describes ordinary accepted state and cannot create acceptance by itself.",
    }),
    operation({
      id: "write-semantic",
      owner: "semantic",
      requiresWriterLease: true,
      requiresBaseCompareAndSwap: true,
      mayMutateDeterministicState: false,
      mayMutateSemanticState: true,
      requiredContractSections: [
        "semantic",
        "sqliteIndex",
        "safeWrite",
      ],
      requiredArtifacts: [
        "Archive System/schemas/semantic-write.schema.json",
        "Index/Archive Index.sqlite",
      ],
      resultRule:
        "Semantic writes are revision/fingerprint-bound and cannot modify deterministic archive fields.",
    }),
    operation({
      id: "verify-output",
      owner: "read-only",
      requiresWriterLease: false,
      requiresBaseCompareAndSwap: false,
      mayMutateDeterministicState: false,
      mayMutateSemanticState: false,
      requiredContractSections: [
        "safeWrite",
      ],
      requiredArtifacts: [
        "Archive System/archive-contract.json",
      ],
      resultRule:
        "Independent verification may fail a candidate but cannot itself promote or rewrite accepted state.",
    }),
  ]),
  semanticWrite: Object.freeze({
    schemaVersion: SEMANTIC_SCHEMA_VERSION,
    schemaPath:
      "Archive System/schemas/semantic-write.schema.json" as const,
    exactRevisionAndFingerprintRequired: true as const,
    acceptedRawHashComesFromDeterministicState: true as const,
    postWriteReadbackRequired: true as const,
  }),
  deterministicWrite: Object.freeze({
    fullTransactionProtocolRequired: true as const,
    transactionProgression: Object.freeze([
      "PREPARED",
      "STAGED",
      "VERIFIED",
      "INDEX_STAGED",
      "PROMOTING",
      "COMMITTED",
    ] as const),
    writerCoordinationRequired: true as const,
    canonicalIndexBaseHashRequired: true as const,
    targetAcceptedRawBaseHashRequiredWhenPresent: true as const,
    recheckBaseImmediatelyBeforePromotion: true as const,
    newerBaseMustAbortAndReconcile: true as const,
  }),
  recognition: Object.freeze({
    harnessProducedAcceptedStateUsesOrdinarySchema: true as const,
    harnessProducedAcceptedStateUsesOrdinaryPaths: true as const,
    browserMustRecognizeWithoutForeignRecordBranch: true as const,
  }),
}) satisfies ExternalHarnessProtocol;

export const EXTERNAL_HARNESS_PROTOCOL_JSON_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id":
    "urn:chatgpt-backup-manager:external-harness-protocol:1.0.0",
  title: "ChatGPT Backup Manager External Harness Protocol",
  type: "object",
  required: [
    "protocolVersion",
    "languageNeutral",
    "bootstrap",
    "producerNeutrality",
    "ownership",
    "operations",
    "semanticWrite",
    "deterministicWrite",
    "recognition",
  ],
  properties: {
    protocolVersion: {
      const: EXTERNAL_HARNESS_PROTOCOL_VERSION,
    },
    languageNeutral: { const: true },
    bootstrap: {
      type: "object",
      required: [
        "requiredArtifacts",
        "dynamicAuthorityPaths",
        "unsupportedVersionAction",
      ],
      properties: {
        requiredArtifacts: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          uniqueItems: true,
        },
        dynamicAuthorityPaths: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          uniqueItems: true,
        },
        unsupportedVersionAction: {
          const: "refuse-mutation",
        },
      },
      additionalProperties: false,
    },
    producerNeutrality: {
      type: "object",
      required: [
        "browserAndHarnessEqualParticipants",
        "acceptedAuthorityDependsOnProducerIdentity",
        "specialForeignRecordNamespaceRequired",
        "browserSpecialImportRequired",
        "producerIdentityIsProvenanceOnly",
      ],
      properties: {
        browserAndHarnessEqualParticipants: { const: true },
        acceptedAuthorityDependsOnProducerIdentity: {
          const: false,
        },
        specialForeignRecordNamespaceRequired: {
          const: false,
        },
        browserSpecialImportRequired: { const: false },
        producerIdentityIsProvenanceOnly: { const: true },
      },
      additionalProperties: false,
    },
    ownership: {
      type: "object",
      required: [
        "deterministicOwner",
        "semanticOwner",
        "semanticWritableFields",
        "semanticForbiddenDeterministicFields",
      ],
    },
    operations: {
      type: "array",
      minItems: EXTERNAL_HARNESS_OPERATION_IDS.length,
      maxItems: EXTERNAL_HARNESS_OPERATION_IDS.length,
      uniqueItems: true,
      items: {
        type: "object",
        required: [
          "id",
          "owner",
          "requiresWriterLease",
          "requiresBaseCompareAndSwap",
          "mayMutateDeterministicState",
          "mayMutateSemanticState",
          "requiredContractSections",
          "requiredArtifacts",
          "resultRule",
        ],
        properties: {
          id: { enum: EXTERNAL_HARNESS_OPERATION_IDS },
          owner: {
            enum: ["read-only", "deterministic", "semantic"],
          },
          requiresWriterLease: { type: "boolean" },
          requiresBaseCompareAndSwap: { type: "boolean" },
          mayMutateDeterministicState: { type: "boolean" },
          mayMutateSemanticState: { type: "boolean" },
          requiredContractSections: {
            type: "array",
            items: { type: "string", minLength: 1 },
            minItems: 1,
          },
          requiredArtifacts: {
            type: "array",
            items: { type: "string", minLength: 1 },
            minItems: 1,
          },
          resultRule: { type: "string", minLength: 1 },
        },
        additionalProperties: false,
      },
    },
    semanticWrite: {
      type: "object",
      required: [
        "schemaVersion",
        "schemaPath",
        "exactRevisionAndFingerprintRequired",
        "acceptedRawHashComesFromDeterministicState",
        "postWriteReadbackRequired",
      ],
    },
    deterministicWrite: {
      type: "object",
      required: [
        "fullTransactionProtocolRequired",
        "transactionProgression",
        "writerCoordinationRequired",
        "canonicalIndexBaseHashRequired",
        "targetAcceptedRawBaseHashRequiredWhenPresent",
        "recheckBaseImmediatelyBeforePromotion",
        "newerBaseMustAbortAndReconcile",
      ],
    },
    recognition: {
      type: "object",
      required: [
        "harnessProducedAcceptedStateUsesOrdinarySchema",
        "harnessProducedAcceptedStateUsesOrdinaryPaths",
        "browserMustRecognizeWithoutForeignRecordBranch",
      ],
    },
  },
  additionalProperties: false,
} as const;
