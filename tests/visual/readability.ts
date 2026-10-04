export interface VisualReadabilityObservation {
  readonly surface:
    | "markdown"
    | "docx-preview";
  readonly horizontalOverflowPx: number;
  readonly minimumFontPx: number;
  readonly renderedTextCharacters: number;
  readonly visiblePageCount: number;
  readonly missingMarkers: readonly string[];
}

export interface VisualReadabilityResult {
  readonly pass: boolean;
  readonly reasons: readonly string[];
}

export function evaluateVisualReadability(
  observation: VisualReadabilityObservation,
): VisualReadabilityResult {
  const reasons: string[] = [];

  if (
    !Number.isFinite(
      observation.horizontalOverflowPx,
    ) ||
    observation.horizontalOverflowPx > 1
  ) {
    reasons.push(
      "HORIZONTAL_OVERFLOW_OR_CLIPPING",
    );
  }
  if (
    !Number.isFinite(
      observation.minimumFontPx,
    ) ||
    observation.minimumFontPx < 10
  ) {
    reasons.push("TEXT_TOO_SMALL");
  }
  if (
    !Number.isSafeInteger(
      observation.renderedTextCharacters,
    ) ||
    observation.renderedTextCharacters < 100
  ) {
    reasons.push(
      "RENDERED_TEXT_MISSING_OR_TOO_SHORT",
    );
  }
  if (
    !Number.isSafeInteger(
      observation.visiblePageCount,
    ) ||
    observation.visiblePageCount < 1
  ) {
    reasons.push("NO_VISIBLE_PAGE");
  }
  if (
    observation.missingMarkers.length > 0
  ) {
    reasons.push(
      "REQUIRED_CONTENT_MARKERS_MISSING",
    );
  }

  return Object.freeze({
    pass: reasons.length === 0,
    reasons: Object.freeze(reasons),
  });
}
