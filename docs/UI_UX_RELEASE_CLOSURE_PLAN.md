# UI/UX release closure plan

Date: 2026-12-11. Author: Grok CLI 4.7 at high effort, on branch `priyanshusharmapc/cbm-uiux-u0-u1`.

This plan closes the UI/UX evidence for one exact build. It does not score the UI. It does not authorize product release.

## 1. What this plan is, and what it is not

UI/UX qualification here means the synthetic manager: copy, disabled reasons, Logs, Results, Problems, Archive actions, and the captures and gates that show them.

Overall product release is a separate decision. `STATUS.md` and `AGENTS.md` keep the lifecycle at `LIVE_BACKUP_RESTORATION_IN_PROGRESS`. READY stays withheld until the owner-authorized exact-build signed-in path is proven. A future UI score, even one that clears the section 5.3 threshold in `UIUX_PHASE_COORDINATION.md`, does not by itself authorize release, publication, merge, or signed-in qualification.

Suite B (real browser and userscript manager) was not run. No signed-in ChatGPT account was used. Frozen release-candidate files were not modified. Nothing was pushed, merged, published, or written to Drive.

## 2. Exact build

| Field | Value |
| --- | --- |
| Branch | `priyanshusharmapc/cbm-uiux-u0-u1` |
| Commit under test | `5462672f6200b613a1cdb44da2593d5543dba712` |
| HEAD:src | `049aecfdbab16a68033ab2ddafefd60b588b4cea` |
| Build | `3.1.0+src.21ed334b08c1` |
| Node / npm | v24.22.0 / 11.19.0 |
| Chrome | 158.0.8127.108, system install, synthetic Playwright harness only |
| Worktree at the gates | clean |

The build id is the content hash the build stamps from `src/`. It is not the HEAD:src git id. Dist on disk matched this build before and after every gate.

No product or test source changed after `5462672`. The Logs message fix and the fail-closed Current Thread sentence are already in that commit. This document is the only later documentation change, and it does not change `src/` or the build id.

## 3. Model routing used

Owner routing is section 6 of `UIUX_PHASE_COORDINATION.md` (2026-12-11), which supersedes older Kiro assignments in that brief.

The live worker process was `grok.exe --model grok-4.7 --reasoning-effort high`. Kiro was not used. No quota-exhaustion message was returned. `grok usage` from this worker could not read the plan limit (`Run /usage inside grok instead`); that is not a quota-exhaustion message. Claude Sonnet was not substituted.

Opus 5.5 at XHigh, on the owner's Claude account, in a fresh conversation, is the only scorer. This plan prepares that review. It does not start it and does not assign a score.

## 4. Eleven UI gates on this commit

Logs: `test-results/ui-closure-5462672/logs/`. Progress: `test-results/ui-closure-5462672/progress.txt`.

The first nine gates were already complete on this clean HEAD before this pass. They were not rerun. Browser qualification and harness were then run on the same HEAD and the same build. Each log header records the HEAD, HEAD:src, and build.

| Gate | Result |
| --- | --- |
| build | exit 0 |
| typecheck | exit 0 |
| lint | exit 0 |
| unit-all | 1468 passed, 1 skipped; exit 0 |
| suite-a | 13 passed; exit 0 |
| unit-ui-int-deprev | 15 passed; exit 0 |
| t046 | 13 passed; exit 0 |
| r3-refresh-outputs | 1 passed; exit 0 |
| production-entrypoint-full | 108 passed; exit 0 |
| browser-qualification | 132 passed; exit 0 |
| harness | 1517 passed, 18 skipped, plus 12 and 3 passed (2 skipped) and 15 Playwright passed; `HARNESS PASS`; exit 0 |

The browser-qualification and harness header line `# command:` was written as `System.String[]` because the runner printed the PowerShell array with `ToString()`. The npm output inside each log is the command that actually ran. Adjacent notes, which do not rewrite the execution output, are `logs/browser-qualification.command-note.txt` and `logs/harness.command-note.txt`. The harness gate had already exited when that correction arrived, so its header was not rewritten. The runner now joins the argument array for any later run.

Browser qualification includes the legacy Current Thread refusal, which still requires the phrase "cannot be resumed safely", and the tampered-summary Resume test. Both passed inside the 132. The assertion was not weakened. An earlier full-suite timeout of that Resume test, on an older commit, did not recur on this run.

## 5. Same-build captures

Directory: `test-results/ui-closure-5462672/captures/`.

Nine synthetic capture tests passed (7.5 minutes) against dist build `3.1.0+src.21ed334b08c1`. No signed-in profile and no downloads. Viewports are 1024×768, 1440×900, and the 944×768 strip used to measure the narrow manager panel.

`CAPTURE_VERIFY.txt` records 112 PNG files, 112 metadata shots, and 0 binding errors. For every shot, the PNG pixel size matches the size in the file name, `innerWidth`/`innerHeight` match the recorded viewport, and both `buildMarker` and `hostBuildId` are `3.1.0+src.21ed334b08c1`. `SHA256_MANIFEST.txt` lists a SHA-256 for every capture file except the manifest itself.

`test-results/opus55/audit-wip1/` is an older dirty-tree capture of build `3.1.0+src.d21e0eb9c216`. It is not evidence for `5462672`. Those Logs images do not show row messages because that tree had not yet included the message renderer.

## 6. Findings matrix

The prior review on commit `17837d9` is a checklist only. Its numeric score is not evidence for this build and is not repeated here. Classification uses current source, the gates above, and the current-build screenshots.

| Prior finding | Class | Current evidence |
| --- | --- | --- |
| Logs rows showed only the event code, not the human-readable message | Fixed | `activityEventDetail` appends the message at every severity. Browser test `Logs C2` requires `Backup Manager opened.` on `ui.manager-opened`. Capture `idle-logs-1440x900.png` shows messages such as `bootstrap.browser-started · Browser userscript bootstrap started.` Metadata for every Logs shot: message count equals row count, and the on-screen sample contains the message. 5/5 Logs shots passed that check. |
| Legacy Current Thread refusal lost "cannot be resumed safely" | Fixed | `failed-legacy-resume-results-1440x900.png` shows that sentence, says no ChatGPT request was made, and keeps the next step. Production-entrypoint 108/108 and browser qualification 132/132 include the assertion. |
| Pause and Skip were active before the run lease | Fixed | `lease-wait-run-1440x900.png`: both controls are disabled, with "Pause and Skip become available when the backup starts. Stop can still cancel it now." |
| Refused Scan was silent | Fixed | `run-active-dashboard-scan-refused-1440x900.png`: "Scan not started: another archive operation is already in progress. No ChatGPT request was made." |
| Results had no Problems route and no failed-conversation title | Fixed | `attention-results-1440x900.png`: heading "Backup completed with attention required", line "Needs attention first: Other selected fixture.", and a visible Open Problems button. Technical details stay collapsed. |
| Problem-card Copy and state-change feedback were missing; label still said Open Activity | Fixed | `attention-problems-after-card-actions-1440x900.png` shows two real cards, the button Open Logs, and "Left for later." The P1 browser test requires Copy to report "Copied" or "Could not copy" before a later action replaces that slot. |
| Refresh-failure card hid real problem entries, and a count showed one | Fixed in the suite; screenshot of that exact overlay is not in this bundle | P1 test "real problem entries are kept" passed inside the 132. The attention Problems shot shows two cards and the heading "2 durable problems require attention", matching the visible list. |
| Disabled Archive and Verify controls had no reason | Fixed | `S3-invalid-index-archive-1440x900.png`: Verify, Refresh outputs, and derived copies are disabled, each with a visible reason. The plain explanation names Attach or reattach. The SQLite text sits under that explanation. |
| Refused-rebuild copy was a dead end | Fixed | The same Archive shot tells the operator to rebuild with Attach or reattach. S3b browser tests in the 132 cover refused rebuild without byte changes. |
| Shell status used raw technical wording | Partially fixed; remainder not changed | Results body copy is plain. The shell ticker still ends with the T030 headline (`T030 partial` on the attention shot). The source comment at the status assignment says the ticker keeps the counts and the T030 classification, and browser tests assert that token. Removing it is not authorized by the current contract. |
| Dashboard showed interface version, the same archive id twice, quick_check, and the release token | Still open; not changed | `idle-dashboard-1440x900.png` still shows "Interface version: production-entrypoint-1" and the archive id as Destination. The fact list below the fold still includes Archive identity (same id), Last verification with `quick_check`, and Compliance mode. The interface-version row is asserted by the browser suite. The release token is owner question Q5. No approved requirement authorizes deleting those rows. |
| Step strip, lineage wording, and copy polish | Still open as polish | Not given a separate approved requirement in this pass. No product edit. |
| Evidence gaps for the states above | Fixed for the captured states | This bundle. The refresh-failure overlay and the six T046 layout PNG are still test evidence rather than shots in this folder. T046 itself passed 13/13. |

## 7. Owner decisions left explicit

These are not decided here. Section 7 of `UIUX_PHASE_COORDINATION.md` is the list.

| Item | Left as |
| --- | --- |
| Q2 | Launcher click opens the menu and the manager. Not redesigned. |
| Q3 | Skip label and whether Skip means the current item or the next unstarted item. The control still says "Skip current item". |
| Q4 | Out-of-scope features stay out: select-all Project Sources, log level filter, copy-one-event, in-Logs auto-scroll toggle, Open Offline Reader. |
| Q5 | Dashboard still shows the governance token in Compliance mode. Plain-text replacement was not chosen. |
| Q8 | Import stays in the fallback disclosure. Spec 38.1 is not reconciled in Drive by this plan. |

## 8. Completion criteria for the UI evidence package

The package for this commit is complete when all of the following are true. They are true for `5462672` / `3.1.0+src.21ed334b08c1`.

1. The worktree at the gates was clean and the dist build id matched the log headers.
2. All 11 gates exited 0 on that HEAD, with the pass counts in section 4.
3. The fail-closed Current Thread sentence and the no-provider-request behavior still hold.
4. Logs rows show the human-readable message at baseline verbosity, in a current-build screenshot and in metadata.
5. Captures carry viewport, build, and SHA-256 binding, and the verifier reports 0 errors.
6. Owner questions Q2, Q3, Q4, Q5, and Q8 are recorded and not silently decided.
7. No UI score is written in this repository as the score for this build.

Still outside this package, on purpose:

- Suite B.
- Signed-in qualification.
- An Opus 5.5 XHigh score.
- Any change to frozen candidate bytes, Drive, or the release decision.

## 9. Handoff for a fresh Opus 5.5 XHigh review

The coordinator dispatches this on the owner's Claude account. Start a fresh conversation. Use Opus 5.5 at XHigh and verify the live account, model, and effort before scoring.

Pass only:

- this plan;
- commit `5462672f6200b613a1cdb44da2593d5543dba712`, HEAD:src `049aecfdbab16a68033ab2ddafefd60b588b4cea`, build `3.1.0+src.21ed334b08c1`;
- `UIUX_PHASE_COORDINATION.md` section 5.3 rubric and the section 5.2 checklist;
- `test-results/ui-closure-5462672/captures/` (PNG, metadata, `SHA256_MANIFEST.txt`, `CAPTURE_VERIFY.txt`);
- the eleven gate logs and `progress.txt`.

Do not pass old review transcripts, draft scores, or the numeric result of the `17837d9` review. Score only from the current-build captures and the current tests. Withhold any point that has no linked capture or test. Do not treat a UI score as product-release authorization.

## 10. What remains after this plan

The next action is the fresh Opus review described in section 9. After that review, owner questions in section 7 and any score finding that needs a product change come back as a new authorized task. Suite B and signed-in qualification stay blocked until a separate current authorization.
