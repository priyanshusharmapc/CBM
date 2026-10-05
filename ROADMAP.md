# Roadmap

This roadmap describes lifecycle progression, not delivery dates.

## Completed

### Specify
- Canonical product architecture reconciled.
- 197 stable requirements frozen.
- Cross-document consistency verified.

### Clarify
- Structured ambiguity scan completed.
- 0 formal questions required.
- 0 product-intent changes.

### Plan
- Technical context resolved.
- Constitution checks passed.
- Phase 0 targeted research completed.
- Phase 1 data model completed.
- Four interface contracts completed.
- Quickstart and planned command surface completed.
- Independent Plan Completion Audit passed.

### Checklist
- 40/40 requirements-quality criteria reviewed and satisfied.
- CHK008 repaired by defining deterministic candidate-class boundaries.
- CHK037 repaired by adding dependency-change revalidation rules.
- 0 stable requirement changes.

### Tasks
- 57 unique implementation tasks completed as a persistent task graph.
- 197/197 stable requirements have exactly one primary task.
- 0 unknown dependencies and 0 dependency cycles.

### Analyze
- COMPLETE / PASS.
- Four cross-artifact findings repaired before implementation authorization.
- 0 stable requirement changes.

## Active

### Implement

Audited current state after the T040 checkpoint:

- Historical ledger reached 57/57 accepted-complete before the later production-entrypoint audit; T043/T044/T045/T055 acceptance is now under reconciliation.
- T033, T038, T040, and T030 were reopened by the 2026-10-04 integrity audit and are now repaired, merged, and revalidated through PRs #80-#83.
- All 57 tasks are accepted-complete. T055 closed through PR #119 / corrected CI `37238072360` / production merge `a035a9c3a448e22337e80742e6cdb877576f5b77`.
- T052 and T053 are accepted-complete.
- Mandatory remediation is active: production bootstrap/runtime composition, real workflow controls for supported local/manual paths, built-userscript production-entrypoint qualification, strengthened convergence evidence, and exact-source requalification.
- Stable requirement baseline remains 197 unique REQ-* definitions with 0 changes.
- Live automated/programmatic ChatGPT acquisition remains disabled.
- Detailed audit: `docs/T040_RECONCILIATION_AUDIT.md`.

### Verify
Run deterministic, integration, crash/recovery, Suite A, Suite B, output-fidelity and visual QA gates.

### Release
Produce a private internal release first. Public/open-source decisions, if ever desired, are separate governance decisions.

- T052 is COMPLETE through PR #99 / CI `37213082579` / merge `c650d7684f9031733a88ad643904fcda3cea7105`.


### Post-convergence hardening closure

- Failure-first production hardening completed through PRs #121, #123, #124, #125, and #126.
- Confirmed defects in archive lease coordination, UI/persistence failure containment, local worker recovery, SQLite worker failure/order semantics, canonical reserved-key handling, and qualification freshness were repaired with permanent regression coverage.
- Final production hardening source: `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`.
- Exact-main CI `37252169155`: SUCCESS across 68 unit/contract files / 423 tests, Suite A 13/13, semantic visual 3/3, rendered Chromium 17/17, real-manager Suite B, LibreOffice cross-reader, T054 support+release FRESH, T049 exact-source verification, scaffold/no-network, and T055 convergence.
- Final open GitHub issue query: 0 open issues.
- 57/57 task closure and 197/197 stable-requirement coverage remain unchanged.
- The hardening fixes remain accepted, but a later production-entrypoint audit reopened integration reconciliation. Do not restore release-ready status until the shipped userscript itself passes the new production-entrypoint and strengthened convergence gates.
