# Release-program amendment text

Date: 2026-10-18 IST

This maintainer document records the text prepared from the owner decisions in
the release program. The owner applies the corresponding changes to the
canonical Drive registry later; this file does not silently edit that external
registry.

## API-008 amendment — signed-in user-initiated reads

Proposed replacement:

> The product may perform user-initiated, foreground, scheduler-throttled
> reads of the signed-in user's own ChatGPT data through the supported
> chatgpt.com page session. The product must not bypass authentication,
> CAPTCHA, rate limits, anti-abuse controls, or other protective measures.
> Automated scheduled acquisition and unattended remote resume remain outside
> the baseline product. The user-facing documentation must disclose that the
> product reads the user's own signed-in page data and stores the resulting
> archive locally.

## ARCH-003 amendment — specification authority

Proposed clarification:

> The durable archive specification remains authoritative for the implemented
> product contract. The implementation may use the supported signed-in
> foreground page path described by API-008, but it must not silently change
> the contract or treat implementation behavior as a specification amendment.
> Any future contract change requires an explicit recorded decision.

## TEST-005 amendment — account boundaries

Proposed replacement:

> Automated qualification lanes use synthetic or local surfaces and do not use
> a personal ChatGPT account. Agent-run live qualification uses only the
> designated throwaway account. The owner's personal account is used only by
> the owner for the final AUD-016 qualification and sign-off checks.

## Registry header update — OD-18

Proposed replacement for the stale implementation header:

> Implementation status: implemented on the current candidate branch; release
> acceptance remains gated by the exact-build automated, cross-reader, live,
> and owner-only qualification evidence in the release program.

Owner application to the canonical registry and its revision recording remain
outside the local copy.
