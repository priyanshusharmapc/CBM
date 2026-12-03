/**
 * Product output format version (REQ-OUT-034, spec 05 section 43.2).
 *
 * This is the only constant. Bump it when the reading copy, Full Fidelity,
 * Normalized, or Raw format changes. Lanes B, C, and D change those formats
 * in the same wave; the coordinator sets the integrated value here.
 *
 * A stored version that is missing or lower is older than this product.
 * Those derivatives are regenerated locally from the accepted Raw.
 */
export const OUTPUT_FORMAT_VERSION = 2 as const;

/**
 * `undefined` means the caller did not project the column (incomplete test
 * doubles). A real index read returns `null` for a 3.0.0 row that predates
 * this column.
 */
export function outputFormatNeedsRefresh(
  stored: number | null | undefined,
): boolean {
  if (stored === undefined) {
    return false;
  }
  if (stored === null || !Number.isSafeInteger(stored) || stored < 1) {
    return true;
  }
  return stored < OUTPUT_FORMAT_VERSION;
}
