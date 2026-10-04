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
- Implement: in progress; 55/57 accepted-complete; T048 real browser/userscript-manager Suite B merged and validated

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

Tasks and Analyze have passed. T050 completed recursive semantic-plus-rendered visual qualification through PR #113 / corrected CI `37225630563`. T048 then exercised the exact packaged candidate through Chromium 153 + actual Violentmonkey 2.49.0 under an isolated persistent profile and synthetic/local ChatGPT target; PR #115 CI `37226057347` passed 67 unit/contract files / 396 tests, 13 Suite A, 3 semantic visual, 14 browser-rendered cases, real-manager Suite B, T054 FRESH, and scaffold/no-network verification. Production merge is `66eb723f36075458b414141cf5efa549385d4b4a`. T049 is primary next, then T055.
