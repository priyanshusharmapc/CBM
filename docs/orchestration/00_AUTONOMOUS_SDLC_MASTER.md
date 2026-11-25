# CBM Autonomous SDLC Master

## Goal
Carry ChatGPT Backup Manager through continuous Ralph-style SDLC iteration until one final candidate hash satisfies the frozen release definition and only explicit owner-only release actions remain.

## Authority chain
At cold start, after context compaction, and on every blocker, refresh context from:
1. AGENTS.md
2. this file
3. PROMPTS/01_RALPH_FRESH_CONTEXT_METHODOLOGY_PROMPT.md
4. PROMPTS/02_DETAILED_EXECUTION_ORCHESTRATION_PROMPT.md
5. CONTROL/MODEL_ROUTING.md
6. CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md
7. CONTROL/ACTIVE_SPRINT.md
8. CONTROL/PROVIDER_STATE.json
9. CONTROL/BROWSER_OWNERSHIP.json
10. .development-observer/CURRENT_STATE.json
11. .development-observer/PROJECT_STATE.md
12. .development-observer/NEXT_ACTIONS.md
13. requirements/release-program-snapshot/01_RELEASE_DEFINITION.md
14. requirements/release-program-snapshot/02_SDLC_PROCESS.md
15. CONTROL/REQUIREMENT_STATUS.csv

Live verified reality outranks stale projections. Drift is reconciled before mutation.

## Execution mode
The persistent base orchestrator is SOL 6.1 Medium, the bounded grunt-worker pool is Luna 6 Max, and the exact provider IDs plus escalation rules are defined in CONTROL/MODEL_ROUTING.md.

Execution is goal-driven, unattended, completion-driven, and bounded-parallel. The parent may use up to four concurrent child workers in addition to itself. Whenever two or more independent eligible tasks exist, the parent should actively delegate and maintain 2-4 useful workers rather than serialize all work through itself.

Routine user input is not a dependency. A blocker triggers evidence gathering, adapter switching, parallel independent work, or model escalation, not abandonment of the release goal.

One production source writer and one real-browser owner remain absolute regardless of worker count.

## Release convergence loop
Observe -> reconcile -> select highest-value bounded task -> reproduce or falsify -> implement smallest coherent change -> focused verification -> realistic runtime proof -> broader regression -> persist -> continue.

Every code change that affects the candidate creates a new qualification object. Historical PASS evidence is not silently carried across hashes.

## Browser scope
Real browser product automation is restricted to Abhi / Chrome Profile 1 only. Other Chrome profiles are out of bounds. The Playwright Welcome/connect page is infrastructure, never the product target.

## Workspace sandbox
All created runtime files, downloads, disposable archives, screenshots, traces, extracted tools, rendered QA copies, and evidence remain inside the canonical workspace. User-owned files and unrelated data are preserved. Broad destructive commands are out of scope.

## Output qualification
Release-relevant Markdown, DOCX, HTML, archive, and other generated outputs are inspected as actual outputs. Relevant files may be opened, rendered, read, and screenshot for semantic and visual QA. After evidence is preserved, only disposable QA/download copies inside bounded workspace runtime folders are removed.

## Terminal condition
The autonomous program is not complete while any agent-owned requirement is NEEDS-LIVE, NEEDS-REVERIFY, PARTIAL, FAIL, BLOCKED, or unsupported by current-hash evidence; while any agent-owned bug remains open; while the qualified installed candidate does not correspond to current source; or while required live, resilience, archive-integrity, or output-quality qualification remains incomplete.