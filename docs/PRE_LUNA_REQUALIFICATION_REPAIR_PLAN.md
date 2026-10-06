# Pre-Luna Requalification Repair Plan

## Implementation status

**Implemented and repository-green as of 2026-10-07 IST.**

- validated product-code checkpoint: `84d1454d839bf31ba58d76181784a70cfa16e647`
- CI: **#823 GREEN** on that product-code checkpoint
- later edits to this plan are documentation-only; use PR #139's current-state block for the exact branch head
- typecheck: PASS
- unit/contract: **74/74 files, 453/453 tests PASS**
- Suite A: **13/13 PASS**
- T050 semantic visual: **3/3 PASS**
- rendered browser qualification: **22/22 PASS**
- T048 Suite B: PASS
- T049 LibreOffice cross-reader: PASS
- T054 support + release evidence: FRESH
- T055 convergence: PASS
- PR #139 remains open and unmerged
- remaining boundary: fresh Luna rerun on this exact head, then owner real signed-in archive qualification

### Closed in this implementation pass

- P1 safe run admission and terminal behavior: **DONE**
- P2 live inventory date metadata: **DONE**
- P3 T038 semantic evidence-coverage hardening: **DONE**
- P4 typography/readability completion: **DONE**
- P5 forensic-retention disclosure: **DONE**
- P6 repository revalidation: **DONE**

The next Luna run must not reuse the old `5917e1dd...` build. It must qualify a fresh build from PR #139's current reconciled head, whose product code contains checkpoint `84d1454d839bf31ba58d76181784a70cfa16e647` or later, and it must have access to a browser environment capable of invoking the real File System Access destination picker.

Target branch: `directive/pr7-ps-workflow-uiux`

Evidence basis:
- Luna qualification package for build `5917e1dd5b51f8844a33a55043b7ac284d766ecf`
- current branch head after the first post-Luna closure: `f5f2b08e1c56316e01825ac017036ddcc4afcdc9`
- Luna matrix: 498 cases, 72 PASS, 44 FAIL, 382 BLOCKED
- exact current-source reconciliation showing several Luna findings already repaired after its tested build, but four important product gaps remain open

## Objective

Eliminate every evidence-backed defect that can be repaired before the next real signed-in Luna qualification, strengthen regression coverage so CI catches the same classes of defects, and leave environment-only blockers clearly separated from product defects.

## Repair sequence

### P1 - Safe run admission and terminal behavior

1. Require an explicitly attached canonical archive before any backup or recovery run can start.
2. Keep workflow mode controls disabled until a destination is attached.
3. Keep **Run selected** disabled unless a destination is attached and at least one conversation is selected.
4. Add a second defensive preflight inside production execution so synthetic/programmatic activation cannot create a run when the destination is missing.
5. Record a structured operational activity event when a run is blocked by preflight.
6. Add browser regression coverage proving zero-selection/no-destination cannot create a run, cannot enter PREPARING, and cannot emit misleading telemetry.

### P2 - Live inventory date metadata

1. Preserve live conversation `update_time` / `create_time` from the signed-in inventory response.
2. Normalize provider epoch seconds or milliseconds into ISO timestamps.
3. Feed those timestamps into the Selection projection.
4. Keep `date unavailable` only when the provider truly supplied no usable timestamp.
5. Add unit and browser regression coverage.

### P3 - T038 evidence-coverage hardening

1. Keep T038 independent from the producer renderer.
2. Separate semantic source/output coverage from serialization-specific fidelity:
   - T038 verifies semantic evidence survives human-readable output.
   - T039 remains authoritative for Markdown parser/math/round-trip fidelity.
3. Normalize line-ending and whitespace differences for T038 evidence matching.
4. Compare Markdown source/output evidence after independent CommonMark-style backslash unescaping so producer escaping does not look like source omission.
5. Preserve strict message-ID, hash, record-manifest, identity, count, region, and completeness checks.
6. Add live-shaped multiline/Markdown/math evidence fixtures and a negative omission test.

### P4 - Typography/readability completion

Apply the owner's requested readability increase comprehensively, not only to four sampled surfaces.

Required minimum targets in the normal desktop layout:
- ordinary body/helper text: at least 12.5-13px
- tabs and primary controls: at least 13px / 12px respectively
- status and workflow labels: at least 10.5-11.5px
- telemetry labels/details: at least 10.5-11.5px
- Problems metadata/identity/badges: at least 10.5-11.5px
- Settings helper/control text: at least 11.5-12.5px
- live log text: at least 12.5px

Rebalance spacing where needed so the increased type uses the available panel area without clipping or horizontal overflow.

Expand rendered browser assertions to cover the surfaces Luna actually flagged, not only tab/helper/badge/body samples.

### P5 - Forensic retention disclosure

The implementation already has a seven-run visibility floor and retain-all/no-auto-pruning policy. Make that policy directly visible in Settings as well as Activity so it is discoverable during qualification.

### P6 - Revalidation

1. Run exact-head CI after each repair cluster.
2. Require the final exact-head gate to pass typecheck, all unit/contract tests, rendered browser qualification, build, T048/T049/T050, T054 evidence freshness, and T055 convergence.
3. Keep PR #139 open and unmerged.
4. Update PR #139, CURRENT STATE, and NEXT ACTIONS with the final exact head and the remaining boundary.
5. Do not mark environment blockers such as a browser surface without `showDirectoryPicker` as product failures.
6. Next Luna run must target the new exact head and a browser/computer-use environment capable of operating the real File System Access picker.

## Explicit non-goals before the next Luna run

- No merge of PR #139.
- No bypass of browser permissions, authentication, CAPTCHA, rate limiting, or anti-abuse controls.
- No mutation of an existing user archive for destructive qualification.
- No claim that live readiness is complete until the new exact head passes the real signed-in archive workflow.
