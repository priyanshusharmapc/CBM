# Timed execution phases

All times are IST and are operating targets, not reasons to abandon an active safe transaction.

## Phase 1 - Canonical foundation
**2026-10-22 ~11:30 to ~15:30**
- `xai/grok-4.7` Medium is parent.
- `openai/gpt-6-luna` High performs file/toolchain/build/test setup.
- `openai/gpt-6-luna` Extra High handles source reconstruction or non-trivial implementation.
- `openai/gpt-6.1-sol` High is used only if provenance/architecture ambiguity genuinely requires it.
- Exit: exact source baseline, Git checkpoint, correct VS Code root, provider/browser readiness, first live sprint queued.

## Phase 2 - Functional E2E development
**~15:30 to ~20:30**
- `openai/gpt-6-luna` High/Extra High dominates execution.
- Real user journey: install -> launcher -> manager -> destination -> scan -> selection -> projects/sources -> run -> review -> archive.
- Full Export, Incremental Sync, Current Thread, Recovery.
- Every defect becomes a bounded fresh-context sprint with regression -> fix -> focused validation -> realistic validation -> broader regression -> commit/push.
- `xai/grok-4.7` High is first escalation; `openai/gpt-6.1-sol` High only when justified.

## Phase 3 - Resilience and completeness
**~20:30 to 01:30 on 2026-10-23**
- `openai/gpt-6-luna` Extra High leads difficult browser/runtime work.
- Test interruption, reload, explicit Resume, Stop, retry/deferred failures, corrupted/missing index, recovery, pagination, attachments, re-sync, projects/sources, Unicode, large histories, transaction cleanup, output fidelity, and SQLite/archive consistency.
- `openai/gpt-6.1-sol` High/Extra High is justified for state-machine, concurrency, data-integrity, and corruption-risk work.

## Phase 4 - SOL deep-compute saturation
**01:30 to 02:35 IST on 2026-10-23**
- Explicitly switch the premium reasoning lane to `openai/gpt-6.1-sol` for very detailed work.
- Prefer Extra High for whole-codebase reasoning.
- Avoid long Playwright waits, long exports, and feedback-bound work.
- Produce architecture, concurrency/state-machine, SQLite/archive integrity, browser fragility, security/privacy, performance/scaling, test-quality, dead-code/technical-debt, and 197-requirement reconciliation audits.
- Persist a ranked post-02:35 backlog for subsequent `xai/grok-4.7`-led execution.

## Quota principle
Work completion outranks quota consumption. Quota is consumed where it creates the most durable value.
