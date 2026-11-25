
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
  StreamingSha256,
} from "../security/sha256.js";
import {
  createForensicPrivacyTransform,
} from "../security/privacy-redaction.js";

export const FORENSIC_LOG_SCHEMA_VERSION = 1 as const;
export const FORENSIC_LOG_MANIFEST_VERSION = 1 as const;
export const FORENSIC_LOG_ROOT = "_logs" as const;
export const DEFAULT_FORENSIC_SEGMENT_MAX_BYTES =
  64 * 1024 * 1024;
export const DEFAULT_FORENSIC_EVENT_MAX_BYTES =
  1024 * 1024;
export const MAX_FORENSIC_SEGMENTS = 10_000;
export const MIN_RETAINED_FORENSIC_RUNS = 7 as const;
export const FORENSIC_RUN_RETENTION_POLICY =
  "retain-all-no-automatic-pruning-with-seven-run-ui-floor" as const;

export const FORENSIC_EVENT_CATEGORIES = [
  "run",
  "ui",
  "api",
  "acquisition",
  "processing",
  "filesystem",
  "catalog",
  "verification",
  "error",
  "logger",
] as const;

export type ForensicEventCategory =
  (typeof FORENSIC_EVENT_CATEGORIES)[number];

export type ForensicEventSeverity =
  | "debug"
  | "info"
  | "warn"
  | "error"
  | "fatal";

export type ForensicLoggerHealth =
  | "HEALTHY"
  | "DEGRADED"
  | "FAILED";

export type ForensicRunLogState =
  | "ACTIVE"
  | "PAUSED"
  | "FINALIZED"
  | "FAILED";

export type ForensicJsonValue =
  | null
  | boolean
  | number
  | string
  | readonly ForensicJsonValue[]
  | {
      readonly [key: string]: ForensicJsonValue;
    };

export type ForensicJsonObject = Readonly<
  Record<string, ForensicJsonValue>
>;

export interface ForensicEventInput {
  readonly category: ForensicEventCategory;
  readonly eventType: string;
  readonly occurredAt: string;
  readonly severity?: ForensicEventSeverity;
  readonly message?: string | null;
  readonly data?: ForensicJsonObject;
}

export interface ForensicEvent {
  readonly schemaVersion:
    typeof FORENSIC_LOG_SCHEMA_VERSION;
  readonly runId: string;
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly sequence: number;
  readonly category: ForensicEventCategory;
  readonly eventType: string;
  readonly severity: ForensicEventSeverity;
  readonly occurredAt: string;
  readonly capturedAt: string;
  readonly persistedAt: string;
  readonly message: string | null;
  readonly data: ForensicJsonObject;
}

export interface ForensicAttemptEvidence {
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly reason: string;
  readonly startedAt: string;
  readonly firstAssignedSequence: number;
}

export interface ForensicSegmentEvidence {
  readonly partNumber: number;
  readonly path: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly eventCount: number;
  readonly firstSequence: number;
  readonly lastSequence: number;
  readonly continuitySha256: string;
}

export interface ForensicLossCounters {
  readonly preInit: number;
  readonly truncated: number;
  readonly persistence: number;
  readonly index: number;
  readonly flush: number;
  readonly total: number;
}

export interface ForensicFinalFlushEvidence {
  readonly quiescent: true;
  readonly flushedAt: string;
  readonly lastAssignedSequence: number;
  readonly durableEventCount: number;
  readonly indexedEventCount: number;
  readonly missingAssignedSequenceCount: number;
  readonly sequenceReconciled: boolean;
  readonly durableCountReconciled: boolean;
  readonly indexCountReconciled: boolean;
  readonly integrityContinuityReconciled: boolean;
}

export interface ForensicRunManifest {
  readonly manifestVersion:
    typeof FORENSIC_LOG_MANIFEST_VERSION;
  readonly runId: string;
  readonly state: ForensicRunLogState;
  readonly loggerHealth: ForensicLoggerHealth;
  readonly summaryPath: string;
  readonly summarySha256?: string | null;
  readonly manifestPath: string;
  readonly segmentMaxBytes: number;
  readonly eventMaxBytes: number;
  readonly attempts: readonly ForensicAttemptEvidence[];
  readonly segments: readonly ForensicSegmentEvidence[];
  readonly lastAssignedSequence: number;
  readonly durableEventCount: number;
  readonly indexedEventCount: number;
  readonly integrityContinuitySha256: string;
  readonly loss: ForensicLossCounters;
  readonly finalFlush: ForensicFinalFlushEvidence | null;
  readonly updatedAt: string;
}

export interface ForensicLoggerClock {
  now(): string;
}

export interface ForensicEventPayload {
  readonly message: string | null;
  readonly data: ForensicJsonObject;
}

export type ForensicEventPayloadTransform = (
  payload: ForensicEventPayload,
  context: Readonly<{
    runId: string;
    attemptId: string;
    attemptNumber: number;
    sequence: number;
    category: ForensicEventCategory;
    eventType: string;
  }>,
) => ForensicEventPayload;

export interface OpenForensicLoggerInput {
  readonly runId: string;
  readonly attemptId: string;
  readonly attemptReason: string;
  readonly startedAt: string;
  readonly preInitLostEvents?: number;
  readonly segmentMaxBytes?: number;
  readonly eventMaxBytes?: number;
  readonly clock?: ForensicLoggerClock;
  readonly payloadTransform?: ForensicEventPayloadTransform;
}

export interface ForensicRecordResult {
  readonly sequence: number;
  readonly state:
    | "INDEXED"
    | "DURABLE_UNINDEXED"
    | "LOST";
  readonly event: ForensicEvent | null;
  readonly loggerHealth: ForensicLoggerHealth;
}

export interface ForensicLoggerSnapshot {
  readonly runId: string;
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly acceptingEvents: boolean;
  readonly state: ForensicRunLogState;
  readonly loggerHealth: ForensicLoggerHealth;
  readonly lastAssignedSequence: number;
  readonly durableEventCount: number;
  readonly indexedEventCount: number;
  readonly loss: ForensicLossCounters;
  readonly segmentCount: number;
}

export interface ForensicRunScan {
  readonly segments: readonly ForensicSegmentEvidence[];
  readonly durableEventCount: number;
  readonly maxSequence: number;
  readonly integrityContinuitySha256: string;
  readonly sequenceStrictlyIncreasing: boolean;
}

export interface ForensicReconciliationResult {
  readonly manifest: ForensicRunManifest;
  readonly repaired: boolean;
  readonly issues: readonly string[];
}

export interface ForensicVerificationResult {
  readonly valid: boolean;
  readonly issues: readonly string[];
  readonly manifest: ForensicRunManifest;
  readonly scan: ForensicRunScan;
}

export interface FinalizeForensicLoggerInput {
  readonly finalizedAt: string;
  readonly runStatus: string;
  readonly importantPoints?: readonly string[];
}

export class ForensicLoggerError extends Error {
  readonly code:
    | "INVALID_INPUT"
    | "LOGGER_CLOSED"
    | "DURABLE_CONTROL_CORRUPT"
    | "EVENT_STREAM_CORRUPT"
    | "RUN_TERMINAL"
    | "FINAL_FLUSH_FAILED"
    | "FINAL_RECONCILIATION_FAILED";

  constructor(
    code: ForensicLoggerError["code"],
    message: string,
  ) {
    super(message);
    this.name = "ForensicLoggerError";
    this.code = code;
  }
}

const SYSTEM_CLOCK: ForensicLoggerClock = Object.freeze({
  now: () => new Date().toISOString(),
});

const ZERO_SHA256 = "0".repeat(64);

function assertSafeId(value: string, label: string): void {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      label + " must match [A-Za-z0-9._-]{1,128}",
    );
  }
}

function assertNonEmpty(value: string, label: string): void {
  if (value.trim().length === 0) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      label + " must be non-empty",
    );
  }
}

function assertCounter(
  value: number,
  label: string,
): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      label + " must be a non-negative safe integer",
    );
  }
}

function assertBoundedBytes(
  value: number,
  label: string,
  minimum: number,
): void {
  if (
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > 128 * 1024 * 1024
  ) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      label +
        " must be a safe integer between " +
        minimum +
        " bytes and 128 MiB",
    );
  }
}

function cloneJsonValue(
  value: ForensicJsonValue,
  seen = new WeakSet<object>(),
): ForensicJsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new ForensicLoggerError(
        "INVALID_INPUT",
        "forensic JSON numbers must be finite",
      );
    }
    return value;
  }
  if (typeof value !== "object") {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      "forensic event data must be JSON-compatible",
    );
  }
  if (seen.has(value)) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      "forensic event data cannot be cyclic",
    );
  }
  seen.add(value);
  if (Array.isArray(value)) {
    const result = Object.freeze(
      value.map((item) => cloneJsonValue(item, seen)),
    );
    seen.delete(value);
    return result;
  }
  const objectValue = value as Readonly<
    Record<string, ForensicJsonValue>
  >;
  const result = Object.create(
    null,
  ) as Record<string, ForensicJsonValue>;
  for (const key of Object.keys(objectValue).sort((a, b) =>
    a.localeCompare(b),
  )) {
    const item = objectValue[key];
    if (item === undefined) {
      throw new ForensicLoggerError(
        "INVALID_INPUT",
        "forensic event data cannot contain undefined",
      );
    }
    result[key] = cloneJsonValue(item, seen);
  }
  seen.delete(value);
  return Object.freeze(result);
}

function cloneJsonObject(
  value: ForensicJsonObject | undefined,
): ForensicJsonObject {
  if (value === undefined) {
    return Object.freeze({});
  }
  return cloneJsonValue(value) as ForensicJsonObject;
}

function textBytes(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function sha256Text(value: string): string {
  return forensicSummarySha256(textBytes(value));
}

function forensicSummarySha256(
  bytes: Uint8Array,
): string {
  return new StreamingSha256()
    .update(bytes)
    .digestHex();
}

/**
 * Returns summary text only when the bytes match manifest.summarySha256.
 * A missing hash, missing file, unreadable bytes, malformed UTF-8, or
 * hash mismatch yields null so callers cannot promote a success status.
 */
export async function readVerifiedForensicSummaryText(
  filesystem: ArchiveFileSystem,
  manifest: Pick<
    ForensicRunManifest,
    "summaryPath" | "summarySha256"
  >,
): Promise<string | null> {
  const expected = manifest.summarySha256;
  if (
    expected === undefined ||
    expected === null ||
    expected.length === 0
  ) {
    return null;
  }
  try {
    if (
      !(await filesystem.fileExists(
        manifest.summaryPath,
      ))
    ) {
      return null;
    }
    const bytes = await readBoundedBytes(
      filesystem,
      manifest.summaryPath,
      16 * 1024 * 1024,
    );
    if (
      forensicSummarySha256(bytes) !== expected
    ) {
      return null;
    }
    return new TextDecoder("utf-8", {
      fatal: true,
    }).decode(bytes);
  } catch {
    return null;
  }
}

function loggerDirectory(runId: string): string {
  assertSafeId(runId, "runId");
  return FORENSIC_LOG_ROOT + "/" + runId;
}

export function forensicRunManifestPath(
  runId: string,
): string {
  return loggerDirectory(runId) + "/run-manifest.json";
}

export function forensicRunSummaryPath(
  runId: string,
): string {
  return loggerDirectory(runId) + "/Run Summary.md";
}

export function executionReportPath(runId: string): string {
  return loggerDirectory(runId) + "/execution-report.json";
}

export interface LoggerCompletionInput {
  readonly health: ForensicLoggerHealth | null;
  readonly state: ForensicRunLogState | null;
  readonly reconciled: boolean | null;
  readonly lossTotal: number | null;
  readonly summaryPath: string | null;
  readonly manifestPath: string | null;
}

export interface LoggerCompletionProjection {
  readonly owner: "T028";
  readonly health: ForensicLoggerHealth | "missing";
  readonly runState: ForensicRunLogState | "missing";
  readonly reconciled: boolean | null;
  readonly lossTotal: number | null;
  readonly summaryPath: string | null;
  readonly manifestPath: string | null;
  readonly failed: boolean;
  readonly blocksCleanComplete: boolean;
}

export function projectLoggerCompletionAxis(
  input: LoggerCompletionInput,
): LoggerCompletionProjection {
  const health = input.health ?? "missing";
  const runState = input.state ?? "missing";
  const failed = health === "FAILED" || runState === "FAILED";
  const blocksCleanComplete = !(
    health === "HEALTHY" &&
    runState === "FINALIZED" &&
    input.reconciled === true &&
    input.lossTotal === 0 &&
    input.summaryPath !== null &&
    input.manifestPath !== null
  );
  return Object.freeze({
    owner: "T028" as const,
    health,
    runState,
    reconciled: input.reconciled,
    lossTotal: input.lossTotal,
    summaryPath: input.summaryPath,
    manifestPath: input.manifestPath,
    failed,
    blocksCleanComplete,
  });
}

export function forensicEventSegmentPath(
  runId: string,
  partNumber: number,
): string {
  if (
    !Number.isSafeInteger(partNumber) ||
    partNumber < 1 ||
    partNumber > MAX_FORENSIC_SEGMENTS
  ) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      "partNumber is outside the supported forensic segment range",
    );
  }
  return (
    loggerDirectory(runId) +
    "/events-" +
    String(partNumber).padStart(4, "0") +
    ".ndjson"
  );
}

function emptyLoss(): ForensicLossCounters {
  return Object.freeze({
    preInit: 0,
    truncated: 0,
    persistence: 0,
    index: 0,
    flush: 0,
    total: 0,
  });
}

function lossWith(
  current: ForensicLossCounters,
  delta: Partial<
    Omit<ForensicLossCounters, "total">
  >,
): ForensicLossCounters {
  const next = {
    preInit: current.preInit + (delta.preInit ?? 0),
    truncated:
      current.truncated + (delta.truncated ?? 0),
    persistence:
      current.persistence + (delta.persistence ?? 0),
    index: current.index + (delta.index ?? 0),
    flush: current.flush + (delta.flush ?? 0),
  };
  return Object.freeze({
    ...next,
    total:
      next.preInit +
      next.truncated +
      next.persistence +
      next.index +
      next.flush,
  });
}

function maxHealth(
  left: ForensicLoggerHealth,
  right: ForensicLoggerHealth,
): ForensicLoggerHealth {
  const order: Record<ForensicLoggerHealth, number> = {
    HEALTHY: 0,
    DEGRADED: 1,
    FAILED: 2,
  };
  return order[left] >= order[right] ? left : right;
}

async function readBoundedBytes(
  filesystem: ArchiveFileSystem,
  path: string,
  maxBytes: number,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of filesystem.readChunks(path)) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      throw new ForensicLoggerError(
        "DURABLE_CONTROL_CORRUPT",
        "forensic file exceeds bounded read limit: " + path,
      );
    }
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function reconcileSafeReplaceResidue(
  filesystem: ArchiveFileSystem,
  path: string,
): Promise<void> {
  const paths = safeReplacePaths(path);
  const inspection = await inspectSafeReplace(
    filesystem,
    paths,
  );

  switch (inspection.state) {
    case "empty":
    case "stable-target":
      return;
    case "staged-new-target":
      await recoverSafeReplace(
        filesystem,
        paths,
        "reapply-staged",
      );
      await cleanupSafeReplaceEvidence(filesystem, paths, {
        removeStaged: true,
        removePrevious: true,
      });
      return;
    case "staged-existing-target":
      await filesystem.removeFile(paths.stagedPath);
      return;
    case "recoverable-promotion":
      if (
        await filesystem.filesEqual(
          paths.targetPath,
          paths.stagedPath,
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
        await filesystem.filesEqual(
          paths.targetPath,
          paths.previousPath,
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
      await recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      );
      await cleanupSafeReplaceEvidence(filesystem, paths, {
        removeStaged: true,
        removePrevious: true,
      });
      return;
    case "previous-only-recovery":
      await recoverSafeReplace(
        filesystem,
        paths,
        "restore-previous",
      );
      await cleanupSafeReplaceEvidence(filesystem, paths, {
        removeStaged: false,
        removePrevious: true,
      });
      return;
    case "ambiguous-residue":
      throw new ForensicLoggerError(
        "DURABLE_CONTROL_CORRUPT",
        "ambiguous safe-replace residue for " + path,
      );
  }
}

async function writeDurableReplacement(
  filesystem: ArchiveFileSystem,
  path: string,
  chunks:
    | Iterable<Uint8Array>
    | AsyncIterable<Uint8Array>,
): Promise<{ readonly cleanupWarning: boolean }> {
  const parts = path.split("/");
  await filesystem.ensureDirectory(
    parts.slice(0, -1).join("/"),
  );
  await reconcileSafeReplaceResidue(filesystem, path);
  const paths = safeReplacePaths(path);
  await stageReplacement(filesystem, paths, chunks);
  await promoteStagedReplacement(filesystem, paths);
  try {
    await cleanupSafeReplaceEvidence(filesystem, paths, {
      removeStaged: true,
      removePrevious: true,
    });
    return Object.freeze({
      cleanupWarning: false,
    });
  } catch {
    return Object.freeze({
      cleanupWarning: true,
    });
  }
}

async function appendDurableBytes(
  filesystem: ArchiveFileSystem,
  path: string,
  suffix: Uint8Array,
): Promise<{ readonly cleanupWarning: boolean }> {
  await reconcileSafeReplaceResidue(filesystem, path);
  const exists = await filesystem.fileExists(path);

  async function* chunks(): AsyncIterable<Uint8Array> {
    if (exists) {
      for await (const chunk of filesystem.readChunks(path)) {
        yield chunk;
      }
    }
    yield suffix;
  }

  return writeDurableReplacement(
    filesystem,
    path,
    chunks(),
  );
}

async function writeDurableJson(
  filesystem: ArchiveFileSystem,
  path: string,
  value: unknown,
): Promise<{ readonly cleanupWarning: boolean }> {
  return writeDurableReplacement(filesystem, path, [
    textBytes(JSON.stringify(value, null, 2) + "\n"),
  ]);
}

function isManifestRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function manifestCorrupt(message: string): never {
  throw new ForensicLoggerError(
    "DURABLE_CONTROL_CORRUPT",
    message,
  );
}

function manifestCounter(
  value: unknown,
  label: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    manifestCorrupt(
      "forensic run manifest " +
        label +
        " must be a non-negative safe integer",
    );
  }
  return value;
}

function positiveManifestCounter(
  value: unknown,
  label: string,
): number {
  const result = manifestCounter(value, label);
  if (result < 1) {
    manifestCorrupt(
      "forensic run manifest " +
        label +
        " must be a positive safe integer",
    );
  }
  return result;
}

function manifestString(
  value: unknown,
  label: string,
): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0
  ) {
    manifestCorrupt(
      "forensic run manifest " +
        label +
        " must be a non-empty string",
    );
  }
  return value;
}

function manifestSha256(
  value: unknown,
  label: string,
): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{64}$/.test(value)
  ) {
    manifestCorrupt(
      "forensic run manifest " +
        label +
        " must be lowercase SHA-256 hex",
    );
  }
  return value;
}

function validateManifestLoss(
  value: unknown,
): ForensicLossCounters {
  if (!isManifestRecord(value)) {
    manifestCorrupt(
      "forensic run manifest loss accounting is invalid",
    );
  }
  const preInit = manifestCounter(
    value.preInit,
    "loss.preInit",
  );
  const truncated = manifestCounter(
    value.truncated,
    "loss.truncated",
  );
  const persistence = manifestCounter(
    value.persistence,
    "loss.persistence",
  );
  const index = manifestCounter(
    value.index,
    "loss.index",
  );
  const flush = manifestCounter(
    value.flush,
    "loss.flush",
  );
  const total = manifestCounter(
    value.total,
    "loss.total",
  );
  if (
    total !==
    preInit +
      truncated +
      persistence +
      index +
      flush
  ) {
    manifestCorrupt(
      "forensic run manifest loss total does not reconcile",
    );
  }
  return value as unknown as ForensicLossCounters;
}

function validateManifestFinalFlush(
  value: unknown,
  manifest: Readonly<{
    state: ForensicRunLogState;
    lastAssignedSequence: number;
    durableEventCount: number;
    indexedEventCount: number;
  }>,
): ForensicFinalFlushEvidence | null {
  if (value === null) {
    if (manifest.state === "FINALIZED") {
      manifestCorrupt(
        "finalized forensic run manifest is missing final flush evidence",
      );
    }
    return null;
  }
  if (!isManifestRecord(value)) {
    manifestCorrupt(
      "forensic run manifest final flush evidence is invalid",
    );
  }
  if (value.quiescent !== true) {
    manifestCorrupt(
      "forensic run manifest final flush is not quiescent",
    );
  }
  manifestString(
    value.flushedAt,
    "finalFlush.flushedAt",
  );
  const lastAssignedSequence = manifestCounter(
    value.lastAssignedSequence,
    "finalFlush.lastAssignedSequence",
  );
  const durableEventCount = manifestCounter(
    value.durableEventCount,
    "finalFlush.durableEventCount",
  );
  const indexedEventCount = manifestCounter(
    value.indexedEventCount,
    "finalFlush.indexedEventCount",
  );
  const missingAssignedSequenceCount =
    manifestCounter(
      value.missingAssignedSequenceCount,
      "finalFlush.missingAssignedSequenceCount",
    );
  for (const key of [
    "sequenceReconciled",
    "durableCountReconciled",
    "indexCountReconciled",
    "integrityContinuityReconciled",
  ] as const) {
    if (typeof value[key] !== "boolean") {
      manifestCorrupt(
        "forensic run manifest final flush " +
          key +
          " must be boolean",
      );
    }
  }
  if (
    lastAssignedSequence !==
      manifest.lastAssignedSequence ||
    durableEventCount !==
      manifest.durableEventCount ||
    indexedEventCount !==
      manifest.indexedEventCount ||
    missingAssignedSequenceCount !==
      Math.max(
        0,
        manifest.lastAssignedSequence -
          manifest.durableEventCount,
      )
  ) {
    manifestCorrupt(
      "forensic run manifest final flush counters do not match manifest state",
    );
  }
  if (
    manifest.state === "FINALIZED" &&
    !(
      value.sequenceReconciled === true &&
      value.durableCountReconciled === true &&
      value.indexCountReconciled === true &&
      value.integrityContinuityReconciled === true
    )
  ) {
    manifestCorrupt(
      "finalized forensic run manifest has unreconciled final flush evidence",
    );
  }
  if (
    (manifest.state === "ACTIVE" ||
      manifest.state === "PAUSED")
  ) {
    manifestCorrupt(
      "active/paused forensic run manifest cannot contain final flush evidence",
    );
  }
  return value as unknown as ForensicFinalFlushEvidence;
}

function validateDurableManifest(
  parsed: unknown,
  runId: string,
): ForensicRunManifest {
  if (!isManifestRecord(parsed)) {
    manifestCorrupt(
      "forensic run manifest shape is invalid",
    );
  }
  if (
    parsed.manifestVersion !==
      FORENSIC_LOG_MANIFEST_VERSION ||
    parsed.runId !== runId
  ) {
    manifestCorrupt(
      "forensic run manifest identity/version mismatch",
    );
  }

  const state = parsed.state;
  if (
    state !== "ACTIVE" &&
    state !== "PAUSED" &&
    state !== "FINALIZED" &&
    state !== "FAILED"
  ) {
    manifestCorrupt(
      "forensic run manifest state is invalid",
    );
  }
  const loggerHealth = parsed.loggerHealth;
  if (
    loggerHealth !== "HEALTHY" &&
    loggerHealth !== "DEGRADED" &&
    loggerHealth !== "FAILED"
  ) {
    manifestCorrupt(
      "forensic run manifest logger health is invalid",
    );
  }

  if (
    parsed.summaryPath !==
      forensicRunSummaryPath(runId) ||
    parsed.manifestPath !==
      forensicRunManifestPath(runId)
  ) {
    manifestCorrupt(
      "forensic run manifest canonical control paths are invalid",
    );
  }
  if (
    parsed.summarySha256 !== undefined &&
    parsed.summarySha256 !== null
  ) {
    manifestSha256(
      parsed.summarySha256,
      "summarySha256",
    );
  }

  const segmentMaxBytes = manifestCounter(
    parsed.segmentMaxBytes,
    "segmentMaxBytes",
  );
  const eventMaxBytes = manifestCounter(
    parsed.eventMaxBytes,
    "eventMaxBytes",
  );
  if (
    segmentMaxBytes < 256 ||
    segmentMaxBytes > 128 * 1024 * 1024 ||
    eventMaxBytes < 128 ||
    eventMaxBytes > segmentMaxBytes
  ) {
    manifestCorrupt(
      "forensic run manifest segment/event byte policy is invalid",
    );
  }

  if (
    !Array.isArray(parsed.attempts) ||
    parsed.attempts.length === 0
  ) {
    manifestCorrupt(
      "forensic run manifest attempt history is invalid",
    );
  }
  const seenAttemptIds = new Set<string>();
  let priorFirstAssignedSequence = 0;
  for (
    let index = 0;
    index < parsed.attempts.length;
    index += 1
  ) {
    const rawAttempt = parsed.attempts[index];
    if (!isManifestRecord(rawAttempt)) {
      manifestCorrupt(
        "forensic run manifest attempt entry is invalid",
      );
    }
    const attemptId = manifestString(
      rawAttempt.attemptId,
      "attempts.attemptId",
    );
    if (
      !/^[A-Za-z0-9._-]{1,128}$/.test(attemptId) ||
      seenAttemptIds.has(attemptId)
    ) {
      manifestCorrupt(
        "forensic run manifest attempt identity is invalid or duplicated",
      );
    }
    seenAttemptIds.add(attemptId);
    if (
      rawAttempt.attemptNumber !==
      index + 1
    ) {
      manifestCorrupt(
        "forensic run manifest attempt numbers are not sequential",
      );
    }
    manifestString(
      rawAttempt.reason,
      "attempts.reason",
    );
    manifestString(
      rawAttempt.startedAt,
      "attempts.startedAt",
    );
    const firstAssignedSequence =
      positiveManifestCounter(
        rawAttempt.firstAssignedSequence,
        "attempts.firstAssignedSequence",
      );
    if (
      firstAssignedSequence <=
      priorFirstAssignedSequence
    ) {
      manifestCorrupt(
        "forensic run manifest attempt sequence boundaries are not increasing",
      );
    }
    priorFirstAssignedSequence =
      firstAssignedSequence;
  }

  if (
    !Array.isArray(parsed.segments) ||
    parsed.segments.length >
      MAX_FORENSIC_SEGMENTS
  ) {
    manifestCorrupt(
      "forensic run manifest segment index is invalid",
    );
  }
  let previousLastSequence = 0;
  let durableFromSegments = 0;
  let lastContinuity = ZERO_SHA256;
  for (
    let index = 0;
    index < parsed.segments.length;
    index += 1
  ) {
    const rawSegment = parsed.segments[index];
    if (!isManifestRecord(rawSegment)) {
      manifestCorrupt(
        "forensic run manifest segment entry is invalid",
      );
    }
    const partNumber = positiveManifestCounter(
      rawSegment.partNumber,
      "segments.partNumber",
    );
    if (partNumber !== index + 1) {
      manifestCorrupt(
        "forensic run manifest segment part numbers are not sequential",
      );
    }
    if (
      rawSegment.path !==
      forensicEventSegmentPath(
        runId,
        partNumber,
      )
    ) {
      manifestCorrupt(
        "forensic run manifest segment path is invalid",
      );
    }
    const byteSize = positiveManifestCounter(
      rawSegment.byteSize,
      "segments.byteSize",
    );
    if (byteSize > segmentMaxBytes) {
      manifestCorrupt(
        "forensic run manifest segment exceeds configured byte policy",
      );
    }
    manifestSha256(
      rawSegment.sha256,
      "segments.sha256",
    );
    const eventCount = positiveManifestCounter(
      rawSegment.eventCount,
      "segments.eventCount",
    );
    const firstSequence = positiveManifestCounter(
      rawSegment.firstSequence,
      "segments.firstSequence",
    );
    const lastSequence = positiveManifestCounter(
      rawSegment.lastSequence,
      "segments.lastSequence",
    );
    if (
      firstSequence > lastSequence ||
      firstSequence <= previousLastSequence ||
      eventCount >
        lastSequence - firstSequence + 1
    ) {
      manifestCorrupt(
        "forensic run manifest segment sequence range is invalid",
      );
    }
    previousLastSequence = lastSequence;
    durableFromSegments += eventCount;
    if (!Number.isSafeInteger(durableFromSegments)) {
      manifestCorrupt(
        "forensic run manifest durable event total exceeds safe integer range",
      );
    }
    lastContinuity = manifestSha256(
      rawSegment.continuitySha256,
      "segments.continuitySha256",
    );
  }

  const lastAssignedSequence = manifestCounter(
    parsed.lastAssignedSequence,
    "lastAssignedSequence",
  );
  const durableEventCount = manifestCounter(
    parsed.durableEventCount,
    "durableEventCount",
  );
  const indexedEventCount = manifestCounter(
    parsed.indexedEventCount,
    "indexedEventCount",
  );
  if (
    durableEventCount !== durableFromSegments ||
    indexedEventCount !== durableEventCount ||
    durableEventCount > lastAssignedSequence ||
    previousLastSequence > lastAssignedSequence
  ) {
    manifestCorrupt(
      "forensic run manifest event counters do not reconcile with segment evidence",
    );
  }

  const integrityContinuitySha256 =
    manifestSha256(
      parsed.integrityContinuitySha256,
      "integrityContinuitySha256",
    );
  if (
    integrityContinuitySha256 !==
    lastContinuity
  ) {
    manifestCorrupt(
      "forensic run manifest continuity digest does not match indexed segments",
    );
  }

  const loss = validateManifestLoss(parsed.loss);
  if (
    lastAssignedSequence -
      durableEventCount !==
    loss.persistence
  ) {
    manifestCorrupt(
      "forensic run manifest persistence-loss accounting does not match assigned/durable sequence counts",
    );
  }

  if (
    priorFirstAssignedSequence >
    lastAssignedSequence + 1
  ) {
    manifestCorrupt(
      "forensic run manifest attempt boundary exceeds the next assignable sequence",
    );
  }

  manifestString(
    parsed.updatedAt,
    "updatedAt",
  );

  validateManifestFinalFlush(
    parsed.finalFlush,
    {
      state,
      lastAssignedSequence,
      durableEventCount,
      indexedEventCount,
    },
  );

  return parsed as unknown as ForensicRunManifest;
}

async function readDurableManifest(
  filesystem: ArchiveFileSystem,
  runId: string,
): Promise<ForensicRunManifest | null> {
  const path = forensicRunManifestPath(runId);
  await reconcileSafeReplaceResidue(filesystem, path);
  if (!(await filesystem.fileExists(path))) {
    return null;
  }
  const bytes = await readBoundedBytes(
    filesystem,
    path,
    16 * 1024 * 1024,
  );
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ForensicLoggerError(
      "DURABLE_CONTROL_CORRUPT",
      "forensic run manifest is not valid JSON",
    );
  }
  return validateDurableManifest(
    parsed,
    runId,
  );
}

function segmentContinuity(
  prior: string,
  input: Readonly<{
    partNumber: number;
    sha256: string;
    byteSize: number;
    eventCount: number;
    firstSequence: number;
    lastSequence: number;
  }>,
): string {
  return sha256Text(
    [
      prior,
      String(input.partNumber),
      input.sha256,
      String(input.byteSize),
      String(input.eventCount),
      String(input.firstSequence),
      String(input.lastSequence),
    ].join("\n"),
  );
}

function parseForensicEvent(
  line: string,
  runId: string,
): ForensicEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new ForensicLoggerError(
      "EVENT_STREAM_CORRUPT",
      "forensic NDJSON contains invalid JSON",
    );
  }
  if (
    typeof parsed !== "object" ||
    parsed === null
  ) {
    throw new ForensicLoggerError(
      "EVENT_STREAM_CORRUPT",
      "forensic event must be an object",
    );
  }
  const event = parsed as Partial<ForensicEvent>;
  if (
    event.schemaVersion !== FORENSIC_LOG_SCHEMA_VERSION ||
    event.runId !== runId ||
    typeof event.attemptId !== "string" ||
    !Number.isSafeInteger(event.attemptNumber) ||
    (event.attemptNumber ?? 0) < 1 ||
    !Number.isSafeInteger(event.sequence) ||
    (event.sequence ?? 0) < 1 ||
    typeof event.category !== "string" ||
    !(
      FORENSIC_EVENT_CATEGORIES as readonly string[]
    ).includes(event.category) ||
    typeof event.eventType !== "string" ||
    event.eventType.trim().length === 0 ||
    typeof event.occurredAt !== "string" ||
    typeof event.capturedAt !== "string" ||
    typeof event.persistedAt !== "string"
  ) {
    throw new ForensicLoggerError(
      "EVENT_STREAM_CORRUPT",
      "forensic event shape/version/identity is invalid",
    );
  }
  return parsed as ForensicEvent;
}

async function inspectSegment(
  filesystem: ArchiveFileSystem,
  runId: string,
  partNumber: number,
  priorContinuity: string,
  maxBytes: number,
): Promise<{
  readonly evidence: ForensicSegmentEvidence;
  readonly events: readonly ForensicEvent[];
}> {
  const path = forensicEventSegmentPath(
    runId,
    partNumber,
  );
  await reconcileSafeReplaceResidue(filesystem, path);
  const bytes = await readBoundedBytes(
    filesystem,
    path,
    maxBytes,
  );
  if (bytes.byteLength === 0) {
    throw new ForensicLoggerError(
      "EVENT_STREAM_CORRUPT",
      "forensic event segment is empty: " + path,
    );
  }
  const text = new TextDecoder().decode(bytes);
  const lines = text.split("\n");
  if (lines.at(-1) === "") {
    lines.pop();
  }
  if (lines.length === 0) {
    throw new ForensicLoggerError(
      "EVENT_STREAM_CORRUPT",
      "forensic event segment has no events: " + path,
    );
  }
  const events = Object.freeze(
    lines.map((line) =>
      parseForensicEvent(line, runId),
    ),
  );
  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1];
    const current = events[index];
    if (
      previous === undefined ||
      current === undefined ||
      current.sequence <= previous.sequence
    ) {
      throw new ForensicLoggerError(
        "EVENT_STREAM_CORRUPT",
        "forensic segment sequence is not strictly increasing",
      );
    }
  }
  const first = events[0];
  const last = events.at(-1);
  if (first === undefined || last === undefined) {
    throw new ForensicLoggerError(
      "EVENT_STREAM_CORRUPT",
      "forensic segment event range is empty",
    );
  }
  const sha256 = new StreamingSha256()
    .update(bytes)
    .digestHex();
  const base = Object.freeze({
    partNumber,
    path,
    byteSize: bytes.byteLength,
    sha256,
    eventCount: events.length,
    firstSequence: first.sequence,
    lastSequence: last.sequence,
  });
  return Object.freeze({
    evidence: Object.freeze({
      ...base,
      continuitySha256: segmentContinuity(
        priorContinuity,
        base,
      ),
    }),
    events,
  });
}

export async function readForensicRunManifest(
  filesystem: ArchiveFileSystem,
  runId: string,
): Promise<ForensicRunManifest | null> {
  assertSafeId(runId, "runId");
  return readDurableManifest(filesystem, runId);
}

export async function* iterateForensicEvents(
  filesystem: ArchiveFileSystem,
  runId: string,
  options: {
    readonly segmentReadMaxBytes?: number;
  } = {},
): AsyncIterable<ForensicEvent> {
  assertSafeId(runId, "runId");
  const maxBytes =
    options.segmentReadMaxBytes ??
    DEFAULT_FORENSIC_SEGMENT_MAX_BYTES + 1024 * 1024;
  assertBoundedBytes(
    maxBytes,
    "segmentReadMaxBytes",
    256,
  );
  let continuity = ZERO_SHA256;
  for (
    let partNumber = 1;
    partNumber <= MAX_FORENSIC_SEGMENTS;
    partNumber += 1
  ) {
    const path = forensicEventSegmentPath(
      runId,
      partNumber,
    );
    await reconcileSafeReplaceResidue(
      filesystem,
      path,
    );
    if (!(await filesystem.fileExists(path))) {
      return;
    }
    const inspected = await inspectSegment(
      filesystem,
      runId,
      partNumber,
      continuity,
      maxBytes,
    );
    continuity =
      inspected.evidence.continuitySha256;
    for (const event of inspected.events) {
      yield event;
    }
  }
}

export async function scanForensicRun(
  filesystem: ArchiveFileSystem,
  runId: string,
  options: {
    readonly segmentReadMaxBytes?: number;
  } = {},
): Promise<ForensicRunScan> {
  assertSafeId(runId, "runId");
  const maxBytes =
    options.segmentReadMaxBytes ??
    DEFAULT_FORENSIC_SEGMENT_MAX_BYTES + 1024 * 1024;
  assertBoundedBytes(
    maxBytes,
    "segmentReadMaxBytes",
    256,
  );

  const segments: ForensicSegmentEvidence[] = [];
  let durableEventCount = 0;
  let maxSequence = 0;
  let priorSequence = 0;
  let continuity = ZERO_SHA256;
  let strictlyIncreasing = true;

  for (
    let partNumber = 1;
    partNumber <= MAX_FORENSIC_SEGMENTS;
    partNumber += 1
  ) {
    const path = forensicEventSegmentPath(
      runId,
      partNumber,
    );
    await reconcileSafeReplaceResidue(
      filesystem,
      path,
    );
    if (!(await filesystem.fileExists(path))) {
      break;
    }

    const inspected = await inspectSegment(
      filesystem,
      runId,
      partNumber,
      continuity,
      maxBytes,
    );
    const first = inspected.evidence.firstSequence;
    if (first <= priorSequence) {
      strictlyIncreasing = false;
      throw new ForensicLoggerError(
        "EVENT_STREAM_CORRUPT",
        "forensic sequence regressed across segments",
      );
    }
    priorSequence =
      inspected.evidence.lastSequence;
    maxSequence = Math.max(
      maxSequence,
      inspected.evidence.lastSequence,
    );
    durableEventCount +=
      inspected.evidence.eventCount;
    if (!Number.isSafeInteger(durableEventCount)) {
      throw new ForensicLoggerError(
        "EVENT_STREAM_CORRUPT",
        "forensic durable event count exceeds safe integer range",
      );
    }
    continuity =
      inspected.evidence.continuitySha256;
    segments.push(inspected.evidence);
  }

  return Object.freeze({
    segments: Object.freeze(segments),
    durableEventCount,
    maxSequence,
    integrityContinuitySha256: continuity,
    sequenceStrictlyIncreasing: strictlyIncreasing,
  });
}

function arraysEqual(
  left: readonly ForensicSegmentEvidence[],
  right: readonly ForensicSegmentEvidence[],
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function manifestWith(
  manifest: ForensicRunManifest,
  update: Partial<ForensicRunManifest>,
): ForensicRunManifest {
  return Object.freeze({
    ...manifest,
    ...update,
  });
}

async function persistManifest(
  filesystem: ArchiveFileSystem,
  manifest: ForensicRunManifest,
): Promise<{ readonly cleanupWarning: boolean }> {
  return writeDurableJson(
    filesystem,
    manifest.manifestPath,
    manifest,
  );
}

function assertManifestConfiguration(
  manifest: ForensicRunManifest,
  segmentMaxBytes: number,
  eventMaxBytes: number,
): void {
  if (
    manifest.segmentMaxBytes !== segmentMaxBytes ||
    manifest.eventMaxBytes !== eventMaxBytes
  ) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      "existing forensic run uses different segment/event size policy",
    );
  }
}

export async function reconcileForensicRun(
  filesystem: ArchiveFileSystem,
  runId: string,
  options: {
    readonly repairManifest?: boolean;
    readonly now?: string;
  } = {},
): Promise<ForensicReconciliationResult> {
  assertSafeId(runId, "runId");
  const manifest = await readDurableManifest(
    filesystem,
    runId,
  );
  if (manifest === null) {
    throw new ForensicLoggerError(
      "DURABLE_CONTROL_CORRUPT",
      "cannot reconcile forensic run without run-manifest.json",
    );
  }

  const scan = await scanForensicRun(
    filesystem,
    runId,
    {
      segmentReadMaxBytes:
        manifest.segmentMaxBytes + 1024 * 1024,
    },
  );
  const issues: string[] = [];
  if (!arraysEqual(manifest.segments, scan.segments)) {
    issues.push("SEGMENT_INDEX_MISMATCH");
  }
  if (
    manifest.durableEventCount !==
    scan.durableEventCount
  ) {
    issues.push("DURABLE_COUNT_MISMATCH");
  }
  if (
    manifest.indexedEventCount !==
    scan.durableEventCount
  ) {
    issues.push("INDEX_COUNT_MISMATCH");
  }
  if (
    manifest.integrityContinuitySha256 !==
    scan.integrityContinuitySha256
  ) {
    issues.push("INTEGRITY_CONTINUITY_MISMATCH");
  }

  if (issues.length === 0) {
    return Object.freeze({
      manifest,
      repaired: false,
      issues: Object.freeze([]),
    });
  }

  const repaired = manifestWith(manifest, {
    loggerHealth: maxHealth(
      manifest.loggerHealth,
      "DEGRADED",
    ),
    segments: scan.segments,
    durableEventCount: scan.durableEventCount,
    indexedEventCount: scan.durableEventCount,
    integrityContinuitySha256:
      scan.integrityContinuitySha256,
    lastAssignedSequence: Math.max(
      manifest.lastAssignedSequence,
      scan.maxSequence,
    ),
    loss: lossWith(manifest.loss, {
      index: 1,
    }),
    finalFlush: null,
    state:
      manifest.state === "FINALIZED"
        ? "PAUSED"
        : manifest.state,
    updatedAt: options.now ?? manifest.updatedAt,
  });

  if (options.repairManifest === true) {
    await persistManifest(filesystem, repaired);
  }

  return Object.freeze({
    manifest: repaired,
    repaired: options.repairManifest === true,
    issues: Object.freeze(issues),
  });
}

function renderRunSummary(
  manifest: ForensicRunManifest,
  input: FinalizeForensicLoggerInput,
): string {
  const points = [
    "Run status: " + input.runStatus,
    "Logger health: " + manifest.loggerHealth,
    "Durable events: " + manifest.durableEventCount,
    "Indexed events: " + manifest.indexedEventCount,
    "Segments: " + manifest.segments.length,
    "Attempts: " + manifest.attempts.length,
    "Known lost/truncated events: " + manifest.loss.total,
    "Integrity continuity: " +
      manifest.integrityContinuitySha256,
    ...(input.importantPoints ?? []),
  ];

  const attempts = manifest.attempts
    .map(
      (attempt) =>
        "- Attempt " +
        attempt.attemptNumber +
        ": " +
        attempt.attemptId +
        " | " +
        attempt.reason +
        " | started " +
        attempt.startedAt +
        " | first assigned sequence " +
        attempt.firstAssignedSequence,
    )
    .join("\n");

  const segments = manifest.segments
    .map(
      (segment) =>
        "- " +
        segment.path +
        " | events " +
        segment.firstSequence +
        "-" +
        segment.lastSequence +
        " (" +
        segment.eventCount +
        ") | " +
        segment.byteSize +
        " bytes | sha256 " +
        segment.sha256,
    )
    .join("\n");

  return [
    "# Run Summary",
    "",
    "## Important points",
    "",
    ...points.map((point) => "- " + point),
    "",
    "## Loss accounting",
    "",
    "- Pre-init: " + manifest.loss.preInit,
    "- Truncated: " + manifest.loss.truncated,
    "- Persistence: " + manifest.loss.persistence,
    "- Index/manifest: " + manifest.loss.index,
    "- Flush: " + manifest.loss.flush,
    "- Total: " + manifest.loss.total,
    "",
    "## Attempts",
    "",
    attempts.length === 0 ? "- None" : attempts,
    "",
    "## Event segments",
    "",
    segments.length === 0 ? "- None" : segments,
    "",
    "## Final flush",
    "",
    manifest.finalFlush === null
      ? "- Not finalized"
      : "- Quiescent: " +
        manifest.finalFlush.quiescent +
        "\n- Sequence reconciled: " +
        manifest.finalFlush.sequenceReconciled +
        "\n- Durable count reconciled: " +
        manifest.finalFlush.durableCountReconciled +
        "\n- Index count reconciled: " +
        manifest.finalFlush.indexCountReconciled +
        "\n- Integrity continuity reconciled: " +
        manifest.finalFlush.integrityContinuityReconciled,
    "",
  ].join("\n");
}

export async function amendFinalizedForensicRunSummary(
  filesystem: ArchiveFileSystem,
  runId: string,
  input: FinalizeForensicLoggerInput,
): Promise<ForensicRunManifest> {
  assertSafeId(runId, "runId");
  assertNonEmpty(
    input.finalizedAt,
    "finalizedAt",
  );
  assertNonEmpty(
    input.runStatus,
    "runStatus",
  );

  const current =
    await readDurableManifest(
      filesystem,
      runId,
    );
  if (current === null) {
    throw new ForensicLoggerError(
      "DURABLE_CONTROL_CORRUPT",
      "forensic manifest is missing",
    );
  }
  if (
    current.state !== "FINALIZED" &&
    current.state !== "FAILED"
  ) {
    throw new ForensicLoggerError(
      "RUN_TERMINAL",
      "forensic summary can be amended only after terminal logger closure",
    );
  }

  let amended = manifestWith(
    current,
    {
      updatedAt: input.finalizedAt,
    },
  );
  let summary = renderRunSummary(
    amended,
    input,
  );

  try {
    const firstWrite =
      await writeDurableReplacement(
        filesystem,
        amended.summaryPath,
        [textBytes(summary)],
      );
    if (firstWrite.cleanupWarning) {
      amended = manifestWith(
        amended,
        {
          loggerHealth: maxHealth(
            amended.loggerHealth,
            "DEGRADED",
          ),
        },
      );
      summary = renderRunSummary(
        amended,
        input,
      );
      await writeDurableReplacement(
        filesystem,
        amended.summaryPath,
        [textBytes(summary)],
      );
    }

    amended = manifestWith(
      amended,
      {
        summarySha256:
          sha256Text(summary),
      },
    );
    await persistManifest(
      filesystem,
      amended,
    );
  } catch (error) {
    throw new ForensicLoggerError(
      "FINAL_FLUSH_FAILED",
      error instanceof Error
        ? error.message
        : "forensic summary amendment failed",
    );
  }

  const verification =
    await verifyForensicRun(
      filesystem,
      runId,
    );
  if (!verification.valid) {
    throw new ForensicLoggerError(
      "FINAL_RECONCILIATION_FAILED",
      "forensic summary amendment verification failed: " +
        verification.issues.join(","),
    );
  }
  return verification.manifest;
}

export async function verifyForensicRun(
  filesystem: ArchiveFileSystem,
  runId: string,
): Promise<ForensicVerificationResult> {
  const manifest = await readDurableManifest(
    filesystem,
    runId,
  );
  if (manifest === null) {
    throw new ForensicLoggerError(
      "DURABLE_CONTROL_CORRUPT",
      "forensic manifest is missing",
    );
  }
  const scan = await scanForensicRun(
    filesystem,
    runId,
    {
      segmentReadMaxBytes:
        manifest.segmentMaxBytes + 1024 * 1024,
    },
  );
  const issues: string[] = [];

  if (manifest.state !== "FINALIZED") {
    issues.push("RUN_NOT_FINALIZED");
  }
  if (!arraysEqual(manifest.segments, scan.segments)) {
    issues.push("SEGMENT_INDEX_MISMATCH");
  }
  if (
    manifest.durableEventCount !==
    scan.durableEventCount
  ) {
    issues.push("DURABLE_COUNT_MISMATCH");
  }
  if (
    manifest.indexedEventCount !==
    scan.durableEventCount
  ) {
    issues.push("INDEX_COUNT_MISMATCH");
  }
  if (
    manifest.integrityContinuitySha256 !==
    scan.integrityContinuitySha256
  ) {
    issues.push("INTEGRITY_CONTINUITY_MISMATCH");
  }

  const attemptStartEvents: ForensicEvent[] = [];
  for await (const event of iterateForensicEvents(
    filesystem,
    runId,
    {
      segmentReadMaxBytes:
        manifest.segmentMaxBytes + 1024 * 1024,
    },
  )) {
    if (
      event.category === "run" &&
      event.eventType === "run.attempt-start"
    ) {
      attemptStartEvents.push(event);
    }
  }
  const attemptHistoryMatches =
    attemptStartEvents.length === manifest.attempts.length &&
    manifest.attempts.every((attempt, index) => {
      const event = attemptStartEvents[index];
      if (event === undefined) {
        return false;
      }
      return (
        event.attemptId === attempt.attemptId &&
        event.attemptNumber === attempt.attemptNumber &&
        event.sequence === attempt.firstAssignedSequence &&
        event.occurredAt === attempt.startedAt &&
        event.data.attemptId === attempt.attemptId &&
        event.data.attemptNumber === attempt.attemptNumber &&
        event.data.attemptReason === attempt.reason
      );
    });
  if (!attemptHistoryMatches) {
    issues.push("ATTEMPT_HISTORY_MISMATCH");
  }

  const missing =
    manifest.lastAssignedSequence -
    scan.durableEventCount;
  if (
    missing < 0 ||
    missing !== manifest.loss.persistence
  ) {
    issues.push(
      "SEQUENCE_LOSS_RECONCILIATION_MISMATCH",
    );
  }

  const flush = manifest.finalFlush;
  if (
    flush === null ||
    flush.quiescent !== true ||
    !flush.sequenceReconciled ||
    !flush.durableCountReconciled ||
    !flush.indexCountReconciled ||
    !flush.integrityContinuityReconciled
  ) {
    issues.push("FINAL_FLUSH_NOT_RECONCILED");
  }

  if (
    !(await filesystem.fileExists(
      manifest.summaryPath,
    ))
  ) {
    issues.push("RUN_SUMMARY_MISSING");
  } else if (
    manifest.summarySha256 === undefined ||
    manifest.summarySha256 === null
  ) {
    issues.push("RUN_SUMMARY_UNBOUND");
  } else {
    const summaryBytes = await readBoundedBytes(
      filesystem,
      manifest.summaryPath,
      16 * 1024 * 1024,
    );
    if (
      forensicSummarySha256(summaryBytes) !==
      manifest.summarySha256
    ) {
      issues.push("RUN_SUMMARY_HASH_MISMATCH");
    }
  }

  return Object.freeze({
    valid: issues.length === 0,
    issues: Object.freeze(issues),
    manifest,
    scan,
  });
}

export class ForensicLogger {
  readonly #filesystem: ArchiveFileSystem;
  readonly #clock: ForensicLoggerClock;
  readonly #payloadTransform:
    | ForensicEventPayloadTransform
    | null;
  readonly #runId: string;
  readonly #attemptId: string;
  readonly #attemptNumber: number;
  readonly #segmentMaxBytes: number;
  readonly #eventMaxBytes: number;

  #manifest: ForensicRunManifest;
  #lastAssignedSequence: number;
  #accepting = true;
  #tail: Promise<void> = Promise.resolve();
  #currentSegmentNumber: number;

  constructor(
    filesystem: ArchiveFileSystem,
    manifest: ForensicRunManifest,
    attempt: ForensicAttemptEvidence,
    clock: ForensicLoggerClock,
    payloadTransform:
      | ForensicEventPayloadTransform
      | undefined,
  ) {
    this.#filesystem = filesystem;
    this.#manifest = manifest;
    this.#lastAssignedSequence =
      manifest.lastAssignedSequence;
    this.#runId = manifest.runId;
    this.#attemptId = attempt.attemptId;
    this.#attemptNumber = attempt.attemptNumber;
    this.#segmentMaxBytes =
      manifest.segmentMaxBytes;
    this.#eventMaxBytes = manifest.eventMaxBytes;
    this.#clock = clock;
    this.#payloadTransform =
      payloadTransform ?? null;
    this.#currentSegmentNumber =
      (manifest.segments.at(-1)?.partNumber ?? 0) + 1;
  }

  get runId(): string {
    return this.#runId;
  }

  get attemptId(): string {
    return this.#attemptId;
  }

  get attemptNumber(): number {
    return this.#attemptNumber;
  }

  snapshot(): ForensicLoggerSnapshot {
    return Object.freeze({
      runId: this.#runId,
      attemptId: this.#attemptId,
      attemptNumber: this.#attemptNumber,
      acceptingEvents: this.#accepting,
      state: this.#manifest.state,
      loggerHealth: this.#manifest.loggerHealth,
      lastAssignedSequence:
        this.#lastAssignedSequence,
      durableEventCount:
        this.#manifest.durableEventCount,
      indexedEventCount:
        this.#manifest.indexedEventCount,
      loss: this.#manifest.loss,
      segmentCount: this.#manifest.segments.length,
    });
  }

  record(
    input: ForensicEventInput,
  ): Promise<ForensicRecordResult> {
    if (!this.#accepting) {
      return Promise.reject(
        new ForensicLoggerError(
          "LOGGER_CLOSED",
          "forensic logger no longer accepts events",
        ),
      );
    }
    if (
      !(
        FORENSIC_EVENT_CATEGORIES as readonly string[]
      ).includes(input.category)
    ) {
      return Promise.reject(
        new ForensicLoggerError(
          "INVALID_INPUT",
          "unsupported forensic event category",
        ),
      );
    }
    assertNonEmpty(input.eventType, "eventType");
    assertNonEmpty(input.occurredAt, "occurredAt");
    const sequence =
      this.#lastAssignedSequence + 1;
    this.#lastAssignedSequence = sequence;
    const capturedAt = this.#clock.now();
    const message =
      input.message === undefined
        ? null
        : input.message;
    const data = cloneJsonObject(input.data);
    this.#manifest = manifestWith(this.#manifest, {
      lastAssignedSequence: sequence,
      updatedAt: capturedAt,
    });

    const work = this.#tail.then(() =>
      this.#persistAssignedEvent({
        sequence,
        capturedAt,
        input: Object.freeze({
          ...input,
          message,
          data,
        }),
      }),
    );
    this.#tail = work.then(
      () => undefined,
      () => undefined,
    );
    return work;
  }

  async checkpoint(
    now = this.#clock.now(),
  ): Promise<ForensicRunManifest> {
    await this.#tail;
    this.#manifest = manifestWith(this.#manifest, {
      lastAssignedSequence: this.#lastAssignedSequence,
    });
    return this.#reconcileAndPersist(
      "ACTIVE",
      now,
    );
  }

  async pauseForResume(
    pausedAt = this.#clock.now(),
  ): Promise<ForensicRunManifest> {
    if (!this.#accepting) {
      throw new ForensicLoggerError(
        "LOGGER_CLOSED",
        "forensic logger is already closed",
      );
    }
    this.#accepting = false;
    await this.#tail;
    this.#manifest = manifestWith(this.#manifest, {
      lastAssignedSequence: this.#lastAssignedSequence,
    });
    return this.#reconcileAndPersist(
      "PAUSED",
      pausedAt,
    );
  }

  async finalize(
    input: FinalizeForensicLoggerInput,
  ): Promise<ForensicRunManifest> {
    if (!this.#accepting) {
      throw new ForensicLoggerError(
        "LOGGER_CLOSED",
        "forensic logger is already closed",
      );
    }
    assertNonEmpty(input.finalizedAt, "finalizedAt");
    assertNonEmpty(input.runStatus, "runStatus");
    this.#accepting = false;
    await this.#tail;
    this.#manifest = manifestWith(this.#manifest, {
      lastAssignedSequence: this.#lastAssignedSequence,
    });

    let scan: ForensicRunScan;
    try {
      scan = await scanForensicRun(
        this.#filesystem,
        this.#runId,
        {
          segmentReadMaxBytes:
            this.#segmentMaxBytes +
            1024 * 1024,
        },
      );
    } catch (error) {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          state: "FAILED",
          loggerHealth: "FAILED",
          loss: lossWith(this.#manifest.loss, {
            flush: 1,
          }),
          updatedAt: input.finalizedAt,
        },
      );
      try {
        await persistManifest(
          this.#filesystem,
          this.#manifest,
        );
      } catch {
        // Best-effort failure evidence only.
      }
      throw new ForensicLoggerError(
        "FINAL_RECONCILIATION_FAILED",
        error instanceof Error
          ? error.message
          : "forensic final reconciliation failed",
      );
    }

    const missing =
      this.#manifest.lastAssignedSequence -
      scan.durableEventCount;
    const sequenceReconciled =
      missing >= 0 &&
      missing ===
        this.#manifest.loss.persistence;
    const health = sequenceReconciled
      ? this.#manifest.loggerHealth
      : "FAILED";

    const finalFlush: ForensicFinalFlushEvidence =
      Object.freeze({
        quiescent: true as const,
        flushedAt: input.finalizedAt,
        lastAssignedSequence:
          this.#manifest.lastAssignedSequence,
        durableEventCount:
          scan.durableEventCount,
        indexedEventCount:
          scan.durableEventCount,
        missingAssignedSequenceCount: Math.max(
          0,
          missing,
        ),
        sequenceReconciled,
        durableCountReconciled: true,
        indexCountReconciled: true,
        integrityContinuityReconciled: true,
      });

    this.#manifest = manifestWith(
      this.#manifest,
      {
        state: sequenceReconciled
          ? "FINALIZED"
          : "FAILED",
        loggerHealth: health,
        segments: scan.segments,
        durableEventCount:
          scan.durableEventCount,
        indexedEventCount:
          scan.durableEventCount,
        integrityContinuitySha256:
          scan.integrityContinuitySha256,
        finalFlush,
        updatedAt: input.finalizedAt,
      },
    );

    const summary = renderRunSummary(
      this.#manifest,
      input,
    );
    this.#manifest = manifestWith(
      this.#manifest,
      {
        summarySha256: sha256Text(summary),
      },
    );

    try {
      const summaryResult =
        await writeDurableReplacement(
          this.#filesystem,
          this.#manifest.summaryPath,
          [textBytes(summary)],
        );
      if (summaryResult.cleanupWarning) {
        this.#manifest = manifestWith(
          this.#manifest,
          {
            loggerHealth: maxHealth(
              this.#manifest.loggerHealth,
              "DEGRADED",
            ),
          },
        );
      }
      await persistManifest(
        this.#filesystem,
        this.#manifest,
      );
    } catch (error) {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          state: "FAILED",
          loggerHealth: "FAILED",
          loss: lossWith(this.#manifest.loss, {
            flush: 1,
          }),
          finalFlush: Object.freeze({
            ...finalFlush,
            indexCountReconciled: false,
          }),
          updatedAt: input.finalizedAt,
        },
      );
      try {
        await persistManifest(
          this.#filesystem,
          this.#manifest,
        );
      } catch {
        // Best-effort failure evidence only.
      }
      throw new ForensicLoggerError(
        "FINAL_FLUSH_FAILED",
        error instanceof Error
          ? error.message
          : "forensic final flush failed",
      );
    }

    const verification = await verifyForensicRun(
      this.#filesystem,
      this.#runId,
    );
    if (!verification.valid) {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          state: "FAILED",
          loggerHealth: "FAILED",
          loss: lossWith(this.#manifest.loss, {
            flush: 1,
          }),
          updatedAt: input.finalizedAt,
        },
      );
      try {
        await persistManifest(
          this.#filesystem,
          this.#manifest,
        );
      } catch {
        // Best-effort failure evidence only.
      }
      throw new ForensicLoggerError(
        "FINAL_RECONCILIATION_FAILED",
        "forensic final verification failed: " +
          verification.issues.join(","),
      );
    }

    return this.#manifest;
  }

  async #persistAssignedEvent(input: {
    readonly sequence: number;
    readonly capturedAt: string;
    readonly input: ForensicEventInput & {
      readonly message: string | null;
      readonly data: ForensicJsonObject;
    };
  }): Promise<ForensicRecordResult> {
    const persistedAt = this.#clock.now();
    const context = Object.freeze({
      runId: this.#runId,
      attemptId: this.#attemptId,
      attemptNumber: this.#attemptNumber,
      sequence: input.sequence,
      category: input.input.category,
      eventType: input.input.eventType,
    });

    let payload: ForensicEventPayload =
      Object.freeze({
        message: input.input.message,
        data: input.input.data,
      });
    if (this.#payloadTransform !== null) {
      payload = this.#payloadTransform(
        payload,
        context,
      );
    }

    let event: ForensicEvent = Object.freeze({
      schemaVersion: FORENSIC_LOG_SCHEMA_VERSION,
      runId: this.#runId,
      attemptId: this.#attemptId,
      attemptNumber: this.#attemptNumber,
      sequence: input.sequence,
      category: input.input.category,
      eventType: input.input.eventType,
      severity:
        input.input.severity ?? "info",
      occurredAt: input.input.occurredAt,
      capturedAt: input.capturedAt,
      persistedAt,
      message: payload.message,
      data: cloneJsonObject(payload.data),
    });

    let line = textBytes(
      JSON.stringify(event) + "\n",
    );
    if (line.byteLength > this.#eventMaxBytes) {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          loggerHealth: maxHealth(
            this.#manifest.loggerHealth,
            "DEGRADED",
          ),
          loss: lossWith(this.#manifest.loss, {
            truncated: 1,
          }),
        },
      );
      event = Object.freeze({
        schemaVersion: FORENSIC_LOG_SCHEMA_VERSION,
        runId: this.#runId,
        attemptId: this.#attemptId,
        attemptNumber: this.#attemptNumber,
        sequence: input.sequence,
        category: "logger",
        eventType: "logger.event-truncated",
        severity: "warn",
        occurredAt: input.input.occurredAt,
        capturedAt: input.capturedAt,
        persistedAt,
        message:
          "event payload exceeded configured forensic event byte limit",
        data: Object.freeze({
          originalCategory: input.input.category,
          originalEventType: input.input.eventType,
          originalByteSize: line.byteLength,
          eventMaxBytes: this.#eventMaxBytes,
        }),
      });
      line = textBytes(
        JSON.stringify(event) + "\n",
      );
    }

    if (line.byteLength > this.#segmentMaxBytes) {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          loggerHealth: maxHealth(
            this.#manifest.loggerHealth,
            "DEGRADED",
          ),
          loss: lossWith(this.#manifest.loss, {
            persistence: 1,
          }),
        },
      );
      await this.#tryPersistManifestAfterLoss(
        persistedAt,
      );
      return Object.freeze({
        sequence: input.sequence,
        state: "LOST" as const,
        event: null,
        loggerHealth:
          this.#manifest.loggerHealth,
      });
    }

    let current =
      this.#manifest.segments.find(
        (segment) =>
          segment.partNumber ===
          this.#currentSegmentNumber,
      ) ?? null;

    if (
      current !== null &&
      current.byteSize + line.byteLength >
        this.#segmentMaxBytes
    ) {
      this.#currentSegmentNumber += 1;
      if (
        this.#currentSegmentNumber >
        MAX_FORENSIC_SEGMENTS
      ) {
        this.#manifest = manifestWith(
          this.#manifest,
          {
            loggerHealth: "FAILED",
            loss: lossWith(
              this.#manifest.loss,
              { persistence: 1 },
            ),
          },
        );
        await this.#tryPersistManifestAfterLoss(
          persistedAt,
        );
        return Object.freeze({
          sequence: input.sequence,
          state: "LOST" as const,
          event: null,
          loggerHealth: "FAILED" as const,
        });
      }
      current = null;
    }

    const path = forensicEventSegmentPath(
      this.#runId,
      this.#currentSegmentNumber,
    );

    try {
      const writeResult = await appendDurableBytes(
        this.#filesystem,
        path,
        line,
      );
      if (writeResult.cleanupWarning) {
        this.#manifest = manifestWith(
          this.#manifest,
          {
            loggerHealth: maxHealth(
              this.#manifest.loggerHealth,
              "DEGRADED",
            ),
          },
        );
      }
    } catch {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          loggerHealth: maxHealth(
            this.#manifest.loggerHealth,
            "DEGRADED",
          ),
          loss: lossWith(this.#manifest.loss, {
            persistence: 1,
          }),
          updatedAt: persistedAt,
        },
      );
      await this.#tryPersistManifestAfterLoss(
        persistedAt,
      );
      return Object.freeze({
        sequence: input.sequence,
        state: "LOST" as const,
        event: null,
        loggerHealth:
          this.#manifest.loggerHealth,
      });
    }

    let evidence: ForensicSegmentEvidence;
    try {
      const previousContinuity =
        this.#manifest.segments
          .filter(
            (segment) =>
              segment.partNumber <
              this.#currentSegmentNumber,
          )
          .at(-1)?.continuitySha256 ??
        ZERO_SHA256;
      const inspected = await inspectSegment(
        this.#filesystem,
        this.#runId,
        this.#currentSegmentNumber,
        previousContinuity,
        this.#segmentMaxBytes +
          1024 * 1024,
      );
      evidence = inspected.evidence;
    } catch {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          loggerHealth: maxHealth(
            this.#manifest.loggerHealth,
            "DEGRADED",
          ),
          loss: lossWith(this.#manifest.loss, {
            index: 1,
          }),
          durableEventCount:
            this.#manifest.durableEventCount + 1,
          updatedAt: persistedAt,
        },
      );
      return Object.freeze({
        sequence: input.sequence,
        state: "DURABLE_UNINDEXED" as const,
        event,
        loggerHealth:
          this.#manifest.loggerHealth,
      });
    }

    const segments = this.#manifest.segments
      .filter(
        (segment) =>
          segment.partNumber !==
          evidence.partNumber,
      )
      .concat(evidence)
      .sort(
        (left, right) =>
          left.partNumber - right.partNumber,
      );

    this.#manifest = manifestWith(
      this.#manifest,
      {
        segments: Object.freeze(segments),
        durableEventCount:
          segments.reduce(
            (sum, segment) =>
              sum + segment.eventCount,
            0,
          ),
        integrityContinuitySha256:
          segments.at(-1)?.continuitySha256 ??
          ZERO_SHA256,
        updatedAt: persistedAt,
      },
    );

    try {
      const indexed = manifestWith(
        this.#manifest,
        {
          indexedEventCount:
            this.#manifest.durableEventCount,
        },
      );
      await persistManifest(
        this.#filesystem,
        indexed,
      );
      this.#manifest = manifestWith(indexed, {
        lastAssignedSequence: Math.max(
          indexed.lastAssignedSequence,
          this.#lastAssignedSequence,
        ),
      });
      return Object.freeze({
        sequence: input.sequence,
        state: "INDEXED" as const,
        event,
        loggerHealth:
          this.#manifest.loggerHealth,
      });
    } catch {
      this.#manifest = manifestWith(
        this.#manifest,
        {
          loggerHealth: maxHealth(
            this.#manifest.loggerHealth,
            "DEGRADED",
          ),
          loss: lossWith(this.#manifest.loss, {
            index: 1,
          }),
        },
      );
      return Object.freeze({
        sequence: input.sequence,
        state: "DURABLE_UNINDEXED" as const,
        event,
        loggerHealth:
          this.#manifest.loggerHealth,
      });
    }
  }

  async #tryPersistManifestAfterLoss(
    now: string,
  ): Promise<void> {
    const updated = manifestWith(
      this.#manifest,
      {
        updatedAt: now,
      },
    );
    try {
      await persistManifest(
        this.#filesystem,
        updated,
      );
      this.#manifest = manifestWith(updated, {
        lastAssignedSequence: Math.max(
          updated.lastAssignedSequence,
          this.#lastAssignedSequence,
        ),
      });
    } catch {
      this.#manifest = manifestWith(
        updated,
        {
          loggerHealth: maxHealth(
            updated.loggerHealth,
            "DEGRADED",
          ),
          loss: lossWith(updated.loss, {
            index: 1,
          }),
        },
      );
    }
  }

  async #reconcileAndPersist(
    state: "ACTIVE" | "PAUSED",
    now: string,
  ): Promise<ForensicRunManifest> {
    const scan = await scanForensicRun(
      this.#filesystem,
      this.#runId,
      {
        segmentReadMaxBytes:
          this.#segmentMaxBytes +
          1024 * 1024,
      },
    );
    const repaired =
      !arraysEqual(
        this.#manifest.segments,
        scan.segments,
      ) ||
      this.#manifest.durableEventCount !==
        scan.durableEventCount ||
      this.#manifest.indexedEventCount !==
        scan.durableEventCount ||
      this.#manifest.integrityContinuitySha256 !==
        scan.integrityContinuitySha256;

    this.#manifest = manifestWith(
      this.#manifest,
      {
        state,
        loggerHealth: repaired
          ? maxHealth(
              this.#manifest.loggerHealth,
              "DEGRADED",
            )
          : this.#manifest.loggerHealth,
        segments: scan.segments,
        durableEventCount:
          scan.durableEventCount,
        indexedEventCount:
          scan.durableEventCount,
        integrityContinuitySha256:
          scan.integrityContinuitySha256,
        loss: repaired
          ? lossWith(this.#manifest.loss, {
              index: 1,
            })
          : this.#manifest.loss,
        updatedAt: now,
      },
    );
    await persistManifest(
      this.#filesystem,
      this.#manifest,
    );
    return this.#manifest;
  }
}

export async function openForensicLogger(
  filesystem: ArchiveFileSystem,
  input: OpenForensicLoggerInput,
): Promise<ForensicLogger> {
  assertSafeId(input.runId, "runId");
  assertSafeId(input.attemptId, "attemptId");
  assertNonEmpty(
    input.attemptReason,
    "attemptReason",
  );
  assertNonEmpty(input.startedAt, "startedAt");
  const preInitLostEvents =
    input.preInitLostEvents ?? 0;
  assertCounter(
    preInitLostEvents,
    "preInitLostEvents",
  );

  const segmentMaxBytes =
    input.segmentMaxBytes ??
    DEFAULT_FORENSIC_SEGMENT_MAX_BYTES;
  const eventMaxBytes =
    input.eventMaxBytes ??
    DEFAULT_FORENSIC_EVENT_MAX_BYTES;
  assertBoundedBytes(
    segmentMaxBytes,
    "segmentMaxBytes",
    256,
  );
  assertBoundedBytes(
    eventMaxBytes,
    "eventMaxBytes",
    128,
  );
  if (eventMaxBytes > segmentMaxBytes) {
    throw new ForensicLoggerError(
      "INVALID_INPUT",
      "eventMaxBytes cannot exceed segmentMaxBytes",
    );
  }

  await filesystem.ensureDirectory(
    loggerDirectory(input.runId),
  );
  let existing = await readDurableManifest(
    filesystem,
    input.runId,
  );
  if (existing !== null) {
    if (
      existing.state === "FINALIZED" ||
      existing.state === "FAILED"
    ) {
      throw new ForensicLoggerError(
        "RUN_TERMINAL",
        "terminal forensic run history cannot be reopened as a new active attempt",
      );
    }
    assertManifestConfiguration(
      existing,
      segmentMaxBytes,
      eventMaxBytes,
    );
    if (
      existing.attempts.some(
        (attempt) =>
          attempt.attemptId === input.attemptId,
      )
    ) {
      throw new ForensicLoggerError(
        "INVALID_INPUT",
        "attemptId already exists in immutable forensic attempt history",
      );
    }
    const reconciled =
      await reconcileForensicRun(
        filesystem,
        input.runId,
        {
          repairManifest: true,
          now: input.startedAt,
        },
      );
    existing = reconciled.manifest;
  }

  const clock = input.clock ?? SYSTEM_CLOCK;
  const attempts = existing?.attempts ?? [];
  const attemptNumber =
    (attempts.at(-1)?.attemptNumber ?? 0) + 1;
  const lastAssignedSequence =
    existing?.lastAssignedSequence ?? 0;
  const attempt: ForensicAttemptEvidence =
    Object.freeze({
      attemptId: input.attemptId,
      attemptNumber,
      reason: input.attemptReason,
      startedAt: input.startedAt,
      firstAssignedSequence:
        lastAssignedSequence + 1,
    });

  const priorLoss =
    existing?.loss ?? emptyLoss();
  const loss =
    preInitLostEvents > 0
      ? lossWith(priorLoss, {
          preInit: preInitLostEvents,
        })
      : priorLoss;
  const health =
    preInitLostEvents > 0
      ? maxHealth(
          existing?.loggerHealth ?? "HEALTHY",
          "DEGRADED",
        )
      : (existing?.loggerHealth ?? "HEALTHY");

  const manifest: ForensicRunManifest =
    Object.freeze({
      manifestVersion:
        FORENSIC_LOG_MANIFEST_VERSION,
      runId: input.runId,
      state: "ACTIVE",
      loggerHealth: health,
      summaryPath:
        forensicRunSummaryPath(input.runId),
      summarySha256: null,
      manifestPath:
        forensicRunManifestPath(input.runId),
      segmentMaxBytes,
      eventMaxBytes,
      attempts: Object.freeze([
        ...attempts,
        attempt,
      ]),
      segments:
        existing?.segments ??
        Object.freeze([]),
      lastAssignedSequence,
      durableEventCount:
        existing?.durableEventCount ?? 0,
      indexedEventCount:
        existing?.indexedEventCount ?? 0,
      integrityContinuitySha256:
        existing?.integrityContinuitySha256 ??
        ZERO_SHA256,
      loss,
      finalFlush: null,
      updatedAt: input.startedAt,
    });

  await persistManifest(filesystem, manifest);

  const privacyTransform =
    createForensicPrivacyTransform();
  const callerTransform =
    input.payloadTransform ?? null;
  const mandatoryPrivacyTransform: ForensicEventPayloadTransform =
    (payload, context) => {
      const transformed =
        callerTransform === null ||
        context.eventType === "run.attempt-start"
          ? payload
          : callerTransform(payload, context);
      return privacyTransform(transformed, context);
    };

  const logger = new ForensicLogger(
    filesystem,
    manifest,
    attempt,
    clock,
    mandatoryPrivacyTransform,
  );

  await logger.record({
    category: "run",
    eventType: "run.attempt-start",
    occurredAt: input.startedAt,
    severity: "info",
    message: "forensic run attempt started",
    data: Object.freeze({
      attemptId: attempt.attemptId,
      attemptNumber: attempt.attemptNumber,
      attemptReason: attempt.reason,
      preInitLostEvents,
    }),
  });

  return logger;
}
