# Completion-Driven Execution and Quota Policy

## Program principle
The CBM program is completion-driven, not clock-phase driven.

The owner intends to use available model quota productively across long unattended runs, but quota consumption is subordinate to durable release progress.

There are no artificial time boxes for foundation, implementation, E2E, resilience, regression, or release reconciliation.

Work is prioritized by dependency, severity, blocker impact, evidence value, risk reduction, downstream unlock value, and efficient use of currently available approved models.

## Routing
The only model-routing authority is `CONTROL/MODEL_ROUTING.md`.

The persistent parent is SOL 6.1 Medium (`openai/gpt-6.1`); normal bounded execution is delegated to up to four Luna 6 Max (`openai/gpt-6-luna`) grunt workers.

Specialist models are used only when the current stable blocker justifies escalation under that file.

There is no uncontrolled worker fan-out and no wall-clock model switch.

## Quota efficiency
The long-lived SOL 6.1 Medium parent owns orchestration and integration while up to four Luna 6 Max child workers absorb bounded execution, analysis, testing, evidence review, requirement reconciliation, and other independent work. The parent should avoid serializing safe independent tasks through itself when worker capacity is available.

A stable blocker that survives one Luna 6 Max attempt advances through the approved specialist ladder in `CONTROL/MODEL_ROUTING.md`.


Provider quota exhaustion, rate limiting, or authentication failure is recorded as provider state rather than treated as release completion.

## Continuity
The release goal persists across quota resets, fresh contexts, provider changes, and context compaction.

Authority recovery after compaction or a blocker begins with `PROMPTS/00_AUTONOMOUS_SDLC_MASTER.md` and `CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md`.