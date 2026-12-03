import { OUTPUT_FORMAT_VERSION } from "../../domain/output-format-version.js";

/** 1.2.0: The generated contract records Output Format Version 2. */
export const ARCHIVE_CONTRACT_VERSION = "1.2.0" as const;
export const ARCHIVE_SCHEMA_CATALOG_VERSION = "1.0.0" as const;
export const SEMANTIC_SCHEMA_VERSION = "1.0.0" as const;
export const SOURCE_REGISTER_VERSION = "1.0.0" as const;
export const EXTERNAL_HARNESS_PROTOCOL_VERSION = "1.0.0" as const;

export type ArchiveArtifactMediaType =
  | "application/json"
  | "text/markdown"
  | "text/sql";

export type ArchiveArtifactRole =
  | "human-guide"
  | "machine-contract"
  | "machine-schema"
  | "methodology-adaptation"
  | "source-register";

export interface ArchiveSystemArtifact {
  readonly path: string;
  readonly mediaType: ArchiveArtifactMediaType;
  readonly role: ArchiveArtifactRole;
  readonly content: string;
}

export interface SourceFingerprint {
  readonly scheme: "google-drive-revision" | "npm-version" | "locator";
  readonly value: string;
}

export interface ArchiveSourceRegisterEntry {
  readonly id: string;
  readonly title: string;
  readonly kind:
    | "internal-methodology"
    | "external-methodology"
    | "implementation-reference";
  readonly stableIdentity: string;
  readonly sourceRevision: string | null;
  readonly sourceFingerprint: SourceFingerprint | null;
  readonly originalLocator: string;
  readonly bundledLocalPath: string | null;
  readonly licenseAuthority: string;
  readonly productVersionRelation: string;
  readonly disposition:
    | "bundled-adaptation"
    | "methodology-reference"
    | "implementation-reference";
  readonly pinRequiredBeforeReuse: boolean;
}

export interface ArchiveContractMachineView {
  readonly contractVersion: string;
  readonly archiveSchemaVersion: string;
  readonly semanticSchemaVersion: string;
  readonly sourceRegisterVersion: string;
  readonly product: {
    readonly name: "ChatGPT Backup Manager";
    readonly implementationStage: string;
  };
  readonly purpose: string;
  readonly authority: {
    readonly acceptedArchiveAuthority: readonly string[];
    readonly browserPrivateState: "non-authoritative";
    readonly deterministicOwner: string;
    readonly semanticOwner: string;
    readonly producerNeutralAcceptance: true;
  };
  readonly identity: {
    readonly canonicalKinds: readonly [
      "project",
      "conversation",
      "project-source",
    ];
    readonly sourceCanonicalIdRequired: true;
    readonly displayNamePrimaryKey: false;
    readonly pathIndependent: true;
    readonly producerIndependent: true;
    readonly browserPrivateStateAuthoritative: false;
    readonly externalReorganizationRule: string;
  };
  readonly inventory: {
    readonly supportedConversationScopes: readonly [
      "general",
      "projects",
      "starred",
      "archived",
    ];
    readonly overlappingScopesAllowed: true;
    readonly deduplicateByCanonicalIdentity: true;
    readonly scopeMembershipIsIdentity: false;
    readonly projectMetadataSupported: true;
    readonly projectSourcesSupported: true;
    readonly conversationAttachmentsSupported: true;
    readonly attachmentIdentityUsesT009LogicalAsset: true;
    readonly libraryEnabled: false;
    readonly disabledScopeHandling: "exclude-and-report";
  };
  readonly normalizedContent: {
    readonly canonicalFilename: "Normalized Conversation.json";
    readonly implementationTask: "T015";
    readonly blockKinds: readonly [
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
    ];
    readonly nonMessageObjectsExplicit: true;
    readonly unresolvedCitationDiagnosticRequired: true;
    readonly unknownProviderContentPolicy:
      "preserve-raw-or-fail-conservatively";
    readonly sourceExtrasPreserved: true;
    readonly privateChainOfThoughtTargeted: false;
    readonly providerExposedReasoningSummaryAllowed: true;
  };
  readonly officialExportIngestion: {
    readonly implementationTask: "T016";
    readonly acceptedInputKinds: readonly [
      "zip",
      "extracted-folder",
      "conversations-json",
    ];
    readonly conversationJsonKinds: readonly [
      "conversations.json",
      "numbered-conversation-json",
    ];
    readonly boundedEntryReadingRequired: true;
    readonly zipRandomAccessRequired: true;
    readonly inputFingerprintSha256Required: true;
    readonly fullMappingBranchesPreserved: true;
    readonly unknownSourceEvidencePreserved: true;
    readonly relatedAssetCatalogPreserved: true;
    readonly eagerFullArchiveExtractionAllowed: false;
    readonly providerNetworkRequestsAllowed: false;
    readonly sourceNeutralCandidateRequired: true;
    readonly sameCanonicalVerifierBoundaryRequired: true;
    readonly formalTrustClassificationOwner: "T017";
    readonly deterministicAcceptanceDecisionOwner: "T018";
  };
  readonly sourceTrust: {
    readonly implementationTask: "T017";
    readonly classes: readonly [
      "structured-complete",
      "structured-partial",
      "dom-fallback",
      "manual-recovery",
      "unknown",
    ];
    readonly completenessStates: readonly [
      "COMPLETE",
      "PARTIAL",
      "UNKNOWN",
    ];
    readonly rendererCanUpgradeSourceCompleteness: false;
    readonly structuredCompleteRequiresParserTermination: true;
    readonly structuredCompleteRequiresMappingClosure: true;
    readonly structuredCompleteRequiresRequiredReferences: true;
    readonly structuredCompleteRequiresCanonicalCandidateValidation: true;
    readonly verifiedCompleteRequiresIndependentVerification: true;
    readonly recoveryInputIsArchivalAuthorityByCaptureAlone: false;
    readonly recoveryRequiresCanonicalCandidateValidation: true;
    readonly recoveryRequiresIndependentVerification: true;
    readonly recoveryAcceptedThroughOrdinaryPathOnly: true;
    readonly unknownSourceEligibleForAcceptance: false;
    readonly trustPersistenceTable: "ingest_sources";
    readonly deterministicAcceptanceDecisionOwner: "T018";
  };
  readonly candidateComparison: {
    readonly implementationTask: "T018";
    readonly classes: readonly [
      "identical",
      "strict-continuation",
      "safe-enrichment",
      "valid-repair",
      "stale-truncated",
      "wrong-identity",
      "divergent",
      "uncertain",
    ];
    readonly replacementEligibleClasses: readonly [
      "strict-continuation",
      "safe-enrichment",
      "valid-repair",
    ];
    readonly identicalCreatesRevision: false;
    readonly acceptedStateIsInformationLowerBound: true;
    readonly remoteDisappearanceDeletesAcceptedLocalState: false;
    readonly canonicalIdentityRequired: true;
    readonly deterministicHashFingerprintEvidenceRequired: true;
    readonly timestampOrCursorAloneCanProveSkipOrReplacement: false;
    readonly sourceQualityDowngradeCanReplaceAcceptedState: false;
    readonly incompleteDiscoveryCanReplaceAcceptedState: false;
    readonly llmSemanticJudgmentAllowed: false;
    readonly transactionPromotionOwner: "T006";
    readonly revisionLedgerOwner: "T007";
    readonly sourceTrustOwner: "T017";
  };
  readonly paginationProof: {
    readonly implementationTask: "T019";
    readonly proofStates: readonly [
      "ACTIVE",
      "COMPLETE",
      "INCOMPLETE",
    ];
    readonly completeRequiresExplicitTerminalCursor: true;
    readonly tracksPagesBytesItemsAndNewItems: true;
    readonly opaqueCursorCycleDetectionRequired: true;
    readonly cursorChainContinuityRequired: true;
    readonly nonProgressIsIncomplete: true;
    readonly malformedPageIsIncomplete: true;
    readonly exhaustedPageBoundIsIncomplete: true;
    readonly exhaustedByteBoundIsIncomplete: true;
    readonly uncertainTerminationIsIncomplete: true;
    readonly abortedPaginationIsIncomplete: true;
    readonly rawCursorPersistenceRequired: false;
    readonly structuredCompleteConsumer: "T017";
    readonly antiDowngradeConsumer: "T018";
  };
  readonly problemRegistry: {
    readonly implementationTask: "T020";
    readonly persistenceTable: "problems";
    readonly durableCrossRunHistoryRequired: true;
    readonly deterministicProblemIdentityRequired: true;
    readonly occurrenceHistoryAppendOnly: true;
    readonly recoveryHistoryAppendOnly: true;
    readonly recoveredStateErasesPriorHttp5xxHistory: false;
    readonly laterFailureReopensCurrentStateWithoutErasingRecovery: true;
    readonly preservesConversationTitleAndProjectContext: true;
    readonly preservesFirstAndLastOccurrence: true;
    readonly preservesAttemptsAndRunsAffected: true;
    readonly preservesArchivePathAndRecoveryProvenance: true;
    readonly sourceIdentitySurvivesMissingForeignKeyTarget: true;
    readonly mobileRecoveryObservationAuthority:
      "empirical-hypothesis-only";
    readonly mobileSpoofingAllowed: false;
    readonly privateProtocolEmulationAllowed: false;
    readonly mobileObservationCanUpgradeSourceCompleteness: false;
  };
  readonly workflowOrchestration: {
    readonly implementationTask: "T021";
    readonly modes: readonly [
      "full-export",
      "incremental-sync",
      "current-thread",
      "recovery",
    ];
    readonly oneCanonicalObjectEngineRequired: true;
    readonly canonicalArchiveAuthority:
      "canonical-filesystem-and-index";
    readonly inventoryOwner: "T014";
    readonly comparisonOwner: "T018";
    readonly transactionOwner: "T006";
    readonly requiredOutputRolesSharedAcrossModes: true;
    readonly independentVerificationRequiredAcrossModes: true;
    readonly modeSpecificArchiveAuthorityAllowed: false;
    readonly currentThreadReducedQualityAllowed: false;
    readonly recoveryBypassesOrdinaryAcceptancePath: false;
    readonly filesystemFirstRecoverySelectionAllowed: true;
    readonly perConversationCommitIsolationRequired: true;
    readonly finalCompletionAuthority: "T030";
    readonly workflowCanDeclareFinalCompletion: false;
  };
  readonly localProcessingWorkers: {
    readonly implementationTask: "T057";
    readonly defaultConcurrency: 2;
    readonly maximumConcurrency: 4;
    readonly configurableWithinBounds: true;
    readonly workClasses: readonly [
      "normalization",
      "hashing",
      "rendering",
      "asset-processing",
      "other-local",
    ];
    readonly sqliteUsesDedicatedWorker: true;
    readonly providerRequestsAllowed: false;
    readonly remoteAcquisitionAllowed: false;
    readonly transactionCommitAllowed: false;
    readonly indexMutationAllowed: false;
    readonly verificationAuthorityAllowed: false;
    readonly acceptedArchiveAuthorityAllowed: false;
    readonly cancellationPropagatesToTaskState: true;
    readonly workerFailurePropagatesToTaskState: true;
    readonly cancelledRunningWorkerIsTerminatedAndReplaced: true;
    readonly resultsReturnToCanonicalCaller: true;
  };
  readonly manualResume: {
    readonly implementationTask: "T022";
    readonly automaticResumeAllowed: false;
    readonly scheduledAutomaticRemoteAcquisitionAllowed: false;
    readonly startupOrReloadRemoteAdmissionAllowed: false;
    readonly resumableStateDetectionIsReadOnly: true;
    readonly explicitForegroundUserActionRequired: true;
    readonly runLineagePreserved: true;
    readonly localSafeStatePreserved: true;
    readonly archiveHealthRequiredForAuthorization: true;
    readonly authorizationIsRunBound: true;
    readonly startupRemoteAdmission:
      "BLOCKED_UNTIL_EXPLICIT_USER_ACTION";
    readonly authorizedRemoteAdmission:
      "EXPLICIT_FOREGROUND_USER_ACTION";
    readonly remoteRequestSchedulerOwner: "T023";
  };
  readonly requestScheduler: {
    readonly implementationTask: "T023";
    readonly providerConcurrency: 1;
    readonly allPermittedRemoteReadsRequireCentralAdmission: true;
    readonly admissionContextRuntimeBranded: true;
    readonly queueAndAdmissionInstrumentationRequired: true;
    readonly runningCancellationHoldsSlotUntilExecutorSettles: true;
    readonly localProcessingLaneOwner: "T057";
    readonly localProcessingMayContinueWhileRemoteWaits: true;
    readonly localProcessingCountsAgainstRemoteConcurrency: false;
    readonly manualResumeAuthorizationOwner: "T022";
    readonly spacingAndJitterOwner: "T024";
    readonly cooldownAnd429Owner: "T025";
    readonly liveAcquisitionEnabled: true;
  };
  readonly requestTiming: {
    readonly implementationTask: "T024";
    readonly policyVersion: 1;
    readonly minimumStartSpacingDefaultMs: 2000;
    readonly jitterDefaultMaxMs: 1000;
    readonly jitterDistribution:
      "uniform-integer-inclusive";
    readonly deterministicInjectedRngRequired: true;
    readonly phaseTimeoutDefaultsMs: {
      readonly inventory: 90000;
      readonly conversation: 180000;
      readonly file: 300000;
    };
    readonly finitePhaseTimeoutRequired: true;
    readonly explicitCancellationRequired: true;
    readonly callerTimeoutTerminalizesImmediately: true;
    readonly physicalProviderSlotHeldUntilExecutorSettles: true;
    readonly adaptiveSlowdownRequired: true;
    readonly adaptiveSlowdownMaxLevel: 4;
    readonly adaptiveSlowdownUnit:
      "minimum-start-spacing";
    readonly settingsOwner: "T027";
    readonly schedulerOwner: "T023";
    readonly retryAndCooldownDeferred: false;
    readonly retryAndCooldownOwners: readonly [
      "T025",
    ];
    readonly liveAcquisitionEnabled: true;
  };
  readonly settings: {
    readonly implementationTask: "T027";
    readonly schemaVersion: 1;
    readonly storageKey: string;
    readonly exposedSettingCount: number;
    readonly groups: readonly [
      "acquisition",
      "processing",
      "outputs",
      "archive",
      "logging",
      "ui",
    ];
    readonly visibleControlForEveryExposedSetting: true;
    readonly persistenceRequired: true;
    readonly reloadRestoresEffectiveRuntimeValue: true;
    readonly runtimeConsumerRequired: true;
    readonly migrationRequired: true;
    readonly resetToDefaultRequired: true;
    readonly deadOrUiOnlySettingsAllowed: false;
    readonly immutableContradictionAllowed: false;
    readonly requestConcurrencySettingFixedToT023: true;
    readonly localWorkerConcurrencyBoundToT057: true;
    readonly renderedManagerOwner: "T042";
    readonly settingIds: readonly string[];
    readonly settingDefinitions: readonly {
      readonly id: string;
      readonly group: string;
      readonly label: string;
      readonly description: string;
      readonly control: string;
      readonly mutable: boolean;
      readonly defaultValue: unknown;
      readonly constraints: unknown;
      readonly runtimeConsumer: string;
      readonly persistence: "userscript-settings";
      readonly restoreOnReload: true;
      readonly resetBehavior: "restore-default";
    }[];
  };
  readonly pathPlanning: {
    readonly generalConversationRootTemplate: string;
    readonly projectConversationRootTemplate: string;
    readonly projectAttachmentsRootTemplate: string;
    readonly projectSourcesRootTemplate: string;
    readonly currentConversationFiles: readonly string[];
    /**
     * Empty for newly stored conversation attachments (spec 05 section 43.8).
     * Archives that already used `attachment_` keep those names.
     */
    readonly conversationAttachmentPrefix: string;
    readonly projectAttachmentPrefix: string;
    readonly revisionRootTemplate: string;
    readonly rejectedCandidatesRoot: string;
    readonly titleSanitization: {
      readonly forbiddenCharacters: string;
      readonly replacement: "space";
      readonly collapseWhitespace: true;
      readonly trimWhitespace: true;
      readonly trimTrailingDotsAndSpaces: true;
      readonly reservedOrEmptyFallback: string;
    };
    readonly exactOriginalNameMetadataRequired: true;
    readonly fullDescendantBudgetRequired: true;
    readonly collisionSuffixBudgetRequired: true;
  };
  readonly collisionResolution: {
    readonly sameCanonicalIdentityIsUpdate: true;
    readonly decisionWindowMs: 10_000;
    readonly manualChoice: "safe non-overwriting Version N path";
    readonly timeoutAction: "next safe non-overwriting Version N path";
    readonly overwriteUnrelatedObjectAllowed: false;
    readonly durableResolutionRecordRequired: true;
    readonly finalResultsCountsAndPathsRequired: true;
  };
  readonly filesystemAccess: {
    readonly archiveRootAuthority: "user-selected writable directory";
    readonly fullDirectoryModeRequiresQualification: true;
    readonly relativePathsOnly: true;
    readonly traversalRejected: true;
    readonly boundedChunkIoRequired: true;
    readonly browserPrivateStateAuthoritative: false;
    readonly cachedHandleAuthoritative: false;
    readonly safeReplace: {
      readonly stageBeforeTargetMutation: true;
      readonly verifyPriorSnapshotBeforeOverwrite: true;
      readonly retainRecoveryEvidenceUntilVerifiedCleanup: true;
      readonly verifyPromotionAndRecoveryCopies: true;
    };
  };
  readonly attachments: {
    readonly providerIdPreferred: true;
    readonly conversationRevisionChain: false;
    readonly sameNameDifferentProviderIdsDistinct: true;
    readonly sameProviderIdReusedAcrossRevisions: true;
    readonly sameProviderIdHashDriftIsIntegrityAnomaly: true;
    readonly missingLaterRetrievalDeletesAcceptedBytes: false;
    readonly physicalDeduplicationOptional: true;
    readonly physicalDeduplicationKey: "sha256";
    readonly contentAddressedRoot: "Asset Store/SHA-256/";
    readonly fallbackIdentitySourceBound: true;
    readonly signedOrTransientUrlsInIdentity: false;
  };
  readonly packaging: {
    readonly enabledByDefault: false;
    readonly canonicalArchiveAuthority: false;
    readonly library: "@zip.js/zip.js";
    readonly streamingRequired: true;
    readonly zip64Capable: true;
    readonly splitVolumesSupported: true;
    readonly defaultMaxVolumeBytes: 2147483648;
    readonly manifestRequired: true;
    readonly manifestIncludesArchiveGeneration: true;
    readonly manifestIncludesPartSizeAndSha256: true;
    readonly failureCanInvalidateCanonicalArchive: false;
  };
  readonly sqliteIndex: {
    readonly canonicalPath: "Index/Archive Index.sqlite";
    readonly schemaVersion: number;
    readonly schemaSqlPath: "Archive System/sql/archive-index-schema.sql";
    readonly substantiveContentStoredInSqlite: false;
    readonly deterministicRebuildable: true;
    readonly semanticRecordsRevisionBound: true;
    readonly hierarchyView: "archive_hierarchy";
    readonly workerRuntime: "dedicated-worker";
    readonly browserPrivateStorageAuthoritative: false;
    readonly readOnlyProjectionFormats: readonly [
      "jsonl",
      "tsv",
      "markdown",
    ];
  };
  readonly semantic: {
    readonly levels: readonly ["R0", "R1", "R2", "R3", "R4"];
    readonly workStates: readonly [
      "MISSING",
      "PENDING",
      "CLAIMED",
      "CURRENT",
      "STALE",
      "FAILED",
      "BLOCKED",
    ];
    readonly sourceBindingRequired: true;
    readonly historicalRevisionSemanticsRetained: true;
    readonly semanticLagIncrementsRequired: true;
    readonly deterministicFieldsWritableBySemanticProducer: false;
    readonly postWriteReadbackRequired: true;
  };
  readonly externalHarness: {
    readonly protocolVersion: typeof EXTERNAL_HARNESS_PROTOCOL_VERSION;
    readonly protocolPath: "Archive System/external-harness-protocol.json";
    readonly protocolSchemaPath:
      "Archive System/schemas/external-harness-protocol.schema.json";
    readonly languageNeutral: true;
    readonly equalContractParticipant: true;
    readonly specialForeignRecordBranchRequired: false;
    readonly independentInteroperabilityQualificationRequired: true;
  };
  readonly safeWrite: {
    readonly stagingBeforePromotion: true;
    readonly preservePriorAcceptedStateUntilCommit: true;
    readonly independentVerificationRequired: true;
    readonly deterministicAcceptanceOnly: true;
    readonly acceptedBaseHashCompareAndSwapRequired: true;
    readonly transactionStates: readonly [
      "PREPARED",
      "STAGED",
      "VERIFIED",
      "INDEX_STAGED",
      "PROMOTING",
      "COMMITTED",
      "ABORTED",
      "RECOVERY_REQUIRED",
    ];
    readonly commitUnit: "conversation";
    readonly requiredCurrentArtifactRoles: readonly [
      "raw",
      "normalized",
      "standard-markdown",
      "standard-docx",
      "full-fidelity-markdown",
    ];
    readonly laterObjectFailureCanRollbackCommitted: false;
    readonly commitEvidenceRequired: true;
    readonly writerCoordinationRequired: true;
  };
  readonly forensicLogging: {
    readonly implementationTask: "T028";
    readonly rootTemplate: "_logs/<run-id>/";
    readonly summaryFilename: "Run Summary.md";
    readonly manifestFilename: "run-manifest.json";
    readonly segmentFilenameTemplate: "events-<NNNN>.ndjson";
    readonly defaultSegmentMaxBytes: 67108864;
    readonly eventCategories: readonly [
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
    ];
    readonly occurrenceTimeRequired: true;
    readonly captureTimeRequired: true;
    readonly persistenceTimeRequired: true;
    readonly totalCaptureSequenceRequired: true;
    readonly immutableAttemptHistoryRequired: true;
    readonly segmentHashesAndRangesRequired: true;
    readonly integrityContinuityRequired: true;
    readonly preInitAndTruncationLossAccountingRequired: true;
    readonly loggerHealthStates: readonly [
      "HEALTHY",
      "DEGRADED",
      "FAILED",
    ];
    readonly finalFlushQuiescent: true;
    readonly finalSequenceCountIndexIntegrityReconciliationRequired: true;
    readonly t029PayloadTransformHookAvailable: true;
    readonly redactionPolicyOwner: "T029";
  };
  readonly privacyDiagnostics: {
    readonly implementationTask: "T029";
    readonly redactionVersion: 1;
    readonly forensicPayloadTransformRequired: true;
    readonly secretClasses: readonly [
      "authorization",
      "bearer-api-token",
      "cookie-session",
      "jwt-session-secret",
      "signed-url-credential",
      "aws-x-amz-credential",
      "equivalent-credential",
    ];
    readonly bodyDuplicationPolicy:
      "summarize-with-size-and-sha256";
    readonly troubleshootingBundleVersion: 1;
    readonly contentFreeByDefault: true;
    readonly pseudonymousCorrelationRequired: true;
    readonly bundleExcludes: readonly [
      "conversation-bodies",
      "titles",
      "filenames",
      "raw-account-workspace-conversation-project-identifiers",
      "profile-email",
      "tokens-cookies-signed-url-credentials",
      "raw-private-response-bodies",
      "full-paths",
      "full-high-entropy-user-agent",
    ];
    readonly fullUserAgentAllowed: false;
    readonly shareCopyDerivedOnly: true;
    readonly shareCopyHumanReviewRequired: true;
    readonly shareCopyCanonicalMutationAllowed: false;
    readonly canonicalArtifactsMutatedByDiagnostics: false;
  };
  readonly outputBaseline: {
    readonly implementationTask: "T031";
    readonly rawFilename: "Raw Conversation.json";
    readonly normalizedFilename: "Normalized Conversation.json";
    readonly recordFilename: "_record.json";
    readonly rawIsHighestStoredConversationEvidence: true;
    readonly normalizedModelOwner: "T015";
    readonly transactionOwner: "T006";
    readonly rawOriginalBytesPreservedWhenAvailable: true;
    readonly canonicalObjectHashLabeledSeparately: true;
    readonly sha256Algorithm: "SHA-256";
    readonly htmlArtifactEmitted: false;
    readonly branchAnnexRequired: false;
    readonly rawPreservesBranchTree: true;
    readonly normalizedPreservesBranchTree: true;
    readonly deferredPlaceholderDirectory: "Deferred Outputs";
    readonly deferredPlaceholderMediaType: "application/json";
    readonly deferredPlaceholdersAreTranscripts: false;
    readonly markdownTranscriptsEmitted: true;
    readonly docxTranscriptsEmitted: true;
    readonly canonicalTranscriptFilenamesEmitted: true;
    readonly standardMarkdownFilename: "Conversation.md";
    readonly fullFidelityMarkdownFilename: "Conversation - Full Fidelity.md";
    readonly markdownMediaType: "text/markdown";
    readonly markdownSerializer: "project-owned";
    readonly markdownSerializerVersion: "t032-1";
    readonly standardDocxFilename: "Conversation.docx";
    readonly retiredOutputFilenames: readonly ["Conversation - Full Fidelity.docx"];
    readonly outputFormatVersion: typeof OUTPUT_FORMAT_VERSION;
    readonly docxMediaType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    readonly docxGenerator: "dolanmiu/docx";
    readonly docxGeneratorVersion: "9.8.1";
    readonly docxLicense: "MIT";
    readonly docxMethod: "direct-structural-ooxml";
    readonly htmlToDocxUsed: false;
    readonly deferredRoles: readonly [];
    readonly markdownOwner: "T032";
    readonly docxOwner: "T033";
    readonly independentVerifierOwner: "T038";
  };
  readonly liveAcquisition: {
    readonly implementationTask: "T026";
    readonly enabled: true;
    readonly releaseStatus: "LIVE_BACKUP_RESTORATION_IN_PROGRESS";
    readonly complianceGated: true;
    readonly permissionMintingAvailable: true;
    readonly currentReleaseBasisPresent: false;
    readonly ownerDirectiveReference: string;
    readonly userRunRequired: true;
    readonly ownerAuthorizationRequiredForPersonalQualification: true;
    readonly personalChatGPTAccountQualificationAllowed: true;
    readonly defaultCiLiveProviderRequestsAllowed: false;
    readonly officialExportManualSyntheticPathsRequireLiveAcquisition: false;
    readonly authenticationBypassAllowed: false;
    readonly captchaBypassAllowed: false;
    readonly rateLimitBypassAllowed: false;
    readonly antiAbuseBypassAllowed: false;
    readonly protectiveMeasureBypassAllowed: false;
  };
  readonly requiredRootPaths: readonly string[];
  readonly requiredArchiveSystemPaths: readonly string[];
}
