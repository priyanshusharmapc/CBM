# UI/UX release closure plan

Date: 2026-12-11. Updated after the follow-up repairs on branch `priyanshusharmapc/cbm-uiux-u0-u1`.

This plan records the exact build, the gates, the captures, and the owner decisions that were applied. It does not score the UI. A UI score does not authorize product release.

## 1. What this plan is

UI/UX qualification here is the synthetic manager: copy, disabled reasons, Logs, Results, Problems, Archive actions, the launcher, and the captures and gates that show them.

Overall product release stays separate. `STATUS.md` and `AGENTS.md` keep the lifecycle at `LIVE_BACKUP_RESTORATION_IN_PROGRESS`. READY stays withheld until an owner-authorized signed-in path is proven. Suite B was not run. No signed-in ChatGPT account was used. Frozen release-candidate files were not modified. Nothing was pushed, merged, published, or written to Drive.

The prior numeric review on build `3.1.0+src.21ed334b08c1` is not a score for this build. The next review must start fresh.

## 2. Exact build

| Field | Value |
| --- | --- |
| Branch | `priyanshusharmapc/cbm-uiux-u0-u1` |
| Code commit under test | `3ce3b9909d1647b77d78ef62c42f952eae2e971d` |
| HEAD:src | `4c3c673055a1b7315c1c867984dd4f759c7b99c6` |
| Build | `3.1.0+src.86a6e9f900fc` |
| Node / npm | v24.22.0 / 11.19.0 (historical receipt for this 2026-12-11 build; current pins since 2026-12-21 are Node 26.15.1 / npm 12.2.3) |
| Chrome | 158.0.8127.108, system install, synthetic Playwright only |
| Worktree at the gates | clean |

The build id is the content hash stamped from `src/`. The gate `build` step and every later gate recorded this same build id. The capture provenance copies and this plan were written after those gates. They do not change `src/`, so the eleven gates were not re-run for this documentation.

Model: the live process was `grok.exe --model grok-4.7 --reasoning-effort high`. Kiro was not used. No quota-exhaustion message was returned. `grok usage` without a session still cannot show the plan limit from this worker (`Run /usage inside grok instead`). Session usage continued on `grok-4.7-build`.

## 3. Eleven gates on `3ce3b99`

Logs: `test-results/ui-closure-3ce3b99/logs/`. Each header records the HEAD, HEAD:src, build, and the exact command.

| Gate | Result |
| --- | --- |
| build | exit 0 |
| typecheck | exit 0 |
| lint | exit 0 |
| unit-all | 1472 passed, 1 skipped |
| suite-a | 13 passed |
| unit-ui-int-deprev | 16 passed |
| t046 | 13 passed |
| r3-refresh-outputs | 1 passed |
| production-entrypoint-full | 111 passed |
| browser-qualification | 135 passed |
| harness | 1521 passed, 18 skipped, plus 12 and 3 passed (2 skipped) and 15 Playwright passed; `HARNESS PASS` |

Earlier gate attempts on `8329cfa`, `8850cdd`, and `46b7fd8` failed and were fixed before this run. Those failures are not the evidence for this build. The passing run is the one above.

## 4. Captures

Directory: `test-results/ui-closure-3ce3b99/captures/`.

`CAPTURE_VERIFY.txt` records 150 PNG files, 150 metadata shots, and 0 binding errors. Every PNG pixel size matches the size in its file name. Every shot's `innerWidth` and `innerHeight` match the recorded viewport. `buildMarker` and `hostBuildId` are `3.1.0+src.86a6e9f900fc`. `SHA256_MANIFEST.txt` lists a SHA-256 for every file in this directory except the manifest itself, including the provenance copies and `CAPTURE_RUN.txt`.

The 150-shot count is the verifier result after three Playwright invocations. `CAPTURE_RUN.txt` records each command and its exit status. Read-only copies of the spec and runner used for the completing rerun are in `provenance/`:

- `provenance/capture-states.spec.ts` is the generated spec Playwright loaded after `make-capture-spec.ps1` ran at the start of the exit-0 rerun.
- `provenance/capture-block.ts`, `provenance/make-capture-spec.ps1`, and `provenance/playwright.capture.config.ts` are the block, generator, and config from that same rerun.

The first invocation used an earlier generated spec. Later invocations regenerated `capture-states.spec.ts`, so that earlier file is no longer on disk. The production-entrypoint half of the spec is the committed `tests/browser/production-entrypoint.spec.ts` at `3ce3b99`, which was not edited during these captures. `test-results/opus55/audit-wip1/` and any capture script from another build stay out of this bundle.

Viewports include 1024×768, 1440×900, the 944×768 strip, and the six T046 widths on `t046-dashboard-*.png`.

States now in the bundle, beyond the earlier idle/attention/recovery set:

- active scan, Stop-scan dialog, and the HTTP 429 scan stall
- Logs during an active run, and Archive during that run (`S4-archive`)
- S2 Archive & Verify and S2 Settings
- Verify result (`Result: pass`)
- derived-copy generation, Refresh outputs waiting on its lease, and Refresh outputs after the lease
- refresh-failure on the invalid index
- troubleshooting-export status
- Recent run logs after the Results Logs action
- launcher Home, End, and Escape

## 5. Repairs in this build

| Item | What changed |
| --- | --- |
| Dashboard after a failed or partial run | The hero says the last backup needs attention and points to Results and Problems. |
| Invalid index | The hero names Choose archive, which is the highlighted control. Mode cards still say Attach. |
| Stale scan refusal | After the blocking operation ends, the scan badge returns to the found count. |
| S2 last run result | An interrupted run that is still `RUNNING` in the index is labeled interrupted and waiting for Resume. |
| Scan & Select | The existing `scan-live` action is on this page. Spec 9 puts the scan control on the scan screen. The empty copy no longer sends the user away. |
| Run elapsed | The elapsed tile advances during a held request and is not reset to zero by the next run render. |
| Failed run progress | A failed run shows `Failed` and `Run did not finish`. It is not labeled 100% complete. Success and cancel still use their existing percents. |
| Full Export confirmation | When no inventory is on screen, the confirmation says the run acquires the signed-in inventory at start. |
| Recent run logs | The Results Logs action scrolls to and focuses Recent run logs. |
| Problems on a failed legacy Current Thread | The new card has a title, badge, plain reason, Copy explanation, and the code under Technical details. A card already in the section is kept. |
| Launcher styling | Disabled menu actions stay visible, use a not-allowed cursor and reduced opacity, and point at a visible reason. |
| Launcher toggle | Primary click and Enter toggle the manager. The Menu button opens the menu. ArrowDown on the launcher still opens the menu. The icon was not moved. |
| Skip | The control is named Skip next conversation. The note says it skips the next conversation that has not started. The skip target in code is unchanged. |
| Acquisition row | The dashboard says `Acquisition: signed-in ChatGPT, manual Run only`, with `LIVE_BACKUP_RESTORATION_IN_PROGRESS` on the detail row. |
| Shell status | The ticker uses Complete, Partial, Stopped, or Failed. The `T030` token stays in Technical details and logs. |
| Dashboard facts | The row shows the stamped build. Destination is `attached local archive`. The archive id appears once. Verification leads with plain language and then `quick_check`. |
| Recovery preparation | Stop stays disabled until the Recovery run begins. That behavior was already covered and was not loosened. |

## 6. Decisions

Applied from the later owner direction and the existing specification:

| Topic | Decision recorded here |
| --- | --- |
| Q2 | Resolved locally by the owner directive: click and Enter toggle the manager; the menu has its own control. Drive spec 5 still describes the older click behavior. This task did not write Drive. That Drive sentence needs a later alignment. |
| Q3 | Skip still targets the next unstarted conversation. Only the label and explanation changed. |
| Q5 | Plain acquisition sentence, with the release token kept on a detail row. |
| T030 in the shell | Plain outcome word in the ticker. The token remains in Technical details. |
| Dashboard identity | Build stamp, one archive id, plain verification before `quick_check`. |
| Launcher disabled items | Stay visible and disabled, with a visible reason. They are not hidden. |
| Stop during Recovery preparation | Remains disabled. |
| Scan on Scan & Select | Kept. Spec 9 places the scan control on the scan screen, and the control is the existing `scan-live` action. |

Left unchanged:

| Topic | Status |
| --- | --- |
| Q4 | Deferred features stay out: select-all Project Sources, log level filter, copy-one-event, in-Logs auto-scroll toggle, Open Offline Reader. |
| Q8 | Import stays in the fallback disclosure. |

## 7. What a fresh Opus 5.5 XHigh review should receive

Start a new conversation on the owner's Claude account. Use Opus 5.5 at XHigh and verify the live account, model, and effort before scoring.

Pass only:

- this plan
- commit `3ce3b9909d1647b77d78ef62c42f952eae2e971d`, HEAD:src `4c3c673055a1b7315c1c867984dd4f759c7b99c6`, build `3.1.0+src.86a6e9f900fc`
- `UIUX_PHASE_COORDINATION.md` section 5.3 rubric and section 5.2 checklist
- `test-results/ui-closure-3ce3b99/captures/`, including `provenance/`, `CAPTURE_RUN.txt`, `CAPTURE_VERIFY.txt`, and `SHA256_MANIFEST.txt`
- `test-results/ui-closure-3ce3b99/logs/` and `progress.txt`

Do not pass old review transcripts or the numeric result from build `3.1.0+src.21ed334b08c1`. Withhold any point that has no linked capture or test. Do not treat a UI score as product-release authorization.

## 8. Still outside this package

Suite B, signed-in qualification, a score for this build, and any Drive or frozen-candidate change. The next action is the fresh Opus review in section 7.
