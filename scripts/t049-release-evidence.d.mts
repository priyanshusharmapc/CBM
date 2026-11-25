export declare function normalizeSha256(
  value: unknown,
): string | null;

export declare function suiteBSupportClaimFailure(
  suiteB: {
    supportClaimAllowed?: boolean;
    candidateSha256?: string;
    matrix?: readonly {
      id?: string;
      status?: string;
      candidateSha256?: string;
      claimed?: boolean;
    }[];
  },
  claimedCombinations: readonly string[],
  userscriptSha256: string,
): string | null;
