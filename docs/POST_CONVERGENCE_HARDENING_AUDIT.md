# Post-Convergence Hardening Audit

Date: 2026-10-05

## Scope

This audit was executed after T055 convergence against the complete local-first product. It did not add product features, change the 197 stable requirements, reopen the 57-task graph, authorize public release, or enable live automated/programmatic ChatGPT acquisition.

The campaign combined:

- strict TypeScript and the complete unit/contract suite;
- Suite A deterministic property/fuzz/mutation/crash/scale qualification;
- semantic visual verification;
- rendered Chromium UI qualification;
- real Chromium + Violentmonkey Suite B;
- LibreOffice Writer DOCX cross-reader qualification;
- T054 support + release evidence freshness;
- T049 exact-source release evidence verification;
- scaffold/no-network verification;
- T055 convergence and independent convergence-report verification;
- targeted adversarial fault injection around archive writer coordination, settings durability, UI asynchronous errors, selection interaction state, scheduler disposal, local-worker disposal, and qualification-evidence drift.

## Confirmed defects fixed

### H-001: same-owner lease overlap across runs

An unexpired ACTIVE archive mutation lease could be overwritten when a contender reused the same ownerId but had a different runOrCommitId.

Repair:
- every unexpired ACTIVE lease blocks acquisition;
- ownership proof includes owner kind, owner ID, run/commit ID, nonce, and lease ID.

### H-002: lease heartbeat/release ordering hardening

Lease renewal and final release were not explicitly serialized around an in-flight heartbeat.

Repair:
- serialized renewal tail;
- tracked in-flight heartbeat;
- heartbeat quiescence before final release;
- stronger release ownership proof.

### H-003: import-assessment errors escaped the UI

Missing/invalid import input could reject from asynchronous event handlers while the UI continued to display an unassessed generic state.

Repair:
- contained asynchronous assessment runner;
- accessible in-panel error state;
- stale-request suppression;
- no global browser-error hook.

### H-004: settings migration durability was non-atomic

A migration requiring durable rewrite assigned migrated values to memory before the persistence write completed. A write failure could therefore leave runtime settings ahead of durable settings.

Repair:
- required migration rewrite completes before migrated values/status are committed in memory.

### H-005: T054 did not fingerprint gate-policy semantics

Changing support/release gate semantics without changing policyId did not change the qualification fingerprint.

Repair:
- policyDigest now covers policy schema, ID, support gates, release gates, critical dependency set, and critical asset set.

### H-006: T054 critical-asset coverage was incomplete

Archive-critical runtime authority modules were missing from the evidence-freshness fingerprint.

Repair:
- expanded coverage includes transaction/promotion, mutation coordination, filesystem replacement, scheduler/retry, settings persistence/runtime, forensic logging, privacy redaction, operational/selection UI, and local-worker pool modules.

### H-007: search rerender broke sequential keyboard input

Selection search replaced the active input on each rerender, causing sequential typing to stop after the first character.

Repair:
- focus and caret are restored to the replacement search control after validated rerender.

### H-008: invalid date ranges corrupted the interaction path

An inverted From/To date candidate could throw from the interaction path after invalid state was assigned.

Repair:
- candidate selection state is validated before commit;
- invalid candidate preserves the prior valid state;
- an accessible warning is displayed instead of throwing from the event handler.

## Additional regression coverage added

- live lease exclusion for same owner across different runs;
- in-flight heartbeat vs release ordering;
- settings migration/write/remove failure atomicity;
- T054 policy-semantic drift and critical-asset coverage;
- import errors with no pageerror/unhandledrejection;
- keyboard search continuity;
- invalid date-range containment;
- request-scheduler disposal with running + queued work and late executor completion;
- local-processing-pool disposal with running + queued work and late worker output.

The scheduler and local-worker lifecycle probes passed without requiring production changes.

## Preserved failure evidence

- CI 37242910038: reproduced H-001; heartbeat probe also exposed a test timing defect.
- CI 37243205458: reproduced H-003.
- CI 37243593411: reproduced H-004, H-005 and H-006.
- CI 37243774893: test-maintenance failure caused by adding policyDigest to older synthetic fixtures; not a product defect.
- CI 37243885450: reproduced H-007 and H-008.

No failed evidence was erased.

## Corrected qualification

Hardening PR #121 exact green head:
`031f01ccc0b7c3b4805e484a17bcc94f3241dae3`

PR CI:
`37244094459` SUCCESS

Evidence:
- 67 unit/contract files, 404 tests PASS;
- Suite A 13/13 PASS;
- semantic visual 3/3 PASS;
- Chromium rendered qualification 17/17 PASS;
- deterministic build PASS;
- real Chromium + Violentmonkey Suite B PASS;
- LibreOffice Writer cross-reader PASS;
- T054 support evidence FRESH;
- T054 release evidence FRESH;
- T049 release-evidence verifier PASS;
- scaffold/no-network PASS;
- T055 convergence PASS;
- independent T055 report tests 4/4 PASS.

Production hardening merge:
`e62514ea30999413e4c5c91d3720ad381f6df9e1`

Exact production-main push CI `37244257283` passed the complete gate for merge `e62514ea30999413e4c5c91d3720ad381f6df9e1`. The hardening checkpoint may therefore retain the `PRIVATE_INTERNAL_RELEASE_READY` disposition.

## Security/repository-health note

The connector available during this audit did not expose GitHub Dependabot, code-scanning, or secret-scanning alert endpoints, so this audit does not claim those alert surfaces were independently inspected. The ordinary open-issue query showed only the active hardening PR during execution.

## Final product boundary

After successful exact-main requalification:

- task state remains 57/57 accepted-complete;
- stable requirements remain 197/197, 0 duplicates;
- public release remains not authorized;
- live automated/programmatic ChatGPT acquisition remains IMPLEMENTATION_BLOCKED;
- browser/userscript-manager support remains Chromium + Violentmonkey 2.49.0 only;
- LibreOffice Writer compatibility remains qualified;
- Google Docs cross-reader compatibility remains NOT EXECUTED / NOT CLAIMED.

This audit reduces known defect risk but does not assert that software can be proven to contain zero undiscovered bugs.
