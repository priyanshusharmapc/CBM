# Model Routing Policy

## Authority
This file is the single authority for CBM provider, model, reasoning, parent, worker-pool, and escalation assignment.

Use exact provider-qualified Kilo model IDs.

Current owner routing revision: 2026-10-26 SOL 6.1 parent / Luna 6 worker migration.

## Authoritative roles

| Role | Purpose | Provider | Exact Kilo model ID | Reasoning |
| --- | --- | --- | --- | --- |
| Parent | Persistent orchestrator, integrator, release-continuity owner | OpenAI | `openai/gpt-6.1` | Medium |
| Grunt worker pool | Normal bounded execution workers, up to four concurrent children | OpenAI | `openai/gpt-6-luna` | Max |
| Specialist escalation | First specialist attempt after one failed Luna 6 stable-blocker attempt | xAI | `xai/grok-4.7` | Extra High |
| Final escalation | Fresh final hard-blocker reasoning context | OpenAI | `openai/gpt-6.1` | Extra High |

Fast variants are prohibited.

Do not use `openrouter/*` unless the owner explicitly changes this policy.

Kilo runtime verification:
- SOL 6.1 resolves as `providerID=openai modelID=gpt-6.1`.
- Luna 6 resolves as `providerID=openai modelID=gpt-6-luna`.

## SOL 6.1 parent contract
`openai/gpt-6.1` Medium is the long-lived base model and persistent orchestrator.

The parent owns:
- recovery of current authority/state;
- prioritization and decomposition;
- maintenance of the worker pool;
- assignment of source/browser ownership;
- evaluation and integration of worker results;
- release-state reconciliation;
- escalation decisions;
- final requirement/evidence convergence.

The parent should stay context-efficient and should not become the default grunt worker when bounded independent tasks can be delegated.

It may execute small or orchestration-sensitive work directly when that is clearly faster or safer than delegation.

## Luna 6 grunt-worker contract
`openai/gpt-6-luna` Max is the normal execution worker.

Luna 6 workers handle:
- source inspection;
- bounded implementation/refactoring;
- focused tests;
- independent subsystem debugging;
- evidence review;
- requirement reconciliation;
- output inspection;
- browser/desktop work after capability and ownership gates;
- state/documentation reconciliation;
- other bounded execution tasks.

A worker receives explicit objective, permitted mutation, ownership state, acceptance criteria, evidence target, and persistence destination.

## Bounded worker pool
The owner permits up to four concurrent child workers in addition to the SOL 6.1 parent.

When two or more independent eligible tasks exist, the parent should actively delegate instead of serializing them through itself.

When the backlog supports it, target 2-4 useful Luna 6 Max workers.

Do not:
- duplicate the same heavy CI/test chain;
- put multiple workers on the same unchanged stable blocker without distinct falsification slices;
- allow overlapping production-source mutations;
- allow more than one real-browser owner;
- create workers merely to consume quota.

Safe parallel work includes read-only code/evidence analysis, requirement reconciliation, state/documentation reconciliation, independent subsystem investigation, test-plan preparation, output review, and disjoint verification.

Only one production source writer may exist at a time.
Only one real-browser owner may exist at a time.
The SOL 6.1 parent owns integration.

If a foreground or background process is expected to run for more than two minutes, the parent must inspect the backlog and dispatch independent safe work when available instead of leaving worker capacity idle.

## Stable blocker rule
Every persistent failure receives one stable blocker ID.

A Luna 6 Max worker receives one bounded attempt on that stable blocker.

If that attempt fails without objective major progress:
1. persist the exact failure and failed hypothesis;
2. preserve the same blocker ID;
3. release source/browser ownership that should not remain held;
4. escalate to fresh Grok 4.7 Extra High.

Major progress means the old gate is actually cleared, the previously failing smoke/test passes, or execution reaches a genuinely new downstream blocker.

A new theory, prompt, selector, adapter, error wording, or longer reasoning trace does not reset the blocker.

## Grok 4.7 Extra High
Grok is the first specialist escalation after one failed Luna 6 attempt on the same stable blocker.

Use it for difficult architecture, cross-module root cause, browser/MCP/tooling integration, concurrency, recovery state machines, SQLite/archive integrity, corruption/data-loss risk, security/privacy, release-gate logic, difficult requirement conflicts, and deep evidence reconciliation.

If Grok cannot clear the blocker, persist its evidence and escalate to a fresh SOL 6.1 Extra High context.

## SOL 6.1 Extra High
A fresh `openai/gpt-6.1` Extra High context is the final approved hard-blocker reasoning rung.

It receives the complete persisted blocker record, Luna 6 evidence, Grok evidence, failed hypotheses, constraints, ownership state, and acceptance criteria.

A failed Extra High attempt does not authorize endless unchanged retries. Reclassify the blocker through `CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md` and continue independent release work where possible.

## Browser execution
Real-browser product automation is restricted to Abhi / Chrome Profile 1.

The Playwright MCP connection/wrapper repair remains historically proven and does not need to be rediagnosed unless live infrastructure regresses.

However, the prior exact-worker capability proof was produced on the pre-Luna-6 worker generation. A Luna 6 browser worker must therefore pass a bounded one-time worker-level capability gate before mutation:
- callable `playwright-real-chrome` tools in that exact worker;
- positive Abhi / Profile 1 ChatGPT target attachment;
- reconciliation of `CONTROL/BROWSER_OWNERSHIP.json`.

Passing that gate proves the new worker model surface. It does not require repeating the historical MCP startup diagnosis.

If a Luna 6 worker lacks the required native tools, the SOL 6.1 parent should route the browser task to a fresh top-level execution surface that can prove them, while preserving the same ownership rules.

## Provider and quota failure
A quota, rate-limit, authentication, unavailable-reasoning-level, or provider failure is recorded as provider state rather than retried blindly or silently substituted.

Do not silently downgrade:
- SOL 6.1 Medium parent effort;
- Luna 6 Max worker effort;
- Grok 4.7 Extra High specialist effort;
- SOL 6.1 Extra High final escalation.

Persist the exact provider/model failure, current task/blocker, ownership state, and next approved action.

Routing is completion-driven, not wall-clock driven.

## Parent discipline
The SOL 6.1 Medium parent should:
1. read concise persisted current state;
2. identify the highest-value independent tasks;
3. allocate/refill up to four Luna 6 Max workers;
4. retain only work that is faster or safer to execute directly;
5. evaluate returned evidence;
6. integrate one production writer at a time;
7. keep browser ownership serialized;
8. persist state before another major transition.

The parent must not spend large amounts of context rereading material that a bounded Luna 6 worker can inspect and summarize safely.

## Recovery guard
Every delegated prompt carries this closing recovery guard:

`If blocked or after context compaction, re-read PROMPTS/00_AUTONOMOUS_SDLC_MASTER.md, PROMPTS/01_RALPH_FRESH_CONTEXT_METHODOLOGY_PROMPT.md, PROMPTS/02_DETAILED_EXECUTION_ORCHESTRATION_PROMPT.md, CONTROL/MODEL_ROUTING.md, and CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md before considering stop.`