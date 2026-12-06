/**
 * Round 7: shared inventory watchdog for Scan and for the source-resolution
 * phase of a run (Full Export / Incremental Sync). It never lets the UI wait
 * silently: a 1 s tick reports HTTP 429 / Retry-After cooldowns and keeps an
 * elapsed timer moving, and a stall watchdog fails the phase with a clear,
 * retryable error when no inventory progress arrives within the limit.
 */
export interface InventoryTransportLanePort {
  transportLane(): {
    readonly lastHttpStatus: number | null;
    readonly retryCountdownMs: number | null;
  };
}

export interface InventoryWatchStatus {
  readonly text: string;
  readonly rateLimited: boolean;
  readonly elapsedMs: number;
  readonly phase: string;
  readonly discovered: number;
}

export interface InventoryWatch {
  progress(phase: string, discovered: number): void;
  /** A successful provider response counts as progress (429s do not). */
  responseProgress(): void;
  stallError(): Error | null;
  stop(): void;
  /** Runs one tick now (exported for deterministic tests). */
  tick(): void;
}

export function formatInventoryStatus(input: {
  readonly phase: string;
  readonly discovered: number;
  readonly lastHttpStatus: number | null;
  readonly retryCountdownMs: number | null;
  readonly elapsedMs: number;
  readonly stopHint: string;
  /** New acquisition scheduling is paused: no retry will be admitted until Resume. */
  readonly paused?: boolean;
}): { readonly text: string; readonly rateLimited: boolean } {
  const rateLimited =
    input.lastHttpStatus === 429 || input.retryCountdownMs !== null;
  const base =
    input.phase + " · discovered " + String(input.discovered) +
    " · " + String(Math.floor(input.elapsedMs / 1000)) + " s elapsed";
  const pausedNote =
    "Paused. No new requests are sent until you resume.";
  if (!rateLimited) {
    return {
      text: input.paused === true ? base + " · " + pausedNote : base,
      rateLimited,
    };
  }
  if (input.paused === true) {
    // The countdown would be misleading: the scheduler admits nothing until Resume.
    return {
      rateLimited,
      text:
        base +
        " · ChatGPT is rate-limiting requests (HTTP " +
        String(input.lastHttpStatus ?? 429) +
        "). " +
        pausedNote +
        " " +
        input.stopHint,
    };
  }
  return {
    rateLimited,
    text:
      base +
      " · ChatGPT is rate-limiting requests (HTTP " +
      String(input.lastHttpStatus ?? 429) +
      ")" +
      (input.retryCountdownMs === null
        ? "; retrying"
        : "; retrying in " + String(Math.ceil(input.retryCountdownMs / 1000)) + " s") +
      ". " + input.stopHint,
  };
}

export function createInventoryWatch(options: {
  readonly lane: InventoryTransportLanePort;
  readonly stallLimitMs: number;
  readonly initialPhase: string;
  readonly stopHint: string;
  readonly stallAdvice: string;
  readonly onStatus: (status: InventoryWatchStatus) => void;
  readonly onStall: (error: Error) => void;
  /** Presentation only: reads the current Pause state; never affects the watchdog. */
  readonly isPaused?: () => boolean;
  readonly now?: () => number;
  readonly setInterval?: (fn: () => void, ms: number) => unknown;
  readonly clearInterval?: (handle: unknown) => void;
}): InventoryWatch {
  const now = options.now ?? Date.now;
  const startedAt = now();
  let phase = options.initialPhase;
  let discovered = 0;
  let lastProgressAt = startedAt;
  let stall: Error | null = null;
  let stopped = false;
  const tick = (): void => {
    if (stopped || stall !== null) return;
    const lane = options.lane.transportLane();
    const elapsedMs = now() - startedAt;
    const status = formatInventoryStatus({
      phase, discovered, elapsedMs, stopHint: options.stopHint,
      lastHttpStatus: lane.lastHttpStatus, retryCountdownMs: lane.retryCountdownMs,
      paused: options.isPaused?.() ?? false,
    });
    options.onStatus({ ...status, elapsedMs, phase, discovered });
    if (now() - lastProgressAt > options.stallLimitMs) {
      stall = new Error(
        phase + " made no progress for " +
          String(Math.round(options.stallLimitMs / 1000)) + " s" +
          (lane.lastHttpStatus === 429
            ? " because ChatGPT kept answering HTTP 429 (rate limited)"
            : lane.lastHttpStatus === null
              ? ""
              : " (last HTTP status " + String(lane.lastHttpStatus) + ")") +
          ". " + options.stallAdvice,
      );
      options.onStall(stall);
    }
  };
  const setI = options.setInterval ?? ((fn: () => void, ms: number) => globalThis.setInterval(fn, ms));
  const clearI = options.clearInterval ?? ((h: unknown) => globalThis.clearInterval(h as ReturnType<typeof setInterval>));
  const handle = setI(tick, 1000);
  return {
    progress(nextPhase, nextDiscovered) {
      phase = nextPhase;
      discovered = nextDiscovered;
      lastProgressAt = now();
    },
    responseProgress() {
      lastProgressAt = now();
    },
    stallError: () => stall,
    stop() {
      if (stopped) return;
      stopped = true;
      clearI(handle);
    },
    tick,
  };
}

/**
 * Round 7: one bounded automatic retry of an inventory listing after a
 * transient transport failure (offline / "Failed to fetch"), waiting for
 * connectivity first. Non-transport failures propagate unchanged.
 */
export async function retryInventoryOnTransportFailure<T>(
  operation: () => Promise<T>,
  options: {
    readonly isTransportFailure: (error: unknown) => boolean;
    readonly waitForOnline: () => Promise<boolean>;
    readonly delay: () => Promise<void>;
    readonly onRetry: (attempt: number, error: unknown) => void;
    readonly attempts?: number;
    readonly aborted?: () => boolean;
  },
): Promise<T> {
  const attempts = options.attempts ?? 2;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= attempts || !options.isTransportFailure(error) || options.aborted?.() === true) {
        throw error;
      }
      options.onRetry(attempt, error);
      await options.waitForOnline();
      await options.delay();
    }
  }
}
