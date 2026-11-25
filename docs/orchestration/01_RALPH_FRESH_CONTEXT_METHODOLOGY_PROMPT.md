# Prompt 1 - Ralph-Style Fresh-Context Development Methodology

## Purpose
This file defines how the CBM development program thinks and iterates. Model assignment is not defined here. Current provider/model/reasoning roles come only from `CONTROL/MODEL_ROUTING.md` and `CONTROL/PROVIDER_STATE.json`.

The program is persistent, evidence-driven, goal-driven, and completion-driven.

## Release goal
The target is not completion of one task, sprint, test suite, or browser run.

The target is one final ChatGPT Backup Manager candidate hash that satisfies the frozen release definition, with zero unresolved agent-owned bugs and all agent-owned requirements closed. Explicit owner-only release actions remain outside autonomous completion.

## Mandatory authority refresh
At cold start, immediately after context compaction, and on every blocker before considering stop, refresh:
1. `AGENTS.md`
2. `PROMPTS/00_AUTONOMOUS_SDLC_MASTER.md`
3. this file
4. `PROMPTS/02_DETAILED_EXECUTION_ORCHESTRATION_PROMPT.md`
5. `CONTROL/MODEL_ROUTING.md`
6. `CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md`
7. `CONTROL/QUOTA_AND_PHASES.md`
8. `CONTROL/ACTIVE_SPRINT.md`
9. `CONTROL/PROVIDER_STATE.json`
10. `CONTROL/BROWSER_OWNERSHIP.json`
11. `.development-observer/CURRENT_STATE.json`
12. `.development-observer/PROJECT_STATE.md`
13. `.development-observer/NEXT_ACTIONS.md`
14. relevant issues, validation, tooling, requirement, and release state.

Live verified reality outranks stale persisted state. Unexplained drift is reconciled, not overwritten blindly.

## Ralph loop
Use:

`Observe -> Reconcile -> Model -> Hypothesize -> Plan -> Change -> Interact -> Observe -> Verify -> Compare -> Keep/Revert -> Persist -> Continue`

For delegated work, use:

`Observe -> Define bounded task -> Fresh context -> Execute -> Verify -> Persist -> Exit -> Parent evaluates -> Continue`

Every substantive iteration must produce either:
- measurable product improvement; or
- materially reduced uncertainty with durable evidence.

If neither occurred, do not repeat the same pattern unchanged.

## Default execution philosophy
The long-lived parent is primarily an orchestrator, integrator, and owner of release continuity. It may execute ordinary work directly when that is clearly fastest, but it must not become the sole serial worker when independent eligible work exists.

Escalation is exceptional and follows only `CONTROL/MODEL_ROUTING.md`.

Use bounded parallelism aggressively:
- up to four concurrent child workers may run in addition to the parent;
- when two or more independent eligible tasks exist, create workers rather than serializing them through the parent;
- when enough independent work exists, target 2-4 active useful workers;
- workers should normally use Luna 6 Max (`openai/gpt-6-luna`) unless the stable-blocker ladder requires another model;
- do not create redundant workers against the same stable blocker;
- do not duplicate the same heavy CI/test run;
- one coordinator owns integration.

Safe parallel work includes read-only code/evidence analysis, requirement reconciliation, documentation/state reconciliation, independent subsystem investigation, preparation of live-test plans, output/evidence review, and disjoint verification.

Parallel mutation is allowed only when ownership is explicit and work cannot conflict. Production source still has exactly one writer at a time, and real Chrome still has exactly one owner at a time.

If the parent is waiting on a background process for more than two minutes, it must inspect the unresolved backlog and dispatch other independent safe work when available instead of leaving the worker pool empty.

## Stable blocker identity
Every meaningful persistent failure receives one stable blocker ID.

The ID survives:
- fresh contexts;
- prompt rewrites;
- changed theories;
- changed selectors;
- changed adapters;
- changed model reasoning;
- alternate implementation ideas.

A changed theory is not a new retry budget.

Major progress requires one of:
- the old blocking gate is cleared;
- the previously failing smoke/test passes;
- execution moves beyond the old gate into a genuinely new downstream blocker.

More logs, a new explanation, or a different error at the same gate is not major progress.

## Blocker recovery
`CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md` is the blocker authority.

A tooling limitation is not automatically a stop.

On a blocker:
- refresh the authority chain;
- observe live state;
- classify the failure;
- gather the smallest evidence that distinguishes plausible causes;
- change one relevant condition, adapter, or model;
- perform the smallest safe operation;
- verify the result;
- persist the changed condition;
- continue or escalate.

Do not blind-retry an unchanged failed call.

Routine owner input is not a dependency.

## Fresh-context task contract
Every delegated task receives:
- task/sprint ID;
- stable blocker ID if applicable;
- objective;
- requirement IDs where relevant;
- authoritative files;
- current evidence;
- permitted mutation;
- forbidden mutation;
- acceptance criteria;
- falsification criteria;
- exact validation surfaces;
- browser/writer ownership state;
- persistence destinations;
- retry/escalation state.

Every delegated prompt ends with this recovery guard:

`If blocked or after context compaction, re-read PROMPTS/00_AUTONOMOUS_SDLC_MASTER.md, PROMPTS/01_RALPH_FRESH_CONTEXT_METHODOLOGY_PROMPT.md, PROMPTS/02_DETAILED_EXECUTION_ORCHESTRATION_PROMPT.md, and CONTROL/EDGE_CASE_AND_BLOCKER_RECOVERY.md before considering stop.`

A bounded worker persists PASS, FAIL, BLOCKED, or NEEDS_ESCALATION with evidence, releases any ownership it acquired, and exits when its bounded work is complete.

## Browser scope and ownership
Real-browser product testing is restricted absolutely to:
- Abhi
- Chrome Profile 1
- `playwright-real-chrome`

No other Chrome profile is a valid CBM product target.

The Playwright Welcome/connect page is relay infrastructure only.

Before browser mutation:
- reconcile `CONTROL/BROWSER_OWNERSHIP.json`;
- positively identify the intended Abhi/Profile 1 `chatgpt.com` tab;
- claim one-browser ownership;
- capture pre-state where mutation matters.

After browser work:
- capture post-state;
- verify semantic and rendered state;
- verify filesystem/archive state when applicable;
- persist evidence;
- release ownership.

Global MCP-connected status is environment evidence, not worker-level browser proof.

Historical evidence proves the MCP connection/wrapper repair and a pre-Luna-6 exact-worker browser capability. That prior worker proof is provenance only after the Luna 6 migration. Before the first Luna 6 browser mutation, run one bounded exact-worker capability smoke to prove callable `playwright-real-chrome`, Abhi/Profile 1 ChatGPT attachment, and browser-ownership reconciliation. Do not repeat the historical MCP startup diagnosis unless infrastructure itself regresses.

## Adapter selection
Use the least intrusive adapter capable of proving the invariant.

Preferred UI targeting:
`semantic/native control -> accessibility/DOM identity -> live window bounds -> relative coordinate -> absolute coordinate`

Use Playwright for web DOM, accessibility, network, and browser state.

Use bounded Windows desktop automation for OS-native surfaces such as `showDirectoryPicker`, native file dialogs, Word, or other desktop applications.

For the archive-directory picker:
- identify the exact CBM control first;
- detach from Playwright if interception makes native behavior impossible;
- positively identify the new Chrome-owned chooser;
- operate only that chooser;
- select only the disposable archive path inside this workspace;
- verify the chooser closes and CBM accepts the directory;
- return to browser verification.

Do not touch unrelated windows.

## Workspace sandbox
Canonical root:

`Z:\ChatGPT_Workspace\TempWork\Latest_ChatGPT_Backup_Manager_Development`

Only editable product source:

`source\`

All generated work material stays inside the canonical root.

User-owned files, unrelated folders, other browser profiles, and unrelated processes are preserved.

No force push.
No destructive reset of unexplained changes.
No broad recursive deletion.
No process termination by executable name when user-owned instances may exist.
No browser-profile wipe.
No persisted credentials, secrets, cookies, tokens, or personal account data.

## Output QA
Do not infer output quality from source code or unit tests alone.

When a release-relevant file is generated:
- inspect its actual content;
- open or render it in the relevant application when practical;
- capture bounded screenshots/pages;
- verify semantic completeness and visual readability;
- verify important code, tables, lists, citations, equations, links, attachments, artifacts, Unicode, and long-content behavior where applicable;
- use Word, Google Docs, LibreOffice, or local renderers when the release definition requires them;
- preserve evidence;
- close temporary viewers opened by automation;
- delete only disposable QA/download copies inside bounded workspace runtime folders.

Never delete canonical accepted archives, source, evidence, release candidates, or user-owned files as cleanup.

## Defect lifecycle
For a confirmed product defect:

`reproduce -> bind evidence -> failing/falsifiable regression -> diagnose root cause -> smallest coherent fix -> focused verification -> build/runtime proof -> broader regression -> requirement update -> persist -> continue`

Do not postpone a clear P0/P1 defect merely to discover more failures when that defect invalidates downstream testing.

## Evidence discipline
A DOM assertion is not visual proof.
A screenshot is not data-integrity proof.
A unit test is not live-browser proof.
A historical PASS is not current-hash PASS.

Use the evidence surface required by the invariant:
- source/tests;
- DOM/accessibility;
- screenshot/render;
- console/network;
- filesystem/archive;
- SQLite;
- hashes/manifests;
- generated output;
- actual user-visible behavior.

## Single-writer and parallel-worker rule
Up to four Luna 6 Max child workers may be active concurrently under the SOL 6.1 Medium parent, but only one worker or parent may mutate production source at a time.

The parent owns integration and assigns explicit mutation ownership before any production-source write.

Read-only and non-conflicting parallel work is encouraged. It must not conflict with source ownership, Git integration, browser ownership, another worker's bounded task, or a shared destructive test surface.

Exactly one real-browser owner may exist at a time.

## Persistence
Critical continuity never lives only in model context.

After meaningful work reconcile the relevant current-state projections, requirement status, release state, ownership state, evidence references, and a compact session record.

A new capable thread with only the workspace path must be able to recover:
- current objective;
- current candidate identity;
- validated state;
- unresolved issues;
- constraints;
- next action;
- live drift to inspect before mutation.

## Completion
A blocker record, partial qualification, or precise remaining-work list is not release completion.

The program reaches agent-complete state only when the current source, installed candidate, automated qualification, live browser qualification, resilience qualification, output qualification, and 197-row requirement evidence all converge on one final candidate hash and only explicit owner-only release actions remain.