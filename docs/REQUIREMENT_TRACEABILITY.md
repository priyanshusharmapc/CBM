# Requirement Traceability

## Stable requirement identity

The canonical product baseline contains 207 unique stable `REQ-*` definitions
with exactly one primary owner per requirement across 57 tasks.

The registry is maintained in Google Drive.

GitHub must reference, not fork, those requirement identities.

## Trace chain

Future implementation should support:

```text
REQ-*
  -> Checklist finding/disposition
  -> Task ID
  -> Issue/PR
  -> code/module
  -> tests
  -> validation evidence
  -> release claim
```

## Pull requests

Every behavior-changing implementation PR should list applicable stable requirement IDs.

## Tests

Tests should reference the requirement or contract they prove.

Example naming metadata may include:

```text
REQ-ARCH-017
REQ-TEST-023
```

## Missing requirement

If desired behavior has no stable requirement:

- do not invent a GitHub-only requirement;
- reopen the appropriate Drive governance stage;
- assign a stable identity there;
- then update downstream tasks/implementation.

## Conflicts

If a requirement appears impossible, contradictory or unsafe:

- stop the affected implementation;
- open a tracked issue;
- preserve evidence;
- reconcile through Drive governance;
- update downstream artifacts afterward.

## Phase 1 Output Set v2

Spec 05 section 43 and registry 08 section 22 govern the current output set.
[ADR-0044](adr/0044-output-set-v2.md) records the accepted design.

| Requirements | Primary task and implementation evidence |
| --- | --- |
| REQ-OUT-028, REQ-OUT-033 | T032 reading-copy noise rules and Markdown layout, including inline links and message-local Sources |
| REQ-OUT-029, REQ-OUT-032 | T033 direct Standard OOXML, OMML with LaTeX fallback, and the approved title band design |
| REQ-OUT-030, REQ-OUT-031 | T031 exact accepted live Raw bytes and the self-contained Normalized schema 2.0.0 |
| REQ-OUT-034 | T037 local regeneration from accepted Raw using Output Format Version 2 |
| REQ-OUT-027, REQ-OUT-035 | T034 shared path and turn projection and resolved model labels |
| REQ-OUT-036 | T039 independent Markdown verification, with T040 as the DOCX verification dependency |

Archive Contract 1.2.0 upgrades generated Archive System documents and retains
Archive Index schema 3. The archive-level Reader and its independent checks
trace through T036 and T041. The citation and migration checks establish
synthetic integration coverage. Final gate status is tracked in
[STATUS.md](../STATUS.md). The exact-build owner acceptance for
[ADR-0043](adr/0043-current-thread-durable-target.md) remains pending.

## Historical implemented slices

The following task and PR ledgers retain their original baseline and
qualification status. Where rendition details changed, Spec 05 section 43
and the Phase 1 mapping above apply.


### T001

Build/runtime scaffold with no product acquisition behavior.

### T002

Implementation paths:

- `src/interop/archive-system/`
- `tests/contract/archive-system-contract.test.ts`
- `docs/ARCHIVE_SYSTEM_CONTRACT.md`
- `docs/adr/0002-t002-archive-system-contract.md`

Primary stable requirements:

- REQ-INT-001
- REQ-INT-006
- REQ-HAR-001
- REQ-HAR-002
- REQ-HAR-005
- REQ-HAR-006

Validation evidence: GitHub PR #5 and successful Actions run `37128220006`.

### T003

Implementation paths:

- `src/domain/identity.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `tests/unit/canonical-identity.test.ts`
- `tests/contract/canonical-identity-contract.test.ts`
- `docs/CANONICAL_IDENTITIES.md`
- `docs/adr/0003-canonical-identities.md`

Primary stable requirements:

- REQ-ARCH-004
- REQ-ARCH-005
- REQ-ARCH-006
- REQ-INT-003
- REQ-INT-004

Validation evidence: GitHub PR #6 and successful Actions run `37129155815`.

### T007

Implementation paths:

- `src/index/revision-ledger.ts`
- `src/index/index.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/revision-ledger.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0009-revision-ledger-accounting.md`

Primary stable requirements:

- REQ-DATA-011
- REQ-DATA-012

Validation evidence: GitHub PR #12, merged main `2a92a8afc9fd3f36708c0c6cc6aa9296dbcbb6c5`. Failed CI runs `37147015881` and `37147059315` were preserved and repaired. Final PR-head CI run `37147095014`, verify job `111273187014`, passed strict typecheck, 20 test files, 94 tests, deterministic build, and scaffold/no-network verification. Tests prove unchanged checks do not advance accepted revision/increment counters; accepted increment, accepted repair, and rejected candidate outcomes retain reconstructable evidence; SQLite export/reload preserves that evidence.

### T008

Implementation paths:

- `src/archive/revision-retention.ts`
- `src/archive/conversation-transaction.ts`
- `src/archive/index.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/revision-retention.test.ts`
- `tests/unit/conversation-transaction.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0010-accepted-raw-retention.md`

Primary stable requirements:

- REQ-DATA-013
- REQ-TEST-020

Validation evidence: GitHub PR #14, merged main `d85d7957a967425334198d855ee24e927e13b77d`. Failed CI run `37148470779`, verify job `111277165791`, was preserved and repaired after a stale T056 contract phrase was detected. Final PR-head CI run `37148526800`, verify job `111277327170`, passed strict typecheck, 21 test files, 99 tests, deterministic build, and scaffold/no-network verification. Revisions 4 and 5 prove current Raw at root plus two prior accepted Raw snapshots; rejected candidates remain separate; pruning is forbidden before full closure; interrupted promotion leaves extra safe history instead of premature deletion; aged-out Raw pruning preserves revision manifests and durable SQLite revision ledger rows.

### T009

Implementation paths:

- `src/domain/attachment-identity.ts`
- `src/archive/attachment-store.ts`
- `src/archive/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/attachment-store.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0011-immutable-attachment-store.md`

Primary stable requirements:

- REQ-DATA-014
- REQ-INT-011
- REQ-TEST-022

Validation evidence: GitHub PR #16, merged main `509fe2d207151a3db51d442c806b00e1a7ca3b71`. Failed CI runs `37150115636`, `37150206003`, and `37150242389` were preserved and repaired. Final PR-head CI run `37150283126`, verify job `111282537878`, passed strict typecheck, 22 test files, 106 tests, deterministic build, and scaffold/no-network verification. Tests cover same-name/different-ID logical separation, same-ID revision reuse, missing-later-retrieval preservation, same-ID hash-drift fail-closed behavior, optional SHA-256 physical deduplication, and deterministic fallback identity.

### T010

Implementation paths:

- `src/render/archive-packaging.ts`
- `src/security/sha256.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/archive-packaging.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0012-streaming-split-packaging.md`

Primary stable requirements:

- REQ-ARCH-016
- REQ-INT-008
- REQ-INT-012

Validation evidence: GitHub PR #18, merged main `32070a3a49339c1fc0ed5f9649c3d3b4355cbbbf`. Failed/superseded CI runs `37150898663`, `37150946455`, `37151107810`, `37151165755`, and cancelled run `37151097846` were preserved during repair. Final PR-head CI run `37151297692`, verify job `111285577079`, passed strict typecheck, 23 test files, 113 tests, deterministic build, and scaffold/no-network verification. Tests prove packaging is off by default, one-volume and split-volume packages use bounded streaming I/O, manifests bind archive generation and volume size/SHA-256 evidence, split parts re-open correctly, missing/conflicting parts fail visibly, and interruption leaves canonical archive state unchanged.

### T012

Implementation paths:

- `src/index/semantic-work.ts`
- `src/index/revision-ledger.ts`
- `src/index/rebuild.ts`
- `src/index/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/semantic-work.test.ts`
- `tests/unit/revision-ledger.test.ts`
- `tests/unit/archive-index-rebuild.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0013-revision-bound-semantic-work.md`

Primary stable requirements:

- REQ-SEM-001
- REQ-SEM-002
- REQ-SEM-003
- REQ-SEM-004
- REQ-SEM-005
- REQ-SEM-006
- REQ-SEM-007

Validation evidence: GitHub PR #20, merged main `fb462bfe404a290833f1f0ea8cc04c2144292c77`. Final first-head CI run `37152144137`, verify job `111288038393`, passed strict typecheck, 24 test files, 121 tests, deterministic build, and scaffold/no-network verification. Tests prove every accepted revision exposes revision/fingerprint-bound semantic work without deterministic R0-R4 invention; changed accepted revisions become PENDING; exact-source writes become CURRENT with durable provenance and post-write readback; stale fingerprints and deterministic-field mutation attempts fail closed; older semantics remain historical; lag is measurable; FAILED/BLOCKED state does not downgrade accepted archive state.

### T013

Implementation paths:

- `src/interop/archive-system/external-harness-protocol.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/index.ts`
- `src/interop/archive-system/human-documents.ts`
- `src/interop/external-harness.ts`
- `tests/unit/external-harness-bootstrap.test.ts`
- `tests/helpers/independent-external-harness.ts`
- `tests/contract/external-harness-interoperability.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0014-external-harness-interoperability.md`

Primary stable requirements:

- REQ-INT-002
- REQ-HAR-003
- REQ-HAR-004
- REQ-TEST-008

Validation evidence: GitHub PR #22, merged main `229f766900c5e1a5b979e2c3603c6622b0054ad9`. Failed CI run `37153697074`, verify job `111292599223`, was preserved and repaired after independent-harness sanitation-token and contract-wording defects were exposed. Final exact PR-head CI run `37153890381`, verify job `111293180735`, passed strict typecheck, 26 test files, 131 tests, deterministic build, and scaffold/no-network verification. A fresh producer bootstraps from archive-root machine artifacts only; protocol operations expose deterministic/semantic ownership and mutation/coordination rules; unsupported versions fail closed; an independently implemented test harness, without production archive-writer/path/collision/transaction/semantic-writer functions, creates ordinary paths, five verified deterministic-output rows, transaction/verification/provenance/semantic state, exports a portable SQLite image, and production index/hierarchy/semantic readers reload and recognize it without a foreign-record branch or special import path.

### T014

Implementation paths:

- `src/domain/archive-inventory.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/archive-inventory.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0015-supported-archive-inventory.md`

Primary stable requirements:

- REQ-DATA-001
- REQ-DATA-002
- REQ-DATA-003
- REQ-DATA-004
- REQ-DATA-005
- REQ-DATA-006

Validation evidence: GitHub PR #25, merged main `ea428dbb009e7293983c3834c207b250301b37f1`. Final PR-head CI run `37154551081`, verify job `111295141944`, passed strict typecheck, 27 test files, 136 tests, deterministic build, and scaffold/no-network verification on the first CI head. Synthetic General/Projects/Starred/Archived observations deduplicate by canonical identity across overlapping scopes; Project metadata, Project Sources and T009 logical attachments remain represented; same-title/different-ID conversations stay distinct; ambiguous Project relationships are reported instead of guessed; Library observations are excluded and explicit Library scope selection fails closed.

### T015

Implementation paths:

- `src/domain/normalized-content.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/normalized-content.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0016-typed-normalized-rich-content.md`

Primary stable requirements:

- REQ-DATA-007
- REQ-DATA-008
- REQ-DATA-009
- REQ-DATA-010
- REQ-INGEST-005
- REQ-INGEST-006

Validation evidence: GitHub PR #27, merged main `c1ddff04adfe0026afb29c8cae31f76b11f792ca`. Failed CI runs `37155789707` / verify job `111298777228` and `37155830517` / verify job `111298896397` were preserved and repaired. Final PR-head CI run `37155869616`, verify job `111299005597`, passed strict typecheck, 28 test files, 147 tests, deterministic build, and scaffold/no-network verification. Every supported rich-content family normalizes and round-trips; provider-exposed non-message objects remain explicit; unresolved citations retain diagnostics without fabricated destinations; unknown roles/categories/content preserve exact source evidence as other/raw unknown or fail conservatively; malformed known normalized shapes fail on readback; provider-exposed reasoning summaries are allowed while hidden/private chain-of-thought is rejected and never targeted.

### T016

Implementation paths:

- `src/ingest/canonical-candidate.ts`
- `src/ingest/official-export.ts`
- `src/shared/sha256.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/official-export-ingest.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0017-official-openai-export-ingestion.md`

Primary stable requirements:

- REQ-INGEST-001
- REQ-TEST-012

Validation evidence: GitHub PR #29, merged main `d88703271fb068febae6255b81276d02900bdeb1`. Core CI run `37157683133` / verify job `111304409105` passed 29 files / 155 tests. Preserved documentation failure `37157888194` / verify job `111305024818` was repaired without changing product requirements or ingestion behavior. Final exact PR-head CI run `37157975966` / verify job `111305276848` passed strict typecheck, 29 test files, 156 tests, deterministic build, and scaffold/no-network verification. A user-supplied official ZIP/extracted folder/direct conversation JSON is fingerprinted and parsed without provider network requests; conversations.json and numbered shards map every message-bearing source branch into T003 identity plus T015 normalized content; unknown source evidence remains raw/unknown; related assets stay lazily addressable with unresolved diagnostics; configured bounds fail closed; divergent duplicate canonical IDs fail closed; official-export and equivalent native producers pass the same canonical candidate verifier and converge on the source-neutral identity/Normalized/asset projection. T017 retains trust/completeness ownership and T018 retains deterministic acceptance ownership.

### T017

Implementation paths:

- `src/ingest/source-trust.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/source-trust.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0018-source-trust-recovery-admission.md`

Primary stable requirements:

- REQ-INGEST-002
- REQ-INGEST-003
- REQ-REC-005

Validation evidence: GitHub PR #31, merged main `b3e3d9c84af69637459fd0a1c8be9d97e30d3014`. Failed CI run `37158724206` / verify job `111307450222` exposed strict optional-property typing and failed CI run `37158762618` / verify job `111307566977` exposed stale expectation mismatches; both were preserved and repaired without changing the accepted source-trust architecture. Final PR-head CI run `37158853061`, verify job `111307835362`, passed strict typecheck, 30 test files, 166 tests, deterministic build, and scaffold/no-network verification. Every source receives an explicit trust/completeness classification; complete structured sources require parser/mapping/reference closure plus canonical validation; independent verification is required for verified-complete; renderer success cannot upgrade partial/unknown sources; manual/DOM recovery must pass canonical validation plus independent verification before becoming eligible for the ordinary T018 path while remaining PARTIAL; unknown sources fail closed; trust evidence persists to `ingest_sources` without creating accepted conversation state.

### T018

Implementation paths:

- `src/ingest/candidate-comparison.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/candidate-comparison.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0019-deterministic-candidate-comparison.md`

Primary stable requirements:

- REQ-ARCH-007
- REQ-ARCH-008
- REQ-INGEST-004
- REQ-INGEST-009
- REQ-INGEST-010

Validation evidence: GitHub PR #33, merged main `63f235249c4ac6e9d7a5099565b1280a356d3664`. Failed CI run `37159559679` / verify job `111309973192` exposed exact-optional and JSON-safe fixture typing defects and was preserved/repaired without changing comparison semantics. Final PR-head CI run `37159597974`, verify job `111310093622`, passed strict typecheck, 31 test files, 179 tests, deterministic build, and scaffold/no-network verification. Deterministic fixtures classify identical, strict continuation, safe enrichment, valid repair, stale/truncated, wrong identity, divergent and uncertain; identical skips without a revision; only continuation/enrichment/repair are replacement-eligible; newer timestamps/cursors never override deterministic regression evidence; incomplete discovery cannot replace accepted state; source-quality downgrade cannot replace stronger accepted state; remote disappearance preserves local accepted data; replacement safety uses deterministic evidence only.

### T019

Implementation paths:

- `src/ingest/pagination-progress.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/pagination-progress.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0020-pagination-progress-termination.md`

Primary stable requirement:

- REQ-INGEST-007

Validation evidence: GitHub PR #35, merged main `6979ab340d7571ed0879baa906adc892a07dbfa3`. Final PR-head CI run `37161780526`, verify job `111316540953`, passed strict typecheck, 32 test files, 192 tests, deterministic build, and scaffold/no-network verification on the first CI head. Normal pagination reaches COMPLETE only after explicit terminal exhaustion; empty terminal pages are valid; repeated/opaque cursor cycles, request-chain mismatch, logical non-progress, malformed pages, page/byte-bound exhaustion, uncertain upstream ending and aborts all produce INCOMPLETE; post-termination mutation is rejected; invalid bounds fail before acquisition.

### T020

Implementation paths:

- `src/index/problem-registry.ts`
- `src/index/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/problem-registry.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0021-durable-problem-registry.md`

Primary stable requirements:

- REQ-REC-001
- REQ-REC-002
- REQ-REC-003
- REQ-REC-004

Validation evidence: GitHub PR #37, merged main `91ef983f1e8d9d8d24376b85c0002e8f8de25036`. Final PR-head CI run `37162399220`, verify job `111318359368`, passed strict typecheck, 33 test files, 198 tests, deterministic build, and scaffold/no-network verification on the first CI head. Repeated HTTP-5xx observations across different run IDs survive SQLite export/reload with conversation/title/Project/archive context, first/last occurrence, attempts, affected runs, current retry/error state and evidence; recovery persists without erasing failures; a later 5xx reopens current state without deleting recovery provenance; optional run/conversation FK links never become the sole source of identity; the mobile recovery observation remains hypothesis-only and cannot authorize spoofing/private-protocol emulation/completeness upgrades.

### T021

Implementation paths:

- `src/application/archive-workflows.ts`
- `src/application/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/archive-workflows.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0022-shared-workflow-orchestration.md`

Primary stable requirements:

- REQ-PROD-001
- REQ-PROD-002
- REQ-PROD-003
- REQ-PROD-004

Validation evidence: GitHub PR #39, merged main `cdfcf2518b6f3a0faf1815c580425062b1372066`. Final PR-head CI run `37162949849`, verify job `111319993382`, passed strict typecheck, 34 test files, 208 tests, deterministic build, and scaffold/no-network verification on the first CI head. Full Export, Incremental Sync, Current Thread, and filesystem-first Recovery resolve into one canonical object engine with identical archive authority, output roles, T018 comparison ownership, T006 transaction closure, index semantics, independent verification, and reporting shape. Canonical identity deduplicates overlapping scan scopes; Current Thread is not reduced quality; Recovery cannot bypass ordinary acceptance; one object failure does not undo prior independent commits; false COMMITTED/foreign-authority results fail closed; final completion remains T030-owned.

### T057

Implementation paths:

- `src/workers/local-processing-protocol.ts`
- `src/workers/local-processing-session.ts`
- `src/workers/local-processing-pool.ts`
- `src/workers/local-processing-worker-entry.ts`
- `src/workers/index.ts`
- `esbuild.config.mjs`
- `scripts/verify-scaffold.mjs`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/local-processing-session.test.ts`
- `tests/unit/local-processing-pool.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0023-bounded-local-processing-workers.md`

Primary stable requirements: none. T057 is a cross-cutting Plan task.

Secondary stable requirement traceability:

- REQ-API-002
- REQ-UI-002
- REQ-TEST-004
- REQ-RSCH-004

Validation evidence: GitHub PR #41, merged main `c99107ca797173f0fd02556dafb346538cae2d32`. Failed CI runs `37163686133` / verify job `111322167364` and `37163724235` / verify job `111322277679` were preserved and repaired. Final PR-head CI run `37163779884`, verify job `111322434024`, passed strict typecheck, 36 test files, 221 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Default concurrency is 2 and supported configuration fails closed outside 1 through 4; dispatch never exceeds the bound; local work is physically separated from the foreground bundle and dedicated SQLite worker; queued/running cancellation and Worker failure become canonical task state; a cancelled/failed Worker is replaced before independent later work; byte transfer does not detach caller-owned input; SHA-256/T015 normalization execute through the worker protocol; workers cannot perform provider acquisition, transaction/index mutation, verifier authority or accepted-archive authority.

### T022

Implementation paths:

- `src/application/manual-resume.ts`
- `src/application/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/manual-resume.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0024-manual-resume-no-auto-restart.md`

Primary stable requirements:

- REQ-PROD-005
- REQ-API-009
- REQ-API-010

Validation evidence: GitHub PR #43, merged main `91e14ed0b68859b1073bdbed2fd15f6700dd1440`. Failed CI run `37164329117` / verify job `111324046352` was preserved and repaired after exposing unescaped Markdown literals in the generated human contract template. Final PR-head CI run `37164375635`, verify job `111324179659`, passed strict typecheck, 37 test files, 232 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Startup/reload detects open T021 run state read-only from SQLite with prior run ID/mode/settings/scope/local item state/archive health intact and no remote admission; ended/foreign-mode runs do not become T022 resumable runs; portable SQLite reload reconstructs the same lineage without browser cache; startup/reload/automatic/scheduled/background origins cannot authorize remote work; explicit foreground-user Resume creates a branded authorization bound to the same run; forged objects, run mismatch and invalid archive health fail closed.

### T023

Implementation paths:

- `src/scheduler/request-scheduler.ts`
- `src/scheduler/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/request-scheduler.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0025-central-request-scheduler.md`

Primary stable requirements:

- REQ-API-001
- REQ-API-002

Validation evidence: GitHub PR #45, merged main `07368a6b5c62518c3d312dc873a3e118d3aab935`. Failed CI run `37165176384` / verify job `111326503811` was preserved and repaired after strict TypeScript caught the cancellation-signal observation fixture. Final PR-head CI run `37165212364`, verify job `111326607793`, passed strict typecheck, 38 test files, 238 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Qualified remote reads execute only under runtime-branded central scheduler admission; synthetic concurrency fixtures never exceed one active provider executor; cancellation cannot release the provider slot before the cancelled executor actually settles; admission/queue/terminal instrumentation covers every test request; T022 manual authorization remains independently required when supplied; T057 local work completes while remote work waits; live acquisition remains disabled; T024 timing and T025 retry/cooldown policy are complete while T026 owns the separate compliance boundary.

### T027

Implementation paths:

- `src/settings/settings-schema.ts`
- `src/settings/settings-store.ts`
- `src/settings/settings-runtime.ts`
- `src/settings/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/settings.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0026-settings-integrity.md`

Primary stable requirements:

- REQ-SET-001
- REQ-SET-002
- REQ-TEST-007

Validation evidence: GitHub PR #47, merged main `5a0ac50573bcd06526db67b0e1d0451a96e15256`. Failed CI runs `37166142149` / verify job `111329307431`, `37166184117` / verify job `111329427605`, and `37166224783` / verify job `111329549799` were preserved and repaired. Final PR-head CI run `37166265674`, verify job `111329671787`, passed strict typecheck, 39 test files, 249 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Every exposed setting has one typed schema definition, visible effective control/current value, persistence, reload restoration, runtime consumer/effect, migration, reset and deterministic test; every mutable setting passes control change -> persistence -> reload -> restored value -> runtime consumer -> reset; fixed invariants reject contradictory overrides; legacy/dead keys migrate safely; corrupt/future settings recover defaults without becoming authority.

### T024

Implementation paths:

- `src/scheduler/request-timing.ts`
- `src/scheduler/request-scheduler.ts`
- `src/settings/settings-runtime.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/request-timing.test.ts`
- `tests/unit/request-scheduler.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0027-request-timing-policy.md`

Primary stable requirements:

- REQ-API-003
- REQ-API-005

Validation evidence: GitHub PR #49, merged main `cfa56c8ebe6450243243311bfd6e7bf1186f82bf`. Failed CI run `37166997376` / verify job `111331877731` was preserved and repaired after the timeout-ignoring-executor fixture under-flushed nested Promise settlement. Final PR-head CI run `37167043504`, verify job `111332015218`, passed strict typecheck, 40 test files, 258 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Injected RNG reproduces exact 0..configured jitter; observed start-to-start gaps obey configured minimum+jitter+adaptive slowdown; T027 settings produce the active timing policy; every remote request kind maps to a finite inventory/conversation/file timeout; timeout terminalizes the caller and aborts the signal while physical provider occupancy remains until executor settlement; adaptive slowdown is bounded and does not absorb Retry-After/cooldown/retry-budget behavior.

### T025

Implementation paths:

- `src/scheduler/retry-policy.ts`
- `tests/unit/retry-policy.test.ts`

Primary stable requirements:

- REQ-API-004
- REQ-API-006
- REQ-API-007

Validation evidence: GitHub PR #51, merged main `e10c63bd2bdda50322de795f6eb6e07c25594ee2`. Final PR-head CI run `37175773986`, verify job `111357949885`, passed strict typecheck, 41 test files, 263 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification on the first CI head. Retry-After seconds/HTTP-date forms and fallback are deterministic; HTTP 429 establishes one global cooldown; immediate retry budgets and deferred 5xx late rounds are bounded; persistent 5xx cannot loop indefinitely; unrelated eligible work continues after one object's immediate budget is exhausted; non-retryable failures are not retried; attempt/unresolved evidence remains explicit; live acquisition remains disabled.

### T026

Implementation paths:

- `src/compliance/live-acquisition.ts`
- `src/compliance/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `scripts/verify-scaffold.mjs`
- `tests/unit/live-acquisition-compliance.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0028-live-acquisition-compliance-boundary.md`

Primary stable requirements:

- REQ-API-008
- REQ-SEC-002
- REQ-TEST-005

Validation evidence: GitHub PR #53, merged main `8574b410ecf97dcffc2f2d061a95aec00dbfbf50`. Failed CI run `37176388039` / verify job `111359753819` was preserved and repaired after strict TypeScript rejected the reflective bypass-declaration cast. Final repaired PR-head CI run `37176427376`, verify job `111359873954`, passed strict typecheck, 42 test files, 270 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. The current release is hard-blocked for live automated/programmatic acquisition with no permission-minting path; synthetic scheduler permission remains usable for qualification; future eligibility requires an explicit auditable agreement/authorization basis bound to the exact service surface and mechanism; personal ChatGPT accounts fail qualification; any authentication/CAPTCHA/rate-limit/anti-abuse/protective-measure bypass declaration fails closed; official-export/manual/synthetic/local paths operate without live acquisition; scaffold/no-network verification remains enforced.


### T028

Implementation paths:

- `src/logging/forensic-logger.ts`
- `src/logging/run-log-index.ts`
- `src/logging/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/forensic-logger.test.ts`
- `tests/unit/run-log-index.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0029-forensic-logging-core.md`

Primary stable requirements:

- REQ-LOG-001
- REQ-LOG-002
- REQ-LOG-003
- REQ-LOG-004
- REQ-LOG-005
- REQ-LOG-006
- REQ-LOG-007

Validation evidence: GitHub PR #55, merged main `8453bc963294b0d64bbd31ef032f61b33ad7d294`. Failed CI runs `37189502341` / verify job `111398552666`, `37189544511` / verify job `111398676200`, and `37189585651` / verify job `111398800197` were preserved and repaired. Final PR-head CI run `37189661730`, verify job `111399024064`, passed strict typecheck, 44 test files, 284 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. The archive-visible forensic logger keeps a concise human summary in front of ordered structured event evidence; capture sequence survives asynchronous persistence and explicit sequence gaps; occurrence/capture/persistence times remain distinct; pre-init, truncation, persistence, index and flush loss are counted and disclosed; logger health degrades/fails on evidence loss; retries/resumes append immutable attempt lineage; bounded event segments carry size/hash/range/continuity evidence; restart reconciliation repairs stale durable index state from segments; finalization is quiescent and reconciles assigned sequence, durable/indexed counts and integrity continuity; T011 binds only summary/manifest paths; T029 owns payload redaction policy.

### T029

Implementation paths:

- `src/security/privacy-redaction.ts`
- `src/security/index.ts`
- `src/logging/troubleshooting-bundle.ts`
- `src/logging/forensic-logger.ts`
- `src/logging/index.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/privacy-redaction.test.ts`
- `tests/unit/troubleshooting-bundle.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0030-privacy-redaction-diagnostics.md`

Primary stable requirements:

- REQ-LOG-008
- REQ-SEC-001
- REQ-SEC-003
- REQ-SEC-005

Validation evidence: GitHub PR #57, merged main `3b2a64ae9ea3430da3e267ff653fe3e801e59f29`. Failed CI runs `37190572488` / verify job `111401685432` and `37190629714` / verify job `111401856003` were preserved and repaired. Final PR-head CI run `37190689650`, verify job `111402045723`, passed strict typecheck, 46 test files, 296 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. The mandatory final T028 payload transform removes secret/signed-URL credential values before persistence and summarizes routine bodies by byte size/SHA-256; synthetic private diagnostics prove the default Compatibility/Troubleshooting Bundle excludes bodies, titles, filenames, raw account/workspace/conversation/project IDs, profile email, credentials, raw private response bodies, full paths and full user-agent text while retaining coarse versions/environment/endpoint/status/logger/count diagnostics plus keyed pseudonymous correlation; pseudonym keys never leave the generator; share copies are derived/review-required/non-canonical and leave source/canonical artifacts unchanged.

### T031

Implementation paths:

- `src/render/raw-normalized-baseline.ts`
- `src/ingest/canonical-candidate.ts`
- `src/archive/path-planner.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/raw-normalized-baseline.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0031-raw-normalized-output-baseline.md`

Primary stable requirements:

- REQ-OUT-001
- REQ-OUT-002
- REQ-OUT-005
- REQ-OUT-006
- REQ-OUT-008

Dependencies:

- T015 normalized content model
- T006 conversation transactions

Validation evidence: GitHub PR #59, merged main `936e3b93056dd1f59579f91862e8ff4d73179bc2`. No failed CI runs were produced for this implementation head. PR-head CI run `37192725504`, verify job `111408138588`, passed strict typecheck, 47 test files, 301 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Raw and normalized artifacts reopen; hashes are stable and detect same-size corruption; branch/tree evidence includes off-path and messageless nodes; the baseline emits no HTML and no canonical Markdown/DOCX transcript. Deferred output slots are JSON under `Deferred Outputs/` and are not `Conversation.md`, `Conversation.docx`, or either Full Fidelity transcript. T006 prepare/stage accepts the artifact set without a T038 verification claim. T031 did not implement T032, T033, or T038.

### T032

Implementation paths:

- `src/render/canonical-markdown.ts`
- `src/render/raw-normalized-baseline.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/canonical-markdown.test.ts`
- `tests/unit/raw-normalized-baseline.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0032-canonical-markdown.md`

Primary stable requirements:

- REQ-OUT-003
- REQ-OUT-010
- REQ-OUT-011
- REQ-OUT-013

Dependencies:

- T015 normalized content model
- T031 raw/normalized output baseline

Not claimed by this task:

- REQ-OUT-004 and REQ-OUT-014 and REQ-OUT-015 remain T033
- REQ-OUT-012 and REQ-VERIFY-010 remain T039
- REQ-OUT-007, REQ-OUT-009, REQ-OUT-018, REQ-OUT-019, REQ-OUT-020, REQ-OUT-021, REQ-OUT-022, and REQ-OUT-025 remain T034
- REQ-OUT-023 and REQ-OUT-024 remain T035

Validation evidence: GitHub PR #61, implementation head `427646f63f78972c2e4b06fb394c33d4d61c12ac`, merged main `09515e352f89b7cba61a8a0b3e4ef7b1676114e9`. No failed CI runs were produced for this implementation head. PR-head CI run `37193653902`, verify job `111410897543`, passed strict typecheck, 48 test files, 306 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. The serializer is byte-deterministic. Code fences grow past contained backtick runs without changing code bytes. Tables, math source, links, and unresolved citations keep source semantics and do not invent destinations. Optional YAML frontmatter, TOC, and reference-citation presentation do not remove canonical source content and are not the archive files. Markdown roles are `Conversation.md` and `Conversation - Full Fidelity.md`. No DOCX renderer is included. DOCX roles remain JSON placeholders and are not `Conversation.docx` or the Full Fidelity DOCX transcript. No HTML artifact, no T039 independent Markdown verifier, and no T034 Prompt Index are included. T006 prepare/stage accepts the set and does not claim T038 verification. T032 did not implement T033 or T038.


### T033

Implementation paths:

- `src/render/structural-docx.ts`
- `src/render/raw-normalized-baseline.ts`
- `src/interop/archive-system/model.ts`
- `src/interop/archive-system/machine-contracts.ts`
- `src/interop/archive-system/human-documents.ts`
- `tests/unit/structural-docx.test.ts`
- `tests/unit/raw-normalized-baseline.test.ts`
- `tests/contract/archive-system-contract.test.ts`
- `docs/adr/0033-structural-docx.md`

Primary stable requirements:

- REQ-OUT-004
- REQ-OUT-014
- REQ-OUT-015

Dependencies:

- T015 normalized content model
- T031 raw/normalized output baseline

Not claimed by this task:

- REQ-OUT-007, REQ-OUT-009, REQ-OUT-018, REQ-OUT-019, REQ-OUT-020, REQ-OUT-021, REQ-OUT-022, and REQ-OUT-025 remain T034
- REQ-OUT-023 and REQ-OUT-024 remain T035
- REQ-VERIFY requirements for independent DOCX verification remain T040
- REQ-ARCH-010 and REQ-VERIFY-001 through REQ-VERIFY-009 remain T038

Validation evidence: GitHub PR #63, implementation head `f61efa28b9ed1a64f922408dc713895711300aaf`, merged main `c7f58120d07ba6ce2a7baaed10ac257df1b20859`. No failed CI runs were produced for this implementation head. PR-head CI run `37194410312`, verify job `111413166319`, passed strict typecheck, 49 test files, 309 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. DOCX bytes come from direct structural OOXML via docx@9.8.1 (dolanmiu/docx, MIT) and do not come from Markdown or HTML. Roles are `Conversation.docx` and `Conversation - Full Fidelity.docx`. No HTML artifact is emitted. No T040 verifier, no T034 Prompt Index, and no active-path selection are included. T006 prepare/stage accepts the set and does not claim T038 verification. T033 did not implement T034, T038, or T040.


### T034

Implementation paths:

- `src/render/human-readable-path.ts`
- `src/render/canonical-markdown.ts`
- `src/render/structural-docx.ts`
- `tests/unit/human-readable-path.test.ts`
- `tests/unit/canonical-markdown.test.ts`
- `tests/unit/structural-docx.test.ts`
- `tests/unit/raw-normalized-baseline.test.ts`
- `docs/adr/0034-human-readable-path.md`

Primary stable requirements:

- REQ-OUT-007
- REQ-OUT-009
- REQ-OUT-018
- REQ-OUT-019
- REQ-OUT-020
- REQ-OUT-021
- REQ-OUT-022
- REQ-OUT-025

Dependencies:

- T032 canonical Markdown renderer
- T033 structural DOCX renderer

Not claimed by this task:

- REQ-OUT-023 and REQ-OUT-024 remain T035
- REQ-OUT-012 and REQ-VERIFY-010 remain T039
- REQ-VERIFY-011 and REQ-VERIFY-014 remain T040
- REQ-ARCH-010 and REQ-VERIFY-001 through REQ-VERIFY-009 remain T038

Validation evidence: GitHub PR #65, implementation head `8c744d511d3b6c7dfd3a52c335beb02155c0e641`, merged main `bef1736a9e7a571be6e4c2f23200f7fd4b1464e5`. No failed CI runs were produced for this implementation head. PR-head CI run `37195222238`, verify job `111415573641`, passed strict typecheck, 50 test files, 312 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Both renderers use one shared active-path projection. Provider path selection, sequential message and exchange numbers, and a full verbatim Prompt Index are present. The Prompt Index is not truncated. Source timestamps are written only when present and are not fabricated. Absent timestamps stay unknown. Off-path text stays in Normalized JSON. No T035 Deep Research event serialization, no T038 verifier, and no new dependency are included. T034 did not implement T035, T038, or T030.



### T035

Implementation paths:

- `src/render/fidelity-events.ts`
- `src/render/canonical-markdown.ts`
- `src/render/structural-docx.ts`
- `tests/unit/fidelity-events.test.ts`
- `docs/adr/0035-full-fidelity-events.md`

Primary stable requirements:

- REQ-OUT-023
- REQ-OUT-024

Dependencies:

- T034 shared human-readable path

Not claimed by this task:

- REQ-OUT-016 and REQ-OUT-017 remain T036
- REQ-OUT-026 and REQ-TEST-021 remain T037
- REQ-ARCH-010 and REQ-VERIFY-001 through REQ-VERIFY-009 remain T038
- REQ-OUT-012 and REQ-VERIFY-010 remain T039
- REQ-VERIFY-011 and REQ-VERIFY-014 remain T040
- REQ-COMP requirements for the completion evaluator remain T030

Validation evidence: GitHub PR #67, implementation head `814416538825b7d9c307c2cc9db79234a041cd61`, merged main `b2065580a0019190704ad14e9a3c74085cfa02d3`. No failed CI runs were produced for this implementation head. PR-head CI run `37195760283`, verify job `111417160083`, passed strict typecheck, 51 test files, 318 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Both renderers use one shared event projection. Deep Research headings, tables, code, citations, and sources are in standard and full fidelity. Full fidelity adds activity regions and tool, execution, reasoning, unknown, and non-message events in source order. Standard output keeps the T032 auxiliary suppression. No HTML, no fabricated timestamps, no private chain-of-thought, no new dependency, and no T036, T037, T038, or T030 work are included. T035 did not implement T036, T037, T038, or T030.


### T036

Implementation paths:

- `src/render/redacted-share-copy.ts`
- `src/render/offline-reader.ts`
- `tests/unit/redacted-share-reader.test.ts`
- `docs/adr/0036-redacted-share-reader.md`

Primary stable requirements:

- REQ-OUT-016
- REQ-OUT-017

Dependencies:

- T029 privacy redaction
- T034 shared human-readable path
- T011 canonical conversation and project identities

Not claimed by this task:

- REQ-OUT-026 and REQ-TEST-021 remain T037
- REQ-ARCH-010 and REQ-VERIFY-001 through REQ-VERIFY-009 remain T038
- REQ-VERIFY-012 and REQ-VERIFY-013 remain T041
- REQ-UI-008 and REQ-UI-009 remain T045
- REQ-COMP requirements for the completion evaluator remain T030

Validation evidence: GitHub PR #69, implementation head `a90d6e08bdd36242b8a9bb808708b143006fdf56`, merged main `2a0ba756047463f6bfbc7f01c043d25c4a9fdbe4`. No failed CI runs were produced for this implementation head. PR-head CI run `37196541296`, verify job `111419518610`, passed strict typecheck, 52 test files, 321 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. The share copy and reader are derived and non-canonical. The share copy is T029 redaction of accepted Markdown, reports that redaction is heuristic and incomplete, and does not replace canonical files or upgrade completeness. Reader v1 is read-only, bundles DOMPurify and KaTeX locally, and its search cache can be deleted without deleting canonical archive objects. No PDF file, no new dependency, no live acquisition, and no T037, T038, T041, T045, or T030 work are included. T036 did not implement T037, T038, T041, or T030.


### T038

Implementation paths:

- `src/verify/core-source-output-verifier.ts`
- `tests/unit/core-source-output-verifier.test.ts`
- `docs/adr/0038-core-source-output-verifier.md`

Primary stable requirements:

- REQ-ARCH-010
- REQ-VERIFY-001
- REQ-VERIFY-002
- REQ-VERIFY-003
- REQ-VERIFY-004
- REQ-VERIFY-005
- REQ-VERIFY-006
- REQ-VERIFY-007
- REQ-VERIFY-008
- REQ-VERIFY-009

Dependencies:

- T031 raw/normalized baseline and record hashes
- T034 human-readable active path, which this verifier reimplements instead of importing
- T019 pagination termination proof when a proof is supplied

Not claimed by this task:

- REQ-OUT-012 and REQ-VERIFY-010 remain T039
- REQ-VERIFY-011 and REQ-VERIFY-014 remain T040
- REQ-VERIFY-012 and REQ-VERIFY-013 remain T041
- REQ-COMP requirements for the completion evaluator remain T030
- REQ-OUT-026 and REQ-TEST-021 remain T037

Validation evidence: GitHub PR #71, implementation head `66565107e52d1e020d3a650756ae2ce64ca85865`, merged main `ccab4cfc953738f5b51abc8bd37032a35e72b873`. No failed CI runs were produced for this implementation head. PR-head CI run `37197453320`, verify job `111422142100`, passed strict typecheck, 53 test files, 328 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. The verifier does not import `src/render` and does not call `renderCanonicalMarkdown`, `renderStructuralDocx`, or `projectHumanReadablePath`. It reopens source and output bytes, recomputes SHA-256 and byte length, checks counts and opening/middle/trailing coverage, and blocks clean verified-complete for partial, unknown, DOM/manual/other non-`structured-complete`, missing-completeness, or incomplete-pagination sources. Producer `_record.json` `verificationStatus` is ignored. Producer success is not verifier success. Remark, Mammoth, and docx-preview are not used. No new dependency. T039, T040, and T037 were not started by T038. T038 did not implement T039, T040, or T030.


### T030

Implementation paths:

- `src/application/completion-evaluator.ts`
- `src/index/problem-registry.ts`
- `src/logging/forensic-logger.ts`
- `src/archive/conversation-transaction.ts`
- `src/index/archive-index.ts`
- `tests/unit/completion-evaluator.test.ts`
- `docs/adr/0039-multi-axis-completion-evaluator.md`

Primary stable requirements:

- REQ-COMP-001
- REQ-COMP-002
- REQ-COMP-003
- REQ-COMP-004
- REQ-COMP-005
- REQ-COMP-006
- REQ-COMP-008

Dependencies:

- T006 conversation transactions
- T011 Archive Index validation
- T019 pagination evidence remains an input to T038; T030 does not reimplement it
- T020 problem registry
- T028 forensic logger health and log locator
- T038 core verifier result as an input axis

Not claimed by this task:

- REQ-COMP-007 remains T006
- REQ-OUT-012 and REQ-VERIFY-010 remain T039
- REQ-VERIFY-011 and REQ-VERIFY-014 remain T040
- REQ-OUT-026 and REQ-TEST-021 remain T037
- T041 optional-output verification is not started

Validation evidence: GitHub PR #73, implementation head `b372c9b381fb069ddba9726514d056ae21c5bdec`, merged main `a8a9fcdd38378927bf6d4201033832f6afa75751`. No failed CI runs were produced for this implementation head. PR-head CI run `37198227361`, verify job `111424391925`, passed strict typecheck, 54 test files, 335 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. `src/application/completion-evaluator.ts` is the only final completion authority. T021 still reports `finalCompletionClassified = false`. Source/content, asset, output, verifier, logger, problem, transaction, and index states stay separate. Filesystem health and catalog/manifest integrity are additional whole-run dimensions. Pending, retry, partial, missing-asset, and logger-failed cases cannot become clean complete. Unresolved persistent HTTP 500 problems stay visible and force an error-bearing partial result. Producer `verificationStatus` is ignored. Producer success is not verifier success. A T038 completeness pass cannot upgrade a partial, unknown, or non-`structured-complete` source. The durable report is `_logs/<run-id>/execution-report.json`. No schema migration and no new dependency. T030 did not implement T039, T040, or T037. T030 does not claim T039 or T040 success. T037 is not started and is not complete.


### T039

Implementation paths:

- `src/verify/markdown-fidelity-verifier.ts`
- `src/application/completion-evaluator.ts`
- `tests/unit/markdown-fidelity-verifier.test.ts`
- `tests/unit/completion-evaluator.test.ts`
- `docs/adr/0040-markdown-fidelity-verifier.md`

Primary stable requirements:

- REQ-OUT-012
- REQ-VERIFY-010

Dependencies:

- T032 canonical Markdown, used by tests as a fixture producer and not imported by the verifier
- T038 core verifier remains a separate reopen/hash verifier and does not become the Markdown parser

Not claimed by this task:

- REQ-VERIFY-011 and REQ-VERIFY-014 remain T040
- REQ-OUT-026 and REQ-TEST-021 remain T037
- REQ-VERIFY-012 and REQ-VERIFY-013 remain T041
- T030 remains the only completion authority

Validation evidence: GitHub PR #75, implementation head `0aa0964e1278718422cb84960912abe5b125a245`, merged main `3ef24fda02ff6599ac493f9a0b5eddfda00b56bc`. No failed CI runs were produced for this implementation head. PR-head CI run `37199086831`, verify job `111426909955`, passed strict typecheck, 55 test files, 342 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Independent remark parse with unified 11.0.5, remark-parse 11.0.0, and remark-gfm 4.0.1, all already pinned and MIT. No new dependency and no lockfile change. The verifier does not import the Markdown producer. It does not import `src/render` and does not call `renderCanonicalMarkdown`. Parsed fences, tables, links, citations, math spans, assets, artifacts, and auxiliary content are compared with normalized evidence. A self-identical mutated string is not a pass. T030 records a supplied T039 result and does not parse Markdown. Absence of that evidence does not claim T039 success. T039 is COMPLETE. T039 did not implement T040. T040 success is not claimed by T039. T037 was not started by T039 and is not complete.


### T040

Implementation paths:

- `src/verify/docx-package-verifier.ts`
- `src/application/completion-evaluator.ts`
- `tests/unit/docx-package-verifier.test.ts`
- `tests/unit/completion-evaluator.test.ts`
- `docs/adr/0041-docx-package-verifier.md`

Primary stable requirements:

- REQ-VERIFY-011
- REQ-VERIFY-014

Dependencies:

- T033 structural DOCX, used by tests as a fixture producer and not imported by the verifier
- T038 core verifier remains a separate reopen/hash verifier and does not become the DOCX package verifier

Not claimed by this task:

- REQ-OUT-026 and REQ-TEST-021 remain T037
- REQ-VERIFY-012 and REQ-VERIFY-013 remain T041
- T030 remains the only completion authority
- LibreOffice and Google Docs host import were not executed

Validation evidence: GitHub PR #77, implementation head `a24a1415a619c44fc1ec80733771d1df1191c196`, merged main `b6b1c46f9490170a44023b10695b3ab3a5b5a1d9`. No failed CI runs were produced for this implementation head. PR-head CI run `37200198995`, verify job `111430184682`, passed strict typecheck, 56 test files, 350 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Package inspection uses @zip.js/zip.js 2.23.0 (BSD-3-Clause). Semantic text and tables use mammoth 1.13.0 (BSD-2-Clause). Rendered text uses docx-preview 0.4.1 (Apache-2.0). @xmldom/xmldom 0.8.15 (MIT) is the DOM host already installed through mammoth and was not added to package.json. No new dependency and no lockfile change. The verifier does not import the DOCX producer. It does not import `src/render/structural-docx.ts` or `docx`. It does not treat producer success or the T038 visible document.xml text scan as this verifier. T030 records a supplied T040 result and does not inspect DOCX packages. Absence of that evidence does not claim T040 success. A supplied failure blocks clean completion. LibreOffice and Google Docs were not executed and are not claimed. T040 is COMPLETE. T037 is now unblocked because T038, T039, and T040 are complete, but it was not started and is not complete. T041 was not started and is not complete.



## 2026-10-04 post-T040 reconciliation audit

The live T031-T040 GitHub CI history was independently verified. Four merged tasks are reopened because their current implementations do not yet satisfy the frozen requirement semantics under adversarial cases: T033, T038, T040, and T030. See `docs/T040_RECONCILIATION_AUDIT.md` for exact code findings and repair criteria. Stable requirements changed: 0. Until the repair chain passes full regression, evidence recorded below for those tasks remains historical merge/CI evidence rather than current Done-condition closure.


## 2026-10-04 integrity repair closure

The post-T040 audit reopenings are closed after targeted repair and full CI. T033 repair PR #80 merged at `ee4353c339093a8cb20361e3888ee5d3a6c4dab8` after corrected CI `37204847039`; T038 repair PR #81 merged at `045dc4c3566953ddf50181ff292d9e2ca409176d` after CI `37204943159`; T040 repair PR #82 merged at `709b9f2234d9272026be5fa7938de38c92724520` after CI `37205056543`; T030 repair PR #83 merged at `120aa2c47f360f24cb9af273f08de893888d21bf` after corrected CI `37205309726`. The final repair baseline passed 56 test files and 353 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. T033/T038/T040/T030 are restored to accepted-complete. Stable requirement definitions changed: 0. Historical failed repair runs remain part of the evidence record.


### T037 closure

Primary requirements: REQ-OUT-026 and REQ-TEST-021.

Implementation paths:
- `src/application/downstream-regeneration.ts`;
- `src/application/index.ts`;
- `tests/unit/downstream-regeneration.test.ts`.

Validation evidence: PR #85. Initial CI run `37207551830` / verify job `111451815613` failed on a TypeScript narrowing issue and is preserved. Corrected head `2ca776daabee99338d8f3a897f9e8872e0d7bdef`; corrected CI `37207584897` / verify job `111451918492` passed 57 test files / 356 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Production merge `dbf34eb5239750532ed4a266637597c93f771a4c`.

Behavioral evidence: accepted changed Raw is freshly normalized and fully rerendered; T038/T039/T040 independently gate replacement; a regenerated verification record and current SQLite derivative/verification bindings are candidate-revision-bound; stale candidate index bindings to the prior Raw fail before staging; root current artifacts and Archive Index remain unchanged through INDEX_STAGED; T006 promotion publishes the complete replacement set; only prior Raw is retained as historical revision evidence by default. Stable requirements changed: 0.


### T041 closure

Primary requirements: REQ-VERIFY-012 and REQ-VERIFY-013.

Implementation paths:
- `src/verify/optional-derived-output-verifier.ts`;
- `tests/unit/optional-derived-output-verifier.test.ts`.

Validation evidence: PR #87. Initial CI `37208116535` / job `111453502391` failed on a TypeScript JSON-object narrowing issue and is preserved. Corrected head `b933e4635aa49468e9685646abb0d9a532a0d432`; corrected CI `37208156601` / job `111453620940` passed 58 test files / 359 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification. Production merge `681f55a032bb4d89c4ab83992e4ce14cb73bfd03`.

Behavioral evidence: normalized unknown content must be explicitly represented in canonical Full Fidelity Markdown or carry an exact declared conversion limitation; Redacted Share Copy identity is checked against canonical conversation ID and accepted Markdown source hashes; Offline Reader identity is checked against canonical conversation IDs and exact accepted Markdown; optional file inventories and authority disclaimers are independently checked; reader cache explicitly has no evidence authority; the T041 result itself is non-authoritative and cannot upgrade canonical completeness. Stable requirements changed: 0.


### T042 closure

Primary requirements: REQ-UI-001 and REQ-UI-002.

Implementation paths:
- `src/ui/operational-manager.ts`;
- `src/bootstrap/index.ts`;
- `tests/fixtures/suite-a/sidebar-dom-fixtures.ts`;
- `tests/unit/operational-manager.test.ts`.

Validation evidence: PR #89. Initial CI `37209538096` failed on TypeScript closure narrowing and is preserved. Corrected head `4e81e9f5e044dac2754e57ed10141290a4483991`; corrected CI `37209584201` passed 59 test files / 363 tests plus strict typecheck/build/scaffold. Production merge `d13ed8d2f792e64f43553854ec63543038fb9968`. The launcher prioritizes semantic profile/account anchors, then sidebar fallbacks, then a fixed fallback. The manager consumes the available content viewport and preserves a plausible visible left sidebar. Stable requirements changed: 0.


### T043 closure

Primary requirements: REQ-UI-003, REQ-UI-004, REQ-UI-012.

Implementation paths:
- `src/ui/operational-state.ts`;
- `src/ui/operational-manager.ts`;
- `tests/unit/operational-state.test.ts`.

Validation evidence: PR #91. CI `37210506052` passed 60 test files / 366 tests plus strict typecheck/build/scaffold. Production merge `631a6a847a256dbdbf4313fcba17a317390f8de9`. T030 remains completion authority, T028 remains forensic-log authority, and the UI rejects contradictory runtime/index/collision/count/run-id evidence instead of displaying generic working state. Stable requirements changed: 0.


### T044 closure

Primary requirements: REQ-UI-005, REQ-UI-006, REQ-UI-007.

Implementation paths:
- `src/ui/selection-import.ts`;
- `src/ui/operational-manager.ts`;
- `tests/unit/selection-import.test.ts`.

Validation evidence: PR #93. Failed CI `37211047492` and `37211133461` are preserved. Corrected head `f901c77997a247dff628b1ad3b65bac2065899af`; corrected CI `37211217655` passed 61 test files / 371 tests plus strict typecheck/build/scaffold. Production merge `b98b7b241a290d36add9db3341ec3b75828c5b97`. UI selection is canonical-inventory-backed and official/manual import diagnostics are direct T016/T017 projections; no UI state can upgrade source completeness. Stable requirements changed: 0.


### T045 closure

Primary requirements: REQ-UI-008, REQ-UI-009, REQ-UI-010, REQ-UI-013, REQ-INT-010, REQ-TEST-013.

Implementation paths:
- `src/ui/archive-visibility.ts`;
- `src/ui/operational-manager.ts`;
- `tests/unit/archive-visibility.test.ts`.

Validation evidence: PR #95. Head `695835b204bcb54c7ac8f4dd468ab21c39fccd8f`; CI `37211725775` passed 62 test files / 373 tests plus strict typecheck/build/scaffold. Production merge `0967cdfe8bf513ef42f85703630d672b49c2c06a`. Reader/share outputs remain visibly derived/non-authoritative; revision/index health and semantic status are read from SQLite; durable T030 report status/path remains visible. Stable requirements changed: 0.


### T052 closure

Primary requirement: REQ-INT-007. Secondary requirements: REQ-ARCH-009 and REQ-COMP-007.

Implementation paths:
- `src/archive/mutation-coordinator.ts`;
- `src/archive/index.ts`;
- `tests/unit/mutation-coordinator.test.ts`.

Validation evidence: PR #99. CI `37213082579` passed 63 test files / 376 tests plus strict typecheck/build/scaffold. Production merge `c650d7684f9031733a88ad643904fcda3cea7105`. Web Locks serialize same-origin tabs/processes, an archive-visible lease blocks foreign live writers and records release/takeover state, and accepted revision/Raw/Index CAS rejects queued stale producers before their action executes. Lease theft is detected before the T006 guard can authorize promotion. Stable requirements changed: 0.


### T046 closure

Primary requirement: REQ-TEST-004.

Implementation/qualification paths:
- `playwright.config.ts`;
- `tests/browser/fixtures/t046-harness.ts`;
- `tests/browser/t046-accessibility-responsive.spec.ts`;
- `src/ui/operational-manager.ts`;
- CI workflow rendered-evidence retention.

Validation evidence: PR #98, corrected head `fec483935e15ce3424fd0bd976e6283ab60068b5`, CI `37213936403`. The run passed 64 unit/contract test files / 380 tests and 6/6 Chromium rendered qualifications at every required viewport. Screenshots and Playwright reports were retained as CI artifacts. Production merge `20a8cef090c644a2c741a4de24f8ba3f2fe625ae`. No personal ChatGPT account was used. Stable requirements changed: 0.

U5-A follow-up (UI branch, ADR-0045): the workflow status slot is now a visual ticker (`aria-live="off"`) and a single hidden polite announcer carries structured announcements. The operational-state, live-log, nested live-log and session-activity regions are visual-only. T046 gains the U5-A1 and U5-A2 rendered tests, and `tests/unit/status-announcer.test.ts` covers the policy with a fake clock. Stable requirements changed: 0.


### T053 closure

Primary requirements: REQ-RSCH-001, REQ-RSCH-002, REQ-RSCH-003.

Implementation paths:
- `scripts/research-intake-core.mjs`;
- `scripts/record-research.mjs`;
- `scripts/validate-research-intake.mjs`;
- `research/intake/registry.json`;
- `docs/RESEARCH_INTAKE.md`;
- `tests/unit/research-intake.test.ts`.

Validation evidence: PR #100, head `8bb515833a29b3144bee38d456ea1c298f269b74`, CI `37213568641` passed 64 test files / 380 tests plus strict typecheck/build/scaffold, production merge `5c9e09204bff93bc8985a1640c43c30195385b95`. Stable requirements changed: 0.


### T052 canonical lease hardening

PR #103 / CI `37214509126` / merge `16b382738585e7a3b536bbe6bd2baeb85999089f` aligns the archive-visible cross-producer lease to the frozen Plan: canonical `Archive System/locks/archive-write.lock.json` path, 120-second lease, 30-second renewal, cryptographic nonce, owner kind/id, run-or-commit identity, expected accepted base, durable stale-takeover provenance, acquisition readback, and T006 accepted revision/Raw/Index CAS before promotion. No stable requirement change.


### T047 closure

Primary requirements: REQ-TEST-001, REQ-TEST-003, REQ-TEST-006, REQ-TEST-010.

Implementation/qualification paths include `tests/suite-a/`, `tests/browser/t047-suite-a-spa.spec.ts`, `docs/SUITE_A_QUALIFICATION.md`, and the mandatory Suite A/browser CI scripts. PR #106 initial CI runs `37215659678` and `37215769830` failed on harness/test-oracle defects and are preserved. Corrected head `a800b22ac6bd0b25074c04e9e25b05f4c4328d8c` passed CI `37215901569`: 64 existing files / 382 tests, 13/13 Suite A tests, 8/8 Chromium cases, permanent coverage for all 17 MASTER defect classes, and deterministic qualification through the 10,000-conversation tier. Production merge `75a21843dc2cfa3891184b6445d0d67d31dd28d3`. Stable requirements changed: 0.


### T054 closure

Secondary requirements: REQ-INT-009, REQ-SEC-004, REQ-TEST-009.

Implementation paths:
- `qualification/revalidation-policy.json`;
- `scripts/qualification-revalidation-core.mjs` and declaration;
- `scripts/qualification-revalidation.mjs`;
- `tests/unit/dependency-revalidation.test.ts`;
- `docs/DEPENDENCY_REVALIDATION.md`.

Validation evidence: PR #108. Failed CI runs `37222178942`, `37222306032`, and `37222426817` are preserved. Corrected head `896126b7f03584fe514aacf004f25e7c8cc02fc4`; corrected CI `37222536862` passed 65 existing test files / 387 tests, 13 Suite A tests, 8 browser cases, T054 support revalidation, and scaffold/no-network. Support fingerprint `fde6899a550d6eb8d9dfedc211322e13c09551d88b4b1270c448fdf49352d86f`. Production merge `adfa1ce348b4de500a2a8128b44be45c563f61eb`. Stable requirements changed: 0.


### T051 closure

Primary requirement: REQ-TEST-017.

Implementation paths:
- `tests/fixtures/representative-corpus/manifest.json`;
- `tests/fixtures/representative-corpus/chatgpt-mantis-short.json`;
- `tests/fixtures/representative-corpus/third-party-iit-structured.json`;
- `scripts/validate-representative-corpus.mjs` and declaration;
- `tests/unit/representative-corpus.test.ts`;
- `docs/REPRESENTATIVE_CORPUS.md`.

Source corpus: read-only Google Drive `LLM Conversations` root ID `1KXuaYG3pJsRPPPuePW5b7xWdNzARMOJ8`; no source mutation was performed. PR #109 passed CI but was superseded after T054 advanced main. Reconciled PR #111 head `1ae49e7bc6d2623aa8c274a52a3110c258ac9a90`, CI `37222980086` passed 66 existing files / 390 tests, 13 Suite A, 8 browser cases and T054 FRESH evidence. Production merge `59407f5a05755eabcdf9b054050030b0619ab933`. Stable requirements changed: 0.


### T050 closure

Primary requirements: REQ-TEST-015, REQ-TEST-016, REQ-TEST-018.

Implementation/qualification paths:
- `tests/visual/fixtures/t050-adversarial-conversation.ts`;
- `tests/visual/t050-semantic-visual.test.ts`;
- `tests/visual/readability.ts`;
- `tests/browser/t050-visual-output.spec.ts`;
- `src/render/canonical-markdown.ts`;
- `src/verify/markdown-fidelity-verifier.ts`;
- `src/verify/docx-package-verifier.ts`;
- `tests/unit/canonical-markdown.test.ts`;
- `tests/unit/markdown-fidelity-verifier.test.ts`;
- `tests/unit/docx-package-verifier.test.ts`.

Validation evidence: PR #113. Failed CI runs `37223788966`, `37224836072`, `37225125868`, and `37225500726` are preserved. Corrected head `b8a8b5deed93ccada57e7073881675c7c3b090b7`; corrected CI `37225630563` passed 66 unit/contract files / 393 tests, 13 Suite A tests, 3 semantic visual tests, 14 rendered Chromium qualifications, T054 FRESH evidence, and scaffold/no-network verification. Production merge `ae648149242d52a8e24645285095a54e727a1f8a`. Stable requirements changed: 0.


### T049 closure

Primary requirements: REQ-TEST-009 and REQ-TEST-011.

Implementation paths:
- `scripts/t049-cross-reader.mjs`;
- `scripts/t049-release-evidence.mjs`;
- `tests/release/t049-release-evidence.test.ts`;
- `docs/T049_RELEASE_EVIDENCE.md`;
- T054 release-mode freshness command and CI LibreOffice Writer runtime.

Validation evidence: PR #117 / CI `37237318375` / production merge `057baf5c99f79ed234c20aaae1b2dc2a071beb62`. CI passed 67 unit/contract files / 396 tests, 13 Suite A tests, 3 semantic visual tests, 14 rendered browser cases, real-manager Suite B, LibreOffice Writer 24.2.7 conversion for both DOCX profiles, T054 support/release FRESH gates, T049 release-evidence verification, and scaffold/no-network. Google Docs is not executed and not claimed. T049 emits only `QUALIFIED_FOR_T055_CONVERGENCE_ONLY`. Stable requirements changed: 0.


### T055 closure

Secondary requirements: REQ-ARCH-003, REQ-COMP-003, REQ-TEST-009.

Canonical closure snapshot:
- 197 unique stable requirements;
- 57 unique tasks;
- 197/197 exactly-one primary task owners;
- 0 uncovered requirements;
- 0 duplicate primary owners;
- Drive requirement registry and task-graph document/revision identities preserved as evidence, not forked authority.

Implementation/evidence paths:
- `qualification/t055-requirement-closure-snapshot.json`;
- `qualification/t055-release-blockers.json`;
- `scripts/t055-convergence.mjs`;
- `tests/release/t055-convergence.test.ts`;
- `docs/T055_FINAL_CONVERGENCE.md`.

Validation evidence: PR #119. Initial CI `37237900468` failed because T049 test inventory omitted `tests/release/`; the failure remains preserved. Repair commit `093f7cc85f26a58cff0d1d7ff12ea17113c90277` added release tests to the evidence inventory. Corrected CI `37238072360` passed the complete T046/T047/T048/T049/T050/T054 chain plus T055 convergence and 4/4 independent T055 report tests. Final pre-merge live GitHub issue query returned zero open issues. Production merge `a035a9c3a448e22337e80742e6cdb877576f5b77`. Final decision: PRIVATE_INTERNAL_RELEASE_READY; public release false; live automated/programmatic acquisition IMPLEMENTATION_BLOCKED; Chromium + Violentmonkey 2.49.0 is the only browser/manager-qualified pair; Google Docs cross-reader behavior not executed/not claimed. Stable requirements changed: 0.


### Post-convergence hardening traceability

Post-convergence hardening did not create, delete, or redefine stable requirements and did not alter primary task ownership. It strengthens evidence for existing requirements across architecture integrity, recovery, worker isolation, privacy, output fidelity, UI behavior, test coverage, and dependency/revalidation gates.

Implementation/qualification evidence:
- PR #121 merge `e62514ea30999413e4c5c91d3720ad381f6df9e1`, exact-main CI `37244257283`;
- PR #123 merge `9f8b69824c9ed4ac45b9c07ca0958094b3901ed1`, exact-main CI `37249229518`;
- PR #124 merge `7177205371f8f7f968fe2c81ea9965f0e03eae55`, exact-main CI `37249683801`;
- PR #125 merge `958f39e089849145d4af34c69f5e02df34926b84`, exact-main CI `37250336677`;
- PR #126 merge `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`, exact-main CI `37252169155`.

Final exact-main evidence: 68 unit/contract files / 423 tests, Suite A 13/13, semantic visual 3/3, rendered Chromium 17/17, real-manager Chromium + Violentmonkey Suite B PASS, LibreOffice cross-reader PASS, T054 support+release FRESH, T049 exact-source verification PASS, scaffold/no-network PASS, T055 convergence PASS, 4/4 independent T055 report tests. Stable requirement state remains 197/197 and task state remains 57/57.


### Owner amendment 2026-10-31: Standard reading copy

Owner decision: the Standard Markdown/DOCX transcript is a reading copy.
Full Fidelity keeps every identifier, timestamp, index and technical
structure. Decision record: `docs/adr/0042-standard-reading-copy.md`.

Requirements:
- REQ-OUT-027 (new, owner-accepted; primary task T034): reading-copy content
  and the provenance it leaves out.
- REQ-OUT-019 (scope clarified): Exchange Numbers in Full Fidelity; Message
  Numbers in both profiles, identical between them.
- REQ-OUT-020 (scope clarified): the Prompt Index is generated for Full
  Fidelity; the reading copy shows each prompt verbatim in place.
- REQ-OUT-022 (scope clarified): timestamps preserved in normalized data and
  Full Fidelity; the reading copy shows one short conversation date at most.

Implementation/evidence paths:
- `src/render/canonical-markdown.ts`, `src/render/structural-docx.ts`,
  `src/render/presentation.ts`, `src/render/docx-markdown.ts`,
  `src/render/code-highlight.ts`, `src/render/offline-reader.ts`;
- independent checks in `src/verify/markdown-fidelity-verifier.ts`,
  `src/verify/docx-package-verifier.ts`,
  `src/verify/core-source-output-verifier.ts`;
- tests: canonical-markdown, structural-docx, human-readable-path,
  raw-normalized-baseline, fidelity-events, markdown/docx/core verifier
  suites, redacted-share-reader, round8 pipeline, round9 corpus goldens,
  round10 docx-formatting, T050 semantic visual.

The Google Drive registry and task graph contain 198 stable requirements with
one primary task per requirement. The graph assigns REQ-OUT-027 to T034, and
`qualification/t055-requirement-closure-snapshot.json` records the verified
canonical revisions. T055 convergence and requirement evidence for the final
candidate remain pending.
