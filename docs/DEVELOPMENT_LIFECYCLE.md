# Development Lifecycle

## Gate order

```text
Specify
  -> Clarify
  -> Plan
  -> Checklist
  -> Tasks
  -> Analyze
  -> Implement
  -> Verify
  -> Release
```

## Current state

- Specify: complete
- Clarify: complete
- Plan: complete and independently audited
- Checklist: complete / pass, 40/40
- Tasks: complete, 57 tasks with 197/197 primary requirement coverage
- Analyze: complete / pass
- Implement: complete; 57/57 accepted-complete; T055 final convergence merged and validated

## Why the gates matter

### Specify
Defines durable product behavior and stable requirement identities.

### Clarify
Resolves material product ambiguity.

### Plan
Chooses subordinate implementation architecture and produces research/data-model/contracts/quickstart artifacts.

### Checklist
Reviews the **quality of the requirements writing**. It does not test implementation.

Checklist items remain reviewer-owned and are not auto-checked. The completed project Checklist passed 40/40 after repairing CHK008 and CHK037.

### Tasks
Creates dependency-ordered executable work with `REQ-*` traceability.

### Analyze
Cross-checks Constitution, Specify, Clarify, Plan, Checklist and Tasks for omissions/conflicts before code begins.

### Implement
Initializes and changes production source.

## Reopening an earlier stage

If a later stage discovers a genuine product ambiguity or requirement contradiction, reopen the owning earlier artifact. Do not hide product changes inside code or tasks.

## Current source gate

This repository may contain documentation and governance foundations now.

Tasks and Analyze passed, implementation completed, and T055 final convergence closed the lifecycle fixpoint. T055 PR #119 preserved failed CI `37237900468`, repaired the T049 release-test inventory omission, and passed corrected CI `37238072360` on head `093f7cc85f26a58cff0d1d7ff12ea17113c90277`. The corrected chain passed 67 unit/contract files / 396 tests, 13 Suite A, 3 semantic visual, 14 rendered browser cases, real-manager Suite B, LibreOffice cross-reader, T054 support/release FRESH, T049 evidence verification, scaffold/no-network, T055 convergence and 4/4 T055 report tests. Production merge: `a035a9c3a448e22337e80742e6cdb877576f5b77`. Final state: 57/57 tasks, 197/197 requirements, PRIVATE_INTERNAL_RELEASE_READY, public release not authorized.


## Post-convergence hardening checkpoint

After T055, the repository underwent an additional failure-first hardening campaign without reopening the frozen requirement/task graph. PRs #121, #123, #124, #125, and #126 repaired reproduced defects across concurrency, persistence, UI errors, Worker recovery, SQLite worker lifecycle/order, JSON evidence preservation, and qualification freshness.

Final production hardening commit `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74` passed exact-main CI `37252169155` with 68 unit/contract files / 423 tests and the complete Suite A, visual, browser, real-manager Suite B, LibreOffice cross-reader, T054, T049, scaffold/no-network, and T055 chain.

Lifecycle state remains implementation complete / PRIVATE_INTERNAL_RELEASE_READY. Public release and any live automated/programmatic acquisition remain separately governed.
