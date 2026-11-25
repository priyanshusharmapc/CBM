# Edge Case and Blocker Recovery Authority

## Purpose
This file governs blockers, edge cases, tool failures, context compaction, ownership ambiguity, stale state, provider failure, and unexpected runtime conditions during the autonomous CBM SDLC.

A blocker is a routing and diagnosis event, not a release-completion condition.

## Mandatory context recovery
At every blocker, and immediately after any context compaction, refresh:
1. AGENTS.md
2. PROMPTS/00_AUTONOMOUS_SDLC_MASTER.md
3. PROMPTS/01_RALPH_FRESH_CONTEXT_METHODOLOGY_PROMPT.md
4. PROMPTS/02_DETAILED_EXECUTION_ORCHESTRATION_PROMPT.md
5. CONTROL/MODEL_ROUTING.md
6. this file
7. CONTROL/ACTIVE_SPRINT.md
8. CONTROL/PROVIDER_STATE.json
9. CONTROL/BROWSER_OWNERSHIP.json
10. .development-observer/CURRENT_STATE.json
11. .development-observer/PROJECT_STATE.md
12. .development-observer/NEXT_ACTIONS.md
13. relevant issue, validation, requirement, and release state.

Then re-observe live reality before mutation.

## Recovery sequence
For an unresolved condition:
1. preserve the stable blocker ID;
2. identify the exact observable gate;
3. classify the failure;
4. collect the smallest evidence that distinguishes plausible causes;
5. choose the least intrusive capable adapter;
6. change one relevant condition;
7. perform the smallest safe operation;
8. verify the observable result;
9. persist the changed condition and failed hypotheses;
10. continue, revert, or escalate through CONTROL/MODEL_ROUTING.md.

An unchanged failed call is not repeated blindly.

## Blocker classes
Classify the failure as one or more of:
- wrong target or stale handle;
- browser/profile identity ambiguity;
- ownership conflict or stale ownership claim;
- timing/readiness;
- malformed input or path;
- permission/authentication;
- provider quota/rate limit;
- connector/session failure;
- dependency/environment drift;
- unsupported adapter operation;
- implementation defect;
- test-harness defect;
- data-integrity/corruption risk;
- external transient condition;
- genuine owner-only boundary;
- safety-sensitive ambiguity.

A new theory does not create a new blocker when the observable gate is unchanged.

## Unattended-operation rule
Routine owner input is not a dependency.

The owner is assumed unavailable for ordinary execution.

Owner interaction is reserved for:
- AUD-016 in the owner's own account;
- final governance/release acceptance;
- unavoidable credential, captcha, or 2FA action;
- a genuine safety-sensitive ambiguity that project authority cannot resolve.

Independent safe work continues while an owner-only boundary exists elsewhere.

## Model escalation and parallel recovery
Model escalation is governed only by CONTROL/MODEL_ROUTING.md.

Do not create a second Luna 6 Max attempt on the same unresolved stable gate.

The owner permits up to four bounded child workers in addition to the parent. Independent workers may investigate separate blockers or separate falsification slices concurrently, but they must not duplicate the same unchanged attempt or violate source/browser ownership.

While one blocker is waiting on a long-running process or external condition, independent safe release work should continue in other workers when available.

## Adapter switching
Use the adapter that matches the surface:
- Playwright for browser DOM, accessibility, network, and web state;
- bounded Windows desktop automation for native dialogs and desktop applications;
- PowerShell/Win32 or Desktop Commander for bounded process/filesystem inspection;
- relevant local application or renderer for output QA;
- deterministic local scripts for parsing/verification when appropriate.

Tooling limitations are not stops when another approved adapter can safely prove the same invariant.

## Browser identity and ownership
Real-browser product automation is restricted to Abhi / Chrome Profile 1.

No other Chrome profile may be controlled for CBM testing.

Before mutation:
- reconcile CONTROL/BROWSER_OWNERSHIP.json against live reality;
- positively identify the Abhi/Profile 1 Chrome window and intended chatgpt.com tab;
- distinguish the Playwright Welcome/connect page from the product target;
- claim one-browser ownership only when safe.

Never close another profile or unrelated window to simplify automation.

## Native directory picker
For showDirectoryPicker or another OS-native chooser:
- positively identify the CBM control that invokes the directory picker;
- avoid a browser adapter that intercepts and prevents native behavior;
- switch to bounded desktop automation if required;
- identify the newly opened Chrome-owned chooser;
- use semantic/native controls when available;
- otherwise use verified window-relative coordinates;
- select only the intended disposable archive path inside the canonical workspace;
- verify the chooser closes;
- verify CBM accepts the directory;
- return to browser verification.

Unrelated File Explorer windows are out of bounds.

## Desktop targeting
Preferred order:
semantic/native control -> accessibility identity -> live verified window bounds -> relative coordinate -> absolute coordinate.

Capture a bounded screenshot when it materially reduces ambiguity.

Foreground control is temporary. Restore or minimize automation-opened applications when practical.

## Filesystem sandbox
All created/downloaded/test artifacts remain under:
Z:\ChatGPT_Workspace\TempWork\Latest_ChatGPT_Backup_Manager_Development

Preferred bounded areas:
- runtime/disposable-archives/
- runtime/downloads/
- runtime/output-qa/
- runtime/browser-state-evidence/
- evidence/
- releases/

No broad recursive deletion.
No force reset of unexplained work.
No deletion of unrelated user files.
No browser-profile wipe.
No process kill by executable name when user-owned instances may exist.

## Output QA and cleanup
For release-relevant generated output:
1. inspect the actual file;
2. open/render it when appropriate;
3. verify semantic completeness;
4. inspect visual quality;
5. preserve compact evidence;
6. close automation-opened temporary viewers;
7. remove only the disposable QA/download copy inside its bounded runtime folder.

Canonical archive state, release candidates, source, evidence, and user-owned files are never cleanup targets.

## Provider and quota failure
Persist the exact provider/model failure and current task/blocker state.

Do not hammer an unavailable provider.

Continue independent work or advance through the approved routing ladder where justified.

When the default model becomes available again, ordinary execution may return to the default line.

## Ownership ambiguity
A persisted ownership claim is a hypothesis until reconciled with live reality.

Do not overwrite or steal an ownership claim merely because the historical worker is not visible in chat.

Use live process/session/browser evidence to determine whether the owner is active, stale, or safely releasable.

## Stop rule
The overall release program stops only at:
- agent-complete release state;
- an explicit owner stop;
- a genuine owner-only action with no independent work remaining;
- an unavoidable safety boundary.

Adapter failure, context compaction, a native picker, quota reset, changed PID, or one model failure is not by itself a stop condition.