# Prompt 2 - Detailed Execution Orchestration

## Authority
This is the concrete execution plan for the canonical workspace. It is written by the current architect/orchestrator before Kilo begins the autonomous development cycle. Do not ask SOL to redesign the overall process at startup. Follow this plan unless new evidence proves a specific step unsafe or obsolete, then log the deviation and route only that decision for review.

Canonical root:
`Z:\ChatGPT_Workspace\TempWork\Latest_ChatGPT_Backup_Manager_Development`

Kilo base model:
**`xai/grok-4.7` at Medium reasoning**

## Mandatory provider binding
Use exact provider-qualified model IDs throughout this execution plan:
- Grok 4.7: `xai/grok-4.7` only.
- Luna 5.6: `openai/gpt-5.6-luna-fast` only.
- SOL 5.6: `openai/gpt-5.6-sol` only.

Kilo 7.8.8 exposes Luna 5.6 under the exact ID `openai/gpt-5.6-luna-fast`; High and Extra High have both been live-tested. `openai/gpt-5.6-sol` High and Extra High are also live-tested.
- Never use `openrouter/*` for Grok, Luna, or SOL unless the owner explicitly changes this policy. If an approved provider/model is unavailable, follow provider failover instead of selecting an OpenRouter alias.

Read Prompt 1 first. Prompt 1 defines methodology; this file defines the ordered work.

## Immutable starting identity
Historical best candidate:
- version: 3.0.0
- build ID: 3.0.0+src.5c4d098cfb36
- userscript SHA-256: 455BE99A0146219897E4736AB715F37508AA3DB56AC9B127CFFA2FE93FC3858F
- exact copied editable source: `source\`
- original editable provenance: `C:\Users\ajaxy\cbm-copied-work-20261018`
- immutable handoff snapshot: `baseline\CBM_CURRENT_snapshot\`
- legacy release requirements: `requirements\release-program-snapshot\`

The copied source must be treated as the starting product, not older `cbm-final-exact-worktree`, Round 8, or 7de480c-only builds.

## Startup sequence
1. Read:
   - `README.md`
   - Prompt 1
   - `CONTROL\MODEL_ROUTING.md`
   - `CONTROL\QUOTA_AND_PHASES.md`
   - `CONTROL\ACTIVE_SPRINT.md`
   - `CONTROL\RELEASE_STATE.md`
   - observer current state.
2. Verify `source\dist\chatgpt-backup-manager.user.js` is still 455BE99A... before product mutation.
3. Verify the copy-validation summaries under `baseline\copy-verification\`.
4. Inspect Git HEAD, branch, remote, status, and unexplained changes in `source\`.
5. Verify project toolchain. Prefer the existing portable Node at:
   `C:\Users\ajaxy\cbm-node-20261018\node-v24.22.0-win-x64`
   if it still reports compatible Node 24.x and npm 11.x. Do not alter the global Node installation unnecessarily.
6. Verify Kilo globally sees `playwright-real-chrome` and the target remains Abhi / Chrome Profile 1. Then separately require the exact browser worker to pass the worker-level capability handshake in `CONTROL\MODEL_ROUTING.md`; global MCP connectivity is not enough.
7. Do not mutate browser/account content until source/build identity is reconciled and the exact browser worker has passed its capability handshake.

## Git canonicalization
The new workspace must have one active development branch only.
Target branch name:
`agile/latest-cbm-development-20261022`

The copied source repository currently carries the final candidate as working-tree changes over historical Git ancestry. Preserve every copied change.

Procedure:
1. inspect current Git status and remote;
2. confirm excluded transient directories did not become part of the new canonical baseline;
3. create/switch to the target branch without discarding working changes;
4. stage only the intended canonical product/docs/tests/config state;
5. create one baseline commit representing the imported 455BE99A source state;
6. build and hash before or immediately after the commit to prove the committed content corresponds to the intended candidate;
7. push the branch to the existing GitHub remote if authenticated access is available;
8. never force-push;
9. record commit SHA and remote result in RELEASE_STATE and observer state.

If commit/push would include suspicious credentials, profile data, raw account data, transient evidence, or generated disposable archives, stop that Git action and repair ignore/scope first.

## Baseline validation
Before feature mutation:
- run typecheck;
- run lint;
- build;
- verify resulting userscript hash.

The expected exact hash is 455BE99A... if source/toolchain/build inputs are unchanged.

Because the previous release evidence passed 153 unit/contract files and 1,059 tests plus browser/release gates, do not waste the first hours blindly rerunning every historical test before the source is confirmed. Once exact reproduction is proven, run the broad baseline gate appropriate to time and environment and record it as fresh current-workspace evidence.

A hash mismatch is a P0 provenance issue. Do not begin live repair work until explained.

## Current requirement authority
Use the frozen legacy release program as starting requirements, not as automatic current PASS evidence.
Important files:
- `requirements\release-program-snapshot\01_RELEASE_DEFINITION.md`
- `02_SDLC_PROCESS.md`
- `03_TRACEABILITY_MATRIX.csv`
- `04_BACKLOG.csv`
- `05_TEST_STRATEGY.md`
- `06_OWNER_DECISIONS_AND_TASKS.md`
- `07_RULES_AND_SAFETY.md`
- `08_WORKING_METHOD.md`
- tail of `09_STATUS_LOG.md`

Working/current projections belong in CONTROL and observer state. Do not modify the frozen snapshot.

## Completion-driven execution sequence
Follow `CONTROL\QUOTA_AND_PHASES.md` and `CONTROL\MODEL_ROUTING.md`.

Normal development is completion-driven. Do not pace foundation, functional E2E, defect repair, or resilience work around intermediate clock targets. Advance according to dependency, severity, blocker impact, evidence value, risk reduction, and downstream unblock value.

### PHASE 1 - foundation/readiness
Parent: `xai/grok-4.7` Medium.
Default worker: `openai/gpt-5.6-luna-fast` High.
Use `openai/gpt-5.6-luna-fast` Extra High for source reconstruction, Git/provenance ambiguity, or non-trivial setup defect.
Use `openai/gpt-5.6-sol` High for genuine architecture/provenance decisions and for escalation according to the two-Luna blocker rule in `CONTROL\MODEL_ROUTING.md`.

Required Phase 1 outcomes:
1. exact source baseline confirmed;
2. correct portable toolchain confirmed;
3. canonical Git branch/checkpoint established and GitHub synchronized if possible;
4. current working requirement/sprint state initialized;
5. VS Code/Kilo operating from this root;
6. Playwright MCP connectivity verified without changing chats;
7. current installed userscript identity determined;
8. first real E2E sprint defined from live current evidence;
9. all outputs redirected inside this workspace.

Do not spend Phase 1 rewriting product UI based only on old screenshots.

### PHASE 2 - functional E2E
Default worker: `openai/gpt-5.6-luna-fast` High for navigation/execution and `openai/gpt-5.6-luna-fast` Extra High for implementation/debug.

Real user path:
1. exact script installation/identity in Violentmonkey;
2. ChatGPT load in Abhi profile;
3. launcher interaction;
4. Manager open/close/reopen;
5. destination selection and native picker;
6. scan/inventory;
7. selection behavior;
8. projects, instructions, Project Sources, attachments;
9. Full Export;
10. archive review;
11. Incremental Sync;
12. Current Thread;
13. Recovery.

Every persistent failure receives a stable blocker ID. A new theory does not reset the blocker. Every confirmed product failure becomes its own fresh-context sprint unless multiple failures clearly share one root cause. Same-blocker retries must obey `CONTROL\MODEL_ROUTING.md`.

Defect loop:
reproduce -> bind evidence -> failing/falsifiable regression -> root cause -> smallest fix -> focused tests -> build -> live Playwright/native verification -> broader regression -> persist -> commit/push -> resume E2E.

Do not postpone a clear P0/P1 defect just to continue discovering more failures.

## External-feedback logging during all phases
Whenever a worker wants independent high-quality model feedback, it must create an outreach pair in:
`ChatGPT web interface suggestions outreach\OPEN\`

Example:
- `OUTREACH-0001_QUESTION.md`
- `OUTREACH-0001_SUGGESTION.md`

Fill the QUESTION completely and leave SUGGESTION pending. Append the index. Continue safe work elsewhere unless truly blocked.

Do not wait for the owner to invoke ChatGPT web.

### PHASE 3 - resilience/completeness
Default worker: `openai/gpt-5.6-luna-fast` Extra High for difficult runtime/browser work.

Priority scenarios:
- Stop during a real run;
- KBUG-011 interruption/reload with at least one durable commit;
- reconnect with zero automatic continuation;
- explicit Resume of the same durable lineage;
- one terminal status only;
- no torn/temp artifacts;
- transient and persistent network failures;
- retry/deferred failure behavior;
- browser/service-worker restart;
- missing/corrupt index;
- filesystem-first recovery;
- attachment and attachment re-sync;
- Project Source persistence;
- renamed/project/title edge cases;
- starred/archived/pinned state;
- duplicate titles and canonical identity;
- pagination and large histories;
- branches and unusual message shapes;
- images, files, Canvas, Markdown, DOCX, Unicode;
- collision behavior;
- transaction cleanup;
- archive index integrity.

For data-integrity scenarios verify multiple surfaces:
- actual output bytes;
- SHA-256 claims;
- SQLite quick/integrity checks and foreign keys;
- revision/current-pointer state;
- run IDs and item counts;
- transaction states;
- Problems and Review projections;
- forensic/activity logs;
- BACKUP_COMPLETE / execution-report consistency.

Escalate state-machine, writer coordination, race, SQLite, or corruption-risk ambiguity to `openai/gpt-5.6-sol` High/Extra High according to MODEL_ROUTING. Do not use SOL just because a test is slow. Separately, after two Luna failures on an orchestration/tooling/MCP/worker-capability blocker without objective major progress, escalation to `openai/gpt-5.6-sol` High is mandatory.

## Browser capability and execution surface

Browser-critical work should run in a fresh top-level Kilo worker session so that worker performs normal Kilo/MCP initialization.

Do not assume a Kilo `task` child inherits custom MCP tools. A `task` child may use the browser only if that exact child proves `playwright-real-chrome` exists in its own tool surface and passes a harmless target/attachment smoke test.

Before substantive browser work the exact worker must prove:
1. exact approved provider/model/reasoning;
2. `playwright-real-chrome` tools in that worker's tool surface;
3. Abhi / Profile 1 target;
4. browser ownership safely claimable;
5. one harmless browser operation succeeds;
6. intended ChatGPT target can be identified/attached without mutating account/chat content.

A global `kilo mcp list` showing connected proves environment configuration only. It does not prove worker-level capability.

If the capability gate fails, record `ORCHESTRATION_CAPABILITY_FAILURE`, release ownership, persist/reuse the stable blocker ID, and exit without browser/product mutation.

`runtime\e2e-001\mcp-stdio.js` and similar manual stdio/JSON-RPC bridges are diagnostic artifacts only. Do not extend them into another retry unless a fresh higher-level diagnostic explicitly approves that changed condition and defines a smoke test.

### Current `MCP-BROWSER-CAPABILITY-001` route
Read `analysis/MCP-BROWSER-CAPABILITY-001-sol-high.md` and `analysis/MCP-BROWSER-CAPABILITY-001-sol-high-2.md` before another capability experiment. The standalone top-level CLI preflight already failed and the contemporaneous Kilo log recorded `playwright-real-chrome` as `status=failed`, `server unavailable` before inference. Do not repeat that standalone launch.

The next materially different test is `VSCODE-PRIMARY-NATIVE-MCP-EXPOSURE-002` in the already-open canonical VS Code/Kilo window. First inspect that extension-managed server's native MCP status. If Playwright is failed, stop at `SERVER_INITIALIZATION_FAILED` and diagnose startup/transport. Only if connected, create one new top-level primary `code` task in that same window using `openai/gpt-5.6-sol` High and perform exposure-only native-tool inventory. No browser calls, ownership claim, account/product interaction, CLI worker, bridge, or configuration mutation is allowed in that smoke.

## Blocker retry and escalation

A persistent observable blocker keeps the same blocker ID across new theories and fresh contexts.

Luna may fail at most **two bounded attempts per stable blocker** before escalation becomes mandatory when objective major progress has not occurred.

Attempt 2 must test a documented changed condition with an explicit falsification/smoke criterion. It must not repeat attempt 1 unchanged.

Major progress requires the old blocking gate to be cleared, the previously failing smoke/test to pass, or execution to reach a genuinely new downstream blocker. More logs, a different theory/prompt/bridge/error, extra reasoning, or partial setup without clearing the gate is not major progress.

For ordinary product blockers after Luna failure 2 without major progress:
`fresh xai/grok-4.7 High -> openai/gpt-5.6-sol High if unresolved/architectural`.

For orchestration/tooling/MCP/worker-capability blockers after Luna failure 2 without major progress:
**fresh openai/gpt-5.6-sol High immediately**.

There is no Luna attempt 3 on the same unresolved blocker. If the old blocker is genuinely cleared and a new downstream blocker appears, assign the new blocker its own ID and retry budget.

The Grok Medium parent classifies and delegates. It must not spend a long sequence reverse-engineering the same integration blocker itself.

### PHASE 4 - SOL deep detailed work, 01:30 to 02:35 IST on 2026-10-23
This phase is explicit and mandatory unless safety or a critical unfinished transaction requires short closure first.

Stop launching long browser/export cycles. Persist live state and hand model-compute-heavy tasks to **`openai/gpt-5.6-sol`**, primarily Extra High.

Run fresh SOL contexts for:
1. whole-codebase architecture audit;
2. state machine, retry, abort, resume, recovery and concurrency audit;
3. SQLite/archive transaction, revision and anti-downgrade integrity audit;
4. browser/ChatGPT DOM fragility audit;
5. privacy/security/data-retention audit;
6. performance, large-history and memory/streaming audit;
7. test-quality audit: false greens, weak assertions, fixture blind spots, mutation gaps, stale evidence;
8. dead code, duplicated logic, technical debt and maintainability audit;
9. exact 197-requirement -> code -> test -> current-hash evidence reconciliation;
10. ranked post-02:35 engineering backlog.

Each audit writes to `analysis\` and must separate:
- confirmed defect;
- plausible defect requiring runtime falsification;
- missing evidence;
- architectural improvement;
- test improvement;
- cleanup/debt;
- already adequately proven.

Do not immediately implement every Phase 4 finding. Preserve a prioritized, falsifiable post-02:35 backlog so Grok can continue execution after the OpenAI boundary.

## Browser operating discipline
Real browser target:
- Abhi Chrome profile;
- Profile 1;
- `playwright-real-chrome`.

Before browser use:
1. claim `CONTROL\BROWSER_OWNERSHIP.json`;
2. observe available tabs and current app state;
3. avoid coordinate clicking when semantic DOM/accessibility controls are available;
4. capture pre-state when mutation matters.

After browser use:
1. capture post-state;
2. verify semantic + rendered state;
3. verify data/output state where applicable;
4. persist evidence;
5. release browser ownership.

Throwaway account means product testing may mutate its test conversations when required, but never use browser convenience as an excuse to skip archive correctness or privacy validation.

## Testing discipline
Use the smallest gate that falsifies the current hypothesis first.

Typical order:
1. exact focused unit/contract regression;
2. typecheck/lint when changed surfaces require it;
3. build;
4. targeted browser/runtime case;
5. relevant subsystem suite;
6. broader/full chain at coherent candidate boundaries.

Do not rerun a large suite unchanged after an environmental/tool failure. Diagnose first.

A code change after a live-qualified candidate creates a new candidate hash and invalidates hash-bound live evidence until retested.

## Output organization
All newly produced material must stay under this workspace:
- disposable archive runs -> `runtime\disposable-archives\<case>\`
- temporary downloads -> `runtime\downloads\`
- browser runtime metadata -> `runtime\browser-state-evidence\`
- screenshots -> `evidence\screenshots\`
- Playwright traces/reports -> `evidence\playwright\`
- unit logs -> `evidence\unit\`
- browser qualification -> `evidence\browser\`
- native UI/Word/Docs evidence -> `evidence\native\`
- SQLite/integrity evidence -> `evidence\sqlite\`
- Markdown/DOCX/output fidelity -> `evidence\output-fidelity\`
- sprint summaries -> `evidence\sprint-records\`
- candidate artifacts -> `releases\candidates\<hash-prefix>\`
- latest accepted pointer/artifact -> `releases\current\`
- deep audits -> `analysis\`

Do not scatter new output into historical TempWork folders.

## Requirement closure
A requirement is current PASS only when the evidence appropriate to that requirement exists for the relevant current candidate or is genuinely hash-independent.

Maintain a working copy derived from the legacy 197-row matrix.
After each relevant test:
- update status;
- point to current evidence;
- identify the build/hash;
- mark stale historical evidence separately.

Do not edit the immutable legacy snapshot.

## External ChatGPT web review
The outreach folder is an always-on audit channel.
The parent should log:
- bugs that remain ambiguous after a meaningful attempt;
- integration failures involving Kilo/Playwright/Chrome/Violentmonkey;
- architecture questions with multiple credible solutions;
- data-integrity concerns;
- test gaps where an independent reviewer may expose a blind spot;
- repeated failures before SOL escalation if external review could help.

When an adjacent SUGGESTION file becomes populated:
1. parent reads it;
2. never accept it as truth automatically;
3. open a fresh worker context;
4. falsify the suggestion against source/evidence;
5. implement only supported parts;
6. validate normally;
7. move the pair to RESOLVED with evidence, or ARCHIVE with reason.

## GitHub synchronization
The new workspace is intended to become the canonical implementation line.

For each accepted coherent sprint:
- commit only validated intended changes;
- use meaningful sprint/defect IDs in commit messages;
- push the active development branch when authenticated access is available;
- record commit and push result;
- never force-push;
- do not merge historical PR 139 unless separately and explicitly authorized by the owner.

At coherent release/checkpoint boundaries create a durable checkpoint/tag only after the working tree and candidate identity are understood.

## Provider failure and continuity
The parent is `xai/grok-4.7` precisely so OpenAI-provider quota exhaustion does not stop orchestration. Never substitute `openrouter/*` for the approved xAI/OpenAI routes.

If `openai/gpt-5.6-luna-fast` or `openai/gpt-5.6-sol` fail due quota:
- record unavailable state;
- preserve the current task;
- reroute executable work to `xai/grok-4.7` High/Medium as appropriate;
- continue independent work;
- do not repeatedly hammer the unavailable provider;
- probe after reset and restore routing only on success.

If Grok worker capacity is constrained, keep the parent lightweight and prioritize persistence, scheduling, and small bounded work until capacity returns.

## Completion target by 02:35
Aim to leave:
- one canonical editable source tree;
- one active Git development line;
- reproducible candidate/build identity;
- functioning Kilo + Playwright real-Chrome loop;
- live user paths either validated or represented by precise current defects;
- each fixed defect backed by tests and realistic evidence;
- current requirement/evidence state;
- archive/SQLite/output fidelity checks as far as time permits;
- no unexplained active source forks;
- all unresolved high-value questions logged in outreach;
- Phase 4 SOL deep-audit pack;
- ranked continuation backlog.

Work completion is the priority. Quota consumption is subordinate to durable product progress.

## Reporting
Do not constantly ask the owner for routine decisions. Persist progress continuously.
Stop only for:
- an owner-only attestation;
- a credential/captcha/2FA barrier;
- a safety-sensitive ambiguity;
- genuinely impossible continuation after sanctioned alternatives;
- explicit owner interruption.

When interrupted, leave a complete disk handoff so a fresh Grok parent can resume without chat history.
