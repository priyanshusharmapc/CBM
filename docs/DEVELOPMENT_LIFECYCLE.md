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
- Implement: in progress; 41/57 accepted-complete; T033, T038, T040, and T030 integrity repairs merged and revalidated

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

Tasks and Analyze have passed. The 2026-10-04 code-integrity audit reopened T033, T038, T040, and T030; PRs #80-#83 repaired and revalidated all four. The combined repaired implementation checkpoint is `120aa2c47f360f24cb9af273f08de893888d21bf`. T037, T041, T042, T047, T052, and T053 are dependency-ready. See `T040_RECONCILIATION_AUDIT.md`.
