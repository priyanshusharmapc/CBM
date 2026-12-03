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

### Phase 1 — Output Set v2 and qualification

The 3.1.0 source includes the five-output set, attachment naming, byte-exact
live Raw, the Normalized envelope, versioned refresh, the archive-level Reader
and independent output checks. The [release notes](CHANGELOG.md#310--qualification-pending)
describe the integrated scope. The amended baseline covers 207 requirements
through 57 tasks.

Final G-OUT, G-READER-SCALE, LibreOffice G-VQA, T048, T049, T054 and T055 remain
open, along with two-checkout reproduction, package assembly and
canonical-lineage proof. Fresh signed-in qualification and ADR-0043 owner
acceptance must bind to the exact build. Publication requires separate owner
approval.

### Phase 2 — product and operational quality

Proceed after the verified Phase 1 checkpoint (CP1). Reconcile specifications
with the implementation and address gaps. Improve UI and wording, log
retention, runtime performance and bundle size, source structure including
the production entrypoint, persistent archive-folder reconnection and the
generated Archive System documentation. Run the Phase 2 checks and
requalification at CP2.

## Historical implementation checkpoints

The planning numbers above and the following acceptance record refer to
earlier baselines.

### Post-convergence hardening closure

- Failure-first production hardening completed through PRs #121, #123, #124, #125, and #126.
- Confirmed defects in archive lease coordination, UI/persistence failure containment, local worker recovery, SQLite worker failure/order semantics, canonical reserved-key handling, and qualification freshness were repaired with permanent regression coverage.
- Final production hardening source: `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`.
- Exact-main CI `37252169155`: SUCCESS across 68 unit/contract files / 423 tests, Suite A 13/13, semantic visual 3/3, rendered Chromium 17/17, real-manager Suite B, LibreOffice cross-reader, T054 support+release FRESH, T049 exact-source verification, scaffold/no-network, and T055 convergence.
- Final open GitHub issue query: 0 open issues.
- 57/57 task closure and 197/197 stable-requirement coverage remain unchanged.
- The hardening fixes remain accepted, but a later production-entrypoint audit reopened integration reconciliation. Do not restore release-ready status until the shipped userscript itself passes the new production-entrypoint and strengthened convergence gates.
