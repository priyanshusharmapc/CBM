import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { OUTPUT_FORMAT_VERSION } from "../../src/domain/output-format-version.js";

import {
  ARCHIVE_CONTRACT,
  REQUIRED_ARCHIVE_SYSTEM_PATHS,
  SOURCE_REGISTER_ENTRIES,
  buildArchiveSystemArtifacts,
} from "../../src/interop/archive-system/index.js";
import {
  CONVERSATION_ATTACHMENT_PREFIX,
  CURRENT_CONVERSATION_FILENAMES,
  LEGACY_CONVERSATION_ATTACHMENT_PREFIX,
} from "../../src/archive/path-planner.js";
import {
  OFFLINE_READER_CONVERSATION_DIRECTORY,
  OFFLINE_READER_DIRECTORY,
  OFFLINE_READER_INDEX_PATH,
} from "../../src/render/offline-reader.js";
import {
  SETTINGS_GROUPS,
  SETTINGS_SCHEMA_VERSION,
  SETTING_DEFINITIONS,
  SETTING_IDS,
} from "../../src/settings/settings-schema.js";
import {
  CURRENT_LIVE_ACQUISITION_RELEASE_GATE,
} from "../../src/compliance/live-acquisition.js";
import {
  SETTINGS_STORAGE_KEY,
} from "../../src/settings/settings-store.js";

interface FreshHarnessView {
  readonly purpose: string;
  readonly acceptedArchiveAuthority: readonly string[];
  readonly deterministicOwner: string;
  readonly semanticOwner: string;
  readonly semanticLevels: readonly string[];
  readonly semanticWorkStates: readonly string[];
  readonly liveAcquisitionEnabled: boolean;
  readonly requiredArchiveSystemPaths: readonly string[];
}

function bootstrapFreshHarness(
  artifacts: ReturnType<typeof buildArchiveSystemArtifacts>,
): FreshHarnessView {
  const byPath = new Map(artifacts.map((artifact) => [artifact.path, artifact]));

  const startHere = byPath.get("Archive System/START HERE.md");
  if (!startHere) {
    throw new Error("START HERE is missing");
  }

  const machineContract = byPath.get("Archive System/archive-contract.json");
  if (!machineContract) {
    throw new Error("archive-contract.json is missing");
  }

  const parsed = JSON.parse(machineContract.content) as {
    purpose: string;
    authority: {
      acceptedArchiveAuthority: string[];
      deterministicOwner: string;
      semanticOwner: string;
    };
    semantic: {
      levels: string[];
      workStates: string[];
    };
    liveAcquisition: {
      enabled: boolean;
    };
    requiredArchiveSystemPaths: string[];
  };

  for (const path of parsed.requiredArchiveSystemPaths) {
    if (!byPath.has(path)) {
      throw new Error(`Fresh harness could not resolve required path: ${path}`);
    }
  }

  expect(startHere.content).toContain("archive-contract.json");
  expect(startHere.content).toContain("R0-R4");
  expect(startHere.content).toContain("Never use LLM judgment");

  return {
    purpose: parsed.purpose,
    acceptedArchiveAuthority: parsed.authority.acceptedArchiveAuthority,
    deterministicOwner: parsed.authority.deterministicOwner,
    semanticOwner: parsed.authority.semanticOwner,
    semanticLevels: parsed.semantic.levels,
    semanticWorkStates: parsed.semantic.workStates,
    liveAcquisitionEnabled: parsed.liveAcquisition.enabled,
    requiredArchiveSystemPaths: parsed.requiredArchiveSystemPaths,
  };
}

describe("T002 self-describing Archive System", () => {
  it("generates the exact deterministic required artifact set", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const paths = artifacts.map((artifact) => artifact.path);

    expect(artifacts).toHaveLength(REQUIRED_ARCHIVE_SYSTEM_PATHS.length);
    expect(new Set(paths).size).toBe(REQUIRED_ARCHIVE_SYSTEM_PATHS.length);
    expect(paths).toEqual([...paths].sort((a, b) => a.localeCompare(b)));
    expect(new Set(paths)).toEqual(new Set(REQUIRED_ARCHIVE_SYSTEM_PATHS));

    for (const artifact of artifacts) {
      expect(artifact.path.startsWith("Archive System/")).toBe(true);
      expect(artifact.content.endsWith("\n")).toBe(true);
    }
  });

  it("lets a fresh harness recover authority, ownership, semantic, and safety basics without chat context", () => {
    const harness = bootstrapFreshHarness(buildArchiveSystemArtifacts());

    expect(harness.purpose).toContain("producer-neutral archive contract");
    expect(harness.acceptedArchiveAuthority).toContain(
      "Index/Archive Index.sqlite for index/state relationships",
    );
    expect(harness.deterministicOwner).toContain("deterministic producer");
    expect(harness.semanticOwner).toContain("authorized external harness");
    expect(harness.semanticLevels).toEqual(["R0", "R1", "R2", "R3", "R4"]);
    expect(harness.semanticWorkStates).toEqual([
      "MISSING",
      "PENDING",
      "CLAIMED",
      "CURRENT",
      "STALE",
      "FAILED",
      "BLOCKED",
    ]);
    expect(harness.liveAcquisitionEnabled).toBe(true);
    expect(harness.requiredArchiveSystemPaths).toHaveLength(REQUIRED_ARCHIVE_SYSTEM_PATHS.length);
  });

  it("keeps machine contract ownership and safe-write rules explicit", () => {
    expect(ARCHIVE_CONTRACT.authority.browserPrivateState).toBe(
      "non-authoritative",
    );
    expect(ARCHIVE_CONTRACT.authority.producerNeutralAcceptance).toBe(true);
    expect(ARCHIVE_CONTRACT.safeWrite.stagingBeforePromotion).toBe(true);
    expect(
      ARCHIVE_CONTRACT.safeWrite.preservePriorAcceptedStateUntilCommit,
    ).toBe(true);
    expect(ARCHIVE_CONTRACT.safeWrite.independentVerificationRequired).toBe(
      true,
    );
    expect(ARCHIVE_CONTRACT.safeWrite.deterministicAcceptanceOnly).toBe(true);
    expect(
      ARCHIVE_CONTRACT.safeWrite.acceptedBaseHashCompareAndSwapRequired,
    ).toBe(true);
    expect(ARCHIVE_CONTRACT.liveAcquisition).toEqual({
      implementationTask: "T026",
      enabled: true,
      releaseStatus: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      complianceGated: true,
      permissionMintingAvailable: true,
      currentReleaseBasisPresent: false,
      ownerDirectiveReference:
        "Drive:1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w",
      userRunRequired: true,
      ownerAuthorizationRequiredForPersonalQualification:
        true,
      personalChatGPTAccountQualificationAllowed: true,
      defaultCiLiveProviderRequestsAllowed: false,
      officialExportManualSyntheticPathsRequireLiveAcquisition:
        false,
      authenticationBypassAllowed: false,
      captchaBypassAllowed: false,
      rateLimitBypassAllowed: false,
      antiAbuseBypassAllowed: false,
      protectiveMeasureBypassAllowed: false,
    });
  });


  it("publishes T007 observation and outcome ledger semantics to a fresh harness", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const contract = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Incremental Safety and Revision Contract.md",
    );

    expect(contract).toBeDefined();
    expect(contract?.content).toContain("sync_check_count");
    expect(contract?.content).toContain("accepted_revision_number");
    expect(contract?.content).toContain("increment_count");
    expect(contract?.content).toContain("repair_count");
    expect(contract?.content).toContain("rejected_candidate_count");
    expect(contract?.content).toContain(
      "unchanged check never increments accepted revision or increment counters",
    );
    expect(contract?.content).toContain("COMMITTED conversation transaction");
    expect(contract?.content).toContain("change_ledger");
    expect(contract?.content).toContain("reconstructable after normal SQLite export/reload");
  });


  it("publishes T008 three-accepted-Raw retention and delayed-pruning semantics", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const contract = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Incremental Safety and Revision Contract.md",
    );
    const recovery = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Verification Recovery and Collision Guide.md",
    );

    expect(contract).toBeDefined();
    expect(contract?.content).toContain(
      "Revisions/Revision <NNNN>/Raw Conversation.json",
    );
    expect(contract?.content).toContain(
      "Revisions/Rejected Candidates/",
    );
    expect(contract?.content).toContain(
      "extra safe history",
    );
    expect(contract?.content).toContain(
      "revision 5 prunes Raw revision 2",
    );
    expect(contract?.content).toContain(
      "committed semantic-work cue",
    );
    expect(contract?.content).toContain(
      "canonical SQLite revision-ledger metadata remain",
    );
    expect(recovery).toBeDefined();
    expect(recovery?.content).toContain(
      "materializes and verifies the prior accepted Raw",
    );
    expect(recovery?.content).toContain(
      "after COMMITTED safely removes obsolete replacement",
    );
  });

  it("publishes T009 immutable attachment and optional physical-dedup semantics", () => {
    expect(ARCHIVE_CONTRACT.attachments).toEqual({
      providerIdPreferred: true,
      conversationRevisionChain: false,
      sameNameDifferentProviderIdsDistinct: true,
      sameProviderIdReusedAcrossRevisions: true,
      sameProviderIdHashDriftIsIntegrityAnomaly: true,
      missingLaterRetrievalDeletesAcceptedBytes: false,
      physicalDeduplicationOptional: true,
      physicalDeduplicationKey: "sha256",
      contentAddressedRoot: "Asset Store/SHA-256/",
      fallbackIdentitySourceBound: true,
      signedOrTransientUrlsInIdentity: false,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const incremental = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Incremental Safety and Revision Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );

    expect(incremental?.content).toContain(
      "same provider ID may be reused across accepted conversation revisions",
    );
    expect(incremental?.content).toContain(
      "Missing later retrieval never deletes previously accepted bytes",
    );
    expect(incremental?.content).toContain(
      "Same-ID hash/byte drift is an integrity anomaly",
    );
    expect(incremental?.content).toContain(
      "Asset Store/SHA-256/",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      attachments?: typeof ARCHIVE_CONTRACT.attachments;
    };
    expect(parsed.attachments).toEqual(
      ARCHIVE_CONTRACT.attachments,
    );
  });

  it("publishes T010 optional streaming Zip64 and split-volume package semantics", () => {
    expect(ARCHIVE_CONTRACT.packaging).toEqual({
      enabledByDefault: false,
      canonicalArchiveAuthority: false,
      library: "@zip.js/zip.js",
      streamingRequired: true,
      zip64Capable: true,
      splitVolumesSupported: true,
      defaultMaxVolumeBytes: 2147483648,
      manifestRequired: true,
      manifestIncludesArchiveGeneration: true,
      manifestIncludesPartSizeAndSha256: true,
      failureCanInvalidateCanonicalArchive: false,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    expect(human?.content).toContain(
      "ZIP/package output is an explicit derived action and is off by default",
    );
    expect(human?.content).toContain(
      "package-manifest.json",
    );
    expect(human?.content).toContain(
      "SplitDataReader",
    );
    expect(human?.content).toContain(
      "cannot change canonical archive files or SQLite accepted state",
    );
  });

  it("publishes T012 revision-bound semantic work and guarded-write semantics", () => {
    expect(ARCHIVE_CONTRACT.semantic).toEqual({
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
      historicalRevisionSemanticsRetained: true,
      semanticLagIncrementsRequired: true,
      deterministicFieldsWritableBySemanticProducer: false,
      postWriteReadbackRequired: true,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const guide = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/R0-R4 Semantic Guide.md",
    );
    const binding = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Derivation and Source Binding.md",
    );
    const writeSchema = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/schemas/semantic-write.schema.json",
    );

    expect(guide?.content).toContain(
      "semantic_lag_increments",
    );
    expect(guide?.content).toContain(
      "LAGGING is a deterministic read projection",
    );
    expect(binding?.content).toContain(
      "deterministic fields are modified or even supplied",
    );
    expect(binding?.content).toContain(
      "post-write readback",
    );

    const schema = JSON.parse(writeSchema?.content ?? "{}") as {
      properties?: {
        levels?: { required?: string[]; additionalProperties?: boolean };
        provenance?: { required?: string[]; additionalProperties?: boolean };
      };
    };
    expect(schema.properties?.levels?.required).toEqual([
      "R0",
      "R1",
      "R2",
      "R3",
      "R4",
    ]);
    expect(
      schema.properties?.levels?.additionalProperties,
    ).toBe(false);
    expect(schema.properties?.provenance?.required).toContain(
      "methodologyId",
    );
    expect(
      schema.properties?.provenance?.additionalProperties,
    ).toBe(false);
  });

  it("publishes T013 producer-neutral external harness operations and ordinary-state recognition", () => {
    expect(ARCHIVE_CONTRACT.externalHarness).toEqual({
      protocolVersion: "1.0.0",
      protocolPath: "Archive System/external-harness-protocol.json",
      protocolSchemaPath:
        "Archive System/schemas/external-harness-protocol.schema.json",
      languageNeutral: true,
      equalContractParticipant: true,
      specialForeignRecordBranchRequired: false,
      independentInteroperabilityQualificationRequired: true,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const protocolArtifact = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/external-harness-protocol.json",
    );
    const protocolSchema = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/schemas/external-harness-protocol.schema.json",
    );
    const human = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Harness Read Write Protocol.md",
    );

    expect(protocolArtifact).toBeDefined();
    expect(protocolSchema).toBeDefined();
    expect(human).toBeDefined();

    const protocol = JSON.parse(
      protocolArtifact?.content ?? "{}",
    ) as {
      protocolVersion?: string;
      languageNeutral?: boolean;
      producerNeutrality?: {
        browserAndHarnessEqualParticipants?: boolean;
        acceptedAuthorityDependsOnProducerIdentity?: boolean;
        specialForeignRecordNamespaceRequired?: boolean;
        browserSpecialImportRequired?: boolean;
        producerIdentityIsProvenanceOnly?: boolean;
      };
      operations?: Array<{
        id: string;
        owner: string;
        requiresWriterLease: boolean;
        requiresBaseCompareAndSwap: boolean;
        mayMutateDeterministicState: boolean;
        mayMutateSemanticState: boolean;
      }>;
      recognition?: {
        harnessProducedAcceptedStateUsesOrdinarySchema?: boolean;
        harnessProducedAcceptedStateUsesOrdinaryPaths?: boolean;
        browserMustRecognizeWithoutForeignRecordBranch?: boolean;
      };
    };

    expect(protocol.protocolVersion).toBe("1.0.0");
    expect(protocol.languageNeutral).toBe(true);
    expect(protocol.producerNeutrality).toEqual({
      browserAndHarnessEqualParticipants: true,
      acceptedAuthorityDependsOnProducerIdentity: false,
      specialForeignRecordNamespaceRequired: false,
      browserSpecialImportRequired: false,
      producerIdentityIsProvenanceOnly: true,
    });
    expect(
      protocol.operations?.map((operation) => operation.id),
    ).toEqual([
      "validate-archive",
      "render-deterministic",
      "plan-path",
      "resolve-collision",
      "update-index",
      "update-integrity",
      "write-semantic",
      "verify-output",
    ]);
    expect(
      protocol.operations
        ?.filter(
          (operation) =>
            operation.mayMutateDeterministicState ||
            operation.mayMutateSemanticState,
        )
        .every(
          (operation) =>
            operation.requiresWriterLease &&
            operation.requiresBaseCompareAndSwap,
        ),
    ).toBe(true);
    expect(protocol.recognition).toEqual({
      harnessProducedAcceptedStateUsesOrdinarySchema: true,
      harnessProducedAcceptedStateUsesOrdinaryPaths: true,
      browserMustRecognizeWithoutForeignRecordBranch: true,
    });
    expect(human?.content).toContain(
      "external-harness-protocol.json",
    );
    expect(human?.content).toContain(
      "Producer identity is provenance only",
    );
    expect(human?.content).toContain(
      "without a foreign-record namespace",
    );
  });

  it("publishes T014 supported inventory scope and Library exclusion", () => {
    expect(ARCHIVE_CONTRACT.inventory).toEqual({
      supportedConversationScopes: [
        "general",
        "projects",
        "starred",
        "archived",
      ],
      overlappingScopesAllowed: true,
      deduplicateByCanonicalIdentity: true,
      scopeMembershipIsIdentity: false,
      projectMetadataSupported: true,
      projectSourcesSupported: true,
      conversationAttachmentsSupported: true,
      attachmentIdentityUsesT009LogicalAsset: true,
      libraryEnabled: false,
      disabledScopeHandling: "exclude-and-report",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );

    expect(human?.content).toContain(
      "Supported conversation scan scopes are General, Projects, Starred, and Archived",
    );
    expect(human?.content).toContain(
      "Scope membership is not identity",
    );
    expect(human?.content).toContain(
      "Library observations are excluded and reported as LIBRARY_DISABLED",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      inventory?: typeof ARCHIVE_CONTRACT.inventory;
    };
    expect(parsed.inventory).toEqual(ARCHIVE_CONTRACT.inventory);
  });

  it("publishes T015 normalized rich-content and fail-safe unknown-content rules", () => {
    expect(ARCHIVE_CONTRACT.normalizedContent).toEqual({
      canonicalFilename: "Normalized Conversation.json",
      implementationTask: "T015",
      blockKinds: [
        "text",
        "code",
        "execution-output",
        "file-attachment",
        "image",
        "audio-transcription",
        "video-realtime-media-reference",
        "citation-reference",
        "search-source-group",
        "tool-call",
        "tool-result",
        "artifact",
        "deep-research",
        "reasoning-summary",
        "unknown",
      ],
      nonMessageObjectsExplicit: true,
      unresolvedCitationDiagnosticRequired: true,
      unknownProviderContentPolicy:
        "preserve-raw-or-fail-conservatively",
      sourceExtrasPreserved: true,
      privateChainOfThoughtTargeted: false,
      providerExposedReasoningSummaryAllowed: true,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const schemaCatalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Normalized Conversation.json",
    );
    expect(human?.content).toContain(
      "non-message objects remain explicit",
    );
    expect(human?.content).toContain(
      "never fabricates a destination",
    );
    expect(human?.content).toContain(
      "Hidden/private chain-of-thought is not",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      normalizedContent?: typeof ARCHIVE_CONTRACT.normalizedContent;
    };
    expect(parsed.normalizedContent).toEqual(
      ARCHIVE_CONTRACT.normalizedContent,
    );

    const catalog = JSON.parse(
      schemaCatalog?.content ?? "{}",
    ) as {
      normalizedContent?: {
        implementationTask?: string;
        hiddenPrivateChainOfThoughtTargeted?: boolean;
      };
    };
    expect(catalog.normalizedContent).toMatchObject({
      implementationTask: "T015",
      hiddenPrivateChainOfThoughtTargeted: false,
    });
  });

  it("publishes T016 bounded no-network official-export ingestion rules", () => {
    expect(ARCHIVE_CONTRACT.officialExportIngestion).toEqual({
      implementationTask: "T016",
      acceptedInputKinds: [
        "zip",
        "extracted-folder",
        "conversations-json",
      ],
      conversationJsonKinds: [
        "conversations.json",
        "numbered-conversation-json",
      ],
      boundedEntryReadingRequired: true,
      zipRandomAccessRequired: true,
      inputFingerprintSha256Required: true,
      fullMappingBranchesPreserved: true,
      unknownSourceEvidencePreserved: true,
      relatedAssetCatalogPreserved: true,
      eagerFullArchiveExtractionAllowed: false,
      providerNetworkRequestsAllowed: false,
      sourceNeutralCandidateRequired: true,
      sameCanonicalVerifierBoundaryRequired: true,
      formalTrustClassificationOwner: "T017",
      deterministicAcceptanceDecisionOwner: "T018",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const schemaCatalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Official OpenAI export ingestion",
    );
    expect(human?.content).toContain(
      "performs no provider network request",
    );
    expect(human?.content).toContain(
      "all reachable and orphaned message-bearing nodes",
    );
    expect(human?.content).toContain(
      "source trust owns that classification",
    );
    expect(human?.content).toContain(
      "candidate comparison separately owns deterministic candidate acceptance",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      officialExportIngestion?:
        typeof ARCHIVE_CONTRACT.officialExportIngestion;
    };
    expect(parsed.officialExportIngestion).toEqual(
      ARCHIVE_CONTRACT.officialExportIngestion,
    );

    const catalog = JSON.parse(
      schemaCatalog?.content ?? "{}",
    ) as {
      officialExportIngestion?: {
        implementationTask?: string;
        providerNetworkRequestsAllowed?: boolean;
        sourceNeutralCandidateRequired?: boolean;
      };
    };
    expect(catalog.officialExportIngestion).toMatchObject({
      implementationTask: "T016",
      providerNetworkRequestsAllowed: false,
      sourceNeutralCandidateRequired: true,
    });
  });

  it("publishes T017 source trust, completeness, and recovery admission rules", () => {
    expect(ARCHIVE_CONTRACT.sourceTrust).toEqual({
      implementationTask: "T017",
      classes: [
        "structured-complete",
        "structured-partial",
        "dom-fallback",
        "manual-recovery",
        "unknown",
      ],
      completenessStates: [
        "COMPLETE",
        "PARTIAL",
        "UNKNOWN",
      ],
      rendererCanUpgradeSourceCompleteness: false,
      structuredCompleteRequiresParserTermination: true,
      structuredCompleteRequiresMappingClosure: true,
      structuredCompleteRequiresRequiredReferences: true,
      structuredCompleteRequiresCanonicalCandidateValidation: true,
      verifiedCompleteRequiresIndependentVerification: true,
      recoveryInputIsArchivalAuthorityByCaptureAlone: false,
      recoveryRequiresCanonicalCandidateValidation: true,
      recoveryRequiresIndependentVerification: true,
      recoveryAcceptedThroughOrdinaryPathOnly: true,
      unknownSourceEligibleForAcceptance: false,
      trustPersistenceTable: "ingest_sources",
      deterministicAcceptanceDecisionOwner: "T018",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const schemaCatalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Source trust, completeness, and recovery",
    );
    expect(human?.content).toContain(
      "A renderer cannot upgrade PARTIAL or UNKNOWN acquisition into COMPLETE",
    );
    expect(human?.content).toContain(
      "only makes the recovery input eligible to enter the ordinary candidate comparison deterministic acceptance path",
    );
    expect(human?.content).toContain(
      "Unknown sources remain UNKNOWN and are not eligible for acceptance",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      sourceTrust?: typeof ARCHIVE_CONTRACT.sourceTrust;
    };
    expect(parsed.sourceTrust).toEqual(
      ARCHIVE_CONTRACT.sourceTrust,
    );

    const catalog = JSON.parse(
      schemaCatalog?.content ?? "{}",
    ) as {
      sourceTrust?: {
        implementationTask?: string;
        persistenceTable?: string;
        recoveryAcceptedThroughOrdinaryPathOnly?: boolean;
        deterministicAcceptanceDecisionOwner?: string;
      };
    };
    expect(catalog.sourceTrust).toMatchObject({
      implementationTask: "T017",
      persistenceTable: "ingest_sources",
      recoveryAcceptedThroughOrdinaryPathOnly: true,
      deterministicAcceptanceDecisionOwner: "T018",
    });
  });

  it("publishes T018 deterministic comparison and anti-downgrade rules", () => {
    expect(ARCHIVE_CONTRACT.candidateComparison).toEqual({
      implementationTask: "T018",
      classes: [
        "identical",
        "strict-continuation",
        "safe-enrichment",
        "valid-repair",
        "stale-truncated",
        "wrong-identity",
        "divergent",
        "uncertain",
      ],
      replacementEligibleClasses: [
        "strict-continuation",
        "safe-enrichment",
        "valid-repair",
      ],
      identicalCreatesRevision: false,
      acceptedStateIsInformationLowerBound: true,
      remoteDisappearanceDeletesAcceptedLocalState: false,
      canonicalIdentityRequired: true,
      deterministicHashFingerprintEvidenceRequired: true,
      timestampOrCursorAloneCanProveSkipOrReplacement: false,
      sourceQualityDowngradeCanReplaceAcceptedState: false,
      incompleteDiscoveryCanReplaceAcceptedState: false,
      llmSemanticJudgmentAllowed: false,
      transactionPromotionOwner: "T006",
      revisionLedgerOwner: "T007",
      sourceTrustOwner: "T017",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const schemaCatalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "candidate comparison deterministic candidate classes are",
    );
    expect(human?.content).toContain(
      "Timestamps and cursors may optimize discovery",
    );
    expect(human?.content).toContain(
      "Remote disappearance never means local deletion",
    );
    expect(human?.content).toContain(
      "No LLM semantic judgment participates",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      candidateComparison?:
        typeof ARCHIVE_CONTRACT.candidateComparison;
    };
    expect(parsed.candidateComparison).toEqual(
      ARCHIVE_CONTRACT.candidateComparison,
    );

    const catalog = JSON.parse(
      schemaCatalog?.content ?? "{}",
    ) as {
      candidateComparison?: {
        implementationTask?: string;
        acceptedStateIsInformationLowerBound?: boolean;
        remoteDisappearanceDeletesAcceptedLocalState?: boolean;
        timestampOrCursorAloneCanProveSafety?: boolean;
        llmSemanticJudgmentAllowed?: boolean;
      };
    };
    expect(catalog.candidateComparison).toMatchObject({
      implementationTask: "T018",
      acceptedStateIsInformationLowerBound: true,
      remoteDisappearanceDeletesAcceptedLocalState: false,
      timestampOrCursorAloneCanProveSafety: false,
      llmSemanticJudgmentAllowed: false,
    });
  });

  it("publishes T019 pagination progress and termination proof rules", () => {
    expect(ARCHIVE_CONTRACT.paginationProof).toEqual({
      implementationTask: "T019",
      proofStates: [
        "ACTIVE",
        "COMPLETE",
        "INCOMPLETE",
      ],
      completeRequiresExplicitTerminalCursor: true,
      tracksPagesBytesItemsAndNewItems: true,
      opaqueCursorCycleDetectionRequired: true,
      cursorChainContinuityRequired: true,
      nonProgressIsIncomplete: true,
      malformedPageIsIncomplete: true,
      exhaustedPageBoundIsIncomplete: true,
      exhaustedByteBoundIsIncomplete: true,
      uncertainTerminationIsIncomplete: true,
      abortedPaginationIsIncomplete: true,
      rawCursorPersistenceRequired: false,
      structuredCompleteConsumer: "T017",
      antiDowngradeConsumer: "T018",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Pagination progress and termination proof",
    );
    expect(human?.content).toContain(
      "A pagination chain is COMPLETE only after an explicit terminal cursor is observed",
    );
    expect(human?.content).toContain(
      "A changing cursor alone is never proof of progress or completion",
    );
    expect(human?.content).toContain(
      "An INCOMPLETE pagination proof cannot support source trust structured-complete status",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      paginationProof?: typeof ARCHIVE_CONTRACT.paginationProof;
    };
    expect(parsed.paginationProof).toEqual(
      ARCHIVE_CONTRACT.paginationProof,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      paginationProof?: {
        implementationTask?: string;
        incompleteReasons?: string[];
        rawCursorPersistenceRequired?: boolean;
      };
    };
    expect(schemaCatalog.paginationProof).toMatchObject({
      implementationTask: "T019",
      rawCursorPersistenceRequired: false,
    });
    expect(
      schemaCatalog.paginationProof?.incompleteReasons,
    ).toEqual([
      "REPEATED_CURSOR",
      "CURSOR_CHAIN_MISMATCH",
      "NON_PROGRESS",
      "MALFORMED_PAGE",
      "PAGE_BOUND_EXHAUSTED",
      "BYTE_BOUND_EXHAUSTED",
      "UNCERTAIN_TERMINATION",
      "ABORTED",
    ]);
  });

  it("publishes T020 durable problem-history and mobile-hypothesis boundaries", () => {
    expect(ARCHIVE_CONTRACT.problemRegistry).toEqual({
      implementationTask: "T020",
      persistenceTable: "problems",
      durableCrossRunHistoryRequired: true,
      deterministicProblemIdentityRequired: true,
      occurrenceHistoryAppendOnly: true,
      recoveryHistoryAppendOnly: true,
      recoveredStateErasesPriorHttp5xxHistory: false,
      laterFailureReopensCurrentStateWithoutErasingRecovery: true,
      preservesConversationTitleAndProjectContext: true,
      preservesFirstAndLastOccurrence: true,
      preservesAttemptsAndRunsAffected: true,
      preservesArchivePathAndRecoveryProvenance: true,
      sourceIdentitySurvivesMissingForeignKeyTarget: true,
      mobileRecoveryObservationAuthority:
        "empirical-hypothesis-only",
      mobileSpoofingAllowed: false,
      privateProtocolEmulationAllowed: false,
      mobileObservationCanUpgradeSourceCompleteness: false,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/Verification Recovery and Collision Guide.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Durable problem registry",
    );
    expect(human?.content).toContain(
      "RECOVERED and disables retry eligibility, but it does not erase prior HTTP 5xx occurrences",
    );
    expect(human?.content).toContain(
      "recorded only as an empirical hypothesis",
    );
    expect(human?.content).toContain(
      "does not authorize private-protocol emulation",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      problemRegistry?: typeof ARCHIVE_CONTRACT.problemRegistry;
    };
    expect(parsed.problemRegistry).toEqual(
      ARCHIVE_CONTRACT.problemRegistry,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      problemRegistry?: {
        implementationTask?: string;
        persistenceTable?: string;
        recoveryHistoryAppendOnly?: boolean;
        mobileRecoveryObservationAuthority?: string;
      };
    };
    expect(schemaCatalog.problemRegistry).toMatchObject({
      implementationTask: "T020",
      persistenceTable: "problems",
      recoveryHistoryAppendOnly: true,
      mobileRecoveryObservationAuthority:
        "empirical-hypothesis-only",
    });
  });

  it("publishes T021 one-engine workflow orchestration rules", () => {
    expect(ARCHIVE_CONTRACT.workflowOrchestration).toEqual({
      implementationTask: "T021",
      modes: [
        "full-export",
        "incremental-sync",
        "current-thread",
        "recovery",
      ],
      oneCanonicalObjectEngineRequired: true,
      canonicalArchiveAuthority:
        "canonical-filesystem-and-index",
      inventoryOwner: "T014",
      comparisonOwner: "T018",
      transactionOwner: "T006",
      requiredOutputRolesSharedAcrossModes: true,
      independentVerificationRequiredAcrossModes: true,
      modeSpecificArchiveAuthorityAllowed: false,
      currentThreadReducedQualityAllowed: false,
      recoveryBypassesOrdinaryAcceptancePath: false,
      filesystemFirstRecoverySelectionAllowed: true,
      perConversationCommitIsolationRequired: true,
      finalCompletionAuthority: "T030",
      workflowCanDeclareFinalCompletion: false,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Top-level workflow orchestration",
    );
    expect(human?.content).toContain(
      "mode adapters over one canonical conversation-object engine",
    );
    expect(human?.content).toContain(
      "Current Thread is a one-conversation selection over the same engine",
    );
    expect(human?.content).toContain(
      "Recovery may begin from filesystem-first conversation state",
    );
    expect(human?.content).toContain(
      "completion evaluation remains the authority for multi-axis terminal completion classification",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      workflowOrchestration?:
        typeof ARCHIVE_CONTRACT.workflowOrchestration;
    };
    expect(parsed.workflowOrchestration).toEqual(
      ARCHIVE_CONTRACT.workflowOrchestration,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      workflowOrchestration?: {
        implementationTask?: string;
        oneCanonicalObjectEngineRequired?: boolean;
        modeSpecificArchiveAuthorityAllowed?: boolean;
        currentThreadReducedQualityAllowed?: boolean;
        recoveryBypassesOrdinaryAcceptancePath?: boolean;
      };
    };
    expect(
      schemaCatalog.workflowOrchestration,
    ).toMatchObject({
      implementationTask: "T021",
      oneCanonicalObjectEngineRequired: true,
      modeSpecificArchiveAuthorityAllowed: false,
      currentThreadReducedQualityAllowed: false,
      recoveryBypassesOrdinaryAcceptancePath: false,
    });
  });

  it("publishes T057 bounded local-processing worker rules", () => {
    expect(ARCHIVE_CONTRACT.localProcessingWorkers).toEqual({
      implementationTask: "T057",
      defaultConcurrency: 2,
      maximumConcurrency: 4,
      configurableWithinBounds: true,
      workClasses: [
        "normalization",
        "hashing",
        "rendering",
        "asset-processing",
        "other-local",
      ],
      sqliteUsesDedicatedWorker: true,
      providerRequestsAllowed: false,
      remoteAcquisitionAllowed: false,
      transactionCommitAllowed: false,
      indexMutationAllowed: false,
      verificationAuthorityAllowed: false,
      acceptedArchiveAuthorityAllowed: false,
      cancellationPropagatesToTaskState: true,
      workerFailurePropagatesToTaskState: true,
      cancelledRunningWorkerIsTerminatedAndReplaced: true,
      resultsReturnToCanonicalCaller: true,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "The Plan default is exactly 2 local processing workers",
    );
    expect(human?.content).toContain(
      "User/configuration may select 1 through 4",
    );
    expect(human?.content).toContain(
      "The local-processing lane is distinct from the dedicated SQLite worker",
    );
    expect(human?.content).toContain(
      "Provider-facing requests and remote acquisition also never run inside this pool",
    );
    expect(human?.content).toContain(
      "Cancelling a running CPU task terminates that Worker and replaces it",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      localProcessingWorkers?:
        typeof ARCHIVE_CONTRACT.localProcessingWorkers;
    };
    expect(parsed.localProcessingWorkers).toEqual(
      ARCHIVE_CONTRACT.localProcessingWorkers,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      localProcessingWorkers?: {
        implementationTask?: string;
        defaultConcurrency?: number;
        maximumConcurrency?: number;
        sqliteUsesDedicatedWorker?: boolean;
        providerRequestsAllowed?: boolean;
        canonicalMutationAuthority?: boolean;
      };
    };
    expect(schemaCatalog.localProcessingWorkers).toEqual({
      implementationTask: "T057",
      defaultConcurrency: 2,
      maximumConcurrency: 4,
      workClasses: [
        "normalization",
        "hashing",
        "rendering",
        "asset-processing",
        "other-local",
      ],
      sqliteUsesDedicatedWorker: true,
      providerRequestsAllowed: false,
      remoteAcquisitionAllowed: false,
      canonicalMutationAuthority: false,
    });
  });

  it("publishes T022 manual Resume and no-auto-restart rules", () => {
    expect(ARCHIVE_CONTRACT.manualResume).toEqual({
      implementationTask: "T022",
      automaticResumeAllowed: false,
      scheduledAutomaticRemoteAcquisitionAllowed: false,
      startupOrReloadRemoteAdmissionAllowed: false,
      resumableStateDetectionIsReadOnly: true,
      explicitForegroundUserActionRequired: true,
      runLineagePreserved: true,
      localSafeStatePreserved: true,
      archiveHealthRequiredForAuthorization: true,
      authorizationIsRunBound: true,
      startupRemoteAdmission:
        "BLOCKED_UNTIL_EXPLICIT_USER_ACTION",
      authorizedRemoteAdmission:
        "EXPLICIT_FOREGROUND_USER_ACTION",
      remoteRequestSchedulerOwner: "T023",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Startup or reload never authorizes provider/remote acquisition",
    );
    expect(human?.content).toContain(
      "explicit foreground-user Resume interaction",
    );
    expect(human?.content).toContain(
      "Automatic remote Resume after browser/process restart is prohibited",
    );
    expect(human?.content).toContain(
      "request scheduling remains the owner of the central remote Request Scheduler",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      manualResume?: typeof ARCHIVE_CONTRACT.manualResume;
    };
    expect(parsed.manualResume).toEqual(
      ARCHIVE_CONTRACT.manualResume,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      manualResume?: {
        implementationTask?: string;
        startupRemoteAdmission?: string;
        explicitForegroundUserActionRequired?: boolean;
        automaticResumeAllowed?: boolean;
        scheduledAutomaticRemoteAcquisitionAllowed?: boolean;
        runLineagePreserved?: boolean;
        localSafeStatePreserved?: boolean;
        remoteRequestSchedulerOwner?: string;
      };
    };
    expect(schemaCatalog.manualResume).toEqual({
      implementationTask: "T022",
      startupRemoteAdmission:
        "BLOCKED_UNTIL_EXPLICIT_USER_ACTION",
      explicitForegroundUserActionRequired: true,
      automaticResumeAllowed: false,
      scheduledAutomaticRemoteAcquisitionAllowed: false,
      runLineagePreserved: true,
      localSafeStatePreserved: true,
      remoteRequestSchedulerOwner: "T023",
    });
  });

  it("publishes T023 central request admission and separate local-processing lane", () => {
    expect(ARCHIVE_CONTRACT.requestScheduler).toEqual({
      implementationTask: "T023",
      providerConcurrency: 1,
      allPermittedRemoteReadsRequireCentralAdmission: true,
      admissionContextRuntimeBranded: true,
      queueAndAdmissionInstrumentationRequired: true,
      runningCancellationHoldsSlotUntilExecutorSettles: true,
      localProcessingLaneOwner: "T057",
      localProcessingMayContinueWhileRemoteWaits: true,
      localProcessingCountsAgainstRemoteConcurrency: false,
      manualResumeAuthorizationOwner: "T022",
      spacingAndJitterOwner: "T024",
      cooldownAnd429Owner: "T025",
      liveAcquisitionEnabled:
        CURRENT_LIVE_ACQUISITION_RELEASE_GATE
          .implementationEnabled,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "single admission point for every permitted provider-facing",
    );
    expect(human?.content).toContain(
      "keeps the sole provider slot occupied until that executor actually settles",
    );
    expect(human?.content).toContain(
      "Local hashing/normalization/rendering-compatible work does not consume the remote provider slot",
    );
    expect(human?.content).toContain(
      "request timing owns minimum spacing, jitter, and phase-aware timeout/cancellation policy",
    );
    expect(human?.content).toContain(
      "retry and cooldown policy owns Retry-After interpretation, 429/global cooldown",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      requestScheduler?: typeof ARCHIVE_CONTRACT.requestScheduler;
    };
    expect(parsed.requestScheduler).toEqual(
      ARCHIVE_CONTRACT.requestScheduler,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      requestScheduler?: {
        implementationTask?: string;
        providerConcurrency?: number;
        allPermittedRemoteReadsRequireCentralAdmission?: boolean;
        runningCancellationHoldsSlotUntilExecutorSettles?: boolean;
        localProcessingLaneOwner?: string;
        localProcessingCountsAgainstRemoteConcurrency?: boolean;
        spacingAndJitterOwner?: string;
        cooldownAnd429Owner?: string;
        liveAcquisitionEnabled?: boolean;
      };
    };
    expect(schemaCatalog.requestScheduler).toEqual({
      implementationTask: "T023",
      providerConcurrency: 1,
      allPermittedRemoteReadsRequireCentralAdmission: true,
      queueAndAdmissionInstrumentationRequired: true,
      runningCancellationHoldsSlotUntilExecutorSettles: true,
      localProcessingLaneOwner: "T057",
      localProcessingCountsAgainstRemoteConcurrency: false,
      spacingAndJitterOwner: "T024",
      cooldownAnd429Owner: "T025",
      liveAcquisitionEnabled:
        CURRENT_LIVE_ACQUISITION_RELEASE_GATE
          .implementationEnabled,
    });
  });

  it("publishes T024 bounded pacing, deterministic jitter, adaptive slowdown, and finite phase timeouts", () => {
    expect(ARCHIVE_CONTRACT.requestTiming).toEqual({
      implementationTask: "T024",
      policyVersion: 1,
      minimumStartSpacingDefaultMs: 2000,
      jitterDefaultMaxMs: 1000,
      jitterDistribution: "uniform-integer-inclusive",
      deterministicInjectedRngRequired: true,
      phaseTimeoutDefaultsMs: {
        inventory: 90000,
        conversation: 180000,
        file: 300000,
      },
      finitePhaseTimeoutRequired: true,
      explicitCancellationRequired: true,
      callerTimeoutTerminalizesImmediately: true,
      physicalProviderSlotHeldUntilExecutorSettles: true,
      adaptiveSlowdownRequired: true,
      adaptiveSlowdownMaxLevel: 4,
      adaptiveSlowdownUnit: "minimum-start-spacing",
      settingsOwner: "T027",
      schedulerOwner: "T023",
      retryAndCooldownDeferred: false,
      retryAndCooldownOwners: ["T025"],
      liveAcquisitionEnabled:
        CURRENT_LIVE_ACQUISITION_RELEASE_GATE
          .implementationEnabled,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "2000 ms plus a uniformly selected integer jitter",
    );
    expect(human?.content).toContain(
      "Plan defaults are 90 seconds, 180 seconds, and 300 seconds",
    );
    expect(human?.content).toContain(
      "Timeout is terminal to the caller immediately",
    );
    expect(human?.content).toContain(
      "sole physical provider slot remains occupied until that executor actually settles",
    );
    expect(human?.content).toContain(
      "request timing does not interpret HTTP 429, Retry-After, or retry budgets",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      requestTiming?: typeof ARCHIVE_CONTRACT.requestTiming;
    };
    expect(parsed.requestTiming).toEqual(
      ARCHIVE_CONTRACT.requestTiming,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      requestTiming?: {
        implementationTask?: string;
        minimumStartSpacingDefaultMs?: number;
        jitterDefaultMaxMs?: number;
        finitePhaseTimeoutRequired?: boolean;
        adaptiveSlowdownRequired?: boolean;
        retryAndCooldownDeferred?: boolean;
        settingsOwner?: string;
        schedulerOwner?: string;
      };
    };
    expect(schemaCatalog.requestTiming).toMatchObject({
      implementationTask: "T024",
      minimumStartSpacingDefaultMs: 2000,
      jitterDefaultMaxMs: 1000,
      finitePhaseTimeoutRequired: true,
      adaptiveSlowdownRequired: true,
      retryAndCooldownDeferred: false,
      settingsOwner: "T027",
      schedulerOwner: "T023",
    });
  });

  it("publishes T026 owner-corrected live-acquisition boundary", () => {
    expect(ARCHIVE_CONTRACT.liveAcquisition).toMatchObject({
      implementationTask: "T026",
      enabled: true,
      releaseStatus: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      complianceGated: true,
      permissionMintingAvailable: true,
      currentReleaseBasisPresent: false,
      ownerDirectiveReference:
        "Drive:1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w",
      userRunRequired: true,
      ownerAuthorizationRequiredForPersonalQualification:
        true,
      personalChatGPTAccountQualificationAllowed: true,
      defaultCiLiveProviderRequestsAllowed: false,
      officialExportManualSyntheticPathsRequireLiveAcquisition:
        false,
      authenticationBypassAllowed: false,
      captchaBypassAllowed: false,
      rateLimitBypassAllowed: false,
      antiAbuseBypassAllowed: false,
      protectiveMeasureBypassAllowed: false,
    });

    expect(
      ARCHIVE_CONTRACT.requestScheduler.cooldownAnd429Owner,
    ).toBe("T025");
    expect(
      ARCHIVE_CONTRACT.requestTiming.retryAndCooldownOwners,
    ).toEqual(["T025"]);
    expect(
      ARCHIVE_CONTRACT.requestTiming.retryAndCooldownDeferred,
    ).toBe(false);

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "release authorization restores the product's signed-in live backup capability",
    );
    expect(human?.content).toContain(
      "owner explicitly authorizes it",
    );
    expect(human?.content).toContain(
      "Authentication bypass, CAPTCHA bypass, rate-limit bypass, anti-abuse bypass",
    );
    expect(human?.content).toContain(
      "Official export/manual/recovery remains a fallback",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      liveAcquisition?: typeof ARCHIVE_CONTRACT.liveAcquisition;
    };
    expect(parsed.liveAcquisition).toEqual(
      ARCHIVE_CONTRACT.liveAcquisition,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      liveAcquisition?: {
        implementationTask?: string;
        releaseStatus?: string;
        enabled?: boolean;
        permissionMintingAvailable?: boolean;
        currentReleaseBasisPresent?: boolean;
        ownerDirectiveReference?: string;
        userRunRequired?: boolean;
        ownerAuthorizationRequiredForPersonalQualification?: boolean;
        personalChatGPTAccountQualificationAllowed?: boolean;
        defaultCiLiveProviderRequestsAllowed?: boolean;
        protectiveMeasureBypassAllowed?: boolean;
      };
    };
    expect(schemaCatalog.liveAcquisition).toEqual({
      implementationTask: "T026",
      releaseStatus: "LIVE_BACKUP_RESTORATION_IN_PROGRESS",
      enabled: true,
      permissionMintingAvailable: true,
      currentReleaseBasisPresent: false,
      ownerDirectiveReference:
        "Drive:1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w",
      userRunRequired: true,
      ownerAuthorizationRequiredForPersonalQualification:
        true,
      personalChatGPTAccountQualificationAllowed: true,
      defaultCiLiveProviderRequestsAllowed: false,
      protectiveMeasureBypassAllowed: false,
    });
  });

  it("publishes T028 forensic logging layout, health, ordering, and reconciliation rules", () => {
    expect(ARCHIVE_CONTRACT.forensicLogging).toEqual({
      implementationTask: "T028",
      rootTemplate: "_logs/<run-id>/",
      summaryFilename: "Run Summary.md",
      manifestFilename: "run-manifest.json",
      segmentFilenameTemplate: "events-<NNNN>.ndjson",
      defaultSegmentMaxBytes: 67108864,
      eventCategories: [
        "run",
        "ui",
        "api",
        "acquisition",
        "processing",
        "filesystem",
        "catalog",
        "verification",
        "error",
        "logger",
      ],
      occurrenceTimeRequired: true,
      captureTimeRequired: true,
      persistenceTimeRequired: true,
      totalCaptureSequenceRequired: true,
      immutableAttemptHistoryRequired: true,
      segmentHashesAndRangesRequired: true,
      integrityContinuityRequired: true,
      preInitAndTruncationLossAccountingRequired: true,
      loggerHealthStates: [
        "HEALTHY",
        "DEGRADED",
        "FAILED",
      ],
      finalFlushQuiescent: true,
      finalSequenceCountIndexIntegrityReconciliationRequired: true,
      t029PayloadTransformHookAvailable: true,
      redactionPolicyOwner: "T029",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Run Summary.md",
    );
    expect(human?.content).toContain(
      "default rotation limit is 64 MiB",
    );
    expect(human?.content).toContain(
      "Every event distinguishes source occurrence time from capture time and persistence time",
    );
    expect(human?.content).toContain(
      "Run attempts are append-only evidence",
    );
    expect(human?.content).toContain(
      "Finalization is quiescent",
    );
    expect(human?.content).toContain(
      "privacy redaction owns that policy boundary",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      forensicLogging?: typeof ARCHIVE_CONTRACT.forensicLogging;
    };
    expect(parsed.forensicLogging).toEqual(
      ARCHIVE_CONTRACT.forensicLogging,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      forensicLogging?: {
        implementationTask?: string;
        defaultSegmentMaxBytes?: number;
        occurrenceCapturePersistenceSeparated?: boolean;
        immutableAttemptHistoryRequired?: boolean;
        explicitLossAccountingRequired?: boolean;
        finalFlushQuiescent?: boolean;
        integrityContinuityRequired?: boolean;
        redactionPolicyOwner?: string;
      };
    };
    expect(schemaCatalog.forensicLogging).toEqual({
      implementationTask: "T028",
      rootTemplate: "_logs/<run-id>/",
      summaryFilename: "Run Summary.md",
      manifestFilename: "run-manifest.json",
      segmentFilenameTemplate: "events-<NNNN>.ndjson",
      defaultSegmentMaxBytes: 67108864,
      eventCategories: [
        "run",
        "ui",
        "api",
        "acquisition",
        "processing",
        "filesystem",
        "catalog",
        "verification",
        "error",
        "logger",
      ],
      occurrenceCapturePersistenceSeparated: true,
      immutableAttemptHistoryRequired: true,
      explicitLossAccountingRequired: true,
      finalFlushQuiescent: true,
      integrityContinuityRequired: true,
      redactionPolicyOwner: "T029",
    });
  });

  it("publishes T029 privacy redaction and content-free diagnostic rules", () => {
    expect(ARCHIVE_CONTRACT.privacyDiagnostics).toEqual({
      implementationTask: "T029",
      redactionVersion: 1,
      forensicPayloadTransformRequired: true,
      secretClasses: [
        "authorization",
        "bearer-api-token",
        "cookie-session",
        "jwt-session-secret",
        "signed-url-credential",
        "aws-x-amz-credential",
        "equivalent-credential",
      ],
      bodyDuplicationPolicy:
        "summarize-with-size-and-sha256",
      troubleshootingBundleVersion: 1,
      contentFreeByDefault: true,
      pseudonymousCorrelationRequired: true,
      bundleExcludes: [
        "conversation-bodies",
        "titles",
        "filenames",
        "raw-account-workspace-conversation-project-identifiers",
        "profile-email",
        "tokens-cookies-signed-url-credentials",
        "raw-private-response-bodies",
        "full-paths",
        "full-high-entropy-user-agent",
      ],
      fullUserAgentAllowed: false,
      shareCopyDerivedOnly: true,
      shareCopyHumanReviewRequired: true,
      shareCopyCanonicalMutationAllowed: false,
      canonicalArtifactsMutatedByDiagnostics: false,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "The default Compatibility/Troubleshooting Bundle is content-free",
    );
    expect(human?.content).toContain(
      "Routine diagnostic body fields are replaced by structural summaries",
    );
    expect(human?.content).toContain(
      "Share-copy redaction is derived output only",
    );
    expect(human?.content).toContain(
      "Redaction does not substitute for user review",
    );
    expect(human?.content).toContain(
      "offline reader and share copies generates the optional Redacted Share Copy from accepted Markdown",
    );
    expect(human?.content).toContain(
      "Deleting that cache does not delete canonical archive objects",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      privacyDiagnostics?: typeof ARCHIVE_CONTRACT.privacyDiagnostics;
    };
    expect(parsed.privacyDiagnostics).toEqual(
      ARCHIVE_CONTRACT.privacyDiagnostics,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      privacyDiagnostics?: {
        implementationTask?: string;
        contentFreeByDefault?: boolean;
        pseudonymousCorrelationRequired?: boolean;
        fullUserAgentAllowed?: boolean;
        shareCopyCanonicalMutationAllowed?: boolean;
      };
    };
    expect(schemaCatalog.privacyDiagnostics).toMatchObject({
      implementationTask: "T029",
      contentFreeByDefault: true,
      pseudonymousCorrelationRequired: true,
      fullUserAgentAllowed: false,
      shareCopyCanonicalMutationAllowed: false,
    });
  });

  it("publishes T027 settings integrity, persistence, and runtime-binding rules", () => {
    expect(ARCHIVE_CONTRACT.settings).toEqual({
      implementationTask: "T027",
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      storageKey: SETTINGS_STORAGE_KEY,
      exposedSettingCount: SETTING_IDS.length,
      groups: SETTINGS_GROUPS,
      visibleControlForEveryExposedSetting: true,
      persistenceRequired: true,
      reloadRestoresEffectiveRuntimeValue: true,
      runtimeConsumerRequired: true,
      migrationRequired: true,
      resetToDefaultRequired: true,
      deadOrUiOnlySettingsAllowed: false,
      immutableContradictionAllowed: false,
      requestConcurrencySettingFixedToT023: true,
      localWorkerConcurrencyBoundToT057: true,
      renderedManagerOwner: "T042",
      settingIds: SETTING_IDS,
      settingDefinitions:
        SETTING_DEFINITIONS,
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    const catalog = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-schema.json",
    );

    expect(human?.content).toContain(
      "Every exposed setting has a typed schema",
    );
    expect(human?.content).toContain(
      "Provider request concurrency remains exactly one",
    );
    expect(human?.content).toContain(
      "operational manager owns rendering those same descriptors",
    );
    expect(human?.content).toContain(
      "Dead, UI-only, behaviorless, or hidden contradictory settings are not allowed",
    );

    const parsed = JSON.parse(machine?.content ?? "{}") as {
      settings?: typeof ARCHIVE_CONTRACT.settings;
    };
    expect(parsed.settings).toEqual(
      ARCHIVE_CONTRACT.settings,
    );

    const schemaCatalog = JSON.parse(
      catalog?.content ?? "{}",
    ) as {
      settings?: {
        implementationTask?: string;
        schemaVersion?: number;
        exposedSettingCount?: number;
        everyExposedSettingHasControl?: boolean;
        runtimeConsumerRequired?: boolean;
        deadOrUiOnlySettingsAllowed?: boolean;
        renderedManagerOwner?: string;
        settingIds?: string[];
      };
    };
    expect(schemaCatalog.settings).toMatchObject({
      implementationTask: "T027",
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      exposedSettingCount: SETTING_IDS.length,
      everyExposedSettingHasControl: true,
      runtimeConsumerRequired: true,
      deadOrUiOnlySettingsAllowed: false,
      renderedManagerOwner: "T042",
      settingIds: [...SETTING_IDS],
    });
  });

  it("source-registers every bundled methodology adaptation with an exact private-source revision", () => {
    const bundled = SOURCE_REGISTER_ENTRIES.filter(
      (entry) => entry.disposition === "bundled-adaptation",
    );

    expect(bundled).toHaveLength(3);

    for (const entry of bundled) {
      expect(entry.sourceRevision).toBeTruthy();
      expect(entry.sourceFingerprint?.scheme).toBe("google-drive-revision");
      expect(entry.sourceFingerprint?.value).toBe(entry.sourceRevision);
      expect(entry.originalLocator).toContain("docs.google.com/document/d/");
      expect(entry.bundledLocalPath).toMatch(
        /^Archive System\/methodology\/.+\.md$/,
      );
      expect(entry.pinRequiredBeforeReuse).toBe(false);
    }
  });

  it("keeps selected implementation references version-bound or explicitly pin-required", () => {
    for (const entry of SOURCE_REGISTER_ENTRIES) {
      if (entry.kind === "implementation-reference") {
        expect(entry.sourceRevision).toMatch(/^npm:/);
        expect(entry.sourceFingerprint?.scheme).toBe("npm-version");
      }

      if (entry.sourceRevision === null) {
        expect(entry.pinRequiredBeforeReuse).toBe(true);
      }
    }
  });
});

describe("T031 raw/normalized baseline contract", () => {
  it("publishes no-HTML baseline rules and structural DOCX transcripts", () => {
    expect(ARCHIVE_CONTRACT.outputBaseline).toEqual({
      implementationTask: "T031",
      rawFilename: "Raw Conversation.json",
      normalizedFilename: "Normalized Conversation.json",
      recordFilename: "_record.json",
      rawIsHighestStoredConversationEvidence: true,
      normalizedModelOwner: "T015",
      transactionOwner: "T006",
      rawOriginalBytesPreservedWhenAvailable: true,
      canonicalObjectHashLabeledSeparately: true,
      sha256Algorithm: "SHA-256",
      htmlArtifactEmitted: false,
      branchAnnexRequired: false,
      rawPreservesBranchTree: true,
      normalizedPreservesBranchTree: true,
      deferredPlaceholderDirectory: "Deferred Outputs",
      deferredPlaceholderMediaType: "application/json",
      deferredPlaceholdersAreTranscripts: false,
      markdownTranscriptsEmitted: true,
      docxTranscriptsEmitted: true,
      canonicalTranscriptFilenamesEmitted: true,
      standardMarkdownFilename: "Conversation.md",
      fullFidelityMarkdownFilename:
        "Conversation - Full Fidelity.md",
      markdownMediaType: "text/markdown",
      markdownSerializer: "project-owned",
      markdownSerializerVersion: "t032-1",
      standardDocxFilename: "Conversation.docx",
      // Output Set v2 (contract 1.2.0, spec 05 s43.1): the Full Fidelity DOCX
      // is retired; it is published only as a tolerated legacy filename.
      retiredOutputFilenames: ["Conversation - Full Fidelity.docx"],
      outputFormatVersion: OUTPUT_FORMAT_VERSION,
      docxMediaType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      docxGenerator: "dolanmiu/docx",
      docxGeneratorVersion: "9.8.1",
      docxLicense: "MIT",
      docxMethod: "direct-structural-ooxml",
      htmlToDocxUsed: false,
      deferredRoles: [],
      markdownOwner: "T032",
      docxOwner: "T033",
      independentVerifierOwner: "T038",
    });

    const artifacts = buildArchiveSystemArtifacts();
    const human = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/Archive Contract.md",
    );
    const machine = artifacts.find(
      (artifact) =>
        artifact.path === "Archive System/archive-contract.json",
    );
    expect(human?.content).toContain(
      "the reading copies `Conversation.md` and `Conversation.docx`, and the complete record `Conversation - Full Fidelity.md`",
    );
    expect(human?.content).toContain(
      "`Conversation - Full Fidelity.docx` is retired",
    );
    expect(human?.content).toContain("No HTML is emitted");
    const parsed = JSON.parse(machine?.content ?? "{}") as {
      outputBaseline?: typeof ARCHIVE_CONTRACT.outputBaseline;
    };
    expect(parsed.outputBaseline).toEqual(
      ARCHIVE_CONTRACT.outputBaseline,
    );
  });
});

describe("Normalized Conversation schema 2 publication", () => {
  it("publishes the JSON Schema 2020-12 document with the archive contract", () => {
    const artifacts = buildArchiveSystemArtifacts();
    const schemaArtifact = artifacts.find(
      (artifact) =>
        artifact.path ===
        "Archive System/schemas/normalized-conversation.schema.json",
    );
    expect(schemaArtifact?.mediaType).toBe("application/json");
    const schema = JSON.parse(schemaArtifact?.content ?? "{}") as {
      $schema?: string;
      properties?: {
        schema?: { const?: string };
        schemaVersion?: { const?: string };
      };
    };
    expect(schema.$schema).toBe(
      "https://json-schema.org/draft/2020-12/schema",
    );
    expect(schema.properties?.schema?.const).toBe(
      "chatgpt-backup-manager/normalized-conversation",
    );
    expect(schema.properties?.schemaVersion?.const).toBe("2.0.0");
    expect(REQUIRED_ARCHIVE_SYSTEM_PATHS).toContain(
      "Archive System/schemas/normalized-conversation.schema.json",
    );
    const catalog = JSON.parse(
      artifacts.find(
        (artifact) => artifact.path === "Archive System/archive-schema.json",
      )?.content ?? "{}",
    ) as {
      machineSchemas?: { normalizedConversation?: string };
      normalizedContent?: { schemaPath?: string; documentSchemaVersion?: string };
    };
    expect(catalog.machineSchemas?.normalizedConversation).toBe(
      "Archive System/schemas/normalized-conversation.schema.json",
    );
    expect(catalog.normalizedContent?.schemaPath).toBe(
      "Archive System/schemas/normalized-conversation.schema.json",
    );
    expect(catalog.normalizedContent?.documentSchemaVersion).toBe("2.0.0");
    const guide = artifacts.find(
      (artifact) => artifact.path === "Archive System/Archive Contract.md",
    );
    expect(guide?.content).toContain(
      "Archive System/schemas/normalized-conversation.schema.json",
    );
  });
});

// REQ-OUT-036 / spec 05 43.1-43.10: the generated Archive System documents and
// machine catalog describe the Output Set v2 the implementation produces.
describe("Output Set v2 contract documents match the implementation", () => {
  const artifacts = buildArchiveSystemArtifacts();
  const content = (path: string): string => {
    const found = artifacts.find((artifact) => artifact.path === path);
    if (found === undefined) {
      throw new Error(`${path} was not generated`);
    }
    return found.content;
  };
  const guide = content("Archive System/Archive Contract.md");
  const everyHumanGuide = artifacts
    .filter((artifact) => artifact.role === "human-guide")
    .map((artifact) => artifact.content)
    .join("\n");
  const catalog = JSON.parse(content("Archive System/archive-schema.json")) as {
    hierarchy: { conversationCurrentFiles: string[]; derivedArchiveRoots: string[] };
    outputSet: Record<string, any>;
  };

  it("lists exactly the five current outputs and describes the retired Full Fidelity DOCX", () => {
    expect(catalog.outputSet.perConversationOutputs).toEqual([...CURRENT_CONVERSATION_FILENAMES]);
    expect(catalog.hierarchy.conversationCurrentFiles).toEqual([...CURRENT_CONVERSATION_FILENAMES]);
    expect(catalog.outputSet.retiredOutputs).toEqual(["Conversation - Full Fidelity.docx"]);
    expect(catalog.outputSet.legacyRetiredOutputsAreToleratedAndDeletedOnRegeneration).toBe(true);
    expect(everyHumanGuide).not.toContain("Full Fidelity Markdown/DOCX");
    expect(everyHumanGuide).toContain("A legacy `Conversation - Full Fidelity.docx` may remain in an older folder");
    expect(guide).toContain("`Conversation - Full Fidelity.docx` is retired");
    expect(guide).toContain("is deleted");
  });

  it("documents the Raw byte authority labels and the strict rejected-candidate rule", () => {
    expect(catalog.outputSet.rawByteAuthority.labels).toEqual(["original-bytes", "canonical-object"]);
    expect(catalog.outputSet.rawByteAuthority.failedCandidateRoot).toBe("Revisions/Rejected Candidates/");
    expect(guide).toContain("`original-bytes`");
    expect(guide).toContain("`canonical-object`");
    expect(guide).toContain("never repaired or partially accepted");
    expect(guide).toContain("Revisions/Rejected Candidates/");
  });

  it("documents Normalized schema 2 with the attachment name and path evidence the schema requires", () => {
    const schema = JSON.parse(content("Archive System/schemas/normalized-conversation.schema.json")) as {
      $defs: { attachment: { required: string[] } };
      properties: { schemaVersion: { const: string } };
    };
    expect(catalog.outputSet.normalizedSchema.attachmentRecordFields).toEqual(schema.$defs.attachment.required);
    expect(catalog.outputSet.normalizedSchema.schemaVersion).toBe(schema.properties.schemaVersion.const);
    expect(catalog.outputSet.normalizedSchema.pipelineStateExcluded).toBe(true);
    for (const field of ["original name", "byte size", "SHA-256", "archive-relative path"]) {
      expect(guide).toContain(field);
    }
    expect(guide).toContain("adding a field is a minor change");
  });

  it("documents attachment naming consistently with the planner", () => {
    expect(CONVERSATION_ATTACHMENT_PREFIX).toBe("");
    expect(catalog.outputSet.attachmentNaming.keepsSanitizedOriginalName).toBe(true);
    expect(catalog.outputSet.attachmentNaming.existingNamesAreNotRenamed).toBe(true);
    expect(everyHumanGuide).toContain("`name (2).ext`");
    expect(everyHumanGuide).toContain("`Generated image N.ext`");
    expect(everyHumanGuide).toContain(LEGACY_CONVERSATION_ATTACHMENT_PREFIX);
  });

  it("documents the output format version and the local refresh without provider requests", () => {
    expect(catalog.outputSet.outputFormatVersion).toBe(OUTPUT_FORMAT_VERSION);
    expect(catalog.outputSet.outputFormatRefreshMakesProviderRequests).toBe(false);
    expect(catalog.outputSet.outputFormatRefreshCreatesRevision).toBe(false);
    expect(guide).toContain(`The product output format version is ${String(OUTPUT_FORMAT_VERSION)}`);
    expect(guide).toContain("Refresh outputs");
    expect(guide).toContain("no provider request");
  });

  it("documents the Offline Reader location and behavior exactly as the implementation defines them", () => {
    const reader = catalog.outputSet.offlineReader;
    expect(reader.indexPath).toBe(OFFLINE_READER_INDEX_PATH);
    expect(reader.conversationDataPathTemplate.startsWith(`${OFFLINE_READER_CONVERSATION_DIRECTORY}/`)).toBe(true);
    expect(catalog.hierarchy.derivedArchiveRoots).toEqual([`${OFFLINE_READER_DIRECTORY}/`]);
    const setting = SETTING_DEFINITIONS.find((definition) => definition.id === reader.settingId);
    expect(setting?.defaultValue).toBe(reader.enabledByDefault);
    expect(reader.enabledByDefault).toBe(true);
    expect(reader.canonicalAuthority).toBe(false);
    for (const phrase of [
      OFFLINE_READER_INDEX_PATH,
      "archive-level, not per conversation",
      "`Derived/Offline Reader/data/c-<32 hex>.js`",
      "`file://`",
      "default is on",
      "reading-copy view by default",
      "Full Fidelity view including alternate branches",
    ]) {
      expect(everyHumanGuide, phrase).toContain(phrase);
    }
    expect(everyHumanGuide).not.toContain("The optional Offline Archive Reader");
  });

  it("states the published artifact count that the generator really produces", () => {
    const doc = readFileSync(new URL("../../docs/ARCHIVE_SYSTEM_CONTRACT.md", import.meta.url), "utf8");
    const stated = /generator produces (\d+) artifacts/.exec(doc);
    expect(stated?.[1]).toBe(String(artifacts.length));
    expect(doc).toContain("schemas/normalized-conversation.schema.json");
    expect(doc).toContain("Offline Reader");
    expect(doc).toContain("`Conversation - Full Fidelity.docx` is retired");
  });
});
