/**
 * U5-A: structured screen-reader announcement policy.
 *
 * The visible workflow status slot is a ticker and is never a live region.
 * This policy decides what the single visually hidden polite announcer says.
 * It is a pure state machine over an injected clock so it can be tested with a
 * fake clock; the manager wires it to the slot and the announcer element.
 */

export type StatusWrite =
  | {
      readonly kind: "event";
      readonly text: string;
    }
  | {
      readonly kind: "progress";
      readonly text: string;
      readonly phase: string;
      readonly count: number;
      readonly rateLimited: boolean;
    };

export interface StatusAnnouncementPolicy {
  /** Called for every write to the visible workflow status slot. */
  write(input: StatusWrite): void;
  /** Major run phase (A2 feed). Immediate, never counted as an event write. */
  announceMajor(text: string): void;
  /** Busy/idle transition: next progress or event announces immediately. */
  reset(): void;
  dispose(): void;
}

export const EVENT_DEDUPE_MS = 2000;
export const EVENT_BURST_WINDOW_MS = 5000;
/** Event writes inside the window announced immediately before throttling. */
export const EVENT_BURST_IMMEDIATE_LIMIT = 2;
export const EVENT_QUIET_MS = 5000;
export const EVENT_MAX_PENDING_MS = 15_000;
export const PROGRESS_COUNT_INTERVAL_MS = 15_000;

export function createStatusAnnouncementPolicy(options: {
  readonly now: () => number;
  readonly setTimer: (fn: () => void, ms: number) => unknown;
  readonly clearTimer: (handle: unknown) => void;
  readonly announce: (text: string) => void;
}): StatusAnnouncementPolicy {
  let disposed = false;

  // Event state.
  let lastEventText: string | null = null;
  let lastEventAnnouncedAt = 0;
  let eventWrites: number[] = [];
  let pendingText: string | null = null;
  let pendingSince = 0;
  let pendingTimer: unknown = null;

  // Progress state.
  let progressSeen = false;
  let lastPhase = "";
  let lastRateLimited = false;
  let lastAnnouncedCount = 0;
  let lastCountAnnouncedAt = 0;

  const say = (text: string): void => {
    if (!disposed) {
      options.announce(text);
    }
  };

  const clearPending = (): void => {
    if (pendingTimer !== null) {
      options.clearTimer(pendingTimer);
      pendingTimer = null;
    }
    pendingText = null;
  };

  const announceEvent = (text: string, at: number): void => {
    lastEventText = text;
    lastEventAnnouncedAt = at;
    say(text);
  };

  const schedulePending = (at: number): void => {
    if (pendingTimer !== null) {
      options.clearTimer(pendingTimer);
    }
    // Announce the latest text after a quiet period, but never starve under
    // continuous untagged writes.
    const wait = Math.max(
      0,
      Math.min(
        EVENT_QUIET_MS,
        pendingSince + EVENT_MAX_PENDING_MS - at,
      ),
    );
    pendingTimer = options.setTimer(() => {
      pendingTimer = null;
      const text = pendingText;
      pendingText = null;
      if (text !== null) {
        announceEvent(text, options.now());
      }
    }, wait);
  };

  const writeEvent = (text: string): void => {
    const at = options.now();
    if (
      lastEventText === text &&
      at - lastEventAnnouncedAt < EVENT_DEDUPE_MS
    ) {
      return;
    }
    eventWrites = eventWrites.filter(
      (time) => at - time < EVENT_BURST_WINDOW_MS,
    );
    eventWrites.push(at);
    const throttled =
      eventWrites.length > EVENT_BURST_IMMEDIATE_LIMIT;
    if (!throttled) {
      clearPending();
      announceEvent(text, at);
      return;
    }
    if (pendingText === null) {
      pendingSince = at;
    }
    pendingText = text;
    schedulePending(at);
  };

  const writeProgress = (
    input: Extract<StatusWrite, { kind: "progress" }>,
  ): void => {
    const at = options.now();
    if (!progressSeen || input.phase !== lastPhase) {
      progressSeen = true;
      lastPhase = input.phase;
      lastRateLimited = input.rateLimited;
      lastAnnouncedCount = input.count;
      lastCountAnnouncedAt = at;
      say(
        input.phase +
          ", " +
          String(input.count) +
          " found",
      );
      return;
    }
    if (input.rateLimited !== lastRateLimited) {
      lastRateLimited = input.rateLimited;
      say(
        input.rateLimited
          ? "ChatGPT is rate-limiting requests. Retrying."
          : "Rate limiting cleared. " + input.phase + " continues.",
      );
      return;
    }
    if (
      input.count !== lastAnnouncedCount &&
      at - lastCountAnnouncedAt >= PROGRESS_COUNT_INTERVAL_MS
    ) {
      lastAnnouncedCount = input.count;
      lastCountAnnouncedAt = at;
      say(
        input.phase +
          ", " +
          String(input.count) +
          " found",
      );
    }
    // Elapsed seconds and retry countdowns never announce.
  };

  return {
    write(input) {
      if (disposed) {
        return;
      }
      if (input.kind === "progress") {
        writeProgress(input);
      } else {
        writeEvent(input.text);
      }
    },
    announceMajor(text) {
      say(text);
    },
    reset() {
      clearPending();
      lastEventText = null;
      lastEventAnnouncedAt = 0;
      eventWrites = [];
      progressSeen = false;
      lastPhase = "";
      lastRateLimited = false;
      lastAnnouncedCount = 0;
      lastCountAnnouncedAt = 0;
    },
    dispose() {
      disposed = true;
      clearPending();
    },
  };
}
