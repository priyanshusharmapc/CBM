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
- Implement: complete; 57/57 accepted-complete; the corrected source is built as
  candidate A5 and its root-owned automated qualification chain has passed.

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

Tasks and Analyze passed and implementation remains complete. The current
candidate is version `3.0.0`, build `3.0.0+src.b551d8563a70`, bundle SHA-256
`a5d554275be2ad39714cab502cfa10c12b41852036a1f100663814f3e9d87e28`,
8,760,723 bytes, with full `src/` digest
`b551d8563a70fea33594052b1f4135097836c5aa7a51af690c820340c5251f13`. Its
T054 fingerprint is distinct:
`38c279cf10b2c41122780bb703e6cbc1f7340967e38bcdc7e60bdeaf882fb826`.

The root-owned `runtime/evidence/one-pass-ci-capture-001/full-automated-chain.json`
records `qualified: true` and tail exit 0; its continuation ledger records 14/14
tail stages PASS. Exactly one `npm run ci` invocation is recorded. The initial
collector exit 86 and `CI_NOT_QUALIFIED` attempt result remain preserved; the
capture repair corrected the inventory interpretation without rewriting that
original record. The restored unit receipt records 1,126/1,126 assertions
passed, including G01 and G02. T049 passed its automated LibreOffice
cross-reader gate for Standard and Full Fidelity DOCX, T054 support and release
evidence are FRESH, and T055 automated convergence passed.

G01 source-stage evidence covers the bounded refused-Project-Source token and
persisted `reviewNotes` contract; G02 source-stage evidence covers recovery of
archive flags from hash-bound canonical Raw and SQLite scalar encoding. Their
reports are `evidence/sprint-records/G01-REPORT-PERSISTENCE-FIX-001.md` and
`evidence/sprint-records/G02-ARCHIVE-FLAG-REBUILD-FIX-001.md`. These source-stage
proofs and the automated chain do not establish live or public-release
readiness. T055 convergence is not public-release authorization.

The enabled Abhi/Profile 1 script remains the proven historical `455BE99A`
candidate (`3.0.0+src.5c4d098cfb36`, 8,707,611 bytes), not A5. Exact-candidate
installation, live E2E including the native picker, resilience, and review of
actual current-candidate output remain pending; Google Docs has not been
executed. E4 remains NOT PROVEN and current-candidate E4 work is pending. Final
state remains `LIVE_BACKUP_RESTORATION_IN_PROGRESS`; owner qualification is
`PENDING_OWNER_QUALIFICATION` and public release is not authorized. Only
AUD-016 and final governance/sign-off are owner-only after the remaining
agent-owned gates close.


## Historical candidate H hardening checkpoint (provenance)

After T055, the repository underwent an additional failure-first hardening campaign without reopening the frozen requirement/task graph. PRs #121, #123, #124, #125, and #126 repaired reproduced defects across concurrency, persistence, UI errors, Worker recovery, SQLite worker lifecycle/order, JSON evidence preservation, and qualification freshness.

Final production hardening commit `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74` passed exact-main CI `37252169155` with 68 unit/contract files / 423 tests and the complete Suite A, visual, browser, real-manager Suite B, LibreOffice cross-reader, T054, T049, scaffold/no-network, and T055 chain.

At this historical H checkpoint, lifecycle state was implementation complete
with H-bound automated qualification, while live backup restoration,
resilience, output, and final convergence remained open. That H evidence is
provenance only and does not replace the current A5 evidence and open gates
summarized above. Public release and live automated/programmatic acquisition
remain separately governed.
