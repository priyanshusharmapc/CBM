export declare function userscriptHashMatches(
  currentSha256: unknown,
  evidenceSha256: unknown,
): boolean;

export declare function fingerprintDigestMatches(
  recomputedDigest: unknown,
  storedDigests: readonly unknown[],
): boolean;

export declare function blockerLedgerMatchesHead(
  blockers: {
    observedAgainstMainCommit?: unknown;
  },
  head: unknown,
): boolean;

export declare function collectConvergenceHashGateFailures(
  input: Record<string, unknown>,
): readonly {
  id: string;
  detail: string;
}[];
