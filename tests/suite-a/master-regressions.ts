export interface MasterRegressionAnchor {
  readonly defectClass: string;
  readonly testFile: string;
  readonly requiredMarker: string;
  readonly rationale: string;
}

export const MASTER_REGRESSION_ANCHORS:
  readonly MasterRegressionAnchor[] = Object.freeze([
    {
      defectClass: "false-complete-after-conversation-failure",
      testFile: "tests/unit/completion-evaluator.test.ts",
      requiredMarker:
        "does not let pending, retry, partial, missing-asset, or logger-failed become clean complete",
      rationale:
        "T030 must reject failure/nonterminal states even when downstream outputs appear healthy.",
    },
    {
      defectClass: "processing-failure-counted-as-completion",
      testFile: "tests/unit/completion-evaluator.test.ts",
      requiredMarker:
        "does not let pending, retry, partial, missing-asset, or logger-failed become clean complete",
      rationale:
        "Terminal partitioning cannot treat failed processing as clean completion.",
    },
    {
      defectClass: "attachment-path-budget-overflow",
      testFile: "tests/unit/archive-path-planner.test.ts",
      requiredMarker:
        "truncates readable folder and leaf names only as required by the full descendant budget",
      rationale:
        "Attachment descendants must remain inside the full path budget.",
    },
    {
      defectClass: "project-source-path-budget-overflow",
      testFile: "tests/unit/archive-path-planner.test.ts",
      requiredMarker:
        "plans Project-level attachments, Sources, and conversation descendants with required prefixes",
      rationale:
        "Project Source paths must fit the same deterministic descendant budget.",
    },
    {
      defectClass: "archive-wide-filesystem-permission-misclassification",
      testFile: "tests/unit/filesystem-adapter.test.ts",
      requiredMarker:
        "does not claim support when readback is corrupt or cleanup fails",
      rationale:
        "Capability qualification must fail closed instead of generalizing one failed operation.",
    },
    {
      defectClass: "collision-suffix-escaping-budget",
      testFile: "tests/unit/archive-path-planner.test.ts",
      requiredMarker:
        "reserves collision suffix headroom without deciding the T005 collision outcome",
      rationale:
        "Path planning must leave Version N headroom before collision resolution.",
    },
    {
      defectClass: "rejected-history-escaping-budget",
      testFile: "tests/unit/archive-path-planner.test.ts",
      requiredMarker:
        "plans General conversation roots and every required current/history descendant",
      rationale:
        "Rejected/history descendants must remain under the canonical conversation path budget.",
    },
    {
      defectClass: "arbitrary-numeric-text-parsed-as-http-status",
      testFile: "tests/suite-a/t047-suite-a.test.ts",
      requiredMarker:
        "keeps HTTP status authority separate from arbitrary numeric body text",
      rationale:
        "HTTP classification must use explicit status fields, not numbers found in text.",
    },
    {
      defectClass: "project-source-failure-ignored-by-completion",
      testFile: "tests/suite-a/t047-suite-a.test.ts",
      requiredMarker:
        "keeps a failed Project Source visible and blocks clean completion",
      rationale:
        "Project Source failures remain part of run truth.",
    },
    {
      defectClass: "signed-aws-url-credentials-logged",
      testFile: "tests/unit/privacy-redaction.test.ts",
      requiredMarker:
        "redacts authorization, token, cookie, JWT, API-key and signed-URL credentials",
      rationale:
        "Signed URL credentials must be redacted before durable diagnostics.",
    },
    {
      defectClass: "logger-finalization-index-mismatch",
      testFile: "tests/unit/forensic-logger.test.ts",
      requiredMarker:
        "degrades on manifest/index persistence failure and repairs durable state after restart",
      rationale:
        "Finalized log truth cannot ignore manifest/index divergence.",
    },
    {
      defectClass: "logger-health-green-after-persistence-failure",
      testFile: "tests/unit/forensic-logger.test.ts",
      requiredMarker:
        "marks logger health FAILED when final summary flush loses evidence",
      rationale:
        "Persistence loss must degrade logger health.",
    },
    {
      defectClass: "silent-forensic-truncation",
      testFile: "tests/unit/forensic-logger.test.ts",
      requiredMarker:
        "counts and discloses pre-init loss and event truncation without hiding the surviving event",
      rationale:
        "Truncation must increment durable loss accounting.",
    },
    {
      defectClass: "silent-pre-init-overflow",
      testFile: "tests/unit/forensic-logger.test.ts",
      requiredMarker:
        "counts and discloses pre-init loss and event truncation without hiding the surviving event",
      rationale:
        "Pre-init overflow is explicit loss, never silent disappearance.",
    },
    {
      defectClass: "occurrence-persistence-chronology-confusion",
      testFile: "tests/unit/forensic-logger.test.ts",
      requiredMarker:
        "persists all required lifecycle categories with occurrence, capture, persistence, ordered sequence, summary, and final integrity",
      rationale:
        "Occurrence/capture/persistence timestamps remain distinct.",
    },
    {
      defectClass: "global-browser-error-misattribution",
      testFile: "tests/suite-a/t047-suite-a.test.ts",
      requiredMarker:
        "does not infer object ownership from an unrelated global browser error",
      rationale:
        "Unscoped browser errors cannot be assigned to a conversation without explicit identity evidence.",
    },
    {
      defectClass: "failed-run-attempt-history-overwritten",
      testFile: "tests/unit/forensic-logger.test.ts",
      requiredMarker:
        "preserves immutable attempt history across an explicit pause and resume",
      rationale:
        "Later attempts append provenance rather than rewriting failed-attempt history.",
    },
  ]);

export const EXPECTED_MASTER_REGRESSION_COUNT = 17 as const;
