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


## Extended hardening closure

The first campaign in PR #121 was followed by four additional failure-first implementation passes.

### H-009: local worker replacement failure escaped recovery

Failure-first CI `37248922336` proved that cancellation and worker-crash callbacks could throw when replacement Worker construction failed. Queued work could then be stranded or surface unhandled rejections.

Repair in PR #123:
- replacement construction failure is contained;
- a pool that cannot restore configured capacity fails closed;
- every queued/running promise is settled deterministically;
- existing workers are detached/terminated;
- partial constructor initialization cleans up already-created workers.

PR #123 corrected CI `37249048797` passed and production merge `9f8b69824c9ed4ac45b9c07ca0958094b3901ed1` passed exact-main CI `37249229518`.

### H-010: failed SQLite reinitialization destroyed the last healthy database

Failure-first CI `37249239451` proved that a failed replacement initialize closed the previously healthy Archive Index before the replacement was proven usable.

Repair in PR #124:
- replacement database is opened, initialized, and validated before authority switches;
- a failed replacement is closed without disturbing the prior database;
- transient SQLite runtime initialization failure can be retried instead of caching a rejected runtime promise forever.

### H-011: SQLite worker client could hang pending requests after worker failure

The same failure-first CI `37249239451` proved that the client did not subscribe to `error` or `messageerror`; pending requests could therefore remain unresolved after a worker crash or deserialization failure.

Repair in PR #124:
- subscribe to message/error/messageerror;
- terminal worker failure rejects every pending request;
- response type must match the request type;
- synchronous postMessage failure settles the request;
- post-dispose calls reject without posting;
- dispose detaches every registered listener.

PR #124 corrected CI `37249473085` passed and production merge `7177205371f8f7f968fe2c81ea9965f0e03eae55` passed exact-main CI `37249683801`.

### H-012: stateful SQLite worker requests could reorder across awaits

Failure-first CI `37249781357` demonstrated that an `initialize` awaiting SQLite runtime setup could be overtaken by a later `close`, allowing initialize to reopen the database after close had already reported success.

Repair in PR #125:
- all stateful worker-session requests are serialized through one operation tail;
- arrival order is preserved across asynchronous runtime/database work and prior failures.

PR #125 corrected CI `37250063975` passed and production merge `958f39e089849145d4af34c69f5e02df34926b84` passed exact-main CI `37250336677`.

### H-013: legal reserved JSON keys could be lost across canonical evidence transforms

Failure-first CI runs proved multiple paths treated `__proto__` as object machinery rather than literal JSON data:

- `37250731716`: normalized provider JSON, archive project metadata, and official-export unknown extras;
- `37251330076`: T031 source extras while adding baseline evidence;
- `37251647504`: T030 deterministic durable-report canonicalization.

Repair in PR #126:
- dynamic canonical JSON fields are created as own enumerable data properties;
- forensic/privacy dictionaries use null-prototype objects where appropriate;
- reserved keys remain inert evidence instead of changing prototypes or disappearing;
- nested/round-trip cases have permanent regression tests.

### H-014: qualification freshness did not cover the complete maintenance surface

The original T054 policy intentionally covered selected archive-critical modules. Post-convergence maintenance showed that this was too narrow for a production-hardening workflow.

Repair in PR #126:
- every runtime `src/**/*.ts` module is fingerprinted;
- every qualification script and qualification artifact is fingerprinted;
- CI workflow, package/lock manifests, and build/test configuration are fingerprinted;
- unit tests enumerate these sets and fail if a future runtime/control file is omitted.

PR #126 exact green head `50a34f7917422f97b4d1998ff269df935ed9e358` passed CI `37251925599`. Production merge `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74` then passed exact-main CI `37252169155`.

## Final exact-main qualification

Exact production source:
`f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`

Exact-main CI:
`37252169155` SUCCESS

Final evidence:
- strict TypeScript PASS;
- 68 unit/contract files / 423 tests PASS;
- Suite A 13/13 PASS;
- semantic visual QA 3/3 PASS;
- rendered Chromium qualification 17/17 PASS;
- deterministic build PASS;
- real Chromium + Violentmonkey Suite B PASS;
- LibreOffice Writer Standard/Full Fidelity cross-reader PASS;
- T054 support FRESH;
- T054 release FRESH;
- T049 exact-source evidence prepared for `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74` and verified PASS;
- scaffold/no-network PASS;
- T055 convergence PASS for the exact production SHA with 197/197 requirements and no recorded P0/P1 blocker;
- independent T055 report tests 4/4 PASS;
- final GitHub open-issue query returned zero open issues.

The failed runs above remain preserved as defect evidence. No gate was weakened to obtain the green result.

## Final risk statement

This campaign does not claim that software can be proven to contain zero undiscovered bugs. It establishes that the known reproduced correctness defects found during this extensive post-convergence campaign were repaired, their regressions were made permanent where applicable, the complete qualification chain passed on the exact production commit, and no known unresolved P0/P1 correctness blocker remains.

The product boundary remains unchanged: `PRIVATE_INTERNAL_RELEASE_READY`; public release not authorized; live automated/programmatic acquisition `IMPLEMENTATION_BLOCKED`; Chromium + Violentmonkey 2.49.0 is the only browser/manager claim; Google Docs cross-reader compatibility remains NOT EXECUTED / NOT CLAIMED.
