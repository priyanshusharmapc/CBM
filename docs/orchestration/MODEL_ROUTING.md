# Model routing policy

## Mandatory provider binding
Model labels are never sufficient. Use these exact provider-qualified model IDs:

| Role | Provider | Exact Kilo model ID | Reasoning |
| --- | --- | --- | --- |
| persistent parent / normal Grok work | xAI | `xai/grok-4.7` | Medium |
| Grok escalation / fallback | xAI | `xai/grok-4.7` | High |
| primary Luna worker | OpenAI | `openai/gpt-6-luna` | High or Extra High |
| Luna fallback only if GPT-6 Luna is unavailable | OpenAI | `openai/gpt-5.6-luna` | High or Extra High |
| SOL reasoning specialist | OpenAI | `openai/gpt-6.1-sol` | High or Extra High |

**Provider lock:** never select `openrouter/*` for Grok, Luna, or SOL in this development program, even if OpenRouter exposes a similarly named model. Do not infer a provider from a display label. Every delegated task must name the exact provider-qualified ID above.

If an exact provider-qualified model is unavailable, treat that provider/model as unavailable and follow the failover policy. Do not silently substitute an OpenRouter alias.

## Persistent parent
**`xai/grok-4.7` at Medium reasoning** is the long-lived Kilo orchestrator.

The parent should remain context-light. It reads only current control/state files, selects the next bounded task, chooses the worker model/reasoning level, delegates, evaluates the returned evidence, updates state, and dispatches the next fresh context.

## Luna worker
Use **`openai/gpt-6-luna`** as the primary Luna worker.
Use **`openai/gpt-5.6-luna`** only if GPT-6 Luna is genuinely unavailable.

Luna must never run below High reasoning in this project.

| Work type | Luna reasoning |
| --- | --- |
| file organization, source inspection, terminal/build/lint/typecheck, routine tests | High |
| ordinary Playwright navigation and browser qualification | High |
| systematic requirement/test evidence work | High |
| implementation with clear requirements | Extra High |
| browser failure investigation / selector repair | Extra High |
| multi-file code change | Extra High |
| non-trivial debugging | Extra High |
| regression design for a confirmed bug | Extra High |

## Grok worker
- `xai/grok-4.7` Medium: orchestration, bookkeeping, simple fallback execution.
- `xai/grok-4.7` High: fresh-context escalation after a meaningful Luna attempt fails, independent root-cause analysis, or continuity when OpenAI workers are unavailable.

## SOL 6.1
Use only **`openai/gpt-6.1-sol`**. SOL is justification-gated.

Use **High** for:
- architecture and major design decisions;
- conflicting requirements;
- difficult cross-module root-cause analysis;
- release-candidate review;
- security/privacy analysis;
- large requirement reconciliation.

Use **Extra High** for:
- concurrency/race analysis;
- recovery and durable state-machine correctness;
- SQLite/archive transaction integrity;
- difficult data-loss/corruption risks;
- whole-codebase final audit;
- final requirements/test/evidence reconciliation.

Do not use SOL for ordinary clicks, file copying, routine test execution, repetitive build loops, simple selectors, or mechanical fixes.

## Escalation ladder
1. `openai/gpt-6-luna` High/Extra High for the normal task.
2. Fresh `xai/grok-4.7` High if a genuine Luna attempt fails or an independent theory is useful.
3. Fresh `openai/gpt-6.1-sol` High for unresolved architectural or hard-root-cause work.
4. `openai/gpt-6.1-sol` Extra High only for the highest-integrity categories above.

## Quota/provider failure
A quota/rate-limit/provider failure is not retried blindly.
- Persist the failure in `CONTROL\PROVIDER_STATE.json`.
- Mark that exact provider/model unavailable.
- Reroute ordinary work to another approved provider-qualified worker.
- `xai/grok-4.7` Medium remains the parent continuity layer.
- Probe an unavailable provider once after its known reset boundary; restore it only after a successful probe.
- Never route the failed task to `openrouter/*` unless the owner explicitly changes this provider policy.

## 01:30-02:35 IST explicit SOL phase
From **01:30 IST to 02:35 IST on 2026-10-23**, ordinary browser-heavy work stops unless required to preserve a live state. The parent should deliberately route very detailed, model-compute-heavy work to **`openai/gpt-6.1-sol` High/Extra High**, prioritizing whole-codebase architecture, concurrency, state-machine, SQLite/archive integrity, security/privacy, test-quality, performance/scaling, dead-code/technical-debt, and 197-requirement reconciliation audits. The work should not depend on long Playwright waits or long-running test feedback.
