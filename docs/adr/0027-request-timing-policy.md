# ADR-0027: Central scheduler pacing, deterministic jitter, adaptive slowdown, and finite phase timeouts

Status: Accepted

## Context

T024 implements REQ-API-003 and REQ-API-005.

T023 already owns every qualified provider-facing admission and fixes provider concurrency at one. T027 now owns the operator settings values for ordinary request spacing, jitter maximum, and inventory/conversation/file timeouts.

Timing therefore must be enforced inside the T023 central scheduler. A wrapper outside the scheduler could be bypassed and would not prove that every admitted provider request obeyed the same pacing and finite-lifecycle rules.

T024 must not absorb T025/T026 Retry-After, cooldown, or retry-budget behavior.

## Decision

### Start-to-start pacing

The first admitted provider request starts immediately because there is no prior provider start to space from.

Every later provider start is scheduled from the prior actual provider start:

`required gap = minimum spacing + jitter + adaptive slowdown`

Plan defaults are:

- minimum start spacing: 2000 ms;
- jitter: uniformly selected integer 0 through 1000 ms inclusive.

Production uses the system clock/timers and a normal RNG. Qualification injects a deterministic clock/timer port and RNG.

### Jitter

The injected RNG must return a finite value in `[0, 1)`.

The selected integer jitter is:

`floor(random * (jitterMaxMs + 1))`

This makes both configured endpoints observable and deterministic in tests.

### Request phases

Each remote request kind maps to one finite phase:

- inventory and generic provider read -> inventory;
- conversation detail/page -> conversation;
- attachment/Project Source file -> file.

Plan default timeouts are:

- inventory: 90,000 ms;
- conversation: 180,000 ms;
- file: 300,000 ms.

The effective values are compiled from T027 RuntimeSettings. T024 does not maintain a second settings source.

### Timeout and physical provider occupancy

Timeout is terminal to the request caller immediately.

When the phase timeout fires:

1. the scheduler records explicit timeout evidence;
2. the request AbortSignal is triggered with `REMOTE_REQUEST_TIMEOUT`;
3. caller-facing request state becomes CANCELLED/timedOut and its Promise rejects;
4. adaptive slowdown records timeout pressure.

However, the physical provider slot remains occupied until the underlying executor actually settles.

This preserves T023's single-provider invariant when an adapter ignores AbortSignal. The next queued request cannot start merely because the caller has received a timeout.

### Manual cancellation

Manual cancellation of a running request keeps the earlier T023 semantics:

- signal abort is requested;
- the provider slot stays occupied until executor settlement;
- the caller settles as cancelled when the executor settles.

Manual cancellation does not increase adaptive slowdown.

### Adaptive slowdown

T024 implements bounded pressure-sensitive slowdown without implementing HTTP Retry-After/cooldown semantics.

A pressure signal is:

- failed request;
- timed-out request;
- successful request consuming at least 80 percent of its phase timeout.

Each pressure signal increments one slowdown level, capped at four.

Each level adds one current configured minimum-spacing unit.

A successful request below the slow threshold decrements one level.

Manual cancellation does not change the level.

This is scheduler pacing only. HTTP status interpretation, Retry-After, global cooldown, retry budgets, and deferred retry work remain in the T025/T026 boundary.

### Observability

Scheduler request snapshots/events include:

- phase;
- timeout;
- pacing delay;
- selected jitter;
- adaptive slowdown contribution;
- timeout-requested evidence;
- caller terminal state;
- physical running count.

Scheduler-level snapshot includes current pacing request, pacing delay, adaptive slowdown level/extra spacing, and the active timing policy.

## Consequences

- ordinary request start gaps are bounded and reproducible;
- all provider work shares one pacing authority;
- first request avoids unnecessary startup delay;
- timeout gives finite caller lifecycle even if the executor stalls;
- a stalled/timeout-ignoring provider adapter cannot create hidden concurrency;
- phase-specific finite timeouts are settings-driven;
- slowdown responds conservatively to pressure without pre-implementing later 429/cooldown policy;
- old T023 tests can explicitly select a zero-delay synthetic policy to remain focused on admission semantics.

## Validation

Qualification proves:

- exact injected RNG samples produce exact jitter values, including both endpoints;
- the first request is immediate;
- later observed provider starts match configured minimum plus selected jitter;
- failed/timeout pressure increases bounded adaptive slowdown and fast success decays it;
- T027 settings compile to the T024 timing policy;
- every current request kind maps to a finite phase;
- inventory/conversation/file requests receive 90/180/300 second defaults;
- timeout rejects the caller and aborts the signal;
- if a timed-out executor ignores AbortSignal, physical running remains one and the next request does not start until settlement;
- T023 single-provider maximum observed concurrency remains one;
- live automated/programmatic provider acquisition remains disabled.

## Boundaries

T024 does not implement:

- Retry-After parsing;
- global cooldown;
- retry budgets;
- deferred retry rounds;
- live-provider acquisition permission;
- a second settings store.

Those remain in their owning later tasks.
