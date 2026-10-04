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
- Implement: in progress; 43/57 accepted-complete; T037 and T041 merged and validated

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

Tasks and Analyze have passed. The integrity-repair chain is closed. T037 then implemented source-bound full derivative regeneration and atomic authority handoff through PR #85, corrected CI `37207584897`, merged at `dbf34eb5239750532ed4a266637597c93f771a4c`. T041 is complete through PR #87. T042 is the primary next task; T047, T052, and T053 are also dependency-ready.
