import {
  ARCHIVE_CONTRACT_VERSION,
  ARCHIVE_SCHEMA_CATALOG_VERSION,
  EXTERNAL_HARNESS_PROTOCOL_VERSION,
  SEMANTIC_SCHEMA_VERSION,
} from "./archive-system/model.js";
import {
  EXTERNAL_HARNESS_OPERATION_IDS,
  EXTERNAL_HARNESS_PROTOCOL_PATH,
  EXTERNAL_HARNESS_PROTOCOL_SCHEMA_PATH,
  type ExternalHarnessOperationContract,
  type ExternalHarnessProtocol,
} from "./archive-system/external-harness-protocol.js";

const CANONICAL_ARCHIVE_INDEX_PATH =
  "Index/Archive Index.sqlite" as const;

export interface ExternalHarnessArtifactReader {
  readText(path: string): string | Promise<string>;
}

export interface ExternalHarnessBootstrapView {
  readonly contractVersion: typeof ARCHIVE_CONTRACT_VERSION;
  readonly schemaCatalogVersion:
    typeof ARCHIVE_SCHEMA_CATALOG_VERSION;
  readonly semanticSchemaVersion: typeof SEMANTIC_SCHEMA_VERSION;
  readonly protocolVersion:
    typeof EXTERNAL_HARNESS_PROTOCOL_VERSION;
  readonly canonicalIndexPath: string;
  readonly deterministicOwner: string;
  readonly semanticOwner: string;
  readonly operations:
    Readonly<Record<string, ExternalHarnessOperationContract>>;
  readonly requiredBootstrapArtifacts: readonly string[];
  readonly dynamicAuthorityPaths: readonly string[];
}

export class ExternalHarnessBootstrapError extends Error {
  readonly code:
    | "MISSING_ARTIFACT"
    | "INVALID_JSON"
    | "UNSUPPORTED_VERSION"
    | "INVALID_PROTOCOL";

  constructor(
    code: ExternalHarnessBootstrapError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ExternalHarnessBootstrapError";
    this.code = code;
  }
}

interface ParsedArchiveContract {
  readonly contractVersion?: unknown;
  readonly archiveSchemaVersion?: unknown;
  readonly semanticSchemaVersion?: unknown;
  readonly authority?: {
    readonly deterministicOwner?: unknown;
    readonly semanticOwner?: unknown;
    readonly producerNeutralAcceptance?: unknown;
  };
  readonly externalHarness?: {
    readonly protocolVersion?: unknown;
    readonly protocolPath?: unknown;
    readonly protocolSchemaPath?: unknown;
    readonly languageNeutral?: unknown;
    readonly equalContractParticipant?: unknown;
    readonly specialForeignRecordBranchRequired?: unknown;
    readonly independentInteroperabilityQualificationRequired?: unknown;
  };
}

interface ParsedArchiveSchema {
  readonly schemaCatalogVersion?: unknown;
  readonly contractVersion?: unknown;
  readonly canonicalIndexPath?: unknown;
  readonly externalHarnessProtocol?: unknown;
}

async function requiredText(
  reader: ExternalHarnessArtifactReader,
  path: string,
): Promise<string> {
  try {
    const value = await reader.readText(path);
    if (value.trim().length === 0) {
      throw new ExternalHarnessBootstrapError(
        "MISSING_ARTIFACT",
        "required harness bootstrap artifact is empty: " + path,
      );
    }
    return value;
  } catch (error) {
    if (error instanceof ExternalHarnessBootstrapError) {
      throw error;
    }
    throw new ExternalHarnessBootstrapError(
      "MISSING_ARTIFACT",
      "required harness bootstrap artifact is unavailable: " + path,
    );
  }
}

function parseJson<T>(text: string, path: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ExternalHarnessBootstrapError(
      "INVALID_JSON",
      "harness bootstrap artifact is not valid JSON: " + path,
    );
  }
}

function unsupported(
  label: string,
  actual: unknown,
  expected: string | number,
): never {
  throw new ExternalHarnessBootstrapError(
    "UNSUPPORTED_VERSION",
    label +
      " " +
      String(actual) +
      " is unsupported; expected " +
      String(expected),
  );
}

function assertOperationContract(
  operation: ExternalHarnessOperationContract,
): void {
  if (
    typeof operation.resultRule !== "string" ||
    operation.resultRule.trim().length === 0
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "external harness operation is missing a result rule",
    );
  }

  if (
    operation.owner === "read-only" &&
    (operation.mayMutateDeterministicState ||
      operation.mayMutateSemanticState)
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "read-only harness operations cannot mutate archive state",
    );
  }

  if (
    operation.owner === "semantic" &&
    operation.mayMutateDeterministicState
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "semantic harness operations cannot mutate deterministic state",
    );
  }

  if (
    operation.owner === "deterministic" &&
    operation.mayMutateSemanticState
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "deterministic harness operations cannot mutate semantic state",
    );
  }

  if (
    (operation.mayMutateDeterministicState ||
      operation.mayMutateSemanticState) &&
    (!operation.requiresWriterLease ||
      !operation.requiresBaseCompareAndSwap)
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "mutating harness operations require writer coordination and base compare-and-swap",
    );
  }
}

function assertProtocol(
  protocol: ExternalHarnessProtocol,
): Readonly<Record<string, ExternalHarnessOperationContract>> {
  if (
    protocol.protocolVersion !==
    EXTERNAL_HARNESS_PROTOCOL_VERSION
  ) {
    unsupported(
      "external harness protocol version",
      protocol.protocolVersion,
      EXTERNAL_HARNESS_PROTOCOL_VERSION,
    );
  }

  if (
    protocol.languageNeutral !== true ||
    protocol.bootstrap.unsupportedVersionAction !==
      "refuse-mutation" ||
    protocol.producerNeutrality
      .browserAndHarnessEqualParticipants !== true ||
    protocol.producerNeutrality
      .acceptedAuthorityDependsOnProducerIdentity !== false ||
    protocol.producerNeutrality
      .specialForeignRecordNamespaceRequired !== false ||
    protocol.producerNeutrality.browserSpecialImportRequired !==
      false ||
    protocol.producerNeutrality.producerIdentityIsProvenanceOnly !==
      true ||
    protocol.recognition
      .harnessProducedAcceptedStateUsesOrdinarySchema !== true ||
    protocol.recognition
      .harnessProducedAcceptedStateUsesOrdinaryPaths !== true ||
    protocol.recognition
      .browserMustRecognizeWithoutForeignRecordBranch !== true
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "external harness producer-neutrality/recognition invariants are invalid",
    );
  }

  if (
    protocol.semanticWrite.schemaVersion !==
      SEMANTIC_SCHEMA_VERSION ||
    protocol.semanticWrite
      .exactRevisionAndFingerprintRequired !== true ||
    protocol.semanticWrite
      .acceptedRawHashComesFromDeterministicState !== true ||
    protocol.semanticWrite.postWriteReadbackRequired !== true
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "external harness semantic-write invariants are invalid",
    );
  }

  const expected = new Set<string>(
    EXTERNAL_HARNESS_OPERATION_IDS,
  );
  const operations: Record<
    string,
    ExternalHarnessOperationContract
  > = {};

  for (const operation of protocol.operations) {
    if (!expected.has(operation.id)) {
      throw new ExternalHarnessBootstrapError(
        "INVALID_PROTOCOL",
        "external harness protocol contains an unknown operation: " +
          operation.id,
      );
    }
    if (operations[operation.id] !== undefined) {
      throw new ExternalHarnessBootstrapError(
        "INVALID_PROTOCOL",
        "external harness protocol contains duplicate operation: " +
          operation.id,
      );
    }
    assertOperationContract(operation);
    operations[operation.id] = operation;
  }

  for (const id of expected) {
    if (operations[id] === undefined) {
      throw new ExternalHarnessBootstrapError(
        "INVALID_PROTOCOL",
        "external harness protocol is missing operation: " + id,
      );
    }
  }

  return Object.freeze(operations);
}

export async function bootstrapExternalHarness(
  reader: ExternalHarnessArtifactReader,
): Promise<ExternalHarnessBootstrapView> {
  const contractPath = "Archive System/archive-contract.json";
  const schemaPath = "Archive System/archive-schema.json";

  const [contractText, schemaText, protocolText] =
    await Promise.all([
      requiredText(reader, contractPath),
      requiredText(reader, schemaPath),
      requiredText(reader, EXTERNAL_HARNESS_PROTOCOL_PATH),
    ]);

  const contract = parseJson<ParsedArchiveContract>(
    contractText,
    contractPath,
  );
  const schema = parseJson<ParsedArchiveSchema>(
    schemaText,
    schemaPath,
  );
  const protocol = parseJson<ExternalHarnessProtocol>(
    protocolText,
    EXTERNAL_HARNESS_PROTOCOL_PATH,
  );

  if (
    contract.contractVersion !== ARCHIVE_CONTRACT_VERSION
  ) {
    unsupported(
      "archive contract version",
      contract.contractVersion,
      ARCHIVE_CONTRACT_VERSION,
    );
  }
  if (
    contract.archiveSchemaVersion !==
      ARCHIVE_SCHEMA_CATALOG_VERSION
  ) {
    unsupported(
      "archive schema catalog version",
      contract.archiveSchemaVersion,
      ARCHIVE_SCHEMA_CATALOG_VERSION,
    );
  }
  if (
    contract.semanticSchemaVersion !== SEMANTIC_SCHEMA_VERSION
  ) {
    unsupported(
      "semantic schema version",
      contract.semanticSchemaVersion,
      SEMANTIC_SCHEMA_VERSION,
    );
  }
  if (
    contract.authority?.producerNeutralAcceptance !== true
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "archive contract does not declare producer-neutral acceptance",
    );
  }
  if (
    contract.externalHarness?.protocolVersion !==
      EXTERNAL_HARNESS_PROTOCOL_VERSION ||
    contract.externalHarness?.protocolPath !==
      EXTERNAL_HARNESS_PROTOCOL_PATH ||
    contract.externalHarness?.protocolSchemaPath !==
      EXTERNAL_HARNESS_PROTOCOL_SCHEMA_PATH ||
    contract.externalHarness?.languageNeutral !== true ||
    contract.externalHarness?.equalContractParticipant !== true ||
    contract.externalHarness?.specialForeignRecordBranchRequired !==
      false ||
    contract.externalHarness
      ?.independentInteroperabilityQualificationRequired !== true
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "archive contract does not bind the canonical producer-neutral external harness protocol",
    );
  }

  if (
    schema.schemaCatalogVersion !==
      ARCHIVE_SCHEMA_CATALOG_VERSION
  ) {
    unsupported(
      "archive schema catalog version",
      schema.schemaCatalogVersion,
      ARCHIVE_SCHEMA_CATALOG_VERSION,
    );
  }
  if (schema.contractVersion !== ARCHIVE_CONTRACT_VERSION) {
    unsupported(
      "archive schema contract version",
      schema.contractVersion,
      ARCHIVE_CONTRACT_VERSION,
    );
  }
  if (
    schema.externalHarnessProtocol !==
      EXTERNAL_HARNESS_PROTOCOL_PATH
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "archive schema catalog does not point to the canonical external harness protocol",
    );
  }

  if (
    schema.canonicalIndexPath !==
    CANONICAL_ARCHIVE_INDEX_PATH
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "archive schema catalog does not declare the canonical Archive Index path",
    );
  }

  const deterministicOwner =
    contract.authority?.deterministicOwner;
  const semanticOwner =
    contract.authority?.semanticOwner;
  if (
    typeof deterministicOwner !== "string" ||
    deterministicOwner.trim().length === 0 ||
    typeof semanticOwner !== "string" ||
    semanticOwner.trim().length === 0
  ) {
    throw new ExternalHarnessBootstrapError(
      "INVALID_PROTOCOL",
      "archive contract authority owners must be non-empty strings",
    );
  }

  const operations = assertProtocol(protocol);

  for (const path of protocol.bootstrap.requiredArtifacts) {
    await requiredText(reader, path);
  }

  return Object.freeze({
    contractVersion: ARCHIVE_CONTRACT_VERSION,
    schemaCatalogVersion: ARCHIVE_SCHEMA_CATALOG_VERSION,
    semanticSchemaVersion: SEMANTIC_SCHEMA_VERSION,
    protocolVersion: EXTERNAL_HARNESS_PROTOCOL_VERSION,
    canonicalIndexPath:
      CANONICAL_ARCHIVE_INDEX_PATH,
    deterministicOwner,
    semanticOwner,
    operations,
    requiredBootstrapArtifacts:
      protocol.bootstrap.requiredArtifacts,
    dynamicAuthorityPaths:
      protocol.bootstrap.dynamicAuthorityPaths,
  });
}
