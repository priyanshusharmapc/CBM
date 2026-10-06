import type {
  NormalizedConversation,
  ProviderExposedConversationInput,
} from "../domain/normalized-content.js";
import type {
  CanonicalIngestionCandidate,
} from "../ingest/canonical-candidate.js";

export const LOCAL_PROCESSING_PROTOCOL_VERSION = 1 as const;

export const LOCAL_PROCESSING_DEFAULT_CONCURRENCY = 2 as const;
export const LOCAL_PROCESSING_MAX_CONCURRENCY = 4 as const;

export const LOCAL_PROCESSING_WORK_CLASSES = Object.freeze([
  "normalization",
  "hashing",
  "rendering",
  "asset-processing",
  "other-local",
] as const);

export type LocalProcessingWorkClass =
  (typeof LOCAL_PROCESSING_WORK_CLASSES)[number];

export const LOCAL_PROCESSING_BOUNDARY = Object.freeze({
  offMainThreadRequired: true,
  providerRequestAllowed: false,
  remoteAcquisitionAllowed: false,
  sqliteWorkerShared: false,
  sqliteMutationAllowed: false,
  transactionCommitAllowed: false,
  indexMutationAllowed: false,
  verificationAuthorityAllowed: false,
  acceptedArchiveAuthorityAllowed: false,
  resultMustReturnToCanonicalCaller: true,
} as const);

export interface LocalSha256Task {
  readonly operation: "sha256";
  readonly workClass: "hashing" | "asset-processing";
  readonly bytes: Uint8Array;
}

export interface LocalNormalizeConversationTask {
  readonly operation: "normalize-conversation";
  readonly workClass: "normalization";
  readonly conversation: ProviderExposedConversationInput;
}

export interface LocalNormalizeProviderRecordTask {
  readonly operation: "normalize-provider-record";
  readonly workClass: "normalization";
  readonly conversation: Record<string, unknown>;
  readonly input: {
    readonly sourcePath: string;
    readonly sourceRef: string;
    readonly sourceFormat: string;
    readonly producerType: string;
    readonly producerId: string;
    readonly unresolvedAssetSource?:
      "leave-null" | "provider-id";
  };
}

export type LocalProcessingTask =
  | LocalSha256Task
  | LocalNormalizeConversationTask
  | LocalNormalizeProviderRecordTask;

export interface LocalSha256WireTask {
  readonly operation: "sha256";
  readonly workClass: "hashing" | "asset-processing";
  readonly bytes: ArrayBuffer;
}

export interface LocalNormalizeConversationWireTask {
  readonly operation: "normalize-conversation";
  readonly workClass: "normalization";
  readonly conversation: ProviderExposedConversationInput;
}

export interface LocalNormalizeProviderRecordWireTask {
  readonly operation: "normalize-provider-record";
  readonly workClass: "normalization";
  readonly conversation: Record<string, unknown>;
  readonly input: LocalNormalizeProviderRecordTask["input"];
}

export type LocalProcessingWireTask =
  | LocalSha256WireTask
  | LocalNormalizeConversationWireTask
  | LocalNormalizeProviderRecordWireTask;

export interface LocalSha256Result {
  readonly operation: "sha256";
  readonly sha256: string;
  readonly byteLength: number;
}

export interface LocalNormalizeConversationResult {
  readonly operation: "normalize-conversation";
  readonly conversation: NormalizedConversation;
}

export interface LocalNormalizeProviderRecordResult {
  readonly operation: "normalize-provider-record";
  readonly candidate: CanonicalIngestionCandidate;
}

export type LocalProcessingResult =
  | LocalSha256Result
  | LocalNormalizeConversationResult
  | LocalNormalizeProviderRecordResult;

export interface LocalProcessingWorkerRunRequest {
  readonly protocolVersion:
    typeof LOCAL_PROCESSING_PROTOCOL_VERSION;
  readonly id: string;
  readonly type: "run";
  readonly task: LocalProcessingWireTask;
}

export type LocalProcessingWorkerRequest =
  LocalProcessingWorkerRunRequest;

export interface LocalProcessingWorkerError {
  readonly name: string;
  readonly message: string;
  readonly code?: string;
}

export interface LocalProcessingWorkerSuccess {
  readonly protocolVersion:
    typeof LOCAL_PROCESSING_PROTOCOL_VERSION;
  readonly id: string;
  readonly ok: true;
  readonly type: "run";
  readonly result: LocalProcessingResult;
}

export interface LocalProcessingWorkerFailure {
  readonly protocolVersion:
    typeof LOCAL_PROCESSING_PROTOCOL_VERSION;
  readonly id: string;
  readonly ok: false;
  readonly type: "run";
  readonly error: LocalProcessingWorkerError;
}

export type LocalProcessingWorkerResponse =
  | LocalProcessingWorkerSuccess
  | LocalProcessingWorkerFailure;

export function assertLocalProcessingConcurrency(
  value: number,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > LOCAL_PROCESSING_MAX_CONCURRENCY
  ) {
    throw new RangeError(
      `local processing concurrency must be an integer from 1 to ${LOCAL_PROCESSING_MAX_CONCURRENCY}`,
    );
  }
  return value;
}
