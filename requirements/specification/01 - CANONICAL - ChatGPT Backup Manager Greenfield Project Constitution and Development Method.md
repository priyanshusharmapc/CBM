# 01 - CANONICAL - ChatGPT Backup Manager Greenfield Project Constitution and Development Method

Source: https://docs.google.com/document/d/1DievPB-BZG_qWlaVMXcO55kYAXPDpBsTIGu60nCw9Qs
Drive ID: 1DievPB-BZG_qWlaVMXcO55kYAXPDpBsTIGu60nCw9Qs
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER GREENFIELD PROJECT CONSTITUTION AND DEVELOPMENT METHOD
SPECIFICATION DOMAIN: Constitution / Project Authority
Binding Principles for Safe, Observable, Interoperable, Specification-Driven Implementation

COMPACT METADATA
Artifact Type: Project Constitution / Development Operating Standard
Canonical Status: Working Canonical Baseline
Scope: All design, planning, implementation, testing, release, migration, and research work for ChatGPT Backup Manager - Local-First Rebuild
Parent Index: ChatGPT Backup Manager Greenfield Canonical Specification Set
Authoring Authority: Canonical Semantic Document Authoring - Work Philosophy & Standard, Drive ID 1VlPvhtKTPxeZ5bX2DChHG3deLk9ReNZwoQBKAmDwoR8
Development Method: GitHub Spec Kit style Specification-Driven Development
Source Lineage: Explicit user requirements; legacy v2.3.14 behavioral evidence; Third MASTER failure findings; current provider/browser constraints; current OpenAI terms/policies as a release constraint
Authority Boundary: This constitution governs the project. It does not make legacy code canonical.

R1 - COMPRESSED CANONICAL INDEX
Greenfield implementation: production code is regenerated from accepted specifications; legacy code is evidence only.
Preserve successful behavior: old methods that worked may be retained at behavioral level when still compatible with current requirements.
Local-first archive: accepted local archive is the product's durable authority; cloud upload is outside runtime correctness.
Producer-neutral acceptance: a valid externally integrated conversation can have equal accepted authority to script-generated content after contract validation.
Full observability: UI and forensic logs expose what is happening, why it is waiting, what failed, what is retrying, and what has committed.
Persistent real settings: every user-facing option must remain visible, configurable, persistent, reloadable, and proven to alter runtime behavior.
Manual resume: state may be rediscovered automatically; execution never resumes automatically.
Conservative acquisition: bounded scheduler, rate-conscious pacing, randomized jitter, long-patience requests, backoff, and no restriction bypass.
Conservative archive mutation: no automatic deletion of accepted local content when remote content disappears; suspicious replacements cannot silently overwrite accepted data.
Compliance gate: the project does not promise that request throttling alone makes live extraction permitted; live acquisition is enabled only when the applicable terms/permissions allow the mechanism.
Independent proof: conversion verification, archive verification, Suite A, and Suite B are mandatory.
Open-ended documentation: later GreasyFork/userscript findings enter research intake before promotion.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
Build the backup manager from specification rather than legacy code, preserve proven behaviors only at the behavioral level, keep the accepted local archive observable and producer-neutral, make every option and failure state explicit and persistent, use conservative permitted network behavior with no restriction bypass, and require independent verification plus Suite A and Suite B before release.

R3 - CANONICAL PARAGRAPH
This project is governed as a greenfield reconstruction of a detailed local conversation archival system, not as a repair branch of v2.3.14. The specification is the implementation authority, while the legacy script and documents provide evidence about useful behavior and known failure classes. The system must preserve user control, detailed operational visibility, conservative local retention, manual recovery, rate-conscious and patient network behavior, externally extensible archive semantics, and independently verified outputs. Every exposed setting must be real and persistent, every run outcome must reconcile with durable state, and every serious failure must leave enough structured evidence for another AI to troubleshoot it. The project deliberately avoids designing bypasses around authentication, rate limits, protective measures, or provider restrictions, and live automated or programmatic acquisition is implementation-blocked unless the applicable OpenAI agreement and service surface explicitly permit the mechanism. No candidate release is accepted until the implementation agrees with the canonical specification and passes both synthetic and real-userscript qualification.

R4 - ONE-PAGE MENTAL MODEL
The constitution has seven governing invariants.

1. Specification authority
User decisions -> canonical specification documents and stable requirements -> Spec Kit planning/tasks -> code. Code never becomes its own requirements source.

2. Greenfield with continuity
Do not copy old code. Do preserve behaviors that worked when those behaviors remain desired.

3. Archive authority
The accepted local archive outlives browser-local state and remote availability. The archive must be understandable and repairable by contract-conforming external tools.

4. Operational truth
UI state, run state, logs, catalog, files, issue registry, and verifier must tell the same story.

5. Human control
Settings persist. Resume is manual. Cancellation is explicit. Destructive replacement is conservative.

6. Network restraint
Central scheduler, bounded concurrency, jitter, long-patience timeouts, bounded retry, Retry-After, cooldowns, no bypass.

7. Proof before release
Suite A + Suite B + conversion verification + archive verification + rendered UI QA + compliance gate.

The product is not judged by whether it "usually works." It is judged by whether failures are bounded, visible, recoverable, diagnosable, and unable to silently corrupt accepted archival truth.

R5 - CANONICAL DEEP INDEX
1. Project mission and non-negotiable outcomes
2. Specification and greenfield authority
3. Legacy continuity boundary
4. Local-first archive authority
5. Producer-neutral external-harness acceptance
6. Persistent settings and human control
7. Detailed UI and operational observability
8. Forensic logging and AI troubleshooting
9. Network restraint and long-patience acquisition
10. HTTP 500 recoverability philosophy
11. Manual resume and crash recovery
12. Conservative incremental replacement and remote-missing retention
13. Output fidelity and independent verification
14. Testing and release convergence
15. Compliance and account-safety boundary
16. Documentation evolution and later research
17. Local terminology registry
18. Acceptance tests for the constitution

R6 - FULL CANONICAL ARTIFACT

1. PROJECT MISSION
Create a robust local archival system for ChatGPT conversations, Projects, attachments, and Project Sources that can be operated by a human through a detailed browser UI, can be maintained incrementally, can recover from interruption, can explain its own failures, and can be independently verified.

The product includes Full Export, Incremental Sync, Current Thread, Recovery, Manual Resume, verification, issue review, and contract-conforming external integration.

ChatGPT Library remains disabled.

2. SPECIFICATION AUTHORITY
The canonical documentation defines intended behavior.

Implementation may reveal a specification problem. When it does, the specification is amended explicitly before the implementation becomes the new behavior.

No undocumented implementation shortcut becomes a permanent feature accidentally.

3. GREENFIELD IMPLEMENTATION
Production code is created without copying or mechanically porting the old v2.3.14 code.

This requirement exists because the legacy product accumulated integration defects despite a large regression suite.

Greenfield does not mean ignoring lessons. The following may be retained as design lessons:
- bounded acquisition;
- acquisition/processing separation;
- request jitter;
- Project and General inventory concepts;
- incremental comparison;
- manual resume;
- current-thread backup;
- persistent catalog/manifest separation;
- rejected-candidate protection;
- local filesystem archive;
- forensic logging concept;
- detailed operator UI.

The new architecture must re-derive these from current requirements.

4. LOCAL-FIRST BOUNDARY
The application succeeds when it produces and verifies the local archive.

Google OAuth, Google Identity Services, Direct Drive, Drive Bridge, Local+Drive, Drive retry logic, remote mirror queues, and cloud forensic persistence are not part of the new runtime.

External cloud replication may be performed later by separate tools.

A remote upload failure does not retroactively make a verified local backup invalid.

5. ACCEPTED LOCAL ARCHIVE
Accepted local content is retained even when:
- the conversation is not visible in a later scan;
- remote access changes;
- a Project disappears;
- an API request returns 404;
- a scan is incomplete.

Remote visibility and local archival acceptance are separate properties.

Deletion requires explicit user action or a future explicitly specified lifecycle mechanism.

6. PRODUCER-NEUTRAL AUTHORITY
The script is one producer of archive data, not the sole owner of archive truth.

A conforming external harness may integrate manually recovered conversation data.

After validation, deterministic derivative generation, required metadata updates, integrity calculation, and independent verification, the externally produced record has the same accepted archive authority as a script-produced record.

The archive may record producer provenance for audit, but provenance does not create a second-class content tier.

This rule comes directly from the project's external-harness requirement. It is not imported from LLM Archiver.

7. SETTINGS INTEGRITY
Every user-facing option is governed by a Settings Integrity Contract.

Each setting requires:
- semantic name;
- schema key;
- type;
- allowed range or enum;
- default;
- UI control;
- visible effective value;
- persistence;
- startup restoration;
- runtime consumer;
- observable effect;
- migration behavior;
- reset behavior;
- automated acceptance test.

A setting that exists visually but does not alter runtime behavior is a release-blocking defect.

A runtime value that differs from the visible restored UI value is also release-blocking.

8. MANUAL RESUME
The application may restore:
- prior destination handle;
- settings;
- known run state;
- unresolved issues;
- recovery checkpoints.

It may then offer Resume.

It must not automatically start remote requests after application startup, page reload, or archive recovery.

9. DETAILED OPERATIONAL UI
The product intentionally prefers detailed operational visibility over a minimal UI.

The human must be able to determine:
- current workflow;
- current phase;
- current conversation;
- conversation ID;
- Project context;
- current request state;
- retry attempt;
- next retry;
- current delay;
- cooldown;
- current processing phase;
- queue/buffer state;
- current filesystem transaction;
- last durable commit;
- failures;
- verifier state;
- logger health.

10. FORENSIC LOGGING
Forensic logging is a primary product subsystem.

The log must be detailed enough that another AI can troubleshoot a failed run without hidden developer-state assumptions.

The technical log begins with a concise human-readable important-events summary, followed by the detailed structured event stream or its indexed segments.

The logger records:
- application lifecycle;
- settings;
- scans;
- selection;
- requests;
- scheduler decisions;
- retries;
- cooldowns;
- object state changes;
- processing;
- path allocation;
- filesystem actions;
- transactions;
- issue updates;
- integrity;
- verification;
- user controls;
- recovery;
- logger health.

Secrets and signed credentials are redacted.

11. REQUEST RESTRAINT
All service-facing requests pass through one central scheduler.

No subsystem may create an uncontrolled bypass request loop.

The scheduler owns:
- global/request-class concurrency;
- randomized bounded spacing;
- retry policy;
- long timeout policy;
- 429 handling;
- Retry-After;
- global cooldown;
- 5xx deferral;
- cancellation;
- observability.

Processing may continue locally while acquisition waits.

12. RANDOMIZED JITTER
The scheduler must not send requests on a rigid repeated cadence.

Randomized spacing is used as load shaping and synchronization avoidance.

It is not designed to conceal automation or defeat enforcement.

Production jitter is variable.
Test jitter is seedable and deterministic.

13. LONG-PATIENCE REQUESTS
The product should wait much longer than ordinary UI code before deciding that a conversation request is unrecoverable.

Timeouts should distinguish:
- connection/start;
- response header wait;
- response-body idle;
- overall lifetime.

Exact defaults are selected in technical planning and validated empirically.

Timeouts remain finite and cancellable.

14. HTTP 500 RECOVERABILITY
Persistent HTTP 500 conversation failures are treated as recoverable problems, not immediate proof of data loss.

The system maintains a dedicated persistent record containing at least:
- conversation ID;
- title;
- Project context;
- first seen;
- last seen;
- attempts;
- run IDs;
- status history;
- last error;
- current recovery state.

The user has observed that some conversations repeatedly failing on web later become retrievable after successful interaction through the official ChatGPT mobile app. The cause is unknown.

The product may respond with longer patience, deferred retry, later retry rounds, and user-initiated retries on future runs.

The product must not spoof a mobile client or automatically mutate conversations to force recovery.

15. CONSERVATIVE INCREMENTAL REPLACEMENT
A later timestamp alone is not enough to replace an accepted conversation.

Candidate evaluation should consider:
- canonical ID;
- structural validity;
- active path;
- previously accepted messages/nodes;
- attachment relations;
- Project relation;
- suspicious truncation/divergence.

When a candidate appears unsafe, preserve accepted data and retain/report the candidate according to the archive contract.

16. OUTPUT FIDELITY
The accepted baseline outputs are:
- raw conversation JSON;
- normalized JSON;
- Markdown;
- DOCX.

HTML is not currently required.

The raw JSON preserves branch/tree information available from the source.

A separate branch-annex output is not required.

17. LLM ARCHIVER LIMIT
No general LLM Archiver architecture is adopted.

Current permitted influence:
independent conversion verification for generated Markdown and DOCX by reopening source and generated output and comparing them.

Not adopted:
- LLM Archiver provenance architecture;
- source-relationship model;
- branch-annex pipeline;
- semantic indexing architecture;
- graph/index systems.

18. INDEPENDENT VERIFICATION
The producer cannot be the sole judge of success.

A verifier checks the archive independently from the write path.

A conversation output verifier checks derived outputs against accepted source.

A run cannot claim verified completion when required verification fails.

19. SUITE A AND SUITE B
Suite A uses direct injection into a synthetic ChatGPT/browser environment and is optimized for deterministic, adversarial, property, fuzz, mutation, crash, and UI testing.

Suite B runs the packaged userscript through every claimed browser/userscript-manager combination against isolated synthetic/local test surfaces while exercising real browser and userscript-host lifecycle semantics.

A live service smoke, if permitted, comes later and is not a substitute.

20. COMPLIANCE AND ACCOUNT SAFETY
The user wants the application to operate in a way that avoids account sanctions and stays within provider allowance.

That objective is implemented through:
- no credential bypass;
- no protective-measure bypass;
- no CAPTCHA bypass;
- no rate-limit circumvention;
- no disguised mobile spoofing;
- minimum necessary request load;
- current compliance review before live acquisition release.

Rate limiting and jitter do not by themselves prove that browser extraction is contractually permitted.

The implementation must re-check the applicable current OpenAI terms before enabling a live acquisition mode.

Current official policy entrypoint: https://openai.com/policies/
GitHub Spec Kit repository: https://github.com/github/spec-kit

21. DOCUMENTATION EVOLUTION
This documentation is intentionally open.

Later GreasyFork/userscript research enters the Research Intake document.

A finding changes the product only after:
- evidence is recorded;
- conflict with current canon is identified;
- user/authority decision is made;
- affected semantic-owner treatment is updated;
- affected summaries, indexes, and traceability records are re-derived;
- plan/tasks/tests are reconciled.

22. LOCAL TERMINOLOGY REGISTRY
Accepted Archive Object: an object that satisfies archive contract requirements and has been committed as current accepted local archival truth.
External Harness: an independent tool that can read the embedded archive contract and perform contract-compliant archive mutations.
Producer-Neutral Authority: accepted archive authority based on contract conformance and verification rather than which program created the object.
Forensic Event Plane: the structured, persistent runtime event history used for human and AI troubleshooting.
Human Summary: the concise important-events section at the beginning/front of the forensic log presentation.
Manual Resume: automatic discovery of resumable state followed by explicit human action to continue execution.
Long-Patience Timeout: a deliberately generous but finite, phase-aware request timeout strategy.
Suite A: direct-injection synthetic browser qualification.
Suite B: cross-browser/userscript-manager packaged-userscript qualification against isolated synthetic/local test surfaces.

23. CONSTITUTION ACCEPTANCE TEST
This constitution is satisfied when future design decisions can be traced back to these principles, production code contains no copied legacy implementation, settings are real and persistent, run truth is observable, the archive survives producer changes, network behavior is conservative, outputs are independently verified, and release qualification proves behavior rather than relying on source inspection.


33. CURRENT CONSTITUTIONAL ADDITIONS

33.1 Canonical authoring authority
R0-R6 retains the Knowledge Base Canonical Semantic Document Authoring meaning and is used inside substantial canonical project documents. Project subject ownership is expressed through named specification domains and stable requirement IDs, never through a competing R0-R6 taxonomy.

33.2 Preserve raw truth, separate presentation
Raw accepted conversation/source evidence is preserved independently from normalized and human-readable projections. Human-readable beauty, compression of technical noise, or index convenience never authorizes loss of accepted source evidence.

33.3 No deterministic semantic pretense
The Backup Manager is a deterministic archival/indexing product. It must not pretend that a script can derive semantic R0-R4 correctly.

The deterministic system may:
- identify a revision needing semantic work;
- bind a semantic row to source revision/fingerprint;
- expose work queue/state;
- validate schema/provenance;
- accept contract-conforming harness output.

The external authorized harness/LLM performs semantic derivation.

33.4 Equal-authority contract participation
Browser exporter and external harness are replaceable participants under one Archive Contract. Neither is privileged merely because of execution location.

Authority follows:
- valid identity;
- schema;
- source binding;
- provenance;
- ownership boundaries;
- verification;
- accepted transaction state.

33.5 Monotonic archive safety
Accepted archive information cannot be silently downgraded by a newer-looking but poorer candidate.

Incremental sync is deterministic and conservative. Promotion occurs only after comparison and verification prove the candidate safe under the archive contract.

33.6 Self-describing product
A durable archive must remain understandable without this development thread.

The shipped/initialized archive therefore contains sufficient operating documentation, schema, source-methodology lineage and harness instructions for a competent future human or AI to understand and safely operate it from archive root alone.

33.7 Human-readable completeness
The human-readable transcript is not a summary.

User and assistant conversational text is preserved completely. The Prompt Index contains complete prompts verbatim. Output length does not authorize deterministic shortening.

33.8 Human-readable quality
Markdown and DOCX are user-facing archival products and must be deliberately designed for readability and visual quality.

Visual qualification is part of engineering evidence, not optional post-release polish.

33.9 Source lineage
Material requirements derived from internal canonical methodologies, legacy implementation evidence, Navigator/LLM Archiver, GreasyFork/userscript research, Git repositories or technical libraries retain their source lineage in the Research Intake/Source Register and in the product-local source-methodology documentation where those sources govern runtime/harness behavior.

33.10 SQLite authority boundary
SQLite is the canonical Archive Index and semantic-projection database, not the conversation-content archive.

Raw/normalized/human-readable files and attachments remain external durable objects. The database records their identities, locations, relationships, hashes, lifecycle and semantic projections.

33.11 Per-revision semantic history
Semantic R0-R4 is revision-bound.

When the conversation advances, earlier semantic summaries remain historically meaningful for the revision they described. New revisions create new semantic work. Semantic lag is visible and deterministic.

33.12 Development lifecycle
After this documentation reconciliation and Specify re-freeze, the project continues through Clarify -> Plan -> Checklist -> Tasks -> Analyze before source implementation.

Clarify/Plan may choose implementation mechanisms but cannot silently weaken these constitutional decisions.


