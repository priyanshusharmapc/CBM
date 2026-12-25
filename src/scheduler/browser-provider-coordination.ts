import type {
  ProviderAdmissionCoordinationLease,
  ProviderAdmissionCoordinationOutcome,
  ProviderAdmissionCoordinationPort,
  RemoteRequestKind,
} from "./request-scheduler.js";
import {
  AdaptiveRequestSlowdown,
  planRequestStart,
  validateRequestTimingPolicy,
  type RequestTimingPolicy,
} from "./request-timing.js";

export const BROWSER_PROVIDER_COORDINATION_VERSION =
  "browser-provider-coordination-1" as const;

export const BROWSER_PROVIDER_COORDINATION_LOCK =
  "chatgpt-backup-manager:provider-admission:v1";

export const BROWSER_PROVIDER_COORDINATION_STORAGE_KEY =
  "chatgpt-backup-manager:provider-admission-state:v1";

interface ProviderCoordinationState {
  readonly schemaVersion: 1;
  readonly lastStartMs: number | null;
  readonly adaptiveSlowdownLevel: number;
  readonly cooldownUntilMs: number | null;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface BrowserProviderAdmissionCoordinationOptions {
  readonly navigatorValue: Navigator;
  readonly storage: StorageLike;
  readonly nowMs?: () => number;
  readonly wait?: (
    delayMs: number,
    signal: AbortSignal,
  ) => Promise<void>;
}

function defaultState(): ProviderCoordinationState {
  return Object.freeze({
    schemaVersion: 1 as const,
    lastStartMs: null,
    adaptiveSlowdownLevel: 0,
    cooldownUntilMs: null,
  });
}

function parseState(
  raw: string | null,
  policy: RequestTimingPolicy,
): ProviderCoordinationState {
  if (raw === null) {
    return defaultState();
  }
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const lastStartMs = value.lastStartMs;
    const level = value.adaptiveSlowdownLevel;
    const cooldownUntilMs =
      value.cooldownUntilMs === null ||
      value.cooldownUntilMs === undefined
        ? null
        : value.cooldownUntilMs;
    if (
      value.schemaVersion !== 1 ||
      !(
        lastStartMs === null ||
        (typeof lastStartMs === "number" &&
          Number.isFinite(lastStartMs) &&
          lastStartMs >= 0)
      ) ||
      typeof level !== "number" ||
      !Number.isSafeInteger(level) ||
      level < 0 ||
      level > policy.adaptiveSlowdownMaxLevel ||
      !(
        cooldownUntilMs === null ||
        (typeof cooldownUntilMs === "number" &&
          Number.isFinite(cooldownUntilMs) &&
          cooldownUntilMs >= 0)
      )
    ) {
      throw new Error("invalid provider coordination state");
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      lastStartMs,
      adaptiveSlowdownLevel: level,
      cooldownUntilMs,
    });
  } catch {
    throw new Error(
      "cross-tab provider coordination state is invalid",
    );
  }
}

function persistState(
  storage: StorageLike,
  state: ProviderCoordinationState,
): boolean {
  try {
    storage.setItem(
      BROWSER_PROVIDER_COORDINATION_STORAGE_KEY,
      JSON.stringify(state),
    );
    return true;
  } catch {
    // QuotaExceededError when origin localStorage is full, and any
    // other storage failure, must not reject ChatGPT request admission.
    return false;
  }
}

function defaultWait(
  delayMs: number,
  signal: AbortSignal,
): Promise<void> {
  if (delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error("provider admission aborted"),
      );
      return;
    }
    const handle = globalThis.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delayMs);
    const abort = (): void => {
      globalThis.clearTimeout(handle);
      signal.removeEventListener("abort", abort);
      reject(
        signal.reason instanceof Error
          ? signal.reason
          : new Error("provider admission aborted"),
      );
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

function timingSnapshot(
  policy: RequestTimingPolicy,
  level: number,
) {
  return Object.freeze({
    level,
    maximumLevel: policy.adaptiveSlowdownMaxLevel,
    extraSpacingMs:
      policy.minimumStartSpacingMs * level,
  });
}

function updatedLevel(
  policy: RequestTimingPolicy,
  initialLevel: number,
  outcome: ProviderAdmissionCoordinationOutcome,
): number {
  const slowdown =
    new AdaptiveRequestSlowdown(
      policy,
      initialLevel,
    );
  return slowdown.record(outcome).level;
}

export function createBrowserProviderAdmissionCoordinationPort(
  options: BrowserProviderAdmissionCoordinationOptions,
): ProviderAdmissionCoordinationPort {
  const manager = options.navigatorValue.locks;
  if (manager === undefined) {
    throw new Error(
      "Web Locks API is required for cross-tab provider coordination",
    );
  }
  const nowMs = options.nowMs ?? Date.now;
  const wait = options.wait ?? defaultWait;
  let memoryState: ProviderCoordinationState | null =
    null;
  let memoryOnly = false;

  function loadCoordinationState(
    policy: RequestTimingPolicy,
  ): ProviderCoordinationState {
    if (memoryOnly && memoryState !== null) {
      return memoryState;
    }
    return parseState(
      options.storage.getItem(
        BROWSER_PROVIDER_COORDINATION_STORAGE_KEY,
      ),
      policy,
    );
  }

  function saveCoordinationState(
    state: ProviderCoordinationState,
  ): void {
    memoryState = state;
    if (memoryOnly) {
      return;
    }
    if (
      !persistState(
        options.storage,
        state,
      )
    ) {
      memoryOnly = true;
    }
  }

  return Object.freeze({
    async acquire(
      input: Parameters<
        ProviderAdmissionCoordinationPort["acquire"]
      >[0],
    ): Promise<ProviderAdmissionCoordinationLease> {
      validateRequestTimingPolicy(input.timingPolicy);

      let resolveGrant!:
        (lease: ProviderAdmissionCoordinationLease) => void;
      let rejectGrant!: (error: unknown) => void;
      const grant =
        new Promise<ProviderAdmissionCoordinationLease>(
          (resolve, reject) => {
            resolveGrant = resolve;
            rejectGrant = reject;
          },
        );

      const lockRun = manager.request(
        BROWSER_PROVIDER_COORDINATION_LOCK,
        {
          mode: "exclusive",
          signal: input.signal,
        },
        async () => {
          const state = loadCoordinationState(
            input.timingPolicy,
          );
          let planningNow = nowMs();
          if (
            state.lastStartMs !== null &&
            state.lastStartMs > planningNow
          ) {
            throw new Error(
              "cross-tab provider coordination clock moved behind the last admission",
            );
          }
          const cooldownRemaining =
            (state.cooldownUntilMs ?? 0) - planningNow;
          if (cooldownRemaining > 0) {
            await wait(
              cooldownRemaining,
              input.signal,
            );
            planningNow = nowMs();
          }

          const timing = planRequestStart({
            kind: input.kind as RemoteRequestKind,
            policy: input.timingPolicy,
            nowMs: planningNow,
            lastStartMs: state.lastStartMs,
            adaptiveSlowdown: timingSnapshot(
              input.timingPolicy,
              state.adaptiveSlowdownLevel,
            ),
            random: input.random,
          });

          await wait(
            timing.delayBeforeStartMs,
            input.signal,
          );
          if (input.signal.aborted) {
            throw (
              input.signal.reason instanceof Error
                ? input.signal.reason
                : new Error("provider admission aborted")
            );
          }

          const admittedAtMs = nowMs();
          const admittedState =
            Object.freeze({
              schemaVersion: 1 as const,
              lastStartMs: admittedAtMs,
              adaptiveSlowdownLevel:
                state.adaptiveSlowdownLevel,
              cooldownUntilMs:
                state.cooldownUntilMs,
            });
          saveCoordinationState(
            admittedState,
          );

          let resolveRelease!:
            (
              outcome: ProviderAdmissionCoordinationOutcome,
            ) => void;
          const releaseOutcome =
            new Promise<ProviderAdmissionCoordinationOutcome>(
              (resolve) => {
                resolveRelease = resolve;
              },
            );
          let released = false;
          let releaseCompletionResolve!: () => void;
          let releaseCompletionReject!:
            (error: unknown) => void;
          const releaseCompletion =
            new Promise<void>((resolve, reject) => {
              releaseCompletionResolve = resolve;
              releaseCompletionReject = reject;
            });

          resolveGrant(
            Object.freeze({
              timing: Object.freeze({
                ...timing,
                scheduledStartAtMs: admittedAtMs,
              }),
              adaptiveSlowdownLevel:
                state.adaptiveSlowdownLevel,
              async release(
                outcome: ProviderAdmissionCoordinationOutcome,
              ): Promise<void> {
                if (!released) {
                  released = true;
                  resolveRelease(outcome);
                }
                return releaseCompletion;
              },
            }),
          );

          try {
            const outcome = await releaseOutcome;
            const nextState =
              Object.freeze({
                schemaVersion: 1 as const,
                lastStartMs: admittedAtMs,
                adaptiveSlowdownLevel:
                  updatedLevel(
                    input.timingPolicy,
                    state.adaptiveSlowdownLevel,
                    outcome,
                  ),
                cooldownUntilMs:
                  Math.max(
                    state.cooldownUntilMs ?? 0,
                    outcome.cooldownUntilMs ?? 0,
                  ) || null,
              });
            saveCoordinationState(
              nextState,
            );
            releaseCompletionResolve();
          } catch (error) {
            releaseCompletionReject(error);
            throw error;
          }
        },
      );

      void lockRun.catch((error) => {
        rejectGrant(error);
      });

      return grant;
    },
  });
}
