# ADR-0025: Central remote request admission and conservative concurrency

Status: Accepted

## Context

T023 implements REQ-API-001 and REQ-API-002.

The Plan requires one central Request Scheduler for every permitted provider-facing remote request and a conservative provider concurrency of exactly one active request at a time. T057 already provides a separate bounded local-processing lane, and T022 provides explicit manual Resume authorization for resumable runs.

The scheduler must not accidentally weaken either boundary. Timing/jitter and 429/global-cooldown behavior are implemented in the current remediation stack and remain subject to their own contracts and exact-build qualification.

Signed-in live ChatGPT acquisition is restored by ADR-0037. It remains separately compliance-gated and exact-build qualification-gated; this ADR does not authorize bypassing authentication or protective measures.

## Decision

### Central admission

Every permitted provider-facing request is submitted to one `CentralRequestScheduler`.

The T023 request kinds are:

- inventory;
- conversation detail;
- conversation page;
- attachment file;
- Project Source file;
- other provider read.

A remote executor receives a runtime-branded `RemoteRequestExecutionContext` only after central admission. The context contains request identity, request kind, admission identity/sequence, the single provider slot, lane identity, admission timestamp, and AbortSignal.

Adapters that perform provider-facing work are required to validate this context before execution. A forged plain object cannot satisfy the admission assertion.

### Conservative concurrency

Provider-facing concurrency is fixed at exactly one.

The scheduler never admits a second provider request while the active executor still owns the provider slot.

Cancellation is intentionally conservative. When a running request is cancelled:

1. its AbortSignal is aborted;
2. a CANCEL_REQUESTED event is recorded;
3. the request remains the active provider-slot owner until the underlying executor actually settles;
4. only then does it become CANCELLED and allow the next admission.

This protects the concurrency invariant even when a provider adapter ignores AbortSignal or settles late.

Queued cancellation never executes the request.

### Permission boundary

The current implementation exposes only branded synthetic fixture permission because the live-acquisition compliance gate remains disabled.

A forged permission object fails before admission. T023 does not create a live-provider permission or enable a network adapter.

### Manual Resume

If a request belongs to a resumed T021 run, its admission may carry a T022 manual Resume context.

The scheduler validates the genuine branded T022 authorization against the exact run ID before admission. Scheduler access cannot manufacture or substitute for explicit foreground-user Resume authorization.

### Separate local-processing lane

T057 local deterministic processing remains a physically/logically separate lane.

Local worker activity:

- does not consume the single provider slot;
- may continue while remote work is queued/waiting;
- cannot perform provider requests;
- cannot establish accepted archive authority.

T023 instrumentation and qualification explicitly exercise both lanes concurrently.

### Instrumentation

Scheduler state and events expose:

- queued/running/succeeded/failed/cancelled counts;
- maximum observed running provider requests;
- total admission count;
- ordered ENQUEUED, ADMITTED, CANCEL_REQUESTED, SUCCEEDED, FAILED, and CANCELLED events;
- per-task admission identity/sequence and error state.

This evidence is used to prove that tested provider-facing execution occurred under central admission and never exceeded the concurrency bound.

### Deferred timing policy

T023 owns admission and the concurrency slot only.

T024 remains owner of:

- minimum provider-request start spacing;
- jitter;
- phase-aware timeout/cancellation policy.

T026 remains owner of:

- 429 handling;
- Retry-After/global cooldown;
- retry/backoff timing.

T023 does not silently implement those later policies.

## Consequences

- no qualified provider-facing request can start through the T023 API without central admission;
- the maximum provider-facing running count is one;
- late-settling cancelled calls cannot overlap a later admission;
- local deterministic processing can continue while remote acquisition waits;
- T022 user intent remains independently enforced;
- the live-acquisition compliance boundary remains unchanged.

## Validation

T023 qualification proves:

- three queued synthetic remote requests execute in admission order with maximum running count one;
- admission events and IDs cover every executed remote request;
- forged permissions and forged admission contexts fail closed;
- unsupported request kinds fail closed;
- genuine T022 manual Resume authorization is accepted and forged/run-mismatched authorization fails before execution;
- cancelling an AbortSignal-ignoring running executor does not release the remote slot until that executor settles;
- a T057 local SHA-256 task completes while one remote request is running and another waits;
- Archive System machine/human contracts publish the same scheduler ownership and task boundaries.

Live automated/programmatic ChatGPT acquisition remains disabled.
