export interface QualificationPolicy {
  readonly schemaVersion: number;
  readonly policyId: string;
  readonly supportClaimRequiredGates: readonly string[];
  readonly releaseClaimRequiredGates: readonly string[];
  readonly criticalDependencies: readonly string[];
  readonly criticalAssets: readonly string[];
}

export interface DependencyFingerprint {
  readonly version: string;
  readonly integrity: string | null;
  readonly resolved: string | null;
}

export interface AssetFingerprint {
  readonly sha256: string;
  readonly byteLength: number;
}

export interface QualificationFingerprint {
  readonly schemaVersion: number;
  readonly policyId: string;
  readonly policyDigest: string;
  readonly runtime: Readonly<{
    nodeEngine: string | null;
    npmEngine: string | null;
    packageManager: string | null;
  }>;
  readonly dependencies:
    Readonly<Record<string, DependencyFingerprint>>;
  readonly assets:
    Readonly<Record<string, AssetFingerprint>>;
  readonly digest: string;
}

export interface FingerprintChange {
  readonly kind:
    | "policy"
    | "runtime"
    | "dependency"
    | "asset"
    | "baseline";
  readonly id: string;
  readonly before: unknown;
  readonly after: unknown;
}

export interface RevalidationResult {
  readonly schemaVersion: number;
  readonly authority: "T054";
  readonly policyId: string;
  readonly claim: "support" | "release";
  readonly state: "FRESH" | "STALE";
  readonly releaseOrSupportClaimAllowed: boolean;
  readonly currentFingerprintDigest: string;
  readonly previousFingerprintDigest: string | null;
  readonly revalidationRequired: boolean;
  readonly changedComponents:
    readonly FingerprintChange[];
  readonly requiredGates: readonly string[];
  readonly freshPassedGates: readonly string[];
  readonly missingFreshGates: readonly string[];
}

export function sha256Bytes(
  value: Uint8Array | string,
): string;

export function stableJson(
  value: unknown,
): string;

export function computeQualificationFingerprint(
  rootDirectory: string,
  policy: QualificationPolicy,
): Promise<QualificationFingerprint>;

export function diffQualificationFingerprints(
  previous: QualificationFingerprint,
  current: QualificationFingerprint,
): readonly FingerprintChange[];

export function evaluateRevalidation(input: {
  readonly previousFingerprint:
    QualificationFingerprint | null;
  readonly currentFingerprint:
    QualificationFingerprint;
  readonly claim: "support" | "release";
  readonly policy: QualificationPolicy;
  readonly freshPassedGates: readonly string[];
}): RevalidationResult;

export interface CandidateReceiptBinding {
  readonly head: string;
  readonly sourceTree: string;
  readonly buildId: string;
  readonly userscriptSha256: string;
}

export function gOutFinalReceiptFailure(
  receipt: unknown,
  candidate: CandidateReceiptBinding,
): string | null;

export function readerScaleReceiptFailure(
  receipt: unknown,
  candidate: CandidateReceiptBinding,
): string | null;
