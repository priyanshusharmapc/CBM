# ChatGPT Backup Manager — Deep Audit Ledger

Date: 2026-10-12  
Audit baseline: `repair/live-ui-native-grok` at `7de480c38e610c3d0e844ca51e77f72129369d30`, including the existing uncommitted repairs.  
Artifact observed during audit: `dist/chatgpt-backup-manager.user.js`, 9,574,496 bytes, SHA-256 `6596d59c203f9f0dbb2f2cf99599583da0186dbb82350dedb00f62f89c8922ae`.

## Audit status

Two independent read-only passes were used:

- `gpt-6.1-sol`, high reasoning: production defect and integration audit.
- `gpt-6-luna`, max reasoning: documentation-to-code traceability audit against the available canonical documents and requirement projections.

No implementation was performed during either audit. The historical 13- and 14-finding reports are overlapping prior reports and are not added to this ledger as new defects.

Confirmed current-checkout findings: **14** — 8 High, 5 Medium, 1 Low.  
Unconfirmed hypothesis: **1**.  
Qualification/coverage gaps: **2**.  
Additional confirmed traceability inconsistencies: **3** (TRACE-004, TRACE-005, TRACE-022); these overlap behavior/documentation concerns but are tracked separately so they are not silently lost.

## Confirmed defects

### AUD-001 — High — Malformed inventory responses can receive false source-exhaustion proof

`ChatGptLiveClient.listGeneralConversations` and `listProjectConversations` substitute empty collections for malformed response envelopes and can mark a short/malformed page as complete. A successful HTTP response such as `{ "error": "unexpected payload" }` was reproduced as zero conversations with `COMPLETE`, `SOURCE_EXHAUSTED`, and `terminalCursorObserved: true`.

Expected behavior is incomplete discovery on malformed data. Validate endpoint schemas before recording pagination evidence; require a valid item collection and a documented terminal condition. Add live-client tests for missing items, wrong item types, and missing/malformed cursors.

Evidence: `src/acquisition/chatgpt-live-client.ts` around lines 1429, 1474, 1720, and 1741; ADR-0020.

### AUD-002 — High — Project Source collision handling is not identity-aware across a selection

`persistSelectedProductionProjectSources` plans one Project/source at a time without reserving paths for the rest of the selection or consulting all canonical owners. Two distinct same-name sources were reproduced as verified at one physical path; differing bytes throw instead of receiving a safe collision decision.

Resolve ownership against the canonical index and filesystem, reserve paths across the selection, and use the shared collision resolver. Add equal-byte and unequal-byte same-name multi-source tests.

Evidence: `src/application/production-project-source.ts` around lines 197, 218, and 259; `tests/unit/production-project-source.test.ts`.

### AUD-003 — High — Project Source bytes are written outside archive-writer coordination

Existence checking, canonical byte writing, and readback occur before `persistIndexMutation` acquires writer coordination. The index update is coordinated, but the filesystem mutation is not.

Stage bytes, recheck identity and occupancy, promote, verify, and publish the index under one coordinated operation. Add concurrent-writer, interruption, and index-publication-failure tests.

Evidence: `src/application/production-project-source.ts` around lines 259–315; `src/application/production-archive-runtime.ts` around line 924; ADR-0014.

### AUD-004 — High — Project Source persistence can silently change an existing Project root

Project Source persistence derives a root from the current remote name and passes it to the upsert path, which can overwrite an existing `projects.canonical_relpath`. Existing collision-resolved roots and renamed Projects are not preserved or reorganized coherently.

Resolve the Project by canonical identity first and preserve its existing root. A deliberate root change must use the shared reorganization process. Add rename and pre-existing collision-root tests.

Evidence: `src/application/production-project-source.ts` around lines 197 and 334; `src/index/production-operations.ts` around line 1471; compare `src/application/production-canonical-engine.ts` around line 594.

### AUD-005 — High — Production Recovery cannot rebuild an archive with a missing or corrupt index

When the index is absent, `openProductionArchiveRuntime` initializes a new archive UUID and empty index without discovering accepted files. When the index is corrupt, opening fails before the production Recovery path can collect a filesystem rebuild snapshot.

Distinguish an empty archive from an archive lacking its index, offer filesystem-first recovery, validate manifests and accepted bytes, preserve recoverable history, and publish the reconstructed index under coordination. Add missing-index and corrupt-index entrypoint tests.

Evidence: `src/index/archive-index-file.ts` around line 75; `src/application/production-archive-runtime.ts` around lines 613–686; `src/bootstrap/production-entrypoint.ts` around line 3730; ADR-0007 and ADR-0022.

### AUD-006 — High — HTTP 429 cooldown is not shared across the complete provider admission boundary

`RetryCoordinator` stores cooldown per instance, while production creates a new coordinator for each preparation. Progressive acquisition and other tabs can therefore admit requests before the provider’s Retry-After deadline expires.

Move the effective cooldown deadline into common admission policy and shared browser coordination state. Every endpoint, conversation, scheduler instance, and tab must honor it. Add fake-clock same-run and cross-tab tests.

Evidence: `src/scheduler/retry-policy.ts` around line 139; `src/application/production-live-source.ts` around lines 641 and 1194; `src/scheduler/browser-provider-coordination.ts` around line 23.

### AUD-007 — Medium — Progressive acquisition performs late retries before unrelated conversations

Production prepares one conversation at a time, and each single-item preparation awaits all late retry rounds. A failing conversation therefore delays the first attempt for healthy conversations.

Maintain a run-level deferred queue: complete initial attempts across the selection before bounded late rounds, while retaining the memory bound. Add an A-fails/B-succeeds attempt-order test through the production path.

Evidence: `src/application/production-live-source.ts` around line 1194; `src/scheduler/retry-policy.ts` around line 413; `src/bootstrap/production-entrypoint.ts` around line 5629.

### AUD-008 — Medium — Stop cannot cancel retry-delay waits

Retry-delay timers are not tied to the active run cancellation lifecycle. Disposing the scheduler and processing pool does not settle an in-progress late-retry or Retry-After timer promptly.

Pass a run cancellation signal into retry coordination, clear timers on abort, and classify cancellation separately from source failure. Add fake-clock Stop tests for both delay types.

Evidence: `src/scheduler/retry-policy.ts` around line 154; `src/bootstrap/production-entrypoint.ts` around line 5064.

### AUD-009 — Medium — Inventory Scan exposes a Stop control that does nothing

Standalone inventory scanning marks the workflow busy, which enables Stop, but does not install `activeRunStop`; the handler therefore invokes no cancellation callback and scanning continues.

Give inventory scans a cancellable lifecycle or expose a scan-specific Cancel control that settles transport and marks the scan incomplete/cancelled. Add a multi-page scan cancellation browser test.

Evidence: `src/bootstrap/production-entrypoint.ts` around lines 3388, 974, and 8377.

### AUD-010 — High — Verify Archive can pass corrupted rendered outputs or Project Sources

Verify Archive recomputes Raw and Normalized hashes, but checks the four Markdown/DOCX outputs and verification/record files primarily for existence. Project Source byte/hash verification is absent. A nonempty altered Markdown file, invalid DOCX package, or corrupted Project Source can therefore pass.

Reconcile all recorded output hashes, run independent Markdown and DOCX verifiers, validate evidence bindings, and verify indexed Project Sources. Report checked categories explicitly. Add corruption tests for each category.

Evidence: `src/bootstrap/production-entrypoint.ts` around lines 8462–8560; `docs/ARCHITECTURE.md` around line 129.

### AUD-011 — Medium — Verify Archive lacks operation isolation and error containment

The Verify handler starts an unhandled async operation, has no running/destroyed guard or busy lifecycle, and mixes a captured runtime with mutable hierarchy access. Verification can overlap backup or destination replacement and worker/permission errors can escape as unhandled rejections.

Isolate verification as an operation, use one captured runtime, block or serialize conflicting operations, contain failures in accessible status, and suppress stale publication after destination changes. Add denied-read, worker-failure, and transition tests.

Evidence: `src/bootstrap/production-entrypoint.ts` around lines 8462 and 8477.

### AUD-012 — Medium — Durable Review loses user-skipped counts after reconnect

`projectDurableRunReview` counts unavailable and failed terminals but ignores `skipped_by_user` and hard-codes `skipped: 0`. A reproduced mixed completed/skipped run reloaded as selected 2, committed 1, skipped 0.

Reconstruct skipped and all terminal categories from durable entries and validate the partition against scope. Add mixed and all-skipped round-trip tests.

Evidence: `src/application/durable-run-review.ts` around lines 158 and 226; `tests/unit/durable-run-review.test.ts`.

### AUD-013 — High — Final completion trusts Project Source producer flags instead of durable evidence

The entrypoint reduces persisted Project Sources to `{ sourceId, verified }`, and finalization classifies completion directly from that boolean without reopening bytes, path, size, hash, or index ownership.

During completion, reopen each selected source from canonical indexed state, recompute and validate evidence, and classify failures independently. Add a mutation-between-persistence-and-finalization test.

Evidence: `src/bootstrap/production-entrypoint.ts` around line 6946; `src/application/production-completion.ts` around line 2622; `docs/ARCHITECTURE.md` around line 144.

### AUD-014 — Low — Architecture documentation retains a superseded live-acquisition prohibition

`docs/ARCHITECTURE.md` still says live extraction is disabled pending a permitted basis, while the Owner Directive, generated operational documents, and current implementation describe the restored signed-in live path.

Reconcile the current policy, retain the old prohibition as labelled historical context, and link the active directive and exact-build qualification boundary.

Evidence: `docs/ARCHITECTURE.md` around line 152; `docs/OWNER_DIRECTIVE_EXECUTION_STATUS.md` around line 21; `src/interop/archive-system/human-documents.ts` around line 162.

## Additional traceability findings

These were confirmed as inconsistencies by the independent documentation pass, but are kept separate from AUD-001–014 to avoid double-counting.

### TRACE-004 — Partial/contradictory launcher behavior

The current Owner Directive requires the launcher icon to open/minimize the Manager on repeated clicks, while the implementation closes an open Manager but toggles the action menu when closed. Existing browser coverage does not prove direct first-click opening. Reconcile the older compact-menu requirement with the later launcher directive and add direct open/second-click minimize coverage.

### TRACE-005 — Live-acquisition compliance basis is null

The canonical registry requires explicit applicable-agreement/service-surface evidence, but `src/compliance/live-acquisition.ts` sets `complianceBasis: null` and the gate treats the null basis as non-rejecting. This must be reconciled with the current Owner Directive and enforced at the live permission boundary if still binding. Provider terms were not independently assessed in this audit.

### TRACE-022 — Stale ADR/status metadata contradicts restored live path

Older registry metadata and ADR-0025 still describe live implementation as disabled/not started, while ADR-0037 and current source describe the restored live-first path. Label stale material as superseded/pre-implementation and make the active directive authoritative.

## Unconfirmed hypothesis

### AUD-015 — High if reproduced — Simultaneous first-open initialization may fork archive identity

`openProductionArchiveRuntime` allocates and publishes a new archive UUID before normal runtime coordination is constructed. Two callers opening an absent index may observe different initial identities. A barrier-controlled two-runtime shared-filesystem test is required before classifying this as a defect.

## Qualification and coverage gaps

### AUD-016 — Signed-in exact-build qualification remains pending

`qualification/owner-live-qualification.json` remains `PENDING_OWNER_QUALIFICATION`. Mocked unit/browser evidence cannot establish real endpoint compatibility, signed-in permissions, Project Source discovery, real userscript-manager behavior, or historical KBUG-011 Manual Resume closure. This is a release gate, not a confirmed source defect.

### AUD-017 — Exhaustive semantic and canonical-requirement coverage remains incomplete

The local checkout contains projections of the 197 stable requirements, but the full canonical registry and every module’s semantics were not freshly reconciled. Storage, rendering, verifier, external-harness, research, visual, and release sub-scans remain incomplete. Source-invariant tests are not substitutes for behavior. No clean-closure claim may be made until the required tests and exact-build qualification are run.

## Implementation gate

The implementation agent must address AUD-001 through AUD-014 and the confirmed traceability inconsistencies where they are not duplicates. It must either reproduce and fix AUD-015 or explicitly leave it as a bounded hypothesis with a regression test. It must not mark AUD-016 or AUD-017 as source fixes; instead it must add/retain the evidence needed to make their status visible. Every code change must include a behavioral regression test where feasible, and the final review must report fixed, unresolved, not reproducible, and unverified counts separately.

## Implementation checkpoint — main-agent slice 1

Applied directly to the existing dirty checkout:

| Finding | Status | Evidence |
|---|---|---|
| AUD-001 | Fixed with regression tests | Malformed General and Project-conversation envelopes now produce INVALID_RESPONSE plus an incomplete pagination proof; tests/unit/chatgpt-live-client.test.ts adds both cases. |
| AUD-006 | Partially fixed | Retry cooldown is now shared across RetryCoordinator instances that use the same timing port. Cross-tab/browser-storage propagation remains unresolved. Regression added in tests/unit/retry-policy.test.ts. |
| AUD-008 | Partially fixed | RetryCoordinator.runBatch accepts an optional AbortSignal; ordinary late-delay and shared-cooldown waits clear their timers and reject on abort. Production callers still need the active run signal wired through the UI lifecycle. Regression added in tests/unit/retry-policy.test.ts. |
| AUD-012 | Fixed with regression tests | Durable Review counts skipped_by_user terminal entries and includes them in terminal partition accounting. Regression added in tests/unit/durable-run-review.test.ts. |

Validation for this slice: 37/37 focused unit tests passed across three files; npm run typecheck passed.

## Implementation checkpoint — main-agent slice 2

| Finding | Status | Evidence |
|---|---|---|
| AUD-008 | Improved / partially fixed | AbortSignal now flows from ChatGptLiveClient into RetryCoordinator; scan-specific Stop creates an AbortController, cancels retry waits and scheduler work, marks the scan cancelled/incomplete, and recreates the scheduler after cancellation. |
| AUD-009 | Fixed in source | Standalone Scan now installs activeRunStop and exposes a real cancellation path instead of a no-op Stop. Behavioral browser coverage still needs to be run. |
| AUD-011 | Fixed in source | Verify Archive is guarded against overlap with active runs or another verification, captures one runtime, and contains failures in operator status/logging. Behavioral browser coverage still needs to be run. |
| AUD-014 | Fixed | Architecture live-acquisition section now describes ADR-0037 restoration, readiness gating, and no-bypass boundaries. |
| TRACE-005 | Fixed at gate semantics | A null compliance basis now fails closed with explicit missing-agreement/evidence reasons; existing compliance tests were updated and pass. Provider terms/evidence are still an external qualification responsibility. |
| TRACE-022 | Fixed in local documentation | ADR-0025 now points to ADR-0037 and labels timing/cooldown behavior as current remediation behavior rather than a disabled implementation. |
| TRACE-004 | Fixed in source | Closed launcher click now opens the Manager directly; repeated click minimizes it. Existing unit tests pass; browser behavior still needs to be rerun. |

Validation for this slice: 53/53 focused unit tests passed across five unit files; npm run typecheck passed. An attempted Vitest run including a Playwright spec was rejected by Playwright's test-type guard; that was a command mismatch, not a product failure.

## Implementation checkpoint — main-agent slice 3

| Finding | Status | Evidence |
|---|---|---|
| AUD-006 | Fixed with cross-tab regression | Retry-After cooldown is now persisted in browser provider coordination state, honored before the next admission across tab coordinators, and emitted by the central scheduler for HTTP 429 failures. |
| AUD-008 | Partially fixed | Retry waits and ChatGPT live-client retries are abortable; scan Stop is wired. The full backup run still needs its active AbortSignal propagated through every production live-source path. |

Validation for this slice: `46/46` focused unit tests passed across five unit files, including the new cross-tab Retry-After test; `npm run typecheck` passed.

## Implementation checkpoint — main-agent slice 4

| Finding | Status | Evidence |
|---|---|---|
| AUD-010 | Improved / partially fixed | Verify Archive now reads outputs rather than checking only existence, rejects empty outputs, validates DOCX ZIP signatures, parses verification/record JSON, and independently reopens and hashes every indexed Project Source. Full Markdown/DOCX fidelity verifier integration remains open. |
| AUD-013 | Fixed in source | Final completion now reopens every Project Source’s durable indexed state, reads canonical bytes, and recomputes byte size/SHA-256 before classifying it complete; producer `verified` flags are no longer sufficient. |

Validation for this slice: `npm run typecheck` passed. Dedicated production-completion unit coverage is still thin and must be added or expanded in the review pass.

## Implementation checkpoint — main-agent slice 5

| Finding | Status | Evidence |
|---|---|---|
| AUD-002 | Partially fixed | Selected Project Sources now reserve canonical paths and deterministically suffix same-name identities; existing occupied-path fallback also chooses a safe identity suffix when the alternate is free. A coordinated filesystem/index write boundary remains open under AUD-003. Regression now exercises two same-name sources. |
| AUD-004 | Fixed with regression tests | Project upsert preserves the existing canonical root on conflict while updating display metadata; the production-operations test covers a renamed Project retaining its original root. |
| AUD-005 | Partially fixed | Opening a non-empty archive root without a valid index now fails with INDEX_MISSING and requires explicit Recovery instead of silently initializing a fresh empty index. Filesystem-to-index rebuild integration is still open. |

Validation for this slice: `13/13` production Project Source/operations tests passed; `npm run typecheck` passed.

## Implementation checkpoint — main-agent slice 6

| Finding | Status | Evidence |
|---|---|---|
| AUD-002 | Addressed in source; review test still needed | Project Source persistence now checks existing indexed Project Source ownership, reserves paths across the selection, and allocates an identity-suffixed alternate path for unrelated occupants. The focused two-same-name-source regression passes; an existing-index-owner collision fixture should still be added during review. |
| AUD-003 | Fixed in source; concurrency regression still needed | Project Source filesystem existence checks, promotion, readback verification, and index upsert now execute inside one `persistIndexMutation` coordination boundary. A true concurrent-writer/interruption regression is still required. |
| AUD-008 | Fixed in source; browser/run-level regression still needed | The run AbortSignal now propagates through live-client retries, Current Thread preparation, progressive live acquisition, and the production Stop handler. Focused retry/cancellation tests pass. |
| AUD-005 | Still partial | Missing-index protection is in place, but filesystem-to-index rebuild snapshot collection and Recovery reconstruction remain open. |
| AUD-007 | Unresolved | Progressive production acquisition still needs a run-level deferred retry queue. |
| AUD-010 | Still partial | Archive verification has stronger byte/package/JSON/Project Source checks, but independent Markdown/DOCX fidelity verifier integration and corruption browser tests remain open. |

Validation for this slice: `59/59` focused unit tests passed across seven unit files; `npm run typecheck` passed.

## Implementation checkpoint — main-agent slice 7 and current validation

| Finding | Status | Evidence |
|---|---|---|
| TRACE-004 | Fixed with compatibility behavior | Pointer launcher clicks directly open/minimize the Manager; keyboard Enter retains the action-menu path for accessibility and existing menu affordances. The focused launcher browser test and all T046 viewport tests pass. |
| AUD-003 | Fixed in source; independent concurrency fixture still recommended | Project Source promotion/readback/index publication execute inside the archive mutation coordinator. |
| AUD-008 | Fixed in source; exact-build browser coverage passed | Run cancellation signal reaches the live client, retry waits, Current Thread, and progressive live-source preparation. Stop and Manual Resume browser tests pass. |

Current validation against the rebuilt artifact:

- Full unit/contract suite: **87 files / 665 tests passed**.
- System Chrome production/accessibility/SPA suite: **19/19 passed**.
- T050 visual/output suite: **9/9 passed**.
- `npm run typecheck`: passed.
- `npm run build`: passed.
- Artifact: `dist/chatgpt-backup-manager.user.js`
- Bytes: **9,588,297**
- SHA-256: **7F8495733B5A698715CAC62715DABBDECA54A82B6B1AAAB15DDA692A72199013**

The previous audit artifact hashes are superseded. Signed-in owner qualification and the full filesystem-to-index Recovery rebuild remain qualification/feature gaps rather than being inferred from synthetic tests.

## Implementation checkpoint — main-agent slice 8

| Finding | Status | Evidence |
|---|---|---|
| AUD-010 | Fixed in source; browser/owner qualification boundary remains separate | Verify Archive now independently reopens normalized conversation JSON and runs the T039 Markdown and T040 DOCX verifiers for both Standard and Full Fidelity outputs, in addition to byte/package/record/Project Source checks. Full unit suite and T050 output suite pass. |
| AUD-005 | Partial / unresolved feature gap | Non-empty missing-index roots fail closed with INDEX_MISSING; filesystem-first catalog reconstruction is still not implemented. |
| AUD-007 | Unresolved | Run-level deferred retry ordering is still not implemented. |

Latest rebuild artifact after the independent-verifier integration:

- Bytes: **9,590,127**
- SHA-256: **D28402682D693C59E181F3A3B928F76EA0CADBE5C0EB87A546DDB968F8FEE921**
- Full unit/contract: **87 files / 665 tests passed**
- T050 visual/output: **9/9 passed**

## Final validation checkpoint — current artifact

The final exact-artifact browser run completed with the system Chrome configuration. Its Playwright `.last-run.json` reports `status: "passed"` and `failedTests: []` for the 19-test production/accessibility/SPA batch. T050 separately passed 9/9.

Current artifact after the independent Verify Archive integration:

- Bytes: **9,590,127**
- SHA-256: **D28402682D693C59E181F3A3B928F76EA0CADBE5C0EB87A546DDB968F8FEE921**

The remaining substantive implementation gaps are:

- **AUD-005** — filesystem-first missing/corrupt-index Recovery reconstruction is not implemented; current code fails closed with `INDEX_MISSING`.
- **AUD-007** — run-level deferred retry ordering is not implemented.

Qualification-only gaps remain:

- **AUD-015** — first-open archive identity fork hypothesis not reproduced or disproven.
- **AUD-016** — signed-in owner qualification remains pending.
- **AUD-017** — the full canonical 197-requirement semantic reconciliation remains incomplete.

## Final validation checkpoint — post-review progress fix

Sol high’s targeted review of artifact `909BF246CA816856F33D73750CB36C4807B5DAF5E0657DBD8270E263FE587583` confirmed the retry scheduling fixes and found one additional AUD-007 integration defect: the production progress observer counted late settlements as new objects and retained superseded failures. The observer was corrected to maintain the latest execution by conversation and replace its contribution to progress counters.

Final status after that confirmed-only fix:

| Finding | Status | Evidence |
|---|---|---|
| AUD-007 | Fixed in the reviewed scope | Run-level late retry controller, zero-budget enforcement, retry eligibility propagation, round ordering/delay, abort-aware retry suppression, progressive completion recovery, and latest-execution progress accounting. Focused matrix and full suite pass; final browser Stop path passes. |
| AUD-005 | Still incomplete | Non-empty missing/corrupt-index roots fail closed, but no production filesystem collector constructs `ArchiveIndexRebuildSnapshot` and no Recovery-only attachment path invokes deterministic rebuild before runtime attach. |

Final evidence bound to the post-fix artifact:

- `npm run typecheck` — passed.
- `npm run build` — passed.
- Focused Sol-review matrix — **39/39 passed** across five files.
- Full unit/contract suite — **87 files / 669 tests passed**.
- System-Chrome production/accessibility/SPA suite — **19/19 passed**.
- T050 visual/output-fidelity suite — **9/9 passed**.
- Artifact: `dist/chatgpt-backup-manager.user.js`
- Bytes: **9,597,580**
- SHA-256: **834B4229DE13063ADDCE8F71204EF358C2C8A5B1DDCC1A446FDC147D0B4C49F0**

The durable binding record is `FINAL_ARTIFACT_BINDING_20261012.md`. Qualification-only gaps remain AUD-015, AUD-016, and AUD-017; they are not represented as source fixes.

## Final validation checkpoint — remaining-audit execution

The remaining implementation work was executed after the prior artifact checkpoint.

### AUD-005 — implemented in the local production path

- Added a filesystem-first collector in `src/application/production-index-recovery.ts`.
- The collector discovers canonical conversation roots, validates raw/normalized identity and declared hashes, reconstructs project/conversation/revision/output/ingest rows, and emits an `ArchiveIndexRebuildSnapshot`.
- Missing or invalid index Recovery preserves damaged index bytes under `Index/Recovery Evidence/`.
- Rebuild publication runs under the archive mutation coordinator and safe index replacement/readback.
- Ordinary attachment remains fail-closed by default. A missing/invalid index presents an explicit operator Recovery confirmation before the directory is selected again with filesystem recovery enabled.
- Recovery collector tests: **2/2 passed**.

### AUD-015 — confirmed and fixed in the local production path

The simultaneous first-open identity fork was reproduced by the independent Sol audit. The fix now serializes first-open initialization under the common lock `chatgpt-backup-manager:archive-initialization:v1`, rereads the index inside that lock, adopts a concurrently published archive UUID, and rejects canonical index UUID drift before ordinary mutation.

The existing runtime/source-invariant and Archive System validation tests pass after the fix. A real shared-filesystem race reproduction should still be retained as release evidence when the dedicated harness is available.

### AUD-017 — locally reconciled, but not fully release-closed

The local reconciliation report is `AUDIT_017_RECONCILIATION_20261012.md`:

- **197/197** requirement IDs have primary task ownership.
- **0** duplicate primary owners.
- **0** uncovered requirements in the snapshot.
- **57** tasks are represented; **56** prerequisite tasks are historically accepted.
- **T043/T044/T045** remain explicitly reopened for fresh production-entrypoint evidence.
- T054 support/release revalidation reports are fresh for the current fingerprint.
- T055 convergence cannot run until the T049 release/cross-reader evidence exists.

### Current qualification boundary — AUD-016 and external lanes

`qualification/owner-live-qualification.json` remains `PENDING_OWNER_QUALIFICATION`; no signed-in owner evidence was fabricated. T048 is blocked by pinned Violentmonkey asset extraction in the local script, and T049 is blocked because LibreOffice is not installed. These are environment/owner qualification blockers, not silently treated as source fixes.

The exact owner-run procedure and evidence contract are prepared in `AUDIT_016_OWNER_QUALIFICATION_RUNBOOK_20261012.md`.

### Final local validation for this checkpoint

- `npm run typecheck` — passed.
- `npm test` with `--testTimeout=30000` — **88 files / 673 tests passed**.
- Focused audit/runtime/recovery/qualification tests — **48/48 passed**.
- System-Chrome production/accessibility/SPA/output browser suite — **28/28 passed**.
- `npm run build` — passed.
- Artifact: `dist/chatgpt-backup-manager.user.js`
- Bytes: **9,617,302**
- SHA-256: **88AF8EDE37A2F44FAE72A0F355EAAE382A9DCD9252AE3748AC7E4662C7024DBE**
