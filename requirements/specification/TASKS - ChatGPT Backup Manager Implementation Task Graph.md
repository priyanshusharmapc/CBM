# TASKS - ChatGPT Backup Manager Implementation Task Graph

Source: https://docs.google.com/document/d/1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg
Drive ID: 1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.

TASKS - CHATGPT BACKUP MANAGER IMPLEMENTATION TASK GRAPH
Lifecycle input: Specify frozen at 197 accepted requirements; Clarify complete; Plan complete and independently audited; Checklist complete 40/40.
Canonical implementation repository: private GitHub priyanshusharmapc/ChatGPT-Backup-Manager-Script.
Authority: Google Drive owns product/lifecycle governance. GitHub owns implementation source/tests/build/releases.
Implementation gate: Analyze is COMPLETE / PASS. T001 execution is authorized in the canonical private GitHub repository.
Task count: 57. Stable requirement primary coverage: 197/197. Primary duplicate mappings: 0. Primary orphan requirements: 0.

1. TASK EXECUTION RULES
- Execute dependencies before dependent tasks unless an explicitly documented parallel-safe subset exists.
- Every task must preserve its listed REQ-* semantics and cannot redefine product behavior.
- If implementation exposes a product ambiguity/contradiction, reopen the owning Drive Specify/Clarify authority before continuing.
- Use one coherent GitHub branch/PR objective per bounded implementation slice and include affected REQ-* IDs, tests, risks, and rollback evidence.
- Production source may now begin because Analyze passed. Live automated/programmatic ChatGPT acquisition remains separately compliance-gated even after implementation begins.
- Completion means deliverable plus stated validation evidence, not code existence alone.

PHASE A - Repository and authority foundation
T001 - Initialize production source scaffold and locked build baseline
Dependencies: None. Analyze implementation authorization is satisfied.
Primary requirements: REQ-ARCH-001, REQ-ARCH-002, REQ-ARCH-003, REQ-SEC-004, REQ-INT-009, REQ-RSCH-004, REQ-RSCH-005
Deliverable: After Analyze authorizes implementation, initialize strict TypeScript/ES2022 source, package/lock files, deterministic esbuild userscript packaging, locally bundled archive-critical dependencies, and repository CI skeleton.
Validation: Fresh clone installs from lockfile, typecheck/build commands are deterministic, no legacy source is imported, and archive-critical runtime has no CDN dependency.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T002 - Materialize versioned self-describing Archive Contract
Dependencies: T001
Primary requirements: REQ-INT-001, REQ-INT-006, REQ-HAR-001, REQ-HAR-002, REQ-HAR-005, REQ-HAR-006
Deliverable: Create Archive System START HERE, machine-readable contract/schemas, semantic guide, source methodologies/register, recovery/collision guide, and version rules.
Validation: A fresh independent harness pointed only at archive root can discover purpose, authority, schemas, methods, and safe operating procedures.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T003 - Implement canonical identities and producer-neutral acceptance
Dependencies: T001, T002
Primary requirements: REQ-ARCH-004, REQ-ARCH-005, REQ-ARCH-006, REQ-INT-003, REQ-INT-004
Deliverable: Implement canonical Project/conversation/source identity types independent from paths and producer identity.
Validation: Same canonical object remains the same across path moves/producers; browser-local state loss does not alter archive authority.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE B - Archive filesystem, transactions, history, and assets
T004 - Implement archive layout and generalized path planner
Dependencies: T003
Primary requirements: REQ-ARCH-011, REQ-ARCH-012, REQ-ARCH-013, REQ-ARCH-014, REQ-INT-005
Deliverable: Implement General/Projects hierarchy, conversation-local Attachments/Revisions, Project Sources/Attachments, sanitization, prefixes, path budgets, and identity-aware descendant planning.
Validation: Golden path fixtures cover forbidden/reserved/empty names, nested descendants, exact original-title metadata, and stable identity-backed paths.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T005 - Implement true collision decision and Version N allocation
Dependencies: T004
Primary requirements: REQ-ARCH-015, REQ-UI-011
Deliverable: Distinguish same-identity updates from true collisions, expose ten-second decision, persist outcome, and allocate next safe non-overwriting Version N path.
Validation: Deterministic collision fixtures prove manual choice, timeout choice, no overwrite, persisted report, and path-budget safety.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T006 - Implement per-conversation transaction and promotion state machine
Dependencies: T003, T004, T056, T011
Primary requirements: REQ-ARCH-009, REQ-ARCH-017, REQ-COMP-007, REQ-INGEST-008, REQ-TEST-023
Deliverable: Implement staged candidate transaction states through independent per-conversation COMMITTED promotion with rollback/recovery residue handling.
Validation: Fault injection before every promotion boundary never half-accepts a revision; later object failure cannot invalidate earlier committed conversations.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T007 - Implement revision, increment, repair, and rejection ledgers
Dependencies: T006
Primary requirements: REQ-DATA-011, REQ-DATA-012
Deliverable: Persist previous/current hashes, structural counts, run identity, classification, reasons, and distinct sync/revision/increment/repair/rejection metrics.
Validation: Unchanged checks never increment accepted revision/increment counts and every changed/repair/rejected candidate has reconstructable ledger evidence.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T008 - Implement three-accepted-Raw retention and delayed pruning
Dependencies: T006, T007
Primary requirements: REQ-DATA-013, REQ-TEST-020
Deliverable: Keep current Raw at conversation root plus up to two prior accepted Raw snapshots under Revisions, with rejected candidates separate and pruning only after full commit closure.
Validation: Revision 4 and 5 scenarios prove delayed pruning, crash leaves extra history rather than too little, and aged-out history remains in the ledger.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T009 - Implement immutable attachment identity and physical byte store
Dependencies: T003, T004, T056, T011, T006
Primary requirements: REQ-DATA-014, REQ-INT-011, REQ-TEST-022
Deliverable: Store provider-ID-keyed logical attachments with provenance and optional SHA-256 physical deduplication; never create conversation-style attachment revisions.
Validation: Same-name/different-ID, same-ID reuse, missing later retrieval, and same-ID hash drift fixtures behave exactly per contract.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T010 - Implement optional bounded-memory packaging and split volumes
Dependencies: T004, T006, T056
Primary requirements: REQ-ARCH-016, REQ-INT-008, REQ-INT-012
Deliverable: Implement optional off-by-default streaming ZIP/Zip64 packaging with the Plan-selected @zip.js/zip.js path, including split-volume manifest/reassembly, without making packages canonical persistence.
Validation: Small and multi-volume packages verify order/hash/completeness; missing/conflicting parts fail visibly; interrupted packaging never affects canonical archive.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE C - SQLite index, semantics, and external harness
T011 - Implement canonical SQLite Archive Index and rebuild path
Dependencies: T002, T003, T004, T056
Primary requirements: REQ-IDX-001, REQ-IDX-002, REQ-IDX-003, REQ-IDX-004, REQ-IDX-005, REQ-IDX-006, REQ-IDX-007
Deliverable: Implement the Plan-selected official SQLite WASM engine in a dedicated worker, importing/exporting the canonical external Index/Archive Index.sqlite image; OPFS may be scratch/cache only. Implement schema for identities, paths, revisions, runs, verification, hierarchy, and semantic projections while substantive bytes remain external files.
Validation: Database can be rebuilt from accepted files/manifests, hierarchy queries mirror conceptual filesystem order, and no conversation content depends solely on SQLite blobs.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T012 - Implement revision-bound R0-R4 semantic work state
Dependencies: T011
Primary requirements: REQ-SEM-001, REQ-SEM-002, REQ-SEM-003, REQ-SEM-004, REQ-SEM-005, REQ-SEM-006, REQ-SEM-007
Deliverable: Implement missing/current/lagging/failed semantic slots, source-fingerprint binding, provenance, historical semantics, lag counters, and guarded semantic writes.
Validation: New accepted revision creates pending semantics; stale-fingerprint writes fail; deterministic fields cannot be changed by semantic producer; historical rows remain retrievable.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T013 - Implement external-harness read/write interoperability
Dependencies: T002, T011, T012
Primary requirements: REQ-INT-002, REQ-HAR-003, REQ-HAR-004, REQ-TEST-008
Deliverable: Provide producer-independent harness protocol for validate/render/path/collision/index/integrity/semantic operations with explicit ownership boundaries.
Validation: Independent test harness, not production writer code, performs contract-conforming round trip and Backup Manager later recognizes resulting accepted state normally.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE D - Ingestion, normalization, incremental safety, and recovery
T014 - Implement supported archive scope and inventory model
Dependencies: T003
Primary requirements: REQ-DATA-001, REQ-DATA-002, REQ-DATA-003, REQ-DATA-004, REQ-DATA-005, REQ-DATA-006
Deliverable: Represent General, Project, Project metadata, Sources, attachments, and active/starred/archived inventory while Library remains unsupported.
Validation: Synthetic inventory fixtures deduplicate by canonical identity across overlapping scopes and never ingest disabled Library scope.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T015 - Implement typed normalized rich-content model
Dependencies: T003, T014
Primary requirements: REQ-DATA-007, REQ-DATA-008, REQ-DATA-009, REQ-DATA-010, REQ-INGEST-005, REQ-INGEST-006
Deliverable: Normalize text, code, execution, assets, media, citations, searches, tools, artifacts, Deep Research, exposed reasoning summaries, and unknown/future blocks without guessing semantics.
Validation: Every supported type round-trips; unknown types remain explicit raw/unknown or fail conservatively; hidden/private chain-of-thought is never targeted.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T016 - Implement official OpenAI export ingestion
Dependencies: T014, T015
Primary requirements: REQ-INGEST-001, REQ-TEST-012
Deliverable: Parse user-supplied official export including conversations.json and route it through the same canonical archive engine and verifier.
Validation: Official export and equivalent manual/native fixtures converge to the same accepted archive contract, identities, outputs, index, and verifier semantics.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T017 - Implement source trust classification and manual/DOM recovery
Dependencies: T014, T015, T006
Primary requirements: REQ-INGEST-002, REQ-INGEST-003, REQ-REC-005
Deliverable: Classify sources as structured-complete/partial, DOM fallback, manual recovery, or unknown and accept manual recovery only through canonical validation.
Validation: Partial/DOM sources cannot claim clean verified-complete status; validated external recovery becomes ordinary accepted state with provenance.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T018 - Implement deterministic incremental comparison and anti-downgrade rules
Dependencies: T006, T007, T014, T015
Primary requirements: REQ-ARCH-007, REQ-ARCH-008, REQ-INGEST-004, REQ-INGEST-009, REQ-INGEST-010
Deliverable: Compare accepted vs candidate using canonical identity, metadata/fingerprints, class boundaries, completeness, structure, and deterministic evidence only.
Validation: Identical, strict continuation, safe enrichment, valid repair, stale/truncated, wrong identity, divergent, and uncertain fixtures classify deterministically; unsafe classes never replace accepted state.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T019 - Implement pagination progress and termination proofs
Dependencies: T014
Primary requirements: REQ-INGEST-007
Deliverable: Track cursors/pages/bytes/progress with repeated-cursor/non-progress/bound guards and explicit incomplete termination.
Validation: Normal termination passes; repeated/opaque cursor cycles, malformed pages, exhausted bounds, and non-progress produce INCOMPLETE rather than silent success.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T020 - Implement durable HTTP-500 and problem registry
Dependencies: T003, T011
Primary requirements: REQ-REC-001, REQ-REC-002, REQ-REC-003, REQ-REC-004
Deliverable: Persist problematic conversation identity/title/Project context, occurrence times, attempts/runs, state, archive path, recovery provenance, and immutable recovered history.
Validation: Problem survives reload and later recovery without erasing history; mobile recovery observation remains hypothesis only and never triggers protocol spoofing.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE E - Runtime workflows, scheduler, settings, logging, privacy, and completion
T021 - Implement Full Export, Incremental Sync, Current Thread, and Recovery orchestration
Dependencies: T006, T014, T018
Primary requirements: REQ-PROD-001, REQ-PROD-002, REQ-PROD-003, REQ-PROD-004
Deliverable: Implement four top-level workflows over one canonical archive engine with shared selection, transaction, output, index, verification, and reporting semantics.
Validation: End-to-end synthetic scenarios prove each mode produces the same contract-conforming object behavior and never forks archive authority.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T022 - Implement manual Resume and prohibit scheduled/automatic remote restart
Dependencies: T021, T057
Primary requirements: REQ-PROD-005, REQ-API-009, REQ-API-010
Deliverable: Detect resumable state but require explicit human command before network work; exclude scheduled automatic acquisition.
Validation: Reload/startup never causes remote request admission; manual Resume preserves run lineage and local-safe state.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T023 - Implement central request admission and conservative concurrency
Dependencies: T021, T057
Primary requirements: REQ-API-001, REQ-API-002
Deliverable: Route every permitted remote detail/file request through one scheduler and keep local processing lane separate from conservative acquisition.
Validation: Instrumentation proves no acquisition bypasses scheduler and local processing can continue while remote work waits.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T024 - Implement jitter and phase-aware timeout controls
Dependencies: T023, T027
Primary requirements: REQ-API-003, REQ-API-005
Deliverable: Implement bounded randomized spacing with injected deterministic RNG and configurable finite phase-aware timeout/cancellation policy.
Validation: Deterministic tests reproduce RNG schedule, enforce configured bounds, and prove every request has finite lifecycle/cancellation.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T025 - Implement Retry-After, cooldown, retry budgets, and deferred 5xx work
Dependencies: T023, T024, T020
Primary requirements: REQ-API-004, REQ-API-006, REQ-API-007
Deliverable: Honor Retry-After/global cooldown, bounded retry budgets, deferred/late retry queues, and unrelated-work continuation.
Validation: 429/5xx fault matrix proves cooldown timing, no infinite loop, persistent unresolved issue, and progress on unrelated eligible objects.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T026 - Enforce live-acquisition compliance and personal-account boundary
Dependencies: T023
Primary requirements: REQ-API-008, REQ-SEC-002, REQ-TEST-005
Deliverable: Keep live automated/programmatic provider acquisition disabled unless exact permitted basis is documented; block bypass mechanisms and personal-account qualification.
Validation: Build can run official-export/manual/synthetic paths without live extraction; enabling live adapter requires explicit capability flag plus recorded compliance basis.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T027 - Implement settings schema, persistence, migration, and runtime binding
Dependencies: T001
Primary requirements: REQ-SET-001, REQ-SET-002, REQ-TEST-007
Deliverable: Define every exposed setting with type/default/constraints/control/current value/persistence/reload/runtime consumer/migration/reset and remove dead contradictions.
Validation: UI change -> persistence -> reload -> restored UI -> actual runtime behavior passes for every setting.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T028 - Implement forensic logging core and logger health
Dependencies: T001, T011
Primary requirements: REQ-LOG-001, REQ-LOG-002, REQ-LOG-003, REQ-LOG-004, REQ-LOG-005, REQ-LOG-006, REQ-LOG-007
Deliverable: Implement human summary plus structured ordered event stream, occurrence/persistence times, loss accounting, immutable attempts, quiescent flush, reconciliation, and logger health.
Validation: Fault injection across pre-init, segment/index/flush failure proves explicit degradation, loss counts, durable sequence reconciliation, and final integrity continuity.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T029 - Implement privacy redaction and sanitized troubleshooting/share diagnostics
Dependencies: T028, T027
Primary requirements: REQ-LOG-008, REQ-SEC-001, REQ-SEC-003, REQ-SEC-005
Deliverable: Redact secrets/signed URLs, avoid body duplication, create content-free default troubleshooting bundle with pseudonymous correlation, and keep share-copy redaction derived/reviewable.
Validation: Secret-pattern fixtures and synthetic private content prove default bundle excludes bodies/titles/filenames/raw IDs/full paths/credentials and canonical artifacts remain unchanged.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T030 - Implement multi-axis completion evaluator and durable execution report
Dependencies: T006, T011, T019, T020, T028, T038
Primary requirements: REQ-COMP-001, REQ-COMP-002, REQ-COMP-003, REQ-COMP-004, REQ-COMP-005, REQ-COMP-006, REQ-COMP-008
Deliverable: Compute terminal partition and separate source/content, asset, output, verifier, logger, problem, transaction, and index states; persist run report.
Validation: Pending/retry/partial/missing-asset/logger-failed scenarios cannot become clean complete; persistent 500s and all selected objects reconcile.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE F - Canonical and derived output generation
T031 - Implement raw/normalized output baseline, branch preservation, and artifact hashes
Dependencies: T015, T006
Primary requirements: REQ-OUT-001, REQ-OUT-002, REQ-OUT-005, REQ-OUT-006, REQ-OUT-008
Deliverable: Write source-faithful Raw JSON, deterministic Normalized JSON, branch/tree evidence, SHA-256 metadata, and explicit no-HTML baseline.
Validation: Raw and normalized files reopen with stable hashes and complete tree evidence; no HTML artifact is emitted as required baseline.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T032 - Implement deterministic canonical Markdown renderer
Dependencies: T015, T031
Primary requirements: REQ-OUT-003, REQ-OUT-010, REQ-OUT-011, REQ-OUT-013
Deliverable: Implement project-owned deterministic CommonMark/GFM serializer with dynamic fences, tables, links/citations, math source, assets, artifacts, and optional presentation profiles.
Validation: Golden fixtures are byte-deterministic and code-fence/table/link/math edge cases preserve source semantics.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T033 - Implement direct structural DOCX renderer
Dependencies: T015, T031
Primary requirements: REQ-OUT-004, REQ-OUT-014, REQ-OUT-015
Deliverable: Generate direct OOXML/WordprocessingML DOCX using the Plan-selected docx (dolanmiu/docx) library with supported headings, paragraphs, lists, code, tables, citations, metadata, images/attachments, pagination structures, and visible fallbacks.
Validation: Package opens in target Word-compatible path and fixtures preserve every supported normalized block or visible limitation.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T034 - Implement shared human-readable active-path, numbering, Prompt Index, timestamps, and non-truncation semantics
Dependencies: T032, T033
Primary requirements: REQ-OUT-007, REQ-OUT-009, REQ-OUT-018, REQ-OUT-019, REQ-OUT-020, REQ-OUT-021, REQ-OUT-022, REQ-OUT-025
Deliverable: Render provider-designated active path from normalized model with deterministic Exchange/Message numbering, full verbatim Prompt Index, required standard/Full Fidelity variants, timestamps when present, and no accepted-text truncation.
Validation: Long/same-role/branch fixtures prove full Prompt Index, no synthetic blanks, correct active path, timestamps preserved/not fabricated, and full text survives.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T035 - Implement Deep Research and Full Fidelity event serialization
Dependencies: T034
Primary requirements: REQ-OUT-023, REQ-OUT-024
Deliverable: Serialize report/citations/sources/code/tables plus semantically meaningful tools, executions, searches, exposed reasoning summaries, artifacts, multimodal/system/source/unknown events in source order.
Validation: Deep Research and event-rich fixtures show required standard content plus Full Fidelity technical structures without raw-only noise.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T036 - Implement optional Redacted Share Copy and Offline Reader generation
Dependencies: T029, T034, T011
Primary requirements: REQ-OUT-016, REQ-OUT-017
Deliverable: Generate derived redacted share copy and disposable local reader/search/navigation view using local bundled assets, DOMPurify sanitization, and local KaTeX where needed, clearly separated from canonical authority.
Validation: Deleting reader cache never harms archive; redaction reports heuristic limits; reader performs no mutation/backup/cloud sync.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T037 - Implement full downstream regeneration after accepted Raw change
Dependencies: T031, T032, T033, T034, T035, T011, T006, T038, T039, T040
Primary requirements: REQ-OUT-026, REQ-TEST-021
Deliverable: Invalidate and regenerate Normalized, all Markdown/DOCX, hashes/manifests, verification records, and dependent current index fields from new accepted Raw, never patch current derivatives.
Validation: Accepted revision change leaves no current derivative bound to prior Raw; transaction keeps previous readable set authoritative until replacement verifies and closes.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE G - Independent verification
T038 - Implement independent core source/output verifier
Dependencies: T031, T034, T019
Primary requirements: REQ-ARCH-010, REQ-VERIFY-001, REQ-VERIFY-002, REQ-VERIFY-003, REQ-VERIFY-004, REQ-VERIFY-005, REQ-VERIFY-006, REQ-VERIFY-007, REQ-VERIFY-008, REQ-VERIFY-009
Deliverable: Verify manifest existence, counts, representative regions, source completeness, coverage loss, pass/warn/fail semantics, and clean-complete blocking independently from producer.
Validation: Beautiful truncation and syntactic renderer success cannot pass; long virtualized fixture proves full accepted conversation coverage.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T039 - Implement independent Markdown parser and fidelity verifier
Dependencies: T032, T038
Primary requirements: REQ-OUT-012, REQ-VERIFY-010
Deliverable: Parse canonical Markdown through the Plan-selected independent unified/remark-parse + remark-gfm path and verify fences, tables, links, citations, math, assets, artifacts, and auxiliary content.
Validation: Mutation/fence/table/link fixtures are detected by independent path and round-trip/source coverage checks.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T040 - Implement independent DOCX package, semantic, and reader verifier
Dependencies: T033, T038
Primary requirements: REQ-VERIFY-011, REQ-VERIFY-014
Deliverable: Verify OOXML package/relationships, semantic text/tables through a Mammoth-class independent parser, rendered output through a docx-preview-class path, and supported cross-reader compatibility.
Validation: Generator-only success is insufficient; corrupt package/relationship/text/table fixtures fail independent verification.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T041 - Verify unsupported normalized types and optional derived outputs
Dependencies: T036, T038
Primary requirements: REQ-VERIFY-012, REQ-VERIFY-013
Deliverable: Require explicit representation/declared limitation for unsupported types and verify reader/share-copy identity without treating them as evidence authority.
Validation: Unknown block disappearance fails; optional output identity mismatch fails; optional artifacts never upgrade canonical completeness.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE H - Operator UI and accessibility
T042 - Implement compact launcher and foreground operational manager
Dependencies: T021, T057, T027, T030
Primary requirements: REQ-UI-001, REQ-UI-002
Deliverable: Inject semantic/fallback sidebar launcher and large foreground control panel without obscuring core ChatGPT navigation.
Validation: Suite A DOM fixtures prove resilient anchoring and manager uses available viewport without clipped primary controls.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T043 - Implement live operational state and forensic-log projection
Dependencies: T028, T030, T042
Primary requirements: REQ-UI-003, REQ-UI-004, REQ-UI-012
Deliverable: Expose acquisition, processing, buffers, assets, Sources, problems, retry/cooldown, staging/comparison, rendering, verification, SQLite, collisions, semantics, completion, and live log.
Validation: Every displayed count/state reconciles to canonical runtime/log state and no generic unexplained working state is used.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T044 - Implement scope selection, import, and source-completeness diagnostics UI
Dependencies: T014, T016, T017, T042
Primary requirements: REQ-UI-005, REQ-UI-006, REQ-UI-007
Deliverable: Provide General/Project/status/date/search/group/Source/attachment selection plus official-export/manual import and visible source trust/completeness status.
Validation: Selection/search/import fixtures prove correct object identity and diagnostics remain visible wherever they affect acceptance.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T045 - Implement reader/share/index/semantic visibility surfaces
Dependencies: T011, T012, T036, T042
Primary requirements: REQ-UI-008, REQ-UI-009, REQ-UI-010, REQ-UI-013, REQ-INT-010, REQ-TEST-013
Deliverable: Expose local reader search/project grouping/outlines/attachments/branches, share-copy separation, output meaning, revision/index health, semantic lag/work counts, and durable run reports.
Validation: Reader is read-only, caches rebuild from canonical identities, share copy is visibly derived, and semantic/index status matches SQLite.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T046 - Qualify accessibility and responsive viewport behavior
Dependencies: T042, T043, T044, T045
Primary requirements: REQ-TEST-004
Deliverable: Implement and verify keyboard navigation, visible focus, semantic dialogs/menus, major-state screen-reader announcements, reduced motion, contrast/no color-only meaning, and required viewport matrix.
Validation: Rendered interaction evidence passes all six specified viewport sizes with no clipped actions and accessibility checks succeed.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE I - Qualification and release evidence
T047 - Build Suite A model/property/fuzz/mutation/crash regression harness
Dependencies: T006, T018, T019, T025, T038, T057
Primary requirements: REQ-TEST-001, REQ-TEST-003, REQ-TEST-006, REQ-TEST-010
Deliverable: Create Playwright-driven synthetic ChatGPT SPA/API/fault-injected filesystem with state-model/property/fuzz/mutation/crash/soak and permanent historical defect fixtures. Qualification escalates through 100, 1,000, 5,000, and 10,000 conversation tiers.
Validation: Deterministic seeds reproduce failures; virtualization/truncation and historical MASTER defect classes remain release regressions; supported-scale claims stop at the largest tier that passes correctness, memory, UI responsiveness, archive verification, and soak gates.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T048 - Build Suite B browser x userscript-manager qualification matrix
Dependencies: T001, T037, T041, T046, T047, T052, T054
Primary requirements: REQ-TEST-002, REQ-TEST-014, REQ-TEST-019
Deliverable: Run the actual packaged userscript through every claimed browser/manager pair using isolated persistent profiles and synthetic/local targets, with explicit pass/fail/not-supported evidence and real userscript-host/browser lifecycle semantics.
Validation: No combination is claimed without recorded qualification; unsupported/unavailable combinations are declared rather than implied.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T049 - Produce release evidence and cross-reader output qualification
Dependencies: T039, T040, T048, T050, T054
Primary requirements: REQ-TEST-009, REQ-TEST-011
Deliverable: Assemble hashes, contract/schema versions, qualification results, UI/logger/compliance status, known limitations, Markdown fidelity, and DOCX cross-reader evidence.
Validation: Release evidence is reproducible from exact commit/dependency lock and independently ties artifacts to qualification results.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T050 - Run recursive visual output QA with adversarial large fixtures
Dependencies: T034, T035, T039, T040, T047
Primary requirements: REQ-TEST-015, REQ-TEST-016, REQ-TEST-018
Deliverable: Render Markdown/DOCX locally, capture pages/screenshots, inspect and repair recursively using huge Prompt Index/long prompt/code/list/math/table/citation/Deep Research/assets/tool/timestamp/same-role fixtures.
Validation: Both semantic completeness and readability pass; complete-but-unreadable and beautiful-but-truncated outputs fail.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T051 - Create isolated representative corpus fixture intake
Dependencies: T047
Primary requirements: REQ-TEST-017
Deliverable: Copy approved representative conversations read-only from Navigator/LLM Conversations corpus into isolated local test fixtures without mutating source corpus.
Validation: Fixture provenance is recorded, source corpus remains unchanged, and copied fixtures are sanitized/controlled for test use.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

PHASE J - Concurrency, research governance, and dependency revalidation
T052 - Implement cross-tab/process lock, lease, and base-hash CAS
Dependencies: T006, T011
Primary requirements: REQ-INT-007
Secondary requirements: REQ-ARCH-009, REQ-COMP-007
Deliverable: Implement planned cross-tab/process mutation protection with archive-visible lease plus optimistic accepted-base-hash compare-and-swap semantics.
Validation: Concurrent writers and stale takeover tests prove only one compatible promotion wins and stale producers cannot clobber newer accepted state.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T053 - Operationalize governed research intake and provenance
Dependencies: T001
Primary requirements: REQ-RSCH-001, REQ-RSCH-002, REQ-RSCH-003
Deliverable: Persist just-in-time research records with source/version/commit/license/evidence/relevance/disposition/reason/spec impact; keep Navigator concepts and ecosystem code subordinate to explicit promotion.
Validation: Research cannot silently change stable requirements; GPL/AGPL concept evidence remains non-reused unless separately authorized.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T054 - Enforce dependency-change revalidation gate
Dependencies: T001, T047
Primary requirements: None; cross-cutting task uses secondary requirement traceability
Secondary requirements: REQ-INT-009, REQ-SEC-004, REQ-TEST-009
Deliverable: Automate Checklist CHK037 repair: any archive-critical dependency/build/runtime-asset version or integrity change marks affected qualification evidence stale until applicable gates rerun.
Validation: Synthetic dependency version/hash change invalidates affected release evidence and blocks renewed support/release claims until requalification passes.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T055 - Run implementation convergence and requirement-closure gate
Dependencies: T010, T013, T020, T030, T037, T041, T046, T048, T049, T050, T051, T052, T053, T054, T056, T057
Primary requirements: None; cross-cutting task uses secondary requirement traceability
Secondary requirements: REQ-ARCH-003, REQ-COMP-003, REQ-TEST-009
Deliverable: Run the final implementation fixpoint across the complete 197-requirement baseline, implemented task graph, archive/output/verifier/runtime/UI evidence, exact Git commit/dependency lock, support matrix, security/privacy results, compliance state, and known limitations before any release-ready claim.
Validation: Every stable requirement has implementation and evidence; every mandatory task is complete or explicitly blocked with lifecycle state; no open P0/P1 correctness defect remains; release evidence is bound to exact source/dependency state; unsupported capabilities are declared; live acquisition remains disabled unless its separate compliance gate passes.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T056 - Implement capability-gated local filesystem adapter and safe replace primitives
Dependencies: T001
Primary requirements: None; cross-cutting task uses secondary requirement traceability
Secondary requirements: REQ-ARCH-002, REQ-ARCH-009, REQ-COMP-007, REQ-INT-007
Deliverable: Implement the Plan filesystem module around a user-selected writable archive directory, using File System Access directory capability where available, with bounded streaming reads/writes, safe staging/replace/recovery primitives, capability detection, and handle caching only as convenience. Losing browser-private state must never lose archive truth.
Validation: Capability tests prove supported full-directory mode only where writable-directory semantics pass; interrupted replace preserves prior accepted files or deterministic recovery state; traversal/out-of-root writes are rejected; Firefox or other browsers are not advertised as full support unless the adapter qualifies.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

T057 - Implement bounded off-main-thread processing worker layer
Dependencies: T001, T015, T056
Primary requirements: None; cross-cutting task uses secondary requirement traceability
Secondary requirements: REQ-API-002, REQ-UI-002, REQ-TEST-004, REQ-RSCH-004
Deliverable: Implement the Plan workers module for bounded off-main-thread normalization, hashing, rendering, asset processing, and other local work that can safely run outside the UI thread, while SQLite keeps its dedicated worker and remote acquisition remains scheduler-controlled.
Validation: Worker concurrency is bounded/configurable, cancellation and failure propagate into canonical task state, large local processing does not freeze the foreground manager, and no worker bypasses transaction/index/verifier boundaries.
Done when: implementation, tests/evidence, affected documentation, and requirement traceability agree with live behavior.

2. PRIMARY REQUIREMENT TO TASK COVERAGE MATRIX
ARCH
REQ-ARCH-001 -> T001
REQ-ARCH-002 -> T001
REQ-ARCH-003 -> T001
REQ-ARCH-004 -> T003
REQ-ARCH-005 -> T003
REQ-ARCH-006 -> T003
REQ-ARCH-007 -> T018
REQ-ARCH-008 -> T018
REQ-ARCH-009 -> T006
REQ-ARCH-010 -> T038
REQ-ARCH-011 -> T004
REQ-ARCH-012 -> T004
REQ-ARCH-013 -> T004
REQ-ARCH-014 -> T004
REQ-ARCH-015 -> T005
REQ-ARCH-016 -> T010
REQ-ARCH-017 -> T006

PROD
REQ-PROD-001 -> T021
REQ-PROD-002 -> T021
REQ-PROD-003 -> T021
REQ-PROD-004 -> T021
REQ-PROD-005 -> T022

DATA
REQ-DATA-001 -> T014
REQ-DATA-002 -> T014
REQ-DATA-003 -> T014
REQ-DATA-004 -> T014
REQ-DATA-005 -> T014
REQ-DATA-006 -> T014
REQ-DATA-007 -> T015
REQ-DATA-008 -> T015
REQ-DATA-009 -> T015
REQ-DATA-010 -> T015
REQ-DATA-011 -> T007
REQ-DATA-012 -> T007
REQ-DATA-013 -> T008
REQ-DATA-014 -> T009

OUT
REQ-OUT-001 -> T031
REQ-OUT-002 -> T031
REQ-OUT-003 -> T032
REQ-OUT-004 -> T033
REQ-OUT-005 -> T031
REQ-OUT-006 -> T031
REQ-OUT-007 -> T034
REQ-OUT-008 -> T031
REQ-OUT-009 -> T034
REQ-OUT-010 -> T032
REQ-OUT-011 -> T032
REQ-OUT-012 -> T039
REQ-OUT-013 -> T032
REQ-OUT-014 -> T033
REQ-OUT-015 -> T033
REQ-OUT-016 -> T036
REQ-OUT-017 -> T036
REQ-OUT-018 -> T034
REQ-OUT-019 -> T034
REQ-OUT-020 -> T034
REQ-OUT-021 -> T034
REQ-OUT-022 -> T034
REQ-OUT-023 -> T035
REQ-OUT-024 -> T035
REQ-OUT-025 -> T034
REQ-OUT-026 -> T037

VERIFY
REQ-VERIFY-001 -> T038
REQ-VERIFY-002 -> T038
REQ-VERIFY-003 -> T038
REQ-VERIFY-004 -> T038
REQ-VERIFY-005 -> T038
REQ-VERIFY-006 -> T038
REQ-VERIFY-007 -> T038
REQ-VERIFY-008 -> T038
REQ-VERIFY-009 -> T038
REQ-VERIFY-010 -> T039
REQ-VERIFY-011 -> T040
REQ-VERIFY-012 -> T041
REQ-VERIFY-013 -> T041
REQ-VERIFY-014 -> T040

UI
REQ-UI-001 -> T042
REQ-UI-002 -> T042
REQ-UI-003 -> T043
REQ-UI-004 -> T043
REQ-UI-005 -> T044
REQ-UI-006 -> T044
REQ-UI-007 -> T044
REQ-UI-008 -> T045
REQ-UI-009 -> T045
REQ-UI-010 -> T045
REQ-UI-011 -> T005
REQ-UI-012 -> T043
REQ-UI-013 -> T045

SET
REQ-SET-001 -> T027
REQ-SET-002 -> T027

API
REQ-API-001 -> T023
REQ-API-002 -> T023
REQ-API-003 -> T024
REQ-API-004 -> T025
REQ-API-005 -> T024
REQ-API-006 -> T025
REQ-API-007 -> T025
REQ-API-008 -> T026
REQ-API-009 -> T022
REQ-API-010 -> T022

REC
REQ-REC-001 -> T020
REQ-REC-002 -> T020
REQ-REC-003 -> T020
REQ-REC-004 -> T020
REQ-REC-005 -> T017

LOG
REQ-LOG-001 -> T028
REQ-LOG-002 -> T028
REQ-LOG-003 -> T028
REQ-LOG-004 -> T028
REQ-LOG-005 -> T028
REQ-LOG-006 -> T028
REQ-LOG-007 -> T028
REQ-LOG-008 -> T029

SEC
REQ-SEC-001 -> T029
REQ-SEC-002 -> T026
REQ-SEC-003 -> T029
REQ-SEC-004 -> T001
REQ-SEC-005 -> T029

INT
REQ-INT-001 -> T002
REQ-INT-002 -> T013
REQ-INT-003 -> T003
REQ-INT-004 -> T003
REQ-INT-005 -> T004
REQ-INT-006 -> T002
REQ-INT-007 -> T052
REQ-INT-008 -> T010
REQ-INT-009 -> T001
REQ-INT-010 -> T045
REQ-INT-011 -> T009
REQ-INT-012 -> T010

COMP
REQ-COMP-001 -> T030
REQ-COMP-002 -> T030
REQ-COMP-003 -> T030
REQ-COMP-004 -> T030
REQ-COMP-005 -> T030
REQ-COMP-006 -> T030
REQ-COMP-007 -> T006
REQ-COMP-008 -> T030

TEST
REQ-TEST-001 -> T047
REQ-TEST-002 -> T048
REQ-TEST-003 -> T047
REQ-TEST-004 -> T046
REQ-TEST-005 -> T026
REQ-TEST-006 -> T047
REQ-TEST-007 -> T027
REQ-TEST-008 -> T013
REQ-TEST-009 -> T049
REQ-TEST-010 -> T047
REQ-TEST-011 -> T049
REQ-TEST-012 -> T016
REQ-TEST-013 -> T045
REQ-TEST-014 -> T048
REQ-TEST-015 -> T050
REQ-TEST-016 -> T050
REQ-TEST-017 -> T051
REQ-TEST-018 -> T050
REQ-TEST-019 -> T048
REQ-TEST-020 -> T008
REQ-TEST-021 -> T037
REQ-TEST-022 -> T009
REQ-TEST-023 -> T006

RSCH
REQ-RSCH-001 -> T053
REQ-RSCH-002 -> T053
REQ-RSCH-003 -> T053
REQ-RSCH-004 -> T001
REQ-RSCH-005 -> T001

INGEST
REQ-INGEST-001 -> T016
REQ-INGEST-002 -> T017
REQ-INGEST-003 -> T017
REQ-INGEST-004 -> T018
REQ-INGEST-005 -> T015
REQ-INGEST-006 -> T015
REQ-INGEST-007 -> T019
REQ-INGEST-008 -> T006
REQ-INGEST-009 -> T018
REQ-INGEST-010 -> T018

IDX
REQ-IDX-001 -> T011
REQ-IDX-002 -> T011
REQ-IDX-003 -> T011
REQ-IDX-004 -> T011
REQ-IDX-005 -> T011
REQ-IDX-006 -> T011
REQ-IDX-007 -> T011

SEM
REQ-SEM-001 -> T012
REQ-SEM-002 -> T012
REQ-SEM-003 -> T012
REQ-SEM-004 -> T012
REQ-SEM-005 -> T012
REQ-SEM-006 -> T012
REQ-SEM-007 -> T012

HAR
REQ-HAR-001 -> T002
REQ-HAR-002 -> T002
REQ-HAR-003 -> T013
REQ-HAR-004 -> T013
REQ-HAR-005 -> T002
REQ-HAR-006 -> T002

3. PRE-IMPLEMENTATION TASK GATE
Tasks generation result: COMPLETE.
Stable requirement definitions consumed: 197.
Stable requirements with one primary task: 197.
Stable requirements without a primary task: 0.
Stable requirements with duplicate primary tasks: 0.
Task dependency graph: 57 tasks, acyclic after Analyze dependency and Plan-component coverage repair.
Next lifecycle stage: IMPLEMENT, beginning with T001.
Analyze has passed. Production source is still uninitialized at this checkpoint and may now be initialized by T001 in GitHub.


