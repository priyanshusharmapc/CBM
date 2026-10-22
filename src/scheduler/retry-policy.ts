import {
  recordOperationalActivity,
} from "../logging/operational-activity.js";
import type { RequestTimingPort } from "./request-timing.js";

export const RETRY_POLICY_VERSION = 1 as const;

export interface RetryPolicy {
  readonly version: typeof RETRY_POLICY_VERSION;
  readonly immediateRetryCount: number;
  readonly lateRetryRounds: number;
  readonly default429CooldownMs: number;
  readonly lateRetryDelayMs: number;
}

export interface RetryableHttpFailure {
  readonly status: number;
  readonly retryAfter: string | null;
  readonly message: string;
}

export interface RetryWorkItem<T> {
  readonly id: string;
  readonly execute: (attemptNumber: number) => Promise<T>;
}

export interface RetryAttemptEvidence {
  readonly id: string;
  readonly attemptNumber: number;
  readonly outcome:
    | "SUCCESS"
    | "HTTP_429"
    | "HTTP_5XX"
    | "NETWORK"
    | "FAILED";
  readonly retryAfterMs: number | null;
  readonly lateRound: number;
}

export interface RetryWorkResult<T> {
  readonly id: string;
  readonly state: "SUCCEEDED" | "DEFERRED" | "FAILED";
  readonly value: T | null;
  readonly attempts: number;
  readonly lastFailure: RetryableHttpFailure | Error | null;
}

export interface RetryBatchResult<T> {
  readonly results: readonly RetryWorkResult<T>[];
  readonly evidence: readonly RetryAttemptEvidence[];
  readonly unresolvedIds: readonly string[];
  readonly globalCooldownUntilMs: number | null;
}

export class RetryPolicyError extends Error {
  readonly code:
    | "INVALID_POLICY"
    | "INVALID_WORK_ID"
    | "DUPLICATE_WORK_ID";

  constructor(code: RetryPolicyError["code"], message: string) {
    super(message);
    this.name = "RetryPolicyError";
    this.code = code;
  }
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = Object.freeze({
  version: RETRY_POLICY_VERSION,
  immediateRetryCount: 2,
  lateRetryRounds: 2,
  default429CooldownMs: 60_000,
  lateRetryDelayMs: 30_000,
});

function nonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RetryPolicyError("INVALID_POLICY", label + " must be a non-negative integer");
  }
}

function positiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RetryPolicyError("INVALID_POLICY", label + " must be finite and positive");
  }
}

export function validateRetryPolicy(policy: RetryPolicy): void {
  if (policy.version !== RETRY_POLICY_VERSION) {
    throw new RetryPolicyError("INVALID_POLICY", "unsupported retry policy version");
  }
  nonNegativeInteger(policy.immediateRetryCount, "immediateRetryCount");
  nonNegativeInteger(policy.lateRetryRounds, "lateRetryRounds");
  positiveFinite(policy.default429CooldownMs, "default429CooldownMs");
  positiveFinite(policy.lateRetryDelayMs, "lateRetryDelayMs");
}

export function retryAfterDelayMs(
  value: string | null,
  nowMs: number,
  fallbackMs: number,
): number {
  positiveFinite(fallbackMs, "fallbackMs");
  if (value === null || value.trim().length === 0) {
    return fallbackMs;
  }
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds)
      ? Math.max(0, Math.ceil(seconds * 1000))
      : fallbackMs;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed)
    ? Math.max(0, parsed - nowMs)
    : fallbackMs;
}

export function isRetryableHttpFailure(
  value: unknown,
): value is RetryableHttpFailure {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as RetryableHttpFailure).status === "number" &&
    ((value as RetryableHttpFailure).status === 429 ||
      ((value as RetryableHttpFailure).status >= 500 &&
        (value as RetryableHttpFailure).status <= 599)) &&
    typeof (value as RetryableHttpFailure).message === "string"
  );
}

/**
 * Round 4: a fetch() that rejects before any HTTP response (offline, DNS,
 * connection reset) is a transient transport failure, not a provider verdict
 * about the object. It is deferred for a late retry round and surfaced as
 * retry-eligible instead of failing the object as missing.
 */
export function isTransientTransportFailure(
  value: unknown,
): boolean {
  if (!(value instanceof Error)) {
    return false;
  }
  if (value.name === "AbortError") {
    return false;
  }
  if (value.name === "NetworkError") {
    return true;
  }
  return (
    value.name === "TypeError" &&
    /failed to fetch|networkerror|network error|load failed|network request failed|err_internet_disconnected|err_network/iu.test(
      value.message,
    )
  );
}

const SHARED_COOLDOWN_BY_TIMING =
  new WeakMap<object, number>();

interface MutableWork<T> {
  readonly item: RetryWorkItem<T>;
  attempts: number;
  immediateRetriesUsed: number;
  lateRound: number;
  state: "PENDING" | "DEFERRED" | "SUCCEEDED" | "FAILED";
  value: T | null;
  lastFailure: RetryableHttpFailure | Error | null;
}

export class RetryCoordinator {
  readonly #policy: RetryPolicy;
  readonly #timing: RequestTimingPort;
  #globalCooldownUntilMs: number | null = null;

  constructor(policy: RetryPolicy, timing: RequestTimingPort) {
    validateRetryPolicy(policy);
    this.#policy = policy;
    this.#timing = timing;
  }

  #sharedCooldownUntilMs(): number | null {
    const shared =
      SHARED_COOLDOWN_BY_TIMING.get(
        this.#timing as object,
      ) ?? null;
    if (
      this.#globalCooldownUntilMs === null
    ) {
      return shared;
    }
    if (shared === null) {
      return this.#globalCooldownUntilMs;
    }
    return Math.max(
      this.#globalCooldownUntilMs,
      shared,
    );
  }

  #setCooldown(untilMs: number): void {
    this.#globalCooldownUntilMs = Math.max(
      this.#globalCooldownUntilMs ?? 0,
      untilMs,
    );
    const shared =
      SHARED_COOLDOWN_BY_TIMING.get(
        this.#timing as object,
      ) ?? 0;
    SHARED_COOLDOWN_BY_TIMING.set(
      this.#timing as object,
      Math.max(shared, untilMs),
    );
  }

  get globalCooldownUntilMs(): number | null {
    return this.#sharedCooldownUntilMs();
  }

  async #wait(
    delayMs: number,
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) {
      throw (
        signal.reason instanceof Error
          ? signal.reason
          : new Error("retry wait aborted")
      );
    }
    if (delayMs <= 0) return;
    recordOperationalActivity({
      category: "api",
      eventType:
        "retry.wait-started",
      severity: "debug",
      message:
        "Retry coordinator wait started.",
      data: Object.freeze({
        delayMs,
      }),
    });
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        if (signal !== undefined) {
          signal.removeEventListener("abort", abort);
        }
        resolve();
      };
      const abort = (): void => {
        if (settled) return;
        settled = true;
        this.#timing.clearTimeout(handle);
        signal?.removeEventListener("abort", abort);
        reject(
          signal?.reason instanceof Error
            ? signal.reason
            : new Error("retry wait aborted"),
        );
      };
      const handle = this.#timing.setTimeout(
        finish,
        delayMs,
      );
      signal?.addEventListener("abort", abort, { once: true });
    });
    recordOperationalActivity({
      category: "api",
      eventType:
        "retry.wait-complete",
      severity: "debug",
      message:
        "Retry coordinator wait completed.",
      data: Object.freeze({
        delayMs,
      }),
    });
  }

  async #honorGlobalCooldown(
    signal?: AbortSignal,
  ): Promise<void> {
    if (signal?.aborted) {
      throw (
        signal.reason instanceof Error
          ? signal.reason
          : new Error("retry cooldown wait aborted")
      );
    }
    const cooldownUntil =
      this.#sharedCooldownUntilMs();
    if (cooldownUntil === null) return;
    const remaining =
      cooldownUntil - this.#timing.nowMs();
    if (remaining > 0) {
      await this.#wait(remaining, signal);
    }
    if (
      this.#timing.nowMs() >= cooldownUntil
    ) {
      this.#globalCooldownUntilMs = null;
      const shared =
        SHARED_COOLDOWN_BY_TIMING.get(
          this.#timing as object,
        );
      if (
        shared !== undefined &&
        shared <= this.#timing.nowMs()
      ) {
        SHARED_COOLDOWN_BY_TIMING.delete(
          this.#timing as object,
        );
      }
    }
  }

  async waitBeforeLateRound(
    signal?: AbortSignal,
  ): Promise<void> {
    await this.#honorGlobalCooldown(signal);
    await this.#wait(
      this.#policy.lateRetryDelayMs,
      signal,
    );
  }

  async runBatch<T>(
    items: readonly RetryWorkItem<T>[],
    options: {
      readonly signal?: AbortSignal;
    } = {},
  ): Promise<RetryBatchResult<T>> {
    const signal = options.signal;
    if (signal?.aborted) {
      throw (
        signal.reason instanceof Error
          ? signal.reason
          : new Error("retry batch aborted")
      );
    }
    recordOperationalActivity({
      category: "api",
      eventType:
        "retry.batch-started",
      message:
        "Retry coordinator batch started.",
      data: Object.freeze({
        itemCount:
          items.length,
        immediateRetryCount:
          this.#policy.immediateRetryCount,
        lateRetryRounds:
          this.#policy.lateRetryRounds,
        default429CooldownMs:
          this.#policy.default429CooldownMs,
        lateRetryDelayMs:
          this.#policy.lateRetryDelayMs,
      }),
    });
    const ids = new Set<string>();
    const work: MutableWork<T>[] = items.map((item) => {
      const id = item.id.trim();
      if (id.length === 0) {
        throw new RetryPolicyError("INVALID_WORK_ID", "retry work id must be non-empty");
      }
      if (ids.has(id)) {
        throw new RetryPolicyError("DUPLICATE_WORK_ID", "duplicate retry work id: " + id);
      }
      ids.add(id);
      return {
        item: { ...item, id },
        attempts: 0,
        immediateRetriesUsed: 0,
        lateRound: 0,
        state: "PENDING",
        value: null,
        lastFailure: null,
      };
    });
    const evidence: RetryAttemptEvidence[] = [];

    const attempt = async (entry: MutableWork<T>): Promise<void> => {
      await this.#honorGlobalCooldown(signal);
      entry.attempts += 1;
      recordOperationalActivity({
        category: "api",
        eventType:
          "retry.attempt-started",
        message:
          "Retryable work attempt started.",
        data: Object.freeze({
          workId:
            entry.item.id,
          attemptNumber:
            entry.attempts,
          lateRound:
            entry.lateRound,
          immediateRetriesUsed:
            entry.immediateRetriesUsed,
        }),
      });
      try {
        entry.value = await entry.item.execute(entry.attempts);
        entry.state = "SUCCEEDED";
        entry.lastFailure = null;
        evidence.push(Object.freeze({
          id: entry.item.id,
          attemptNumber: entry.attempts,
          outcome: "SUCCESS",
          retryAfterMs: null,
          lateRound: entry.lateRound,
        }));
        recordOperationalActivity({
          category: "api",
          eventType:
            "retry.attempt-succeeded",
          message:
            "Retryable work attempt succeeded.",
          data: Object.freeze({
            workId:
              entry.item.id,
            attemptNumber:
              entry.attempts,
            lateRound:
              entry.lateRound,
          }),
        });
      } catch (error) {
        const failure = isRetryableHttpFailure(error)
          ? error
          : error instanceof Error
            ? error
            : new Error(String(error));
        entry.lastFailure = failure;

        if (
          !isRetryableHttpFailure(failure) &&
          isTransientTransportFailure(failure)
        ) {
          entry.state = "DEFERRED";
          evidence.push(Object.freeze({
            id: entry.item.id,
            attemptNumber: entry.attempts,
            outcome: "NETWORK",
            retryAfterMs: null,
            lateRound: entry.lateRound,
          }));
          recordOperationalActivity({
            category: "api",
            eventType:
              "retry.network-deferred",
            severity: "warn",
            message:
              "Network/transport failure before any HTTP response; work deferred for a late retry round.",
            data: Object.freeze({
              workId:
                entry.item.id,
              attemptNumber:
                entry.attempts,
              lateRound:
                entry.lateRound,
              errorName:
                failure.name,
              errorMessage:
                failure.message,
            }),
          });
          return;
        }

        if (!isRetryableHttpFailure(failure)) {
          entry.state = "FAILED";
          evidence.push(Object.freeze({
            id: entry.item.id,
            attemptNumber: entry.attempts,
            outcome: "FAILED",
            retryAfterMs: null,
            lateRound: entry.lateRound,
          }));
          recordOperationalActivity({
            category: "error",
            eventType:
              "retry.attempt-failed",
            severity: "error",
            message:
              "Retryable work attempt failed with a non-retryable error.",
            data: Object.freeze({
              workId:
                entry.item.id,
              attemptNumber:
                entry.attempts,
              lateRound:
                entry.lateRound,
              errorName:
                failure.name,
              errorMessage:
                failure.message,
            }),
          });
          return;
        }

        if (failure.status === 429) {
          const delay = retryAfterDelayMs(
            failure.retryAfter,
            this.#timing.nowMs(),
            this.#policy.default429CooldownMs,
          );
          const until = this.#timing.nowMs() + delay;
          this.#setCooldown(until);
          entry.state = "DEFERRED";
          evidence.push(Object.freeze({
            id: entry.item.id,
            attemptNumber: entry.attempts,
            outcome: "HTTP_429",
            retryAfterMs: delay,
            lateRound: entry.lateRound,
          }));
          recordOperationalActivity({
            category: "api",
            eventType:
              "retry.http-429-deferred",
            severity: "warn",
            message:
              "HTTP 429 deferred work and extended the global cooldown.",
            data: Object.freeze({
              workId:
                entry.item.id,
              attemptNumber:
                entry.attempts,
              lateRound:
                entry.lateRound,
              retryAfterMs:
                delay,
              globalCooldownUntilMs:
                this.#globalCooldownUntilMs,
            }),
          });
          return;
        }

        evidence.push(Object.freeze({
          id: entry.item.id,
          attemptNumber: entry.attempts,
          outcome: "HTTP_5XX",
          retryAfterMs: null,
          lateRound: entry.lateRound,
        }));
        recordOperationalActivity({
          category: "api",
          eventType:
            "retry.http-5xx",
          severity: "warn",
          message:
            "HTTP 5xx encountered by retry coordinator.",
          data: Object.freeze({
            workId:
              entry.item.id,
            attemptNumber:
              entry.attempts,
            lateRound:
              entry.lateRound,
            httpStatus:
              failure.status,
            immediateRetriesUsed:
              entry.immediateRetriesUsed,
            immediateRetryBudget:
              this.#policy.immediateRetryCount,
          }),
        });

        if (entry.immediateRetriesUsed < this.#policy.immediateRetryCount) {
          entry.immediateRetriesUsed += 1;
          await attempt(entry);
        } else {
          entry.state = "DEFERRED";
        }
      }
    };

    // Initial pass is deliberately item-by-item. A 5xx can consume only its
    // bounded immediate budget, then the item is deferred so unrelated work
    // continues instead of being trapped behind an infinite retry loop.
    for (const entry of work) {
      await attempt(entry);
    }

    for (let round = 1; round <= this.#policy.lateRetryRounds; round += 1) {
      const deferred = work.filter((entry) => entry.state === "DEFERRED");
      if (deferred.length === 0) break;
      recordOperationalActivity({
        category: "api",
        eventType:
          "retry.late-round-started",
        severity: "warn",
        message:
          "Late retry round started.",
        data: Object.freeze({
          round,
          deferredCount:
            deferred.length,
        }),
      });
      await this.#honorGlobalCooldown(signal);
      await this.#wait(
        this.#policy.lateRetryDelayMs,
        signal,
      );
      for (const entry of deferred) {
        entry.lateRound = round;
        entry.state = "PENDING";
        // Late rounds are single attempts. Immediate budget is not reset.
        await attempt(entry);
      }
    }

    const results = work.map((entry): RetryWorkResult<T> =>
      Object.freeze({
        id: entry.item.id,
        state:
          entry.state === "PENDING"
            ? "DEFERRED"
            : entry.state,
        value: entry.value,
        attempts: entry.attempts,
        lastFailure: entry.lastFailure,
      }),
    );

    const unresolvedIds =
      Object.freeze(
        results
          .filter((result) => result.state !== "SUCCEEDED")
          .map((result) => result.id),
      );
    recordOperationalActivity({
      category: "api",
      eventType:
        "retry.batch-complete",
      severity:
        unresolvedIds.length === 0
          ? "info"
          : "warn",
      message:
        "Retry coordinator batch completed.",
      data: Object.freeze({
        itemCount:
          items.length,
        succeededCount:
          results.filter(
            (result) =>
              result.state === "SUCCEEDED",
          ).length,
        unresolvedCount:
          unresolvedIds.length,
        evidenceCount:
          evidence.length,
        globalCooldownUntilMs:
          this.#globalCooldownUntilMs,
      }),
    });
    return Object.freeze({
      results: Object.freeze(results),
      evidence: Object.freeze(evidence),
      unresolvedIds,
      globalCooldownUntilMs: this.#globalCooldownUntilMs,
    });
  }
}
