# ADR-0037: Restore signed-in live backup as the primary acquisition path

Status: Accepted

## Context

The 2026-10-05 owner directive in Google Drive (ID `1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w`) superseded the earlier interpretation of T026 that treated a qualification safeguard as a permanent ban on the product's signed-in live client. That interpretation produced an export-import-only product while historical convergence could still imply readiness.

The prior PS v2.3.x product demonstrated a user-initiated signed-in-page acquisition model using the current ChatGPT page session, conversation/project read endpoints, File System Access, bounded retry behavior, and no authentication or protective-measure bypass. The greenfield rebuild already had stronger canonical identity, anti-downgrade comparison, transaction, verification, logging, scheduler, and recovery layers.

## Stable requirements

- REQ-API-008
- REQ-SEC-002
- REQ-TEST-005
- The frozen 197-requirement baseline is not renumbered or expanded by this ADR.
- The owner directive is the current product-scope authority for the corrected live-backup interpretation.

## Decision

Restore a scheduler-bound signed-in ChatGPT web client inside the greenfield architecture and make it the primary source for explicit-user-run Full Export, Incremental Sync, and Current Thread workflows. Current Thread resolves the open `/c/<conversation-id>` route. Recovery remains local. Prepared official-export/manual input remains a fallback rather than the primary happy path.

Every provider-facing read must pass through the existing central request scheduler with a branded, run-bound permission minted only from explicit foreground user action. The client may reuse the signed-in page session, refresh an expired session token, enumerate conversations and Projects, fetch validated conversation detail, and retrieve referenced files. It must not bypass authentication, CAPTCHA, rate limits, anti-abuse controls, or other protective measures.

Live candidates enter the existing source-neutral normalization, deterministic comparison, transaction, rendering, verification, and archive-index pipeline. The live adapter does not receive separate authority to overwrite accepted archive state.

Default CI and automated qualification remain mocked or fixture-based. Owner-authorized qualification against the owner's personal signed-in session is permitted only when explicitly requested. That exact-build owner qualification is a separate final readiness gate and is intentionally not satisfied by automated CI.

## Alternatives

1. Keep official-export/manual import as the only supported acquisition path. Rejected because it fails the owner directive and the product's primary backup use case.
2. Port the PS v2.3.x implementation wholesale. Rejected because it would discard the greenfield archive-integrity, verification, scheduler, and transaction architecture.
3. Let the live adapter write archive files directly. Rejected because it would create a second authority path and weaken anti-downgrade and crash-safety guarantees.
4. Live-hit a personal ChatGPT account in CI. Rejected because CI must remain deterministic, credential-free, and non-invasive.

## Consequences

- `LIVE_ACQUISITION_ENABLED` describes implementation availability and is true once the live client is in production composition. It does not mean READY.
- Full Export, Incremental Sync, and Current Thread are live-first. Explicit prepared import remains fallback.
- The local-processing Worker remains network-free.
- T054 must fingerprint the live client and live-source adapter so qualification cannot be reused after those modules change.
- T049/T055 may recognize automated mocked live-path evidence, but READY remains withheld until sanitized owner qualification evidence is bound to the exact Git revision and exact built userscript.
- Historical `IMPLEMENTATION_BLOCKED` and `PRIVATE_INTERNAL_RELEASE_READY` statements remain audit history only when clearly marked superseded.

## Validation

Automated validation must cover at least:

- branded foreground live permission and forged-permission rejection;
- signed-in session acquisition and bounded token refresh;
- conversation, archived/starred, Project, and Project-conversation pagination;
- conversation detail identity/integrity validation;
- file and sandbox retrieval primitives;
- 429/5xx retry and deferred-work behavior through existing scheduler/retry ownership;
- live-first production workflow composition with prepared-import fallback;
- rendered UI state and mocked live-provider traffic;
- T054 freshness and T049/T055 readiness withholding.

The personal signed-in exact-build acceptance gate remains pending owner execution by explicit instruction and is not claimed by this ADR.

## Supersedes / superseded by

This ADR operationalizes the owner directive and supersedes the implementation-absence portions of ADR-0028. ADR-0028's narrow no-bypass and archive-integrity safeguards remain in force.
