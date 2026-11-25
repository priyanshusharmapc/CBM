# Prompt 2 - Detailed Autonomous SDLC Execution

## Mission
Execute ChatGPT Backup Manager as a continuous, resumable, requirements-driven SDLC until the agent-owned release definition is satisfied on one final candidate hash.

This plan is subordinate to:
1. `PROMPTS/00_AUTONOMOUS_SDLC_MASTER.md`
2. `CONTROL/MODEL_ROUTING.md`
3. the frozen release definition and SDLC snapshot.

Historical model-routing or blocker prose is not authoritative when it conflicts with current control state.

## Startup and resume
At cold start, after context compaction, and on every blocker:
- refresh the full authority chain from disk;
- inspect live source, Git, processes, browser ownership, candidate identity, and relevant generated state before mutation;
- reconcile stale persisted state against verified evidence;
- continue from the highest-value unresolved release dependency.

Do not ask the owner for state already available on disk.

## Current release position
The historical installed candidate is version 3.0.0, 8,707,611 bytes, SHA-256:
`455BE99A0146219897E4736AB715F37508AA3DB56AC9B127CFFA2FE93FC3858F`

That candidate has historical green qualification, including 159/159 test files, 1089/1089 tests, typecheck PASS, and lint PASS.

The editable `source/` tree contains a substantial later hardening pass. Therefore:
- 455BE99A is provenance and historical evidence;
- current source requires consolidation and fresh qualification;
- no final PASS claim may be silently carried across the new candidate hash.

## Model routing and worker pool
All provider/model/reasoning assignments are defined only in `CONTROL/MODEL_ROUTING.md` and `CONTROL/PROVIDER_STATE.json`.

The persistent parent is SOL 6.1 Medium (`openai/gpt-6.1`) and owns orchestration, prioritization, integration, and release continuity. Normal bounded grunt workers are Luna 6 Max (`openai/gpt-6-luna`) and perform inspection, coding, testing, evidence review, requirement reconciliation, and other delegated work. Specialist models are invoked only through the stable-blocker escalation ladder.

Up to four Luna 6 Max child workers may run concurrently in addition to the SOL 6.1 Medium parent.

When two or more independent eligible tasks exist, the parent should dispatch workers and attempt to maintain 2-4 useful concurrent workers. Do not wait serially on a long test, download, render, or CI process when independent safe release work can proceed in another worker.

No uncontrolled fan-out is allowed. Never duplicate the same heavy test chain or place multiple workers on the same unresolved stable blocker without a distinct falsification objective.

One production source writer and one real-browser owner remain absolute.

## Ralph iteration
Use this loop continuously:

`Observe -> Reconcile -> Select -> Hypothesize -> Reproduce/Falsify -> Change -> Interact -> Observe -> Verify -> Compare -> Keep/Revert -> Persist -> Continue`

Each iteration must produce either measurable product improvement or materially reduced uncertainty.

## Stable blockers and edge cases
Every persistent failure receives one stable blocker ID.

A new theory, prompt, selector, adapter, or worker does not reset the blocker.

The recovery policy is `CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md`.

A blocker is not itself a stopping condition. The execution line refreshes context, classifies the failure, gathers discriminating evidence, changes one relevant condition or adapter, verifies the changed state, persists the result, and continues or escalates.

Routine user input is not a dependency.

## Workspace sandbox
Canonical root:
`Z:\ChatGPT_Workspace\TempWork\Latest_ChatGPT_Backup_Manager_Development`

Only editable product source:
`source\`

All newly created runtime material stays under this root.

Use:
- disposable archives: `runtime/disposable-archives/`
- downloads: `runtime/downloads/`
- output QA: `runtime/output-qa/`
- browser state: `runtime/browser-state-evidence/`
- screenshots and evidence: `evidence/`
- candidates: `releases/candidates/`
- accepted release pointer/artifact: `releases/current/`

Preserve unrelated user files and user-owned data. Broad destructive filesystem operations, force resets, profile wipes, and unbounded process termination are outside the operating model.

## Browser and desktop scope
Real-browser product testing is restricted to:
- Chrome profile: Abhi
- profile directory: Profile 1
- MCP route: `playwright-real-chrome`
- wrapper: `C:\Users\ajaxy\.config\kilo\playwright-abhi.ps1`

No other Chrome profile may be used as a CBM product target.

The Playwright Welcome/connect page is relay infrastructure, never the ChatGPT product target.

Before real browser mutation:
- reconcile `CONTROL/BROWSER_OWNERSHIP.json` against live reality;
- positively identify the intended Abhi/Profile 1 ChatGPT tab;
- use one real-browser owner at a time.

Use Playwright for web/DOM/network/accessibility work.

For Windows native surfaces such as `showDirectoryPicker`, file dialogs, Word, or other desktop UI, use bounded desktop automation:
`semantic/native control -> accessibility identity -> verified window bounds -> relative coordinate -> absolute coordinate`

Target identity must be established before click/type actions.

## Phase A - State and hardening integration
- reconcile stale observer/control projections;
- inspect the complete current source change set and Grok/Luna evidence;
- verify every previously confirmed fix is present;
- identify any unresolved verified bug or incomplete integration;
- serialize source mutation through one writer;
- run focused verification for each changed subsystem;
- keep/revert based on evidence.

Exit when current source is coherent enough to become the next candidate.

## Phase B - Candidate build and automated qualification
- run the appropriate clean dependency/toolchain checks;
- typecheck and lint;
- run focused and broad automated suites;
- run release-chain gates and mutation/falsification evidence required by the release definition;
- build the userscript;
- record version, build ID, size, SHA-256, Git identity, and source fingerprint.

Any code change after candidate creation creates a new candidate identity.

## Phase C - Exact candidate installation and functional E2E
Install or update the exact candidate in Abhi/Profile 1 and positively prove its identity before relying on live evidence.

Functional path includes:
1. launcher;
2. Manager open/close/reopen;
3. actual archive-directory selector;
4. native Windows directory picker;
5. destination acceptance;
6. scan/inventory and selection;
7. Projects, Instructions, Project Sources, attachments, archived/starred/pinned state as applicable;
8. Full Export;
9. archive inspection;
10. Incremental Sync;
11. Current Thread;
12. recovery entrypoints.

The current historical E2E frontier is the actual archive-directory control and native picker. Do not redo the old MCP connection diagnosis unless live capability regresses.

## Phase D - Resilience and integrity
Qualify:
- interruption after durable commits;
- no automatic continuation after reload;
- explicit Resume on the same durable lineage;
- one terminal status;
- transaction cleanup and no torn/temp artifacts;
- transient and persistent network failures;
- pagination and large histories;
- missing/corrupt index recovery;
- SQLite integrity and foreign keys;
- attachment identity and re-sync;
- Project Source persistence;
- canonical identity/collisions/renames;
- revision retention and pruning;
- completion truth and Problems/Review projections.

For data-integrity scenarios verify actual files, hashes, manifests, SQLite state, run IDs, item counts, revision pointers, transaction state, and visible UI status as appropriate.

## Phase E - Output fidelity and visual QA
Generated outputs are release surfaces, not test side-effects.

For relevant Markdown, DOCX, HTML, archive, and other outputs:
- inspect actual bytes/content;
- open or render the produced file;
- inspect screenshots/pages for visual quality;
- verify long content, code, tables, lists, citations, equations, attachments, artifacts, links, and Unicode where applicable;
- use Microsoft Word, Google Docs, LibreOffice, or local renderers when required by the frozen release definition;
- preserve compact evidence;
- close temporary viewers opened by automation;
- remove only disposable QA/download copies inside bounded workspace runtime folders.

Canonical accepted archives, source, release candidates, and user-owned files are never cleanup targets.

## Phase F - 197 requirement convergence
Use `CONTROL/REQUIREMENT_STATUS.csv` as the working projection derived from the frozen 197-row registry.

A requirement is current PASS only when its required evidence exists for the current candidate hash or is genuinely hash-independent under the frozen definition.

Reconcile implementation, automated evidence, live evidence, output evidence, and candidate identity for every row.

A FAIL becomes a defect and returns to the iteration loop.

No agent-owned NEEDS-LIVE, NEEDS-REVERIFY, PARTIAL, FAIL, or BLOCKED row is a completion state.

## Defect lifecycle
For each confirmed defect:
`reproduce -> bind evidence -> failing/falsifiable regression -> root cause -> smallest coherent fix -> focused verification -> build/runtime proof -> broader regression -> requirement update -> persist -> continue`

Do not accumulate known P0/P1 defects merely to continue discovery when they invalidate downstream testing.

## Persistence
After meaningful work reconcile, where applicable:
- `.development-observer/CURRENT_STATE.json`
- `.development-observer/PROJECT_STATE.md`
- `.development-observer/NEXT_ACTIONS.md`
- issues/validation/tooling/UI projections;
- `CONTROL/ACTIVE_SPRINT.md`
- `CONTROL/SPRINT_BOARD.csv`
- `CONTROL/PROVIDER_STATE.json`
- `CONTROL/BROWSER_OWNERSHIP.json`
- requirement and release state;
- a compact evidence/session record.

Current truth must survive a fresh thread with no chat history.

## Git and safety
Use one integrated development line with up to four bounded child workers coordinated by the parent.
Only one production source writer may mutate that line at a time.
No force push.
No destructive reset of unexplained changes.
No secrets, cookies, credentials, profile data, or personal account data in persisted evidence.
Validated coherent changes are checkpointed with traceable evidence.

## Terminal condition
The autonomous run reaches agent-complete release state only when:
- current source and installed candidate are the same qualified object;
- the required automated chain is green on the final hash;
- required live browser and resilience qualification is green on that hash;
- required output fidelity/cross-reader qualification is green;
- all agent-owned 197-row requirements are closed;
- zero agent-owned product bugs remain open;
- release evidence is internally consistent and hash-bound;
- only explicit owner-only actions from the frozen release definition remain.

A precise list of remaining defects is a handoff state, not release completion.