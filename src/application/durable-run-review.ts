import type {
  ArchiveWorkflowMode,
  ArchiveWorkflowRunSummary,
} from "./archive-workflows.js";
import type {
  CompletionHeadline,
} from "./completion-evaluator.js";

export interface DurableRunReviewProjection {
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly headline: CompletionHeadline;
  readonly artifactPath: string;
  readonly conversationIds: readonly string[];
  readonly blockingReasons: readonly string[];
  readonly reviewNotes?: readonly string[];
  readonly summary: ArchiveWorkflowRunSummary;
}

function objectValue(
  value: unknown,
  label: string,
): Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new TypeError(label + " must be an object");
  }
  return value as Record<string, unknown>;
}

function nonEmptyString(
  value: unknown,
  label: string,
): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0
  ) {
    throw new TypeError(label + " must be a non-empty string");
  }
  return value;
}

function counter(
  record: Record<string, unknown>,
  key: string,
): number {
  const value = record[key];
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new TypeError(key + " must be a non-negative safe integer");
  }
  return value;
}

function stringArray(
  value: unknown,
  label: string,
): readonly string[] {
  if (!Array.isArray(value)) {
    throw new TypeError(label + " must be an array");
  }
  return Object.freeze(
    value.map((item, index) =>
      nonEmptyString(
        item,
        label + "[" + String(index) + "]",
      ),
    ),
  );
}

const HEADLINES = new Set<CompletionHeadline>([
  "clean-complete",
  "partial",
  "failed",
  "cancelled",
]);

export function projectDurableRunReview(
  value: unknown,
  expected: {
    readonly runId: string;
    readonly mode: ArchiveWorkflowMode;
  },
): DurableRunReviewProjection {
  const report = objectValue(
    value,
    "execution report",
  );
  if (report.authority !== "T030") {
    throw new TypeError(
      "execution report authority must be T030",
    );
  }
  const runId = nonEmptyString(
    report.runId,
    "execution report runId",
  );
  if (runId !== expected.runId) {
    throw new TypeError(
      "execution report runId does not match the durable run",
    );
  }
  const mode = nonEmptyString(
    report.mode,
    "execution report mode",
  ) as ArchiveWorkflowMode;
  if (mode !== expected.mode) {
    throw new TypeError(
      "execution report mode does not match the durable run",
    );
  }

  const headline = nonEmptyString(
    report.headline,
    "execution report headline",
  ) as CompletionHeadline;
  if (!HEADLINES.has(headline)) {
    throw new TypeError(
      "execution report headline is unsupported",
    );
  }

  const artifactPath = nonEmptyString(
    report.relativePath,
    "execution report relativePath",
  );
  const scope = objectValue(
    report.scope,
    "execution report scope",
  );
  const conversationIds = stringArray(
    scope.conversationIds,
    "execution report scope conversationIds",
  );
  const accounting = objectValue(
    report.accounting,
    "execution report accounting",
  );
  const terminalPartition = objectValue(
    report.terminalPartition,
    "execution report terminalPartition",
  );
  if (!Array.isArray(terminalPartition.objects)) {
    throw new TypeError(
      "execution report terminalPartition.objects must be an array",
    );
  }
  const reviewNotes =
    report.reviewNotes === undefined
      ? undefined
      : stringArray(
          report.reviewNotes,
          "execution report reviewNotes",
        );

  let unavailable = 0;
  let skipped = 0;
  let failed = 0;
  let contradictoryConversation = false;
  for (const item of terminalPartition.objects) {
    const entry = objectValue(
      item,
      "terminal partition entry",
    );
    if (entry.kind !== "conversation") {
      continue;
    }
    if (
      entry.terminalClass === "failed" ||
      entry.terminalClass === "partial" ||
      entry.terminalClass === "interrupted"
    ) {
      contradictoryConversation = true;
    }
    if (entry.terminalClass === "unavailable") {
      unavailable += 1;
    } else if (entry.terminalClass === "skipped_by_user") {
      skipped += 1;
    } else if (entry.terminalClass === "failed") {
      failed += 1;
    }
  }

  const changed =
    counter(accounting, "changedCount");
  const repairCount =
    counter(accounting, "repairCount");
  const acceptedIncrementCount =
    counter(accounting, "acceptedIncrementCount");
  if (
    repairCount + acceptedIncrementCount >
    changed
  ) {
    throw new TypeError(
      "execution report changed subcategories exceed changedCount",
    );
  }
  const committed =
    counter(accounting, "newCount") +
    changed;
  const unchanged =
    counter(accounting, "unchangedCount");
  const rejected =
    counter(accounting, "rejectedCount");
  const selected = conversationIds.length;
  const terminalCount =
    committed +
    unchanged +
    rejected +
    unavailable +
    skipped +
    failed;
  if (terminalCount > selected) {
    throw new TypeError(
      "execution report terminal accounting exceeds selected conversations",
    );
  }
  const blockingReasons = stringArray(
    report.blockingReasons,
    "execution report blockingReasons",
  );
  if (headline === "clean-complete") {
    if (blockingReasons.length > 0) {
      throw new TypeError(
        "execution report clean-complete cannot include blocking reasons",
      );
    }
    if (contradictoryConversation) {
      throw new TypeError(
        "execution report clean-complete cannot include a failed, partial, or interrupted conversation",
      );
    }
    if (terminalCount !== selected) {
      throw new TypeError(
        "execution report clean-complete terminal accounting must equal selected conversations",
      );
    }
  }

  return Object.freeze({
    runId,
    mode,
    headline,
    artifactPath,
    conversationIds,
    blockingReasons,
    ...(reviewNotes === undefined
      ? {}
      : { reviewNotes }),
    summary: Object.freeze({
      selected,
      engineResults:
        Math.max(0, selected - failed),
      engineFailures: failed,
      committed,
      unchanged,
      rejected,
      unavailable,
      skipped,
      failed,
    }),
  });
}
