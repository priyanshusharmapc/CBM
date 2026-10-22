# Completion-driven execution and SOL boundary

This development program is **completion-driven**, not paced by intermediate clock targets.

There are no scheduled time boxes for:
- canonical foundation/reconciliation;
- functional E2E;
- defect repair;
- resilience/completeness work;
- ordinary regression/validation.

Work moves according to:
1. dependency;
2. severity;
3. blocker impact;
4. evidence value;
5. risk reduction;
6. ability to unlock downstream E2E;
7. efficient use of the currently available approved provider/model.

If a stage needs longer, continue it. If it finishes early, immediately move to the next highest-value work. Do not rush or idle to satisfy an intermediate clock.

## Normal execution before the SOL boundary

- Persistent parent: `xai/grok-4.7` Medium.
- Primary execution: `openai/gpt-5.6-luna-fast` High/Extra High.
- Ordinary product escalation: fresh `xai/grok-4.7` High, then `openai/gpt-5.6-sol` High when unresolved/architectural.
- Orchestration/tooling/MCP/capability failure: after two bounded Luna failures on the same blocker without objective major progress, route directly to fresh `openai/gpt-5.6-sol` High as defined in `CONTROL\MODEL_ROUTING.md`.
- Browser work may begin only after the exact worker passes the browser capability handshake.
- Same-blocker retries are governed by the blocker retry budget in `CONTROL\MODEL_ROUTING.md`.

## Mandatory SOL transition

At **01:30 IST on 2026-10-23**:

- do not begin another long browser/export/feedback-bound task;
- finish only the smallest safe closure/persistence for any active transaction;
- release browser ownership where appropriate;
- switch premium reasoning work deliberately to `openai/gpt-5.6-sol`;
- prefer Extra High where useful for dense whole-system reasoning;
- use the remaining SOL window productively rather than waiting on external execution.

Priority:
- architecture/invariants;
- concurrency/races;
- Stop/Resume/retry/recovery state machines;
- SQLite/archive transaction integrity;
- revision/current-pointer/anti-downgrade correctness;
- corruption/data-loss risk;
- browser/ChatGPT DOM fragility;
- privacy/security/data retention;
- large-history/performance/memory behavior;
- test quality / false greens / weak assertions / stale fixtures;
- dead code / duplicated logic / technical debt;
- exact 197-requirement -> implementation -> test -> current evidence reconciliation.

Persist each audit under `analysis\` with findings separated into:
- confirmed defect;
- plausible defect requiring runtime falsification;
- missing evidence;
- architecture improvement;
- test improvement;
- cleanup/debt;
- adequately proven behavior.

## Hard stop

At **02:35 IST on 2026-10-23**:

- do not start another substantive task;
- persist the smallest safe completion/cleanup for the active bounded task;
- release owned browser/writer resources where appropriate;
- record Git/candidate/provider/sprint/requirement state;
- persist all SOL analysis;
- write a ranked continuation backlog;
- reconcile `.development-observer\CURRENT_STATE.json` and human-readable projections;
- leave the project resumable without chat history.

## Quota principle

Work completion outranks raw quota consumption.

Before 01:30, use SOL only where routing policy justifies it.

From 01:30 to 02:35, deliberately convert available SOL capacity into durable high-value analysis.
