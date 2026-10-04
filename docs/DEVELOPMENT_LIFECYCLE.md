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
- Implement: in progress; 53/57 accepted-complete; T051 representative corpus intake merged and validated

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

Tasks and Analyze have passed. T047 closed the synthetic/local Suite A gate through PR #106 / corrected CI `37215901569` / merge `75a21843dc2cfa3891184b6445d0d67d31dd28d3`: seeded API/property/fuzz/mutation/crash/scale tests, permanent MASTER regressions, direct-injection SPA qualification, and a largest passing scale tier of 10,000. T054 closed through PR #108 / corrected CI `37222536862` / merge `adfa1ce348b4de500a2a8128b44be45c563f61eb`. T051 closed through PR #111 / CI `37222980086` / merge `59407f5a05755eabcdf9b054050030b0619ab933`. T050 is next, followed by T048/T049/T055.
