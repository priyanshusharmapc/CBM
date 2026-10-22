# Model routing policy

## Authority and provider binding

Model labels are never sufficient. Use the exact provider-qualified Kilo IDs below.

| Role | Provider | Exact Kilo model ID | Reasoning |
| --- | --- | --- | --- |
| persistent parent / normal orchestration | xAI | `xai/grok-4.7` | Medium |
| independent Grok escalation / OpenAI continuity | xAI | `xai/grok-4.7` | High |
| primary execution worker | OpenAI | `openai/gpt-6-luna` | High or Extra High |
| Luna fallback only if GPT-6 Luna is unavailable | OpenAI | `openai/gpt-5.6-luna` | High or Extra High |
| difficult integration / architecture / integrity specialist | OpenAI | `openai/gpt-6.1-sol` | High or Extra High |

**Provider lock:** never select `openrouter/*` for Grok, Luna, or SOL in this program unless the owner explicitly changes this policy. A similarly named OpenRouter model is not an approved substitute.

## Persistent parent contract

`xai/grok-4.7` Medium is the long-lived orchestrator.

The parent is intentionally context-light. It may:
- read current control/state;
- classify the current blocker;
- select one bounded task;
- choose the exact provider/model/reasoning;
- dispatch a fresh worker;
- inspect returned evidence;
- update persistent state;
- accept, revert, or escalate.

The parent must **not** become the specialist debugger for a repeated blocker. On one blocker, after the minimum evidence needed to classify it, the parent should delegate rather than spending a long sequence reverse-engineering browser internals, MCP transport, LevelDB, provider/session plumbing, or other specialist subsystems.

As a practical guardrail, after roughly two bounded parent-side diagnostic probes on the same blocker without resolution, route the diagnosis according to the escalation rules below.

## Worker launch policy

Fresh isolated workers remain mandatory for substantive work.

### Browser/MCP-critical workers

A browser-critical task should be launched as a **fresh top-level Kilo worker session** so it performs normal Kilo/MCP initialization under the canonical workspace.

Do **not** assume a Kilo `task` child inherits custom MCP tools.

A `task` child may operate the browser only if that exact child first passes the capability handshake below. Otherwise it is non-browser-capable and must stop before browser interaction.

Ad-hoc stdio/JSON-RPC bridges such as `runtime/e2e-001/mcp-stdio.js` are diagnostic artifacts, not the canonical browser execution path. Do not extend or rely on them for another retry unless a higher-level diagnostic explicitly approves that changed condition.

## Mandatory browser capability handshake

Before any substantive Playwright E2E task, the exact worker that will perform the task must prove all of the following:

1. its provider-qualified model ID and reasoning level are the intended ones;
2. `playwright-real-chrome` browser tools are actually exposed to **that worker's own tool surface**;
3. the target remains Abhi / Chrome Profile 1;
4. `CONTROL\BROWSER_OWNERSHIP.json` is unclaimed or safely reconcilable;
5. after claiming ownership, one harmless browser operation succeeds against the intended browser context;
6. the worker can identify or attach to the intended ChatGPT target without mutating account/chat content.

A global `kilo mcp list` result of “connected” is useful environment evidence but is **not sufficient proof** that a specific worker received the MCP tools.

If the worker cannot prove the required browser capability, it must:
- make no product/browser mutation;
- release ownership if claimed;
- persist `ORCHESTRATION_CAPABILITY_FAILURE`;
- assign/reuse a stable blocker ID;
- exit.

## Blocker identity and retry budget

Every failed bounded task must receive a stable blocker ID.

A different theory, prompt wording, worker context, or implementation idea does **not** reset the blocker ID when the observable blocking condition is the same.

Examples:
- `MCP-BROWSER-CAPABILITY-001`
- `ARCHIVE-SQLITE-INTEGRITY-001`
- `SELECTOR-MANAGER-CLOSE-001`

The same model family gets **one substantive attempt per blocker before higher-level diagnosis**.

A second Luna attempt against the same blocker is prohibited unless a higher-level diagnostic has:
1. identified a materially changed condition;
2. written that changed condition to persistent state; and
3. defined a falsifiable smoke test that passes before the second Luna attempt begins.

Simply inventing a new hypothesis does not satisfy this rule.

## Escalation classes

### A. Ordinary product / implementation blocker

1. `openai/gpt-6-luna` High or Extra High makes one meaningful attempt.
2. If the blocker persists, dispatch a fresh `xai/grok-4.7` High context for independent diagnosis/falsification.
3. If still unresolved, architectural, or cross-module, dispatch `openai/gpt-6.1-sol` High.
4. Use SOL Extra High only for the highest-integrity categories or when SOL High establishes that additional depth is justified.

### B. Orchestration / tooling / MCP / worker-capability blocker

Examples:
- required MCP tool absent from worker tool surface;
- parent and child disagree about tool availability;
- worker-spawn/tool-inheritance failure;
- browser transport/session architecture failure;
- provider/session plumbing failure;
- capability gate cannot reach the intended browser target.

After **one meaningful worker failure**, bypass same-family retry and dispatch **`openai/gpt-6.1-sol` High immediately** for a fresh diagnostic context.

The Grok Medium parent classifies and delegates; it does not personally perform a long integration reverse-engineering session.

SOL High must return:
- root-cause hypothesis ranked by evidence;
- exact execution-surface recommendation;
- any configuration/code change required;
- a changed-condition statement;
- a minimal capability smoke test;
- a rollback path.

If a bounded implementation is required, use `openai/gpt-6-luna` Extra High to implement it, then run the capability smoke test before normal E2E resumes.

If the same orchestration blocker persists after the SOL-directed changed condition and smoke test, return to a **fresh SOL context**. Use Extra High only when the remaining issue is genuinely architectural/high-integrity rather than routine configuration.

## Luna policy

Use `openai/gpt-6-luna` as primary.
Use `openai/gpt-5.6-luna` only if GPT-6 Luna is unavailable.

Luna never runs below High.

| Work type | Reasoning |
| --- | --- |
| source/file inspection, build, lint, typecheck, routine tests | High |
| ordinary browser navigation after capability handshake | High |
| systematic evidence / requirement work | High |
| product implementation | Extra High |
| non-trivial debugging | Extra High |
| selector/UI repair | Extra High |
| regression design | Extra High |
| bounded implementation of a SOL/Grok diagnosis | Extra High |

Luna is an execution/implementation worker, not the default place to reverse-engineer the orchestration runtime.

## Grok High policy

Use fresh `xai/grok-4.7` High for:
- independent diagnosis after one meaningful ordinary Luna failure;
- falsification of a Luna product theory;
- fallback execution when OpenAI is unavailable;
- difficult product/root-cause work that is not primarily orchestration/tooling architecture.

Do not insert Grok High between a confirmed orchestration-capability failure and SOL High merely to preserve a ritual ladder.

## SOL 6.1 policy

Use only `openai/gpt-6.1-sol`.

Use High for:
- orchestration/tooling/MCP integration diagnosis;
- architecture and major design decisions;
- difficult cross-module root cause;
- conflicting requirements;
- release review;
- security/privacy;
- large requirement reconciliation.

Use Extra High for:
- concurrency/race analysis;
- durable recovery/state-machine correctness;
- SQLite/archive transaction integrity;
- data-loss/corruption risk;
- whole-codebase final audit;
- final requirement/test/evidence reconciliation.

Do not use SOL for ordinary clicks, routine browser navigation, file copying, repetitive test loops, simple selectors, or mechanical fixes.

## Provider/quota failure

A quota/rate-limit/auth/provider failure is not retried blindly.
- persist the exact failure in `CONTROL\PROVIDER_STATE.json`;
- mark the exact provider/model unavailable;
- preserve the blocked task and blocker ID;
- reroute only through approved provider-qualified workers;
- `xai/grok-4.7` Medium remains the continuity parent;
- probe an unavailable provider only after a meaningful reset/change;
- restore it only after a successful bounded probe;
- never use `openrouter/*` as silent fallback.

## Completion-driven execution

There are no intermediate clock deadlines for foundation, functional E2E, defect repair, or resilience work. Work selection is driven by dependency, severity, evidence value, risk reduction, and downstream unblock value.

## The only mandatory time transition

At **01:30 IST on 2026-10-23**, safely close/persist the smallest active transaction and switch the premium reasoning lane to `openai/gpt-6.1-sol` High/Extra High for dense whole-system analysis.

From 01:30 to **02:35 IST**, avoid long browser/export waits and deliberately use SOL capacity for architecture, concurrency/state-machine, SQLite/archive integrity, security/privacy, browser fragility, performance/scaling, test-quality, technical-debt, and exact 197-requirement reconciliation.

At **02:35 IST**, stop starting substantive work and persist a clean resumable handoff.
