# ADR-0028: Live-acquisition boundary

Status: Superseded in part by owner directive on 2026-10-05

## Current authority

Drive directive `1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w` corrects the earlier interpretation of T026. The earlier decision treated a qualification-safety flag as a reason to omit the product's live client. That is no longer an active architectural rule.

The product must restore user-initiated signed-in backup from `chatgpt.com`. Official export import remains a fallback, not the sole happy path.

## Narrow safety boundary retained

- Never bypass authentication, CAPTCHA, rate limits, anti-abuse controls, or other protective measures.
- Do not perform silent background scraping. Provider reads require an explicit foreground user Run or explicit Resume action.
- Default automated CI and agent qualification use fixtures/mocks and do not live-hit a personal account.
- Owner-authorized qualification against the owner's signed-in personal session is allowed when explicitly requested.
- Archive replacement remains governed by deterministic anti-downgrade, transaction, verification, and no-data-corruption rules.
- Tokens, cookies, signed URLs, and conversation bodies must not be committed as fixtures or diagnostics.

## Implementation state

At the original policy-correction checkpoint the live adapter was not yet present. ADR-0037 now records the implemented scheduler-bound signed-in client and live-first production composition. `LIVE_ACQUISITION_ENABLED` is therefore true as an implementation-availability fact, while the active lifecycle remains `LIVE_BACKUP_RESTORATION_IN_PROGRESS` until owner exact-build signed-in qualification passes.

The central request scheduler's concurrency, pacing, timeout, Retry-After, cancellation, and cooldown protections remain applicable to the live client. The local-processing Worker remains network-free.

## Readiness rule

No release-ready claim is allowed until Full Export, Incremental Sync, and Current Thread work from an explicitly user-initiated signed-in `chatgpt.com` session without first supplying a privacy-export ZIP, while the existing archive-integrity and verification gates continue to pass.

## Historical note

The original 2026-10-04 ADR required `IMPLEMENTATION_BLOCKED`, synthetic-only permission, a main-bundle no-network primitive ban, and a blanket personal-account qualification ban. Those clauses are retained here only as historical context and are superseded by the owner directive above.
