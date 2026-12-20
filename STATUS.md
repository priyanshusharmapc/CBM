# Project Status

Last reconciled: 2026-12-21

## P23 toolchain modernization (2026-12-21)

The build and qualification toolchain moves to Node `26.15.1` LTS (`.nvmrc`, mirrored in `.node-version`) and npm `12.2.3` (`packageManager`), with `engines` `>=26.15.1 <27` and `>=12.2.3 <13`. Node is development and CI tooling, not a user runtime requirement. A dependency-free `scripts/toolchain-preflight.mjs` compares the pins, `package.json` engines, lock root metadata, the G-OUT manifest, the running Node/npm, and `node`/`npm`/`npx` on the child `PATH`. It runs first in `npm run ci` and before `npm ci` in the hosted workflow. G-OUT, reader scale, and `test:harness` use the same check. See `docs/adr/0048-node-26-npm-12-toolchain.md`.

This supersedes the Node 24.22.0 / npm 11.19.0 statements below, which remain as history. No product code, archive format, or dependency version changed. The change is not release evidence: P24 must qualify the frozen commit with `npm run ci` on the pinned pair. PR #1 remains draft at `61e30d3`, and release remains NO-GO.

## Phase 2 closure reconciliation (2026-12-15)

Phase 2 implementation and documentation closure is reconciled on `main`
through `037f56d9f39c7370304e287f298f3dd5bd4459e1`. This is not a release-ready
or final-gate claim. The verified commits on this baseline are:

- `ea517ff` — Suite B clean-checkout extraction, so tests no longer require a
  pre-existing `dist/chatgpt-backup-manager.user.js`.
- `171e592` — orchestration v3 supervision and recovery documentation.
- `18ac33b` — browser QA timing stabilization for paced inventory and
  post-run Reader waits.
- `0b8b084` — `P2-2` decomposition of the 13,279-line production entrypoint
  into a 2,285-line composition root plus five typed bootstrap modules.
- `7deef3e` — UI polish G1/G2/G3, `P2-6` permission-aware archive reconnect,
  and `P2-3` bounded run-log retention (keep-all default, seven-run floor, and
  protected run states).
- `037f56d` — `P2-4` whitespace-only userscript minification, in-place SHA-256
  block hashing, and single-copy reader reads. The userscript changed
  from 10,280,528 to 8,695,362 bytes (-15.419%).

The reconnect implementation, `ADR-0047`, Archive Contract 1.2.0 boundaries,
five-file Output Set v2, Offline Reader, run-log retention, and entrypoint
composition are documented without changing generated archive contract
artifacts or product code.

P2-7 verification on this documentation working tree used pinned Node
`v24.22.0` / npm `11.19.1`:

- `npm test`: 183 test files passed, 1 skipped (184 total); 1,550 tests passed,
  1 skipped (1,551 total) in 105.07 s. This includes
  `tests/contract/archive-system-contract.test.ts` and the reconnect/retention
  unit suites.
- `npm run lint`: exit 0 with `--max-warnings=0`.
- `npm run typecheck`: exit 0.
- `npm run verify:scaffold`: exit 0, `T001 scaffold verification passed.`
- `git diff --check`: exit 0.

## Qualification update (2026-12-16)

The independent UI review approved build 3.1.0+src.b3ad5580231f after the
reconnect badge fix. The synthetic harness passed 15/15 and G-OUT verified
the frozen candidate with npm 11.19.0. The temporary performance checkout
was retired after its outputs and test receipts were preserved.

Release remains blocked. The browser run passed 135/136 with one layout
measurement failure that passed in isolation. Both reader-scale runs
exceeded the 1,000 ms limit. Reproducibility, integrated release evidence
and signed-in qualification remain open. No release has been authorized.

## G-OUT portability checkpoint (2026-12-17)

The isolated working tree based on
`a2e502a9e7861de2592d7fd340cefbd941680b3d` now pins `.nvmrc` to Node
`24.22.0`; CI installs and verifies npm `11.19.0` before `npm ci`, with the
90-minute timeout and every gate/failure/artifact step unchanged. G-OUT now
defaults to the tracked synthetic direct-Raw set under
`tests/fixtures/g-out-synthetic`, with the explicit override and fixture
provenance documented beside the files. No external runtime sample path is
needed.

A local pinned-toolchain `npm run qualification:g-out` exited 0 with
`CHECKPOINT_VERIFIED`: five sample records plus the three existing R8 IDs
formed eight unique inputs, the QA rerender and R8/R9 suites passed, and all
inputs remained unchanged. This is checkpoint evidence on an uncommitted
working tree, not final-candidate or release-ready evidence; the exact
committed candidate still requires a clean-checkout rerun.

## U6 paused-state follow-up (2026-12-17)

The Run-panel pause lane now spans the unused trailing columns, and its row
gap is 4px while preserving the 14px column gap. The regression checks that
the paused KPI row remains above the viewport and the pause value stays on one
line. On the synthetic 1024x768 fixture, paused KPI top moved from 783.2px to
755.0px under DejaVu Sans and from 758.1px to 729.9px under Segoe UI. Focused
U6/U3 tests passed 17/17 and T046 passed 13/13 on the UI worktree. The exact
integrated candidate still needs hosted CI; reader-scale and release gates
remain open, and no release readiness is claimed.

## Phase 1 status

Product version is **3.1.0**. Builds stamp `3.1.0+src.<fingerprint>` from the
package version and the contents of `src/`. Phase 1 source includes
[Output Set v2](docs/adr/0044-output-set-v2.md), inline citation placement, a
default-on archive-level Offline Reader, and local refresh of accepted Raw.
The five files and support limitations are listed in the
[release notes](CHANGELOG.md#310--qualification-pending). Output Format
Version 2, Archive Contract 1.2.0, Normalized schema 2.0.0 and Archive Index
schema 3 describe the integrated source.

At integration merge `9f96f79`, the 2,000-conversation synthetic Reader check
returned GO. The maximum traced task was 972.587 ms against a 1,000 ms limit,
observed JS heap was 371,334,760 bytes, visible rows took 2,780.7 ms, and search
took 61.8 ms, with zero external requests or failures. That was an integration
checkpoint, not evidence for the current candidate.

The Archive Contract migration was exercised with a synthetic older archive.
The replay attached directly after regenerating 24 Archive System artifacts.
Refresh then regenerated the older derivatives without provider requests or
a new revision, preserving accepted Raw and attachment bytes.

Candidate branch: `candidate/cbm-3.1.0-project-current-thread-context`.
Product source tree `f8f40bb43dc75e979c6b94fc10d195ecd5cdc192` builds as
`3.1.0+src.d6813fcf7fc2`; product fix is `ec9f5af` and the most recent code /
test checkpoint is now `78cb990` (reader-scale heap sampling fix), following
`8478baa`. G-OUT is `FINAL_CANDIDATE_VERIFIED` for earlier
root commit `2897bd9fe79191fe8dd53af242d4828ac777d0e9` (eight outputs,
T038/T039/T040 pass, Reader viewed over `file://` with zero external requests
or browser blocks, inputs unchanged, clean tree, disposable archive removed).
The checkpoint at `8478baa` has the same `HEAD:src` and all four asset hashes,
but that receipt remains bound to `2897bd9`; a fresh G-OUT receipt is required
for the frozen release candidate. T049 LibreOffice cross-reader passed on
DOCX SHA-256
`96ac0cc92b895535ccd6f3e19ac14e03f0a255ca73f9e07d0e4edf8b43812991`. On
Node 24.22.0/npm 11.19.0, unit/contract is 1,488 passed/1 skipped; typecheck,
lint and build pass. The four asset hashes match the earlier G-OUT build
receipt. Suite A 13/13, T050 visual 3/3, readable-worker and scaffold checks
also pass on the source checkpoint. Still open: fresh G-OUT and
G-READER-SCALE, LibreOffice G-VQA, T048, T046/T047/PRODUCTION_ENTRYPOINT,
fresh T054/T055, independent build, package/manifest, canonical lineage, owner
acceptance, CP1/Phase 2 and the public-release decision. Signed-in Orca Default retest completed on
2026-12-04 using the selected synthetic QA archive `Z:\CBM31Q2`. On fresh
Project conversation `6b12c4fc-6988-83ec-857f-560e0ab5ad2e`, Current Thread
was T030 clean-complete with one new accepted conversation and the expected
Project id; one-conversation Incremental Sync then completed unchanged with
zero Project Sources, zero rejections, and a valid index. Evidence is in
`../coordinator/project-context-live-retest-20261204.md`. The older `Reply
Project 2` conversation remains fail-closed as `HOLD_UNCERTAIN` because the
rejected candidate body was not retained; do not treat the fresh-chat pass as
proof that its legacy Raw difference is safe. Release readiness and publication
are not approved.

An owner-directed G-READER-SCALE measurement was run in the existing Orca
Default profile on exact candidate root `78cb990` (source tree `f8f40bb`). This
run exposed that the harness cached a snapshot `performance.memory` object;
commit `78cb990` now reads `usedJSHeapSize` fresh at every sample. On the fixed
run, the 2,000-conversation workload passed T041 8/8 with 0 warnings/failures,
produced 2,000 data files, and recorded one 79 ms LongTask. The corrected
product sampler reported 1,438,867,400 bytes while an independent same-page
sampler reported 1,438,884,061 bytes (16,661-byte difference). The existing
same-source Orca Reader view showed 2,000 rows, search and Full Fidelity. This
remains `ORCA_DEFAULT_MEASURED`, not a formal CDP runner receipt; exact final
T054/T055 and release gate revalidation remain open. Evidence:
`../coordinator/g-reader-scale-heap-fix-20261204/REPORT.md` and
`../coordinator/g-reader-scale-orca-default-20261204/REPORT.md`.

[ADR-0043](docs/adr/0043-current-thread-durable-target.md) remains Proposed.
The release lifecycle remains `LIVE_BACKUP_RESTORATION_IN_PROGRESS` with
`PENDING_OWNER_QUALIFICATION`. Phase 2 stays active on the [roadmap](ROADMAP.md).

### Checkpoint: Project Current Thread context (2026-12-04)

Branch `candidate/cbm-3.1.0-project-current-thread-context`; Project-context
fix commit `ec9f5af61a2bd74c7dd46c029c89202874a12066` (parent
`1023533bef8e815f863a2d11332b86a77ed1241f`), build `3.1.0+src.d6813fcf7fc2`.

- Finding: on build `3.1.0+src.685bdc566853`, a signed-in Orca Default Project
  test showed Current Thread acquired `projectId` null, while Incremental Sync
  used the Project id. T018 then failed closed with `HOLD_UNCERTAIN` /
  `NO_DETERMINISTIC_SAFE_REPLACEMENT_PROOF`. Accepted archive data remained
  intact.
- Change: the candidate carries a single Project context from the exact
  reviewed route or the scanned inventory. Missing or ambiguous context fails
  closed. T018 and comparison policy are unchanged.
- Local results: focused context/live-source tests 25/25; after the Project
  context regression additions, full unit/contract 1,488 passed, 1 skipped;
  typecheck, lint and build pass; Suite A 13/13; T050
  visual 3/3; readable-worker and scaffold checks pass.
- Orca Default live retest passed for the fresh synthetic Project conversation:
  Current Thread committed one new conversation cleanly, and a one-conversation
  Incremental Sync on that same chat returned unchanged with zero Project
  Sources and no rejected item. The older `Reply Project 2` record remains
  fail-closed pending content-free evidence about its Raw difference.

No historical gate result changes, and this checkpoint does not claim release
readiness.

## Current stable requirement baseline

The accepted registry has 207 unique requirements and 57 tasks, with 207/207
assigned exactly one primary task. The prior 198-ID ledger and its acceptance
receipts are historical. [Traceability](docs/REQUIREMENT_TRACEABILITY.md)

## Historical status and evidence

The sections below retain the status and acceptance claims of their dated
checkpoints. Their build IDs, automated results and owner records apply to
those checkpoints.

### Simplified Development Sprint — 2026-11-14

Current execution follows `../PROMPTS/03_SIMPLIFIED_DEVELOPMENT_EXECUTION_MASTER.md`.
The development harness passed static checks, 1163 unit/contract tests and all 14
synthetic browser tests, with five slow-environment cases explicitly deferred.
Real certification then exposed QA-BRIDGE-CSP-001. The CSP-safe, fixed-endpoint
anonymous transport repair has passing focused security/filesystem tests and a
full physical-output browser regression under `connect-src 'self'`.

The sprint built `3.0.0+src.16a041468c85`. The
updated deterministic harness passes: 1,164 ordinary Vitest tests (16 documented
slow tests skipped), 11 dedicated loopback filesystem tests, 3 SQLite-worker
tests, and 15 synthetic browser tests, plus typecheck/lint/build. It covers
CSP-safe bridge transport, wrapped-userscript ZIP scheduling, Project Source
descriptor-to-byte download, independent source terminal counts, real DOCX/reader
output, Stop, Resume, and reload. It is not yet installed or release-qualified.
The prior real archive run used older builds and saved Project Source control
envelopes, so those real claims are not transferred. Older sections are history.

## Release-program reconciliation — 2026-10-28

- Target: Google Chrome desktop with Violentmonkey; other browsers and
  userscript managers are outside this release scope.
- Candidate at that checkpoint: version 3.0.0, build id
  `3.0.0+src.b551d8563a70`, userscript SHA-256
  `a5d554275be2ad39714cab502cfa10c12b41852036a1f100663814f3e9d87e28`,
  8,760,723 bytes; full `src/` digest
  `b551d8563a70fea33594052b1f4135097836c5aa7a51af690c820340c5251f13`.
  The distinct T054 fingerprint is
  `38c279cf10b2c41122780bb703e6cbc1f7340967e38bcdc7e60bdeaf882fb826`.
- Candidate identity is recorded in
  `releases/candidates/3.0.0+src.b551d8563a70/identity-only.json` as schema-v1
  `IDENTITY_ONLY`. The candidate-bound automated result is separate:
  `runtime/evidence/one-pass-ci-capture-001/full-automated-chain.json` records
  `qualified: true`, original CI exit 86 preserved, one `npm run ci` invocation,
  no rewrite of the original attempt result, and tail exit 0. Its continuation
  ledger records all 14 tail stages PASS.
- The preserved unit receipt records 156 canonical files, 388 Vitest suite
  blocks, and 1,126/1,126 assertions passed with 0 failed and 0 pending;
  G01 and G02 regressions passed. The original exit 86 was a report-inventory
  collector mismatch, not a product-test failure. The repaired inventory
  distinguishes 388 suite blocks from 156 canonical files and preserves the
  original collector artifacts and exit status.
- Source-stage G01 evidence covers the bounded refused-Project-Source issue
  token and persisted `reviewNotes` contract; G02 evidence covers recovery of
  archive flags from hash-bound canonical Raw and their SQLite scalar encoding.
  See `evidence/sprint-records/G01-REPORT-PERSISTENCE-FIX-001.md` and
  `evidence/sprint-records/G02-ARCHIVE-FLAG-REBUILD-FIX-001.md`; these source-stage
  records do not replace candidate-bound qualification.
- Candidate-bound T049 passed the automated LibreOffice cross-reader gate for
  Standard and Full Fidelity DOCX; T054 support and release evidence are FRESH;
  T055 automated convergence passed. T055 is not public-release authorization.
- Persisted native identity evidence proves the enabled Abhi/Profile 1 script
  remains historical `455BE99A` (`3.0.0+src.5c4d098cfb36`, 8,707,611 bytes;
  `evidence/sprint-records/GROK-INSTALLED-CBM-IDENTITY-001.md`). Candidate A5 is
  not installed. Exact-candidate installation, live E2E including the native
  picker, resilience, and actual-current-candidate output review remain
  pending; Google Docs has not been executed.
- E4 remains NOT PROVEN; the current-candidate E4 mutation work is pending.
  Owner qualification remains `PENDING_OWNER_QUALIFICATION`, and public release
  is not authorized. Only AUD-016 and final governance/sign-off are owner-only
  after the remaining agent-owned gates close.
- Earlier sections remain historical evidence; the release program under
  RELEASE_PROGRAM remains the governing release gate.

## Historical lifecycle

| Stage | Status |
| --- | --- |
| Specify | Complete |
| Clarify | Complete |
| Plan | Complete, independently audited |
| Checklist | Complete / Pass, 40/40 |
| Tasks | Complete, 57 tasks, 198/198 primary coverage |
| Analyze | Complete / Pass |
| Implement | **OWNER-DIRECTIVE IMPLEMENTATION PRESENT. Signed-in live client, live-first workflow wiring, PS-grade UI/UX, mocked acceptance, and exact-build readiness controls are implemented on the remediation stack.** |
| Release | **NOT READY. READY is forbidden until signed-in chatgpt.com Full Export, Incremental Sync, and Current Thread work without a privacy-export ZIP and pass the restored acceptance gates.** |

## Historical 198-ID requirement baseline

- Requirement definitions: **198**
- Unique stable `REQ-*` IDs: **198**
- Duplicate stable definitions: **0**
- Product requirement changes during Clarify: **0**
- Product requirement changes during Plan: **0**

## Production-entrypoint reconciliation

The independent post-convergence audit correctly identified a release-classification defect without changing the frozen product baseline. PR #131 repaired that gap by composing the canonical runtime/import/index state through the actual built userscript, routing Full Export, Incremental Sync, Current Thread, and Recovery through the production engine, qualifying manual and ten-second timeout collision decisions, and making production-entrypoint evidence mandatory for release/convergence claims.

The repaired PR merge candidate passed CI `37290863073`: 70 unit/contract files / 428 tests, Suite A 13/13, semantic visual 3/3, rendered browser qualification 18/18 including the built production entrypoint, real Chromium + Violentmonkey Suite B, LibreOffice cross-reader, T054 support + release FRESH, T049 exact-source evidence, T001 scaffold/no-network verification, T055 convergence, and 5/5 independent T055 report tests.

That qualification covered the 197 definitions active at the time. The current baseline includes REQ-OUT-027 under T034. The owner directive supersedes the old `IMPLEMENTATION_BLOCKED` interpretation. Current state is `LIVE_BACKUP_RESTORATION_IN_PROGRESS` and public release remains unauthorized.

## Completed reviewer gate

Checklist Drive ID:

`11KRrhcYLTOcmOVHe4SMWttB0brbiBnBR5-GINbHIqLg`

Checklist closure:

- 40 unique items, `CHK001` through `CHK040`;
- 40/40 reviewed and satisfied;
- CHK008 and CHK037 initially exposed requirements-quality gaps and were repaired before closure;
- the checklist reviewed the 197 stable definitions active at closure, with 0 duplicates.

## Repository state

This GitHub repository is now designated as the **canonical implementation repository**.

The 2026-10-04 post-T040 integrity audit reopened T033, T038, T040, and T030. All four have now been repaired in PRs #80-#83 and revalidated. The combined repaired implementation checkpoint before this documentation reconciliation is `120aa2c47f360f24cb9af273f08de893888d21bf`. See `docs/T040_RECONCILIATION_AUDIT.md`.

T001 established strict TypeScript/ES2022 source, exact dependency pinning and lockfile, deterministic esbuild userscript packaging, Vitest unit tests, scaffold verification, and GitHub Actions CI. T002 added the self-describing Archive System contract generator. T003 added canonical identities. T004 added archive path planning. T005 added safe collision resolution. T056 added the capability-gated filesystem adapter and verified safe-replace/recovery evidence. T011 added the canonical SQLite Archive Index and rebuild path. T006 added guarded per-conversation transaction promotion and recovery. T007 adds distinct sync/revision/increment/repair/rejection accounting plus reconstructable accepted and rejected candidate evidence. The owner-directive remediation now adds provider acquisition behind the existing central scheduler while the local-processing Worker remains network-free.

## Canonical governance workspace

Google Drive project:

`StartupWork / Active Work Code / ChatGPT Backup Manager - Local-First Rebuild`

Folder ID:

`1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRI`

## Active owner directive

Drive directive `1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w` is the active product authority for this remediation. Restore user-initiated signed-in live backup and PS-grade UI/UX. Keep only narrow ban-risk safeguards and archive-integrity protections. Default CI remains mocked/fixture-only; owner-authorized personal-session qualification is allowed when explicitly requested.

## T001 evidence

- implementation branch: `impl/t001-source-scaffold`;
- exact package manager: `npm@11.19.0`;
- Node baseline: `24.21.0`;
- dependency versions are save-exact pinned and locked;
- reviewed esbuild install script is explicitly allowed;
- GitHub Actions bootstrap verification run #3 passed typecheck, unit tests, build, scaffold verification, and lockfile commit;
- historical T001 checkpoint: live acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T002 evidence

- implementation branch: `impl/t002-archive-contract`;
- pull request: #5;
- implementation commit: `641234ffaccba1f5f25cd9ba46043c523619184f`;
- GitHub Actions run: `37128220006`;
- verify job: `111217816555`, success;
- T002 baseline generated Archive System artifact count: 20; T013 extends the current generated set to 23 by adding the external-harness protocol and schema;
- bundled methodology adaptations: 3, each bound to an exact private Google Drive revision;
- contract test proves a fresh harness can recover authority, ownership, R0-R4 semantics/work states, safe-write rules, required paths, source lineage, and live-acquisition disablement from generated archive-root artifacts only;
- no filesystem mutation, SQLite mutation, DOM mutation, network request, or provider acquisition was introduced.

## T003 evidence

- implementation branch: `impl/t003-canonical-identities`;
- pull request: #6;
- implementation commit: `68dade5467415b9eefeb0d76430295a2709eaadb`;
- GitHub Actions run: `37129155815`;
- verify job: `111220601246`, success;
- canonical Project, conversation, and Project Source IDs reject empty identities and remain distinct from display names/paths;
- producer provenance and browser-local hints are non-authoritative metadata;
- same canonical identity remains the same accepted-authority object across producer/path changes;
- identity-backed path change is classified as reorganization rather than deletion;
- machine Archive Contract exposes the same path/producer/browser-state identity rules;
- no path allocation, filesystem mutation, SQLite mutation, candidate promotion, network request, or provider acquisition was introduced.

## T004 evidence

- implementation branch: `impl/t004-archive-path-planner`;
- pull request: #7;
- primary requirements: REQ-ARCH-011 through REQ-ARCH-014 and REQ-INT-005;
- pure path planner performs no filesystem writes, transaction promotion, SQLite mutation, provider acquisition, or network access;
- Windows-invalid characters become spaces, whitespace is collapsed/trimmed, trailing dots/spaces are removed, reserved/empty names receive a minimal underscore safeguard;
- General/Project conversation hierarchy, Project Attachments, Project Sources, conversation Attachments/Revisions, attachment prefixes, exact-original-name metadata, path budgeting, collision suffix headroom, and pending distinct-identity collision detection are covered;
- initial CI run 37131480097 failed only because new Markdown backticks were not escaped inside a TypeScript template literal;
- corrected code CI run 37131574706 passed;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## Historical next action (superseded)
Preserve the exact-H automated evidence and resolve the persisted
`E2E-001-VIOLENTMONKEY-RELAY-EXTENSION-PAGE-001` safety boundary only through a
future policy-authorized browser-control surface. Once exact-H installation is
proven, run the remaining live, resilience, output, and 197-row gates.

## T040 evidence

- implementation branch: `impl/t040-docx-verifier`;
- pull request: #77;
- implementation head: `a24a1415a619c44fc1ec80733771d1df1191c196`;
- merged main: `b6b1c46f9490170a44023b10695b3ab3a5b5a1d9`;
- primary requirements: REQ-VERIFY-011 and REQ-VERIFY-014;
- dependencies: T033 and T038;
- package inspection: @zip.js/zip.js 2.23.0, BSD-3-Clause, previously pinned;
- semantic text and tables: mammoth 1.13.0, BSD-2-Clause, previously pinned;
- Word-compatible readback: docx-preview 0.4.1, Apache-2.0, previously pinned;
- DOM host for docx-preview: @xmldom/xmldom 0.8.15, MIT, already installed through mammoth, not added to package.json;
- the verifier does not import `src/render/structural-docx.ts`, `docx`, or the T038 visible-text scan;
- LibreOffice and Google Docs were not executed and are not claimed;
- T030 can record a supplied T040 result and still does not inspect DOCX packages;
- missing T040 evidence does not claim DOCX package verification;
- a supplied failure blocks clean completion;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37200198995`, verify job `111430184682`, passed strict typecheck, 56 test files, 350 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T040 repair COMPLETE: PR #82, merged `709b9f2234d9272026be5fa7938de38c92724520`, CI `37205056543` success; ordinary assistant prose now receives independent Mammoth and docx-preview coverage;
- T037 is now unblocked because T038, T039, and T040 are complete, but it was not started;
- T037 and T041 are not complete;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T039 evidence

- implementation branch: `impl/t039-markdown-fidelity-verifier`;
- pull request: #75;
- implementation head: `0aa0964e1278718422cb84960912abe5b125a245`;
- merged main: `3ef24fda02ff6599ac493f9a0b5eddfda00b56bc`;
- primary requirements: REQ-OUT-012 and REQ-VERIFY-010;
- dependencies: T032 and T038;
- independent remark parse with unified 11.0.5, remark-parse 11.0.0, and remark-gfm 4.0.1, all previously pinned, MIT, no new dependency;
- the verifier does not import the Markdown producer, `src/render`, or call `renderCanonicalMarkdown`;
- parsed structure is compared with normalized evidence;
- T030 can record a supplied T039 result and still does not parse Markdown or claim T040;
- missing T039 evidence does not claim Markdown fidelity;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37199086831`, verify job `111426909955`, passed strict typecheck, 55 test files, 342 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T039 is COMPLETE;
- T039 did not implement T040;
- T037 and T041 are not complete;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T030 evidence

- implementation branch: `impl/t030-completion-evaluator`;
- primary requirements: REQ-COMP-001, REQ-COMP-002, REQ-COMP-003, REQ-COMP-004, REQ-COMP-005, REQ-COMP-006, REQ-COMP-008;
- dependencies: T006, T011, T019, T020, T028, T038;
- one completion authority in `src/application/completion-evaluator.ts`;
- T021 still cannot declare final completion;
- source/content, asset, output, verifier, logger, problem, transaction, and index axes stay separate;
- filesystem and catalog/manifest integrity are additional whole-run dimensions;
- T038 is an input axis. Producer success is not verifier success;
- output presence does not claim T039 Markdown fidelity or T040 DOCX package verification;
- pending, retry, partial, missing-asset, and logger-failed scenarios cannot become clean complete;
- persistent HTTP 500 problems remain visible and force an error-bearing partial headline;
- durable report path: `_logs/<run-id>/execution-report.json`;
- no schema migration and no new dependency;
- pull request: #73;
- implementation head: `b372c9b381fb069ddba9726514d056ae21c5bdec`;
- merged main: `a8a9fcdd38378927bf6d4201033832f6afa75751`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37198227361`, verify job `111424391925`, passed strict typecheck, 54 test files, 335 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T030 repair COMPLETE: PR #83, merged `120aa2c47f360f24cb9af273f08de893888d21bf`, corrected CI `37205309726` success; missing/incomplete T039 or T040 evidence now blocks clean-complete as incomplete verification;
- T030 did not implement T039 or T040;
- T037 and T041 are not complete;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T038 evidence

- implementation branch: `impl/t038-core-verifier`;
- primary requirements: REQ-ARCH-010 and REQ-VERIFY-001 through REQ-VERIFY-009;
- dependencies: T031 raw/normalized baseline, T034 human-readable path reimplemented rather than imported, and T019 pagination proofs when a proof is supplied;
- verifier reopens raw, normalized, Markdown, and DOCX bytes;
- no render imports and no calls to `renderCanonicalMarkdown`, `renderStructuralDocx`, or `projectHumanReadablePath`;
- recomputed SHA-256 and byte length; producer hashes are not trusted;
- producer `_record.json` `verificationStatus` is ignored;
- producer success is not verifier success;
- opening, middle, and trailing message coverage; material evidence loss fails;
- partial, unknown, DOM/manual/other non-`structured-complete`, missing completeness, or a supplied pagination proof that is not explicit `SOURCE_EXHAUSTED` cannot become clean verified-complete;
- no T039 Markdown parser, no T040 DOCX package verifier, no T030 completion evaluator, no T037 regeneration;
- no new dependency and no lockfile change;
- pull request: #71;
- implementation head: `66565107e52d1e020d3a650756ae2ce64ca85865`;
- merged main: `ccab4cfc953738f5b51abc8bd37032a35e72b873`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37197453320`, verify job `111422142100`, passed strict typecheck, 53 test files, 328 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T038 repair COMPLETE: PR #81, merged `045dc4c3566953ddf50181ff292d9e2ca409176d`, CI `37204943159` success; supplementary-Unicode corruption is independently detected;
- T038 did not implement T039 or T040;
- T038 did not implement T030;
- T037 and T041 are not complete;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T036 evidence

- implementation branch: `impl/t036-redacted-share-reader`;
- primary requirements: REQ-OUT-016, REQ-OUT-017;
- dependencies: T029 privacy redaction, T034 shared human-readable path, and T011 canonical identities;
- share copy and reader are derived and non-canonical;
- reader v1 is read-only;
- redaction is heuristic and incomplete;
- no completeness upgrade;
- no live acquisition;
- no PDF file;
- no new dependency and no lockfile change;
- pull request: #69;
- implementation head: `a90d6e08bdd36242b8a9bb808708b143006fdf56`;
- merged main: `2a0ba756047463f6bfbc7f01c043d25c4a9fdbe4`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37196541296`, verify job `111419518610`, passed strict typecheck, 52 test files, 321 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T036 is COMPLETE;
- T036 did not complete T037, T038, T041, or T030;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T035 evidence

- implementation branch: `impl/t035-full-fidelity-events`;
- primary requirements: REQ-OUT-023, REQ-OUT-024;
- dependencies: T034 shared human-readable path;
- one shared event projection for Markdown and DOCX;
- standard vs full-fidelity split preserved: both carry Deep Research report structure; Full Fidelity adds activity regions and auxiliary events in source order; standard keeps the T032 auxiliary suppression;
- no HTML artifact;
- no fabricated timestamps;
- no private chain-of-thought;
- no new dependency and no lockfile change;
- pull request: #67;
- implementation head: `814416538825b7d9c307c2cc9db79234a041cd61`;
- merged main: `b2065580a0019190704ad14e9a3c74085cfa02d3`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37195760283`, verify job `111417160083`, passed strict typecheck, 51 test files, 318 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T035 is COMPLETE;
- T035 did not complete T036, T038, or T040;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T034 evidence

- implementation branch: `impl/t034-human-readable-path`;
- primary requirements: REQ-OUT-007, REQ-OUT-009, REQ-OUT-018, REQ-OUT-019, REQ-OUT-020, REQ-OUT-021, REQ-OUT-022, REQ-OUT-025;
- dependencies: T032 canonical Markdown and T033 structural DOCX;
- one shared active-path projection for Markdown and DOCX;
- sequential message numbers and deterministic exchange numbers;
- full verbatim Prompt Index with no truncation;
- source timestamps only when present; absent timestamps are not fabricated;
- off-path messages remain in Normalized JSON;
- no new dependency and no lockfile change;
- pull request: #65;
- implementation head: `8c744d511d3b6c7dfd3a52c335beb02155c0e641`;
- merged main: `bef1736a9e7a571be6e4c2f23200f7fd4b1464e5`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37195222238`, verify job `111415573641`, passed strict typecheck, 50 test files, 312 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T034 is COMPLETE;
- T034 did not complete T035, T038, or T040;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T033 evidence

- implementation branch: `impl/t033-structural-docx`;
- primary requirements: REQ-OUT-004, REQ-OUT-014, REQ-OUT-015;
- dependencies: T015 normalized model and T031 raw/normalized baseline; T032 is on main and is not used to produce DOCX bytes;
- generator: dolanmiu/docx 9.8.1, MIT, already pinned; no new package and no lockfile change;
- `Conversation.docx` and `Conversation - Full Fidelity.docx` replace the DOCX deferred slots;
- direct structural OOXML/WordprocessingML; no HTML file and no HTML-to-DOCX conversion;
- no T040 independent DOCX verifier and no Mammoth or docx-preview check;
- no T034 Prompt Index, message/exchange numbering, active path, or fabricated timestamps;
- the baseline records both Markdown and DOCX artifacts and does not mark the transaction verified;
- direct structural OOXML via docx@9.8.1, not HTML and not an HTML conversion;
- pull request: #63;
- implementation head: `f61efa28b9ed1a64f922408dc713895711300aaf`;
- merged main: `c7f58120d07ba6ce2a7baaed10ac257df1b20859`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37194410312`, verify job `111413166319`, passed strict typecheck, 49 test files, 309 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T033 repair COMPLETE: PR #80, merged `ee4353c339093a8cb20361e3888ee5d3a6c4dab8`, corrected CI `37204847039` success; valid supplementary Unicode is preserved and deterministic global shims no longer span an async await;
- T033 did not complete T034, T038, or T040;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T032 evidence

- implementation branch: `impl/t032-canonical-markdown`;
- primary requirements: REQ-OUT-003, REQ-OUT-010, REQ-OUT-011, REQ-OUT-013;
- dependencies: T015 normalized model and T031 raw/normalized baseline;
- project-owned serializer; no new dependency; remark/unified remain unused until T039;
- `Conversation.md` and `Conversation - Full Fidelity.md` replace the Markdown deferred slots;
- DOCX remains `Deferred Outputs/*.json` owned by T033;
- no HTML artifact, no Prompt Index, no message/exchange numbers, and no fabricated timestamps;
- optional YAML frontmatter, TOC, and reference citations are not the archive files;
- the baseline can prepare and stage a T006 transaction and does not mark it verified;
- no DOCX renderer is included;
- no T039 independent Markdown verifier is included;
- no T034 Prompt Index, message/exchange numbering, active path, or timestamp presentation is included;
- pull request: #61;
- implementation head: `427646f63f78972c2e4b06fb394c33d4d61c12ac`;
- merged main: `09515e352f89b7cba61a8a0b3e4ef7b1676114e9`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37193653902`, verify job `111410897543`, passed strict typecheck, 48 test files, 306 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T032 is COMPLETE;
- T032 did not complete T033 or T038;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T031 evidence

- implementation branch: `impl/t031-raw-normalized-baseline`;
- primary requirements: REQ-OUT-001, REQ-OUT-002, REQ-OUT-005, REQ-OUT-006, REQ-OUT-008;
- dependencies: T015 normalized model and T006 conversation transactions;
- original raw bytes stay byte-faithful, with a separate canonical object hash when those bytes exist;
- parsed-object raw input is stored as canonical JSON and does not claim an original byte hash;
- normalized JSON reopens through the T015 parser and carries the complete mapping/tree in `sourceExtras.branchTree`;
- no branch annex and no HTML artifact are emitted;
- Markdown/DOCX roles are explicit non-transcript JSON placeholders under `Deferred Outputs/`, owned by T032 and T033;
- `_record.json` records SHA-256 metadata without claiming T038 verification;
- the baseline can prepare and stage a T006 transaction and does not mark it verified;
- no Markdown or DOCX renderer is included;
- deferred output slots are `Deferred Outputs/*.json` and are not `Conversation.md`, `Conversation.docx`, or either Full Fidelity transcript;
- pull request: #59;
- merged main: `936e3b93056dd1f59579f91862e8ff4d73179bc2`;
- no failed CI runs were produced for this implementation head;
- PR-head CI run `37192725504`, verify job `111408138588`, passed strict typecheck, 47 test files, 301 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T031 is COMPLETE;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T056 evidence

- implementation branch: `impl/t056-filesystem-adapter`;
- pull request: #9;
- requirement traceability: REQ-ARCH-002, REQ-ARCH-009, REQ-COMP-007, REQ-INT-007;
- user-selected writable directory is the local archive capability root;
- directory-picker presence is eligibility only; full-directory support requires create/write/close/readback/remove qualification;
- canonical archive-relative paths reject absolute paths, backslashes, empty/dot/parent segments, and NUL bytes;
- read/write chunks are bounded and oversized caller chunks are split internally;
- cached directory handles and browser-private state are explicitly non-authoritative;
- safe replacement stages .next evidence, verifies a .prev prior snapshot before destructive overwrite, verifies promotion/recovery copies, and leaves cleanup to the higher transaction/verifier layer;
- initial PR-head CI run 37136079586, verify job 111240770799, failed three strict typecheck defects and was preserved as evidence;
- repaired PR-head CI run 37136206776, verify job 111241134317, passed pinned install, strict typecheck, all unit/contract tests, deterministic build, and scaffold/no-network verification;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T005 evidence

- implementation branch: `impl/t005-collision-resolution`;
- pull request: #8;
- primary requirements: REQ-ARCH-015 and REQ-UI-011;
- exact collision window: 10,000 ms;
- same canonical identity routes to update rather than collision;
- manual and timeout outcomes allocate only safe non-overwriting Version N paths;
- timeout recomputes occupancy at expiry;
- outcomes are persistence-ready for later T011/T028 integration and final Results projection;
- first CI run 37133169553 failed exact optional-property typing and was repaired;
- second CI run 37133228832 passed new T005 tests but exposed a stale T004 global-stage assertion and was repaired;
- final CI run 37133333088, verify job 111232685410, passed install, typecheck, all tests, build, and scaffold verification;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T011 and T006 evidence

- T011 merged through PR #10 at main `b3f83b797e098d8b049e74847d9e9a456ced090d` after a preserved and repaired build-config failure.
- T011 provides schema version 1, deterministic rebuild, hierarchy/read-only projections, SQLite WASM import/export, worker protocol, and external canonical index staging.
- T006 merged through PR #11 at main `ee98d22a4d704389fccabf47a1553db12c0a1ac9` after a preserved and repaired fresh-harness projection failure.
- T006 final PR-head validation reported 19 test files and 88 tests passing, strict typecheck, deterministic userscript/SQLite-worker builds, and scaffold/no-network verification.
- T006 provides durable PREPARED, STAGED, VERIFIED, INDEX_STAGED, PROMOTING, COMMITTED, ABORTED, and RECOVERY_REQUIRED state plus guarded base checks and deterministic recovery.

## T007 evidence

- implementation branch: `impl/t007-revision-ledgers`;
- pull request: #12;
- merged main: `2a92a8afc9fd3f36708c0c6cc6aa9296dbcbb6c5`;
- primary requirements: REQ-DATA-011 and REQ-DATA-012;
- uses the existing T011 schema instead of creating a second ledger authority;
- unchanged checks advance only observation accounting;
- accepted changed revisions persist previous/current hashes, structural counts, timestamps, run identity, classification/reason, completeness, metrics, COMMITTED transaction state, and change-ledger evidence;
- accepted repairs additionally advance `repair_count`;
- rejected candidates preserve reconstructable accepted/candidate evidence while leaving accepted revision state unchanged;
- focused real SQLite WASM tests cover unchanged, increment, repair, rejection, and export/reload reconstructability;
- preserved failed CI run `37147015881`, verify job `111272958354`, exposed nullable accepted-base typing;
- preserved failed CI run `37147059315`, verify job `111273081004`, exposed incorrect narrowing placement;
- final repaired PR-head CI run `37147095014`, verify job `111273187014`, passed strict typecheck, 20 test files, 94 tests, deterministic build, and scaffold/no-network verification;
- T007 is COMPLETE.

## T008 evidence

- implementation branch: `impl/t008-revision-retention`;
- pull request: #14;
- merged main: `d85d7957a967425334198d855ee24e927e13b77d`;
- primary requirements: REQ-DATA-013 and REQ-TEST-020;
- prior accepted root Raw is snapshotted and byte-verified under `Revisions/Revision <NNNN>/` before destructive promotion;
- `revision-manifest.json` remains after aged-out Raw pruning;
- rejected candidates remain outside the accepted-revision retention window;
- transaction replacement `.prev` evidence is cleaned only after COMMITTED and only after retained Raw verification for the Raw artifact;
- Raw pruning requires COMMITTED state, closed deterministic/output/independent verification, durable commit evidence, and explicit committed semantic-work cue evidence;
- interrupted promotion may leave extra accepted Raw history and never triggers premature pruning;
- revision 4/5 tests cover the three-revision window and ledger continuity;
- preserved failed CI run `37148470779`, verify job `111277165791`, exposed stale T056 human-contract wording after T008 recovery-text refinement;
- final repaired PR-head CI run `37148526800`, verify job `111277327170`, passed strict typecheck, 21 test files, 99 tests, deterministic build, and scaffold/no-network verification;
- T008 is COMPLETE.

## T009 evidence

- implementation branch: `impl/t009-attachment-store`;
- pull request: #16;
- merged main: `509fe2d207151a3db51d442c806b00e1a7ca3b71`;
- pull request: #16;
- primary requirements: REQ-DATA-014, REQ-INT-011, REQ-TEST-022;
- provider attachment/file ID is the preferred immutable logical identity, with deterministic source-bound fallback identity when provider ID is absent;
- same-ID/same-hash references reuse one logical asset across accepted revisions, including absent later retrieval when accepted bytes still exist;
- same-ID hash drift marks integrity state and never overwrites accepted bytes or creates an attachment revision;
- optional SHA-256 physical deduplication may share one verified physical byte object across distinct logical assets;
- SQLite `assets` and `conversation_assets` preserve logical identity, media metadata, provenance, and revision relationships;
- focused tests cover all REQ-TEST-022 cases plus fallback identity and physical deduplication;
- preserved failed CI run `37150115636`, verify job `111282034727`, exposed an unescaped Archive Contract path literal;
- preserved failed CI run `37150206003`, verify job `111282310411`, exposed exact-optional fallback-context typing;
- preserved failed CI run `37150242389`, verify job `111282421420`, exposed exact-optional provider-ID typing;
- final repaired PR-head CI run `37150283126`, verify job `111282537878`, passed strict typecheck, 22 test files, 106 tests, deterministic build, and scaffold/no-network verification;
- T009 is COMPLETE.

## T010 evidence

- implementation branch: `impl/t010-streaming-packages`;
- pull request: #18;
- merged main: `32070a3a49339c1fc0ed5f9649c3d3b4355cbbbf`;
- primary requirements: REQ-ARCH-016, REQ-INT-008, REQ-INT-012;
- packaging is opt-in/off by default and remains derived non-authoritative output;
- pinned `@zip.js/zip.js` ZipWriter + SplitDataWriter streams archive files into one or more bounded filesystem volumes with Zip64 capability;
- default maximum volume size is 2 GiB;
- `package-manifest.json` records archive generation, entry mapping, ordered part paths, byte sizes, streaming SHA-256 hashes, and zip.js SplitDataReader reassembly instructions;
- verification fails on partial, missing, duplicate, reordered, size-mismatched, hash-mismatched, or oversized parts;
- interrupted packaging preserves canonical archive state and best-effort partial derived evidence;
- focused tests cover single/split output, split re-open, SHA-256, missing/changed parts, bounded writes, disabled-by-default behavior, and interruption safety;
- preserved failed/superseded CI evidence includes runs `37150898663`, `37150946455`, `37151107810`, `37151165755`, and cancelled/superseded `37151097846`;
- final repaired PR-head CI run `37151297692`, verify job `111285577079`, passed strict typecheck, 23 test files, 113 tests, deterministic build, and scaffold/no-network verification;
- T010 is COMPLETE.

## T012 evidence

- implementation branch: `impl/t012-semantic-work`;
- pull request: #20;
- merged main: `fb462bfe404a290833f1f0ea8cc04c2144292c77`;
- primary requirements: REQ-SEM-001 through REQ-SEM-007;
- deterministic rebuild exposes MISSING semantic-work slots without inventing R0-R4;
- accepted changed revisions automatically queue PENDING semantic work;
- source revision/fingerprint binding is checked before any semantic write;
- semantic producers may write only R0-R4 and allocated provenance fields, never deterministic archive fields;
- producer, methodology, source, model and generated/verified provenance is persisted;
- CURRENT, MISSING/PENDING, LAGGING, FAILED/BLOCKED and historical/superseded states are reconstructable;
- older R0-R4 and earlier semantic revisions remain retrievable as STALE historical projections;
- semantic failure never downgrades accepted deterministic archive state;
- focused real SQLite WASM tests cover exact binding, stale fingerprints, deterministic-field protection, lag, history, failure/blocked state, re-derivation, rebuild slots and accepted-revision queueing;
- final PR-head CI run `37152144137`, verify job `111288038393`, passed strict typecheck, 24 test files, 121 tests, deterministic build, and scaffold/no-network verification on the first CI head;
- T012 is COMPLETE.

## T013 evidence

- implementation branch: `impl/t013-external-harness`;
- pull request: #22;
- merged main: `229f766900c5e1a5b979e2c3603c6622b0054ad9`;
- primary requirements: REQ-INT-002, REQ-HAR-003, REQ-HAR-004, REQ-TEST-008;
- adds versioned language-neutral `Archive System/external-harness-protocol.json` plus JSON Schema;
- protocol covers validate-archive, render-deterministic, plan-path, resolve-collision, update-index, update-integrity, write-semantic, and verify-output;
- each operation declares ownership, mutation scope, writer-lease/CAS requirements, required contract sections/artifacts, and result rule;
- fresh harness bootstrap rejects unsupported contract/schema/protocol versions and internally unsafe mutating operation definitions;
- harness-produced accepted state uses ordinary paths/SQLite schema and requires no foreign-record namespace or special browser import path;
- independent test-only harness writes ordinary deterministic outputs, transaction/verification state, and semantic state directly from generated machine artifacts and raw SQLite without production archive-writer/path/collision/semantic-writer functions, exports the portable SQLite image, then production readers reload and recognize it normally;
- live automated/programmatic ChatGPT acquisition remains disabled;
- preserved failed CI run `37153697074`, verify job `111292599223`, exposed independent-harness sanitation-token and contract-wording defects;
- superseded/cancelled intermediate runs remained non-authoritative while branch head advanced;
- final exact PR-head CI run `37153890381`, verify job `111293180735`, passed strict typecheck, 26 test files, 131 tests, deterministic build, and scaffold/no-network verification;
- T013 is COMPLETE.

## T014 evidence

- implementation branch: `impl/t014-archive-inventory`;
- pull request: #25;
- merged main: `ea428dbb009e7293983c3834c207b250301b37f1`;
- primary requirements: REQ-DATA-001 through REQ-DATA-006;
- supported conversation scan scopes are General, Projects, Starred, and Archived;
- overlapping observations deduplicate by T003 canonical conversation identity rather than scope membership or title;
- Project metadata is retained as JSON-compatible source metadata and equivalent reordered metadata snapshots deduplicate deterministically;
- Project Sources reuse T003 canonical Project Source identity;
- conversation attachments reuse T009 immutable logical asset identity;
- active/starred/archived are independent observed inventory projections, not guessed mutually exclusive state;
- ambiguous conversation/Project Source Project relationships are preserved as explicit conflicts;
- ChatGPT Library observations are excluded with `LIBRARY_DISABLED`, and Library scope selection fails closed;
- no provider acquisition, network behavior, filesystem mutation, SQLite schema fork, or accepted-state promotion is introduced;
- final PR-head CI run `37154551081`, verify job `111295141944`, passed strict typecheck, 27 test files, 136 tests, deterministic build, and scaffold/no-network verification on the first CI head;
- T014 is COMPLETE.

## T015 evidence

- implementation branch: `impl/t015-normalized-content`;
- pull request: #27;
- merged main: `c1ddff04adfe0026afb29c8cae31f76b11f792ca`;
- primary requirements: REQ-DATA-007 through REQ-DATA-010 and REQ-INGEST-005 through REQ-INGEST-006;
- typed message blocks cover text, code, execution output, files, images, audio/transcription, video/realtime references, citations, search/source groups, tools, artifacts, Deep Research, provider-exposed reasoning summaries, and explicit unknown content;
- provider-exposed non-message Canvas/Text Docs/artifacts remain explicit conversation-level objects rather than synthetic messages or flattened text;
- unresolved citations require diagnostics and never receive fabricated destinations;
- unknown roles and asset categories preserve exact source values as `other`, while unknown blocks/non-message objects retain raw JSON;
- undeclared runtime block types, malformed known normalized shapes, cyclic/non-JSON evidence, and hidden/private chain-of-thought fail conservatively;
- source extras remain JSON-compatible raw evidence beside typed normalized fields;
- Archive System machine/human contracts publish the same normalized-content boundary;
- no provider acquisition, renderer, transaction promotion, or hidden-reasoning extraction is introduced;
- preserved failed CI run `37155789707`, verify job `111298777228`, exposed an unescaped generated-human-contract filename;
- preserved failed CI run `37155830517`, verify job `111298896397`, exposed strict TypeScript SHA readback narrowing;
- final repaired PR-head CI run `37155869616`, verify job `111299005597`, passed strict typecheck, 28 test files, 147 tests, deterministic build, and scaffold/no-network verification;
- T015 is COMPLETE.

## T016 evidence

- implementation branch: `impl/t016-official-export`;
- pull request: #29;
- merged main: `d88703271fb068febae6255b81276d02900bdeb1`;
- primary requirements: REQ-INGEST-001 and REQ-TEST-012;
- accepts only user-supplied ZIP, extracted-folder, or direct conversation JSON sources;
- supports `conversations.json` plus numbered conversation JSON shards;
- ZIP enumeration/extraction uses pinned zip.js random access with strict filename/ambiguity, CRC and overlapping-entry checks rather than eager full-archive extraction;
- source ZIPs are SHA-256 fingerprinted in bounded Blob chunks; extracted folders use deterministic path/size/per-entry-hash manifest fingerprinting;
- all message-bearing mapping branches are normalized, not only `current_node`;
- unknown source fields/content remain Raw/T015 unknown evidence rather than guessed semantics;
- related export files remain a lazy asset catalog and missing/ambiguous asset pointers become diagnostics without network fetches;
- all producers converge on one `CanonicalIngestionCandidate` identity/Raw/Normalized/hash/verifier boundary;
- source-neutral convergence excludes producer-specific Raw/provenance evidence but requires identity, Normalized deterministic output and asset relationships to agree;
- formal source trust/completeness classification remains T017 and deterministic acceptance/anti-downgrade remains T018;
- first core-code CI head `37157683133` / verify job `111304409105` passed strict typecheck, 29 test files, 155 tests, deterministic build, and scaffold/no-network verification;
- preserved documentation failure `37157888194` / verify job `111305024818` exposed an unescaped generated-human-contract `conversations.json` literal and was repaired without changing requirements or ingestion behavior;
- final exact PR-head CI run `37157975966` / verify job `111305276848` passed strict typecheck, 29 test files, 156 tests, deterministic build, and scaffold/no-network verification;
- T016 is COMPLETE.

## T017 evidence

- implementation branch: `impl/t017-source-trust-recovery`;
- pull request: #31;
- merged main: `b3e3d9c84af69637459fd0a1c8be9d97e30d3014`;
- primary requirements: REQ-INGEST-002, REQ-INGEST-003, REQ-REC-005;
- trust classes: structured-complete, structured-partial, DOM-fallback, manual-recovery, unknown;
- completeness states: COMPLETE, PARTIAL, UNKNOWN;
- structured-complete requires parser termination, mapping closure, required references accounted for, supported semantics, and canonical candidate validation;
- verified-complete additionally requires independent verification evidence;
- renderer success cannot upgrade PARTIAL/UNKNOWN source completeness;
- manual/DOM recovery remains PARTIAL and becomes eligible only after canonical candidate validation plus independent verification;
- eligible recovery is routed onward to T018 and never accepted/promoted directly by T017;
- unknown sources fail closed for ordinary acceptance;
- trust/completeness/evidence/diagnostics persist in the existing SQLite `ingest_sources` table without creating accepted conversation state;
- preserved failed CI run `37158724206`, verify job `111307450222`, exposed strict `exactOptionalPropertyTypes` handling at the optional independent-verification boundary;
- preserved failed CI run `37158762618`, verify job `111307566977`, exposed two stale unit-test expectations around structured-partial versus unknown acceptance eligibility;
- final repaired PR-head CI run `37158853061`, verify job `111307835362`, passed strict typecheck, 30 test files, 166 tests, deterministic build, and scaffold/no-network verification;
- T017 is COMPLETE.

## T018 evidence

- implementation branch: `impl/t018-deterministic-comparison`;
- pull request: #33;
- merged main: `63f235249c4ac6e9d7a5099565b1280a356d3664`;
- primary requirements: REQ-ARCH-007, REQ-ARCH-008, REQ-INGEST-004, REQ-INGEST-009, REQ-INGEST-010;
- classes: identical, strict-continuation, safe-enrichment, valid-repair, stale-truncated, wrong-identity, divergent, uncertain;
- only strict-continuation, safe-enrichment, and valid-repair are replacement-eligible; identical is a no-revision skip;
- comparison evidence is canonical identity plus deterministic Raw/Normalized hashes, source fingerprints, typed normalized structure, asset relationships, source trust/completeness, structural counts, and explicit discovery evidence;
- timestamps/cursors may optimize discovery but are never sufficient safety proof;
- missing accepted information, source-quality downgrade, wrong identity, changed accepted known content, incomplete discovery, or insufficient deterministic proof cannot replace accepted state;
- remote disappearance preserves local accepted data and never implies deletion;
- result emits increment/repair/skip/reject intent for T006/T007 but never mutates accepted state directly;
- LLM semantic judgment is explicitly excluded;
- preserved failed CI run `37159559679`, verify job `111309973192`, exposed exact-optional/JSON-safe typing defects in the synthetic comparison fixture;
- final repaired PR-head CI run `37159597974`, verify job `111310093622`, passed strict typecheck, 31 test files, 179 tests, deterministic build, and scaffold/no-network verification;
- T018 is COMPLETE.

## T019 evidence

- implementation branch: `impl/t019-pagination-proof`;
- pull request: #35;
- merged main: `6979ab340d7571ed0879baa906adc892a07dbfa3`;
- primary requirement: REQ-INGEST-007;
- every chain tracks pages, bytes, observed items and newly discovered logical items;
- request-cursor continuity is checked page by page and raw opaque cursor values are not required in persisted proof;
- a chain is COMPLETE only after explicit terminal cursor observation;
- repeated/opaque cursor cycles, chain mismatch, non-progress, malformed pages, exhausted page/byte bounds, uncertain termination and aborts become INCOMPLETE;
- an empty terminal page is valid positive exhaustion evidence;
- T017 can consume the proof for structured-complete termination and T018 continues to reject incomplete discovery for replacement;
- no provider acquisition or network behavior is introduced;
- final PR-head CI run `37161780526`, verify job `111316540953`, passed strict typecheck, 32 test files, 192 tests, deterministic build, and scaffold/no-network verification on the first CI head;
- T019 is COMPLETE.

## T020 evidence

- implementation branch: `impl/t020-problem-registry`;
- pull request: #37;
- merged main: `91ef983f1e8d9d8d24376b85c0002e8f8de25036`;
- primary requirements: REQ-REC-001 through REQ-REC-004;
- the existing T011 SQLite `problems` table remains the sole canonical persistence table, so no schema migration is introduced;
- deterministic conversation/category problem identity accumulates cross-run observations instead of replacing prior history;
- current row state remains queryable while `detail_json` stores append-only occurrence, recovery, affected-run, Project/title/path and empirical-hypothesis evidence;
- source conversation/run identity remains durable even when optional SQLite foreign-key targets do not yet exist;
- recovery marks current state RECOVERED without changing first/last failure occurrence or deleting prior 5xx history;
- later failure reopens current state while preserving recovery provenance;
- official-mobile-app recovery behavior is stored only as empirical-hypothesis-only with spoofing/private-protocol/completeness authority all false;
- real SQLite WASM tests cover export/reload, recovery reload, reopen, foreign-key linking, hypothesis-only behavior, filtering, and invalid 5xx classification;
- final PR-head CI run `37162399220`, verify job `111318359368`, passed strict typecheck, 33 test files, 198 tests, deterministic build, and scaffold/no-network verification on the first CI head;
- T020 is COMPLETE.

## T021 evidence

- implementation branch: `impl/t021-workflow-orchestration`;
- pull request: #39;
- merged main: `cdfcf2518b6f3a0faf1815c580425062b1372066`;
- primary requirements: REQ-PROD-001 through REQ-PROD-004;
- public modes are Full Export, Incremental Sync, Current Thread, and Recovery;
- all four modes normalize into one `CanonicalArchiveObjectEnginePort.processConversation()` boundary;
- fixed object pipeline is selection -> source ingestion -> source trust -> candidate comparison -> transaction -> outputs -> index -> verification -> reporting;
- ownership remains T014 inventory, T018 comparison, T006 transaction, T021 workflow composition, and T030 final completion classification;
- Full Export/Incremental deduplicate by canonical identity rather than scan scope;
- Current Thread is exactly one selected canonical conversation and is not allowed to reduce output or verification quality;
- Recovery may start from safe filesystem-first selection but cannot bypass ordinary acceptance/transaction rules;
- COMMITTED object results require COMMITTED transaction state, satisfied outputs, updated index, PASS verification, matching identity, and canonical archive authority;
- per-object engine failure does not stop later independent objects and cannot roll back earlier commits;
- orchestration reports counts but explicitly cannot declare final completion before T030;
- no provider request adapter or live acquisition is introduced;
- final PR-head CI run `37162949849`, verify job `111319993382`, passed strict typecheck, 34 test files, 208 tests, deterministic build, and scaffold/no-network verification on the first CI head;
- T021 is COMPLETE;
- T057 is next because T022 has dependencies T021 + T057.

## T057 evidence

- implementation branch: `impl/t057-local-processing-workers`;
- pull request: #41;
- merged main: `c99107ca797173f0fd02556dafb346538cae2d32`;
- no primary stable requirements; secondary traceability: REQ-API-002, REQ-UI-002, REQ-TEST-004, REQ-RSCH-004;
- Plan default local-processing concurrency is 2 and supported configurable range is 1 through 4;
- local processing uses a separate Worker pool from the dedicated SQLite worker;
- provider-facing requests and remote acquisition are forbidden in the local pool and remain scheduler-owned;
- concrete T057 handlers provide local SHA-256 and T015 conversation normalization, while rendering/asset work classes are reserved for compatible later task-owned handlers;
- queued/running task state is explicit and cancellation/failure propagates as CANCELLED/FAILED;
- running cancellation terminates and replaces the Worker so CPU-bound work can actually stop without cooperative yielding;
- worker failure replaces the failed Worker and permits independent queued work to continue;
- local worker results cannot commit T006 transactions, mutate T011 index state, establish verifier authority, or establish accepted archive authority;
- the worker is built as `dist/local-processing-worker.js` and scaffold verification rejects network primitives inside it;
- preserved failed CI run `37163686133`, verify job `111322167364`, exposed a strict TypeScript mutability defect in the FakeWorker transfer-history fixture;
- preserved failed CI run `37163724235`, verify job `111322277679`, passed all 36 test files / 221 tests but exposed an unobserved disposal-cancellation Promise rejection in the fixture;
- final repaired PR-head CI run `37163779884`, verify job `111322434024`, passed strict typecheck, 36 test files, 221 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T057 is COMPLETE.

## T022 evidence

- implementation branch: `impl/t022-manual-resume`;
- pull request: #43;
- merged main: `91e14ed0b68859b1073bdbed2fd15f6700dd1440`;
- primary requirements: REQ-PROD-005, REQ-API-009, REQ-API-010;
- resumable T021 workflow state is reconstructed read-only from canonical SQLite `runs`/`run_items` plus related transaction/verification/problem evidence;
- startup/reload projections are always `BLOCKED_UNTIL_EXPLICIT_USER_ACTION` and have no provider/network callback;
- completed/failed/pending counts, prior run ID/mode/settings/scope, attempts, errors, commit IDs, archive generations, destination hint and current archive health are preserved;
- only an explicit `foreground-user` Resume command for the exact run can create a run-bound manual authorization;
- startup/reload/automatic/scheduled/background origins fail closed;
- authorization preserves the same run lineage and local-safe state and is explicitly neither scheduled nor automatic;
- a module-private runtime brand prevents a forged plain object from passing the manual-authorization assertion;
- invalid archive health and run-ID mismatch fail closed;
- T023 remains remote Request Scheduler owner, and T022 introduces no provider/network adapter;
- preserved failed CI run `37164329117`, verify job `111324046352`, exposed unescaped Markdown literals in the generated human contract template;
- final repaired PR-head CI run `37164375635`, verify job `111324179659`, passed strict typecheck, 37 test files, 232 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T022 is COMPLETE.

## T023 evidence

- implementation branch: `impl/t023-request-scheduler`;
- pull request: #45;
- merged main: `07368a6b5c62518c3d312dc873a3e118d3aab935`;
- primary requirements: REQ-API-001 and REQ-API-002;
- every qualified provider-facing inventory/detail/page/file/source read is admitted through one central scheduler;
- Plan provider concurrency is exactly one active provider-facing executor;
- runtime-branded admission context and ordered event/admission instrumentation make scheduler ownership observable;
- forged permissions/admission contexts and unsupported request kinds fail closed;
- T022 manual Resume authorization is validated independently for resumed-run requests;
- cancellation of a running remote request aborts its signal but retains the sole provider slot until the underlying executor actually settles, preventing hidden overlap if AbortSignal is ignored;
- T057 local processing remains a separate lane and may complete while one remote request runs and another waits;
- T024 owns request spacing/jitter/timeouts, T025 owns Retry-After/global cooldown/retry timing, and T026 owns the separate live-acquisition compliance boundary;
- current permission fixtures remain synthetic-only and live automated/programmatic acquisition stays disabled;
- preserved failed CI run `37165176384`, verify job `111326503811`, exposed a strict TypeScript observation-fixture narrowing defect;
- final repaired PR-head CI run `37165212364`, verify job `111326607793`, passed strict typecheck, 38 test files, 238 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T023 is COMPLETE.

## T027 evidence

- implementation branch: `impl/t027-settings`;
- pull request: #47;
- merged main: `5a0ac50573bcd06526db67b0e1d0451a96e15256`;
- primary requirements: REQ-SET-001, REQ-SET-002, REQ-TEST-007;
- one schema defines every exposed setting exactly once with type/default/constraints/control/current value/persistence/reload/runtime consumer/migration/reset metadata;
- browser-local persistence stores only non-default mutable overrides under schema version 1; legacy v0 flat values migrate forward and dead keys are dropped;
- corrupt, invalid, contradictory, or future persisted settings recover to effective defaults without overwriting incompatible source evidence;
- fixed product invariants remain visible read-only controls rather than contradictory mutable switches, including T023 provider concurrency = 1 and the required Raw/Normalized/Markdown/DOCX/SHA-256/forensic baseline;
- mutable settings bind to one typed RuntimeSettings object, including T057 local Worker concurrency, selection policy, verification/log/UI policy, and T024/T025 future scheduler/retry policy fields;
- semantic control descriptors make current effective values testable now; T042 later renders the same descriptors into the foreground manager rather than inventing a second settings model;
- the deterministic test iterates every mutable setting through control change -> persistence -> reload -> restored control -> runtime consumer -> reset -> reload default;
- live automated/programmatic acquisition remains disabled;
- preserved failed CI run `37166142149`, verify job `111329307431`, exposed an unescaped generated-human-contract settings key;
- preserved failed CI run `37166184117`, verify job `111329427605`, exposed strict TypeScript multi-select fixture narrowing;
- preserved failed CI run `37166224783`, verify job `111329549799`, exposed option-order drift between schema defaults and effective multi-select values;
- final repaired PR-head CI run `37166265674`, verify job `111329671787`, passed strict typecheck, 39 test files, 249 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T027 is COMPLETE.

## T024 evidence

- implementation branch: `impl/t024-request-timing`;
- pull request: #49;
- merged main: `cfa56c8ebe6450243243311bfd6e7bf1186f82bf`;
- primary requirements: REQ-API-003 and REQ-API-005;
- T023 central scheduler now owns start-to-start pacing directly, so timing cannot be bypassed by a wrapper;
- Plan default minimum start spacing is 2000 ms plus uniform integer jitter 0..1000 ms using injected deterministic RNG for qualification;
- request kinds map to inventory/conversation/file phases with T027 defaults 90/180/300 seconds;
- timeout rejects the caller and aborts its signal immediately while retaining T023 physical provider occupancy until the underlying executor settles;
- bounded adaptive slowdown increments on failure, timeout, or near-timeout success, caps at four minimum-spacing units, decays on fast success, and ignores manual cancellation;
- scheduler snapshots/events expose pacing wait, jitter, slowdown contribution, phase timeout, timeout request, caller terminal state, and physical running occupancy;
- T025 owns Retry-After/global cooldown/retry budgets; T026 owns the separate live-acquisition compliance boundary;
- T023 regression tests use an explicit zero-delay synthetic policy so they remain focused on admission/concurrency semantics;
- live automated/programmatic acquisition remains disabled;
- preserved failed CI run `37166997376`, verify job `111331877731`, exposed insufficient microtask flushing in the timeout-ignoring executor qualification fixture;
- final repaired PR-head CI run `37167043504`, verify job `111332015218`, passed strict typecheck, 40 test files, 258 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T024 is COMPLETE.

## T025 evidence

- implementation branch: `impl/t025-retry-cooldown`;
- pull request: #51;
- merged main: `e10c63bd2bdda50322de795f6eb6e07c25594ee2`;
- primary requirements: REQ-API-004, REQ-API-006, REQ-API-007;
- Retry-After seconds and HTTP-date forms are parsed with conservative fallback;
- HTTP 429 establishes one global cooldown before unrelated provider work may continue;
- immediate retry attempts are bounded and cannot loop forever;
- exhausted retryable 5xx work moves into bounded late rounds while unrelated eligible work continues;
- non-retryable failures are never retried;
- attempt/retry/deferred/unresolved evidence remains explicit;
- no provider network request is introduced and live acquisition stays disabled;
- final PR-head CI run `37175773986`, verify job `111357949885`, passed strict typecheck, 41 test files, 263 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification on the first CI head;
- T025 is COMPLETE.

## T026 evidence

- implementation branch: `impl/t026-live-acquisition-compliance`;
- pull request: #53;
- merged main: `8574b410ecf97dcffc2f2d061a95aec00dbfbf50`;
- primary requirements: REQ-API-008, REQ-SEC-002, REQ-TEST-005;
- historical T026 checkpoint status was `IMPLEMENTATION_BLOCKED`; this was superseded by the 2026-10-05 owner directive and is not current policy;
- historical T026 checkpoint had no live-provider permission-minting path; the owner-directive implementation now provides an explicit foreground-user, run-bound live permission while retaining the no-bypass boundary;
- future reconsideration requires an explicit agreement/authorization evidence reference, exact service surface, exact permitted mechanism, explicit automated-acquisition permission, reviewer, review timestamp, and auditability;
- historical T026 excluded personal accounts; current policy permits only explicitly owner-authorized personal-session qualification; default CI remains mocked/fixture-only;
- authentication, CAPTCHA, rate-limit, anti-abuse, and other protective-measure bypass are forbidden;
- official-export/manual/recovery/synthetic/local processing paths remain usable without live acquisition;
- T025 now solely owns Retry-After/global cooldown/retry budgets, repairing stale pre-T025 contract wording;
- historical T026 scaffold rejected main-bundle network primitives; current scaffold permits the production live client while keeping default CI mocked and the local-processing Worker network-free;
- preserved failed CI run `37176388039`, verify job `111359753819`, exposed a strict TypeScript cast defect in the bypass checker;
- final repaired PR-head CI run `37176427376`, verify job `111359873954`, passed strict typecheck, 42 test files, 270 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T026 is COMPLETE.

## T028 evidence

- branch: `impl/t028-forensic-logging`;
- primary requirements: REQ-LOG-001 through REQ-LOG-007;
- canonical run artifacts are `_logs/<run-id>/Run Summary.md`, `run-manifest.json`, and ordered `events-<NNNN>.ndjson` segments;
- default segment rotation limit is 64 MiB, with per-segment SHA-256, event ranges, counts, and chained continuity hashes;
- events distinguish source occurrence time, capture time, and persistence time while one run-level sequence preserves capture order;
- lifecycle categories cover run/UI/API/acquisition/processing/filesystem/catalog/verification/error/logger evidence;
- logger health is HEALTHY/DEGRADED/FAILED and cannot be hidden by the run's business outcome;
- pre-init, truncation, persistence, manifest/index, and final-flush loss are explicitly counted;
- retry/resume appends immutable attempt evidence instead of overwriting prior attempt history;
- finalization is quiescent and reconciles assigned sequence, durable/index counts, segment hashes/ranges, continuity, summary, and manifest;
- existing T011 runs bind only the canonical summary/manifest paths; detailed events remain archive-visible NDJSON rather than a second SQLite log authority;
- a payload transformation hook exists for T029; T028 does not pre-implement privacy/redaction policy;
- fault-injection coverage includes pre-init loss, truncation, segment persistence failure, manifest/index failure, restart reconciliation, resume lineage, rotation, final flush failure, and post-final rejection;
- pull request: #55;
- merged main: `8453bc963294b0d64bbd31ef032f61b33ad7d294`;
- preserved failed CI run `37189502341`, verify job `111398552666`, exposed unescaped generated-contract literals;
- preserved failed CI run `37189544511`, verify job `111398676200`, exposed strict TypeScript object-map narrowing;
- preserved failed CI run `37189585651`, verify job `111398800197`, exposed a fault-injection fixture whose 300-byte ceiling also truncated the automatic attempt-start evidence;
- final repaired PR-head CI run `37189661730`, verify job `111399024064`, passed strict typecheck, 44 test files, 284 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T028 is COMPLETE.

## T029 evidence

- branch: `impl/t029-privacy-diagnostics`;
- primary requirements: REQ-LOG-008, REQ-SEC-001, REQ-SEC-003, REQ-SEC-005;
- the canonical T028 logger now always runs the T029 privacy transform last before persistence, even when callers supply an additional payload transform;
- Authorization/bearer/API/session/JWT/cookie secrets and signed-URL credential values, including AWS X-Amz credential material, are redacted;
- routine request/response/conversation body fields are replaced with byte-size/SHA-256 structural summaries rather than duplicated;
- the Compatibility/Troubleshooting Bundle is content-free by default and emits only version/contract/schema IDs, coarse environment, sanitized endpoint shapes, status/error metrics, logger diagnostics, safe counts and keyed pseudonymous correlation;
- strict bundle sanitization omits titles, filenames, raw account/workspace/conversation/project IDs, profile email, full paths and full user-agent strings and removes private body/credential values;
- endpoint diagnostics emit query parameter names but never query values and pseudonymize unknown hosts/dynamic segments;
- share copies are derived output with source/derived hashes, mandatory human review, no automatic-share authority and no canonical mutation authority;
- synthetic secret/private-content fixtures and persisted-log tests are included; no real private content or credentials are used;
- no provider acquisition, network authority, canonical artifact rewrite or second privacy database is introduced;
- pull request: #57;
- merged main: `3b2a64ae9ea3430da3e267ff653fe3e801e59f29`;
- preserved failed CI run `37190572488`, verify job `111401685432`, exposed ContentSummary JSON typing and stale logger-fixture API usage;
- preserved failed CI run `37190629714`, verify job `111401856003`, exposed a signed-URL assignment-regex overmatch plus deterministic query-name fixture ordering;
- final repaired PR-head CI run `37190689650`, verify job `111402045723`, passed strict typecheck, 46 test files, 296 tests, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- T029 is COMPLETE.

## T037 evidence

- task: T037 full downstream regeneration after accepted Raw change;
- primary requirements: REQ-OUT-026 and REQ-TEST-021;
- implementation branch: `impl/t037-downstream-regeneration`;
- pull request: #85;
- initial CI run `37207551830`, verify job `111451815613`, failed on a TypeScript narrowing error and remains preserved as failure evidence;
- corrected implementation head: `2ca776daabee99338d8f3a897f9e8872e0d7bdef`;
- corrected CI run: `37207584897`, verify job `111451918492`, success;
- production merge: `dbf34eb5239750532ed4a266637597c93f771a4c`;
- final validated baseline: 57 test files / 356 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- new accepted Raw is projected through a fresh normalization callback and regenerated T031-T035 deterministic output path rather than patching existing derivatives;
- T038, T039, and T040 must independently pass before the replacement transaction can advance;
- regenerated `_verification.json`, candidate `conversation_outputs`, `verification_results`, and `current_normalized_sha256` are bound to the candidate revision;
- stale candidate index state still bound to the prior Raw is rejected before staging;
- prior readable files and Archive Index remain authoritative through `INDEX_STAGED`; T006 promotion publishes the complete replacement set atomically;
- retained historical revision stores prior Raw evidence without retaining historical rendered derivatives by default;
- stable requirement changes: 0;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T041 evidence

- task: T041 unsupported normalized types and optional derived output verification;
- primary requirements: REQ-VERIFY-012 and REQ-VERIFY-013;
- implementation branch: `impl/t041-optional-output-verifier`;
- pull request: #87;
- initial CI run `37208116535`, verify job `111453502391`, failed on a TypeScript JSON-object narrowing issue and remains preserved;
- corrected head: `b933e4635aa49468e9685646abb0d9a532a0d432`;
- corrected CI run: `37208156601`, verify job `111453620940`, success;
- production merge: `681f55a032bb4d89c4ab83992e4ce14cb73bfd03`;
- validated baseline: 58 test files / 359 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- normalized unknown message blocks and unknown non-message objects must be explicitly represented in canonical Full Fidelity Markdown or have an exact declared conversion limitation;
- share-copy manifests are independently checked against canonical conversation identity and both accepted Markdown source hashes;
- reader data is checked against canonical conversation identity and exact accepted Standard/Full Fidelity Markdown;
- optional file manifest hashes/lengths, authority disclaimers, and reader-cache non-evidence status are independently checked;
- T041 itself declares completionAuthority=false, evidenceAuthority=false, upgradesCanonicalCompleteness=false;
- optional success never upgrades canonical completeness;
- stable requirement changes: 0;
- historical checkpoint: live automated/programmatic acquisition was disabled at that time; the owner directive later superseded that implementation state.

## T042 evidence

- task: T042 compact launcher and foreground operational manager;
- primary requirements: REQ-UI-001 and REQ-UI-002;
- implementation PR: #89;
- first CI run `37209538096` failed on TypeScript closure narrowing and remains preserved;
- corrected head: `4e81e9f5e044dac2754e57ed10141290a4483991`;
- corrected CI run: `37209584201`, success;
- validation baseline: 59 test files / 363 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- production merge: `d13ed8d2f792e64f43553854ec63543038fb9968`;
- launcher prefers semantic profile/account controls, falls back to sidebar containers, then a fixed safe launcher;
- manager uses the available content viewport and preserves a plausible visible left sidebar instead of obscuring core ChatGPT navigation;
- Shadow DOM isolates manager styling from host-page CSS; open/close/Escape and DOM-mutation/resize repositioning are implemented;
- T043-T045 details remain explicit placeholders and are not claimed complete;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T043 evidence

- task: T043 live operational state and forensic-log projection;
- primary requirements: REQ-UI-003, REQ-UI-004, REQ-UI-012;
- implementation PR: #91;
- CI run `37210506052`, success;
- validation baseline: 60 test files / 366 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- production merge: `631a6a847a256dbdbf4313fcba17a317390f8de9`;
- operational cards expose overall, acquisition, processing, buffers, attachments, Sources, problems, retry/cooldown, staging/comparison/rendering/verification, SQLite/index, collisions, semantic work, and completion;
- T030 ExecutionReport remains completion authority and T028 durable ForensicEvent records remain log authority;
- mismatched run IDs, invalid count partitions, impossible buffer occupancy, contradictory SQLite/index state, resolved-collision contradictions, and foreign-run forensic events are rejected rather than displayed;
- no generic unexplained working state is emitted;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T044 evidence

- task: T044 scope selection, import, and source-completeness diagnostics UI;
- primary requirements: REQ-UI-005, REQ-UI-006, REQ-UI-007;
- implementation PR: #93;
- failed CI runs `37211047492` and `37211133461` are preserved; they exposed strict identity typing and date-diagnostic behavior;
- corrected head: `f901c77997a247dff628b1ad3b65bac2065899af`;
- corrected CI run: `37211217655`, success;
- validation baseline: 61 test files / 371 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- production merge: `b98b7b241a290d36add9db3341ec3b75828c5b97`;
- selection derives only from canonical T014 inventory identities and supports General/Projects, active/starred/archived, Project, search, date, group, Project Source, attachment, and individual-conversation selection;
- official export ZIP/JSON and pasted conversations JSON are assessed through T016 ingestion and T017 source trust, with trust/completeness/authority/eligibility diagnostics visible;
- missing dates are reported only when date filters specifically exclude otherwise-visible conversations; source completeness is not presentation-upgraded;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T045 evidence

- task: T045 reader/share/index/semantic visibility surfaces;
- primary requirements: REQ-UI-008, REQ-UI-009, REQ-UI-010, REQ-UI-013, REQ-INT-010, REQ-TEST-013;
- implementation PR: #95;
- implementation head: `695835b204bcb54c7ac8f4dd468ab21c39fccd8f`;
- CI run `37211725775`, success;
- validation baseline: 62 test files / 373 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- production merge: `0967cdfe8bf513ef42f85703630d672b49c2c06a`;
- Standard/Full Fidelity meaning and Raw source-authority separation are visible in the manager;
- Offline Reader capability/read-only/non-authority state and deterministic cache rebuildability are visible;
- Redacted Share Copy remains visibly derived/review-required and cannot upgrade completeness;
- revision/check/increment/repair/rejected-candidate state and Archive Index health are read from SQLite/T011;
- semantic current/pending/claimed/lagging/blocked/failed/missing/stale state and lag increments are read from T012;
- durable T030 run-report status/path and forensic-log locators are visible;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T052 evidence

- task: T052 cross-tab/process lock, lease, and base-hash CAS;
- primary requirement: REQ-INT-007; secondary: REQ-ARCH-009, REQ-COMP-007;
- implementation PR: #99;
- CI run `37213082579`, success;
- validation baseline: 63 test files / 376 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- production merge: `c650d7684f9031733a88ad643904fcda3cea7105`;
- browser coordination uses Web Locks for same-origin tabs/processes and persists an archive-visible lease at `_coordination/archive-mutation-lease.json`;
- live foreign leases block mutation, expired leases permit explicit takeover, lease loss fails closed, and accepted revision/Raw/Index base changes reject stale contenders before mutation work executes;
- T006 preparation/promotion remains the transactional authority and receives writerCoordinationValidated only while the lease is held;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T046 evidence

- task: T046 accessibility and responsive qualification;
- primary requirement: REQ-TEST-004;
- implementation PR: #98;
- corrected implementation head: `fec483935e15ce3424fd0bd976e6283ab60068b5`;
- CI run `37213936403`: SUCCESS;
- unit/contract baseline: 64 test files / 380 tests;
- rendered browser qualification: 6/6 Chromium tests passed at 1920x1080, 1600x900, 1440x900, 1366x768, 1280x720, and 1024x768;
- screenshots and Playwright HTML/results are retained as CI artifacts;
- qualification proves launcher keyboard reachability, visible focus, Enter open, Escape close, focus return, non-modal labelled dialog semantics, polite live regions, reduced-motion behavior, >=4.5:1 manager foreground/background contrast, horizontal containment of visible controls, and preserved clickable ChatGPT sidebar/account control;
- production merge: `20a8cef090c644a2c741a4de24f8ba3f2fe625ae`;
- stable requirement changes: 0;
- no personal ChatGPT account and no live automated/programmatic acquisition were used.

## T053 evidence

- task: T053 governed research intake and provenance;
- primary requirements: REQ-RSCH-001, REQ-RSCH-002, REQ-RSCH-003;
- implementation PR: #100;
- implementation head: `8bb515833a29b3144bee38d456ea1c298f269b74`;
- CI run `37213568641`: SUCCESS;
- validation baseline: 64 test files / 380 tests plus strict typecheck, deterministic userscript/SQLite/local-worker builds, and scaffold/no-network verification;
- production merge: `5c9e09204bff93bc8985a1640c43c30195385b95`;
- canonical research records include source class, URL, version/commit, license, evidence, relevance, disposition, reason, and specification impact;
- record IDs are immutable and conflicting rewrites fail;
- stable-requirement impact requires explicit promoted disposition, decision metadata, and exact requirement IDs;
- Navigator material remains concept evidence unless separately promoted;
- GPL/AGPL candidates remain concept/rejection evidence unless explicit reuse authorization records scope, approver, and timestamp;
- stable requirement changes: 0.

### T052 canonical lease hardening

Post-checkpoint hardening PR #103 merged at `16b382738585e7a3b536bbe6bd2baeb85999089f` after CI `37214509126`. The canonical shared lease path is `Archive System/locks/archive-write.lock.json`; lease duration is 120 seconds and renewal cadence is 30 seconds. The durable lease now carries a cryptographic nonce, owner kind/id, run-or-commit identity, acquired/renewed/expiry timestamps, expected accepted base, stale-takeover provenance, and readback ownership validation. T006 optimistic accepted revision/Raw/Index CAS remains the final protection because cross-producer filesystem lock creation is not assumed perfectly atomic.

## T047 evidence

- task: T047 Suite A model/property/fuzz/mutation/crash regression harness;
- primary requirements: REQ-TEST-001, REQ-TEST-003, REQ-TEST-006, REQ-TEST-010;
- implementation PR: #106;
- first CI `37215659678` failed on a signed-URL fuzz oracle and is preserved;
- second CI `37215769830` failed because about:blank cannot support SPA pushState and is preserved;
- corrected head: `a800b22ac6bd0b25074c04e9e25b05f4c4328d8c`;
- corrected CI: `37215901569`, success;
- regression baseline: 64 existing test files / 382 tests;
- Suite A: 13/13 deterministic API/property/fuzz/mutation/crash/scale tests;
- browser qualification: 8/8 Chromium cases, consisting of the six T046 viewports plus two T047 direct-injection SPA/rebuild cases;
- deterministic scale tiers 100 / 1,000 / 5,000 / 10,000 reached largest qualified tier 10,000;
- 17 historical MASTER defect classes are a machine-enforced permanent regression registry;
- synthetic/local only; no personal ChatGPT account and no live automated/programmatic acquisition;
- production merge: `75a21843dc2cfa3891184b6445d0d67d31dd28d3`;
- stable requirement changes: 0.

## T054 evidence

- task: T054 dependency-change revalidation gate;
- secondary requirements: REQ-INT-009, REQ-SEC-004, REQ-TEST-009;
- implementation PR: #108;
- failed CI runs `37222178942`, `37222306032`, and `37222426817` are preserved as evidence of type-boundary and stale-policy-path defects;
- corrected head: `896126b7f03584fe514aacf004f25e7c8cc02fc4`;
- corrected CI run: `37222536862`, SUCCESS;
- validation baseline: 65 existing test files / 387 tests, 13/13 Suite A tests, 8/8 Chromium qualification cases, fresh T054 support evidence, and scaffold/no-network verification;
- current support fingerprint: `fde6899a550d6eb8d9dfedc211322e13c09551d88b4b1270c448fdf49352d86f`;
- production merge: `adfa1ce348b4de500a2a8128b44be45c563f61eb`;
- critical dependency version/integrity/runtime/asset drift now marks prior evidence stale until the applicable qualification set reruns;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T051 evidence

- task: T051 representative corpus fixture intake;
- primary requirement: REQ-TEST-017;
- original PR #109 CI `37222695838` passed but branch became stale after T054 and was closed without merge;
- reconciled PR #111 head `1ae49e7bc6d2623aa8c274a52a3110c258ac9a90`, CI `37222980086` SUCCESS;
- validation baseline: 66 existing test files / 390 tests, 13/13 Suite A, 8/8 Chromium cases, T054 FRESH support evidence, scaffold/no-network;
- production merge: `59407f5a05755eabcdf9b054050030b0619ab933`;
- source corpus: read-only Google Drive `LLM Conversations` root `1KXuaYG3pJsRPPPuePW5b7xWdNzARMOJ8`;
- copied fixtures are isolated/sanitized derivatives with Drive IDs/timestamps recorded; sourceMutationPerformed=false;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T050 evidence

- task: T050 recursive visual output QA with adversarial large fixtures;
- primary requirements: REQ-TEST-015, REQ-TEST-016, REQ-TEST-018;
- implementation PR: #113;
- preserved failed CI runs: `37223788966`, `37224836072`, `37225125868`, and `37225500726`;
- corrected head: `b8a8b5deed93ccada57e7073881675c7c3b090b7`;
- corrected CI run: `37225630563`, SUCCESS;
- validation baseline: 66 unit/contract files / 393 tests, 13/13 Suite A tests, 3/3 semantic visual tests, and 14/14 Chromium rendered qualifications;
- T054 support evidence remained FRESH and scaffold/no-network verification passed;
- production merge: `ae648149242d52a8e24645285095a54e727a1f8a`;
- visual qualification covers very large Prompt Indexes, long prompts/responses, same-role continuations, timestamps, code, execution output, lists, tables, math, citations, Deep Research, assets, tool activity, artifacts, provider-exposed summaries, unknown future content, non-message objects, Unicode, and both representative T051 fixtures;
- recursive QA exposed and repaired a Markdown table/math structural defect and a DOCX multiline auxiliary-verifier normalization defect before acceptance;
- both semantic completeness and rendered readability are mandatory; beautiful-but-truncated and complete-but-unreadable cases remain explicit failures;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T048 evidence

- task: T048 Suite B browser x userscript-manager qualification matrix;
- primary requirements: REQ-TEST-002, REQ-TEST-014, REQ-TEST-019;
- implementation PR: #115;
- implementation head: `5e011759122bfee9c6461e5f595a1431afec92eb`;
- CI run: `37226057347`, SUCCESS;
- validation baseline: 67 unit/contract files / 396 tests, 13/13 Suite A, 3/3 semantic visual tests, 14/14 T046/T047/T050 Chromium rendered cases, real-manager Suite B PASS, T054 FRESH, scaffold/no-network PASS;
- claimed release pair: Chromium 153.0.8010.12 + Violentmonkey 2.49.0;
- pinned Violentmonkey artifact SHA-256: `3fa676c803a9698453ed23dfe496d4bc29a4bec52f6a95e55c43c2955921f8ee`;
- the exact built candidate userscript was installed through Violentmonkey's actual confirmation UI in an isolated persistent profile, then exercised on a synthetic/local ChatGPT-compatible target through its real `@match` lifecycle;
- persistent-profile identity, install lifecycle, dashboard presence, packaged-script injection, reload reinjection, SPA navigation, and profile-anchor rebuild behavior passed;
- Chromium+Tampermonkey, Edge+Violentmonkey, Edge+Tampermonkey, Firefox+Violentmonkey, and Firefox+Tampermonkey are explicitly NOT SUPPORTED for this release rather than implied;
- production merge: `66eb723f36075458b414141cf5efa549385d4b4a`;
- stable requirement changes: 0; no personal ChatGPT account and no live automated/programmatic acquisition were used.

## T049 evidence

- task: T049 release evidence and cross-reader output qualification;
- primary requirements: REQ-TEST-009 and REQ-TEST-011;
- implementation PR: #117;
- CI run `37237318375`: SUCCESS;
- baseline: 67 unit/contract files / 396 tests, 13 Suite A, 3 semantic visual, 14 Chromium rendered cases, real-manager T048 Suite B PASS, T054 support and release freshness PASS, scaffold/no-network PASS;
- LibreOffice Writer 24.2.7 headless conversion passed for both Standard and Full Fidelity adversarial DOCX, producing valid PDF/text outputs with required markers intact;
- Google Docs cross-reader behavior was not executed and is explicitly NOT CLAIMED;
- exact-source release evidence includes Git/package/lock/userscript hashes, archive/settings versions, test inventory, Suite A/B/visual/cross-reader evidence, dependency/license inventory, logger/privacy/compliance state, limitations, and T054 release fingerprint;
- T049 decision is intentionally `QUALIFIED_FOR_T055_CONVERGENCE_ONLY`;
- production merge: `057baf5c99f79ed234c20aaae1b2dc2a071beb62`;
- stable requirement changes: 0; live automated/programmatic acquisition remains disabled.

## T055 evidence

- task: T055 final implementation convergence and requirement closure;
- canonical baseline: 197 unique stable requirements, 57 tasks, 197/197 exactly-one primary task owners, 0 uncovered, 0 duplicate primary mappings;
- implementation PR: #119;
- first CI run `37237900468` FAILED only at T055 convergence because the T049 evidence inventory omitted `tests/release/`; all preceding T046/T047/T048/T049/T050/T054 gates were green. The failure is preserved.
- repair: T049 evidence inventory now includes release-verification tests rather than weakening T055;
- corrected head: `093f7cc85f26a58cff0d1d7ff12ea17113c90277`;
- corrected CI run: `37238072360` SUCCESS;
- corrected full-chain evidence: 67 unit/contract files / 396 tests; 13 Suite A; 3 semantic visual; 14 rendered Chromium cases; real-manager T048 Suite B PASS for Chromium + Violentmonkey; LibreOffice Writer Standard/Full Fidelity cross-reader PASS; T054 support and release freshness FRESH; T049 release-evidence verification PASS; scaffold/no-network PASS; T055 convergence PASS; 4/4 independent T055 report tests PASS;
- T055 convergence line: 197/197 requirements, 56 prerequisite tasks, exact candidate release evidence, no recorded P0/P1 blocker;
- final pre-merge live GitHub issue query: 0 open issues;
- production merge: `a035a9c3a448e22337e80742e6cdb877576f5b77`;
- CI is pull-request scoped, so the exact green run is bound to the PR test-merge candidate/tree; no separate push-to-main run exists. The production merge contains the accepted PR tree.
- historical decision at that checkpoint: `PRIVATE_INTERNAL_RELEASE_READY`; **superseded by the owner directive and not a current readiness claim**;
- public release authorized: false;
- historical live-acquisition state at that checkpoint: `IMPLEMENTATION_BLOCKED`; **superseded by the owner directive**;
- supported browser/userscript-manager pair: Chromium + Violentmonkey 2.49.0 only;
- Google Docs cross-reader compatibility: NOT EXECUTED / NOT CLAIMED;
- stable requirement changes: 0.


## Post-convergence hardening

- hardening PR: #121;
- source merge: `e62514ea30999413e4c5c91d3720ad381f6df9e1`;
- exact-main push CI `37244257283`: SUCCESS;
- eight confirmed defects/hardening gaps repaired across writer coordination, import UI error containment, settings migration durability, T054 evidence freshness, search focus, and date-state validation;
- additional scheduler and local-worker disposal probes passed without production changes;
- final PR head CI `37244094459` passed 67 unit/contract files / 404 tests, 13/13 Suite A, 3/3 semantic visual, 17/17 Chromium rendered cases, real-manager Suite B, LibreOffice cross-reader, T054 support + release FRESH, T049 release verification, scaffold/no-network, and T055 convergence;
- task state remains 57/57; stable requirement state remains 197/197;
- see `docs/POST_CONVERGENCE_HARDENING_AUDIT.md` for preserved failed runs and defect details.


## Final post-convergence hardening closure

The failure-first hardening campaign is complete through PRs #121, #123, #124, #125, and #126. Documentation checkpoint PR #122 captured the first campaign; this final checkpoint reconciles the later worker, SQLite, state-ordering, JSON-integrity, and qualification-freshness work.

Production hardening sequence:

- PR #121 merge `e62514ea30999413e4c5c91d3720ad381f6df9e1`, exact-main CI `37244257283` SUCCESS;
- PR #123 merge `9f8b69824c9ed4ac45b9c07ca0958094b3901ed1`, exact-main CI `37249229518` SUCCESS;
- PR #124 merge `7177205371f8f7f968fe2c81ea9965f0e03eae55`, exact-main CI `37249683801` SUCCESS;
- PR #125 merge `958f39e089849145d4af34c69f5e02df34926b84`, exact-main CI `37250336677` SUCCESS;
- PR #126 merge `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`, exact-main CI `37252169155` SUCCESS.

The final exact-main gate passed strict TypeScript, 68 unit/contract files / 423 tests, Suite A 13/13, semantic visual QA 3/3, rendered Chromium 17/17, real Chromium + Violentmonkey Suite B, LibreOffice Writer cross-reader qualification, T054 support and release FRESH evidence, T049 exact-source release verification, scaffold/no-network verification, T055 convergence, and 4/4 independent T055 report tests. T049 evidence and T055 convergence were bound to exact production SHA `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`.

Confirmed post-convergence defects repaired include archive-lease overlap/races, import UI async error leakage, settings migration durability, search/date UI state, worker-replacement failure handling, SQLite failed-reinitialize rollback, SQLite worker crash/messageerror settlement, stateful SQLite request ordering, reserved JSON-key preservation across canonical evidence transforms, and incomplete T054 freshness coverage.

T054 now fingerprints every runtime `src/**/*.ts` module plus qualification scripts/artifacts, CI workflow, dependency manifests/lockfile, and build/test configuration so maintenance changes cannot silently reuse stale qualification evidence.

The frozen product baseline is unchanged: 197/197 stable requirements, 0 requirement-definition changes, and the historical task ledger reached 57/57 accepted-complete before the later production-entrypoint audit. Current disposition is `LIVE_BACKUP_RESTORATION_IN_PROGRESS`: the owner-directive stack implements the signed-in live client, live-first workflows, PS-grade UI/UX, mocked live acceptance, and an exact-build owner qualification gate. Public release is not authorized and `PRIVATE_INTERNAL_RELEASE_READY` is not a current claim until that owner gate passes. Browser/userscript-manager evidence remains scoped to Chromium + Violentmonkey 2.49.0 only. Google Docs cross-reader compatibility remains NOT EXECUTED / NOT CLAIMED.

## 2026-10-15 Part 3 continuation pointer

The exact cloud 8j userscript is 9,731,484 bytes, SHA-256 39C0FDE2A7404A5054AAAC4B04BA7B94D11C4348ADD7EEC80781F5FCC5983986. Build and typecheck passed; the final unit/contract suite passed 143/143 files and 1,028/1,028 tests with Node v24.21.0, a 30-second test timeout, and two workers. Main’s browser qualification is 34/34 PASS (33 qualification cases plus one R8J case).

The only post-build local change was deterministic fake-timer coverage in tests/unit/round8/activity-coalescing.r8.test.ts; there was no production-source change or rebuild. Native owner Part 3 remains ongoing. Owner qualification and release remain NOT READY; qualification/owner-live-qualification.json was not edited.

Continue from Z:\ChatGPT_Workspace\TempWork\CBM_NATIVE_GROK_HANDOFF_20261012\cloud-qa\PART3_LOCAL_EXECUTION_20261015\START_HERE_PART3_LIVE_STATUS.md and Z:\ChatGPT_Workspace\TempWork\CBM_NATIVE_GROK_HANDOFF_20261012\cloud-qa\PART3_LOCAL_EXECUTION_20261015\FINAL_ARTIFACT_BINDING_20261015.md. Native status is intended for Z:\ChatGPT_Workspace\TempWork\CBM_NATIVE_GROK_HANDOFF_20261012\cloud-qa\PART3_LOCAL_EXECUTION_20261015\native\LIVE_STATUS.md; that file is ongoing and was absent at this checkpoint. Durable command evidence and record IDs are in integration\INTEGRATION_LOG.md and integration\COMMAND_EVIDENCE_RECOVERED_20261015.json.

ODD machine state was not initialized: .development-observer/ is absent and the bundled observation-driven-development/scripts/state_init.py is zero bytes. This entry is a human-readable pointer to the E-side handoff, not initialized machine state.
