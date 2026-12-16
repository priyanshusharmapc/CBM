# Changelog

## 3.1.0 — qualification pending

### Supported environment

Google Chrome desktop with Violentmonkey 2.49.0 and a writable local archive
folder. Live backup uses the owner's signed-in ChatGPT page session. The
current build still needs signed-in qualification.

### Archive outputs

The five core files for each accepted conversation are listed below.

| File | What it contains |
| --- | --- |
| `Raw Conversation.json` | Accepted source evidence. Live conversation-detail responses retain their exact bytes. Imports that cannot isolate the original bytes use a labeled canonical object. |
| `Normalized Conversation.json` | A self-contained machine-readable record with the full message tree, active path and attachment inventory. |
| `Conversation.md` | The active-path reading copy with turn numbers, attachment links, inline images, LaTeX and numbered citations. |
| `Conversation.docx` | The active-path reading copy with a title band, numbered turns, prompt bubbles, native OMML equations where conversion succeeds, and superscript citations with Sources lists. |
| `Conversation - Full Fidelity.md` | A readable audit record with message and turn numbers, a Prompt Index, available source metadata and activity, and an alternate-branch appendix where applicable. |

The reading copies keep visible conversation content and leave detailed source
and activity records in the archive. Supported web citations appear by the
cited text with a Sources list for each reply. DOCX falls back to the original
LaTeX for formulas it cannot convert, with a verification warning.

Stored attachments keep their original names where available, with filesystem
sanitization and numbered suffixes for collisions. The archive also holds
available Project Sources, Project metadata and instructions, a SQLite Archive
Index, integrity and verification records, and sanitized logs and run reports.

### Offline Reader and refresh

Open `Derived/Offline Reader/index.html` from disk. The read-only Reader uses
local files and needs no server or network. It lists and searches conversations,
loads each transcript on demand, renders math locally, and offers a Full
Fidelity view with alternate branches. Automatic generation is on by default
after runs that change the archive, and reuses unchanged conversation files.
You can turn it off in Settings or use **Regenerate Offline Reader** in the
Archive tab. Turning it off leaves an existing Reader in place.

Output Format Version 2 is recorded in the index and `_record.json`. Older or
unversioned output sets refresh from accepted Raw when processed or through
**Refresh outputs** in the Archive tab while the archive is idle and no run is
waiting for Resume. Refresh needs no provider request and creates no new
conversation revision. It removes the retired `Conversation - Full Fidelity.docx`
when its conversation is regenerated. Opening an eligible older archive
updates generated Archive System documentation to Archive Contract 1.2.0.
The Normalized schema is 2.0.0 and the Archive Index schema is 3.

### Tested scope and limits

Integrated synthetic coverage includes the independent Raw/Normalized,
Markdown, DOCX and Reader checks, legacy Archive Contract attachment and local
Refresh, and LibreOffice exploration of layout and inline citations.

At integration merge `9f96f79`, the 2,000-conversation synthetic Reader check
returned GO. The maximum traced task was 972.587 ms against a 1,000 ms limit,
observed JS heap was 371,334,760 bytes, visible rows took 2,780.7 ms, and search
took 61.8 ms, with zero external requests or failures. That was an integration checkpoint, not evidence for the current candidate.
The P2-4 performance checkpoint subsequently recorded G-OUT
`CHECKPOINT_VERIFIED` with 8/8 commands passing after setting
`CBM_G_OUT_SAMPLES` to the consolidated checkout's supplied sample directory
(`Z:\ORCA\Workspace\ChatGPTBackupManager\runtime\output-samples-final`).
Without that override, the script resolves `Z:\ORCA\Workspace\runtime\output-samples-final`
and fails before testing. This checkpoint does not replace the required
frozen-candidate G-OUT rerun.

G-READER-SCALE remains host-sensitive. Its initial P2-4 baseline passed with an
884 ms longest task; optimized runs measured 1,309 ms and 1,499 ms, while a
pristine same-HEAD control measured 1,450 ms against the 1,000 ms threshold.
Functional Reader/verifier checks passed in all runs. The baseline control
failure shows host/session variance, not a proven optimization regression;
quiet-host acceptance on the frozen candidate remains required.

- After reloading ChatGPT, use **Reconnect archive** when it is offered, or
  choose the folder again with the native picker. Reconnect is an explicit
  click, checks browser permission, and verifies the remembered archive UUID
  against the existing Archive Index before opening the runtime. Startup does
  not start a run; **Forget this folder** removes only the browser's remembered
  handle record.
- The available signed-in evidence did not prove a change involving attachments
  with the same provider basename. No separate Project Attachments surface was
  observed in that qualification. Backup coverage depends on what the signed-in
  session exposes.
- Google Docs was not tested. LibreOffice is the sole reader approved for final
  G-VQA. The waiver applies to the Word reader check only. Spec 05 content
  checks and exact-candidate identity still apply.
- Existing archives retain their allocated folder and attachment names.
- Redacted share copies are derived, heuristic, and incomplete.

Final frozen-candidate G-OUT, quiet-host G-READER-SCALE, LibreOffice G-VQA,
T048, T049, T054 and T055 remain open, along with production-entrypoint/browser
gates, independent exact-build Opus UI review, two-checkout reproduction,
package assembly and canonical-lineage proof. Fresh owner-authorized signed-in
qualification and ADR-0043 owner acceptance must bind to the exact build.
Publication requires separate owner approval.

### Phase 2 operational quality

- Permission-aware persistent folder reconnect is implemented in the current
  Phase 2 build. **Reconnect archive** requests browser access only from an
  explicit click, verifies the existing Archive Index UUID read-only, and then
  attaches the same archive without starting a run. **Forget this folder**
  removes only the browser's IndexedDB handle record; archive files are not
  touched. Startup performs a read-only permission query and does not open the
  runtime or request access ([ADR-0047](docs/adr/0047-permission-aware-archive-reconnect.md)).
- `logging.runLogRetention` defaults to **Keep all run logs**. Bounded choices
  keep the newest 100, 30, or 7 finished runs, always preserve the seven-run
  visibility floor, and exclude active, resumable, interrupted, failed,
  problem-bearing, and non-HEALTHY logs from pruning. Cleanup runs only after
  durable finalization; Archive Index run rows remain intact.
- Settings changes and reset preserve keyboard focus, controls expose their
  descriptions through `aria-describedby`, byte fields show binary-size hints,
  and options use human-readable labels. Recent run logs use neutral
  outcome-specific presentation rather than treating every run as a problem.
- The production entrypoint is now a 2,285-line composition root with typed
  `entrypoint-presenters`, `entrypoint-resume`, `entrypoint-archive-outputs`,
  `entrypoint-live-discovery`, and `entrypoint-run-controller` modules. Public
  re-exports and `data-cbm-*` contracts are retained.
- P2-4 enables whitespace-only userscript minification while keeping Workers
  readable, hashes full SHA-256 blocks in place, and avoids a second copy for
  single-chunk optional-derived reads used by Reader generation. The userscript is
  10,280,528 -> 8,695,362 bytes (-15.419%), with byte-identical SHA-256
  digests and the exact five-output set preserved.

### Workflow and output fixes


- Current Thread records the conversation you reviewed before contacting
  ChatGPT, so Resume after a reload backs up that conversation and no other.
  An interrupted Current Thread run from 3.0.0 with no recorded conversation
  is closed safely on Resume instead of blocking the archive
  ([ADR-0043](docs/adr/0043-current-thread-durable-target.md)).
- Current Thread works in Project and custom-GPT chats
  (`/g/<…>/c/<id>` pages). Its review shows the Project context.
- Current Thread no longer changes the Select-tab selection used by the next
  Full Export or Incremental Sync.
- Output Set v2 ([ADR-0044](docs/adr/0044-output-set-v2.md)): five
  outputs per conversation. `Conversation - Full Fidelity.docx` is retired.
- `Conversation.md` is a clean reading copy: turns numbered "You · N", the
  reply under "ChatGPT", one-line attachment cards, numbered sources, and
  no IDs, tool activity or provider markup.
- `Conversation.docx` has a new design: a green title band, a centred turn
  marker that Word's Navigation Pane lists, your prompt in a soft green
  bubble on the right, ChatGPT's reply as plain text on the left, and
  native Word equations.
- `Conversation - Full Fidelity.md` shows "Message N" with its turn, one
  metadata line per message, and an "Other versions" appendix of edited
  prompts and regenerated replies.
- Keep the Archive Index and Resume controls in sync when forensic history
  has already finalized. Preserve durable items and keep paused runs resumable.
- Show the current connection state after a successful archive reconnect.
- Keep the Full Fidelity transcript flowing after the Prompt Index when
  space remains on the page.
- Keep a compact image and its caption together in a Standard DOCX.
- Preserve supported web citation positions in both reading copies. Markdown
  uses numbered links, DOCX uses superscript numbers, and each reply has
  its own Sources list. Refresh outputs can upgrade existing archives locally.
- Package the userscript with escaped formatter sentinels so Chrome and
  Violentmonkey can install the complete bundle.

## 2026-10-18 Release program and Round 9 candidate

- The release program now records the Chrome desktop + Violentmonkey target,
  one-hash traceability, mutation-proof requirements, owner-only checks, and
  append-only evidence rules.
- The Round 9 baseline reproduces as
  1C55121A821AB72A70853B5ACA00FA6728E1A67E07CC7CCECF5B0637B77C61B4 with
  build id 2.3.15-rebuild.0+src.3c5705a33f45.
- The OD-13 candidate changes the package and userscript metadata to version
  3.0.0 with the approved user-facing description. Its recorded dist hash was
  CB6C8CDBA9631FF72A9A5E6BAB07AA15D43B8EE74F6A21818CAD5F1DFE45EB71 and its
  build id is 3.0.0+src.3c5705a33f45.
- The candidate has passed typecheck, build, unit/contract qualification,
  Suite A, visual generation, browser qualification, and Suite B in the
  isolated environment. LibreOffice cross-reader qualification remains
  pending on the build host; owner exact-build checks remain deferred.

## 2026-10-17 Round 9

- Corrected Markdown and DOCX fidelity for assistant Markdown, LaTeX, tables,
  lists, quotes, footnotes, attachments, images, timestamps, and full-fidelity
  provider events.
- Added project-name/source handling, privacy redaction, schema-2 activity-log
  compaction, build identity evidence, stage cleanup, and Windows-safe path
  handling.
- The Round 9 reproducible baseline is recorded in the release program and is
  not itself a release acceptance claim.

## Historical Round 8

- Established the local-first archive contract, independent verification,
  deterministic revision history, SQLite indexing, crash recovery, and the
  Chromium + Violentmonkey qualification lane.
- Round 8 evidence remains historical input to the current release program;
  the current candidate must be re-verified on its own hash.

## 2026-10-05 Post-convergence hardening

- Ran an adversarial post-T055 unit/integration/browser/release hardening campaign.
- Fixed same-owner cross-run lease overlap and serialized heartbeat/release ordering.
- Contained import-assessment failures in the UI and suppressed stale async results.
- Made settings migration durable-before-visible.
- Expanded T054 to fingerprint policy semantics plus archive-critical runtime authority modules.
- Preserved search keyboard focus across rerenders and contained invalid date-range candidates without corrupting state.
- Added scheduler and local-worker disposal lifecycle regressions.
- Preserved failed CI runs 37242910038, 37243205458, 37243593411, 37243774893, and 37243885450.
- Corrected PR head CI 37244094459 passed the complete release/convergence chain.
- Product baseline remains 57/57 tasks and 197/197 requirements; public release remains separately governed.


## 2026-10-04 T055 final convergence

- Added an executable final convergence fixpoint over the canonical 197-requirement / 57-task graph, with 197/197 exactly-one primary owners and pinned Drive governance revisions.
- Added explicit live P0/P1 blocker ledger, exact-candidate T049 release evidence checks, T054 release freshness, Suite A/B support boundaries, verifier/logger/privacy/compliance/dependency checks, final report and SHA-256 sidecar.
- Preserved failed CI `37237900468`, which exposed that T049's test inventory omitted release-verification tests. Repaired the evidence generator rather than weakening convergence.
- Corrected CI `37238072360` passed 67 unit/contract files / 396 tests, 13 Suite A, 3 semantic visual, 14 rendered Chromium cases, real-manager Suite B, LibreOffice cross-reader, T054 support/release FRESH, T049 evidence verification, scaffold/no-network, T055 PASS and 4/4 T055 report tests.
- Production merge: `a035a9c3a448e22337e80742e6cdb877576f5b77`.
- Accepted-complete state advances to 57/57. Final decision: PRIVATE_INTERNAL_RELEASE_READY. Public release remains unauthorized; live automated/programmatic acquisition remains blocked; Google Docs compatibility remains unclaimed; browser/manager support remains Chromium + Violentmonkey 2.49.0 only.


## 2026-10-04 T049 release evidence and cross-reader qualification

- Added exact-source release evidence binding Git/package/lock/userscript hashes, archive/settings versions, test inventory, Suite A/B/visual evidence, dependency/license inventory, logger/privacy/compliance state, known limitations, and T054 release fingerprint.
- Added real LibreOffice Writer 24.2.7 headless conversion for both Standard and Full Fidelity adversarial DOCX, including valid PDF/text output and required-marker preservation.
- Google Docs compatibility is explicitly NOT EXECUTED / NOT CLAIMED.
- CI `37237318375` passed 67 unit/contract files / 396 tests, 13 Suite A, 3 semantic visual, 14 rendered browser cases, real-manager Suite B, T054 support+release FRESH, T049 evidence verification, and scaffold/no-network; production merge `057baf5c99f79ed234c20aaae1b2dc2a071beb62`.
- Accepted-complete state advances to 56/57. T049 decision remains `QUALIFIED_FOR_T055_CONVERGENCE_ONLY`. Stable requirements changed: 0.


## 2026-10-04 T050 recursive visual output QA

- Added recursive semantic-plus-rendered qualification for adversarial Standard/Full Fidelity Markdown and DOCX plus both sanitized representative fixtures.
- Added large Prompt Index, long content, same-role, timestamp, code, execution, list, table, math, citation, Deep Research, asset, tool, artifact, unknown/provider-exposed and Unicode stress coverage.
- Preserved failed CI runs `37223788966`, `37224836072`, `37225125868`, and `37225500726`; these exposed a real math-inside-table Markdown defect, a multiline DOCX auxiliary-verifier normalization defect, and two qualification-harness contract issues.
- Corrected CI `37225630563` passed 66 unit/contract files / 393 tests, 13 Suite A tests, 3 semantic visual tests, and 14 Chromium rendered cases; merge `ae648149242d52a8e24645285095a54e727a1f8a`.
- Accepted-complete state advances to 54/57. Stable requirements changed: 0.


## 2026-10-04 T051 representative corpus

- Added isolated sanitized representative fixtures from the read-only Google Drive LLM Conversations corpus with one-to-one provider provenance.
- Added deterministic fixture SHA-256 validation and rejection of private paths, emails, secrets, session/thread IDs, network/executable material, undeclared fixtures, and role/count drift.
- PR #109 passed CI but was superseded after main advanced. Reconciled PR #111 CI `37222980086` passed 66 files / 390 tests, 13 Suite A tests, 8 browser cases, and T054 FRESH evidence; merge `59407f5a05755eabcdf9b054050030b0619ab933`.
- Accepted-complete state advances to 53/57. Stable requirements changed: 0.


## 2026-10-04 T054 dependency revalidation

- Added deterministic qualification fingerprints over runtime constraints, exact lockfile dependency version/integrity identity, and critical build/runtime assets.
- Added support-vs-release freshness gates; evidence becomes STALE after critical drift until applicable qualification reruns.
- PR #108 corrected CI `37222536862` passed 65 files / 387 tests, 13 Suite A tests, 8 browser cases and produced FRESH support fingerprint `fde6899a550d6eb8d9dfedc211322e13c09551d88b4b1270c448fdf49352d86f`; merge `adfa1ce348b4de500a2a8128b44be45c563f61eb`. Three earlier failed runs remain evidence.
- Accepted-complete state advances to 52/57. Stable requirements changed: 0.


## 2026-10-04 T047 Suite A qualification

- Added deterministic synthetic ChatGPT API/fault catalogue and fault-injected ArchiveFileSystem harness.
- Added seeded property/fuzz, controlled mutation-killer, crash/recovery, repeated-cycle, and 100/1k/5k/10k scale qualification.
- Added direct-injection Chromium SPA qualification for virtualization, route changes, sidebar geometry and React-like rebuilds.
- Made all 17 historical MASTER defect classes a machine-enforced permanent regression registry.
- PR #106 corrected CI `37215901569` passed 64 existing files / 382 tests, 13 Suite A tests, and 8 browser cases; merge `75a21843dc2cfa3891184b6445d0d67d31dd28d3`. Earlier failed runs remain evidence.
- Accepted-complete state advances to 51/57. Stable requirements changed: 0.


## 2026-10-04 T053 governed research intake

- Added immutable, validated research-intake records with source/version/license/evidence/relevance/disposition/reason/spec-impact provenance.
- Added deterministic registry validation and explicit stable-requirement promotion gates.
- GPL/AGPL code remains concept/rejection evidence without explicit reuse authorization.
- PR #100 CI `37213568641` passed 64 test files / 380 tests; merge `5c9e09204bff93bc8985a1640c43c30195385b95`.
- Accepted-complete state advances to 50/57. Stable requirements changed: 0.

## 2026-10-04 T052 canonical lease hardening

- Aligned the cross-producer lease with the frozen Plan: canonical shared path, 120-second duration, 30-second renewal, random nonce, owner kind/id, run-or-commit identity, stale-takeover provenance, acquisition readback, and accepted-base CAS.
- PR #103 CI `37214509126` passed; merge `16b382738585e7a3b536bbe6bd2baeb85999089f`.
- Accepted task count unchanged because this hardens already-accepted T052.


## 2026-10-04 T046 rendered accessibility

- Added real Chromium qualification for the complete T042-T045 manager chain on a synthetic/local ChatGPT-compatible surface.
- Qualified 1920x1080, 1600x900, 1440x900, 1366x768, 1280x720, and 1024x768 with retained screenshot/report evidence.
- Verified keyboard/focus behavior, non-modal dialog semantics, polite live regions, reduced motion, horizontal containment, sidebar/account usability, and >=4.5:1 manager contrast.
- PR #98 CI `37213936403` passed 64 test files / 380 tests and 6/6 rendered browser cases; merge `20a8cef090c644a2c741a4de24f8ba3f2fe625ae`.
- Accepted-complete state advances to 49/57. Stable requirements changed: 0.


## 2026-10-04 T052 mutation coordination

- Added Web Locks-backed same-origin archive mutation exclusion plus archive-visible lease evidence.
- Added accepted revision/Raw/Index base CAS at lease entry and lease-aware T006 transaction guards.
- Added live-lease blocking, expired takeover, lease-loss detection, and queued stale-writer regression tests.
- PR #99 CI `37213082579` passed 63 test files / 376 tests; merge `c650d7684f9031733a88ad643904fcda3cea7105`.
- Accepted-complete state advances to 48/57. Stable requirements changed: 0.


## 2026-10-04 T045 archive visibility

- Added Standard/Full Fidelity/Raw-authority explanation plus Offline Reader, Redacted Share Copy, Archive Index, revision counters, semantic work and durable T030 report visibility surfaces.
- Reader/share outputs remain explicitly derived and non-authoritative; reader cache rebuildability is verified from reader-data.
- SQLite/T011 and T012 remain the source for index/revision/semantic truth.
- PR #95 CI `37211725775` passed 62 test files / 373 tests; merge `0967cdfe8bf513ef42f85703630d672b49c2c06a`.
- Accepted-complete state advances to 47/57. Stable requirements changed: 0.


## 2026-10-04 T044 selection/import diagnostics

- Added canonical T014 inventory-backed selection across General/Projects, status, Project, search, date, group, Project Source, attachment and individual conversation dimensions.
- Added official-export ZIP/JSON and pasted conversations.json assessment through T016 ingestion and T017 trust/completeness diagnostics.
- Corrected missing-date diagnostics to count only otherwise-visible rows excluded specifically by date filters.
- PR #93 corrected CI `37211217655` passed 61 test files / 371 tests; merge `b98b7b241a290d36add9db3341ec3b75828c5b97`. Earlier failed runs are preserved.
- Accepted-complete state advances to 46/57. Stable requirements changed: 0.


## 2026-10-04 T043 operational projection

- Added typed live operational cards for acquisition, processing, buffers, attachments, Sources, problems, retry/cooldown, comparison/staging/rendering/verification, SQLite/index, collisions, semantic work and completion.
- Added live T028 forensic-event projection with durable sequence ordering; T030 remains the only completion authority.
- Added contradiction guards for run IDs, count partitions, buffer capacity, SQLite/index truth and collision truth. No generic unexplained working state is emitted.
- PR #91 CI `37210506052` passed 60 test files / 366 tests; merge `631a6a847a256dbdbf4313fcba17a317390f8de9`.
- Accepted-complete state advances to 45/57. Stable requirements changed: 0.


## 2026-10-04 T042 operational manager

- Added compact icon-only sidebar launcher with semantic anchors, fallback anchors, and fixed safe fallback.
- Added Shadow-DOM foreground operational manager that uses the available content viewport without covering a plausible visible ChatGPT sidebar.
- Added open/close/Escape behavior plus DOM-mutation and resize re-placement.
- Added synthetic Suite-A-style sidebar/viewport fixtures. Corrected CI `37209584201` passed 59 test files / 363 tests; merge `d13ed8d2f792e64f43553854ec63543038fb9968`. Initial failed CI `37209538096` is preserved.
- Accepted-complete state advances to 44/57. Stable requirements changed: 0.


## 2026-10-04 T041 optional derived verification

- Added an independent verifier for unsupported normalized content and optional Redacted Share Copy / Offline Reader outputs.
- Silent disappearance of normalized unknown content fails unless an exact conversion limitation is declared.
- Share/reader identity, source hashes/content, manifest file hashes, and non-authority flags are independently checked.
- Optional verification remains non-authoritative and cannot upgrade canonical completeness.
- PR #87 corrected CI `37208156601` passed 58 test files / 359 tests plus typecheck/build/scaffold; merge `681f55a032bb4d89c4ab83992e4ce14cb73bfd03`. Initial failed CI `37208116535` is preserved.
- Accepted-complete state advances to 43/57. Stable requirements changed: 0.


## 2026-10-04 T037 downstream regeneration

- Implemented full source-bound regeneration after an accepted Raw revision changes.
- Regenerates Normalized JSON, Standard/Full Fidelity Markdown and DOCX, hashes/record metadata, verification evidence, and dependent current SQLite output/verification bindings from the new Raw rather than patching prior derivatives.
- Requires T038/T039/T040 to pass before T006 replacement can advance; prior readable files/index remain authoritative until promotion closure.
- Rejects a candidate Archive Index that still binds current state to the prior Raw revision.
- PR #85 corrected CI `37207584897` passed 57 test files / 356 tests plus typecheck/build/scaffold; merge `dbf34eb5239750532ed4a266637597c93f771a4c`. Initial failed CI `37207551830` is preserved.
- Accepted-complete state advances to 42/57. Stable requirements changed: 0.


## 2026-10-04 integrity repair closure

- T033 repair PR #80 preserves valid supplementary Unicode and bounds deterministic Date/Math.random mutation to synchronous DOCX construction. Corrected CI `37204847039` passed; merge `ee4353c339093a8cb20361e3888ee5d3a6c4dab8`.
- T038 repair PR #81 independently detects supplementary-Unicode DOCX corruption even when producer hashes are refreshed. CI `37204943159` passed; merge `045dc4c3566953ddf50181ff292d9e2ca409176d`.
- T040 repair PR #82 verifies ordinary message prose through independent Mammoth and docx-preview paths. CI `37205056543` passed; merge `709b9f2234d9272026be5fa7938de38c92724520`.
- T030 repair PR #83 makes missing/incomplete T039/T040 evidence block clean-complete as incomplete verification. Corrected CI `37205309726` passed 56 test files / 353 tests; merge `120aa2c47f360f24cb9af273f08de893888d21bf`.
- Restored accepted-complete state to 41/57. Stable requirements changed: 0. Live automated/programmatic acquisition remains disabled.


## 2026-10-04 integrity reconciliation

- Independently verified the recorded T031-T040 GitHub Actions success runs and exact PR heads.
- Reopened T033 because valid supplementary Unicode is replaced with U+FFFD and deterministic DOCX packing patches global Date/Math.random across an async boundary.
- Reopened T038 because its DOCX expected-text path repeats the same supplementary-Unicode assumption and can therefore agree with producer corruption.
- Reopened T040 because ordinary assistant prose is not comprehensively compared against independent semantic readback.
- Reopened T030 because absent/incomplete T039/T040 evidence can still yield clean-complete despite mandatory independent conversion-verification requirements.
- Reconciled accepted state to 37/57 tasks. T037 and T041-T055 remain unaccepted. T052 and T053 remain independently dependency-ready.
- Stable requirements changed: 0. Live automated/programmatic acquisition remains disabled.


All notable repository-level changes will be recorded here.

This project is not yet released.

## Historical implementation entries

### T040 independent DOCX package verifier
- Inspect the OOXML package and relationships with the already pinned @zip.js/zip.js.
- Read semantic text and tables with the already pinned mammoth package.
- Read rendered text with the already pinned docx-preview package.
- Do not import the DOCX producer. Do not add a dependency.
- Let T030 record a supplied T040 result without inspecting DOCX packages.
- Did not start T037 or T041. Did not execute LibreOffice or Google Docs.

### T039 independent Markdown fidelity verifier
- Parse canonical Markdown with the already pinned unified, remark-parse, and remark-gfm packages.
- Compare the parsed tree with normalized evidence for fences, tables, links, citations, math, assets, artifacts, and auxiliary content.
- Do not import the Markdown producer. Do not add a dependency.
- Let T030 record a supplied T039 result without parsing Markdown and without claiming T040.
- Did not start T040 or T037.

### T030 multi-axis completion evaluator
- Added one completion authority that keeps source/content, asset, output, verifier, logger, problem, transaction, and index states separate.
- Pending, retry, partial, missing-asset, and logger-failed runs cannot become clean complete.
- Producer success is not verifier success. T038 is an input. T039 and T040 success is not claimed.
- Did not add a dependency and did not start T037, T039, or T040.

### T038 independent core verifier
- Added an independent core source/output verifier that reopens bytes and SHA-256 hashes.
- Producer success does not count as verifier success.
- Did not add a dependency and did not implement the Markdown parser verifier, the DOCX package verifier, or the completion evaluator.

### T032 canonical Markdown
- Added a project-owned deterministic CommonMark/GFM serializer.
- Replaced the standard and full-fidelity Markdown deferred slots with `Conversation.md` and `Conversation - Full Fidelity.md`.
- Left DOCX as non-transcript `Deferred Outputs/*.json` placeholders.
- Emitted no HTML artifact and added no Markdown dependency. Remark/unified stay unused until independent verification.
- Did not implement DOCX, Prompt Index, message numbering, active-path selection, or the independent Markdown verifier.

### T031 raw/normalized output baseline
- Added source-faithful Raw JSON, deterministic T015 Normalized JSON, full branch/tree evidence, and `_record.json` SHA-256 metadata.
- Preserved original raw bytes when supplied and kept that hash distinct from the canonical object hash.
- Emitted no HTML artifact and no canonical Markdown/DOCX transcript.
- Satisfied the existing T006 renderer role slots with explicit non-transcript `Deferred Outputs/*.json` placeholders owned by T032 and T033.
- Did not implement Markdown, DOCX, or the independent verifier.

### Repository foundation
- Established the private GitHub repository as the canonical implementation repository.
- Added human and AI operating documentation.
- Added contribution, governance, security, support and release guidance.
- Added issue and pull request templates.
- Added requirement traceability and authority-split documentation.
- Preserved the pre-implementation lifecycle gate at repository foundation.
- Checklist review subsequently completed 40/40 after repairing CHK008 candidate-class definitions and CHK037 dependency revalidation rules.
- Completed the persistent Tasks graph with 57 tasks and 197/197 primary stable-requirement coverage.
- Completed Analyze PASS after repairing four cross-artifact/task-graph findings.
- Authorized production implementation with T001 as the next task.

### T001 source and build baseline
- Initialized strict TypeScript/ES2022 source with an inert userscript bootstrap.
- Added deterministic esbuild packaging, Vitest unit tests, scaffold verification, and GitHub Actions CI.
- Generated and committed an exact npm dependency baseline and lockfile.
- Explicitly approved the reviewed esbuild install script through npm `allowScripts`.
- Kept live automated/programmatic acquisition hard-disabled and verified that the T001 bundle contains no fetch/XHR/GM request/WebSocket primitives.
- Preserved two failed bootstrap runs as engineering evidence and repaired their root causes: conflicting DOM/WebWorker compiler globals, then missing build-time version injection in Vitest.
- Bootstrap verification run #3 passed typecheck, tests, build, scaffold verification, and lockfile commit.

### T002 self-describing Archive System contract
- Added deterministic generation of 20 versioned `Archive System/` artifacts.
- Added human START HERE, Archive Contract, SQLite/Index, R0-R4, source-binding, harness, incremental-safety, recovery/collision, methodology, and source-register guides.
- Added machine-readable archive contract, schema catalog, source lineage, source register, and JSON schemas for archive contract/source register/semantic writes.
- Added three revision-bound product-local adaptations of the private governing methodologies.
- Added selected pinned implementation references to the Source Register without treating research references as code-reuse permission.
- Added fresh-harness contract tests proving bootstrap without chat context.
- Preserved the T056 filesystem boundary, T011 SQLite implementation boundary, and live-acquisition compliance gate.
- GitHub Actions run 37128220006 passed install, typecheck, all tests, build, and scaffold verification.

### T003 canonical identities and producer-neutral semantics
- Added branded non-empty canonical Project, conversation, and Project Source IDs.
- Kept display names, filesystem paths, producer provenance, and browser-local hints outside canonical identity.
- Added identity equality that is stable across path moves and producer changes.
- Added identity-backed reorganization classification so a path move is not mistaken for deletion.
- Added explicit browser-local-state-loss invariants.
- Extended the generated machine Archive Contract with canonical identity rules while preserving the 20-artifact T002 set.
- Added T003 unit and contract tests.
- Preserved T004 path-planner, T011 SQLite, T018 anti-downgrade, and live-acquisition boundaries.
- GitHub Actions run 37129155815 passed install, typecheck, all tests, build, and scaffold verification.


### T004 archive layout and generalized path planner
- Added a pure identity-aware archive path planner for General and Project hierarchies.
- Added Windows-safe title/filename sanitation while preserving exact original names in plan metadata.
- Added conversation `attachment_` and Project `project_attachment_` naming prefixes.
- Added Project Attachments, Project Sources, conversation Attachments, current outputs, Revisions, revision-manifest, and rejected-candidate descendant planning.
- Added full descendant path-budget enforcement with caller-supplied filesystem capability limits and collision suffix headroom.
- Added pending distinct-canonical-identity collision detection while preserving T005 as the collision decision/Version N owner.
- Extended the self-describing Archive Contract with path-planning hierarchy, sanitation, prefix, history, and budgeting rules.
- Added T004 unit and contract tests plus ADR-0004.
- Preserved one initial CI failure caused by unescaped Markdown backticks inside a TypeScript template literal, repaired it directly, and obtained a successful corrected CI run.
- Preserved the T005 collision-decision, T056 filesystem-write, T006 transaction, T011 SQLite, T009 attachment-identity, and live-acquisition boundaries.

### T056 capability-gated filesystem adapter
- Added structural File System Access adapter interfaces around a user-selected writable archive root.
- Added capability detection separated from full-directory qualification through create/write/close/readback/remove semantics.
- Added strict archive-relative path safety before handle traversal.
- Added bounded chunk reads and internal splitting of oversized caller write chunks.
- Added non-authoritative volatile handle caching.
- Added .next staging and .prev prior-state recovery evidence, including verification before destructive overwrite and readback verification after promotion/recovery.
- Added deterministic recovery inspection/actions while leaving transaction commit state to T006 and cross-process locking to T052.
- Extended the self-describing Archive Contract and JSON schema with T056 filesystem rules.
- Added focused path, adapter, safe-replace, recovery, and contract tests plus ADR-0006.
- Preserved initial CI run 37136079586 failure as evidence and repaired its three strict typecheck defects.
- Corrected CI run 37136206776 passed pinned install, strict typecheck, all tests, deterministic build, and scaffold/no-network verification.
- Live automated/programmatic acquisition remains disabled.

### T005 true-collision resolution
- Added pure true-collision classification that distinguishes available paths, same-identity updates, and unrelated true collisions.
- Added the exact 10,000 ms decision-window model required by REQ-ARCH-015 and REQ-UI-011.
- Added safe manual Version N selection while the window is open and deterministic timeout allocation of the smallest currently free Version N.
- Rechecks occupancy at final resolution so a path that became occupied cannot be overwritten.
- Fails closed when collision suffix/path budget cannot produce a safe path.
- Added immutable persistence-ready collision records and final-results summaries for later SQLite/log/UI integration.
- Extended the self-describing Archive Contract and human collision guide with the same rules.
- Added focused unit and contract tests plus ADR-0005.
- Preserved two failed CI runs as evidence: exact optional-property typing, then a stale T004 global-stage assertion.
- Final GitHub Actions run 37133333088 passed pinned install, typecheck, all tests, deterministic build, and scaffold/no-network verification.
- Live automated/programmatic acquisition remains disabled.
## Release-program hardening (2026-10-18)

- Replaced base64-encoded product worker JavaScript with readable bundled
  module source and added a build-time binary-only base64 gate.
- Made the page-world diagnostics bridge opt-in via
  `?cbm-debug=diagnostics`; ordinary userscript pages expose no global bridge.
- Rendered provider Canvas documents as titled Full Fidelity Markdown/DOCX
  sections while retaining the raw technical payload, and preserved quote
  borders on nested DOCX list paragraphs.
- Added the forward-only SQLite schema migration for nullable starred,
  archived, and pinned conversation state, including live acceptance updates.
- Added exact-token optional-output verification, pre-1900 LMT labeling, and
  persistence of `PRIVATE_REASONING_OMITTED` on accepted revision evidence.

