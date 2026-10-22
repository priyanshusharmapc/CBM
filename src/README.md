# Source Layout

Production source was initialized by T001. The current bootstrap now installs the production UI composition while live automated/programmatic acquisition remains explicitly blocked.

Implemented module slices:

- `bootstrap/`: userscript startup/build boundary plus the production composition that mounts the T042 manager, truthful T043 no-run state, T044 official/manual import assessment, and truthful T045 no-archive state
- `shared/`: cross-cutting constants
- `interop/archive-system/`: T002 self-describing Archive System contract generator plus T013 versioned external-harness machine protocol
- `domain/identity.ts`: T003 canonical Project/conversation/Project Source identity and producer-neutral identity semantics
- `domain/archive-inventory.ts`: T014 supported General/Projects/Starred/Archived inventory reconciliation, canonical-identity deduplication, Project metadata/Source representation, T009 attachment identity reuse, conflict preservation, and Library exclusion
- `domain/normalized-content.ts`: T015 typed rich-content and normalized conversation model, explicit non-message objects, citation diagnostics, raw unknown/future preservation, provider-exposed reasoning summaries, and conservative runtime/readback validation
- `ingest/canonical-candidate.ts`: T016 source-neutral canonical ingestion candidate, Raw/Normalized hash binding, producer provenance separation, readback verifier, and producer-convergence projection
- `ingest/official-export.ts`: T016 bounded no-network reader/parser for user-supplied official ZIP, extracted-folder, and direct conversation JSON sources with numbered-shard, mapping-graph, unknown-evidence, and lazy asset-catalog handling
- `ingest/source-trust.ts`: T017 structured/recovery/unknown trust and completeness classification, official-export completeness assessment, manual/DOM recovery admission, independent-verification gating, and `ingest_sources` persistence
- `ingest/candidate-comparison.ts`: T018 deterministic accepted-vs-candidate comparison, eight candidate classes, information-lower-bound/anti-downgrade rules, source-quality/discovery gates, ledger/transaction intent, and remote-disappearance preserve-local semantics
- `ingest/pagination-progress.ts`: T019 page/cursor/byte/new-item progress tracker with explicit terminal proof and fail-closed repeated-cursor, chain-mismatch, non-progress, malformed, bound-exhaustion, uncertain-end and abort states
- `index/problem-registry.ts`: T020 durable cross-run problem/HTTP-5xx registry over the existing SQLite `problems` table, with append-only occurrence/recovery history, source identity independent of optional foreign-key links, and hypothesis-only mobile recovery evidence
- `application/archive-workflows.ts`: T021 four-mode orchestration over one canonical object engine, deterministic selection normalization, fixed T014/T018/T006 pipeline ownership, committed-result closure checks, per-object isolation, and T030-deferred final completion
- `application/completion-evaluator.ts`: T030 multi-axis completion authority and durable execution report. It consumes T021 facts, T038 results, T020 problems, T028 logger health, T006 transaction state, and T011 index validation without letting any of them declare clean completion alone.
- `application/manual-resume.ts`: T022 read-only resumable-run projection and explicit foreground-user, run-bound Resume authorization with no automatic/scheduled startup remote admission
- `scheduler/request-scheduler.ts`: T023 single-slot central provider-read admission, branded execution context, cancellation-safe slot retention, T022 authorization validation, and queue/admission instrumentation
- `scheduler/request-timing.ts`: T024 scheduler-native minimum spacing, injected bounded jitter, adaptive slowdown, request-phase timeout mapping, and deterministic clock/RNG policy
- `settings/settings-schema.ts` + `settings/settings-store.ts` + `settings/settings-runtime.ts`: T027 single versioned settings authority, visible effective-control model, Web Storage persistence, v0->v1 migration, reset/recovery semantics, immutable safety controls, and typed runtime-consumer bindings
- `workers/local-processing-pool.ts`: T057 bounded off-main-thread local processing pool with Plan default 2/max 4 workers, cancellation/failure propagation, Worker replacement, transferable byte copies, and non-authoritative result return
- `workers/local-processing-session.ts`: T057 local SHA-256 and T015 normalization worker operations
- `workers/local-processing-worker-entry.ts`: separate browser Worker entry bundled as `dist/local-processing-worker.js`
- `shared/sha256.ts`: incremental browser-compatible SHA-256 used to fingerprint large supplied export Blobs without whole-file buffering
- `domain/attachment-identity.ts` + `archive/attachment-store.ts`: T009 immutable provider/fallback attachment identity, revision reuse, hash-drift protection, and optional SHA-256 physical byte deduplication
- `render/archive-packaging.ts` + `security/sha256.ts`: T010 optional streaming Zip64/split-volume package generation, manifest/hash evidence, and volume-set verification
- `render/human-readable-path.ts`: T034 shared active path, message/exchange numbers, Prompt Index entries, and timestamp projection
- `render/fidelity-events.ts`: T035 shared Deep Research report segments, activity regions, and standard versus full-fidelity block inclusion
- `render/redacted-share-copy.ts`: T036 derived redacted share copy of accepted Markdown through T029, with a heuristic-incomplete report
- `render/offline-reader.ts`: T036 read-only offline reader over accepted artifacts, local DOMPurify and KaTeX, and a disposable search cache
- `render/canonical-markdown.ts`: T032 project-owned deterministic CommonMark/GFM serializer for standard and full-fidelity Markdown
- `render/structural-docx.ts`: T033 direct structural OOXML renderer using dolanmiu/docx 9.8.1
- `verify/core-source-output-verifier.ts`: T038 independent core source/output verifier. Reopens bytes and hashes. Does not import producer renderers, remark, or DOCX package parsers.
- `verify/markdown-fidelity-verifier.ts`: T039 independent Markdown parser. Uses pinned unified, remark-parse, and remark-gfm. Does not import the Markdown producer.
- `verify/docx-package-verifier.ts`: T040 independent DOCX package, semantic, and reader verifier. Uses pinned zip.js, mammoth, and docx-preview. Does not import the DOCX producer.
- `render/raw-normalized-baseline.ts`: T031 raw/normalized baseline plus T032 Markdown and T033 DOCX slot replacement
- `archive/path-planner.ts`: T004 pure identity-aware archive hierarchy, sanitization, attachment naming, descendant-budget planning, and pending-collision detection
- `archive/collision-resolver.ts`: T005 pure true-collision classification, ten-second decision-window state, safe Version N allocation, and persistence-ready result summaries
- `archive/conversation-transaction.ts`: T006 durable per-conversation PREPARED -> COMMITTED promotion/recovery state machine
- `filesystem/`: T056 capability-gated File System Access adapter, archive-relative path guard, bounded local I/O, and safe stage/replace/recovery primitives
- `index/`: T011 canonical SQLite Archive Index plus T007 revision/increment/repair/rejection ledger accounting and T012 revision-bound semantic work state, deterministic rebuild/projections, external file staging, real WASM import/export, and dedicated-worker protocol
- `interop/external-harness.ts`: T013 archive-root bootstrap/version validation for producer-neutral external harnesses
- `logging/forensic-logger.ts`: T028 archive-visible ordered NDJSON event logging, summary/manifest projection, loss accounting, logger health, immutable attempt lineage, segment continuity and quiescent reconciliation
- `logging/run-log-index.ts`: T028 binding of canonical forensic summary/manifest paths onto the existing T011 run row
- `security/privacy-redaction.ts`: T029 mandatory forensic payload scrubbing, signed-URL/secret removal, body summarization, keyed pseudonymization and derived review-required share-copy redaction
- `logging/troubleshooting-bundle.ts`: T029 content-free Compatibility/Troubleshooting Bundle with coarse environment, sanitized endpoint shapes, safe metrics/counts, strict diagnostic payload sanitization and pseudonymous correlation

Planned module boundaries:

- `ui/`: launcher and foreground manager
- `application/`: workflow orchestration
- `scheduler/`: permitted request admission, pacing, retry and cooldown
- `ingest/`: source adapters and completeness
- `domain/`: remaining normalized models and deterministic comparisons
- `archive/`: transactions, paths and revisions
- `index/`: canonical SQLite index integration
- `render/`: Markdown, DOCX and optional derived views
- `verify/`: implementation-independent verification
- `logging/`: summary and forensic event system
- `security/`: sanitization, redaction and path protection
- `workers/`: bounded off-main-thread local processing

Empty planned modules are not populated ahead of their dependency-ordered tasks.

## T001-T005 pure-data safety boundary

The bootstrap, Archive System contract generator, and canonical identity domain layer remain free of provider acquisition, network requests, DOM mutation, filesystem mutation, SQLite mutation, and browser-state authority.

T004 allocates and budgets archive-relative paths as pure data. T005 resolves true collision decisions as pure data, including manual/timeout Version N outcomes and persistence-ready records, but still performs no filesystem, SQLite, log, DOM, transaction-promotion, or network mutation.

## T056 filesystem boundary

T056 is the first local filesystem mutation layer. It operates only under a user-selected directory handle, rejects traversal/out-of-root paths, bounds read/write chunks, treats handle caches as non-authoritative, qualifies full-directory support by actual write/read/delete semantics, and retains verified `.next`/`.prev` evidence around replacement. It does not perform provider acquisition, SQLite mutation, transaction commit decisions, logging, or cross-process locking. T006, T011, T028, and T052 own those later integration surfaces. Live automated/programmatic ChatGPT acquisition remains disabled until its separate compliance gate passes.


## T011 SQLite index boundary

T011 owns schema version 2, including the forward-only starred/archived/pinned state migration, real SQLite WASM import/export, hierarchy/read-only projections, deterministic rebuild mechanics, canonical external index-path staging, and the dedicated worker protocol. Substantive conversation/source bytes remain outside SQLite. T011 does not decide transaction COMMITTED state, cross-process locking, semantic derivation, or provider acquisition. T006, T052, and T012 own those later layers.

## T006 transaction boundary

T006 coordinates staged current artifacts, independent verification closure, staged SQLite state, guarded promotion, commit evidence, and deterministic crash recovery. Every conversation commits independently. A later object failure cannot roll back an earlier COMMITTED conversation.

T006 requires positive injected coordination/base guards at both preparation and promotion. The preparation guard prevents staging from starting on an uncoordinated or stale base; the promotion guard re-observes the accepted revision, Raw hash, and SQLite hash immediately before mutation. T052 supplies the final cross-tab/process lease implementation behind those interfaces.

T006 deliberately leaves accepted Raw history/pruning to T008 and semantic derivation to T012. Live automated/programmatic ChatGPT acquisition remains disabled.

## T007 ledger boundary

T007 adds deterministic SQLite accounting over the existing T011 schema. Qualifying checks advance `sync_check_count`; unchanged checks do not advance accepted revision or increment counters. Accepted changed revisions persist previous/current Raw hashes, structural counts, timestamps, run identity, classification/reason, completeness, metrics, a COMMITTED transaction row, and a `change_ledger` row. Accepted repairs also advance `repair_count`. Rejected candidates advance only check/rejection metrics and preserve reconstructable rejection details through the existing durable problem/run-item surfaces while accepted revision state remains unchanged.

T007 does not classify candidates, acquire provider data, prune accepted Raw history, or implement cross-process locking. T018 owns deterministic candidate comparison, T008 owns three-accepted-Raw retention/pruning, and T052 owns the final writer lease. Live automated/programmatic ChatGPT acquisition remains disabled.

## T008 retention boundary

T008 snapshots the prior accepted root `Raw Conversation.json` into `Revisions/Revision <NNNN>/` before destructive promotion, verifies byte equality, and keeps a revision manifest. After transaction COMMITTED it may clean obsolete `.prev` recovery evidence only when the retained prior Raw is present and verified. Pruning is separate and requires COMMITTED transaction state, closed deterministic/output/independent verification, durable commit evidence, and an explicit committed semantic-work cue. Only aged-out Raw bytes are deleted; revision manifests and the canonical SQLite revision ledger remain. Interrupted work prefers extra retained history over too little history, and `Revisions/Rejected Candidates/` is outside the accepted-revision window.

T008 does not classify candidates, regenerate derivatives, create semantic content, or enable provider acquisition. T012 owns semantic work state and T018 owns deterministic candidate comparison. Live automated/programmatic ChatGPT acquisition remains disabled.

## T009 attachment boundary

T009 treats attachments as immutable logical source objects rather than conversation-style revisions. Provider attachment/file ID is preferred; source-context-bound SHA-256 fallback identity is used only when provider identity is unavailable. Same-ID/same-hash references reuse one accepted logical object across revisions, including when later retrieval is absent. Same-ID hash drift marks the object anomalous and never overwrites accepted bytes or creates an ordinary attachment revision. Optional physical deduplication stores verified staged bytes under `Asset Store/SHA-256/<prefix>/<sha256>.blob`, allowing multiple logical objects to share one byte object while SQLite preserves provider/fallback identity, original name, media metadata, provenance, and revision relationships.

T009 does not acquire provider data, classify source completeness, resolve true path collisions, or implement the final problem registry/lock. Live automated/programmatic ChatGPT acquisition remains disabled.

## T010 packaging boundary

T010 is an explicitly opt-in derived-output workflow. It streams accepted archive files through pinned `@zip.js/zip.js` using `ZipWriter` plus `SplitDataWriter`, with a default 2 GiB maximum part size, Zip64 capability, and no whole-package buffering. Package parts live under `Packages/<package-id>/` and are described by a final `package-manifest.json` containing the archive generation, ordered volumes, byte sizes, streaming SHA-256 hashes, source/package entry mapping, and zip.js split-reader reassembly instructions. A single part is still represented by the same manifest protocol. Missing, reordered, duplicate, size-mismatched, or hash-mismatched parts fail verification visibly.

Packaging failure never changes canonical archive authority. Partial package bytes remain derived evidence and may be accompanied by `package-manifest.partial.json`; the canonical filesystem archive and SQLite state are untouched. T010 does not implement package UI, provider acquisition, or release qualification.

## T012 semantic work boundary

T012 uses the existing T011 `semantic_records`, `semantic_work_queue`, and `semantic_provenance` schema without introducing a second semantic authority. Deterministic rebuild exposes MISSING work slots, accepted changed revisions create PENDING work, and authorized exact-source writes may create revision-bound R0-R4 records only after schema, provenance, source-fingerprint and post-write readback validation. Historical accepted-revision semantics and earlier semantic revisions remain retrievable as STALE projections. LAGGING is a deterministic read projection from current accepted revision versus latest semantically derived accepted revision, while the stored queue states remain MISSING, PENDING, CLAIMED, CURRENT, STALE, FAILED, and BLOCKED.

T012 never invokes an LLM, invents R0-R4, mutates deterministic identity/path/hash/completeness/verification/run/transaction fields, or makes semantic failure invalidate accepted deterministic archive state. T013 owns external-harness interoperability, T045 owns operator visibility, and live automated/programmatic ChatGPT acquisition remains disabled.

## T013 external harness boundary

T013 publishes a versioned, language-neutral operation contract as `Archive System/external-harness-protocol.json` plus JSON Schema. It maps validate, render, path, collision, index, integrity, semantic, and verification operations to explicit read-only/deterministic/semantic ownership and writer/base-CAS rules. Unsupported versions refuse mutation. Harness-produced accepted state uses the ordinary filesystem hierarchy, SQLite schema, transaction/change/verification surfaces, and T012 semantic tables, with producer identity retained only as provenance.

The executable TypeScript bootstrap is a convenience validator, not a source of stronger authority. REQ-TEST-008 is qualified by a separately implemented test-only harness that interprets generated artifacts, independently plans paths/collisions, writes ordinary deterministic output/transaction/verification/semantic rows through raw SQLite, exports the portable database image, and never invokes production archive transaction/path/collision/ledger/semantic writer functions. Production readers then reload and recognize that state normally. T013 does not implement the later renderer/verifier, integrity logging, final writer lease, or provider acquisition tasks.

## T014 inventory boundary

T014 is a pure domain reconciliation layer over T003 canonical identities and T009 attachment logical identity. Supported conversation scan scopes are General, Projects, Starred, and Archived. The same canonical conversation may appear in several scopes and still produces one inventory record with all observed memberships. Active means observed through the General or Projects active listing during that inventory pass; Starred and Archived remain independent observed flags rather than mutually exclusive inferred state.

Project metadata is preserved as JSON-compatible source metadata, Project Sources deduplicate by canonical Source identity, and conversation attachments deduplicate by T009 logical `assetId`. Multiple observed Project relationships for one conversation or Project Source remain explicit conflicts instead of being silently guessed. Library is disabled: Library observations are excluded/reported and explicit Library scope selection fails closed. T014 performs no provider acquisition, network request, filesystem mutation, accepted-state promotion, or SQLite schema fork. T015 owns typed rich-content normalization.

## T015 normalized-content boundary

T015 defines the common normalized domain model consumed by later ingestion and rendering work. Message content is discriminated into text, code, execution output, file/image/audio/video references, citations, search/source groups, tool calls/results, artifacts, Deep Research, provider-exposed reasoning summaries, and explicit unknown blocks. Canvas/Text Docs/artifacts and other provider-exposed non-message objects remain conversation-level `nonMessageObjects` rather than being flattened into text or synthetic messages.

Unknown provider roles and asset categories preserve their exact source value while normalizing to `other`; unknown content preserves raw JSON with explicit diagnostics. Unresolved citations require a provider/source identity or diagnostic and never receive invented URLs. Serialization readback validates known block structure rather than trusting the discriminator alone. Cyclic/non-JSON evidence and undeclared runtime source block types fail conservatively. Hidden/private chain-of-thought is not an extraction or normalization target; only provider-exposed reasoning summaries/metadata may be preserved. T015 performs no provider acquisition, accepted-state promotion, Markdown/DOCX rendering, or hidden-reasoning extraction.

## T016 official-export ingestion boundary

T016 accepts only user-supplied official export material. ZIP input is read with pinned zip.js random-access entry reads, strict filename/ambiguity checks and per-entry CRC/overlap verification. Conversation JSON shards are processed one at a time under configured byte/count bounds, and large source ZIPs are SHA-256 fingerprinted incrementally from Blob slices rather than via whole-file `arrayBuffer()`.

Every export conversation must provide one agreeing source/canonical conversation ID. The mapping graph preserves all message-bearing branches, not just `current_node`; typed source content is delegated to T015 and unknown provider content remains raw/unknown. Related export entries form a lazy asset catalog. Missing or ambiguous asset references are diagnostics and never trigger a provider fetch.

All ingestion sources converge on `CanonicalIngestionCandidate`, which binds T003 identity, source-preserved Raw JSON/hash, T015 Normalized JSON/hash, producer provenance, asset relationships and diagnostics. Its verifier checks identity plus Raw/Normalized hashes and Normalized readback. Producer-specific Raw/provenance can differ while the source-neutral deterministic projection converges. T017 still owns formal source trust/completeness classes and manual/DOM recovery, while T018 owns acceptance and anti-downgrade decisions. T016 performs no live acquisition, renderer generation or accepted-state promotion.

## T017 source trust boundary

T017 separates source quality from accepted archive authority. Every source is classified as structured-complete, structured-partial, DOM-fallback, manual-recovery, or unknown with COMPLETE/PARTIAL/UNKNOWN completeness. Structured-complete requires proven parser termination, mapping closure, accounted required references, supported material and canonical T003/T015 candidate validation. Verified-complete additionally requires independent verification evidence, and render success can never upgrade PARTIAL/UNKNOWN acquisition.

DOM/manual recovery is recovery input, not accepted authority. It remains PARTIAL and may proceed only after canonical candidate validation plus independent verification evidence. Passing those checks only routes the candidate to T018 deterministic acceptance; T017 never writes accepted state or bypasses T006. Unknown sources are not acceptance-eligible. Trust/completeness and evidence persist in the existing `ingest_sources` table, while accepted revisions later retain their source class/completeness if T018/T006 accept them.

## T018 candidate-comparison boundary

T018 compares one canonically valid accepted candidate against one candidate using deterministic identity, Raw/Normalized hashes, source fingerprints, typed normalized message/block evidence, asset relationships, structural counts, T017 trust/completeness, and explicit discovery/termination evidence. The eight classes are identical, strict-continuation, safe-enrichment, valid-repair, stale-truncated, wrong-identity, divergent, and uncertain. Only strict-continuation/safe-enrichment/valid-repair may proceed toward replacement; identical is a no-revision skip and every unsafe/uncertain class preserves accepted state.

Timestamps and cursors are optimization hints only and are explicitly recorded as not being safety proof. Remote disappearance cannot delete accepted local data. The T018 result identifies increment versus repair versus skip/reject intent, but T006 remains transaction promotion authority and T007 remains ledger authority. No LLM semantic judgment is used or permitted.

## T019 pagination-proof boundary

T019 owns deterministic progress and termination evidence for paginated inventory/detail/source chains. Each page records page/byte/item/new-item counters plus request/next cursor presence. Runtime cursor tokens are treated as opaque and used only to prove chain continuity or detect cycles; persisted proof does not need raw cursor values.

COMPLETE requires a valid page with explicit terminal `nextCursor = null`. A changing opaque cursor is never progress proof by itself. A non-terminal page with zero newly discovered logical items is NON_PROGRESS. Repeated prior request cursors, request-chain mismatch, malformed fields, exhausted page/byte limits, uncertain upstream ending, and explicit aborts all terminate as INCOMPLETE. T017 may use `paginationTerminationProven()` as structured-source termination evidence, while T018 already prevents incomplete discovery from replacing accepted state. T019 performs no provider network acquisition or retry policy.

## T020 problem-registry boundary

T020 uses the existing T011 `problems` table rather than creating a second persistence authority. The row stores current severity/state, first/last failure occurrence, occurrence count, retry eligibility and optional canonical run/conversation links. Versioned `detail_json` preserves source conversation ID/title, General/Project context, Project identity/name, archive path, every occurrence with run/attempt/status/error/retry evidence, affected run IDs, recovery events, and empirical hypotheses.

Recovery appends provenance and moves current state to RECOVERED without rewriting prior failure history. A later 5xx reopens current state and retains every recovery event. Source run/conversation identity stays in detail even when optional foreign-key targets are absent or later removed. The official-mobile-app recovery observation is explicitly empirical-hypothesis-only: it cannot authorize mobile spoofing, private-protocol emulation, or source-completeness upgrades. T020 performs no provider request scheduling, network acquisition, candidate acceptance, or Problems UI rendering.

## T021 workflow-orchestration boundary

T021 exposes `runFullExport`, `runIncrementalSync`, `runCurrentThread`, and `runRecovery`, but they are only mode adapters. Every selected conversation is passed to one `CanonicalArchiveObjectEnginePort` with the same canonical archive authority, fixed pipeline, six required T006 artifact roles, independent verification requirement, T014 inventory identity, T018 comparison ownership, and T006 transaction ownership.

Full Export and Incremental Sync select from reconciled T014 inventory and deduplicate by canonical conversation identity. Current Thread selects one inventory conversation and cannot reduce required outputs or verification. Recovery may start from filesystem-first state with a safe archive-relative path, but it receives no special acceptance authority. Conflicting duplicate Recovery context fails closed. A COMMITTED result is accepted by orchestration only when identity and canonical authority match and transaction/output/index/verification closure is complete. Per-object engine failures are recorded while later independent objects continue. T021 only reports orchestration facts; T030 remains the final completion authority. No provider network acquisition is introduced.


## T030 completion-evaluator boundary

T030 is the only component that can issue the final completion headline. T021 continues to report `finalCompletionClassified = false`. The evaluator reads caller-supplied observations and the existing problem, logger, transaction, and index projections. It does not promote transactions, mutate the Archive Index schema, or re-run T038.

Source state and content state are both visible. Renderer success cannot upgrade a partial or unknown source. A passing T038 completeness flag cannot upgrade that source either. Asset state is separate, so content-complete plus a missing asset is not clean complete. Output presence is separate from fidelity. A supplied T039 result can be recorded as Markdown evidence. T030 does not parse Markdown. A supplied T040 result can be recorded as DOCX package evidence. T030 does not inspect DOCX packages. Missing T039 or T040 evidence does not claim that verifier's success.

Pending, acquiring, queued, processing, and retry-wait observations stay visible and map to a non-success terminal class. They cannot coexist with a clean-complete headline. Unresolved T020 problems, including persistent HTTP 500 records, remain in the report and block clean completion. Logger health `FAILED` blocks clean completion even when conversation outputs are present.

The durable execution report is `_logs/<run-id>/execution-report.json`. It includes run identity, mode, scope, accounting, collisions, axis state, HTTP 500 visibility, and the forensic-log locator. No provider network acquisition is introduced.

## T057 local-processing worker boundary

T057 adds a bounded deterministic local-processing lane that is intentionally separate from both the foreground userscript and T011's dedicated SQLite worker. The Plan default is 2 workers and the supported configurable range is exactly 1 through 4 until measured requalification authorizes more. The current concrete worker operations are SHA-256 and T015 conversation normalization; the protocol reserves rendering, asset-processing, and other safe local work classes for compatible later task-owned handlers.

Task state is QUEUED, RUNNING, SUCCEEDED, FAILED, or CANCELLED. Queued cancellation prevents dispatch. Running cancellation terminates the CPU Worker and replaces it, avoiding reliance on cooperative cancellation for non-yielding JavaScript. Worker runtime/message failure marks only the active task FAILED, replaces the Worker, and allows independent queued work to continue. Binary inputs are copied into transferable buffers so caller-owned bytes remain intact.

The local pool has no provider/network lane and no canonical mutation authority. It cannot commit T006, mutate T011, establish verifier authority, or establish accepted archive authority; results return to the ordinary canonical caller. `dist/local-processing-worker.js` is a separate deterministic build output and the scaffold gate rejects network primitives in it.

## T022 manual-Resume boundary

T022 reconstructs resumable T021 state from canonical SQLite rather than browser cache. Only open T021 workflow-mode runs with no `ended_at` are projected. The projection retains the prior run ID/mode/status, settings fingerprint, raw scope JSON, archive generations, local run-item attempts/errors/commit IDs, completed/failed/pending counts, a safe destination hint when recoverable, latest persisted run activity and current archive health. Detection is read-only and always reports remote admission as `BLOCKED_UNTIL_EXPLICIT_USER_ACTION`.

An explicit foreground-user Resume interaction for the same run can create an in-memory branded authorization that preserves run lineage/settings/scope/local-safe state and is explicitly `scheduled: false` and `automatic: false`. Startup, reload, automatic, scheduled and background origins cannot mint it. Invalid archive health, forged plain authorization objects, or run-ID mismatch fail closed. T023 remains the central remote Request Scheduler owner, so T022 performs no provider request and does not weaken the separate live-acquisition compliance gate.

## T023 central request-scheduler boundary

T023 owns central admission for every permitted provider-facing inventory/detail/page/attachment/Project Source/other read. Provider concurrency is fixed at exactly one active executor. A remote adapter must receive and validate the runtime-branded scheduler admission context before provider-facing execution; forged permission or admission objects fail closed. Ordered scheduler events expose queue depth, running count, admission IDs/sequences and terminal outcomes.

Running cancellation is conservative: the scheduler aborts the request signal but does not release the sole provider slot until the underlying executor settles, so an abort-ignoring adapter cannot overlap the next provider request. T057 local deterministic processing remains a separate lane and does not count against remote concurrency. T022 remains the manual user-intent authorization owner for resumed runs. T024 owns spacing/jitter/phase-aware timeout policy, T025 owns Retry-After/global cooldown/backoff and bounded retries, and T026 owns the separate live-acquisition compliance boundary. The current T023 permission path is synthetic-only for qualification; live automated/programmatic acquisition remains disabled.

## T027 settings-integrity boundary

T027 owns one settings schema/version/persistence model for every exposed operator setting. Each setting declares its group, label, visible control type, mutability, default, constraints, persistence/reload/reset semantics and one named runtime consumer. The persisted v1 envelope stores only non-default mutable overrides under `chatgpt-backup-manager.settings`; v0 flat values migrate forward and unknown/dead keys are removed. Corrupt, invalid or future persisted settings recover to effective defaults without silently rewriting the incompatible evidence.

Safety/output invariants that are not currently user-tunable remain visible read-only settings instead of dead or contradictory controls. T023 provider concurrency therefore stays exactly one; required Raw/Normalized/Markdown/DOCX outputs, SHA-256 integrity, forensic baseline, path-profile authority and rejected-candidate preservation cannot be disabled through T027. Mutable values compile into typed `RuntimeSettings`, including scan scopes, scheduler spacing/jitter/timeouts/retry budgets for later T024/T025 consumption, T057 Worker concurrency, selection policies, post-run verification, logging projection and UI preferences. T042 owns the rendered foreground Settings UI and consumes the same control descriptors; T027 does not introduce a competing UI layer.

## T024 request-timing boundary

T024 runs inside the T023 central scheduler. The first request is admitted immediately; every later provider start is measured start-to-start from the prior actual start and waits for T027 minimum spacing plus one deterministic-in-test jitter sample plus bounded adaptive slowdown. Plan defaults are 2000 ms spacing and uniform integer jitter 0..1000 ms.

Inventory/generic provider reads, conversation detail/page reads, and attachment/Project Source file reads map to inventory/conversation/file phases. T027 supplies the 90/180/300 second default timeout values. Timeout is terminal to the caller immediately and triggers AbortSignal, but T023 physical provider occupancy remains held until the underlying executor settles, so an abort-ignoring adapter cannot create hidden overlap. Failures/timeouts/near-timeout successes increase bounded adaptive slowdown; fast success decays it; manual cancellation does not increase it. T024 does not implement Retry-After, global cooldown, or retry budgets; T025 owns that completed policy. Live acquisition is implemented, but production provider reads remain governed by the separate T026 compliance boundary and require explicit foreground user Run or Resume intent. Default CI and unattended qualification remain fixture/mock based.

## T026 live-acquisition compliance boundary

T026 records the current release as `LIVE_BACKUP_RESTORATION_IN_PROGRESS`. The shipped code includes the signed-in ChatGPT live client and runtime-branded live-provider permission minting, but remote provider work is admitted only from explicit foreground user Run or Resume intent through the central scheduler.

Owner-authorized qualification against a personal signed-in ChatGPT session is allowed only when the owner explicitly authorizes that qualification. Default CI and unattended agent qualification remain synthetic/mock based. Authentication bypass, CAPTCHA bypass, rate-limit bypass, anti-abuse bypass, and protective-measure bypass remain forbidden. Official export, manual/recovery, synthetic, and local deterministic workflows remain valid fallback paths, but they do not substitute for final signed-in-path qualification.


## T028 forensic-logging boundary

T028 stores the detailed event stream as archive-visible NDJSON under `_logs/<run-id>/`, with `Run Summary.md` as the concise human-facing front and `run-manifest.json` as the ordered machine evidence/index. Every durable event retains run/attempt identity, immutable attempt number, capture sequence, lifecycle category, severity, source occurrence time, capture time, persistence time, message and JSON-compatible structured data.

Sequence is assigned before asynchronous persistence, so a lost event becomes an explicit gap rather than renumbered history. Loss counters distinguish pre-init, truncation, event persistence, manifest/index and final flush loss. Logger health is HEALTHY, DEGRADED or FAILED and cannot be hidden by a successful business run. Bounded event segments retain byte size, SHA-256, sequence range and chained continuity evidence.

Retry/resume appends attempt lineage and never rewrites earlier attempts. Restart/open reconciles durable segments against stale manifest/index evidence. Finalization stops new capture, waits for already-captured events, rescans segments, reconciles assigned sequence versus durable/indexed counts and explicit loss gaps, verifies integrity continuity, writes summary/manifest and independently verifies the complete log.

T028 uses the existing T011 run row only for canonical summary/manifest relative paths and does not create a second substantive SQLite event authority. T028 originally exposed a payload-transform hook without defining privacy policy; T029 now composes its mandatory privacy scrub as the final transform immediately before persistence, after any caller-supplied transform. T028/T029 perform no provider acquisition.

## T031 raw/normalized baseline boundary

T031 turns an accepted raw conversation object, or its original UTF-8 bytes, into Raw JSON, T015 Normalized JSON, branch/tree evidence, and SHA-256 record metadata. It does not acquire provider data or emit HTML. T032 fills the Markdown roles and T033 fills the DOCX roles at this same boundary. DOCX bytes are not produced from Markdown. T038 verifies those bytes independently and still does not implement T040.

## T032 canonical markdown boundary

T032 serializes the normalized model into `Conversation.md` and `Conversation - Full Fidelity.md`. The serializer is project-owned. It does not call remark/unified, does not emit HTML, and does not render DOCX. Standard output keeps conversational blocks and records when auxiliary blocks were preserved only in Full Fidelity. Full Fidelity adds tool/execution/reasoning/unknown blocks and non-message objects. Optional YAML frontmatter, TOC, and reference-citation presentations are not the archive files. T034 supplies the shared active path, numbering, Prompt Index, and timestamps. T035 supplies the shared Deep Research and full-fidelity event serialization used by both renderers.

## T033 structural DOCX boundary

T033 builds `Conversation.docx` and `Conversation - Full Fidelity.docx` from the normalized model with dolanmiu/docx 9.8.1 (MIT). It does not call the Markdown serializer, does not emit HTML, and does not convert HTML into OOXML. Standard output keeps conversational blocks and records when auxiliary blocks were preserved only in Full Fidelity. Full Fidelity adds tool/execution/reasoning/unknown blocks and non-message objects. Headings, lists, tables, code, citations, metadata, attachment references, page setup, and visible fallbacks are structural OOXML. Image bytes are not embedded because the normalized model has no image bytes. T034 supplies the same active path, numbering, Prompt Index, and timestamps used by Markdown. T035 supplies the same Deep Research and full-fidelity event serialization. Package inspection in tests is not the T040 verifier.


## T038 core source/output verifier

T038 reopens Raw JSON, Normalized JSON, both Markdown transcripts, both DOCX transcripts, and `_record.json`. It recomputes SHA-256, compares message and prompt counts, checks opening, middle, and trailing coverage, and blocks clean verified-complete when source completeness is partial, unknown, or pagination is not terminated. It does not call the Markdown or DOCX renderers. Remark and Mammoth stay unused. T039, T040, and T030 are not this module.

## T029 privacy-diagnostics boundary

T029 makes privacy scrubbing mandatory on the canonical forensic persistence path. Secret-shaped fields and signed URL credentials are redacted, while routine body fields become size/SHA-256 summaries rather than second copies of conversation/provider content. Any caller payload transform runs first, then T029 privacy runs last so custom instrumentation cannot bypass the scrub.

The default Compatibility/Troubleshooting Bundle is content-free: it exposes versions, contract/schema IDs, coarse browser/userscript-manager data, boolean capabilities, sanitized endpoint shapes, status/error/pagination/verification/logger metrics, safe aggregate counts and keyed pseudonyms. Raw identifiers, bodies, titles, filenames, profile email, credential values, raw private response bodies, full paths and full user-agent strings are not included. Arbitrary diagnostic payloads use the strict sanitizer before inclusion. Pseudonym keys stay local and are never serialized.

Share-copy redaction is derived and review-required. It returns source/derived hashes and redaction findings with automatic sharing and canonical mutation explicitly disabled. T029 never rewrites canonical Raw/Normalized/rendered/assets/revision/index state and does not authorize disclosure merely because redaction ran.

## T036 redacted share copy and offline reader

T036 generates two optional derived outputs. It does not add a dependency. DOMPurify 3.4.16 and KaTeX 0.19.0 were already selected by the Plan and pinned.

The share copy takes the accepted `Conversation.md` and `Conversation - Full Fidelity.md` strings. It does not render a second transcript from Raw JSON. T029 `createDerivedShareCopy` supplies credential and email redaction. The derived files add an explicit warning that redaction is heuristic and incomplete. The manifest records source and derived hashes, finding counts, review required, and the prohibitions on automatic sharing, canonical mutation, and completeness upgrades.

The offline reader is one archive-level static package under `Derived/Offline Reader`. It embeds the accepted Markdown, uses the T034 projection for prompt jumps and the active path, and groups conversations by T011 canonical project identity. General is the null project id. Display HTML is sanitized on the page with bundled DOMPurify before insertion. Math uses bundled KaTeX and local woff2 fonts. The page content security policy sets `connect-src 'none'`. The reader script does not call fetch, XMLHttpRequest, or WebSocket, and it cannot back up, sync, resolve collisions, or edit SQLite. The search cache file is rebuilt from reader data and can be deleted without removing canonical files or reader data. No PDF file is emitted. Print is the local print stylesheet. Output verification of these optional artifacts remains T041. The product UI remains T045.

