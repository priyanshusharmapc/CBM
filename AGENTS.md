# AI Agent Operating Contract

> **Development checkpoint** — Before planning or dispatch, run `python orchestration-schemas/profile.py --brief`. Read the [active selector](orchestration-schemas/active.json), its vN.json, [orchestration rules](orchestration-schemas/README.md) and [release guide](orchestration-schemas/RELEASE_GUIDE.md). This is a development checkpoint. Previous release approvals do not transfer.

> **Coordinator reminders** — Use the [Kiro permission loop](orchestration-schemas/README.md#kiro-permission-loop) immediately after dispatch and verify every response on the originating terminal. For authorized live tests, [Orca Default already has a signed-in ChatGPT account and Violentmonkey according to the owner](orchestration-schemas/RELEASE_GUIDE.md#existing-orca-browser-and-native-folder-recovery). Verify the live profile and build before acting. Keep routine tests synthetic.

This file is the first repository document an AI coding agent should read.

## 1. Authority hierarchy

The project uses split authority:

1. **Google Drive canonical specification/governance**
   - product intent;
   - 207 accepted stable requirements (the historical 198-ID baseline plus nine owner-approved Output Set v2 requirements, REQ-OUT-028–036);
   - Specify, Clarify, Plan, Checklist, future Tasks and Analyze;
   - architecture decisions and validation evidence.

2. **GitHub canonical implementation**
   - source code;
   - tests;
   - build configuration;
   - implementation-specific ADRs;
   - PR and issue history;
   - release artifacts.

If repository prose conflicts with the canonical Drive specification, stop and reconcile the conflict. Do not silently choose GitHub text over a stable requirement.

## 2. Current lifecycle gate

Current state:

- Specify: COMPLETE
- Clarify: COMPLETE
- Plan: COMPLETE and independently re-audited
- Checklist: COMPLETE / PASS, 40/40
- Tasks: COMPLETE, 57 tasks with 207/207 primary requirement coverage
- Analyze: COMPLETE / PASS
- Implementation: **`LIVE_BACKUP_RESTORATION_IN_PROGRESS`** under OWNER DIRECTIVE Drive ID `1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w`. The remediation stack now contains the signed-in client, live-first Full Export / Incremental Sync / Current Thread wiring, PS-grade UI/UX, and mocked acceptance. Historical 57/57 and T055 evidence remains audit history, and READY is invalid until the owner-authorized exact-build signed-in qualification passes.

The completed reviewer-owned Checklist is Drive ID:

`11KRrhcYLTOcmOVHe4SMWttB0brbiBnBR5-GINbHIqLg`

Tasks Drive ID:

`1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg`

Analyze Drive ID:

`16uolbVauBEik2Y0vDiLUrV0mo27lKBcRh53yKnOftuY`

Analyze passed. The canonical Google Drive registry and 57-task graph cover 207 accepted stable requirements with exactly one primary task per requirement. This includes REQ-OUT-027 assigned to T034 and the owner-approved REQ-OUT-028–036 Output Set v2 additions. The OWNER DIRECTIVE reopens product readiness. Current source-of-truth status is `LIVE_BACKUP_RESTORATION_IN_PROGRESS`: the PS-style signed-in client and UI/UX remediation are implemented on the owner-directive stack, the greenfield archive/verification strengths are preserved, and READY remains withheld until the owner-authorized exact-build live path is proven.

Historical task implementation record follows. T001 initialized the source/build/test baseline. T002 materialized the deterministic self-describing Archive System contract generator. T003 implemented path/producer/browser-state-independent canonical identities. T004 implemented pure archive hierarchy/path planning. T005 implemented true-collision classification and safe Version N allocation. T056 implemented the capability-gated local filesystem adapter and verified safe-replace/recovery evidence. T011 implemented the canonical SQLite Archive Index. T006 implemented guarded per-conversation transaction promotion and deterministic recovery. T007 completed persistent revision/increment/repair/rejection evidence and distinct accounting metrics under REQ-DATA-011 and REQ-DATA-012 through PR #12. T008 completed three-accepted-Raw retention and delayed pruning for REQ-DATA-013 and REQ-TEST-020 through PR #14. T009 completed immutable attachment identity and physical byte-store behavior for REQ-DATA-014, REQ-INT-011, and REQ-TEST-022 through PR #16. T010 completed optional bounded-memory Zip64/split-volume packaging for REQ-ARCH-016, REQ-INT-008, and REQ-INT-012 through PR #18. T012 completed revision-bound R0-R4 semantic work state for REQ-SEM-001 through REQ-SEM-007 through PR #20. T013 completed external-harness read/write interoperability for REQ-INT-002, REQ-HAR-003, REQ-HAR-004, and REQ-TEST-008 through PR #22. T014 completed supported archive scope and inventory reconciliation for REQ-DATA-001 through REQ-DATA-006 through PR #25. T015 completed typed normalized rich-content modeling for REQ-DATA-007 through REQ-DATA-010 and REQ-INGEST-005 through REQ-INGEST-006 through PR #27. T016 completed official OpenAI export ingestion for REQ-INGEST-001 and REQ-TEST-012 through PR #29. T017 completed source trust classification and manual/DOM recovery admission for REQ-INGEST-002, REQ-INGEST-003, and REQ-REC-005 through PR #31. T018 completed deterministic incremental comparison and anti-downgrade for REQ-ARCH-007, REQ-ARCH-008, REQ-INGEST-004, REQ-INGEST-009, and REQ-INGEST-010 through PR #33. T019 completed pagination progress and termination proofs for REQ-INGEST-007 through PR #35. T020 completed the durable HTTP-5xx/problem registry for REQ-REC-001 through REQ-REC-004 through PR #37. T021 completed shared Full Export, Incremental Sync, Current Thread, and Recovery orchestration for REQ-PROD-001 through REQ-PROD-004 through PR #39. T057 completed the bounded off-main-thread local processing layer through PR #41 with secondary traceability to REQ-API-002, REQ-UI-002, REQ-TEST-004, and REQ-RSCH-004. T022 completed manual Resume and no-automatic-restart behavior for REQ-PROD-005, REQ-API-009, and REQ-API-010 through PR #43. T023 completed central request admission and conservative concurrency for REQ-API-001 and REQ-API-002 through PR #45. T027 completed settings integrity and runtime binding for REQ-SET-001, REQ-SET-002, and REQ-TEST-007 through PR #47. T024 completed scheduler-native pacing, deterministic jitter, adaptive slowdown, and finite phase timeouts for REQ-API-003 and REQ-API-005 through PR #49. T025 completed Retry-After/global-cooldown and bounded retry/deferred-5xx policy for REQ-API-004, REQ-API-006, and REQ-API-007 through PR #51. T026 completed the live-acquisition compliance and personal-account boundary for REQ-API-008, REQ-SEC-002, and REQ-TEST-005 through PR #53. T028 completed forensic logging core and logger health for REQ-LOG-001 through REQ-LOG-007 through PR #55. T029 completed privacy redaction and sanitized troubleshooting/share diagnostics for REQ-LOG-008, REQ-SEC-001, REQ-SEC-003, and REQ-SEC-005 through PR #57. T031 completed the raw/normalized output baseline, branch preservation, and SHA-256 record metadata for REQ-OUT-001, REQ-OUT-002, REQ-OUT-005, REQ-OUT-006, and REQ-OUT-008 through PR #59. T032 completed the project-owned canonical Markdown serializer for REQ-OUT-003, REQ-OUT-010, REQ-OUT-011, and REQ-OUT-013 through PR #61. It writes Conversation.md and Conversation - Full Fidelity.md. T033 completed Conversation.docx and Conversation - Full Fidelity.docx through PR #63 with dolanmiu/docx 9.8.1 (MIT) as direct structural OOXML, not HTML and not an HTML conversion. T034 completed one shared active-path projection for Markdown and DOCX through PR #65, with message and exchange numbers, a full Prompt Index that is not truncated, and source timestamps only when present. Absent timestamps are not fabricated. T035 completed shared Deep Research and full-fidelity event projection through PR #67. Standard and Full Fidelity share one event projection; Full Fidelity adds activity regions and auxiliary events in source order while standard keeps the T032 auxiliary suppression. No HTML, no fabricated timestamps, and no private chain-of-thought are included. No T040 independent DOCX verifier and no T039 independent Markdown verifier are included. T036 completed optional derived Redacted Share Copy and Offline Reader generation through PR #69. The share copy and reader are derived and non-canonical. Reader v1 is read-only. Redaction is heuristic and incomplete. Neither output upgrades canonical completeness or authorizes live acquisition. T038 completed the independent core source/output verifier through PR #71. The verifier does not import render modules, recomputes SHA-256, and ignores producer verificationStatus. T030 completed the multi-axis completion evaluator through PR #73. Source/content, asset, output, verifier, logger, problem, transaction, and index states stay separate. Pending, retry, partial, missing-asset, and logger-failed runs cannot become clean complete. T039 completed the independent Markdown fidelity verifier through PR #75. It parses canonical Markdown with the pinned unified/remark-parse + remark-gfm packages and compares that tree to normalized evidence. It does not import the Markdown producer. T030 can record a supplied T039 result and still does not claim T040. T040 completed the independent DOCX package verifier through PR #77. It inspects OOXML packages with pinned zip.js, semantic text and tables with mammoth, and rendered text with docx-preview. It does not import the DOCX producer or `src/render/structural-docx.ts`. LibreOffice and Google Docs were not executed and are not claimed. T030 can record a supplied T040 result and still does not inspect DOCX packages. Those T037/T041 statements describe an earlier historical checkpoint and are no longer current lifecycle status. Both tasks were later implemented and historically accepted. Historical T026/T055 live-blocking language is superseded by the OWNER DIRECTIVE; signed-in live backup is now mandatory reopened work.

## 3. Required read order

Before substantive work:

1. `README.md`
2. `STATUS.md`
3. `docs/DRIVE_GITHUB_AUTHORITY.md`
4. `docs/DEVELOPMENT_LIFECYCLE.md`
5. `docs/ARCHITECTURE.md`
6. `docs/REQUIREMENT_TRACEABILITY.md`
7. relevant issue/PR and implementation ADRs
8. current Google Drive lifecycle/control documents

## 4. Observe before mutation

Before editing:

- inspect the current branch and commit;
- inspect relevant files;
- check for open PRs/issues touching the same area;
- identify whether a human or another agent changed the target since planning;
- preserve unexplained changes;
- prefer the smallest reversible mutation.

Never overwrite repository state because it differs from remembered chat context.

## 5. Requirement discipline

Every implementation task must trace back to one or more stable `REQ-*` requirements.

If a task exposes:

- missing product behavior;
- contradictory requirements;
- unmeasurable acceptance criteria;
- new product scope;
- unclear compliance behavior;

do not resolve it only in code. Reopen the owning Drive Specify/Clarify authority.

Implementation-specific choices may be recorded in repository ADRs if they remain subordinate to the product baseline.

## 6. Safety boundaries

Never:

- commit secrets, cookies, tokens, signed URLs, personal exports, or private conversation bodies as fixtures;
- use the user's personal ChatGPT account for destructive qualification;
- use a personal session in automated/default CI; owner-authorized manual qualification is allowed only when explicitly requested;
- bypass authentication, CAPTCHA, rate limits, anti-abuse controls, or other protective measures;
- perform silent background live acquisition without an explicit foreground user Run or Resume action;
- collapse multiple logical assets merely because bytes match;
- make an LLM responsible for deterministic archive acceptance or replacement safety;
- rewrite Git history to hide failed experiments without explicit human authorization.

## 7. Testing discipline

Tests must prove behavior, not mirror implementation.

Future implementation work must preserve:

- independent renderer verification;
- crash/recovery tests;
- anti-downgrade tests;
- per-conversation commit isolation;
- official-export/manual-ingestion tests;
- Suite A synthetic browser qualification;
- Suite B real browser/userscript-manager qualification;
- visual QA for UI and human-readable outputs;
- privacy and troubleshooting-bundle redaction tests.

## 8. Persistence and handoff

After meaningful implementation work:

- update affected repository documentation;
- update `STATUS.md` if lifecycle/runtime state changed;
- record implementation decisions in `docs/adr/` when durable;
- link PRs/issues to stable `REQ-*` IDs;
- persist material lifecycle or architecture consequences back to Google Drive;
- leave the next action explicit.

Do not depend on chat history for critical continuity.

### Remote-adapter persistence mode

When the repository is operated only through the remote GitHub connector and no real local checkout path exists, do not synthesize a fake `.development-observer/CURRENT_STATE.json` root/hash. Persist continuity through this file, `STATUS.md`, ADRs, Git/PR/CI evidence, and the canonical Drive control documents. Initialize the canonical `.development-observer/` machine state when an actual local checkout is available and its resolved root can be fingerprinted truthfully.

## 9. Git workflow

Default workflow after implementation is authorized:

- branch from current default branch;
- one coherent objective per branch;
- descriptive commits;
- PR with requirement IDs, tests, risk, rollback and evidence;
- no direct main mutation for substantial production changes unless explicitly authorized.

Repository bootstrap/foundation changes may be handled as a single dedicated PR.

## 10. No false completion

Do not mark:

- a requirement satisfied because code exists;
- a test passed because it was planned;
- a future task or Analyze finding complete merely because it was generated;
- a release ready because CI is green alone.

Completion requires the evidence defined by the governing specification and lifecycle stage.
