# Testing Strategy

This document describes the completed qualification system. After final T055 convergence, the post-convergence hardening campaign extended the regression baseline. Exact production-main CI `37252169155` at `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74` passed the full chain: 68 unit/contract files / 423 tests, 13 Suite A tests, 3 semantic visual tests, 17 Chromium rendered cases, real-manager T048 Suite B, real LibreOffice Writer Standard/Full Fidelity DOCX conversion, T054 support+release FRESH evidence, T049 exact-source evidence verification, scaffold/no-network, T055 convergence PASS, and 4/4 independent T055 report tests.

## Test principles

- prove observable behavior;
- preserve requirement traceability;
- separate generation from verification;
- use synthetic/local surfaces for ordinary development;
- never use the user's personal ChatGPT account for ordinary qualification;
- inject crashes/failures instead of assuming happy-path reliability.

T041 adds independent qualification that normalized unknown content cannot disappear silently, and that reader/share-copy identity and non-authority boundaries survive tampering. Optional output verification cannot upgrade canonical completeness.

T037 adds direct qualification that a changed accepted Raw fully regenerates all current canonical derivatives and verification/index bindings, that stale prior-Raw candidate bindings are rejected, and that the previous readable set remains authoritative until atomic promotion closure.

T042 adds synthetic sidebar DOM/viewport fixtures covering semantic launcher anchoring, fallback anchoring, fixed fallback, desktop/tablet/mobile geometry, and rejection of implausible overlay geometry. The manager preserves a visible left sidebar and keeps primary controls inside the available viewport.

T043 adds contradiction-focused projection tests that require displayed runtime state to reconcile with T030 completion/index/collision truth and T028 run identity/sequence; invalid count partitions and foreign-run log events fail rather than render.

T044 adds canonical selection tests across scope/status/project/search/date/group/Source/attachment dimensions plus real T016/T017 import diagnostics, invalid identity rejection, and PARTIAL-source visibility.

T045 adds real SQLite-backed visibility qualification plus generated reader/share fixtures: revision counters, Archive Index health, semantic queue/lag state, durable T030 report locators, derived reader/search/cache behavior, and visibly non-authoritative share copies are cross-checked against canonical sources.

T052 adds concurrent-writer regression coverage: serialized contenders, stale-base rejection before mutation, live-lease blocking, expired-lease takeover, and lease-loss detection before transactional promotion authorization.

T046 adds rendered Chromium qualification at 1920x1080, 1600x900, 1440x900, 1366x768, 1280x720, and 1024x768, with retained screenshots, keyboard/focus assertions, sidebar preservation, overflow containment, reduced-motion checks, live-region semantics, and contrast checks.

U5-A (ADR-0045) adds structured screen-reader announcement tests: a fake-clock unit suite for the announcement policy (`tests/unit/status-announcer.test.ts`) and two rendered T046 tests. They assert one visible workflow status slot, exactly one hidden polite announcer, `aria-live="off"` on the operational-state, live-log, nested live-log and session-activity regions, one announcement per major run phase, no per-object or per-log-event announcements, and a repeated announcement on the next run after idle.

T053 adds governance tests for immutable research records, provenance/license completeness, conflicting rewrite rejection, GPL/AGPL reuse authorization, and explicit stable-requirement promotion gates. T052 hardening additionally pins the canonical shared lease path, 120-second duration, 30-second renewal cadence, durable owner/run/nonce identity, stale-takeover provenance, and pre-promotion accepted-base CAS.

T047 makes the historical MASTER defect set permanent through a 17-entry machine-enforced registry, adds deterministic API and filesystem fault harnesses, seeded property/fuzz tests, mutation killers, crash/recovery matrices, five repeated deterministic cycles, direct-injection SPA/rebuild qualification, and 100/1k/5k/10k scale evidence.

T054 fingerprints archive-critical dependency versions, lock integrity, runtime constraints, build/runtime assets and qualification inputs. Support claims require fresh T046/T047 after drift; release claims require fresh T046/T047/T048/T050. Corrected CI `37222536862` produced FRESH support evidence with fingerprint `fde6899a550d6eb8d9dfedc211322e13c09551d88b4b1270c448fdf49352d86f`.

T051 adds isolated, sanitized representative fixtures from the read-only Google Drive LLM Conversations corpus. Provenance records source IDs/timestamps and the validator rejects private paths, emails, credentials/tokens, session/thread identifiers, network/executable material, undeclared files and role/count drift. PR #111 CI `37222980086` passed 66 files / 390 tests, 13 Suite A tests, 8 browser cases, and retained T054 FRESH status.

T050 recursively qualifies Standard/Full Fidelity Markdown and DOCX plus both T051 representative fixtures on two independent axes: T039/T040 semantic completeness and Chromium/docx-preview readability. Its adversarial fixture includes large Prompt Indexes, long prompts/responses, same-role sequences, timestamps, code, execution output, lists, tables, math, citations, Deep Research, assets, tool activity, artifacts, unknown/provider-exposed content and Unicode. Failed runs exposed and repaired math-inside-GFM-table rendering and multiline DOCX auxiliary verification before final acceptance.

T048 qualifies the packaged candidate through a real userscript manager rather than a manager simulator. The release claims Chromium + Violentmonkey 2.49.0 only because that exact pair passed isolated persistent-profile installation, manager confirmation/dashboard presence, packaged-script injection, reload reinjection and SPA lifecycle checks. Every other intended browser/manager row is explicitly NOT SUPPORTED for this release. The matrix and runner are included in T054 critical-asset fingerprints.

## Planned layers

### Unit
Pure deterministic transforms, identity, hashing, path sanitation, comparison rules, state machines.

### Property/model
Archive invariants, anti-downgrade properties, transaction transitions, revision retention.

### Contract
Filesystem transaction, external harness, ingestion/completeness, renderer/verifier boundaries.

### Integration
Archive tree + SQLite + renderers + verifiers.

### Crash/recovery
Fault injection at every transaction stage.

### Suite A
Synthetic/local ChatGPT-compatible browser surface.

Covers:
- large conversations;
- branches;
- Projects;
- assets;
- 429/5xx;
- cursor cycles;
- truncation;
- UI flows;
- output fidelity;
- visual QA.

### Suite B
Actual packaged userscript through every claimed browser/userscript-manager pair using isolated profiles and local/synthetic targets.

Support is capability-based. Script injection alone is not full-support proof.

### Visual QA
Rendered screenshots for:
- foreground UI;
- Standard DOCX;
- Full Fidelity DOCX;
- long/complex fixtures.

Source/CSS inspection alone is insufficient.

## Planned command surface

The completed Plan defines a future command interface including:

- `npm ci`
- `npm run typecheck`
- `npm run build`
- `npm test`
- `npm run test:unit`
- `npm run test:contract`
- `npm run test:integration`
- `npm run test:property`
- `npm run test:crash-recovery`
- `npm run test:conversion`
- `npm run test:suite-a`
- `npm run test:visual`
- `npm run package:userscript`
- `npm run verify:archive-fixtures`
- parameterized `npm run test:suite-b`

Some commands are already executable in the repository baseline; later Suite A/B, property/crash, visual, scale, and release-qualification commands remain task-owned until their corresponding implementation tasks land. The 2026-10-04 integrity audit identified regression gaps for supplementary Unicode, concurrent DOCX rendering/global-state leakage, complete assistant-prose DOCX fidelity, and mandatory T039/T040 completion gating. Those gaps now have permanent regression coverage through repair PRs #80-#83.


T049 adds exact-source release evidence, dependency/license inventory, a release-mode T054 freshness gate, and real LibreOffice Writer cross-reader conversion of both Standard and Full Fidelity adversarial DOCX. Google Docs compatibility is explicitly not executed/not claimed. T049 cannot authorize release; it only qualifies the candidate for T055 convergence.


T055 makes the final convergence gate executable: 197 unique requirements, 57 tasks, 197/197 exactly-one primary owners, all mandatory prerequisites, no recorded P0/P1 blocker, exact candidate release evidence, release-fresh dependency state, explicit support/limitation matrix, compliance boundaries, dependency evidence, and final report hash. Failed CI `37237900468` is retained; it exposed the missing release-test inventory and was repaired without weakening the gate.


## Post-convergence adversarial hardening

PR #121 extends the regression baseline with failure injection for archive writer leases, settings persistence/migration, import UI error containment, selection search/date interactions, request-scheduler disposal, local-worker disposal, and T054 policy/critical-asset drift. The corrected PR head CI `37244094459` passed 67 unit/contract files / 404 tests, Suite A 13/13, semantic visual 3/3, rendered Chromium 17/17, real-manager Suite B, LibreOffice cross-reader, T054 support+release FRESH, T049 release verification, scaffold/no-network, and T055 convergence. Failed runs remain part of the evidence trail. See `POST_CONVERGENCE_HARDENING_AUDIT.md`.


## Extended post-convergence failure matrix

Later hardening PRs added permanent coverage for:

- local Worker replacement-construction failure during cancellation and crash recovery;
- partial local worker-pool construction cleanup;
- failed SQLite replacement initialization preserving the last healthy database;
- transient SQLite runtime initialization retry;
- SQLite worker `error`/`messageerror` rejection of all pending client requests;
- SQLite response-type mismatch and client use-after-dispose;
- stateful SQLite worker request arrival-order serialization;
- literal reserved JSON keys such as `__proto__` across normalized source evidence, project metadata, official-export extras, forensic logging/privacy sanitation, T031 baseline merge, and T030 durable report canonicalization;
- machine-enforced T054 coverage for every runtime TypeScript source module and qualification/CI/build control file.

Failure-first evidence is retained in CI runs `37248922336`, `37249239451`, `37249781357`, `37250731716`, `37251330076`, and `37251647504`. Final exact-main CI `37252169155` passed all gates without weakening the acceptance criteria.
