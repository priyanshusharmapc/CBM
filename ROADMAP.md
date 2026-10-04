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

- 54/57 tasks accepted-complete.
- T033, T038, T040, and T030 were reopened by the 2026-10-04 integrity audit and are now repaired, merged, and revalidated through PRs #80-#83.
- T037, T041-T047, T050-T054 are accepted-complete. T050 closed through PR #113 / corrected CI `37225630563` / merge `ae648149242d52a8e24645285095a54e727a1f8a`. T048, T049, and T055 remain.
- T052 and T053 are accepted-complete.
- Primary next implementation: T048 Suite B real browser/userscript-manager qualification, followed by T049 release/cross-reader evidence and final T055 convergence.
- Stable requirement baseline remains 197 unique REQ-* definitions with 0 changes.
- Live automated/programmatic ChatGPT acquisition remains disabled.
- Detailed audit: `docs/T040_RECONCILIATION_AUDIT.md`.

### Verify
Run deterministic, integration, crash/recovery, Suite A, Suite B, output-fidelity and visual QA gates.

### Release
Produce a private internal release first. Public/open-source decisions, if ever desired, are separate governance decisions.

- T052 is COMPLETE through PR #99 / CI `37213082579` / merge `c650d7684f9031733a88ad643904fcda3cea7105`.
