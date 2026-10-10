import type {
  RemoteRequestKind,
} from "./request-scheduler.js";

export const REQUEST_TIMING_POLICY_VERSION = 1 as const;

export type RemoteRequestPhase =
  | "inventory"
  | "conversation"
  | "file";

export interface RequestPhaseTimeouts {
  readonly inventoryMs: number;
  readonly conversationMs: number;
  readonly fileMs: number;
}

export interface RequestTimingPolicy {
  readonly version:
    typeof REQUEST_TIMING_POLICY_VERSION;
  readonly minimumStartSpacingMs: number;
  readonly jitterMaxMs: number;
  readonly phaseTimeouts: RequestPhaseTimeouts;
  /**
   * Consecutive pressure signals add one minimum-spacing unit,
   * capped at this level. This is deliberately independent from
   * Retry-After/global cooldown, which remains T025/T026-owned.
   */
  readonly adaptiveSlowdownMaxLevel: number;
  /**
   * A successful request consuming at least this fraction of its
   * phase timeout counts as a pressure signal. Otherwise success
   * decays one slowdown level.
   */
  readonly slowRequestFraction: number;
}

export interface RequestTimingPort {
  nowMs(): number;
  nowIso(): string;
  setTimeout(
    callback: () => void,
    delayMs: number,
  ): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RequestStartTiming {
  readonly phase: RemoteRequestPhase;
  readonly timeoutMs: number;
  readonly minimumSpacingMs: number;
  readonly jitterMs: number;
  readonly adaptiveSlowdownMs: number;
  readonly requiredStartGapMs: number;
  readonly delayBeforeStartMs: number;
  readonly scheduledStartAtMs: number;
}

export type RequestTimingOutcome =
  | "SUCCESS"
  | "FAILED"
  | "TIMED_OUT"
  | "CANCELLED";

export interface AdaptiveSlowdownSnapshot {
  readonly level: number;
  readonly maximumLevel: number;
  readonly extraSpacingMs: number;
}

export class RequestTimingPolicyError extends Error {
  readonly code:
    | "INVALID_POLICY"
    | "INVALID_RANDOM_VALUE";

  constructor(
    code: RequestTimingPolicyError["code"],
    message: string,
  ) {
    super(message);
    this.name = "RequestTimingPolicyError";
    this.code = code;
  }
}

export const DEFAULT_REQUEST_TIMING_POLICY:
  RequestTimingPolicy = Object.freeze({
    version: REQUEST_TIMING_POLICY_VERSION,
    minimumStartSpacingMs: 2_000,
    jitterMaxMs: 1_000,
    phaseTimeouts: Object.freeze({
      inventoryMs: 90_000,
      conversationMs: 180_000,
      fileMs: 300_000,
    }),
    adaptiveSlowdownMaxLevel: 4,
    slowRequestFraction: 0.8,
  });

export const SYSTEM_REQUEST_TIMING_PORT:
  RequestTimingPort = Object.freeze({
    nowMs: () => Date.now(),
    nowIso: () => new Date().toISOString(),
    setTimeout: (
      callback: () => void,
      delayMs: number,
    ): unknown =>
      globalThis.setTimeout(callback, delayMs),
    clearTimeout: (handle: unknown): void => {
      globalThis.clearTimeout(
        handle as ReturnType<typeof setTimeout>,
      );
    },
  });

function finiteNonNegative(
  value: number,
  label: string,
): void {
  if (
    !Number.isFinite(value) ||
    value < 0
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_POLICY",
      label + " must be finite and non-negative",
    );
  }
}

function finitePositive(
  value: number,
  label: string,
): void {
  if (
    !Number.isFinite(value) ||
    value <= 0
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_POLICY",
      label + " must be finite and positive",
    );
  }
}

export function validateRequestTimingPolicy(
  policy: RequestTimingPolicy,
): void {
  if (
    policy.version !== REQUEST_TIMING_POLICY_VERSION
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_POLICY",
      "unsupported request timing policy version",
    );
  }

  finiteNonNegative(
    policy.minimumStartSpacingMs,
    "minimumStartSpacingMs",
  );
  finiteNonNegative(
    policy.jitterMaxMs,
    "jitterMaxMs",
  );
  finitePositive(
    policy.phaseTimeouts.inventoryMs,
    "inventory timeout",
  );
  finitePositive(
    policy.phaseTimeouts.conversationMs,
    "conversation timeout",
  );
  finitePositive(
    policy.phaseTimeouts.fileMs,
    "file timeout",
  );

  if (
    !Number.isSafeInteger(
      policy.adaptiveSlowdownMaxLevel,
    ) ||
    policy.adaptiveSlowdownMaxLevel < 0 ||
    policy.adaptiveSlowdownMaxLevel > 16
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_POLICY",
      "adaptiveSlowdownMaxLevel must be an integer between 0 and 16",
    );
  }

  if (
    !Number.isFinite(policy.slowRequestFraction) ||
    policy.slowRequestFraction <= 0 ||
    policy.slowRequestFraction > 1
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_POLICY",
      "slowRequestFraction must be in (0, 1]",
    );
  }
}

export function phaseForRemoteRequestKind(
  kind: RemoteRequestKind,
): RemoteRequestPhase {
  switch (kind) {
    case "conversation-detail":
    case "conversation-page":
      return "conversation";

    case "attachment-file":
    case "project-source-file":
      return "file";

    case "inventory":
    case "other-provider-read":
      return "inventory";
  }
}

export function timeoutForPhase(
  policy: RequestTimingPolicy,
  phase: RemoteRequestPhase,
): number {
  switch (phase) {
    case "inventory":
      return policy.phaseTimeouts.inventoryMs;
    case "conversation":
      return policy.phaseTimeouts.conversationMs;
    case "file":
      return policy.phaseTimeouts.fileMs;
  }
}

export function boundedJitterMs(
  jitterMaxMs: number,
  random: () => number,
): number {
  finiteNonNegative(jitterMaxMs, "jitterMaxMs");
  if (jitterMaxMs === 0) {
    return 0;
  }

  const value = random();
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value >= 1
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_RANDOM_VALUE",
      "injected RNG must return a finite value in [0, 1)",
    );
  }

  return Math.floor(
    value * (Math.floor(jitterMaxMs) + 1),
  );
}

export class AdaptiveRequestSlowdown {
  readonly #policy: RequestTimingPolicy;
  #level = 0;

  constructor(
    policy: RequestTimingPolicy,
    initialLevel = 0,
  ) {
    validateRequestTimingPolicy(policy);
    if (
      !Number.isSafeInteger(initialLevel) ||
      initialLevel < 0 ||
      initialLevel >
        policy.adaptiveSlowdownMaxLevel
    ) {
      throw new RequestTimingPolicyError(
        "INVALID_POLICY",
        "adaptive slowdown initial level must be an integer within policy bounds",
      );
    }
    this.#policy = policy;
    this.#level = initialLevel;
  }

  synchronize(level: number): AdaptiveSlowdownSnapshot {
    if (
      !Number.isSafeInteger(level) ||
      level < 0 ||
      level >
        this.#policy.adaptiveSlowdownMaxLevel
    ) {
      throw new RequestTimingPolicyError(
        "INVALID_POLICY",
        "adaptive slowdown level must be an integer within policy bounds",
      );
    }
    this.#level = level;
    return this.snapshot();
  }

  snapshot(): AdaptiveSlowdownSnapshot {
    return Object.freeze({
      level: this.#level,
      maximumLevel:
        this.#policy.adaptiveSlowdownMaxLevel,
      extraSpacingMs:
        this.#policy.minimumStartSpacingMs *
        this.#level,
    });
  }

  record(input: {
    readonly outcome: RequestTimingOutcome;
    readonly elapsedMs: number;
    readonly timeoutMs: number;
  }): AdaptiveSlowdownSnapshot {
    finiteNonNegative(input.elapsedMs, "elapsedMs");
    finitePositive(input.timeoutMs, "timeoutMs");

    const slowSuccess =
      input.outcome === "SUCCESS" &&
      input.elapsedMs >=
        input.timeoutMs *
          this.#policy.slowRequestFraction;

    const pressure =
      input.outcome === "FAILED" ||
      input.outcome === "TIMED_OUT" ||
      slowSuccess;

    if (pressure) {
      this.#level = Math.min(
        this.#policy.adaptiveSlowdownMaxLevel,
        this.#level + 1,
      );
    } else if (
      input.outcome === "SUCCESS" &&
      this.#level > 0
    ) {
      this.#level -= 1;
    }

    return this.snapshot();
  }
}

export function planRequestStart(input: {
  readonly kind: RemoteRequestKind;
  readonly policy: RequestTimingPolicy;
  readonly nowMs: number;
  readonly lastStartMs: number | null;
  readonly adaptiveSlowdown:
    AdaptiveSlowdownSnapshot;
  readonly random: () => number;
}): RequestStartTiming {
  validateRequestTimingPolicy(input.policy);
  finiteNonNegative(input.nowMs, "nowMs");

  if (
    input.lastStartMs !== null &&
    (!Number.isFinite(input.lastStartMs) ||
      input.lastStartMs < 0 ||
      input.lastStartMs > input.nowMs)
  ) {
    throw new RequestTimingPolicyError(
      "INVALID_POLICY",
      "lastStartMs must be null or a finite time not later than nowMs",
    );
  }

  const phase = phaseForRemoteRequestKind(
    input.kind,
  );
  const timeoutMs = timeoutForPhase(
    input.policy,
    phase,
  );

  if (input.lastStartMs === null) {
    return Object.freeze({
      phase,
      timeoutMs,
      minimumSpacingMs:
        input.policy.minimumStartSpacingMs,
      jitterMs: 0,
      adaptiveSlowdownMs: 0,
      requiredStartGapMs: 0,
      delayBeforeStartMs: 0,
      scheduledStartAtMs: input.nowMs,
    });
  }

  const jitterMs = boundedJitterMs(
    input.policy.jitterMaxMs,
    input.random,
  );
  const adaptiveSlowdownMs =
    input.adaptiveSlowdown.extraSpacingMs;
  const requiredStartGapMs =
    input.policy.minimumStartSpacingMs +
    jitterMs +
    adaptiveSlowdownMs;
  const scheduledStartAtMs =
    input.lastStartMs + requiredStartGapMs;
  const delayBeforeStartMs = Math.max(
    0,
    scheduledStartAtMs - input.nowMs,
  );

  return Object.freeze({
    phase,
    timeoutMs,
    minimumSpacingMs:
      input.policy.minimumStartSpacingMs,
    jitterMs,
    adaptiveSlowdownMs,
    requiredStartGapMs,
    delayBeforeStartMs,
    scheduledStartAtMs:
      input.nowMs + delayBeforeStartMs,
  });
}
