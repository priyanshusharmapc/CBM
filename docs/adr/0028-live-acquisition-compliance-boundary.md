# ADR-0028: Live-acquisition compliance and qualification boundary

Status: Accepted

## Context

T026 implements REQ-API-008, REQ-SEC-002, and REQ-TEST-005.

T023, T024, and T025 define a scheduler, pacing/timeouts, and bounded retry/cooldown semantics that can be qualified entirely with synthetic requests. Their existence must not be mistaken for authorization to perform live automated/programmatic acquisition against any provider surface.

The product requirements explicitly keep live automated/programmatic acquisition implementation-blocked unless the applicable agreement and chosen service surface explicitly permit the exact mechanism. They also forbid authentication, CAPTCHA, rate-limit, anti-abuse, or protective-measure bypass and exclude personal ChatGPT accounts from development qualification.

## Decision

### Current release

The current release status is `IMPLEMENTATION_BLOCKED`.

- `LIVE_ACQUISITION_ENABLED` remains `false`.
- The current compliance basis is `null`.
- No live-provider permission-minting API exists.
- T023 `RemoteRequestPermission` remains synthetic-fixture-only.
- Main and local-worker bundles remain subject to the scaffold no-network primitive gate.

A scheduler, retry policy, or settings value cannot override this release gate.

### Future eligibility is evidence, not permission

T026 models the minimum evidence a future implementation decision would require:

- exact agreement or authorization reference;
- independent evidence reference;
- exact service surface;
- exact proposed automated acquisition mechanism;
- explicit statement that the mechanism is permitted;
- reviewer identity;
- review timestamp;
- non-personal qualification environment;
- explicit false declarations for every prohibited bypass class.

Even a valid future basis only produces `ELIGIBLE_FOR_FUTURE_IMPLEMENTATION`. It does not mint provider permission and does not mutate the current release status.

Any future live adapter therefore requires a separate implementation/review cycle after the basis exists.

### Service-surface binding

A basis is valid only for the exact service surface it names. Evidence for one surface cannot be reused silently for another surface.

T026 does not assert that ChatGPT Web, the OpenAI API, or any other named surface currently permits this product's live automated acquisition mechanism.

### Protective-measure bypass

The following are forbidden:

- authentication bypass;
- CAPTCHA bypass;
- rate-limit bypass;
- anti-abuse bypass;
- any other protective-measure bypass.

A declaration that enables any of these fails closed.

T025 retry and cooldown behavior is ordinary bounded client policy. It does not authorize bypass and cannot override provider-side controls.

### Personal accounts

Personal ChatGPT accounts are excluded from development qualification.

Qualification may use:

- synthetic fixtures;
- explicitly non-personal test environments that are otherwise permitted.

This exclusion prevents development evidence from being manufactured through a personal account merely because the product can technically schedule remote-shaped work.

### Offline and user-supplied workflows

The following do not depend on live acquisition and remain available while the live gate is blocked:

- T016 official user-supplied export ingestion;
- manual/recovery input;
- synthetic request-scheduler qualification;
- local deterministic Worker processing;
- archive/index/read/write operations over user-supplied local data.

## Ownership reconciliation

T025 is the sole owner of Retry-After interpretation, HTTP 429 global cooldown, bounded retry budgets, and deferred retryable-5xx rounds.

T026 owns only the compliance/qualification boundary.

This ADR repairs stale pre-T025 documentation that previously named T026 as a retry/cooldown co-owner.

## Consequences

- technical scheduler readiness cannot be confused with live-provider authorization;
- no setting or runtime caller can mint live permission in the current release;
- release qualification remains possible without a live account;
- no personal ChatGPT account is needed or allowed for qualification;
- protective-measure bypass cannot become an accepted workaround;
- future permission evidence must be surface-specific, explicit, and auditable;
- T026 does not need provider network access and does not change canonical archive authority.

## Validation

Qualification proves:

- all listed current service surfaces are blocked under the current release gate;
- a missing basis blocks even a hypothetical enabled implementation;
- a basis for the wrong surface blocks;
- a structurally valid hypothetical future basis can only become eligible for a separate future implementation decision and still cannot mint permission;
- personal-account qualification fails;
- every prohibited bypass declaration fails;
- forged live scheduler permission fails while synthetic permission remains valid;
- generated machine/human Archive System contracts expose the same blocked state;
- the scaffold build verifies the explicit fail-closed compliance literals and still rejects network primitives.

Live automated/programmatic acquisition remains implementation-blocked.
