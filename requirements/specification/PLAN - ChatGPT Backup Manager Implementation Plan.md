# PLAN - ChatGPT Backup Manager Implementation Plan

Amended: 2026-11-28 (Output Set v2 - five outputs; spec 05 section 43 and registry section 22 are authoritative). Historical statements below about Full Fidelity DOCX and attachment_ prefixes are superseded.

Source: https://docs.google.com/document/d/1DcNkvWIEtp2ESbXm1A5kNkkHweoxmvHV3SD056Ge9GI
Drive ID: 1DcNkvWIEtp2ESbXm1A5kNkkHweoxmvHV3SD056Ge9GI
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.

CHATGPT BACKUP MANAGER - IMPLEMENTATION PLAN
Status: COMPLETE / PASS
Canonical implementation repository: private GitHub repository priyanshusharmapc/ChatGPT-Backup-Manager-Script. Checklist, Tasks, and Analyze are complete. Analyze is COMPLETE / PASS. Production implementation is authorized; first implementation task is T001. Drive 03 Source remains non-authoritative.
Input baseline: Specify frozen at 197 unique stable REQ-* definitions with 0 duplicates.
Clarify baseline: COMPLETE, 0 formal questions, 0 requirement changes.
Implementation authorization: YES. Analyze passed; T001 may begin in the private GitHub repository.
Next lifecycle stage: Implement, beginning with T001.

1. SUMMARY
This Plan translates the frozen ChatGPT Backup Manager specification into an implementation architecture without changing product intent. The system is a local-first TypeScript userscript plus deterministic archive engine. Accepted archive files and Index/Archive Index.sqlite remain durable authority. Browser-private storage is convenience only. The archive engine supports official OpenAI export ingestion, manual/external import, deterministic normalization, Standard and Full Fidelity Markdown/DOCX generation, independent verification, SQLite indexing, semantic work cues, recovery, and external-harness interoperability. Live automated/programmatic ChatGPT acquisition remains disabled until the exact service surface has a documented permitted basis.

The implementation is split into two planes:
A. Unblocked archive plane: local ingestion, archive/index transactions, renderers, verifier, UI, optional Offline Reader, packaging, test infrastructure, and external harness contract.
B. Compliance-gated acquisition plane: provider-facing live inventory/conversation acquisition. Interfaces may be designed and synthetically tested, but live service extraction is not enabled without the required permission basis.

2. TECHNICAL CONTEXT
Language/Version: TypeScript in strict mode, compiled to ES2022. Build and test tooling runs on the active Node.js LTS selected and lockfile-pinned when source initialization begins.
Project Type: Browser userscript application with dedicated workers, a local archive engine, an optional derived Offline Reader, and a language-neutral external-harness contract.
Target Platform: Desktop Chromium/Chrome and Edge for full writable-directory mode when File System Access capability is present. Firefox remains a Suite B qualification target, but full directory-mode support is claimed only if the writable-directory adapter passes on that browser. Greasemonkey is not a v1 claimed manager unless separately qualified.
Primary Build Tool: esbuild-based deterministic bundle pipeline producing one packaged .user.js candidate. Archive-critical runtime dependencies are vendored/pinned and must not rely on a live CDN.
Dependency revalidation rule: any archive-critical dependency version, integrity hash, build-tool version, renderer/verifier version, SQLite WASM version, sanitizer version, or bundled runtime-asset change invalidates the prior qualification evidence for every behavior that dependency can affect. Before release/support claims are renewed, rerun the applicable contract, conversion, security/privacy, offline, Suite A, Suite B, visual, and compatibility gates. A dependency update cannot silently change archive authority, output fidelity, supported capability claims, or verification semantics.
SQLite Engine: Official SQLite WASM in a dedicated worker. The browser uses an in-memory/worker database image imported from and exported to the canonical Index/Archive Index.sqlite file. OPFS may be used only as ephemeral working storage or cache and never as archive authority.
Filesystem: User-selected archive directory through a capability-gated filesystem adapter. File System Access directory handles may be cached for convenience, but losing browser state must never lose archive truth.
DOCX Generator: dolanmiu/docx. Canonical output is direct OOXML/WordprocessingML, not HTML altChunk.
DOCX Verification: independent layered verifier using raw OOXML package checks plus Mammoth-class semantic extraction and docx-preview-class rendered verification.
Markdown: deterministic project serializer; independent validation through unified/remark-parse + remark-gfm, with math syntax validation where applicable.
Packaging: @zip.js/zip.js for optional streaming Zip64 and split-volume packages. Packaging remains derived, optional, and off by default.
Offline Reader: generated static application using DOMPurify for sanitization, KaTeX for math display where needed, and local bundled assets only.
Testing: Vitest-style unit/integration tests, fast-check-style property/model tests, Playwright-driven Suite A and visual QA, plus real browser/userscript-manager Suite B adapters using persistent profiles and browser-appropriate automation.
Crypto: Web Crypto SHA-256 for browser-side hashing; native harness uses standard SHA-256 and must match byte-for-byte.
Storage authority: Raw source evidence + deterministic files + SQLite Archive Index in the selected archive root. IndexedDB/OPFS/localStorage are never accepted recovery authority.

3. INITIAL RUNTIME DEFAULTS
These are Plan defaults, not new product requirements. They are user-tunable only where the frozen Settings specification permits and may be adjusted by evidence without changing product semantics.
Provider request concurrency: 1 active provider-facing request at a time.
Minimum provider request start spacing: 2000 ms.
Jitter: uniformly add 0-1000 ms to ordinary provider request spacing.
429 handling: always honor Retry-After when present. Without Retry-After use 30 s, 60 s, 120 s, then capped exponential backoff up to 10 minutes with jitter.
Recoverable 5xx handling: two bounded immediate retries at approximately 10 s and 30 s, then defer the item so unrelated work continues; schedule a late-run retry round and persist unresolved identity after retry exhaustion.
Inventory/request timeout: 90 s.
Conversation payload timeout: 180 s.
Attachment/source-file timeout: 300 s.
Local deterministic processing workers: 2 by default, bounded to 4 until measurement proves a higher safe value.
SQLite/index writer concurrency: exactly 1 writer per archive.
Conversation commit granularity: independent per conversation.
Collision prompt: preserve the frozen 10-second decision flow.
Semantic harness work: never blocks deterministic accepted archive promotion; newly accepted revisions create semantic lag/work cues.

4. PERFORMANCE AND SCALE PLAN
No unsupported maximum is invented. Release qualification measures escalating corpora at 100, 1,000, 5,000, and 10,000 conversations, including giant conversations, large messages, many assets, and mixed Project/General content.
A public supported-scale claim may be made only up to the largest completed tier that passes correctness, memory, UI responsiveness, archive verification, and soak gates on the reference environment.
Target operational budgets for qualification:
UI interactions should remain responsive during background work, with long tasks off the main thread.
No single conversation or archive-wide stage may require loading the complete archive into memory.
Normal deterministic processing should keep peak working memory bounded by the active conversation, its local derivatives, bounded asset buffers, and the SQLite working image.
Any SQLite index size approaching the WASM serialization safety envelope triggers a measured redesign gate rather than silent failure.
Packaging must stream entries and may split output volumes rather than materialize the full package in RAM.

5. CONSTITUTION CHECK
Gate 1 - Greenfield rule: PASS. No legacy source is implementation authority or copy source.
Gate 2 - Specification authority: PASS. 197 stable requirements remain the durable product baseline.
Gate 3 - Archive safety: PASS. Accepted data is an information lower bound; candidates stage and verify before promotion.
Gate 4 - Local durability: PASS. Browser-private storage is non-authoritative.
Gate 5 - Deterministic replacement safety: PASS. No LLM participates in acceptance/replacement safety.
Gate 6 - Self-describing archive and external harness: PASS. Same contract and SQLite schema apply to browser and harness producers.
Gate 7 - Output fidelity: PASS. Raw, Normalized, Standard Markdown/DOCX and Full Fidelity Markdown/DOCX remain required current outputs.
Gate 8 - Verification independence: PASS. Markdown and DOCX have independent verification paths.
Gate 9 - Personal-account boundary: PASS. Ordinary development and destructive qualification do not use the user's personal ChatGPT account.
Gate 10 - Compliance: PASS WITH CAPABILITY GATE. Live automated/programmatic acquisition remains disabled until a permitted basis exists.
Gate 11 - Pre-implementation lifecycle: PASS. Source remains blocked until Checklist, Tasks and Analyze complete.
Post-design Constitution Check: PASS. No Phase 1 design decision requires a constitutional exception.

6. IMPLEMENTATION ARCHITECTURE
Core modules:
bootstrap/: userscript startup, capability detection, launcher injection, version/schema checks.
ui/: compact launcher, foreground manager, settings, selection, progress, problems, collision prompt, live log.
application/: Full Export, Incremental Sync, Current Thread, official export import, manual recovery orchestration.
scheduler/: central provider request scheduler, retry/backoff, cooldown, deferred queue.
ingest/: source adapters, completeness classification, pagination/cursor proof, official-export reader, manual/external import.
domain/: canonical IDs, normalized content blocks, branch model, attachment model, revision comparison classes.
archive/: path allocator, transaction coordinator, revision retention, rejected candidates, integrity manifests.
filesystem/: user-selected directory adapter, bounded streaming reads/writes, safe replace/recovery primitives.
index/: SQLite worker, schema migrations, deterministic tables, semantic work queue, import/export and integrity checks.
render/: deterministic Markdown, Standard DOCX, Full Fidelity DOCX, Offline Reader, optional share/package outputs.
verify/: Raw/Normalized checks, Markdown parser validation, DOCX package/semantic/render validation, archive/index reconciliation.
logging/: run summary, segmented NDJSON forensic events, redaction, correlation IDs.
security/: URL/token redaction, sanitization, secret handling, archive path validation.
interop/: self-describing Archive System artifacts and external-harness transaction contract.
workers/: SQLite, rendering/compression, hashing and bounded local processing workers.
tests/: Suite A, Suite B, contract, integration, property/model, mutation, crash/recovery, visual and historical regressions.

7. SOURCE STRUCTURE DECISION
When implementation is authorized, the canonical GitHub repository will initialize production source with this shape:
package.json
package-lock.json
tsconfig.json
esbuild.config.mjs
src/
  bootstrap/
  ui/
  application/
  scheduler/
  ingest/
  domain/
  archive/
  filesystem/
  index/
  render/
  verify/
  logging/
  security/
  interop/
  workers/
tests/
  unit/
  contract/
  integration/
  property/
  suite-a/
  suite-b/
  crash-recovery/
  conversion/
  visual/
  fixtures/
scripts/
vendor/
dist/

Production source initialization was not performed during Plan. Analyze has now passed, so production source may initialize in the canonical private GitHub repository. Google Drive 03 Source remains non-authoritative and may contain only source-control governance material such as repository identity, approved branch/commit/release pointers, a source-control manifest, and optional explicitly approved immutable snapshots.

8. FILESYSTEM AND ARCHIVE LAYOUT
Canonical top-level names remain:
General/
Projects/
Archive System/
Index/Archive Index.sqlite
_integrity/
_issues/
_logs/
_transactions/
BACKUP_COMPLETE.json

Conversation root required current files:
Raw Conversation.json
Normalized Conversation.json
Conversation.md
Conversation.docx
Conversation - Full Fidelity.md
Conversation - Full Fidelity.docx
Attachments/ when required
Revisions/Revision <NNNN>/ for prior accepted Raw snapshots
Revisions/Rejected Candidates/ for non-accepted suspicious candidates

Plan-level physical choices:
Archive System/archive-contract.json
Archive System/archive-schema.json
Archive System/source-lineage.json
Archive System/methodology/ for pinned methodology snapshots
Archive System/locks/archive-write.lock.json
_integrity/archive-manifest.json
_integrity/hash-ledger.ndjson
_issues/issues.ndjson
_logs/<run-id>/Run Summary.md
_logs/<run-id>/run-manifest.json
_logs/<run-id>/events-0001.ndjson, events-0002.ndjson, ...
_transactions/<commit-id>/transaction.json and staged files
Index/Archive Index.sqlite.prev retained as the immediately previous verified index image for crash recovery
Index/Archive Index.sqlite.next used only during an active browser index promotion and removed after verified closure

Forensic NDJSON segments rotate at 64 MiB. run-manifest.json records ordered segments, hashes and event ranges. Run Summary.md begins with the human-readable important points.

9. SQLITE BROWSER STRATEGY
The archive SQLite file must remain portable and externally openable. Browser OPFS is therefore not canonical.
Browser flow:
1. Acquire archive write coordination.
2. Read Index/Archive Index.sqlite and its SHA-256.
3. Import the verified bytes into the dedicated SQLite WASM worker.
4. Run schema migration if explicitly supported and contract-safe.
5. Apply the conversation transaction with foreign keys enabled.
6. Run quick_check/integrity checks plus deterministic query checks.
7. Serialize the database to bytes.
8. Write Index/Archive Index.sqlite.next.
9. Reopen/verify the staged database and compute SHA-256.
10. Preserve the prior verified canonical image as Index/Archive Index.sqlite.prev.
11. Re-check the base canonical hash before promotion. If it changed, abort and reload rather than overwrite a concurrent producer.
12. Promote the staged image to Index/Archive Index.sqlite, verify again, update transaction evidence, then remove .next after closure.
13. Keep .prev until a later verified index commit safely replaces it.

Native external harnesses open the canonical SQLite file directly but must obey the same archive lock, base-hash compare-and-swap, transaction, schema, verifier and recovery rules.
SQLite settings: foreign_keys=ON; journal_mode=DELETE for portable single-file authority; synchronous=FULL for native harness writes; WAL is not the canonical archive mode because browser import/export must not depend on sidecar state.

10. LOCKING AND CONCURRENCY
Same-origin browser coordination uses Web Locks with one archive-specific exclusive write lock.
Cross-producer coordination uses Archive System/locks/archive-write.lock.json with a random nonce, owner kind/id, run/commit id, acquired time, renewed time, expiry, and expected base index hash.
Lease duration: 120 seconds.
Renew interval while holding: 30 seconds.
A producer may consider a lease stale only after expiry and only after rereading it. Stale takeover is logged.
Because filesystem lock-file creation is not assumed to be perfectly atomic across all producers, every commit also uses optimistic concurrency: re-read the canonical index hash and relevant accepted Raw hash immediately before promotion. A mismatch aborts promotion and forces reconciliation.
Read-only consumers do not require the exclusive archive write lock.

11. TRANSACTION MODEL
Each conversation is an independent commit unit.
States: PREPARED -> STAGED -> VERIFIED -> INDEX_STAGED -> PROMOTING -> COMMITTED, with ABORTED and RECOVERY_REQUIRED terminal/recovery states where appropriate.
All candidate Raw, regenerated deterministic derivatives, index changes and verification evidence are prepared before accepted promotion.
Raw replacement is never trusted merely because a newer timestamp exists.
The transaction record captures base revision/hash, candidate revision/hash, comparison class, staged paths, verification results, base index hash, candidate index hash and recovery instructions.
A crash before COMMITTED cannot silently establish a new accepted revision. Recovery uses transaction.json, prior Raw history, Archive Index.sqlite.prev, staged .next bytes and hashes to either finish a provably complete promotion or restore/reconcile the previous accepted state.
Retention pruning runs only after COMMITTED and may leave extra historical Raw revisions after interruption, never fewer than the safe window.

12. ATTACHMENT IDENTITY FALLBACK
Provider attachment/file ID remains the preferred logical identity.
When provider identity is unavailable, derive a fallback logical ID as SHA-256 over a canonical tuple containing:
conversation_id;
stable source message/event identity when available, otherwise the normalized source tree path plus occurrence ordinal;
normalized original filename;
MIME type;
byte size;
content SHA-256.
The fallback identity distinguishes repeated same-byte occurrences in different source contexts. Physical byte deduplication may separately use content SHA-256. Signed/transient URLs and credentials are never included in the persisted identity tuple.
Same logical provider ID with changed bytes remains an integrity anomaly and cannot silently overwrite accepted bytes.

13. SEMANTIC WORK STATES
MISSING: accepted revision has no semantic projection.
PENDING: deterministic exporter queued semantic work.
CLAIMED: authorized harness holds an active semantic-work lease.
CURRENT: R0-R4 projection is source-bound to the exact accepted revision/hash and passes verification.
STALE: a semantic row remains historically valid but no longer represents the current accepted revision.
FAILED: an attempted derivation failed and evidence is retained.
BLOCKED: required source, methodology or authorization is unavailable.
Semantic failure never invalidates deterministic archive acceptance. Currentness is always source revision/hash-bound.

14. OFFICIAL EXPORT INGESTOR
Input is a user-selected official export ZIP, extracted folder, or directly supplied conversations.json plus related assets.
The adapter hashes the input, identifies conversations.json, preserves unknown top-level fields, converts known records into the common normalized model, and records source/trust classification.
A structured export is marked structured-complete only when parser termination, conversation mapping and required referenced assets can be accounted for. Missing/unsupported material becomes structured-partial or unknown with diagnostics.
The adapter performs no provider network requests.
ZIP reading uses random-access/streaming entry handling and bounded extraction rather than decompressing the full archive into memory.

15. OUTPUT POLICY
Mandatory current deterministic outputs per accepted conversation:
Raw Conversation.json
Normalized Conversation.json
Standard Markdown
Standard DOCX
Full Fidelity Markdown
Full Fidelity DOCX
required hashes/manifests/index/verification evidence
Optional derived outputs:
Offline Reader
Redacted Share Copy
ZIP/split-volume packages
Compatibility/Troubleshooting Bundle
Optional outputs cannot become archive authority and can always be regenerated from accepted source plus contract-governed deterministic state.

16. MARKDOWN AND DOCX VERIFICATION
Markdown: generate deterministically from Normalized JSON, parse independently with remark/CommonMark + GFM extensions and math support, compare structural expectations and required source anchors, and verify counts plus opening/middle/trailing representative evidence.
DOCX: generate via docx. Independently verify ZIP/OOXML package structure and relationships, extract semantic text/tables with a Mammoth-class parser, render with docx-preview-class tooling for visual QA, then compare structural counts and representative content against Normalized JSON.
Renderer success alone cannot produce verified-complete status.

17. PACKAGING
@zip.js/zip.js is selected because it supports incremental writing, streams, Zip64 and split ZIP output.
Normal archive operation writes the filesystem tree directly.
Packaging is opt-in.
Single-volume ZIP is used while within configured package size.
Split-volume packaging uses 2 GiB maximum volume size by default to stay comfortably below common filesystem/tool limits while preserving Zip64 for large archives.
Package manifest includes archive generation, constituent volumes, byte sizes and SHA-256 hashes.
Packaging failure cannot invalidate the canonical filesystem archive.

18. OFFLINE READER
Offline Reader v1 is a generated read-only static application.
Capabilities: project/conversation browse, local search, Prompt Index jumps, Standard/Full Fidelity toggle, rich code/tables/math/citations, asset links, source-file access, active-path view and basic alternate-branch inspection.
Branch view v1 shows a branch tree with the provider-designated active path highlighted. Richer branch timelines/annotations are deferred.
All source-derived HTML is escaped/sanitized with DOMPurify. Markdown rendering uses a fixed local renderer; math uses local KaTeX assets. No remote scripts/fonts/CDNs are required.
The reader cannot modify archive state, run backups, resolve collisions, edit SQLite, or become a second knowledge authority.

19. LIVE ACQUISITION COMPLIANCE GATE
No live automated/programmatic ChatGPT extraction is enabled by this Plan.
Provider-facing interfaces, synthetic fixtures and scheduler behavior may be implemented/tested against isolated local surfaces.
Before any live adapter is enabled or qualified against ChatGPT, the exact account agreement and exact service mechanism must document a permitted extraction basis. Rate-conscious pacing is reliability behavior, not permission.
If no permitted basis exists, release scope remains the unblocked local ingestion/archive capabilities and the product cannot claim live Full Export/Incremental/Current Thread extraction as completed.

20. SUITE A AND SUITE B PLAN
Suite A: synthetic local ChatGPT-compatible app/API, direct candidate injection, deterministic filesystem adapter, fault injection, huge conversations, branches, projects, assets, 429/5xx, cursor cycles, truncation, crashes, transaction recovery, output fidelity, UI and visual recursion.
Suite B: actual packaged .user.js through each claimed browser/userscript-manager pair using isolated profiles and local/synthetic targets. Initial qualification matrix:
Chromium/Chrome + Tampermonkey
Chromium/Chrome + Violentmonkey
Edge + Tampermonkey
Edge + Violentmonkey
Firefox + Violentmonkey as a qualification target
Firefox + Tampermonkey where actually available
Greasemonkey only if intentionally claimed later
A browser/manager pair becomes release-supported only after all required capability and archive tests pass. No personal ChatGPT account is part of ordinary Suite B.

21. REQUIREMENT TRACEABILITY
Frozen registry consumed by Plan:
ARCH 17
PROD 5
DATA 14
OUT 26
VERIFY 14
UI 13
SET 2
API 10
REC 5
LOG 8
SEC 5
INT 12
COMP 8
TEST 23
RSCH 5
INGEST 10
IDX 7
SEM 7
HAR 6
Total 197.
No Plan decision adds, removes or silently changes a stable requirement. Checklist and Tasks must reference the relevant REQ-* IDs rather than this document alone.

22. PHASE 0 RESEARCH OUTPUT
The companion RESEARCH artifact resolves every Plan-level dependency/mechanism choice and records rationale, alternatives and source lineage. No unresolved Plan clarification marker remains.

23. PHASE 1 DESIGN OUTPUTS
The companion DATA MODEL artifact defines SQLite entities, fields, relationships, indexes and semantic state transitions.
Contracts define archive producer/harness behavior, filesystem transaction/locking, ingestion completeness, and renderer/verifier obligations.
The QUICKSTART artifact defines runnable validation scenarios without implementation code.

24. COMPLEXITY TRACKING
No Constitution violation is accepted.
Complexity retained because requirements demand it:
SQLite plus filesystem tree is necessary for portable indexed archive authority.
Independent render verification is necessary because renderer success cannot prove fidelity.
Dual browser lock + archive compare-and-swap is necessary because browser tabs and an external harness may both be producers.
Separate deterministic and semantic planes are necessary because LLM semantics cannot participate in archive acceptance.
These are direct consequences of frozen requirements, not optional architectural embellishments.

25. PLAN COMPLETION VERDICT
PLAN: COMPLETE / PASS.
Technical Context: resolved.
Constitution Check before research: PASS.
Phase 0 research: complete.
Phase 1 data model/contracts/quickstart: complete.
Post-design Constitution Check: PASS.
Stable requirement changes during Plan: 0.
03 Source: must remain empty.
Next lifecycle stage: IMPLEMENT. Checklist, Tasks, and Analyze are complete.

26. PERSISTENT PLAN ARTIFACT INDEX
Plan workspace folder: Spec Kit Plan - Implementation Design, Drive ID 1oATdUvpavDu0dTwotItLtriwRUCKAPwH.
Implementation Plan: Drive ID 1DcNkvWIEtp2ESbXm1A5kNkkHweoxmvHV3SD056Ge9GI.
Phase 0 Research: Drive ID 1mKY3ErShQtPWnWFHMWtke1zxPsr3hT3FZ2IO07RH7GU.
Phase 1 Data Model: Drive ID 1EZpFSU-PvYiF4PwYYwO8D9aC6djHvAE_mPv2pr-q6kM.
Phase 1 Quickstart: Drive ID 1Uq-la-68rNNxEQU0ks-eCf_P9ADuPcYIWtqw3aLH490.
Contracts folder: Drive ID 1P_9tSFdUDexlmlUMEp2qb2rNM_mIqZq4.
Archive Producer and External Harness Contract: Drive ID 1ouizDwbdkri9DPF8hsnxaAVynrMBytwCGzUZZItdiQU.
Filesystem Transaction and Locking Protocol: Drive ID 1XtxWncjot4vvpT3f6qguJzdsncNIbjKAiLxPL4RiBtQ.
Ingestion Source and Completeness Contract: Drive ID 1CUubHYQiIbfq7i6A2xES4RXw889KP74Ame4-CIN4Y0o.
Renderer and Verification Contract: Drive ID 1YHboGDY20rEUSiBaQ59tNcn1dq65fkzZK2i65DjfjqI.
All Plan artifacts are persistent Google Drive objects under 02 Architecture and Decisions. No source file was created.


27. COMPATIBILITY AND TROUBLESHOOTING BUNDLE PLAN
The optional sanitized Compatibility/Troubleshooting Bundle is derived support evidence, never archive authority.
Default package layout:
compatibility-manifest.json
environment.json
settings-redacted.json
archive-health.json
verification-summary.json
file-inventory.json
Run Summary.md
problems-sanitized.ndjson
events-sanitized.ndjson
The default bundle excludes Raw Conversation.json, Normalized Conversation.json, Markdown/DOCX conversation outputs, attachments, Project Sources, cookies, authorization data, signed URL query strings, secrets and full local absolute paths.
Where correlation requires an object identity, stable archive/provider IDs are replaced by deterministic bundle-local pseudonyms generated from a fresh per-bundle random salt. The salt is not included unless explicit diagnostic reversibility is requested by the user.
URLs retain only the minimum non-secret origin/path shape needed to diagnose routing; sensitive query parameters/fragments are removed.
Local paths are reduced to archive-relative paths or coarse path classes. User-profile path components are removed.
Settings include only keys needed to reproduce behavior and redact filesystem destinations, account/workspace identifiers and secrets.
Forensic events are projected through the same redaction policy before packaging. Message/prompt/assistant body content is excluded by default. An explicitly user-authorized content-sample mode may include bounded user-selected excerpts, clearly marked in the manifest.
compatibility-manifest.json records product/build version, schema version, redaction policy version, included files, hashes, byte sizes, generation time and whether any content-bearing mode was explicitly enabled.
The bundle is independently scanned for secret/token/signed-URL patterns before it is marked safe-to-share.


28. UPSTREAM SPEC KIT PLAN COMPLETION MAPPING
The current upstream Spec Kit Plan workflow expects setup to resolve FEATURE_SPEC, IMPL_PLAN, FEATURE_DIR and BRANCH. The private GitHub repository is the canonical implementation repository. Checklist, Tasks, and Analyze are complete, so production source initialization is authorized. Persistent equivalents are:
FEATURE_SPEC: 07 Canonical Specification Set - Greenfield, Drive folder ID 1x_-u-XL5r1Z7pWHj83ldTzKmh4vzXeAY.
IMPL_PLAN: PLAN - ChatGPT Backup Manager Implementation Plan, Drive ID 1DcNkvWIEtp2ESbXm1A5kNkkHweoxmvHV3SD056Ge9GI.
FEATURE_DIR: Spec Kit Plan - Implementation Design, Drive folder ID 1oATdUvpavDu0dTwotItLtriwRUCKAPwH.
BRANCH: create a new production implementation branch from current main for T001. Canonical implementation repository: https://github.com/priyanshusharmapc/ChatGPT-Backup-Manager-Script.
The upstream setup-plan script is adapted at this pre-implementation stage by combining the persistent Drive specification/Plan identities with the live private GitHub repository identity. The repository may hold governance/documentation foundations, but production source and an implementation branch remain blocked until the lifecycle gates pass.

Extension-hook audit:
No .specify folder exists in the persistent project root.
No .specify/extensions.yml exists.
Therefore no before_plan or after_plan hooks are registered, and upstream hook handling is legitimately skipped.

Upstream Phase 0/1 mapping:
Technical Context: completed in this Plan.
Constitution Check before Phase 0: PASS.
Phase 0 research: RESEARCH - Plan Decisions and Dependency Selection.
Phase 1 data model: DATA MODEL - Archive Index and State Model.
Phase 1 contracts: four contracts in Contracts folder.
Phase 1 quickstart: QUICKSTART - Plan Validation Scenarios.
Post-design Constitution Check: PASS.
No unresolved Plan clarification marker remains.
Completion repository: priyanshusharmapc/ChatGPT-Backup-Manager-Script, default branch main. Production implementation branch remains N/A under the explicit lifecycle gate.
Completion Plan path: persistent Google Drive Plan object above.
Generated artifact paths: persistent Google Drive objects indexed in section 26.

This mapping satisfies the upstream Plan completion semantics and the project's stronger pre-implementation gate. Checklist, Tasks, and Analyze are complete. Production source and a production implementation branch may now initialize for T001 from the current documentation/governance main baseline.



