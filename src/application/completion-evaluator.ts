import { PRODUCT_BUILD_ID } from "../shared/build-info.js";
import type { ArchiveFileSystem } from "../filesystem/file-system-access.js";
import {
  cleanupSafeReplaceEvidence,
  inspectSafeReplace,
  promoteStagedReplacement,
  recoverSafeReplace,
  safeReplacePaths,
  stageReplacement,
} from "../filesystem/safe-replace.js";
import {
  REQUIRED_TRANSACTION_ARTIFACT_ROLES,
  projectTransactionCompletionAxis,
  type RequiredTransactionArtifactRole,
  type TransactionCompletionState,
} from "../archive/conversation-transaction.js";
import type { CollisionResolutionSummary } from "../archive/collision-resolver.js";
import type {
  ArchiveWorkflowMode,
  ArchiveWorkflowRunReport,
} from "./archive-workflows.js";
import {
  projectIndexCompletionAxis,
  type ArchiveIndexState,
  type ArchiveIndexValidation,
} from "../index/archive-index.js";
import {
  projectProblemCompletionAxis,
  type ProblemRecord,
} from "../index/problem-registry.js";
import type {
  SourceCompletenessState,
  SourceTrustClass,
} from "../ingest/source-trust.js";
import {
  executionReportPath,
  forensicRunManifestPath,
  forensicRunSummaryPath,
  projectLoggerCompletionAxis,
  type ForensicLoggerHealth,
  type ForensicRunLogState,
} from "../logging/forensic-logger.js";
import {
  compareCodeUnitStrings,
  stringifyDeterministicJson,
} from "../shared/deterministic-json.js";
import { sha256Bytes } from "../shared/sha256.js";
import type { CoreVerificationResult } from "../verify/core-source-output-verifier.js";

export const COMPLETION_EVALUATOR_VERSION = "t030-1" as const;

const RUN_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const OBJECT_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const SELECTED_OBJECT_KINDS = [
  "conversation",
  "attachment",
  "project-source",
] as const;

export type SelectedObjectKind =
  (typeof SELECTED_OBJECT_KINDS)[number];

export type PartitionObjectKind =
  | SelectedObjectKind
  | "required-output"
  | "verification-requirement";

export const OBSERVED_OBJECT_STATES = [
  "pending",
  "acquisition_wait",
  "acquiring",
  "retry_wait",
  "acquired",
  "queued_for_processing",
  "processing",
  "staged",
  "committing",
  "complete",
  "partial",
  "failed",
  "unavailable",
  "skipped_by_user",
  "cancelled_before_start",
  "interrupted",
  "blocked",
  "protected_candidate",
] as const;

export type ObservedObjectState =
  (typeof OBSERVED_OBJECT_STATES)[number];

export const TERMINAL_OBJECT_CLASSES = [
  "complete",
  "partial",
  "failed",
  "unavailable",
  "skipped_by_user",
  "cancelled_before_start",
  "interrupted",
  "blocked",
  "protected_candidate",
] as const;

export type TerminalObjectClass =
  (typeof TERMINAL_OBJECT_CLASSES)[number];

const NON_TERMINAL_STATES = new Set<ObservedObjectState>([
  "pending",
  "acquisition_wait",
  "acquiring",
  "retry_wait",
  "acquired",
  "queued_for_processing",
  "processing",
  "staged",
  "committing",
]);

const QUIET_TERMINALS = new Set<TerminalObjectClass>([
  "skipped_by_user",
  "cancelled_before_start",
  "unavailable",
]);

const FAILED_HEADLINE_REASONS = new Set<string>([
  "verifier-failed",
  "missing-output",
  "logger-failed",
  "transaction-recovery-required",
  "transaction-aborted",
  "transaction-missing",
  "transaction-open",
  "index-invalid",
  "filesystem-unhealthy",
  "integrity-not-reconciled",
  "failed-asset",
  "failed-content",
  "failed-object",
  "markdown-fidelity-failed",
  "docx-package-failed",
]);

export type CompletionHeadline =
  | "clean-complete"
  | "partial"
  | "failed"
  | "cancelled";

export type AssetObservationState =
  | "present"
  | "missing"
  | "unavailable"
  | "failed"
  | "pending"
  | "retry_wait";

export type OutputPresence =
  | "present"
  | "missing"
  | "not-applicable";

export type ContentState =
  | "complete"
  | "partial"
  | "unknown"
  | "missing"
  | "failed";

export interface SelectedObjectInput {
  readonly objectId: string;
  readonly kind: SelectedObjectKind;
  readonly observedState: ObservedObjectState;
}

export interface SourceContentObservation {
  readonly objectId: string;
  readonly sourceCompleteness: SourceCompletenessState;
  readonly trustClass: SourceTrustClass;
  readonly contentState: ContentState;
  readonly rendererSucceeded: boolean;
}

export interface AssetObservation {
  readonly objectId: string;
  readonly state: AssetObservationState;
}

export interface OutputObservation {
  readonly objectId: string;
  readonly role: RequiredTransactionArtifactRole;
  readonly presence: OutputPresence;
  readonly producerSucceeded: boolean;
}

export interface VerifierObservation {
  readonly objectId: string;
  readonly core: CoreVerificationResult | null;
  readonly producerVerificationStatus: string | null;
}

export interface MarkdownFidelityEvidence {
  readonly verifier: "T039";
  readonly independentOfProducer: true;
  readonly disposition: "pass" | "warn" | "fail";
  readonly failCount: number;
  readonly warnCount: number;
  readonly cleanFidelityAllowed: boolean;
}

export interface MarkdownFidelityObservation {
  readonly objectId: string;
  readonly evidence: MarkdownFidelityEvidence;
}

export interface DocxPackageEvidence {
  readonly verifier: "T040";
  readonly independentOfProducer: true;
  readonly disposition: "pass" | "warn" | "fail";
  readonly failCount: number;
  readonly warnCount: number;
  readonly cleanFidelityAllowed: boolean;
}

export interface DocxPackageObservation {
  readonly objectId: string;
  readonly evidence: DocxPackageEvidence;
}

export interface TransactionObservation {
  readonly objectId: string;
  readonly state: TransactionCompletionState;
}

export interface LoggerObservation {
  readonly health: ForensicLoggerHealth | null;
  readonly state: ForensicRunLogState | null;
  readonly reconciled: boolean | null;
  readonly lossTotal: number | null;
  readonly summaryPath: string | null;
  readonly manifestPath: string | null;
}

export interface ExecutionAccounting {
  readonly newCount: number;
  readonly changedCount: number;
  readonly unchangedCount: number;
  readonly repairCount: number;
  readonly rejectedCount: number;
  readonly acceptedIncrementCount: number;
}

export interface CompletionScope {
  readonly description: string;
  readonly conversationIds: readonly string[];
  readonly attachmentIds: readonly string[];
  readonly projectSourceIds: readonly string[];
}

export interface CompletionEvaluationInput {
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly scope: CompletionScope;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly selectedObjects: readonly SelectedObjectInput[];
  readonly sourceContent: readonly SourceContentObservation[];
  readonly assets: readonly AssetObservation[];
  readonly outputs: readonly OutputObservation[];
  readonly verifiers: readonly VerifierObservation[];
  readonly markdownFidelityEvidence?: readonly MarkdownFidelityObservation[];
  readonly docxPackageEvidence?: readonly DocxPackageObservation[];
  readonly transactions: readonly TransactionObservation[];
  readonly logger: LoggerObservation | null;
  readonly problems: readonly ProblemRecord[] | null;
  readonly indexValidation: ArchiveIndexValidation | null;
  readonly indexState: ArchiveIndexState | null;
  readonly filesystem: {
    readonly healthy: boolean;
    readonly issueCount: number;
  } | null;
  readonly completionEvidenceIssues?: readonly string[];
  readonly catalogManifest: {
    readonly reconciled: boolean;
    readonly integrityReconciled: boolean;
  } | null;
  readonly accounting: ExecutionAccounting | null;
  readonly collisions: CollisionResolutionSummary | null;
  readonly unresolvedCollisionCount: number;
  readonly workflowReport: ArchiveWorkflowRunReport | null;
}

export interface TerminalPartitionEntry {
  readonly objectId: string;
  readonly kind: PartitionObjectKind;
  readonly observedState: ObservedObjectState;
  readonly terminalClass: TerminalObjectClass;
  readonly nonTerminal: boolean;
}

export interface ExecutionReport {
  readonly schemaVersion: 1;
  readonly authority: "T030";
  readonly evaluatorVersion: typeof COMPLETION_EVALUATOR_VERSION;
  /** BUG-R9-14: the product build that produced this report. */
  readonly productBuildId?: string;
  /** Human-readable disclosures for review-only outcomes. */
  readonly reviewNotes?: readonly string[];
  readonly workflowCanDeclareFinalCompletion: false;
  readonly producerSuccessIsVerifierSuccess: false;
  readonly markdownFidelityVerified: boolean;
  readonly docxPackageVerified: boolean;
  readonly markdownParserVerifierImplemented: boolean;
  readonly docxPackageVerifierImplemented: boolean;
  readonly runId: string;
  readonly mode: ArchiveWorkflowMode;
  readonly scope: CompletionScope;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly headline: CompletionHeadline;
  readonly cleanComplete: boolean;
  readonly errorBearing: boolean;
  readonly terminalPartition: {
    readonly objects: readonly TerminalPartitionEntry[];
  };
  readonly axes: {
    readonly sourceContent: {
      readonly sourceState: "complete" | "partial" | "unknown" | "missing";
      readonly contentState: ContentState;
      readonly rendererCanUpgradeSource: false;
      readonly blocksCleanComplete: boolean;
    };
    readonly asset: {
      readonly state:
        | "complete"
        | "missing"
        | "unavailable"
        | "failed"
        | "pending"
        | "retry-wait"
        | "not-applicable";
      readonly blocksCleanComplete: boolean;
    };
    readonly output: {
      readonly presence: "present" | "missing" | "not-applicable";
      readonly markdownFidelity:
        | "not-implemented"
        | "pass"
        | "warn"
        | "fail"
        | "incomplete";
      readonly docxPackageVerification:
        | "not-implemented"
        | "pass"
        | "warn"
        | "fail"
        | "incomplete";
      readonly claimsMarkdownFidelity: boolean;
      readonly claimsDocxPackageVerification: boolean;
      readonly blocksCleanComplete: boolean;
    };
    readonly verifier: {
      readonly coreOwner: "T038";
      readonly markdownParserOwner: "T039";
      readonly docxPackageOwner: "T040";
      readonly markdownParserImplemented: boolean;
      readonly docxPackageImplemented: boolean;
      readonly successClaimedForMarkdownParser: boolean;
      readonly successClaimedForDocxPackage: boolean;
      readonly producerSuccessIgnored: true;
      readonly blocksCleanComplete: boolean;
    };
    readonly logger: {
      readonly owner: "T028";
      readonly health: ForensicLoggerHealth | "missing";
      readonly runState: ForensicRunLogState | "missing";
      readonly failed: boolean;
      readonly blocksCleanComplete: boolean;
    };
    readonly problem: {
      readonly owner: "T020";
      readonly unresolvedCount: number;
      readonly retryWaitCount: number;
      readonly unresolvedHttp5xxCount: number;
      readonly http5xx: readonly {
        readonly problemId: string;
        readonly state: string;
        readonly conversationId: string | null;
        readonly lastHttpStatus: number | null;
      }[];
      readonly errorBearing: boolean;
      readonly blocksCleanComplete: boolean;
    };
    readonly transaction: {
      readonly owner: "T006";
      readonly blocksCleanComplete: boolean;
    };
    readonly index: {
      readonly owner: "T011";
      readonly present: boolean;
      readonly valid: boolean;
      readonly blocksCleanComplete: boolean;
    };
    readonly filesystem: {
      readonly state: "healthy" | "unhealthy" | "missing";
      readonly blocksCleanComplete: boolean;
    };
    readonly catalogManifest: {
      readonly reconciled: boolean | null;
      readonly integrityReconciled: boolean | null;
      readonly blocksCleanComplete: boolean;
    };
  };
  readonly accounting: ExecutionAccounting | null;
  readonly collisions: {
    readonly unresolvedCollisionCount: number;
    readonly collisionCount: number | null;
    readonly manuallyResolvedCount: number | null;
    readonly automaticallyVersionedCount: number | null;
    readonly exactResultingPaths: readonly string[] | null;
  };
  readonly forensicLogLocator: {
    readonly summaryPath: string | null;
    readonly manifestPath: string | null;
    readonly executionReportPath: string;
  };
  readonly blockingReasons: readonly string[];
  readonly relativePath: string;
  readonly persisted: boolean;
}

export interface PersistedExecutionReport {
  readonly path: string;
  readonly sha256: string;
  readonly byteLength: number;
  readonly report: ExecutionReport;
}

export class CompletionEvaluatorError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "DUPLICATE_OBJECT"
    | "SCOPE_MISMATCH"
    | "WORKFLOW_COMPLETION_CLAIM"
    | "DURABLE_REPORT_MISMATCH"
    | "REPORT_NOT_FOUND"
    | "CORRUPT_REPORT";

  constructor(
    code: CompletionEvaluatorError["code"],
    message: string,
  ) {
    super(message);
    this.name = "CompletionEvaluatorError";
    this.code = code;
  }
}

function fail(
  code: CompletionEvaluatorError["code"],
  message: string,
): never {
  throw new CompletionEvaluatorError(code, message);
}

function assertRunId(runId: string): string {
  if (!RUN_ID_PATTERN.test(runId)) {
    fail("INVALID_INPUT", "runId is not a supported execution-report id");
  }
  return runId;
}

function assertObjectId(value: string, label: string): string {
  if (!OBJECT_ID_PATTERN.test(value)) {
    fail("INVALID_INPUT", label + " is empty or contains unsupported characters");
  }
  return value;
}

function assertTimestamp(value: string, label: string): string {
  if (!TIMESTAMP_PATTERN.test(value)) {
    fail("INVALID_INPUT", label + " must be an ISO-8601 UTC timestamp");
  }
  return value;
}

function assertCount(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    fail("INVALID_INPUT", label + " must be a non-negative integer");
  }
  return value;
}

function sameIds(
  left: readonly string[],
  right: readonly string[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const sortedLeft = [...left].sort(
    compareCodeUnitStrings,
  );
  const sortedRight = [...right].sort(
    compareCodeUnitStrings,
  );
  return sortedLeft.every((value, index) => value === sortedRight[index]);
}

function uniqueObjects(
  objects: readonly SelectedObjectInput[],
): Map<string, SelectedObjectInput> {
  const byKey = new Map<string, SelectedObjectInput>();
  for (const object of objects) {
    assertObjectId(object.objectId, object.kind);
    if (!(OBSERVED_OBJECT_STATES as readonly string[]).includes(object.observedState)) {
      fail("INVALID_INPUT", "observed object state is not recognized");
    }
    if (!(SELECTED_OBJECT_KINDS as readonly string[]).includes(object.kind)) {
      fail("INVALID_INPUT", "selected object kind is not recognized");
    }
    const key = object.kind + ":" + object.objectId;
    if (byKey.has(key)) {
      fail("DUPLICATE_OBJECT", "selected object is duplicated: " + key);
    }
    byKey.set(key, object);
  }
  return byKey;
}

function idsOf(
  objects: readonly SelectedObjectInput[],
  kind: SelectedObjectKind,
): string[] {
  return objects
    .filter((object) => object.kind === kind)
    .map((object) => object.objectId);
}

function assignTerminal(observed: ObservedObjectState): {
  readonly terminalClass: TerminalObjectClass;
  readonly nonTerminal: boolean;
} {
  if (NON_TERMINAL_STATES.has(observed)) {
    return { terminalClass: "interrupted", nonTerminal: true };
  }
  return {
    terminalClass: observed as TerminalObjectClass,
    nonTerminal: false,
  };
}

function sourceStateFor(
  observation: SourceContentObservation,
): "complete" | "partial" | "unknown" | "missing" {
  if (
    observation.sourceCompleteness === "COMPLETE" &&
    observation.trustClass === "structured-complete"
  ) {
    return "complete";
  }
  if (
    observation.sourceCompleteness === "UNKNOWN" ||
    observation.trustClass === "unknown"
  ) {
    return "unknown";
  }
  return "partial";
}

function worstSource(
  states: readonly ("complete" | "partial" | "unknown" | "missing")[],
): "complete" | "partial" | "unknown" | "missing" {
  if (states.length === 0 || states.includes("missing")) {
    return "missing";
  }
  if (states.includes("unknown")) {
    return "unknown";
  }
  if (states.includes("partial")) {
    return "partial";
  }
  return "complete";
}

function worstContent(states: readonly ContentState[]): ContentState {
  if (states.length === 0 || states.includes("missing")) {
    return "missing";
  }
  if (states.includes("failed")) {
    return "failed";
  }
  if (states.includes("unknown")) {
    return "unknown";
  }
  if (states.includes("partial")) {
    return "partial";
  }
  return "complete";
}

function worstOutputPresence(
  states: readonly OutputPresence[],
): "present" | "missing" | "not-applicable" {
  if (states.includes("missing")) {
    return "missing";
  }
  if (states.includes("present")) {
    return "present";
  }
  return "not-applicable";
}

function accountingBelongsToSelectedSet(
  accounting: ExecutionAccounting,
  selectedConversationCount: number,
): boolean {
  const changedSubcategories =
    accounting.repairCount + accounting.acceptedIncrementCount;
  if (
    !Number.isSafeInteger(changedSubcategories) ||
    changedSubcategories > accounting.changedCount
  ) {
    return false;
  }
  const accounted =
    accounting.newCount +
    accounting.changedCount +
    accounting.unchangedCount +
    accounting.rejectedCount;
  return (
    Number.isSafeInteger(accounted) &&
    accounted === selectedConversationCount
  );
}

function isQuiet(entry: TerminalPartitionEntry): boolean {
  return QUIET_TERMINALS.has(entry.terminalClass);
}

function pushReason(reasons: Set<string>, reason: string): void {
  reasons.add(reason);
}

function stableStringify(value: unknown): string {
  return (
    stringifyDeterministicJson(
      value,
      2,
    ) + "\n"
  );
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

async function readAll(
  filesystem: ArchiveFileSystem,
  relativePath: string,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of filesystem.readChunks(relativePath)) {
    chunks.push(chunk);
    total += chunk.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}


interface MarkdownFidelityProjection {
  readonly verified: boolean;
  readonly implemented: boolean;
  readonly state: "not-implemented" | "pass" | "warn" | "fail" | "incomplete";
  readonly claimsSuccess: boolean;
  readonly blocks: boolean;
  readonly reason:
    | "markdown-fidelity-failed"
    | "markdown-fidelity-warn"
    | "markdown-fidelity-incomplete"
    | null;
}

function projectMarkdownFidelity(
  conversationIds: readonly string[],
  evidence: readonly MarkdownFidelityObservation[] | undefined,
): MarkdownFidelityProjection {
  if (evidence === undefined || evidence.length === 0) {
    return {
      verified: false,
      implemented: true,
      state: "incomplete",
      claimsSuccess: false,
      blocks: true,
      reason: "markdown-fidelity-incomplete",
    };
  }
  const byId = new Map<string, MarkdownFidelityEvidence>();
  for (const item of evidence) {
    assertObjectId(item.objectId, "markdown fidelity");
    if (!conversationIds.includes(item.objectId)) {
      fail("INVALID_INPUT", "markdown fidelity evidence is outside the selected scope");
    }
    if (byId.has(item.objectId)) {
      fail("DUPLICATE_OBJECT", "duplicate markdown fidelity evidence");
    }
    if (
      item.evidence.verifier !== "T039" ||
      item.evidence.independentOfProducer !== true
    ) {
      fail("INVALID_INPUT", "markdown fidelity evidence must be an independent T039 result");
    }
    if (
      !Number.isInteger(item.evidence.failCount) ||
      item.evidence.failCount < 0 ||
      !Number.isInteger(item.evidence.warnCount) ||
      item.evidence.warnCount < 0
    ) {
      fail("INVALID_INPUT", "markdown fidelity counts must be non-negative integers");
    }
    byId.set(item.objectId, item.evidence);
  }
  let failed = false;
  let warned = false;
  let passed = 0;
  for (const conversationId of conversationIds) {
    const item = byId.get(conversationId);
    if (item === undefined) {
      continue;
    }
    const inconsistentPass = item.disposition === "pass" &&
      (item.failCount > 0 || item.warnCount > 0 || item.cleanFidelityAllowed !== true);
    if (item.disposition === "fail" || item.failCount > 0 || inconsistentPass) {
      failed = true;
    } else if (
      item.disposition === "warn" ||
      item.warnCount > 0 ||
      item.cleanFidelityAllowed !== true
    ) {
      warned = true;
    } else {
      passed += 1;
    }
  }
  if (failed) {
    return {
      verified: false,
      implemented: true,
      state: "fail",
      claimsSuccess: false,
      blocks: true,
      reason: "markdown-fidelity-failed",
    };
  }
  if (warned) {
    return {
      verified: false,
      implemented: true,
      state: "warn",
      claimsSuccess: false,
      blocks: true,
      reason: "markdown-fidelity-warn",
    };
  }
  if (passed === conversationIds.length) {
    return {
      verified: true,
      implemented: true,
      state: "pass",
      claimsSuccess: true,
      blocks: false,
      reason: null,
    };
  }
  return {
    verified: false,
    implemented: true,
    state: "incomplete",
    claimsSuccess: false,
    blocks: true,
    reason: "markdown-fidelity-incomplete",
  };
}

interface DocxPackageProjection {
  readonly verified: boolean;
  readonly implemented: boolean;
  readonly state: "not-implemented" | "pass" | "warn" | "fail" | "incomplete";
  readonly claimsSuccess: boolean;
  readonly blocks: boolean;
  readonly reason:
    | "docx-package-failed"
    | "docx-package-warn"
    | "docx-package-incomplete"
    | null;
}

function projectDocxPackage(
  conversationIds: readonly string[],
  evidence: readonly DocxPackageObservation[] | undefined,
): DocxPackageProjection {
  if (evidence === undefined || evidence.length === 0) {
    return {
      verified: false,
      implemented: true,
      state: "incomplete",
      claimsSuccess: false,
      blocks: true,
      reason: "docx-package-incomplete",
    };
  }
  const byId = new Map<string, DocxPackageEvidence>();
  for (const item of evidence) {
    assertObjectId(item.objectId, "docx package");
    if (!conversationIds.includes(item.objectId)) {
      fail("INVALID_INPUT", "docx package evidence is outside the selected scope");
    }
    if (byId.has(item.objectId)) {
      fail("DUPLICATE_OBJECT", "duplicate docx package evidence");
    }
    if (
      item.evidence.verifier !== "T040" ||
      item.evidence.independentOfProducer !== true
    ) {
      fail("INVALID_INPUT", "docx package evidence must be an independent T040 result");
    }
    if (
      !Number.isInteger(item.evidence.failCount) ||
      item.evidence.failCount < 0 ||
      !Number.isInteger(item.evidence.warnCount) ||
      item.evidence.warnCount < 0
    ) {
      fail("INVALID_INPUT", "docx package counts must be non-negative integers");
    }
    byId.set(item.objectId, item.evidence);
  }
  let failed = false;
  let warned = false;
  let passed = 0;
  for (const conversationId of conversationIds) {
    const item = byId.get(conversationId);
    if (item === undefined) {
      continue;
    }
    const inconsistentPass = item.disposition === "pass" &&
      (item.failCount > 0 || item.warnCount > 0 || item.cleanFidelityAllowed !== true);
    if (item.disposition === "fail" || item.failCount > 0 || inconsistentPass) {
      failed = true;
    } else if (
      item.disposition === "warn" ||
      item.warnCount > 0 ||
      item.cleanFidelityAllowed !== true
    ) {
      warned = true;
    } else {
      passed += 1;
    }
  }
  if (failed) {
    return {
      verified: false,
      implemented: true,
      state: "fail",
      claimsSuccess: false,
      blocks: true,
      reason: "docx-package-failed",
    };
  }
  if (warned) {
    return {
      verified: false,
      implemented: true,
      state: "warn",
      claimsSuccess: false,
      blocks: true,
      reason: "docx-package-warn",
    };
  }
  if (passed === conversationIds.length) {
    return {
      verified: true,
      implemented: true,
      state: "pass",
      claimsSuccess: true,
      blocks: false,
      reason: null,
    };
  }
  return {
    verified: false,
    implemented: true,
    state: "incomplete",
    claimsSuccess: false,
    blocks: true,
    reason: "docx-package-incomplete",
  };
}

export function evaluateCompletion(
  input: CompletionEvaluationInput,
): ExecutionReport {
  const runId = assertRunId(input.runId);
  const startedAt = assertTimestamp(input.startedAt, "startedAt");
  const endedAt = assertTimestamp(input.endedAt, "endedAt");
  if (endedAt < startedAt) {
    fail("INVALID_INPUT", "endedAt is earlier than startedAt");
  }
  if (input.scope.description.trim().length === 0) {
    fail("INVALID_INPUT", "scope description must be non-empty");
  }
  assertCount(input.unresolvedCollisionCount, "unresolvedCollisionCount");
  const objects = uniqueObjects(input.selectedObjects);
  const selected = [...objects.values()];
  if (selected.length === 0) {
    fail("INVALID_INPUT", "completion requires at least one selected object");
  }
  const conversationIds = idsOf(selected, "conversation");
  const attachmentIds = idsOf(selected, "attachment");
  const projectSourceIds = idsOf(selected, "project-source");
  if (
    !sameIds(conversationIds, input.scope.conversationIds) ||
    !sameIds(attachmentIds, input.scope.attachmentIds) ||
    !sameIds(projectSourceIds, input.scope.projectSourceIds)
  ) {
    fail("SCOPE_MISMATCH", "scope ids do not match selected objects");
  }
  if (conversationIds.length === 0) {
    fail("INVALID_INPUT", "completion requires at least one selected conversation");
  }

  const workflowClaim = input.workflowReport as
    | (ArchiveWorkflowRunReport & { finalCompletionClassified: boolean })
    | null;
  if (
    workflowClaim !== null &&
    (
      workflowClaim.finalCompletionClassified !== false ||
      workflowClaim.finalCompletionAuthority !== "T030"
    )
  ) {
    fail(
      "WORKFLOW_COMPLETION_CLAIM",
      "T021 cannot declare final completion",
    );
  }

  const reasons = new Set<string>();
  for (const issue of input.completionEvidenceIssues ?? []) {
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(issue)) {
      fail(
        "INVALID_INPUT",
        "completion evidence issue codes must be bounded lowercase tokens",
      );
    }
    pushReason(reasons, "completion-evidence:" + issue);
  }
  const partition: TerminalPartitionEntry[] = [];

  const sourceById = new Map<string, SourceContentObservation>();
  for (const observation of input.sourceContent) {
    assertObjectId(observation.objectId, "source");
    if (sourceById.has(observation.objectId)) {
      fail("DUPLICATE_OBJECT", "duplicate source/content observation");
    }
    sourceById.set(observation.objectId, observation);
  }
  const assetById = new Map<string, AssetObservation>();
  for (const observation of input.assets) {
    assertObjectId(observation.objectId, "asset");
    if (assetById.has(observation.objectId)) {
      fail("DUPLICATE_OBJECT", "duplicate asset observation");
    }
    assetById.set(observation.objectId, observation);
  }
  const verifierById = new Map<string, VerifierObservation>();
  for (const observation of input.verifiers) {
    assertObjectId(observation.objectId, "verifier");
    if (verifierById.has(observation.objectId)) {
      fail("DUPLICATE_OBJECT", "duplicate verifier observation");
    }
    verifierById.set(observation.objectId, observation);
  }
  const transactionById = new Map<string, TransactionObservation>();
  for (const observation of input.transactions) {
    assertObjectId(observation.objectId, "transaction");
    if (transactionById.has(observation.objectId)) {
      fail("DUPLICATE_OBJECT", "duplicate transaction observation");
    }
    transactionById.set(observation.objectId, observation);
  }

  const sourceStates: ("complete" | "partial" | "unknown" | "missing")[] = [];
  const contentStates: ContentState[] = [];
  const committedIds: string[] = [];

  for (const object of selected.filter((item) => item.kind === "conversation")) {
    const assigned = assignTerminal(object.observedState);
    partition.push(Object.freeze({
      objectId: object.objectId,
      kind: "conversation",
      observedState: object.observedState,
      terminalClass: assigned.terminalClass,
      nonTerminal: assigned.nonTerminal,
    }));
    if (assigned.nonTerminal) {
      pushReason(reasons, "non-terminal-object");
    }
    if (object.observedState === "retry_wait") {
      pushReason(reasons, "retry-wait");
    }
    if (assigned.terminalClass === "failed") {
      pushReason(reasons, "failed-object");
    }
    if (
      assigned.terminalClass === "complete" &&
      transactionById.get(
        object.objectId,
      )?.state === "COMMITTED"
    ) {
      committedIds.push(object.objectId);
    }

    const source = sourceById.get(object.objectId);
    if (source === undefined) {
      fail("INVALID_INPUT", "missing source/content observation");
    }
    const sourceState = sourceStateFor(source);
    sourceStates.push(sourceState);
    contentStates.push(source.contentState);
    if (sourceState === "partial") {
      pushReason(
        reasons,
        source.trustClass === "structured-complete"
          ? "partial-source"
          : "non-structured-source",
      );
      if (source.sourceCompleteness === "PARTIAL") {
        pushReason(reasons, "partial-source");
      }
    } else if (sourceState === "unknown") {
      pushReason(reasons, "unknown-source");
    }
    if (source.contentState === "partial") {
      pushReason(reasons, "partial-content");
    } else if (source.contentState === "unknown") {
      pushReason(reasons, "unknown-content");
    } else if (source.contentState === "missing") {
      pushReason(reasons, "missing-content");
    } else if (source.contentState === "failed") {
      pushReason(reasons, "failed-content");
    }
    if (source.rendererSucceeded && sourceState !== "complete") {
      pushReason(reasons, "renderer-cannot-upgrade-source");
    }
  }

  for (const object of selected.filter((item) => item.kind === "project-source")) {
    const assigned = assignTerminal(object.observedState);
    partition.push(Object.freeze({
      objectId: object.objectId,
      kind: "project-source",
      observedState: object.observedState,
      terminalClass: assigned.terminalClass,
      nonTerminal: assigned.nonTerminal,
    }));
    if (assigned.nonTerminal) {
      pushReason(reasons, "non-terminal-object");
    }
    if (object.observedState === "retry_wait") {
      pushReason(reasons, "retry-wait");
    }
    if (assigned.terminalClass === "partial") {
      pushReason(reasons, "partial-source");
    }
    if (assigned.terminalClass === "failed") {
      pushReason(reasons, "failed-object");
    }
  }

  const assetStates: AssetObservationState[] = [];
  for (const object of selected.filter((item) => item.kind === "attachment")) {
    const asset = assetById.get(object.objectId);
    if (asset === undefined) {
      fail("INVALID_INPUT", "missing asset observation");
    }
    assetStates.push(asset.state);
    let observed = object.observedState;
    if (asset.state !== "present" && observed === "complete") {
      observed = "unavailable";
      pushReason(reasons, "asset-object-disagreement");
    }
    const assigned = assignTerminal(observed);
    partition.push(Object.freeze({
      objectId: object.objectId,
      kind: "attachment",
      observedState: observed,
      terminalClass: asset.state === "present"
        ? assigned.terminalClass
        : asset.state === "missing" || asset.state === "unavailable"
          ? "unavailable"
          : asset.state === "failed"
            ? "failed"
            : "interrupted",
      nonTerminal: asset.state === "pending" || asset.state === "retry_wait" || assigned.nonTerminal,
    }));
    if (asset.state === "missing") {
      pushReason(reasons, "missing-asset");
    } else if (asset.state === "unavailable") {
      pushReason(reasons, "unavailable-asset");
    } else if (asset.state === "failed") {
      pushReason(reasons, "failed-asset");
    } else if (asset.state === "pending") {
      pushReason(reasons, "pending-asset");
    } else if (asset.state === "retry_wait") {
      pushReason(reasons, "retry-wait");
    }
  }
  if (assetById.size !== attachmentIds.length) {
    fail("SCOPE_MISMATCH", "asset observations do not match selected attachments");
  }

  const markdownFidelity = projectMarkdownFidelity(
    conversationIds,
    input.markdownFidelityEvidence,
  );
  const docxPackage = projectDocxPackage(
    conversationIds,
    input.docxPackageEvidence,
  );

  let outputBlocks = false;
  const outputPresenceStates: OutputPresence[] = [];
  const outputKeys = new Set<string>();
  for (const output of input.outputs) {
    assertObjectId(output.objectId, "output");
    if (!(REQUIRED_TRANSACTION_ARTIFACT_ROLES as readonly string[]).includes(output.role)) {
      fail("INVALID_INPUT", "output role is not a required transaction artifact");
    }
    const key = output.objectId + ":" + output.role;
    if (outputKeys.has(key)) {
      fail("DUPLICATE_OBJECT", "duplicate required output observation");
    }
    outputKeys.add(key);
  }

  for (const conversationId of conversationIds) {
    const conversation = partition.find((entry) =>
      entry.kind === "conversation" && entry.objectId === conversationId,
    );
    if (conversation === undefined) {
      fail("INVALID_INPUT", "conversation partition entry is missing");
    }
    for (const role of REQUIRED_TRANSACTION_ARTIFACT_ROLES) {
      const output = input.outputs.find((item) =>
        item.objectId === conversationId && item.role === role,
      );
      if (output === undefined) {
        fail("INVALID_INPUT", "missing required output observation");
      }
      const quiet = isQuiet(conversation) || conversation.nonTerminal;
      let terminalClass: TerminalObjectClass;
      let observedState: ObservedObjectState;
      let nonTerminal = false;
      let derivedPresence: OutputPresence = "not-applicable";
      if (output.presence === "present") {
        terminalClass = "complete";
        observedState = "complete";
        derivedPresence = "present";
      } else if (output.presence === "missing") {
        terminalClass = "failed";
        observedState = "failed";
        derivedPresence = "missing";
        outputBlocks = true;
        pushReason(reasons, "missing-output");
      } else if (quiet) {
        terminalClass = conversation.nonTerminal
          ? "interrupted"
          : conversation.terminalClass;
        observedState = conversation.observedState;
        nonTerminal = conversation.nonTerminal;
      } else {
        terminalClass = "failed";
        observedState = "failed";
        derivedPresence = "missing";
        outputBlocks = true;
        pushReason(reasons, "missing-output");
      }
      outputPresenceStates.push(derivedPresence);
      partition.push(Object.freeze({
        objectId: conversationId + ":" + role,
        kind: "required-output",
        observedState,
        terminalClass,
        nonTerminal,
      }));
      if (output.producerSucceeded && output.presence !== "present") {
        pushReason(reasons, "producer-output-not-verifier");
      }
    }
  }
  const outputPresence = worstOutputPresence(outputPresenceStates);

  let verifierBlocks = false;
  for (const conversationId of conversationIds) {
    const conversation = partition.find((entry) =>
      entry.kind === "conversation" && entry.objectId === conversationId,
    );
    if (conversation === undefined) {
      fail("INVALID_INPUT", "conversation partition entry is missing");
    }
    const verifier = verifierById.get(conversationId);
    if (verifier === undefined) {
      fail("INVALID_INPUT", "missing verifier observation");
    }
    const source = sourceById.get(conversationId);
    if (source === undefined) {
      fail("INVALID_INPUT", "missing source/content observation");
    }
    const quiet = isQuiet(conversation) || conversation.nonTerminal;
    let terminalClass: TerminalObjectClass = "interrupted";
    let observedState: ObservedObjectState = "pending";
    let nonTerminal = false;
    if (verifier.core === null) {
      if (quiet) {
        terminalClass = conversation.nonTerminal
          ? "interrupted"
          : conversation.terminalClass;
        observedState = conversation.observedState;
        nonTerminal = conversation.nonTerminal;
      } else {
        verifierBlocks = true;
        nonTerminal = true;
        pushReason(reasons, "verifier-not-run");
      }
    } else {
      const core = verifier.core;
      if (
        core.producerSuccessIsVerifierSuccess !== false ||
        core.markdownParserVerifierImplemented !== false ||
        core.docxPackageVerifierImplemented !== false ||
        core.verifier !== "T038"
      ) {
        verifierBlocks = true;
        pushReason(reasons, "rejected-fidelity-claim");
      }
      if (core.disposition === "fail" || core.failCount > 0) {
        terminalClass = "failed";
        observedState = "failed";
        verifierBlocks = true;
        pushReason(reasons, "verifier-failed");
      } else if (
        core.disposition === "warn" ||
        core.warnCount > 0 ||
        !core.cleanVerifiedCompleteAllowed ||
        !core.independentVerificationPassed ||
        !core.completenessPassed
      ) {
        terminalClass = "partial";
        observedState = "partial";
        verifierBlocks = true;
        if (core.disposition === "warn" || core.warnCount > 0) {
          pushReason(reasons, "verifier-warn");
        }
        if (!core.completenessPassed) {
          pushReason(reasons, "verifier-completeness-failed");
        }
        if (!core.independentVerificationPassed) {
          pushReason(reasons, "verifier-failed");
        }
      } else {
        terminalClass = "complete";
        observedState = "complete";
      }
      if (core.completenessPassed && sourceStateFor(source) !== "complete") {
        verifierBlocks = true;
        terminalClass = "partial";
        observedState = "partial";
        pushReason(reasons, "source-verifier-disagreement");
      }
    }
    if (verifier.producerVerificationStatus !== null) {
      const core = verifier.core;
      const producerClaimAccepted = core !== null &&
        core.disposition === "pass" &&
        core.cleanVerifiedCompleteAllowed &&
        core.completenessPassed &&
        core.independentVerificationPassed &&
        core.failCount === 0 &&
        core.warnCount === 0 &&
        sourceStateFor(source) === "complete";
      if (!producerClaimAccepted) {
        verifierBlocks = true;
        pushReason(reasons, "producer-success-not-verifier");
      }
    }
    partition.push(Object.freeze({
      objectId: conversationId + ":verification",
      kind: "verification-requirement",
      observedState,
      terminalClass,
      nonTerminal,
    }));
  }

  if (markdownFidelity.blocks) {
    outputBlocks = true;
    verifierBlocks = true;
    if (markdownFidelity.reason !== null) {
      pushReason(reasons, markdownFidelity.reason);
    }
  }
  if (docxPackage.blocks) {
    outputBlocks = true;
    verifierBlocks = true;
    if (docxPackage.reason !== null) {
      pushReason(reasons, docxPackage.reason);
    }
  }
  if (verifierById.size !== conversationIds.length) {
    fail("SCOPE_MISMATCH", "verifier observations do not match conversations");
  }

  const transactionItems = conversationIds.map((objectId) => {
    const found = transactionById.get(objectId);
    if (found === undefined) {
      fail("INVALID_INPUT", "missing transaction observation");
    }
    return Object.freeze({
      objectId,
      state: found.state,
    });
  });
  if (transactionById.size !== conversationIds.length) {
    fail("SCOPE_MISMATCH", "transaction observations do not match conversations");
  }
  const transaction = projectTransactionCompletionAxis(
    transactionItems,
    committedIds,
  );
  if (transaction.openCount > 0) {
    pushReason(reasons, "transaction-open");
  }
  if (transaction.recoveryRequiredCount > 0) {
    pushReason(reasons, "transaction-recovery-required");
  }
  if (transaction.abortedCount > 0) {
    pushReason(reasons, "transaction-aborted");
  }
  if (transaction.missingCount > 0) {
    pushReason(reasons, "transaction-missing");
  }
  for (const item of transactionItems) {
    if (item.state === "COMMITTED" && !committedIds.includes(item.objectId)) {
      pushReason(reasons, "transaction-object-disagreement");
    }
  }

  const index = projectIndexCompletionAxis(
    input.indexValidation,
    input.indexState,
  );
  if (!index.present) {
    pushReason(reasons, "index-missing");
  } else if (!index.valid) {
    pushReason(reasons, "index-invalid");
  }

  const loggerProjection = projectLoggerCompletionAxis(
    input.logger ?? {
      health: null,
      state: null,
      reconciled: null,
      lossTotal: null,
      summaryPath: null,
      manifestPath: null,
    },
  );
  if (input.logger === null) {
    pushReason(reasons, "logger-missing");
  } else {
    if (loggerProjection.failed) {
      pushReason(reasons, "logger-failed");
    } else if (loggerProjection.health === "DEGRADED") {
      pushReason(reasons, "logger-degraded");
    } else if (loggerProjection.health === "missing") {
      pushReason(reasons, "logger-missing");
    }
    if (loggerProjection.runState !== "FINALIZED") {
      pushReason(reasons, "logger-not-finalized");
    }
    if (loggerProjection.reconciled !== true) {
      pushReason(reasons, "logger-not-reconciled");
    }
    if (loggerProjection.lossTotal !== 0) {
      pushReason(reasons, "logger-loss");
    }
    if (
      input.logger.summaryPath !== forensicRunSummaryPath(runId) ||
      input.logger.manifestPath !== forensicRunManifestPath(runId)
    ) {
      pushReason(reasons, "forensic-locator-mismatch");
    }
  }

  const problemProjection = input.problems === null
    ? null
    : projectProblemCompletionAxis(input.problems);
  if (problemProjection === null) {
    pushReason(reasons, "problems-not-supplied");
  } else {
    if (problemProjection.blocksCleanComplete) {
      pushReason(reasons, "unresolved-problem");
    }
    if (problemProjection.retryWaitCount > 0) {
      pushReason(reasons, "retry-wait");
    }
    if (problemProjection.errorBearing) {
      pushReason(reasons, "unresolved-http-500");
    }
  }

  let filesystemState: "healthy" | "unhealthy" | "missing" = "missing";
  if (input.filesystem === null) {
    pushReason(reasons, "filesystem-missing");
  } else {
    assertCount(input.filesystem.issueCount, "filesystem.issueCount");
    filesystemState =
      input.filesystem.healthy === true && input.filesystem.issueCount === 0
        ? "healthy"
        : "unhealthy";
    if (filesystemState !== "healthy") {
      pushReason(reasons, "filesystem-unhealthy");
    }
  }

  if (input.catalogManifest === null) {
    pushReason(reasons, "catalog-missing");
  } else {
    if (input.catalogManifest.reconciled !== true) {
      pushReason(reasons, "catalog-not-reconciled");
    }
    if (input.catalogManifest.integrityReconciled !== true) {
      pushReason(reasons, "integrity-not-reconciled");
    }
  }

  if (input.accounting === null) {
    pushReason(reasons, "accounting-missing");
  } else {
    for (const [label, value] of Object.entries(input.accounting)) {
      assertCount(value, label);
    }
    if (
      !accountingBelongsToSelectedSet(
        input.accounting,
        conversationIds.length,
      )
    ) {
      pushReason(reasons, "accounting-contradiction");
    }
  }

  let collisionCount: number | null = null;
  let manuallyResolvedCount: number | null = null;
  let automaticallyVersionedCount: number | null = null;
  let exactResultingPaths: readonly string[] | null = null;
  if (input.collisions === null) {
    pushReason(reasons, "collisions-missing");
  } else {
    collisionCount = input.collisions.collisionCount;
    manuallyResolvedCount = input.collisions.manuallyResolvedCount;
    automaticallyVersionedCount = input.collisions.automaticallyVersionedCount;
    exactResultingPaths = Object.freeze([...input.collisions.exactResultingPaths]);
    if (
      input.collisions.collisionCount !== input.collisions.outcomes.length ||
      input.collisions.manuallyResolvedCount +
        input.collisions.automaticallyVersionedCount !==
        input.collisions.collisionCount
    ) {
      pushReason(reasons, "collision-summary-contradiction");
    }
  }
  if (input.unresolvedCollisionCount > 0) {
    pushReason(reasons, "unresolved-collision");
  }

  if (
    workflowClaim !== null &&
    (
      workflowClaim.runId !== runId ||
      workflowClaim.mode !== input.mode ||
      workflowClaim.summary.selected !== conversationIds.length
    )
  ) {
    pushReason(reasons, "workflow-summary-contradiction");
  }

  const assetAxisState:
    | "complete"
    | "missing"
    | "unavailable"
    | "failed"
    | "pending"
    | "retry-wait"
    | "not-applicable" =
    attachmentIds.length === 0
      ? "not-applicable"
      : assetStates.includes("retry_wait")
        ? "retry-wait"
        : assetStates.includes("pending")
          ? "pending"
          : assetStates.includes("missing")
            ? "missing"
            : assetStates.includes("unavailable")
              ? "unavailable"
              : assetStates.includes("failed")
                ? "failed"
                : "complete";

  const sourceAxis = worstSource(sourceStates);
  const contentAxis = worstContent(contentStates);
  if (sourceAxis !== "complete") {
    if (sourceAxis === "missing") {
      pushReason(reasons, "missing-source");
    }
  }
  if (contentAxis !== "complete" && contentStates.length > 0) {
    // specific content reasons were recorded per object
  }

  for (const entry of partition) {
    if (entry.terminalClass !== "complete") {
      pushReason(reasons, "terminal-not-complete");
      break;
    }
  }

  if (outputPresence === "missing") {
    pushReason(reasons, "missing-output");
  }
  if (verifierBlocks) {
    // specific verifier reasons already recorded
  }
  if (loggerProjection.blocksCleanComplete) {
    // specific logger reasons already recorded when logger is present
  }
  if (transaction.blocksCleanComplete) {
    // specific transaction reasons already recorded
  }
  if (index.blocksCleanComplete && index.present && index.valid) {
    pushReason(reasons, "index-invalid");
  }

  const blockingReasons = Object.freeze(
    [...reasons].sort(
      compareCodeUnitStrings,
    ),
  );
  const cleanComplete = blockingReasons.length === 0;
  const conversationEntries = partition.filter((entry) =>
    entry.kind === "conversation",
  );
  const anyComplete = conversationEntries.some((entry) =>
    entry.terminalClass === "complete",
  );
  const allQuietCancelled = conversationEntries.every((entry) =>
    entry.terminalClass === "cancelled_before_start" ||
    entry.terminalClass === "skipped_by_user",
  );
  const explicitFailure = blockingReasons.some((reason) =>
    FAILED_HEADLINE_REASONS.has(reason),
  );
  const headline: CompletionHeadline = cleanComplete
    ? "clean-complete"
    : allQuietCancelled && !explicitFailure
      ? "cancelled"
      : explicitFailure && !anyComplete
        ? "failed"
        : "partial";
  const errorBearing =
    problemProjection?.errorBearing === true ||
    loggerProjection.failed ||
    partition.some((entry) => entry.terminalClass === "failed");

  const report: ExecutionReport = {
    schemaVersion: 1,
    authority: "T030",
    evaluatorVersion: COMPLETION_EVALUATOR_VERSION,
    productBuildId: PRODUCT_BUILD_ID,
    workflowCanDeclareFinalCompletion: false,
    producerSuccessIsVerifierSuccess: false,
    markdownFidelityVerified: markdownFidelity.verified,
    docxPackageVerified: docxPackage.verified,
    markdownParserVerifierImplemented: markdownFidelity.implemented,
    docxPackageVerifierImplemented: docxPackage.implemented,
    runId,
    mode: input.mode,
    scope: Object.freeze({
      description: input.scope.description.trim(),
      conversationIds: Object.freeze([...conversationIds].sort()),
      attachmentIds: Object.freeze([...attachmentIds].sort()),
      projectSourceIds: Object.freeze([...projectSourceIds].sort()),
    }),
    startedAt,
    endedAt,
    headline,
    cleanComplete,
    errorBearing,
    terminalPartition: Object.freeze({
      objects: Object.freeze(partition),
    }),
    axes: Object.freeze({
      sourceContent: Object.freeze({
        sourceState: sourceAxis,
        contentState: contentAxis,
        rendererCanUpgradeSource: false as const,
        blocksCleanComplete: sourceAxis !== "complete" || contentAxis !== "complete",
      }),
      asset: Object.freeze({
        state: assetAxisState,
        blocksCleanComplete: assetAxisState !== "complete" && assetAxisState !== "not-applicable",
      }),
      output: Object.freeze({
        presence: outputPresence,
        markdownFidelity: markdownFidelity.state,
        docxPackageVerification: docxPackage.state,
        claimsMarkdownFidelity: markdownFidelity.claimsSuccess,
        claimsDocxPackageVerification: docxPackage.claimsSuccess,
        blocksCleanComplete: outputBlocks || outputPresence === "missing",
      }),
      verifier: Object.freeze({
        coreOwner: "T038" as const,
        markdownParserOwner: "T039" as const,
        docxPackageOwner: "T040" as const,
        markdownParserImplemented: markdownFidelity.implemented,
        docxPackageImplemented: docxPackage.implemented,
        successClaimedForMarkdownParser: markdownFidelity.claimsSuccess,
        successClaimedForDocxPackage: docxPackage.claimsSuccess,
        producerSuccessIgnored: true as const,
        blocksCleanComplete: verifierBlocks,
      }),
      logger: Object.freeze({
        owner: "T028" as const,
        health: loggerProjection.health,
        runState: loggerProjection.runState,
        failed: loggerProjection.failed,
        blocksCleanComplete: loggerProjection.blocksCleanComplete,
      }),
      problem: Object.freeze({
        owner: "T020" as const,
        unresolvedCount: problemProjection?.unresolvedCount ?? 0,
        retryWaitCount: problemProjection?.retryWaitCount ?? 0,
        unresolvedHttp5xxCount: problemProjection?.unresolvedHttp5xxCount ?? 0,
        http5xx: Object.freeze(
          (problemProjection?.http5xx ?? []).map((item) => Object.freeze({
            problemId: item.problemId,
            state: item.state,
            conversationId: item.conversationId,
            lastHttpStatus: item.lastHttpStatus,
          })),
        ),
        errorBearing: problemProjection?.errorBearing ?? false,
        blocksCleanComplete: problemProjection === null || problemProjection.blocksCleanComplete,
      }),
      transaction: Object.freeze({
        owner: "T006" as const,
        blocksCleanComplete: transaction.blocksCleanComplete,
      }),
      index: Object.freeze({
        owner: "T011" as const,
        present: index.present,
        valid: index.valid,
        blocksCleanComplete: index.blocksCleanComplete,
      }),
      filesystem: Object.freeze({
        state: filesystemState,
        blocksCleanComplete: filesystemState !== "healthy",
      }),
      catalogManifest: Object.freeze({
        reconciled: input.catalogManifest?.reconciled ?? null,
        integrityReconciled: input.catalogManifest?.integrityReconciled ?? null,
        blocksCleanComplete: input.catalogManifest === null ||
          input.catalogManifest.reconciled !== true ||
          input.catalogManifest.integrityReconciled !== true,
      }),
    }),
    accounting: input.accounting === null
      ? null
      : Object.freeze({ ...input.accounting }),
    collisions: Object.freeze({
      unresolvedCollisionCount: input.unresolvedCollisionCount,
      collisionCount,
      manuallyResolvedCount,
      automaticallyVersionedCount,
      exactResultingPaths,
    }),
    forensicLogLocator: Object.freeze({
      summaryPath: input.logger?.summaryPath ?? null,
      manifestPath: input.logger?.manifestPath ?? null,
      executionReportPath: executionReportPath(runId),
    }),
    blockingReasons,
    relativePath: executionReportPath(runId),
    persisted: false,
  };

  if (report.cleanComplete !== (report.blockingReasons.length === 0)) {
    fail("INVALID_INPUT", "clean completion flag disagreed with blocking reasons");
  }
  if (
    report.cleanComplete &&
    (
      report.axes.sourceContent.blocksCleanComplete ||
      report.axes.asset.blocksCleanComplete ||
      report.axes.output.blocksCleanComplete ||
      report.axes.verifier.blocksCleanComplete ||
      report.axes.logger.blocksCleanComplete ||
      report.axes.problem.blocksCleanComplete ||
      report.axes.transaction.blocksCleanComplete ||
      report.axes.index.blocksCleanComplete ||
      report.axes.filesystem.blocksCleanComplete ||
      report.axes.catalogManifest.blocksCleanComplete
    )
  ) {
    fail("INVALID_INPUT", "an axis blocked clean completion after it was granted");
  }
  return Object.freeze(report);
}

function assertDurableReport(report: ExecutionReport): void {
  if (
    report.schemaVersion !== 1 ||
    report.authority !== "T030" ||
    report.workflowCanDeclareFinalCompletion !== false ||
    report.producerSuccessIsVerifierSuccess !== false ||
    !markdownEvidenceConsistent(report) ||
    report.axes.sourceContent.rendererCanUpgradeSource !== false ||
    report.relativePath !== executionReportPath(report.runId)
  ) {
    fail("CORRUPT_REPORT", "execution report violates the T030 completion contract");
  }
}



function docxEvidenceConsistent(
  report: ExecutionReport,
  output: ExecutionReport["axes"]["output"],
  verifier: ExecutionReport["axes"]["verifier"],
): boolean {
  if (!report.docxPackageVerifierImplemented) {
    return report.docxPackageVerified === false &&
      output.docxPackageVerification === "not-implemented" &&
      output.claimsDocxPackageVerification === false &&
      verifier.docxPackageImplemented === false &&
      verifier.successClaimedForDocxPackage === false;
  }
  if (verifier.docxPackageImplemented !== true) {
    return false;
  }
  if (report.docxPackageVerified) {
    return output.docxPackageVerification === "pass" &&
      output.claimsDocxPackageVerification === true &&
      verifier.successClaimedForDocxPackage === true;
  }
  return output.claimsDocxPackageVerification === false &&
    verifier.successClaimedForDocxPackage === false &&
    (
      output.docxPackageVerification === "warn" ||
      output.docxPackageVerification === "fail" ||
      output.docxPackageVerification === "incomplete"
    );
}

function markdownEvidenceConsistent(report: ExecutionReport): boolean {
  const output = report.axes.output;
  const verifier = report.axes.verifier;
  if (!docxEvidenceConsistent(report, output, verifier)) {
    return false;
  }
  if (!report.markdownParserVerifierImplemented) {
    return report.markdownFidelityVerified === false &&
      output.markdownFidelity === "not-implemented" &&
      output.claimsMarkdownFidelity === false &&
      verifier.markdownParserImplemented === false &&
      verifier.successClaimedForMarkdownParser === false;
  }
  if (verifier.markdownParserImplemented !== true) {
    return false;
  }
  if (report.markdownFidelityVerified) {
    return output.markdownFidelity === "pass" &&
      output.claimsMarkdownFidelity === true &&
      verifier.successClaimedForMarkdownParser === true;
  }
  return output.claimsMarkdownFidelity === false &&
    verifier.successClaimedForMarkdownParser === false &&
    (
      output.markdownFidelity === "warn" ||
      output.markdownFidelity === "fail" ||
      output.markdownFidelity === "incomplete"
    );
}

function parsePersistedExecutionReportBytes(
  bytes: Uint8Array,
  expectedPath: string,
): ExecutionReport {
  let parsed: ExecutionReport;
  try {
    parsed = JSON.parse(
      new TextDecoder().decode(bytes),
    ) as ExecutionReport;
  } catch {
    fail(
      "CORRUPT_REPORT",
      "execution report is not JSON",
    );
  }
  assertDurableReport(parsed);
  if (
    parsed.persisted !== true ||
    parsed.relativePath !== expectedPath
  ) {
    fail(
      "CORRUPT_REPORT",
      "execution report is not a persisted T030 report",
    );
  }
  return parsed;
}

async function durableExecutionReportFileValid(
  filesystem: ArchiveFileSystem,
  filePath: string,
  canonicalPath: string,
): Promise<boolean> {
  if (!(await filesystem.fileExists(filePath))) {
    return false;
  }
  try {
    parsePersistedExecutionReportBytes(
      await readAll(filesystem, filePath),
      canonicalPath,
    );
    return true;
  } catch {
    return false;
  }
}

async function reconcileExecutionReportReplacement(
  filesystem: ArchiveFileSystem,
  canonicalPath: string,
): Promise<void> {
  const paths = safeReplacePaths(canonicalPath);
  const inspection =
    await inspectSafeReplace(
      filesystem,
      paths,
    );

  switch (inspection.state) {
    case "empty":
    case "stable-target":
      return;

    case "staged-new-target":
      await cleanupSafeReplaceEvidence(
        filesystem,
        paths,
        {
          removeStaged: true,
          removePrevious: false,
        },
      );
      return;

    case "staged-existing-target": {
      if (
        await durableExecutionReportFileValid(
          filesystem,
          paths.targetPath,
          canonicalPath,
        )
      ) {
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: false,
          },
        );
        return;
      }
      if (
        await durableExecutionReportFileValid(
          filesystem,
          paths.stagedPath,
          canonicalPath,
        )
      ) {
        await recoverSafeReplace(
          filesystem,
          paths,
          "reapply-staged",
        );
        if (
          !(await durableExecutionReportFileValid(
            filesystem,
            paths.targetPath,
            canonicalPath,
          ))
        ) {
          fail(
            "DURABLE_REPORT_MISMATCH",
            "recovered execution report did not validate",
          );
        }
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: false,
          },
        );
        return;
      }
      fail(
        "CORRUPT_REPORT",
        "execution report replacement residue contains no valid report",
      );
    }

    case "recoverable-promotion": {
      if (
        await durableExecutionReportFileValid(
          filesystem,
          paths.previousPath,
          canonicalPath,
        )
      ) {
        await recoverSafeReplace(
          filesystem,
          paths,
          "restore-previous",
        );
        if (
          !(await durableExecutionReportFileValid(
            filesystem,
            paths.targetPath,
            canonicalPath,
          ))
        ) {
          fail(
            "DURABLE_REPORT_MISMATCH",
            "restored execution report did not validate",
          );
        }
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: true,
          },
        );
        return;
      }
      if (
        await durableExecutionReportFileValid(
          filesystem,
          paths.targetPath,
          canonicalPath,
        )
      ) {
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: true,
          },
        );
        return;
      }
      if (
        await durableExecutionReportFileValid(
          filesystem,
          paths.stagedPath,
          canonicalPath,
        )
      ) {
        await recoverSafeReplace(
          filesystem,
          paths,
          "reapply-staged",
        );
        if (
          !(await durableExecutionReportFileValid(
            filesystem,
            paths.targetPath,
            canonicalPath,
          ))
        ) {
          fail(
            "DURABLE_REPORT_MISMATCH",
            "reapplied execution report did not validate",
          );
        }
        await cleanupSafeReplaceEvidence(
          filesystem,
          paths,
          {
            removeStaged: true,
            removePrevious: true,
          },
        );
        return;
      }
      fail(
        "CORRUPT_REPORT",
        "execution report promotion residue contains no valid report",
      );
    }

    case "previous-only-recovery":
      if (
        !(await durableExecutionReportFileValid(
          filesystem,
          paths.previousPath,
          canonicalPath,
        ))
      ) {
        fail(
          "CORRUPT_REPORT",
          "previous execution report recovery evidence is invalid",
        );
      }
      await recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      );
      await cleanupSafeReplaceEvidence(
        filesystem,
        paths,
        {
          removeStaged: false,
          removePrevious: true,
        },
      );
      return;

    case "ambiguous-residue":
      fail(
        "CORRUPT_REPORT",
        "execution report replacement residue is ambiguous",
      );
  }
}

export async function persistExecutionReport(
  filesystem: ArchiveFileSystem,
  report: ExecutionReport,
): Promise<PersistedExecutionReport> {
  assertDurableReport(report);
  const durable: ExecutionReport = Object.freeze({
    ...report,
    persisted: true,
  });
  const payload = stableStringify(durable);
  const bytes = textBytes(payload);
  const paths =
    safeReplacePaths(
      report.relativePath,
    );

  await reconcileExecutionReportReplacement(
    filesystem,
    report.relativePath,
  );
  await stageReplacement(
    filesystem,
    paths,
    [bytes],
  );
  await promoteStagedReplacement(
    filesystem,
    paths,
  );

  const readBack = await readAll(
    filesystem,
    report.relativePath,
  );
  const readText =
    new TextDecoder().decode(readBack);
  if (readText !== payload) {
    fail(
      "DURABLE_REPORT_MISMATCH",
      "execution report readback did not match",
    );
  }
  const parsed =
    parsePersistedExecutionReportBytes(
      readBack,
      report.relativePath,
    );
  if (
    stableStringify(parsed) !== payload
  ) {
    fail(
      "DURABLE_REPORT_MISMATCH",
      "persisted execution report was not durable",
    );
  }

  await cleanupSafeReplaceEvidence(
    filesystem,
    paths,
    {
      removeStaged: true,
      removePrevious: true,
    },
  );

  return Object.freeze({
    path: report.relativePath,
    sha256: sha256Bytes(bytes),
    byteLength: bytes.byteLength,
    report: parsed,
  });
}

export async function readExecutionReport(
  filesystem: ArchiveFileSystem,
  runId: string,
): Promise<ExecutionReport> {
  const path =
    executionReportPath(
      assertRunId(runId),
    );
  await reconcileExecutionReportReplacement(
    filesystem,
    path,
  );
  if (!(await filesystem.fileExists(path))) {
    fail(
      "REPORT_NOT_FOUND",
      "durable execution report does not exist",
    );
  }
  const parsed =
    parsePersistedExecutionReportBytes(
      await readAll(filesystem, path),
      path,
    );
  if (parsed.runId !== runId) {
    fail(
      "CORRUPT_REPORT",
      "execution report runId does not match its durable path",
    );
  }
  return parsed;
}
