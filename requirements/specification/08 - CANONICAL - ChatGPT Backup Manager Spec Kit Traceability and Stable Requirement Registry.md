# 08 - CANONICAL - ChatGPT Backup Manager Spec Kit Traceability and Stable Requirement Registry

Source: https://docs.google.com/document/d/1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0
Drive ID: 1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.
Amended: 2026-11-28 (Output Set v2; see section 22 and spec 05 section 43).

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER SPEC KIT TRACEABILITY AND STABLE REQUIREMENT REGISTRY
PROJECT KNOWLEDGE SCOPE: Cross-layer authority and traceability map

STATUS
Canonical working baseline for the documentation phase.
Implementation status: NOT STARTED BY DESIGN.
Authority rule: Product intent lives in the canonical specification set. Code may satisfy requirements, but code does not silently redefine them.

R1 - COMPRESSED CANONICAL INDEX
Authority and method: named specification domains own product meaning; R0-R6 remains the canonical semantic-resolution ladder; Spec Kit governs delivery.
Traceability: stable REQ-* identifiers map accepted requirements to owning specifications, planned components, and qualification routes.
Research promotion: research has no product authority until explicitly promoted into the owning canonical specification and registry.
Archive/index additions: SQLite Archive Index, revision-bound R0-R4 semantic work, harness contract, monotonic incremental safety, dual output profiles, complete Prompt Indexes, and visual qualification are current accepted requirements.
Implementation gate: implementation begins only after documentation reconciliation, Specify re-freeze, Clarify, Plan, Checklist, Tasks, Analyze, and capability-specific compliance gates.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
This registry binds every accepted Backup Manager requirement to a stable identifier, semantic owner, delivery lifecycle, and verification route while preserving the Knowledge Base R0-R6 authoring philosophy as document resolution rather than project taxonomy.

R3 - CANONICAL PARAGRAPH
The registry is the cross-domain control surface for durable Backup Manager requirements: the Constitution, Product/UI, Architecture/Archive Contract, Runtime/Reliability, Output/Conversion, Qualification, and Research documents own meaning by subject, while this artifact assigns stable requirement identities and maps them into Spec Kit planning and verification. R0-R6 is used only as the canonical semantic-resolution ladder inside substantial documents. Research findings become binding only after explicit promotion, code cannot silently redefine requirements, and implementation artifacts remain subordinate to the accepted specification. The registry also tracks the now-finalized self-describing SQLite Archive Index, deterministic revision/increment safety, revision-bound R0-R4 semantic enrichment, external harness interoperability, complete human-readable outputs, and recursive visual qualification.

R4 - ONE-PAGE MENTAL MODEL
Durable product truth lives in the canonical specification set.
Stable REQ-* IDs provide cross-document identity for requirements.
Named specification domains answer who owns a requirement; R0-R6 answers how deeply a canonical document represents its semantic object.
Spec Kit consumes the canonical requirements through Specify, Clarify, Plan, Checklist, Tasks, Analyze, Implement, and Converge.
The archive itself follows the same separation of authority: raw files preserve evidence, SQLite indexes deterministic state and semantic projections, the exporter owns deterministic facts/work cues, and an external harness owns source-bound R0-R4 semantic derivation.
Every promoted requirement has an implementation destination and a qualification route.
Research remains evidence until promoted.
No implementation may treat code, UI state, a derived projection, or an LLM interpretation as a replacement for canonical source/requirement authority.

R5 - CANONICAL DEEP INDEX
1. Purpose and authority relationship.
2. Canonical specification domains and ownership.
3. Canonical read order.
4. Spec Kit lifecycle mapping.
5. Stable requirement registry and source/traceability rules.
6. Architecture and data requirements.
7. Product/UI and settings requirements.
8. Runtime, scheduler, recovery, logging, security and completion requirements.
9. Interoperability/external-harness requirements.
10. Qualification and regression requirements.
11. Research/deferred decisions.
12. Documentation-phase exit criteria.
13. Next Spec Kit action.
14-18. Ecosystem-survey promotions and second-pass deltas.
19. Finalized conversation presentation, archive-index, semantic, harness, incremental, UI and visual-QA requirements.

R6 - FULL CANONICAL ARTIFACT
1. PURPOSE

This document bridges the canonical specification-domain architecture and the current GitHub Spec Kit workflow while preserving the Knowledge Base's canonical R0-R6 semantic-resolution philosophy. It prevents two failure modes:
1) the R0-R6 semantic-resolution ladder being confused with project-domain ownership or with the Spec Kit delivery lifecycle.
2) Spec Kit implementation artifacts becoming a second requirements authority that silently diverges from the durable project specifications.

The named specification documents own durable product knowledge by subject. R0-R6 remains the semantic-resolution ladder used inside substantial canonical documents. Spec Kit governs the delivery lifecycle that consumes those canonical requirements.

2. CURRENT CANONICAL SPECIFICATION DOMAINS

Constitution / Project Authority
Owner: 01 - CANONICAL - ChatGPT Backup Manager Greenfield Project Constitution and Development Method
Defines mission, non-negotiable principles, greenfield rule, local-only boundary, human control, compliance, data preservation, observability, interoperability, qualification boundaries, and completion truth.

Product and UX Requirements
Owner: 02 - CANONICAL - ChatGPT Backup Manager Product Requirements and Detailed UI UX Specification
Defines personas/use cases, Full Export, Incremental Sync, Current Thread, Recovery, Manual Resume, selection, settings, launcher, foreground UI, live log, problem UX, outputs, and persistence expectations.

Archive Protocol and Data Contracts
Primary owners:
03 - CANONICAL - ChatGPT Backup Manager Technical Architecture and Self-Describing Archive Contract
05 - CANONICAL - ChatGPT Backup Manager Conversation Outputs Content Fidelity Integrity and Conversion Verification Specification
Defines canonical identities, archive structure, schemas, catalog, manifest, raw and normalized records, Markdown, DOCX, attachments, Project Sources, hashes, transactions, provenance, external-producer rules, path allocation, retention, migrations, and compatibility.

Runtime Architecture and Subsystems
Primary owners:
03 - CANONICAL - ChatGPT Backup Manager Technical Architecture and Self-Describing Archive Contract
04 - CANONICAL - ChatGPT Backup Manager Runtime Request Scheduling Recovery and Forensic Observability Specification
Defines runtime coordinator, scanner, API/acquisition boundary, request scheduler, acquisition lane, processing lane, queues, filesystem, path planner, renderer, logger, issue registry, sync, recovery, Current Thread, settings, state machine, verifier, and UI-state binding.

Reliability, Security, Logging, and Failure Model
Primary owner:
04 - CANONICAL - ChatGPT Backup Manager Runtime Request Scheduling Recovery and Forensic Observability Specification
Supporting owners:
01 constitution, 03 archive contract, 06 qualification specification
Defines retries, long-patience timeouts, HTTP 500 and 429 handling, network and filesystem errors, transactional crash safety, logging schema, sanitization, credential redaction, logger health, cancellation, recovery, and the problematic-conversation registry.

Testing, Verification, and Qualification
Primary owner:
06 - CANONICAL - ChatGPT Backup Manager Test Strategy Suite A and Suite B Qualification Specification
Supporting owner:
05 conversion-verification specification
Defines Suite A, Suite B, unit/component tests, model/property/fuzz/mutation tests, crash/recovery qualification, archive oracle, conversion verification, deterministic cycles, rendered browser UI tests, visual matrix, performance/soak, compliance gate, and release evidence.

Research, Evidence, Decisions, and Evolution
Primary owner:
07 - CANONICAL - ChatGPT Backup Manager Research Intake Userscript Comparative Review and Deferred Decisions
Supporting sources:
legacy baseline, Third MASTER defect ledger, Navigator/Indexing Project evidence, completed GreasyFork/ViolentMonkey ecosystem survey, current provider/browser research, current OpenAI policy/terms review, and future just-in-time research managed through the Research Intake specification.
Research does not alter canonical product behavior until explicitly promoted.

3. CANONICAL SPECIFICATION READ ORDER

For a fresh AI or engineer:
1) 00 - START HERE - CANONICAL - ChatGPT Backup Manager Master Navigation and Authority Index
2) Constitution owner: 01 Constitution
3) Product/UI owner: 02 Product and UI/UX
4) Archive/Data owners: 03 Architecture/Archive Contract, then 05 Outputs/Conversion
5) Runtime owner: 04 Runtime, using 03 as architectural context
6) Reliability/Security: 04 Runtime/Reliability, then relevant security and qualification sections in 01/03/06
7) Testing/Qualification: 06 Test Strategy, with 05 as the conversion-verification sub-specification
8) Research/Evidence: 07 Research Intake
9) This document for lifecycle mapping and requirement traceability
10) 00 Project Control/CURRENT STATE and NEXT ACTIONS for current execution status

4. SPEC KIT MAPPING

Official methodology basis checked on 2026-10-03:
- github/spec-kit
- https://github.github.com/spec-kit/
- https://github.github.com/spec-kit/quickstart.html
- https://github.github.com/spec-kit/reference/agentic-sdd.html

Current full production-quality path:
constitution
-> specify
-> clarify
-> plan
-> checklist
-> tasks
-> analyze
-> implement
-> converge

Project mapping:
Spec Kit constitution
-> canonical project constitution in document 01.

spec.md
-> feature- or release-scoped expression of accepted product, archive, runtime, reliability, security, output, and qualification requirements. It must cite stable requirement IDs from this registry and must not silently redefine them.

clarify
-> resolves ambiguity in the scoped Spec Kit feature. A clarification that changes durable product intent first updates the owning canonical specification document and decision log.

plan.md
-> implementation design derived from accepted architecture, runtime, reliability, security, interoperability, and output constraints. Plan-level choices such as exact timeout defaults, worker counts, renderer libraries, and locking mechanisms remain subordinate to canonical requirements.

checklists
-> requirement-quality and readiness gates, including completeness, compliance, archive safety, UI observability, and qualification readiness.

tasks.md
-> implementation work units. Every material task references requirement IDs and, where useful, architecture/test IDs.

analyze
-> verifies cross-artifact consistency among spec, plan, tasks, constitution, and canonical requirement owners before coding.

implement
-> intentionally out of scope for the current documentation phase.

converge
-> runs only after implementation. It checks the implementation against spec/plan/tasks and appends remaining work when gaps remain. Convergence never replaces durable project specifications.

5. REQUIREMENT STATUS VOCABULARY

ACCEPTED: binding current requirement.
PROPOSED: candidate requirement awaiting acceptance.
EXPERIMENTAL: controlled evaluation only.
DEFERRED: intentionally postponed.
REJECTED: considered and not adopted.
SUPERSEDED: replaced by a later explicit decision.
UNKNOWN_RESEARCH_REQUIRED: insufficient evidence for a decision.

6. STABLE REQUIREMENT REGISTRY

Project Constitution / Architecture:
REQ-ARCH-001 ACCEPTED Greenfield production implementation; legacy code is evidence only.
REQ-ARCH-002 ACCEPTED Local filesystem is the runtime correctness boundary; Drive/OAuth runtime architecture is excluded.
REQ-ARCH-003 ACCEPTED Durable specifications remain authoritative after implementation.
REQ-ARCH-004 ACCEPTED Canonical identity is independent from filesystem path.
REQ-ARCH-005 ACCEPTED Archive acceptance is producer-neutral after contract validation.
REQ-ARCH-006 ACCEPTED Browser-local state is convenience, not archive authority.
REQ-ARCH-007 ACCEPTED Remote disappearance does not automatically delete accepted local data.
REQ-ARCH-008 ACCEPTED Suspicious/poorer candidates cannot silently replace accepted objects.
REQ-ARCH-009 ACCEPTED Archive mutation is transactional and preserves the prior accepted state until commit.
REQ-ARCH-010 ACCEPTED An independent verifier, not the producer alone, determines verified completion.

Product and data scope:
REQ-PROD-001 ACCEPTED Full Export.
REQ-PROD-002 ACCEPTED Incremental Sync.
REQ-PROD-003 ACCEPTED Current Thread backup through the canonical archive engine.
REQ-PROD-004 ACCEPTED Recovery from filesystem-first state.
REQ-PROD-005 ACCEPTED Manual Resume only; no automatic network execution after reload/startup.
REQ-DATA-001 ACCEPTED General conversations.
REQ-DATA-002 ACCEPTED Project conversations and Project metadata.
REQ-DATA-003 ACCEPTED Project Sources.
REQ-DATA-004 ACCEPTED Conversation attachments.
REQ-DATA-005 ACCEPTED Active, starred, and archived conversation inventory.
REQ-DATA-006 ACCEPTED ChatGPT Library is disabled unless a future explicit requirements decision changes it.

Outputs and conversion:
REQ-OUT-001 ACCEPTED Native/raw conversation JSON is the highest stored conversation evidence.
REQ-OUT-002 ACCEPTED Deterministic normalized JSON.
REQ-OUT-003 ACCEPTED Deterministic Markdown transcript.
REQ-OUT-004 ACCEPTED Well-formatted DOCX transcript.
REQ-OUT-005 ACCEPTED HTML is removed/deferred.
REQ-OUT-006 ACCEPTED Raw JSON preserves branch/tree information; no separate branch annex is currently required.
REQ-OUT-007 ACCEPTED Derived outputs are generated from the normalized model rather than page HTML.
REQ-OUT-008 ACCEPTED SHA-256 integrity is required for accepted archival artifacts according to the archive contract.
REQ-VERIFY-001 ACCEPTED Conversion verification reopens source and generated output and independently checks fidelity.
REQ-VERIFY-002 ACCEPTED Verify required artifact existence against the manifest/record contract.
REQ-VERIFY-003 ACCEPTED Compare source/discovered versus rendered message/record counts.
REQ-VERIFY-004 ACCEPTED Check multiple representative source regions, including opening and trailing content, rather than only a leading prefix.
REQ-VERIFY-005 ACCEPTED Material evidence-coverage loss is a verification failure.
REQ-VERIFY-006 ACCEPTED Conversion results use explicit pass/warn/fail semantics.
REQ-VERIFY-007 ACCEPTED Mandatory conversion failure blocks clean verified-complete status.

UI and settings:
REQ-UI-001 ACCEPTED Tiny icon-only collapsed launcher near the bottom of the ChatGPT sidebar above workspace/profile controls, using semantic DOM anchoring with fallbacks.
REQ-UI-002 ACCEPTED Foreground manager uses most/all available content viewport and behaves as an operational control panel.
REQ-UI-003 ACCEPTED Live log is visible in the UI and is a projection of the forensic event system.
REQ-UI-004 ACCEPTED UI exposes overall, acquisition, processing, buffer, attachment, Source, problem, and verification state.
REQ-UI-005 ACCEPTED Selection supports General/Project scope, Projects, active/starred/archived, search, date filters, individual selection, groups, Sources, and attachment visibility.
REQ-SET-001 ACCEPTED Every exposed setting has schema/type/default/constraints, visible control/current value, persistence, reload restoration, runtime consumer/effect, migration, reset behavior, and deterministic test.
REQ-SET-002 ACCEPTED No dead, UI-only, or hidden contradictory settings.

Runtime and network:
REQ-API-001 ACCEPTED One central Request Scheduler owns permitted remote request admission/timing.
REQ-API-002 ACCEPTED Conservative acquisition concurrency; local processing is a separate lane.
REQ-API-003 ACCEPTED Bounded randomized jitter and adaptive slowdown; deterministic injected RNG for tests.
REQ-API-004 ACCEPTED Honor Retry-After and global cooldown where applicable.
REQ-API-005 ACCEPTED Generous configurable phase-aware request timeouts with finite overall lifetime and explicit cancellation.
REQ-API-006 ACCEPTED Bounded retry budgets; no infinite retry loop.
REQ-API-007 ACCEPTED Unrelated eligible work continues when one conversation has a retryable 5xx.
REQ-API-008 ACCEPTED Live automated/programmatic acquisition remains implementation-blocked unless the applicable OpenAI agreement and chosen service surface explicitly permit the mechanism.

HTTP 500/problem lifecycle:
REQ-REC-001 ACCEPTED Durable cross-run HTTP-500/problematic-conversation registry.
REQ-REC-002 ACCEPTED Registry preserves conversation ID/title, Project context, first/last occurrence, attempts, runs affected, current state, archive path, and recovery provenance.
REQ-REC-003 ACCEPTED 500 history persists after recovery.
REQ-REC-004 ACCEPTED Mobile-message recovery observation is recorded only as an empirical hypothesis; no mobile spoofing/private-protocol emulation.
REQ-REC-005 ACCEPTED Manual/external recovery can become ordinary accepted archive state after canonical validation and verification.

Logging/security:
REQ-LOG-001 ACCEPTED One forensic logging system with concise human-readable summary at its logical front.
REQ-LOG-002 ACCEPTED Detailed structured event stream covers run/UI/API/acquisition/processing/filesystem/catalog/verification/error lifecycles.
REQ-LOG-003 ACCEPTED Logs distinguish occurrence time from persistence time and preserve capture ordering.
REQ-LOG-004 ACCEPTED Logger health explicitly becomes degraded/failed after persistence/index/flush evidence loss.
REQ-LOG-005 ACCEPTED Final logger flush is quiescent and reconciles sequence, durable count, index count, and final integrity continuity.
REQ-LOG-006 ACCEPTED Truncation and pre-init event loss are explicitly counted and disclosed.
REQ-LOG-007 ACCEPTED Immutable run-attempt history is preserved across resume/retry.
REQ-SEC-001 ACCEPTED Logs redact/avoid authorization headers, tokens, cookies, JWT/session secrets, signed URL credentials, AWS X-Amz secret parameters, and equivalent credentials.
REQ-SEC-002 ACCEPTED No authentication, CAPTCHA, rate-limit, anti-abuse, or protective-measure bypass.
REQ-SEC-003 ACCEPTED Routine diagnostics do not duplicate whole conversation bodies when IDs, counts, sizes, hashes, and structural metadata suffice.

Archive protocol and external harness:
REQ-INT-001 ACCEPTED Archive embeds a producer-independent machine-readable contract.
REQ-INT-002 ACCEPTED External harness can validate, generate derived artifacts, allocate paths, resolve collisions, update catalog/integrity/provenance, and verify without the userscript running.
REQ-INT-003 ACCEPTED Provenance is preserved but does not create second-class authority after acceptance.
REQ-INT-004 ACCEPTED External compliant reorganization is identity-backed and cannot be mistaken for deletion.
REQ-INT-005 ACCEPTED Generalized identity-aware Archive Path Planner governs every descendant path and collision/history branch.
REQ-INT-006 ACCEPTED Conversation, Project, Source, attachment, catalog, manifest, integrity, transaction, and compatibility schemas/rules are versioned inside the archive contract.
REQ-INT-007 ACCEPTED Cross-process/tab mutation protection is required; exact locking mechanism remains DEFERRED to planning/research.

Completion truth:
REQ-COMP-001 ACCEPTED Every selected object belongs to exactly one recognized terminal class at finalization.
REQ-COMP-002 ACCEPTED No pending/acquiring/queued/processing/retry_wait object may coexist with a clean complete status.
REQ-COMP-003 ACCEPTED Whole-run truth includes conversations, attachments, Sources, required outputs, filesystem, transactions, catalog/manifest, issue registry, integrity, verifier, and logger health.
REQ-COMP-004 ACCEPTED Persistent 500 failures remain visible and force partial/error-bearing status according to final taxonomy.

Qualification:
REQ-TEST-001 ACCEPTED Suite A synthetic Chromium/SPA/API/fault-injected-filesystem qualification.
REQ-TEST-002 ACCEPTED Suite B executes the packaged candidate userscript through every claimed browser/userscript-manager combination against isolated synthetic/local ChatGPT-compatible test surfaces while exercising real browser and userscript-host lifecycle semantics.
REQ-TEST-003 ACCEPTED Model/state-machine, property, fuzz, mutation, crash/recovery, and soak tests.
REQ-TEST-004 ACCEPTED Rendered visual QA at 1920x1080, 1600x900, 1440x900, 1366x768, 1280x720, and 1024x768.
REQ-TEST-005 ACCEPTED Personal ChatGPT account is excluded from development qualification.
REQ-TEST-006 ACCEPTED Third MASTER defect classes remain permanent regressions even though legacy code is not reused.
REQ-TEST-007 ACCEPTED Settings test proves UI change -> persistence -> reload -> restored UI -> actual runtime behavior.
REQ-TEST-008 ACCEPTED External-harness interoperability is tested using an implementation independent from production archive-writer code.
REQ-TEST-009 ACCEPTED Release evidence includes source/package hashes, contract/schema versions, qualification results, UI evidence, logger self-test, compliance status, and known limitations.

Research/evolution:
REQ-RSCH-001 ACCEPTED GreasyFork/ViolentMonkey research remains governed Research Intake activity and does not block the canonical specification unless a specific unresolved research dependency is promoted as a gate.
REQ-RSCH-002 ACCEPTED Future research records source, version/commit, license, behavior/evidence, relevance, disposition, reason, and spec impact.
REQ-RSCH-003 ACCEPTED Navigator/Indexing Project contributes only transferable conversion-verification concepts unless another feature is separately researched and adopted.
REQ-RSCH-004 ACCEPTED Exact scheduler defaults, timeout defaults, processing workers, supported scale, DOCX library, archive schema filenames, attachment composite identity, and locking mechanism remain planning/research decisions rather than invented requirements.

7. REQUIREMENT-TO-OWNER TRACEABILITY

REQ-ARCH-* -> Constitution/Architecture owners 01 and 03 -> planned architecture components -> Suite A/B + archive verifier + crash tests.
REQ-PROD-* / REQ-DATA-* -> Product / UI UX owner 02 -> scanner/workflow/UI components -> workflow E2E tests.
REQ-OUT-* -> Output/Conversion owner 05 -> normalizer/renderers/integrity layer -> conversion and rendered DOCX tests.
REQ-VERIFY-* -> Output/Qualification owners 05/06 -> independent verifier -> conversion and archive-verifier evidence.
REQ-UI-* / REQ-SET-* -> Product / UI UX owner 02 -> UI/state/settings bindings -> rendered UI and setting-integrity tests.
REQ-API-* -> Runtime/Reliability owner 04 -> Request Scheduler/acquisition lane -> scheduler/fault tests and compliance gate.
REQ-REC-* -> Runtime/Reliability owner 04 -> issue registry/recovery/external import -> persistent-500 and recovery tests.
REQ-LOG-* / REQ-SEC-* -> Runtime/Reliability owner 04 -> forensic logger/redactor -> logging security and self-verification tests.
REQ-INT-* -> Architecture / Output and Conversion owners 03/05 -> archive contract/path planner/transaction manager -> external-harness and crash tests.
REQ-COMP-* -> Runtime/Architecture owners 04/03 -> RunOutcomeEvaluator/verifier -> terminal-truth regressions.
REQ-TEST-* -> Qualification owner 06 -> qualification harnesses -> stored validation evidence.
REQ-RSCH-* -> Research / Decisions owner 07 -> research records/decision log -> promotion review before canonical changes.

Implementation component names above are architectural targets, not code status.

8. THIRD MASTER PERMANENT REGRESSION LINKS

The following historical classes are required tests:
- false clean completion after failed selected work;
- processing counters treating failures as success;
- attachment and Project Source descendant path overflow;
- archive-wide filesystem permission/quota failure misclassification;
- collision suffix and rejected-history path overflow;
- arbitrary numeric text being parsed as HTTP status;
- Project Source failures omitted from whole-run truth;
- AWS-style signed URL credential leakage;
- non-quiescent logger flush;
- logger health remaining green after persistence failure;
- silent forensic truncation;
- silent pre-init event loss;
- occurrence-time/persistence-time ambiguity;
- browser-global error misattribution;
- run-attempt history overwrite.

Drive-only defects are retained as historical evidence only and are not active local-only runtime requirements.

9. TARGETED NAVIGATOR / INDEXING PROJECT CONVERSION-VERIFICATION FINDINGS

Inspected project:
Personal / Navigator / navigator version 1.0
Navigator describes itself as a forensic conversation and document vault and successor to the Indexing Project.

Transferable findings:
- Conversion verification reopens source files and generated outputs rather than trusting successful file creation.
- Expected artifacts are checked against manifest rows.
- Message/record counts are compared.
- Multiple representative source snippets are checked, including opening and trailing content rather than only a leading prefix.
- Material coverage loss is a hard failure.
- Readable output fidelity and raw round-trip verification are distinct checks.
- Verification is summarized with explicit pass/warn/fail counts.

Observed Navigator evidence at inspection time:
1,703 manifest outputs, 1,703 verified rows, 1,703 pass, 0 warn, 0 fail in the inspected conversion verification report.

Adopted here:
the verification mechanics above, adapted to raw JSON -> normalized JSON -> Markdown/DOCX.

Not adopted:
Navigator knowledge indexes, claim/graph systems, semantic sidecars, branch-annex architecture, ontology/retrieval layers, or broader provenance architecture.

10. COMPLIANCE STATUS

Current research finding as of 2026-10-03:
OpenAI's current consumer Terms of Use include a restriction against automatically or programmatically extracting data or Output.
OpenAI's current Services Agreement restricts extracting data from the Services other than as permitted through the Services.

Therefore:
- local archive protocol, official-export ingestion, external/manual import, renderers, verification, testing, and UI work can be specified independently;
- a live userscript acquisition mechanism is not authorized merely because it is slow or rate-limited;
- live automated/programmatic acquisition remains implementation-blocked until the applicable account agreement and exact chosen service mechanism provide a clear permitted basis or explicit authorization.

This is an implementation/release gate, not a reason to weaken the archive design.

11. DEFERRED DECISIONS

DEFERRED:
- exact request-spacing defaults;
- exact timeout defaults and configurable ranges;
- exact network concurrency;
- exact processing worker count;
- maximum qualified corpus envelope;
- exact DOCX browser library;
- exact physical archive-contract filenames where not already frozen;
- attachment composite identity fallback when provider identity is insufficient;
- cross-tab/external-harness locking mechanism;
- official-export ingestor details;
- exact alternative-branch visualization design inside the already accepted read-only Offline Reader;
- exact forensic-log segmentation/container format;
- live automated acquisition permission basis.

12. DOCUMENTATION-PHASE EXIT CRITERIA

Before implementation:
- 00 canonical index points to all canonical specification domains and this registry;
- substantial canonical documents use the current R0-R6 semantic-resolution ladder correctly and no document redefines R0-R6 as project domains;
- accepted requirements have stable IDs here;
- current Spec Kit methodology is recorded;
- Third MASTER defect classes are traceable to requirements/tests;
- Navigator conversion-verification findings are incorporated narrowly;
- broad GreasyFork/ViolentMonkey research has been executed and accepted findings are traceable to owner documents;
- CURRENT STATE, NEXT ACTIONS, and DECISION LOG match this phase;
- cross-document consistency review is clean or lists explicit open items.

13. CURRENT SPEC KIT ACTION - IMPLEMENTATION

Do not implement yet.

Specify is frozen, Clarify is complete, Plan has passed an independent upstream-compliance completion audit, and Checklist review is COMPLETE / PASS at 40/40 with zero stable-requirement changes. Checklist Drive ID: 11KRrhcYLTOcmOVHe4SMWttB0brbiBnBR5-GINbHIqLg. Continue with:
1) Tasks and Analyze are complete. Execute T001 from the persistent Tasks graph in the canonical private GitHub repository; every implementation change must preserve stable REQ-* traceability and concrete validation evidence;
2) preserve the Checklist and Analyze repairs during implementation, including deterministic candidate-class boundaries, dependency-change revalidation, explicit filesystem/worker architecture, final convergence, and corrected dependency direction;
3) implementation is authorized because Analyze passed. If code work exposes a genuine product ambiguity or contradiction, reopen the owning Specify/Clarify authority before continuing;
4) production source now initializes only in GitHub. Drive 03 Source remains non-authoritative and may hold only source-control manifest/pointer governance material;
5) begin implementation only after those artifacts agree with the canonical specification set and every capability-specific compliance gate is satisfied.

14. 2026-10-03 GREASYFORK / VIOLENTMONKEY SURVEY PROMOTIONS

Research owner:
07 - CANONICAL - ChatGPT Backup Manager Research Intake Userscript Comparative Review and Deferred Decisions, sections 30-49.

The following stable requirements are promoted from the completed ecosystem survey.

Ingestion and source classification:
REQ-INGEST-001 ACCEPTED The product supports user-supplied official OpenAI conversation export ingestion, including conversations.json, through the same canonical archive engine used by every other accepted producer.
REQ-INGEST-002 ACCEPTED Every ingestion source has an explicit completeness/trust classification such as structured-complete, structured-partial, DOM-fallback, manual-recovery, or unknown; a partial source cannot silently produce clean verified-complete status.
REQ-INGEST-003 ACCEPTED DOM/manual capture is a recovery/fallback input, never archival authority merely because rendering succeeded.
REQ-INGEST-004 ACCEPTED Incremental discovery may use timestamps/cursors for efficiency, but accepted equivalence/skip decisions require canonical identity plus deterministic metadata/hash/fingerprint evidence.
REQ-INGEST-005 ACCEPTED Provider-exposed rich content is normalized into typed content blocks before rendering.
REQ-INGEST-006 ACCEPTED Provider-exposed reasoning summaries/tool traces may be preserved when present in accepted source; hidden/private chain-of-thought is not an extraction target.

Rich normalized content model:
REQ-DATA-007 ACCEPTED Normalized content supports explicit typed blocks for text, code, execution output, file attachment, image, audio/transcription, video/realtime media reference, citation/reference, search/source group, tool call/result, Canvas/Text Doc/artifact, Deep Research content, and provider-exposed reasoning metadata when present in accepted source.
REQ-DATA-008 ACCEPTED Citations/references retain structured title/URL/source identity and unresolved-reference diagnostics rather than fabricated destinations.
REQ-DATA-009 ACCEPTED Canvas/Text Docs/artifacts and other provider-exposed non-message objects are represented explicitly instead of being silently flattened into text.

Renderer architecture and Markdown:
REQ-OUT-009 ACCEPTED Canonical Markdown and DOCX renderers consume the normalized canonical model, never the live ChatGPT DOM as source truth.
REQ-OUT-010 ACCEPTED Markdown serialization is deterministic, CommonMark/GFM-compatible where applicable, and has explicit rules for code fences, tables, links, citations, math source, attachments, artifacts, and provider-exposed auxiliary content.
REQ-OUT-011 ACCEPTED Markdown fence selection adapts to contained code without mutating code content.
REQ-OUT-012 ACCEPTED Generated Markdown is independently parsed/linted/round-trip checked by a path distinct from the primary serializer.
REQ-OUT-013 ACCEPTED Optional Markdown presentation profiles may add YAML frontmatter, TOC, or alternate citation presentation without changing canonical source content.
REQ-OUT-014 ACCEPTED Canonical DOCX uses direct structural OOXML/WordprocessingML-compatible generation rather than altChunk HTML embedding as the authoritative method.
REQ-OUT-015 ACCEPTED DOCX explicitly renders supported headings, paragraphs, lists, code, tables, links/citations, message roles, metadata, images/attachments where representable, and page structure; unsupported content is visibly represented rather than silently dropped.
REQ-OUT-016 ACCEPTED A derived Redacted Share Copy may be generated without modifying canonical archive artifacts and must report that redaction is heuristic/incomplete.
REQ-OUT-017 ACCEPTED (amended 2026-11-28, Output Set v2) An archive-level derived Offline Archive Reader provides local browsing/search/navigation/print over canonical data. It is generated by default after runs that change the archive (switchable off), opens from the local disk without a server, loads conversation content on demand, is reproducible/disposable and is never archive authority (spec 05 section 43.10).

Packaging and offline operation:
REQ-INT-008 ACCEPTED Optional ZIP/archive packaging is bounded-memory or streaming where practical and cannot make canonical persistence depend on constructing one giant in-memory Blob.
REQ-INT-009 ACCEPTED Archive-critical renderer/verifier/offline-reader dependencies are pinned and packaged locally; archive verification and offline reading do not require a runtime CDN.
REQ-INT-010 ACCEPTED Offline-reader indexes/caches are derived from canonical identities and can be deleted/rebuilt without deleting canonical archive content.

UI / derived reader:
REQ-UI-006 ACCEPTED Product UI includes an official-export/manual-import workflow that feeds the canonical ingestion pipeline and exposes source/completeness status.
REQ-UI-007 ACCEPTED Source diagnostics and completeness state are visible wherever they affect acceptance or verification.
REQ-UI-008 ACCEPTED If Offline Reader generation is enabled, the reader supports local full-text search, project grouping, long-conversation outline/jump navigation, and attachment/content-type indicators without becoming an authority surface.
REQ-UI-009 ACCEPTED Optional Redacted Share Copy is visibly separated from canonical archive outputs.

Verification additions:
REQ-VERIFY-008 ACCEPTED Verification checks acquisition/source completeness classification independently of renderer success.
REQ-VERIFY-009 ACCEPTED Long virtualized conversation fixtures prove that generated outputs contain the full accepted conversation rather than only currently rendered/recent DOM turns.
REQ-VERIFY-010 ACCEPTED Markdown verification covers code-fence collision, tables, links, citations, math source, attachments, artifacts, and supported auxiliary content.
REQ-VERIFY-011 ACCEPTED DOCX verification includes structural integrity plus compatibility/readability checks in the supported Microsoft Word-compatible path and, where feasible, LibreOffice and Google Docs import/view paths.
REQ-VERIFY-012 ACCEPTED Unsupported normalized content types cannot disappear silently; the verifier requires explicit representation or a declared conversion limitation.
REQ-VERIFY-013 ACCEPTED Optional derived reader/share-copy outputs are verified against canonical source identity but never counted as evidence authority.

Runtime/human-control decisions:
REQ-API-009 ACCEPTED Scheduled automatic remote acquisition is outside the baseline product.
REQ-API-010 ACCEPTED Automatic remote resume after browser/process restart remains prohibited; interruption recovery requires explicit user action.
REQ-COMP-005 ACCEPTED Renderer completion cannot upgrade a PARTIAL/UNKNOWN acquisition source into verified-complete.

Security/licensing:
REQ-SEC-004 ACCEPTED Archive-critical runtime does not require third-party CDN execution.
REQ-SEC-005 ACCEPTED Share-copy redaction never substitutes for user review and never changes canonical artifacts.
REQ-RSCH-005 ACCEPTED GPL/AGPL ecosystem projects are concept evidence unless an explicit later licensing decision authorizes code reuse under their license terms.

Qualification:
REQ-TEST-010 ACCEPTED Permanent regression coverage includes DOM virtualization/truncated long-chat capture.
REQ-TEST-011 ACCEPTED Output qualification includes Markdown fidelity edge cases and DOCX cross-reader compatibility.
REQ-TEST-012 ACCEPTED Official-export ingestion and manual-recovery ingestion must converge into the same archive contract and verifier as native producers.
REQ-TEST-013 ACCEPTED Offline-reader tests, when that optional feature is built, prove local-only dependency resolution, sanitization, identity links, search/index rebuildability, and non-authoritative cache semantics.

15. SURVEY-DERIVED TECHNICAL CANDIDATES

These are planning candidates, not frozen implementation dependencies.

DOCX:
Preferred class: direct OOXML/WordprocessingML generator.
Leading researched candidate: dolanmiu/docx, MIT, browser and Node capable.
Rejected canonical method: evidenceprime/html-docx-js altChunk because its own documentation notes incompatibility with LibreOffice and Google Docs.

Markdown:
Primary renderer remains deterministic project-owned serialization from normalized content.
Strong validation/AST candidate: remark/unified, MIT.
Recovery/DOM-import candidate: Turndown, MIT.
Turndown is not source authority.

Packaging:
Planning candidates for bounded-memory packaging include zip.js and fflate.
JSZip remains acceptable only for bounded derived bundles where full in-memory assembly is demonstrably safe.

Offline reader:
DOMPurify or equivalent is a sanitization candidate.
KaTeX may render math previews while source LaTeX remains canonical.
Syntax highlighting is presentation-only and cannot mutate code content.

16. SURVEY-DERIVED SCOPE EXCLUSIONS

DEFERRED:
- multi-provider product scope;
- custom GPT export;
- direct Obsidian push;
- WebDAV/cloud sync;
- general knowledge-manager tags/favorites/prompt library;
- PDF as a mandatory canonical output;
- realtime branch recording pending separate design/compliance review;
- automatic local Current Thread checkpointing beyond existing explicit Current Thread workflow pending separate design.

REJECTED FOR BASELINE:
- scheduled automatic remote acquisition;
- automatic remote resume;
- DOM-only completeness claims;
- update-time-only archive equivalence;
- altChunk/html-docx-js as canonical DOCX engine;
- giant in-memory ZIP as sole persistence path;
- CSV/TXT/training-dataset formats as required outputs;
- direct GPL/AGPL code reuse without explicit licensing decision;
- hidden/private chain-of-thought extraction claims.

17. UPDATED REQUIREMENT FAMILY MAP

REQ-INGEST-* -> Architecture / Runtime owners 03/04, Product / UI UX owner 02 -> ingestion adapters/source classifier -> official-export/manual-recovery/source-completeness tests.
REQ-DATA-* -> Architecture/Output owners 03/05 -> normalized rich-content schema -> schema/output round-trip tests.
REQ-OUT-* -> Output/Conversion owner 05 -> isolated renderers -> Markdown/DOCX conversion verification.
REQ-VERIFY-* -> Output/Qualification owners 05/06 -> independent verifier -> long-chat, rich-content, Markdown and DOCX compatibility tests.
REQ-UI-* -> Product / UI UX owner 02 -> manager/import/reader/share surfaces -> rendered UI tests.
REQ-INT-* -> Architecture / Output and Conversion owners 03/05 -> archive/packaging/reader contract -> crash, bounded-memory and interoperability tests.

18. SECOND-PASS ECOSYSTEM SURVEY REQUIREMENT DELTAS - 2026-10-03

Research owner:
07 Research Intake sections 50-57.

The frozen Specify baseline is reopened only for the following additive safety/correctness deltas.

REQ-INGEST-007 ACCEPTED Every paginated inventory/detail/source chain requires explicit progress and termination evidence. Repeated cursors, non-progress, malformed pages, exhausted page/byte bounds or uncertain termination produce an INCOMPLETE source state rather than silent success.

REQ-DATA-010 ACCEPTED Unknown/future provider content, roles, asset categories and supported-scope response fields are preserved as raw/unknown/other or fail conservatively. The product must not guess an unknown semantic class, recursively accept arbitrary JSON as understood data, or silently discard unknown content.

REQ-INT-011 ACCEPTED Accepted binary assets may use content-addressed physical storage keyed by SHA-256 while every logical attachment/artifact reference preserves provider identity, original name, provenance, media metadata and conversation/project relationships. Multiple logical references may resolve to one accepted physical byte object.

REQ-INT-012 ACCEPTED Optional very-large archive packaging may use split volumes. A volume set requires a machine-readable index declaring part identity/order/size/integrity/completeness; partial/stopped sets remain explicit; local merge/reassembly detects missing or conflicting parts and fails visibly rather than producing ambiguous output.

REQ-COMP-006 ACCEPTED Completion truth is multi-axis. At minimum, source/content completeness, asset completeness, required-output state, verifier health and logger health remain distinguishable. A conversation/content-complete run with missing assets cannot be mislabeled fully complete.

REQ-LOG-008 ACCEPTED The product may generate a sanitized Compatibility/Troubleshooting Bundle for support or AI-assisted diagnosis. The bundle contains versions, contract/schema identifiers, coarse browser/userscript-manager data, sanitized capability/endpoint-shape observations, status/error classes, pagination/verification/logger diagnostics and safe aggregate counts. It excludes conversation bodies, titles, filenames, raw account/workspace/conversation/project identifiers, profile email, tokens, cookies, signed URL credentials, raw private response bodies and full high-entropy user-agent strings.

REQ-VERIFY-014 ACCEPTED DOCX verification must be implementation-independent from DOCX generation. The primary generator cannot be the sole parser/verifier of its own output. Independent package/semantic inspection uses a separate implementation plus the existing cross-reader compatibility checks.

REQ-TEST-014 ACCEPTED Userscript release qualification includes an explicit browser x userscript-manager support matrix. Every claimed combination receives deterministic/synthetic qualification and, where required by the Suite B contract, real-manager execution. Unsupported/unavailable combinations are declared rather than implied.

Traceability:
REQ-INGEST-007 -> Runtime/Reliability acquisition state -> pagination termination and fault fixtures.
REQ-DATA-010 -> Architecture/Output normalized schema -> unknown-type forward-compatibility fixtures.
REQ-INT-011 -> Architecture archive/asset store -> dedup, provenance, hash and collision tests.
REQ-INT-012 -> Derived Packaging and Portability -> volume/index/merge/partial-set tests.
REQ-COMP-006 -> Runtime/Architecture completion evaluator -> mixed completeness tests.
REQ-LOG-008 -> Runtime / Recovery / Forensic Observability -> privacy scanner and troubleshooting-bundle tests.
REQ-VERIFY-014 -> Output and Conversion Verification -> independent DOCX parser/readback tests.
REQ-TEST-014 -> Testing and Qualification -> browser/manager support matrix.

Second-pass planning candidates:
- direct local directory adapter via File System Access API where supported;
- DOCX generation: dolanmiu/docx remains leading candidate;
- independent DOCX verification: docx-preview/docxjs and/or Mammoth plus raw OOXML checks;
- Markdown independent validation: remark/micromark class implementation;
- split-volume package implementation remains Plan-level.

Second-pass non-promotions remain evidence-only in Research / Decisions document 07 unless separately promoted.

19. FINALIZED CONVERSATION PRESENTATION, ARCHIVE INDEX, HARNESS, AND INCREMENT REQUIREMENTS

Branch and serialization:
REQ-OUT-018 ACCEPTED (amended 2026-11-28, Output Set v2) The reading copies (Conversation.md, Conversation.docx) render the provider-designated current active conversation path. Conversation - Full Fidelity.md renders that path and appends an "Other versions" appendix of alternate branches. Raw and Normalized JSON preserve complete branch/tree evidence plus the canonical path.
REQ-OUT-019 ACCEPTED (amended 2026-11-28, Output Set v2) Turn Numbers (one visible user prompt and what follows it) run 1..N without gaps and are identical in every human-readable output. The reading copies show Turn Numbers only. Full Fidelity shows "Message <m> · Turn <t>", where Message Numbers are unique and sequential over every active-path message. "Turn" replaces the earlier term "Exchange".
REQ-OUT-020 ACCEPTED The Prompt Index is generated for Full Fidelity. Every generated Prompt Index still contains every canonical-path prompt verbatim and in full. The Standard reading copy shows each prompt verbatim in place instead of a separate index.
REQ-OUT-021 ACCEPTED (amended 2026-11-28, Output Set v2) Required human-readable outputs are Conversation.md, Conversation.docx and Conversation - Full Fidelity.md. Conversation - Full Fidelity.docx is retired: not produced, not optional, deleted when a conversation's derivatives are next regenerated.
REQ-OUT-022 ACCEPTED Source timestamps are preserved in normalized data and in Full Fidelity outputs when present and are never fabricated. The Standard reading copy shows at most one short conversation date (for example "21 Sep 2026") and omits it when the source has no usable timestamp.
REQ-OUT-023 ACCEPTED Deep Research report content, citations, sources, code/tables and required structured source/activity material are included in both standard and Full Fidelity outputs as applicable; Full Fidelity additionally preserves technical/search/activity structures exposed by accepted source in source order.
REQ-OUT-024 ACCEPTED (amended 2026-11-28, Output Set v2) Full Fidelity contains every semantically meaningful normalized event in source order, including tool calls/results, execution output, searches, source-exposed reasoning/thinking data, artifacts, multimodal references, system/source events and explicit unknown blocks, plus the alternate-branch appendix. Raw-only bookkeeping flags/IDs need not be duplicated into prose. Product build internals (serializer/renderer/verifier codes, generator notes) and raw provider epoch values are not shown.
REQ-OUT-025 ACCEPTED No accepted user or assistant conversational text may be truncated for renderer convenience, including extremely long prompts and very large Prompt Indexes.

Archive layout and naming:
REQ-ARCH-011 ACCEPTED (amended 2026-11-28, Output Set v2) General conversations live at General/<Conversation Title>/; Project conversations live at Projects/<Project Name>/Conversations/<Conversation Title>/. Each conversation folder contains current Conversation.md, Conversation.docx and Conversation - Full Fidelity.md, current Raw Conversation.json, current Normalized Conversation.json, Attachments/ when needed, and a sibling Revisions/ folder for retained prior accepted Raw revisions plus separately preserved rejected candidates. The current accepted Raw file remains at the conversation-folder root; historical accepted revisions are co-located under Revisions/Revision <NNNN>/ with a revision manifest.
REQ-ARCH-012 ACCEPTED Project-level files live in Project Attachments/ and Project Sources/ under each Project folder.
REQ-ARCH-013 ACCEPTED Filesystem-forbidden title characters are replaced with spaces, repeated whitespace is collapsed, leading/trailing whitespace is trimmed, exact original title remains metadata, and only unavoidable reserved/empty/collision cases receive a minimal deterministic fallback.
REQ-ARCH-014 ACCEPTED (amended 2026-11-28, Output Set v2) Newly stored conversation attachments and Project-level attachments use their sanitized original filename without a product prefix. Distinct attachments that would collide receive " (2)", " (3)" before the extension. Unnamed tool output is stored as "Generated image N.<ext>" or "Generated file N.<ext>". Provider identity, never the name, is the identity. Names already allocated in an existing archive are not renamed.
REQ-ARCH-015 ACCEPTED A path occupied by the same canonical object identity is an update, not a collision. A true collision opens a ten-second decision window and, if unanswered, allocates the next safe non-overwriting Version N path while persisting/reporting the decision.
REQ-ARCH-016 ACCEPTED ZIP/package generation is optional and off by default. Canonical persistence is the ordinary archive folder/object tree; portable packaging may be requested separately.
REQ-ARCH-017 ACCEPTED Each conversation promotion transaction commits independently. Once a conversation has fully committed accepted Raw, required current derivatives, SQLite/index state, independent verification, and completion evidence, failure, cancellation, retry exhaustion, or corruption affecting any later conversation or object cannot roll back, invalidate, or delete that already accepted conversation. Run-level partial/failure state remains separate from per-conversation accepted commit state.

SQLite Archive Index:
REQ-IDX-001 ACCEPTED The canonical Archive Index database format is SQLite.
REQ-IDX-002 ACCEPTED Raw/Normalized JSON, Markdown, DOCX, attachments, Project Sources and substantive conversation/source bytes remain external archive files, not canonical content blobs stored inside SQLite. SQLite stores identity, paths/locators, hashes, state, relationships, revisions, runs, verification and semantic projections.
REQ-IDX-003 ACCEPTED Deterministic archive/index data and R0-R4 semantic projections coexist in one SQLite database under explicit ownership boundaries.
REQ-IDX-004 ACCEPTED The schema contains deterministic conversation revision records and separate revision-bound semantic records so each accepted increment can have its own R0-R4 derivation state/history.
REQ-IDX-005 ACCEPTED Archive hierarchy is represented with stable parent relationships, Project/conversation identity, relative paths and deterministic hierarchy sort/view keys; query/view/export ordering mirrors the conceptual filesystem tree.
REQ-IDX-006 ACCEPTED The deterministic portion of the Archive Index is rebuildable from accepted archive files/manifests and must not become the only surviving copy of conversation content.
REQ-IDX-007 ACCEPTED TSV/JSONL/Markdown index projections may be generated for portability/AI access but are read-only/reproducible projections and never independent editable authorities.

Semantic revision model:
REQ-SEM-001 ACCEPTED Every accepted conversation revision deterministically creates/exposes a semantic-work slot bound to that exact revision and source fingerprint, with R0-R4 initially empty when no harness derivation exists.
REQ-SEM-002 ACCEPTED R0-R4 are re-derived for each accepted increment/revision by an authorized harness/LLM. The deterministic exporter never invents R0-R4 content.
REQ-SEM-003 ACCEPTED Earlier R0-R4 remain preserved as historically valid projections of their own revisions. A newer accepted revision without new semantics creates semantic lag/incompleteness rather than retroactively making the earlier summary false.
REQ-SEM-004 ACCEPTED Deterministic state exposes current accepted revision, latest semantically derived revision and semantic_lag_increments.
REQ-SEM-005 ACCEPTED Semantic records carry source revision/fingerprint, origin/producer, derivation/verification state and timestamps/provenance required to prove what source revision they describe.
REQ-SEM-006 ACCEPTED The semantic work queue distinguishes at least missing/pending, current, lagging and failed/blocked semantics; historical/superseded revision semantics remain retrievable.
REQ-SEM-007 ACCEPTED A semantic write is accepted only when target conversation/revision/fingerprint exists, schema is supported, provenance is present, deterministic fields are untouched and post-write validation/readback passes.

Harness and self-describing archive:
REQ-HAR-001 ACCEPTED Archive initialization creates a self-describing Archive System documentation/control subtree discoverable from archive root, including START HERE, Archive Contract, SQLite/Index Contract, R0-R4 Semantic Guide, derivation/source-binding procedure, harness read/write protocol, incremental safety/revision contract, verification/recovery/collision guide, machine/database schemas, Source Methodologies and Source Register.
REQ-HAR-002 ACCEPTED A fresh external harness pointed only at archive root can determine archive purpose, authority, folder/index schemas, deterministic versus semantic ownership, R0-R4 definitions/derivation rules, work queue, safe write procedure, incremental rules and verification without prior chat/thread context.
REQ-HAR-003 ACCEPTED The Backup Manager and external harness are equal contract-conforming participants. Authority comes from the Archive Contract, source binding, schema/provenance and verifier rules, not from which producer wrote the record.
REQ-HAR-004 ACCEPTED Backup Manager owns deterministic archive facts/work cues; harness owns R0-R4 and allocated semantic provenance fields. Neither side silently overwrites the other's owned state.
REQ-HAR-005 ACCEPTED The product-local Archive System includes versioned source-registered snapshots or faithful product-local adaptations of the Canonical Semantic Document Authoring philosophy, Master File Table for AI-Readable Knowledge Bases methodology and Master File Table Operating Contract so a harness can understand R0-R4/MFT behavior without access to the user's private Knowledge Base.
REQ-HAR-006 ACCEPTED Source Register entries preserve source title, stable identity/Knowledge ID where applicable, source revision/fingerprint, original locator, bundled/local path, license/authority where applicable and product-version relationship. Relevant external Git repositories/research sources are also registered.

Incremental safety and history:
REQ-INGEST-008 ACCEPTED A newly acquired conversation candidate enters staging and cannot overwrite accepted state before deterministic validation/comparison, normalization, required output generation and independent verification succeed.
REQ-INGEST-009 ACCEPTED The currently accepted revision is an information lower bound: unsafe candidates that are older, wrong identity/Project, truncated, missing/changing accepted content contrary to contract, pagination-incomplete, structurally regressive or uncertain cannot automatically replace it.
REQ-INGEST-010 ACCEPTED Replacement safety uses deterministic evidence only; no LLM semantic judgment participates in candidate acceptance.
REQ-DATA-011 ACCEPTED Every accepted changed revision is recorded in a persistent revision/increment ledger with previous/current hashes, structural counts, timestamps, run identity, comparison classification, acceptance reason and relevant completeness/repair/rejection state.
REQ-DATA-012 ACCEPTED sync_check_count, accepted_revision_number, increment_count, repair_count and rejected_candidate_count are distinct metrics; unchanged checks do not increase increment_count.
REQ-COMP-007 ACCEPTED Candidate promotion is transactional/fixpoint-safe: interruption before promotion leaves prior accepted state authoritative or triggers deterministic recovery, never an implicitly half-accepted revision.
REQ-COMP-008 ACCEPTED Persistent execution reports preserve run identity/mode/scope, increments, unchanged/repair/rejected results, problems/HTTP 500, collisions/version decisions, output/completeness/verifier/logger/index state and forensic-log locator.

UI and reader:
REQ-UI-010 ACCEPTED UI exposes standard versus Full Fidelity output meaning, persistent revision/increment state, archive-index health, semantic lag/work counts and durable run reports.
REQ-UI-011 ACCEPTED True collision UI provides a ten-second decision window and final Results reports all manual/automatic Version N collision outcomes and paths.
REQ-UI-012 ACCEPTED Operational UI remains deliberately detailed with visible live forensic/log state for acquisition, retry/cooldown, staging/comparison, rendering, verification, SQLite/index transaction, collisions, semantic work cues and completion.
REQ-UI-013 ACCEPTED Offline Reader v1 is read-only and may search/browse/navigate Projects/conversations, Prompt Indexes, standard/Full Fidelity views, rich content, attachments, branches and source files but cannot mutate canonical archive state or perform backup/cloud-sync operations.

Visual/readability qualification:
REQ-TEST-015 ACCEPTED Suite A includes recursive visual qualification of generated Markdown and DOCX through local rendering, screenshot/page capture, model visual inspection, renderer/style repair and regeneration until acceptance.
REQ-TEST-016 ACCEPTED Visual/output fixtures include very large Prompt Indexes, extremely long prompts, long assistant responses, code, nested lists, equations, tables, citations, Deep Research, attachments/images, tool activity, consecutive user messages, timestamps and Full Fidelity blocks.
REQ-TEST-017 ACCEPTED Representative conversations may be copied read-only from the Navigator/LLM Conversations corpus into the local test environment for conversion/visual qualification; tests never mutate the source corpus.
REQ-TEST-018 ACCEPTED Output release requires both semantic completeness and visual readability. A beautiful truncated output fails; a complete but materially unreadable/unusable output fails.
REQ-TEST-019 ACCEPTED Suite B qualifies each claimed browser/userscript-manager combination with the packaged real userscript against isolated synthetic/local test surfaces and stores explicit pass/fail/not-supported evidence.

21. FINALIZED REVISION RETENTION, DERIVATIVE REGENERATION, AND ATTACHMENT IDENTITY

REQ-DATA-013 ACCEPTED Each conversation retains the latest three accepted complete Raw Conversation JSON revisions, including the current accepted revision and up to two immediately prior accepted revisions. The oldest retained Raw revision becomes eligible for pruning only after the newest accepted Raw revision, all required current derivatives, SQLite/index updates, independent verification, completion evidence, and semantic-work cue have committed successfully. The durable revision ledger retains hashes/metadata for aged-out revisions.

REQ-OUT-026 ACCEPTED (amended 2026-11-28, Output Set v2) Every newly accepted Raw Conversation JSON revision invalidates and triggers full regeneration of all current deterministic derivatives for that conversation: Normalized Conversation.json, Conversation.md, Conversation.docx, Conversation - Full Fidelity.md, hashes/manifests, verification records, and dependent current index fields. Current derivatives are regenerated from the new accepted Raw source rather than patched incrementally. Historical derivative files are not retained by default.

REQ-OUT-027 ACCEPTED (amended 2026-11-28, Output Set v2) The reading copies (Conversation.md, Conversation.docx) are light, clean and noise-free (REQ-OUT-028). They show the title and one small header line (date, turn count, resolved model, Project), then the turns. User prompts are verbatim (a soft right-aligned bubble in DOCX; under a "You · N" heading in Markdown); replies are shown without message numbers. They do not show identifiers, timestamps other than the header date, message numbers, a Prompt Index, profile markers, omitted-content notices, hashes, MIME types, provider ids, source categories or build information. Attachments are small cards with original name, type label, readable size and a link. Code keeps its exact text with light syntax colour. Full Fidelity keeps every identifier, timestamp, index and technical structure (spec 05 sections 43.6-43.7).

REQ-DATA-014 ACCEPTED Attachments do not use a conversation-style revision chain. Provider attachment/file identity is the logical identity; same filename with different provider IDs means distinct attachments. Accepted bytes for a stable provider attachment ID are retained as one immutable logical object and reused across conversation revisions. Unexpected byte/hash drift for the same provider ID is an integrity anomaly and cannot silently overwrite accepted bytes or create an ordinary attachment revision.

REQ-TEST-020 ACCEPTED Qualification proves the three-revision Raw retention window, delayed safe pruning, conversation-local Revisions/ placement, current-Raw-at-root behavior, rejected-candidate separation, crash behavior that may leave extra history but never prematurely removes rollback history, and durable ledger continuity for pruned Raw revisions.

REQ-TEST-021 ACCEPTED Qualification proves full downstream regeneration after every accepted Raw change and verifies that no current Normalized/Markdown/DOCX representation remains source-bound to the prior Raw revision after promotion closure.

REQ-TEST-022 ACCEPTED Qualification proves attachment immutability/non-versioning: same name/different IDs remain distinct; same ID across conversation revisions reuses one logical attachment; missing later retrieval does not delete accepted bytes; same-ID hash drift is an integrity anomaly.
REQ-TEST-023 ACCEPTED Qualification commits one or more conversations successfully, then forces a later conversation/object to fail or be cancelled before promotion closure and proves every earlier accepted conversation remains readable, indexed, verified, and independently resumable while the later object and run report retain their own failure/partial state.

Traceability:
REQ-DATA-013 -> Architecture/Archive Contract + Runtime -> retention/pruning transaction tests.
REQ-OUT-026 -> Output/Conversion + Runtime -> downstream regeneration/source-binding tests.
REQ-DATA-014 -> Architecture/Archive Contract + Output/Runtime -> attachment identity/integrity tests.
REQ-ARCH-017 -> Architecture/Archive Contract + Runtime -> independent per-conversation commit and later-object failure-isolation tests.
REQ-TEST-020/021/022/023 -> Suite A deterministic/archive qualification and release evidence.

22. OUTPUT SET V2 REQUIREMENTS (OWNER DECISION 2026-11-28)

REQ-OUT-028 ACCEPTED Noise is any rendered element that makes a reading copy worse to look at or read: anything not visible by default in the ChatGPT conversation view, or anything that costs attention without carrying conversation meaning. The reading copies exclude the catalogued noise categories N1-N6 (spec 05 section 43.5): hidden-by-default activity, empty/placeholder content, raw provider markup, identifiers/bookkeeping, presentation artifacts, and unreadable file references. Noise is never deleted from the archive.
REQ-OUT-029 ACCEPTED Math in Conversation.docx is rendered as native Word equations (OMML) from the LaTeX source; display math is centred on its own line. A formula that cannot be converted falls back to its LaTeX source in a math font and is reported as a verification warning. Markdown keeps LaTeX unchanged.
REQ-OUT-030 ACCEPTED Raw Conversation.json stores the exact accepted response bytes for live acquisition (byte authority "original-bytes"). Sources that cannot isolate exact per-conversation bytes store the canonical object serialization labelled "canonical-object". Raw files carry no product-added content. A source failing structural validation is never repaired; it is preserved as a rejected candidate.
REQ-OUT-031 ACCEPTED Normalized Conversation.json schema 2 is self-contained: an envelope with schema identity/version, conversation header (title, Project, custom GPT, created/updated, flags, models, source, current node, active path with message and turn numbers, counts), all tree messages, a consolidated attachment list whose sizes and hashes agree with the stored bytes, non-message objects and provider extras. It carries no product pipeline state. A JSON Schema is published in Archive System/schemas/, and versioning is semantic (additive minor, breaking major).
REQ-OUT-032 ACCEPTED (amended 2026-11-28, owner-approved final design) Conversation.docx has exactly one design, the layout card in spec 05 section 43.7: A4, Calibri body; a pale green title band with a green edge (model line, title, date · turns · Project); a centred "— TURN N —" Heading 2 marker with bookmark turn-N per turn, which also feeds Word's Navigation Pane; "● You" right-aligned above a soft green prompt bubble (full width for long prompts) with files first; "● ChatGPT · model" left-aligned above a plain full-width reply; no numbers on speaker labels, no message numbers, no Contents list and no Prompt Index; green-family tables and quotes, light-panel code, native equations; footer "Title · n / N".
REQ-OUT-033 ACCEPTED Conversation.md follows the reading-copy Markdown card (spec 05 section 43.6): H1 title, one italic header line, "## You · N" turn headings, verbatim prompts with minimal necessary escaping, a "**ChatGPT**" reply label (or the custom GPT name), reply headings demoted two levels, one-line attachment cards, inline images, canvas documents as titled sections, numbered citations with a per-message Sources list, LaTeX math unchanged, no rules/IDs/notices.
REQ-OUT-034 ACCEPTED Every output set records an output format version. When the product's output format version is newer than a conversation's, its derivatives are regenerated locally from its accepted Raw without provider requests and without creating a conversation revision, either when that conversation is next processed or through an explicit local "Refresh outputs" action.
REQ-OUT-035 ACCEPTED The resolved model shown in reading copies comes from the replies' resolved model slug; provider placeholders such as "auto" are never shown as the model.
REQ-OUT-036 ACCEPTED The Markdown and DOCX verifiers check the reading copies against the noise catalogue, turn numbering (1..N without gaps, identical across outputs) and the presence of every visible prompt, reply, attachment card and image; the Full Fidelity verifier checks both numbers and the alternate-branch appendix.

Traceability:
REQ-OUT-028/033/035/036 -> Output/Conversion (spec 05 sections 43.5-43.6) -> reading-copy noise and Markdown tests.
REQ-OUT-029/032 -> Output/Conversion (spec 05 section 43.7) -> DOCX equation, layout and visual tests.
REQ-OUT-030 -> Output + Runtime acquisition -> byte-exact Raw tests.
REQ-OUT-031 -> Output + Archive Contract -> Normalized schema tests.
REQ-OUT-034 -> Output + Runtime -> output-format upgrade tests.
