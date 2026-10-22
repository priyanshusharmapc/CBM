# Model routing policy

## Authority and provider binding

Use exact provider-qualified Kilo model IDs. Display names are not sufficient.

| Role | Provider | Exact Kilo model ID | Reasoning |
| --- | --- | --- | --- |
| persistent parent / normal orchestration | xAI | `xai/grok-4.7` | Medium |
| independent Grok escalation / OpenAI continuity | xAI | `xai/grok-4.7` | High |
| primary Luna execution worker | OpenAI | `openai/gpt-5.6-luna-fast` | High or Extra High |
| SOL specialist | OpenAI | `openai/gpt-5.6-sol` | High or Extra High |

The Kilo 7.8.8 runtime currently exposes Luna 5.6 as `openai/gpt-5.6-luna-fast`; this exact ID has been live-tested at High and Extra High. `openai/gpt-5.6-sol` has also been live-tested at High and Extra High.

Never select `openrouter/*` for Grok, Luna, or SOL unless the owner explicitly changes this policy.

## Persistent parent contract

`xai/grok-4.7` Medium is the long-lived orchestrator.

The parent should:
- read concise persisted state;
- identify the stable blocker ID;
- choose one bounded next action;
- select exact provider/model/reasoning;
- dispatch a fresh worker;
- evaluate evidence;
- update attempt/progress state;
- accept, revert, escalate, or advance.

The parent must remain context-light. It must not become the specialist debugger for a repeated blocker. Two bounded parent-side probes on one blocker are the practical ceiling before delegation/escalation.

## Stable blocker identity

Every persistent failure receives one stable blocker ID.

A different theory, prompt, worker context, bridge, selector, error wording, or implementation idea does not reset the blocker when the same observable gate remains blocked.

## Two-Luna failure rule

The normal maximum is **two failed Luna attempts per stable blocker** before escalation becomes mandatory.

### Attempt 1
A fresh `openai/gpt-5.6-luna-fast` High/Extra High worker makes one bounded attempt.

If it fails:
- persist the exact failure;
- increment the blocker Luna failure count to 1;
- state what will materially change before attempt 2;
- do not repeat the same action unchanged.

### Attempt 2
A second Luna attempt is allowed only as a bounded changed-condition retry.

Before dispatch, the parent must record:
- what condition changed;
- what new hypothesis is being tested;
- the exact falsification/smoke criterion.

If attempt 2 fails and **major progress was not objectively achieved**, escalation is mandatory. The parent has no discretion to launch Luna attempt 3.

### Major progress definition

Major progress is objective, not rhetorical. It requires at least one of:
1. the previously blocking gate is actually cleared;
2. the previously failing smoke/test now passes;
3. execution has moved beyond the old blocker into a genuinely new downstream invariant/blocker.

The following are **not** major progress:
- more logs;
- a different theory;
- a different prompt;
- a new bridge/workaround;
- a different error from the same blocked gate;
- partial setup without clearing the gate;
- spending more reasoning tokens;
- reaching the same failure through another route.

If the old blocker is genuinely cleared and a new downstream blocker appears, create the new blocker ID and reset its attempt count. Otherwise, after two Luna failures, escalation is mandatory.

## Escalation classes

### Ordinary product / implementation blocker

After two Luna failures on the same blocker without major progress:

1. dispatch fresh `xai/grok-4.7` High for independent diagnosis/falsification;
2. if unresolved, architectural, cross-module, or the Grok High diagnosis itself does not produce a verified changed condition, dispatch `openai/gpt-5.6-sol` High;
3. use SOL Extra High only for the highest-integrity categories.

### Orchestration / tooling / MCP / worker-capability blocker

Examples:
- required MCP tools absent from the exact worker;
- parent/child tool-surface mismatch;
- worker-spawn/tool-inheritance failure;
- browser transport/session architecture;
- provider/session plumbing;
- capability gate cannot reach the intended browser target.

After two Luna failures on the same blocker without major progress, dispatch **`openai/gpt-5.6-sol` High directly**.

Do not insert another Luna attempt. Do not let the Grok Medium parent perform a long reverse-engineering loop. Grok High is optional only if a genuinely independent product-level hypothesis needs testing; it is not a ritual step for MCP/tool-surface architecture.

## Luna policy

Use only `openai/gpt-5.6-luna-fast` for Luna work.

High:
- source/file inspection;
- build/lint/typecheck;
- routine tests;
- ordinary browser navigation after capability preflight;
- evidence and traceability work.

Extra High:
- product implementation;
- multi-file changes;
- non-trivial debugging;
- selector/UI repair;
- E2E repair;
- regression design;
- bounded implementation of a higher-level diagnosis.

Luna is not the default worker for reverse-engineering orchestration infrastructure after the two-attempt ceiling is reached.

## Grok High policy

Use fresh `xai/grok-4.7` High for:
- independent diagnosis after two ordinary Luna failures;
- falsification of a product theory;
- fallback execution when OpenAI is unavailable;
- difficult product/root-cause work not primarily about orchestration infrastructure.

## SOL 5.6 policy

Use only `openai/gpt-5.6-sol`.

High:
- orchestration/tooling/MCP integration diagnosis;
- architecture and major design decisions;
- difficult cross-module root cause;
- conflicting requirements;
- release review;
- security/privacy;
- large requirement reconciliation.

Extra High:
- concurrency/races;
- durable recovery/state-machine correctness;
- SQLite/archive transaction integrity;
- corruption/data-loss risk;
- whole-codebase audit;
- final requirement/test/evidence reconciliation.

Do not use SOL for ordinary clicks, routine browser navigation, repetitive build loops, file copying, simple selectors, or mechanical fixes.

## Browser/MCP-critical worker launch policy

Browser-critical work should use a **fresh standalone top-level Kilo CLI primary-agent session** so normal MCP initialization occurs for that worker.

Do not assume a Kilo `task` child inherits custom MCP tools.

For the current Kilo 7.8.8 setup, the preferred primary agent is `code` for capability preflight.

A `task` child may operate the browser only if that exact child independently proves the required native MCP tools are in its own callable surface.

Manual stdio/JSON-RPC bridges are diagnostic artifacts only, not the canonical browser execution path.

## Mandatory browser capability handshake

Before substantive Playwright E2E, the exact worker must prove:
1. exact approved provider/model/reasoning;
2. native `playwright-real-chrome` callable tools exist in that worker's own surface;
3. target is Abhi / Profile 1;
4. browser ownership is unclaimed or safely reconcilable;
5. one harmless native browser operation succeeds;
6. the intended ChatGPT target can be identified/attached without account/chat mutation.

A global `kilo mcp list` “connected” result is environment evidence only; it does not prove worker-level capability.

If the gate fails:
- make no product/browser mutation;
- release ownership if claimed;
- persist `ORCHESTRATION_CAPABILITY_FAILURE`;
- increment the stable blocker attempt state;
- exit.

## Current MCP capability prescription

For `MCP-BROWSER-CAPABILITY-001`, read both historical diagnostics:

- `analysis/MCP-BROWSER-CAPABILITY-001-sol-high.md`
- `analysis/MCP-BROWSER-CAPABILITY-001-sol-high-2.md`

The first standalone top-level CLI preflight was instantiated and failed. Its Kilo log recorded `playwright-real-chrome` with `status=failed`, message `server unavailable`, before model inference. Therefore **do not repeat the standalone CLI launch** and do not return to the manual stdio bridge.

The next materially different surface is the **already-open canonical VS Code Kilo window using its existing extension-managed Kilo server**.

Run the bounded exposure-only smoke:

`VSCODE-PRIMARY-NATIVE-MCP-EXPOSURE-002`

Sequence:
1. In the existing canonical VS Code window, inspect Kilo -> Agent Behaviour -> MCP Servers for the native `playwright-real-chrome` status on that same extension-managed server.
2. If status is failed, stop at `SERVER_INITIALIZATION_FAILED`; capture only a bounded secret-free error classification and diagnose server startup/transport. Do not launch a browser worker.
3. Only if status is connected, create one new top-level primary `code` task in that same VS Code/Kilo window using `openai/gpt-5.6-sol` High.
4. That task performs exposure-only inventory for native Playwright tab and metadata-evaluation tools. It must not call browser tools, claim ownership, click ChatGPT, start CLI workers, or edit product/configuration.
5. Persist sanitized PASS/FAIL to `evidence/sprint-records/VSCODE-PRIMARY-NATIVE-MCP-EXPOSURE-002.md` and exit.

An exposure-only PASS does not itself authorize E2E. A subsequent exact `openai/gpt-5.6-luna-fast` High browser worker must still pass the native profile/ownership/attachment gate in its own approved primary session before browser work begins.

## Provider/quota failure

A quota/rate-limit/auth/provider failure is not retried blindly.
- persist the exact failure;
- mark the exact provider/model unavailable;
- preserve blocker/attempt state;
- reroute only through approved provider-qualified workers;
- `xai/grok-4.7` Medium remains continuity parent;
- probe an unavailable provider only after a meaningful reset/change;
- restore only after a successful bounded probe;
- never use `openrouter/*` as silent fallback.

## Completion-driven execution

There are no intermediate clock deadlines for ordinary development.

## The only mandatory time transition

At **01:30 IST on 2026-10-23**, safely close/persist the smallest active transaction and switch premium reasoning to `openai/gpt-5.6-sol` High/Extra High for dense whole-system analysis.

From 01:30 to **02:35 IST**, avoid long browser/export waits and deliberately use SOL capacity for architecture, concurrency/state-machine, SQLite/archive integrity, security/privacy, browser fragility, performance/scaling, test quality, technical debt, and exact 197-requirement reconciliation.

At **02:35 IST**, stop starting substantive work and persist a clean resumable handoff.
