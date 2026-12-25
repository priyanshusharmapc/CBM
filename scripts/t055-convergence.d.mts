export declare function userscriptHashMatches(
  currentSha256: unknown,
  evidenceSha256: unknown,
): boolean;

export declare function fingerprintDigestMatches(
  recomputedDigest: unknown,
  storedDigests: readonly unknown[],
): boolean;

export declare function blockerObservationFailure(
  observation: unknown,
  candidate: {
    head: string;
    sourceTree: string;
    committedAtMs: number;
    repository: string;
  },
  now?: number,
): string | null;

export declare function trackedOwnerLiveIsSentinel(
  record: unknown,
): boolean;

export declare function ownerLiveEvidenceFailure(
  record: unknown,
  candidate: {
    head: string;
    userscriptSha256: string | null;
  },
): string | null;

export declare function collectConvergenceHashGateFailures(
  input: Record<string, unknown>,
): readonly {
  id: string;
  detail: string;
}[];
